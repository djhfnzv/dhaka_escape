// handprops.js: the small things people hold while a clip plays (the clip's note `hold`: { R: 'cup' }), made here.
// Each is a Group with its origin in the middle of the fist: +y toward the index finger (along a bottle or a handle), +z out
// of the palm (tools/pack_anims.mjs, sockets). Shapes and materials are shared; the bat is main.js's own.
import { makeKettle } from './stalls.js';
const cache = {};
export function handProp(THREE, kind) {
  const mat = (c, o) => cache['m' + c] ||= new THREE.MeshLambertMaterial({ color: c, ...o });
  const g = new THREE.Group(), add = (key, make, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(cache[key] ||= make(), m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  const cyl = (a, b, h, n = 10) => () => new THREE.CylinderGeometry(a, b, h, n), box = (x, y, z) => () => new THREE.BoxGeometry(x, y, z);
  if (kind === 'bottle') { add('bo', cyl(0.033, 0.033, 0.17, 12), mat(0x9fd3e6), 0, 0.02, 0.012); add('bn', cyl(0.013, 0.032, 0.045), mat(0x9fd3e6), 0, 0.127, 0.012); add('bc', cyl(0.016, 0.016, 0.02), mat(0x2f6fb0), 0, 0.158, 0.012); add('bl', cyl(0.034, 0.034, 0.05, 12), mat(0xf2f4f5), 0, 0.02, 0.012); }
  else if (kind === 'biscuit') add('bi', cyl(0.032, 0.032, 0.009, 14), mat(0xc98f4a), -0.052, 0.045, 0.03).rotation.x = Math.PI / 2;
  else if (kind === 'bandage') { add('ba', cyl(0.027, 0.027, 0.055, 12), mat(0xf4f1ea), -0.03, 0.012, 0.045); add('bx', cyl(0.009, 0.009, 0.057), mat(0xc9c2b4), -0.03, 0.012, 0.045); }
  else if (kind === 'cup') { add('cu', cyl(0.032, 0.025, 0.08, 12), mat(0xe9e6dc), 0, 0.015, 0.018); add('ct', cyl(0.028, 0.028, 0.002, 12), mat(0x8a4a1c), 0, 0.055, 0.018); }
  else if (kind === 'phone') { add('ph', box(0.072, 0.15, 0.009), mat(0x16181c), 0, 0.02, 0.022); }
  else if (kind === 'hammer') { add('hh', cyl(0.012, 0.014, 0.3), mat(0x8a5a30), 0, 0.09, 0.008); add('hd', box(0.032, 0.036, 0.1), mat(0x565b60), 0, 0.235, 0.012); }
  else if (kind === 'ladle') { add('la', cyl(0.006, 0.006, 0.34, 6), mat(0xb9bec2), 0, -0.14, 0.01); add('lb', () => new THREE.SphereGeometry(0.032, 10, 6, 0, 6.3, 1.57, 1.57), mat(0xb9bec2, { side: 2 }), 0, -0.3, 0.01); }
  else if (kind === 'kettle') { const k = makeKettle(THREE); k.rotation.set(-Math.PI / 2, 0, 0); k.position.set(0, 0, 0.25); const h = new THREE.Group(); h.rotation.z = Math.PI / 2; h.add(k); g.add(h); k.traverse(o => { o.castShadow = true; }); }
  return g;
}
