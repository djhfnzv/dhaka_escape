// Runs game/engine/geom.worker.js in node with stubbed worker globals: WASM first, then with the .wasm blocked (JS
// fallback). Each reply's transfer list goes through structuredClone, which rejects duplicate or shared buffers.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const GAME = path.resolve(import.meta.dirname, '../../../game');
let blockWasm = false;
globalThis.fetch = async url => {
  const u = String(url);
  if (u.endsWith('.wasm') && blockWasm) return new Response('no', { status: 404 });
  const buf = fs.readFileSync(u.startsWith('file:') ? new URL(u) : path.join(GAME, u));
  return new Response(buf, { headers: { 'Content-Type': u.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } });
};
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  FAIL', m); } };
const tile = name => { const b = fs.readFileSync(path.join(GAME, 'world_test/b', name)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

async function run(label, v) {
  const replies = [];
  let wake = null;
  globalThis.self = globalThis;
  globalThis.postMessage = (msg, transfer = []) => { const copy = structuredClone(msg, { transfer }); replies.push(copy); wake && wake(); };
  await import(pathToFileURL(path.join(GAME, 'engine/geom.worker.js')).href + '?v=' + v);
  const next = async () => { while (!replies.length) await new Promise(r => (wake = r)); return replies.shift(); };
  const ready = await next();
  const send = m => self.onmessage({ data: m });
  send({ type: 'tile', id: 1, buf: tile('1_7.bin'), variants: true, phase: 'all' });
  const a = await next();
  send({ type: 'tile', id: 2, buf: tile('2_-1.bin'), variants: true, phase: 'collide' });
  const b = await next();
  const mask = new Uint8Array(b.res.n); mask[0] = 1; mask[5] = 1;
  send({ type: 'mesh', id: 2, mask });
  const c = await next();
  send({ type: 'rings', id: 3, buf: tile('-1_7.bin'), variants: true });
  const d = await next();
  send({ type: 'mesh', id: 99, mask: null });
  const e = await next();
  ok(a.type === 'tile' && a.groups && a.groups.length === 5 && a.res.n === 2134 && a.grid.items.length >= a.res.n, label + ' tile/all');
  ok(b.type === 'tile' && !b.groups && c.type === 'mesh' && c.groups.length === 5, label + ' collide + mesh');
  ok(d.type === 'rings' && d.res.n === 1101, label + ' rings');
  ok(!!e.error, label + ' error reply for an unknown kept tile');
  const tris = r => r.groups.reduce((s, g) => s + g.count / 3, 0);
  console.log(`  ${label}: ready ${JSON.stringify(ready)}; Old Dhaka tile ${tris(a).toLocaleString()} triangles in ${a.ms.toFixed(1)} ms; two-phase Kawran Bazar ${(b.ms + c.ms).toFixed(1)} ms; transfers valid`);
  return { ready, a, c };
}
console.log('\n== geom.worker.js');
const W = await run('WASM', 1);
blockWasm = true;
const J = await run('JS fallback', 2);
ok(W.ready.wasm === true && J.ready.wasm === false && !!J.ready.error, 'modes');
const same = (x, y) => Buffer.compare(Buffer.from(x.buffer, x.byteOffset, x.byteLength), Buffer.from(y.buffer, y.byteOffset, y.byteLength)) === 0;
ok(W.a.groups.every((g, i) => same(g.position, J.a.groups[i].position) && same(g.color, J.a.groups[i].color)), 'WASM and JS workers agree');
ok(W.c.groups.every((g, i) => same(g.position, J.c.groups[i].position)), 'WASM and JS workers agree with a mask');
console.log(fails ? `\n${fails} FAILURE(S)` : '\nALL WORKER TESTS PASSED');
process.exitCode = fails ? 1 : 0;
