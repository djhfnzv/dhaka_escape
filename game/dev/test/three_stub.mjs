// three_stub.mjs: the few three.js classes metro.js touches, enough to build the metro in node (no rendering).
// Usage: import { THREE } from './three_stub.mjs'; createMetroAsync({ THREE, scene: null, M, roads: null, createCanvas: () => ({}) })
class Color { constructor(c = 0) { this.r = 1; this.g = 1; this.b = 1; this.hex = c; } setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; } setScalar(v) { return this.setRGB(v, v, v); } }
class Vector3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } }
class Sphere { constructor(c, r) { this.center = c; this.radius = r; } }
class BufferAttribute { constructor(array, itemSize, normalized) { this.array = array; this.itemSize = itemSize; this.normalized = !!normalized; } setUsage() { return this; } }
class BufferGeometry { constructor() { this.attributes = {}; this.index = null; this.boundingSphere = null; } setAttribute(k, a) { this.attributes[k] = a; return this; } setIndex(i) { this.index = i; return this; } dispose() {} }
class Material { constructor(o = {}) { Object.assign(this, { emissiveIntensity: 1, visible: true }, o); this.color = new Color(typeof o.color === 'number' ? o.color : 0xffffff); this.emissive = new Color(typeof o.emissive === 'number' ? o.emissive : 0); if (o.emissive instanceof Color) this.emissive = o.emissive; } clone() { return new this.constructor(this); } dispose() {} }
class Object3D { constructor() { this.visible = true; this.matrixAutoUpdate = true; this.castShadow = false; this.receiveShadow = false; this.frustumCulled = true; this.renderOrder = 0; } updateMatrix() {} }
class Mesh extends Object3D { constructor(geometry, material) { super(); this.geometry = geometry; this.material = material; } }
class InstancedMesh extends Mesh {
  constructor(geometry, material, count) { super(geometry, material); this.count = count; this.instanceMatrix = new BufferAttribute(new Float32Array(count * 16), 16); this.instanceMatrix.needsUpdate = false; }
}
class CanvasTexture { constructor(canvas) { this.image = canvas; } }
export const THREE = {
  Color, Vector3, Sphere, BufferAttribute, BufferGeometry, Mesh, InstancedMesh, CanvasTexture,
  MeshLambertMaterial: class extends Material {}, MeshBasicMaterial: class extends Material {}, MeshStandardMaterial: class extends Material {},
  SRGBColorSpace: 'srgb', DynamicDrawUsage: 35048, DoubleSide: 2, FrontSide: 0,
};
// a scene that only records what is added
export function stubScene() { const children = []; return { children, add(...o) { children.push(...o); }, remove(o) { const i = children.indexOf(o); if (i >= 0) children.splice(i, 1); } }; }
