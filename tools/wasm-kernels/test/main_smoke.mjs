// Smoke test for the main.js integration, against the real game/world data: the same stream calls main.js makes
// at load (ready() per story spot, then the spawn area), with main.js's afterBuildings() bucket logic and loot placement
// copied verbatim. Inline mode (one thread), so times are an upper bound for the 4-worker browser case.
// node test/main_smoke.mjs [world]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from './three-ref/three.module.js';

const GAME = path.resolve(import.meta.dirname, '../../../game'), W = (process.argv[2] || 'world') + '/';
globalThis.fetch = async url => {
  const u = String(url);
  try { return new Response(fs.readFileSync(u.startsWith('file:') ? new URL(u) : path.join(GAME, u)), { headers: { 'Content-Type': u.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } }); }
  catch { return new Response('missing', { status: 404 }); }
};
const { createWorldStream } = await import(pathToFileURL(path.join(GAME, 'engine/worldstream.js')).href);
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('  FAIL', m); } };
const T0 = performance.now();
const MAN = JSON.parse(fs.readFileSync(path.join(GAME, W, 'manifest.json'), 'utf8'));
const M = JSON.parse(fs.readFileSync(path.join(GAME, W, MAN.base || 'base.json'), 'utf8'));
console.log(`\n== main.js integration smoke (${W}): ${MAN.tiles.length} tiles, ${MAN.tiles.reduce((s, t) => s + t[2], 0).toLocaleString()} buildings, base.json parsed in ${Math.round(performance.now() - T0)} ms`);
ok(!M.buildings && M.spots && M.pois && M.roads, 'base.json has the non-building fields only');

const scene = new THREE.Scene(), mat = new THREE.MeshLambertMaterial();
const world = createWorldStream({ THREE, scene, baseUrl: W, manifest: MAN, materials: { wall: [mat, mat], shop: mat, roof: mat, ad: mat }, inline: true,
  wasmUrl: pathToFileURL(path.join(GAME, 'engine/wasm/kernels.wasm')), skipBuilding: () => false });
const insideBuilding = (x, z) => world.insideBuilding(x, z), collide = (p, r) => world.collide(p, r);
const inPoly = (x, z, pts) => { let ins = false; for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) { const xi = pts[i], zi = pts[i + 1], xj = pts[j], zj = pts[j + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins; } return ins; };
const waterPolys = M.water.map(f => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < f.length; i += 2) { a = Math.min(a, f[i]); b = Math.max(b, f[i]); c = Math.min(c, f[i + 1]); d = Math.max(d, f[i + 1]); } return { pts: f, minx: a, maxx: b, minz: c, maxz: d }; });
const inWater = (x, z) => waterPolys.some(w => x > w.minx && x < w.maxx && z > w.minz && z < w.maxz && inPoly(x, z, w.pts));
function freeSpot(x, z, r) { const p = { x, z }; for (let i = 0; i < 4; i++) collide(p, r); return insideBuilding(p.x, p.z) ? null : p; }
const k2 = (ix, iz) => (ix + 3000) * 8000 + (iz + 3000);

// ---- copied from main.js (buildings section)
const BT = world.tileSize, lazyBuckets = new Map();
const tileDone = (ix, iz) => world.covered((ix + 0.5) * BT, (iz + 0.5) * BT, BT / 2);
function afterBuildings(x, z, fn) {
  if (world.covered(x, z)) { fn(); return; } // every tile within ~150 m of (x, z) is built (or has no buildings)
  const k = k2(Math.floor(x / BT), Math.floor(z / BT)); let list = lazyBuckets.get(k); if (!list) lazyBuckets.set(k, list = []); list.push({ x, z, fn });
}
let bucketMs = 0, bucketMax = 0;
world.onTileLoaded(tile => {
  const t0 = performance.now();
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const k = k2(tile.ix + a, tile.iz + b), list = lazyBuckets.get(k);
    if (!list) continue;
    if (tileDone(tile.ix + a, tile.iz + b)) { lazyBuckets.delete(k); for (const it of list) it.fn(); continue; } // whole 3x3: all at once
    let n = 0; for (const it of list) { if (world.covered(it.x, it.z)) it.fn(); else list[n++] = it; } // near the load edge: one by one
    list.length = n; if (!n) lazyBuckets.delete(k);
  }
  const dt = performance.now() - t0; bucketMs += dt; bucketMax = Math.max(bucketMax, dt);
});
// ---- loot as main.js builds it
const loot = [];
for (const [x0, z0, k] of M.pois) if (!inWater(x0, z0)) loot.push({ x: x0, z: z0, x0, z0, k, placed: false, gone: false });
const placeLoot = i => { const l = loot[i]; if (l.placed) return; const p = freeSpot(l.x0, l.z0, 1.0); l.placed = true; if (!p || inWater(p.x, p.z)) l.gone = true; else { l.x = p.x; l.z = p.z; } };
let t0 = performance.now();
loot.forEach((l, i) => afterBuildings(l.x0, l.z0, () => placeLoot(i)));
console.log(`  ${loot.length} crates registered in ${Math.round(performance.now() - t0)} ms; ${loot.filter(l => l.placed).length} placed at once (tiles without buildings)`);

// ---- story areas, one at a time, then the spawn area (as main.js)
for (const id of ['rahim', 'nusrat', 'babul', 'sumon', 'imran', 'ayesha', 'ghat']) {
  const s = M.spots[id]; t0 = performance.now();
  await world.ready(s[0], s[1]);
  const st = world.stats();
  console.log(`  ready(${id} ${Math.round(s[0])}, ${Math.round(s[1])}): ${Math.round(performance.now() - t0)} ms, loaded ${st.loaded}, meshes ${st.meshes}, inside a building at the spot: ${insideBuilding(s[0], s[1])}`);
}
const sp = M.spots.rahim; t0 = performance.now();
world.update(sp[0], sp[1]); await world.ready(sp[0], sp[1]);
for (let i = 0; i < 500 && world.stats().pending; i++) await new Promise(r => setTimeout(r, 10));
const st = world.stats();
console.log(`  spawn area again + full 900 m radius: ${Math.round(performance.now() - t0)} ms; ${JSON.stringify(st)}`);
const near = loot.filter(l => Math.hypot(l.x0 - sp[0], l.z0 - sp[1]) < 300);
const nearPlaced = near.filter(l => l.placed), nearInside = nearPlaced.filter(l => !l.gone && insideBuilding(l.x, l.z));
console.log(`  crates within 300 m of the spawn: ${near.length}, placed ${nearPlaced.length}, dropped (no room) ${nearPlaced.filter(l => l.gone).length}, inside a building ${nearInside.length}`);
console.log(`  onTileLoaded bucket work: ${Math.round(bucketMs)} ms in total, worst tile ${bucketMax.toFixed(1)} ms; buckets still waiting: ${lazyBuckets.size}`);
ok(near.length === 0 || nearPlaced.length === near.length, 'every crate near the spawn is placed');
ok(nearInside.length === 0, 'no placed crate inside a building');
ok(bucketMax < 50, 'bucket work per tile under 50 ms');
world.dispose();
console.log(fails ? `\n${fails} FAILURE(S)` : '\nMAIN SMOKE PASSED');
process.exitCode = fails ? 1 : 0;
