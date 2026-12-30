// bikeview.js: what the rider of the motorcycle has in front of them: two round dials with chrome rims and moving needles,
// the switch blocks, the brake and clutch levers, long-stalked round mirrors, the cables and the tank's filler cap.
// The rig itself (assets/rigged/vehicles/motorcycle_rig.glb) has only small stand-ins for these, good from a few metres.
//
//   const c = bikeCockpit(THREE, mergeGeometries);   // once: shapes shared by every bike
//   const k = c.fit(rig);                            // on a rig in its rest pose: hangs off its Steer bone, turns with the bars
//   k.update(kmh, rpm, day);                         // needles, and the dials' own light at night
// Coordinates are the vehicle's (x forward, y up, z to the rider's right), as in make_vehicles_rigged.py moto().
const TAU = Math.PI * 2, DIAL = { x: 0.405, y: 1.035, z: 0.081, r: 0.069, lean: 0.62 }; // lean: the faces turn up to the rider
const SWEEP = 1.5 * Math.PI, FROM = Math.PI * 1.25; // needles run clockwise from lower left to lower right

function face(max, step, red, unit) { // a white dial with black marks, as on the photo of an old roadster
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); g.translate(S / 2, S / 2);
  g.fillStyle = '#14161a'; g.beginPath(); g.arc(0, 0, S / 2, 0, TAU); g.fill();
  g.fillStyle = '#e9e7df'; g.beginPath(); g.arc(0, 0, S * 0.47, 0, TAU); g.fill(); g.fillStyle = '#17191d'; g.beginPath(); g.arc(0, 0, S * 0.27, 0, TAU); g.fill();
  const at = v => FROM - v / max * SWEEP;
  if (red) { g.strokeStyle = '#c4281c'; g.lineWidth = 9; g.beginPath(); g.arc(0, 0, S * 0.44, -at(red), -at(max)); g.stroke(); }
  g.strokeStyle = g.fillStyle = '#17191d'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 21px sans-serif';
  for (let v = 0, i = 0; v <= max + 1e-6; v += step / 2, i++) {
    const a = at(v), x = Math.cos(a), y = -Math.sin(a), big = i % 2 === 0; g.lineWidth = big ? 5 : 2.5;
    g.beginPath(); g.moveTo(x * S * 0.465, y * S * 0.465); g.lineTo(x * S * (big ? 0.41 : 0.43), y * S * (big ? 0.41 : 0.43)); g.stroke();
    if (big) g.fillText(String(Math.round(v)), x * S * 0.345, y * S * 0.345);
  }
  g.fillStyle = '#c9ccd2'; g.font = 'bold 17px sans-serif'; g.fillText(unit, 0, S * 0.13);
  return c;
}

export function bikeCockpit(THREE, merge) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z), black = [], chrome = [], glass = [], put = (L, g) => { for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); L.push(g.index ? g.toNonIndexed() : g); };
  const tube = (L, pts, r, n = 14, m = 8) => put(L, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n, r, m, false));
  const ball = (L, p, r) => put(L, new THREE.SphereGeometry(r, 10, 8).translate(p.x, p.y, p.z));
  const aim = (g, p, dir) => g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), dir.clone().normalize())).translate(p.x, p.y, p.z); // shapes are made facing +z
  const up = V(-Math.sin(DIAL.lean + 0.35), Math.cos(DIAL.lean + 0.35), 0); // the faces' normal: up and back at the rider
  // ---- the dials: a cup, a chrome rim, glass over the face; a black panel with warning lamps between them
  const disc = p => aim(new THREE.CircleGeometry(DIAL.r, 32), p, up);
  for (const s of [-1, 1]) {
    const p = V(DIAL.x, DIAL.y, s * DIAL.z), low = p.clone().addScaledVector(up, -0.055);
    put(black, aim(new THREE.CylinderGeometry(DIAL.r + 0.004, DIAL.r * 0.72, 0.06, 28).rotateX(Math.PI / 2), p.clone().addScaledVector(up, -0.032), up));
    put(chrome, aim(new THREE.TorusGeometry(DIAL.r + 0.002, 0.0065, 10, 36), p.clone().addScaledVector(up, 0.002), up)); tube(black, [low, V(0.36, 0.955, s * 0.03)], 0.012, 4);
  }
  { const p = V(DIAL.x - 0.045, DIAL.y - 0.055, 0); put(black, new THREE.BoxGeometry(0.085, 0.035, 0.13).rotateZ(DIAL.lean + 0.3).translate(p.x, p.y, p.z)); }
  // ---- the bars: switch blocks, levers with their clamps, cables (the grips themselves are the rig's)
  for (const s of [-1, 1]) {
    const b = [V(0, 1.03, s * 0.1), V(-0.06, 1.07, s * 0.25), V(-0.13, 1.055, s * 0.345)].map(p => p.add(V(0.345 - 0.006, -0.036, 0))); // the bar's bends, on the rig
    const e = b[2], m = b[1], q = m.clone().lerp(e, 0.12);
    put(black, aim(new THREE.BoxGeometry(0.05, 0.044, 0.05), q, e.clone().sub(m))); ball(chrome, q.clone().add(V(-0.02, 0.022, 0)), 0.006);
    tube(chrome, [q.clone().add(V(0.028, 0.004, 0)), m.clone().lerp(e, 0.5).add(V(0.058, 0, 0)), e.clone().add(V(0.05, -0.004, s * 0.01))], 0.0058, 12, 7); ball(chrome, e.clone().add(V(0.05, -0.004, s * 0.012)), 0.009);
    tube(black, [q.clone().add(V(0.03, 0, 0)), V(0.4, 1.0, s * 0.13), V(0.46, 0.93, s * 0.07), V(0.43, 0.8, s * 0.04)], 0.0042, 16, 6);
    if (s > 0) { put(black, new THREE.BoxGeometry(0.055, 0.045, 0.06).translate(q.x + 0.035, q.y + 0.028, q.z - 0.045)); } // the brake fluid box
    // the mirror: a bent chrome stalk and a round chrome back, its glass towards the rider
    const M = V(0.244, 1.252, s * 0.4), back = V(-1, 0.1, -s * 0.1).normalize();
    tube(chrome, [q.clone().add(V(0.004, 0.01, 0)), V(0.29, 1.12, s * 0.285), V(0.285, 1.19, s * 0.335), M.clone().addScaledVector(back, -0.02)], 0.0062, 18, 8);
    put(chrome, aim(new THREE.SphereGeometry(1, 24, 10, 0, TAU, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(0.09, 0.07, 0.034), M, back)); put(chrome, aim(new THREE.TorusGeometry(1, 0.05, 8, 36).scale(0.088, 0.068, 0.08), M, back));
    put(glass, aim(new THREE.CircleGeometry(1, 32).scale(0.087, 0.067, 1), M.clone().addScaledVector(back, 0.003), back));
  }
  const G = { black: merge(black), chrome: merge(chrome), glass: merge(glass) }, L = V(DIAL.x, DIAL.y, -DIAL.z), R = V(DIAL.x, DIAL.y, DIAL.z);
  const tex = c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  // a face's top points forward along the bike: turn the picture so that "up" on it is away from the rider
  const dialGeo = p => { const g = new THREE.CircleGeometry(DIAL.r, 32), y = up, x = V(0, 0, 1), f = new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(y, x), y).setPosition(p.clone().addScaledVector(up, 0.001)); return { g, f }; };
  const mat = { black: new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.55, metalness: 0.2 }), chrome: new THREE.MeshStandardMaterial({ color: 0xd4d7dc, roughness: 0.16, metalness: 1 }), glass: new THREE.MeshStandardMaterial({ color: 0xaab6c2, roughness: 0.04, metalness: 1 }), needle: new THREE.MeshBasicMaterial({ color: 0xd8321f }) };
  const faces = [tex(face(160, 20, 0, 'km/h')), tex(face(10, 1, 8, 'x1000'))], needleGeo = new THREE.BoxGeometry(DIAL.r * 0.82, 0.0045, 0.002).translate(DIAL.r * 0.3, 0, 0.004);
  return { fit(rig) {
    const steer = rig.bones.get('Steer'), g = new THREE.Group(); rig.root.updateMatrixWorld(true);
    g.matrix.copy(steer.matrixWorld).invert().multiply(rig.root.matrixWorld); g.matrix.decompose(g.position, g.quaternion, g.scale); g.name = 'BikeCockpit';
    for (const k of ['black', 'chrome', 'glass']) { const m = new THREE.Mesh(G[k], mat[k]); m.castShadow = k !== 'glass'; m.receiveShadow = true; g.add(m); }
    const needles = [], dm = faces.map(map => new THREE.MeshBasicMaterial({ map }));
    [L, R].forEach((p, i) => { const { g: geo, f } = dialGeo(p), h = new THREE.Group(); f.decompose(h.position, h.quaternion, h.scale); h.add(new THREE.Mesh(geo, dm[i])); const n = new THREE.Mesh(needleGeo, mat.needle); h.add(n); needles.push(n); g.add(h); });
    steer.add(g); let a = 0, b = 0;
    return { group: g, update(kmh, rpm, day) {
      a += (Math.min(160, kmh) / 160 - a) * 0.2; b += (Math.min(10000, rpm) / 10000 - b) * 0.2; needles[0].rotation.z = FROM - a * SWEEP; needles[1].rotation.z = FROM - b * SWEEP;
      const k = 0.3 + 0.55 * day; for (const m of dm) m.color.setRGB(k, k, k * (0.92 + 0.08 * day)); mat.needle.color.setHex(0xd8321f).multiplyScalar(0.5 + 0.5 * day);
    } };
  } };
}
