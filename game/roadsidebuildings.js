// The owner's building models along the roads (assets/buildings/buildings.glb and buildings_far.glb, packed by
// tools/pack_buildings.py; placed by tools/roadside_buildings.mjs into world/rb tiles). worldstream.js streams the
// tiles for collision and building queries with meshes: false; this module draws them.
//
// Each material is one BatchedMesh per level of detail, holding every model's part in that material, so the whole
// city is about a dozen draw calls: the detailed models within NEAR m, the far versions out to the view distance.
// A building record (worldstream) carries the model in its id (model << 24 | paint << 18 | serial) and its front edge
// in flags bits 1-2 (corner e to e + 1 faces the street).
//
//   const rb = await createRoadsideBuildings({ THREE, scene, world });
//   rb.update(px, pz, viewR)   (every frame; refreshes every 0.35 s)   rb.setNight(k, day)   (k: 0 day .. 1 night, lit windows)
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const NEAR = 140, CAP = { near: 2600, far: 9000 };
// wall paint (the "Paint" material): Dhaka's pastels, plus a few plain whites and greys
const PAINTS = [0xe9d8a6, 0xa8d5c8, 0xf2c9a0, 0xc9d9a7, 0xf0b8a8, 0xbfd3e6, 0xf3e3c3, 0xd8c3e0, 0xeeeeea, 0xd7d2c6, 0xf6d47a, 0x9fc9c1];

export async function createRoadsideBuildings({ THREE, scene, world, url = 'assets/buildings/', shadows = true, bump = null, pbr = null }) {
  const gl = new GLTFLoader();
  const [gN, gF] = await Promise.all([gl.loadAsync(url + 'buildings.glb'), gl.loadAsync(url + 'buildings_far.glb')]);
  const names = gN.scene.children.map(c => c.name); // the order is the model index (as roadside_buildings.mjs numbers them)
  const farOf = new Map(gF.scene.children.map(c => [c.name, c]));
  const mats = new Map(); // 'level/material name' -> one shared material (each pack keeps one copy of each texture; the far
  // models use their own, smaller texture layout, so the two levels never share a material)
  const facade = [];
  const matFor = (m, lvl) => {
    const key = lvl + '/' + m.name;
    if (mats.has(key)) return mats.get(key);
    if (m.name === 'Paint') m.color.setHex(0xffffff); // the instance colour paints it
    m.vertexColors = true;
    if (m.name === 'Facade') { m.emissive.setHex(0x000000); facade.push(m); }
    if (pbr && lvl === 'near') { pbr.auto(m); if (m.name === 'Facade') { m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.10, 0.75, smoothstep(0.03, 0.30, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b))));'); }; m.customProgramCacheKey = () => 'facadeGloss'; } } // dark panes are glass
    if (bump && lvl === 'near') bump(m); // brick courses, plaster, slats (normals.js); too fine to see on the far models
    mats.set(key, m); return m;
  };
  // one geometry form for every part (a batch needs the same attributes in the same layout): indexed, float position,
  // normal, uv and colour (the models' vertex colours shade the textures; the materials use them)
  const SIZE = { position: 3, normal: 3, uv: 2, color: 3 };
  const norm = g => {
    g = g.clone(); const n = g.attributes.position.count;
    for (const k of Object.keys(g.attributes)) if (!(k in SIZE)) g.deleteAttribute(k);
    for (const [k, sz] of Object.entries(SIZE)) {
      const a = g.attributes[k], out = new Float32Array(n * sz);
      if (a) for (let i = 0; i < n; i++) { out[i * sz] = a.getX(i); if (sz > 1) out[i * sz + 1] = a.getY(i); if (sz > 2) out[i * sz + 2] = a.getZ(i); }
      else if (k === 'color') out.fill(1);
      g.setAttribute(k, new THREE.Float32BufferAttribute(out, sz));
    }
    if (!g.index) { const n = g.attributes.position.count, idx = new (n > 65535 ? Uint32Array : Uint16Array)(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new THREE.BufferAttribute(idx, 1)); }
    return g;
  };
  // per level: material name -> { parts: [[model, geometry]] }, then a BatchedMesh per material
  function buildLevel(lvl, roots, cap, cast) {
    const byMat = new Map();
    roots.forEach((root, mi) => {
      if (!root) return;
      root.updateMatrixWorld(true);
      root.traverse(o => {
        if (!o.isMesh) return;
        const g = norm(o.geometry); g.applyMatrix4(o.matrixWorld);
        const mat = matFor(o.material, lvl); let e = byMat.get(mat.name); if (!e) byMat.set(mat.name, e = { mat, parts: [] });
        e.parts.push([mi, g]);
      });
    });
    const out = [];
    for (const { mat, parts } of byMat.values()) {
      const V = parts.reduce((s, [, g]) => s + g.attributes.position.count, 0), I = parts.reduce((s, [, g]) => s + g.index.count, 0);
      const bm = new THREE.BatchedMesh(cap, V, I, mat);
      bm.sortObjects = false; bm.perObjectFrustumCulled = true; bm.castShadow = cast; bm.receiveShadow = true; bm.frustumCulled = false;
      bm.name = 'roadside ' + mat.name;
      const geo = new Map(); // model -> geometry id
      for (const [mi, g] of parts) geo.set(mi, bm.addGeometry(g));
      scene.add(bm); out.push({ bm, geo, name: mat.name });
    }
    return out;
  }
  const L = {
    near: buildLevel('near', gN.scene.children, CAP.near, shadows),
    far: buildLevel('far', names.map(n => farOf.get(n) || null), CAP.far, false),
  };
  // the far pack lacks a model: its detailed version stands in at a distance
  const hasFar = names.map(n => farOf.has(n));

  const live = new Map(); // building record -> { lvl, ids: [[batch, instanceId]] }
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
  const counts = { near: 0, far: 0 };
  function place(b, lvl) {
    const mi = b.id >>> 24, paint = (b.id >>> 18) & 63, r = b.ring, e = (b.flags >>> 1) & 3;
    const mx = (r[2 * e] + r[2 * ((e + 1) % 4)]) / 2, mz = (r[2 * e + 1] + r[2 * ((e + 1) % 4) + 1]) / 2;
    const yaw = Math.atan2(mx - b.cx, mz - b.cz); // the model's front (+z) toward the street edge
    Q.setFromAxisAngle(UP, yaw); M4.compose(P.set(b.cx, 0, b.cz), Q, S1);
    const use = lvl === 'far' && !hasFar[mi] ? 'near' : lvl, ids = [];
    if (counts[use] >= CAP[use]) return null;
    for (const B of L[use]) {
      const gid = B.geo.get(mi); if (gid === undefined) continue;
      const id = B.bm.addInstance(gid); B.bm.setMatrixAt(id, M4);
      if (B.name === 'Paint') B.bm.setColorAt(id, C.setHex(PAINTS[paint % PAINTS.length]));
      ids.push([B.bm, id]);
    }
    counts[use]++;
    return { lvl: use, ids };
  }
  function remove(rec) { for (const [bm, id] of rec.ids) bm.deleteInstance(id); counts[rec.lvl]--; }

  let t = 0, stamp = 0; const seen = new Map();
  return {
    update(px, pz, viewR, dt = 0.016) {
      t -= dt; if (t > 0) return; t = 0.35; stamp++;
      const R = viewR, N2 = NEAR * NEAR, R2 = R * R;
      world.buildingsInRect(px - R, pz - R, px + R, pz + R, (ring, h, flags, id, b) => {
        const d2 = (b.cx - px) ** 2 + (b.cz - pz) ** 2; if (d2 > R2) return;
        seen.set(b, stamp);
        const want = d2 < N2 ? 'near' : 'far', cur = live.get(b);
        if (cur && (cur.lvl === want || (want === 'far' && !hasFar[b.id >>> 24]))) return;
        if (cur) { remove(cur); live.delete(b); }
        const rec = place(b, want); if (rec) live.set(b, rec);
      });
      for (const [b, rec] of live) if (seen.get(b) !== stamp) { remove(rec); live.delete(b); seen.delete(b); }
    },
    // k: 0 day .. 1 night (lit windows, shops, signs); day: 0..1, how much of the sky's reflected light the walls take
    // (as main.js does for its own walls: the day sky's environment map must not light them at night)
    setNight(k, day = 1 - k) {
      for (const m of facade) m.emissive.setScalar(Math.max(0, Math.min(1, k)));
      // the walls darken with the light (the pale plaster read as lit at night under the moonlight fill); the lit
      // windows, shops and signs (emissive) keep their full brightness
      const dim = 0.42 + 0.58 * Math.max(0, Math.min(1, day));
      for (const m of mats.values()) { m.envMapIntensity = 0.08 + 0.62 * day; m.color.setScalar(dim); }
    },
    stats: () => ({ near: counts.near, far: counts.far, batches: L.near.length + L.far.length }),
    models: names,
  };
}
