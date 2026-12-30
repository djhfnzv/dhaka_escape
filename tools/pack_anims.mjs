// Packs the owner's animation files (models/Animations/dhaka_animations.zip, unpacked) for the game:
//   node tools/pack_anims.mjs <folder with the *_anims.glb files>
//   -> game/assets/characters/anims/<person>.clips (66 clips each) and <ghost>.clips (Hit and Death: the ghosts' models
//      hold the rest). game/clips.js reads them.
// Same clips, about a fifth of the size: rotations as three 16-bit numbers (the fourth follows from them), and keys that a
// straight blend between their neighbours gives anyway (within TOL_R degrees or TOL_P metres) are left out.
// The file: "DKCL", the length of the JSON head, the head { bones, clips: [{ name, loop, speed, events, ..., n }], sockets },
// then for each clip its n tracks: uint16 bone * 2 + (1: a position), uint16 key count, uint16 times (1/600 s), and the
// values: int16 x y z (w >= 0), or float32 x y z (padded to 4 bytes before).
// Fixed on the way: Stretch ends with both forearms turned about 165 degrees (and the hands turned back by as much), so
// the arms would spin going back to standing. The turn is eased out while the arms come down.
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const SRC = process.argv[2], OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../game/assets/characters/anims');
if (!SRC) { console.error('usage: node tools/pack_anims.mjs <folder>'); process.exit(1); }
const TOL_R = 0.2, TOL_P = 0.0006;
const FILES = { player: 0, mufti: 0, rahim: 0, ayesha: 0, man: 0, woman: 0, shakchunni: ['Hit', 'Death'], skondhokata: ['Hit', 'Death'], chhaya: ['Hit', 'Death'] };

const read = f => { const b = fs.readFileSync(f), n = b.readUInt32LE(12); return { j: JSON.parse(b.slice(20, 20 + n)), bin: b.slice(20 + n + 8) }; };
const acc = (g, i) => { const a = g.j.accessors[i], v = g.j.bufferViews[a.bufferView], n = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type]; const [sz, get, k1] = { 5126: [4, 'readFloatLE', 1], 5122: [2, 'readInt16LE', 1 / 32767] }[a.componentType], o = (v.byteOffset || 0) + (a.byteOffset || 0), st = v.byteStride || sz * n, r = []; for (let k = 0; k < a.count; k++) r.push(Array.from({ length: n }, (_, c) => g.bin[get](o + k * st + c * sz) * k1)); return r; };
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0), norm = a => { const l = Math.hypot(...a); return a.map(x => x / l); };
function slerp(a, b, t) { let d = dot(a, b); const s = d < 0 ? -1 : 1; d = Math.min(1, Math.abs(d)); if (d > 0.9995) return norm(a.map((x, i) => x + (s * b[i] - x) * t)); const h = Math.acos(d), k = Math.sin(h); return a.map((x, i) => (Math.sin((1 - t) * h) * x + Math.sin(t * h) * s * b[i]) / k); }
const angle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(dot(a, b)))) * 180 / Math.PI;

function thin(t, v, rot) { // keep the first and last key, and split where the straight blend is furthest off
  const off = rot ? (p, q) => angle(p, q) / TOL_R : (p, q) => Math.hypot(...p.map((x, i) => x - q[i])) / TOL_P, mix = rot ? slerp : (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
  if (v.every(q => off(q, v[0]) < 1)) return [[t[0]], [v[0]]];
  const keep = new Set([0, v.length - 1]), todo = [[0, v.length - 1]];
  while (todo.length) { const [a, b] = todo.pop(); let w = 1, at = -1; for (let i = a + 1; i < b; i++) { const e = off(v[i], mix(v[a], v[b], (t[i] - t[a]) / (t[b] - t[a]))); if (e > w) { w = e; at = i; } } if (at > 0) { keep.add(at); todo.push([a, at], [at, b]); } }
  const k = [...keep].sort((a, b) => a - b); return [k.map(i => t[i]), k.map(i => v[i])];
}
function fixStretch(T) { // T: bone -> { t, v }
  for (const s of ['Left', 'Right']) for (const b of ['ForeArm', 'Hand']) { const k = Object.keys(T).find(n => new RegExp(s + b + '$').test(n)), q = T[k]; if (!q) continue; const end = q.t.at(-1), a = end - 1.5; q.v = q.v.map((x, i) => { const u = Math.min(1, Math.max(0, (q.t[i] - a) / (end - a))); return u ? slerp(x, q.v[0], u * u * (3 - 2 * u)) : x; }); }
}
fs.mkdirSync(OUT, { recursive: true }); let was = 0, now = 0;
for (const [name, only] of Object.entries(FILES)) {
  const f = path.join(SRC, name + '_anims.glb'), g = read(f), J = g.j, ex = J.scenes[0].extras, bones = [], clips = [], parts = []; let len = 0;
  const put = b => { parts.push(b); len += b.length; }, u16 = a => put(Buffer.from(new Uint16Array(a).buffer));
  for (const a of J.animations) {
    if (only && !only.includes(a.name)) continue;
    const dur = Math.max(...a.samplers.map(s => J.accessors[s.input].max[0])), rot = {}, L = [];
    for (const c of a.channels) { const s = a.samplers[c.sampler], n = J.nodes[c.target.node].name, q = { n, t: acc(g, s.input).map(x => x[0]), v: acc(g, s.output), r: c.target.path === 'rotation' }; if (c.target.path === 'scale') throw Error('scale track'); L.push(q); if (q.r) rot[n] = q; }
    if (a.name === 'Stretch') fixStretch(rot);
    for (const q of L) {
      const [t, v] = thin(q.t, q.r ? q.v.map(norm) : q.v, q.r), n = q.n.replace(/[:.]/g, ''); if (!bones.includes(n)) bones.push(n); // (names as GLTFLoader gives them)
      u16([bones.indexOf(n) * 2 + (q.r ? 0 : 1), v.length, ...t.map(x => Math.round(x * 600))]);
      if (q.r) put(Buffer.from(new Int16Array(v.flatMap(p => { const s = p[3] < 0 ? -32767 : 32767; return p.slice(0, 3).map(x => Math.round(x * s)); })).buffer));
      else { if (len % 4) u16([0]); put(Buffer.from(new Float32Array(v.flat()).buffer)); }
    }
    clips.push({ name: a.name, ...ex.clips[a.name], duration: dur, n: L.length });
  }
  let head = Buffer.from(JSON.stringify({ bones, clips, sockets: ex.sockets })); head = Buffer.concat([head, Buffer.alloc((4 - head.length % 4) % 4, 32)]);
  const h = Buffer.alloc(8); h.write('DKCL', 0); h.writeUInt32LE(head.length, 4);
  const o = path.join(OUT, name + '.clips'); fs.writeFileSync(o, Buffer.concat([h, head, ...parts])); was += fs.statSync(f).size; now += fs.statSync(o).size;
  console.log(name, clips.length, 'clips', (fs.statSync(f).size / 1024 | 0) + ' KB ->', (fs.statSync(o).size / 1024 | 0) + ' KB');
}
console.log('total', (was / 1e6).toFixed(1), 'MB ->', (now / 1e6).toFixed(1), 'MB');
