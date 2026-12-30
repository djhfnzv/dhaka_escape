// finish.js: the last step of the picture: ambient occlusion and the light in the air laid over it (worked out small by
// shading.js and volumetric.js), bloom, tone mapping (the same ACES curve as three.js) and the colour grade, all in one pass:
// on a weak card every extra full-size step costs milliseconds. Then, where there is no MSAA or the city was drawn smaller
// than the screen, one step to the screen that smooths edges, enlarges and sharpens.
//   bloom    the brightest light (after a soft threshold) is halved in size a few times and added back up: 7 to 9 small draws
//            against the old pass's 11 large ones, so Medium can have it too
//   grade    by the hour and the weather: clear and slightly warm by day, gold and violet at dusk, cold blue shadows with warm
//            lamps at night, washed out in rain; a soft S-curve, a light vignette, and grain too fine to see against banding
//
//   const finish = createFinish({ THREE });  composer.addPass(finish)
//   finish.bloom = { enabled, strength, threshold }      finish.set(levels, first)   first: size of the largest level (0.5, 0.25)
//   finish.ao, finish.air    those two passes     finish.fxaa.enabled     smooth edges
//   finish.grade({ day, dusk, rain })   0..1 each frame
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
const VERT = 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export const LOOKS = { //  sat, S-curve, vignette, lift          shadows                    highlights
  day: { v: [1.07, 0.16, 0.10, 0.000], s: [0.97, 1.00, 1.035], h: [1.020, 1.00, 0.970] },
  dusk: { v: [1.12, 0.18, 0.17, 0.004], s: [0.97, 0.94, 1.090], h: [1.075, 1.00, 0.890] },
  night: { v: [0.90, 0.10, 0.20, 0.022], s: [0.80, 0.94, 1.180], h: [1.060, 1.00, 0.900] },
  rain: { v: [0.74, 0.10, 0.17, 0.006], s: [0.93, 1.00, 1.060], h: [0.970, 1.00, 1.020] },
};
export function createFinish({ THREE }) {
  const mk = (frag, uniforms, o = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: 'varying vec2 u;\n' + frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, ...o });
  const first = mk(`uniform sampler2D t; uniform vec2 px; uniform float cut;
    vec3 bright(vec2 q) { vec3 c = min(texture2D(t, q).rgb, vec3(24.0)); float l = max(c.r, max(c.g, c.b)), k = clamp((l - cut * 0.6) / (cut * 0.8), 0.0, 1.0); return c * k * k * (3.0 - 2.0 * k); }
    void main() { vec3 s = vec3(0.0); float w = 0.0; for (int i = 0; i < 4; i++) { vec3 c = bright(u + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * px); float k = 1.0 / (1.0 + max(c.r, max(c.g, c.b))); s += c * k; w += k; } gl_FragColor = vec4(s / w, 1.0); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, cut: { value: 1 } }); // (weighted, so one hot pixel does not flicker)
  const down = mk('uniform sampler2D t; uniform vec2 px; void main() { vec4 s = texture2D(t, u) * 4.0; for (int i = 0; i < 4; i++) s += texture2D(t, u + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * px * 1.5); gl_FragColor = s / 8.0; }', { t: { value: null }, px: { value: new THREE.Vector2() } });
  const up = mk('uniform sampler2D t; uniform vec2 px; void main() { vec4 s = vec4(0.0); for (int i = 0; i < 4; i++) { vec2 d = vec2(i & 1, i >> 1) * 2.0 - 1.0; s += texture2D(t, u + d * px) * 2.0 + texture2D(t, u + (i < 2 ? vec2(d.x, 0.0) : vec2(0.0, d.x)) * px * 2.0); } gl_FragColor = s / 12.0; }', { t: { value: null }, px: { value: new THREE.Vector2() } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation });
  const last = mk(`uniform sampler2D t, glow; uniform vec2 px; uniform float amount, aspect, time; uniform vec4 look; uniform vec3 shade, light;
    uniform sampler2D tDepth, tAO, tAir; uniform vec2 aoS, airS; uniform float near, far, aoK; uniform bool airOn, solid;
    // a small picture enlarged without bleeding over edges: its four nearest dots, those at this depth counting most
    void four(vec2 S, out vec2 a, out vec4 w) { vec2 p = u * S - 0.5, f = fract(p); a = (floor(p) + 0.5) / S; w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y); }
    vec4 same(vec4 zs, float z, float k) { return 1.0 / (0.02 + abs(zs - z) * k / (0.3 + z * 0.05)); }
    vec3 aces(vec3 c) { // three.js ACESFilmicToneMapping, exposure 1
      c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * (c / 0.6);
      c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
      return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
    }
    void main() {
      vec4 px4 = texture2D(t, u); vec3 c = px4.rgb;
      if (aoK > 0.0 || airOn) {
        float z = near * far / (far - texture2D(tDepth, u).x * (far - near)); vec2 a; vec4 w;
        if (aoK > 0.0) { four(aoS, a, w); vec2 e = 1.0 / aoS, p = texture2D(tAO, a).xy, q = texture2D(tAO, a + vec2(e.x, 0.0)).xy, r = texture2D(tAO, a + vec2(0.0, e.y)).xy, s = texture2D(tAO, a + e).xy; w *= same(vec4(p.y, q.y, r.y, s.y), z, 6.0);
          float o = mix(1.0, dot(w, vec4(p.x, q.x, r.x, s.x)) / dot(w, vec4(1.0)), aoK * (px4.a < 0.75 ? 0.25 : 1.0)); c *= mix(o, 1.0, 0.1 * (1.0 - o)); } // (alpha 0.5: plants, scatter.js)
        if (airOn) { four(airS, a, w); vec2 e = 1.0 / airS; vec4 p = texture2D(tAir, a), q = texture2D(tAir, a + vec2(e.x, 0.0)), r = texture2D(tAir, a + vec2(0.0, e.y)), s = texture2D(tAir, a + e); w *= same(vec4(p.a, q.a, r.a, s.a), z, 2.5); c += (p.rgb * w.x + q.rgb * w.y + r.rgb * w.z + s.rgb * w.w) / dot(w, vec4(1.0)); }
      }
      if (amount > 0.0) { vec3 g = vec3(0.0); for (int i = 0; i < 4; i++) g += texture2D(glow, u + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * px * 0.5).rgb; c += g * 0.25 * amount; }
      c = aces(max(c, 0.0)); c = mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); // as the screen wants it
      float l = dot(c, vec3(0.30, 0.59, 0.11)); c = mix(vec3(l), c, look.x); // colourfulness
      c = clamp(c, 0.0, 1.0); c = mix(c, c * c * (3.0 - 2.0 * c), look.y); // contrast
      c *= mix(shade, light, smoothstep(0.08, 0.72, l)); c += look.w * vec3(0.35, 0.65, 1.0) * pow(1.0 - l, 4.0); // tinted shadows and highlights
      vec2 d = (u - 0.5) * vec2(mix(1.0, aspect, 0.5), 1.0); c *= 1.0 - look.z * smoothstep(0.30, 0.95, length(d) * 1.25);
      c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy + time, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0; gl_FragColor = vec4(c, solid ? 1.0 : dot(c, vec3(0.30, 0.59, 0.11))); // alpha: brightness, for the next step; on the screen itself 1, or the page shows through
    }`, { t: { value: null }, glow: { value: null }, px: { value: new THREE.Vector2() }, amount: { value: 0 }, aspect: { value: 1.7 }, time: { value: 0 }, look: { value: new THREE.Vector4(1, 0, 0, 0) }, shade: { value: new THREE.Vector3(1, 1, 1) }, light: { value: new THREE.Vector3(1, 1, 1) },
    tDepth: { value: null }, tAO: { value: null }, tAir: { value: null }, aoS: { value: new THREE.Vector2(4, 4) }, airS: { value: new THREE.Vector2(4, 4) }, near: { value: 0.25 }, far: { value: 900 }, aoK: { value: 0 }, airOn: { value: false }, solid: { value: true } });
  // to the screen: edges found by brightness and smoothed along their run (as FXAA does); elsewhere sharpened, never beyond
  // the colours round about, so nothing gets a halo
  const show = mk(`uniform sampler2D t; uniform vec2 px; uniform float edge, crisp;
    void main() {
      vec4 m = texture2D(t, u), a = texture2D(t, u + px * vec2(-1.0, 1.0)), b = texture2D(t, u + px), c = texture2D(t, u - px), d = texture2D(t, u + px * vec2(1.0, -1.0));
      float lo = min(m.a, min(min(a.a, b.a), min(c.a, d.a))), hi = max(m.a, max(max(a.a, b.a), max(c.a, d.a))); vec3 o = m.rgb;
      if (edge > 0.0 && hi - lo > max(0.045, hi * 0.12)) {
        vec2 r = vec2(a.a + b.a - c.a - d.a, a.a + c.a - b.a - d.a); r = clamp(r / (min(abs(r.x), abs(r.y)) + max((a.a + b.a + c.a + d.a) * 0.03125, 0.0078125)), -8.0, 8.0) * px;
        vec4 p = 0.5 * (texture2D(t, u - r * 0.16667) + texture2D(t, u + r * 0.16667)), q = p * 0.5 + 0.25 * (texture2D(t, u - r * 0.5) + texture2D(t, u + r * 0.5)); o = q.a < lo || q.a > hi ? p.rgb : q.rgb;
      } else if (crisp > 0.0) o = clamp(o + (o * 4.0 - a.rgb - b.rgb - c.rgb - d.rgb) * 0.25 * crisp, min(o, min(min(a.rgb, b.rgb), min(c.rgb, d.rgb))), max(o, max(max(a.rgb, b.rgb), max(c.rgb, d.rgb))));
      gl_FragColor = vec4(o, 1.0);
    }`, { t: { value: null }, px: { value: new THREE.Vector2() }, edge: { value: 0 }, crisp: { value: 0 } });
  const quad = new FullScreenQuad(last), rt = [], size = new THREE.Vector2(4, 4), pass = new Pass(), ldr = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }), out = new THREE.Vector2(); let n = 4, scale = 0.25, frame = 0;
  const fit = () => { while (rt.length > n) rt.pop().dispose(); while (rt.length < n) rt.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })); let w = size.x * scale, h = size.y * scale; for (const t of rt) { t.setSize(Math.max(2, Math.round(w)), Math.max(2, Math.round(h))); w /= 2; h /= 2; } };
  pass.setSize = (w, h) => { size.set(w, h); ldr.setSize(Math.round(w), Math.round(h)); fit(); }; pass.set = (levels, s) => { n = levels; scale = s; fit(); };
  pass.bloom = { enabled: false, strength: 0.5, threshold: 0.8 };
  pass.fxaa = { enabled: false }; pass.ao = pass.air = null;
  pass.on = true; // the grade (false: neutral, for comparing)
  const W = {}; pass.grade = ({ day, dusk, rain }) => {
    W.dusk = dusk * (1 - rain * 0.7); W.rain = rain * (0.35 + 0.65 * day) * (1 - W.dusk); const r = 1 - W.dusk - W.rain; W.day = day * r; W.night = (1 - day) * r; const U = last.uniforms, a = [0, 0, 0, 0], s = [0, 0, 0], h = [0, 0, 0];
    for (const k in W) { const L = LOOKS[k]; for (let i = 0; i < 4; i++) a[i] += L.v[i] * W[k]; for (let i = 0; i < 3; i++) { s[i] += L.s[i] * W[k]; h[i] += L.h[i] * W[k]; } }
    if (pass.on) { U.look.value.fromArray(a); U.shade.value.fromArray(s); U.light.value.fromArray(h); } else { U.look.value.set(1, 0, 0, 0); U.shade.value.set(1, 1, 1); U.light.value.set(1, 1, 1); }
  };
  const draw = (renderer, m, to) => { quad.material = m; renderer.setRenderTarget(to); quad.render(renderer); };
  pass.render = (renderer, write, read) => {
    const B = pass.bloom, go = B.enabled && B.strength > 0, U = last.uniforms, auto = renderer.autoClear; renderer.autoClear = false;
    if (go) {
      first.uniforms.t.value = read.texture; first.uniforms.px.value.set(0.25 / rt[0].width, 0.25 / rt[0].height); first.uniforms.cut.value = B.threshold; draw(renderer, first, rt[0]);
      for (let i = 1; i < n; i++) { down.uniforms.t.value = rt[i - 1].texture; down.uniforms.px.value.set(1 / rt[i - 1].width, 1 / rt[i - 1].height); draw(renderer, down, rt[i]); }
      for (let i = n - 1; i > 0; i--) { up.uniforms.t.value = rt[i].texture; up.uniforms.px.value.set(0.5 / rt[i].width, 0.5 / rt[i].height); draw(renderer, up, rt[i - 1]); }
      U.glow.value = rt[0].texture; U.px.value.set(1 / rt[0].width, 1 / rt[0].height);
    }
    U.amount.value = go ? B.strength / Math.sqrt(n) : 0; U.t.value = read.texture; U.aspect.value = size.x / size.y; U.time.value = frame = (frame + 5.588238) % 64;
    const ao = pass.ao?.enabled ? pass.ao : null, air = pass.air?.enabled ? pass.air : null, cam = pass.camera; U.aoK.value = ao ? ao.strength : 0; U.airOn.value = !!air;
    if (ao) { U.tAO.value = ao.result; U.aoS.value.copy(ao.size); } if (air) { U.tAir.value = air.result; U.airS.value.copy(air.size); } if (ao || air) { U.tDepth.value = (ao || air).depth; U.near.value = cam.near; U.far.value = cam.far; }
    const small = renderer.getDrawingBufferSize(out).x > size.x * 1.02;
    U.solid.value = !pass.fxaa.enabled && !small;
    if (U.solid.value) draw(renderer, last, null);
    else { draw(renderer, last, ldr); show.uniforms.t.value = ldr.texture; show.uniforms.px.value.set(1 / ldr.width, 1 / ldr.height); show.uniforms.edge.value = pass.fxaa.enabled ? 1 : 0; show.uniforms.crisp.value = small ? Math.min(0.9, 0.35 + (out.x / size.x - 1) * 1.1) : 0; draw(renderer, show, null); }
    renderer.autoClear = auto;
  };
  return pass;
}
