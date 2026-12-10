// Splits worker time on a tile into kernel, copy-out and collision grid. node test/profile.mjs [ix iz]
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const GAME = path.resolve(import.meta.dirname, '../../../game');
const K = await import(pathToFileURL(path.join(GAME, 'engine/kernel.js')).href);
const kw = await K.instantiateKernelWasm(fs.readFileSync(path.join(GAME, 'engine/wasm/kernels.wasm')));
const [ix, iz] = [+(process.argv[2] ?? 1), +(process.argv[3] ?? 7)];
const bytes = new Uint8Array(fs.readFileSync(path.join(GAME, 'world_test/b', `${ix}_${iz}.bin`)));
const X = kw.memory; const med = a => a.sort((x, y) => x - y)[a.length >> 1];
const tb = [], tg = [], tall = [], td = [];
for (let i = 0; i < 60; i++) {
  let t0 = performance.now(); const r = kw.build(bytes, null, K.F_MESH); const t1 = performance.now(); K.tileGrid(r, 25); const t2 = performance.now();
  kw.build(bytes, null, 0); const t3 = performance.now();
  tb.push(t1 - t0); tg.push(t2 - t1); td.push(t3 - t2);
}
console.log(`tile ${ix},${iz}: build+copy ${med(tb).toFixed(2)} ms, grid ${med(tg).toFixed(2)} ms, decode-only ${med(td).toFixed(2)} ms`);
