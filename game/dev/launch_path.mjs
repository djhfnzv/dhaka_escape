// node game/dev/launch_path.mjs: builds the river path of the launch MV Bhorer Alo (landmarks.js RIVER) from the water
// polygons in game/world/base.json, checks it, and prints the constant to paste into landmarks.js.
//
//   1. the centreline of the Buriganga, marched downstream (south-east) from the cross-section at the mooring: step
//      15 m, cast both ways along the normal to the banks, pull the point toward the middle, smooth;
//   2. it stops 130 m before the first road deck that crosses the river (the Postogola bridge, deck 7 m: lower than the
//      launch's roof), so nothing on board ever meets a bridge;
//   3. the departure: 50 m straight ahead along the bank (the stern clears the pontoon), then a quintic Hermite curve to the
//      centreline 420 m downstream;
//   4. resampled every 20 m (Catmull-Rom at runtime), with the room to the banks on each side of every vertex
//      (left = toward local -v, the city bank at the mooring; right = +v): the least distance to land over the hull's
//      length laid along the path there (so an oblique bank counts where it is nearest).
// Options: --json (print JSON instead of the JS constant).
import fs from 'node:fs';
const ROOT = new URL('../../', import.meta.url);
const M = JSON.parse(fs.readFileSync(new URL('game/world/base.json', ROOT), 'utf8'));
// inWater as main.js has it (inside any water polygon, even-odd), with the edges filed in 8 m bands of z: fast enough
// for the millions of tests below
const BAND = 8, bands = new Map(), par = new Uint8Array(M.water.length), hit = [];
M.water.forEach((p, pi) => { for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
  const z0 = Math.min(p[i + 1], p[j + 1]), z1 = Math.max(p[i + 1], p[j + 1]);
  for (let b = Math.floor(z0 / BAND); b <= Math.floor(z1 / BAND); b++) { let L = bands.get(b); if (!L) bands.set(b, L = []); L.push(pi, p[i], p[i + 1], p[j], p[j + 1]); }
} });
export const inWater = (x, z) => {
  const L = bands.get(Math.floor(z / BAND)); if (!L) return false;
  hit.length = 0;
  for (let k = 0; k < L.length; k += 5) { const xi = L[k + 1], zi = L[k + 2], xj = L[k + 3], zj = L[k + 4]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) { par[L[k]] ^= 1; hit.push(L[k]); } }
  let r = false; for (const t of hit) { if (par[t]) r = true; par[t] = 0; } return r;
};
const ext = (px, pz, nx, nz, max = 900, st = 0.5) => { let d = 0; while (d < max && inWater(px + nx * (d + st), pz + nz * (d + st))) d += st; return d; };

// the mooring (main.js launchAt) and the launch frame: W(u, v) = (x + u c + v s, z - u s + v c); the pivot is (0, VC)
const WS = M.scale || 1; // the city is half size on the ground (tools/scale_world.py); the launch keeps its size
const X = 1121.6 * WS, Z = 4891.7 * WS, A = Math.atan2(-0.5121, 0.8589), C = Math.cos(A), S = Math.sin(A), VC = 17, BOW = 37;
const W = (u, v) => [X + u * C + v * S, Z - u * S + v * C];

// 1. centreline
let [px, pz] = W(0, VC);
{ const a = ext(px, pz, S, C), b = ext(px, pz, -S, -C); px += S * (a - b) / 2; pz += C * (a - b) / 2; }
let dx = C, dz = -S; const cl = [[px, pz]];
for (let L = 0; L < 5200 * WS;) {
  let qx = px + dx * 15, qz = pz + dz * 15; const nx = -dz, nz = dx;
  if (!inWater(qx, qz)) break;
  const off = (ext(qx, qz, nx, nz) - ext(qx, qz, -nx, -nz)) / 2; qx += nx * off * 0.35; qz += nz * off * 0.35;
  let ex = qx - px, ez = qz - pz; const el = Math.hypot(ex, ez); ex /= el; ez /= el;
  dx = dx * 0.6 + ex * 0.4; dz = dz * 0.6 + ez * 0.4; const dl = Math.hypot(dx, dz); dx /= dl; dz /= dl;
  L += el; px = qx; pz = qz; cl.push([px, pz]);
}
let P = cl;
for (let it = 0; it < 8; it++) P = P.map((p, i) => i === 0 || i === P.length - 1 ? p : [(P[i - 1][0] + 2 * p[0] + P[i + 1][0]) / 4, (P[i - 1][1] + 2 * p[1] + P[i + 1][1]) / 4]);

// 2. the first raised road (bridge) that crosses it: cut the centreline before it
const cross = (a, b, c, d) => { const r = (p, q, s) => (q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]); return r(a, b, c) * r(a, b, d) < 0 && r(c, d, a) * r(c, d, b) < 0; };
let cut = P.length - 1, bridge = null;
M.roads.forEach((r, i) => {
  const pts = r.slice(1), H = M.roadH[i] || [];
  for (let k = 0; k + 3 < pts.length; k += 2) for (let j = 0; j + 1 < P.length; j++) {
    if (j < cut && cross([pts[k], pts[k + 1]], [pts[k + 2], pts[k + 3]], P[j], P[j + 1])) { cut = j; bridge = { road: i, h: H[k / 2] || 0, x: pts[k], z: pts[k + 1] }; }
  }
});
// length along the centreline to the bridge; keep 130 m (bow 37 m + margin) short of it
const acc = [0]; for (let j = 1; j < P.length; j++) acc.push(acc[j - 1] + Math.hypot(P[j][0] - P[j - 1][0], P[j][1] - P[j - 1][1]));
const sBridge = acc[cut], sEnd = sBridge - 130;

// 3. departure: straight along +u, then Hermite to the centreline
const dense = [];
const P0 = W(0, VC), STRAIGHT = 50;
for (let s = 0; s <= STRAIGHT; s += 1) dense.push([P0[0] + C * s, P0[1] - S * s]);
let jJoin = acc.findIndex(v => v > (WS < 1 ? 300 : 420));
const H0 = dense[dense.length - 1], H1 = P[jJoin];
const T1 = [P[jJoin + 1][0] - P[jJoin - 1][0], P[jJoin + 1][1] - P[jJoin - 1][1]]; { const l = Math.hypot(...T1); T1[0] /= l; T1[1] /= l; }
const chord = Math.hypot(H1[0] - H0[0], H1[1] - H0[1]), k0 = chord * 1.0;
for (let q = 1; q <= 400; q++) {
  const t = q / 400, t3 = t * t * t, t4 = t3 * t, t5 = t4 * t; // quintic Hermite, no acceleration at the ends: the turn eases in and out
  const h00 = 1 - 10 * t3 + 15 * t4 - 6 * t5, h10 = t - 6 * t3 + 8 * t4 - 3 * t5, h01 = 10 * t3 - 15 * t4 + 6 * t5, h11 = -4 * t3 + 7 * t4 - 3 * t5;
  dense.push([h00 * H0[0] + h10 * k0 * C + h01 * H1[0] + h11 * k0 * T1[0], h00 * H0[1] + h10 * k0 * -S + h01 * H1[1] + h11 * k0 * T1[1]]);
}
for (let j = jJoin + 1; j <= cut; j++) { if (acc[j] > sEnd) { const t = (sEnd - acc[j - 1]) / (acc[j] - acc[j - 1]); dense.push([P[j - 1][0] + (P[j][0] - P[j - 1][0]) * t, P[j - 1][1] + (P[j][1] - P[j - 1][1]) * t]); break; } dense.push(P[j]); }

// 4. resample every 20 m along the arc
const STEP = 20, out = [dense[0]];
{ let carry = 0; for (let j = 1; j < dense.length; j++) {
  const a = dense[j - 1], b = dense[j], l = Math.hypot(b[0] - a[0], b[1] - a[1]); let d = STEP - carry;
  while (d <= l) { out.push([a[0] + (b[0] - a[0]) * d / l, a[1] + (b[1] - a[1]) * d / l]); d += STEP; }
  carry = l - (d - STEP);
} }
// ease the bends (a 67 m launch turning on a 100 m radius looks wrong): smooth, keeping the straight start and the end
for (let it = 0; it < 24; it++) { const o = out.map(p => p.slice()); for (let i = 24; i < out.length - 1; i++) for (const k of [0, 1]) out[i][k] = (o[i - 1][k] + 2 * o[i][k] + o[i + 1][k]) / 4; }
// tangents (central differences; exact bow heading at the start) and the room to each bank
const n = out.length, bank = [];
for (let i = 0; i < n; i++) {
  let tx, tz; if (i === 0) { tx = C; tz = -S; } else { const a = out[i - 1], b = out[Math.min(n - 1, i + 1)]; tx = b[0] - a[0]; tz = b[1] - a[1]; const l = Math.hypot(tx, tz); tx /= l; tz /= l; }
  const vx = -tz, vz = tx; // local +v (right)
  // the room on each side: the least, over the hull's length (u -32..39 along the tangent), of the distance to land
  let l = Infinity, r = Infinity;
  for (let u = -32; u <= 39; u += 3) { const px = out[i][0] + tx * u, pz = out[i][1] + tz * u; l = Math.min(l, ext(px, pz, -vx, -vz, 400)); r = Math.min(r, ext(px, pz, vx, vz, 400)); }
  bank.push([Math.floor(l), Math.floor(r)]);
}
const flat = out.flatMap(p => [+p[0].toFixed(1), +p[1].toFixed(1)]);
const info = { vertices: n, length: (n - 1) * STEP, bridge, sBridgeOnCentreline: Math.round(sBridge), join: jJoin, minLeft: Math.min(...bank.map(b => b[0])), minRight: Math.min(...bank.map(b => b[1])) };
if (process.argv.includes('--json')) console.log(JSON.stringify({ path: flat, bank: bank.flat(), info }));
else {
  console.log('// ' + JSON.stringify(info));
  console.log(`const RIVER = { STEP: ${STEP}, // generated by game/dev/launch_path.mjs (base.json water): the launch's pivot (local 0, ${VC}) path, x z pairs`);
  console.log('  P: [' + flat.join(',') + '],');
  console.log('  // room to the banks at each vertex (m): left (toward local -v), right (+v)');
  console.log('  B: [' + bank.flat().join(',') + '] };');
}
