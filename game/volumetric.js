// volumetric.js: light seen in the air. One pass for the EffectComposer, before the ambient occlusion (which adds
// it to the picture), drawn small and smoothed along edges; it works from the depth the scene has already drawn.
//   the sun     steps along each view ray and asks the sun's shadow map at every step whether that bit of air is lit: shafts
//               between buildings and through trees. Needs shadows (Medium, High).
//   spotlights  the torch, headlamps, the launch's searchlight: cones with a little drifting dust
//   fires       point lights: the glow round them, worked out exactly without stepping
//
//   const vol = createVolumetric({ THREE, camera, sun });   composer.addPass(vol)
//   vol.set(steps, scale)              quality; steps 0: no sun shafts
//   vol.light({ sun: strength, warm: 0..1, color, spots: [SpotLight ..], points: [PointLight ..], time })   each frame; it switches
//                                      itself off when there is nothing to draw
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { AIR, COMMON, VERT } from './shading.js';
const MAX_S = 3, MAX_P = 5;

export function createVolumetric({ THREE, camera, sun, ao }) { // ao: shading.js's pass, which comes right after
  const V3 = () => new THREE.Vector3(), V4 = () => new THREE.Vector4(), many = (n, f) => Array.from({ length: n }, f);
  const D = { tDepth: { value: null }, near: { value: 0.25 }, far: { value: 900 } }, mk = (frag, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: '#include <packing>\n' + COMMON + frag, uniforms: { ...D, ...uniforms }, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const air = mk(`
    uniform mat4 camW, shadowM; uniform vec2 tan2; uniform vec3 eye, sunDir, sunCol; uniform sampler2D shadowT; uniform float time, reach;
    uniform vec4 sP[${MAX_S}], sD[${MAX_S}], pP[${MAX_P}]; uniform vec3 sC[${MAX_S}], pC[${MAX_P}]; uniform int nS, nP;
    void main() {
      vec3 ray = mat3(camW) * vec3((vUv * 2.0 - 1.0) * tan2, -1.0); float z = zOf(vUv), len = length(ray), far1 = z * len; ray /= len;
      float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); vec3 sum = vec3(0.0);
      #if STEPS > 0
      if (sunCol.r > 0.0) {
        float D = min(far1, reach), lit = 0.0, prev = 0.0;
        for (int i = 0; i < STEPS; i++) { // steps grow with distance: fine shafts near by
          float f = (float(i) + 1.0) / float(STEPS), t1 = D * f * sqrt(f), t = mix(prev, t1, jit); vec3 p = eye + ray * t; vec4 s = shadowM * vec4(p, 1.0); s.xyz /= s.w;
          float open = s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0 && s.z < 1.0 ? step(s.z - 0.0006, unpackRGBAToDepth(texture2D(shadowT, s.xy))) : 0.75;
          lit += open * exp(-max(p.y, 0.0) * 0.06) * (t1 - prev); prev = t1;
        }
        float c = dot(ray, sunDir), g = 0.72, phase = 0.10 + min(0.75 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) * 0.16, 0.85); // mist throws light mostly onwards: brightest looking to the sun
        sum += sunCol * (1.0 - exp(-lit * 0.02)) * phase;
      }
      #endif
      for (int k = 0; k < ${MAX_S}; k++) {
        if (k >= nS) break;
        float R = min(far1, sP[k].w + 6.0), lit = 0.0, dt = R / 12.0;
        for (int i = 0; i < 12; i++) {
          vec3 p = eye + ray * (float(i) + jit) * dt, v = p - sP[k].xyz; float d = max(length(v), 0.05), a = dot(v / d, sD[k].xyz), cone = smoothstep(sD[k].w, 1.0, a); cone *= cone;
          lit += cone * smoothstep(sP[k].w, 0.0, d) / (1.0 + d * d * 0.045) * (0.72 + 0.28 * sin(p.x * 2.3 + time * 0.5 + 2.0 * sin(p.z * 1.7 - time * 0.3)) * sin(p.y * 3.1 + time * 0.4));
        }
        sum += sC[k] * lit * dt;
      }
      for (int k = 0; k < ${MAX_P}; k++) {
        if (k >= nP) break;
        vec3 v = pP[k].xyz - eye; float b = dot(v, ray), h = sqrt(max(dot(v, v) - b * b, 0.0) + 0.16), a = (atan((min(far1, 60.0) - b) / h) + atan(b / h)) / h; // light over the ray, falling with the square of the distance
        sum += pC[k] * a * smoothstep(pP[k].w, 0.0, h);
      }
      gl_FragColor = vec4(sum, 1.0);
    }`, { camW: { value: new THREE.Matrix4() }, shadowM: { value: new THREE.Matrix4() }, tan2: { value: new THREE.Vector2() }, eye: { value: V3() }, sunDir: { value: V3() }, sunCol: { value: V3() }, shadowT: { value: null }, time: { value: 0 }, reach: { value: 80 },
    sP: { value: many(MAX_S, V4) }, sD: { value: many(MAX_S, V4) }, sC: { value: many(MAX_S, V3) }, nS: { value: 0 }, pP: { value: many(MAX_P, V4) }, pC: { value: many(MAX_P, V3) }, nP: { value: 0 } }, { STEPS: 12 });
  const blur = mk(AIR + 'void main() { gl_FragColor = vec4(smoothAir(vUv), 1.0); }', { tAir: { value: null }, airDir: { value: new THREE.Vector2() } });
  const mix = mk(AIR + 'uniform sampler2D tDiffuse; void main() { vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = vec4(c.rgb + smoothAir(vUv), c.a); }', { tDiffuse: { value: null }, tAir: { value: null }, airDir: { value: new THREE.Vector2() } });
  const rt = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, type: THREE.HalfFloatType })), quad = new FullScreenQuad(air), size = new THREE.Vector2(4, 4), half = new THREE.Vector2(4, 4);
  const pass = new Pass(), U = air.uniforms, q = new THREE.Quaternion(), a = V3(), b = V3(); let scale = 0.4; pass.texel = new THREE.Vector2();
  const fit = () => { half.set(Math.max(4, Math.round(size.x * scale)), Math.max(4, Math.round(size.y * scale))); for (const t of rt) t.setSize(half.x, half.y); };
  pass.setSize = (w, h) => { size.set(w, h); fit(); };
  pass.set = (steps, s) => { scale = s; fit(); if (air.defines.STEPS !== steps) { air.defines.STEPS = steps; air.needsUpdate = true; } };
  pass.light = ({ sun: k = 0, warm = 0, color, spots = [], points = [], time = 0 }) => {
    const shafts = air.defines.STEPS > 0 && k > 0.004 && !!sun.shadow.map; U.sunCol.value.set(0, 0, 0);
    if (shafts) { U.sunCol.value.set(color.r, color.g * (1 - 0.16 * warm), color.b * (1 - 0.42 * warm)).multiplyScalar(k); U.sunDir.value.copy(sun.position).sub(sun.target.position).normalize(); }
    let n = 0; for (const l of spots) { if (n >= MAX_S || !l.visible || l.intensity <= 0) continue; l.getWorldPosition(a); l.target.getWorldPosition(b).sub(a).normalize(); U.sP.value[n].set(a.x, a.y, a.z, Math.min(l.distance || 40, 45)); U.sD.value[n].set(b.x, b.y, b.z, Math.cos(l.angle)); U.sC.value[n].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.userData.air ?? 0.03); n++; } U.nS.value = n;
    let m = 0; for (const l of points) { if (m >= MAX_P || !l.visible || l.intensity <= 0) continue; l.getWorldPosition(a); if (a.distanceTo(camera.position) > 90) continue; U.pP.value[m].set(a.x, a.y, a.z, 7); U.pC.value[m].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity * 0.0015); m++; } U.nP.value = m;
    U.time.value = time; pass.enabled = shafts || n > 0 || m > 0;
  };
  pass.render = (renderer, write, read) => {
    D.tDepth.value = read.depthTexture; D.near.value = camera.near; D.far.value = camera.far; const t = Math.tan(camera.fov * Math.PI / 360) / camera.zoom;
    U.tan2.value.set(t * camera.aspect, t); U.camW.value.copy(camera.matrixWorld); U.eye.value.setFromMatrixPosition(camera.matrixWorld); U.shadowT.value = sun.shadow.map ? sun.shadow.map.texture : null; U.shadowM.value.copy(sun.shadow.matrix);
    quad.material = air; renderer.setRenderTarget(rt[0]); quad.render(renderer);
    blur.uniforms.tAir.value = rt[0].texture; blur.uniforms.airDir.value.set(1 / half.x, 0); quad.material = blur; renderer.setRenderTarget(rt[1]); quad.render(renderer);
    pass.result = rt[1].texture; pass.texel.set(0, 1 / half.y); pass.needsSwap = !ao.enabled; if (ao.enabled) return; // (its last step adds this: once a pass has swapped the targets, the scene's depth is out of reach)
    mix.uniforms.tAir.value = pass.result; mix.uniforms.airDir.value.copy(pass.texel); mix.uniforms.tDiffuse.value = read.texture; quad.material = mix; renderer.setRenderTarget(pass.renderToScreen ? null : write); quad.render(renderer);
  };
  pass.enabled = false; ao.air = pass; return pass;
}
