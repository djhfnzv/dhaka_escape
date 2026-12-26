// node game/dev/audit_world.mjs [--out docs/audit]
// Structural audit of the streamed world (Phase 1 of docs/Dhaka_Open_World_Environment_Audit_Handoff.md): what the
// player actually gets after the game's own clean-up, checked over the whole city in Node, no browser.
//
// It builds what main.js builds at start-up (roads.js in lazy mode, the metro, the road graph, street props), reads every
// building tile, removes the buildings the game removes (buildingskip.js, the same module main.js uses: road core and lane rules;
// metro stations; buildings inside Lalbagh Fort), then reports:
//   BLD  a kept building over a ground carriageway: the free width left, where, which building (stable id)
//   BAR  a railing / median barrier (roads.js BAR) crossing another road's carriageway
//   KRB  a raised pavement or kerb strip (roads.js PAV) crossing another road's carriageway
//   PRP  a solid street prop (streetprops.js) standing on a carriageway
//   DED  a drivable way end stopping 1.5-10 m short of another road at its level (likely an unjoined junction)
//   ISL  a drivable piece cut off from the main network (not reachable by car)
//   WID  a width jump where one way continues into the next (same class, nearly straight on)
//   OVL  overlapping elevated structures that roads.js could not fix (its own clash report)
// Output: <out>/world_audit.json (every defect) and <out>/WORLD_AUDIT.md (summary and the worst of each kind).
// Defect ids are stable for the same data (category + rounded position), so a re-run after a fix shows what is gone.
import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { THREE, stubScene } from './test/three_stub.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const GAME = join(ROOT, 'game');
const OUT = join(ROOT, process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'docs/audit');
const imp = f => import(pathToFileURL(join(GAME, f)).href);
const T0 = Date.now(), lap = m => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)} s] ${m}`);

const M = JSON.parse(fs.readFileSync(join(GAME, 'world', 'base.json'), 'utf8'));
const MAN = JSON.parse(fs.readFileSync(join(GAME, 'world', 'manifest.json'), 'utf8'));
const { inLalbaghFort } = await imp('landmarks.js');
const { createRoadsAsync } = await imp('roads.js');
const { createMetroAsync } = await imp('metro.js');
const { buildRoadGraph } = await imp('nav.js');
const { buildStreetPropData, PT, PT_NAMES } = await imp('streetprops.js');
const { createRoadBuildingSkip, createSkipList, ringHas } = await imp('buildingskip.js');
const SKIPF = join(GAME, 'world', 'skip_buildings.json'), skipListed = createSkipList(fs.existsSync(SKIPF) ? JSON.parse(fs.readFileSync(SKIPF, 'utf8')) : null);

// ---- main.js start-up edits to the map that change what is a road (Lalbagh Fort garden paths become footpaths)
for (let i = 0; i < M.roads.length; i++) {
  const r = M.roads[i], f = M.roadInfo[i]; if (f[0] < 5 || f[0] > 6 || M.roadH[i]) continue;
  let all = true; for (let k = 1; k < r.length; k += 2) if (!inLalbaghFort(r[k], r[k + 1], 2)) { all = false; break; }
  if (all) f[0] = 7;
}
// (not mirrored: main.js raiseLakeBridges lifts Dhanmondi Lake's bridges onto decks; they are footways and minor bridges)

const roads = await createRoadsAsync({ THREE, scene: stubScene(), M, lazy: true, createCanvas: () => ({}) });
lap('roads built');
const metro = await createMetroAsync({ THREE, scene: stubScene(), M, roads, createCanvas: () => ({}) });
lap('metro built');
const RR = roads.debug.roads, NRR = RR.PX.length;
const nameOf = i => { const f = M.roadInfo[RR.ORIG[i]], n = f ? f[3] : -1; const e = n >= 0 && M.roadNames[n]; return e ? e[0] : ''; };
const CLSN = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'service', 'footway', 'construction'];
const r1 = v => Math.round(v * 10) / 10;

// ---- ground carriageways (cls 0-6, no decks, no tunnels) as segments in a grid, for "which roads are here?"
const SC = 20, sgrid = new Map(), SK = (a, b) => (a + 32768) * 65536 + (b + 32768);
const segs = []; // [road, k, ax, az, dx, dz, len, hw]
for (let i = 0; i < NRR; i++) {
  if (RR.CLS[i] > 6 || RR.PH[i] || (RR.FL[i] & 8)) continue;
  const P = RR.PX[i], hw = RR.W[i] / 2;
  for (let k = 0; k + 3 < P.length; k += 2) {
    const ax = P[k], az = P[k + 1], dx = P[k + 2] - ax, dz = P[k + 3] - az, l = Math.hypot(dx, dz); if (l < 1e-3) continue;
    const s = segs.length; segs.push([i, k, ax, az, dx / l, dz / l, l, hw]);
    const m = hw + 1;
    for (let a = Math.floor((Math.min(ax, ax + dx) - m) / SC); a <= Math.floor((Math.max(ax, ax + dx) + m) / SC); a++)
      for (let b = Math.floor((Math.min(az, az + dz) - m) / SC); b <= Math.floor((Math.max(az, az + dz) + m) / SC); b++) {
        const key = SK(a, b); let L = sgrid.get(key); if (!L) sgrid.set(key, L = []); L.push(s);
      }
  }
}
// roads whose carriageway covers (x, z): [{ s, d (signed offset from the centreline), hw, ux, uz, road }]
function carriagewaysAt(x, z, inset = 0) {
  const L = sgrid.get(SK(Math.floor(x / SC), Math.floor(z / SC))), out = []; if (!L) return out;
  for (const s of L) {
    const [road, , ax, az, ux, uz, l, hw] = segs[s], t = (x - ax) * ux + (z - az) * uz; if (t < 0 || t > l) continue;
    const d = -(x - ax) * uz + (z - az) * ux; if (Math.abs(d) <= hw - inset) out.push({ s, d, hw, ux, uz, road });
  }
  return out;
}
lap(`${segs.length} carriageway segments indexed`);

// ---- the game's own rule for buildings in the way of a road (buildingskip.js, shared with main.js)
const { roadInBuilding } = createRoadBuildingSkip(RR);

// ---- buildings: read every tile, keep what the game keeps
const T = MAN.tileSize, total = MAN.tiles.reduce((s, t) => s + t[2], 0);
const bOff = new Int32Array(total + 1), bH = new Float32Array(total), bSid = new Uint32Array(total), bBox = new Float32Array(total * 4), bKeep = new Uint8Array(total);
let pool = new Float32Array(total * 14), nb = 0, nv = 0;
const skipWhy = { list: 0, road: 0, metro: 0, fort: 0 };
for (const [ix, iz] of MAN.tiles) {
  const buf = fs.readFileSync(join(GAME, 'world', 'b', `${ix}_${iz}.bin`)), dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const n = dv.getUint32(4, true), X0 = dv.getFloat32(8, true), Z0 = dv.getFloat32(12, true); let o = 16;
  for (let r = 0; r < n; r++) {
    const hd = dv.getUint16(o, true), sid = dv.getUint32(o + 4, true), k = dv.getUint16(o + 8, true); o += 10;
    if (nv + 2 * k > pool.length) { const p2 = new Float32Array(pool.length * 1.5 | 0); p2.set(pool); pool = p2; }
    bOff[nb] = nv; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let j = 0; j < k; j++) { const x = X0 + dv.getInt16(o, true) / 10, z = Z0 + dv.getInt16(o + 2, true) / 10; o += 4; pool[nv++] = x; pool[nv++] = z; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    bH[nb] = hd / 10; bSid[nb] = sid; bBox.set([x0, z0, x1, z1], nb * 4);
    const ring = pool.subarray(bOff[nb], nv);
    let cx = 0, cz = 0; for (let j = 0; j < k; j++) { cx += ring[2 * j] / k; cz += ring[2 * j + 1] / k; }
    let keep = true;
    if (skipListed.has(ring, sid)) { keep = false; skipWhy.list++; }
    else if (inLalbaghFort(cx, cz, 2.2)) { keep = false; skipWhy.fort++; }
    else if (metro.skipRing(ring, bH[nb])) { keep = false; skipWhy.metro++; }
    else if (roadInBuilding(ring, bH[nb])) { keep = false; skipWhy.road++; }
    bKeep[nb] = keep ? 1 : 0; nb++;
  }
}
bOff[nb] = nv;
lap(`${nb} buildings read; removed by the game: ${JSON.stringify(skipWhy)}`);
const BC = 25, bgrid = new Map();
for (let b = 0; b < nb; b++) if (bKeep[b]) {
  const o = b * 4;
  for (let a = Math.floor(bBox[o] / BC); a <= Math.floor(bBox[o + 2] / BC); a++) for (let c = Math.floor(bBox[o + 1] / BC); c <= Math.floor(bBox[o + 3] / BC); c++) {
    const key = SK(a, c); let L = bgrid.get(key); if (!L) bgrid.set(key, L = []); L.push(b);
  }
}
const buildingAt = (x, z) => {
  const L = bgrid.get(SK(Math.floor(x / BC), Math.floor(z / BC))); if (!L) return -1;
  for (const b of L) { const o = b * 4; if (x < bBox[o] || x > bBox[o + 2] || z < bBox[o + 1] || z > bBox[o + 3]) continue; if (ringHas(pool, x, z, bOff[b], (bOff[b + 1] - bOff[b]) / 2)) return b; }
  return -1;
};

// ---- defects
const defects = [];
const add = (cat, sev, x, z, o) => defects.push({ id: `${cat}-${Math.round(x)}_${Math.round(z)}`, cat, sev, x: r1(x), z: r1(z), ...o });
const SEV = { P0: 'blocks driving or walking', P1: 'narrows or breaks a route', P2: 'visual or minor' };

// how many ways share each vertex (a way end no other way touches is a dead end)
const vkey = (x, z) => Math.round(x * 20) + ',' + Math.round(z * 20), vcount = new Map();
for (let i = 0; i < NRR; i++) { const P = RR.PX[i], here = new Set(); for (let k = 0; k < P.length; k += 2) here.add(vkey(P[k], P[k + 1])); for (const key of here) vcount.set(key, (vcount.get(key) || 0) + 1); }
// BLD: sample each ground carriageway every 2 m across its full width; the widest free run at a station is what a car gets
{
  let stations = 0, edgeHits = 0;
  for (let i = 0; i < NRR; i++) {
    if (RR.CLS[i] > 6 || RR.PH[i] || (RR.FL[i] & 8)) continue;
    // a car needs about 2.2 m; a main road (cls <= 4) should keep most of its width
    const P = RR.PX[i], w = RR.W[i], hw = w / 2, CAR = 2.2, need = RR.CLS[i] <= 4 ? Math.max(CAR, Math.min(w - 1.5, 5)) : CAR;
    let Ltot = 0; for (let k = 0; k + 3 < P.length; k += 2) Ltot += Math.hypot(P[k + 2] - P[k], P[k + 3] - P[k + 1]);
    const deadA = (vcount.get(vkey(P[0], P[1])) || 0) < 2, deadB = (vcount.get(vkey(P[P.length - 2], P[P.length - 1])) || 0) < 2;
    let s0 = 0; // distance along the way at the start of the current segment
    let run = null; const flush = () => {
      if (!run) return; const r = run; run = null; if (r.minFree >= need) return;
      const tip = (deadA && r.s0 < 10) || (deadB && r.s1 > Ltot - 10); // the way ends into the building (a driveway or a gate in OSM)
      const sev = tip ? 'P2' : r.minFree < 1.6 || (r.centre && r.len >= 4) ? 'P0' : 'P1'; // P0: no car gets through; P1: a tight pinch
      add('BLD', sev, r.x, r.z, { road: RR.ORIG[i], cls: CLSN[RR.CLS[i]], name: nameOf(i), width: r1(w), freeWidth: r1(r.minFree), length: r1(r.len), atWayEnd: tip, buildings: [...r.b].slice(0, 6),
        why: tip ? `the way ends inside a building (${r1(r.minFree)} m free)` : r.centre ? `a building stands on the road centreline (${r1(r.minFree)} m free of ${r1(w)} m)` : `a building narrows the road to ${r1(r.minFree)} m of ${r1(w)} m` });
    };
    for (let k = 0; k + 3 < P.length; k += 2) {
      const ax = P[k], az = P[k + 1], dx = P[k + 2] - ax, dz = P[k + 3] - az, l = Math.hypot(dx, dz); if (l < 1e-3) continue;
      const ux = dx / l, uz = dz / l, nx = -uz, nz = ux;
      for (let t = 0; t <= l; t += 2) {
        stations++;
        let free = 0, best = 0, centre = false; const hit = new Set();
        for (let o = -hw + 0.25; o <= hw - 0.25 + 1e-6; o += 0.5) {
          const x = ax + ux * t + nx * o, z = az + uz * t + nz * o, b = buildingAt(x, z);
          if (b < 0) { free += 0.5; if (free > best) best = free; } else { free = 0; hit.add(bSid[b]); if (Math.abs(o) < 0.5) centre = true; }
        }
        if (!hit.size) { flush(); continue; }
        edgeHits++;
        const x = ax + ux * t, z = az + uz * t;
        if (best >= need) { flush(); continue; }
        if (!run) run = { x, z, len: 0, minFree: best, b: new Set(), centre: false, s0: s0 + t, s1: s0 + t };
        run.len += 2; run.s1 = s0 + t; if (best < run.minFree) { run.minFree = best; run.x = x; run.z = z; } if (centre) run.centre = true; for (const s of hit) run.b.add(s);
      }
      s0 += l;
    }
    flush();
  }
  lap(`BLD: ${stations} road stations, ${edgeHits} touch a building`);
}

// BAR: railings / median barriers (solid, they collide) crossing another road (more than 30 degrees off its direction)
// KRB: pavement bands (roads.js PAV: a piece of road centreline and an offset range, left-positive) drawn over another
//      road's carriageway. roads.js never raises the walking height on a carriageway, so this is visual only (P2).
{
  const D = roads.debug;
  const report = (cat, worst, extra) => add(cat, cat === 'KRB' ? 'P2' : worst.depth > 1.2 ? 'P0' : 'P1', worst.x, worst.z, { road: RR.ORIG[worst.road], cls: CLSN[RR.CLS[worst.road]], name: nameOf(worst.road), depth: r1(worst.depth), ...extra,
    why: cat === 'BAR' ? `a railing runs ${r1(worst.depth)} m into the carriageway of a crossing road` : `pavement is drawn ${r1(worst.depth)} m into the carriageway of a crossing road` });
  const probe = (x, z, ux, uz, inset, worst) => {
    for (const c of carriagewaysAt(x, z, inset)) {
      if (Math.abs(ux * c.ux + uz * c.uz) > 0.87) continue; // along that road: its own median or pavement
      const depth = c.hw - Math.abs(c.d); if (!worst.w || depth > worst.w.depth) worst.w = { x, z, depth, road: c.road };
    }
  };
  let nb = 0;
  for (const b of D.BAR) {
    if (b.t !== 0) continue; nb++;
    const l = Math.hypot(b.bx - b.ax, b.bz - b.az); if (l < 0.3) continue; const ux = (b.bx - b.ax) / l, uz = (b.bz - b.az) / l, W = {};
    for (let t = 0; t <= l; t += 0.5) probe(b.ax + ux * t, b.az + uz * t, ux, uz, 0.6, W);
    if (W.w) report('BAR', W.w, { piece: [r1(b.ax), r1(b.az), r1(b.bx), r1(b.bz)] });
  }
  const PAV = D.PAV;
  for (const p of PAV) {
    const l = Math.hypot(p.bx - p.ax, p.bz - p.az); if (l < 0.3 || p.hi <= p.lo) continue;
    const ux = (p.bx - p.ax) / l, uz = (p.bz - p.az) / l, nx = uz, nz = -ux, W = {}; // n: the left-positive normal of roads.js heightAt
    for (let t = 0; t <= l; t += 0.75) for (let o = p.lo + 0.2; o <= p.hi - 0.2 + 1e-6; o += 0.6) probe(p.ax + ux * t + nx * o, p.az + uz * t + nz * o, ux, uz, 0.9, W);
    if (W.w) report('KRB', W.w, { band: [r1(p.ax), r1(p.az), r1(p.bx), r1(p.bz), r1(p.lo), r1(p.hi)] });
  }
  lap(`BAR/KRB: ${nb} railing pieces, ${PAV.length} pavement bands checked`);
}

// PRP: solid street props on a carriageway
{
  const P = buildStreetPropData(M, (x, z) => buildingAt(x, z) >= 0);
  const pp = P.P, n = pp.n;
  const SOLID = new Set([PT.SIGNAL, PT.BOOTH, PT.SHELTER, PT.SPEED, PT.NORICK, PT.ONEWAY, PT.BOARD, PT.TEA, PT.CART]);
  let solid = 0;
  for (let i = 0; i < n; i++) {
    const t = pp.type[i]; if (!SOLID.has(t)) continue; solid++;
    const x = pp.x[i], z = pp.z[i], on = carriagewaysAt(x, z, 0.3);
    if (on.length) add('PRP', 'P1', x, z, { prop: PT_NAMES[t], road: RR.ORIG[on[0].road], cls: CLSN[RR.CLS[on[0].road]], name: nameOf(on[0].road), why: `a ${PT_NAMES[t]} stands ${r1(on[0].hw - Math.abs(on[0].d))} m inside the carriageway` });
  }
  lap(`PRP: ${solid} solid props of ${n} checked${n ? '' : ' (street prop data not found: check buildStreetPropData output)'}`);
}

// DED / ISL / WID: the road graph (nav.js, what GPS, traffic and bots use)
const NG = buildRoadGraph(M);
{
  const { N, NS, X, Z, segA, segB, segR, segHA, segHB, FD, drive } = NG;
  const deg = new Int32Array(N);
  for (let s = 0; s < NS; s++) if (FD[s] !== Infinity) { deg[segA[s]]++; deg[segB[s]]++; }
  const hAt = new Float32Array(N); for (let s = 0; s < NS; s++) { hAt[segA[s]] = segHA[s]; hAt[segB[s]] = segHB[s]; }
  // drive segment grid
  const C = 12, G = new Map();
  for (let s = 0; s < NS; s++) if (FD[s] !== Infinity) {
    const ax = X[segA[s]], az = Z[segA[s]], bx = X[segB[s]], bz = Z[segB[s]];
    for (let a = Math.floor((Math.min(ax, bx) - 10) / C); a <= Math.floor((Math.max(ax, bx) + 10) / C); a++) for (let b = Math.floor((Math.min(az, bz) - 10) / C); b <= Math.floor((Math.max(az, bz) + 10) / C); b++) { const key = SK(a, b); let L = G.get(key); if (!L) G.set(key, L = []); L.push(s); }
  }
  const info = ri => M.roadInfo[ri] || [5, 0, 0, -1, 0];
  const nm = ri => { const n = info(ri)[3]; const e = n >= 0 && M.roadNames[n]; return e ? e[0] : ''; };
  let ends = 0, intentional = 0;
  for (let n = 0; n < N; n++) {
    if (deg[n] !== 1) continue; ends++;
    let own = -1; for (let e = NG.off[n]; e < NG.off[n + 1]; e++) if (FD[NG.eSeg[e]] !== Infinity) own = NG.eSeg[e];
    if (own < 0) continue;
    const ro = segR[own], x = X[n], z = Z[n]; let best = null;
    for (const s of G.get(SK(Math.floor(x / C), Math.floor(z / C))) || []) {
      if (segA[s] === n || segB[s] === n || segR[s] === ro) continue;
      const ax = X[segA[s]], az = Z[segA[s]], dx = X[segB[s]] - ax, dz = Z[segB[s]] - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), d = Math.hypot(ax + dx * t - x, az + dz * t - z);
      const h = segHA[s] + (segHB[s] - segHA[s]) * t; if (Math.abs(h - hAt[n]) > 1.5) continue;
      if (d > 1.5 && d <= 10 && (!best || d < best.d)) best = { d, s };
    }
    if (!best) { intentional++; continue; }
    const other = segR[best.s], cut = drive.comp[n] !== drive.comp[segA[best.s]];
    add('DED', cut ? 'P0' : 'P2', x, z, { road: ro, cls: CLSN[info(ro)[0]], name: nm(ro), gap: r1(best.d), nearRoad: other, nearName: nm(other), sameNetwork: !cut, why: `way end stops ${r1(best.d)} m short of ${nm(other) || 'another road'}${cut ? ', and the two are not connected anywhere else' : ''}` });
  }
  // islands: drivable components other than the main one, longer than 40 m
  const comp = new Map();
  for (let s = 0; s < NS; s++) if (FD[s] !== Infinity) {
    const c = drive.comp[segA[s]]; if (c === drive.main) continue;
    let e = comp.get(c); if (!e) comp.set(c, e = { len: 0, x: 0, z: 0, ways: new Set(), cls: 9 });
    e.len += NG.segL[s]; e.x += X[segA[s]] * NG.segL[s]; e.z += Z[segA[s]] * NG.segL[s]; e.ways.add(segR[s]); e.cls = Math.min(e.cls, info(segR[s])[0]);
  }
  let islands = 0;
  for (const e of comp.values()) {
    if (e.len < 40) continue; islands++;
    const ws = [...e.ways];
    add('ISL', e.cls <= 4 || e.len > 400 ? 'P0' : 'P1', e.x / e.len, e.z / e.len, { length: Math.round(e.len), ways: ws.slice(0, 8), cls: CLSN[e.cls], name: ws.map(nm).find(Boolean) || '', why: `${Math.round(e.len)} m of drivable road not reachable from the main network` });
  }
  lap(`DED/ISL: ${ends} drivable dead ends (${intentional} with no road within 10 m), ${islands} islands over 40 m; graph stats ${JSON.stringify(NG.stats)}`);
}
{ // WID: ways that continue into each other (shared end, both cls <= 6, within 25 degrees) with a big width change
  const ends = new Map(), key = (x, z) => Math.round(x * 100) + ',' + Math.round(z * 100);
  const R = M.roads, INFO = M.roadInfo;
  R.forEach((r, i) => { if (INFO[i][0] > 6 || M.roadH[i]) return; const n = r.length; for (const [x, z, px, pz] of [[r[1], r[2], r[3], r[4]], [r[n - 2], r[n - 1], r[n - 4], r[n - 3]]]) { const k = key(x, z); let L = ends.get(k); if (!L) ends.set(k, L = []); L.push({ i, x, z, ux: x - px, uz: z - pz }); } });
  for (const L of ends.values()) {
    if (L.length !== 2) continue; const [a, b] = L; if (INFO[a.i][0] !== INFO[b.i][0]) continue;
    const la = Math.hypot(a.ux, a.uz), lb = Math.hypot(b.ux, b.uz); if (!la || !lb) continue;
    if ((a.ux * b.ux + a.uz * b.uz) / la / lb > -0.9) continue; // not straight on
    const wa = R[a.i][0], wb = R[b.i][0], lo = Math.min(wa, wb), hi = Math.max(wa, wb);
    if (hi / lo >= 1.6 && hi - lo >= 2.5) add('WID', 'P2', a.x, a.z, { roads: [a.i, b.i], cls: CLSN[INFO[a.i][0]], widths: [wa, wb], why: `the road jumps from ${lo} m to ${hi} m wide at this joint` });
  }
}
{ // OVL: roads.js's own clash report (after its clean-up)
  const c = roads.stats.clashes || {};
  for (const w of c.worst || []) add('OVL', 'P1', w.x, w.z, { roads: w.roads, heights: w.heights, type: w.type, why: `overlapping elevated structures (${w.type})` });
  lap(`OVL: clashes before ${JSON.stringify(c.before)}, after ${JSON.stringify(c.after)}`);
}

// ---- output
const order = { P0: 0, P1: 1, P2: 2 };
defects.sort((a, b) => order[a.sev] - order[b.sev] || a.cat.localeCompare(b.cat) || (b.length || b.depth || b.gap || 0) - (a.length || a.depth || a.gap || 0));
const seen = new Set(); for (const d of defects) { let id = d.id, k = 2; while (seen.has(id)) id = `${d.id}-${k++}`; d.id = id; seen.add(id); }
const counts = {}; for (const d of defects) { const c = counts[d.cat] || (counts[d.cat] = { P0: 0, P1: 0, P2: 0 }); c[d.sev]++; }
fs.mkdirSync(OUT, { recursive: true });
const meta = { generated: new Date().toISOString(), world: { tileSize: T, scale: M.scale || 1, roads: M.roads.length, buildings: nb, removedByGame: skipWhy }, graph: NG.stats, clashes: roads.stats.clashes && { before: roads.stats.clashes.before, after: roads.stats.clashes.after }, severity: SEV, counts };
fs.writeFileSync(join(OUT, 'world_audit.json'), JSON.stringify({ meta, defects }, null, 1));
fs.mkdirSync(join(GAME, 'dev', 'audit'), { recursive: true });
fs.writeFileSync(join(GAME, 'dev', 'audit', 'world_audit.json'), JSON.stringify({ meta: { generated: meta.generated, counts }, defects: defects.map(d => ({ id: d.id, cat: d.cat, sev: d.sev, x: d.x, z: d.z, why: d.why })) })); // (the in-game overlay: console command audit)
const CAT = { BLD: 'Building over a carriageway', BAR: 'Railing across a road', KRB: 'Raised pavement across a road', PRP: 'Solid prop on a carriageway', DED: 'Way end short of a road', ISL: 'Cut-off road network', WID: 'Width jump', OVL: 'Overlapping elevated structures' };
let md = `# World audit (generated)\n\nGenerated by \`node game/dev/audit_world.mjs\` on ${meta.generated.slice(0, 10)}. Every defect is listed in \`world_audit.json\`.\nPositions are world metres (x, z); jump there in the game console with \`__game.placePlayer(x, 0.3, z)\`.\n\n`;
md += `World: ${M.roads.length} ways, ${nb} buildings (the game removes ${skipWhy.list} on the reviewed skip list, ${skipWhy.road} over roads, ${skipWhy.metro} for the metro, ${skipWhy.fort} in Lalbagh Fort).\nRoad graph: ${NG.stats.componentsDrive} drivable pieces; the main one holds ${(NG.stats.mainShareDrive * 100).toFixed(1)}% of drivable length.\n\n`;
md += `| Category | P0 | P1 | P2 |\n|---|---|---|---|\n`; for (const [c, n] of Object.entries(counts)) md += `| ${c}: ${CAT[c]} | ${n.P0} | ${n.P1} | ${n.P2} |\n`;
md += `\nSeverity: P0 ${SEV.P0}; P1 ${SEV.P1}; P2 ${SEV.P2}.\n`;
for (const c of Object.keys(CAT)) {
  const L = defects.filter(d => d.cat === c); if (!L.length) continue;
  md += `\n## ${c}: ${CAT[c]} (${L.length})\n\n| id | sev | x, z | road | what |\n|---|---|---|---|---|\n`;
  for (const d of L.slice(0, 15)) md += `| ${d.id} | ${d.sev} | ${d.x}, ${d.z} | ${d.name || d.cls || ''} | ${d.why} |\n`;
  if (L.length > 15) md += `| … | | | | ${L.length - 15} more in the JSON |\n`;
}
fs.writeFileSync(join(OUT, 'WORLD_AUDIT.md'), md);
lap(`${defects.length} defects -> ${OUT}`);
console.log(JSON.stringify(counts));
