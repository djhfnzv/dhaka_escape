// stalls.js: Rahim Chacha's tea stall and Ayesha's bakery, built from simple three.js shapes (no outside models).
// Each builder returns a Group in local space: x along the road, +z towards the road (the front), y up. The caller
// places and turns it. Also returned: where the keeper stands or kneels (post), the props the story animates (the
// kettle, the stove's fire, the radio spot), the benches, and boxes for the colliders ({ cx, cy, cz, hx, hy, hz } local).

const wood = 0x7a5432, woodDark = 0x553a22, bamboo = 0xb59a5a, tin = 0x8c9196, rust = 0x8a5a3c, clay = 0x9a5236, alu = 0xc9ced3;

import { bevelBox } from './hardsurface.js';
function kit(THREE, skin = null) { // skin(colour): a textured material for that part, or null (main.js)
  const mats = new Map();
  const mat = (color, o = {}) => { const k = color + JSON.stringify(o); if (!mats.has(k)) mats.set(k, (!o.transparent && skin && skin(color)) || new THREE.MeshLambertMaterial({ color, ...o })); return mats.get(k); };
  const box = (g, x0, y0, z0, x1, y1, z1, color, o) => { const m = new THREE.Mesh(bevelBox(THREE, x1 - x0, y1 - y0, z1 - z0, undefined, mat(color, o).userData.upright ? -0.8 : 0.8), mat(color, o)); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); g.add(m); return m; };
  const cyl = (g, x, y, z, r0, r1, h, color, seg = 12, o) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat(color, o)); m.position.set(x, y + h / 2, z); g.add(m); return m; };
  // a painted sign: Bangla on a board (the page's Baloo Da 2 font when it has loaded, else the system's)
  const sign = (g, text, w, h, x, y, z, bg = '#f2c14e', fg = '#3a1d0c') => {
    const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w);
    const x2 = c.getContext('2d'); x2.fillStyle = bg; x2.fillRect(0, 0, c.width, c.height);
    x2.strokeStyle = fg; x2.lineWidth = 8; x2.strokeRect(6, 6, c.width - 12, c.height - 12);
    x2.fillStyle = fg; x2.textAlign = 'center'; x2.textBaseline = 'middle';
    let fs = Math.round(c.height * 0.55); x2.font = `700 ${fs}px "Baloo Da 2", "Hind Siliguri", sans-serif`;
    while (x2.measureText(text).width > c.width * 0.9 && fs > 10) { fs -= 2; x2.font = `700 ${fs}px "Baloo Da 2", "Hind Siliguri", sans-serif`; }
    x2.fillText(text, c.width / 2, c.height / 2 + fs * 0.05);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex })); m.position.set(x, y, z); g.add(m);
    if (document.fonts && document.fonts.load) document.fonts.load('700 40px "Baloo Da 2"').then(() => { // redraw once the font is in
      x2.fillStyle = bg; x2.fillRect(0, 0, c.width, c.height); x2.strokeRect(6, 6, c.width - 12, c.height - 12); x2.fillStyle = fg;
      let f2 = Math.round(c.height * 0.55); x2.font = `700 ${f2}px "Baloo Da 2", sans-serif`;
      while (x2.measureText(text).width > c.width * 0.9 && f2 > 10) { f2 -= 2; x2.font = `700 ${f2}px "Baloo Da 2", sans-serif`; }
      x2.fillText(text, c.width / 2, c.height / 2 + f2 * 0.05); tex.needsUpdate = true;
    }).catch(() => {});
    return m;
  };
  const bench = (g, x, z, a, len = 1.6) => { // a plain wooden bench: plank on four legs
    const b = new THREE.Group(); b.position.set(x, 0, z); b.rotation.y = a; g.add(b);
    box(b, -len / 2, 0.42, -0.18, len / 2, 0.47, 0.18, wood);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(b, sx * (len / 2 - 0.08) - 0.03, 0, sz * 0.13 - 0.03, sx * (len / 2 - 0.08) + 0.03, 0.42, sz * 0.13 + 0.03, woodDark);
    return { x, z, a, len, y: 0, g: b }; // (y: main.js stands it on the ground it is over)
  };
  return { mat, box, cyl, sign, bench };
}

// a kettle: aluminium body, lid, spout and handle; its own Group so the story can hand it around
export function makeKettle(THREE, shine = false) {
  const k = new THREE.Group(), m = new THREE.MeshLambertMaterial({ color: shine ? 0xe6ebef : 0xa9aeb2, emissive: shine ? 0x222428 : 0x000000 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.15, 14), m); body.position.y = 0.075; k.add(body);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.085, 0.04, 14), m); lid.position.y = 0.17; k.add(lid);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), new THREE.MeshLambertMaterial({ color: 0x222222 })); knob.position.y = 0.2; k.add(knob);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.024, 0.14, 8), m); spout.position.set(0.12, 0.12, 0); spout.rotation.z = -0.9; k.add(spout);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.009, 6, 14, Math.PI), new THREE.MeshLambertMaterial({ color: 0x2b2b2b })); handle.position.set(0, 0.19, 0); k.add(handle);
  k.userData.spout = new THREE.Vector3(0.18, 0.17, 0); // where the steam comes out (kettle space)
  return k;
}
// a small battery radio (Saadad's gift)
export function makeRadio(THREE) {
  const r = new THREE.Group();
  const b = new THREE.Mesh(bevelBox(THREE, 0.24, 0.14, 0.07, 0.012), new THREE.MeshLambertMaterial({ color: 0x2c3e50 })); b.position.y = 0.07; r.add(b);
  const grill = new THREE.Mesh(new THREE.CircleGeometry(0.045, 14), new THREE.MeshLambertMaterial({ color: 0x95a5a6 })); grill.position.set(-0.05, 0.07, 0.036); r.add(grill);
  const dial = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.035, 0.005), new THREE.MeshBasicMaterial({ color: 0xf6c453 })); dial.position.set(0.065, 0.09, 0.036); r.add(dial);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.32, 5), new THREE.MeshLambertMaterial({ color: 0xbfc5ca })); ant.position.set(0.1, 0.3, 0); ant.rotation.z = -0.35; r.add(ant);
  return r;
}

// steam: a handful of soft puffs that rise, swell and fade; update(dt) each frame while on
export function makeSteam(THREE) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c), g = new THREE.Group(), puffs = [];
  for (let i = 0; i < 9; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
    s.userData.t = i / 9; g.add(s); puffs.push(s);
  }
  let on = false;
  return {
    group: g, get on() { return on; },
    set(v) { on = !!v; },
    update(dt) {
      for (const s of puffs) {
        if (!on && s.userData.t === 0) { s.material.opacity = 0; continue; }
        s.userData.t += dt / 2.2; if (s.userData.t >= 1) { s.userData.t = on ? s.userData.t - 1 : 0; s.userData.dx = (Math.random() - 0.5) * 0.2; }
        const t = s.userData.t;
        s.position.set((s.userData.dx || 0) * t + Math.sin(t * 6 + s.id) * 0.03, t * 0.75, 0);
        s.scale.setScalar(0.08 + t * 0.32);
        s.material.opacity = (on || t > 0) ? 0.55 * Math.sin(Math.PI * t) : 0;
      }
    },
  };
}

// ---- Rahim Chacha's tea stall: a tin-roofed booth, a table with the clay stove and the kettle, jars, two benches
export function buildTeaStall(THREE, o = {}) {
  const { box, cyl, sign, bench } = kit(THREE, o.skin), g = new THREE.Group(), boxes = [];
  const solid = (x0, y0, z0, x1, y1, z1) => boxes.push({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2 });
  box(g, -1.7, 0, -2.3, 1.7, 0.08, 0.3, 0x8d8a83); // the slab
  box(g, -1.6, 0.08, -2.3, 1.6, 2.4, -2.2, 0x6f7a6c); solid(-1.6, 0, -2.3, 1.6, 2.4, -2.2); // back wall (painted tin)
  for (const sx of [-1, 1]) { box(g, sx * 1.6 - 0.05, 0.08, -2.3, sx * 1.6 + 0.05, 2.4, -0.9, 0x6f7a6c); solid(sx * 1.6 - 0.05, 0, -2.3, sx * 1.6 + 0.05, 2.4, -0.9); }
  for (const sx of [-1, 1]) cyl(g, sx * 1.6, 0.08, 0.15, 0.05, 0.05, 2.25, bamboo, 8); // bamboo poles at the front
  const roof = box(g, -1.9, 0, -2.5, 1.9, 0.05, 1.0, rust); roof.position.set(0, 2.5, -0.75); roof.rotation.x = 0.13; // a rusty tin roof sloping to the road
  for (let i = -1.8; i <= 1.8; i += 0.3) { const r = box(g, i - 0.02, 0, -2.5, i + 0.02, 0.06, 1.0, 0x6d4630); r.position.set(i, 2.53, -0.75); r.rotation.x = 0.13; } // its ribs
  sign(g, o.sign || 'রহিম চাচার চা', 2.2, 0.42, 0, 2.55, 1.03);
  // shelves on the back wall: jars of biscuits, tins, a calendar
  box(g, -1.4, 1.35, -2.2, 1.4, 1.39, -1.9, wood);
  for (let i = 0; i < 6; i++) cyl(g, -1.2 + i * 0.45, 1.39, -2.05, 0.09, 0.09, 0.24, [0xe7d8b0, 0xc8e0e8, 0xf0c080][i % 3], 10, { transparent: true, opacity: 0.85 });
  box(g, 0.6, 1.6, -2.19, 1.1, 2.1, -2.17, 0xf4f0e6);
  // the table: wood top on legs, a cloth, the stove on its right end, jars and cups
  box(g, -1.25, 0.82, -0.75, 1.25, 0.88, -0.05, wood); solid(-1.25, 0, -0.75, 1.25, 0.88, -0.05);
  for (const sx of [-1, 1]) for (const sz of [-0.7, -0.1]) box(g, sx * 1.18 - 0.03, 0.08, sz - 0.03, sx * 1.18 + 0.03, 0.82, sz + 0.03, woodDark);
  box(g, -1.25, 0.881, -0.75, 0.35, 0.884, -0.05, 0xc0392b); // a red cloth
  for (let i = 0; i < 3; i++) cyl(g, -1.05 + i * 0.28, 0.884, -0.55, 0.08, 0.08, 0.22, 0xd9c9a0, 10, { transparent: true, opacity: 0.85 }); // biscuit jars
  for (let i = 0; i < 5; i++) cyl(g, -0.95 + i * 0.16, 0.884, -0.2, 0.03, 0.025, 0.08, 0xf5f5f0, 8); // glass cups
  const stove = cyl(g, 0.85, 0.884, -0.4, 0.2, 0.24, 0.24, clay, 14); // the clay stove
  const fire = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 12), new THREE.MeshLambertMaterial({ color: 0x15100d })); fire.position.set(0.85, 1.115, -0.4); g.add(fire); // the coal bed (its glow and flames: fire.js, from `flames`)
  const mouth = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.1), new THREE.MeshBasicMaterial({ color: 0x3a0d04 })); mouth.position.set(0.85, 0.955, -0.165); mouth.rotation.x = -0.16; g.add(mouth); // the dark mouth, a small flame in it
  const kettle = makeKettle(THREE); kettle.position.set(0.85, 1.124, -0.4); kettle.rotation.y = -Math.PI / 2; g.add(kettle); // the old kettle on the stove
  const steam = makeSteam(THREE); steam.group.position.set(0.85, 1.3, -0.22); g.add(steam.group); // at the spout (the kettle faces the road)
  const benches = [bench(g, -0.6, 1.55, 0, 1.8), bench(g, -2.45, -0.3, Math.PI / 2, 1.6)]; // in front, and at the side
  solid(-1.5, 0, 1.37, 0.3, 0.47, 1.73); solid(-2.63, 0, -1.1, -2.27, 0.47, 0.5);
  const flames = [{ x: 0.85, y: 1.128, z: -0.4, h: 0.20, w: 0.17, coal: 0.15, smoke: 2, embers: 2 }, { x: 0.85, y: 0.915, z: -0.15, h: 0.10, w: 0.065, coal: 0, smoke: 0, embers: 1 }]; // round the kettle, and in the mouth
  return { group: g, boxes, kettle, steam, stove, fire, mouth, benches, flames,
    post: { x: 0.85, y: 0.08, z: -1.05, yaw: 0, anim: 'StirTea' },           // Rahim: behind the table, beside the stove, facing the road
    stoveTop: new THREE.Vector3(0.85, 1.124, -0.4), radioSpot: new THREE.Vector3(-0.2, 0.884, -0.45),
    firePos: { x: 2.6, z: 1.0 } };                                     // the night fire barrel, beside the stall
}

// ---- Ayesha's bakery in Old Dhaka: a brick shop with an awning, a tandoor, a counter stacked with bakarkhani
export function buildBakery(THREE, o = {}) {
  const { box, cyl, sign, bench } = kit(THREE, o.skin), g = new THREE.Group(), boxes = [];
  const solid = (x0, y0, z0, x1, y1, z1) => boxes.push({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2 });
  const brick = 0x9c4a2e;
  box(g, -2.2, 0, -3.0, 2.2, 0.1, 0.4, 0x8a8178);
  box(g, -2.1, 0.1, -3.0, 2.1, 2.8, -2.85, brick); solid(-2.1, 0, -3.0, 2.1, 2.8, -2.85);
  for (const sx of [-1, 1]) { box(g, sx * 2.1 - 0.12, 0.1, -3.0, sx * 2.1 + 0.12, 2.8, -0.3, brick); solid(sx * 2.1 - 0.12, 0, -3.0, sx * 2.1 + 0.12, 2.8, -0.3); }
  box(g, -2.25, 2.8, -3.05, 2.25, 3.0, -0.25, 0x7d3a24); // the lintel and the roof edge
  for (let i = 0; i < 8; i++) { const s = box(g, -2.2 + i * 0.55, 0, 0, -2.2 + (i + 1) * 0.55, 0.03, 1.1, i % 2 ? 0xf3efe2 : 0x2e7d4f); s.position.set(-2.2 + (i + 0.5) * 0.55, 2.65, 0.25); s.rotation.x = 0.35; } // a striped awning
  sign(g, 'আয়েশার বেকারি · বাকরখানি', 3.6, 0.5, 0, 2.95, -0.22, '#fff4dc', '#7a2e12');
  // the tandoor: a clay drum with a glowing mouth on top, on the left inside
  cyl(g, -1.3, 0.1, -1.9, 0.48, 0.55, 0.85, clay, 16); solid(-1.8, 0, -2.4, -0.8, 0.95, -1.4);
  const glow = new THREE.Mesh(new THREE.CircleGeometry(0.3, 16), new THREE.MeshLambertMaterial({ color: 0x15100d })); glow.rotation.x = -Math.PI / 2; glow.position.set(-1.3, 0.96, -1.9); g.add(glow);
  // the counter on the right of the front (the doorway beside it shows Ayesha at her board), bakarkhani on trays, a scale
  box(g, 0.55, 0.1, -0.85, 1.95, 0.95, -0.35, 0x8a6a48); solid(0.55, 0, -0.85, 1.95, 0.95, -0.35);
  box(g, 0.55, 0.95, -0.9, 1.95, 0.99, -0.3, 0xd8c8a8);
  for (let t = 0; t < 2; t++) { box(g, 0.65 + t * 0.62, 0.99, -0.8, 1.15 + t * 0.62, 1.0, -0.4, alu); for (let i = 0; i < 6; i++) cyl(g, 0.84 + t * 0.62 + (i % 2) * 0.12 - 0.06, 1.0 + Math.floor(i / 2) * 0.025, -0.6, 0.11, 0.11, 0.02, 0xd9a85a, 14); }
  cyl(g, 1.8, 0.99, -0.6, 0.1, 0.1, 0.03, alu, 12);
  // shelves of bread at the back, flour sacks, a low dough board where Ayesha kneels
  for (const y of [1.2, 1.7]) { box(g, 0.2, y, -2.85, 1.9, y + 0.04, -2.55, wood); for (let i = 0; i < 5; i++) cyl(g, 0.4 + i * 0.33, y + 0.04, -2.7, 0.12, 0.12, 0.05, 0xcf9a52, 12); }
  for (let i = 0; i < 3; i++) { const s = cyl(g, 1.55 + (i % 2) * 0.35, 0.1, -2.1 + i * 0.4, 0.22, 0.25, 0.55, 0xe8e2d0, 10); s.rotation.z = (i - 1) * 0.08; }
  box(g, -0.45, 0.1, -1.95, 0.45, 0.22, -1.45, woodDark); box(g, -0.4, 0.22, -1.9, 0.4, 0.24, -1.5, 0xe9dcc0); // the dough board
  cyl(g, -0.1, 0.24, -1.7, 0.08, 0.1, 0.06, 0xf1e6cc, 12);
  const benches = [bench(g, 0.6, 1.6, 0, 1.8)];
  solid(-0.3, 0, 1.42, 1.5, 0.47, 1.78);
  // the cellar: a trapdoor in the floor by the left wall, in front of the tandoor; its leaf stands open against the
  // tandoor, stone steps go down into lamplight (the way into the tunnel under the fort)
  const CX0 = -1.95, CX1 = -1.0, CZ0 = -1.25, CZ1 = -0.42;
  for (const [x0, z0, x1, z1] of [[CX0 - 0.08, CZ0 - 0.08, CX1 + 0.08, CZ0], [CX0 - 0.08, CZ1, CX1 + 0.08, CZ1 + 0.08], [CX0 - 0.08, CZ0, CX0, CZ1], [CX1, CZ0, CX1 + 0.08, CZ1]]) box(g, x0, 0.1, z0, x1, 0.14, z1, 0x7d7368); // the stone kerb
  { const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256; const c2 = cv.getContext('2d');
    const gr = c2.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#1a0f08'); gr.addColorStop(0.55, '#3a2214'); gr.addColorStop(1, '#c87a32'); c2.fillStyle = gr; c2.fillRect(0, 0, 128, 256);
    for (let k = 0; k < 9; k++) { const y = 18 + k * k * 2.9, h = 4 + k * 1.6; c2.fillStyle = `rgba(${150 + k * 9},${92 + k * 6},${55 + k * 3},${0.55 + k * 0.04})`; c2.fillRect(10 - k * 0.9, y, 108 + k * 1.8, h); c2.fillStyle = 'rgba(0,0,0,.45)'; c2.fillRect(10 - k * 0.9, y + h, 108 + k * 1.8, 2); } // the steps, nearer ones bigger
    c2.fillStyle = 'rgba(0,0,0,.55)'; c2.fillRect(0, 0, 10, 256); c2.fillRect(118, 0, 10, 256);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(CX1 - CX0, CZ1 - CZ0), new THREE.MeshBasicMaterial({ map: tex }));
    hole.rotation.x = -Math.PI / 2; hole.position.set((CX0 + CX1) / 2, 0.112, (CZ0 + CZ1) / 2); g.add(hole); } // (the far end, by the tandoor, glows: the steps go down that way)
  box(g, CX0, 0.12, CZ0 - 0.16, CX1, 0.95, CZ0 - 0.1, woodDark); // the open leaf, upright against the tandoor
  for (const y of [0.3, 0.75]) box(g, CX0 + 0.02, y, CZ0 - 0.17, CX1 - 0.02, y + 0.05, CZ0 - 0.165, 0x2a2a2a); // its iron straps
  cyl(g, CX1 - 0.12, 0.95, CZ0 - 0.13, 0.05, 0.05, 0.12, 0x2a2a2a, 8); // a ring handle
  const flames = [{ x: -1.3, y: 0.968, z: -1.9, h: 0.26, w: 0.22, coal: 0.29, smoke: 2, embers: 4 }]; // the tandoor's mouth
  return { group: g, boxes, benches, glow, flames, cellar: { x: (CX0 + CX1) / 2, z: (CZ0 + CZ1) / 2 }, cellarStand: { x: -0.55, z: -0.85 },
    post: { x: 0.0, y: 0.1, z: -1.25, yaw: Math.PI, anim: 'Knead' }, // Ayesha: kneeling at the dough board (facing it, her back to the street)
    firePos: { x: 2.9, z: 1.2 } };
}
