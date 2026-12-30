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
// Which buildings are drawn is worked out once per frame for all batches together: those in view, nearest first (what
// they cover is then not shaded twice), and without those hidden behind nearer ones. Every nearer solid building fills its
// slice of the horizon up to its roof; one that stays below that line all along its width cannot be seen.
//
//   rb.update(px, pz, viewR)   (every frame; refreshes every 0.35 s)   rb.setNight(k, day)   (k: 0 day .. 1 night, lit windows)
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const NEAR = 65, SHADE = 140,  CAP = { near: 1200, far: 4000 }; // (past 65 m the balcony rails and window frames are under a pixel or two)
const BINS = 720, OPEN = /^(site|mosque|tin|market|factory)/; // hiding: slices of the view all round; models you can see through or past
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
      bm.renderOrder = lvl === 'near' ? -6 : 2; // near ones first, far ones after the street
      bm.onBeforeRender = (renderer, sc, cam) => fill(bm, lvl, cam, renderer.info.render.frame);
      scene.add(bm); out.push({ bm, geo, name: mat.name });
    }
    return out;
  }
  const L = {
    near: buildLevel('near', gN.scene.children, CAP.near, shadows),
    far: buildLevel('far', names.map(n => farOf.get(n) || null), CAP.far, shadows),
  };
  // the far pack lacks a model: its detailed version stands in at a distance
  const hasFar = names.map(n => farOf.has(n));

  // ---- what this camera sees: { near: [record ..], far: [..] }, kept for the frame
  const order = [], F = new THREE.Frustum(), PM = new THREE.Matrix4(), SP = new THREE.Sphere(), eye = new THREE.Vector3(), roof = new Float32Array(BINS), skyline = new Float32Array(BINS), depth = new Float32Array(BINS), mainEye = new THREE.Vector3(), views = new Map();
  let hideOK = false; const TAU = Math.PI * 2, st = { seen: 0, hidden: 0 };
  // the slice of the horizon a building takes, seen from the eye: [first bin (not wrapped), width in bins, nearest, farthest]
  const span = [0, 0, 0, 0]; function spanOf(r, inset) {
    const mx = (r[0] + r[4]) / 2, mz = (r[1] + r[5]) / 2, mid = Math.atan2(mz - eye.z, mx - eye.x); let a = 9, b = -9, f = 0;
    for (let k = 0; k < 8; k += 2) { let x = r[k], z = r[k + 1]; if (inset) { const dx = mx - x, dz = mz - z, l = Math.hypot(dx, dz) || 1, q = Math.min(1, inset / l); x += dx * q; z += dz * q; } const X = x - eye.x, Z = z - eye.z; let t = Math.atan2(Z, X) - mid; if (t > Math.PI) t -= TAU; else if (t < -Math.PI) t += TAU; if (t < a) a = t; if (t > b) b = t; f = Math.max(f, X * X + Z * Z); }
    let n = 1e9; for (let k = 0; k < 8; k += 2) { const x0 = r[k] - eye.x, z0 = r[k + 1] - eye.z, dx = r[(k + 2) % 8] - r[k], dz = r[(k + 3) % 8] - r[k + 1], t = Math.max(0, Math.min(1, -(x0 * dx + z0 * dz) / (dx * dx + dz * dz || 1))); n = Math.min(n, (x0 + dx * t) ** 2 + (z0 + dz * t) ** 2); }
    span[0] = (mid + a) / TAU * BINS; span[1] = (b - a) / TAU * BINS; span[2] = Math.sqrt(n); span[3] = Math.sqrt(f);
  }
  function see(cam, frame) {
    let V = views.get(cam); if (V && V.at === frame) return V; if (!V) views.set(cam, V = { near: [], far: [], at: 0 }); V.at = frame; V.near.length = V.far.length = 0; const flat = !cam.isPerspectiveCamera; // (flat: the sun's)
    F.setFromProjectionMatrix(PM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); eye.setFromMatrixPosition(cam.matrixWorld);
    const hide = api.occlusion && !flat && eye.y > 0 && eye.y < 30; if (hide) { roof.fill(-9); depth.fill(0); } st.seen = st.hidden = 0;
    for (const rec of order) {
      const b = rec.b, h = rec.h; SP.center.set(b.cx, h / 2, b.cz); SP.radius = rec.r; if ((flat && rec.d > SHADE * SHADE) || !F.intersectsSphere(SP)) continue;
      if (hide) {
        spanOf(b.ring, 0); const wide = span[1] > BINS * 0.4 || span[2] < 1.5; let show = wide;
        if (!wide) { const s0 = Math.floor(span[0]), s1 = Math.floor(span[0] + span[1]), up = h + 3.5 - eye.y, top = up / span[up > 0 ? 2 : 3]; for (let i = s0; i <= s1; i++) if (roof[(i % BINS + BINS) % BINS] < top) { show = true; break; } } // (3.5 m: tanks and parapets on the roof)
        if (!show) { st.hidden++; continue; }
        if (!rec.open && h > eye.y + 1) { spanOf(b.ring, 0.9); const s0 = Math.ceil(span[0]), s1 = Math.floor(span[0] + span[1]) - 1, top = (h - 0.8 - eye.y) / span[3]; if (span[1] < BINS * 0.45) for (let i = s0; i <= s1; i++) { const k = (i % BINS + BINS) % BINS; if (roof[k] < top) { roof[k] = top; depth[k] = span[3]; } } }
      }
      V[rec.lvl].push(rec); st.seen++;
    }
    if (!flat && cam.parent) { hideOK = hide; mainEye.copy(eye); skyline.set(roof); } // (the player's camera; the water's mirror has none)
    return V;
  }
  // a BatchedMesh's own list of draws (three r170 fills it per batch, testing every instance again)
  function fill(bm, lvl, cam, frame) {
    const S = bm._multiDrawStarts, N = bm._multiDrawCounts, I = bm._indirectTexture, A = I.image.data, G = bm._geometryInfo, B = bm.geometry.index.array.BYTES_PER_ELEMENT; let n = 0;
    for (const rec of see(cam, frame)[lvl]) { const e = rec.of.get(bm); if (!e) continue; S[n] = G[e.gid].start * B; N[n] = G[e.gid].count; A[n++] = e.id; }
    bm._multiDrawCount = n; bm._visibilityChanged = false; I.needsUpdate = n > 0;
  }

  const live = new Map(); // building record -> { lvl, ids: [[batch, instanceId]] }
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
  const counts = { near: 0, far: 0 };
  function place(b, lvl) {
    const mi = b.id >>> 24, paint = (b.id >>> 18) & 63, r = b.ring, e = (b.flags >>> 1) & 3;
    const mx = (r[2 * e] + r[2 * ((e + 1) % 4)]) / 2, mz = (r[2 * e + 1] + r[2 * ((e + 1) % 4) + 1]) / 2;
    const yaw = Math.atan2(mx - b.cx, mz - b.cz); // the model's front (+z) toward the street edge
    Q.setFromAxisAngle(UP, yaw); M4.compose(P.set(b.cx, 0, b.cz), Q, S1);
    const use = lvl === 'far' && !hasFar[mi] ? 'near' : lvl, ids = [], of = new Map();
    if (counts[use] >= CAP[use]) return null;
    for (const B of L[use]) {
      const gid = B.geo.get(mi); if (gid === undefined) continue;
      const id = B.bm.addInstance(gid); B.bm.setMatrixAt(id, M4);
      if (B.name === 'Paint') B.bm.setColorAt(id, C.setHex(PAINTS[paint % PAINTS.length]));
      ids.push([B.bm, id]); of.set(B.bm, { id, gid });
    }
    counts[use]++;
    return { lvl: use, ids, of, b, h: b.h, r: Math.hypot(b.h / 2 + 4, b.maxx - b.minx, b.maxz - b.minz) * 0.75 + 4, open: OPEN.test(names[mi]) };
  }
  function remove(rec) { for (const [bm, id] of rec.ids) bm.deleteInstance(id); counts[rec.lvl]--; }

  let t = 0, stamp = 0; const seen = new Map();
  const api = {
    occlusion: true, view: st,
    update(px, pz, viewR, dt = 0.016) {
      t -= dt; if (t > 0) return; t = 0.35; stamp++;
      const R = viewR, N2 = NEAR * NEAR, R2 = R * R;
      world.buildingsInRect(px - R, pz - R, px + R, pz + R, (ring, h, flags, id, b) => {
        const d2 = (b.cx - px) ** 2 + (b.cz - pz) ** 2; if (d2 > R2) return;
        seen.set(b, stamp);
        const cur = live.get(b), want = d2 < N2 * (cur?.lvl === 'near' ? 1.12 : 1) ? 'near' : 'far'; // (no flipping back and forth on the line)
        if (cur && (cur.lvl === want || (want === 'far' && !hasFar[b.id >>> 24]))) return;
        if (cur) { remove(cur); live.delete(b); }
        const rec = place(b, want); if (rec) live.set(b, rec);
      });
      for (const [b, rec] of live) if (seen.get(b) !== stamp) { remove(rec); live.delete(b); seen.delete(b); }
      order.length = 0; for (const [b, rec] of live) { rec.d = (b.cx - px) ** 2 + (b.cz - pz) ** 2; order.push(rec); } order.sort((p, q) => p.d - q.d);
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
    // hidden(x, z, r, top): something r wide and top high stands wholly behind buildings, by what the camera saw last frame
    hidden(x, z, r, top) {
      if (!api.occlusion || !hideOK) return false; const dx = x - mainEye.x, dz = z - mainEye.z, d = Math.hypot(dx, dz); if (d < r + 6) return false;
      const a = Math.atan2(dz, dx) / TAU * BINS, w = Math.asin(Math.min(1, r / d)) / TAU * BINS + 1, e = (top - mainEye.y) / (d - r); for (let i = Math.floor(a - w); i <= a + w; i++) { const k = (i % BINS + BINS) % BINS; if (skyline[k] < e || depth[k] > d - r) return false; } return true;
    },
  };
  return api;
}
