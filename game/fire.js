// fire.js: every fire in the game, in one instanced draw: flames, glowing coals, embers and smoke. The graphics card moves
// all of it from the clock; the processor only hands over a list of the fires near by a few times a second.
//   flames   a few upright sheets turned to the camera, one behind the other, each cut out of scrolling noise: white-yellow
//            at the base, orange, dark red ragged tips that tear off. One sheet from 20 m on.
//   coals    a disc of glowing lumps under them; embers: sparks that rise, swirl and die; smoke: thin, dark, drifting off
// Each fire has its own seed: its flicker is the same sum of waves here (light(), for the lamps) and in the shader, so the
// light on the walls beats with the flame. Wind bends flames and smoke, rain beats them down (not under a roof), flood
// water puts them out. Blending is premultiplied: flames add light, smoke takes it, in the same draw.
//
//   const fires = createFires({ THREE, scene, time, wind });
//   const f = fires.add({ x, y, z, h, w, coal, roof, smoke, embers });   y: the coals' surface; h: flame height, w: its width
//   fires.light(f)         how bright it burns just now, about 0..1.15        fires.remove(f)
//   fires.update({ camera, dt, rain, flood, day })   each frame               fires.near(p, r)   lit fires, nearest first
//   barrelGeo, campGeo     the drum and the ring of stones with burning wood
import { merged } from './hardsurface.js';
const FLAME = 0, COAL = 1, EMBER = 2, SMOKE = 3, CAP = 900, NEAR = 20, FAR = 170;
const flick = (s, t) => 0.84 + 0.16 * (0.45 * Math.sin(t * 7.3 + s) + 0.30 * Math.sin(t * 12.7 + s * 2.1) + 0.25 * Math.sin(t * 19.9 + s * 3.7)) + 0.10 * Math.sin(t * 1.3 + s * 5.3);

function noiseTex(THREE, S = 128) { // four different tiling cloud patterns in r, g, b, a
  let sd = 77; const rnd = () => (sd = (sd * 48271) % 2147483647) / 2147483647, d = new Uint8Array(S * S * 4);
  for (let c = 0; c < 4; c++) {
    const f = new Float32Array(S * S); let amp = 1, sum = 0;
    for (let n = 4 + c; n <= 64; n *= 2, amp *= 0.55) { const g = Float32Array.from({ length: n * n }, rnd); sum += amp; for (let y = 0, o = 0; y < S; y++) for (let x = 0; x < S; x++, o++) { const u = x / S * n, v = y / S * n, i = u | 0, j = v | 0, a = u - i, b = v - j, A = a * a * (3 - 2 * a), B = b * b * (3 - 2 * b), I = (i + 1) % n, J = (j + 1) % n; f[o] += amp * ((g[j * n + i] * (1 - A) + g[j * n + I] * A) * (1 - B) + (g[J * n + i] * (1 - A) + g[J * n + I] * A) * B); } }
    let lo = 9, hi = -9; for (const v of f) { lo = Math.min(lo, v); hi = Math.max(hi, v); } for (let o = 0; o < f.length; o++) d[o * 4 + c] = (f[o] - lo) / (hi - lo) * 255;
  }
  const t = new THREE.DataTexture(d, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

const VERT = `
attribute vec4 iA, iB; attribute vec2 iC; // place + flame height; width, seed, kind, number; born, roof
uniform float time, wind, rain, flood, px; varying vec2 vU; varying vec4 vD; varying float vF;
uniform float fogNear, fogFar;
float flick(float s, float t) { return 0.84 + 0.16 * (0.45 * sin(t * 7.3 + s) + 0.30 * sin(t * 12.7 + s * 2.1) + 0.25 * sin(t * 19.9 + s * 3.7)) + 0.10 * sin(t * 1.3 + s * 5.3); }
float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  vec3 P = iA.xyz; float h = iA.w, w = iB.x, s = iB.y, kind = iB.z, n = iB.w, open = 1.0 - iC.y;
  float power = smoothstep(0.0, 1.4, time - iC.x) * (1.0 - 0.55 * rain * open) * step(flood, P.y + 0.03);
  vec2 q = position.xy; // -1..1
  vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0])), up = vec3(0.0, 1.0, 0.0), back = vec3(-right.z, 0.0, right.x), blow = vec3(0.80, 0.0, 0.42) * wind * open;
  float gust = 0.6 + 0.4 * sin(time * 0.9 + s) + 0.35 * sin(time * 2.7 + s * 1.9);
  vec3 p = P; vD = vec4(0.0, s, kind, 1.0);
  if (kind < 0.5) { // a sheet of flame; n: 0 the middle one, 1 and 2 smaller, before and behind
    float y = q.y * 0.5 + 0.5, f = flick(s, time) * (n > 0.5 ? 0.80 + 0.16 * sin(time * 5.1 + s + n * 2.0) : 1.0), H = h * 1.22 * power * f, W = w * (n > 0.5 ? 0.62 : 0.86);
    float side = n > 0.5 ? (n > 1.5 ? 1.0 : -1.0) : 0.0;
    p += right * (q.x * W + side * w * 0.20) + back * side * w * 0.24 + up * (y * H - 0.02);
    p += blow * h * y * y * (0.16 + 0.14 * gust); vU = vec2(q.x * W / max(w, 0.01), y); vD = vec4(H / max(w * 2.0, 0.01), s + n * 3.7, kind, power);
  } else if (kind < 1.5) { p += vec3(q.x, 0.0, -q.y) * w; vU = q; vD.w = power; }
  else if (kind < 2.5) { // a spark: its own short life, over and over, never quite the same path
    float r = h1(s + n * 7.1), life = 1.1 + 1.6 * r, a = time / life + r * 9.0, k = floor(a), t = a - k, r2 = h1(s + n + k * 3.3), r3 = h1(s * 2.0 + n * 5.0 + k);
    p += vec3(cos(r2 * 6.283), 0.0, sin(r2 * 6.283)) * w * 0.55 * r3 + up * (0.1 + t * (h * 1.1 + 0.9 * r2)) + blow * t * t * (0.5 + 0.5 * r3) + right * 0.09 * sin(t * 9.0 + r2 * 40.0) * t + back * 0.09 * cos(t * 7.0 + r3 * 30.0) * t;
    float d = distance(p, cameraPosition), size = max(0.011 + 0.010 * r3, d * px * 2.3) * step(r2, 0.85) * power;
    p += (right * q.x + up * q.y) * size; vU = q; vD.w = (1.0 - t) * (0.6 + 0.4 * sin(time * 30.0 + n * 9.0)) * clamp((0.011 + 0.010 * r3) / max(d * px * 2.3, 0.001), 0.4, 1.0);
  } else { // smoke
    float a = time / 4.6 + n * 0.2 + h1(s) * 5.0, t = fract(a), k = floor(a), r2 = h1(s + n * 2.0 + k);
    p += up * (h * 0.8 + t * (1.5 + h)) + blow * t * t * 1.5 + right * (r2 - 0.5) * 0.3 * t; float c = cos(r2 * 6.0 + t * 1.2), z = sin(r2 * 6.0 + t * 1.2); vec2 u = mat2(c, z, -z, c) * q;
    p += (right * u.x + up * u.y) * (w * 0.50 + t * 0.40); vU = q; vD = vec4(t, s + n, kind, power);
  }
  vec4 mv = viewMatrix * vec4(p, 1.0); vF = smoothstep(fogNear, fogFar, -mv.z); gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
uniform sampler2D noise; uniform float time, day; varying vec2 vU; varying vec4 vD; varying float vF;
void main() {
  vec4 c = vec4(0.0); float s = vD.y * 0.137;
  if (vD.z < 0.5) {
    float y = vU.y, x = vU.x, k = vD.x; // k: height to width
    float a = texture2D(noise, vec2(x * 0.34 + s, y * k * 0.36 - time * 0.62 + s)).r, b = texture2D(noise, vec2(x * 0.72 - s, y * k * 0.72 - time * 1.15)).g, e = texture2D(noise, vec2(x * 1.5 + s * 2.0, y * k * 1.5 - time * 1.9)).b;
    float n = a * 0.55 + b * 0.32 + e * 0.13 - 0.5;
    x += (a - 0.5) * 1.25 * y + (b - 0.5) * 0.45 * y; // the sheet snakes more towards its tip
    float half_ = 0.80 * pow(max(1.0 - y, 0.0), 0.62) * (0.62 + 0.38 * smoothstep(0.0, 0.22, y)); // how wide the fire is at this height
    float body = (1.0 - abs(x) / max(half_, 0.001)) * 0.95 + n * (0.55 + 2.1 * y) - y * y * 0.30; // torn by the noise, most at the top
    body *= smoothstep(1.0, 0.80, y);
    float solid = smoothstep(0.02, 0.34, body) * smoothstep(0.0, 0.07, y + 0.02);
    float heat = clamp(body * 1.05 + 0.34 - y * 0.88 + n * 0.35, 0.0, 1.0);
    vec3 f = mix(vec3(0.20, 0.012, 0.0), vec3(0.95, 0.17, 0.012), smoothstep(0.0, 0.32, heat)); f = mix(f, vec3(1.35, 0.55, 0.07), smoothstep(0.26, 0.60, heat)); f = mix(f, vec3(1.75, 1.25, 0.52), smoothstep(0.60, 0.98, heat));
    c = vec4(f * solid * mix(0.72, 0.95, day), solid * mix(0.18, 0.62, day) * smoothstep(0.0, 0.5, heat + 0.25)); // by day it must also cover what is behind it
  } else if (vD.z < 1.5) { // coals: dark lumps, glowing in the cracks, breathing
    float r = length(vU); if (r > 1.0) discard; float a = texture2D(noise, vU * 0.55 + s).b, b = texture2D(noise, vU * 0.9 - s + time * 0.012).a, g = smoothstep(0.62, 0.28, a) * (0.55 + 0.65 * b) * (1.0 - r * r * 0.75) * (0.85 + 0.15 * sin(time * 2.1 + a * 20.0)) * (0.25 + 0.75 * vD.w);
    c = vec4(vec3(0.020, 0.016, 0.014) + mix(vec3(0.75, 0.07, 0.005), vec3(1.7, 0.62, 0.10), g) * g * 1.35, 1.0) * smoothstep(1.0, 0.90, r);
  } else if (vD.z < 2.5) { float r = length(vU); float g = smoothstep(1.0, 0.35, r) * vD.w; c = vec4(mix(vec3(1.4, 0.24, 0.02), vec3(4.5, 2.2, 0.6), g) * g, g * 0.6 * day); }
  else { float t = vD.x, r = length(vU), a = texture2D(noise, vU * 0.30 + vec2(s, s - time * 0.05)).r; float d = smoothstep(1.0, 0.25, r + (a - 0.45) * 1.3) * smoothstep(0.0, 0.14, t) * (1.0 - t) * 0.85 * vD.w; d = mix(d, 1.0 - pow(1.0 - d, 2.4), day); /* sunlit walls are far brighter than white: thin smoke would not show */ c = vec4(mix(vec3(0.035, 0.016, 0.008) * (1.0 - t), vec3(0.085, 0.078, 0.072), day) * d, d); }
  c *= 1.0 - vF; if (c.a + c.r < 0.003) discard; gl_FragColor = c;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createFires({ THREE, scene, time, wind }) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  // flames bend and sway, so a sheet needs rows: 1 x 6
  { const P = [], I = []; for (let i = 0; i <= 6; i++) P.push(-1, i / 3 - 1, 0, 1, i / 3 - 1, 0); for (let i = 0; i < 6; i++) I.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); }
  const A = [4, 4, 2].map(n => new THREE.InstancedBufferAttribute(new Float32Array(CAP * n), n).setUsage(THREE.DynamicDrawUsage)); ['iA', 'iB', 'iC'].forEach((k, i) => g.setAttribute(k, A[i])); g.instanceCount = 0;
  const U = { noise: { value: noiseTex(THREE) }, time, wind, rain: { value: 0 }, flood: { value: -9 }, day: { value: 0 }, px: { value: 0.001 }, fogNear: { value: 100 }, fogFar: { value: 600 } };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'fire', uniforms: U, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation }));
  mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.name = 'fires'; scene.add(mesh);
  const list = [], at = new THREE.Vector3(); let t = 0, stale = true, lit = [];
  function add(o) { const f = { h: 0.8, w: 0.3, coal: 0.28, roof: 0, smoke: 6, embers: 20, ...o, seed: ((o.x * 12.9898 + o.z * 78.233) % 97 + 97) % 97, born: time.value - (o.old ? 9 : 0) }; list.push(f); stale = true; return f; }
  function remove(f) { const i = list.indexOf(f); if (i >= 0) list.splice(i, 1); stale = true; }
  const alive = f => (f.hide ? 0 : 1) * (U.flood.value > f.y + 0.03 ? 0 : 1) * (1 - 0.55 * U.rain.value * (1 - f.roof)) * Math.min(1, Math.max(0, (time.value - f.born) / 1.4));
  function fill() {
    let n = 0; const put = (f, w, kind, k, h = f.h) => { if (n >= CAP) return; A[0].setXYZW(n, f.x, f.y, f.z, h); A[1].setXYZW(n, w, f.seed, kind, k); A[2].setXY(n++, f.born, f.roof); };
    lit = list.filter(f => !f.hide).map(f => [Math.hypot(f.x - at.x, f.y - at.y, f.z - at.z), f]).filter(p => p[0] < FAR).sort((a, b) => b[0] - a[0]); // far ones first
    for (const [d, f] of lit) {
      const close = d < NEAR;
      if (d < 60) for (let k = 0; k < (close ? f.smoke : Math.ceil(f.smoke / 2)); k++) put(f, f.w, SMOKE, close ? k : k * 2);
      if (f.coal && d < 45) put(f, f.coal, COAL, 0);
      if (close) { put(f, f.w, FLAME, 1); put(f, f.w, FLAME, 0); put(f, f.w, FLAME, 2); } else put(f, f.w * 1.1, FLAME, 0);
      if (d < 35) for (let k = 0; k < (close ? f.embers : Math.ceil(f.embers / 3)); k++) put(f, f.w, EMBER, k);
    }
    g.instanceCount = n; mesh.visible = n > 0; for (const a of A) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; } lit.reverse();
  }
  return {
    add, remove, list, mesh, light: f => alive(f) * flick(f.seed, time.value) * 1.0, near: (p, r) => lit.filter(q => q[0] < r).map(q => q[1]),
    update({ camera, dt, rain, flood, day, height }) { U.rain.value = rain; U.flood.value = flood; U.day.value = day; U.px.value = 2 * Math.tan(camera.fov * Math.PI / 360) / height; if (scene.fog) { U.fogNear.value = scene.fog.near; U.fogFar.value = scene.fog.far; } t -= dt; if (t <= 0 || stale) { t = 0.25; stale = false; camera.getWorldPosition(at); fill(); } },
  };
}

// ---- what burns. An oil drum, open at the top, with rolled rim and swages; inside it the fire bed at 0.80
export function barrelGeo(THREE) {
  const p = [[0, 0.02], [0.33, 0.02], [0.35, 0], [0.352, 0.03], [0.342, 0.05], [0.342, 0.27], [0.356, 0.29], [0.356, 0.31], [0.342, 0.33], [0.342, 0.57], [0.356, 0.59], [0.356, 0.61], [0.342, 0.63], [0.342, 0.86], [0.352, 0.88], [0.352, 0.90], [0.340, 0.905], [0.328, 0.89], [0.325, 0.78], [0, 0.78]].map(q => new THREE.Vector2(...q));
  return new THREE.LatheGeometry(p, 20);
}
// sticks poking out of the drum, or a ring of stones with charred logs leaning together; coloured by vertex
export function woodGeo(THREE, kind) {
  const L = [], C = []; let s = kind === 'camp' ? 5 : 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, col = new THREE.Color();
  const put = (g, f) => { g.computeVertexNormals?.(); const n = g.attributes.position.count; for (let i = 0; i < n; i++) { col.setHex(f(g.attributes.position.getY(i))); C.push(col.r, col.g, col.b); } L.push(g); };
  const log = (x, z, a, tilt, len, R, y) => { const g = new THREE.CylinderGeometry(R * 0.85, R, len, 7, 3), P = g.attributes.position; const end = new Float32Array(P.count); for (let i = 0; i < P.count; i++) { end[i] = P.getY(i) / len + 0.5; const k = 1 + 0.12 * Math.sin(i * 2.7); P.setX(i, P.getX(i) * k); P.setZ(i, P.getZ(i) * k); } g.rotateZ(tilt).rotateY(a).translate(x, y, z); g.computeVertexNormals(); for (let i = 0; i < P.count; i++) { col.setHex(end[i] > 0.45 ? 0x14100d : 0x4a3322); C.push(col.r, col.g, col.b); } L.push(g); };
  if (kind === 'camp') {
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + r() * 0.2, g = new THREE.IcosahedronGeometry(0.085 + r() * 0.035, 1), P = g.attributes.position; for (let k = 0; k < P.count; k++) P.setXYZ(k, P.getX(k) * 1.15, P.getY(k) * 0.72, P.getZ(k)); g.rotateY(r() * 6).translate(Math.cos(a) * 0.43, 0.05, Math.sin(a) * 0.43); const shade = [0x6e6962, 0x5b5751, 0x7b736a][i % 3]; put(g, () => shade); }
    for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + r() * 0.4; log(Math.cos(a) * 0.17, -Math.sin(a) * 0.17, a, 1.02, 0.5, 0.034 + r() * 0.012, 0.13); } // leaning in, their burnt ends together
  } else for (let i = 0; i < 5; i++) { const a = [0.3, 1.9, 2.8, 4.1, 5.5][i] + r() * 0.3, d = 0.10 + r() * 0.13; log(Math.cos(a) * d, -Math.sin(a) * d, a + (r() - 0.5) * 1.6, -0.35 - r() * 0.85, 0.24 + r() * 0.16, 0.018 + r() * 0.012, 0.82 + r() * 0.03); } // broken planks, leaning every way against the rim
  const G = merged(THREE, L); G.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return G;
}

// ---- heat shimmer (High): bends the picture a little above the nearest fires. A pass for the EffectComposer
export function shimmerPass({ THREE, ShaderPass, camera, fires, time, blocked }) {
  const V = () => new THREE.Vector4(), pass = new ShaderPass({ uniforms: { tDiffuse: { value: null }, time: { value: 0 }, f: { value: [V(), V(), V()] }, noise: { value: fires.mesh.material.uniforms.noise.value }, aspect: { value: 1.7 } }, vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse, noise; uniform float time, aspect; uniform vec4 f[3]; varying vec2 u; // f: middle of the hot air on screen, its half height, strength
      void main() { vec2 o = vec2(0.0); for (int i = 0; i < 3; i++) { if (f[i].w <= 0.0) continue; vec2 d = (u - f[i].xy) / f[i].z; d.x *= aspect * 1.9; float k = smoothstep(1.0, 0.1, length(d)) * f[i].w * f[i].z; o += (texture2D(noise, d * vec2(0.35, 0.16) + vec2(float(i) * 0.3, -time * 0.42)).rg - 0.5) * k * 0.11; } gl_FragColor = texture2D(tDiffuse, u + o); }` });
  const p = new THREE.Vector3(), q = new THREE.Vector3(); pass.enabled = false;
  pass.place = on => { let n = 0; if (on) for (const f of fires.near(null, 13)) { if (n > 2) break; p.set(f.x, f.y + f.h * 1.5, f.z); const d = p.distanceTo(camera.position); if (blocked(f)) continue; q.copy(p).project(camera); if (q.z > 1 || Math.abs(q.x) > 1.3 || Math.abs(q.y) > 1.5) continue; pass.uniforms.f.value[n++].set(q.x * 0.5 + 0.5, q.y * 0.5 + 0.5, Math.min(0.6, f.h * 1.25 / (d * Math.tan(camera.fov * Math.PI / 360) * 2)), fires.light(f) * Math.min(1, (13 - d) / 4)); } for (let i = n; i < 3; i++) pass.uniforms.f.value[i].w = 0; pass.uniforms.time.value = time.value; pass.uniforms.aspect.value = camera.aspect; pass.enabled = n > 0; };
  return pass;
}
