// tunnel.js: the old Mughal tunnel under Lalbagh Fort (story beats 10-11). Ayesha leads the team from her bakery
// down a cellar stair into a brick tunnel that runs to the Buriganga; the answered walk through it in silence
// towards the river, and touching one wakes the Nishi.
//
// The physics ground is the solid half-space y < 0, so nothing can be dug under the city. The tunnel is a closed
// interior built at ground level on empty land south of the river, inside the map but about 1.3 km from the nearest
// road, water or building tile (base.json, manifest.json), so nothing of the city shows or collides there. main.js
// fades to black and teleports the player in from the bakery at Lalbagh and out to the bank by the launch gate.
// "Down" and "up" are real stairs: the cellar landing and the river landing are 2.4 m platforms.
//
// Like landmarks.js: one list of boxes is both the drawn model and the physics, per-material buffers, canvas
// textures. The lighting is baked: every vertex carries the light of the oil lamps near it (and the blue-grey light
// of the river at the far end) as a vertex colour that the brick materials add as emission, so the tunnel looks
// the same at any hour, costs no lights, and the player's torch still lights the bricks normally.
//
// Layout (local metres from ORIGIN; x east, z south), about 175 m of walking:
//   cellar landing (y 2.4) and 7 steps down, x -6..4 | leg A east, x 4..64 (side chamber north) | junction J1 |
//   leg B south, z 3.8..43.8 (side chamber east, one of the answered standing in the passage) | junction J2 |
//   leg C east, x 71.6..112 (dark side chamber south) | 7 steps up to the river landing (y 2.4), x 112..126 |
//   an iron grille in a pointed arch, beyond it a ledge and the misty river at dawn.
//
// API: const tunnel = createTunnel({ THREE, scene, createCanvas })
//   tunnel.entry                 { x, y, z, yaw } the top of the cellar stair (player.yaw convention: yaw -PI/2 faces +x)
//   tunnel.exit                  { x, z } the exit trigger on the river landing (radius tunnel.exitR, y > 1.8)
//   tunnel.addColliders(phys, ai)  fixed boxes (phys.addBox 'tunnel<k>'); ai optional: the walls as an AI building tile
//   tunnel.removeColliders(phys, ai)
//   tunnel.update(dt, player)    player { x, y, z }: walks the answered, checks touches (calls onTouch(i) once per
//                                figure) and returns true while the player stands in the exit trigger
//   tunnel.setVisible(on)        starts hidden
//   tunnel.indoors(x, y, z)      true anywhere inside (no rain, no random Nishi spawns)
//   tunnel.onTouch               null, or fn(i): set by main.js (wake the Nishi)
//   tunnel.touch(i)              mark figure i touched without calling onTouch (a co-op peer touched it)
//   tunnel.answered              [{ x, y, z, yaw, still, touched, shown }] world coordinates, updated by update()
//   tunnel.spawnPoints(x, z, n)  up to n floor points inside the tunnel, 12-30 m along the passage behind and ahead of
//                                (x, z): where main.js spawns the woken Nishi (spawnNishi(variant, p.x, p.z))
//   tunnel.reset()               the answered back to their places, nobody touched
//   tunnel.group, tunnel.debug   { solids (world boxes), tris, ORIGIN, PATH_LEN }

export const ORIGIN = { x: 800, z: 10000 };

const W = 1.7, T = 0.6, SPRING = 2.2, ARC_C = 0.4, ARC_N = 5, LAND = 2.4, BAY = 2;
const FY = 0.03; // drawn floors sit a little over the map's ground plane (y 0), which runs under the tunnel
const TOUCH_R = 0.9, EXIT = { x: 124.5, z: 47.6 }, EXIT_R = 1.8;

// ---------------------------------------------------------------- small vector helpers
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = a => Math.hypot(a[0], a[1], a[2]);
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const lin = c => { const f = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; return [f(c >> 16 & 255), f(c >> 8 & 255), f(c & 255)]; };

// a pointed (two-centred) arch: [[a, y]] from the left foot up the jamb, over the crown and down to the right foot
function archProfile(hw, spring, c, n, base = 0) {
  const R = hw + c, phi = Math.acos(c / R), pts = [[-hw, base], [-hw, spring]];
  for (let k = 1; k < n; k++) { const th = phi * k / n; pts.push([c - R * Math.cos(th), spring + R * Math.sin(th)]); }
  pts.push([0, spring + R * Math.sin(phi)]);
  for (let k = n - 1; k >= 1; k--) { const th = phi * k / n; pts.push([-c + R * Math.cos(th), spring + R * Math.sin(th)]); }
  pts.push([hw, spring], [hw, base]);
  return pts;
}
const PROF = archProfile(W, SPRING, ARC_C, ARC_N), RIBP = archProfile(W - 0.13, SPRING, ARC_C, ARC_N);
const CROWN = PROF[ARC_N + 1][1];
const PLEN = [0]; for (let k = 1; k < PROF.length; k++) PLEN.push(PLEN[k - 1] + Math.hypot(PROF[k][0] - PROF[k - 1][0], PROF[k][1] - PROF[k - 1][1]));
const archY = t => { const R = W + ARC_C, a = Math.min(Math.abs(t), W); return SPRING + R * Math.sin(Math.acos((a + ARC_C) / R)); }; // vault height over offset t

// ---------------------------------------------------------------- the plan
// legs: start (x0, z0), direction (dx, dz), length; t runs along n = (-dz, dx) (leg A, C: south; leg B: west)
const LEGS = [
  { x0: 4, z0: 0, dx: 1, dz: 0, len: 60, door: { s0: 21, s1: 22.5, side: -1 } },     // chamber C1, north
  { x0: 67.8, z0: 3.8, dx: 0, dz: 1, len: 40, door: { s0: 16.5, s1: 18, side: -1 } }, // chamber C2, east
  { x0: 71.6, z0: 47.6, dx: 1, dz: 0, len: 40.4, door: { s0: 19.5, s1: 21, side: 1 } }, // chamber C3, south
];
const P3 = (L, s, t, y) => [L.x0 + L.dx * s - L.dz * t, y, L.z0 + L.dz * s + L.dx * t];
const JUNCTIONS = [
  { x0: 64, z0: -3.8, x1: 71.6, z1: 3.8, H: 5, holes: { w: 0, s: 67.8 } },
  { x0: 64, z0: 43.8, x1: 71.6, z1: 51.4, H: 5, holes: { n: 67.8, e: 47.6 } },
];
const ENTRY_H = 5.4, EXIT_H = 6;
const EXITP = archProfile(1.2, LAND + 2.0, 0.3, 4, LAND).map(([a, y]) => [EXIT.z + a, y]); // the river arch (a = z)

// lamps: x, y, z, intensity, reach; the river light at the far end is cold
const WARM = [1.0, 0.5, 0.17], RIVER = [0.36, 0.47, 0.62];
function lampAt(L, s, side, i, R = 10) { const p = P3(L, s, side * (W - 0.2), 2.0); return { x: p[0], y: p[1], z: p[2], i, r0: 1.7, R, c: WARM, s, side, L }; }
function chamberLampAt(L, i) { const d = L.door, sc = (d.s0 + d.s1) / 2, p = P3(L, sc, d.side * (W + T + 3.8), 1.7); return { x: p[0], y: p[1], z: p[2], i, r0: 1.5, R: 7, c: WARM, chamber: true, L }; }
const LAMPS = [
  { x: -2.5, y: 3.9, z: W - 0.3, i: 1.5, r0: 2.0, R: 11, c: WARM, lantern: true }, // Ayesha's hurricane lantern
  lampAt(LEGS[0], 9, 1, 1.2), lampAt(LEGS[0], 37, -1, 1.0), lampAt(LEGS[0], 54, 1, 0.55),
  chamberLampAt(LEGS[0], 0.8),
  lampAt(LEGS[1], 10, 1, 1.0), lampAt(LEGS[1], 31, -1, 0.7),
  chamberLampAt(LEGS[1], 0.7),
  lampAt(LEGS[2], 12, -1, 0.9), lampAt(LEGS[2], 33, 1, 0.5),
  { x: 129, y: 4.2, z: EXIT.z, i: 1.7, r0: 5, R: 30, c: RIVER, river: true },
];
function bake(x, y, z) {
  let r = 0.012, g = 0.014, b = 0.02; // a hint of cold in the dark
  for (const L of LAMPS) {
    const d2 = (x - L.x) ** 2 + (y - L.y) ** 2 + (z - L.z) ** 2; if (d2 > L.R * L.R) continue;
    const f = L.i / (1 + d2 / (L.r0 * L.r0)) * (1 - Math.sqrt(d2) / L.R) ** 2;
    r += f * L.c[0]; g += f * L.c[1]; b += f * L.c[2];
  }
  return [r, g, b];
}

// the walk of the answered: a polyline (local x, y, z) from the foot of the cellar stair to the ledge past the grille
const PATH = [[3.4, 0, 0], [67.8, 0, 0], [67.8, 0, 47.6], [112.8, 0, 47.6], [116, LAND, 47.6], [130.5, LAND, 47.6]];
const PATH_S = [0]; for (let k = 1; k < PATH.length; k++) PATH_S.push(PATH_S[k - 1] + Math.hypot(PATH[k][0] - PATH[k - 1][0], PATH[k][2] - PATH[k - 1][2]));
const PATH_LEN = PATH_S[PATH_S.length - 1], FLOOR_END = PATH_S[3];
const S_GATE = PATH_S[4] + (126.3 - 116), S_END = PATH_S[4] + (128.6 - 116);
function pathAt(s, off, out) {
  let k = 0; while (k < PATH.length - 2 && s > PATH_S[k + 1]) k++;
  const a = PATH[k], b = PATH[k + 1], l = PATH_S[k + 1] - PATH_S[k], f = Math.max(0, Math.min(1, (s - PATH_S[k]) / l));
  const dx = (b[0] - a[0]) / l, dz = (b[2] - a[2]) / l, hl = Math.hypot(dx, dz) || 1;
  out.x = a[0] + (b[0] - a[0]) * f - dz / hl * off; out.y = a[1] + (b[1] - a[1]) * f; out.z = a[2] + (b[2] - a[2]) * f + dx / hl * off;
  out.dx = dx / hl; out.dz = dz / hl; return out;
}
function pathProject(x, z) { // nearest s on the floor part of the path
  let best = 1e9, bs = 0;
  for (let k = 0; k < 3; k++) {
    const a = PATH[k], b = PATH[k + 1], ex = b[0] - a[0], ez = b[2] - a[2], l2 = ex * ex + ez * ez;
    const f = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[2]) * ez) / l2)), d = Math.hypot(a[0] + ex * f - x, a[2] + ez * f - z);
    if (d < best) { best = d; bs = PATH_S[k] + f * Math.sqrt(l2); }
  }
  return bs;
}
// the answered: 8 walk to the river, 4 stand still (two in side chambers, one in J1 facing the corner, one in leg B)
const WALKERS = [[7, -0.45, 0.36], [22, 0.5, 0.42], [38, 0.05, 0.33], [55, -0.55, 0.4], [76, 0.4, 0.38], [98, -0.3, 0.45], [120, 0.55, 0.35], [140, -0.5, 0.4]];
const STILL = [
  { x: 25.75, z: -5.4, yaw: Math.PI },          // C1, facing its far wall
  { x: 70.9, z: -3.1, yaw: Math.atan2(1, -1) },  // J1, facing the north-east corner
  { x: 68.85, z: 29.8, yaw: 0 },                 // leg B, by the east wall, facing the river way (walkers brush past)
  { x: 91.85, z: 52.4, yaw: 0 },                 // C3 (dark), facing its far wall
];

// ---------------------------------------------------------------- geometry builder (per-material buffers + colliders)
function builder() {
  const G = {}, solids = [];
  const grp = m => G[m] || (G[m] = { p: [], n: [], c: [], uv: [] });
  const BAKED = new Set(['brick', 'stone', 'floor', 'water', 'root']);
  function face(m, P, UV, toward, col) {
    const a = P[0], b = P[1], d = P[P.length - 1];
    let n = cross(sub(b, a), sub(P.length === 4 ? d : P[2], a)); const l = len(n); if (l < 1e-9) return;
    n = mul(n, 1 / l);
    if (dot(n, sub(toward, a)) < 0) { P = P.slice().reverse(); if (UV) UV = UV.slice().reverse(); n = mul(n, -1); }
    const g = grp(m), idx = P.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2];
    for (const k of idx) {
      const p = P[k]; g.p.push(p[0], p[1], p[2]); g.n.push(n[0], n[1], n[2]);
      const c = BAKED.has(m) ? bake(p[0], p[1], p[2]) : col || [1, 1, 1]; g.c.push(c[0], c[1], c[2]);
      if (UV) g.uv.push(UV[k][0], UV[k][1]);
      else if (Math.abs(n[1]) > 0.5) g.uv.push(p[0] / 2, p[2] / 2); // planar, 2 m per texture tile
      else g.uv.push((Math.abs(n[0]) > 0.5 ? p[2] * -Math.sign(n[0]) : p[0] * Math.sign(n[2])) / 2, p[1] / 2);
    }
  }
  // a rectangle o + U * i + V * j, cut into cells of at most 2 m so the baked light has vertices to live on
  function panel(m, o, U, V, toward, cell = 2) {
    const lu = len(U), lv = len(V); if (lu < 1e-4 || lv < 1e-4) return;
    const nu = Math.max(1, Math.ceil(lu / cell)), nv = Math.max(1, Math.ceil(lv / cell));
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const p = (a, b) => add(o, add(mul(U, a / nu), mul(V, b / nv)));
      const q = [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)];
      face(m, q, null, add(q[0], sub(toward, o)));
    }
  }
  function box(x0, y0, z0, x1, y1, z1, m, { solid = true, draw = true, col, skip = '' } = {}) {
    if (x1 < x0) [x0, x1] = [x1, x0]; if (y1 < y0) [y0, y1] = [y1, y0]; if (z1 < z0) [z0, z1] = [z1, z0];
    if (draw) {
      const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], C = col && lin(col);
      const F = {
        px: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], nx: [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]],
        py: [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], ny: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
        pz: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], nz: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]],
      };
      for (const [k, q] of Object.entries(F)) { if (skip.includes(k)) continue; const fc = mul(add(q[0], q[2]), 0.5); face(m, q, null, add(fc, sub(fc, c)), C); }
    }
    if (solid) solids.push([x0, y0, z0, x1, y1, z1]);
  }
  // a wall in a vertical plane ({ axis: 'x', at: z } spans x; { axis: 'z', at: x } spans z) over a0..a1 and y0..y1,
  // with an optional hole: a profile [[a, y]] from its left foot round to its right foot (a increasing)
  function archWall(m, plane, a0, a1, y0, y1, hole, toward) {
    const pt = (a, y) => plane.axis === 'x' ? [a, y, plane.at] : [plane.at, y, a];
    const rect = (a, b, ya, yb) => panel(m, pt(a, ya), sub(pt(b, ya), pt(a, ya)), [0, yb - ya, 0], toward);
    if (!hole) return rect(a0, a1, y0, y1);
    const hl = hole[0][0], hr = hole[hole.length - 1][0], base = hole[0][1];
    rect(a0, hl, y0, y1); rect(hr, a1, y0, y1); if (base > y0 + 1e-4) rect(hl, hr, y0, base);
    for (let k = 0; k + 1 < hole.length; k++) {
      const [pa, ya] = hole[k], [pb, yb] = hole[k + 1]; if (pb - pa < 1e-4) continue;
      face(m, [pt(pa, ya), pt(pb, yb), pt(pb, y1), pt(pa, y1)], null, toward);
    }
  }
  function geometries(THREE) {
    const out = {};
    for (const [k, g] of Object.entries(G)) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(g.c, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
      geo.computeBoundingSphere(); out[k] = geo;
    }
    return out;
  }
  return { face, panel, box, archWall, solids, geometries, tris: () => Object.values(G).reduce((n, g) => n + g.p.length / 9, 0) };
}

// ---------------------------------------------------------------- building the tunnel (local coordinates)
const PROP = { iron: 0x2a2724, clay: 0x8a4b2c, wood: 0x3a2618, stone: 0x6d665c, cloth: 0x4a3f36 };
function buildTunnel(B) {
  const { face, panel, box, archWall } = B, R = rng(1857); // the year the fort's tunnels last saw soldiers, they say
  const up = p => add(p, [0, 1, 0]), down = p => add(p, [0, -1, 0]);
  const legLB = (L, s0, s1, t0, t1, y0, y1, opt) => { const a = P3(L, s0, t0, y0), b = P3(L, s1, t1, y1); box(a[0], a[1], a[2], b[0], b[1], b[2], 'brick', { draw: false, ...opt }); };

  // ------------------------------------------------ the legs: vault, ribs, floor, a side chamber each
  for (const L of LEGS) {
    const d = L.door, nb = Math.max(1, Math.round(L.len / BAY));
    const edges = new Set(); for (let k = 0; k <= nb; k++) edges.add(+(L.len * k / nb).toFixed(4)); edges.add(d.s0); edges.add(d.s1);
    const E = [...edges].sort((a, b) => a - b), last = PROF.length - 2;
    for (let e = 0; e + 1 < E.length; e++) {
      const sa = E[e], sb = E[e + 1], inDoor = sa >= d.s0 - 1e-4 && sb <= d.s1 + 1e-4, toward = P3(L, (sa + sb) / 2, 0, SPRING);
      for (let k = 0; k <= last; k++) {
        if (inDoor && ((d.side < 0 && k === 0) || (d.side > 0 && k === last))) continue;
        const [ta, ya] = PROF[k], [tb, yb] = PROF[k + 1];
        face('brick', [P3(L, sa, ta, ya), P3(L, sb, ta, ya), P3(L, sb, tb, yb), P3(L, sa, tb, yb)], [[sa / 2, PLEN[k] / 2], [sb / 2, PLEN[k] / 2], [sb / 2, PLEN[k + 1] / 2], [sa / 2, PLEN[k + 1] / 2]], toward);
      }
      for (const [t0, t1] of [[-W, W]]) face('floor', [P3(L, sa, t0, FY), P3(L, sb, t0, FY), P3(L, sb, t1, FY), P3(L, sa, t1, FY)], null, up(toward));
    }
    // ribs: stone bands every 9 m and at both ends (they frame the arches into the rooms)
    const ribs = [0.2, L.len - 0.2]; for (let s = 9; s < L.len - 4; s += 9) if (s < d.s0 - 0.8 || s > d.s1 + 0.8) ribs.push(s);
    for (const sr of ribs) {
      const sa = sr - 0.2, sb = sr + 0.2, toward = P3(L, sr, 0, SPRING);
      for (let k = 0; k + 1 < RIBP.length; k++) {
        const [ta, ya] = RIBP[k], [tb, yb] = RIBP[k + 1], [ua, va] = PROF[k], [ub, vb] = PROF[k + 1];
        face('stone', [P3(L, sa, ta, ya), P3(L, sb, ta, ya), P3(L, sb, tb, yb), P3(L, sa, tb, yb)], null, toward);
        face('stone', [P3(L, sa, ta, ya), P3(L, sa, tb, yb), P3(L, sa, ub, vb), P3(L, sa, ua, va)], null, P3(L, sa - 1, 0, SPRING));
        face('stone', [P3(L, sb, ta, ya), P3(L, sb, tb, yb), P3(L, sb, ub, vb), P3(L, sb, ua, va)], null, P3(L, sb + 1, 0, SPRING));
      }
    }
    // colliders: the side walls (inner face a little in from the bricks, for the ribs), gap at the door; the vault top
    for (const side of [-1, 1]) {
      const t0 = side * (W - 0.12), t1 = side * (W + T);
      if (side === d.side) { legLB(L, 0, d.s0, t0, t1, 0, CROWN + 0.3); legLB(L, d.s1, L.len, t0, t1, 0, CROWN + 0.3); } else legLB(L, 0, L.len, t0, t1, 0, CROWN + 0.3);
    }
    legLB(L, 0, L.len, -(W + T), W + T, CROWN, CROWN + 0.4);
    // the door through the wall (jambs, lintel, sill) and the chamber behind it
    const tn = d.side * W, tw = d.side * (W + T), tf = d.side * (W + T + 4), cs0 = d.s0 - 2, cs1 = d.s1 + 2, CH = 3.0, sc = (d.s0 + d.s1) / 2;
    const mid = P3(L, sc, (tn + tw) / 2, 1.1);
    face('brick', [P3(L, d.s0, tn, 0), P3(L, d.s0, tw, 0), P3(L, d.s0, tw, SPRING), P3(L, d.s0, tn, SPRING)], null, mid);
    face('brick', [P3(L, d.s1, tn, 0), P3(L, d.s1, tw, 0), P3(L, d.s1, tw, SPRING), P3(L, d.s1, tn, SPRING)], null, mid);
    face('stone', [P3(L, d.s0, tn, SPRING), P3(L, d.s1, tn, SPRING), P3(L, d.s1, tw, SPRING), P3(L, d.s0, tw, SPRING)], null, down(mid));
    face('floor', [P3(L, d.s0, tn, FY), P3(L, d.s1, tn, FY), P3(L, d.s1, tw, FY), P3(L, d.s0, tw, FY)], null, up(mid));
    const cc = P3(L, sc, (tw + tf) / 2, 1.5);
    const cpan = (m, s0, t0, y0, s1, t1, y1, sA, tA, yA) => { const o = P3(L, s0, t0, y0); panel(m, o, sub(P3(L, s1, t1, y1), o), sub(P3(L, sA, tA, yA), o), cc); };
    cpan('floor', cs0, tw, FY, cs1, tw, FY, cs0, tf, FY);               // floor
    cpan('brick', cs0, tw, CH, cs1, tw, CH, cs0, tf, CH);                         // ceiling
    cpan('brick', cs0, tf, 0, cs1, tf, 0, cs0, tf, CH);                           // far wall
    cpan('brick', cs0, tw, 0, cs0, tf, 0, cs0, tw, CH);                           // end walls
    cpan('brick', cs1, tw, 0, cs1, tf, 0, cs1, tw, CH);
    cpan('brick', cs0, tw, 0, d.s0, tw, 0, cs0, tw, CH);                          // the near wall round the door
    cpan('brick', d.s1, tw, 0, cs1, tw, 0, d.s1, tw, CH);
    cpan('brick', d.s0, tw, SPRING, d.s1, tw, SPRING, d.s0, tw, CH);
    legLB(L, cs0 - T, cs1 + T, tf, tf + d.side * T, 0, CH + 0.4);                 // chamber colliders
    legLB(L, cs0 - T, cs0, tw, tf, 0, CH + 0.4); legLB(L, cs1, cs1 + T, tw, tf, 0, CH + 0.4);
    legLB(L, cs0, cs1, tw, tf, CH, CH + 0.4);
    // a stone bench along the far wall, a heap of fallen bricks in a corner
    { const a = P3(L, cs0 + 0.5, tf - d.side * 0.55, 0), b = P3(L, cs1 - 0.5, tf, 0.45); box(a[0], a[1], a[2], b[0], b[1], b[2], 'stone'); }
    for (let k = 0; k < 7; k++) { const s = cs1 - 0.4 - R() * 1.2, t = tw + d.side * (0.3 + R() * 1.2), p = P3(L, s, t, 0); const hw = 0.11 + R() * 0.05, h = 0.05 + 0.05 * (k % 3); box(p[0] - hw, k < 3 ? 0 : 0.06, p[2] - 0.06, p[0] + hw, (k < 3 ? 0 : 0.06) + h, p[2] + 0.06, 'brick', { solid: false }); }
  }

  // ------------------------------------------------ the junctions: square rooms, flat brick ceilings, arched openings
  for (const J of JUNCTIONS) {
    const { x0, z0, x1, z1, H, holes } = J, c = [(x0 + x1) / 2, 2, (z0 + z1) / 2];
    const hole = ctr => ctr === undefined ? null : PROF.map(([t, y]) => [ctr + t, y]);
    archWall('brick', { axis: 'x', at: z0 }, x0, x1, 0, H, hole(holes.n), c);
    archWall('brick', { axis: 'x', at: z1 }, x0, x1, 0, H, hole(holes.s), c);
    archWall('brick', { axis: 'z', at: x0 }, z0, z1, 0, H, hole(holes.w), c);
    archWall('brick', { axis: 'z', at: x1 }, z0, z1, 0, H, hole(holes.e), c);
    panel('brick', [x0, H, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], [c[0], 0, c[2]]);
    panel('floor', [x0, FY, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], [c[0], 3, c[2]]);
    const wallBox = (axis, at, a0, a1, out, ctr) => { // a wall's collider, split round an opening
      const seg = (p, q) => { if (q - p < 1e-3) return; if (axis === 'x') box(p, 0, Math.min(at, at + out), q, H + 0.4, Math.max(at, at + out), 'brick', { draw: false }); else box(Math.min(at, at + out), 0, p, Math.max(at, at + out), H + 0.4, q, 'brick', { draw: false }); };
      if (ctr === undefined) seg(a0, a1); else { seg(a0, ctr - W); seg(ctr + W, a1); }
    };
    wallBox('x', z0, x0 - T, x1 + T, -T, holes.n); wallBox('x', z1, x0 - T, x1 + T, T, holes.s);
    wallBox('z', x0, z0, z1, -T, holes.w); wallBox('z', x1, z0, z1, T, holes.e);
    box(x0, H, z0, x1, H + 0.4, z1, 'brick', { draw: false });
  }
  // J1: part of the ceiling came down long ago (rubble in the north-west corner, roots through the gap)
  for (let k = 0; k < 16; k++) { const x = 64.4 + R() * 2.6, z = -3.5 + R() * 2.2, h = 0.08 + R() * 0.3 * (1 - k / 20), hw = 0.12 + R() * 0.22; box(x - hw, 0, z - hw * 0.7, x + hw, h, z + hw * 0.7, k % 3 ? 'brick' : 'stone', { solid: false }); }
  box(64, 0, -3.8, 66.2, 0.35, -1.9, 'brick', { draw: false }); // the heap, as one low step

  // ------------------------------------------------ the cellar: landing, steps down, Ayesha's lantern, the bakery door
  {
    const c = [-1, 2.5, 0];
    archWall('brick', { axis: 'x', at: -W }, -6, 4, 0, ENTRY_H, null, c); archWall('brick', { axis: 'x', at: W }, -6, 4, 0, ENTRY_H, null, c);
    archWall('brick', { axis: 'z', at: -6 }, -W, W, LAND, ENTRY_H, null, c);
    archWall('brick', { axis: 'z', at: 4 }, -W, W, 0, ENTRY_H, PROF, [0, 3, 0]);
    panel('brick', [-6, ENTRY_H, -W], [10, 0, 0], [0, 0, 2 * W], c);
    panel('floor', [-6, LAND, -W], [6, 0, 0], [0, 0, 2 * W], [-3, 5, 0]);
    face('stone', [[0, LAND - 0.3, -W], [0, LAND, -W], [0, LAND, W], [0, LAND - 0.3, W]], null, [2, 1, 0]);
    for (let k = 0; k < 7; k++) {
      const xa = 0.4 * k, xb = 0.4 * (k + 1), top = LAND - 0.3 * (k + 1);
      face('stone', [[xa, top, -W], [xb, top, -W], [xb, top, W], [xa, top, W]], null, [xa, top + 1, 0]);
      face('stone', [[xb, top - 0.3, -W], [xb, top, -W], [xb, top, W], [xb, top - 0.3, W]], null, [xb + 1, top, 0]);
      box(xa, 0, -W, xb, top, W, 'stone', { draw: false });
    }
    panel('floor', [2.8, FY, -W], [1.2, 0, 0], [0, 0, 2 * W], [3, 2, 0]);
    box(-6, 0, -W, 0, LAND, W, 'stone', { draw: false });                                     // the landing block
    box(-6.6, 0, -W - T, 4, ENTRY_H + 0.4, -W, 'brick', { draw: false }); box(-6.6, 0, W, 4, ENTRY_H + 0.4, W + T, 'brick', { draw: false });
    box(-6.6, 0, -W, -6, ENTRY_H + 0.4, W, 'brick', { draw: false }); box(-6, ENTRY_H, -W, 4, ENTRY_H + 0.4, W, 'brick', { draw: false });
    // the door back up to the bakery: planks in a frame, an iron ring
    // (props get no baked light: the door is drawn lamplit, warm wood with dark seams, so it reads as a door, not a hole)
    box(-6, LAND, -0.75, -5.94, LAND + 2.3, 0.75, 'glow', { solid: false, col: 0x5c3a22 });
    for (const z of [-0.45, -0.15, 0.15, 0.45]) box(-5.94, LAND + 0.05, z - 0.01, -5.93, LAND + 2.25, z + 0.01, 'glow', { solid: false, col: 0x2a190e }); // the planks
    for (const y of [0.5, 1.8]) box(-5.94, LAND + y, -0.72, -5.925, LAND + y + 0.08, 0.72, 'glow', { solid: false, col: 0x262321 }); // iron bands
    for (const z of [-0.75, 0.69]) box(-6, LAND, z, -5.9, LAND + 2.36, z + 0.06, 'prop', { solid: false, col: PROP.iron });
    box(-6, LAND + 2.3, -0.75, -5.9, LAND + 2.36, 0.75, 'prop', { solid: false, col: PROP.iron });
    // lamplight from the bakery above leaks under the door and round its edges
    box(-5.9, LAND + 0.005, -0.69, -5.86, LAND + 0.06, 0.69, 'glow', { solid: false, col: 0xffb35a });
    for (const z of [-0.69, 0.66]) box(-5.9, LAND + 0.06, z, -5.87, LAND + 2.26, z + 0.03, 'glow', { solid: false, col: 0xff9d3a });
    box(-5.9, LAND + 2.26, -0.69, -5.87, LAND + 2.3, 0.69, 'glow', { solid: false, col: 0xffa040 });
    box(-5.94, LAND + 1.05, 0.38, -5.9, LAND + 1.2, 0.5, 'prop', { solid: false, col: PROP.iron });
    // flour sacks and a basket Ayesha left on the landing
    box(-5.6, LAND, -W + 0.1, -5.0, LAND + 0.55, -W + 0.6, 'prop', { solid: false, col: 0xcfc4ad }); box(-4.9, LAND, -W + 0.1, -4.4, LAND + 0.45, -W + 0.55, 'prop', { solid: false, col: 0xbfb39b });
  }

  // ------------------------------------------------ the river end: steps up, the landing, the grille, the ledge
  {
    const z0 = EXIT.z - W, z1 = EXIT.z + W, c = [119, 3, EXIT.z];
    archWall('brick', { axis: 'x', at: z0 }, 112, 126, 0, EXIT_H, null, c); archWall('brick', { axis: 'x', at: z1 }, 112, 126, 0, EXIT_H, null, c);
    archWall('brick', { axis: 'z', at: 112 }, z0, z1, 0, EXIT_H, PROF.map(([t, y]) => [EXIT.z + t, y]), [113, 3, EXIT.z]);
    archWall('brick', { axis: 'z', at: 126 }, z0, z1, LAND, EXIT_H, EXITP, [120, 4, EXIT.z]);
    panel('brick', [112, EXIT_H, z0], [14, 0, 0], [0, 0, 2 * W], c);
    panel('floor', [112, FY, z0], [1, 0, 0], [0, 0, 2 * W], [112.5, 2, EXIT.z]);
    for (let k = 0; k < 8; k++) {
      const xa = 113 + 0.4 * k, top = 0.3 * (k + 1);
      face('stone', [[xa, top - 0.3, z0], [xa, top, z0], [xa, top, z1], [xa, top - 0.3, z1]], null, [xa - 1, top, EXIT.z]);
      if (k < 7) { face('stone', [[xa, top, z0], [xa + 0.4, top, z0], [xa + 0.4, top, z1], [xa, top, z1]], null, [xa, top + 1, EXIT.z]); box(xa, 0, z0, xa + 0.4, top, z1, 'stone', { draw: false }); }
    }
    panel('floor', [115.8, LAND, z0], [10.2, 0, 0], [0, 0, 2 * W], [120, 5, EXIT.z]);
    box(115.8, 0, z0, 126, LAND, z1, 'stone', { draw: false });
    box(112, 0, z0 - T, 126.6, EXIT_H + 0.4, z0, 'brick', { draw: false }); box(112, 0, z1, 126.6, EXIT_H + 0.4, z1 + T, 'brick', { draw: false });
    box(112, EXIT_H, z0, 126, EXIT_H + 0.4, z1, 'brick', { draw: false });
    const hl = EXITP[0][0], hr = EXITP[EXITP.length - 1][0], ctop = EXITP[5][1];
    box(126, 0, z0, 126.6, EXIT_H + 0.4, hl, 'brick', { draw: false }); box(126, 0, hr, 126.6, EXIT_H + 0.4, z1, 'brick', { draw: false });
    box(126, ctop - 0.05, hl, 126.6, EXIT_H + 0.4, hr, 'brick', { draw: false });
    // the reveal of the arch through the wall, and the sill
    const rc = [126.3, 3.6, EXIT.z];
    for (let k = 0; k + 1 < EXITP.length; k++) { const [a, y] = EXITP[k], [b, yb] = EXITP[k + 1]; face('stone', [[126, y, a], [126.6, y, a], [126.6, yb, b], [126, yb, b]], null, rc); }
    face('stone', [[126, LAND, hl], [126.6, LAND, hl], [126.6, LAND, hr], [126, LAND, hr]], null, [126.3, 4, EXIT.z]);
    // the iron grille (one collider) and the ledge beyond it, where the answered step into the light
    const archTop = z => { let y = LAND + 2; for (let k = 1; k + 1 < EXITP.length; k++) { const [a, ya] = EXITP[k], [b, yb] = EXITP[k + 1]; if (z >= a && z <= b && b > a) y = ya + (yb - ya) * (z - a) / (b - a); } return y; };
    for (let z = hl + 0.15; z < hr - 0.1; z += 0.2) box(126.27, LAND, z - 0.018, 126.33, archTop(z), z + 0.018, 'prop', { solid: false, col: PROP.iron });
    for (const y of [LAND + 0.15, LAND + 1.2, LAND + 2.0]) box(126.25, y, hl, 126.35, y + 0.05, hr, 'prop', { solid: false, col: PROP.iron });
    box(126.2, LAND, hl, 126.4, ctop, hr, 'prop', { draw: false });
    panel('stone', [126.6, LAND, EXIT.z - 3], [5, 0, 0], [0, 0, 6], [128, 5, EXIT.z]);
    face('river', [[136, 0, EXIT.z - 16], [136, 0, EXIT.z + 16], [136, 20, EXIT.z + 16], [136, 20, EXIT.z - 16]], [[0, 0], [1, 0], [1, 1], [0, 1]], [120, 4, EXIT.z]);
  }

  // ------------------------------------------------ lamps: an iron bracket, a clay dish, a flame (the light is baked)
  for (const Lp of LAMPS) {
    if (Lp.river) continue;
    if (Lp.lantern) { // a hurricane lantern on a hook
      const { x, y, z } = Lp;
      box(x - 0.02, y + 0.2, z - 0.02, x + 0.02, y + 0.55, W, 'prop', { solid: false, col: PROP.iron });
      box(x - 0.11, y - 0.2, z - 0.11, x + 0.11, y - 0.16, z + 0.11, 'prop', { solid: false, col: PROP.iron });
      box(x - 0.09, y + 0.16, z - 0.09, x + 0.09, y + 0.2, z + 0.09, 'prop', { solid: false, col: PROP.iron });
      box(x - 0.07, y - 0.16, z - 0.07, x + 0.07, y + 0.16, z + 0.07, 'glow', { solid: false, col: 0xffb35a });
      continue;
    }
    const { x, y, z } = Lp, L = Lp.L;
    const side = Lp.chamber ? L.door.side : Lp.side, sx = -L.dz * side, sz = L.dx * side, wx = Math.abs(sx) > 0.5; // (sx, sz): towards the wall, 0.2 m away
    const ex = x + sx * 0.2, ez = z + sz * 0.2; // the bracket, from the dish back into the wall
    box(Math.min(x, ex) - (wx ? 0 : 0.02), y - 0.12, Math.min(z, ez) - (wx ? 0.02 : 0), Math.max(x, ex) + (wx ? 0 : 0.02), y - 0.08, Math.max(z, ez) + (wx ? 0.02 : 0), 'prop', { solid: false, col: PROP.iron });
    box(x - 0.09, y - 0.08, z - 0.09, x + 0.09, y - 0.02, z + 0.09, 'prop', { solid: false, col: PROP.clay });
    box(x - 0.025, y - 0.02, z - 0.025, x + 0.025, y + 0.09, z + 0.025, 'glow', { solid: false, col: 0xffa040 });
    // soot above the flame (a dark smear on the bricks)
    const wsx = x + sx * 0.19, wsz = z + sz * 0.19;
    face('prop', wx ? [[wsx, y + 0.15, z - 0.18], [wsx, y + 0.15, z + 0.18], [wsx, y + 0.9, z + 0.1], [wsx, y + 0.9, z - 0.1]] : [[x - 0.18, y + 0.15, wsz], [x + 0.18, y + 0.15, wsz], [x + 0.1, y + 0.9, wsz], [x - 0.1, y + 0.9, wsz]], null, [x - sx, y, z - sz], lin(0x0d0a08));
  }

  // ------------------------------------------------ roots through the vault, puddles, fallen bricks
  const ribbon = (x, ytop, z, length, w) => { // a hanging root: a tapering, twisting ribbon in 5 pieces
    let px = x, pz = z, py = ytop, a = R() * Math.PI;
    for (let k = 0; k < 5; k++) {
      const seg = length / 5, ww = w * (1 - k / 5.5), nx2 = px + (R() - 0.5) * 0.12, nz2 = pz + (R() - 0.5) * 0.12, ny2 = py - seg, a2 = a + (R() - 0.5) * 0.9, ww2 = w * (1 - (k + 1) / 5.5);
      const c1 = Math.cos(a) * ww, s1 = Math.sin(a) * ww, c2 = Math.cos(a2) * ww2, s2 = Math.sin(a2) * ww2;
      face('root', [[px - c1, py, pz - s1], [px + c1, py, pz + s1], [nx2 + c2, ny2, nz2 + s2], [nx2 - c2, ny2, nz2 - s2]], null, [px + s1 * 10, py, pz - c1 * 10]);
      px = nx2; pz = nz2; py = ny2; a = a2;
    }
  };
  const rootAt = (L, s) => { for (let k = 0; k < 3; k++) { const t = (R() - 0.5) * 1.6, p = P3(L, s + (R() - 0.5) * 0.8, t, 0); ribbon(p[0], archY(t) - 0.03, p[2], 0.7 + R() * 1.1, 0.02 + R() * 0.025); } };
  for (const [li, s] of [[0, 14], [0, 28.5], [0, 31], [0, 47], [0, 58.5], [1, 5], [1, 13.5], [1, 22.5], [1, 35], [2, 7], [2, 16], [2, 25.5], [2, 29], [2, 37]]) rootAt(LEGS[li], s);
  for (let k = 0; k < 9; k++) ribbon(64.4 + R() * 2.4, 5, -3.4 + R() * 2, 1.2 + R() * 1.6, 0.03); // through the broken ceiling of J1
  for (const L of LEGS) { const d = L.door, p = P3(L, (d.s0 + d.s1) / 2 + 1.2, d.side * (W + T + 2.6), 0); for (let k = 0; k < 4; k++) ribbon(p[0] + (R() - 0.5), 3.0, p[2] + (R() - 0.5), 0.4 + R() * 0.6, 0.02); }
  const puddle = (x, z, rx, rz) => { const n = 9, y = FY + 0.018 + R() * 0.006, rr = []; for (let k = 0; k < n; k++) rr.push(0.7 + R() * 0.3); for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2, b = (k + 1) / n * Math.PI * 2, r1 = rr[k], r2 = rr[(k + 1) % n]; face('water', [[x, y, z], [x + Math.cos(a) * rx * r1, y, z + Math.sin(a) * rz * r1], [x + Math.cos(b) * rx * r2, y, z + Math.sin(b) * rz * r2]], null, [x, y + 1, z]); } };
  for (const [li, s, t, rs, rt] of [[0, 11, 0.4, 1.4, 0.7], [0, 26, -0.6, 0.9, 0.6], [0, 43, 0.1, 2.0, 0.9], [0, 56, -0.3, 1.1, 0.8], [1, 8, 0.5, 1.6, 0.7], [1, 20, -0.4, 1.0, 0.6], [1, 33, 0.2, 2.2, 1.0], [2, 4, -0.5, 1.2, 0.8], [2, 15, 0.3, 1.8, 0.9], [2, 30, -0.2, 1.3, 0.7], [2, 38, 0.4, 0.9, 0.5]]) {
    const L = LEGS[li], p = P3(L, s, t, 0), [rx, rz] = L.dx ? [rs, rt] : [rt, rs]; puddle(p[0], p[2], rx, rz);
  }
  puddle(67.4, 46.8, 2.2, 1.9); puddle(68.6, 1.2, 1.0, 1.3);
  for (const L of LEGS) for (let k = 0; k < 6; k++) { const s = 2 + R() * (L.len - 4), side = R() < 0.5 ? -1 : 1, p = P3(L, s, side * (W - 0.25 - R() * 0.2), 0), hw = 0.1 + R() * 0.05; box(p[0] - hw, 0, p[2] - hw * 0.6, p[0] + hw, 0.06 + R() * 0.04, p[2] + hw * 0.6, 'brick', { solid: false }); }
}

// ---------------------------------------------------------------- textures (canvas)
function canvasTex(THREE, mk, w, h, draw, repeat = true) {
  const c = mk(); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function textures(THREE, mk) {
  const T = {};
  // thin Mughal-era lakhori bricks in dark lime mortar, damp and salted (one 2 x 2 m tile)
  T.brick = canvasTex(THREE, mk, 256, 256, (g, w, h) => {
    g.fillStyle = '#5a4a3c'; g.fillRect(0, 0, w, h);
    const ch = 6.4, bw = 25.6;
    for (let r = 0; r < h / ch; r++) for (let x = -(r % 2) * bw / 2; x < w; x += bw) {
      const v = Math.random(), R = 112 + v * 46 | 0, G = 62 + v * 24 | 0, B = 44 + v * 16 | 0;
      g.fillStyle = `rgb(${R},${G},${B})`; g.fillRect(x + 1, r * ch + 1.2, bw - 1.6, ch - 1.6);
      if (Math.random() < 0.12) { g.fillStyle = 'rgba(30,20,14,0.5)'; g.fillRect(x + 1, r * ch + 1.2, (bw - 1.6) * Math.random(), ch - 1.6); } // broken faces
    }
    for (let k = 0; k < 14; k++) { // damp patches and white salt (efflorescence)
      const x = Math.random() * w, y = Math.random() * h, r = 14 + Math.random() * 40, gr = g.createRadialGradient(x, y, 0, x, y, r);
      const salt = k % 3 === 0; gr.addColorStop(0, salt ? 'rgba(220,214,196,0.28)' : 'rgba(18,16,12,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    for (let k = 0; k < 6; k++) { const x = Math.random() * w; g.fillStyle = 'rgba(20,24,18,0.25)'; g.fillRect(x, 0, 2 + Math.random() * 4, h); } // water streaks
  });
  // carved sandstone for the ribs and steps
  T.stone = canvasTex(THREE, mk, 128, 128, (g, w, h) => {
    g.fillStyle = '#8c7d68'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { const v = 90 + Math.random() * 70 | 0; g.fillStyle = `rgba(${v},${v - 8},${v - 20},0.35)`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3); }
    g.strokeStyle = 'rgba(40,32,24,0.7)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2); g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  });
  // wet earth over sunken bricks
  T.floor = canvasTex(THREE, mk, 256, 256, (g, w, h) => {
    g.fillStyle = '#3a2f25'; g.fillRect(0, 0, w, h);
    for (let r = 0; r < 20; r++) for (let x = (r % 2) * 13; x < w; x += 26) if (Math.random() < 0.6) { const v = Math.random(); g.fillStyle = `rgb(${88 + v * 40 | 0},${52 + v * 18 | 0},${40 + v * 12 | 0})`; g.fillRect(x + 1, r * 12.8 + 1, 24, 10.8); }
    for (let k = 0; k < 18; k++) { const x = Math.random() * w, y = Math.random() * h, r = 10 + Math.random() * 34, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(22,18,14,0.75)'); gr.addColorStop(1, 'rgba(22,18,14,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
  });
  // the river at the last hour of night: cold mist, the far bank, a launch's lights, the water (not repeating)
  T.river = canvasTex(THREE, mk, 512, 512, (g, w, h) => {
    let gr = g.createLinearGradient(0, 0, 0, h * 0.62); gr.addColorStop(0, '#46586a'); gr.addColorStop(0.7, '#8e9fae'); gr.addColorStop(1, '#b4c1cb');
    g.fillStyle = gr; g.fillRect(0, 0, w, h * 0.62);
    g.fillStyle = '#3b4652'; g.beginPath(); g.moveTo(0, h * 0.6); for (let x = 0; x <= w; x += 16) g.lineTo(x, h * 0.585 - Math.random() * 10 - (x > 180 && x < 300 ? 14 : 0)); g.lineTo(w, h * 0.63); g.lineTo(0, h * 0.63); g.fill(); // the far bank
    gr = g.createLinearGradient(0, h * 0.62, 0, h); gr.addColorStop(0, '#7d8f9d'); gr.addColorStop(0.4, '#4e6272'); gr.addColorStop(1, '#22303a');
    g.fillStyle = gr; g.fillRect(0, h * 0.62, w, h * 0.38);
    for (let k = 0; k < 90; k++) { const y = h * 0.63 + Math.random() * h * 0.36, x = Math.random() * w; g.fillStyle = `rgba(200,214,224,${0.05 + Math.random() * 0.12})`; g.fillRect(x, y, 10 + Math.random() * 50, 1); }
    for (const [x, y] of [[332, 300], [340, 301], [350, 300], [205, 296], [470, 298]]) { g.fillStyle = 'rgba(255,214,140,0.9)'; g.fillRect(x, y, 3, 2); g.fillStyle = 'rgba(255,214,140,0.18)'; g.fillRect(x - 1, y + 6, 5, 22); }
    gr = g.createLinearGradient(0, h * 0.45, 0, h * 0.72); gr.addColorStop(0, 'rgba(190,204,214,0)'); gr.addColorStop(0.5, 'rgba(190,204,214,0.35)'); gr.addColorStop(1, 'rgba(190,204,214,0)');
    g.fillStyle = gr; g.fillRect(0, h * 0.45, w, h * 0.27); // a band of mist on the water
  }, false);
  return T;
}

// ---------------------------------------------------------------- the answered: one silhouette, instanced
function figureGeometries(THREE) {
  const merge = (parts) => {
    const pos = [], nor = [];
    for (const g0 of parts) { const g = g0.index ? g0.toNonIndexed() : g0; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.computeBoundingSphere(); return geo;
  };
  const cyl = (rt, rb, h, x, y, z, rx = 0, rz = 0, seg = 6) => { const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, false); g.rotateX(rx); g.rotateZ(rz); g.translate(x, y, z); return g; };
  const torso = cyl(0.17, 0.13, 0.56, 0, 1.17, 0); torso.scale(1, 1, 0.7);
  const hips = cyl(0.14, 0.15, 0.14, 0, 0.88, 0); hips.scale(1, 1, 0.75);
  const neck = cyl(0.045, 0.05, 0.1, 0, 1.49, 0.02, 0.25);
  const head = new THREE.SphereGeometry(0.105, 6, 4); head.scale(0.9, 1.1, 1); head.translate(0, 1.6, 0.07); // bowed forward
  const armL = cyl(0.04, 0.05, 0.62, -0.215, 1.12, 0.02, 0.06, -0.05, 5), armR = cyl(0.04, 0.05, 0.62, 0.215, 1.12, 0.02, 0.06, 0.05, 5);
  const body = merge([torso, hips, neck, head, armL, armR]);
  const leg = new THREE.CylinderGeometry(0.065, 0.05, 0.88, 5, 1, false); leg.translate(0, -0.44, 0); // pivot at the hip
  return { body, leg: merge([leg]) };
}

// ---------------------------------------------------------------- the module
export function createTunnel({ THREE, scene, createCanvas = () => document.createElement('canvas') }) {
  const OX = ORIGIN.x, OZ = ORIGIN.z;
  const Tx = textures(THREE, createCanvas);
  const bakeU = { value: 1 };
  const baked = mat => { // vertex colour = baked lamp light, added as emission on top of the albedo (the torch still works)
    mat.vertexColors = true;
    mat.onBeforeCompile = sh => {
      sh.uniforms.uBake = bakeU;
      sh.fragmentShader = 'uniform float uBake;\n' + sh.fragmentShader.replace('#include <color_fragment>', '')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * vColor * uBake;');
    };
    mat.customProgramCacheKey = () => 'tunnel-bake';
    return mat;
  };
  const mats = {
    brick: baked(new THREE.MeshLambertMaterial({ map: Tx.brick })),
    stone: baked(new THREE.MeshLambertMaterial({ map: Tx.stone })),
    floor: baked(new THREE.MeshLambertMaterial({ map: Tx.floor })),
    water: baked(new THREE.MeshPhongMaterial({ color: 0x1a2026, specular: 0x9ab0c0, shininess: 90 })),
    root: baked(new THREE.MeshLambertMaterial({ color: 0x5a3f2a, side: THREE.DoubleSide })),
    prop: new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x0b0907 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    river: new THREE.MeshBasicMaterial({ map: Tx.river, fog: false }),
  };
  const B = builder(); buildTunnel(B);
  const group = new THREE.Group(); group.name = 'lalbagh-tunnel'; group.position.set(OX, 0, OZ); group.visible = false;
  for (const [k, geo] of Object.entries(B.geometries(THREE))) {
    const m = new THREE.Mesh(geo, mats[k] || mats.prop);
    m.castShadow = k === 'brick' || k === 'stone'; m.receiveShadow = k !== 'glow' && k !== 'river'; m.frustumCulled = true; group.add(m);
  }
  // the answered
  const FG = figureGeometries(THREE), N = WALKERS.length + STILL.length;
  const figMat = new THREE.MeshLambertMaterial({ color: 0x17181c, emissive: 0x040507 });
  const bodyIM = new THREE.InstancedMesh(FG.body, figMat, N), legIM = new THREE.InstancedMesh(FG.leg, figMat, N * 2);
  bodyIM.frustumCulled = legIM.frustumCulled = false; // instances span the whole tunnel
  group.add(bodyIM, legIM);
  scene.add(group);

  const solids = B.solids.map(b => [b[0] + OX, b[1], b[2] + OZ, b[3] + OX, b[4], b[5] + OZ]);
  const rnd = rng(77);
  const figs = [];
  for (let i = 0; i < N; i++) {
    const w = i < WALKERS.length ? WALKERS[i] : null, st = w ? null : STILL[i - WALKERS.length];
    figs.push({ walker: !!w, s0: w ? w[0] : 0, off: w ? w[1] : 0, speed: w ? w[2] : 0, home: st, h: 0.93 + rnd() * 0.12, wd: 0.92 + rnd() * 0.16, ph: rnd() * 6.28,
      s: 0, x: 0, y: 0, z: 0, yaw: 0, touched: false, fade: 1, gone: false });
  }
  const answered = figs.map(() => ({ x: 0, y: 0, z: 0, yaw: 0, still: false, touched: false, shown: true }));
  const tmp = {}, M4 = new THREE.Matrix4(), L4 = new THREE.Matrix4(), H4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  function place(f, snap) {
    if (f.walker) { pathAt(f.s, f.off, tmp); if (snap) { f.x = tmp.x; f.z = tmp.z; f.yaw = Math.atan2(tmp.dx, tmp.dz); } f.y = tmp.y; }
    else if (snap) { f.x = f.home.x; f.z = f.home.z; f.y = 0; f.yaw = f.home.yaw; }
  }
  function reset() {
    for (const f of figs) { f.s = f.s0; f.touched = false; f.fade = 1; f.gone = false; place(f, true); }
    sync(0);
  }
  function sync(time) { // instance matrices from the figures
    figs.forEach((f, i) => {
      const sc = f.gone ? 0.001 : f.fade, walking = f.walker && !f.touched && !f.gone;
      const bob = walking ? Math.abs(Math.sin(time * f.speed * 5.2 + f.ph)) * 0.025 : 0;
      Q.setFromAxisAngle(Y, f.yaw); V.set(f.x, f.y + bob, f.z); S.set(f.wd * sc, f.h * sc, f.wd * sc);
      M4.compose(V, Q, S); bodyIM.setMatrixAt(i, M4);
      const sw = walking ? Math.sin(time * f.speed * 5.2 + f.ph) * 0.32 : 0;
      for (const k of [0, 1]) {
        H4.makeRotationX(k ? sw : -sw); H4.setPosition(k ? 0.085 : -0.085, 0.88, 0);
        L4.multiplyMatrices(M4, H4); legIM.setMatrixAt(i * 2 + k, L4);
      }
      const a = answered[i]; a.x = f.x + OX; a.y = f.y; a.z = f.z + OZ; a.yaw = f.yaw; a.still = !f.walker; a.touched = f.touched; a.shown = !f.gone;
    });
    bodyIM.instanceMatrix.needsUpdate = true; legIM.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------ where things are
  const ROOMS = [ // local rectangles of the walkable inside: x0, z0, x1, z1, top
    [-6, -W, 4, W, ENTRY_H], [64, -3.8, 71.6, 3.8, 5], [64, 43.8, 71.6, 51.4, 5], [112, EXIT.z - W, 126.6, EXIT.z + W, EXIT_H],
  ];
  for (const L of LEGS) {
    const a = P3(L, 0, -W, 0), b = P3(L, L.len, W, 0); ROOMS.push([Math.min(a[0], b[0]), Math.min(a[2], b[2]), Math.max(a[0], b[0]), Math.max(a[2], b[2]), CROWN]);
    const d = L.door, c = P3(L, d.s0 - 2, d.side * W, 0), e = P3(L, d.s1 + 2, d.side * (W + T + 4), 0); ROOMS.push([Math.min(c[0], e[0]), Math.min(c[2], e[2]), Math.max(c[0], e[0]), Math.max(c[2], e[2]), 3]);
  }
  function indoors(x, y, z) {
    const lx = x - OX, lz = z - OZ; if (y < -1) return false;
    for (const r of ROOMS) if (lx > r[0] - 0.05 && lx < r[2] + 0.05 && lz > r[1] - 0.05 && lz < r[3] + 0.05 && y < r[4] + 0.3) return true;
    return false;
  }
  function spawnPoints(x, z, n = 3) {
    const s = pathProject(x - OX, z - OZ), out = [];
    for (const d of [-16, 14, -24, 22, -30, 28, -12, 12]) {
      const q = s + d; if (q < 2 || q > FLOOR_END - 1) continue;
      pathAt(q, (out.length % 2 ? 0.5 : -0.5), tmp); out.push({ x: tmp.x + OX, z: tmp.z + OZ });
      if (out.length >= n) break;
    }
    return out;
  }
  function addColliders(phys, ai) {
    solids.forEach((b, k) => phys.addBox('tunnel' + k, (b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2, (b[3] - b[0]) / 2, (b[4] - b[1]) / 2, (b[5] - b[2]) / 2, 0));
    if (ai) ai.addBuildingTile('tunnel', solids.filter(b => b[1] < 1).map(b => ({ ring: new Float32Array([b[0], b[2], b[3], b[2], b[3], b[5], b[0], b[5]]), h: b[4] })));
  }
  function removeColliders(phys, ai) { solids.forEach((b, k) => phys.removeBox('tunnel' + k)); if (ai) ai.removeBuildingTile('tunnel'); }

  // ------------------------------------------------ per frame
  let time = 0;
  const api = {
    entry: { x: OX - 4.6, y: LAND, z: OZ, yaw: -Math.PI / 2 },
    exit: { x: OX + EXIT.x, z: OZ + EXIT.z }, exitR: EXIT_R,
    onTouch: null, answered, group,
    addColliders, removeColliders, indoors, spawnPoints, reset,
    // the walking line down the middle of the passage (Ayesha leads the way along it): s = metres from the cellar stair
    pathLen: PATH_LEN,
    guideAt(s, out = {}) { const q = pathAt(Math.max(0, Math.min(PATH_LEN, s)), 0, {}); out.x = q.x + OX; out.y = q.y; out.z = q.z + OZ; out.yaw = Math.atan2(q.dx, q.dz); return out; },
    guideProject(x, z) { const sx = x - OX, sz = z - OZ; return sx > PATH[3][0] - 0.5 ? Math.min(PATH_LEN, PATH_S[3] + Math.max(0, sx - PATH[3][0])) : pathProject(sx, sz); },
    setVisible(on) { group.visible = !!on; },
    touch(i) { const f = figs[i]; if (f) f.touched = true; },
    update(dt, player) {
      if (!group.visible) return false;
      dt = Math.min(dt, 0.1); time += dt;
      const fl = Math.sin(time * 7.3) * Math.sin(time * 3.1 + 1.3);
      bakeU.value = 1 + 0.05 * fl + (Math.random() < 0.02 ? -0.06 : 0);
      mats.glow.color.setScalar(0.88 + 0.12 * fl);
      const px = player ? player.x - OX : 1e9, pz = player ? player.z - OZ : 1e9, py = player ? player.y : 0;
      const k = 1 - Math.exp(-dt * 2.2);
      for (let i = 0; i < figs.length; i++) {
        const f = figs[i];
        if (f.walker && !f.touched) {
          if (f.gone) { // waits beyond the light until the stair foot is out of the player's sight, then comes again
            if (Math.hypot(px - PATH[0][0], pz - PATH[0][2]) > 20 && !figs.some(g => g.walker && !g.gone && g.s < 6)) { f.gone = false; f.s = 0; f.fade = 1; place(f, true); }
            continue;
          }
          f.s += f.speed * dt; pathAt(f.s, f.off, tmp);
          f.x += (tmp.x - f.x) * k; f.z += (tmp.z - f.z) * k; f.y = tmp.y;
          let dy = Math.atan2(tmp.dx, tmp.dz) - f.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); f.yaw += dy * k;
          f.fade = f.s < S_GATE ? 1 : Math.max(0, 1 - (f.s - S_GATE) / (S_END - S_GATE));
          if (f.s >= S_END) f.gone = true;
        } else if (f.touched && player) { // it stops, and turns to the one who touched it
          let dy = Math.atan2(px - f.x, pz - f.z) - f.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); f.yaw += dy * Math.min(1, dt * 0.8);
        }
        if (player && !f.touched && !f.gone && f.fade > 0.3 && Math.abs(py - f.y) < 1.5 && Math.hypot(px - f.x, pz - f.z) < TOUCH_R) {
          f.touched = true; if (api.onTouch) api.onTouch(i);
        }
      }
      sync(time);
      return !!player && py > LAND - 0.6 && Math.hypot(px - EXIT.x, pz - EXIT.z) < EXIT_R;
    },
    debug: { solids, tris: B.tris() + N * (FG.body.attributes.position.count / 3) + N * 2 * (FG.leg.attributes.position.count / 3), ORIGIN, PATH_LEN, LAMPS, mats },
  };
  reset();
  return api;
}
