// pbr.js: photographed PBR surfaces (CC0 Poly Haven and ambientCG, assets/textures/) as fine detail on the game's own
// textures. Each set's colour, normal and roughness pictures are packed into one on the graphics card, so a surface gets
// all three from a single extra read:  r, g: the normal's slope   b: roughness   a: brightness against its average / 2
//
//   const pbr = createPBR({ THREE, renderer, loader });
//   pbr.pack('asphalt_worn')                       { value: texture }, filled in when its pictures have loaded
//   pbr.detail(material, 'concrete', { scale, tone, bump, rough })   adds the set to a MeshStandardMaterial with a map
export function createPBR({ THREE, renderer, loader }) {
  const mat = new THREE.ShaderMaterial({ uniforms: { c: { value: null }, n: { value: null }, r: { value: null } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    vertexShader: 'varying vec2 vU; void main() { vU = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D c, n, r; varying vec2 vU; void main() { vec3 k = vec3(0.3, 0.59, 0.11); float avg = dot(textureLod(c, vU, 7.0).rgb, k); gl_FragColor = vec4(texture2D(n, vU).xy, texture2D(r, vU).g, clamp(dot(texture2D(c, vU).rgb, k) / max(avg, 0.01) * 0.5, 0.0, 1.0)); }' });
  const scene = new THREE.Scene(), cam = new THREE.Camera(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false; scene.add(quad);
  const flat = new THREE.DataTexture(new Uint8Array([128, 128, 230, 128]), 1, 1); flat.needsUpdate = true;
  const packs = new Map();
  function pack(name) {
    if (packs.has(name)) return packs.get(name); const U = { value: flat }; packs.set(name, U);
    Promise.all(['color', 'normal', 'rough'].map(f => loader.loadAsync(`assets/textures/${name}/${f}.jpg`))).then(T => {
      for (const t of T) { t.wrapS = t.wrapT = THREE.RepeatWrapping; } T[0].colorSpace = THREE.SRGBColorSpace;
      const rt = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 });
      mat.uniforms.c.value = T[0]; mat.uniforms.n.value = T[1]; mat.uniforms.r.value = T[2]; const old = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(old);
      for (const t of T) t.dispose(); U.value = rt.texture;
    }).catch(e => console.warn('pbr: ' + name + ' unavailable', e));
    return U;
  }
  function detail(m, name, { scale = 1, tone = 0.6, bump = 0.8, rough = 0.8 } = {}) {
    const U = pack(name), prev = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m), K = { value: new THREE.Vector4(scale, tone, bump, rough) };
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r); sh.uniforms.pbrT = U; sh.uniforms.pbrK = K;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D pbrT; uniform vec4 pbrK; vec4 pbrD;')
        .replace('#include <map_fragment>', '#include <map_fragment>\npbrD = texture2D(pbrT, vMapUv * pbrK.x); diffuseColor.rgb *= mix(1.0, pbrD.a * 2.0, pbrK.y);')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, pbrD.b, pbrK.w);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n#ifdef USE_NORMALMAP_TANGENTSPACE\nnormal = normalize(normal + (tbn[0] * (pbrD.x * 2.0 - 1.0) + tbn[1] * (pbrD.y * 2.0 - 1.0)) * pbrK.z);\n#endif');
    };
    m.customProgramCacheKey = () => 'pbrDetail'; m.needsUpdate = true; return m;
  }
  // the building and monument materials by name: which set, and how strongly
  const BY = { Paint: ['plaster_painted', { scale: 1.3, tone: 0.45, bump: 0.6, rough: 0.7 }], Concrete: ['concrete_stained', { scale: 1.2, tone: 0.5, bump: 0.7, rough: 0.8 }], Brick: ['concrete', { scale: 1.7, tone: 0.4, bump: 0.6, rough: 0.6 }], Tin: ['tin_green_rust', { scale: 1, tone: 0.3, bump: 0.25, rough: 0.7 }],
    Fairface: ['concrete', { scale: 1.2, tone: 0.5, bump: 0.6, rough: 0.7 }], Assembly: ['concrete', { scale: 1.2, tone: 0.5, bump: 0.6, rough: 0.7 }], Plaster: ['plaster_painted', { scale: 1.3, tone: 0.4, bump: 0.5, rough: 0.6 }], Pink: ['plaster_painted', { scale: 1.3, tone: 0.4, bump: 0.5, rough: 0.6 }],
    GBrick: ['concrete', { scale: 1.7, tone: 0.4, bump: 0.5, rough: 0.6 }], OldBrick: ['concrete_stained', { scale: 1.5, tone: 0.6, bump: 0.7, rough: 0.7 }], Tarmac: ['asphalt_fresh', { scale: 1, tone: 0.6, bump: 0.8, rough: 0.8 }], LotPave: ['asphalt_fresh', { scale: 1, tone: 0.6, bump: 0.8, rough: 0.8 }], Paver: ['concrete', { scale: 1.4, tone: 0.4, bump: 0.5, rough: 0.7 }] };
  const auto = m => { const B = BY[m.name]; return B && m.map && m.isMeshStandardMaterial ? detail(m, B[0], B[1]) : m; };
  return { pack, detail, auto };
}
