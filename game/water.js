// water.js: the water shader. Lakes, rivers and ponds (with a muddy edge and lapping foam along the banks), the flood in
// the streets, and the monuments' fountains and pools all use it.
// Waves come from one small tiling slope map made here at load (its mipmaps calm the far water), read three times and
// drifting in different directions; wind and rain (rigged.js windPower) make them steeper. The surface mirrors the same
// sky the dome shows (main.js SKY_GLSL: the HDRIs, sunset, stars), more at a flat angle, and shows its own murky colour
// looking down. Over that sky the lakes, rivers and the flood mirror the city itself (planar reflection): mirror() draws the
// objects of layer MIRROR from under the surface into a small picture before the main view, the waves bend it.
//
//   const water = createWater({ THREE, skyU, skyGLSL, time, wind });   time, wind: shared { value } uniforms
//   water.material('lake' | 'flood' | 'pool')
//   water.shores(polys)      [[x, z, x, z, ..], ..] -> meshes along the banks (not where two water outlines meet)
//   water.update({ day, rain, flood })   each frame (flood: the banks are under water, their foam is not drawn)
//   water.mirror({ renderer, scene, camera, y, kind, near, scale, every })   each frame before drawing: the mirror picture of
//        the surface at height y ('lake' | 'flood'); near: false when none of it is in view; scale: size against the screen;
//        every: draw it only each n-th frame (it is looked up where it was drawn from, so it stays put in between)
export const MIRROR = 1; // the layer of what is mirrored
const KINDS = {
  lake: { body: [0.030, 0.085, 0.080], scale: 0.75, steep: 0.8, alpha: 1 },
  flood: { body: [0.125, 0.105, 0.062], scale: 0.55, steep: 0.55, alpha: 0.8 },
  pool: { body: [0.035, 0.150, 0.165], scale: 0.3, steep: 0.6, alpha: 0.82 },
};

function slopeMap(THREE, S = 256) { // rg: slope along x and z, b: height; tiles because every wave fits the square a whole number of times
  let sd = 9973; const rnd = () => (sd = (sd * 48271) % 2147483647) / 2147483647;
  const W = []; while (W.length < 34) { const k = 2 + 13 * rnd() ** 1.4, a = (rnd() - 0.5) * 2.4 + (rnd() < 0.2 ? Math.PI / 2 : 0), i = Math.round(k * Math.cos(a)), j = Math.round(k * Math.sin(a)); if (i || j) W.push([i, j, 1 / Math.hypot(i, j) ** 1.15, rnd() * 6.283]); }
  const n = S * S, sx = new Float32Array(n), sz = new Float32Array(n), h = new Float32Array(n), T = 6.28318530718 / S;
  for (const [i, j, A, p] of W) for (let y = 0, o = 0; y < S; y++) for (let x = 0; x < S; x++, o++) { const f = (i * x + j * y) * T + p, c = Math.cos(f) * A; h[o] += Math.sin(f) * A; sx[o] += c * i; sz[o] += c * j; }
  const rms = a => Math.sqrt(a.reduce((q, v) => q + v * v, 0) / n), rs = Math.max(rms(sx), rms(sz)) * 3, rh = rms(h) * 3, d = new Uint8Array(n * 4), b = (v, r) => Math.max(0, Math.min(255, Math.round((v / r * 0.5 + 0.5) * 255)));
  for (let o = 0; o < n; o++) { d[o * 4] = b(sx[o], rs); d[o * 4 + 1] = b(sz[o], rs); d[o * 4 + 2] = b(h[o], rh); d[o * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

const VERT = `
#ifdef SHORE
  attribute float aEdge; varying float vEdge;
#endif
varying vec3 vW;
#include <fog_pars_vertex>
void main() {
  #ifdef SHORE
    vEdge = aEdge;
  #endif
  vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
  vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = sky => `
uniform sampler2D waves; uniform float time, wind, rain, light, scale, steep, alpha; uniform vec3 body; uniform sampler2D mirT; uniform mat4 mirM; uniform float mirOn;
#ifdef SHORE
  varying float vEdge;
#endif
varying vec3 vW;
#include <fog_pars_fragment>
${sky}
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 rings(vec2 p, float t) { // rain: each cell drops one ring at a time, spreading and fading
  vec2 s = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (1.3 + 0.8 * float(k)) + 17.0 * float(k), c = floor(q); float h = hash(c), a = t * 1.3 + h * 7.0, f = fract(a);
    vec2 o = q - c - 0.5 - 0.22 * (vec2(hash(c + floor(a)), hash(c + floor(a) + 9.0)) - 0.5); float r = length(o), w = r - f * 0.42;
    s += o / max(r, 0.02) * sin(w * 48.0) * exp(-w * w * 420.0) * (1.0 - f);
  }
  return s;
}
void main() {
  vec3 V = cameraPosition - vW; float dist = length(V); V /= dist;
  vec2 p = vW.xz / scale;
  vec3 a = texture2D(waves, p / 23.0 + time * vec2(0.014, 0.008)).xyz * 2.0 - 1.0;
  vec3 b = texture2D(waves, vec2(-p.y, p.x) / 9.0 + time * vec2(-0.026, 0.019)).xyz * 2.0 - 1.0;
  vec3 c = texture2D(waves, p / 3.1 + time * vec2(0.045, -0.052)).xyz * 2.0 - 1.0;
  float calm = 0.65 + 0.5 * (texture2D(waves, vW.xz / 340.0 + time * 0.0012).b); // darker lanes where the wind touches down
  vec2 g = (a.xy * 0.12 + vec2(b.y, -b.x) * 0.10 + c.xy * 0.07) * steep * calm * (0.55 + 0.45 * wind);
  if (rain > 0.03 && dist < 45.0) g += rings(vW.xz, time) * 0.35 * rain * (1.0 - dist / 45.0);
  vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
  float nv = max(dot(N, V), 0.03), F = 0.02 + 0.86 * pow(1.0 - nv, 4.6);
  vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.015; R = normalize(R);
  vec3 mirror = min(skyColor(R, true), vec3(1.6));
  if (mirOn > 0.0) { // the city: look along the bent ray to a point some way off and find it in the mirror picture
    vec3 R0 = reflect(-V, vec3(0.0, 1.0, 0.0)); vec4 got = vec4(0.0);
    for (int k = 0; k < 3; k++) { vec4 q = mirM * vec4(vW + normalize(mix(R0, R, 0.25 + 0.3 * float(k))) * 45.0, 1.0); got += texture2D(mirT, clamp(q.xy / q.w, 0.002, 0.998)); }
    mirror = mix(mirror, min(got.rgb / max(got.a, 0.001), vec3(1.6)) * 0.9, got.a / 3.0 * mirOn);
  }
  float crest = a.b * 0.5 + b.b * 0.35 + c.b * 0.15;
  vec3 deep = body * light * (1.0 + 0.45 * crest) * (0.75 + 0.5 * V.y);
  deep += body * vec3(0.9, 1.2, 0.8) * light * max(0.0, crest) * pow(max(0.0, dot(-V.xz, normalize(sunDir.xz + 1e-4))), 2.0) * 0.8; // light through the crests towards the sun
  vec3 col = mix(deep, mirror, F); float al = mix(alpha, 1.0, F);
  float s = max(dot(R, sunDir), 0.0);
  col += (sunCol * (pow(s, 700.0) * 5.0 + pow(s, 90.0) * 0.22) + vec3(1.0, 0.42, 0.14) * pow(s, 120.0) * 0.8 * mixW.y * mixW.w * step(0.0, sunDir.y)) * smoothstep(0.0, 0.06, sunDir.y); // glitter
  #ifdef SHORE
    float n = texture2D(waves, vW.xz / 7.0).b, lap = vEdge + 0.10 * sin(time * 0.9 + vW.x * 0.35 + vW.z * 0.27) + 0.16 * (n - 0.5);
    float foam = smoothstep(0.80, 0.86, lap) * (1.0 - smoothstep(0.88, 0.97, lap)) * smoothstep(0.46, 0.66, texture2D(waves, vW.xz / 1.9 + time * 0.02).b + 0.05 * wind);
    col = mix(mix(col, vec3(0.17, 0.135, 0.085) * light, 0.65 * (1.0 - F)), vec3(0.62, 0.64, 0.60) * light, foam * 0.45);
    al = max(vEdge * vEdge * 0.85, foam * 0.45);
  #endif
  gl_FragColor = vec4(col, al);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export function createWater({ THREE, skyU, skyGLSL, time, wind }) {
  const U = { waves: { value: slopeMap(THREE) }, time, wind, rain: { value: 0 }, light: { value: 1 }, mirT: { value: null }, mirM: { value: new THREE.Matrix4() } }, on = { lake: { value: 0 }, flood: { value: 0 }, pool: { value: 0 } }, cache = new Map();
  function material(kind, shore = false) {
    const key = kind + shore; if (cache.has(key)) return cache.get(key);
    const K = KINDS[kind], see = shore || K.alpha < 1;
    const m = new THREE.ShaderMaterial({
      name: 'water-' + key, vertexShader: VERT, fragmentShader: FRAG(skyGLSL), fog: true, transparent: see, depthWrite: !see, defines: shore ? { SHORE: 1 } : {},
      uniforms: { ...skyU, ...U, mirOn: on[kind], scale: { value: K.scale }, steep: { value: K.steep }, alpha: { value: K.alpha }, body: { value: new THREE.Vector3(...K.body) }, fogColor: { value: new THREE.Color() }, fogNear: { value: 1 }, fogFar: { value: 1000 } },
    });
    if (kind === 'lake') { m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = shore ? -2.5 : -2; } // over the ground and lawns, under the roads
    cache.set(key, m); return m;
  }
  function shores(polys, { width = 1.7, y = 0.013, tile = 600 } = {}) {
    // edges shared by two outlines (a river mapped in pieces), or running inside another one, are open water, not banks
    const C = 60, grid = new Map(), box = polys.map(f => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < f.length; i += 2) { a = Math.min(a, f[i]); b = Math.max(b, f[i]); c = Math.min(c, f[i + 1]); d = Math.max(d, f[i + 1]); } return [a, b, c, d]; });
    box.forEach(([a, b, c, d], i) => { for (let x = Math.floor(a / C); x <= Math.floor(b / C); x++) for (let z = Math.floor(c / C); z <= Math.floor(d / C); z++) { const k = x + ',' + z; let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(i); } });
    const inside = (f, x, z) => { let s = false; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) if ((f[i + 1] > z) !== (f[j + 1] > z) && x < (f[j] - f[i]) * (z - f[i + 1]) / (f[j + 1] - f[i + 1]) + f[i]) s = !s; return s; };
    const other = (x, z, me) => { for (const i of grid.get(Math.floor(x / C) + ',' + Math.floor(z / C)) || []) if (i !== me && inside(polys[i], x, z)) return true; return false; };
    const tiles = new Map();
    polys.forEach((f, me) => {
      let P = []; for (let i = 0; i < f.length; i += 2) { const q = P[P.length - 1]; if (!q || Math.hypot(q[0] - f[i], q[1] - f[i + 1]) > 0.05) P.push([f[i], f[i + 1]]); }
      if (P.length > 2 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 0.05) P.pop();
      const n = P.length; if (n < 3) return;
      let A = 0; for (let i = 0; i < n; i++) { const p = P[i], q = P[(i + 1) % n]; A += p[0] * q[1] - q[0] * p[1]; }
      const sg = A > 0 ? 1 : -1, w = Math.min(width, Math.abs(A) / 2 / Math.max(1, (box[me][1] - box[me][0]) + (box[me][3] - box[me][2])) * 0.8); // narrower in a ditch
      const E = P.map((p, i) => { const q = P[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [-(q[1] - p[1]) / l * sg, (q[0] - p[0]) / l * sg]; }); // each edge's normal, into the water
      const I = P.map((p, i) => { const a = E[(i + n - 1) % n], b = E[i], x = a[0] + b[0], z = a[1] + b[1], k = w / Math.max(0.45, (1 + a[0] * b[0] + a[1] * b[1]) / 1); return [p[0] + x * k, p[1] + z * k]; });
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, a = P[i], b = P[j], mx = (a[0] + b[0]) / 2 - E[i][0] * 0.6, mz = (a[1] + b[1]) / 2 - E[i][1] * 0.6; if (other(mx, mz, me)) continue;
        const k = Math.floor(a[0] / tile) + ',' + Math.floor(a[1] / tile); let t = tiles.get(k); if (!t) tiles.set(k, t = { p: [], e: [], i: [] });
        const o = t.e.length; t.p.push(a[0], y, a[1], b[0], y, b[1], I[i][0], y, I[i][1], I[j][0], y, I[j][1]); t.e.push(1, 1, 0, 0);
        if (sg > 0) t.i.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); else t.i.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
      }
    });
    const mat = material('lake', true); mat.side = THREE.DoubleSide;
    return [...tiles.values()].map(t => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(t.p, 3)); g.setAttribute('aEdge', new THREE.Float32BufferAttribute(t.e, 1)); g.setIndex(t.i); g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.name = 'shore'; return m; });
  }
  // ---- the mirror picture
  const cam = new THREE.PerspectiveCamera(), rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }), size = new THREE.Vector2(), eye = new THREE.Vector3(), to = new THREE.Vector3(), rot = new THREE.Matrix4(), plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4(), clear = new THREE.Color();
  cam.matrixAutoUpdate = true; cam.layers.set(MIRROR); U.mirT.value = rt.texture; let tick = 0, last = '';
  function mirror({ renderer, scene, camera, y = 0, kind = 'lake', near = true, scale = 0.5, every = 1, cols = null }) {
    camera.updateMatrixWorld(); eye.setFromMatrixPosition(camera.matrixWorld);
    const go = near && scale > 0 && eye.y > y + 0.05; for (const k in on) on[k].value = go && k === kind ? 1 : 0;
    if (!go) { last = ''; return false; }
    if (last === kind && ++tick % every) return false; last = kind;
    renderer.getDrawingBufferSize(size); const w = Math.max(64, Math.round(size.x * scale)), h = Math.max(64, Math.round(size.y * scale)); if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
    // the camera turned over in the surface (as three's Reflector does: no flipped triangles, the look-up matrix does the mirroring)
    rot.extractRotation(camera.matrixWorld); to.set(0, 0, -1).applyMatrix4(rot); cam.up.set(0, 1, 0).applyMatrix4(rot); cam.up.y *= -1;
    cam.position.set(eye.x, 2 * y - eye.y, eye.z); cam.lookAt(cam.position.x + to.x, cam.position.y - to.y, cam.position.z + to.z); cam.near = camera.near; cam.far = camera.far; cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    // only the columns that show water (cols: [from, to] across the screen; the mirror picture runs the other way round):
    // the view is narrowed to them, so what lies outside is not drawn, and it fills just that part of the picture
    const c0 = cols ? 1 - cols[1] : 0, part = cols ? Math.max(0.06, cols[1] - cols[0]) : 1, mid = (c0 + part / 2) * 2 - 1, E = cam.projectionMatrix.elements; for (let k = 0; k < 16; k += 4) E[k] = (E[k] - mid * E[k + 3]) / part;
    U.mirM.value.set(0.5 * part, 0, 0, 0.5 * part, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    // near plane laid into the surface, so hulls and piles under it are cut off (Lengyel's oblique clipping)
    plane.set(to.set(0, 1, 0), -y + 0.02).applyMatrix4(cam.matrixWorldInverse); clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant); const P = cam.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + P[8]) / P[0], (Math.sign(clip.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]); clip.multiplyScalar(2 / clip.dot(q)); P[2] = clip.x; P[6] = clip.y; P[10] = clip.z + 1; P[14] = clip.w;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    const old = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(), sh = renderer.shadowMap.autoUpdate, au = scene.matrixWorldAutoUpdate; renderer.getClearColor(clear);
    renderer.shadowMap.autoUpdate = false; scene.matrixWorldAutoUpdate = false; renderer.setClearColor(0, 0); rt.viewport.set(0, 0, rt.width, rt.height); renderer.setRenderTarget(rt); renderer.clear(); if (part < 1) { rt.viewport.z = Math.round(rt.width * part); renderer.setRenderTarget(rt); } const ac = renderer.autoClear; renderer.autoClear = false; renderer.render(scene, cam); renderer.autoClear = ac;
    renderer.setRenderTarget(old); renderer.setClearColor(clear, alpha); renderer.shadowMap.autoUpdate = sh; scene.matrixWorldAutoUpdate = au; return true;
  }
  // for other shaders on the same level (the puddles in roads.js): the mirror picture, its look-up and whether it is drawn
  const mirrorUniforms = { mirT: U.mirT, mirM: U.mirM, mirOn: on.lake };
  return { material: k => material(k), shores, mirror, mirrorUniforms, update({ day, rain, flood = false }) { material('lake', true).visible = !flood; U.rain.value = rain; U.light.value = 0.09 + 0.91 * day; } };
}
