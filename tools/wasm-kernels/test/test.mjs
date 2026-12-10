// Engine kernel tests: npm test   (from tools/wasm-kernels; run `node test/make_world_test.mjs` first)
// Needs test/three-ref/three.module.js (three r170 from jsDelivr, the build the game loads) for the reference checks.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { THREE, makeBld, buildTileOld, BOXT, DOME, CYL, CONE, PALETTE } from './oldbuild.mjs';

const GAME = path.resolve(import.meta.dirname, '../../../game');
const K = await import(pathToFileURL(path.join(GAME, 'engine/kernel.js')).href);
const { kernelJS, instantiateKernelWasm, makeTables, tileGrid, F_MESH, F_NOVARIANTS, GROUPS } = K;
const kw = await instantiateKernelWasm(fs.readFileSync(path.join(GAME, 'engine/wasm/kernels.wasm')));
const WT = path.join(GAME, 'world_test'), man = JSON.parse(fs.readFileSync(path.join(WT, 'manifest.json'), 'utf8'));
const tileBytes = (ix, iz) => new Uint8Array(fs.readFileSync(path.join(WT, 'b', `${ix}_${iz}.bin`)));
const QUICK = process.argv.includes('--quick');

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('  FAIL', msg); } return c; };
const section = s => console.log('\n== ' + s);
const sameArr = (a, b) => { if (a === null || b === null) return a === b; if (a.length !== b.length) return false; const x = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), y = new Uint8Array(b.buffer, b.byteOffset, b.byteLength); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false; return true; };
const sameRes = (a, b) => {
  for (const k of ['n', 'K', 'x0', 'z0', 'roofTris']) if (a[k] !== b[k]) return 'field ' + k;
  for (const k of ['rings', 'ringOff', 'meta', 'ids', 'info']) if (!sameArr(a[k], b[k])) return 'array ' + k;
  if (!a.groups !== !b.groups) return 'groups presence';
  if (a.groups) for (let g = 0; g < 5; g++) for (const k of ['position', 'normal', 'uv', 'color', 'bounds']) if (!sameArr(a.groups[g][k], b.groups[g][k])) return `group ${GROUPS[g]}.${k}`;
  return null;
};
const tris = r => r.groups.reduce((s, g) => s + g.count / 3, 0);
// a one-building DKB1 tile (ring in decimetres relative to the origin)
function single(id, ring, hd, fl, x0 = 0, z0 = 0) {
  const size = 26 + ring.length * 2, dv = new DataView(new ArrayBuffer(size));
  [68, 75, 66, 49].forEach((c, i) => dv.setUint8(i, c)); dv.setUint32(4, 1, true); dv.setFloat32(8, x0, true); dv.setFloat32(12, z0, true);
  dv.setUint16(16, hd, true); dv.setUint8(18, fl); dv.setUint32(20, id, true); dv.setUint16(24, ring.length / 2, true);
  ring.forEach((v, i) => dv.setInt16(26 + i * 2, v, true));
  return new Uint8Array(dv.buffer);
}

// ---------------------------------------------------------------------------
section('1. primitive tables and colours match three r170');
{
  const T = makeTables();
  const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  ok(eq(T.box, BOXT), 'BOX'); ok(eq(T.dome, DOME), 'DOME'); ok(eq(T.cyl, CYL), 'CYL'); ok(eq(T.cone, CONE), 'CONE');
  const c = new THREE.Color(); let cbad = 0;
  [...PALETTE, 0xf1ede4, 0x1b1b1d, 0x2f7d4a, 0xf4f1ea, 0xe7dcc4, 0xd4af37, 0x3a3d42].forEach((hex, i) => { c.setHex(hex); if (c.r !== T.colors[i * 3] || c.g !== T.colors[i * 3 + 1] || c.b !== T.colors[i * 3 + 2]) cbad++; });
  ok(cbad === 0, 'colours ' + cbad);
  console.log(`  box ${T.box.length / 9} tris, dome ${T.dome.length / 9}, cylinder ${T.cyl.length / 9}, cone ${T.cone.length / 9}: bit-identical to three; colours: ${cbad ? cbad + ' differ' : 'identical to THREE.Color.setHex'}`);
}

// ---------------------------------------------------------------------------
section('2. DKB1 decoder matches the spec (hand-written tile)');
{
  const recs = [
    { hd: 128, fl: 0, st: 4, id: 0xdeadbeef, ring: [[0, 0], [0, 100], [100, 100], [100, 0]] }, // clockwise already
    { hd: 35, fl: 2, st: 1, id: 7, ring: [[-50, -50], [-50, 30], [20, 30], [20, -50]].reverse() }, // counter-clockwise
    { hd: 65535, fl: 1, st: 0, id: 2 ** 31 + 5, ring: [[32767, -32768], [32767, -32700], [32700, -32700]] }, // i16 limits
  ];
  const size = 16 + recs.reduce((s, r) => s + 10 + r.ring.length * 4, 0), dv = new DataView(new ArrayBuffer(size));
  [68, 75, 66, 49].forEach((c, i) => dv.setUint8(i, c));
  dv.setUint32(4, recs.length, true); dv.setFloat32(8, -1500, true); dv.setFloat32(12, 2000, true);
  let o = 16;
  for (const r of recs) {
    dv.setUint16(o, r.hd, true); dv.setUint8(o + 2, r.fl); dv.setUint8(o + 3, r.st); dv.setUint32(o + 4, r.id, true); dv.setUint16(o + 8, r.ring.length, true); o += 10;
    for (const [x, z] of r.ring) { dv.setInt16(o, x, true); dv.setInt16(o + 2, z, true); o += 4; }
  }
  const bytes = new Uint8Array(dv.buffer);
  for (const kern of [kernelJS, kw]) {
    const res = kern.build(bytes, null, 0), tag = kern.wasm ? 'wasm' : 'js';
    ok(res.n === 3 && res.K === 11 && res.x0 === -1500 && res.z0 === 2000, tag + ' header');
    ok(res.ids[0] === 0xdeadbeef && res.ids[2] === 2 ** 31 + 5, tag + ' ids');
    ok((res.info[0] & 255) === 0 && ((res.info[0] >>> 8) & 255) === 4 && (res.info[1] & 255) === 2 && ((res.info[1] >>> 8) & 255) === 1 && (res.info[2] & 255) === 1, tag + ' flags/storeys');
    ok(res.meta[6] === 12.8 && res.meta[13] === 3.5 && res.meta[20] === 6553.5, tag + ' heights');
    for (let b = 0; b < 3; b++) {
      const r = res.rings.subarray(res.ringOff[b] * 2, res.ringOff[b + 1] * 2), k = r.length / 2; let a = 0;
      for (let i = 0; i < k; i++) { const j = (i + 1) % k; a += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; }
      ok(a <= 0, `${tag} ring ${b} clockwise (shoelace ${a})`);
      const want = recs[b].ring.map(([x, z]) => Math.fround(-1500 + x / 10) + ',' + Math.fround(2000 + z / 10)).sort().join(' ');
      const got = []; for (let i = 0; i < k; i++) got.push(r[i * 2] + ',' + r[i * 2 + 1]);
      ok(got.sort().join(' ') === want, `${tag} ring ${b} vertices`);
      ok(b !== 0 || (r[0] === -1500 && r[1] === 2000 && r[2] === -1500 && r[3] === 2010), `${tag} ring 0 keeps its order`);
    }
    ok(res.meta[0] === Math.fround(-1500) && res.meta[1] === Math.fround(-1490), tag + ' bbox x');
    ok(res.meta[4] === (-1500 * 2 + -1490 * 2) / 4, tag + ' centroid is the vertex mean');
    ok((res.info[2] >>> 16) === 0 && (res.info[1] >>> 16) === 0, tag + ' mosques and sheds are never variants');
    let threw = 0;
    try { kern.build(new Uint8Array([1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), null, 0); } catch { threw++; }
    try { kern.build(bytes.slice(0, size - 2), null, 0); } catch { threw++; }
    ok(threw === 2, tag + ' rejects bad magic and truncated tiles');
  }
  console.log('  header, ids (incl. > 2^31), flags, storeys, decimetre heights up to 6553.5 m, i16 extremes, clockwise re-orientation,');
  console.log('  vertex order, bbox, centroid, bad magic and truncation: checked for JS and WASM');
}

// ---------------------------------------------------------------------------
section('3. roof triangulation: earcut port vs THREE.ShapeUtils on every dhaka.json ring');
const M = JSON.parse(fs.readFileSync(path.join(GAME, 'dhaka.json'), 'utf8'));
const bld = makeBld(M);
{
  let same = 0, diffJS = 0, diffW = 0, total = 0;
  for (const b of bld) {
    const pts = b.pts; let n = pts.length / 2;
    const ring = []; for (let i = 0; i < n; i++) ring.push(new THREE.Vector2(pts[i * 2], pts[i * 2 + 1]));
    const ref = THREE.ShapeUtils.triangulateShape(ring, []).flat();
    if (n > 3 && pts[0] === pts[n * 2 - 2] && pts[1] === pts[n * 2 - 1]) n--; // removeDupEndPts
    const js = kernelJS.triangulate(pts, n), w = kw.triangulate(pts, n);
    total++;
    const a = ref.length === js.length && ref.every((v, i) => v === js[i]), c = ref.length === w.length && ref.every((v, i) => v === w[i]);
    if (a && c) same++; if (!a) diffJS++; if (!c) diffW++;
  }
  ok(diffJS === 0 && diffW === 0, `earcut differs from three: js ${diffJS}, wasm ${diffW}`);
  console.log(`  ${same}/${total} rings give the identical triangle list in three, kernelJS and WASM (incl. ${bld.filter(b => b.pts.length > 160).length} rings over 80 vertices, which use the z-order hash)`);
}

// ---------------------------------------------------------------------------
section('4. concave rings: triangle area vs polygon area (limit 0.5%)');
{
  const polyArea = r => { let a = 0; const k = r.length / 2; for (let i = 0; i < k; i++) { const j = (i + 1) % k; a += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; } return Math.abs(a) / 2; };
  const triArea = (r, t) => { let s = 0; for (let i = 0; i < t.length; i += 3) { const a = t[i] * 2, b = t[i + 1] * 2, c = t[i + 2] * 2; s += Math.abs((r[b] - r[a]) * (r[c + 1] - r[a + 1]) - (r[b + 1] - r[a + 1]) * (r[c] - r[a])) / 2; } return s; };
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const shapes = [], f32 = a => new Float32Array(a);
  shapes.push(['L', f32([0, 0, 0, 20, 20, 20, 20, 15, 5, 15, 5, 0])]);
  shapes.push(['U', f32([0, 0, 0, 20, 20, 20, 20, 0, 15, 0, 15, 15, 5, 15, 5, 0])]);
  shapes.push(['T', f32([0, 0, 30, 0, 30, 5, 18, 5, 18, 25, 12, 25, 12, 5, 0, 5])]);
  shapes.push(['H', f32([0, 0, 0, 30, 8, 30, 8, 18, 22, 18, 22, 30, 30, 30, 30, 0, 22, 0, 22, 12, 8, 12, 8, 0])]);
  { const a = []; for (let i = 0; i < 40; i++) { const r = i % 2 ? 4 : 20, t = i / 40 * Math.PI * 2; a.push(Math.cos(t) * r, Math.sin(t) * r); } shapes.push(['star40', f32(a)]); }
  { const a = [0, 0]; for (let i = 0; i < 12; i++) a.push(i * 4 + 1, 30, i * 4 + 3, 30, i * 4 + 3, 2, i * 4 + 4, 2); a.push(48, 0); shapes.push(['comb', f32(a)]); }
  { const a = []; for (let i = 0; i <= 120; i++) { const t = i / 120 * Math.PI * 5, r = 4 + t * 3; a.push(Math.cos(t) * r, Math.sin(t) * r); } for (let i = 120; i >= 0; i--) { const t = i / 120 * Math.PI * 5, r = 2 + t * 3; a.push(Math.cos(t) * r, Math.sin(t) * r); } shapes.push(['spiral242', f32(a)]); }
  for (let s = 0; s < 300; s++) { // random star-shaped (simple, mostly concave) polygons, 5..200 vertices, at real-world offsets
    const k = 5 + Math.floor(rnd() * 196), ox = (rnd() - .5) * 8000, oz = (rnd() - .5) * 8000, a = [];
    for (let i = 0; i < k; i++) { const t = i / k * Math.PI * 2, r = 3 + rnd() * 30; a.push(ox + Math.cos(t) * r, oz + Math.sin(t) * r); }
    shapes.push(['rand' + k, f32(a)]);
  }
  let worst = 0, worstName = '';
  for (const [name, r] of shapes) for (const kern of [kernelJS, kw]) {
    const t = kern.triangulate(r), pa = polyArea(r), e = Math.abs(triArea(r, t) - pa) / pa;
    if (e > worst) { worst = e; worstName = name; }
    ok(e <= 0.005, `${name} (${kern.wasm ? 'wasm' : 'js'}) area error ${(e * 100).toFixed(3)}%`);
  }
  console.log(`  ${shapes.length} synthetic concave rings (L, U, T, H, 40-point star, comb, 242-vertex spiral, 300 random 5-200-vertex star polygons), JS and WASM: worst error ${(worst * 100).toExponential(2)}%`);
  let over = 0, sumP = 0, sumT = 0; const overList = [];
  for (let i = 0; i < bld.length; i++) {
    const r = bld[i].pts, t = kernelJS.triangulate(r), pa = polyArea(r), ta = triArea(r, t); sumP += pa; sumT += ta;
    if (pa > 0 && Math.abs(ta - pa) / pa > 0.005) { over++; overList.push(i); }
  }
  console.log(`  real footprints: ${bld.length - over}/${bld.length} within 0.5%${over ? ` (over: ${overList.slice(0, 5).join(', ')}: self-intersecting OSM rings, three gives the same triangles)` : ''}; city-wide area error ${(Math.abs(sumT - sumP) / sumP * 100).toExponential(2)}%`);
}

// ---------------------------------------------------------------------------
section('5. kernel (variants off) vs today\'s buildTile on the same buildings, every world_test tile');
{
  const dupEnd = new Set(); bld.forEach((b, i) => { const p = b.pts, n = p.length; if (p[0] === p[n - 2] && p[1] === p[n - 1]) dupEnd.add(i); });
  // a bbox exactly 9.0 m wide sits on the stair-room threshold (> 9): today's result depends on JSON float noise
  const at9 = new Set(); bld.forEach((b, i) => { if (Math.abs(b.maxx - b.minx - 9) < 1e-9 || Math.abs(b.maxz - b.minz - 9) < 1e-9) at9.add(i); });
  let exactTiles = 0, triOld = 0, triNew = 0, maxPosErr = 0, maxColErr = 0, maxUvErr = 0, maxNErr = 0, countMismatch = 0, ulpPos = 0, cmpVals = 0;
  const why = new Map();
  for (const [ix, iz] of man.tiles) {
    const res = kw.build(tileBytes(ix, iz), null, F_MESH | F_NOVARIANTS), list = Array.from(res.ids), old = buildTileOld(bld, list);
    let exact = true;
    for (let g = 0; g < 5; g++) {
      const N = res.groups[g], O = old[GROUPS[g]];
      triOld += O.position.length / 9; triNew += N.count / 3;
      if (O.position.length !== N.position.length) {
        exact = false; countMismatch++;
        // find the buildings responsible
        for (const bi of list) {
          const a = buildTileOld(bld, [bi])[GROUPS[g]].position.length / 9;
          const b0 = list.indexOf(bi), r = res.rings.subarray(res.ringOff[b0] * 2, res.ringOff[b0 + 1] * 2), ring = [];
          for (let q = 0; q < r.length; q++) ring.push(Math.round((r[q] - (q % 2 ? res.z0 : res.x0)) * 10));
          const bb = kw.build(single(bi, ring, Math.round(res.meta[b0 * 7 + 6] * 10), res.info[b0] & 255, res.x0, res.z0), null, F_MESH | F_NOVARIANTS).groups[g].count / 3;
          if (a !== bb) why.set(bi, `${GROUPS[g]} ${a} vs ${bb}${dupEnd.has(bi) ? ' (closing duplicate vertex)' : at9.has(bi) ? ' (bbox exactly 9.0 m)' : ''}`);
        }
        continue;
      }
      const cmp = (a, b, pos) => { let m = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d > m) m = d; if (pos) { cmpVals++; if (d) ulpPos++; } } if (m) exact = false; return m; };
      maxPosErr = Math.max(maxPosErr, cmp(O.position, N.position, true)); maxColErr = Math.max(maxColErr, cmp(O.color, N.color));
      maxNErr = Math.max(maxNErr, cmp(O.normal, N.normal)); if (O.uv) maxUvErr = Math.max(maxUvErr, cmp(O.uv, N.uv));
    }
    if (exact) exactTiles++;
  }
  const unexplained = [...why.keys()].filter(b => !dupEnd.has(b) && !at9.has(b)), nDup = [...why.keys()].filter(b => dupEnd.has(b)).length;
  ok(unexplained.length === 0, 'triangle count differs: ' + unexplained.slice(0, 10).map(b => b + ': ' + why.get(b)).join('; '));
  console.log(`  triangles: today ${triOld.toLocaleString()}, kernel ${triNew.toLocaleString()}; ${why.size} of ${bld.length} buildings differ in count, all explained:`);
  console.log(`    ${nDup} have a closing duplicate vertex in dhaka.json (today draws a zero-width wall quad; DKB1 has no closing duplicate),`);
  console.log(`    ${why.size - nDup} have a bbox exactly 9.0 m wide, on the stair-room threshold, where today's choice depends on JSON float noise`);
  console.log(`  ${exactTiles}/${man.tiles.length} tiles bit-identical; positions differing: ${ulpPos} of ${cmpVals.toLocaleString()} values (max ${maxPosErr.toExponential(2)} m); colour max diff ${maxColErr.toExponential(2)}, uv ${maxUvErr.toExponential(2)}, normal ${maxNErr.toExponential(2)}`);
}

// ---------------------------------------------------------------------------
section('6. WASM vs JS: identical output on every tile (variants on, plus masks and decode-only)');
{
  let tiles = 0; const variantB = [0, 0, 0];
  for (const [ix, iz] of man.tiles) {
    const bytes = tileBytes(ix, iz), a = kernelJS.build(bytes, null, F_MESH), b = kw.build(bytes, null, F_MESH);
    const d = sameRes(a, b); ok(!d, `tile ${ix},${iz}: ${d}`);
    for (let i = 0; i < a.n; i++) variantB[a.info[i] >>> 16]++;
    tiles++;
  }
  for (const [ix, iz] of man.tiles.slice(0, 60)) {
    const bytes = tileBytes(ix, iz), n = new DataView(bytes.buffer).getUint32(4, true), mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) mask[i] = (i * 7) % 5 === 0 ? 1 : 0;
    ok(!sameRes(kernelJS.build(bytes, mask, F_MESH), kw.build(bytes, mask, F_MESH)), `mask tile ${ix},${iz}`);
    ok(!sameRes(kernelJS.build(bytes, null, 0), kw.build(bytes, null, 0)), `decode tile ${ix},${iz}`);
    ok(!sameRes(kernelJS.build(bytes, null, F_MESH | F_NOVARIANTS), kw.build(bytes, null, F_MESH | F_NOVARIANTS)), `no-variant tile ${ix},${iz}`);
  }
  ok(variantB[1] > 100 && variantB[2] > 100, 'both variants present');
  console.log(`  ${tiles} tiles byte-identical in every array (rings, meta, ids, info, positions, normals, uvs, colours, bounds);`);
  console.log(`  that covers ${variantB[0]} normal, ${variantB[1]} unfinished and ${variantB[2]} collapsed buildings; plus 60 tiles with a skip mask, decode-only and variants off`);
}

// ---------------------------------------------------------------------------
section('7. variants: shares and triangle cost (vs the same building built normally)');
const examples = { 1: [], 2: [] };
{
  let n3 = 0, nAll = 0, unf = 0, col = 0, n28 = 0, col28 = 0, n9 = 0, col9 = 0;
  const ratio = { 1: [], 2: [] }, add = { 1: 0, 2: 0 }, base = { 1: 0, 2: 0 };
  let tileNormal = 0, tileVar = 0, rubbleMax = 0;
  for (const [ix, iz] of man.tiles) {
    const bytes = tileBytes(ix, iz), a = kw.build(bytes, null, F_MESH), b = kw.build(bytes, null, F_MESH | F_NOVARIANTS);
    tileVar += tris(a); tileNormal += tris(b);
    for (let i = 0; i < a.n; i++) {
      const v = a.info[i] >>> 16, h = a.meta[i * 7 + 6], F = Math.max(1, Math.floor(h / 3.2 + 0.5)), excl = a.info[i] & 3;
      nAll++; if (F >= 3 && !excl) n3++; if (F >= 2 && F <= 8 && !excl) n28++; if (F > 8 && !excl) n9++;
      if (v === 1) unf++; if (v === 2) { col++; if (F <= 8) col28++; else col9++; }
      if (!v) continue;
      if (examples[v].length < 400) examples[v].push([Math.round(a.meta[i * 7 + 4]), Math.round(a.meta[i * 7 + 5]), Math.round(h), a.ids[i]]);
      const r = a.rings.subarray(a.ringOff[i] * 2, a.ringOff[i + 1] * 2), ring = [];
      for (let q = 0; q < r.length; q++) ring.push(Math.round((r[q] - (q % 2 ? a.z0 : a.x0)) * 10));
      const bb = single(a.ids[i], ring, Math.round(h * 10), a.info[i] & 255, a.x0, a.z0);
      const t1 = tris(kw.build(bb, null, F_MESH)), t0 = tris(kw.build(bb, null, F_MESH | F_NOVARIANTS));
      ratio[v].push(t1 / t0); add[v] += t1; base[v] += t0;
    }
  }
  const stat = (a, v) => { a.sort((x, y) => x - y); return `median ${a[a.length >> 1].toFixed(2)}x, p90 ${a[Math.floor(a.length * 0.9)].toFixed(2)}x, total ${(add[v] / base[v]).toFixed(2)}x (${base[v].toLocaleString()} -> ${add[v].toLocaleString()} triangles)`; };
  ok(unf / n3 > 0.05 && unf / n3 < 0.07, 'unfinished share about 6%');
  ok(col / nAll > 0.02 && col / nAll < 0.03, 'collapsed share about 2.5%');
  console.log(`  unfinished: ${unf} buildings = ${(unf / n3 * 100).toFixed(1)}% of the ${n3} non-mosque buildings with 3+ storeys`);
  console.log(`    triangles vs the same building built normally: ${stat(ratio[1], 1)}`);
  console.log(`  collapsed: ${col} buildings = ${(col / nAll * 100).toFixed(2)}% of all ${nAll} (${(col28 / n28 * 100).toFixed(1)}% of 2-8 storeys, ${(col9 / n9 * 100).toFixed(1)}% of taller)`);
  console.log(`    triangles vs the same building built normally: ${stat(ratio[2], 2)}`);
  console.log(`  whole city: ${tileNormal.toLocaleString()} triangles with variants off, ${tileVar.toLocaleString()} with them on (${((tileVar / tileNormal - 1) * 100).toFixed(1)}%)`);
}

// ---------------------------------------------------------------------------
section('8. timing: worker work per tile (kernel + copy-out + collision grid), median of 40');
{
  const work = (kern, bytes) => { const r = kern.build(bytes, null, F_MESH); tileGrid(r, 25); return r; };
  const time = (kern, bytes, reps) => { for (let i = 0; i < 5; i++) work(kern, bytes); const t = []; for (let i = 0; i < reps; i++) { const t0 = performance.now(); work(kern, bytes); t.push(performance.now() - t0); } t.sort((a, b) => a - b); return { med: t[t.length >> 1], p90: t[Math.floor(t.length * .9)] }; };
  for (const [name, ix, iz] of [['Old Dhaka (1,7), the densest Old Dhaka tile', 1, 7], ['Old Dhaka (-1,7)', -1, 7], ['densest tile in the city (2,-8)', 2, -8], ['Kawran Bazar (2,-1)', 2, -1]]) {
    const bytes = tileBytes(ix, iz), r = kw.build(bytes, null, F_MESH);
    const w = time(kw, bytes, QUICK ? 10 : 40), j = time(kernelJS, bytes, QUICK ? 10 : 40);
    const mb = r.groups.reduce((s, g) => s + g.count * (g.uv ? 44 : 36), 0) / 1048576;
    console.log(`  ${name}: ${r.n} buildings, ${tris(r).toLocaleString()} triangles, ${mb.toFixed(1)} MB vertex data | WASM ${w.med.toFixed(2)} ms (p90 ${w.p90.toFixed(2)}) | JS ${j.med.toFixed(2)} ms (p90 ${j.p90.toFixed(2)})`);
    if (ix === 1 && iz === 7) ok(w.med < 15, 'WASM under 15 ms on the dense Old Dhaka tile');
  }
  let tw = 0, tj = 0;
  for (const [ix, iz] of man.tiles) { const b = tileBytes(ix, iz); let t0 = performance.now(); work(kw, b); tw += performance.now() - t0; t0 = performance.now(); work(kernelJS, b); tj += performance.now() - t0; }
  console.log(`  all ${man.tiles.length} tiles once: WASM ${tw.toFixed(0)} ms, JS ${tj.toFixed(0)} ms (mean ${(tw / man.tiles.length).toFixed(2)} / ${(tj / man.tiles.length).toFixed(2)} ms per tile)`);
}

console.log(fails ? `\n${fails} FAILURE(S)` : '\nALL TESTS PASSED');
process.exitCode = fails ? 1 : 0;
