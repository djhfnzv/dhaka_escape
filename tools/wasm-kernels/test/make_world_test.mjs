// Converts game/dhaka.json buildings into the DKB1 streaming format (docs/ENGINE.md) at game/world_test/,
// so the engine can be developed and tested before tools/build_world.py writes game/world/.
// Test-data choice: the stable id is the building's index in dhaka.json, so colours, window styles, shopfronts and
// billboards match today's main.js exactly. The real build uses crc32 of the OSM way id.
// usage: node test/make_world_test.mjs [gameDir]
import fs from 'node:fs';
import path from 'node:path';

const GAME = process.argv[2] || path.resolve(import.meta.dirname, '../../../game');
const OUT = path.join(GAME, 'world_test'), TS = 500;
const M = JSON.parse(fs.readFileSync(path.join(GAME, 'dhaka.json'), 'utf8'));
const mosques = new Set(M.mosques || []);
const tiles = new Map();
let dropped = 0, dupEnds = 0;
for (let bi = 0; bi < M.buildings.length; bi++) {
  const rec = M.buildings[bi];
  let n = (rec.length - 1) / 2;
  if (n > 3 && rec[1] === rec[n * 2 - 1] && rec[2] === rec[n * 2]) { n--; dupEnds++; } // no closing duplicate in DKB1
  if (n < 3 || n > 4096) { dropped++; continue; }
  let area = 0, cx = 0, cz = 0;
  for (let i = 0; i < n; i++) {
    const ax = rec[1 + i * 2], az = rec[2 + i * 2], j = (i + 1) % n, bx = rec[1 + j * 2], bz = rec[2 + j * 2];
    area += ax * bz - bx * az; cx += ax; cz += az;
  }
  cx /= n; cz /= n;
  const ix = Math.floor(cx / TS), iz = Math.floor(cz / TS), key = ix + ',' + iz;
  const ring = [];
  for (let i = 0; i < n; i++) { const s = area > 0 ? n - 1 - i : i; ring.push(Math.round((rec[1 + s * 2] - ix * TS) * 10), Math.round((rec[2 + s * 2] - iz * TS) * 10)); }
  if (ring.some(v => v < -32768 || v > 32767)) { dropped++; continue; }
  let t = tiles.get(key); if (!t) tiles.set(key, t = { ix, iz, list: [] });
  t.list.push({ h: Math.round(rec[0] * 10), flags: mosques.has(bi) ? 1 : 0, storeys: 0, id: bi, ring });
}
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'b'), { recursive: true });
const manTiles = [];
let total = 0;
for (const t of [...tiles.values()].sort((a, b) => a.iz - b.iz || a.ix - b.ix)) {
  const size = 16 + t.list.reduce((s, b) => s + 10 + b.ring.length * 2, 0);
  const buf = Buffer.alloc(size);
  buf.write('DKB1', 0, 'latin1'); buf.writeUInt32LE(t.list.length, 4); buf.writeFloatLE(t.ix * TS, 8); buf.writeFloatLE(t.iz * TS, 12);
  let o = 16;
  for (const b of t.list) {
    buf.writeUInt16LE(Math.min(65535, b.h), o); buf.writeUInt8(b.flags, o + 2); buf.writeUInt8(b.storeys, o + 3);
    buf.writeUInt32LE(b.id >>> 0, o + 4); buf.writeUInt16LE(b.ring.length / 2, o + 8); o += 10;
    for (const v of b.ring) { buf.writeInt16LE(v, o); o += 2; }
  }
  fs.writeFileSync(path.join(OUT, 'b', `${t.ix}_${t.iz}.bin`), buf);
  manTiles.push([t.ix, t.iz, t.list.length, size]); total += size;
}
const base = {};
for (const [k, v] of Object.entries(M)) if (k !== 'buildings' && k !== 'mosques') base[k] = v;
base.world = true;
fs.writeFileSync(path.join(OUT, 'base.json'), JSON.stringify(base));
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({
  version: 2, attribution: M.attribution, bbox: M.bbox, half: M.half, tileSize: TS, tiles: manTiles, base: 'base.json', buildings: 'b/{ix}_{iz}.bin',
  note: 'world_test: generated from dhaka.json by tools/wasm-kernels/test/make_world_test.mjs; ids are dhaka.json building indices',
}));
console.log(`world_test: ${manTiles.length} tiles, ${M.buildings.length - dropped} buildings (${dropped} dropped, ${dupEnds} closing duplicates removed), ${(total / 1048576).toFixed(1)} MB of tiles`);
