// landmarks.js: hand-built places players can walk into, built in code like fuelstations.js (one source of boxes for both
// the drawn model and the physics), so what you see is exactly what you bump into.
//
//   Baitul Mukarram National Mosque (Paltan) on its OSM footprint, which this replaces: a white cube on a raised
//     plinth (it was modelled on the Kaaba, so no dome), verandas on three sides, the east courtyard (sahn) with an
//     ablution pool and the gate. Inside: the prayer hall (carpet rows facing the qibla, west), mihrab and minbar,
//     columns, chandeliers, and a gallery on three sides reached by two stairs. The Nishi keep out of it (a safe zone).
//   The dawn launch at Sadarghat, "MV Bhorer Alo" (Morning Light): a three-deck Buriganga passenger launch moored
//     beside a floating pontoon. Walk up the gangway; stairs lead to the cabin deck and the roof, and the wheelhouse
//     opens off the roof. She sails (L.launch.depart()) down the Buriganga with everyone aboard: the ship's colliders
//     ride a kinematic body (physics.js addKinematicBoxes), people on deck are carried by L.launch.carry(); the pontoon
//     and the gangway stay. See docs/integration/launch_voyage.md.
//
// API: const L = createLandmarks({ THREE, scene, launchAt: { x, z, a }, inWater })   (inWater optional: exact bank test)
//   L.skipRing(ring)            true for OSM outlines a landmark replaces (worldstream skipBuilding hook)
//   L.addColliders(phys, ai)    fixed boxes; the mosque's walls for the AI navmesh
//   L.update(x, z, R, night)    show what is within R; night 0..1 lights lamps and floodlights
//   L.safe                      [{ x, z, r }] no-go circles for the Nishi (main.js refreshSafe)
//   L.aboard(x, y, z)           true when standing on the launch
//   L.indoors(x, y, z)          true under a roof (the prayer hall, the launch's main deck): no rain there
//   L.places                    goto targets: [{ keys, x, z, name: [en, bn] }]
//   L.launchGate                { x, z }: the foot of the pontoon steps (the story's last waypoint; the pontoon stays)
//   L.launch                    the ship: depart(), update(dt), setEngine(on), steer(-1..1), setSearchlight(on),
//                               state(), carry(x, y, z), posts { searchlight, engine, stern, wheel }, deckSpot(k),
//                               toWorld(u, v), toLocal(x, z), snapshot(), applySnapshot(a), reset()
//   createVoyage, riverPath     the voyage maths alone (no three.js), for tests and tools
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
  // the searchlight's pool on the water: a soft round glow (not repeating)
  T.glow = canvasTex(THREE, mk, 64, 64, (g, w, h) => {
    const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.55, 'rgba(255,255,255,0.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, h);
  }, false);
  // the wake: foam streaks, bright at the stern (canvas top = uv v 1) and gone by the far end, faded at the sides
  T.wake = canvasTex(THREE, mk, 64, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 420; i++) { const x = Math.random() * w, y = Math.random() * h, f = (1 - y / h) ** 1.6 * Math.sin(Math.PI * x / w); g.fillStyle = `rgba(235,245,250,${(0.25 + 0.6 * Math.random()) * f})`; g.fillRect(x, y, 1 + Math.random() * 2, 4 + Math.random() * 14); }
  }, false);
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
// pontoon v 0..9 (deck 0.6), gangway v 9..11, hull v 11..23 and u -30..37 (main deck 1.8, cabin deck 4.9, roof 7.8).
// The pontoon and the gangway stay at the ghat (fixed colliders); the ship, from the hull up, sails (createVoyage) with
// its colliders on a kinematic body. The wheelhouse (u WU0..WU1, v WV0..WV1) is a room level with the roof deck.
const LN = { MAIN: 1.8, MID: 4.9, ROOF: 7.8, V0: 11, V1: 23, U0: -30, U1: 30, BOW: 37, VC: 17, WU0: 12, WU1: 20, WV0: 13.5, WV1: 20.5 };
// story posts (local u, y = floor, v): where a player stands to work the searchlight switch (roof deck, beside the
// wheelhouse door), the engine-room hatch (main deck, aft), the stern rail, and the wheel (inside the wheelhouse)
const POSTS = { searchlight: [LN.WU0 - 0.9, LN.ROOF, LN.VC + 1.45], engine: [-25.5, LN.MAIN, LN.VC + 1.7], stern: [LN.U0 + 0.8, LN.MAIN, LN.VC], wheel: [LN.WU1 - 2.4, LN.ROOF, LN.VC] };
const LAMP = { u: LN.WU1 - 0.04, y: LN.ROOF + 3.675, v: LN.VC, tilt: 0.095, len: 130, half: 0.055 }; // the searchlight's lens; beam tilt (rad, down), length, half-angle
// open spots on the main deck (local u, v) for people put aboard (spawns, NPCs, someone pulled back out of the river)
const DECK_SPOTS = [[-12, 13.6], [-12, 20.4], [-4, 13.6], [-4, 20.4], [4, 13.6], [4, 20.4], [12, 13.6], [12, 20.4], [20, 13.6], [20, 20.4], [-24, 13.6], [-27, 17]];
function buildPontoon(B) {
  const { box, stairs } = B;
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
}
function buildShip(B) {
  const { box, stairs, quad, tri } = B, { MAIN, MID, ROOF, V0, V1, U0, U1, BOW, VC, WU0, WU1, WV0, WV1 } = LN;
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
  rail(CU1 + 0.28, DV0 - 1.2, CU1 + 0.4, WV0, ROOF); rail(CU1 + 0.28, WV1, CU1 + 0.4, DV1 + 1.2, ROOF); // forward: the wheelhouse door
  rail(CU0 - 0.4, DV0 - 1.2, CU0 - 0.28, DV0 - 0.05, ROOF); rail(CU0 - 0.4, DV0 + 1.5, CU0 - 0.28, DV1 + 1.2, ROOF); // gap at the stairs
  stairs(CU0 - 3.6, DV0, MID, 10, 0.29, 0.31, 1.4, '+x', C.deck, 'deck');
  // the wheelhouse: a room level with the roof deck (door aft), open windows, the console and the wheel
  const WT = 0.15, WH = ROOF + 2.6;
  box(WU0, MID, WV0, WU1, ROOF, WV1, { all: C.hullWhite, py: 0xffffff }, { py: 'deck', all: 'paint' });          // its base; floor = ROOF
  B.wall('z', WV0, WV1, WU0, WU0 + WT, ROOF, WH, [{ a: VC - 0.7, b: VC + 0.7, y0: ROOF, y1: ROOF + 2.1 }], C.hullWhite, 'paint', 'lit', '-');
  B.wall('z', WV0, WV1, WU1 - WT, WU1, ROOF, WH, [{ a: WV0 + 0.8, b: WV1 - 0.8, y0: ROOF + 1.1, y1: ROOF + 2.3 }], C.hullWhite, 'paint', 'lit', '+');
  B.wall('x', WU0 + WT, WU1 - WT, WV0, WV0 + WT, ROOF, WH, [{ a: WU0 + 1.2, b: WU1 - 1, y0: ROOF + 1.1, y1: ROOF + 2.3 }], C.hullWhite, 'paint', 'lit', '-');
  B.wall('x', WU0 + WT, WU1 - WT, WV1 - WT, WV1, ROOF, WH, [{ a: WU0 + 1.2, b: WU1 - 1, y0: ROOF + 1.1, y1: ROOF + 2.3 }], C.hullWhite, 'paint', 'lit', '+');
  box(CU1 - 0.2, ROOF + 2.6, DV0 - 1.3, CU1 + 8.3, ROOF + 2.9, DV1 + 1.3, { all: C.red, ny: C.cabin }, { ny: 'lit', all: 'body' });
  box(WU1 - 1.3, ROOF, VC - 1.8, WU1 - WT, ROOF + 1.05, VC + 1.8, C.wood, 'body');                               // console
  box(WU1 - 1.31, ROOF + 0.7, VC - 1.4, WU1 - 1.29, ROOF + 0.95, VC - 0.7, 0x9fe8b8, 'glow', { solid: false }); // dials
  { // the wheel: a rim of short bars, two spokes and the shaft, in the v-y plane facing aft
    const wu = WU1 - 1.48, wy = ROOF + 1.45, wr = 0.5;
    for (let k = 0; k < 16; k++) { const t = k / 16 * 2 * Math.PI, cv = VC + Math.cos(t) * wr, cy = wy + Math.sin(t) * wr; box(wu - 0.04, cy - 0.07, cv - 0.07, wu + 0.04, cy + 0.07, cv + 0.07, C.wood, 'body', { solid: false }); }
    box(wu - 0.03, wy - wr, VC - 0.03, wu + 0.03, wy + wr, VC + 0.03, C.wood, 'body', { solid: false });
    box(wu - 0.03, wy - 0.03, VC - wr, wu + 0.03, wy + 0.03, VC + wr, C.wood, 'body', { solid: false });
    box(wu, wy - 0.05, VC - 0.05, WU1 - 1.3, wy + 0.05, VC + 0.05, C.steel, 'body', { solid: false });
  }
  // the searchlight on the wheelhouse roof (its lens is a separate mesh: it switches), its switch box by the door
  box(LAMP.u - 0.86, ROOF + 2.9, VC - 0.15, LAMP.u - 0.56, ROOF + 3.35, VC + 0.15, C.dark, 'body', { solid: false });
  box(LAMP.u - 1.16, ROOF + 3.35, VC - 0.38, LAMP.u - 0.02, ROOF + 4.0, VC + 0.38, C.steel, 'body', { solid: false });
  box(WU0 - 0.12, ROOF + 0.9, VC + 1.2, WU0, ROOF + 1.45, VC + 1.7, C.yellow, 'body', { solid: false });
  box(WU0 - 0.06, ROOF + 1.45, VC + 1.42, WU0 - 0.02, ROOF + 2.6, VC + 1.48, C.dark, 'body', { solid: false });  // its cable
  // the engine-room hatch on the main deck, aft, with the fuel cock beside it
  box(-26.6, MAIN, VC - 1, -24.4, MAIN + 0.05, VC + 1, C.steel, 'body', { solid: false });
  box(-26.4, MAIN + 0.05, VC - 0.8, -24.6, MAIN + 0.07, VC + 0.8, C.dark, 'body', { solid: false });
  box(-24.9, MAIN, VC + 1.05, -24.6, MAIN + 0.9, VC + 1.3, C.red, 'body', { solid: false });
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

// ================================================================ the voyage: MV Bhorer Alo sails down the Buriganga
// The path of the launch's pivot (local u 0, v VC: the middle of the hull's beam, 30 m from the stern), from the
// mooring: 50 m straight along the bank, out to the middle of the river, then down the centreline (south-east,
// downstream, the Barishal route) to 130 m short of the Postogola bridge (a 7 m road deck: lower than the roof).
const RIVER = { STEP: 20, // generated by game/dev/launch_path.mjs (base.json water): x z pairs, one every STEP m
  P: [1112.9,4906.3,1130.1,4916.5,1147.3,4926.8,1164.4,4937,1181.3,4947.7,1197.5,4959.5,1212.5,4972.7,1226,4987.4,1237.8,5003.5,1248.1,5020.7,1256.9,5038.7,1264.7,5057.1,1271.9,5075.7,1278.7,5094.5,1285.5,5113.4,1292.6,5132,1300.5,5150.4,1309.3,5168.4,1319.4,5185.6,1331,5201.9,1344.1,5217,1358.5,5230.9,1373.9,5243.7,1389.8,5255.7,1405.7,5267.8,1421.6,5280,1437.5,5292.2,1453.2,5304.5,1468.9,5316.9,1484.4,5329.5,1499.8,5342.2,1515.1,5355.1,1530.3,5368.1,1545.3,5381.3,1560.2,5394.6,1575,5408,1589.7,5421.6,1604.3,5435.3,1618.8,5449.1,1633.1,5463,1647.4,5476.9,1661.7,5491,1675.8,5505.1,1690,5519.2,1704.1,5533.4,1718.2,5547.6,1732.3,5561.7,1746.5,5575.8,1760.6,5590,1774.7,5604.1,1788.8,5618.4,1802.7,5632.7,1816.4,5647.2,1829.9,5661.9,1843.2,5676.8,1856.2,5691.9,1869,5707.2,1881.5,5722.8,1893.8,5738.5,1906.1,5754.3,1918.2,5770.2,1930.4,5786,1942.5,5801.9,1954.6,5817.8,1966.8,5833.7,1978.9,5849.6,1990.9,5865.6,2002.7,5881.6,2014.4,5897.8,2025.9,5914.2,2037.1,5930.7,2048,5947.4,2058.7,5964.2,2069.1,5981.3,2079.1,5998.5,2088.8,6015.9,2098.1,6033.5,2107.1,6051.2,2115.9,6069,2124.6,6086.8,2133.6,6104.3,2142.9,6121.6,2152.9,6138.3,2163.7,6154.4,2175.4,6169.8,2188,6184.6,2201.5,6198.7,2215.5,6212.4,2230,6225.8,2244.7,6239.1,2259.4,6252.5,2274.1,6265.9,2288.7,6279.5,2303.2,6293.2,2317.6,6307,2332,6320.9,2346.4,6334.7,2360.8,6348.5,2375.3,6362.3,2389.8,6376.1,2404.2,6389.9,2418.7,6403.7,2433.1,6417.6,2447.5,6431.5,2461.8,6445.4,2476.2,6459.3,2490.6,6473.2,2505,6487,2519.5,6500.7,2534.1,6514.4,2548.6,6528.1,2563.1,6541.9,2577.4,6555.8,2591.6,6569.8,2605.4,6584.2,2618.9,6598.8,2632.1,6613.7,2644.9,6628.9,2657.3,6644.5,2669.6,6660.1,2681.7,6675.9,2693.9,6691.6,2706.3,6707.1,2719,6722.3,2732.1,6737.1,2745.7,6751.6,2759.6,6765.7,2773.8,6779.6,2788.2,6793.3,2802.8,6806.9,2817.3,6820.6,2831.8,6834.3,2846.3,6848],
  // room to the banks at each vertex (m), the least over a hull laid along the path there: left (toward local -v, the
  // city bank at the mooring), right (+v)
  B: [16,237,16,239,16,242,16,245,15,247,15,250,15,253,18,251,25,247,34,244,48,241,64,236,80,230,94,222,107,214,119,206,125,188,133,164,147,161,151,162,155,161,158,162,160,162,161,163,165,164,167,165,165,166,165,166,165,165,165,164,165,163,164,163,163,162,162,161,161,161,161,160,161,160,161,160,161,160,162,160,163,162,164,162,164,162,164,162,165,165,165,166,166,166,166,167,167,164,166,163,166,160,166,160,164,160,160,160,157,158,154,154,153,150,153,150,153,149,154,149,155,150,156,155,157,164,160,168,165,170,171,171,176,172,172,172,170,172,170,171,170,170,170,169,170,169,171,169,175,169,179,169,181,170,183,171,186,175,190,179,195,182,200,229,204,222,208,215,210,210,213,208,211,207,209,206,208,206,207,205,206,205,206,205,205,205,205,206,204,204,203,203,203,202,202,201,202,201,202,200,202,200,199,200,196,199,195,199,195,199,195,198,195,197,195,196,195,195,196,195,197,195,197,194,196,193,195,192,195,190,193,188,188,186,182,183,176,180,170,176,166,173,164,170,163,167,161,162,158,156,154,148,151,145,148,145,147,145,147,145,147,145,146,146,143,147] };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapPi = a => { a %= 2 * Math.PI; return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a; };

// the path: a Catmull-Rom spline through R.P (uniform STEP; s = metres from the mooring). start = { x, z, tx, tz }
// snaps the first three (straight) vertices onto the real mooring and its heading, so s = 0 is exactly the moored pose.
// at(s, out) -> out { x, z, tx, tz (unit tangent), left, right (room to the banks, interpolated) }
// room(s0, s1, out) -> out { left, right }: the least room over the vertices covering s0..s1 (a hull's length)
export function riverPath(R = RIVER, start = null) {
  const P = R.P.slice(), B = R.B, ST = R.STEP, n = P.length / 2, len = (n - 1) * ST;
  if (start) for (let i = 0; i < 3; i++) { P[2 * i] = start.x + start.tx * ST * i; P[2 * i + 1] = start.z + start.tz * ST * i; }
  const cx = i => (i < 0 ? 2 * P[0] - P[2] : i >= n ? 2 * P[2 * n - 2] - P[2 * n - 4] : P[2 * i]);
  const cz = i => (i < 0 ? 2 * P[1] - P[3] : i >= n ? 2 * P[2 * n - 1] - P[2 * n - 3] : P[2 * i + 1]);
  function at(s, out = {}) {
    s = clamp(s, 0, len);
    const i = Math.min(n - 2, Math.floor(s / ST)), t = s / ST - i, t2 = t * t, t3 = t2 * t;
    const x0 = cx(i - 1), x1 = cx(i), x2 = cx(i + 1), x3 = cx(i + 2), z0 = cz(i - 1), z1 = cz(i), z2 = cz(i + 1), z3 = cz(i + 2);
    out.x = 0.5 * (2 * x1 + (x2 - x0) * t + (2 * x0 - 5 * x1 + 4 * x2 - x3) * t2 + (3 * x1 - x0 - 3 * x2 + x3) * t3);
    out.z = 0.5 * (2 * z1 + (z2 - z0) * t + (2 * z0 - 5 * z1 + 4 * z2 - z3) * t2 + (3 * z1 - z0 - 3 * z2 + z3) * t3);
    const tx = (x2 - x0) + 2 * (2 * x0 - 5 * x1 + 4 * x2 - x3) * t + 3 * (3 * x1 - x0 - 3 * x2 + x3) * t2;
    const tz = (z2 - z0) + 2 * (2 * z0 - 5 * z1 + 4 * z2 - z3) * t + 3 * (3 * z1 - z0 - 3 * z2 + z3) * t2, l = Math.hypot(tx, tz) || 1;
    out.tx = tx / l; out.tz = tz / l;
    out.left = B[2 * i] + (B[2 * i + 2] - B[2 * i]) * t; out.right = B[2 * i + 1] + (B[2 * i + 3] - B[2 * i + 1]) * t;
    return out;
  }
  function room(s0, s1, out = {}) {
    const i0 = clamp(Math.floor(s0 / ST), 0, n - 1), i1 = clamp(Math.ceil(s1 / ST), 0, n - 1);
    let l = Infinity, r = Infinity; for (let i = i0; i <= i1; i++) { if (B[2 * i] < l) l = B[2 * i]; if (B[2 * i + 1] < r) r = B[2 * i + 1]; }
    out.left = l; out.right = r; return out;
  }
  return { len, n, STEP: ST, at, room, P, B };
}

// the voyage controller (no three.js, no physics: landmarks.js applies its pose to the meshes and the colliders).
// The pose is the launch frame's origin (local u 0, v 0) and heading a, as in launchAt; s runs along the path, off is
// the pivot's sideways offset from it (+ = toward local +v, starboard), yaw the heading's offset from the path's.
//   v.depart() / v.setEngine(on, { side, drift }) / v.steer(-1..1, + = to port, like A) / v.setCruise(m/s)
//   v.update(dt) -> pose    v.carry(x, y, z, out) -> { dx, dy, dz, dyaw }: how this frame's update moved a deck point
//   v.state() -> { departed, moving, engine, speed, s, length, progress, drift, driftSide, bankDist, atBank, arrived,
//                  off, x, z, a }      (x, z = the pivot; a = heading)
//   v.snapshot() / v.applySnapshot(arr) for co-op (host sends, clients apply and keep calling update), v.reset()
// inWater(x, z) (optional, main.js has one) adds an exact footprint test on top of the path's bank widths.
export const VOYAGE = { CRUISE: 4.5, ACCEL: 0.22, DRAG_TAU: 14, CURRENT: 0.35, DRIFT: 1.4, STEER: 2.2, CENTRE: 0.05,
  YAW_MAX: 0.45, CLEAR: 2.5, BRAKE: 0.12, HULL: { u0: -30, u1: 37, hw: 6 } };
export function createVoyage({ x, z, a, river = RIVER, inWater = null, VC = LN.VC, K = VOYAGE } = {}) {
  const c0 = Math.cos(a), s0 = Math.sin(a), H = K.HULL;
  const path = riverPath(river, { x: x + VC * s0, z: z + VC * c0, tx: c0, tz: -s0 });
  const st = { departed: false, engine: false, s: 0, spd: 0, off: 0, vOff: 0, yaw: 0, steer: 0, driftSide: 0, drift: K.DRIFT, cruise: K.CRUISE, atBank: 0, arrived: false, bankDist: 0 };
  const pose = { x, z, a }, prev = { x, z, a }, pv = {}, rm = {}, ST = {}, CR = { dx: 0, dy: 0, dz: 0, dyaw: 0 };
  function poseAt(s, off, yaw, out) {
    path.at(s, pv);
    const pa = Math.atan2(-pv.tz, pv.tx) + yaw, px = pv.x - pv.tz * off, pz = pv.z + pv.tx * off;
    out.a = pa; out.x = px - VC * Math.sin(pa); out.z = pz - VC * Math.cos(pa); return out;
  }
  // the hull's outline (with 1 m to spare) in water, for the exact test
  const FOOT = []; for (let u = H.u0 - 1; u <= H.u1 + 1; u += (H.u1 - H.u0 + 2) / 6) for (const v of [-H.hw - 1, 0, H.hw + 1]) FOOT.push([u, VC + v]);
  const tmp = { x: 0, z: 0, a: 0 };
  function wet(p) {
    if (!inWater) return true;
    const c = Math.cos(p.a), s = Math.sin(p.a);
    for (const [u, v] of FOOT) if (!inWater(p.x + u * c + v * s, p.z - u * s + v * c)) return false;
    return true;
  }
  // how far the hull may move sideways at s (bank widths over its length, its half-beam and swing)
  function limits(s, yaw) {
    path.room(s + H.u0 - 2, s + H.u1 + 2, rm);
    const e = H.hw * Math.cos(yaw) + Math.max(-H.u0, H.u1) * Math.abs(Math.sin(yaw)) + K.CLEAR;
    return [-(rm.left - e), rm.right - e];
  }
  function update(dt) {
    prev.x = pose.x; prev.z = pose.z; prev.a = pose.a;
    if (!st.departed || !(dt > 0)) return pose;
    dt = Math.min(dt, 0.1);
    const k = tau => 1 - Math.exp(-dt / tau);
    // forward: the engine pushes her up to cruise; without it she slows to the current; she brakes for the end
    let target = st.engine ? st.cruise : K.CURRENT;
    target = Math.min(target, Math.sqrt(2 * K.BRAKE * Math.max(0, path.len - st.s - 0.5)));
    if (st.engine && st.spd < target) st.spd = Math.min(target, st.spd + K.ACCEL * dt);
    else st.spd += (target - st.spd) * k(st.engine ? 4 : K.DRAG_TAU);
    // sideways: under power she holds the middle (or goes where the wheel says); without it she drifts to a bank,
    // and the wheel (rudder in the current, arcade) beats the drift
    const steering = Math.abs(st.steer) > 0.05;
    const vt = st.engine ? (steering ? -st.steer * K.STEER : clamp(-st.off * K.CENTRE, -1.2, 1.2)) : st.driftSide * st.drift - st.steer * K.STEER;
    st.vOff += (vt - st.vOff) * k(3);
    // the bow points where she goes
    const yt = clamp(-Math.atan2(st.vOff, Math.max(1.5, st.spd)) * 0.9, -K.YAW_MAX, K.YAW_MAX);
    st.yaw += (yt - st.yaw) * k(2.5);
    // move, keeping clear of the banks
    const s1 = Math.min(path.len, st.s + st.spd * dt);
    let off1 = st.off + st.vOff * dt;
    const [lo, hi] = limits(s1, st.yaw);
    st.atBank = 0;
    if (lo > hi) off1 = (lo + hi) / 2;
    else if (off1 <= lo) { off1 = lo; st.atBank = -1; if (st.vOff < 0) st.vOff = 0; }
    else if (off1 >= hi) { off1 = hi; st.atBank = 1; if (st.vOff > 0) st.vOff = 0; }
    if (inWater && (lo > hi || Math.min(off1 - lo, hi - off1) < 25) && !wet(poseAt(s1, off1, st.yaw, tmp))) { // near a bank, the exact test: drop the sideways part, then the step
      st.atBank = Math.sign(off1 - st.off) || st.atBank || 1; st.vOff = 0;
      if (wet(poseAt(s1, st.off, st.yaw, tmp))) off1 = st.off;
      else { off1 = st.off - Math.sign(st.off) * 0.5; st.spd *= 0.5; }
    }
    st.s = s1; st.off = off1;
    st.bankDist = Math.max(0, (st.driftSide < 0 ? off1 - lo : st.driftSide > 0 ? hi - off1 : Math.min(off1 - lo, hi - off1))) + K.CLEAR;
    if (st.s >= path.len - 0.01) { st.s = path.len; if (st.spd < 0.3) { st.spd = 0; st.arrived = true; } }
    return poseAt(st.s, st.off, st.yaw, pose);
  }
  function carry(x, y, z, out = CR) {
    const dx = x - prev.x, dz = z - prev.z, c = Math.cos(prev.a), s = Math.sin(prev.a), u = dx * c - dz * s, v = dx * s + dz * c;
    const c1 = Math.cos(pose.a), s1 = Math.sin(pose.a);
    out.dx = pose.x + u * c1 + v * s1 - x; out.dz = pose.z - u * s1 + v * c1 - z; out.dy = 0; out.dyaw = wrapPi(pose.a - prev.a);
    return out;
  }
  function setEngine(on, { side = 0, drift = K.DRIFT } = {}) {
    on = !!on; if (on === st.engine) return; st.engine = on;
    if (!on) { // she drifts to the nearer bank (or the one asked for)
      path.at(st.s, pv);
      st.driftSide = side ? Math.sign(side) : st.off < -2 ? -1 : st.off > 2 ? 1 : pv.left <= pv.right ? -1 : 1;
      st.drift = drift;
    }
  }
  function state() {
    path.at(st.s, pv);
    ST.departed = st.departed; ST.moving = st.departed && (st.spd > 0.05 || Math.abs(st.vOff) > 0.05); ST.engine = st.engine;
    ST.speed = st.spd; ST.s = st.s; ST.length = path.len; ST.progress = st.s / path.len; ST.off = st.off;
    ST.drift = st.engine ? 0 : st.vOff * st.driftSide; ST.driftSide = st.engine ? 0 : st.driftSide; ST.bankDist = st.bankDist;
    ST.atBank = st.atBank; ST.arrived = st.arrived; ST.steer = st.steer;
    ST.x = pv.x - pv.tz * st.off; ST.z = pv.z + pv.tx * st.off; ST.a = pose.a;
    return ST;
  }
  const FIELDS = ['s', 'spd', 'off', 'vOff', 'yaw', 'steer', 'driftSide', 'drift', 'cruise'];
  function snapshot() { return [st.departed ? 1 : 0, st.engine ? 1 : 0, ...FIELDS.map(f => +st[f].toFixed(3))]; }
  function applySnapshot(arr) {
    if (!Array.isArray(arr) || arr.length < 2 + FIELDS.length) return;
    st.departed = !!arr[0]; st.engine = !!arr[1]; FIELDS.forEach((f, i) => { const v = +arr[2 + i]; if (Number.isFinite(v)) st[f] = v; });
    st.s = clamp(st.s, 0, path.len); st.arrived = false;
  }
  function reset() { Object.assign(st, { departed: false, engine: false, s: 0, spd: 0, off: 0, vOff: 0, yaw: 0, steer: 0, driftSide: 0, atBank: 0, arrived: false }); poseAt(0, 0, 0, pose); prev.x = pose.x; prev.z = pose.z; prev.a = pose.a; return pose; }
  return {
    path, pose, prev, update, carry, setEngine, state, snapshot, applySnapshot, reset, wet,
    depart() { if (st.departed) return; st.departed = true; st.engine = true; st.arrived = false; },
    steer(x) { st.steer = clamp(+x || 0, -1, 1); },
    setCruise(v) { st.cruise = clamp(+v || 0, 0, 8); },
    get departed() { return st.departed; },
  };
}

// ================================================================ the module
export function createLandmarks({ THREE, scene, launchAt, createCanvas = () => document.createElement('canvas'), inWater = null }) {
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
  let launch = null, pontoon = null, nightK = 0;
  if (launchAt) launch = makeLaunch();

  // ---------------------------------------------------------------- the launch: pontoon (fixed) + ship (sails)
  function makeLaunch() {
    const { x, z, a } = launchAt, c = Math.cos(a), s = Math.sin(a);
    const m = new THREE.Matrix4().makeRotationY(a).setPosition(x, 0, z);
    pontoon = make(buildPontoon, m, 'launch-pontoon');
    pontoon.W = (u, v) => ({ x: x + u * c + v * s, z: z - u * s + v * c });
    const ship = make(buildShip, m, 'launch');
    const V = createVoyage({ x, z, a, inWater });
    const { MAIN, V0 } = LN, add = (geo, mat, name) => { const o = new THREE.Mesh(geo, mat); o.name = name; o.castShadow = false; ship.g.add(o); return o; };
    // the gate across the gangway gap in the side rail: closed (drawn, solid) once she sails
    const GATE = [0, MAIN + 0.5, V0 + 0.06, 1.6, 0.5, 0.06];
    const GB = builder(THREE); GB.box(-1.6, MAIN, V0, 1.6, MAIN + 1.0, V0 + 0.12, C.rail, 'paint', { solid: false });
    for (const u of [-1.5, -0.5, 0.5, 1.5]) GB.box(u - 0.04, MAIN, V0 - 0.02, u + 0.04, MAIN + 1.0, V0 + 0.14, C.yellow, 'paint', { solid: false });
    const gate = add(GB.geometries().paint, mats.paint, 'launch-gate'); gate.visible = false;
    // searchlight: the lens (bright when on), an additive beam fading along its length, the pool where it meets the
    // water, and one SpotLight added to the scene now (never removed: the scene's light count stays fixed)
    const lensMat = new THREE.MeshBasicMaterial({ color: 0x3a3f44 });
    add(new THREE.BoxGeometry(0.06, 0.56, 0.6).translate(LAMP.u, LAMP.y, LAMP.v), lensMat, 'launch-lens');
    const R0 = LAMP.len * Math.tan(LAMP.half), beamGeo = new THREE.ConeGeometry(R0, LAMP.len, 24, 8, true);
    beamGeo.translate(0, -LAMP.len / 2, 0).rotateZ(Math.PI / 2).rotateZ(-LAMP.tilt);
    { const p = beamGeo.attributes.position, col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { const f = Math.pow(Math.max(0, 1 - Math.hypot(p.getX(i), p.getY(i), p.getZ(i)) / LAMP.len), 1.4); col[3 * i] = col[3 * i + 1] = col[3 * i + 2] = f; }
      beamGeo.setAttribute('color', new THREE.BufferAttribute(col, 3)); }
    beamGeo.translate(LAMP.u, LAMP.y, LAMP.v);
    const glowOpts = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff2d6, vertexColors: true, opacity: 0.1, side: THREE.DoubleSide, ...glowOpts });
    const beam = add(beamGeo, beamMat, 'launch-beam'); beam.visible = false; beam.renderOrder = 2;
    const D = (LAMP.y - 0.1) / Math.tan(LAMP.tilt), rP = D * Math.tan(LAMP.half);
    const poolMat = new THREE.MeshBasicMaterial({ color: 0xfff2d6, map: T.glow, opacity: 0.3, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...glowOpts });
    const pool = add(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2).scale(rP * 2.4, 1, rP).translate(LAMP.u + D, 0.1, LAMP.v), poolMat, 'launch-pool'); pool.visible = false;
    const spot = new THREE.SpotLight(0xf2f6ff, 0, 180, LAMP.half * 2.2, 0.5, 1); spot.name = 'launch-searchlight'; spot.castShadow = false;
    scene.add(spot, spot.target);
    // the wake behind the stern (fades in with speed)
    const wakeGeo = new THREE.BufferGeometry(), WY = 0.08, wu0 = LN.U0 + 1, wu1 = LN.U0 - 70;
    wakeGeo.setAttribute('position', new THREE.Float32BufferAttribute([wu0, WY, LN.VC - 5, wu0, WY, LN.VC + 5, wu1, WY, LN.VC + 17, wu1, WY, LN.VC - 17], 3));
    wakeGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2)); wakeGeo.setIndex([0, 2, 1, 0, 3, 2]);
    const wakeMat = new THREE.MeshBasicMaterial({ map: T.wake, opacity: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide, ...glowOpts });
    const wake = add(wakeGeo, wakeMat, 'launch-wake'); wake.visible = false;

    let phys = null, lightOn = false;
    const W = (u, v, out = {}) => { const p = V.pose, c1 = Math.cos(p.a), s1 = Math.sin(p.a); out.x = p.x + u * c1 + v * s1; out.z = p.z - u * s1 + v * c1; return out; };
    const Lc = (wx, wz, out = {}) => { const p = V.pose, dx = wx - p.x, dz = wz - p.z, c1 = Math.cos(p.a), s1 = Math.sin(p.a); out.u = dx * c1 - dz * s1; out.v = dx * s1 + dz * c1; return out; };
    const posts = {}; for (const k of Object.keys(POSTS)) posts[k] = { x: 0, y: 0, z: 0, u: POSTS[k][0], v: POSTS[k][2], a: 0, name: k };
    const lamp = { x: 0, y: LAMP.y, z: 0 }, _w = {};
    function refreshLight() {
      spot.intensity = lightOn && ship.g.visible ? 260 * (0.25 + 0.75 * nightK) : 0;
      beamMat.opacity = 0.035 + 0.13 * nightK; poolMat.opacity = 0.06 + 0.3 * nightK;
    }
    function applyPose() {
      const p = V.pose;
      ship.g.matrix.makeRotationY(p.a).setPosition(p.x, 0, p.z); ship.g.matrixWorldNeedsUpdate = true;
      if (phys) { phys.setKinematicPose('launch', p.x, 0, p.z, p.a); phys.setKinematicPose('launch-gate', p.x, 0, p.z, p.a); }
      for (const k in POSTS) { const q = POSTS[k], o = posts[k]; W(q[0], q[2], o); o.y = q[1]; o.a = p.a; }
      W(LAMP.u, LAMP.v, lamp); spot.position.set(lamp.x, LAMP.y, lamp.z);
      W(LAMP.u + D, LAMP.v, _w); spot.target.position.set(_w.x, 0, _w.z); spot.target.updateMatrixWorld();
    }
    function setGate(on) { gate.visible = on; if (phys && phys.setKinematicEnabled) phys.setKinematicEnabled('launch-gate', on); }
    function setSearchlight(on) { lightOn = !!on; beam.visible = pool.visible = lightOn; lensMat.color.setHex(lightOn ? 0xfffbe8 : 0x3a3f44); refreshLight(); }
    applyPose();
    const api = {
      g: ship.g, pontoon: pontoon.g, solids: ship.solids, voyage: V, posts, lamp, W, L: Lc,
      get a() { return V.pose.a; },
      toWorld: (u, v, out) => W(u, v, out), toLocal: (x2, z2, out) => Lc(x2, z2, out),
      /** Cast off: the gate closes, the engine starts, the searchlight comes on (light: false keeps it off). */
      depart({ light = true } = {}) { if (V.departed) return; V.depart(); setGate(true); if (light) setSearchlight(true); },
      /** Advance the voyage and move the ship (meshes, colliders, posts, searchlight). Call before phys.step. */
      update(dt) {
        V.update(dt);
        if (!V.departed) return V.pose;
        applyPose();
        const sp = V.state().speed; wake.visible = sp > 0.2; wakeMat.opacity = 0.5 * Math.min(1, sp / 3);
        return V.pose;
      },
      setEngine: (on, o) => V.setEngine(on, o), steer: v => V.steer(v), setCruise: v => V.setCruise(v), state: () => V.state(),
      carry: (x2, y2, z2, out) => V.carry(x2, y2, z2, out),
      setSearchlight, get searchlight() { return lightOn; },
      /** The k-th open spot on the main deck, in world coordinates (spawns, NPCs, someone pulled out of the river). */
      deckSpot(k = 0, out = {}) { const d = DECK_SPOTS[((k % DECK_SPOTS.length) + DECK_SPOTS.length) % DECK_SPOTS.length]; W(d[0], d[1], out); out.y = LN.MAIN; return out; },
      deckSpots: DECK_SPOTS.length,
      snapshot: () => [...V.snapshot(), lightOn ? 1 : 0],
      applySnapshot(arr) { if (!Array.isArray(arr)) return; V.applySnapshot(arr); setGate(V.departed); if (arr.length > 11) setSearchlight(!!arr[11]); },
      /** Back to the mooring (a new game, a load before the river). */
      reset() { V.reset(); applyPose(); setGate(false); setSearchlight(false); wake.visible = false; },
      _attach(p) { // addColliders: the ship's boxes as one moving set (physics.js addKinematicBoxes; without it: fixed boxes)
        const p0 = V.pose, list = ship.solids.map(b => [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2, (b[3] - b[0]) / 2, (b[4] - b[1]) / 2, (b[5] - b[2]) / 2]);
        if (p.addKinematicBoxes) {
          phys = p; p.addKinematicBoxes('launch', list, { x: p0.x, y: 0, z: p0.z, a: p0.a }); p.addKinematicBoxes('launch-gate', [GATE], { x: p0.x, y: 0, z: p0.z, a: p0.a });
          p.setKinematicEnabled('launch-gate', V.departed);
        } else list.forEach((b, k) => { const w = W(b[0], b[2]); p.addBox('launchship' + k, w.x, b[1], w.z, b[3], b[4], b[5], p0.a); });
      },
      _light: refreshLight,
    };
    return api;
  }

  // the OSM outline the mosque replaces (and anything else whose centre falls inside the plinth)
  function skipRing(ring) {
    const n = ring.length / 2; let x = 0, z = 0; for (let k = 0; k < n; k++) { x += ring[2 * k] / n; z += ring[2 * k + 1] / n; }
    return x > 1436 && x < 1543 && z > 2226 && z < 2309 && !(x < 1467 && (z < 2250 || z > 2288));
  }
  function addColliders(phys, ai) {
    mosque.solids.forEach((b, k) => phys.addBox('mosque' + k, (b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2, (b[3] - b[0]) / 2, (b[4] - b[1]) / 2, (b[5] - b[2]) / 2, 0));
    if (launch) {
      pontoon.solids.forEach((b, k) => { const w = pontoon.W((b[0] + b[3]) / 2, (b[2] + b[5]) / 2); phys.addBox('launch' + k, w.x, (b[1] + b[4]) / 2, w.z, (b[3] - b[0]) / 2, (b[4] - b[1]) / 2, (b[5] - b[2]) / 2, launchAt.a); });
      launch._attach(phys);
    }
    if (ai) ai.addBuildingTile('mosque', [{ ring: new Float32Array([1436.2, 2250.8, MQ.X0, 2250.8, MQ.X0, MQ.Z0, MQ.X1, MQ.Z0, MQ.X1, MQ.Z1, MQ.X0, MQ.Z1, MQ.X0, 2287.5, 1436.2, 2287.5]), h: 31 }]);
  }
  function update(x, z, R, night) {
    mosque.g.visible = Math.hypot(mosque.cx - x, mosque.cz - z) < R + 120;
    if (launch) {
      const w = launch.W(0, LN.VC), p = pontoon.W(0, 4.5);
      launch.g.visible = Math.hypot(w.x - x, w.z - z) < R + 80; pontoon.g.visible = Math.hypot(p.x - x, p.z - z) < R + 40;
      nightK = night; launch._light();
    }
    mats.facade.emissiveIntensity = 0.1 + 0.3 * night; mats.flood.emissiveIntensity = 0.22 * night; // floodlit at night
    mats.inner.emissiveIntensity = 0.22 + 0.25 * night; mats.carpet.emissiveIntensity = 0.2 + 0.2 * night;
    mats.sign.emissiveIntensity = 0.2 + 0.7 * night;
  }
  // under a roof (rain is not drawn, the rain does not refill water): the prayer hall, and the launch's main deck
  function indoors(x, y, z) {
    if (x > MQ.X0 && x < MQ.X1 && z > MQ.Z0 && z < MQ.Z1 && y > MQ.FL - 0.5 && y < MQ.CEIL) return true;
    if (!launch) return false;
    const { u, v } = launch.L(x, z, _uv);
    if (y > LN.ROOF - 0.3 && y < LN.ROOF + 2.5 && u > LN.WU0 && u < LN.WU1 && v > LN.WV0 && v < LN.WV1) return true; // the wheelhouse
    return y > LN.MAIN - 0.3 && y < LN.MID - 0.4 && v > LN.V0 && v < LN.V1 && u > LN.U0 + 2 && u < LN.U1 - 2;
  }
  // on the launch (any deck), wherever she is: the moving frame
  function aboard(x, y, z) {
    if (!launch) return false;
    const { u, v } = launch.L(x, z, _uv);
    return y > LN.MAIN - 0.3 && y < LN.ROOF + 6 && v > LN.V0 - 0.2 && v < LN.V1 + 0.2 && u > LN.U0 - 0.2 && u < LN.BOW;
  }
  const _uv = { u: 0, v: 0 };
  const places = [{ keys: ['baitul mukarram', 'baitul mokarram', 'national mosque', 'mosque', 'বায়তুল মোকাররম', 'মসজিদ'], x: 1550, z: MQ.ZC, name: ['Baitul Mukarram National Mosque', 'বায়তুল মোকাররম জাতীয় মসজিদ'] }];
  let launchGate = null;
  if (launch) { launchGate = pontoon.W(0, -3); places.push({ keys: ['launch', 'ship', 'boat', 'লঞ্চ', 'ভোরের আলো'], x: launchGate.x, z: launchGate.z, name: ['the launch, MV Bhorer Alo', 'লঞ্চ, এমভি ভোরের আলো'] }); }
  // the Nishi never set foot in the mosque compound (the whole plinth: prayer hall, wing, verandas, courtyard and gate,
  // x 1436..1543, z 2226..2309): a 3 x 2 grid of no-go circles that covers every corner; at night they wait outside it
  const safe = [1454, 1489, 1525].flatMap(x => [2246, 2289].map(z => ({ x, z, r: 30 })));
  return { skipRing, addColliders, update, aboard, indoors, places, launchGate, safe, mosque, launch, debug: { MQ, LN, POSTS, LAMP, RIVER } };
}
