// nav.js: GPS routing, turn guidance, the on-screen compass and the animated road strip for Dhaka Escape.
// Plain ES module, no build step, no three.js import (THREE is passed in), so the routing runs in node too.
//
//   const NG = buildRoadGraph(M)                          once at load (~150-250 ms for the whole city)
//   const r  = findRoute(NG, sx, sz, tx, tz, opts)        { pts: [[x, z], ...], len, ys, turns, mode, ... } or null
//        opts: { mode: 'drive' | 'walk', y: player height, dir: { x, z } heading (drive: a U-turn at the start costs
//                uturn metres), uturn = 60 }
//   const g  = routeGuide(r, px, pz)                      progress along r: { s, off, ahead: { x, z }, next, distNext, remaining }
//   const hud = createNavHud(root)                        hud.update({ px, pz, dir | yaw, route, target, label, dt }), setVisible, destroy
//   const gps = makeGpsStrip(THREE, { heightAt })        one mesh, one draw call: gps.mesh, setRoute(r), update(dt, s), setOpacity, dispose
//
// The road graph (buildRoadGraph):
//   - nodes are OSM vertices; ways meet where coordinates are exactly equal (OSM shared nodes), as before;
//   - a way END that stops short of another road (within 1.5 m; 4 m for ramps, links and deck ends) is joined to it
//     (to its vertex, or by splitting its segment), but only at the same level (deck heights from M.roadH within 1.5 m,
//     tunnels only to tunnels), so a flyover never links to the road it passes over;
//   - edges are directed: against a one-way way costs ONEWAY_PEN x in 'drive' mode (soft, so bad data never strands you);
//   - per-class cost factors: drive avoids service lanes and alleys and never uses footways or steps; walk uses all;
//   - components are computed per mode; start and target snap to the nearest point ON a road segment of the main
//     component (so a target inside a building or in a fenced campus routes to the nearest reachable road, then straight).
// Routing: A* from the start projection (both directions of its segment, U-turn penalty in drive mode) to the target
// projection, on typed arrays with visit stamps (no per-query O(N) clears). Median 0.4 ms, worst ~16 ms on the 30 km city.
import { pick, digits } from './i18n.js';

const TAU = Math.PI * 2;
export const NAV = {
  SNAP: 1.5, SNAP_RAMP: 4, LEVEL_TOL: 1.5, ONEWAY_PEN: 40, UTURN: 60, CELL: 40,
  // cost factor per road class (0 motorway .. 8 construction); Infinity = never
  DRIVE: [0.9, 0.95, 1, 1, 1.05, 1.15, 1.45, Infinity, 1.25],
  WALK: [3, 1, 1, 1, 1, 1, 1, 1, 1],
  ALLEY: 1.3, MINOR_TUNNEL: 2,
};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const key2 = (ix, iz) => (ix + 32768) * 65536 + (iz + 32768);

// ================================================================ graph
export function buildRoadGraph(M, opts = {}) {
  const T0 = (globalThis.performance || Date).now();
  const o = { ...NAV, ...opts };
  const R = M.roads, INFO = M.roadInfo || [], RH = M.roadH || [], NR = R.length;
  const info = ri => INFO[ri] || [5, 0, 0, -1, 0];
  const hOf = (ri, v) => (RH[ri] ? RH[ri][v] || 0 : 0);
  // ---- nodes: exact coordinates
  const id = new Map(); let X = [], Z = [];
  const rv = new Array(NR);
  for (let ri = 0; ri < NR; ri++) {
    const r = R[ri], n = (r.length - 1) >> 1, v = new Int32Array(n);
    for (let k = 0; k < n; k++) {
      const x = r[1 + 2 * k], z = r[2 + 2 * k], kk = (Math.round(x * 100) + 1048576) * 4194304 + Math.round(z * 100) + 2097152; let i = id.get(kk); // exact to 1 cm
      if (i === undefined) { i = X.length; id.set(kk, i); X.push(x); Z.push(z); }
      v[k] = i;
    }
    rv[ri] = v;
  }
  id.clear();
  // ---- distinct-neighbour degree (to find way ends that stop short of a road)
  let N = X.length;
  const nb = new Array(N); for (let i = 0; i < N; i++) nb[i] = null;
  const addNb = (a, b) => { let l = nb[a]; if (!l) nb[a] = l = []; if (!l.includes(b)) l.push(b); };
  for (let ri = 0; ri < NR; ri++) { const v = rv[ri]; for (let k = 0; k + 1 < v.length; k++) if (v[k] !== v[k + 1]) { addNb(v[k], v[k + 1]); addNb(v[k + 1], v[k]); } }
  // ---- original segments in a grid (for snapping)
  const C = 50, sgrid = new Map(), oseg = [];
  for (let ri = 0; ri < NR; ri++) {
    const r = R[ri], v = rv[ri];
    for (let k = 0; k + 1 < v.length; k++) {
      if (v[k] === v[k + 1]) continue;
      const s = oseg.length >> 1; oseg.push(ri, k);
      const ax = r[1 + 2 * k], az = r[2 + 2 * k], bx = r[3 + 2 * k], bz = r[4 + 2 * k];
      for (let a = Math.floor(Math.min(ax, bx) / C); a <= Math.floor(Math.max(ax, bx) / C); a++) for (let b = Math.floor(Math.min(az, bz) / C); b <= Math.floor(Math.max(az, bz) / C); b++) {
        const kk = key2(a, b); let l = sgrid.get(kk); if (!l) sgrid.set(kk, l = []); l.push(s);
      }
    }
  }
  // ---- join dangling way ends to a road at the same level
  const nodeRoad = new Int32Array(N).fill(-1), nodeVert = new Int32Array(N);
  for (let ri = 0; ri < NR; ri++) { const v = rv[ri]; for (const k of [0, v.length - 1]) { const n = v[k]; if (nodeRoad[n] < 0) { nodeRoad[n] = ri; nodeVert[n] = k; } } }
  const links = [], splits = new Map(); // links: [a, b, ri]; splits: oseg index -> [{ t, n }]
  let joinedNode = 0, joinedSplit = 0, refusedLevel = 0;
  for (let n = 0; n < N; n++) {
    if (!nb[n] || nb[n].length !== 1 || nodeRoad[n] < 0) continue;
    const ri = nodeRoad[n], f = info(ri), hn = hOf(ri, nodeVert[n]);
    const ramp = (f[1] & 4) || hn > 0.5 || RH[ri];
    const S = ramp ? o.SNAP_RAMP : o.SNAP, x = X[n], z = Z[n];
    let best = S, bs = -1, bt = 0, lvlBad = false;
    for (let a = Math.floor((x - S) / C); a <= Math.floor((x + S) / C); a++) for (let b = Math.floor((z - S) / C); b <= Math.floor((z + S) / C); b++) {
      const l = sgrid.get(key2(a, b)); if (!l) continue;
      for (const s of l) {
        const rj = oseg[2 * s], k = oseg[2 * s + 1], va = rv[rj][k], vb = rv[rj][k + 1];
        if (va === n || vb === n) continue;
        const r = R[rj], ax = r[1 + 2 * k], az = r[2 + 2 * k], dx = r[3 + 2 * k] - ax, dz = r[4 + 2 * k] - az, l2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1), d = Math.hypot(ax + dx * t - x, az + dz * t - z);
        if (d >= best) continue;
        const fj = info(rj), hj = hOf(rj, k) * (1 - t) + hOf(rj, k + 1) * t;
        if (Math.abs(hj - hn) > o.LEVEL_TOL || ((fj[1] & 8) !== (f[1] & 8))) { lvlBad = true; continue; }
        best = d; bs = s; bt = t;
      }
    }
    if (bs < 0) { if (lvlBad) refusedLevel++; continue; }
    const rj = oseg[2 * bs], k = oseg[2 * bs + 1], va = rv[rj][k], vb = rv[rj][k + 1];
    const L = Math.hypot(X[vb] - X[va], Z[vb] - Z[va]);
    if (bt * L < 1 || (1 - bt) * L < 1) { links.push(n, bt * L < (1 - bt) * L ? va : vb, ri); joinedNode++; continue; }
    const m = N++; X.push(X[va] + (X[vb] - X[va]) * bt); Z.push(Z[va] + (Z[vb] - Z[va]) * bt);
    let sl = splits.get(bs); if (!sl) splits.set(bs, sl = []); sl.push({ t: bt, n: m });
    links.push(n, m, ri); joinedSplit++;
  }
  // ---- final segments
  const SA = [], SB = [], SR = [], SHA = [], SHB = [], SL = [];
  const seg = (a, b, ri, ha, hb) => { if (a === b) return; SA.push(a); SB.push(b); SR.push(ri); SHA.push(ha); SHB.push(hb); SL.push(Math.max(0.01, Math.hypot(X[b] - X[a], Z[b] - Z[a]))); };
  for (let s = 0; s < oseg.length / 2; s++) {
    const ri = oseg[2 * s], k = oseg[2 * s + 1], a = rv[ri][k], b = rv[ri][k + 1], ha = hOf(ri, k), hb = hOf(ri, k + 1);
    const sl = splits.get(s);
    if (!sl) { seg(a, b, ri, ha, hb); continue; }
    sl.sort((p, q) => p.t - q.t);
    let pa = a, ph = ha;
    for (const p of sl) { const h = ha + (hb - ha) * p.t; seg(pa, p.n, ri, ph, h); pa = p.n; ph = h; }
    seg(pa, b, ri, ph, hb);
  }
  const NS0 = SA.length;
  for (let i = 0; i < links.length; i += 3) { const ri = links[i + 2], h = hOf(ri, nodeVert[links[i]]); seg(links[i], links[i + 1], ri, h, h); }
  const NS = SA.length;
  const segA = Int32Array.from(SA), segB = Int32Array.from(SB), segR = Int32Array.from(SR), segHA = Float32Array.from(SHA), segHB = Float32Array.from(SHB), segL = Float32Array.from(SL);
  const segLink = new Uint8Array(NS); for (let s = NS0; s < NS; s++) segLink[s] = 1;
  // ---- per-segment cost factors: forward (A->B) and reverse, drive and walk
  const FD = new Float32Array(NS), RD = new Float32Array(NS), FW = new Float32Array(NS), RW = new Float32Array(NS), segCls = new Uint8Array(NS);
  for (let s = 0; s < NS; s++) {
    const f = info(segR[s]), cls = clamp(f[0] | 0, 0, 8), fl = f[1]; segCls[s] = cls;
    let d = o.DRIVE[cls], w = o.WALK[cls];
    if (fl & 16) d = Infinity; // steps
    if (fl & 32) d *= o.ALLEY;
    if ((fl & 8) && cls >= 5) d *= o.MINOR_TUNNEL;
    FD[s] = d; RD[s] = (fl & 1) && !segLink[s] ? d * o.ONEWAY_PEN : d; FW[s] = w; RW[s] = w;
  }
  // ---- CSR adjacency (directed edges)
  const deg = new Int32Array(N + 1);
  for (let s = 0; s < NS; s++) { deg[segA[s]]++; deg[segB[s]]++; }
  const off = new Int32Array(N + 1); for (let i = 0; i < N; i++) off[i + 1] = off[i] + deg[i];
  const fill = off.slice(0, N), eTo = new Int32Array(2 * NS), eSeg = new Int32Array(2 * NS), eFwd = new Uint8Array(2 * NS), costD = new Float32Array(2 * NS), costW = new Float32Array(2 * NS);
  for (let s = 0; s < NS; s++) {
    const a = segA[s], b = segB[s], L = segL[s];
    let e = fill[a]++; eTo[e] = b; eSeg[e] = s; eFwd[e] = 1; costD[e] = L * FD[s]; costW[e] = L * FW[s];
    e = fill[b]++; eTo[e] = a; eSeg[e] = s; eFwd[e] = 0; costD[e] = L * RD[s]; costW[e] = L * RW[s];
  }
  const Xa = Float64Array.from(X), Za = Float64Array.from(Z); X = Z = null;
  const jdeg = new Uint8Array(N); // distinct neighbours (junction = 3+)
  for (let i = 0; i < N; i++) { const seen = []; for (let e = off[i]; e < off[i + 1]; e++) if (!seen.includes(eTo[e])) seen.push(eTo[e]); jdeg[i] = Math.min(255, seen.length); }
  // ---- components per mode (undirected, over usable segments), weighted by length
  const comps = (FAC) => {
    const p = new Int32Array(N); for (let i = 0; i < N; i++) p[i] = i;
    const find = i => { while (p[i] !== i) { p[i] = p[p[i]]; i = p[i]; } return i; };
    for (let s = 0; s < NS; s++) if (FAC[s] !== Infinity) { const a = find(segA[s]), b = find(segB[s]); if (a !== b) p[a] = b; }
    const len = new Map(); let total = 0;
    for (let s = 0; s < NS; s++) if (FAC[s] !== Infinity) { const c = find(segA[s]); len.set(c, (len.get(c) || 0) + segL[s]); total += segL[s]; }
    let main = -1, ml = -1; for (const [c, l] of len) if (l > ml) { ml = l; main = c; }
    const comp = new Int32Array(N); for (let i = 0; i < N; i++) comp[i] = find(i);
    return { comp, main, share: total ? ml / total : 0, count: len.size };
  };
  const CD = comps(FD), CW = comps(FW);
  // ---- segment grid for projections
  const G = new Map(), GC = o.CELL;
  for (let s = 0; s < NS; s++) {
    const ax = Xa[segA[s]], az = Za[segA[s]], bx = Xa[segB[s]], bz = Za[segB[s]];
    for (let a = Math.floor(Math.min(ax, bx) / GC); a <= Math.floor(Math.max(ax, bx) / GC); a++) for (let b = Math.floor(Math.min(az, bz) / GC); b <= Math.floor(Math.max(az, bz) / GC); b++) {
      const kk = key2(a, b); let l = G.get(kk); if (!l) G.set(kk, l = []); l.push(s);
    }
  }
  const ms = (globalThis.performance || Date).now() - T0;
  return {
    N, NS, X: Xa, Z: Za, segA, segB, segR, segHA, segHB, segL, segCls, segLink, FD, RD, FW, RW, off, eTo, eSeg, eFwd, costD, costW, jdeg,
    drive: CD, walk: CW, grid: G, cell: GC, opts: o, M,
    work: { g: new Float64Array(N), from: new Int32Array(N), fromSeg: new Int32Array(N), seen: new Uint32Array(N), closed: new Uint32Array(N), stamp: 0, hf: new Float64Array(4096), hi: new Int32Array(4096) },
    stats: { nodes: N, segments: NS, joinedNode, joinedSplit, refusedLevel, mainShareDrive: CD.share, mainShareWalk: CW.share, componentsDrive: CD.count, componentsWalk: CW.count, buildMs: Math.round(ms) },
  };
}

// ================================================================ projection onto the nearest road segment
/** Nearest point on a usable segment: { s, t, x, z, d, h } or null. o: { mode, y (prefer that level), comp (component id) } */
export function projectToRoad(NG, x, z, o = {}) {
  const FAC = o.mode === 'walk' ? NG.FW : NG.FD, C = o.mode === 'walk' ? NG.walk.comp : NG.drive.comp, GC = NG.cell, y = o.y;
  let best = null, bc = Infinity;
  for (const R of [30, 120, 500, 2000]) {
    const seen = new Set();
    for (let a = Math.floor((x - R) / GC); a <= Math.floor((x + R) / GC); a++) for (let b = Math.floor((z - R) / GC); b <= Math.floor((z + R) / GC); b++) {
      const l = NG.grid.get(key2(a, b)); if (!l) continue;
      for (const s of l) {
        if (seen.has(s)) continue; seen.add(s);
        if (FAC[s] === Infinity) continue;
        if (o.comp !== undefined && C[NG.segA[s]] !== o.comp) continue;
        const A = NG.segA[s], B = NG.segB[s], ax = NG.X[A], az = NG.Z[A], dx = NG.X[B] - ax, dz = NG.Z[B] - az, l2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
        const h = NG.segHA[s] + (NG.segHB[s] - NG.segHA[s]) * t;
        const c = d + (y !== undefined && y !== null ? Math.max(0, Math.abs(h - y) - 1.5) * 4 : 0);
        if (c < bc) { bc = c; best = { s, t, x: px, z: pz, d, h }; }
      }
    }
    if (best && best.d <= R) break;
  }
  if (!best && o.comp === undefined) { // far outside the mapped roads: the nearest segment anywhere
    for (let s = 0; s < NG.NS; s++) {
      if (FAC[s] === Infinity) continue;
      const A = NG.segA[s], B = NG.segB[s], ax = NG.X[A], az = NG.Z[A], dx = NG.X[B] - ax, dz = NG.Z[B] - az, l2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
      if (d < bc) { bc = d; best = { s, t, x: px, z: pz, d, h: NG.segHA[s] + (NG.segHB[s] - NG.segHA[s]) * t }; }
    }
  }
  return best;
}

// the target's projection plus up to 5 more segments (other roads, the far carriageway) within 30 m of the nearest one
function targetCandidates(NG, x, z, best, o) {
  const FAC = o.mode === 'walk' ? NG.FW : NG.FD, C = o.mode === 'walk' ? NG.walk.comp : NG.drive.comp, GC = NG.cell, R = best.d + 30, out = [best], seen = new Set([best.s]);
  for (let a = Math.floor((x - R) / GC); a <= Math.floor((x + R) / GC); a++) for (let b = Math.floor((z - R) / GC); b <= Math.floor((z + R) / GC); b++) {
    const l = NG.grid.get(key2(a, b)); if (!l) continue;
    for (const s of l) {
      if (seen.has(s)) continue; seen.add(s);
      if (FAC[s] === Infinity || C[NG.segA[s]] !== o.comp) continue;
      const A = NG.segA[s], B = NG.segB[s], ax = NG.X[A], az = NG.Z[A], dx = NG.X[B] - ax, dz = NG.Z[B] - az, l2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
      const h = NG.segHA[s] + (NG.segHB[s] - NG.segHA[s]) * t;
      if (d > R || (o.y !== undefined && o.y !== null ? Math.abs(h - o.y) > 3 : Math.abs(h - best.h) > 3)) continue;
      out.push({ s, t, x: px, z: pz, d, h });
    }
  }
  out.sort((p, q) => p.d - q.d); return out.slice(0, 6);
}

// ================================================================ A*
function heapPush(W, n, f, i) {
  if (n >= W.hf.length) { const hf = new Float64Array(W.hf.length * 2), hi = new Int32Array(W.hi.length * 2); hf.set(W.hf); hi.set(W.hi); W.hf = hf; W.hi = hi; }
  const F = W.hf, I = W.hi; let c = n;
  while (c > 0) { const p = (c - 1) >> 1; if (F[p] <= f) break; F[c] = F[p]; I[c] = I[p]; c = p; }
  F[c] = f; I[c] = i; return n + 1;
}
function heapPop(W, n) { // removes the top (read it before calling); returns the new size
  const F = W.hf, I = W.hi; n--; if (n <= 0) return 0;
  const f = F[n], i = I[n]; let c = 0;
  for (;;) { let m = 2 * c + 1; if (m >= n) break; if (m + 1 < n && F[m + 1] < F[m]) m++; if (F[m] >= f) break; F[c] = F[m]; I[c] = I[m]; c = m; }
  F[c] = f; I[c] = i; return n;
}

/**
 * Route from (sx, sz) to (tx, tz). Returns { pts: [[x, z], ...], len, ys, turns, mode, start, end, ms } or null (empty graph).
 * pts starts at the player and ends at the target; in between it follows the roads (start/end are the projections).
 * turns: [{ s, x, z, ang (deg, + = right), type: 'left'|'right'|'slight-left'|'slight-right'|'uturn', road: [en, bn] | null }]
 */
export function findRoute(NG, sx, sz, tx, tz, opts = {}) {
  if (!NG || !NG.NS) return null;
  const T0 = (globalThis.performance || Date).now();
  const mode = opts.mode === 'walk' ? 'walk' : 'drive', CO = mode === 'walk' ? NG.walk : NG.drive;
  const FF = mode === 'walk' ? NG.FW : NG.FD, RF = mode === 'walk' ? NG.RW : NG.RD, cost = mode === 'walk' ? NG.costW : NG.costD;
  let ps = projectToRoad(NG, sx, sz, { mode, y: opts.y }), pt = projectToRoad(NG, tx, tz, { mode, y: opts.ty });
  if (!ps || !pt) return null;
  if (CO.comp[NG.segA[ps.s]] !== CO.comp[NG.segA[pt.s]]) { // different islands: both onto the main network
    if (CO.comp[NG.segA[ps.s]] !== CO.main) ps = projectToRoad(NG, sx, sz, { mode, y: opts.y, comp: CO.main }) || ps;
    if (CO.comp[NG.segA[pt.s]] !== CO.main) pt = projectToRoad(NG, tx, tz, { mode, y: opts.ty, comp: CO.main }) || pt;
  }
  const { X, Z, segA, segB, segL, off, eTo, eSeg } = NG, W = NG.work;
  const minF = mode === 'walk' ? Math.min(...NG.opts.WALK) : Math.min(...NG.opts.DRIVE);
  W.stamp = (W.stamp + 1) >>> 0; if (W.stamp === 0) { W.seen.fill(0); W.closed.fill(0); W.stamp = 1; }
  const st = W.stamp, g = W.g, from = W.from, fromSeg = W.fromSeg, seen = W.seen, closed = W.closed;
  const fac = (s, fwd) => fwd ? FF[s] : RF[s];
  // start: the projection, to both ends of its segment (reverse = towards A)
  const s0 = ps.s, A0 = segA[s0], B0 = segB[s0], L0 = segL[s0];
  let uA = 0, uB = 0;
  if (mode === 'drive' && opts.dir && (opts.dir.x || opts.dir.z)) {
    const ux = (X[B0] - X[A0]) / L0, uz = (Z[B0] - Z[A0]) / L0, dl = Math.hypot(opts.dir.x, opts.dir.z), dot = (ux * opts.dir.x + uz * opts.dir.z) / dl, pen = opts.uturn ?? NG.opts.UTURN;
    if (dot > 0.3) uA = pen; else if (dot < -0.3) uB = pen;
  }
  const cA = ps.t * L0 * fac(s0, false) + uA, cB = (1 - ps.t) * L0 * fac(s0, true) + uB;
  // goal: the target projection, plus the other roads within 30 m of it (a target beside a divided road can be reached
  // from either carriageway: no loop to come back down the far one), each from both ends of its segment
  const cands = targetCandidates(NG, tx, tz, pt, { mode, y: opts.ty, comp: CO.comp[NG.segA[pt.s]] });
  const goal = new Map(); let Dmax = 0;
  const addGoal = (node, c, k) => { const q = goal.get(node); if (!q || c < q.c) goal.set(node, { c, k }); };
  cands.forEach((q, k) => {
    const L1 = segL[q.s], ex = Math.max(0, q.d - pt.d) * 2; Dmax = Math.max(Dmax, Math.hypot(q.x - tx, q.z - tz));
    addGoal(segA[q.s], q.t * L1 * fac(q.s, true) + ex, k); addGoal(segB[q.s], (1 - q.t) * L1 * fac(q.s, false) + ex, k);
  });
  const h = i => Math.max(0, Math.hypot(X[i] - tx, Z[i] - tz) - Dmax) * minF;
  let best = Infinity, bestEnd = -1, bestK = 0;
  cands.forEach((q, k) => {
    if (q.s !== s0) return;
    const fwd = q.t >= ps.t, c = Math.abs(q.t - ps.t) * L0 * fac(s0, fwd) + (q.t !== ps.t ? (fwd ? uB : uA) : 0) + Math.max(0, q.d - pt.d) * 2;
    if (c < best) { best = c; bestEnd = -2; bestK = k; }
  });
  let n = 0;
  const relax = (j, gj, i, s) => { if (gj === Infinity) return; if (seen[j] !== st || gj < g[j]) { seen[j] = st; g[j] = gj; from[j] = i; fromSeg[j] = s; n = heapPush(W, n, gj + h(j), j); } };
  relax(A0, cA, -1, s0); relax(B0, cB, -1, s0);
  let expanded = 0;
  while (n > 0) {
    const f = W.hf[0], i = W.hi[0]; n = heapPop(W, n);
    if (f >= best) break;
    if (closed[i] === st) continue; closed[i] = st; expanded++;
    const gi = g[i], gq = goal.get(i);
    if (gq && gi + gq.c < best) { best = gi + gq.c; bestEnd = i; bestK = gq.k; }
    for (let e = off[i], e1 = off[i + 1]; e < e1; e++) { const j = eTo[e]; if (closed[j] === st) continue; const c = cost[e]; if (c === Infinity) continue; relax(j, gi + c, i, eSeg[e]); }
  }
  pt = cands[bestK]; const s1 = pt.s;
  // ---- path: player, start projection, nodes, target projection, target
  const P = [], Y = [], J = [], RD = [], KP = [];
  const add = (x, z, y, j, rd, kp = 0) => { const q = P.length; if (q && Math.hypot(P[q - 1][0] - x, P[q - 1][1] - z) < 0.3) { J[q - 1] = J[q - 1] || j; KP[q - 1] = KP[q - 1] || kp; return; } P.push([x, z]); Y.push(y); J.push(j); RD.push(rd); KP.push(kp); };
  add(sx, sz, opts.y ?? ps.h, 0, -1, 1);
  add(ps.x, ps.z, ps.h, 0, NG.segR[s0], 1);
  if (bestEnd >= 0) {
    const chain = []; for (let i = bestEnd; i >= 0; i = from[i]) chain.push(i);
    chain.reverse();
    for (let k = 0; k < chain.length; k++) {
      const i = chain[k], s = fromSeg[i], y = segA[s] === i ? NG.segHA[s] : NG.segHB[s];
      const outS = k + 1 < chain.length ? fromSeg[chain[k + 1]] : s1;
      add(X[i], Z[i], y, NG.jdeg[i] >= 3 ? 1 : 0, NG.segR[outS]);
    }
  }
  add(pt.x, pt.z, pt.h, 0, NG.segR[s1], 1);
  add(tx, tz, opts.ty ?? pt.h, 0, -1, 1);
  if (P.length === 1) { P.push([tx, tz]); Y.push(Y[0]); J.push(0); RD.push(-1); KP.push(1); }
  // ---- turns (on the full path), then simplify keeping them
  const S = [0]; for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const at = s => { // point at arc length s
    s = clamp(s, 0, S[S.length - 1]); let lo = 0, hi = S.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; }
    const L = S[hi] - S[lo] || 1, u = (s - S[lo]) / L; return [P[lo][0] + (P[hi][0] - P[lo][0]) * u, P[lo][1] + (P[hi][1] - P[lo][1]) * u];
  };
  const turnAt = new Map(); let lastTurn = null;
  for (let i = 2; i < P.length - 2; i++) {
    if (!J[i]) continue;
    const a = at(S[i] - 15), b = at(S[i] + 15), ix = P[i][0] - a[0], iz = P[i][1] - a[1], ox = b[0] - P[i][0], oz = b[1] - P[i][1];
    if (Math.hypot(ix, iz) < 2 || Math.hypot(ox, oz) < 2) continue;
    const ang = Math.atan2(ix * oz - iz * ox, ix * ox + iz * oz) * 180 / Math.PI, aa = Math.abs(ang);
    if (aa < 30) continue;
    const type = aa > 150 ? 'uturn' : aa < 60 ? (ang > 0 ? 'slight-right' : 'slight-left') : ang > 0 ? 'right' : 'left';
    if (lastTurn && S[i] - lastTurn.s < 25 && Math.sign(lastTurn.ang) === Math.sign(ang)) continue; // twin carriageways: one turn
    if (lastTurn && S[i] - lastTurn.s < 45 && Math.sign(lastTurn.ang) !== Math.sign(ang) && Math.abs(lastTurn.ang + ang) < 30 && aa < 60 && Math.abs(lastTurn.ang) < 60) { turnAt.delete(lastTurn.k); lastTurn = null; continue; } // a jog (roundabout, offset junction): straight on
    const ni = RD[i] >= 0 && NG.M.roadInfo ? NG.M.roadInfo[RD[i]][3] : -1, nm = ni >= 0 && NG.M.roadNames ? NG.M.roadNames[ni] : null;
    lastTurn = { s: S[i], ang, type, road: nm ? [nm[0], nm[1] || ''] : null, k: i }; turnAt.set(i, lastTurn);
  }
  const keep = [0];
  for (let i = 1; i < P.length - 1; i++) {
    if (turnAt.has(i) || (KP[i] && (i === 1 || i === P.length - 2))) { keep.push(i); continue; } // the road projections stay
    const a = P[keep[keep.length - 1]], b = P[i + 1], c = P[i], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    const dev = L < 1e-6 ? Math.hypot(c[0] - a[0], c[1] - a[1]) : Math.abs((c[0] - a[0]) * dz - (c[1] - a[1]) * dx) / L;
    const ya = Y[keep[keep.length - 1]], yb = Y[i + 1], u = L < 1e-6 ? 0 : clamp(((c[0] - a[0]) * dx + (c[1] - a[1]) * dz) / (L * L), 0, 1);
    if (dev > 0.3 || Math.abs(Y[i] - (ya + (yb - ya) * u)) > 0.3) keep.push(i);
  }
  keep.push(P.length - 1);
  const pts = [], ys = [], turns = []; let len = 0;
  for (let k = 0; k < keep.length; k++) {
    const i = keep[k]; if (k) len += Math.hypot(P[i][0] - pts[k - 1][0], P[i][1] - pts[k - 1][1]);
    pts.push(P[i]); ys.push(Y[i]);
    const tn = turnAt.get(i); if (tn) turns.push({ s: len, ang: tn.ang, type: tn.type, road: tn.road, i: k, x: P[i][0], z: P[i][1] });
  }
  return {
    pts, len, ys, turns, mode, start: { x: ps.x, z: ps.z, d: ps.d }, end: { x: pt.x, z: pt.z, d: pt.d },
    cost: best, expanded, ms: (globalThis.performance || Date).now() - T0,
  };
}

// ================================================================ guidance along a route
/**
 * Where the player is on `route`: { s (m along it), off (m from it), ahead: { x, z } (look-ahead point), next (turn | null),
 * distNext, remaining, arrive (true when no turn is left) }. Keeps a small search hint on the route object.
 */
export function routeGuide(route, px, pz, o = {}) {
  if (!route || !route.pts || route.pts.length < 2) return null;
  const P = route.pts; let S = route._S;
  if (!S) { S = route._S = [0]; for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); route._gi = 0; }
  const scan = (i0, i1) => {
    let bd = Infinity, bi = 0, bt = 0;
    for (let i = Math.max(0, i0); i < Math.min(P.length - 1, i1); i++) {
      const ax = P[i][0], az = P[i][1], dx = P[i + 1][0] - ax, dz = P[i + 1][1] - az, l2 = dx * dx + dz * dz || 1;
      const t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1), d = Math.hypot(ax + dx * t - px, az + dz * t - pz);
      if (d < bd - 1e-6) { bd = d; bi = i; bt = t; }
    }
    return { d: bd, i: bi, t: bt };
  };
  let q = scan(route._gi - 3, route._gi + 60);
  if (q.d > 25) { const w = scan(0, P.length); if (w.d < q.d - 5) q = w; }
  route._gi = q.i;
  const s = S[q.i] + (S[q.i + 1] - S[q.i]) * q.t, total = S[S.length - 1];
  const at = u => { u = clamp(u, 0, total); let i = q.i; while (i < P.length - 2 && S[i + 1] < u) i++; const L = S[i + 1] - S[i] || 1, f = clamp((u - S[i]) / L, 0, 1); return { x: P[i][0] + (P[i + 1][0] - P[i][0]) * f, z: P[i][1] + (P[i + 1][1] - P[i][1]) * f }; };
  const look = o.ahead ?? 25, here = at(s);
  const ahead = q.d > 40 ? here : at(s + look);
  const next = (route.turns || []).find(t => t.s > s - 3) || null;
  return { s, off: q.d, ahead, here, next, distNext: next ? Math.max(0, next.s - s) : total - s, remaining: Math.max(0, total - s), arrive: !next };
}

// ================================================================ on-screen guidance (DOM)
const fmtDist = m => m >= 1000 ? digits((m / 1000).toFixed(m >= 10000 ? 0 : 1)) + ' ' + pick('km', 'কিমি') : digits(Math.round(m)) + ' ' + pick('m', 'মি');
const roundD = m => m < 100 ? Math.max(10, Math.round(m / 10) * 10) : m < 1000 ? Math.round(m / 50) * 50 : Math.round(m / 100) * 100;
const TURN_TXT = {
  left: ['Turn left', 'বাঁয়ে ঘুরুন'], right: ['Turn right', 'ডানে ঘুরুন'], 'slight-left': ['Bear left', 'হালকা বাঁয়ে যান'],
  'slight-right': ['Bear right', 'হালকা ডানে যান'], uturn: ['Make a U-turn', 'ইউ-টার্ন নিন'],
};
const ICON = { // 24x24 strokes
  left: 'M15 20v-7a3 3 0 0 0-3-3H6m4-4-4 4 4 4', right: 'M9 20v-7a3 3 0 0 1 3-3h6m-4-4 4 4-4 4',
  'slight-left': 'M15 20v-6l-6-6m0 5V8h5', 'slight-right': 'M9 20v-6l6-6m0 5V8h-5',
  uturn: 'M8 20V9a4 4 0 0 1 8 0v5m-4-3 4 4 4-4', straight: 'M12 20V5m-5 5 5-5 5 5', arrive: 'M12 21s-6-6-6-11a6 6 0 0 1 12 0c0 5-6 11-6 11zm0-9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
};
const NAV_CSS = `
.nav-hud{position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:3;display:flex;align-items:center;gap:10px;padding:5px 16px 5px 6px;
  background:rgba(14,15,34,.72);border:1px solid rgba(246,185,59,.55);border-radius:999px;box-shadow:0 4px 16px rgba(0,0,0,.35);color:#fff;
  font:600 15px/1.25 "Hind Siliguri",system-ui,sans-serif;pointer-events:none;-webkit-user-select:none;user-select:none;max-width:min(560px,calc(100vw - 500px));min-width:0;transition:opacity .3s}
.nav-hud.nav-off{opacity:0}
.nav-dial{flex:none;width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,.08);border:2px solid rgba(246,185,59,.8);display:grid;place-items:center}
.nav-chev{width:30px;height:30px;display:block;will-change:transform}
.nav-chev path{fill:#f6b93b;stroke:#fff;stroke-width:1.6;stroke-linejoin:round}
.nav-txt{min-width:0;display:flex;flex-direction:column}
.nav-main{display:flex;align-items:center;gap:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nav-main svg{flex:none;width:20px;height:20px;fill:none;stroke:#f6b93b;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.nav-main span{overflow:hidden;text-overflow:ellipsis}
.nav-sub{font-weight:400;font-size:13px;opacity:.82;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nav-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
body.incarfp .nav-hud{top:86px}
@media (max-width:900px){.nav-hud{top:auto;bottom:calc(22% + 52px);max-width:calc(100vw - 24px)}}
`;
/**
 * createNavHud(root = document.body) -> { el, update(state), setVisible(on), destroy() }
 * state: { px, pz, dir: { x, z } (camera forward) or yaw (three.js yaw: forward = (-sin, -cos)), route, target: { x, z },
 *          label (target name), dt (s, optional) }. No target: the HUD hides itself.
 */
export function createNavHud(root = document.body, opts = {}) {
  const doc = root.ownerDocument || document, ns = 'http://www.w3.org/2000/svg';
  const style = doc.createElement('style'); style.textContent = NAV_CSS + (opts.css || ''); doc.head.appendChild(style);
  const el = doc.createElement('div'); el.className = 'nav-hud nav-off'; el.setAttribute('aria-hidden', 'false');
  const dial = doc.createElement('div'); dial.className = 'nav-dial';
  const chev = doc.createElementNS(ns, 'svg'); chev.setAttribute('class', 'nav-chev'); chev.setAttribute('viewBox', '-16 -16 32 32');
  const cp = doc.createElementNS(ns, 'path'); cp.setAttribute('d', 'M0 -13 L10 10 L0 4.5 L-10 10 Z'); chev.appendChild(cp); dial.appendChild(chev);
  const txt = doc.createElement('div'); txt.className = 'nav-txt';
  const main = doc.createElement('div'); main.className = 'nav-main';
  const ic = doc.createElementNS(ns, 'svg'); ic.setAttribute('viewBox', '0 0 24 24'); const ip = doc.createElementNS(ns, 'path'); ic.appendChild(ip);
  const mainT = doc.createElement('span'); main.append(ic, mainT);
  const sub = doc.createElement('div'); sub.className = 'nav-sub';
  const sr = doc.createElement('div'); sr.className = 'nav-sr'; sr.setAttribute('role', 'status'); sr.setAttribute('aria-live', 'polite');
  txt.append(main, sub); el.append(dial, txt, sr); root.appendChild(el);
  let ang = 0, shown = false, forced = true, lastT = 0, cache = { m: '', s: '', i: '', a: '' };
  const set = (k, node, v, prop = 'textContent') => { if (cache[k] !== v) { cache[k] = v; if (prop === 'd') node.setAttribute('d', v); else node[prop] = v; } };
  function setVisible(on) { forced = !!on; apply(); }
  function apply() { const on = shown && forced; el.classList.toggle('nav-off', !on); }
  function update(s = {}) {
    const now = (globalThis.performance || Date).now(), dt = s.dt ?? Math.min(0.1, lastT ? (now - lastT) / 1000 : 0.016); lastT = now;
    const tg = s.target, route = s.route;
    shown = !!(tg || route); apply(); if (!shown) return null;
    const px = s.px, pz = s.pz;
    let fx, fz; if (s.dir) { fx = s.dir.x; fz = s.dir.z; } else { const y = s.yaw || 0; fx = -Math.sin(y); fz = -Math.cos(y); }
    const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
    const gd = route ? routeGuide(route, px, pz) : null;
    let aim = tg ? { x: tg.x, z: tg.z } : null, mTxt, sTxt, icon = 'straight';
    const total = gd ? gd.remaining : tg ? Math.hypot(tg.x - px, tg.z - pz) : 0;
    const lbl = s.label ? s.label + ' · ' : '';
    if (gd && gd.off <= 40) {
      aim = gd.ahead;
      const t = gd.next;
      if (gd.remaining < 12) { mTxt = pick('You have arrived', 'আপনি পৌঁছে গেছেন'); icon = 'arrive'; }
      else if (t && gd.distNext < 600) {
        const tt = TURN_TXT[t.type] || TURN_TXT.left; icon = t.type;
        mTxt = gd.distNext < 15 ? pick(tt[0] + ' now', 'এখনই ' + tt[1]) : pick(`${tt[0]} in ${fmtDist(roundD(gd.distNext))}`, `${fmtDist(roundD(gd.distNext))} পরে ${tt[1]}`);
        if (t.road && (t.road[0] || t.road[1])) mTxt += pick(' onto ' + t.road[0], ' · ' + (t.road[1] || t.road[0]));
      } else if (t) mTxt = pick(`Continue ${fmtDist(roundD(gd.distNext))}`, `${fmtDist(roundD(gd.distNext))} সোজা চলুন`);
      else { mTxt = pick(`Arrive in ${fmtDist(roundD(gd.remaining))}`, `${fmtDist(roundD(gd.remaining))} পরে গন্তব্য`); icon = 'arrive'; }
      sTxt = lbl + fmtDist(roundD(total));
    } else if (gd) { // off the route: steer back to it
      aim = gd.here; mTxt = pick(`Back to the route · ${fmtDist(roundD(gd.off))}`, `পথে ফিরুন · ${fmtDist(roundD(gd.off))}`); sTxt = lbl + fmtDist(roundD(total));
    } else { mTxt = (s.label || pick('Destination', 'গন্তব্য')); sTxt = fmtDist(roundD(total)); }
    if (aim) {
      const vx = aim.x - px, vz = aim.z - pz;
      if (Math.hypot(vx, vz) > 0.5) {
        const rel = Math.atan2(vx * -fz + vz * fx, vx * fx + vz * fz); // + = to the right
        let d = rel - ang; d -= Math.round(d / TAU) * TAU; ang += d * (1 - Math.exp(-dt * 9));
        ang -= Math.round(ang / TAU) * TAU;
      }
    }
    chev.style.transform = `rotate(${(ang * 180 / Math.PI).toFixed(1)}deg)`;
    set('m', mainT, mTxt); set('s', sub, sTxt); set('i', ip, ICON[icon] || ICON.straight, 'd');
    const ak = icon === 'straight' ? '' : icon + ':' + (gd && gd.next ? Math.round(gd.next.s) : ''); // announce each maneuver once, not every distance tick
    if (ak && ak !== cache.a) { cache.a = ak; sr.textContent = mTxt; }
    return gd;
  }
  function destroy() { el.remove(); style.remove(); }
  return { el, update, setVisible, destroy, get angle() { return ang; } };
}

// ================================================================ the road strip (three.js)
const STRIP_VS = `
attribute vec2 sv;
varying vec2 vS;
varying float vDist;
void main() {
  vS = sv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDist = distance(wp.xyz, cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const STRIP_FS = `
uniform vec3 uColor;
uniform float uTime, uFrom, uAlpha, uFar;
varying vec2 vS;
varying float vDist;
void main() {
  float s = vS.x, av = abs(vS.y);
  if (s < uFrom - 3.0) discard;
  float chevP = fract((s + av * 1.6) / 5.0 - uTime * 0.55);           // 5 m period, chevrons run forward at ~2.75 m/s
  float chev = smoothstep(0.0, 0.05, chevP) * (1.0 - smoothstep(0.30, 0.36, chevP));
  chev *= 1.0 - smoothstep(0.62, 0.7, av);
  float edge = smoothstep(0.80, 0.88, av) * (1.0 - smoothstep(0.97, 1.0, av));
  float hi = max(chev, edge);
  vec3 col = mix(vec3(0.05, 0.06, 0.16), uColor, hi);
  float a = mix(0.5, 1.0, hi);
  a *= smoothstep(uFrom - 3.0, uFrom + 5.0, s) * (1.0 - smoothstep(uFar * 0.6, uFar, vDist));
  gl_FragColor = vec4(col, a * uAlpha);
}`;
/**
 * makeGpsStrip(THREE, { width = 2.2, maxLen = 1500, lift = 0.24, heightAt(x, z, y), far = 420, colors })
 *  -> { mesh, setRoute(route), update(dt, s = 0), setOpacity(a), dispose() }
 * One preallocated mesh (no per-route allocations), one draw call. setRoute rebuilds the vertices (only when the route
 * changes); update(dt, s) animates the chevrons (a uniform) and hides the strip behind the player (s = metres along the
 * route, from routeGuide). Heights follow route.ys (deck heights), corrected by heightAt when given (roads.heightAt).
 */
export function makeGpsStrip(THREE, o = {}) {
  const W = (o.width ?? 2.2) / 2, MAXLEN = o.maxLen ?? 1500, LIFT = o.lift ?? 0.24, CAP = o.cap ?? 1200;
  const COLORS = { pin: 0xe8317a, obj: 0xf6b93b, ...(o.colors || {}) };
  const pos = new Float32Array(CAP * 2 * 3), sv = new Float32Array(CAP * 2 * 2), idx = new Uint16Array((CAP - 1) * 6);
  for (let i = 0; i < CAP - 1; i++) { const a = 2 * i; idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6); }
  const geo = new THREE.BufferGeometry();
  const pA = new THREE.BufferAttribute(pos, 3), sA = new THREE.BufferAttribute(sv, 2);
  pA.setUsage?.(THREE.DynamicDrawUsage); sA.setUsage?.(THREE.DynamicDrawUsage);
  geo.setAttribute('position', pA); geo.setAttribute('sv', sA); geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.setDrawRange?.(0, 0);
  const uni = { uColor: { value: new THREE.Color(COLORS.obj) }, uTime: { value: 0 }, uFrom: { value: -1e6 }, uAlpha: { value: 1 }, uFar: { value: o.far ?? 420 } };
  const mat = new THREE.ShaderMaterial({ uniforms: uni, vertexShader: STRIP_VS, fragmentShader: STRIP_FS, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8, fog: false });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.visible = false; mesh.name = 'gpsStrip';
  let nPts = 0, routeRef = null;
  function setRoute(route) {
    routeRef = route || null;
    if (!route || !route.pts || route.pts.length < 2) { nPts = 0; geo.setDrawRange?.(0, 0); mesh.visible = false; return 0; }
    uni.uColor.value.setHex?.(route.pin ? COLORS.pin : COLORS.obj);
    // resample: every route vertex plus a point every 5 m (so heights follow ramps)
    const P = route.pts, Y = route.ys || [], S = [], X = [], Z = [], H = [];
    let acc = 0;
    for (let i = 0; i < P.length && S.length < CAP; i++) {
      if (i) {
        const a = P[i - 1], b = P[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.05) continue;
        const n = Math.max(1, Math.ceil(l / 5)), ya = Y[i - 1] ?? 0, yb = Y[i] ?? 0;
        for (let k = 1; k <= n && S.length < CAP; k++) { const u = k / n; X.push(a[0] + (b[0] - a[0]) * u); Z.push(a[1] + (b[1] - a[1]) * u); H.push(ya + (yb - ya) * u); S.push(acc + l * u); }
        acc += l;
      } else { X.push(P[0][0]); Z.push(P[0][1]); H.push(Y[0] ?? 0); S.push(0); }
      if (acc > MAXLEN) break;
    }
    const n = S.length;
    for (let i = 0; i < n; i++) {
      // mitred normal (left of travel), limited to 2x on sharp corners
      const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
      let ax = X[i] - X[i0], az = Z[i] - Z[i0], bx = X[i1] - X[i], bz = Z[i1] - Z[i];
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      if (la > 1e-6) { ax /= la; az /= la; } else { ax = bx / (lb || 1); az = bz / (lb || 1); }
      if (lb > 1e-6) { bx /= lb; bz /= lb; } else { bx = ax; bz = az; }
      let tx = ax + bx, tz = az + bz; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const nx = tz, nz = -tx, m = Math.min(2, 1 / Math.max(0.5, tx * bx + tz * bz));
      let y = H[i];
      if (o.heightAt) { const hy = o.heightAt(X[i], Z[i], y + 1.5); if (Number.isFinite(hy)) y = hy; }
      y += LIFT;
      const k = i * 6; pos[k] = X[i] + nx * W * m; pos[k + 1] = y; pos[k + 2] = Z[i] + nz * W * m; pos[k + 3] = X[i] - nx * W * m; pos[k + 4] = y; pos[k + 5] = Z[i] - nz * W * m;
      const q = i * 4; sv[q] = S[i]; sv[q + 1] = 1; sv[q + 2] = S[i]; sv[q + 3] = -1;
    }
    nPts = n; pA.needsUpdate = true; sA.needsUpdate = true;
    if (pA.clearUpdateRanges) { pA.clearUpdateRanges(); pA.addUpdateRange(0, n * 6); sA.clearUpdateRanges(); sA.addUpdateRange(0, n * 4); }
    geo.setDrawRange?.(0, Math.max(0, n - 1) * 6); mesh.visible = n > 1; uni.uFrom.value = -1e6;
    return n;
  }
  function update(dt = 0, s) { uni.uTime.value = (uni.uTime.value + dt) % 1000; if (s !== undefined && s !== null) uni.uFrom.value = s; }
  function setOpacity(a) { uni.uAlpha.value = a; }
  function dispose() { geo.dispose(); mat.dispose(); }
  return { mesh, setRoute, update, setOpacity, dispose, get count() { return nPts; }, get route() { return routeRef; }, uniforms: uni };
}
