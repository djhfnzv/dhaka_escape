// normals.js: normal maps made on the graphics card from the colour textures, once each at load, so the relief lines up
// exactly with the picture and nothing more is downloaded. Bright counts as high and dark as low (joints, cracks, gaps
// between slats), against the brightness round about, so a stain or a painted patch does not become a hill. Red brick is
// the exception: its mortar is the paler part, so there the redness is the height.
//
//   const bump = createBump({ THREE, renderer });
//   bump(material)                 gives it a normalMap by its name (LOOK), if it has a texture worth it; returns it
//   bump.from(texture, { strength, brick, size })   -> a normal map texture for the same uv
const LOOK = { // material name -> strength (brick: true for the redness rule)
  Brick: [2.4, true], GBrick: [2.2, true], OldBrick: [2.2, true], Tin: [2.4], Concrete: [1.7], Paint: [1.1], Facade: [1.4], Rail: [0.7], // roadside buildings
  Marble: [0.8], Granite: [0.5], Terrazzo: [0.2], RedTile: [1.6], ShrineTile: [1.1], Mosaic: [1.3], Plaster: [1.5], Pink: [1.3], Fairface: [1.6], Assembly: [1.8],
  Terracotta: [1.7], Paver: [2.4], Apron: [1.5], Tarmac: [1.4], LotPave: [1.4], Soffit: [1.5], LotusWall: [1.5], Grille: [1.6], Gate: [1.5], Corten: [1.5], Silk: [0.6], Soil: [1.5],
};
export function createBump({ THREE, renderer }) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { t: { value: null }, e: { value: new THREE.Vector2() }, k: { value: 1 }, brick: { value: 0 } }, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vU; void main() { vU = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D t; uniform vec2 e; uniform float k, brick; varying vec2 vU;
      float raw(vec4 c) { vec3 q = sqrt(c.rgb); return mix(dot(q, vec3(0.30, 0.59, 0.11)), clamp((q.r - q.g) * 3.0, 0.0, 0.7), brick); }
      float h(vec2 u) { return raw(texture2D(t, u)) - raw(textureLod(t, u, 5.0)) * 0.6; }
      void main() {
        float a = h(vU + vec2(-e.x, -e.y)), b = h(vU + vec2(0.0, -e.y)), c = h(vU + vec2(e.x, -e.y)), d = h(vU + vec2(-e.x, 0.0)), f = h(vU + vec2(e.x, 0.0)), g = h(vU + vec2(-e.x, e.y)), i = h(vU + vec2(0.0, e.y)), j = h(vU + e);
        vec2 s = vec2((c + 2.0 * f + j) - (a + 2.0 * d + g), (g + 2.0 * i + j) - (a + 2.0 * b + c)) * 0.9 * k; // Sobel
        s *= min(1.0, 1.6 / max(length(s), 0.001)); // no edge steeper than about 58 degrees
        gl_FragColor = vec4(normalize(vec3(-s, 1.0)) * 0.5 + 0.5, 1.0);
      }`,
  });
  const scene = new THREE.Scene(), cam = new THREE.Camera(); { const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); q.frustumCulled = false; scene.add(q); }
  const cache = new Map();
  function from(tex, { strength = 1, brick = false, size = 1024 } = {}) {
    const im = tex?.image, W = im?.width || im?.videoWidth, H = im?.height; if (!W || !H) return null;
    const key = (tex.name || tex.uuid) + W + 'x' + H + strength + brick; if (cache.has(key)) return cache.get(key); // (many monuments carry the same marble)
    const f = Math.min(1, size / Math.max(W, H)), w = Math.max(4, Math.round(W * f)), h = Math.max(4, Math.round(H * f));
    const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: tex.wrapS, wrapT: tex.wrapT, anisotropy: 4 });
    mat.uniforms.t.value = tex; mat.uniforms.e.value.set(1 / w, 1 / h); mat.uniforms.k.value = strength; mat.uniforms.brick.value = brick ? 1 : 0;
    const old = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(old); mat.uniforms.t.value = null;
    cache.set(key, rt.texture); return rt.texture;
  }
  const made = [];
  const bump = m => {
    const L = LOOK[m.name]; if (!L || !m.map || m.normalMap) return m;
    const n = from(m.map, { strength: L[0], brick: !!L[1] }); if (!n) return m;
    n.channel = m.map.channel; m.userData.bump = n; made.push(m); if (bump.on) { m.normalMap = n; m.needsUpdate = true; } return m;
  };
  bump.on = true; bump.from = from;
  bump.set = on => { if (on === bump.on) return; bump.on = on; for (const m of made) { m.normalMap = on ? m.userData.bump : null; m.needsUpdate = true; } };
  return bump;
}
