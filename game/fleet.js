// fleet.js: things drawn in many copies, in full only near by. createBodies: people and animals (below). createFleet: the
// parked cars and the moving traffic. A vehicle is 5000 to 8000 triangles, and there can be fifty round
// the player, so each frame only those in view and not behind a building are drawn, from FAR m on as a lighter copy and from
// FAR2 m on as a plainer one (small details merged; made here when the game loads). Those out of view still throw their shadow into it.
//
//   const fleet = createFleet({ THREE, scene, camera, hidden(x, z, r, top), shadowReach() })
//   const p = fleet.pool({ paint, trim, trimNear, glass, inside, plate, sign, shade, cap, r, h })   geometries and materials: [geometry, material]; r, h: size
//   p.set(items)    [{ x, y, z, m: Float32Array(16), c: 0xrrggbb }]        fleet.cull()   each frame, before drawing
const FAR2 = 85, CELL2 = 0.2; // further off still, a plain shape (again under two pixels)
const FAR = 32, CELL = 0.085; // m: at 32 m a detail this size is under two pixels

// the same shape with everything smaller than a cell merged: corners in one cell become one point (which follows one set of
// bones, so a moving body does not tear); corners that also share their look are one vertex
const CARRY = ['normal', 'color', 'uv', 'skinIndex', 'skinWeight'];
export function lighter(THREE, geo, cell = CELL) {
  const P = geo.attributes.position, N = geo.attributes.normal, C = geo.attributes.color, U = geo.attributes.uv, ix = geo.index, n = P.count, m = ix ? ix.count : n, cells = new Map(), id = new Int32Array(n), key = new Array(n);
  for (let i = 0; i < n; i++) {
    const k = Math.round(P.getX(i) / cell) + ',' + Math.round(P.getY(i) / cell) + ',' + Math.round(P.getZ(i) / cell); let c = cells.get(k); if (!c) cells.set(k, c = { i: cells.size, first: i, x: 0, y: 0, z: 0, n: 0 });
    c.x += P.getX(i); c.y += P.getY(i); c.z += P.getZ(i); c.n++; id[i] = c.i;
    key[i] = c.i + (N ? '|' + Math.round(N.getX(i) * 4) + ',' + Math.round(N.getY(i) * 4) + ',' + Math.round(N.getZ(i) * 4) : '') + (C ? '|' + Math.round(C.getX(i) * 24) + ',' + Math.round(C.getY(i) * 24) + ',' + Math.round(C.getZ(i) * 24) : '') + (U ? '|' + Math.round(U.getX(i) * 40) + ',' + Math.round(U.getY(i) * 40) : '');
  }
  const at = [...cells.values()], seen = new Set(), verts = new Map(), from = [], index = [], v = i => { let k = verts.get(key[i]); if (k === undefined) { verts.set(key[i], k = from.length); from.push(i); } return k; };
  for (let t = 0; t < m; t += 3) {
    const i = ix ? ix.getX(t) : t, j = ix ? ix.getX(t + 1) : t + 1, l = ix ? ix.getX(t + 2) : t + 2, a = id[i], b = id[j], c = id[l]; if (a === b || b === c || a === c) continue;
    const k = a < b && a < c ? a + ',' + b + ',' + c : b < c ? b + ',' + c + ',' + a : c + ',' + a + ',' + b; if (seen.has(k)) continue; seen.add(k); // (two thin sides that fell together: one is enough)
    index.push(v(i), v(j), v(l));
  }
  const o = new THREE.BufferGeometry(), pos = new Float32Array(from.length * 3); from.forEach((i, k) => { const q = at[id[i]]; pos[k * 3] = q.x / q.n; pos[k * 3 + 1] = q.y / q.n; pos[k * 3 + 2] = q.z / q.n; }); o.setAttribute('position', new THREE.BufferAttribute(pos, 3)); o.setIndex(index);
  for (const nm of CARRY) { const A = geo.attributes[nm]; if (!A) continue; const S = A.itemSize, skin = nm.startsWith('skin'), D = new (nm === 'skinIndex' ? Uint16Array : Float32Array)(from.length * S); from.forEach((i, k) => { const q = skin ? at[id[i]].first : i; for (let c = 0; c < S; c++) D[k * S + c] = A.getComponent(q, c); }); o.setAttribute(nm, new THREE.BufferAttribute(D, S)); }
  return o;
}

// ---- people and animals (12000 to 16000 triangles each): lighter copies of their skinned parts, one part made per frame
// after they first appear. level(root, d): show the copy for d metres (0 the full model)
const STEPS = [[20, 0.028], [48, 0.042]]; // from this many metres, details under this many metres merged: about a pixel
export function createBodies({ THREE }) {
  const copies = new WeakMap(), queue = [], X = new THREE.Matrix4();
  function add(root) { root.traverse(o => { if (!o.isSkinnedMesh || o.userData.full || o.userData.fullGeometry) return; /* (fullGeometry: characters.js swaps that one itself) */ const g = o.geometry; if (g.groups.length || Object.keys(g.morphAttributes).length || !g.attributes.position || g.attributes.position.count < 300) return; o.userData.full = g; if (!copies.has(g)) { copies.set(g, []); queue.push(o); } }); }
  function make() {
    const o = queue.shift(); if (!o) return; const sk = o.skeleton, g = o.userData.full; X.multiplyMatrices(sk.bones[0].matrixWorld, sk.boneInverses[0]).multiply(o.bindMatrix); const k = Math.cbrt(Math.abs(X.determinant())); // metres in the world per unit of the model
    if (!(k > 1e-6)) return; for (const [, cell] of STEPS) { const l = lighter(THREE, g, cell / k); l.boundingSphere = g.boundingSphere; l.boundingBox = g.boundingBox; copies.get(g).push(l); }
  }
  function level(root, d, was = 0) { // was: the level shown now (a little slack, so it does not flicker on the line)
    let n = 0; for (let i = 0; i < STEPS.length; i++) if (d > STEPS[i][0] * (was > i ? 0.92 : 1)) n = i + 1;
    if (n !== was) root.traverse(o => { const g = o.userData.full; if (g) o.geometry = (n && copies.get(g)[n - 1]) || g; }); return n;
  }
  return { add, make, level, get waiting() { return queue.length; }, copies };
}

export function createFleet({ THREE, scene, camera, hidden, shadowReach }) {
  const pools = [], light = new Map(), F = new THREE.Frustum(), M = new THREE.Matrix4(), last = new THREE.Matrix4(), S = new THREE.Sphere(), K = new THREE.Color(); let settle = 0;
  const lite = (g, cell = CELL) => { let l = light.get(g); if (!l) light.set(g, l = {}); return l[cell] ||= lighter(THREE, g, cell); };
  const inst = (cap, k) => new THREE.InstancedBufferAttribute(new Float32Array(cap * k), k);
  function pool({ paint, trim, trimNear, glass, inside, plate, sign, shade, cap, r, h }) { // near by only: trimNear in place of trim, glass one can see through, inside
    // three orders of the same vehicles, each shared by several meshes. A: near in view, far, very far, shadow only, the rest.
    // B: far in view, shadow only, near, very far, the rest. D: very far first
    const A = inst(cap, 16), B = inst(cap, 16), D = inst(cap, 16), CA = inst(cap, 3), CB = inst(cap, 3), CD = inst(cap, 3), p = { items: [], stale: true, near: 0, far: 0, wee: 0, sh: 0, all: 0, meshes: [] };
    const add = (part, attr, colour, main, shadow) => {
      if (!part) return; const im = new THREE.InstancedMesh(part[0], part[1], 1); im.instanceMatrix = attr; if (colour) im.instanceColor = colour; im.count = 0; im.frustumCulled = false; im.castShadow = !!shadow; im.receiveShadow = part !== shade;
      im.onBeforeRender = (a, b, cam) => { im.count = cam === camera ? main() : p.all; }; im.onBeforeShadow = () => { im.count = shadow(); }; im.onAfterRender = im.onAfterShadow = () => { im.count = p.all; };
      scene.add(im); p.meshes.push(im); return im;
    };
    const near = () => p.near, far = () => p.far, both = () => p.near + p.far + p.wee, wee = () => p.wee, cast = () => p.far + p.sh;
    for (const [part, colour] of [[paint, true], [trim, false]]) { add(part === trim && trimNear || part, A, colour && CA, near, near).userData.noMirror = true; add([lite(part[0]), part[1]], B, colour && CB, far, cast); add([lite(part[0], CELL2), part[1]], D, colour && CD, wee, wee).userData.noMirror = true; } // (each throws its own shadow: the lighter one on the full one shows as ridges)
    add(plate, A, null, near, null); if (plate) p.meshes.at(-1).userData.noMirror = true; add(sign, A, null, both, null); add(shade, A, null, both, null);
    if (inside) add(inside, A, null, near, null).userData.noMirror = true;
    if (glass) { const g = add(glass, A, null, near, null); g.userData.noMirror = true; g.renderOrder = 2; g.receiveShadow = false; }
    p.set = items => { p.items = items.length > cap ? items.slice(0, cap) : items; p.stale = true; };
    p.cull = (ex, ez, reach) => {
      const N = [], Q = [], Z = [], Sh = [], R = [];
      for (const v of p.items) { const d2 = (v.x - ex) ** 2 + (v.z - ez) ** 2; S.center.set(v.x, v.y + h / 2, v.z); S.radius = r; (F.intersectsSphere(S) && !hidden(v.x, v.z, r, v.y + h) ? d2 < FAR * FAR ? N : d2 < FAR2 * FAR2 ? Q : Z : d2 < reach * reach ? Sh : R).push(v); }
      p.near = N.length; p.far = Q.length; p.wee = Z.length; p.sh = Sh.length; p.all = p.items.length; p.stale = false;
      for (const [m, c, L] of [[A, CA, [N, Q, Z, Sh, R]], [B, CB, [Q, Sh, N, Z, R]], [D, CD, [Z, N, Q, Sh, R]]]) { let i = 0; for (const l of L) for (const v of l) { m.array.set(v.m, i * 16); K.setHex(v.c).toArray(c.array, i++ * 3); } for (const [a, k] of [[m, 16], [c, 3]]) { a.clearUpdateRanges(); if (i) { a.addUpdateRange(0, i * k); a.needsUpdate = true; } } }
      for (const im of p.meshes) { im.count = p.all; im.visible = p.all > 0; }
    };
    pools.push(p); return p;
  }
  function cull() {
    camera.updateMatrixWorld(); M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (!M.equals(last)) { last.copy(M); settle = 3; } // (what hides what is known a frame late)
    const all = settle > 0; if (all) settle--; F.setFromProjectionMatrix(M); const e = camera.matrixWorld.elements, reach = shadowReach(); for (const p of pools) if (all || p.stale) p.cull(e[12], e[14], reach);
  }
  return { pool, cull, pools };
}
