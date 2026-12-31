// Procedural vehicle and character models for Nishi.
// Sedan proportions follow a 2014-era Japanese compact notchback (4.4 m long, 2.6 m wheelbase,
// 1.7 m wide, 1.46 m tall) without any maker's badges or logos.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const C = new THREE.Color();
export function tint(g, hex) {
  if (g.index) g = g.toNonIndexed();
  g.deleteAttribute('uv');
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  C.setHex(hex);
  for (let i = 0; i < n; i++) { a[i * 3] = C.r; a[i * 3 + 1] = C.g; a[i * 3 + 2] = C.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
export function box(w, h, d, x, y, z, hex, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz);
  return tint(g.translate(x, y, z), hex);
}
function cyl(rt, rb, h, seg, x, y, z, hex, axis = 'y') {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  if (axis === 'z') g.rotateX(Math.PI / 2); if (axis === 'x') g.rotateZ(Math.PI / 2);
  return tint(g.translate(x, y, z), hex);
}
const merge = list => mergeGeometries(list.filter(Boolean));

// wheel: tyre + rim + hub, axle along z, rim facing +z
export function wheelGeo(r, w, rimHex = 0xb9bdc2) {
  return merge([
    cyl(r, r, w, 20, 0, 0, 0, 0x161616, 'z'),
    cyl(r * 0.66, r * 0.66, 0.02, 16, 0, 0, w / 2 + 0.002, rimHex, 'z'),
    cyl(r * 0.2, r * 0.2, 0.03, 8, 0, 0, w / 2 + 0.012, 0x3a3d40, 'z'),
    ...[0, 1, 2, 3, 4].map(k => box(r * 0.5, 0.035, 0.012, Math.cos(k * 1.2566) * r * 0.36, Math.sin(k * 1.2566) * r * 0.36, w / 2 + 0.008, 0x55595e, 0, 0, k * 1.2566)),
  ]);
}
function placeWheels(geo, pos) { // merged static copy of wheels
  return pos.map(([x, y, z]) => { const g = geo.clone(); if (z < 0) g.rotateY(Math.PI); return g.translate(x, y, z); });
}

// Dhaka Metro number plate texture
let plateTex = null;
export function plateTexture() {
  if (plateTex) return plateTex;
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f7f7f2'; g.fillRect(0, 0, 256, 64); g.strokeStyle = '#111'; g.lineWidth = 4; g.strokeRect(3, 3, 250, 58);
  g.fillStyle = '#111'; g.textAlign = 'center';
  g.font = '600 22px "Hind Siliguri", sans-serif'; g.fillText('ঢাকা মেট্রো-গ', 128, 27);
  g.font = '700 26px "Hind Siliguri", sans-serif'; g.fillText('২৭-৪৫১৮', 128, 56);
  plateTex = new THREE.CanvasTexture(c); plateTex.colorSpace = THREE.SRGBColorSpace; plateTex.anisotropy = 4;
  return plateTex;
}
// boards painted on a vehicle (a bus's route board, company name, "local"): [{ c: [x, y, z], w, h, f: '+x'|'-x'|'+z'|'-z', k }]
// one geometry with UVs into signTexture()'s atlas (rows: route, name, local)
const SIGN_ROWS = { route: [0.6667, 1], name: [0.3333, 0.6667], local: [0, 0.3333] };
function signBoards(list) {
  return mergeGeometries(list.map(({ c, w, h, f, k }) => {
    const g = new THREE.PlaneGeometry(w, h), r = SIGN_ROWS[k] || SIGN_ROWS.local, uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, r[0] + uv.getY(i) * (r[1] - r[0]));
    g.rotateY({ '+x': Math.PI / 2, '-x': -Math.PI / 2, '+z': 0, '-z': Math.PI }[f] || 0); g.translate(c[0], c[1], c[2]);
    return g;
  }));
}
let signTex = null;
export function signTexture() {
  if (signTex) return signTex;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 384; const g = c.getContext('2d');
  const bn = '"Hind Siliguri", "Baloo Da 2", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // route board: amber LED-ish letters on black
  g.fillStyle = '#121212'; g.fillRect(0, 0, 1024, 128); g.fillStyle = '#ffb21a'; g.font = `700 78px ${bn}`; g.fillText('গুলিস্তান ⇄ মিরপুর ১০', 512, 66, 980);
  // company name: white panel, red and green lettering
  g.fillStyle = '#f4f1e8'; g.fillRect(0, 128, 1024, 128); g.fillStyle = '#c0282d'; g.font = `800 80px ${bn}`; g.fillText('নিশিপার পরিবহন', 380, 194, 700);
  g.fillStyle = '#1e7d3c'; g.font = `700 52px ${bn}`; g.fillText('সিটিং সার্ভিস', 860, 196, 300);
  // "local" sticker
  g.fillStyle = '#f6c21a'; g.fillRect(0, 256, 1024, 128); g.fillStyle = '#c0282d'; g.font = `800 92px ${bn}`; g.fillText('লোকাল', 512, 322, 900);
  signTex = new THREE.CanvasTexture(c); signTex.colorSpace = THREE.SRGBColorSpace; signTex.anisotropy = 4;
  return signTex;
}
function plates(list) { // [[x,y,z,facing(+1/-1)]]
  return mergeGeometries(list.map(([x, y, z, f]) => new THREE.PlaneGeometry(0.52, 0.13).rotateY(f > 0 ? Math.PI / 2 : -Math.PI / 2).translate(x, y, z)));
}

// ------------------------------------------------------------------ sedan cabin (for the converted sedan)
// A right-hand-drive compact's interior after a typical Toyota of the 2000s: grey dashboard with four vents and a
// glovebox, centre stack with a lit screen, gauge cluster behind a three-spoke wheel on the right (+z), console with the
// gear lever, light grey cloth seats (two in front, a bench for three), grey door cards with armrests, A-pillar trims,
// headliner and visors. Car space: +x forward, y up, z sideways; seat cushions top out at y 0.46, the floor at 0.3.
// Returns a Group: one vertex-coloured mesh (one draw call) plus the lit gauge cluster and screen.
function cabinTexture(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
export function sedanCabin() {
  const parts = [], B = (w, h, d, x, y, z, hex, rx = 0, ry = 0, rz = 0) => parts.push(box(w, h, d, x, y, z, hex, rx, ry, rz));
  const DASH = 0x6c6f74, DASH_TOP = 0x3c3e42, DARK = 0x1c1d1f, PLAST = 0x55585c, CARPET = 0x2c2e31, SEAT = 0x6f7278, SEAT_D = 0x5d6066, DOOR = 0x63666b, ROOF = 0xb3b0a8;
  const roof = [], Rf = (w, h, d, x, y, z, hex) => roof.push(box(w, h, d, x, y, z, hex)); // the ceiling: lit evenly (it only gets light from below)
  // floor, firewall, footwell sides
  B(2.55, 0.03, 1.44, -0.3, 0.29, 0, CARPET); B(0.05, 0.5, 1.44, 1.1, 0.53, 0, CARPET);
  for (const s of [-1, 1]) B(0.42, 0.42, 0.03, 0.86, 0.5, s * 0.715, 0x4b4e52);
  for (const z of [0.37, -0.37]) B(0.55, 0.012, 0.42, 0.45, 0.308, z, 0x18191b); // floor mats
  // dashboard: face, top pad, knee panel, glovebox, vents
  B(0.06, 0.36, 1.44, 0.73, 0.8, 0, DASH); B(0.42, 0.06, 1.44, 0.93, 1.0, 0, DASH_TOP, 0, 0, -0.12);
  B(0.3, 0.1, 1.44, 0.86, 0.6, 0, PLAST);
  B(0.02, 0.15, 0.44, 0.695, 0.69, -0.37, 0x7a7d81); B(0.015, 0.015, 0.1, 0.684, 0.745, -0.37, DARK);
  for (const z of [-0.62, -0.1, 0.1, 0.62]) { B(0.02, 0.075, 0.12, 0.694, 0.89, z, DARK); for (let k = -1; k <= 1; k++) B(0.022, 0.006, 0.11, 0.692, 0.89 + k * 0.022, z, 0x3a3b3e); }
  // centre stack, climate controls, console, gear lever, armrest
  B(0.05, 0.36, 0.27, 0.71, 0.72, 0, 0x2a2b2e); B(0.016, 0.035, 0.21, 0.684, 0.8, 0, 0x151617);
  B(1.12, 0.24, 0.23, 0.12, 0.42, 0, 0x3a3c40); B(0.3, 0.08, 0.2, -0.3, 0.58, 0, 0x5f6266); B(0.14, 0.02, 0.1, 0.33, 0.545, 0, 0x151617);
  B(0.02, 0.15, 0.02, 0.33, 0.62, 0, 0x202123); B(0.045, 0.045, 0.045, 0.33, 0.705, 0, 0x2b2b2d);
  // instrument hood over the cluster (the dials are a lit plane, below)
  B(0.18, 0.05, 0.44, 0.74, 1.115, 0.37, 0x2a2b2e); B(0.03, 0.16, 0.44, 0.755, 1.02, 0.37, 0x232426); // hood above the dash line, dials seen through the wheel
  // steering column and wheel (three spokes and a hub), tilted toward the driver
  const wheel = [new THREE.TorusGeometry(0.175, 0.024, 8, 28).rotateY(Math.PI / 2)];
  wheel.push(new THREE.CylinderGeometry(0.06, 0.07, 0.06, 16).rotateZ(Math.PI / 2));
  for (const a of [0, Math.PI, -Math.PI / 2]) wheel.push( // spokes at 3, 9 and 6 o'clock: the dials show above the hub
   new THREE.BoxGeometry(0.02, 0.03, 0.15).translate(0, 0, 0.09).rotateX(-a));
  for (const g of wheel) { g.rotateZ(-0.38); g.translate(0.5, 0.86, 0.37); parts.push(tint(g, 0x1d1d1f)); }
  parts.push(tint(new THREE.CylinderGeometry(0.035, 0.04, 0.3, 10).rotateZ(Math.PI / 2 - 0.38).translate(0.64, 0.82, 0.37), 0x26272a));
  // seats: cushion with side bolsters, backrest, headrest, base; front pair and the rear bench
  const seat = (x, z, w, back, lean) => {
    B(0.5, 0.13, w, x, 0.395, z, SEAT); for (const s of [-1, 1]) B(0.48, 0.05, 0.06, x, 0.48, z + s * (w / 2 - 0.03), SEAT_D);
    B(0.11, back, w, x - 0.31, 0.46 + back / 2 - 0.01, z, SEAT, 0, 0, lean);
    for (const s of [-1, 1]) B(0.12, back * 0.8, 0.06, x - 0.3, 0.46 + back * 0.42, z + s * (w / 2 - 0.03), SEAT_D, 0, 0, lean);
  };
  for (const z of [0.37, -0.37]) { seat(-0.15, z, 0.5, 0.64, 0.18); B(0.08, 0.17, 0.26, -0.57, 1.2, z, SEAT, 0, 0, 0.18); B(0.4, 0.09, 0.38, -0.15, 0.3, z, DARK); }
  seat(-0.98, 0, 1.36, 0.58, 0.24); for (const z of [0.45, 0, -0.45]) B(0.08, 0.13, 0.24, -1.37, 1.08, z, SEAT, 0, 0, 0.24);
  // doors: card, armrest, sill, inner handle; window switches on the driver's door
  for (const s of [-1, 1]) {
    B(2.15, 0.44, 0.04, -0.3, 0.57, s * 0.73, DOOR); B(0.55, 0.05, 0.09, -0.05, 0.72, s * 0.69, PLAST); B(0.45, 0.05, 0.08, -0.95, 0.72, s * 0.69, PLAST);
    B(2.15, 0.05, 0.06, -0.3, 0.86, s * 0.715, 0x5b5e62); B(0.08, 0.025, 0.02, 0.18, 0.8, s * 0.705, 0x9a9da1);
    // A-pillar trim, from the dash to the roof
    const ax0 = 1.08, ay0 = 1.03, ax1 = 0.3, ay1 = 1.37, L = Math.hypot(ax1 - ax0, ay1 - ay0);
    B(L, 0.06, 0.05, (ax0 + ax1) / 2, (ay0 + ay1) / 2, s * 0.665, 0x8d9095, 0, 0, Math.atan2(ay1 - ay0, ax1 - ax0) - Math.PI);
  }
  for (let k = 0; k < 4; k++) B(0.04, 0.012, 0.03, -0.02 + k * 0.05, 0.75, 0.665, DARK);
  // headliner, sun visors, parcel shelf
  Rf(1.3, 0.02, 1.36, -0.35, 1.37, 0, ROOF); for (const z of [0.35, -0.35]) Rf(0.17, 0.02, 0.36, 0.2, 1.345, z, 0x9c998f); B(0.28, 0.02, 1.3, -1.55, 0.98, 0, 0x2a2b2e);
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x0e0e0e })));
  grp.add(new THREE.Mesh(merge(roof), new THREE.MeshBasicMaterial({ vertexColors: true })));
  cabinLit(grp); return grp;
}
// the lit parts of either cabin: two dials (speed, revs) in the hood behind the wheel, and the centre screen
let screenTex = null;
// the dials: a small rev counter (0-8 x1000, red from 6) and a large speedometer (0-180 km/h), each a black face in a
// blue ring with white ticks and a pale needle; redrawn when the values move. Canvas 300 x 100 for a 0.33 x 0.112 m face.
const GW = 300, GH = 100;
function dial(c, cx, cy, R, frac, max, step, label, red) {
  c.fillStyle = '#16181c'; c.beginPath(); c.arc(cx, cy, R + 4, 0, 7); c.fill();
  c.strokeStyle = '#3f6fd8'; c.lineWidth = 5; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.stroke();
  c.fillStyle = '#0c0d10'; c.beginPath(); c.arc(cx, cy, R - 3, 0, 7); c.fill();
  const a0 = Math.PI * 0.75, span = Math.PI * 1.5, n = max / step;
  if (red) { c.strokeStyle = '#e0242a'; c.lineWidth = 5; c.beginPath(); c.arc(cx, cy, R - 6, a0 + span * red, a0 + span); c.stroke(); }
  c.strokeStyle = '#e8edf2'; c.fillStyle = '#e8edf2'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `bold ${Math.round(R * 0.22)}px sans-serif`;
  for (let k = 0; k <= n; k++) {
    const a = a0 + k / n * span; c.lineWidth = k % 2 ? 1.5 : 2.5;
    c.beginPath(); c.moveTo(cx + Math.cos(a) * (R - (k % 2 ? 9 : 12)), cy + Math.sin(a) * (R - (k % 2 ? 9 : 12))); c.lineTo(cx + Math.cos(a) * (R - 4), cy + Math.sin(a) * (R - 4)); c.stroke();
    if (k % 2 === 0) c.fillText(String(k * step), cx + Math.cos(a) * (R - 21), cy + Math.sin(a) * (R - 21));
  }
  c.fillStyle = '#8f98a2'; c.font = `${Math.round(R * 0.18)}px sans-serif`; c.fillText(label, cx, cy + R * 0.38);
  const a = a0 + Math.min(1, frac) * span;
  c.strokeStyle = '#d7dde3'; c.lineWidth = 3; c.lineCap = 'round'; c.beginPath(); c.moveTo(cx - Math.cos(a) * 6, cy - Math.sin(a) * 6); c.lineTo(cx + Math.cos(a) * (R - 8), cy + Math.sin(a) * (R - 8)); c.stroke();
  c.fillStyle = '#2e3136'; c.beginPath(); c.arc(cx, cy, 5, 0, 7); c.fill();
}
function drawGauges(c, w, h, kmh, rpm) {
  c.fillStyle = '#060708'; c.fillRect(0, 0, w, h);
  dial(c, 92, 56, 36, rpm / 8000, 8, 1, 'x1000', 0.75);
  dial(c, 196, 50, 46, kmh / 180, 180, 10, 'km/h', 0);
  c.fillStyle = '#ff9d3c'; c.font = 'bold 11px monospace'; c.textAlign = 'center'; c.fillText(String(Math.round(kmh)), 196, 82);
}
// the lit parts of either cabin: the dials in the hood behind the wheel (grp.userData.setGauges(kmh, rpm)) and the screen
function cabinLit(grp, opts = {}) { // opts (a GLB's dhaka_cabin extras): gauge [w, h, x, y, z], screen [w, h, x, y, z] | null
  if (!screenTex) screenTex = cabinTexture(128, 80, (c, w, h) => {
    c.fillStyle = '#10223a'; c.fillRect(0, 0, w, h); const cols = ['#19a7a0', '#f6b93b', '#e8317a', '#3fa9e0', '#46b04a', '#7c5cff'];
    for (let k = 0; k < 6; k++) { c.fillStyle = cols[k]; c.fillRect(8 + (k % 3) * 40, 14 + Math.floor(k / 3) * 32, 32, 24); }
    c.fillStyle = '#e8edf2'; c.fillRect(8, 4, 60, 5);
  });
  const cv = document.createElement('canvas'); cv.width = GW; cv.height = GH; const cx = cv.getContext('2d');
  drawGauges(cx, GW, GH, 0, 0); const gt = new THREE.CanvasTexture(cv); gt.colorSpace = THREE.SRGBColorSpace;
  let shown = [0, 0];
  grp.userData.setGauges = (kmh, rpm) => {
    if (Math.abs(kmh - shown[0]) < 0.8 && Math.abs(rpm - shown[1]) < 120) return;
    shown = [kmh, rpm]; drawGauges(cx, GW, GH, kmh, rpm); gt.needsUpdate = true;
  };
  const lit = (tex, w, h, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex })); m.rotation.y = -Math.PI / 2; m.position.set(x, y, z); grp.add(m); };
  const G = opts.gauge || [0.31, 0.104, 0.682, 0.976, 0.37], S = opts.screen === undefined ? [0.17, 0.105, 0.672, 0.66, 0] : opts.screen;
  lit(gt, ...G); // seen through the wheel, between the rim and the horn pad
  if (S) lit(screenTex, ...S);
}
// the Blender-built cabin (tools/blender/make_sedan_cabin.py): returns a maker of cabin Groups, or null if missing
export async function loadCabinGLB(url, loader) {
  let gltf; try { gltf = await loader.loadAsync(url); } catch (e) { console.warn('sedan cabin GLB unavailable, using the built-in one', e); return null; }
  gltf.scene.updateMatrixWorld(true);
  const rgb = g => { const c = g.attributes.color; if (c && c.itemSize === 4) { const a = new Float32Array(c.count * 3); for (let i = 0; i < c.count; i++) { a[i * 3] = c.getX(i); a[i * 3 + 1] = c.getY(i); a[i * 3 + 2] = c.getZ(i); } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); } return g; };
  const rawX = gltf.scene.userData && gltf.scene.userData.dhaka_cabin, opts = typeof rawX === 'string' ? JSON.parse(rawX) : (rawX || {});
  let geo = null, wheel = null, padGeo = null;
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    if (o.name.startsWith('WheelPad')) { padGeo = rgb(o.geometry.clone()); return; }
    if (o.name.startsWith('Wheel')) { const p = new THREE.Vector3(), q = new THREE.Quaternion(); o.matrixWorld.decompose(p, q, new THREE.Vector3()); wheel = { geo: rgb(o.geometry.clone()), p, q }; }
    else if (!geo) geo = rgb(o.geometry.clone().applyMatrix4(o.matrixWorld));
  });
  if (!geo) return null;
  // glow: a little light of its own (a bus's long cabin sits in the body's shadow)
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, envMapIntensity: 0.12, emissive: new THREE.Color(1, 1, 1).multiplyScalar(opts.glow || 0) });
  const make = () => {
    const g = new THREE.Group(), m = new THREE.Mesh(geo, mat); m.receiveShadow = true; g.add(m); cabinLit(g, opts);
    if (wheel) { // the steering wheel turns about its own axis (local x): grp.userData.steer(radians)
      const pivot = new THREE.Object3D(); pivot.position.copy(wheel.p); pivot.quaternion.copy(wheel.q); g.add(pivot);
      const w = new THREE.Mesh(wheel.geo, mat); pivot.add(w); g.userData.steer = a => { w.rotation.x = a; }; g.userData.wheel = w;
      if (padGeo) { const pad = new THREE.Mesh(padGeo, mat); w.add(pad); g.userData.horn = on => { pad.position.x = on ? 0.012 : 0; }; } // pressed: 12 mm in
    }
    return g;
  };
  return Object.assign(make, { mat, geos: [geo, wheel && wheel.geo.clone().applyQuaternion(wheel.q).translate(wheel.p.x, wheel.p.y, wheel.p.z)].filter(Boolean) }); // (geos: for the lighter copy in the traffic)
}

// ------------------------------------------------------------------ sedan from a GLB (tools/blender/convert_sedan.py)
// The GLB holds Paint (white, recoloured per car), Trim, Glass, Head and Tail (COLOR_0 per face), in three.js axes (+x forward,
// y up, wheels on y = 0); the scene extras give the wheels, lamps and plates. Returns the same shape as buildSedan(),
// or null if the file is missing or not in that form (the game then keeps the procedural sedan).
export const loadSedanGLB = (url, loader) => loadVehicleGLB(url, loader, { key: 'dhaka_sedan', steerWheels: 2, label: 'sedan' });
// a converted vehicle (tools/blender/convert_sedan.py, convert_cng.py): meshes Paint, Trim (+ Glass, Head, Tail) and the
// wheel, lamp, plate and bounds data in the scene extras under `key`; null if missing (the caller builds its own)
export async function loadVehicleGLB(url, loader, { key = 'dhaka_vehicle', steerWheels = 1, label = 'vehicle' } = {}) {
  let gltf; try { gltf = await loader.loadAsync(url); } catch (e) { console.warn(`${label} GLB unavailable, using the built-in one`, e); return null; }
  const raw = gltf.scene.userData && gltf.scene.userData[key], ex = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!ex || !ex.wheelPos) { console.warn(`${label} GLB has no wheel data`); return null; }
  gltf.scene.updateMatrixWorld(true);
  const geo = {};
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    let g = o.geometry.clone().applyMatrix4(o.matrixWorld); if (g.index) g = g.toNonIndexed();
    const n = g.attributes.position.count, col = new Float32Array(n * 3), src = g.attributes.color;
    for (let i = 0; i < n; i++) { col[i * 3] = src ? src.getX(i) : 1; col[i * 3 + 1] = src ? src.getY(i) : 1; col[i * 3 + 2] = src ? src.getZ(i) : 1; }
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo[o.name] = g;
  });
  if (!geo.Paint || !geo.Trim) { console.warn(`${label} GLB needs meshes Paint and Trim`); return null; }
  const wheel = wheelGeo(ex.wheelR, ex.wheelW), wheelPos = ex.wheelPos;
  // parked cars: one static mesh (glass and lamps in their own colours); a driven car draws glass and lamps apart
  // (see-through glass, lamps that light up: main.js makeDriven)
  return {
    paint: geo.Paint, trim: geo.Trim, glass: geo.Glass || null, headLamp: geo.Head || null, tailLamp: geo.Tail || null,
    trimStatic: merge([geo.Trim, geo.Glass, geo.Head, geo.Tail, ...placeWheels(wheel, wheelPos)].filter(Boolean)), wheel, wheelPos, steerWheels,
    trimOpen: geo.Glass ? merge([geo.Trim, geo.Head, geo.Tail, ...placeWheels(wheel, wheelPos)].filter(Boolean)) : null, // the same without its glass (traffic.js: people inside)
    plates: ex.plates && ex.plates.length ? plates(ex.plates) : null, lights: { head: ex.head || [], tail: ex.tail || [] }, bounds: ex.bounds, fromGLB: true,
    signs: ex.signs && ex.signs.length ? signBoards(ex.signs) : null, seats: ex.seats || null, eye: ex.eye || null,
  };
}

// ------------------------------------------------------------------ sedan (lofted body)
const lt = (T, x) => { for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [x0, y0] = T[i - 1], [x1, y1] = T[i]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0); } return T[T.length - 1][1]; };
export function buildSedan() {
  const TOP = [[-2.19, 0.6], [-2.17, 0.84], [-2.08, 0.97], [-1.75, 1.0], [-1.62, 1.04], [-1.3, 1.26], [-1.0, 1.42], [-0.85, 1.455], [-0.2, 1.465], [0.1, 1.44], [0.5, 1.25], [0.98, 0.99], [1.2, 0.95], [1.8, 0.86], [2.05, 0.78], [2.14, 0.7], [2.19, 0.56]];
  const BOT = [[-2.19, 0.42], [-2.05, 0.24], [-1.75, 0.18], [1.75, 0.18], [2.05, 0.24], [2.19, 0.38]];
  const WID = [[-2.19, 0.7], [-2.1, 0.8], [-1.8, 0.85], [1.7, 0.85], [2.0, 0.81], [2.14, 0.74], [2.19, 0.66]];
  const BELT = [[-2.19, 0.96], [0, 0.95], [1.0, 0.93], [2.19, 0.9]];
  const NS = 56, xs = [], rings = [], info = [];
  for (let i = 0; i <= NS; i++) {
    const x = -2.19 + 4.38 * i / NS; xs.push(x);
    const top = lt(TOP, x), zb = lt(BOT, x), w = lt(WID, x), belt = Math.min(lt(BELT, x), top - 0.03);
    const g = Math.max(0, Math.min(1, (top - belt) / (1.46 - belt))), wr = w * 0.93 + (0.63 - w * 0.93) * g;
    const ys = Math.min(Math.max(0.66, zb + 0.14), belt - 0.06), b2 = Math.max(belt - 0.05, ys + 0.01), b3 = Math.max(belt + 0.01, b2 + 0.01), r1 = Math.max(top - 0.03, b3 + 0.01), tp = Math.max(top, r1 + 0.005);
    const yz = [[zb, -w * 0.88], [zb + 0.13, -w], [ys, -w], [b2, -w], [b3, -w * 0.975], [r1, -wr], [tp, -wr * 0.6], [tp, wr * 0.6], [r1, wr], [b3, w * 0.975], [b2, w], [ys, w], [zb + 0.13, w], [zb, w * 0.88]];
    rings.push(yz.map(([y, z]) => new THREE.Vector3(x, y, z)));
    info.push({ top, belt });
  }
  const NR = rings[0].length;
  // smooth vertex normals over the grid
  const nrm = rings.map(r => r.map(() => new THREE.Vector3()));
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) {
    const j2 = (j + 1) % NR, a = rings[i][j], b = rings[i + 1][j], d = rings[i][j2];
    e1.subVectors(d, a); e2.subVectors(b, a); fn.crossVectors(e1, e2);
    for (const [ii, jj] of [[i, j], [i + 1, j], [i + 1, j2], [i, j2]]) nrm[ii][jj].add(fn);
  }
  nrm.forEach(r => r.forEach(n => n.normalize()));
  const paint = { p: [], n: [], c: [] }, trim = { p: [], n: [], c: [] };
  const GLASS = 0x1c2630, BLACK = 0x121314, WHITE = 0xffffff;
  const put = (T, v, n, hex) => { C.setHex(hex); T.p.push(v.x, v.y, v.z); T.n.push(n.x, n.y, n.z); T.c.push(C.r, C.g, C.b); };
  for (let i = 0; i < NS; i++) {
    const xm = (xs[i] + xs[i + 1]) / 2, gh = (info[i].top + info[i + 1].top) / 2 - (info[i].belt + info[i + 1].belt) / 2 > 0.15;
    for (let j = 0; j < NR; j++) {
      let hex = WHITE;
      if (j === NR - 1) hex = BLACK;
      else if (j === 4 || j === 8) { if (gh && xm > -1.2 && xm < 0.9) hex = (xm > -0.33 && xm < -0.23) ? BLACK : GLASS; }
      else if (j >= 5 && j <= 7) { if (gh && ((xm > 0.12 && xm < 0.97) || (xm < -0.96 && xm > -1.63))) hex = GLASS; }
      const T = hex === WHITE ? paint : trim, j2 = (j + 1) % NR;
      const A = [i, j], B = [i + 1, j], Cc = [i + 1, j2], D = [i, j2];
      for (const [ii, jj] of [A, Cc, B, A, D, Cc]) put(T, rings[ii][jj], nrm[ii][jj], hex);
    }
  }
  // end caps
  for (const [i, sx] of [[0, -1], [NS, 1]]) {
    const r = rings[i], c = r.reduce((s, v) => s.add(v), new THREE.Vector3()).multiplyScalar(1 / NR), n = new THREE.Vector3(sx, 0, 0);
    for (let j = 0; j < NR; j++) {
      const a = r[j], b = r[(j + 1) % NR];
      e1.subVectors(a, c); e2.subVectors(b, c); fn.crossVectors(e1, e2);
      if (fn.x * sx > 0) { put(paint, c, n, WHITE); put(paint, a, n, WHITE); put(paint, b, n, WHITE); }
      else { put(paint, c, n, WHITE); put(paint, b, n, WHITE); put(paint, a, n, WHITE); }
    }
  }
  const mk = T => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(T.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(T.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(T.c, 3)); return g; };
  const CHROME = 0xd3d7db, LAMP = 0xe6edf2, RED = 0xa3121c, AMBER = 0xd88a1c;
  const paintG = merge([mk(paint), ...[-1, 1].map(s => box(0.1, 0.1, 0.17, 0.9, 1.03, s * 0.94, WHITE))]);
  const details = [mk(trim)];
  for (const s of [-1, 1]) {
    details.push(
      box(0.05, 0.085, 0.4, 2.155, 0.6, s * 0.52, LAMP),                         // swept headlight: front face
      box(0.32, 0.065, 0.03, 1.99, 0.71, s * 0.805, LAMP, 0, 0, -0.28),          // ...wrapping onto the fender
      box(0.04, 0.04, 0.1, 2.16, 0.6, s * 0.76, AMBER),                          // indicator
      tint(new THREE.CircleGeometry(0.39, 18, 0, Math.PI).rotateY(s < 0 ? Math.PI : 0).translate(1.3, 0.31, s * 0.856), BLACK),  // wheel arches
      tint(new THREE.CircleGeometry(0.39, 18, 0, Math.PI).rotateY(s < 0 ? Math.PI : 0).translate(-1.3, 0.31, s * 0.856), BLACK),
      box(0.09, 0.14, 0.36, -2.14, 0.87, s * 0.56, RED),                       // tail light
      box(0.05, 0.05, 0.12, -2.165, 0.82, s * 0.72, AMBER),
      box(0.05, 0.06, 0.06, 0.88, 0.98, s * 0.87, BLACK),                       // mirror stalk
      box(0.13, 0.025, 0.02, 0.25, 0.9, s * 0.857, CHROME), box(0.13, 0.025, 0.02, -0.62, 0.9, s * 0.857, CHROME),
      box(0.012, 0.62, 0.008, 0.92, 0.62, s * 0.853, 0x8f9499), box(0.012, 0.62, 0.008, -0.28, 0.62, s * 0.853, 0x8f9499), box(0.012, 0.6, 0.008, -1.22, 0.63, s * 0.853, 0x8f9499),
      box(0.03, 0.02, 0.55, 0.99, 1.0, s * 0.25, BLACK, 0, s * 0.15, 0),          // wipers
    );
  }
  details.push(
    box(0.06, 0.1, 0.62, 2.16, 0.58, 0, BLACK), box(0.05, 0.025, 0.64, 2.175, 0.635, 0, CHROME),
    box(0.06, 0.12, 0.82, 2.15, 0.36, 0, BLACK), box(0.04, 0.05, 1.3, -2.18, 0.48, 0, BLACK),
    box(0.4, 0.015, 0.03, 0.3, 1.47, 0, BLACK), // roof antenna base
  );
  const wheel = wheelGeo(0.31, 0.2), wheelPos = [[1.3, 0.31, 0.76], [1.3, 0.31, -0.76], [-1.3, 0.31, 0.76], [-1.3, 0.31, -0.76]];
  const trimG = merge(details);
  return {
    paint: paintG, trim: trimG, trimStatic: merge([trimG, ...placeWheels(wheel, wheelPos)]), wheel, wheelPos, steerWheels: 2,
    plates: plates([[2.2, 0.47, 0, 1], [-2.2, 0.62, 0, -1]]),
    lights: { head: [[2.15, 0.7, 0.55], [2.15, 0.7, -0.55]], tail: [[-2.2, 0.87, 0.56], [-2.2, 0.87, -0.56]] },
  };
}

// ------------------------------------------------------------------ CNG auto-rickshaw
export function buildCNG() {
  const P = 0xffffff, G = 0x6f7478, D = 0x1d1f22;
  const paint = merge([
    box(2.2, 0.42, 1.28, -0.05, 0.52, 0, P), box(0.55, 0.55, 0.62, 1.2, 0.68, 0, P, 0, 0, 0.25),
    box(0.1, 0.8, 1.24, 0.8, 1.1, 0, P), box(0.1, 1.0, 1.3, -1.12, 1.18, 0, P),
    box(2.05, 0.08, 1.36, -0.12, 1.77, 0, P), box(1.3, 0.32, 0.03, -0.45, 0.88, 0.645, P), box(1.3, 0.32, 0.03, -0.45, 0.88, -0.645, P),
  ]);
  const parts = [
    box(0.04, 0.55, 1.08, 0.86, 1.45, 0, 0x26323e, 0, 0, 0.18), box(2.1, 0.03, 1.4, -0.12, 1.82, 0, 0x2b2b2b),
    box(0.6, 0.14, 1.1, -0.75, 0.84, 0, 0x5a3b2e), box(0.1, 0.45, 1.1, -1.02, 1.12, 0, 0x5a3b2e), box(0.32, 0.1, 0.34, 0.42, 0.86, 0, 0x2b2b2b),
    box(0.05, 0.05, 0.62, 0.68, 1.12, 0, D), cyl(0.085, 0.085, 0.05, 12, 1.5, 0.92, 0, 0xe6edf2, 'x'),
    box(0.06, 0.12, 0.5, -1.18, 0.66, 0, 0xa3121c),
  ];
  for (const s of [-1, 1]) {
    parts.push(box(0.05, 0.72, 0.05, 0.77, 1.4, s * 0.63, G), box(0.05, 0.72, 0.05, -1.1, 1.4, s * 0.63, G), box(1.75, 0.025, 0.025, -0.15, 1.18, s * 0.665, G), box(1.75, 0.025, 0.025, -0.15, 1.6, s * 0.665, G));
    for (let x = -0.95; x < 0.72; x += 0.18) parts.push(box(0.022, 0.75, 0.022, x, 1.38, s * 0.665, G));
  }
  const trim = merge(parts);
  const wheel = wheelGeo(0.25, 0.14, 0x9aa0a6), wheelPos = [[1.12, 0.25, 0], [-0.75, 0.25, 0.62], [-0.75, 0.25, -0.62]];
  return { paint, trim, trimStatic: merge([trim, ...placeWheels(wheel, wheelPos)]), wheel, wheelPos, steerWheels: 1, plates: plates([[-1.19, 0.86, 0, -1]]),
    lights: { head: [[1.55, 0.92, 0]], tail: [[-1.2, 0.66, 0]] } };
}

// ------------------------------------------------------------------ cycle rickshaw (centred)
export function buildRickshaw() {
  const P = 0xffffff, F = 0x7d8185;
  const hood = tint(new THREE.CylinderGeometry(0.62, 0.62, 0.72, 12, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).translate(-0.9, 1.25, 0), P);
  const paint = merge([box(0.7, 0.18, 1.15, -0.8, 0.85, 0, P), box(0.12, 0.62, 1.15, -1.17, 1.1, 0, P), hood, box(0.5, 0.3, 0.02, -1.2, 0.62, 0, P)]);
  const trim = merge([
    box(1.7, 0.08, 0.1, 0, 0.6, 0, F), box(0.1, 0.6, 0.1, 0.8, 0.95, 0, F), box(0.08, 0.06, 0.62, 0.8, 1.25, 0, 0x333333),
    box(0.4, 0.06, 0.28, 0.15, 1.0, 0, 0x8a2b2b), box(0.06, 0.4, 0.06, 0.15, 0.78, 0, F), box(0.62, 0.05, 1.1, -0.8, 0.95, 0, 0xc0392b),
    box(0.02, 0.32, 0.5, -1.215, 0.62, 0, 0xf6b93b), box(0.5, 0.02, 0.02, -1.0, 0.4, 0.5, F), box(0.5, 0.02, 0.02, -1.0, 0.4, -0.5, F),
  ]);
  const wheel = wheelGeo(0.36, 0.05, 0x9aa0a6), wheelPos = [[0.8, 0.36, 0], [-0.8, 0.36, 0.6], [-0.8, 0.36, -0.6]];
  return { paint, trim, trimStatic: merge([trim, ...placeWheels(wheel, wheelPos)]), wheel, wheelPos, steerWheels: 1, plates: null, lights: { head: [], tail: [] } };
}

// ------------------------------------------------------------------ city bus (static obstacle)
export function buildBus() {
  const P = 0xffffff;
  const pill = []; for (let x = -4.6; x <= 4.6; x += 1.15) pill.push(box(0.12, 1.25, 2.52, x, 2.03, 0, P));
  const paint = merge([box(10.5, 1.15, 2.5, 0, 0.98, 0, P), box(10.5, 0.45, 2.5, 0, 2.86, 0, P), box(10.3, 0.12, 2.4, 0, 3.12, 0, P), ...pill]);
  const trim = merge([
    box(10.4, 1.3, 2.47, 0, 2.03, 0, 0x1f2a33), box(0.05, 1.35, 2.3, 5.26, 2.0, 0, 0x26323e),
    box(0.22, 0.32, 2.52, 5.3, 0.5, 0, 0x1a1a1a), box(0.22, 0.32, 2.52, -5.3, 0.5, 0, 0x1a1a1a),
    box(0.9, 2.1, 0.02, 3.9, 1.45, -1.26, 0x15181b), box(0.9, 2.1, 0.02, -1.0, 1.45, -1.26, 0x15181b),
    box(0.04, 0.34, 1.7, 5.27, 2.86, 0, 0xf6b93b), box(0.05, 0.16, 0.36, 5.27, 0.82, 0.9, 0xe6edf2), box(0.05, 0.16, 0.36, 5.27, 0.82, -0.9, 0xe6edf2),
  ]);
  const wheel = wheelGeo(0.5, 0.3, 0x8a9096);
  const wheelPos = [[3.4, 0.5, 1.12], [3.4, 0.5, -1.12], [-3.2, 0.5, 1.12], [-3.2, 0.5, -1.12]];
  return { paint, trim, trimStatic: merge([trim, ...placeWheels(wheel, wheelPos)]), wheel, wheelPos, steerWheels: 2, plates: plates([[5.29, 0.46, 0, 1], [-5.42, 0.7, 0, -1]]), lights: { head: [], tail: [] } };
}

// ------------------------------------------------------------------ people (survivors and the player)
export function drawLabel(sprite, text, sub) {
  const c = sprite.userData.canvas, g = c.getContext('2d');
  g.clearRect(0, 0, 512, 128);
  g.fillStyle = 'rgba(20,22,52,.85)'; g.beginPath(); g.roundRect(6, 6, 500, 116, 26); g.fill();
  g.strokeStyle = '#f6b93b'; g.lineWidth = 5; g.stroke();
  g.fillStyle = '#fdf6e9'; g.textAlign = 'center'; g.font = '700 48px "Baloo Da 2", "Hind Siliguri", sans-serif'; g.fillText(text, 256, 60);
  g.font = '400 29px "Hind Siliguri", sans-serif'; g.fillStyle = '#f6c96b'; g.fillText(sub, 256, 104);
  sprite.material.map.needsUpdate = true;
}
function label(text, sub) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, fog: false }));
  s.scale.set(2.6, 0.65, 1); s.renderOrder = 10; s.userData.canvas = c;
  drawLabel(s, text, sub);
  return s;
}
function markSprite(ch, color) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); g.fillStyle = color; g.beginPath(); g.arc(64, 64, 56, 0, 7); g.fill();
  g.fillStyle = '#141634'; g.font = '800 92px "Baloo Da 2", sans-serif'; g.textAlign = 'center'; g.fillText(ch, 64, 96);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, fog: false })); s.scale.set(0.7, 0.7, 1); s.renderOrder = 11; return s;
}
// opts: female, skin, shirt, lower, lowerType ('lungi' | 'pants' | 'salwar' | 'saree'), hat ('none' | 'tupi' | 'gamchha' | 'cap' | 'hijab' | 'orna'),
//       hair, beard (a colour, or 'short' | 'long' with beardColor), top ('jubba': an ankle-length robe in the shirt colour),
//       name/role (a floating name tag; omit for the player). (The simple stand-in for characters.js's rigged people.)
export function buildPerson(o) {
  const female = !!o.female, skin = o.skin ?? 0x8d5a3b, shirt = o.shirt ?? 0x3b6ea5, hair = o.hair ?? 0x161210, jubba = o.top === 'jubba';
  const lower = jubba ? shirt : (o.lower ?? 0x2f5d3a), lowerType = jubba ? 'lungi' : (o.lowerType ?? (female ? 'salwar' : 'lungi'));
  const beardC = typeof o.beard === 'number' ? o.beard : o.beard && o.beard !== 'none' ? (o.beardColor ?? hair) : null;
  const hat = o.hat ?? (female ? 'orna' : (o.cap ? 'tupi' : 'none'));
  const g = new THREE.Group(), lam = hex => new THREE.MeshLambertMaterial({ color: hex });
  const add = (geo, hex, x, y, z, parent = g) => { const m = new THREE.Mesh(geo, lam(hex)); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
  const legs = [];
  // lower body
  if (lowerType === 'lungi') add(new THREE.CylinderGeometry(0.19, 0.24, 0.85, 12), lower, 0, 0.43, 0);
  if (lowerType === 'saree') add(new THREE.CylinderGeometry(0.2, 0.34, 0.95, 14), lower, 0, 0.48, 0);
  if (lowerType === 'pants' || lowerType === 'salwar') for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.1, 0.86, 0); g.add(pivot);
    add(new THREE.CylinderGeometry(0.085, lowerType === 'salwar' ? 0.07 : 0.075, 0.84, 8), lowerType === 'salwar' ? lower : lower, 0, -0.42, 0, pivot);
    add(new THREE.BoxGeometry(0.11, 0.06, 0.22), 0x2a2420, 0, -0.84, 0.04, pivot); // shoe
    legs.push(pivot);
  }
  // torso
  if (lowerType === 'salwar') add(new THREE.CylinderGeometry(0.19, 0.27, 0.95, 12), shirt, 0, 1.0, 0); // long kameez
  else add(new THREE.CylinderGeometry(female ? 0.19 : 0.22, female ? 0.18 : 0.2, 0.62, 12), shirt, 0, 1.16, 0);
  if (lowerType === 'saree') { const d = add(new THREE.BoxGeometry(0.1, 0.75, 0.46), lower, 0.06, 1.18, 0.02); d.rotation.z = -0.55; d.rotation.y = 0.2; } // aanchal over the shoulder
  // head
  add(new THREE.CylinderGeometry(0.055, 0.06, 0.1, 8), skin, 0, 1.48, 0);
  add(new THREE.SphereGeometry(0.13, 14, 10), skin, 0, 1.6, 0);
  for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.022, 6, 6), 0x111111, s * 0.05, 1.63, 0.118); // eyes
  add(new THREE.BoxGeometry(0.07, 0.012, 0.01), 0x5a2a20, 0, 1.55, 0.125); // mouth
  if (beardC !== null && !female) add(new THREE.SphereGeometry(0.1, 10, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), beardC, 0, 1.54, 0.05);
  if (beardC !== null && !female && o.beard === 'long') add(new THREE.ConeGeometry(0.075, 0.16, 8).rotateX(Math.PI), beardC, 0, 1.43, 0.12);
  if (hat !== 'hijab') {
    add(new THREE.SphereGeometry(0.137, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), hair, 0, 1.62, -0.005);
    if (female) add(new THREE.BoxGeometry(0.22, 0.34, 0.06), hair, 0, 1.45, -0.11); // long hair / braid
  }
  if (hat === 'tupi') add(new THREE.CylinderGeometry(0.12, 0.125, 0.08, 14), o.cap ?? 0xf4f4f0, 0, 1.72, 0);
  if (hat === 'gamchha') { const b = add(new THREE.TorusGeometry(0.135, 0.028, 6, 16), 0xc0392b, 0, 1.66, 0); b.rotation.x = Math.PI / 2; add(new THREE.TorusGeometry(0.137, 0.012, 4, 16), 0xfdf6e9, 0, 1.69, 0).rotation.x = Math.PI / 2; }
  if (hat === 'cap') { add(new THREE.SphereGeometry(0.142, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), 0x1d4f9c, 0, 1.64, 0); add(new THREE.BoxGeometry(0.2, 0.02, 0.14), 0x1d4f9c, 0, 1.66, 0.15); }
  if (hat === 'hijab') { const hj = add(new THREE.SphereGeometry(0.155, 16, 10, Math.PI / 2 + 0.85, Math.PI * 2 - 1.7, 0, Math.PI * 0.72), lower, 0, 1.6, -0.012); hj.material.side = THREE.DoubleSide; add(new THREE.CylinderGeometry(0.16, 0.24, 0.22, 14), lower, 0, 1.42, 0); }
  if (hat === 'orna') { const r = add(new THREE.TorusGeometry(0.2, 0.05, 6, 14), lower, 0, 1.45, 0); r.rotation.x = Math.PI / 2.4; }
  // arms swing from the shoulder
  const arms = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * (female ? 0.24 : 0.27), 1.42, 0); g.add(pivot);
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.24, 8), shirt, 0, -0.1, 0, pivot);
    add(new THREE.CylinderGeometry(0.048, 0.042, 0.4, 8), jubba || o.sleeves === 'long' ? shirt : skin, 0, -0.38, 0, pivot); // (long sleeves: the forearm in the shirt)
    pivot.rotation.z = s * 0.12; arms.push(pivot);
  }
  g.userData = { arms, legs };
  if (o.name !== undefined) {
    const tag = label(o.name, o.role || ''); tag.position.y = 2.35; g.add(tag);
    const bang = markSprite('!', '#f6b93b'), ask = markSprite('?', '#19a7a0');
    bang.position.y = ask.position.y = 2.95; g.add(bang, ask);
    Object.assign(g.userData, { bang, ask, tag });
  }
  return g;
}
export function animatePerson(g, phase, amount) {
  const { arms, legs } = g.userData;
  arms.forEach((a, i) => { a.rotation.x = Math.sin(phase + i * Math.PI) * 0.6 * amount; });
  legs.forEach((l, i) => { l.rotation.x = Math.sin(phase + (i + 1) * Math.PI) * 0.55 * amount; });
}
