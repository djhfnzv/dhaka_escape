// drivers.js: the people sitting in the moving traffic. Each is one of the game's own people, seated once in the real driven
// vehicle (hands on the wheel or handlebar: seatik.js), then turned into a plain still shape in two sizes. All of them are
// one BatchedMesh: one draw call however many vehicles there are.
//
//   const d = createDrivers({ THREE, merge, scene, makeCharacter, makeDriven, seatIK, seats, types, pedal, rider })
//   d.begin();  d.put(matrix of the vehicle, type, seat (0 the driver), who, distance);  d.end()   each frame
import { lighter } from './fleet.js';
const man = o => ({ sex: 'man', ...o });
const LOOKS = [ // who drives and rides
  man({ outfit: 'T-shirt', dress: '#b8483a', second: '#2c3444', hair: 'Short', beard: 'Moustache' }),
  man({ outfit: 'Panjabi', dress: '#dfe6e4', second: '#ece7da', head: 'Tupi', headColor: '#ffffff', beard: 'Short' }),
  man({ outfit: 'T-shirt', dress: '#3b6e8f', second: '#4a4238', hair: 'Short', beard: 'Short' }),
  man({ outfit: 'Panjabi', dress: '#5a7a4e', second: '#d9d2c0', hair: 'Short', beard: 'None' }),
  { sex: 'woman', outfit: 'Salwar kameez', dress: '#a8324a', second: '#e8c9a0', scarf: '#e8c9a0', orna: 'Yes', hair: 'Bun' },
];
const SIZES = [0.022, 0.055], SWITCH = 26, MAX = 220; // m: details smaller than this are merged; the smaller shape from here on
const SKIP = /lash|lens|eye$/i;

export function createDrivers(o) {
  const { THREE } = o, V = new THREE.Vector3(), W = new THREE.Vector3(), N = new THREE.Vector3(), C = new THREE.Color(), M = new THREE.Matrix4(), X = new THREE.Matrix4(), pics = new Map();
  function picture(tex) { // a texture's pixels, small
    if (!tex?.image) return null; let p = pics.get(tex); if (p) return p;
    const s = 128, c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(tex.image, 0, 0, s, s); pics.set(tex, p = { s, d: g.getImageData(0, 0, s, s).data }); return p;
  }
  function parts(ch) { // the worn meshes, each in both sizes, their looks painted onto the corners
    const list = []; ch.root.updateMatrixWorld(true);
    ch.root.traverseVisible(m => {
      if (!m.isSkinnedMesh || Array.isArray(m.material) || SKIP.test(m.material.name)) return;
      const g = m.userData.full || m.geometry, n = g.attributes.position.count, uv = g.attributes.uv, pic = uv && picture(m.material.map), col = new Float32Array(n * 3), f = x => x - Math.floor(x);
      for (let i = 0; i < n; i++) {
        if (pic) { const k = (Math.min(pic.s - 1, Math.floor(f(uv.getY(i)) * pic.s)) * pic.s + Math.min(pic.s - 1, Math.floor(f(uv.getX(i)) * pic.s))) * 4; C.setRGB(pic.d[k] / 255, pic.d[k + 1] / 255, pic.d[k + 2] / 255, THREE.SRGBColorSpace); } else C.setRGB(1, 1, 1);
        C.multiply(m.material.color).toArray(col, i * 3);
      }
      const h = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'skinIndex', 'skinWeight']) h.setAttribute(k, g.attributes[k]); h.setAttribute('color', new THREE.BufferAttribute(col, 3)); h.setIndex(g.index);
      const sk = m.skeleton; X.multiplyMatrices(sk.bones[0].matrixWorld, sk.boneInverses[0]).multiply(m.bindMatrix); const k = Math.cbrt(Math.abs(X.determinant())) || 1;
      list.push({ m, g: SIZES.map(c => lighter(THREE, h, c / k)) });
    });
    return list;
  }
  function still(list, size) { // as they sit now, in the vehicle's own frame (the vehicle stands at the origin)
    const all = [];
    for (const { m, g: gs } of list) {
      const g = gs[size], n = g.attributes.position.count, P = g.attributes.position, Q = g.attributes.normal, I = g.attributes.skinIndex, S = g.attributes.skinWeight, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), B = m.skeleton.bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, m.skeleton.boneInverses[i]).multiply(m.bindMatrix));
      for (let i = 0; i < n; i++) {
        W.set(0, 0, 0); N.set(0, 0, 0); let sum = 0;
        for (let k = 0; k < 4; k++) { const w = S.getComponent(i, k); if (!w) continue; const b = B[I.getComponent(i, k)]; if (!b) continue; sum += w; W.addScaledVector(V.fromBufferAttribute(P, i).applyMatrix4(b), w); N.addScaledVector(V.fromBufferAttribute(Q, i).transformDirection(b), w); }
        W.divideScalar(sum || 1).toArray(pos, i * 3); N.normalize().toArray(nor, i * 3);
      }
      const h = new THREE.BufferGeometry(); h.setAttribute('position', new THREE.BufferAttribute(pos, 3)); h.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); h.setAttribute('color', g.attributes.color); h.setIndex(g.index); all.push(h);
    }
    return o.merge(all);
  }
  const made = new Map(), seatY = new Map(); // 'type:who:size' (drivers), '-:who:size' (passengers, sitting at the origin)
  const D = Object.fromEntries(o.types.map(t => [t, o.makeDriven({ id: -1, t, x: 0, z: 0, a: 0, color: 0xffffff })]));
  LOOKS.forEach((look, who) => {
    const ch = o.makeCharacter({ custom: look }); if (!ch) return; const list = parts(ch); ch.twist = 0;
    for (const t of o.types) {
      if (look.sex === 'woman' && t !== 'sedan') continue;
      const s = o.seats[t][0]; D[t].g.position.set(0, 0, 0); D[t].g.rotation.set(0, 0, 0); D[t].g.add(ch.root); ch.root.position.set(s[0], s[1], s[2]); ch.root.rotation.set(0, Math.PI / 2, 0);
      ch.play(o.pedal.has(t) ? 'Pedal' : 'Sit', 0); ch.update(0.4); D[t].g.updateMatrixWorld(true);
      o.seatIK.attach(ch, D[t], t); o.seatIK.apply(ch); D[t].g.updateMatrixWorld(true);
      SIZES.forEach((_, i) => made.set(`${t}:${who}:${i}`, still(list, i))); o.seatIK.detach(ch);
    }
    o.scene.add(ch.root); ch.root.position.set(0, 0, 0); ch.play(o.rider(ch), 0); ch.update(0.4); ch.root.updateMatrixWorld(true);
    SIZES.forEach((_, i) => made.set(`-:${who}:${i}`, still(list, i))); o.scene.remove(ch.root);
  });
  for (const t in D) o.scene.remove(D[t].g);
  let nv = 0, ni = 0; for (const g of made.values()) { nv += g.attributes.position.count; ni += g.index.count; }
  const mesh = new THREE.BatchedMesh(MAX, nv, ni, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, envMapIntensity: 0.5 }));
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.sortObjects = false; mesh.name = 'drivers';
  const id = new Map(); for (const [k, g] of made) id.set(k, mesh.addGeometry(g));
  const first = id.values().next().value; for (let i = 0; i < MAX; i++) { mesh.addInstance(first); mesh.setVisibleAt(i, false); }
  o.scene.add(mesh); let n = 0, was = 0;
  return {
    mesh, looks: LOOKS.length, tris: ni / 3,
    begin() { n = 0; },
    put(m, t, seat, who, d) {
      if (n >= MAX) return; const lod = d < SWITCH ? 0 : 1; if (LOOKS[who].sex === 'woman' && !seat && t !== 'sedan') who = 0;
      const g = id.get(`${seat ? '-' : t}:${who}:${lod}`), s = o.seats[t]?.[seat]; if (g === undefined || !s) return;
      if (seat) M.multiplyMatrices(m, X.makeTranslation(s[0], s[1], s[2])); else M.copy(m);
      mesh.setGeometryIdAt(n, g); mesh.setMatrixAt(n, M); mesh.setVisibleAt(n, true); n++;
    },
    end() { for (let i = n; i < was; i++) mesh.setVisibleAt(i, false); was = n; mesh.visible = n > 0; },
    get count() { return n; },
  };
}
