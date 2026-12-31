// Takes named mesh nodes out of a .glb, with the vertex data only they use.
//   node tools/strip_mesh.mjs in.glb out.glb Cabin [more names]
// The bus rig carries a copy of the interior that the game hides (it shows assets/vehicles/bus_cabin.glb instead):
//   node tools/strip_mesh.mjs game/assets/rigged/vehicles/bus_rig.glb game/assets/rigged/vehicles/bus_rig.glb Cabin
import fs from 'node:fs';
const [src, dst, ...names] = process.argv.slice(2), b = fs.readFileSync(src), jl = b.readUInt32LE(12), J = JSON.parse(b.subarray(20, 20 + jl).toString()), bin = b.subarray(28 + jl);
const gone = J.nodes.filter(n => names.includes(n.name) && n.mesh != null); if (gone.length !== names.length) throw new Error('not found: ' + names);
for (const n of gone) { delete n.mesh; delete n.skin; }
// the empty nodes stay, so that every other index stays right; meshes, accessors and buffer views are renumbered
const pack = (list, used) => { const map = new Map(), out = []; list.forEach((v, i) => { if (used.has(i)) { map.set(i, out.length); out.push(v); } }); return [out, map]; };
let map; [J.meshes, map] = pack(J.meshes, new Set(J.nodes.filter(n => n.mesh != null).map(n => n.mesh))); for (const n of J.nodes) if (n.mesh != null) n.mesh = map.get(n.mesh);
const prims = J.meshes.flatMap(m => m.primitives), acc = new Set(), each = f => {
  for (const p of prims) { for (const k in p.attributes) p.attributes[k] = f(p.attributes[k]); if (p.indices != null) p.indices = f(p.indices); for (const t of p.targets || []) for (const k in t) t[k] = f(t[k]); }
  for (const s of J.skins || []) if (s.inverseBindMatrices != null) s.inverseBindMatrices = f(s.inverseBindMatrices);
  for (const a of J.animations || []) for (const s of a.samplers) { s.input = f(s.input); s.output = f(s.output); }
};
each(i => (acc.add(i), i)); [J.accessors, map] = pack(J.accessors, acc); each(i => map.get(i));
if (J.accessors.some(a => a.sparse)) throw new Error('sparse accessors are not handled');
const views = new Set(J.accessors.map(a => a.bufferView).filter(v => v != null)); for (const i of J.images || []) if (i.bufferView != null) views.add(i.bufferView);
[J.bufferViews, map] = pack(J.bufferViews, views); for (const a of [...J.accessors, ...(J.images || [])]) if (a.bufferView != null) a.bufferView = map.get(a.bufferView);
const parts = []; let o = 0; for (const v of J.bufferViews) { const d = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), pad = (4 - d.length % 4) % 4; v.byteOffset = o; parts.push(d, Buffer.alloc(pad)); o += d.length + pad; }
J.buffers[0].byteLength = o; let j = Buffer.from(JSON.stringify(J)); j = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 32)]);
const h = Buffer.alloc(20), h2 = Buffer.alloc(8); h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + j.length + o, 8); h.writeUInt32LE(j.length, 12); h.write('JSON', 16); h2.writeUInt32LE(o, 0); h2.write('BIN\0', 4);
fs.writeFileSync(dst, Buffer.concat([h, j, h2, ...parts])); console.log(dst, b.length, '->', 28 + j.length + o);
