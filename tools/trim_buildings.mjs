// node tools/trim_buildings.mjs [--dry] [--area x0,z0,x1,z1] [--margin 0.3]
// Phase 2, workstream A: trim building footprints that stick into a ground carriageway back to the road edge + margin.
// Run after tools/scale_world.py (it works on the half-size world as the game draws it). Rewrites game/world/b/*.bin and
// the tile sizes in manifest.json in place (git holds the previous state); --dry only reports.
//
// Which roads: the carriageways roads.js builds (roads.debug.roads, after its own clean-up): cls 0-6 at ground level, not
// tunnels or decks (buildings under decks are the game's height rule, buildingskip.js). Which buildings: the ones the game
// keeps; the ones it leaves out over road cores (buildingskip.js), metro stations and Lalbagh Fort are not touched.
// How: per intruding road segment, a half-plane cut (Sutherland-Hodgman) keeps the part of the outline on the building's
// own side beyond the road edge + margin. It never deletes a building. A cut is skipped and the building flagged when
//   centre   the building's centroid is on the carriageway (it straddles the road: a matter for review, not a trim)
//   beyond   the cut would remove a corner past the ends of that road segment that is not on any other carriageway either
//            (a straight cut there would shave walls that are not on the road)
//   concave  the outline crosses the cut line more than twice (a straight cut would leave a zero-width bridge)
// and the whole building is left as it was and flagged when the result keeps less than half its area (loss), is not a valid
// simple ring (invalid), or has fewer than 3 corners. Report: docs/audit/trim_report.json (every trimmed and flagged
// building, before / after area).
import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), GAME = join(ROOT, 'game'), WORLD = join(GAME, 'world');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i < 0 ? d : process.argv[i + 1]; };
const DRY = process.argv.includes('--dry'), MARGIN = +arg('--margin', 0.3);
const FOOT = !process.argv.includes('--road-only'); // the owner's street layout: building | footpath | road | footpath | building
const AREA = arg('--area', null)?.split(',').map(Number) || null; // limit to buildings whose centroid is in [x0, z0, x1, z1]
const imp = f => import(pathToFileURL(join(GAME, f)).href);
const T0 = Date.now(), lap = m => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)} s] ${m}`);

const { THREE, stubScene } = await imp('dev/test/three_stub.mjs');
const M = JSON.parse(fs.readFileSync(join(WORLD, 'base.json'), 'utf8'));
const MAN = JSON.parse(fs.readFileSync(join(WORLD, 'manifest.json'), 'utf8'));
const { inLalbaghFort } = await imp('landmarks.js');
const { createRoadsAsync } = await imp('roads.js');
const { createMetroAsync } = await imp('metro.js');
const { createRoadBuildingSkip, createSkipList } = await imp('buildingskip.js');
const SKIPF = join(WORLD, 'skip_buildings.json'), skipListed = createSkipList(fs.existsSync(SKIPF) ? JSON.parse(fs.readFileSync(SKIPF, 'utf8')) : null);
const { ROAD_CONST } = await imp('roads.js');
const PAVE_MINOR = +arg('--pave-minor', 0); // a clear band on residential lanes too (0: none, they have no footpath)
// main.js start-up edit that changes what is a road: Lalbagh Fort's garden paths are footways
for (let i = 0; i < M.roads.length; i++) { const r = M.roads[i], f = M.roadInfo[i]; if (f[0] < 5 || f[0] > 6 || M.roadH[i]) continue; let all = true; for (let k = 1; k < r.length; k += 2) if (!inLalbaghFort(r[k], r[k + 1], 2)) { all = false; break; } if (all) f[0] = 7; }
const roads = await createRoadsAsync({ THREE, scene: stubScene(), M, lazy: true, createCanvas: () => ({}) });
const metro = await createMetroAsync({ THREE, scene: stubScene(), M, roads, createCanvas: () => ({}) });
const RR = roads.debug.roads, { roadInBuilding } = createRoadBuildingSkip(RR);
lap('roads and metro built');

// ground carriageway segments in a 20 m grid
const SC = 20, grid = new Map(), K = (a, b) => (a + 32768) * 65536 + (b + 32768), SEG = [];
for (let i = 0; i < RR.PX.length; i++) {
  if (RR.CLS[i] > 6 || RR.PH[i] || (RR.FL[i] & 8)) continue;
  const P = RR.PX[i], hw = RR.W[i] / 2;
  // the clear band beside the carriageway: its pavement where roads.js draws one plus the kerb, so buildings start where
  // the footpath ends (the owner's layout: building | footpath | road | footpath | building)
  // (the same test as roads.js: main roads, cls <= 4; --pave-minor N also clears an N m band on residential lanes)
  let pave = FOOT && RR.CLS[i] <= 4 && !(RR.FL[i] & 32) && RR.W[i] >= 3 ? ROAD_CONST.PAVE_W + ROAD_CONST.KERB_W : 0;
  if (FOOT && RR.CLS[i] === 5 && PAVE_MINOR > 0 && RR.W[i] >= 3) pave = PAVE_MINOR + ROAD_CONST.KERB_W;
  for (let k = 0; k + 3 < P.length; k += 2) {
    const ax = P[k], az = P[k + 1], dx = P[k + 2] - ax, dz = P[k + 3] - az, l = Math.hypot(dx, dz); if (l < 0.05) continue;
    const s = SEG.length; SEG.push({ road: i, ax, az, ux: dx / l, uz: dz / l, l, hw, cw: hw + pave }); // hw: carriageway, cw: with its footpath
    const m = hw + pave + MARGIN + 1;
    for (let a = Math.floor((Math.min(ax, ax + dx) - m) / SC); a <= Math.floor((Math.max(ax, ax + dx) + m) / SC); a++)
      for (let b = Math.floor((Math.min(az, az + dz) - m) / SC); b <= Math.floor((Math.max(az, az + dz) + m) / SC); b++) { const key = K(a, b); let L = grid.get(key); if (!L) grid.set(key, L = []); L.push(s); }
  }
}

// is (x, z) on some ground carriageway (within its half-width + extra)?
function onRoad(x, z, extra) {
  for (const si of grid.get(K(Math.floor(x / SC), Math.floor(z / SC))) || []) {
    const s = SEG[si], t = (x - s.ax) * s.ux + (z - s.az) * s.uz; if (t < -extra || t > s.l + extra) continue;
    if (Math.abs(-(x - s.ax) * s.uz + (z - s.az) * s.ux) <= s.cw + extra) return true;
  }
  return false;
}
// ---- polygon helpers (rings are flat [x0, z0, x1, z1, ...], no closing duplicate)
const area2 = r => { let a = 0; const n = r.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) a += r[2 * j] * r[2 * i + 1] - r[2 * i] * r[2 * j + 1]; return a; }; // signed, x2
const areaOf = r => Math.abs(area2(r)) / 2;
const centroid = r => { const n = r.length / 2; let x = 0, z = 0; for (let i = 0; i < n; i++) { x += r[2 * i]; z += r[2 * i + 1]; } return [x / n, z / n]; };
// keep the part of ring where f(x, z) >= 0 (f linear)
function clipHalf(r, f) {
  const n = r.length / 2, out = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = r[2 * i], az = r[2 * i + 1], bx = r[2 * j], bz = r[2 * j + 1], fa = f(ax, az), fb = f(bx, bz);
    if (fa >= 0) out.push(ax, az);
    if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push(ax + (bx - ax) * t, az + (bz - az) * t); }
  }
  return out;
}
// area of ring inside segment s's carriageway rectangle (+ margin)
function overlap(r, s, foot = true) {
  const H = (foot ? s.cw : s.hw) + MARGIN; let q = r;
  q = clipHalf(q, (x, z) => (x - s.ax) * s.ux + (z - s.az) * s.uz);                    // t >= 0
  if (q.length >= 6) q = clipHalf(q, (x, z) => s.l - ((x - s.ax) * s.ux + (z - s.az) * s.uz)); // t <= l
  if (q.length >= 6) q = clipHalf(q, (x, z) => H - (-(x - s.ax) * s.uz + (z - s.az) * s.ux)); // d <= H
  if (q.length >= 6) q = clipHalf(q, (x, z) => H + (-(x - s.ax) * s.uz + (z - s.az) * s.ux)); // d >= -H
  return q.length >= 6 ? areaOf(q) : 0;
}
function clean(r) { // drop repeated (< 12 cm) and collinear corners
  let pts = []; for (let i = 0; i < r.length; i += 2) pts.push([r[i], r[i + 1]]);
  for (let pass = 0; pass < 3; pass++) {
    const o = [];
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = o[o.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.12) o.push(p); }
    while (o.length > 1 && Math.hypot(o[0][0] - o[o.length - 1][0], o[0][1] - o[o.length - 1][1]) <= 0.12) o.pop();
    const c = [];
    for (let i = 0; i < o.length; i++) { const a = o[(i + o.length - 1) % o.length], b = o[i], d = o[(i + 1) % o.length]; const cr = (b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]); if (Math.abs(cr) > 1e-3) c.push(b); }
    pts = c;
  }
  return pts.flat();
}
function simple(r) { // no two non-adjacent edges cross
  const n = r.length / 2;
  const cross = (ax, az, bx, bz, cx, cz, dx, dz) => { const o = (px, pz, qx, qz, rx, rz) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px)); return o(ax, az, bx, bz, cx, cz) * o(ax, az, bx, bz, dx, dz) < 0 && o(cx, cz, dx, dz, ax, az) * o(cx, cz, dx, dz, bx, bz) < 0; };
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const i2 = (i + 1) % n, j2 = (j + 1) % n;
    if (cross(r[2 * i], r[2 * i + 1], r[2 * i2], r[2 * i2 + 1], r[2 * j], r[2 * j + 1], r[2 * j2], r[2 * j2 + 1])) return false;
  }
  return true;
}

// subtract segment s's finite carriageway rectangle (t in [-0.5, l + 0.5], |d| <= H) from ring r, when exactly one run of
// the outline's corners lies inside it (a building corner poking into the road at a bend or a junction mouth): the run
// is replaced by the stretch of the rectangle's edge between where the outline enters and leaves. null if not that case.
function notch(r, s, H) {
  const n = r.length / 2, t0 = -0.5, t1 = s.l + 0.5;
  const T = (x, z) => (x - s.ax) * s.ux + (z - s.az) * s.uz, D = (x, z) => -(x - s.ax) * s.uz + (z - s.az) * s.ux;
  const inR = (x, z) => { const t = T(x, z), d = D(x, z); return t > t0 && t < t1 && d > -H && d < H; };
  const ins = []; for (let i = 0; i < n; i++) ins.push(inR(r[2 * i], r[2 * i + 1]));
  const nIn = ins.filter(Boolean).length; if (!nIn || nIn === n) return null;
  let start = -1; for (let i = 0; i < n; i++) if (ins[i] && !ins[(i + n - 1) % n]) { if (start >= 0) return null; start = i; } // one run only
  let end = start; while (ins[(end + 1) % n]) end = (end + 1) % n;
  // rectangle corners (local t, d) in order, and a point -> local / world
  const C = [[t0, -H], [t1, -H], [t1, H], [t0, H]], W = (t, d) => [s.ax + s.ux * t - s.uz * d, s.az + s.uz * t + s.ux * d];
  const hit = (ax, az, bx, bz) => { // where segment a(outside) -> b(inside) crosses the rectangle boundary: [x, z, edge]
    const pa = [T(ax, az), D(ax, az)], pb = [T(bx, bz), D(bx, bz)]; let best = null;
    for (let e = 0; e < 4; e++) {
      const c = C[e], c2 = C[(e + 1) % 4], ex = c2[0] - c[0], ed = c2[1] - c[1], fx = pb[0] - pa[0], fd = pb[1] - pa[1], den = fx * ed - fd * ex; if (Math.abs(den) < 1e-9) continue;
      const u = ((c[0] - pa[0]) * ed - (c[1] - pa[1]) * ex) / den, v = ((c[0] - pa[0]) * fd - (c[1] - pa[1]) * fx) / den;
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1 && (!best || u < best.u)) best = { u, e, t: pa[0] + fx * u, d: pa[1] + fd * u };
    }
    return best;
  };
  const o1 = (start + n - 1) % n, o2 = (end + 1) % n;
  const A = hit(r[2 * o1], r[2 * o1 + 1], r[2 * start], r[2 * start + 1]), B = hit(r[2 * o2], r[2 * o2 + 1], r[2 * end], r[2 * end + 1]);
  if (!A || !B) return null;
  const keepIdx = []; for (let i = o2; ; i = (i + 1) % n) { keepIdx.push(i); if (i === o1) break; } // the outside corners, from o2 round to o1
  const cand = [];
  for (const dir of [1, -1]) { // walk the rectangle from A to B one way or the other
    const path = []; let e = A.e;
    if (dir > 0) { for (let g = 0; g < 4 && e !== B.e; g++) { e = (e + 1) % 4; path.push(C[e]); } }
    else { for (let g = 0; g < 4 && e !== B.e; g++) { path.push(C[e]); e = (e + 3) % 4; } }
    if (e !== B.e) continue;
    const out = []; for (const i of keepIdx) out.push(r[2 * i], r[2 * i + 1]);
    out.push(...W(A.t, A.d)); for (const c of path) out.push(...W(c[0], c[1])); out.push(...W(B.t, B.d));
    cand.push(out);
  }
  const want = areaOf(r) - overlapRect(r, s, H, t0, t1); let best = null;
  for (const q of cand) { const a = areaOf(q); if (Math.abs(a - want) < 0.05 * areaOf(r) + 0.5 && (!best || Math.abs(a - want) < Math.abs(areaOf(best) - want))) best = q; }
  return best;
}
function overlapRect(r, s, H, t0, t1) {
  let q = r;
  q = clipHalf(q, (x, z) => (x - s.ax) * s.ux + (z - s.az) * s.uz - t0);
  if (q.length >= 6) q = clipHalf(q, (x, z) => t1 - ((x - s.ax) * s.ux + (z - s.az) * s.uz));
  if (q.length >= 6) q = clipHalf(q, (x, z) => H - (-(x - s.ax) * s.uz + (z - s.az) * s.ux));
  if (q.length >= 6) q = clipHalf(q, (x, z) => H + (-(x - s.ax) * s.uz + (z - s.az) * s.ux));
  return q.length >= 6 ? areaOf(q) : 0;
}

// trim one ring: { ring, cuts, flags[] } or { ring: null } (unchanged)
function trim(ring0, foot = true) { // foot: clear the footpath band too (false: the carriageway only, the fallback)
  let r = Array.from(ring0); const flags = [];
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); }
  const cand = new Set();
  for (let a = Math.floor(x0 / SC); a <= Math.floor(x1 / SC); a++) for (let b = Math.floor(z0 / SC); b <= Math.floor(z1 / SC); b++) for (const s of grid.get(K(a, b)) || []) cand.add(s);
  let cuts = 0;
  for (const si of cand) {
    const s = SEG[si];
    if (overlap(r, s, foot) < 0.05) continue;
    const H = (foot ? s.cw : s.hw) + MARGIN, dOf = (x, z) => -(x - s.ax) * s.uz + (z - s.az) * s.ux, tOf = (x, z) => (x - s.ax) * s.ux + (z - s.az) * s.uz;
    const [cx, cz] = centroid(r), dc = dOf(cx, cz);
    if (Math.abs(dc) < s.hw) { flags.push({ why: 'centre', road: RR.ORIG[s.road] }); continue; }
    const sg = Math.sign(dc), keep = (x, z) => sg * dOf(x, z) - H;
    // guard: every corner the cut removes must lie alongside this segment (within a road's width of its ends)
    let beyond = false, sw = 0; const n = r.length / 2;
    for (let i = 0; i < n; i++) {
      const x = r[2 * i], z = r[2 * i + 1];
      if (keep(x, z) < 0) { const t = tOf(x, z); if ((t < -(H + 1) || t > s.l + H + 1) && !onRoad(x, z, MARGIN + 0.5)) beyond = true; } // (past the segment's end but on a road all the same: the next piece of a bend, a junction)
      const j = (i + 1) % n; if ((keep(x, z) >= 0) !== (keep(r[2 * j], r[2 * j + 1]) >= 0)) sw++;
    }
    if (beyond) { // a straight cut would reach past this segment: take out just its rectangle where a corner pokes in
      const q = notch(r, s, H); if (q && q.length >= 6 && simple(q)) { r = q; cuts++; notches++; continue; }
      flags.push({ why: 'beyond', road: RR.ORIG[s.road] }); continue;
    }
    if (sw > 2) { flags.push({ why: 'concave', road: RR.ORIG[s.road] }); continue; }
    const q = clipHalf(r, keep); if (q.length < 6) { flags.push({ why: 'gone', road: RR.ORIG[s.road] }); continue; }
    r = q; cuts++;
  }
  if (!cuts) return { ring: null, cuts, flags, a0: areaOf(ring0), a1: areaOf(ring0) };
  r = clean(r);
  const a0 = areaOf(ring0), a1 = r.length >= 6 ? areaOf(r) : 0;
  if (r.length < 6) return { ring: null, cuts, flags: [...flags, { why: 'degenerate' }], a0, a1 };
  if (a1 < a0 * 0.5) return { ring: null, cuts, flags: [...flags, { why: 'loss' }], a0, a1 };
  if (!simple(r)) return { ring: null, cuts, flags: [...flags, { why: 'invalid' }], a0, a1 };
  if (area2(r) > 0) { const o = []; for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i], r[i + 1]); r = o; } // clockwise, as DKB1 requires
  return { ring: r, cuts, flags, a0, a1 };
}

// ---- tiles
let notches = 0; // (rectangle cuts at bends and junction mouths)
const T = MAN.tileSize, report = { trimmed: [], flagged: [] }, tally = { buildings: 0, kept: 0, trimmed: 0, flagged: 0, tilesChanged: 0, areaRemoved: 0 }, why = {};
for (const ent of MAN.tiles) {
  const [ix, iz] = ent, file = join(WORLD, 'b', `${ix}_${iz}.bin`);
  const buf = fs.readFileSync(file), dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const n = dv.getUint32(4, true), X0 = dv.getFloat32(8, true), Z0 = dv.getFloat32(12, true);
  let o = 16, changed = false; const recs = [];
  for (let r = 0; r < n; r++) {
    const hd = dv.getUint16(o, true), fl = dv.getUint8(o + 2), st = dv.getUint8(o + 3), sid = dv.getUint32(o + 4, true), k = dv.getUint16(o + 8, true); o += 10;
    const ring = new Float64Array(2 * k); for (let j = 0; j < k; j++) { ring[2 * j] = X0 + dv.getInt16(o, true) / 10; ring[2 * j + 1] = Z0 + dv.getInt16(o + 2, true) / 10; o += 4; }
    const rec = { hd, fl, st, sid, ring }; recs.push(rec); tally.buildings++;
    const [cx, cz] = centroid(ring);
    if (AREA && (cx < AREA[0] || cx > AREA[2] || cz < AREA[1] || cz > AREA[3])) continue;
    if (skipListed.has(ring, sid) || inLalbaghFort(cx, cz, 2.2) || metro.skipRing(ring, hd / 10) || roadInBuilding(ring, hd / 10)) continue; // the game leaves these out
    tally.kept++;
    let res = trim(ring);
    // the footpath band would take too much: keep the building on the footpath, but off the road
    if (FOOT && !res.ring && res.flags.some(f => f.why === 'loss' || f.why === 'gone' || f.why === 'degenerate')) {
      const r2 = trim(ring, false); if (r2.ring) { r2.flags.push({ why: 'road-only' }); res = r2; tally.roadOnly = (tally.roadOnly || 0) + 1; }
    }
    if (res.flags.length) { tally.flagged++;
      // how much of the outline (as it stays) lies on a carriageway itself (not its footpath): make_skip_list.mjs uses it
      const rr = res.ring || Array.from(ring); let cw = 0;
      { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let j = 0; j < rr.length; j += 2) { x0 = Math.min(x0, rr[j]); x1 = Math.max(x1, rr[j]); z0 = Math.min(z0, rr[j + 1]); z1 = Math.max(z1, rr[j + 1]); }
        const seen = new Set(); for (let a = Math.floor(x0 / SC); a <= Math.floor(x1 / SC); a++) for (let b = Math.floor(z0 / SC); b <= Math.floor(z1 / SC); b++) for (const si of grid.get(K(a, b)) || []) { if (seen.has(si)) continue; seen.add(si); const sg = SEG[si]; cw = Math.max(cw, overlapRect(rr, sg, sg.hw, 0, sg.l)); } }
      report.flagged.push({ sid, x: +cx.toFixed(1), z: +cz.toFixed(1), flags: res.flags, applied: !!res.ring, area: res.a0 && [+res.a0.toFixed(1), +res.a1.toFixed(1)], cw: +cw.toFixed(2) }); for (const f of res.flags) why[f.why] = (why[f.why] || 0) + 1; }
    if (res.ring) {
      // a building belongs to the tile holding its centroid (corner mean in whole decimetres, docs/ENGINE.md, check_world.py):
      // a trim must not move it into the next tile
      const TD = T * 10, k = res.ring.length / 2; let sx = 0, sz = 0;
      for (let j = 0; j < k; j++) { sx += Math.round((res.ring[2 * j] - X0) * 10); sz += Math.round((res.ring[2 * j + 1] - Z0) * 10); }
      if (!(sx >= 0 && sx < TD * k && sz >= 0 && sz < TD * k)) {
        const f = report.flagged.find(e => e.sid === sid && e.x === +cx.toFixed(1)); const flag = { why: 'tile' };
        if (f) { f.flags.push(flag); f.applied = false; } else { tally.flagged++; report.flagged.push({ sid, x: +cx.toFixed(1), z: +cz.toFixed(1), flags: [flag], applied: false, area: [+res.a0.toFixed(1), +res.a1.toFixed(1)] }); }
        why.tile = (why.tile || 0) + 1; continue;
      }
      // quantise to decimetres the way the tile stores it (the 0.3 m margin covers the 5 cm rounding)
      rec.ring = res.ring.map((v, i) => Math.round((v - (i % 2 ? Z0 : X0)) * 10) / 10 + (i % 2 ? Z0 : X0));
      tally.trimmed++; tally.areaRemoved += res.a0 - res.a1; changed = true;
      const [nx2, nz2] = centroid(rec.ring); // the corner mean of the stored (trimmed) outline: what the skip list matches
      report.trimmed.push({ sid, x: +cx.toFixed(1), z: +cz.toFixed(1), nx: +nx2.toFixed(2), nz: +nz2.toFixed(2), cuts: res.cuts, area: [+res.a0.toFixed(1), +res.a1.toFixed(1)] });
      const fa = report.flagged.find(e => e.sid === sid && e.x === +cx.toFixed(1)); if (fa) { fa.nx = +nx2.toFixed(2); fa.nz = +nz2.toFixed(2); }
    }
  }
  if (!changed) continue;
  tally.tilesChanged++;
  if (DRY) continue;
  let size = 16; for (const r of recs) size += 10 + r.ring.length * 2;
  const out = Buffer.alloc(size), w = new DataView(out.buffer, out.byteOffset, out.byteLength);
  out.write('DKB1', 0, 'latin1'); w.setUint32(4, recs.length, true); w.setFloat32(8, X0, true); w.setFloat32(12, Z0, true);
  let p = 16;
  for (const r of recs) {
    const k = r.ring.length / 2;
    w.setUint16(p, r.hd, true); w.setUint8(p + 2, r.fl); w.setUint8(p + 3, r.st); w.setUint32(p + 4, r.sid, true); w.setUint16(p + 8, k, true); p += 10;
    for (let j = 0; j < k; j++) { w.setInt16(p, Math.round((r.ring[2 * j] - X0) * 10), true); w.setInt16(p + 2, Math.round((r.ring[2 * j + 1] - Z0) * 10), true); p += 4; }
  }
  fs.writeFileSync(file, out); ent[3] = size;
}
if (!DRY && tally.tilesChanged) fs.writeFileSync(join(WORLD, 'manifest.json'), JSON.stringify(MAN));
tally.areaRemoved = Math.round(tally.areaRemoved); tally.notches = notches;
fs.mkdirSync(join(ROOT, 'docs', 'audit'), { recursive: true });
fs.writeFileSync(join(ROOT, 'docs', 'audit', DRY ? 'trim_report.dry.json' : 'trim_report.json'), JSON.stringify({ generated: new Date().toISOString(), margin: MARGIN, area: AREA, dry: DRY, tally, flagReasons: why, ...report }, null, 1));
lap(`${DRY ? '(dry) ' : ''}${JSON.stringify(tally)} flags ${JSON.stringify(why)}`);
