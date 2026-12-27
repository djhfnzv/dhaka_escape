// Roadside buildings: rows of the owner's building models (game/assets/buildings/buildings.glb, packed by
// tools/pack_buildings.py) along both sides of the main and residential roads, facing the street, set back behind the
// footpath. Written as DKB1 tiles (game/world/rb/{ix}_{iz}.bin + rb/manifest.json) so the game's streaming, collision,
// navmesh and building queries work on them as they did on the OSM footprints; game/roadsidebuildings.js draws the models.
//
// A record's footprint is the model's W x D rectangle (clockwise); its height is floors x 3.2 m; flags: bit 0 the mosque,
// bits 1-2 the front edge (corner e to e + 1 faces the street); storeys = floors; sid = model index << 24 | paint index << 18 | serial (game/roadsidebuildings.js reads it).
//
//   node tools/roadside_buildings.mjs [--seed N] [--area x0,z0,x1,z1]
// Placement is deterministic (seeded per road and side).
import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), WORLD = join(ROOT, 'game', 'world');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const SEED = +(arg('--seed') || 7), AREA = arg('--area') ? arg('--area').split(',').map(Number) : null;
const M = JSON.parse(fs.readFileSync(join(WORLD, 'base.json'), 'utf8'));
const MAN0 = JSON.parse(fs.readFileSync(join(WORLD, 'manifest.json'), 'utf8'));
const [HX, HZ] = M.half, TS = MAN0.tileSize;

// ---- the models (from the pack's node extras)
const glb = fs.readFileSync(join(ROOT, 'game', 'assets', 'buildings', 'buildings.glb'));
const J = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
const MODELS = J.scenes[0].nodes.map(i => J.nodes[i]).map(n => ({ name: n.name, ...n.extras.dhaka_building }));
const MI = Object.fromEntries(MODELS.map((m, i) => [m.name, i]));

// ---- what stands where: weights per street kind (main: trunk/primary, mid: secondary/tertiary, res: residential)
const W = {
  main: { flats_7: 6, flats_8: 6, flats_9: 5, office_8: 4, wide_6: 4, wide_8: 4, shophouse_5: 6, shophouse_6: 6, slim_7: 4, slim_8: 4,
    market_3: 3, flats_6: 4, factory_7: 0.6, site_6: 1, school_3: 0.6, mosque_2: 0.4 },
  mid: { shophouse_3: 6, shophouse_4: 7, shophouse_5: 6, shophouse_6: 4, flats_5: 5, flats_6: 5, flats_7: 3, wide_4: 3, market_2: 3, market_3: 2,
    slim_4: 4, slim_5: 4, office_8: 1, school_3: 0.6, mosque_2: 0.6, site_6: 1 },
  res: { flats_5: 7, flats_6: 6, slim_2: 4, slim_3: 4, slim_4: 5, slim_5: 5, brick_2: 4, old_2: 2, old_3: 2, old_4: 2, shophouse_3: 3,
    shophouse_4: 2, tin_1: 1.2, wide_2: 1, wide_4: 1, mosque_2: 0.3, site_6: 0.6, flats_7: 2 },
  old: { old_2: 7, old_3: 8, old_4: 7, slim_2: 4, slim_3: 6, slim_4: 4, shophouse_3: 4, shophouse_4: 3, brick_2: 3, market_2: 2, mosque_2: 0.6, flats_5: 2 },
};
const kindOf = (cls, z) => (z > 1300 && cls >= 3 ? 'old' : cls <= 2 ? 'main' : cls <= 4 ? 'mid' : 'res'); // Old Dhaka: the south, by the river
const TABLE = Object.fromEntries(Object.entries(W).map(([k, w]) => {
  const e = Object.entries(w).filter(([n]) => n in MI); const tot = e.reduce((s, [, v]) => s + v, 0);
  return [k, e.map(([n, v]) => [MI[n], v / tot])];
}));
const PAINTS = 12;

// ---- rng
function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const pickW = (T, r) => { for (const [i, w] of T) if ((r -= w) <= 0) return i; return T[T.length - 1][0]; };

// ---- obstacles: road corridors (every road: its carriageway, footpath and a margin), rail, the metro viaduct
const PAVE = 2.2 + 0.25;
const SEG = []; // { ax, az, bx, bz, r }
const elevated = i => Array.isArray(M.roadH[i]) && M.roadH[i].some(h => h > 0.3);
M.roads.forEach((rd, i) => {
  const [cls, fl] = M.roadInfo[i], hw = rd[0] / 2;
  const paved = cls <= 5 && !(fl & 32) && rd[0] >= 3; // footpaths on main and residential streets (roads.js)
  const r = elevated(i) ? hw + 2.5 // no building under a flyover, a ramp or a footbridge
    : cls === 7 ? hw + 0.4 : paved ? hw + PAVE + 0.3 : hw + 0.9;
  for (let k = 1; k + 3 < rd.length; k += 2) SEG.push({ ax: rd[k], az: rd[k + 1], bx: rd[k + 2], bz: rd[k + 3], r });
});
for (const rl of M.rail || []) for (let k = 0; k + 3 < rl.length; k += 2) SEG.push({ ax: rl[k], az: rl[k + 1], bx: rl[k + 2], bz: rl[k + 3], r: 4 });
for (const m of M.metro || []) for (let k = 0; k + 3 < m.pts.length; k += 2) SEG.push({ ax: m.pts[k], az: m.pts[k + 1], bx: m.pts[k + 2], bz: m.pts[k + 3], r: 5 });
const SC = 24, sgrid = new Map(), K = (a, b) => a * 100003 + b;
SEG.forEach((s, i) => {
  const x0 = Math.min(s.ax, s.bx) - s.r, x1 = Math.max(s.ax, s.bx) + s.r, z0 = Math.min(s.az, s.bz) - s.r, z1 = Math.max(s.az, s.bz) + s.r;
  for (let a = Math.floor(x0 / SC); a <= Math.floor(x1 / SC); a++) for (let b = Math.floor(z0 / SC); b <= Math.floor(z1 / SC); b++) { const k = K(a, b); let l = sgrid.get(k); if (!l) sgrid.set(k, l = []); l.push(i); }
});
const d2seg = (x, z, s) => { const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1; let t = ((x - s.ax) * dx + (z - s.az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; const ex = s.ax + dx * t - x, ez = s.az + dz * t - z; return ex * ex + ez * ez; };
function onCorridor(x, z) { for (const i of sgrid.get(K(Math.floor(x / SC), Math.floor(z / SC))) || []) { const s = SEG[i]; if (d2seg(x, z, s) < s.r * s.r) return true; } return false; }
// water and parks (kept open), map bounds, story places
const POLY = [...M.water, ...M.green].map(f => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let k = 0; k < f.length; k += 2) { x0 = Math.min(x0, f[k]); x1 = Math.max(x1, f[k]); z0 = Math.min(z0, f[k + 1]); z1 = Math.max(z1, f[k + 1]); } return { f, x0, x1, z0, z1 }; });
const PC = 64, pgrid = new Map();
POLY.forEach((p, i) => { for (let a = Math.floor(p.x0 / PC); a <= Math.floor(p.x1 / PC); a++) for (let b = Math.floor(p.z0 / PC); b <= Math.floor(p.z1 / PC); b++) { const k = K(a, b); let l = pgrid.get(k); if (!l) pgrid.set(k, l = []); l.push(i); } });
const inPoly = (x, z, f) => { let ins = false; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) { const xi = f[i], zi = f[i + 1], xj = f[j], zj = f[j + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins; } return ins; };
function inArea(x, z) { for (const i of pgrid.get(K(Math.floor(x / PC), Math.floor(z / PC))) || []) { const p = POLY[i]; if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1 && inPoly(x, z, p.f)) return true; } return false; }
const KEEP = [...Object.values(M.spots || {}).map(([x, z]) => [x, z, 30]), [400, -5475, 40], [1225, -4440, 30], [-1775, -3075, 30], [1220, -1000, 30]]; // story places (story_director STARTS)
// monuments (game/assets/monuments/monuments.json): a few metres clear all round, and open squares in front where the
// real place has one ([u0, u1, v0, v1] in the monument's frame, +v its front; local (u, v) -> x + u cos a + v sin a,
// z - u sin a + v cos a)
const MON = (() => { try { return JSON.parse(fs.readFileSync(join(ROOT, 'game', 'assets', 'monuments', 'monuments.json'), 'utf8')); } catch { return []; } })();
const SQUARES = { shaheed_minar: [-34, 34, -16, 85] }; // the Shaheed Minar's plaza, out to the road
// the airport's big pieces (r > 100: the airfield, the terminals) clear only their own ground (pads, 4 m round), not their whole circle
const inPad = (P, u, v, m) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [a, b] = P[j], [p, q] = P[i]; if ((q > v) !== (b > v) && u < (a - p) * (v - q) / (b - q) + p) c = !c; const dx = p - a, dy = q - b, t = Math.max(0, Math.min(1, ((u - a) * dx + (v - b) * dy) / (dx * dx + dy * dy))); if (Math.hypot(u - a - t * dx, v - b - t * dy) < m) return true; } return c; };
const nearMonument = (x, z) => MON.some(m => {
  const dx = x - m.x, dz = z - m.z, d2 = dx * dx + dz * dz; if (d2 > (m.r + 8) ** 2) return false;
  if (m.r <= 100) return true;
  const c = Math.cos(m.a), s = Math.sin(m.a), u = dx * c - dz * s, v = dx * s + dz * c;
  return (m.pads || []).some(p => p.p ? inPad(p.p, u, v, 4) : Math.sqrt(d2) < p.r + 4);
}) || MON.some(m => {
  if (m.open && m.open.some(([a, b, r]) => (x - a) ** 2 + (z - b) ** 2 < r * r)) return true; // forecourts open to the road
  const S = SQUARES[m.id]; if (!S) return false;
  const dx = x - m.x, dz = z - m.z, c = Math.cos(m.a), s = Math.sin(m.a), u = dx * c - dz * s, v = dx * s + dz * c;
  return u > S[0] && u < S[1] && v > S[2] && v < S[3];
});
const keepClear = (x, z) => KEEP.some(([kx, kz, r]) => (x - kx) ** 2 + (z - kz) ** 2 < r * r) || nearMonument(x, z);

// ---- placed buildings (oriented rectangles) and the overlap test
const placed = [], bgrid = new Map(), BC = 16;
function corners(c) { const { cx, cz, ux, uz, nx, nz, hw, hd } = c; return [[cx - ux * hw - nx * hd, cz - uz * hw - nz * hd], [cx + ux * hw - nx * hd, cz + uz * hw - nz * hd], [cx + ux * hw + nx * hd, cz + uz * hw + nz * hd], [cx - ux * hw + nx * hd, cz - uz * hw + nz * hd]]; }
function sepAxis(A, B) {
  for (const P of [A, B]) for (let i = 0; i < 4; i++) {
    const [x0, z0] = P[i], [x1, z1] = P[(i + 1) % 4], ax = -(z1 - z0), az = x1 - x0;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of A) { const v = x * ax + z * az; a0 = Math.min(a0, v); a1 = Math.max(a1, v); }
    for (const [x, z] of B) { const v = x * ax + z * az; b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
    if (a1 <= b0 || b1 <= a0) return true;
  }
  return false;
}
function overlaps(C) {
  const xs = C.map(p => p[0]), zs = C.map(p => p[1]), seen = new Set();
  for (let a = Math.floor(Math.min(...xs) / BC); a <= Math.floor(Math.max(...xs) / BC); a++) for (let b = Math.floor(Math.min(...zs) / BC); b <= Math.floor(Math.max(...zs) / BC); b++)
    for (const j of bgrid.get(K(a, b)) || []) { if (seen.has(j)) continue; seen.add(j); if (!sepAxis(C, placed[j].C)) return true; }
  return false;
}
function commit(rec) {
  const j = placed.length; placed.push(rec); const xs = rec.C.map(p => p[0]), zs = rec.C.map(p => p[1]);
  for (let a = Math.floor(Math.min(...xs) / BC); a <= Math.floor(Math.max(...xs) / BC); a++) for (let b = Math.floor(Math.min(...zs) / BC); b <= Math.floor(Math.max(...zs) / BC); b++) { const k = K(a, b); let l = bgrid.get(k); if (!l) bgrid.set(k, l = []); l.push(j); }
}
// the footprint is clear: inside the map, off every corridor, out of water and parks, not on a story place
function clear(C, c) {
  const pts = [...C, [c.cx, c.cz]];
  for (let i = 0; i < 4; i++) { const [x0, z0] = C[i], [x1, z1] = C[(i + 1) % 4], L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / 1.2)); for (let k = 1; k < n; k++) pts.push([x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n]); }
  for (const [x, z] of pts) { if (Math.abs(x) > HX - 8 || Math.abs(z) > HZ - 8 || onCorridor(x, z) || inArea(x, z) || keepClear(x, z)) return false; }
  return true;
}

// ---- simplify a polyline (Douglas-Peucker), so gentle curves give long straight frontages
function simplify(P, tol) {
  const n = P.length / 2; if (n < 3) return P.slice();
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [[0, n - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let best = -1, bd = tol * tol;
    for (let i = a + 1; i < b; i++) { const d = d2seg(P[2 * i], P[2 * i + 1], { ax: P[2 * a], az: P[2 * a + 1], bx: P[2 * b], bz: P[2 * b + 1] }); if (d > bd) { bd = d; best = i; } }
    if (best >= 0) { keep[best] = 1; st.push([a, best], [best, b]); }
  }
  const out = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(P[2 * i], P[2 * i + 1]); return out;
}

// ---- walk both sides of every main and residential road on the ground
const t0 = Date.now(); let serial = 0; const tally = { roads: 0, frontage: 0, tried: 0 };
const order = M.roads.map((r, i) => i).filter(i => { const [cls, fl] = M.roadInfo[i]; return cls >= 1 && cls <= 5 && !(fl & (2 | 8 | 16 | 32)) && !elevated(i); })
  .sort((a, b) => M.roadInfo[a][0] - M.roadInfo[b][0] || a - b); // the big roads claim their frontage first
for (const i of order) {
  const rd = M.roads[i], [cls] = M.roadInfo[i], hw = rd[0] / 2;
  const P = simplify(rd.slice(1), 1.2);
  if (AREA && !P.some((v, k) => k % 2 === 0 && v >= AREA[0] && v <= AREA[2] && P[k + 1] >= AREA[1] && P[k + 1] <= AREA[3])) continue;
  tally.roads++;
  const front = hw + PAVE + 0.35; // the facade line: behind the footpath (every main and residential street has one)
  for (const side of [1, -1]) {
    const R = rng((SEED * 1000003) ^ (i * 2 + (side > 0 ? 0 : 1)) * 2654435761);
    for (let k = 0; k + 3 < P.length; k += 2) {
      const ax = P[k], az = P[k + 1], bx = P[k + 2], bz = P[k + 3], L = Math.hypot(bx - ax, bz - az); if (L < 5) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L, nx = uz * side, nz = -ux * side; // n: from the road to this side
      tally.frontage += L;
      let s = 1 + R() * 2;
      while (s < L - 2.5) {
        const kind = kindOf(cls, az), mi = pickW(TABLE[kind], R()), m = MODELS[mi], Wd = m.W, D = m.D;
        if (s + Wd > L - 0.3) { s += 1; continue; }
        tally.tried++;
        const along = s + Wd / 2, off = front + D / 2, c = { cx: ax + ux * along + nx * off, cz: az + uz * along + nz * off, ux, uz, nx, nz, hw: Wd / 2, hd: D / 2 };
        const C = corners(c);
        if (clear(C, c) && !overlaps(C)) {
          const paint = Math.floor(R() * PAINTS), yaw = Math.atan2(-nx, -nz); // the model's front (+z) faces the road
          commit({ C, c, mi, paint, yaw, sid: ((mi << 24) | (paint << 18) | (serial++ & 0x3ffff)) >>> 0, h: m.floors * 3.2, floors: m.floors, mosque: m.kind === 'mosque' });
          s += Wd + (R() < 0.12 ? 3 + R() * 5 : 0.5 + R() * 1.0); // a lane or a plot now and then, else nearly wall to wall
        } else s += 1.2;
      }
    }
  }
}
console.log(`[roadside] ${placed.length} buildings on ${tally.roads} roads (${(tally.frontage / 1000).toFixed(0)} km of frontage, ${tally.tried} tried) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// ---- tiles: a building belongs to the tile holding its centroid (corner mean in whole decimetres, docs/ENGINE.md)
const byTile = new Map();
for (const b of placed) {
  // clockwise in x,z (as DKB1 wants): signed area < 0 for the corner order; reverse when needed
  let C = b.C.map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]);
  let a = 0; for (let i = 0; i < 4; i++) { const [x0, z0] = C[i], [x1, z1] = C[(i + 1) % 4]; a += x0 * z1 - x1 * z0; }
  let front = 0; if (a > 0) { C = C.reverse(); front = 2; } // corners 0-1 face the road; reversed, that is edge 2-3
  const cx = C.reduce((s, p) => s + p[0], 0) / 4, cz = C.reduce((s, p) => s + p[1], 0) / 4;
  const ix = Math.floor(cx / TS), iz = Math.floor(cz / TS), key = ix + ',' + iz;
  let t = byTile.get(key); if (!t) byTile.set(key, t = { ix, iz, recs: [] }); t.recs.push({ ...b, C, front });
}
const OUT = join(WORLD, 'rb'); fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const tiles = [];
for (const t of byTile.values()) {
  const X0 = t.ix * TS, Z0 = t.iz * TS;
  let size = 16; for (const r of t.recs) size += 10 + 4 * 4;
  const out = Buffer.alloc(size), w = new DataView(out.buffer, out.byteOffset, out.byteLength);
  out.write('DKB1', 0, 'latin1'); w.setUint32(4, t.recs.length, true); w.setFloat32(8, X0, true); w.setFloat32(12, Z0, true);
  let p = 16;
  for (const r of t.recs) {
    w.setUint16(p, Math.round(r.h * 10), true); w.setUint8(p + 2, (r.mosque ? 1 : 0) | (r.front << 1)); w.setUint8(p + 3, r.floors); w.setUint32(p + 4, r.sid, true); w.setUint16(p + 8, 4, true); p += 10;
    for (const [x, z] of r.C) { w.setInt16(p, Math.round((x - X0) * 10), true); w.setInt16(p + 2, Math.round((z - Z0) * 10), true); p += 4; }
  }
  fs.writeFileSync(join(OUT, `${t.ix}_${t.iz}.bin`), out); tiles.push([t.ix, t.iz, t.recs.length, size]);
}
const { tiles: _t, ...rest } = MAN0;
fs.writeFileSync(join(OUT, 'manifest.json'), JSON.stringify({ ...rest, buildings: 'rb/{ix}_{iz}.bin', models: 'assets/buildings/buildings.glb', generated: new Date().toISOString(), seed: SEED, count: placed.length, tiles }));
const perModel = {}; for (const b of placed) perModel[MODELS[b.mi].name] = (perModel[MODELS[b.mi].name] || 0) + 1;
console.log(`[roadside] ${tiles.length} tiles, ${(tiles.reduce((s, t) => s + t[3], 0) / 1e6).toFixed(1)} MB;`, JSON.stringify(perModel));
