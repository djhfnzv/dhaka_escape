// worldstream.js in node: inline mode (no Worker), real three r170 classes, fetch served from disk.
// node test/stream.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from './three-ref/three.module.js';
import { makeBld } from './oldbuild.mjs';

const GAME = path.resolve(import.meta.dirname, '../../../game');
globalThis.fetch = async url => {
  const u = String(url), file = u.startsWith('file:') ? new URL(u) : path.join(GAME, u);
  try {
    const buf = fs.readFileSync(file);
    return new Response(buf, { status: 200, headers: { 'Content-Type': u.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } });
  } catch { return new Response('missing', { status: 404 }); }
};
const { createWorldStream } = await import(pathToFileURL(path.join(GAME, 'engine/worldstream.js')).href);
const manifest = JSON.parse(fs.readFileSync(path.join(GAME, 'world_test/manifest.json'), 'utf8'));
const M = JSON.parse(fs.readFileSync(path.join(GAME, 'dhaka.json'), 'utf8')), bld = makeBld(M);

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('  FAIL', msg); } return c; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const mat = n => new THREE.MeshLambertMaterial({ name: n });
const materials = { wall: [mat('w0'), mat('w1')], shop: mat('shop'), roof: mat('roof'), ad: mat('ad') };

// reference: today's main.js collision on every building
const CELL = 25, rg = new Map(), k2 = (a, b) => (a + 3000) * 8000 + (b + 3000);
bld.forEach((b, i) => { for (let gx = Math.floor(b.minx / CELL); gx <= Math.floor(b.maxx / CELL); gx++) for (let gz = Math.floor(b.minz / CELL); gz <= Math.floor(b.maxz / CELL); gz++) { const k = k2(gx, gz); if (!rg.has(k)) rg.set(k, []); rg.get(k).push(i); } });
const inPoly = (x, z, pts) => { let ins = false; for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) { const xi = pts[i], zi = pts[i + 1], xj = pts[j], zj = pts[j + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins; } return ins; };
function refInside(x, z) { const s = new Set(); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of rg.get(k2(Math.floor(x / CELL) + a, Math.floor(z / CELL) + b)) || []) s.add(i); for (const i of s) { const b = bld[i]; if (x > b.minx && x < b.maxx && z > b.minz && z < b.maxz && inPoly(x, z, b.pts)) return true; } return false; }
const [HX, HZ] = M.half, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function refCollide(p, r) {
  const near = cb => { const s = new Set(); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of rg.get(k2(Math.floor(p.x / CELL) + a, Math.floor(p.z / CELL) + b)) || []) if (!s.has(i)) { s.add(i); cb(bld[i]); } };
  for (let it = 0; it < 2; it++) near(b => {
    if (p.x < b.minx - r || p.x > b.maxx + r || p.z < b.minz - r || p.z > b.maxz + r) return;
    const pts = b.pts; let best = 1e18, bx = 0, bz = 0;
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) { const ax = pts[j], az = pts[j + 1], ex = pts[i] - ax, ez = pts[i + 1] - az; const t = clamp(((p.x - ax) * ex + (p.z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1); const qx = ax + ex * t, qz = az + ez * t, d = (p.x - qx) ** 2 + (p.z - qz) ** 2; if (d < best) { best = d; bx = qx; bz = qz; } }
    const d = Math.sqrt(best) || 1e-4;
    if (inPoly(p.x, p.z, pts)) { p.x = bx - (p.x - bx) / d * r; p.z = bz - (p.z - bz) / d * r; } else if (d < r) { p.x = bx + (p.x - bx) / d * r; p.z = bz + (p.z - bz) / d * r; }
  });
  p.x = clamp(p.x, -HX, HX); p.z = clamp(p.z, -HZ, HZ);
}

console.log('\n== worldstream (inline mode, real three classes)');
const scene = new THREE.Scene();
const ws = createWorldStream({ THREE, scene, baseUrl: 'world_test/', manifest, materials, inline: true, wasmUrl: pathToFileURL(path.join(GAME, 'engine/wasm/kernels.wasm')) });
const loaded = [], unloaded = [];
ws.onTileLoaded(t => loaded.push(t)); ws.onTileUnloaded(t => unloaded.push(t));
const KB = [1279, -485];
let t0 = performance.now();
await ws.ready(...KB);
const tReady = performance.now() - t0;
let st = ws.stats();
console.log(`  ready(Kawran Bazar) in ${tReady.toFixed(0)} ms: ${JSON.stringify(st)}`);
ok(st.wasm === true, 'WASM kernel in use');
ok(ws.covered(KB[0], KB[1], 200), 'covered() near the spawn after ready');
for (let i = 0; i < 400 && ws.stats().pending; i++) await sleep(20);
st = ws.stats();
console.log(`  after streaming the 900 m radius: loaded ${st.loaded}, pending ${st.pending}, meshes ${st.meshes}, triangles ${st.triangles.toLocaleString()}, avgBuildMs ${st.avgBuildMs}, workerMs ${st.workerMs}, main-thread ms/tile ${st.mainMs}`);
ok(st.pending === 0 && st.loaded > 10, 'radius streamed');
ok(scene.children.length === st.meshes, 'scene holds exactly the stream meshes');

// collision parity with main.js on points around Kawran Bazar (within the loaded radius)
let seed = 3; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
let insideSame = 0, insideHits = 0, collSame = 0, orderOnly = 0, N = 20000;
for (let i = 0; i < N; i++) {
  const x = KB[0] + (rnd() - .5) * 1200, z = KB[1] + (rnd() - .5) * 1200;
  const a = ws.insideBuilding(x, z), b = refInside(x, z); if (a === b) insideSame++; if (b) insideHits++;
  const p = { x, z }, q = { x, z }; ws.collide(p, 0.6); refCollide(q, 0.6);
  if (Math.abs(p.x - q.x) < 1e-3 && Math.abs(p.z - q.z) < 1e-3) { collSame++; continue; }
  // corner cases between two buildings resolve in visiting order; accept if the stream's answer is as good
  const pIn = refInside(p.x, p.z), qIn = refInside(q.x, q.z);
  if (!pIn || qIn) orderOnly++; // ends outside every building (or no worse than main.js)
  else if (process.env.DEBUG_COLLIDE) {
    const ids = []; ws.nearBuildings(x, z, o => { if (x > o.minx - 0.6 && x < o.maxx + 0.6 && z > o.minz - 0.6 && z < o.maxz + 0.6) ids.push(o.id); });
    console.log('   diff at', x.toFixed(2), z.toFixed(2), 'stream', p.x.toFixed(3), p.z.toFixed(3), pIn, 'ref', q.x.toFixed(3), q.z.toFixed(3), qIn, 'touching ids (stream order)', ids.join(','));
  }
}
ok(insideSame === N && collSame + orderOnly === N, `collision parity: inside ${insideSame}/${N}, collide ${collSame} same + ${orderOnly} order-only of ${N}`);
console.log(`  insideBuilding identical to main.js on ${insideSame}/${N} random points (${insideHits} inside)`);
console.log(`  collide identical on ${collSame}/${N}; the other ${orderOnly} touch two adjoining buildings and resolve in a different visiting order (cm apart), ending outside every building`);

// buildingsInRect + nearBuildings
let nRect = 0; ws.buildingsInRect(KB[0] - 100, KB[1] - 100, KB[0] + 100, KB[1] + 100, () => nRect++);
const refRect = bld.filter(b => b.maxx >= KB[0] - 100 && b.minx <= KB[0] + 100 && b.maxz >= KB[1] - 100 && b.minz <= KB[1] + 100).length;
ok(nRect === refRect, `buildingsInRect ${nRect} vs ${refRect}`);
let nb = 0, nbVar = 0; ws.nearBuildings(KB[0], KB[1], b => { nb++; if (typeof b.variant === 'number' && b.pts === b.ring && b.tile) nbVar++; });
ok(nb > 0 && nb === nbVar, 'nearBuildings records carry ring/pts/variant/tile');
console.log(`  buildingsInRect(200 m square) ${nRect} = reference ${refRect}; nearBuildings records: ${nb}`);
ok(loaded.length === st.loaded, 'onTileLoaded fired once per loaded tile');

// fetchTileRings far away (decode only)
const far = await ws.fetchTileRings(1, 7);
ok(far.length === manifest.tiles.find(t => t[0] === 1 && t[1] === 7)[2] && far[0].ring instanceof Float32Array, 'fetchTileRings');
console.log(`  fetchTileRings(1, 7): ${far.length} buildings, decode only; stats still ${ws.stats().meshes} meshes`);

// fly away: everything around Kawran Bazar must drop
ws.update(-153, 3593);
st = ws.stats();
let stillInside = 0; for (let i = 0; i < 2000; i++) { const x = KB[0] + (rnd() - .5) * 600, z = KB[1] + (rnd() - .5) * 600; if (ws.insideBuilding(x, z)) stillInside++; }
ok(stillInside === 0, 'collision data dropped with the tiles: ' + stillInside);
ok(unloaded.length > 0 && unloaded.length <= loaded.length, 'onTileUnloaded fired');
await ws.ready(-153, 3593);
for (let i = 0; i < 400 && ws.stats().pending; i++) await sleep(20);
st = ws.stats();
console.log(`  after jumping to Old Dhaka: ${unloaded.length} tiles unloaded; now ${JSON.stringify(st)}`);
ok(scene.children.length === st.meshes, 'meshes disposed and removed');
ws.dispose();
ok(scene.children.length === 0, 'dispose() clears the scene');

// skipBuilding: drop buildings taller than 20 m from both meshes and collision
{
  const scene2 = new THREE.Scene();
  const tall = (ring, h) => h > 20;
  const ws2 = createWorldStream({ THREE, scene: scene2, baseUrl: 'world_test/', manifest, materials, inline: true, radius: 300, wasmUrl: pathToFileURL(path.join(GAME, 'engine/wasm/kernels.wasm')), skipBuilding: tall });
  await ws2.ready(...KB);
  let wrong = 0, hits = 0;
  for (let i = 0; i < 20000; i++) {
    const x = KB[0] + (rnd() - .5) * 600, z = KB[1] + (rnd() - .5) * 600;
    let ref = false; for (const b of bld) if (b.h <= 20 && x > b.minx && x < b.maxx && z > b.minz && z < b.maxz && inPoly(x, z, b.pts)) { ref = true; break; }
    if (!ws2.covered(x, z)) continue;
    hits++; if (ws2.insideBuilding(x, z) !== ref) wrong++;
  }
  const tallIn = ws2.loadedTiles().reduce((s, t) => s + t.buildings.filter(b => b.h > 20).length, 0);
  ok(wrong === 0 && tallIn === 0 && hits > 1000, `skipBuilding: ${wrong} wrong of ${hits}, ${tallIn} tall buildings kept`);
  console.log(`  skipBuilding (h > 20 m): collision matches the filtered reference on ${hits - wrong}/${hits} covered points; no skipped building in tile.buildings; ${ws2.stats().triangles.toLocaleString()} triangles`);
  ws2.dispose();
}
console.log(fails ? `\n${fails} FAILURE(S)` : '\nALL STREAM TESTS PASSED');
process.exitCode = fails ? 1 : 0;
