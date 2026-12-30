// shading.js: soft sun shadows and screen-space ambient occlusion.
//
// softShadows(THREE)            once, before any material is compiled: replaces three's shadow filter. A few reads find how
//                               far the thing casting the shadow is; the blur grows with it (sharp at the foot of a post,
//                               soft at the top of a building's shadow). Fully lit ground stops after those few reads.
// sunSoftness(light)            tells the filter the light's scale; call again when its shadow camera changes
// createAO({ THREE, camera })   -> a pass for the EffectComposer right after the RenderPass. It works from the depth the
//                               scene has already drawn (the composer's targets need a depthTexture), at half size,
//                               smooths it without crossing edges and darkens creases, corners and the ground under things.
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export function softShadows(THREE) {
  const C = THREE.ShaderChunk, src = C.shadowmap_pars_fragment, a = src.indexOf('#if defined( SHADOWMAP_TYPE_PCF )'), b = src.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )');
  if (a < 0 || b < 0) { console.warn('soft shadows: this three.js has another shadow filter, keeping it'); return; }
  C.shadowmap_pars_fragment = src.slice(0, a) + `#if defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_PCF_SOFT )
      #ifdef SHADOWMAP_TYPE_PCF_SOFT
        const int nFind = 8, nBlur = 16;
      #else
        const int nFind = 5, nBlur = 9;
      #endif
      // shadowRadius: blur (in map widths) for one unit of depth between the caster and here (sunSoftness)
      float rad = 0.0, hits = 0.0, texel = 1.0 / shadowMapSize.x, turn = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
      float wide = shadowRadius * 0.028, z = shadowCoord.z;
      for ( int i = 0; i < nFind; i ++ ) {
        float f = float( i ), r = sqrt( f / float( nFind - 1 ) ), t = f * 2.3999632 + turn; vec2 o = vec2( cos( t ), sin( t ) ) * r * wide;
        float d = unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + o ) ); if ( d < z - r * 0.0003 ) { rad += z - d; hits += 1.0; }
      }
      if ( hits > 0.0 ) {
        rad = clamp( rad / hits * shadowRadius, texel * 1.1, wide ); shadow = 0.0;
        for ( int i = 0; i < nBlur; i ++ ) {
          float f = float( i ), r = sqrt( ( f + 0.5 ) / float( nBlur ) ), t = f * 2.3999632 + turn; vec2 o = vec2( cos( t ), sin( t ) ) * r * rad;
          shadow += texture2DCompare( shadowMap, shadowCoord.xy + o, z - r * rad / wide * 0.0003 );
        }
        shadow /= float( nBlur );
      }
		` + src.slice(b);
}
export function sunSoftness(light, spread = 0.09) { const c = light.shadow.camera; light.shadow.radius = spread * (c.far - c.near) / (c.right - c.left); }

export const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export const COMMON = `uniform highp sampler2D tDepth; uniform float near, far; varying vec2 vUv;
  float zOf(vec2 u) { float d = texture2D(tDepth, u).x; return near * far / (far - d * (far - near)); } // metres in front of the camera
`;
// smooths a small picture (tAO) in one direction without crossing edges in the depth; shared with volumetric.js
export const BLUR = `uniform sampler2D tAO; uniform vec2 dir;
    float smoothAO(vec2 u) { float z = zOf(u), s = 0.0, w = 0.0; for (int i = -2; i <= 2; i++) { vec2 q = u + dir * float(i); float k = exp(-abs(zOf(q) - z) * 6.0 / (0.3 + z * 0.05)) * (i == 0 ? 1.0 : 0.8); s += texture2D(tAO, q).x * k; w += k; } return s / w; }`;
// the same for the light in the air (volumetric.js), added to the picture by whichever pass draws last on this depth
export const AIR = `uniform sampler2D tAir; uniform vec2 airDir;
    vec3 smoothAir(vec2 u) { float z = zOf(u), w = 0.0; vec3 s = vec3(0.0); for (int i = -2; i <= 2; i++) { vec2 q = u + airDir * float(i); float k = exp(-abs(zOf(q) - z) * 2.5 / (0.3 + z * 0.05)) * (i == 0 ? 1.0 : 0.8); s += texture2D(tAir, q).rgb * k; w += k; } return s / w; }`;
export function createAO({ THREE, camera }) {
  const U = { tDepth: { value: null }, near: { value: 0.25 }, far: { value: 900 } }, half = new THREE.Vector2(4, 4);
  const mk = (frag, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: COMMON + frag, uniforms: { ...U, ...uniforms }, defines, depthTest: false, depthWrite: false });
  const ao = mk(`
    uniform vec2 tan2, px; uniform float reach;
    vec3 at(vec2 u) { float z = zOf(u); return vec3((u * 2.0 - 1.0) * tan2 * z, -z); }
    void main() {
      vec3 P = at(vUv); float z = -P.z; if (z > 110.0 || z < 1.1) { gl_FragColor = vec4(1.0); return; }
      vec3 r = at(vUv + vec2(px.x, 0.0)) - P, l = P - at(vUv - vec2(px.x, 0.0)), t = at(vUv + vec2(0.0, px.y)) - P, b = P - at(vUv - vec2(0.0, px.y)); // the nearer neighbour on each side: no false slope at outlines
      vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
      float R = reach * (1.0 + z * 0.012), s = min(0.5 * R / (tan2.y * z), 0.22), turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), sum = 0.0;
      for (int i = 0; i < TAPS; i++) {
        float f = (float(i) + 0.5) / float(TAPS), a = float(i) * 2.3999632 + turn; vec2 o = vec2(cos(a) * tan2.y / tan2.x, sin(a)) * f * s;
        vec3 v = at(vUv + o) - P; float d2 = dot(v, v), c = dot(v, N) / sqrt(d2 + 1e-4);
        sum += max(0.0, c - 0.08 - 0.0012 * z) * clamp(1.0 - d2 / (R * R), 0.0, 1.0);
      }
      float o = clamp(1.0 - sum / float(TAPS) * 6.0, 0.0, 1.0); gl_FragColor = vec4(mix(o, 1.0, smoothstep(55.0, 110.0, z)));
    }`, { tan2: { value: new THREE.Vector2() }, px: { value: new THREE.Vector2() }, reach: { value: 1.1 } }, { TAPS: 8 });
  const blur = mk(BLUR + 'void main() { gl_FragColor = vec4(smoothAO(vUv)); }', { tAO: { value: null }, dir: { value: new THREE.Vector2() } });
  const mix = mk(BLUR + AIR + `uniform sampler2D tDiffuse; uniform float strength; uniform bool airOn;
    void main() { vec4 c = texture2D(tDiffuse, vUv); float a = mix(1.0, smoothAO(vUv), strength * (c.a < 0.75 ? 0.25 : 1.0)); gl_FragColor = vec4(c.rgb * mix(vec3(a), vec3(1.0), 0.1 * (1.0 - a)) + (airOn ? smoothAir(vUv) : vec3(0.0)), 1.0); } // (alpha 0.5: plants, scatter.js)`, { tDiffuse: { value: null }, tAO: { value: null }, dir: { value: new THREE.Vector2() }, strength: { value: 0.9 }, tAir: { value: null }, airDir: { value: new THREE.Vector2() }, airOn: { value: false } });
  const rt = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, format: THREE.RedFormat })), quad = new FullScreenQuad(ao);
  const pass = new Pass(); pass.scale = 0.5; pass.air = null; // air: volumetric.js's pass, drawn before this one
  pass.setSize = (w, h) => { half.set(Math.max(4, Math.round(w * pass.scale)), Math.max(4, Math.round(h * pass.scale))); for (const t of rt) t.setSize(half.x, half.y); };
  pass.set = (taps, strength = 1) => { pass.enabled = taps > 0; if (taps && ao.defines.TAPS !== taps) { ao.defines.TAPS = taps; ao.needsUpdate = true; } mix.uniforms.strength.value = strength; };
  pass.render = (renderer, write, read) => {
    U.tDepth.value = read.depthTexture; U.near.value = camera.near; U.far.value = camera.far; const t = Math.tan(camera.fov * Math.PI / 360) / camera.zoom;
    ao.uniforms.tan2.value.set(t * camera.aspect, t); ao.uniforms.px.value.set(1 / half.x, 1 / half.y);
    quad.material = ao; renderer.setRenderTarget(rt[0]); quad.render(renderer);
    blur.uniforms.tAO.value = rt[0].texture; blur.uniforms.dir.value.set(1 / half.x, 0); quad.material = blur; renderer.setRenderTarget(rt[1]); quad.render(renderer);
    mix.uniforms.tAO.value = rt[1].texture; mix.uniforms.dir.value.set(0, 1 / half.y); mix.uniforms.tDiffuse.value = read.texture; const A = pass.air?.enabled ? pass.air : null; mix.uniforms.airOn.value = !!A; if (A) { mix.uniforms.tAir.value = A.result; mix.uniforms.airDir.value.copy(A.texel); }
    quad.material = mix; renderer.setRenderTarget(pass.renderToScreen ? null : write); quad.render(renderer);
  };
  return pass;
}
