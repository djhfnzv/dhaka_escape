// The kernels on the real pipeline output (game/world): every manifest tile decodes, WASM and JS give byte-identical
// output (variants on), variant shares, and worker timings on the densest tiles. node test/realworld.test.mjs [world]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const GAME = path.resolve(import.meta.dirname, '../../../game'), W = path.join(GAME, process.argv[2] || 'world');
const K = await import(pathToFileURL(path.join(GAME, 'engine/kernel.js')).href);
const { kernelJS, instantiateKernelWasm, tileGrid, F_MESH, GROUPS } = K;
const kw = await instantiateKernelWasm(fs.readFileSync(path.join(GAME, 'engine/wasm/kernels.wasm')));
const man = JSON.parse(fs.readFileSync(path.join(W, 'manifest.json'), 'utf8'));
const file = (ix, iz) => path.join(W, man.buildings.replace('{ix}', ix).replace('{iz}', iz));
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('  FAIL', m); } };
const same = (a, b) => a === b || (a && b && a.byteLength === b.byteLength && Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0);
const tris = r => r.groups.reduce((s, g) => s + g.count / 3, 0);

console.log(`\n== real world data: ${W}`);
let nB = 0, nT = 0, cw = 0, shed = 0, mosque = 0, withSt = 0, tri = 0, sizeOK = 0, countOK = 0, maxK = 0;
const variants = [0, 0, 0];
const timing = [];
for (const [ix, iz, count, bytes] of man.tiles) {
  const buf = new Uint8Array(fs.readFileSync(file(ix, iz)));
  if (buf.length === bytes) sizeOK++;
  const a = kw.build(buf, null, F_MESH), b = kernelJS.build(buf, null, F_MESH);
  if (a.n === count) countOK++;
  let diff = null;
  for (const k of ['rings', 'ringOff', 'meta', 'ids', 'info']) if (!same(a[k], b[k])) diff = diff || k;
  for (let g = 0; g < 5 && !diff; g++) for (const k of ['position', 'normal', 'uv', 'color', 'bounds']) if (!same(a.groups[g][k], b.groups[g][k])) { diff = GROUPS[g] + '.' + k; break; }
  ok(!diff && a.roofTris === b.roofTris, `tile ${ix},${iz}: WASM and JS differ in ${diff}`);
  for (let i = 0; i < a.n; i++) {
    const inf = a.info[i]; variants[inf >>> 16]++; if (inf & 2) shed++; if (inf & 1) mosque++; if ((inf >>> 8) & 255) withSt++;
    const r = a.rings.subarray(a.ringOff[i] * 2, a.ringOff[i + 1] * 2), k = r.length / 2; maxK = Math.max(maxK, k);
    let ar = 0; for (let q = 0; q < k; q++) { const j = (q + 1) % k; ar += r[q * 2] * r[j * 2 + 1] - r[j * 2] * r[q * 2 + 1]; } if (ar <= 1e-6) cw++;
  }
  nB += a.n; nT++; tri += tris(a);
  timing.push([a.n, ix, iz, buf]);
}
ok(sizeOK === nT && countOK === nT, `manifest byte sizes ${sizeOK}/${nT}, building counts ${countOK}/${nT}`);
ok(cw === nB, `clockwise rings ${cw}/${nB}`);
console.log(`  ${nT} tiles, ${nB.toLocaleString()} buildings: manifest sizes and counts match; all rings clockwise after decoding; up to ${maxK} vertices`);
console.log(`  WASM and JS byte-identical on every tile (rings, meta, ids, info, all 5 groups' positions, normals, uvs, colours, bounds)`);
console.log(`  flags: ${mosque} mosques, ${shed.toLocaleString()} sheds/kiosks, ${withSt.toLocaleString()} with a storeys hint; variants: ${variants[1].toLocaleString()} unfinished, ${variants[2].toLocaleString()} collapsed (${(variants[1] / nB * 100).toFixed(1)}% / ${(variants[2] / nB * 100).toFixed(1)}% of all)`);
console.log(`  ${Math.round(tri).toLocaleString()} triangles city-wide`);
ok(variants[1] > 0 && variants[2] > 0, 'both variants occur');

const work = (kern, b) => { const r = kern.build(b, null, F_MESH); tileGrid(r, 25); return r; };
const time = (kern, b, reps = 30) => { for (let i = 0; i < 5; i++) work(kern, b); const t = []; for (let i = 0; i < reps; i++) { const t0 = performance.now(); work(kern, b); t.push(performance.now() - t0); } t.sort((x, y) => x - y); return [t[t.length >> 1], t[Math.floor(t.length * 0.9)]]; };
console.log('  densest tiles, worker work (kernel + copy-out + collision grid), median (p90):');
for (const [n, ix, iz, b] of timing.sort((x, y) => y[0] - x[0]).slice(0, 4)) {
  const r = kw.build(b, null, F_MESH), [wm, wp] = time(kw, b), [jm, jp] = time(kernelJS, b);
  console.log(`    (${ix},${iz}) ${n} buildings, ${Math.round(tris(r)).toLocaleString()} triangles: WASM ${wm.toFixed(1)} ms (${wp.toFixed(1)}) | JS ${jm.toFixed(1)} ms (${jp.toFixed(1)})`);
}
const od = timing.filter(([, ix, iz]) => Math.hypot((ix + .5) * 500 + 153, (iz + .5) * 500 - 3593) < 1200).sort((x, y) => y[0] - x[0])[0];
if (od) { const [wm, wp] = time(kw, od[3]); console.log(`    densest Old Dhaka tile (${od[1]},${od[2]}) ${od[0]} buildings: WASM ${wm.toFixed(1)} ms (p90 ${wp.toFixed(1)})`); ok(wm < 15, 'WASM under 15 ms on the dense Old Dhaka tile'); }
let tw = 0, tj = 0; for (const [, , , b] of timing) { let t0 = performance.now(); work(kw, b); tw += performance.now() - t0; t0 = performance.now(); work(kernelJS, b); tj += performance.now() - t0; }
console.log(`  all ${nT} tiles once: WASM ${Math.round(tw)} ms, JS ${Math.round(tj)} ms (mean ${(tw / nT).toFixed(2)} / ${(tj / nT).toFixed(2)} ms)`);
console.log(fails ? `\n${fails} FAILURE(S)` : '\nREAL WORLD TESTS PASSED');
process.exitCode = fails ? 1 : 0;
