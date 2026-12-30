// hardsurface.js: hard-surface models for the things seen up close: bevelled boxes (stalls, benches, street furniture),
// the cricket bat, the tin trunks that hold loot, the street lamps' heads and the pole transformers.
// A bevelled box costs 44 triangles and no more vertices than a plain one: its faces keep flat normals and the narrow
// bevels run from one face's normal to the next, so edges catch the light like rolled metal or planed wood.
export function bevelBox(THREE, w, h, d, b = Math.min(0.02, Math.min(w, h, d) * 0.22), perM = 0) { // perM: texture repeats a metre (0: the picture once over each face)
  const H = [w / 2, h / 2, d / 2], P = [], N = [], U = [], I = [], id = (c, ax) => c * 3 + ax;
  for (let c = 0; c < 8; c++) for (let ax = 0; ax < 3; ax++) { // each corner has a point on each of its three faces
    const s = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1], p = [0, 1, 2].map(k => s[k] * (H[k] - (k === ax ? 0 : b))), n = [0, 0, 0]; n[ax] = s[ax];
    P.push(...p); N.push(...n); const [i, j] = ax === 0 ? [2, 1] : ax === 1 ? [0, 2] : [0, 1]; if (perM) { const turn = perM > 0 && H[i] > H[j], k = Math.abs(perM); U.push((turn ? p[j] : p[i]) * k, (turn ? p[i] : p[j]) * k); } else U.push(p[i] / (2 * H[i]) + 0.5, p[j] / (2 * H[j]) + 0.5); // (v along the longer side: the grain; perM below 0: always upright, for bricks)
  }
  const tri = (a, e, f) => { // wound to face away from the middle
    const A = a * 3, E = e * 3, F = f * 3, u = [0, 1, 2].map(k => P[E + k] - P[A + k]), v = [0, 1, 2].map(k => P[F + k] - P[A + k]);
    const x = (u[1] * v[2] - u[2] * v[1]) * (P[A] + P[E] + P[F]) + (u[2] * v[0] - u[0] * v[2]) * (P[A + 1] + P[E + 1] + P[F + 1]) + (u[0] * v[1] - u[1] * v[0]) * (P[A + 2] + P[E + 2] + P[F + 2]); I.push(a, x > 0 ? e : f, x > 0 ? f : e);
  };
  for (let ax = 0; ax < 3; ax++) {
    const p = 1 << (ax + 1) % 3, q = 1 << (ax + 2) % 3, a = 1 << ax;
    for (const s of [0, a]) { tri(id(s, ax), id(s | p, ax), id(s | p | q, ax)); tri(id(s, ax), id(s | p | q, ax), id(s | q, ax)); } // faces
    const f = (ax + 1) % 3, g = (ax + 2) % 3; for (const e of [0, p, q, p | q]) { tri(id(e, f), id(e | a, f), id(e | a, g)); tri(id(e, f), id(e | a, g), id(e, g)); } // the bevels along this axis
  }
  for (let c = 0; c < 8; c++) tri(id(c, 0), id(c, 1), id(c, 2)); // corners
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); G.setIndex(I); return G;
}

export function merged(THREE, list) { // indexed geometries with position, normal and uv
  const P = [], N = [], U = [], I = []; let o = 0;
  for (const g of list) { const n = g.attributes.position.count; P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); U.push(...(g.attributes.uv ? g.attributes.uv.array : new Array(n * 2).fill(0))); if (g.index) for (const i of g.index.array) I.push(i + o); else for (let i = 0; i < n; i++) I.push(i + o); o += n; }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); G.setIndex(I); return G;
}

// ---- the cricket bat: along +y, the blade from y 0 (shoulders) to 0.42 (toe), its flat face to +z, the ridge to -z;
// the handle from y -0.3 to 0.03. Returns a group whose children are [handle, blade]; studs(true) drives the nails in.
let batTex = null;
export function makeBat(THREE) {
  const L = 0.42, ring = [[0, 0.018, 0.016, 0.014], [0.015, 0.028, 0.013, 0.015], [0.045, 0.041, 0.010, 0.015], [0.10, 0.0425, 0.009, 0.018], [0.20, 0.043, 0.009, 0.024], [0.29, 0.0435, 0.009, 0.030], [0.35, 0.0435, 0.009, 0.026], [0.395, 0.041, 0.009, 0.017], [0.413, 0.036, 0.008, 0.012], [L, 0.028, 0.004, 0.006]]; // y, half width, face, ridge
  const sec = (hw, f, r) => [[-hw * 0.86, f], [0, f * 1.12], [hw * 0.86, f], [hw, f * 0.35], [hw * 0.94, -r * 0.22], [hw * 0.42, -r * 0.66], [0, -r], [-hw * 0.42, -r * 0.66], [-hw * 0.94, -r * 0.22], [-hw, f * 0.35]];
  const P = [], U = [], I = [], K = 10;
  for (const [y, hw, f, r] of ring) for (const [x, z] of [...sec(hw, f, r), sec(hw, f, r)[0]]) { P.push(x, y, z); U.push(x / 0.1 + 0.5, y / L); }
  for (let i = 0; i < ring.length - 1; i++) for (let k = 0; k < K; k++) { const a = i * (K + 1) + k, b = a + 1, c = a + K + 1, d = c + 1; I.push(a, b, d, a, d, c); }
  const cap = (i, y, flip) => { const m = P.length / 3; P.push(0, y, 0); U.push(0.5, y / L); for (let k = 0; k < K; k++) { const a = i * (K + 1) + k; flip ? I.push(m, a + 1, a) : I.push(m, a, a + 1); } };
  cap(ring.length - 1, L + 0.001, false); cap(0, 0, true);
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); G.setIndex(I); G.computeVertexNormals();
  if (!batTex) { // willow: straight grain, a red band and a maker's label, knocks near the toe
    const c = document.createElement('canvas'); c.width = 128; c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#f3e2c0'; g.fillRect(0, 0, 128, 512);
    for (let i = 0; i < 15; i++) { const x = 6 + i * 8.4 + Math.sin(i * 7.3) * 2; g.strokeStyle = `rgba(150,100,50,${0.16 + 0.12 * Math.abs(Math.sin(i * 3.1))})`; g.lineWidth = 1 + (i % 3) * 0.5; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 3, 170, x - 3, 340, x + 1, 512); g.stroke(); }
    g.fillStyle = 'rgba(90,60,30,.16)'; for (let i = 0; i < 26; i++) { g.beginPath(); g.ellipse(64 + Math.sin(i * 5.1) * 42, 120 - (i * 37) % 110, 3 + i % 4, 2 + i % 3, i, 0, 7); g.fill(); }
    g.fillStyle = '#b3202c'; g.fillRect(0, 372, 128, 46); g.fillStyle = '#17603f'; g.fillRect(0, 422, 128, 10); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '800 34px "Baloo Da 2", "Hind Siliguri", sans-serif'; g.fillText('ঢাকা', 64, 407);
    batTex = new THREE.CanvasTexture(c); batTex.colorSpace = THREE.SRGBColorSpace; batTex.anisotropy = 4;
  }
  const blade = new THREE.Mesh(G, new THREE.MeshStandardMaterial({ map: batTex, color: 0xe6cfa6, roughness: 0.62, metalness: 0, envMapIntensity: 0.4 }));
  const pts = [[0, -0.302], [0.017, -0.302], [0.0215, -0.296], [0.0215, -0.288]]; for (let i = 0; i < 17; i++) { const y = -0.282 + i * 0.0165; pts.push([0.0172, y], [0.0186, y + 0.004], [0.0186, y + 0.0095], [0.0172, y + 0.0135]); } pts.push([0.0165, 0.0], [0.0165, 0.012]); // rubber grip, ribbed
  const handle = new THREE.Mesh(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), 12), new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.8, metalness: 0, envMapIntensity: 0.4 }));
  const nail = new THREE.CylinderGeometry(0.0016, 0.0035, 0.024, 5).rotateX(Math.PI / 2), list = []; for (let i = 0; i < 12; i++) for (const s of [1, -1]) { const y = 0.17 + (i >> 1) * 0.038, x = (i & 1 ? 0.019 : -0.019) + (((i >> 1) & 1) ? 0.007 : -0.007); list.push(nail.clone().rotateY(s < 0 ? Math.PI : 0).translate(x, y, s > 0 ? 0.018 : -0.026)); }
  const studs = new THREE.Mesh(merged(THREE, list), new THREE.MeshStandardMaterial({ color: 0xb4b8bd, roughness: 0.35, metalness: 0.8 })); studs.visible = false; blade.add(studs);
  const bat = new THREE.Group(); bat.add(handle, blade); bat.studs = on => { studs.visible = on; blade.material.color.setHex(on ? 0xa99a82 : 0xe6cfa6); }; return bat;
}

// ---- a tin trunk (loot): body and overhanging lid with rolled edges, straps with corner caps, a hasp and side handles.
// About 1.1 x 0.82 x 1.1 m, standing on y 0; near: false is the plain far version
export function trunkGeo(THREE, near = true) {
  const B = (w, h, d, x, y, z, b) => (near ? bevelBox(THREE, w, h, d, b) : new THREE.BoxGeometry(w, h, d)).translate(x, y, z);
  const L = [B(0.94, 0.62, 0.74, 0, 0.35, 0, 0.018), B(1.0, 0.15, 0.8, 0, 0.735, 0, 0.03)];
  if (near) {
    L.push(B(0.985, 0.035, 0.785, 0, 0.06, 0, 0.008), B(0.965, 0.03, 0.765, 0, 0.36, 0, 0.008)); // bottom rail, the swage round the body
    for (const sx of [-1, 1]) {
      L.push(B(0.06, 0.8, 0.02, sx * 0.3, 0.41, 0.378, 0.005), B(0.06, 0.8, 0.02, sx * 0.3, 0.41, -0.378, 0.005), B(0.06, 0.02, 0.81, sx * 0.3, 0.812, 0, 0.005)); // straps
      for (const sz of [-1, 1]) L.push(B(0.09, 0.09, 0.09, sx * 0.468, 0.075, sz * 0.368, 0.016), B(0.085, 0.085, 0.085, sx * 0.466, 0.775, sz * 0.366, 0.018)); // corner caps
      L.push(B(0.02, 0.035, 0.05, sx * 0.485, 0.5, 0.11, 0.004), B(0.02, 0.035, 0.05, sx * 0.485, 0.5, -0.11, 0.004), B(0.022, 0.025, 0.24, sx * 0.505, 0.485, 0, 0.007)); // handle
    }
    L.push(B(0.12, 0.17, 0.022, 0, 0.66, 0.392, 0.006), B(0.07, 0.075, 0.035, 0, 0.6, 0.412, 0.01)); // hasp and lock
  }
  return merged(THREE, L);
}
// ---- a street lamp's head: a flat cast body with a cooling fin, and its lens; and a pole transformer with fins and bushings
export const lampHead = THREE => merged(THREE, [bevelBox(THREE, 0.24, 0.05, 0.52, 0.018).translate(0, 6.805, 1.45)]); // (the glowing lens)
export const lampShell = THREE => [bevelBox(THREE, 0.32, 0.09, 0.66, 0.03).translate(0, 6.88, 1.43), bevelBox(THREE, 0.18, 0.05, 0.34, 0.02).translate(0, 6.945, 1.38), bevelBox(THREE, 0.34, 0.42, 0.34, 0.04).translate(0, 0.21, 0), bevelBox(THREE, 0.44, 0.05, 0.44, 0.015).translate(0, 0.025, 0)];
export function transformerGeo(THREE) {
  const L = [bevelBox(THREE, 0.62, 0.8, 0.46, 0.05), bevelBox(THREE, 0.7, 0.07, 0.54, 0.02).translate(0, 0.42, 0)];
  for (let i = -2; i <= 2; i++) for (const s of [-1, 1]) L.push(bevelBox(THREE, 0.03, 0.62, 0.1, 0.008).translate(i * 0.115, -0.03, s * 0.27));
  for (const x of [-0.2, 0, 0.2]) L.push(new THREE.CylinderGeometry(0.02, 0.035, 0.16, 7).translate(x, 0.53, 0), new THREE.CylinderGeometry(0.045, 0.045, 0.02, 7).translate(x, 0.53, 0));
  return merged(THREE, L).translate(0, 6.2, 0.45);
}
