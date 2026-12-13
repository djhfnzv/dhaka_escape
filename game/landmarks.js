// landmarks.js: hand-built places players can walk into, built in code like fuelstations.js (one source of boxes for both
// the drawn model and the physics), so what you see is exactly what you bump into.
//
//   Baitul Mukarram National Mosque (Paltan) on its OSM footprint, which this replaces: a white cube on a raised
//     plinth (it was modelled on the Kaaba, so no dome), verandas on three sides, the east courtyard (sahn) with an
//     ablution pool and the gate. Inside: the prayer hall (carpet rows facing the qibla, west), mihrab and minbar,
//     columns, chandeliers, and a gallery on three sides reached by two stairs. The Nishi keep out of it (a safe zone).
//   The dawn launch at Sadarghat, "MV Bhorer Alo" (Morning Light): a three-deck Buriganga passenger launch moored
//     beside a floating pontoon. Walk up the gangway; stairs lead to the cabin deck and the roof by the wheelhouse.
//     Boarding it between 5 and 7 AM ends the story (main.js).
//
// API: const L = createLandmarks({ THREE, scene, launchAt: { x, z, a } })
//   L.skipRing(ring)            true for OSM outlines a landmark replaces (worldstream skipBuilding hook)
//   L.addColliders(phys, ai)    fixed boxes; the mosque's walls for the AI navmesh
//   L.update(x, z, R, night)    show what is within R; night 0..1 lights lamps and floodlights
//   L.safe                      [{ x, z, r }] no-go circles for the Nishi (main.js refreshSafe)
//   L.aboard(x, y, z)           true when standing on the launch
//   L.indoors(x, y, z)          true under a roof (the prayer hall, the launch's main deck): no rain there
//   L.places                    goto targets: [{ keys, x, z, name: [en, bn] }]
//   L.launchGate                { x, z }: the foot of the pontoon steps (the story's last waypoint)
// Coordinates: world metres (x east, z south); local frames are mapped like fuelstations.js: a heading a turns local
// (u, v) into (x + u cos a + v sin a, z - u sin a + v cos a), which is three.js rotation.y = a and physics addBox(.., a).

const C = { // colours
  marble: 0xeeece6, plinth: 0xd9d4c8, plaster: 0xf1eadb, stone: 0xc9c2b2, dark: 0x3b3f44, gold: 0xc9a44a, green: 0x1f6b4a,
  rail: 0xdedbd2, water: 0x2f7d8c, hullRed: 0x7a1d1d, hullWhite: 0xf2f0ea, red: 0xc0282d, blue: 0x1f5fa8, teal: 0x19a7a0,
  deck: 0x8a6a48, steel: 0x5f6870, yellow: 0xe8c21a, cabin: 0xf4efe4, wood: 0x7a5232, glass: 0x2a3440,
};

// ---------------------------------------------------------------- geometry builder: per-material buffers + collider list
function builder(THREE) {
  const groups = {}, solids = [], col = new THREE.Color();
  const G = k => groups[k] || (groups[k] = { p: [], n: [], c: [], uv: [] });
  const UVT = { facade: [6, 6, 1.2], inner: [4, 6, 1.2], carpet: [1.25, 1.25, 0], marble: [2, 2, 0], deck: [3, 3, 0], body: [1, 1, 0], glow: [1, 1, 0], water: [4, 4, 0] };
  function quad(m, v, nrm, color = 0xffffff, uv) {
    const g = G(m); col.setHex(color).convertSRGBToLinear();
    const t = UVT[m] || [1, 1, 0];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const p = v[k]; g.p.push(p[0], p[1], p[2]); g.n.push(nrm[0], nrm[1], nrm[2]); g.c.push(col.r, col.g, col.b);
      if (uv) g.uv.push(uv[k][0], uv[k][1]);
      else { // planar, in metres: walls by their horizontal axis and height, floors by x/z
        const h = Math.abs(nrm[1]) > 0.5 ? [p[0], p[2]] : [Math.abs(nrm[0]) > 0.5 ? p[2] * -Math.sign(nrm[0]) : p[0] * Math.sign(nrm[2]), p[1] - t[2]];
        g.uv.push(h[0] / t[0], h[1] / t[1]);
      }
    }
  }
  function tri(m, a, b, c, color) { // flat-shaded triangle, counter-clockwise from the front
    const g = G(m); col.setHex(color).convertSRGBToLinear();
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const p of [a, b, c]) { g.p.push(...p); g.n.push(nx, ny, nz); g.c.push(col.r, col.g, col.b); g.uv.push(p[0] / 2, p[2] / 2); }
  }
  // a box; m = material or { px, nx, py, ny, pz, nz } per face; skip = faces left out; solid = also a collider
  function box(x0, y0, z0, x1, y1, z1, color, m = 'body', { solid = true, skip = '', draw = true } = {}) {
    if (x1 < x0) [x0, x1] = [x1, x0]; if (y1 < y0) [y0, y1] = [y1, y0]; if (z1 < z0) [z0, z1] = [z1, z0];
    const F = {
      px: [[[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]], nx: [[[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]],
      py: [[[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]], ny: [[[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]],
      pz: [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]], nz: [[[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]],
    };
    if (draw) for (const f of Object.keys(F)) { if (skip.includes(f)) continue; const mm = typeof m === 'string' ? m : (m[f] || m.all || 'body'); quad(mm, F[f][0], F[f][1], typeof color === 'object' ? (color[f] ?? color.all) : color); }
    if (solid) solids.push([x0, y0, z0, x1, y1, z1]);
  }
  // a wall along x (axis 'x': spans x0..x1 at z0..z1) or along z, with rectangular openings [{ a, b, y0, y1 }] measured
  // along its length; outer = the face that gets material mOut ('+'/'-' side of the thin axis)
  function wall(axis, a0, a1, t0, t1, y0, y1, holes, color, mOut, mIn, outer) {
    const mk = (s0, s1, h0, h1) => {
      if (s1 - s0 < 0.01 || h1 - h0 < 0.01) return;
      const faces = axis === 'x' ? { pz: outer === '+' ? mOut : mIn, nz: outer === '+' ? mIn : mOut, all: mOut } : { px: outer === '+' ? mOut : mIn, nx: outer === '+' ? mIn : mOut, all: mOut };
      if (axis === 'x') box(s0, h0, t0, s1, h1, t1, color, faces); else box(t0, h0, s0, t1, h1, s1, color, faces);
    };
    const hs = [...holes].sort((p, q) => p.a - q.a); let s = a0;
    for (const h of hs) { mk(s, h.a, y0, y1); mk(h.a, h.b, y0, h.y0); mk(h.a, h.b, h.y1, y1); s = h.b; }
    mk(s, a1, y0, y1);
  }
  // straight stairs: n steps of rise r and tread d from (x, z) at height y0, climbing along +dir axis ('+x' etc.), width w
  function stairs(x, z, y0, n, r, d, w, dir, color, m = 'marble') {
    for (let k = 0; k < n; k++) {
      const top = y0 + r * (k + 1), s0 = d * k, s1 = d * (k + 1);
      if (dir === '+x') box(x + s0, y0, z, x + s1, top, z + w, color, m);
      else if (dir === '-x') box(x - s1, y0, z, x - s0, top, z + w, color, m);
      else if (dir === '+z') box(x, y0, z + s0, x + w, top, z + s1, color, m);
      else box(x, y0, z - s1, x + w, top, z - s0, color, m);
    }
  }
  function geometries() {
    const out = {};
    for (const [k, g] of Object.entries(groups)) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(g.c, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
      geo.computeBoundingSphere(); out[k] = geo;
    }
    return out;
  }
  return { quad, tri, box, wall, stairs, solids, geometries };
}

// ---------------------------------------------------------------- textures (canvas)
function canvasTex(THREE, mk, w, h, draw, repeat = true) {
  const c = mk(); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const noise = (g, w, h, n, a) => { for (let i = 0; i < n; i++) { const v = 200 + Math.random() * 55 | 0; g.fillStyle = `rgba(${v},${v},${v - 6},${a})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3); } };
function textures(THREE, mk) {
  const T = {};
  // the cube's facade: white stone with deep vertical slots in pairs and a thin band (one 6 x 6 m tile)
  T.facade = canvasTex(THREE, mk, 256, 256, (g, w, h) => {
    g.fillStyle = '#f7f6f2'; g.fillRect(0, 0, w, h); noise(g, w, h, 1200, 0.18);
    for (const x of [60, 180]) { g.fillStyle = '#c9c7c0'; g.fillRect(x - 3, 40, 22, 176); g.fillStyle = '#6d7277'; g.fillRect(x, 44, 16, 168); g.fillStyle = '#8b9095'; g.fillRect(x, 44, 16, 26); }
    g.fillStyle = '#e4e1d8'; g.fillRect(0, 0, w, 8); g.fillRect(0, 240, w, 3);
  });
  // inner walls: cream plaster with blind pointed arches outlined in gold and green (one 4 x 6 m tile)
  T.inner = canvasTex(THREE, mk, 256, 384, (g, w, h) => {
    g.fillStyle = '#f3ecdc'; g.fillRect(0, 0, w, h); noise(g, w, h, 900, 0.15);
    const arch = (x0, x1, top, bot, fill) => { const cx = (x0 + x1) / 2, r = (x1 - x0) / 2; g.beginPath(); g.moveTo(x0, bot); g.lineTo(x0, top + r); g.quadraticCurveTo(x0, top, cx, top - r * 0.35); g.quadraticCurveTo(x1, top, x1, top + r); g.lineTo(x1, bot); g.closePath(); g.fillStyle = fill; g.fill(); };
    arch(40, 216, 90, 372, '#c9a44a'); arch(52, 204, 104, 372, '#e9dfc7'); arch(70, 186, 130, 372, '#1f6b4a'); arch(80, 176, 142, 372, '#f6f0e2');
    g.fillStyle = '#c9a44a'; g.fillRect(0, 0, w, 14); g.fillStyle = '#1f6b4a'; g.fillRect(0, 14, w, 6);
  });
  // prayer carpet: deep red with a gold saff line and a niche per prayer row (rows run north-south, facing west)
  T.carpet = canvasTex(THREE, mk, 128, 128, (g, w, h) => {
    g.fillStyle = '#8a1622'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#6c0f19'; for (let y = 0; y < h; y += 8) g.fillRect(0, y, w, 3);
    g.fillStyle = '#d9b45a'; g.fillRect(0, 0, 10, h);
    g.fillStyle = '#a82434'; g.beginPath(); g.moveTo(26, 20); g.quadraticCurveTo(14, 64, 26, 108); g.lineTo(60, 108); g.lineTo(60, 20); g.closePath(); g.fill();
    g.strokeStyle = '#d9b45a'; g.lineWidth = 3; g.stroke();
  });
  T.marble = canvasTex(THREE, mk, 128, 128, (g, w, h) => {
    g.fillStyle = '#e8e4da'; g.fillRect(0, 0, w, h); noise(g, w, h, 500, 0.3);
    g.strokeStyle = '#bdb6a6'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
    g.strokeStyle = 'rgba(150,140,120,0.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(10, 90); g.bezierCurveTo(40, 60, 70, 110, 120, 70); g.stroke();
  });
  T.deck = canvasTex(THREE, mk, 128, 128, (g, w, h) => {
    g.fillStyle = '#8d6c49'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) { g.fillStyle = y % 32 ? '#7e5f3f' : '#94724e'; g.fillRect(0, y, w, 15); g.fillStyle = '#4e3a26'; g.fillRect(0, y + 15, w, 1); }
  });
  T.water = canvasTex(THREE, mk, 64, 64, (g, w, h) => { g.fillStyle = '#3b8fa0'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,0.18)'; for (let i = 0; i < 40; i++) g.fillRect(Math.random() * w, Math.random() * h, 8, 1); });
  // sign atlas (not repeating): 0 mosque name, 1 launch name (hull), 2 mihrab, 3 cabin doors, 4 launch name (wheelhouse)
  T.sign = canvasTex(THREE, mk, 1024, 1024, (g) => {
    const bn = '"Hind Siliguri", "Baloo Da 2", sans-serif', en = '"Baloo Da 2", "Hind Siliguri", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // 0: y 0..256 mosque gate board
    g.fillStyle = '#1f6b4a'; g.fillRect(0, 0, 1024, 256); g.strokeStyle = '#c9a44a'; g.lineWidth = 10; g.strokeRect(10, 10, 1004, 236);
    g.fillStyle = '#f6e7b4'; g.font = `800 92px ${bn}`; g.fillText('বায়তুল মোকাররম জাতীয় মসজিদ', 512, 100, 960);
    g.font = `700 52px ${en}`; g.fillText('BAITUL MUKARRAM NATIONAL MOSQUE', 512, 192, 960);
    // 1: y 256..384 hull name, white on blue
    g.fillStyle = '#1f5fa8'; g.fillRect(0, 256, 1024, 128); g.fillStyle = '#ffffff'; g.font = `800 76px ${bn}`; g.fillText('এমভি ভোরের আলো', 300, 322, 560); g.font = `700 46px ${en}`; g.fillText('MV BHORER ALO', 810, 322, 380);
    // 2: x 0..256, y 384..768 mihrab: gold pointed arch with a green niche
    g.fillStyle = '#c9a44a'; g.fillRect(0, 384, 256, 384);
    g.fillStyle = '#e8d49a'; g.beginPath(); g.moveTo(28, 768); g.lineTo(28, 530); g.quadraticCurveTo(28, 420, 128, 400); g.quadraticCurveTo(228, 420, 228, 530); g.lineTo(228, 768); g.closePath(); g.fill();
    g.fillStyle = '#1f6b4a'; g.beginPath(); g.moveTo(52, 768); g.lineTo(52, 545); g.quadraticCurveTo(52, 455, 128, 438); g.quadraticCurveTo(204, 455, 204, 545); g.lineTo(204, 768); g.closePath(); g.fill();
    g.strokeStyle = '#c9a44a'; g.lineWidth = 4; for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(128, 600, 18 + k * 12, Math.PI, 2 * Math.PI); g.stroke(); }
    // 3: x 256..768, y 384..640 a row of cabin doors (4)
    g.fillStyle = '#f4efe4'; g.fillRect(256, 384, 512, 256);
    for (let k = 0; k < 4; k++) { const x = 272 + k * 128; g.fillStyle = '#2f6f9e'; g.fillRect(x, 420, 70, 210); g.fillStyle = '#9fc4dd'; g.fillRect(x + 12, 436, 46, 50); g.fillStyle = '#e8c21a'; g.fillRect(x + 56, 530, 8, 8); g.fillStyle = '#7a1d1d'; g.font = `700 26px ${en}`; g.fillText(String(101 + k), x + 100, 450); }
    g.fillStyle = '#c0282d'; g.fillRect(256, 384, 512, 18);
    // 4: x 0..1024, y 768..896 wheelhouse board
    g.fillStyle = '#ffffff'; g.fillRect(0, 768, 1024, 128); g.fillStyle = '#c0282d'; g.font = `800 80px ${bn}`; g.fillText('ভোরের আলো', 300, 832, 560); g.fillStyle = '#1f5fa8'; g.font = `700 48px ${en}`; g.fillText('DHAKA – BARISHAL', 780, 832, 440);
  }, false);
  return T;
}
const SIGN = { mosque: [0, 0.75, 1, 1], hull: [0, 0.625, 1, 0.75], mihrab: [0, 0.25, 0.25, 0.625], doors: [0.25, 0.375, 0.75, 0.625], wheel: [0, 0.125, 1, 0.25] };
const rectUV = r => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];

// ================================================================ Baitul Mukarram (world coordinates)
// OSM footprint: main block x 1467.4..1543, z 2225.9..2309.3 plus the qibla wing x 1435.7..1467.4, z 2250.3..2288
const MQ = { X0: 1474, X1: 1520, Z0: 2245.4, Z1: 2291.4, FL: 1.2, T: 0.8, TOP: 31.2, GY: 7.2, CEIL: 13.2, ZC: 2268.4 };
function buildMosque(B) {
  const { box, wall, stairs, quad } = B, { X0, X1, Z0, Z1, FL, T, TOP, GY, CEIL, ZC } = MQ;
  const PX0 = 1467.4, PX1 = 1543, PZ0 = 2225.9, PZ1 = 2309.3;
  // plinth with steps: east (full length), north and south (the gates)
  box(PX0, 0, PZ0, PX1 - 1.6, FL, PZ1, { all: C.plinth, py: C.marble }, { py: 'marble', all: 'flood' });
  for (let k = 0; k < 4; k++) box(PX1 - 1.6 + 0.4 * k, 0, PZ0, PX1 - 1.2 + 0.4 * k, FL - 0.3 * k, PZ1, C.stone, { py: 'marble', all: 'body' });
  for (const [z, s] of [[PZ0, -1], [PZ1, 1]]) for (let k = 0; k < 3; k++) box(1486, 0, z + s * 0.4 * k, 1532, FL - 0.3 * (k + 1), z + s * 0.4 * (k + 1), C.stone, { py: 'marble', all: 'body' });
  // the qibla wing (solid) and its plinth
  box(1436.2, 0, 2250.8, PX0, FL, 2287.5, C.plinth, 'body');
  box(1437, FL, 2251.6, X0, 15.2, 2286.7, C.marble, { all: 'facade', py: 'body', ny: 'body' });
  box(1436.6, 15.2, 2251.2, X0, 15.8, 2287.1, C.stone, 'flood');
  // the cube: four walls with doors (ground) and windows (gallery level), the roof, a cornice
  const doorsE = [ZC - 12, ZC, ZC + 12].map(z => ({ a: z - 2.2, b: z + 2.2, y0: FL, y1: FL + 5.2 }));
  const winE = [ZC - 18, ZC - 6, ZC + 6, ZC + 18].map(z => ({ a: z - 1.2, b: z + 1.2, y0: GY + 1.1, y1: GY + 4.3 }));
  const doorNS = [{ a: 1494.8, b: 1499.2, y0: FL, y1: FL + 5.2 }], winNS = [1482, 1508].map(x => ({ a: x - 1.2, b: x + 1.2, y0: GY + 1.1, y1: GY + 4.3 }));
  wall('z', Z0, Z1, X1 - T, X1, FL, TOP, [...doorsE, ...winE], C.marble, 'facade', 'inner', '+');            // east
  wall('z', Z0, Z1, X0, X0 + T, FL, TOP, [], C.marble, 'facade', 'inner', '-');                                // west (qibla)
  wall('x', X0 + T, X1 - T, Z0, Z0 + T, FL, TOP, [...doorNS, ...winNS], C.marble, 'facade', 'inner', '-');  // north
  wall('x', X0 + T, X1 - T, Z1 - T, Z1, FL, TOP, [...doorNS, ...winNS], C.marble, 'facade', 'inner', '+');  // south
  box(X0 - 0.4, TOP, Z0 - 0.4, X1 + 0.4, TOP + 0.9, Z1 + 0.4, C.stone, 'flood');                              // cornice + roof
  box(X0 + T, CEIL, Z0 + T, X1 - T, CEIL + 0.4, Z1 - T, C.plaster, 'lit', { skip: 'py' });                    // hall ceiling
  // ground hall: carpet, columns, mihrab, minbar
  const ix0 = X0 + T, ix1 = X1 - T, iz0 = Z0 + T, iz1 = Z1 - T;
  quad('carpet', [[ix0, FL + 0.012, iz1], [ix1, FL + 0.012, iz1], [ix1, FL + 0.012, iz0], [ix0, FL + 0.012, iz0]], [0, 1, 0], 0xffffff);
  // galleries (north, south, east) with holes over the stairs; railings on the open edges
  const GN = iz0 + 8, GS = iz1 - 8, GE = ix1 - 8, SL = GY - 0.4, stairX0 = 1500.6, stairX1 = 1507.2;
  const slab = (x0, x1, z0, z1) => { box(x0, SL, z0, x1, GY, z1, { all: C.plaster, py: 0xffffff }, { py: 'carpet', all: 'lit' }); };
  slab(ix0, stairX0, iz0, iz0 + 2.2); slab(stairX1, ix1, iz0, iz0 + 2.2); slab(ix0, ix1, iz0 + 2.2, GN);     // north (hole over the stair)
  slab(ix0, stairX0, iz1 - 2.2, iz1); slab(stairX1, ix1, iz1 - 2.2, iz1); slab(ix0, ix1, GS, iz1 - 2.2);     // south
  slab(GE, ix1, GN, GS);                                                                                       // east
  const rail = (x0, z0, x1, z1) => box(x0, GY, z0, x1, GY + 1.05, z1, C.gold, 'lit');
  rail(ix0, GN, GE, GN + 0.15); rail(ix0, GS - 0.15, GE, GS); rail(GE - 0.15, GN, GE, GS);
  rail(stairX0, iz0 + 2.2, stairX1, iz0 + 2.35); rail(stairX1, iz0, stairX1 + 0.15, iz0 + 2.35);              // around the stair holes
  rail(stairX0, iz1 - 2.35, stairX1, iz1 - 2.2); rail(stairX1, iz1 - 2.35, stairX1 + 0.15, iz1);
  stairs(stairX1, iz0, FL, 20, 0.3, 0.33, 2.2, '-x', C.marble);                                               // up to the north gallery
  stairs(stairX1, iz1 - 2.2, FL, 20, 0.3, 0.33, 2.2, '-x', C.marble);                                         // and the south one
  for (const x of [1484, 1494, 1504]) for (const z of [GN, GS]) box(x - 0.55, FL, z - 0.55, x + 0.55, CEIL, z + 0.55, C.plaster, 'lit');
  for (const z of [GN, ZC - 7, ZC + 7, GS]) box(GE - 0.55, FL, z - 0.55, GE + 0.55, CEIL, z + 0.55, C.plaster, 'lit');
  for (const x of [1483, 1503]) for (const z of [ZC - 8, ZC + 8]) box(x - 0.45, FL, z - 0.45, x + 0.45, CEIL, z + 0.45, C.plaster, 'lit');
  // mihrab (a framed niche panel on the qibla wall) and the minbar beside it
  box(ix0, FL, ZC - 2.6, ix0 + 0.35, FL + 7.2, ZC + 2.6, C.gold, 'body');
  quad('sign', [[ix0 + 0.36, FL, ZC + 2.2], [ix0 + 0.36, FL, ZC - 2.2], [ix0 + 0.36, FL + 6.6, ZC - 2.2], [ix0 + 0.36, FL + 6.6, ZC + 2.2]], [1, 0, 0], 0xffffff, rectUV(SIGN.mihrab));
  for (let k = 0; k < 6; k++) box(ix0 + 0.4, FL, ZC + 3.4, ix0 + 3.6 - 0.45 * k, FL + 0.35 * (k + 1), ZC + 4.6, C.wood, 'body'); // steps up towards the wall
  box(ix0 + 0.4, FL + 2.1, ZC + 3.4, ix0 + 1.0, FL + 4.8, ZC + 4.6, C.wood, 'body', { solid: false });
  // chandeliers: rings of lamps under the ceiling, and lamps along the gallery edges
  const glowRing = (x, z, y, r) => { for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; B.box(x + Math.cos(a) * r - 0.14, y, z + Math.sin(a) * r - 0.14, x + Math.cos(a) * r + 0.14, y + 0.35, z + Math.sin(a) * r + 0.14, 0xfff1c8, 'glow', { solid: false }); } B.box(x - 0.04, y + 0.3, z - 0.04, x + 0.04, CEIL, z + 0.04, C.gold, 'body', { solid: false }); };
  for (const x of [1488, 1500]) for (const z of [ZC - 6.5, ZC + 6.5]) glowRing(x, z, 10.2, 1.6);
  glowRing(1493, ZC, 9.4, 2.6);
  for (let x = ix0 + 3; x < ix1; x += 6) for (const z of [iz0 + 0.01, iz1 - 0.31]) box(x - 0.3, GY + 3.6, z, x + 0.3, GY + 4.0, z + 0.3, 0xfff1c8, 'glow', { solid: false });
  // verandas (north, south, east): a slab on columns along the cube
  const ver = (x0, z0, x1, z1, cols) => { box(x0, 6.6, z0, x1, 7.1, z1, { all: C.marble, ny: C.plaster }, { ny: 'lit', all: 'flood' }); for (const [x, z] of cols) box(x - 0.4, FL, z - 0.4, x + 0.4, 6.6, z + 0.4, C.marble, 'flood'); };
  const cN = [], cS = [], cE = [];
  for (let x = X0 + 2; x <= X1 + 4; x += 5.6) { cN.push([x, Z0 - 5.6]); cS.push([x, Z1 + 5.6]); }
  for (let z = Z0 + 3.2; z < Z1 - 2; z += 6.4) cE.push([X1 + 5.6, z]);
  ver(X0, Z0 - 6, X1 + 6, Z0, cN); ver(X0, Z1, X1 + 6, Z1 + 6, cS); ver(X1, Z0, X1 + 6, Z1, cE);
  // the courtyard: ablution pool, lamp posts, and the east gate with its name board
  box(1528, FL, ZC - 7, 1536, FL + 0.55, ZC - 6.6, C.stone, 'body'); box(1528, FL, ZC + 6.6, 1536, FL + 0.55, ZC + 7, C.stone, 'body');
  box(1528, FL, ZC - 6.6, 1528.4, FL + 0.55, ZC + 6.6, C.stone, 'body'); box(1535.6, FL, ZC - 6.6, 1536, FL + 0.55, ZC + 6.6, C.stone, 'body');
  quad('water', [[1528.4, FL + 0.4, ZC + 6.6], [1535.6, FL + 0.4, ZC + 6.6], [1535.6, FL + 0.4, ZC - 6.6], [1528.4, FL + 0.4, ZC - 6.6]], [0, 1, 0], 0xffffff);
  for (const [x, z] of [[1530, 2232], [1530, 2303], [1538, 2240], [1538, 2296], [1500, 2231], [1500, 2304]]) { box(x - 0.12, FL, z - 0.12, x + 0.12, FL + 4.2, z + 0.12, C.dark, 'body'); box(x - 0.3, FL + 4.2, z - 0.3, x + 0.3, FL + 4.7, z + 0.3, 0xfff1c8, 'glow', { solid: false }); }
  const gz0 = ZC - 10, gz1 = ZC + 10;
  box(1538.6, FL, gz0 - 1.6, 1540.6, 10.4, gz0, C.marble, 'flood'); box(1538.6, FL, gz1, 1540.6, 10.4, gz1 + 1.6, C.marble, 'flood');
  box(1538.6, 8.2, gz0, 1540.6, 10.4, gz1, C.marble, 'flood');
  quad('sign', [[1540.62, 8.35, gz1 - 0.2], [1540.62, 8.35, gz0 + 0.2], [1540.62, 10.25, gz0 + 0.2], [1540.62, 10.25, gz1 - 0.2]], [1, 0, 0], 0xffffff, rectUV(SIGN.mosque));
  quad('sign', [[1538.58, 8.35, gz0 + 0.2], [1538.58, 8.35, gz1 - 0.2], [1538.58, 10.25, gz1 - 0.2], [1538.58, 10.25, gz0 + 0.2]], [-1, 0, 0], 0xffffff, rectUV(SIGN.mosque));
}

// ================================================================ the launch (local frame: u along the bank, v out into the river)
// pontoon v 0..9 (deck 0.6), gangway v 9..11, hull v 11..23 and u -30..37 (main deck 1.8, cabin deck 4.9, roof 7.8)
const LN = { MAIN: 1.8, MID: 4.9, ROOF: 7.8, V0: 11, V1: 23, U0: -30, U1: 30, BOW: 37 };
function buildLaunch(B) {
  const { box, stairs, quad, tri } = B, { MAIN, MID, ROOF, V0, V1, U0, U1, BOW } = LN, VC = (V0 + V1) / 2;
  // pontoon: steel float with a plank deck, steps up from the bank, railings
  box(-14, -0.8, 0, 14, 0.6, 9, { all: C.steel, py: 0xffffff }, { py: 'deck', all: 'body' });
  box(-3, 0, -0.9, 3, 0.3, 0, C.steel, { py: 'deck', all: 'body' });
  // pipe railings (posts, a top and a middle rail); the collider is the whole 1 m panel
  const pipe = (u0, v0, u1, v1) => {
    box(u0, 0.6, v0, u1, 1.6, v1, 0, 'body', { draw: false });
    const along = u1 - u0 > v1 - v0, L = along ? u1 - u0 : v1 - v0, n = Math.max(1, Math.round(L / 1.6));
    for (let k = 0; k <= n; k++) { const t = k / n; if (along) { const u = u0 + (L - 0.12) * t; box(u, 0.6, v0, u + 0.12, 1.6, v1, C.yellow, 'paint', { solid: false }); } else { const v = v0 + (L - 0.12) * t; box(u0, 0.6, v, u1, 1.6, v + 0.12, C.yellow, 'paint', { solid: false }); } }
    for (const y of [1.0, 1.5]) box(u0, y, v0, u1, y + 0.08, v1, C.yellow, 'paint', { solid: false });
  };
  pipe(-14, 0, -13.88, 9); pipe(13.88, 0, 14, 9); pipe(-14, 8.88, -1.6, 9); pipe(1.6, 8.88, 14, 9);
  for (const u of [-10, 10]) box(u - 0.35, 0.6, 7.6, u + 0.35, 1.2, 8.3, C.dark, 'body'); // bollards
  // gangway: four steps from the pontoon to the main deck, with handrails
  stairs(-1.5, 9, 0.6, 4, 0.3, 0.5, 3, '+z', C.deck, 'deck');
  for (const u of [-1.65, 1.5]) box(u, 0.9, 9, u + 0.15, 2.4, 11, C.rail, 'body');
  // hull: dark red below the waterline band, white above with red / blue / green stripes; pointed bow (u 30..37)
  box(U0, -1.6, V0, U1, MAIN, V1, { all: C.hullWhite, py: 0xffffff }, { py: 'deck', all: 'paint' });
  box(U0 - 0.02, -1.6, V0 - 0.02, U1, 0.35, V1 + 0.02, C.hullRed, 'body', { solid: false, skip: 'pyny' });
  for (const [y, c] of [[0.95, C.red], [1.2, C.blue], [1.45, C.teal]]) box(U0 - 0.03, y, V0 - 0.03, U1, y + 0.18, V1 + 0.03, c, 'body', { solid: false, skip: 'pyny' });
  { // bow prism: deck triangle, two sloping sides (drawn), stepped colliders
    const a = [U1, MAIN, V0], b = [U1, MAIN, V1], tip = [BOW, MAIN + 0.6, VC], a0 = [U1, -1.6, V0], b0 = [U1, -1.6, V1], t0 = [BOW - 4, -1.6, VC];
    tri('deck', a, b, tip, 0xffffff); tri('paint', a0, a, tip, C.hullWhite); tri('paint', a0, tip, t0, C.hullRed); tri('paint', b, b0, tip, C.hullWhite); tri('paint', tip, b0, t0, C.hullRed);
    B.solids.push([U1, -1.6, V0 + 1.5, U1 + 2.5, MAIN, V1 - 1.5], [U1 + 2.5, -1.6, V0 + 3.5, U1 + 5, MAIN, V1 - 3.5]);
    box(U1, MAIN, VC - 0.2, BOW - 0.5, MAIN + 0.9, VC + 0.2, C.red, 'body', { solid: false });
  }
  // main deck: rails (gap at the gangway), pillars, the cabin-deck slab with a hole over the stairs, tube lights
  const rail = (u0, v0, u1, v1, y) => box(u0, y, v0, u1, y + 1.0, v1, C.rail, 'paint');
  rail(U0, V0, -1.6, V0 + 0.12, MAIN); rail(1.6, V0, U1, V0 + 0.12, MAIN); rail(U0, V1 - 0.12, U1, V1, MAIN); rail(U0, V0, U0 + 0.12, V1, MAIN);
  for (const s of [-1, 1]) box(U1, MAIN, s > 0 ? V1 - 1.62 : V0 + 1.5, U1 + 2.5, MAIN + 1.0, s > 0 ? V1 - 1.5 : V0 + 1.62, C.rail, 'body');
  for (let u = U0 + 1; u <= U1 - 1; u += 5.8) for (const v of [V0 + 0.3, V1 - 0.5]) box(u - 0.1, MAIN, v, u + 0.1, MID - 0.35, v + 0.2, C.blue, 'body');
  const SU0 = -21.4, SU1 = -17.9; // stair hole (main -> cabin deck), on the river side
  const slab = (u0, u1, v0, v1) => box(u0, MID - 0.35, v0, u1, MID, v1, { all: C.cabin, ny: C.cabin }, { py: 'deck', ny: 'lit', all: 'paint' });
  slab(U0 + 2, U1 - 2, V0, V1 - 1.6); slab(U0 + 2, SU0, V1 - 1.6, V1); slab(SU1, U1 - 2, V1 - 1.6, V1);
  stairs(SU1, V1 - 1.6, MAIN, 11, 0.282, 0.31, 1.5, '-x', C.deck, 'deck');
  for (let u = U0 + 4; u < U1 - 3; u += 6) box(u - 0.6, MID - 0.42, VC - 0.06, u + 0.6, MID - 0.36, VC + 0.06, 0xf4fbff, 'glow', { solid: false });
  // cabin deck: railings, a row of cabins (solid block) with doors drawn on both long sides, tube lights over the corridors
  const DV0 = 14.5, DV1 = 19.5, CU0 = -22, CU1 = 12;
  rail(U0 + 2, V0, U1 - 2, V0 + 0.12, MID); rail(U0 + 2, V1 - 0.12, SU0, V1, MID); rail(SU1, V1 - 0.12, U1 - 2, V1, MID);
  rail(U0 + 2, V0, U0 + 2.12, V1, MID); rail(U1 - 2.12, V0, U1 - 2, V1, MID);
  rail(SU0, V1 - 1.72, SU1, V1 - 1.6, MID); // beside the stair hole
  box(CU0, MID, DV0, CU1, ROOF - 0.3, DV1, C.cabin, 'paint');
  for (let u = CU0 + 1; u + 8 <= CU1; u += 8.5) {
    quad('sign', [[u + 8, MID, DV0 - 0.01], [u, MID, DV0 - 0.01], [u, ROOF - 0.5, DV0 - 0.01], [u + 8, ROOF - 0.5, DV0 - 0.01]], [0, 0, -1], 0xffffff, rectUV(SIGN.doors));
    quad('sign', [[u, MID, DV1 + 0.01], [u + 8, MID, DV1 + 0.01], [u + 8, ROOF - 0.5, DV1 + 0.01], [u, ROOF - 0.5, DV1 + 0.01]], [0, 0, 1], 0xffffff, rectUV(SIGN.doors));
  }
  // roof deck over the cabins (reached by stairs at the stern end), the wheelhouse forward, funnel and mast aft
  box(CU0 - 0.4, ROOF - 0.3, DV0 - 1.2, CU1 + 0.4, ROOF, DV1 + 1.2, C.cabin, { py: 'deck', ny: 'lit', all: 'paint' });
  rail(CU0 - 0.4, DV0 - 1.2, CU1 + 0.4, DV0 - 1.08, ROOF); rail(CU0 - 0.4, DV1 + 1.08, CU1 + 0.4, DV1 + 1.2, ROOF);
  rail(CU1 + 0.28, DV0 - 1.2, CU1 + 0.4, DV1 + 1.2, ROOF); rail(CU0 - 0.4, DV0 - 1.2, CU0 - 0.28, DV0 - 0.05, ROOF); rail(CU0 - 0.4, DV0 + 1.5, CU0 - 0.28, DV1 + 1.2, ROOF); // gap at the stairs
  stairs(CU0 - 3.6, DV0, MID, 10, 0.29, 0.31, 1.4, '+x', C.deck, 'deck');
  box(CU1, MID, DV0 - 1, CU1 + 8, ROOF + 2.6, DV1 + 1, { all: C.hullWhite }, 'paint');                            // wheelhouse
  box(CU1 + 8, ROOF + 0.2, DV0 - 0.8, CU1 + 8.05, ROOF + 1.8, DV1 + 0.8, C.glass, 'body', { solid: false });
  box(CU1 - 0.2, ROOF + 2.6, DV0 - 1.3, CU1 + 8.3, ROOF + 2.9, DV1 + 1.3, C.red, 'body');
  quad('sign', [[CU1 + 8.07, ROOF - 1.6, DV1 + 0.6], [CU1 + 8.07, ROOF - 1.6, DV0 - 0.6], [CU1 + 8.07, ROOF - 0.2, DV0 - 0.6], [CU1 + 8.07, ROOF - 0.2, DV1 + 0.6]], [1, 0, 0], 0xffffff, rectUV(SIGN.wheel));
  box(CU0 + 2, ROOF, VC - 0.9, CU0 + 3.8, ROOF + 4.2, VC + 0.9, C.dark, 'body');                                  // funnel
  box(CU0 + 2, ROOF + 3.2, VC - 0.92, CU0 + 3.8, ROOF + 3.7, VC + 0.92, C.red, 'body', { solid: false });
  box(CU1 + 3.8, ROOF + 2.9, VC - 0.08, CU1 + 4, ROOF + 7.5, VC + 0.08, C.dark, 'body', { solid: false });       // mast
  box(CU1 + 4, ROOF + 6.4, VC - 0.03, CU1 + 5.6, ROOF + 7.4, VC + 0.03, 0x1e7d3c, 'body', { solid: false });     // flag
  box(CU1 + 4.6, ROOF + 6.75, VC - 0.04, CU1 + 5.0, ROOF + 7.05, VC + 0.04, 0xd42a2a, 'body', { solid: false });
  // hull name boards on both sides, and lights along the cabin deck rail
  quad('sign', [[-10, 2.3, V0 - 0.05], [-26, 2.3, V0 - 0.05], [-26, 4.3, V0 - 0.05], [-10, 4.3, V0 - 0.05]], [0, 0, -1], 0xffffff, rectUV(SIGN.hull));
  quad('sign', [[-26, 2.3, V1 + 0.05], [-10, 2.3, V1 + 0.05], [-10, 4.3, V1 + 0.05], [-26, 4.3, V1 + 0.05]], [0, 0, 1], 0xffffff, rectUV(SIGN.hull));
  for (let u = U0 + 3; u < U1 - 2; u += 3) for (const v of [V0 - 0.05, V1 - 0.05]) box(u - 0.1, MID + 1.0, v, u + 0.1, MID + 1.15, v + 0.1, 0xfff1c8, 'glow', { solid: false });
}

// ================================================================ the module
export function createLandmarks({ THREE, scene, launchAt, createCanvas = () => document.createElement('canvas') }) {
  const T = textures(THREE, createCanvas);
  const mats = {
    body: new THREE.MeshLambertMaterial({ vertexColors: true }),
    facade: new THREE.MeshLambertMaterial({ map: T.facade, vertexColors: true, emissive: 0xffffff, emissiveMap: T.facade, emissiveIntensity: 0.1 }),
    lit: new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x6a665c }), // indoor plaster: ceilings, columns, gallery undersides (no sun reaches them)
    flood: new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0.0 }), // outdoor stone, floodlit at night
    paint: new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x4a4a4a }), // the launch's paintwork: readable on the shaded side too
    inner: new THREE.MeshLambertMaterial({ map: T.inner, emissive: 0xffffff, emissiveMap: T.inner, emissiveIntensity: 0.22 }),
    carpet: new THREE.MeshLambertMaterial({ map: T.carpet, emissive: 0xffffff, emissiveMap: T.carpet, emissiveIntensity: 0.2 }),
    marble: new THREE.MeshLambertMaterial({ map: T.marble, vertexColors: true }),
    deck: new THREE.MeshLambertMaterial({ map: T.deck, vertexColors: true, emissive: 0xffffff, emissiveMap: T.deck, emissiveIntensity: 0.18 }),
    water: new THREE.MeshPhongMaterial({ map: T.water, shininess: 80, specular: 0x88aacc }),
    sign: new THREE.MeshLambertMaterial({ map: T.sign, emissive: 0xffffff, emissiveMap: T.sign, emissiveIntensity: 0.2 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
  };
  const make = (build, matrix, name) => {
    const B = builder(THREE); build(B);
    const g = new THREE.Group(); g.name = name;
    for (const [k, geo] of Object.entries(B.geometries())) {
      const m = new THREE.Mesh(geo, mats[k] || mats.body); m.castShadow = k !== 'glow' && k !== 'sign'; m.receiveShadow = true; g.add(m);
    }
    g.matrixAutoUpdate = false; if (matrix) g.matrix.copy(matrix); g.matrixWorldNeedsUpdate = true;
    scene.add(g); return { g, solids: B.solids };
  };
  const mosque = make(buildMosque, null, 'baitul-mukarram');
  mosque.cx = (MQ.X0 + MQ.X1) / 2 - 4; mosque.cz = MQ.ZC;
  let launch = null;
  if (launchAt) {
    const { x, z, a } = launchAt, c = Math.cos(a), s = Math.sin(a);
    const m = new THREE.Matrix4().makeRotationY(a).setPosition(x, 0, z);
    launch = make(buildLaunch, m, 'launch');
    launch.W = (u, v) => ({ x: x + u * c + v * s, z: z - u * s + v * c });
    launch.L = (wx, wz) => { const dx = wx - x, dz = wz - z; return { u: dx * c - dz * s, v: dx * s + dz * c }; };
    launch.a = a;
  }

  // the OSM outline the mosque replaces (and anything else whose centre falls inside the plinth)
  function skipRing(ring) {
    const n = ring.length / 2; let x = 0, z = 0; for (let k = 0; k < n; k++) { x += ring[2 * k] / n; z += ring[2 * k + 1] / n; }
    return x > 1436 && x < 1543 && z > 2226 && z < 2309 && !(x < 1467 && (z < 2250 || z > 2288));
  }
  function addColliders(phys, ai) {
    mosque.solids.forEach((b, k) => phys.addBox('mosque' + k, (b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2, (b[3] - b[0]) / 2, (b[4] - b[1]) / 2, (b[5] - b[2]) / 2, 0));
    if (launch) launch.solids.forEach((b, k) => { const w = launch.W((b[0] + b[3]) / 2, (b[2] + b[5]) / 2); phys.addBox('launch' + k, w.x, (b[1] + b[4]) / 2, w.z, (b[3] - b[0]) / 2, (b[4] - b[1]) / 2, (b[5] - b[2]) / 2, launch.a); });
    if (ai) ai.addBuildingTile('mosque', [{ ring: new Float32Array([1436.2, 2250.8, MQ.X0, 2250.8, MQ.X0, MQ.Z0, MQ.X1, MQ.Z0, MQ.X1, MQ.Z1, MQ.X0, MQ.Z1, MQ.X0, 2287.5, 1436.2, 2287.5]), h: 31 }]);
  }
  function update(x, z, R, night) {
    mosque.g.visible = Math.hypot(mosque.cx - x, mosque.cz - z) < R + 120;
    if (launch) { const w = launch.W(0, 17); launch.g.visible = Math.hypot(w.x - x, w.z - z) < R + 80; }
    mats.facade.emissiveIntensity = 0.1 + 0.3 * night; mats.flood.emissiveIntensity = 0.22 * night; // floodlit at night
    mats.inner.emissiveIntensity = 0.22 + 0.25 * night; mats.carpet.emissiveIntensity = 0.2 + 0.2 * night;
    mats.sign.emissiveIntensity = 0.2 + 0.7 * night;
  }
  // under a roof (rain is not drawn, the rain does not refill water): the prayer hall, and the launch's main deck
  function indoors(x, y, z) {
    if (x > MQ.X0 && x < MQ.X1 && z > MQ.Z0 && z < MQ.Z1 && y > MQ.FL - 0.5 && y < MQ.CEIL) return true;
    if (!launch) return false;
    const { u, v } = launch.L(x, z);
    return y > LN.MAIN - 0.3 && y < LN.MID - 0.4 && v > LN.V0 && v < LN.V1 && u > LN.U0 + 2 && u < LN.U1 - 2;
  }
  function aboard(x, y, z) {
    if (!launch) return false;
    const { u, v } = launch.L(x, z);
    return y > LN.MAIN - 0.3 && v > LN.V0 - 0.2 && v < LN.V1 + 0.2 && u > LN.U0 - 0.2 && u < LN.BOW;
  }
  const places = [{ keys: ['baitul mukarram', 'baitul mokarram', 'national mosque', 'mosque', 'বায়তুল মোকাররম', 'মসজিদ'], x: 1550, z: MQ.ZC, name: ['Baitul Mukarram National Mosque', 'বায়তুল মোকাররম জাতীয় মসজিদ'] }];
  let launchGate = null;
  if (launch) { launchGate = launch.W(0, -3); places.push({ keys: ['launch', 'ship', 'boat', 'লঞ্চ', 'ভোরের আলো'], x: launchGate.x, z: launchGate.z, name: ['the launch, MV Bhorer Alo', 'লঞ্চ, এমভি ভোরের আলো'] }); }
  const safe = [{ x: 1494, z: MQ.ZC, r: 34 }];
  return { skipRing, addColliders, update, aboard, indoors, places, launchGate, safe, mosque, launch, debug: { MQ, LN } };
}
