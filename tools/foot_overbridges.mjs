// Foot overbridges that clear the traffic. The city is half size but its roads are not, so many mapped bridges came down
// inside the carriageway: their stairs stood in the lanes. For every bridge over a road this works out a new shape:
// the deck runs level at DECK m right across the road, and the stairs start past the kerb and come down beside the road,
// clear of every carriageway, ramp, building, railway, monument and water. Bridges that cross no road are left alone.
//
//   node tools/foot_overbridges.mjs [--report]      -> game/world/footbridges.json (read by game/footbridges.js)
// Run it again after tools/roadside_buildings.mjs or a new base.json: the stairs are placed round the buildings.
import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), WORLD = join(ROOT, 'game', 'world');
const M = JSON.parse(fs.readFileSync(join(WORLD, 'base.json'), 'utf8')), REPORT = process.argv.includes('--report');
const DECK = 6.2, HW = 1.5, FLAT = 1.6, FOOT = 1.2, SLOPES = [[0.62, 0], [0.8, 10], [1.0, 20]]; // deck height, half width, landing before the first step, room at the foot, [stair slope, cost]
const hyp = Math.hypot, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// ---- obstacles in a grid: segments { ax, az, bx, bz, r } and building footprints
const GC = 20, K = (a, b) => a * 100003 + b, mk = () => new Map();
const put = (G, x0, z0, x1, z1, v) => { for (let a = Math.floor(x0 / GC); a <= Math.floor(x1 / GC); a++) for (let b = Math.floor(z0 / GC); b <= Math.floor(z1 / GC); b++) { const k = K(a, b); let l = G.get(k); if (!l) G.set(k, l = []); l.push(v); } };
const near = (G, x, z) => G.get(K(Math.floor(x / GC), Math.floor(z / GC))) || [];
const seg = (G, ax, az, bx, bz, r, o = {}) => { const s = { ax, az, bx, bz, r, ...o }, m = r + 3; put(G, Math.min(ax, bx) - m, Math.min(az, bz) - m, Math.max(ax, bx) + m, Math.max(az, bz) + m, s); };
const dSeg = (x, z, s) => { const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1; let t = ((x - s.ax) * dx + (z - s.az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; return hyp(s.ax + dx * t - x, s.az + dz * t - z); };
const ROAD = mk(), HARD = mk(), SOFT = mk(), BLD = mk(), WATER = mk(), NEW = mk();
const isFB = i => M.roadInfo[i][0] === 7;
M.roads.forEach((r, i) => {
  const [cls, fl] = M.roadInfo[i], H = Array.isArray(M.roadH[i]) && (cls === 0 || (fl & 2)) ? M.roadH[i] : null; if (cls === 7 || (fl & 8)) return;
  for (let k = 1, j = 0; k + 3 < r.length; k += 2, j++) { // (roads.js puts a raised way without the bridge flag back on the ground)
    if (H && Math.max(H[j], H[j + 1]) > 0.3) { if (Math.min(H[j], H[j + 1]) < 11) seg(HARD, r[k], r[k + 1], r[k + 2], r[k + 3], r[0] / 2 + 0.7); else seg(SOFT, r[k], r[k + 1], r[k + 2], r[k + 3], r[0] / 2 + 1); }
    else seg(ROAD, r[k], r[k + 1], r[k + 2], r[k + 3], r[0] / 2, { i });
  }
});
for (const rl of M.rail || []) for (let k = 0; k + 3 < rl.length; k += 2) seg(HARD, rl[k], rl[k + 1], rl[k + 2], rl[k + 3], 2.5);
for (const m of M.metro || []) for (let k = 0; k + 3 < m.pts.length; k += 2) seg(SOFT, m.pts[k], m.pts[k + 1], m.pts[k + 2], m.pts[k + 3], 5.5);
for (const s of M.metroStations || []) { const x = s.x ?? s[0], z = s.z ?? s[1]; if (Number.isFinite(x)) seg(SOFT, x, z, x, z, 60); }
for (const m of JSON.parse(fs.readFileSync(join(ROOT, 'game/assets/monuments/monuments.json'), 'utf8'))) {
  const c = Math.cos(m.a), s = Math.sin(m.a); if (m.r < 14) seg(HARD, m.x, m.z, m.x, m.z, m.r);
  for (const b of m.boxes) { if (b[1] + b[4] < 0.4 || b[3] > 150) continue; const P = u => [m.x + u * c + b[2] * s, m.z - u * s + b[2] * c], [ax, az] = P(b[0] - b[3]), [bx, bz] = P(b[0] + b[3]); seg(HARD, ax, az, bx, bz, b[5]); }
}
const inPoly = (x, z, f) => { let ins = false; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) if ((f[i + 1] > z) !== (f[j + 1] > z) && x < (f[j] - f[i]) * (z - f[i + 1]) / (f[j + 1] - f[i + 1]) + f[i]) ins = !ins; return ins; };
for (const f of M.water) { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let k = 0; k < f.length; k += 2) { x0 = Math.min(x0, f[k]); x1 = Math.max(x1, f[k]); z0 = Math.min(z0, f[k + 1]); z1 = Math.max(z1, f[k + 1]); } put(WATER, x0, z0, x1, z1, f); }
for (const n of fs.readdirSync(join(WORLD, 'rb'))) {
  if (!n.endsWith('.bin')) continue; const b = fs.readFileSync(join(WORLD, 'rb', n)), X0 = b.readFloatLE(8), Z0 = b.readFloatLE(12); let p = 16;
  for (let q = b.readUInt32LE(4); q > 0; q--) { const k = b.readUInt16LE(p + 8), f = []; p += 10; for (let j = 0; j < k; j++, p += 4) f.push(X0 + b.readInt16LE(p) / 10, Z0 + b.readInt16LE(p + 2) / 10); const xs = f.filter((_, j) => !(j & 1)), zs = f.filter((_, j) => j & 1); put(BLD, Math.min(...xs) - 1, Math.min(...zs) - 1, Math.max(...xs) + 1, Math.max(...zs) + 1, f); }
}
const offRoad = (x, z, m) => { for (const s of near(ROAD, x, z)) if (dSeg(x, z, s) < s.r + m) return false; return true; };
const edgeDist = (x, z) => { let d = 9; for (const s of near(ROAD, x, z)) d = Math.min(d, dSeg(x, z, s) - s.r); return d; };
const hit = (G, x, z, m) => near(G, x, z).some(s => dSeg(x, z, s) < s.r + m);
const built = (x, z) => near(BLD, x, z).some(f => inPoly(x, z, f));
const free = (x, z, m, deck) => { // room for a disc of radius m, whatever the height (roads apart)
  if (hit(HARD, x, z, m) || hit(NEW, x, z, m) || (!deck && near(WATER, x, z).some(f => inPoly(x, z, f)))) return false;
  for (const [a, b] of [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]]) if (built(x + a, z + b)) return false;
  return true;
};
const crossings = P => { // arc lengths where a polyline crosses a road's centre line
  const out = []; let s = 0;
  for (let k = 0; k + 1 < P.length; k++) {
    const [ax, az] = P[k], [bx, bz] = P[k + 1], L = hyp(bx - ax, bz - az), seen = new Set(), n = Math.max(1, Math.ceil(L / 8));
    for (let q = 0; q <= n; q++) for (const r of near(ROAD, ax + (bx - ax) * q / n, az + (bz - az) * q / n)) {
      if (seen.has(r)) continue; seen.add(r);
      const d = (bx - ax) * (r.bz - r.az) - (bz - az) * (r.bx - r.ax); if (Math.abs(d) < 1e-6) continue;
      const t = ((r.ax - ax) * (r.bz - r.az) - (r.az - az) * (r.bx - r.ax)) / d, u = ((r.ax - ax) * (bz - az) - (r.az - az) * (bx - ax)) / d;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && Math.abs(d) / L / (hyp(r.bx - r.ax, r.bz - r.az) || 1) > 0.35) out.push(s + t * L); // (nearly along the road is not across it)
    }
    s += L;
  }
  return out.sort((a, b) => a - b);
};
const lenOf = P => P.reduce((s, p, k) => k ? s + hyp(p[0] - P[k - 1][0], p[1] - P[k - 1][1]) : 0, 0);
const cut = (P, s0, s1) => { const out = []; let s = 0; const at = (k, t) => [P[k][0] + (P[k + 1][0] - P[k][0]) * t, P[k][1] + (P[k + 1][1] - P[k][1]) * t];
  for (let k = 0; k + 1 < P.length; k++) { const L = hyp(P[k + 1][0] - P[k][0], P[k + 1][1] - P[k][1]); if (s + L > s0 && s < s1) { if (!out.length) out.push(at(k, Math.max(0, (s0 - s) / L))); out.push(at(k, Math.min(1, (s1 - s) / L))); } s += L; } return out; };

// ---- one end of a deck at E, pointing out: where the deck stops and which way the stairs go down
function solve(E, out, want, two, turnMax, far = 26) {
  const cand = [];
  for (let a = 0; a < 24; a++) for (let d = a ? 0.75 : 0; d <= far; d += 0.75) {
    const th = out + a * Math.PI / 12, turn = Math.abs(wrap(th - out)); if (d && turn > 1.75) break;
    cand.push({ d, th: d ? th : out, x: E[0] + Math.cos(th) * d, z: E[1] + Math.sin(th) * d, c: d + 5 * turn * turn });
    if (d && !free(E[0] + Math.cos(th) * d, E[1] + Math.sin(th) * d, 1.2, true)) break; // (the deck itself may not run into anything)
  }
  cand.sort((p, q) => p.c - q.c); let best = null;
  const stair = (L, ph, slope) => {
    const c = Math.cos(ph), s = Math.sin(ph), run = DECK / slope, n = Math.ceil((FLAT + run + FOOT) / 0.8); let soft = 0;
    for (let q = 0; q <= n; q++) { const v = (FLAT + run + FOOT) * q / n, x = L.x + c * v, z = L.z + s * v; if (!offRoad(x, z, HW + 0.25) || (q > 1 && !free(x, z, HW + 0.2))) return Infinity; if (hit(SOFT, x, z, HW)) soft = 6; }
    const fx = L.x + c * (FLAT + run), fz = L.z + s * (FLAT + run); let along = 0, bd = 9; // the road beside it
    for (const r of near(ROAD, L.x, L.z)) { const d = dSeg(L.x, L.z, r) - r.r; if (d < bd) { bd = d; const l = hyp(r.bx - r.ax, r.bz - r.az) || 1; along = Math.abs(((r.bx - r.ax) * c + (r.bz - r.az) * s) / l); } }
    return soft + 6 * (1 - along) + 0.5 * Math.max(0, edgeDist(fx, fz) - HW) + (want.length ? 3 * Math.min(...want.map(w => Math.abs(wrap(ph - w)))) / Math.PI : 0);
  };
  for (const L of cand) {
    if (best && L.c >= best.c) break; if (!offRoad(L.x, L.z, HW + 0.25) || !free(L.x, L.z, HW + 0.1)) continue;
    const S = [];
    for (let a = 0; a < 48; a++) { const ph = L.th + a * Math.PI / 24; if (Math.abs(wrap(ph - L.th)) > turnMax) continue; for (const [sl, pen] of SLOPES) { const c = stair(L, ph, sl); if (c < Infinity) { S.push({ ph, sl, c: c + pen }); break; } } }
    if (!S.length) continue; S.sort((p, q) => p.c - q.c);
    const s2 = two ? S.find(q => Math.abs(wrap(q.ph - S[0].ph)) > 1.8 && q.c < 14) : null, c = L.c + S[0].c + (two && !s2 ? 5 : 0);
    if (!best || c < best.c) best = { c, L, S: s2 ? [S[0], s2] : [S[0]] };
  }
  return best;
}

// ---- the bridges: ways joined by shared vertices
const vk = (x, z) => Math.round(x * 100) + ',' + Math.round(z * 100), fb = [], AIR = [-0.588, 0.809];
const airport = r => { for (let k = 1; k < r.length; k += 2) { const x = r[k] - 690, z = r[k + 1] + 5135, u = x * AIR[0] - z * AIR[1], v = x * AIR[1] + z * AIR[0]; if (u > -240 && u < 260 && v > -110 && v < 20) return true; } return false; }; // (Terminal 3's boarding bridges: monuments.js drops them)
const LINE = { 28746: [[-389.8, -453.9], [-418.4, -461.6]] }; // (Farmgate: mapped as the outline of its deck)
const result = { deck: DECK, ground: [], drop: [], ways: [] }, log = [];
M.roads.forEach((r, i) => { if (!isFB(i) || !Array.isArray(M.roadH[i]) || Math.max(...M.roadH[i]) <= 0.3 || airport(r)) return; if (!(M.roadInfo[i][1] & 18)) { result.ground.push(i); return; } fb.push(i); }); // (a plain footpath that shares a vertex with a bridge stays on the ground)
const par = new Map(fb.map(i => [i, i])), fi = i => { while (par.get(i) !== i) i = par.get(i); return i; }, at = new Map(), groups = new Map();
for (const i of fb) { const r = M.roads[i]; for (let k = 1; k < r.length; k += 2) { const q = vk(r[k], r[k + 1]); if (at.has(q)) par.set(fi(i), fi(at.get(q))); else at.set(q, i); } }
for (const i of fb) { const g = fi(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(i); }

for (const ids of groups.values()) {
  const N = new Map(), node = (x, z, h) => { const q = vk(x, z); let n = N.get(q); if (!n) N.set(q, n = { q, x, z, h, e: new Set() }); n.h = Math.max(n.h, h); return n; };
  let top = 0, over = false;
  for (const i of ids) { const r = M.roads[i], H = M.roadH[i]; let p = null; H.forEach((h, k) => { top = Math.max(top, h); const n = node(r[1 + 2 * k], r[2 + 2 * k], h); if (p && p !== n) { p.e.add(n); n.e.add(p); const L = hyp(n.x - p.x, n.z - p.z), m = Math.ceil(L) || 1; for (let q = 0; q <= m; q++) if (!offRoad(p.x + (n.x - p.x) * q / m, p.z + (n.z - p.z) * q / m, HW)) over = true; } p = n; }); }
  if (!over) continue;
  const name = ids.join(','), first = [...N.values()][0], tag = `${name} at ${first.x | 0},${first.z | 0}`;
  const small = () => { result.drop.push(...ids); log.push('a hump in a lane, removed: ' + tag + ' top ' + top); };
  // arms: from each free end inwards to a junction (or right through to the other free end)
  const ends = [], xz = n => [n.x, n.z], link = (a, b) => { a.e.add(b); b.e.add(a); }, unlink = (a, b) => { a.e.delete(b); b.e.delete(a); };
  const terms = [...N.values()].filter(n => n.e.size === 1), free1 = terms.find(t => { let p = t, n = [...t.e][0]; while (n.e.size === 2) { const m = [...n.e].find(q => q !== p); p = n; n = m; } return n.e.size === 1; });
  const angle = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  if (!terms.length) { log.push('a ring without ends, left alone: ' + tag); continue; }
  if (LINE[ids[0]]) { // drawn as an outline: its middle line
    const D = LINE[ids[0]].map(p => ({ x: p[0], z: p[1], e: new Set() })); N.clear(); D.forEach((n, k) => { N.set(k, n); if (k) link(D[k - 1], n); });
    ends.push({ n: D[0], out: angle(xz(D[1]), xz(D[0])), want: [], k: 2 }, { n: D[1], out: angle(xz(D[0]), xz(D[1])), want: [], k: 2 });
  } else if (free1) { // one plain way: from its first road crossing to its last
    const P = [free1]; for (let p = null, n = free1; ;) { const m = [...n.e].find(q => q !== p); if (!m) break; P.push(m); p = n; n = m; }
    const Q = P.map(xz), X = crossings(Q), L = lenOf(Q); if (top < 2) { small(); continue; }
    if (!X.length && !Q.some(q => near(WATER, q[0], q[1]).some(f => inPoly(q[0], q[1], f)))) { result.drop.push(...ids); log.push('crosses neither road nor water, removed: ' + tag + ' top ' + top + ' length ' + L.toFixed(0)); continue; }
    if (!X.length) { let s = 0, b = 0; P.forEach((n, k) => { if (k) s += hyp(n.x - P[k - 1].x, n.z - P[k - 1].z); if (n.h > top * 0.9) { X.push(s); } }); X[0] -= 1.5; X[X.length - 1] += 1.5; log.push('beside a road only: ' + tag + ' top ' + top + ' length ' + L.toFixed(0)); }
    const a = Math.max(0, X[0] - 0.3), b = Math.min(L, X[X.length - 1] + 0.3), D = cut(Q, a, b);
    N.clear(); const D2 = D.map(p => ({ x: p[0], z: p[1], e: new Set() })); D2.forEach((n, k) => { N.set(k, n); if (k) link(D2[k - 1], n); });
    ends.push({ n: D2[0], out: angle(D[1], D[0]), want: [], k: 1 }, { n: D2[D2.length - 1], out: angle(D[D.length - 2], D[D.length - 1]), want: [], k: 1 });
  } else {
    const dem = new Map(), air = t => t.h > 1.6 && ids.length > 1 && top - t.h < 1, all = terms.every(air);
    for (const t of terms) {
      if (all) { const m = [...t.e][0]; ends.push({ n: t, out: angle(xz(m), xz(t)), want: [], k: 1 }); continue; } // no stairs mapped at all
      if (t.h > 1.6 && ids.length > 1 && top - t.h < 1) continue; // a deck that ends in the air (into a building): as it is
      const P = [t]; for (let p = t, n = [...t.e][0]; ;) { P.push(n); if (n.e.size !== 2) break; const m = [...n.e].find(q => q !== p); p = n; n = m; }
      const B = P[P.length - 1], Q = P.map(xz).reverse(), X = crossings(Q).filter(s => s > 1); // from the junction outwards
      for (let k = 0; k + 1 < P.length; k++) unlink(P[k], P[k + 1]); for (let k = 0; k + 1 < P.length; k++) N.delete(P[k].q);
      if (X.length) { const D = cut(Q, 0, X[X.length - 1] + 0.3); let p = B; D.slice(1).forEach((c, k) => { const n = { x: c[0], z: c[1], e: new Set() }; N.set('x' + t.q + k, n); link(p, n); p = n; }); ends.push({ n: p, out: angle(D[D.length - 2], D[D.length - 1]), want: [], k: 1 }); }
      else { if (!dem.has(B)) dem.set(B, []); dem.get(B).push(angle(Q[0], Q[1])); }
    }
        for (const [B, want] of dem) { let x = 0, z = 0; for (const m of B.e) { const a = angle(xz(m), xz(B)); x += Math.cos(a); z += Math.sin(a); } if (B.e.size) ends.push({ n: B, out: hyp(x, z) > 0.2 ? Math.atan2(z, x) : want[0], want, k: want.length }); }
  }
  if (![...N.values()].some(n => n.e.size)) { // only stairs round one point over the road: a straight bridge across the road there
    if (top < 2) { small(); continue; }
    const B = [...N.values()].sort((a, b) => b.h - a.h)[0]; let R = null, bd = 1e9; for (const r of near(ROAD, B.x, B.z)) { const d = dSeg(B.x, B.z, r) - r.r; if (d < bd) { bd = d; R = r; } } if (!R) { small(); continue; }
    const a = Math.atan2(R.bz - R.az, R.bx - R.ax) + Math.PI / 2, D = [-0.3, 0.3].map(v => ({ x: B.x + Math.cos(a) * v, z: B.z + Math.sin(a) * v, e: new Set() })); N.clear(); D.forEach((n, k) => N.set(k, n)); link(D[0], D[1]);
    ends.length = 0; ends.push({ n: D[0], out: a + Math.PI, want: [], k: 1 }, { n: D[1], out: a, want: [], k: 1 });
    log.push('straight bridge instead of stairs only: ' + tag + ' top ' + top);
  }
  const W = [], tail = new Map(); let bad = 0;
  for (const e of ends) {
    const single = e.n.e.size === 1, r = solve(xz(e.n), e.out, e.want, e.k > 1, single && e.k < 2 ? 2.1 : 3) || solve(xz(e.n), e.out, e.want, false, 2.6, 45); if (!r) { bad++; log.push(`NO ROOM: ${tag} end ${e.n.x.toFixed(0)},${e.n.z.toFixed(0)}`); continue; }
    const { L, S } = r, leg = s => { const c = Math.cos(s.ph), q = Math.sin(s.ph), a = FLAT, b = FLAT + DECK / s.sl; seg(NEW, L.x + c * a, L.z + q * a, L.x + c * b, L.z + q * b, HW + 0.2); return [[L.x + c * a, L.z + q * a, DECK], [L.x + c * b, L.z + q * b, 0]]; };
    const ext = L.d > 0.05 ? [[L.x, L.z, DECK]] : [];
    if (S.length === 1) { const t = [...ext, ...leg(S[0])]; if (single) tail.set(e.n, t); else W.push([[e.n.x, e.n.z, DECK], ...t]); }
    else { if (ext.length) { if (single) tail.set(e.n, ext); else W.push([[e.n.x, e.n.z, DECK], ...ext]); } const [a1, f1] = leg(S[0]), [a2, f2] = leg(S[1]); W.push([f1, a1, [L.x, L.z, DECK], a2, f2]); }
    if (S.some(s => s.sl > 0.7)) log.push('steep: ' + tag);
  }
  if (bad && ends.length - bad < 2) { result.drop.push(...ids); log.push('no room for the stairs, removed: ' + tag); continue; }
  // the deck as ways between junctions and ends, each end carrying on into its stairs
  const done = new Set(), ek = (a, b) => { const x = [a, b].map(n => n.x.toFixed(3) + ',' + n.z.toFixed(3)).sort(); return x.join('|'); };
  const run = (a, b) => { const P = [a]; let p = a, n = b; for (;;) { done.add(ek(p, n)); P.push(n); if (n.e.size !== 2 || n === a) break; const m = [...n.e].find(q => q !== p); if (done.has(ek(n, m))) break; p = n; n = m; } W.push([...(tail.get(a) || []).slice().reverse(), ...P.map(q => [q.x, q.z, DECK]), ...(tail.get(P[P.length - 1]) || [])]); };
  for (const n of N.values()) if (n.e.size !== 2) for (const m of n.e) if (!done.has(ek(n, m))) run(n, m);
  for (const n of N.values()) for (const m of n.e) if (!done.has(ek(n, m))) run(n, m);
  W.forEach((w, k) => { const P = w.filter((p, j) => !j || hyp(p[0] - w[j - 1][0], p[1] - w[j - 1][1]) > 0.02); result.ways.push([ids[k] ?? -1, ids[0], P.flatMap(p => [+p[0].toFixed(2), +p[1].toFixed(2)]), P.map(p => p[2])]); });
  result.drop.push(...ids.slice(W.length)); result.n = (result.n || 0) + 1;
}
const out = JSON.stringify({ note: 'made by tools/foot_overbridges.mjs', ...result });
if (!REPORT) fs.writeFileSync(join(WORLD, 'footbridges.json'), out);
console.log(log.join('\n')); console.log(`${groups.size} bridges, ${result.n} rebuilt as ${result.ways.length} ways, ${result.drop.length} old ways dropped, ${result.ground.length} footpaths put back on the ground, ${(out.length / 1024).toFixed(1)} KB`);
