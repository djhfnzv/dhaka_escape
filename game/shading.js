// shading.js: soft sun shadows and screen-space ambient occlusion.
//
// softShadows(THREE)            once, before any material is compiled: replaces three's shadow filter. A few reads find how
//                               far the thing casting the shadow is; the blur grows with it (sharp at the foot of a post,
//                               soft at the top of a building's shadow). Fully lit ground stops after those few reads.
// sunSoftness(light)            tells the filter the light's scale; call again when its shadow camera changes
// createAO({ THREE, camera })   -> a pass for the EffectComposer right after the RenderPass. It works from the depth the
//                               scene has already drawn (the composer's targets need a depthTexture), at half size, and
//                               smooths it without crossing edges. It draws nothing on the picture itself: finish.js lays
//                               its result over creases, corners and the ground under things in its one full-size step.
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export function softShadows(THREE) {
  const C = THREE.ShaderChunk, src = C.shadowmap_pars_fragment, a = src.indexOf('#if defined( SHADOWMAP_TYPE_PCF )'), b = src.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )');
  if (a < 0 || b < 0) { console.warn('soft shadows: this three.js has another shadow filter, keeping it'); return; }
  // the reads sit on a spiral, turned by a different angle at each pixel; textureLod: a plain read lets the compiler take
  // every read always, also on fully lit ground
  const disc = (n, off, f) => Array.from({ length: n }, (_, i) => { const r = Math.sqrt((i + off) / (n - 1 + off)), t = i * 2.3999632; return f(Math.cos(t) * r, Math.sin(t) * r, r); }).join('\n');
  const v = x => x.toFixed(5), find = n => disc(n, 0, (x, y, r) => `d = unpackRGBAToDepth( textureLod( shadowMap, shadowCoord.xy + turn * vec2( ${v(x)}, ${v(y)} ), 0.0 ) ); if ( d < z - ${v(r * 0.0003)} ) { rad += z - d; hits += 1.0; }`);
  const blur = n => disc(n, 0.5, (x, y, r) => `shadow += step( z - ${v(r)} * lean, unpackRGBAToDepth( textureLod( shadowMap, shadowCoord.xy + spin * vec2( ${v(x)}, ${v(y)} ), 0.0 ) ) );`) + `\nshadow /= ${n}.0;`;
  C.shadowmap_pars_fragment = src.slice(0, a) + `#if defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_PCF_SOFT )
      // shadowRadius: blur (in map widths) for one unit of depth between the caster and here (sunSoftness)
      float rad = 0.0, hits = 0.0, d, texel = 1.0 / shadowMapSize.x, ang = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
      float wide = shadowRadius * 0.028, z = shadowCoord.z; mat2 unit = mat2( cos( ang ), sin( ang ), - sin( ang ), cos( ang ) ), turn = unit * wide;
      #ifdef SHADOWMAP_TYPE_PCF_SOFT
        #define FIND 8.0
        ${find(8)}
      #else
        #define FIND 5.0
        ${find(5)}
      #endif
      if ( hits > FIND - 0.5 && rad / hits * shadowRadius < wide * 0.6 ) shadow = 0.0; // full shade all round: no edge to blur
      else if ( hits > 0.0 ) {
        rad = clamp( rad / hits * shadowRadius, texel * 1.1, wide ); shadow = 0.0; mat2 spin = unit * rad; float lean = rad / wide * 0.0003;
        #ifdef SHADOWMAP_TYPE_PCF_SOFT
          ${blur(16)}
        #else
          ${blur(9)}
        #endif
      }
		` + src.slice(b);
  // three works out every lamp in full for every pixel, also lamps that are off or out of reach, and the sun's shadow on
  // walls facing away from it and all night: skipped, which changes nothing in the picture
  const L = C.lights_fragment_begin, call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  C.lights_fragment_begin = L.replaceAll(call, 'if ( directLight.visible ) { ' + call + ' }')
    .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.visible = directLight.color.r > 0.001 && dot( geometryNormal, directLight.direction ) > 0.0;');
  if (C.lights_fragment_begin === L) console.warn('lights: this three.js has another light loop, keeping it');
  // headlamps (the spotlight with a decay above 1.05, main.js setLamp) are lenses that throw their light far down the road:
  // what stands right in front of them is lit softly, not burnt out to white
  C.lights_pars_begin = C.lights_pars_begin.replace('light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );', '$& if ( spotLight.decay > 1.05 ) light.color *= lightDistance * lightDistance / ( lightDistance * lightDistance + 45.0 );');
  // the light of the surroundings: three looks it up twice per pixel in the reflection picture. All of the soft part and
  // the reflections of rough surfaces come from nine numbers instead (envSH below, in a LightProbe); only smooth things
  // (glass, paint, wet ground) still look. Without a probe in the scene all is as before.
  C.lights_fragment_begin = C.lights_fragment_begin.replace('irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );', '');
  C.lights_fragment_maps = C.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );', `#ifdef USE_LIGHT_PROBES
      iblIrradiance += max( getLightProbeIrradiance( lightProbe, geometryNormal ), vec3( 0.0 ) ) * envMapIntensity;
    #else
      iblIrradiance += getIBLIrradiance( geometryNormal );
    #endif`).replace('radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );', `#ifdef USE_LIGHT_PROBES
      float soft = smoothstep( 0.5, 0.66, material.roughness );
      if ( soft > 0.0 ) radiance += soft * RECIPROCAL_PI * envMapIntensity * max( getLightProbeIrradiance( lightProbe, normalize( mix( reflect( - geometryViewDir, geometryNormal ), geometryNormal, material.roughness * material.roughness ) ) ), vec3( 0.0 ) );
      if ( soft < 1.0 ) radiance += ( 1.0 - soft ) * getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
    #else
      radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
    #endif`);
}
// the light of a sky picture as nine colours (spherical harmonics), for a LightProbe. get(u, v, out): its colour at u (0..1
// round, as three's equirectangular mapping has it) and v (0 straight down .. 1 straight up)
export function envSH(THREE, get, W = 128, H = 64) {
  const sh = new THREE.SphericalHarmonics3(), c = new THREE.Color(), d = new THREE.Vector3(), b = new Array(9).fill(0); let sum = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = (i + 0.5) / W, v = (j + 0.5) / H, y = Math.sin((v - 0.5) * Math.PI), r = Math.sqrt(1 - y * y), a = (u - 0.5) * 2 * Math.PI; d.set(Math.cos(a) * r, y, Math.sin(a) * r);
    get(u, v, c); THREE.SphericalHarmonics3.getBasisAt(d, b); sum += r; for (let k = 0; k < 9; k++) { const q = b[k] * r; sh.coefficients[k].x += c.r * q; sh.coefficients[k].y += c.g * q; sh.coefficients[k].z += c.b * q; }
  }
  for (const k of sh.coefficients) k.multiplyScalar(4 * Math.PI / sum); return sh;
}
export function sunSoftness(light, spread = 0.09) { const c = light.shadow.camera; light.shadow.radius = spread * (c.far - c.near) / (c.right - c.left); }

export const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export const COMMON = `uniform highp sampler2D tDepth; uniform float near, far; varying vec2 vUv;
  float zOf(vec2 u) { float d = texture2D(tDepth, u).x; return near * far / (far - d * (far - near)); } // metres in front of the camera
`;
export function createAO({ THREE, camera }) {
  const U = { tDepth: { value: null }, near: { value: 0.25 }, far: { value: 900 } }, half = new THREE.Vector2(4, 4);
  const mk = (frag, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: COMMON + frag, uniforms: { ...U, ...uniforms }, defines, depthTest: false, depthWrite: false });
  const ao = mk(`
    uniform vec2 tan2, px; uniform float reach;
    vec3 at(vec2 u) { float z = zOf(u); return vec3((u * 2.0 - 1.0) * tan2 * z, -z); }
    void main() {
      vec3 P = at(vUv); float z = -P.z; if (z > 110.0 || z < 1.1) { gl_FragColor = vec4(1.0, z, 0.0, 1.0); return; }
      vec3 r = at(vUv + vec2(px.x, 0.0)) - P, l = P - at(vUv - vec2(px.x, 0.0)), t = at(vUv + vec2(0.0, px.y)) - P, b = P - at(vUv - vec2(0.0, px.y)); // the nearer neighbour on each side: no false slope at outlines
      vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
      float R = reach * (1.0 + z * 0.012), s = min(0.5 * R / (tan2.y * z), 0.22), turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), sum = 0.0;
      for (int i = 0; i < TAPS; i++) {
        float f = (float(i) + 0.5) / float(TAPS), a = float(i) * 2.3999632 + turn; vec2 o = vec2(cos(a) * tan2.y / tan2.x, sin(a)) * f * s;
        vec3 v = at(vUv + o) - P; float d2 = dot(v, v), c = dot(v, N) / sqrt(d2 + 1e-4);
        sum += max(0.0, c - 0.08 - 0.0012 * z) * clamp(1.0 - d2 / (R * R), 0.0, 1.0);
      }
      float o = clamp(1.0 - sum / float(TAPS) * 6.0, 0.0, 1.0); gl_FragColor = vec4(mix(o, 1.0, smoothstep(55.0, 110.0, z)), z, 0.0, 1.0);
    }`, { tan2: { value: new THREE.Vector2() }, px: { value: new THREE.Vector2() }, reach: { value: 1.1 } }, { TAPS: 8 });
  // (the picture carries the depth next to the shade, so smoothing reads one texture, not two)
  const blur = mk(`uniform sampler2D tAO; uniform vec2 dir;
    void main() { vec2 c = texture2D(tAO, vUv).xy; float s = c.x, w = 1.0, q = 6.0 / (0.3 + c.y * 0.05); for (int i = -2; i <= 2; i++) { if (i == 0) continue; vec2 t = texture2D(tAO, vUv + dir * float(i)).xy; float k = exp(-abs(t.y - c.y) * q) * 0.8; s += t.x * k; w += k; } gl_FragColor = vec4(s / w, c.y, 0.0, 1.0); }`, { tAO: { value: null }, dir: { value: new THREE.Vector2() } });
  const rt = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, format: THREE.RGFormat, type: THREE.HalfFloatType })), quad = new FullScreenQuad(ao);
  const pass = new Pass(); pass.scale = 0.5; pass.needsSwap = false; pass.strength = 1; pass.size = half; pass.result = rt[0].texture; // finish.js puts it on the picture
  pass.setSize = (w, h) => { half.set(Math.max(4, Math.round(w * pass.scale)), Math.max(4, Math.round(h * pass.scale))); for (const t of rt) t.setSize(half.x, half.y); };
  pass.set = (taps, strength = 1) => { pass.enabled = taps > 0; if (taps && ao.defines.TAPS !== taps) { ao.defines.TAPS = taps; ao.needsUpdate = true; } pass.strength = strength; };
  pass.render = (renderer, write, read) => {
    pass.depth = U.tDepth.value = read.depthTexture; U.near.value = camera.near; U.far.value = camera.far; const t = Math.tan(camera.fov * Math.PI / 360) / camera.zoom;
    ao.uniforms.tan2.value.set(t * camera.aspect, t); ao.uniforms.px.value.set(1 / half.x, 1 / half.y);
    quad.material = ao; renderer.setRenderTarget(rt[0]); quad.render(renderer); quad.material = blur;
    blur.uniforms.tAO.value = rt[0].texture; blur.uniforms.dir.value.set(1 / half.x, 0); renderer.setRenderTarget(rt[1]); quad.render(renderer);
    blur.uniforms.tAO.value = rt[1].texture; blur.uniforms.dir.value.set(0, 1 / half.y); renderer.setRenderTarget(rt[0]); quad.render(renderer);
  };
  return pass;
}
