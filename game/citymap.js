// City map UI for Nishi: a Google-Maps-like full-screen map, the round minimap and the street-name chip.
// Plain ES module, no build step. Builds its own DOM and <style>; every visible string goes through pick(en, bn).
//
//   const cm = createCityMap({ M, buildings, getState, actions, root });          // buildings: Float32Array rings in memory
//   const cm = createCityMap({ M, world, getState, actions, root });              // world: streamed 500 m DKB1 building tiles
//   cm.open() / close() / toggle() / isOpen() / markDirty() / drawMini(ctx, size, zoom) / updateHUD(state) / refreshLang() / destroy()
//   getState().route { pts, pin } is drawn on both maps (dark outline, white casing, white chevrons pointing the way); the
//   objective is a gold drop pin with a star on the big map; fuel stations (getState().fuel, else M.pois kind 'p') show on
//   both maps, scaled with the zoom, under the big map's Fuel layer toggle.
//
// Rendering: a whole-city base image (0.35 px/m, lower for big extents so it stays under ~20 MP) for low zoom, and cached 512 px
// raster tiles (levels 1..MAX_K, up to ~22+ device px/m) rendered on demand from vector data through uniform grid indexes.
// Labels and markers are drawn live on top. With a world source, buildings appear from 0.9 CSS px/m; below that a smooth
// per-tile density tint stands in for them.
import { lang, pick, digits, t } from './i18n.js'; // eslint-disable-line no-unused-vars

const TAU = Math.PI * 2, BASE_S = 0.35, TILE = 512, MAX_K = 6, GCELL = 100;
const S_MIN = 0.05, S_MAX = 12, MINI_Z = [0.25, 0.5, 1.0];
const COL = { tint: '#cfc7b8', land: '#f2efe9', out: '#d8d4cb', green: '#c5e4bb', water: '#a3d0ef', bld: '#e2ded6', bldLine: '#ccc6bb', rail: '#aca69c' };
// per road class: fill, casing, minimum width in CSS px, dash (device px)
const RS = [
  { f: '#f7a648', c: '#cf7a24', min: 3.2 }, // 0 motorway / elevated expressway
  { f: '#fdd663', c: '#dba935', min: 3.0 }, // 1 trunk
  { f: '#fdd663', c: '#dba935', min: 2.6 }, // 2 primary
  { f: '#fff1b3', c: '#d9c47c', min: 2.2 }, // 3 secondary
  { f: '#ffffff', c: '#d2ccbf', min: 1.8 }, // 4 tertiary
  { f: '#ffffff', c: '#d2ccbf', min: 1.2 }, // 5 residential
  { f: '#ffffff', c: '#d9d3c8', min: 0.8 }, // 6 service
  { f: '#b3a793', c: null, min: 1.0, dash: [3, 2.4] }, // 7 footway
  { f: '#f6ecd4', c: '#d6c49c', min: 1.6, dash: [5, 3] }, // 8 construction
];
const DRAW_ORDER = [8, 6, 5, 4, 3, 2, 1, 0];
const LABEL_MIN_S = [0.3, 0.38, 0.5, 0.85, 1.25, 2.1, 3.0, 4.5, 99]; // CSS px per metre before a class gets street names
const POI_KIND = {
  f: ['Food stall', 'খাবারের দোকান'], w: ['Water point', 'পানির কল'], m: ['Pharmacy', 'ফার্মেসি'],
  s: ['Hardware shop', 'হার্ডওয়্যারের দোকান'], g: ['Shop', 'দোকান'], p: ['Fuel station', 'পেট্রোল পাম্প'],
};
const POI_COL = { f: '#f08a24', w: '#3fa9e0', m: '#e8317a', s: '#8a8f96', g: '#46b04a', p: '#ffd400' };
const TYPE_NAME = { road: ['Road', 'রাস্তা'], area: ['Area', 'এলাকা'], place: ['Place', 'জায়গা'], park: ['Park', 'পার্ক'], water: ['Water', 'জলাশয়'] };
const TYPE_COL = { road: '#f2c230', area: '#5a5f7d', place: '#8a7ab8', park: '#5bb35b', water: '#3fa9e0' };
const TYPE_RANK = { area: 0, place: 1, road: 2, park: 3, water: 3, poi: 5 };
const VEH_LEN = { sedan: 4.4, car: 4.4, cng: 2.6, rick: 2.0, bus: 10.5, truck: 7.5 };
const VEH_COL = { sedan: '#ffffff', car: '#ffffff', cng: '#2f8f3a', rick: '#d9a520', bus: '#c0392b', truck: '#6b7a8f' };
const LS_KEY = 'nishiMapLayers';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const cssCol = c => typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : c;

// ================================================================ pure helpers (no DOM; used by the node test)
export const fmtDist = m => m >= 1000 ? digits((m / 1000).toFixed(m >= 10000 ? 0 : 1)) + ' ' + pick('km', 'কিমি') : digits(Math.round(m)) + ' ' + pick('m', 'মি');

/** Road class label [en, bn] for the chip, cards and search rows. */
export function roadClassName(cls, flags = 0, deck = false) {
  if (cls === 7) return flags & 16 ? ['Steps', 'সিঁড়ি'] : deck ? ['Foot overbridge', 'ফুট ওভারব্রিজ'] : ['Footpath', 'পায়ে চলার পথ'];
  if (cls === 8) return deck ? ['Expressway', 'এক্সপ্রেসওয়ে'] : ['New road', 'নতুন রাস্তা']; // mapped as construction, open in the game
  if (cls === 0) return flags & 4 ? ['Expressway link', 'এক্সপ্রেসওয়ের সংযোগ'] : ['Expressway', 'এক্সপ্রেসওয়ে'];
  if (flags & 8) return ['Underpass', 'আন্ডারপাস'];
  if (deck) return flags & 4 ? ['Flyover link', 'ফ্লাইওভারের সংযোগ'] : ['Flyover', 'ফ্লাইওভার'];
  if (cls === 5 && flags & 32) return ['Alley', 'গলি'];
  return [['Expressway', 'এক্সপ্রেসওয়ে'], ['Main road', 'প্রধান সড়ক'], ['Main road', 'প্রধান সড়ক'], ['Secondary road', 'শাখা সড়ক'],
    ['Local road', 'সংযোগ সড়ক'], ['Street', 'আবাসিক রাস্তা'], ['Service lane', 'সার্ভিস লেন']][cls] || ['Road', 'রাস্তা'];
}

/** A uniform grid in CSR form: items whose bounding box touches a cell are listed in that cell. */
export function makeGrid(HX, HZ, cell, count, bbFn) {
  const ox = -HX - cell, oz = -HZ - cell, nx = Math.ceil((2 * HX + 2 * cell) / cell) + 1, nz = Math.ceil((2 * HZ + 2 * cell) / cell) + 1;
  const start = new Int32Array(nx * nz + 1), bb = [0, 0, 0, 0], R = new Int32Array(count * 4); // R: each item's cell range
  for (let j = 0, o = 0; j < count; j++, o += 4) {
    bbFn(j, bb);
    const a = R[o] = clamp(Math.floor((bb[0] - ox) / cell), 0, nx - 1), b = R[o + 1] = clamp(Math.floor((bb[1] - oz) / cell), 0, nz - 1);
    const c = R[o + 2] = clamp(Math.floor((bb[2] - ox) / cell), 0, nx - 1), d = R[o + 3] = clamp(Math.floor((bb[3] - oz) / cell), 0, nz - 1);
    for (let gz = b; gz <= d; gz++) for (let gx = a; gx <= c; gx++) start[gz * nx + gx + 1]++;
  }
  for (let i = 1; i <= nx * nz; i++) start[i] += start[i - 1];
  const items = new Int32Array(start[nx * nz]), fill = start.slice(0, nx * nz);
  for (let j = 0, o = 0; j < count; j++, o += 4) for (let gz = R[o + 1]; gz <= R[o + 3]; gz++) for (let gx = R[o]; gx <= R[o + 2]; gx++) items[fill[gz * nx + gx]++] = j;
  return { cell, ox, oz, nx, nz, start, items };
}
/** Calls fn(item) for every item listed in cells touching the rectangle (an item can repeat). */
export function gridEach(G, x0, z0, x1, z1, fn) {
  const a = clamp(Math.floor((x0 - G.ox) / G.cell), 0, G.nx - 1), c = clamp(Math.floor((x1 - G.ox) / G.cell), 0, G.nx - 1);
  const b = clamp(Math.floor((z0 - G.oz) / G.cell), 0, G.nz - 1), d = clamp(Math.floor((z1 - G.oz) / G.cell), 0, G.nz - 1);
  const { start, items, nx } = G;
  for (let gz = b; gz <= d; gz++) for (let gx = a; gx <= c; gx++) {
    const ci = gz * nx + gx; for (let k = start[ci], e = start[ci + 1]; k < e; k++) fn(items[k]);
  }
}

/** Road index: per-road attributes plus a segment grid for culling and nearest-road lookups. */
export function buildRoadIndex(M) {
  const roads = M.roads, info = M.roadInfo || [], RH = M.roadH || [], [HX, HZ] = M.half, n = roads.length;
  const cls = new Uint8Array(n), flags = new Uint8Array(n), name = new Int32Array(n), wid = new Float32Array(n), deck = new Uint8Array(n), maxH = new Float32Array(n);
  let S = 0;
  for (let i = 0; i < n; i++) {
    const ri = info[i] || [5, 0, 0, -1, 0];
    cls[i] = ri[0]; flags[i] = ri[1]; name[i] = ri[3] == null ? -1 : ri[3]; wid[i] = roads[i][0];
    const h = RH[i]; if (h && h.length) { let m = 0; for (let k = 0; k < h.length; k++) if (h[k] > m) m = h[k]; maxH[i] = m; deck[i] = m > 0.5 ? 1 : 0; }
    S += Math.max(0, (roads[i].length - 1) / 2 - 1);
  }
  const segRoad = new Int32Array(S), segK = new Int32Array(S);
  let s = 0;
  for (let i = 0; i < n; i++) { const nv = (roads[i].length - 1) / 2; for (let k = 0; k < nv - 1; k++) { segRoad[s] = i; segK[s] = k; s++; } }
  const grid = makeGrid(HX, HZ, GCELL, S, (j, bb) => {
    const a = roads[segRoad[j]], o = 1 + segK[j] * 2, ax = a[o], az = a[o + 1], bx = a[o + 2], bz = a[o + 3];
    bb[0] = Math.min(ax, bx); bb[1] = Math.min(az, bz); bb[2] = Math.max(ax, bx); bb[3] = Math.max(az, bz);
  });
  return { roads, RH, n, cls, flags, name, wid, deck, maxH, segRoad, segK, grid, HX, HZ, stamp: new Uint32Array(n), stampN: 0, lo: new Int32Array(n), hi: new Int32Array(n), list: [] };
}
/** Roads with a segment inside the rectangle; RI.lo[r]..RI.hi[r] is the vertex range that touches it. Returns a reused array. */
export function collectRoads(RI, x0, z0, x1, z1) {
  const N = ++RI.stampN, list = RI.list, { roads, segRoad, segK, stamp, lo, hi } = RI;
  list.length = 0;
  gridEach(RI.grid, x0, z0, x1, z1, j => {
    const r = segRoad[j], k = segK[j], a = roads[r], o = 1 + k * 2;
    const ax = a[o], az = a[o + 1], bx = a[o + 2], bz = a[o + 3];
    if ((ax < x0 && bx < x0) || (ax > x1 && bx > x1) || (az < z0 && bz < z0) || (az > z1 && bz > z1)) return;
    if (stamp[r] !== N) { stamp[r] = N; lo[r] = k; hi[r] = k + 1; list.push(r); } else { if (k < lo[r]) lo[r] = k; if (k + 1 > hi[r]) hi[r] = k + 1; }
  });
  return list;
}
/**
 * Nearest road segment to (x, z). Options: maxDist (m), y (player height: penalises roads at another level, so a player on a
 * flyover gets the deck), preferDeck (no y: favour decks, as drawn on top), dir {x,z} (favour aligned roads), prev (sticky road),
 * named (favour named roads). Returns { i, k, t, d, edge, h, x, z, score } or null; edge < 0 means inside the carriageway.
 */
export function nearestRoad(RI, x, z, o = {}) {
  const maxD = o.maxDist ?? 60, { roads, RH, segRoad, segK, wid, deck, name } = RI;
  let best = null, bs = Infinity;
  gridEach(RI.grid, x - maxD - 15, z - maxD - 15, x + maxD + 15, z + maxD + 15, j => {
    const r = segRoad[j], k = segK[j], a = roads[r], oo = 1 + k * 2;
    const ax = a[oo], az = a[oo + 1], dx = a[oo + 2] - ax, dz = a[oo + 3] - az, L2 = dx * dx + dz * dz;
    const tt = L2 > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1) : 0, px = ax + dx * tt, pz = az + dz * tt;
    const d = Math.hypot(x - px, z - pz), edge = d - wid[r] / 2;
    if (edge > maxD) return;
    const hh = RH[r] && RH[r].length ? RH[r][k] + (RH[r][k + 1] - RH[r][k]) * tt : 0;
    let sc = Math.max(0, edge) + 0.08 * d; // the centreline distance breaks ties between overlapping carriageways
    if (o.y !== undefined && o.y !== null) sc += Math.max(0, Math.abs(hh - o.y) - 1.5) * 3;
    else if (o.preferDeck && deck[r]) sc -= 1;
    if (o.dir && L2 > 0) sc += 1.5 * (1 - Math.abs((dx * o.dir.x + dz * o.dir.z) / Math.sqrt(L2)));
    if (r === o.prev) sc -= 1.5;
    if (o.named && name[r] >= 0) sc -= 0.75;
    if (sc < bs) { bs = sc; best = { i: r, k, t: tt, d, edge, h: hh, x: px, z: pz, score: sc }; }
  });
  return best;
}

const normQ = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
/** Search entries: roads (same-name ways clustered by place), map labels and named POIs. */
export function buildSearchIndex(M) {
  const E = [], roads = M.roads, info = M.roadInfo || [], names = M.roadNames || [];
  const byName = new Map();
  for (let i = 0; i < roads.length; i++) { const ni = info[i] ? info[i][3] : -1; if (ni >= 0) { let a = byName.get(ni); if (!a) byName.set(ni, a = []); a.push(i); } }
  const wayLen = r => { let L = 0; for (let k = 3; k < r.length; k += 2) L += Math.hypot(r[k] - r[k - 2], r[k + 1] - r[k - 1]); return L; };
  for (const [ni, list] of byName) {
    const nm = names[ni]; if (!nm || !(nm[0] || nm[1])) continue;
    const bbs = list.map(i => { const r = roads[i]; let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let k = 1; k < r.length; k += 2) { if (r[k] < a) a = r[k]; if (r[k] > c) c = r[k]; if (r[k + 1] < b) b = r[k + 1]; if (r[k + 1] > d) d = r[k + 1]; } return [a, b, c, d]; });
    const par = list.map((_, i) => i), find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; }, G = 250;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const A = bbs[i], B = bbs[j];
      if (A[0] - G <= B[2] && B[0] - G <= A[2] && A[1] - G <= B[3] && B[1] - G <= A[3]) par[find(i)] = find(j);
    }
    const groups = new Map(); list.forEach((r, i) => { const k = find(i); let g = groups.get(k); if (!g) groups.set(k, g = []); g.push(i); });
    for (const g of groups.values()) {
      const bb = [1e9, 1e9, -1e9, -1e9]; let longest = -1, ll = -1, cls = 9;
      for (const i of g) { const b = bbs[i]; bb[0] = Math.min(bb[0], b[0]); bb[1] = Math.min(bb[1], b[1]); bb[2] = Math.max(bb[2], b[2]); bb[3] = Math.max(bb[3], b[3]); const L = wayLen(roads[list[i]]); if (L > ll) { ll = L; longest = list[i]; } cls = Math.min(cls, info[list[i]][0]); }
      const r = roads[longest]; let acc = 0, x = r[1], z = r[2];
      for (let k = 3; k < r.length; k += 2) { const l = Math.hypot(r[k] - r[k - 2], r[k + 1] - r[k - 1]); if (acc + l >= ll / 2) { const f = l > 0 ? (ll / 2 - acc) / l : 0; x = r[k - 2] + (r[k] - r[k - 2]) * f; z = r[k - 1] + (r[k + 1] - r[k - 1]) * f; break; } acc += l; }
      E.push({ type: 'road', en: nm[0] || '', bn: nm[1] || '', x, z, bb, ways: g.map(i => list[i]), cls });
    }
  }
  const roadSet = new Set(names.map(n => normQ(n[0])));
  for (const l of M.labels || []) {
    if (l[2] === 'road' && roadSet.has(normQ(l[3]))) continue;
    E.push({ type: TYPE_NAME[l[2]] ? l[2] : 'place', en: l[3] || '', bn: l[4] || '', x: l[0], z: l[1] });
  }
  for (const p of M.pois || []) if (p[3] || p[4]) E.push({ type: 'poi', kind: p[2], en: p[3] || '', bn: p[4] || '', x: p[0], z: p[1] });
  const starts = new Int32Array(E.length); let at = 0;
  for (let i = 0; i < E.length; i++) {
    const e = E[i]; e.key = normQ(e.en) + '\u0001' + normQ(e.bn); e.rank = e.type === 'poi' ? (e.kind === 'p' ? 4 : 5) : e.type === 'road' && e.cls <= 2 ? 1.5 : TYPE_RANK[e.type] ?? 4;
    starts[i] = at; at += e.key.length + 1;
  }
  E.big = E.map(e => e.key).join('\u0002'); E.starts = starts; // one string: native indexOf jumps straight to the next match
  return E;
}
/** Case-insensitive substring search over English and Bangla names. Best matches first: exact, prefix, word start, then
 *  type (areas before roads before POIs) and distance from (px, pz). Returns [{ e, m, d }]. */
export function searchPlaces(E, query, px = 0, pz = 0, limit = 8) {
  const q = normQ(query); if (!q) return [];
  const top = [], SEP = ' \u0001-(,/.', qa = q + '\u0001', qb = '\u0001' + q;
  const worse = (m, r, d, t) => m - t.m || r - t.e.rank || d - t.d; // > 0: the candidate ranks after t
  const big = E.big, starts = E.starts, fast = typeof big === 'string' && starts && starts.length === E.length;
  for (let ei = 0, pos = 0; ei < E.length; ei++) { // keeps only the best `limit` matches: no sort of every match
    let e, key, i;
    if (fast) {
      const at = big.indexOf(q, pos); if (at < 0) break;
      let lo = ei, hi = E.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= at) lo = mid; else hi = mid - 1; }
      ei = lo; e = E[ei]; key = e.key; i = at - starts[ei]; pos = ei + 1 < E.length ? starts[ei + 1] : big.length;
    } else { e = E[ei]; key = e.key; i = key.indexOf(q); if (i < 0) continue; }
    let m = i === 0 || key[i - 1] === '\u0001' ? 1 : SEP.includes(key[i - 1]) ? 2 : 3;
    if (key.startsWith(qa) || key.endsWith(qb)) m = 0;
    if (top.length >= limit && m > top[top.length - 1].m) continue; // cheap reject before the distance
    const d = Math.hypot(e.x - px, e.z - pz);
    if (top.length >= limit && worse(m, e.rank, d, top[top.length - 1]) >= 0) continue;
    let j = top.length; while (j > 0 && worse(m, e.rank, d, top[j - 1]) < 0) j--;
    top.splice(j, 0, { e, m, d }); if (top.length > limit) top.pop();
  }
  return top;
}

/** Decodes a DKB1 building tile (docs/ENGINE.md) into [{ ring: Float32Array [x0, z0, ...] in metres, h (m), flags, id }]. */
export function decodeDKB1(buf) {
  const ab = buf instanceof ArrayBuffer ? buf : buf.buffer, dv = new DataView(ab, buf instanceof ArrayBuffer ? 0 : buf.byteOffset, buf.byteLength);
  if (dv.byteLength < 16 || dv.getUint32(0, true) !== 0x31424b44) throw new Error('not a DKB1 tile'); // 'DKB1'
  const n = dv.getUint32(4, true), x0 = dv.getFloat32(8, true), z0 = dv.getFloat32(12, true), out = new Array(n);
  let o = 16;
  for (let i = 0; i < n; i++) {
    const h = dv.getUint16(o, true) / 10, flags = dv.getUint8(o + 2), id = dv.getUint32(o + 4, true), k = dv.getUint16(o + 8, true); o += 10;
    const ring = new Float32Array(k * 2);
    for (let j = 0; j < k; j++, o += 4) { ring[j * 2] = x0 + dv.getInt16(o, true) / 10; ring[j * 2 + 1] = z0 + dv.getInt16(o + 2, true) / 10; }
    out[i] = { ring, h, flags, id };
  }
  return out;
}

// ================================================================ the module
export function createCityMap({ M, buildings = null, world = null, getState, actions = {}, root = document.body }) {
  const T0 = performance.now(), [HX, HZ] = M.half, stats = { mode: buildings ? 'array' : world ? 'world' : 'none', indexMs: 0, baseMs: 0, bTilesFetched: 0, bFetchMs: 0, redraws: 0, redrawMs: 0, maxRedrawMs: 0, lastRedrawMs: 0, tilesMade: 0, tileMs: 0 };
  // ---------------------------------------------------------------- indexes
  const RI = buildRoadIndex(M);
  const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const NB = buildings ? buildings.length : 0, bbb = new Float32Array(NB * 4), bRev = new Uint8Array(NB);
  for (let i = 0; i < NB; i++) {
    const p = buildings[i]; let a = 1e9, b = 1e9, c = -1e9, d = -1e9, ar = 0;
    for (let k = 0, n = p.length; k < n; k += 2) {
      const x = p[k], z = p[k + 1]; if (x < a) a = x; if (x > c) c = x; if (z < b) b = z; if (z > d) d = z;
      const k2 = k + 2 < n ? k + 2 : 0; ar += x * p[k2 + 1] - p[k2] * z;
    }
    bbb[i * 4] = a; bbb[i * 4 + 1] = b; bbb[i * 4 + 2] = c; bbb[i * 4 + 3] = d; bRev[i] = ar < 0 ? 1 : 0; // one winding: overlaps never cut holes
  }
  const BG = makeGrid(HX, HZ, GCELL, NB, (j, o) => { o[0] = bbb[j * 4]; o[1] = bbb[j * 4 + 1]; o[2] = bbb[j * 4 + 2]; o[3] = bbb[j * 4 + 3]; });
  const bStamp = new Uint32Array(NB); let bStampN = 0;
  const polyPrep = list => (list || []).map(p => { // same winding for every polygon, plus a bbox
    let ar = 0, a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    for (let k = 0; k < p.length; k += 2) { const k2 = (k + 2) % p.length; ar += p[k] * p[k2 + 1] - p[k2] * p[k + 1]; a = Math.min(a, p[k]); c = Math.max(c, p[k]); b = Math.min(b, p[k + 1]); d = Math.max(d, p[k + 1]); }
    let q = p; if (ar < 0) { q = new Float64Array(p.length); for (let k = 0; k < p.length; k += 2) { q[k] = p[p.length - 2 - k]; q[k + 1] = p[p.length - 1 - k]; } }
    return { p: q, bb: [a, b, c, d] };
  });
  const greens = polyPrep(M.green), waters = polyPrep(M.water), rails = polyPrep(M.rail);
  const mosques = [];
  if (buildings) for (const bi of M.mosques || []) { const p = buildings[bi]; if (!p || !p.length) continue; let x = 0, z = 0; for (let k = 0; k < p.length; k += 2) { x += p[k]; z += p[k + 1]; } mosques.push({ x: x / (p.length / 2), z: z / (p.length / 2) }); }
  const pois = (M.pois || []).filter(p => POI_KIND[p[2]]), fuelPois = pois.filter(p => p[2] === 'p').map(p => ({ x: p[0], z: p[1], en: p[3], bn: p[4] }));
  const PG = makeGrid(HX, HZ, 200, pois.length, (j, b) => { b[0] = b[2] = pois[j][0]; b[1] = b[3] = pois[j][1]; }); // POIs by 200 m cell
  // base image scale: 0.35 px/m, lowered for big extents to keep the canvas near 20 MP; enough tile levels to reach ~22 px/m
  const baseS = Math.min(BASE_S, Math.sqrt(20e6 / (4 * HX * HZ))), MAX_KK = Math.max(MAX_K, Math.ceil(Math.log2(22.4 / baseS)));

  // ---------------------------------------------------------------- streamed buildings (world source)
  const WM = !buildings && !!world, TS = (world && world.manifest && world.manifest.tileSize) || 500, B_CACHE = 60, B_CONC = 2;
  const bkey = (ix, iz) => (ix + 32768) * 65536 + (iz + 32768), kix = k => Math.floor(k / 65536) - 32768, kiz = k => (k % 65536) - 32768;
  const mCount = new Map(), bcache = new Map(), bqueue = new Map(), bpend = new Set(), bfail = new Map(), mosqueMap = new Map(), probes = new Map();
  let useN = 0, reqN = 0, inflight = 0, dead = false, tintCv = null, tintBox = null;
  if (WM) {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9; const cs = [];
    for (const t of world.manifest.tiles || []) if (t[2] > 0) { mCount.set(bkey(t[0], t[1]), t[2]); cs.push(t[2]); a = Math.min(a, t[0]); c = Math.max(c, t[0]); b = Math.min(b, t[1]); d = Math.max(d, t[1]); }
    if (cs.length) { // building density, one pixel per tile; drawn smoothed as the low-zoom stand-in for buildings
      cs.sort((x, y) => x - y); const full = Math.max(50, cs[Math.floor(cs.length * 0.9)]);
      tintCv = mkCanvas(c - a + 1, d - b + 1); tintBox = [a, b, c - a + 1, d - b + 1];
      const tg = tintCv.getContext('2d'), img = tg.createImageData(tintCv.width, tintCv.height);
      for (const [k, n] of mCount) { const o = ((kiz(k) - b) * tintCv.width + (kix(k) - a)) * 4; img.data[o] = 207; img.data[o + 1] = 199; img.data[o + 2] = 184; img.data[o + 3] = Math.round(Math.min(1, n / full) * 0.75 * 255); }
      tg.putImageData(img, 0, 0);
    }
  }
  const ringKey = r => { let x = 0, z = 0; const n = r.length >> 1; for (let k = 0; k < r.length; k += 2) { x += r[k]; z += r[k + 1]; } return bkey(Math.floor(x / n / TS), Math.floor(z / n / TS)); };
  function prepTile(key, list) { // fetched rings plus per-building boxes; mosque centroids from flag bit 0
    const n = list.length, rings = new Array(n), bb = new Float32Array(n * 4), mq = [];
    for (let i = 0; i < n; i++) {
      const r = list[i].ring; rings[i] = r; let a = 1e9, b = 1e9, c = -1e9, d = -1e9, sx = 0, sz = 0;
      for (let k = 0; k < r.length; k += 2) { const x = r[k], z = r[k + 1]; sx += x; sz += z; if (x < a) a = x; if (x > c) c = x; if (z < b) b = z; if (z > d) d = z; }
      bb[i * 4] = a; bb[i * 4 + 1] = b; bb[i * 4 + 2] = c; bb[i * 4 + 3] = d;
      if (list[i].flags & 1) mq.push({ x: sx / (r.length / 2), z: sz / (r.length / 2) });
    }
    mosqueMap.set(key, mq);
    return { rings, bb, n, used: useN };
  }
  function probeLoaded(key) { // is this building tile loaded in the stream? (memoised briefly; also harvests its mosques)
    const now = performance.now(), p = probes.get(key); if (p && now - p.t < 800) return p.loaded;
    const x0 = kix(key) * TS, z0 = kiz(key) * TS, mq = []; let cnt = 0;
    world.buildingsInRect(x0, z0, x0 + TS, z0 + TS, (r, h, flags) => {
      if (ringKey(r) !== key) return; cnt++;
      if (flags & 1) { let x = 0, z = 0; for (let k = 0; k < r.length; k += 2) { x += r[k]; z += r[k + 1]; } mq.push({ x: x / (r.length / 2), z: z / (r.length / 2) }); }
    });
    probes.set(key, { t: now, loaded: cnt > 0 });
    if (cnt > 0 && cnt >= (mCount.get(key) || 0) * 0.95 && !mosqueMap.has(key)) mosqueMap.set(key, mq);
    return cnt > 0;
  }
  function requestB(key, d) { // queue a far tile for decoding; nearest first, at most B_CONC at once
    if (!WM || dead || bcache.has(key) || bpend.has(key)) return;
    const f = bfail.get(key); if (f && performance.now() - f < 10000) return;
    const q = bqueue.get(key); if (q) { q.d = q.n === reqN ? Math.min(q.d, d) : d; q.n = reqN; } else bqueue.set(key, { key, d, n: reqN });
    pump();
  }
  function pump() {
    while (!dead && inflight < B_CONC && bqueue.size) {
      let best = null;
      for (const q of bqueue.values()) { if (q.n < reqN - 2) { bqueue.delete(q.key); continue; } if (!best || q.d < best.d) best = q; }
      if (!best) return;
      const key = best.key, t1 = performance.now(); bqueue.delete(key); bpend.add(key); inflight++;
      Promise.resolve().then(() => world.fetchTileRings(kix(key), kiz(key))).then(list => {
        if (dead) return;
        bcache.set(key, prepTile(key, list || [])); stats.bTilesFetched++; stats.bFetchMs += performance.now() - t1;
        while (bcache.size > B_CACHE) { let mk = -1, mu = Infinity; for (const [k, v] of bcache) if (v.used < mu) { mu = v.used; mk = k; } bcache.delete(mk); }
        if (mini && mini.dep && mini.dep.includes(key)) mini.stale = true;
        dirty = true;
      }, () => { bfail.set(key, performance.now()); }).finally(() => { inflight--; bpend.delete(key); pump(); });
    }
  }
  /** Building rings touching a rectangle: loaded stream tiles first, then fetched tiles; `pend` lists tiles still missing. */
  function worldBuildings(x0, z0, x1, z1, fetch, cx, cz) {
    const rings = [], pend = [], seen = new Set();
    world.buildingsInRect(x0, z0, x1, z1, r => { rings.push(r); seen.add(ringKey(r)); });
    const m = 80, ix0 = Math.floor((x0 - m) / TS), ix1 = Math.floor((x1 + m) / TS), iz0 = Math.floor((z0 - m) / TS), iz1 = Math.floor((z1 + m) / TS);
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const key = bkey(ix, iz); if (!mCount.has(key) || seen.has(key)) continue;
      const c = bcache.get(key);
      if (c) { c.used = useN; const bb = c.bb; for (let i = 0; i < c.n; i++) { const o = i * 4; if (bb[o + 2] < x0 || bb[o] > x1 || bb[o + 3] < z0 || bb[o + 1] > z1) continue; rings.push(c.rings[i]); } continue; }
      if (probeLoaded(key)) continue; // loaded, but none of its buildings reach this rectangle
      pend.push(key); if (fetch) requestB(key, Math.hypot((ix + 0.5) * TS - cx, (iz + 0.5) * TS - cz));
    }
    return { rings, pend };
  }
  const areaLabels = (M.labels || []).filter(l => l[2] !== 'road');
  let searchIdx = null; // built on first use (or just after the map first opens): ~0.1 s for the whole city
  const SI = () => { if (!searchIdx) { const t1 = performance.now(); searchIdx = buildSearchIndex(M); stats.searchIndexMs = Math.round(performance.now() - t1); } return searchIdx; };
  stats.indexMs = Math.round(performance.now() - T0);
  const areaName = (x, z) => {
    let best = null, bd = 1e18;
    for (const l of areaLabels) { const d = (l[0] - x) ** 2 + (l[1] - z) ** 2, w = l[2] === 'area' ? d : d * 2.2; if (w < bd) { bd = w; best = l; } }
    return best ? pick(best[3], best[4]) : pick('Dhaka', 'ঢাকা');
  };
  const roadName = r => { const ni = RI.name[r]; const nm = ni >= 0 && M.roadNames[ni]; return nm ? pick(nm[0], nm[1]) : ''; };
  const roadCls = r => pick(...roadClassName(RI.cls[r], RI.flags[r], !!RI.deck[r]));

  // ---------------------------------------------------------------- vector painter (tiles, base image, minimap cache)
  /** Draws land, parks, water, buildings, rail and roads inside the world rectangle. The context transform maps metres to
   *  device pixels at `sc` px/m; pxs is the device-pixel ratio used for minimum line widths. opt: { fetch, cx, cz, bldMin }.
   *  Returns the keys of streamed building tiles that were not available yet (empty with an in-memory buildings array). */
  function paintGeo(g, x0, z0, x1, z1, sc, pxs, opt = {}) {
    const u = 1 / sc, zc = sc / pxs, bMin = opt.bldMin ?? (WM ? 0.9 : 0.2); let pend = [];
    g.fillStyle = COL.out; g.fillRect(x0, z0, x1 - x0, z1 - z0);
    g.fillStyle = COL.land; g.fillRect(-HX, -HZ, 2 * HX, 2 * HZ);
    const polys = (list, color) => {
      g.beginPath(); let any = false;
      for (const { p, bb } of list) {
        if (bb[2] < x0 || bb[0] > x1 || bb[3] < z0 || bb[1] > z1) continue;
        g.moveTo(p[0], p[1]); for (let k = 2; k < p.length; k += 2) g.lineTo(p[k], p[k + 1]); g.closePath(); any = true;
      }
      if (any) { g.fillStyle = color; g.fill(); }
    };
    if (WM && zc < bMin && tintCv) { g.save(); g.imageSmoothingEnabled = true; g.drawImage(tintCv, tintBox[0] * TS, tintBox[1] * TS, tintBox[2] * TS, tintBox[3] * TS); g.restore(); }
    polys(greens, COL.green); polys(waters, COL.water);
    // buildings, batched (one giant path is slow to fill)
    if (zc >= bMin && (NB || WM)) {
      const outline = zc >= 1.6; let n = 0;
      const style = () => { g.fillStyle = COL.bld; g.strokeStyle = COL.bldLine; g.lineWidth = u * pxs * 0.8; g.lineJoin = 'miter'; g.beginPath(); };
      const flush = () => { g.fill(); if (outline) g.stroke(); g.beginPath(); n = 0; };
      if (WM) {
        const wb = worldBuildings(x0, z0, x1, z1, !!opt.fetch, opt.cx ?? 0, opt.cz ?? 0); pend = wb.pend;
        if (pend.length) { g.fillStyle = COL.tint; g.globalAlpha = 0.45; g.beginPath(); for (const k of pend) g.rect(kix(k) * TS, kiz(k) * TS, TS, TS); g.fill(); g.globalAlpha = 1; }
        style();
        for (const p of wb.rings) { g.moveTo(p[0], p[1]); for (let k = 2; k < p.length; k += 2) g.lineTo(p[k], p[k + 1]); g.closePath(); if (++n >= 700) flush(); }
      } else {
        const N = ++bStampN; style();
        gridEach(BG, x0, z0, x1, z1, j => {
          if (bStamp[j] === N) return; bStamp[j] = N;
          const o = j * 4; if (bbb[o + 2] < x0 || bbb[o] > x1 || bbb[o + 3] < z0 || bbb[o + 1] > z1) return;
          const p = buildings[j], L = p.length;
          if (bRev[j]) { g.moveTo(p[L - 2], p[L - 1]); for (let k = L - 4; k >= 0; k -= 2) g.lineTo(p[k], p[k + 1]); }
          else { g.moveTo(p[0], p[1]); for (let k = 2; k < L; k += 2) g.lineTo(p[k], p[k + 1]); }
          g.closePath();
          if (++n >= 700) flush();
        });
      }
      if (n) { g.fill(); if (outline) g.stroke(); }
    }
    g.lineCap = g.lineJoin = 'round';
    if (zc >= 0.15) { // railway: grey line, white dashes when close
      g.beginPath(); let any = false;
      for (const { p, bb } of rails) { if (bb[2] < x0 || bb[0] > x1 || bb[3] < z0 || bb[1] > z1) continue; g.moveTo(p[0], p[1]); for (let k = 2; k < p.length; k += 2) g.lineTo(p[k], p[k + 1]); any = true; }
      if (any) {
        g.strokeStyle = COL.rail; g.lineWidth = Math.max(1.4 * pxs * u, 2.2); g.stroke();
        if (zc >= 1) { g.setLineDash([6 * pxs * u, 6 * pxs * u]); g.strokeStyle = '#f7f5f0'; g.lineWidth = Math.max(0.7 * pxs * u, 1); g.stroke(); g.setLineDash([]); }
      }
    }
    // roads: gather, then bucket by class and on-screen width
    const M15 = 20, list = collectRoads(RI, x0 - M15, z0 - M15, x1 + M15, z1 + M15), { roads, cls, flags, wid, deck, lo, hi } = RI;
    const ground = new Map(), tunnels = [], decks = [];
    for (const r of list) {
      const c = cls[r];
      if (deck[r]) { decks.push(r); continue; }
      if (c === 7 && zc < 1.0) continue;
      if (c === 6 && zc < 0.3) continue;
      if (flags[r] & 8) { if (zc >= 0.6) tunnels.push(r); continue; }
      const q = Math.round(Math.max(wid[r] * sc, RS[c].min * pxs) * 2), key = c * 100000 + q;
      let a = ground.get(key); if (!a) ground.set(key, a = []); a.push(r);
    }
    const path = rs => { g.beginPath(); for (const r of rs) { const a = roads[r]; let o = 1 + lo[r] * 2; g.moveTo(a[o], a[o + 1]); for (let k = lo[r] + 1; k <= hi[r]; k++) { o = 1 + k * 2; g.lineTo(a[o], a[o + 1]); } } };
    const casW = wDev => Math.min(2.2, Math.max(0.8, wDev * 0.08)) * (pxs > 1 ? Math.sqrt(pxs) : 1);
    const keys = [...ground.keys()].sort((a, b) => a - b);
    const byCls = c => keys.filter(k => Math.floor(k / 100000) === c);
    const strokeRoad = (rs, c, wDev, pass) => {
      const st = RS[c];
      if (pass === 0) {
        if (!st.c || (c >= 5 && zc < 0.6)) return;
        g.strokeStyle = st.c; g.lineWidth = (wDev + 2 * casW(wDev)) * u;
      } else { g.strokeStyle = st.f; g.lineWidth = wDev * u; if (st.dash) g.setLineDash(st.dash.map(v => v * pxs * u)); }
      for (let i = 0; i < rs.length; i += 300) { path(rs.slice(i, i + 300)); g.stroke(); }
      if (pass === 1 && st.dash) g.setLineDash([]);
    };
    if (tunnels.length) {
      g.globalAlpha = 0.45;
      for (const r of tunnels) { const c = cls[r], w = Math.max(wid[r] * sc, RS[c].min * pxs); strokeRoad([r], c, w, 0); strokeRoad([r], c, w, 1); }
      g.globalAlpha = 1;
    }
    for (const k of byCls(7)) strokeRoad(ground.get(k), 7, (k % 100000) / 2, 1);
    for (const pass of [0, 1]) for (const c of DRAW_ORDER) for (const k of byCls(c)) strokeRoad(ground.get(k), c, (k % 100000) / 2, pass);
    // decks last, lowest first, each with a soft drop shadow
    decks.sort((a, b) => RI.maxH[a] - RI.maxH[b]);
    for (const r of decks) {
      const c = cls[r]; if (c === 7 && zc < 0.5) continue;
      const w = Math.max(wid[r] * sc, RS[c].min * pxs * (c === 7 ? 1.4 : 1)), cw = (w + 2 * casW(w));
      g.save(); g.translate(1.2 * pxs * u, 2 * pxs * u); g.strokeStyle = 'rgba(50,40,30,0.22)'; g.lineWidth = (cw + 2 * pxs) * u; path([r]); g.stroke(); g.restore();
      g.strokeStyle = c === 7 ? '#8f8778' : RS[c].c || '#cfc8ba'; g.lineWidth = cw * u; path([r]); g.stroke();
      g.strokeStyle = c === 7 ? '#ece7dc' : RS[c].f; g.lineWidth = w * u; g.stroke();
    }
    return pend;
  }

  // ---------------------------------------------------------------- base image: the whole city at baseS px/m
  const base = mkCanvas(Math.ceil(2 * HX * baseS), Math.ceil(2 * HZ * baseS));
  {
    const t1 = performance.now(), bg = base.getContext('2d', { alpha: false });
    bg.setTransform(baseS, 0, 0, baseS, HX * baseS, HZ * baseS);
    paintGeo(bg, -HX, -HZ, HX, HZ, baseS, 1);
    stats.baseMs = Math.round(performance.now() - t1);
  }
  function blitWorld(ctx, img, imgS, cx, cz, ds, Wd, Hd) { // draws a world-aligned image (origin at -HX,-HZ) into the view
    let wx0 = cx - Wd / 2 / ds, wz0 = cz - Hd / 2 / ds, wx1 = cx + Wd / 2 / ds, wz1 = cz + Hd / 2 / ds;
    wx0 = Math.max(wx0, -HX); wz0 = Math.max(wz0, -HZ); wx1 = Math.min(wx1, -HX + img.width / imgS); wz1 = Math.min(wz1, -HZ + img.height / imgS);
    if (wx1 <= wx0 || wz1 <= wz0) return;
    ctx.drawImage(img, (wx0 + HX) * imgS, (wz0 + HZ) * imgS, (wx1 - wx0) * imgS, (wz1 - wz0) * imgS,
      (wx0 - cx) * ds + Wd / 2, (wz0 - cz) * ds + Hd / 2, (wx1 - wx0) * ds, (wz1 - wz0) * ds);
  }

  // ---------------------------------------------------------------- raster tile cache
  const tiles = new Map(), pool = [], want = []; let tileCap = 60, tileDpr = 0;
  const tkey = (k, tx, tz) => k * 16777216 + tx * 4096 + tz;
  function renderTile(w) {
    const t1 = performance.now(), sk = baseS * 2 ** w.k, span = TILE / sk, x0 = w.tx * span - HX, z0 = w.tz * span - HZ;
    const cv = pool.pop() || mkCanvas(TILE, TILE), g = cv.getContext('2d', { alpha: false });
    g.setTransform(sk, 0, 0, sk, -x0 * sk, -z0 * sk);
    const dep = paintGeo(g, x0, z0, x0 + span, z0 + span, sk, tileDpr, { fetch: true, cx: view.cx, cz: view.cz });
    tiles.set(w.key, { cv, used: useN, dep: dep.length ? dep : null }); // dep: streamed tiles it still lacks
    stats.tilesMade++; stats.tileMs += performance.now() - t1;
    while (tiles.size > tileCap) {
      let mk = -1, mu = Infinity; for (const [k, v] of tiles) if (v.used < mu) { mu = v.used; mk = k; }
      const v = tiles.get(mk); tiles.delete(mk); if (pool.length < 8) pool.push(v.cv); else v.cv.width = 0;
    }
  }
  function renderQueued(budget) {
    if (!want.length) return false;
    want.sort((a, b) => a.d - b.d);
    const t1 = performance.now(); let did = false;
    for (const w of want) {
      const old = tiles.get(w.key); if (old && !w.redo) continue;
      if (old) { tiles.delete(w.key); pool.push(old.cv); }
      renderTile(w); did = true; if (performance.now() - t1 > budget) break;
    }
    want.length = 0; return did;
  }
  function trimTiles(n) { while (tiles.size > n) { let mk = -1, mu = Infinity; for (const [k, v] of tiles) if (v.used < mu) { mu = v.used; mk = k; } tiles.get(mk).cv.width = 0; tiles.delete(mk); } }

  // ---------------------------------------------------------------- DOM
  const CSS = `
.cm-root{position:fixed;inset:0;z-index:4;display:none;background:${COL.out};font:15px/1.4 "Hind Siliguri",system-ui,sans-serif;color:#fdf6e9;-webkit-user-select:none;user-select:none}
.cm-root.cm-open{display:block}
.cm-root canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;cursor:grab}
.cm-root canvas.cm-drag{cursor:grabbing}
.cm-root button{font:600 15px/1.2 "Hind Siliguri",system-ui,sans-serif;min-height:40px;padding:6px 14px;border-radius:12px;border:2px solid #ffffff22;background:#141634;color:#fdf6e9;box-shadow:0 3px 10px #0005;cursor:pointer;white-space:nowrap}
.cm-root button:hover{background:#262a5c}
.cm-root button:focus-visible{outline:3px solid #f6b93b;outline-offset:2px}
.cm-root button.cm-pink{background:#e8317a;border-color:#f6b93b}
.cm-root button.cm-pink:hover{background:#f04a8c}
.cm-top{position:absolute;top:12px;left:12px;display:flex;flex-direction:column;gap:8px;width:min(400px,calc(100vw - 150px))}
.cm-search{position:relative;background:#141634f2;border:2px solid #f6b93b;border-radius:16px;box-shadow:0 4px 16px #0006}
.cm-search input{display:block;width:100%;font:16px "Hind Siliguri",system-ui,sans-serif;background:transparent;border:0;color:#fdf6e9;padding:10px 46px 10px 16px;min-height:48px;outline:none;-webkit-user-select:text;user-select:text}
.cm-search input::placeholder{color:#fdf6e9a0}
.cm-root .cm-x{position:absolute;right:5px;top:4px;width:40px;height:40px;min-height:40px;padding:0;font-size:22px;background:transparent;border:0;box-shadow:none;display:none}
.cm-search.cm-has .cm-x{display:block}
.cm-res{list-style:none;margin:0;padding:4px 0 6px;border-top:1px solid #ffffff26;display:none;max-height:min(420px,calc(100vh - 140px));overflow:auto}
.cm-res.cm-show{display:block}
.cm-res li{display:grid;grid-template-columns:14px minmax(0,1fr) auto;gap:10px;align-items:center;padding:6px 14px;cursor:pointer}
.cm-res li[aria-selected=true],.cm-res li:hover{background:#e8317a38}
.cm-res i{width:12px;height:12px;border-radius:50%;border:2px solid #fff8}
.cm-res b{display:block;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cm-res small{display:block;opacity:.75;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cm-res em{font-style:normal;font-size:13px;color:#f6b93b;white-space:nowrap}
.cm-res .cm-none{display:block;cursor:default;opacity:.75}
.cm-layers{display:flex;flex-wrap:wrap;gap:6px}
.cm-root .cm-layers button{min-height:34px;padding:3px 12px;font-size:14px;border-radius:17px;background:#141634d8}
.cm-root .cm-layers button[aria-pressed=true]{background:#19a7a0;border-color:#f6b93b}
.cm-root .cm-close{position:absolute;top:12px;right:12px}
.cm-ctl{position:absolute;right:12px;bottom:28px;display:flex;flex-direction:column;gap:8px;align-items:flex-end}
.cm-root .cm-ctl button[aria-pressed=true]{background:#19a7a0;border-color:#f6b93b}
.cm-zoom{display:flex;flex-direction:column;border-radius:12px;overflow:hidden;box-shadow:0 3px 10px #0005;border:2px solid #ffffff22}
.cm-root .cm-zoom button{width:46px;height:46px;min-height:46px;padding:0;font-size:26px;line-height:1;border:0;border-radius:0;box-shadow:none}
.cm-root .cm-zoom button+button{border-top:1px solid #ffffff26}
.cm-card{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);width:min(460px,calc(100vw - 150px));background:#141634f4;border:2px solid #f6b93b;box-shadow:0 0 0 3px #e8317a,0 12px 30px #0008;border-radius:16px;padding:12px 16px 14px;display:none}
.cm-card.cm-show{display:block}
.cm-card h3{margin:0 0 2px;font:800 20px/1.25 "Baloo Da 2",system-ui,sans-serif;color:#f6b93b;overflow-wrap:anywhere}
.cm-card p{margin:0;font-size:14px;opacity:.9}
.cm-card p:empty{display:none}
.cm-btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.cm-help{position:absolute;left:12px;bottom:12px;max-width:min(560px,calc(100vw - 180px));font-size:13px;background:#141634d0;border-radius:10px;padding:4px 10px;pointer-events:none}
.cm-card.cm-show~.cm-help{display:none}
.cm-chip{position:fixed;left:50%;bottom:40px;transform:translate(-50%,6px);z-index:1;pointer-events:none;background:#141634e6;border:2px solid #f6b93b;border-radius:999px;padding:3px 18px 4px;font:600 16px/1.4 "Hind Siliguri",system-ui,sans-serif;color:#fdf6e9;white-space:nowrap;max-width:min(80vw,640px);overflow:hidden;text-overflow:ellipsis;box-shadow:0 4px 14px #0007;opacity:0;transition:opacity .45s,transform .45s,bottom .3s}
.cm-chip.cm-on{opacity:1;transform:translate(-50%,0)}
.cm-chip span{font-weight:400;opacity:.8}
@media (max-width:640px){.cm-top{width:calc(100vw - 24px);top:64px}.cm-card{width:calc(100vw - 24px);bottom:12px}.cm-help{display:none}}
`;
  const styleEl = document.createElement('style'); styleEl.textContent = CSS; document.head.appendChild(styleEl);
  const I18 = []; // [node, prop, en, bn]
  const say = (node, en, bn, prop = 'textContent') => { I18.push([node, prop, en, bn]); applyOne(node, prop, en, bn); return node; };
  function applyOne(node, prop, en, bn) { const v = pick(en, bn); if (prop[0] === '@') node.setAttribute(prop.slice(1), v); else node[prop] = v; }
  const el = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };
  const button = (parent, en, bn, cls, onClick, aria) => {
    const b = el('button', cls, parent); b.type = 'button';
    if (aria) { b.textContent = en; say(b, aria[0], aria[1], '@aria-label'); } else say(b, en, bn);
    b.addEventListener('click', e => { e.stopPropagation(); onClick(e); }); return b;
  };

  const rootEl = el('div', 'cm-root'); rootEl.setAttribute('role', 'dialog'); say(rootEl, 'City map', 'শহরের ম্যাপ', '@aria-label');
  const cv = el('canvas', '', rootEl), g = cv.getContext('2d', { alpha: false });
  const top = el('div', 'cm-top', rootEl);
  const sBox = el('div', 'cm-search', top), input = el('input', '', sBox);
  input.type = 'text'; input.autocomplete = 'off'; input.spellcheck = false;
  say(input, 'Search roads, areas, shops…', 'রাস্তা, এলাকা, দোকান খুঁজুন…', 'placeholder'); say(input, 'Search the map', 'ম্যাপে খুঁজুন', '@aria-label');
  input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-expanded', 'false');
  const xBtn = button(sBox, '×', '', 'cm-x', () => { input.value = ''; onSearchInput(); input.focus(); }, ['Clear search', 'খোঁজ মুছুন']);
  const resEl = el('ul', 'cm-res', sBox); resEl.setAttribute('role', 'listbox'); resEl.id = 'cm-res-' + Math.random().toString(36).slice(2, 8); input.setAttribute('aria-controls', resEl.id);
  const layerBar = el('div', 'cm-layers', top);
  const LAYERS = [['shops', 'Shops', 'দোকান'], ['fuel', 'Fuel', 'জ্বালানি'], ['vehicles', 'Vehicles', 'যানবাহন'], ['survivors', 'Survivors', 'বেঁচে থাকা মানুষ'], ['mosques', 'Mosques', 'মসজিদ']];
  const layers = { shops: true, fuel: true, vehicles: true, survivors: true, mosques: true };
  try { const s = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); for (const k in layers) if (typeof s[k] === 'boolean') layers[k] = s[k]; } catch { /* storage unavailable */ }
  for (const [k, en, bn] of LAYERS) {
    const b = button(layerBar, en, bn, '', () => {
      layers[k] = !layers[k]; b.setAttribute('aria-pressed', String(layers[k])); dirty = true;
      try { localStorage.setItem(LS_KEY, JSON.stringify(layers)); } catch { /* ignore */ }
    });
    b.setAttribute('aria-pressed', String(layers[k]));
  }
  button(rootEl, 'Close (M)', 'বন্ধ করুন (M)', 'cm-close cm-pink', () => close());
  const ctl = el('div', 'cm-ctl', rootEl);
  button(ctl, 'Clear pins', 'পিন মুছুন', '', () => { actions.clearPins?.(); markDirty(); });
  const followBtn = button(ctl, 'Follow', 'অনুসরণ', '', () => setFollow(!follow));
  followBtn.setAttribute('aria-pressed', 'false');
  button(ctl, 'Find me', 'আমাকে খুঁজুন', '', () => { const p = (getState() || {}).player; if (p) flyTo(p.x, p.z, Math.max(view.s, 1)); });
  const zoomBox = el('div', 'cm-zoom', ctl);
  button(zoomBox, '+', '', '', () => zoomAnim(1.8), ['Zoom in', 'জুম বাড়ান']);
  button(zoomBox, '−', '', '', () => zoomAnim(1 / 1.8), ['Zoom out', 'জুম কমান']);
  const card = el('div', 'cm-card', rootEl), cardH = el('h3', '', card), cardP1 = el('p', '', card), cardP2 = el('p', '', card), cardBtns = el('div', 'cm-btns', card);
  card.setAttribute('aria-live', 'polite');
  button(cardBtns, 'Drop pin', 'পিন বসান', '', () => { if (sel) { actions.addPin?.(Math.round(sel.x), Math.round(sel.z)); } hideCard(); markDirty(); });
  button(cardBtns, 'Navigate here', 'এখানে যান', 'cm-pink', () => { if (sel) { const n = actions.addPin?.(Math.round(sel.x), Math.round(sel.z)); if (n != null) actions.selectPin?.(n); } hideCard(); markDirty(); });
  button(cardBtns, 'Close', 'বন্ধ', '', () => hideCard());
  const help = el('div', 'cm-help', rootEl);
  say(help, 'Drag to move · scroll or pinch to zoom · click the map for details · click a pin to navigate · right-click a pin to remove it · Esc closes',
    'টেনে সরান · স্ক্রল বা দুই আঙুলে জুম · ম্যাপে ক্লিক করলে বিস্তারিত · পিনে ক্লিক করলে সেখানে যাওয়ার পথ · পিনে রাইট-ক্লিক করলে মুছে যাবে · Esc চাপলে বন্ধ');
  root.appendChild(rootEl);
  const chip = el('div', 'cm-chip', root); chip.setAttribute('aria-live', 'polite');
  const chipName = el('b', '', chip), chipSep = document.createTextNode(' · '), chipCls = el('span', '', chip);
  chip.insertBefore(chipSep, chipCls); chipName.style.fontWeight = '600';

  // ---------------------------------------------------------------- view state
  const view = { cx: 0, cz: 0, s: 0.7 };
  let opened = false, dirty = true, raf = 0, lastT = 0, pollT = 0, sig = '', follow = false, anim = null, inertia = null;
  let dpr = 1, vw = 1, vh = 1, sel = null, hl = null, results = [], resActive = 0, lastState = null;
  const hits = [], pinHits = [];
  function setFollow(on) { follow = on; followBtn.setAttribute('aria-pressed', String(on)); if (on) { const p = (getState() || {}).player; if (p) flyTo(p.x, p.z, view.s); } }
  function clampView() { view.s = clamp(view.s, S_MIN, S_MAX); view.cx = clamp(view.cx, -HX, HX); view.cz = clamp(view.cz, -HZ, HZ); }
  function sizeCanvas() {
    const d = Math.min(window.devicePixelRatio || 1, 2);
    if (d !== tileDpr) { trimTiles(0); tileDpr = d; }
    dpr = d; vw = rootEl.clientWidth || innerWidth; vh = rootEl.clientHeight || innerHeight;
    const W = Math.round(vw * dpr), H = Math.round(vh * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    tileCap = Math.max(40, Math.ceil((Math.ceil(W / (TILE * 0.6)) + 1) * (Math.ceil(H / (TILE * 0.6)) + 1) * 1.4)); // ~1.4 screens of tiles at the smallest display size
    dirty = true;
  }
  const toWorld = (mx, my) => ({ x: view.cx + (mx - vw / 2) / view.s, z: view.cz + (my - vh / 2) / view.s });
  function zoomAt(f, mx = vw / 2, my = vh / 2) {
    const w = toWorld(mx, my); view.s = clamp(view.s * f, S_MIN, S_MAX);
    view.cx = w.x - (mx - vw / 2) / view.s; view.cz = w.z - (my - vh / 2) / view.s; clampView(); dirty = true;
  }
  function flyTo(x, z, s, dur = 450) { inertia = null; anim = { t0: performance.now(), dur, a: { ...view }, b: { cx: clamp(x, -HX, HX), cz: clamp(z, -HZ, HZ), s: clamp(s, S_MIN, S_MAX) } }; }
  function zoomAnim(f) { flyTo(view.cx, view.cz, view.s * f, 220); }

  // ---------------------------------------------------------------- drawing helpers (CSS px)
  const twCache = new Map();
  const textW = (font, s) => { const k = font + '|' + s; let w = twCache.get(k); if (w === undefined) { if (twCache.size > 6000) twCache.clear(); g.font = font; w = g.measureText(s).width; twCache.set(k, w); } return w; };
  const halo = (s, x, y, font, fill, hc = '#ffffff', lw = 3) => { g.font = font; g.lineWidth = lw; g.strokeStyle = hc; g.lineJoin = 'round'; g.strokeText(s, x, y); g.fillStyle = fill; g.fillText(s, x, y); };
  // label collision grid
  const CC = 48, coll = new Map();
  const collFits = boxes => {
    for (const b of boxes) for (let cy = Math.floor(b[1] / CC); cy <= Math.floor(b[3] / CC); cy++) for (let cx = Math.floor(b[0] / CC); cx <= Math.floor(b[2] / CC); cx++) {
      const a = coll.get(cy * 4096 + cx); if (!a) continue;
      for (let i = 0; i < a.length; i += 4) if (b[0] < a[i + 2] && b[2] > a[i] && b[1] < a[i + 3] && b[3] > a[i + 1]) return false;
    }
    return true;
  };
  const collAdd = boxes => {
    for (const b of boxes) for (let cy = Math.floor(b[1] / CC); cy <= Math.floor(b[3] / CC); cy++) for (let cx = Math.floor(b[0] / CC); cx <= Math.floor(b[2] / CC); cx++) {
      const k = cy * 4096 + cx; let a = coll.get(k); if (!a) coll.set(k, a = []); a.push(b[0], b[1], b[2], b[3]);
    }
  };
  // icon sprites, cached per device-pixel ratio
  const sprites = new Map();
  function sprite(kind) {
    const key = kind + '@' + dpr; let sp = sprites.get(key); if (sp) return sp;
    const S = kind === 'g' || kind === 's' ? 10 : 22, c = mkCanvas(Math.ceil(S * dpr), Math.ceil(S * dpr)), x = c.getContext('2d');
    x.scale(dpr, dpr); x.translate(S / 2, S / 2); x.lineCap = x.lineJoin = 'round';
    const disc = (fill, r = S / 2 - 1.5) => { x.fillStyle = fill; x.strokeStyle = '#fff'; x.lineWidth = 1.8; x.beginPath(); x.arc(0, 0, r, 0, TAU); x.fill(); x.stroke(); };
    if (kind === 'g' || kind === 's') { x.fillStyle = POI_COL[kind]; x.strokeStyle = '#fff'; x.lineWidth = 1.5; x.beginPath(); x.arc(0, 0, 3.6, 0, TAU); x.fill(); x.stroke(); }
    else if (kind === 'p') { // fuel: yellow tile with a pump
      x.fillStyle = POI_COL.p; x.strokeStyle = '#141634'; x.lineWidth = 1.6; x.beginPath(); x.roundRect(-9.5, -9.5, 19, 19, 5); x.fill(); x.stroke();
      x.fillStyle = '#141634'; x.fillRect(-5.5, -5.5, 7, 11); x.fillStyle = POI_COL.p; x.fillRect(-4.2, -4.2, 4.4, 3.2);
      x.strokeStyle = '#141634'; x.lineWidth = 1.4; x.beginPath(); x.moveTo(1.5, -2); x.lineTo(4.5, 0); x.lineTo(4.5, 4); x.stroke();
    } else if (kind === 'm') { disc(POI_COL.m); x.fillStyle = '#fff'; x.fillRect(-1.6, -5.5, 3.2, 11); x.fillRect(-5.5, -1.6, 11, 3.2); }
    else if (kind === 'f') { // food: fork and knife
      disc(POI_COL.f); x.strokeStyle = '#fff'; x.lineWidth = 1.4; x.beginPath();
      x.moveTo(-3, -5.5); x.lineTo(-3, 5.5); x.moveTo(-5, -5.5); x.lineTo(-5, -1.5); x.lineTo(-1, -1.5); x.lineTo(-1, -5.5);
      x.moveTo(3, 5.5); x.lineTo(3, -5.5); x.quadraticCurveTo(5.5, -3, 4.5, 0.5); x.lineTo(3, 0.5); x.stroke();
    } else if (kind === 'w') { disc(POI_COL.w); x.fillStyle = '#fff'; x.beginPath(); x.moveTo(0, -6); x.quadraticCurveTo(5, 1, 0, 5); x.quadraticCurveTo(-5, 1, 0, -6); x.fill(); }
    else if (kind === 'mosque') { // dome, minaret and crescent
      disc('#2e9e5b'); x.fillStyle = '#fff';
      x.beginPath(); x.moveTo(-5.5, 4.5); x.lineTo(-5.5, 1.5); x.quadraticCurveTo(-5.5, -4.5, 0, -5); x.quadraticCurveTo(5.5, -4.5, 5.5, 1.5); x.lineTo(5.5, 4.5); x.closePath(); x.fill();
      x.fillStyle = '#2e9e5b'; x.beginPath(); x.arc(0.6, -1, 2, 0, TAU); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(1.4, -1.3, 1.7, 0, TAU); x.fill();
      x.fillStyle = '#2e9e5b'; x.fillRect(-1, 2, 2, 2.5);
    }
    sp = { c, S }; sprites.set(key, sp); return sp;
  }
  const drawSprite = (kind, x, y, k = 1, ctx = g) => { const sp = sprite(kind), S = sp.S * k; ctx.drawImage(sp.c, x - S / 2, y - S / 2, S, S); };
  // the GPS route: dark outline, white casing, colour, and white chevrons every `gap` px pointing the way (P: world -> screen)
  function drawRoute(ctx, pts, P, col, w, gap, vis) {
    if (!pts || pts.length < 2) return;
    const sp = pts.map(([x, z]) => P(x, z));
    ctx.save(); ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath(); sp.forEach(([a, b], i) => ctx[i ? 'lineTo' : 'moveTo'](a, b));
    ctx.strokeStyle = 'rgba(20,22,52,0.85)'; ctx.lineWidth = w + 5; ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = w + 2.5; ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
    if (gap > 0) { // chevrons along the line, from the start
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.4, w * 0.32); const c = w * 0.42;
      let next = gap * 0.6; ctx.beginPath();
      for (let i = 1, acc = 0; i < sp.length; i++) {
        const ax = sp[i - 1][0], ay = sp[i - 1][1], dx = sp[i][0] - ax, dy = sp[i][1] - ay, l = Math.hypot(dx, dy); if (l < 1e-3) continue;
        const ux = dx / l, uy = dy / l;
        while (next <= acc + l) {
          const u = next - acc, x = ax + ux * u, y = ay + uy * u; next += gap;
          if (vis && !vis(x, y)) continue;
          ctx.moveTo(x - ux * c - uy * c, y - uy * c + ux * c); ctx.lineTo(x + ux * c * 0.6, y + uy * c * 0.6); ctx.lineTo(x - ux * c + uy * c, y - uy * c - ux * c);
        }
        acc += l;
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  // a drop pin with a star: the story objective on the big map
  function drawObjectivePin(x, y) {
    g.save(); g.translate(x, y);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(0, 0, 6, 2.4, 0, 0, TAU); g.fill();
    g.fillStyle = '#f6b93b'; g.strokeStyle = '#141634'; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-13, -15, -11, -33, 0, -33); g.bezierCurveTo(11, -33, 13, -15, 0, 0); g.fill(); g.stroke();
    g.restore(); drawStar(g, x, y - 20, 7.5);
  }
  const fuelScale = s => clamp(0.6 + 0.2 * Math.log2(s / 0.25), 0.6, 1.15); // pump icons grow with the zoom
  function drawArrow(ctx, x, y, dir, sz, fill = '#141634') { // the player: navy arrow with a white rim and a soft halo (co-op teammates: their colour, no halo)
    ctx.save(); ctx.translate(x, y);
    if (fill === '#141634') { ctx.fillStyle = 'rgba(232,49,122,0.16)'; ctx.beginPath(); ctx.arc(0, 0, sz * 1.9, 0, TAU); ctx.fill(); }
    ctx.rotate(Math.atan2(dir?.z ?? -1, dir?.x ?? 0) + Math.PI / 2);
    ctx.fillStyle = fill; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(0, -sz); ctx.lineTo(sz * 0.72, sz * 0.75); ctx.lineTo(0, sz * 0.38); ctx.lineTo(-sz * 0.72, sz * 0.75); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  function drawPin(x, y, fill, label, scale = 1) {
    g.save(); g.translate(x, y); g.scale(scale, scale);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(0, 0, 5, 2, 0, 0, TAU); g.fill();
    g.fillStyle = fill; g.strokeStyle = '#fff'; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-12, -14, -10, -30, 0, -30); g.bezierCurveTo(10, -30, 12, -14, 0, 0); g.fill(); g.stroke();
    if (label) { g.fillStyle = '#fff'; g.font = '800 14px "Baloo Da 2", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 0, -18); }
    else { g.fillStyle = '#fff'; g.beginPath(); g.arc(0, -18, 4, 0, TAU); g.fill(); }
    g.restore();
  }
  function drawStar(ctx, x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.closePath(); ctx.fillStyle = '#f6b93b'; ctx.strokeStyle = '#141634'; ctx.lineWidth = 2; ctx.fill(); ctx.stroke();
  }
  function dot(x, y, r, fill, glyph, ring) {
    if (ring) { g.strokeStyle = ring; g.lineWidth = 3; g.beginPath(); g.arc(x, y, r + 4, 0, TAU); g.stroke(); }
    g.fillStyle = fill; g.strokeStyle = '#141634'; g.lineWidth = 2.2; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.stroke();
    if (glyph) { g.fillStyle = '#141634'; g.font = `800 ${Math.round(r * 1.25)}px "Baloo Da 2", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(glyph, x, y + r * 0.08); }
  }
  function anchorGlyph(x, y) {
    g.strokeStyle = '#fff'; g.lineWidth = 1.8; g.lineCap = 'round'; g.beginPath();
    g.arc(x, y - 4.5, 1.6, 0, TAU); g.moveTo(x, y - 3); g.lineTo(x, y + 5); g.moveTo(x - 3, y - 1); g.lineTo(x + 3, y - 1);
    g.moveTo(x - 5, y + 1.5); g.quadraticCurveTo(x - 4, y + 5.5, x, y + 5.5); g.quadraticCurveTo(x + 4, y + 5.5, x + 5, y + 1.5); g.stroke();
  }

  // ---------------------------------------------------------------- big map redraw
  function drawGeo(Wd, Hd, ds) {
    const { cx, cz } = view; want.length = 0; useN++;
    if (ds <= baseS * 1.3) { g.imageSmoothingQuality = ds < baseS * 0.75 ? 'high' : 'low'; blitWorld(g, base, baseS, cx, cz, ds, Wd, Hd); return; }
    const k = clamp(Math.ceil(Math.log2(ds / baseS) - 0.3), 1, MAX_KK), sk = baseS * 2 ** k, span = TILE / sk;
    const nTx = Math.ceil(2 * HX / span), nTz = Math.ceil(2 * HZ / span);
    const tx0 = Math.max(0, Math.floor((cx - Wd / 2 / ds + HX) / span)), tx1 = Math.min(nTx - 1, Math.floor((cx + Wd / 2 / ds + HX) / span));
    const tz0 = Math.max(0, Math.floor((cz - Hd / 2 / ds + HZ) / span)), tz1 = Math.min(nTz - 1, Math.floor((cz + Hd / 2 / ds + HZ) / span));
    const ex = tx => Math.round((tx * span - HX - cx) * ds + Wd / 2), ez = tz => Math.round((tz * span - HZ - cz) * ds + Hd / 2);
    let missing = false;
    for (let tz = tz0; tz <= tz1 && !missing; tz++) for (let tx = tx0; tx <= tx1; tx++) if (!tiles.has(tkey(k, tx, tz))) { missing = true; break; }
    if (missing) { g.imageSmoothingQuality = 'low'; blitWorld(g, base, baseS, cx, cz, ds, Wd, Hd); }
    for (let tz = tz0; tz <= tz1; tz++) for (let tx = tx0; tx <= tx1; tx++) {
      const key = tkey(k, tx, tz), dx = ex(tx), dy = ez(tz), dw = ex(tx + 1) - dx, dh = ez(tz + 1) - dy, t = tiles.get(key);
      if (t) {
        t.used = useN; g.drawImage(t.cv, dx, dy, dw, dh);
        if (t.dep) { // rendered before some streamed buildings arrived: redo it once they have, else keep asking for them
          const d = Math.hypot(dx + dw / 2 - Wd / 2, dy + dh / 2 - Hd / 2);
          if (t.dep.some(b => bcache.has(b))) want.push({ k, tx, tz, key, d, redo: true });
          else for (const b of t.dep) requestB(b, Math.hypot((kix(b) + 0.5) * TS - cx, (kiz(b) + 0.5) * TS - cz));
        }
        continue;
      }
      for (let j = 1; j <= 3 && k - j >= 1; j++) { // a coarser cached tile stands in until this one is rendered
        const a = tiles.get(tkey(k - j, tx >> j, tz >> j)); if (!a) continue;
        const f = TILE >> j, sx = (tx - ((tx >> j) << j)) * f, sy = (tz - ((tz >> j) << j)) * f;
        a.used = useN; g.drawImage(a.cv, sx, sy, f, f, dx, dy, dw, dh); break;
      }
      want.push({ k, tx, tz, key, d: Math.hypot(dx + dw / 2 - Wd / 2, dy + dh / 2 - Hd / 2) });
    }
  }
  const PX = { x: new Float32Array(4096), y: new Float32Array(4096) };
  function roadLabels(W, H, X, Y) {
    const s = view.s; if (s < LABEL_MIN_S[0]) return;
    const m = 40 / s, list = collectRoads(RI, view.cx - W / 2 / s - m, view.cz - H / 2 / s - m, view.cx + W / 2 / s + m, view.cz + H / 2 / s + m);
    const cand = [];
    for (const r of list) { if (RI.name[r] < 0 || s < LABEL_MIN_S[RI.cls[r]]) continue; cand.push(r); }
    cand.sort((a, b) => RI.cls[a] - RI.cls[b] || RI.deck[b] - RI.deck[a]);
    const ranges = cand.map(r => [RI.lo[r], RI.hi[r]]); // collectRoads' ranges are overwritten by later queries
    const placed = new Map();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    cand.forEach((r, ci) => {
      const txt = roadName(r); if (!txt) return;
      const major = RI.cls[r] <= 2, font = major ? '600 13px "Hind Siliguri", sans-serif' : '400 12px "Hind Siliguri", sans-serif';
      const tw = textW(font, txt), need = tw + 16, hh = major ? 16 : 15, gap = major ? 320 : 240;
      const a = RI.roads[r], [lo, hi] = ranges[ci], n = hi - lo + 1;
      if (PX.x.length < n) { PX.x = new Float32Array(n * 2); PX.y = new Float32Array(n * 2); }
      const px = PX.x, py = PX.y;
      let total = 0;
      for (let k = 0; k < n; k++) { px[k] = X(a[1 + (lo + k) * 2]); py[k] = Y(a[2 + (lo + k) * 2]); if (k) total += Math.hypot(px[k] - px[k - 1], py[k] - py[k - 1]); }
      if (total < need) return;
      const seen = placed.get(txt) || []; placed.set(txt, seen);
      let i = 0;
      while (i < n - 1) {
        const a0 = Math.atan2(py[i + 1] - py[i], px[i + 1] - px[i]); let j = i, len = 0;
        while (j < n - 1) {
          const sl = Math.hypot(px[j + 1] - px[j], py[j + 1] - py[j]);
          if (j > i) { let da = Math.abs(Math.atan2(py[j + 1] - py[j], px[j + 1] - px[j]) - a0); if (da > Math.PI) da = TAU - da; if (da > 0.3) break; }
          len += sl; j++;
        }
        if (len < need) { i++; continue; }
        const cx0 = px[i], cy0 = py[i];
        const devOf = jj => { const dx = px[jj] - cx0, dy = py[jj] - cy0, l = Math.hypot(dx, dy) || 1; let dv = 0; for (let k = i + 1; k < jj; k++) dv = Math.max(dv, Math.abs((px[k] - cx0) * dy - (py[k] - cy0) * dx) / l); return dv; };
        while (j > i + 1 && devOf(j) > 3.5) j--; // a gentle curve: shorten the run until it is straight enough
        const cdx = px[j] - cx0, cdy = py[j] - cy0, cl = Math.hypot(cdx, cdy);
        if (cl < need) { i++; continue; }
        const ux = cdx / cl, uy = cdy / cl;
        let ang = Math.atan2(uy, ux); if (ang > Math.PI / 2) ang -= Math.PI; else if (ang < -Math.PI / 2) ang += Math.PI;
        const nPos = Math.max(1, Math.floor((cl - need) / gap) + 1), step = nPos > 1 ? (cl - need) / (nPos - 1) : 0;
        for (let q = 0; q < nPos; q++) {
          const along = nPos > 1 ? need / 2 + q * step : cl / 2, lx = cx0 + ux * along, ly = cy0 + uy * along;
          if (lx < 20 || ly < 12 || lx > W - 20 || ly > H - 12) continue;
          if (seen.some(p => (p[0] - lx) ** 2 + (p[1] - ly) ** 2 < gap * gap)) continue;
          const boxes = [], ns = Math.max(1, Math.ceil(tw / hh));
          for (let b = 0; b <= ns; b++) { const o = -tw / 2 + tw * b / ns, bx = lx + ux * o, by = ly + uy * o; boxes.push([bx - hh / 2, by - hh / 2, bx + hh / 2, by + hh / 2]); }
          if (!collFits(boxes)) continue;
          collAdd(boxes); seen.push([lx, ly]);
          g.save(); g.translate(lx, ly); g.rotate(ang); halo(txt, 0, 0, font, major ? '#3b3524' : '#4a4d5c', '#ffffff', 3.5); g.restore();
        }
        i = j;
      }
    });
  }
  function areaLabelPass(W, H, X, Y) {
    const s = view.s; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const kind of ['area', 'place', 'park', 'water']) {
      if (kind === 'area' && (s < 0.08 || s > 6)) continue;
      if (kind === 'place' && s < 0.4) continue;
      if ((kind === 'park' || kind === 'water') && s < 0.55) continue;
      const font = kind === 'area' ? '800 14px "Baloo Da 2", sans-serif' : '600 12px "Hind Siliguri", sans-serif';
      const fill = kind === 'area' ? '#55597a' : kind === 'place' ? '#45485c' : kind === 'park' ? '#2f6b2f' : '#1f5f8f';
      for (const l of areaLabels) {
        if (l[2] !== kind) continue;
        const x = X(l[0]), y = Y(l[1]); if (x < -80 || y < -20 || x > W + 80 || y > H + 20) continue;
        const txt = pick(l[3], l[4]); if (!txt) continue;
        const w = textW(font, txt), box = [[x - w / 2 - 3, y - 9, x + w / 2 + 3, y + 9]];
        if (!collFits(box)) continue; collAdd(box); halo(txt, x, y, font, fill, '#ffffffd8', 3.5);
      }
    }
  }
  function redraw() {
    const t1 = performance.now(); dirty = false;
    const st = getState() || {}; lastState = st; reqN++;
    const W = vw, H = vh, Wd = cv.width, Hd = cv.height, s = view.s, ds = s * dpr;
    g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingEnabled = true;
    g.fillStyle = COL.out; g.fillRect(0, 0, Wd, Hd);
    drawGeo(Wd, Hd, ds);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const X = x => (x - view.cx) * s + W / 2, Y = z => (z - view.cz) * s + H / 2;
    const vis = (x, y, m = 30) => x > -m && y > -m && x < W + m && y < H + m;
    hits.length = 0; pinHits.length = 0; coll.clear();
    g.lineCap = g.lineJoin = 'round';
    // search highlight (a road) and the GPS route
    if (hl && hl.type === 'road') {
      g.strokeStyle = 'rgba(25,167,160,0.45)'; g.lineWidth = Math.max(9, Math.min(26, 14 * s)); g.beginPath();
      for (const r of hl.ways) { const a = RI.roads[r]; for (let k = 1; k < a.length; k += 2) g[k > 1 ? 'lineTo' : 'moveTo'](X(a[k]), Y(a[k + 1])); }
      g.stroke();
    }
    const route = st.route;
    if (route && route.pts && route.pts.length > 1) drawRoute(g, route.pts, (x, z) => [X(x), Y(z)], route.pin ? '#e8317a' : '#e8a317', 5.5, 46, (x, y) => vis(x, y, 10));
    // labels and icons, placed without overlaps
    areaLabelPass(W, H, X, Y);
    const placeIcon = (kind, wx, wz, title, sub, r = 10, k = 1) => {
      const x = X(wx), y = Y(wz); if (!vis(x, y, 12)) return false;
      r *= k; const box = [[x - r, y - r, x + r, y + r]]; if (!collFits(box)) return false;
      collAdd(box); drawSprite(kind, x, y, k); hits.push({ x, y, r: Math.max(8, r + 3), wx, wz, title, sub }); return true;
    };
    if (layers.fuel) {
      const fuel = st.fuel && st.fuel.length ? st.fuel : fuelPois, fk = fuelScale(s);
      for (const f of fuel) placeIcon('p', f.x, f.z, (f.en || f.bn ? pick(f.en, f.bn) : f.name) || pick(...POI_KIND.p), pick(...POI_KIND.p), 11, fk);
    }
    roadLabels(W, H, X, Y);
    if (layers.mosques && s >= 0.9) {
      let list = mosques;
      if (WM) { // per streamed tile: from fetched tiles, or harvested from tiles the stream has loaded
        list = []; const m = 60;
        const ix0 = Math.floor((view.cx - W / 2 / s - m) / TS), ix1 = Math.floor((view.cx + W / 2 / s + m) / TS), iz0 = Math.floor((view.cz - H / 2 / s - m) / TS), iz1 = Math.floor((view.cz + H / 2 / s + m) / TS);
        for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
          const key = bkey(ix, iz); if (!mCount.has(key)) continue;
          let mq = mosqueMap.get(key); if (!mq && probeLoaded(key)) mq = mosqueMap.get(key);
          if (mq) for (const q of mq) list.push(q);
        }
      }
      for (const mq of list) placeIcon('mosque', mq.x, mq.z, pick('Mosque', 'মসজিদ'), '');
    }
    const named = [];
    if (layers.shops && s >= 1.5) {
      const x0 = view.cx - W / 2 / s - 20, x1 = view.cx + W / 2 / s + 20, z0 = view.cz - H / 2 / s - 20, z1 = view.cz + H / 2 / s + 20;
      const inView = { m: [], f: [], w: [], g: [], s: [], p: [] };
      gridEach(PG, x0, z0, x1, z1, j => { const p = pois[j]; if (p[0] >= x0 && p[0] <= x1 && p[1] >= z0 && p[1] <= z1) inView[p[2]].push(p); });
      for (const kind of ['m', 'f', 'w']) for (const p of inView[kind]) {
        const nm = pick(p[3], p[4]);
        if (placeIcon(kind, p[0], p[1], nm || pick(...POI_KIND[kind]), pick(...POI_KIND[kind])) && nm && s >= 3.5) named.push([X(p[0]), Y(p[1]), nm, kind]);
      }
      if (s >= 4) for (const p of [...inView.g, ...inView.s]) {
        const x = X(p[0]), y = Y(p[1]); drawSprite(p[2], x, y); hits.push({ x, y, r: 7, wx: p[0], wz: p[1], title: pick(p[3], p[4]) || pick(...POI_KIND[p[2]]), sub: pick(...POI_KIND[p[2]]) });
      }
    }
    g.textAlign = 'left'; g.textBaseline = 'middle';
    for (const [x, y, nm, kind] of named) { // shop names beside their icons, when there is room
      const font = '600 12px "Hind Siliguri", sans-serif', w = textW(font, nm), box = [[x + 12, y - 8, x + 15 + w, y + 8]];
      if (!collFits(box)) continue; collAdd(box); halo(nm, x + 13, y, font, kind === 'm' ? '#b0225c' : kind === 'w' ? '#1f6f9f' : '#a8560f', '#ffffff', 3);
    }
    // vehicles, to scale with a minimum size
    if (layers.vehicles && s >= 0.9) for (const v of st.vehicles || []) {
      const x = X(v.x), y = Y(v.z); if (!vis(x, y)) continue;
      const L = Math.max(7, (VEH_LEN[v.t] || 4.4) * s), Wv = Math.max(3.5, L * (v.t === 'bus' ? 0.25 : 0.45));
      g.save(); g.translate(x, y); g.rotate(-(v.a || 0));
      g.fillStyle = cssCol(v.color) || VEH_COL[v.t] || '#ffffff'; g.strokeStyle = '#141634'; g.lineWidth = 1.2;
      g.fillRect(-L / 2, -Wv / 2, L, Wv); g.strokeRect(-L / 2, -Wv / 2, L, Wv); g.restore();
    }
    for (const b of st.barrels || []) { const x = X(b.x), y = Y(b.z); if (vis(x, y)) dot(x, y, 4.5, '#ff7a00'); }
    // survivors, ghat, car, objective
    g.textAlign = 'center';
    if (layers.survivors) for (const n of st.npcs || []) {
      const x = X(n.x), y = Y(n.z); if (!vis(x, y, 60)) continue;
      const cur = !!n.current, r = cur ? 11 : 8, nm = n.name || '';
      dot(x, y, r, cur ? '#f6b93b' : '#19a7a0', Array.from(nm)[0] || '', cur ? '#e8317a' : null);
      if (cur || s >= 0.25) { g.textBaseline = 'alphabetic'; halo(nm, x, y - r - (cur ? 9 : 6), '600 13px "Hind Siliguri", sans-serif', '#141634'); }
      hits.push({ x, y, r: r + 4, wx: n.x, wz: n.z, title: nm, sub: [n.role, pick('Survivor', 'বেঁচে থাকা মানুষ')].filter(Boolean).join(' · ') });
    }
    if (st.ghat) {
      const x = X(st.ghat.x), y = Y(st.ghat.z), nm = st.ghat.name || pick('Sadarghat launch terminal', 'সদরঘাট লঞ্চ টার্মিনাল');
      if (vis(x, y, 80)) { dot(x, y, 10, '#3fa9e0'); anchorGlyph(x, y); g.textBaseline = 'alphabetic'; halo(nm, x, y - 16, '600 13px "Hind Siliguri", sans-serif', '#0f3d5c'); hits.push({ x, y, r: 14, wx: st.ghat.x, wz: st.ghat.z, title: nm, sub: pick('Launch terminal', 'লঞ্চ টার্মিনাল') }); }
    }
    if (st.starter) {
      const x = X(st.starter.x), y = Y(st.starter.z);
      if (vis(x, y, 60)) {
        g.fillStyle = '#ffffff'; g.strokeStyle = '#e8317a'; g.lineWidth = 2.5; g.beginPath(); g.roundRect(x - 10, y - 6, 20, 12, 4); g.fill(); g.stroke();
        g.fillStyle = '#141634'; g.fillRect(x - 3, y - 4, 7, 8);
        g.textBaseline = 'alphabetic'; halo(pick('Your car', 'আপনার গাড়ি'), x, y - 12, '600 13px "Hind Siliguri", sans-serif', '#b0225c');
        hits.push({ x, y, r: 13, wx: st.starter.x, wz: st.starter.z, title: pick('Your car', 'আপনার গাড়ি'), sub: pick('White sedan', 'সাদা সেডান') });
      }
    }
    if (st.objective) {
      const x = X(st.objective.x), y = Y(st.objective.z);
      if (vis(x, y, 40)) { drawObjectivePin(x, y); hits.push({ x, y: y - 18, r: 16, wx: st.objective.x, wz: st.objective.z, title: st.objective.text || pick('Objective', 'লক্ষ্য'), sub: pick('Objective', 'লক্ষ্য') }); }
    }
    // pins: the active one pink with its route distance
    const pins = st.pins || [], act = pins.find(p => p.n === st.activePin) || null, p0 = st.player || { x: 0, z: 0 };
    for (const p of pins) {
      const x = X(p.x), y = Y(p.z), isA = p === act; if (!vis(x, y, 40)) continue;
      drawPin(x, y, isA ? '#e8317a' : '#c26a8f', digits(p.n), isA ? 1.1 : 0.95);
      pinHits.push({ x, y: y - 18, n: p.n });
      if (isA) {
        const d = route && route.pin ? route.len : Math.hypot(p.x - p0.x, p.z - p0.z);
        g.textAlign = 'center'; g.textBaseline = 'alphabetic';
        halo(pick('Pin {n} · {d}', 'পিন {n} · {d}').replace('{n}', digits(p.n)).replace('{d}', fmtDist(d)), x, y - 40, '600 13px "Hind Siliguri", sans-serif', '#ffffff', '#141634', 3.5);
      }
    }
    if (sel) { const x = X(sel.x), y = Y(sel.z); if (vis(x, y, 40)) drawPin(x, y, '#141634', '', 0.9); }
    for (const q of st.players || []) { const x = X(q.x), y = Y(q.z); if (!vis(x, y, 40)) continue; drawArrow(g, x, y, q.dir, 9, q.color || '#19a7a0'); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; halo(q.name || '', x, y - 14, '600 12px "Hind Siliguri", sans-serif', q.down ? '#ff9a9a' : '#ffffff', '#141634', 3); } // co-op teammates
    if (st.player) drawArrow(g, X(st.player.x), Y(st.player.z), st.player.dir, 11);
    // scale bar and north arrow
    const maxM = 110 / s, pow = 10 ** Math.floor(Math.log10(maxM)), nice = [5, 2, 1].map(f => f * pow).find(v => v <= maxM) || pow, bw = nice * s;
    const sx = 14, sy = H - 52;
    g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillRect(sx - 4, sy - 18, bw + 8, 26);
    g.strokeStyle = '#141634'; g.lineWidth = 2; g.lineCap = 'butt'; g.beginPath(); g.moveTo(sx, sy - 5); g.lineTo(sx, sy); g.lineTo(sx + bw, sy); g.lineTo(sx + bw, sy - 5); g.stroke();
    g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = '#141634'; g.font = '600 12px "Hind Siliguri", sans-serif'; g.fillText(fmtDist(nice), sx + 2, sy - 6);
    const nx = W - 34, ny = 84;
    g.fillStyle = '#141634e0'; g.strokeStyle = '#f6b93b'; g.lineWidth = 2; g.beginPath(); g.arc(nx, ny, 18, 0, TAU); g.fill(); g.stroke();
    g.fillStyle = '#e8317a'; g.beginPath(); g.moveTo(nx, ny - 13); g.lineTo(nx + 5, ny); g.lineTo(nx - 5, ny); g.closePath(); g.fill();
    g.fillStyle = '#fdf6e9'; g.beginPath(); g.moveTo(nx, ny + 13); g.lineTo(nx + 5, ny); g.lineTo(nx - 5, ny); g.closePath(); g.fill();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 11px "Baloo Da 2", sans-serif'; g.fillStyle = '#f6b93b'; g.fillText(pick('N', 'উ'), nx, ny + 28);
    const ms = performance.now() - t1;
    stats.redraws++; stats.redrawMs += ms; stats.lastRedrawMs = ms; stats.maxRedrawMs = Math.max(stats.maxRedrawMs, ms);
  }

  // ---------------------------------------------------------------- info card
  function showCard(target) {
    sel = target; const st = lastState || getState() || {}, p = st.player || { x: 0, z: 0 };
    let title = '', l1 = '';
    const area = areaName(target.x, target.z);
    if (target.entry) {
      const e = target.entry; title = pick(e.en, e.bn);
      const ty = e.type === 'poi' ? pick(...POI_KIND[e.kind] || POI_KIND.g) : pick(...TYPE_NAME[e.type]);
      l1 = [ty, e.type === 'area' ? '' : area].filter(Boolean).join(' · ');
    } else if (target.hit) {
      title = target.hit.title; const nr = nearestRoad(RI, target.x, target.z, { maxDist: 60, preferDeck: true, named: true });
      l1 = [target.hit.sub, nr && RI.name[nr.i] >= 0 ? roadName(nr.i) : '', area].filter(Boolean).join(' · ');
    } else {
      const nr = nearestRoad(RI, target.x, target.z, { maxDist: 150, preferDeck: true });
      if (nr && nr.edge < 30) { title = roadName(nr.i) || pick('Unnamed road', 'নামহীন রাস্তা'); l1 = [roadCls(nr.i), area].join(' · '); }
      else { title = area; l1 = nr && RI.name[nr.i] >= 0 ? pick('Near {r}', '{r}-এর কাছে').replace('{r}', roadName(nr.i)) : ''; }
    }
    cardH.textContent = title; cardP1.textContent = l1;
    cardP2.textContent = pick('{d} from you', 'আপনার থেকে {d} দূরে').replace('{d}', fmtDist(Math.hypot(target.x - p.x, target.z - p.z)));
    card.classList.add('cm-show'); dirty = true;
  }
  function hideCard() { sel = null; hl = null; card.classList.remove('cm-show'); dirty = true; }

  // ---------------------------------------------------------------- search
  const kindName = e => e.type === 'poi' ? pick(...POI_KIND[e.kind] || POI_KIND.g) : pick(...TYPE_NAME[e.type]);
  function renderResults() {
    resEl.textContent = '';
    const q = input.value.trim();
    sBox.classList.toggle('cm-has', !!input.value);
    if (!q) { resEl.classList.remove('cm-show'); input.setAttribute('aria-expanded', 'false'); return; }
    const p = (lastState || getState() || {}).player || { x: 0, z: 0 };
    results = searchPlaces(SI(), q, p.x, p.z, 8); resActive = clamp(resActive, 0, Math.max(0, results.length - 1));
    if (!results.length) { const li = el('li', 'cm-none', resEl); li.textContent = pick('No matches', 'কিছু পাওয়া যায়নি'); }
    results.forEach((r, i) => {
      const e = r.e, li = el('li', '', resEl); li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(i === resActive));
      li.id = resEl.id + '-' + i;
      const ic = el('i', '', li); ic.style.background = e.type === 'poi' ? POI_COL[e.kind] || '#888' : TYPE_COL[e.type];
      const sp = el('span', '', li), b = el('b', '', sp), sm = el('small', '', sp), em = el('em', '', li);
      b.textContent = pick(e.en, e.bn) || e.en || e.bn; sm.textContent = [kindName(e), e.type === 'area' ? '' : areaName(e.x, e.z)].filter(Boolean).join(' · ');
      em.textContent = fmtDist(r.d);
      li.addEventListener('pointerdown', ev => ev.preventDefault()); // keep the input focused until click
      li.addEventListener('click', ev => { ev.stopPropagation(); choose(i); });
    });
    if (results.length) input.setAttribute('aria-activedescendant', resEl.id + '-' + resActive); else input.removeAttribute('aria-activedescendant');
    resEl.classList.add('cm-show'); input.setAttribute('aria-expanded', 'true');
  }
  function onSearchInput() { resActive = 0; renderResults(); }
  function choose(i) {
    const r = results[i]; if (!r) return; const e = r.e;
    input.value = pick(e.en, e.bn) || e.en; resEl.classList.remove('cm-show'); input.setAttribute('aria-expanded', 'false'); input.blur();
    hl = e;
    if (e.bb) { const bw = Math.max(60, e.bb[2] - e.bb[0]), bh = Math.max(60, e.bb[3] - e.bb[1]); flyTo((e.bb[0] + e.bb[2]) / 2, (e.bb[1] + e.bb[3]) / 2, clamp(Math.min(vw * 0.7 / bw, vh * 0.6 / bh), 0.25, 4)); }
    else flyTo(e.x, e.z, e.type === 'poi' ? Math.max(view.s, 3.5) : e.type === 'area' ? 1.1 : 1.6);
    showCard({ x: e.x, z: e.z, entry: e }); hl = e;
  }
  const stopKeys = e => e.stopPropagation();
  input.addEventListener('input', onSearchInput);
  input.addEventListener('keyup', stopKeys); input.addEventListener('keypress', stopKeys);
  input.addEventListener('keydown', e => {
    e.stopPropagation(); // typing must never reach the game's key handlers
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (results.length) { resActive = (resActive + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length; renderResults(); } }
    else if (e.key === 'Enter') { e.preventDefault(); if (!results.length) renderResults(); choose(resActive); }
    else if (e.key === 'Escape') { e.preventDefault(); if (input.value) { input.value = ''; onSearchInput(); } else input.blur(); }
  });
  input.addEventListener('focus', () => { if (input.value.trim()) renderResults(); });
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) { resEl.classList.remove('cm-show'); input.setAttribute('aria-expanded', 'false'); } }, 150));

  // ---------------------------------------------------------------- pointer, wheel and keys
  const ptrs = new Map(); let drag = null, pinch = null;
  function click(btn, mx, my) {
    const ph = pinHits.slice().reverse().find(p => Math.hypot(mx - p.x, my - p.y) < 16);
    if (ph) { if (btn === 2) actions.removePin?.(ph.n); else actions.selectPin?.(ph.n); markDirty(); return; }
    if (btn !== 0) return;
    let hb = null, hd = Infinity;
    for (const h of hits) { const d = Math.hypot(mx - h.x, my - h.y); if (d < h.r && d < hd) { hd = d; hb = h; } }
    hl = null;
    if (hb) { showCard({ x: hb.wx, z: hb.wz, hit: hb }); return; }
    const w = toWorld(mx, my); if (Math.abs(w.x) > HX || Math.abs(w.z) > HZ) { hideCard(); return; }
    showCard({ x: w.x, z: w.z });
  }
  cv.addEventListener('pointerdown', e => {
    if (input === document.activeElement) input.blur();
    try { cv.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer tracks */ }
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    anim = null; inertia = null;
    if (ptrs.size === 1) drag = { x: e.clientX, y: e.clientY, cx: view.cx, cz: view.cz, moved: false, btn: e.button, samples: [[performance.now(), e.clientX, e.clientY]] };
    else if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, s0: view.s, w: toWorld(mx, my) }; if (drag) drag.moved = true;
    }
  });
  cv.addEventListener('pointermove', e => {
    const p = ptrs.get(e.pointerId); if (!p) return; p.x = e.clientX; p.y = e.clientY;
    if (pinch && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      view.s = clamp(pinch.s0 * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d0, S_MIN, S_MAX);
      view.cx = pinch.w.x - (mx - vw / 2) / view.s; view.cz = pinch.w.z - (my - vh / 2) / view.s; clampView(); dirty = true; return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 5) { drag.moved = true; cv.classList.add('cm-drag'); if (follow) setFollow(false); }
    if (drag.moved) {
      view.cx = drag.cx - dx / view.s; view.cz = drag.cz - dy / view.s; clampView(); dirty = true;
      const now = performance.now(); drag.samples.push([now, e.clientX, e.clientY]); while (drag.samples.length > 2 && now - drag.samples[0][0] > 100) drag.samples.shift();
    }
  });
  const endPtr = e => {
    if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId); cv.classList.remove('cm-drag');
    if (pinch) { if (ptrs.size < 2) { pinch = null; const r = [...ptrs.values()][0]; drag = r ? { x: r.x, y: r.y, cx: view.cx, cz: view.cz, moved: true, btn: 0, samples: [] } : null; } return; }
    const d = drag; drag = null; if (!d || e.type === 'pointercancel') return;
    if (!d.moved) { const r = cv.getBoundingClientRect(); click(d.btn, e.clientX - r.left, e.clientY - r.top); return; }
    const sm = d.samples; if (sm.length < 2) return;
    const a = sm[0], b = sm[sm.length - 1], dt = Math.max(24, b[0] - a[0]); // a floor on dt and a speed cap tame bursty events
    if (performance.now() - b[0] < 60) {
      let vx = (b[1] - a[1]) / dt, vy = (b[2] - a[2]) / dt; const sp = Math.hypot(vx, vy);
      if (sp > 2.5) { vx *= 2.5 / sp; vy *= 2.5 / sp; }
      if (sp > 0.12) inertia = { vx, vy };
    }
  };
  cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('wheel', e => {
    e.preventDefault(); anim = null; inertia = null;
    const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 300 : 1), r = cv.getBoundingClientRect();
    zoomAt(Math.exp(-clamp(dy, -300, 300) * 0.0018), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  function onKey(e) { // capture phase, only while the map is open
    if (e.target === input) return;
    if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); if (card.classList.contains('cm-show')) hideCard(); else close(); return; }
    if (e.code === 'Equal' || e.code === 'NumpadAdd') zoomAnim(1.8);
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') zoomAnim(1 / 1.8);
  }
  const onResize = () => { if (opened) sizeCanvas(); };
  window.addEventListener('resize', onResize);
  const onFonts = () => { twCache.clear(); dirty = true; };
  document.fonts?.addEventListener?.('loadingdone', onFonts);

  // ---------------------------------------------------------------- loop (runs only while open)
  function tick(now) {
    raf = 0; if (!opened) return;
    const dt = Math.min(50, now - (lastT || now)); lastT = now;
    if (anim) {
      const f = clamp((now - anim.t0) / anim.dur, 0, 1), e = 1 - (1 - f) ** 3, { a, b } = anim;
      view.cx = a.cx + (b.cx - a.cx) * e; view.cz = a.cz + (b.cz - a.cz) * e; view.s = a.s * (b.s / a.s) ** e; dirty = true; if (f >= 1) anim = null;
    } else if (inertia) {
      view.cx -= inertia.vx * dt / view.s; view.cz -= inertia.vy * dt / view.s; clampView();
      const k = Math.exp(-dt / 300); inertia.vx *= k; inertia.vy *= k; dirty = true;
      if (Math.hypot(inertia.vx, inertia.vy) < 0.02) inertia = null;
    }
    if (now - pollT > 200) { // cheap change detection: redraw when the world moved under the map
      pollT = now; const st = getState() || {}, p = st.player || { x: 0, z: 0, dir: {} };
      const sg = [Math.round(p.x * 2), Math.round(p.z * 2), Math.round((p.dir?.x || 0) * 20), Math.round((p.dir?.z || 0) * 20), (st.vehicles || []).length, (st.pins || []).length, st.activePin, st.route ? st.route.len | 0 : -1, ...(st.players || []).map(q => Math.round(q.x / 4) + ':' + Math.round(q.z / 4))].join();
      if (sg !== sig) { sig = sg; dirty = true; }
      if (follow && !anim && !drag && (Math.abs(view.cx - p.x) > 0.2 || Math.abs(view.cz - p.z) > 0.2)) { view.cx = p.x; view.cz = p.z; dirty = true; }
    }
    if (dirty) redraw();
    if (renderQueued(10)) dirty = true;
    raf = requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- minimap
  let mini = null;
  function drawMini(ctx, size = 200, zoomLevel = 1) {
    const st = getState() || {}, p = st.player; if (!p) return;
    const z = clamp(zoomLevel | 0, 0, 2), ms = MINI_Z[z] * size / 200, R = size / 2;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, size, size);
    ctx.beginPath(); ctx.arc(R, R, R, 0, TAU); ctx.clip();
    ctx.fillStyle = COL.out; ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    if (ms <= baseS * 1.05) blitWorld(ctx, base, baseS, p.x, p.z, ms, size, size);
    else {
      const C = size * 3, now = performance.now();
      const moved = !mini || mini.ms !== ms || mini.C !== C || Math.abs(p.x - mini.cx) * ms > size * 0.9 || Math.abs(p.z - mini.cz) * ms > size * 0.9;
      if (moved || (mini.dep && (mini.stale || now > mini.retry))) { // streamed buildings still missing: retry with back-off
        const t1 = now;
        if (!mini || mini.C !== C) mini = { cv: mkCanvas(C, C), C };
        if (moved) Object.assign(mini, { ms, cx: p.x, cz: p.z, tries: 0 }); else mini.tries++;
        const mg = mini.cv.getContext('2d', { alpha: false }), x0 = mini.cx - C / 2 / ms, z0 = mini.cz - C / 2 / ms;
        mg.setTransform(ms, 0, 0, ms, -x0 * ms, -z0 * ms);
        const dep = paintGeo(mg, x0, z0, x0 + C / ms, z0 + C / ms, ms, 1, { bldMin: 0.45 }); // near the player: the stream has these, no fetching
        mini.dep = dep.length ? dep : null; mini.stale = false; mini.retry = now + Math.min(12000, 1500 * 2 ** mini.tries);
        stats.miniCacheMs = Math.round(performance.now() - t1);
      }
      ctx.drawImage(mini.cv, R - C / 2 - (p.x - mini.cx) * ms, R - C / 2 - (p.z - mini.cz) * ms);
    }
    const P = (x, z) => [R + (x - p.x) * ms, R + (z - p.z) * ms], inside = (x, y, m) => (x - R) ** 2 + (y - R) ** 2 < (R - m) ** 2;
    ctx.lineCap = ctx.lineJoin = 'round';
    if (layers.fuel) { // petrol pumps (the layer toggle of the big map applies here too)
      const fuel = st.fuel && st.fuel.length ? st.fuel : fuelPois, k = [0.5, 0.58, 0.68][z] * size / 200, rr = 11 * k;
      for (const f of fuel) { const [x, y] = P(f.x, f.z); if (inside(x, y, rr)) drawSprite('p', x, y, k, ctx); }
    }
    const route = st.route;
    if (route && route.pts && route.pts.length > 1) {
      drawRoute(ctx, route.pts, P, route.pin ? '#e8317a' : '#e8a317', 4, 30, (x, y) => inside(x, y, 6));
      const e = route.pts[route.pts.length - 1], [ex, ey] = P(e[0], e[1]);
      if (inside(ex, ey, 6)) { ctx.fillStyle = '#141634'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(ex, ey, 4.5, 0, TAU); ctx.fill(); ctx.stroke(); }
    }
    for (const v of st.vehicles || []) {
      const [x, y] = P(v.x, v.z); if (!inside(x, y, 4)) continue;
      const L = Math.max(6, (VEH_LEN[v.t] || 4.4) * ms * 1.4), Wv = Math.max(3, L * (v.t === 'bus' ? 0.3 : 0.5));
      const mine = v.starter || (st.starter && Math.abs(st.starter.x - v.x) < 0.6 && Math.abs(st.starter.z - v.z) < 0.6);
      ctx.save(); ctx.translate(x, y); ctx.rotate(-(v.a || 0));
      ctx.fillStyle = cssCol(v.color) || VEH_COL[v.t] || '#fff'; ctx.strokeStyle = mine ? '#e8317a' : '#141634'; ctx.lineWidth = mine ? 2.5 : 1.2;
      ctx.fillRect(-L / 2, -Wv / 2, L, Wv); ctx.strokeRect(-L / 2, -Wv / 2, L, Wv); ctx.restore();
    }
    for (const l of st.loot || []) { const [x, y] = P(l.x, l.z); if (inside(x, y, 3)) { ctx.fillStyle = POI_COL[l.k] || '#888'; ctx.fillRect(x - 2.5, y - 2.5, 5, 5); } } // optional: nearby unlooted shops {x, z, k}
    for (const b of st.barrels || []) { const [x, y] = P(b.x, b.z); if (inside(x, y, 4)) { ctx.fillStyle = '#ff7a00'; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, TAU); ctx.fill(); } }
    for (const e of st.enemies || []) { const [x, y] = P(e.x, e.z); if (inside(x, y, 4)) { ctx.fillStyle = '#c0102a'; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, TAU); ctx.fill(); } } // optional: Nishi close by
    const pins = st.pins || [], act = pins.find(q => q.n === st.activePin) || null;
    for (const q of pins) if (q !== act) { const [x, y] = P(q.x, q.z); if (inside(x, y, 8)) { ctx.fillStyle = '#c26a8f'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 5, 0, TAU); ctx.fill(); ctx.stroke(); } }
    const edge = (x, z, fill, glyph, star) => { // marker on the map, or an arrow on the rim pointing at it
      let [px, py] = P(x, z); const dx = px - R, dy = py - R, d = Math.hypot(dx, dy), off = d > R - 11;
      if (off) {
        const ux = dx / d, uy = dy / d; px = R + ux * (R - 15); py = R + uy * (R - 15);
        ctx.fillStyle = fill; ctx.strokeStyle = '#141634'; ctx.lineWidth = 1.5; ctx.beginPath();
        ctx.moveTo(R + ux * (R - 2), R + uy * (R - 2)); ctx.lineTo(px + ux * 6 - uy * 6, py + uy * 6 + ux * 6); ctx.lineTo(px + ux * 6 + uy * 6, py + uy * 6 - ux * 6); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      if (star) { drawStar(ctx, px, py, 8); return; }
      ctx.fillStyle = fill; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(px, py, 7.5, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '800 11px "Baloo Da 2", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(glyph, px, py + 0.5);
    };
    if (st.objective) edge(st.objective.x, st.objective.z, '#f6b93b', '', true);
    if (act) edge(act.x, act.z, '#e8317a', digits(act.n));
    for (const q of st.players || []) { const [x, y] = P(q.x, q.z); if (inside(x, y, 6)) drawArrow(ctx, x, y, q.dir, 6.5, q.color || '#19a7a0'); else edge(q.x, q.z, q.color || '#19a7a0', [...String(q.name || '?')][0].toUpperCase()); } // co-op teammates (off the map: an arrow on the rim with their initial)
    drawArrow(ctx, R, R, p.dir, 8);
    ctx.fillStyle = '#141634'; ctx.beginPath(); ctx.arc(R, 11, 9, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f6b93b'; ctx.font = '800 12px "Baloo Da 2", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(pick('N', 'উ'), R, 12);
    ctx.restore();
  }

  // ---------------------------------------------------------------- street-name chip
  const chipSt = { road: -1, miss: 99, txt: '', on: false, bottom: '' };
  function updateHUD(state) {
    const st = state || getState() || {}, p = st.player; if (!p) return;
    const nr = nearestRoad(RI, p.x, p.z, { maxDist: 25, y: p.y ?? 0, dir: p.dir, prev: chipSt.road, named: true });
    const on = !!nr && nr.edge <= 2.5 && RI.name[nr.i] >= 0;
    if (on) { chipSt.road = nr.i; chipSt.miss = 0; } else { chipSt.miss++; if (chipSt.miss > 3) chipSt.road = -1; }
    if (on) {
      const nm = roadName(nr.i), cl = roadCls(nr.i), key = nm + '|' + cl;
      if (key !== chipSt.txt) { chipSt.txt = key; chipName.textContent = nm; chipCls.textContent = cl; }
    }
    const show = on || (chipSt.miss <= 4 && chipSt.txt !== ''); // a short grace period hides gaps at junctions
    if (show !== chipSt.on) { chipSt.on = show; chip.classList.toggle('cm-on', show); }
    const bottom = st.inVehicle ? '104px' : '40px';
    if (bottom !== chipSt.bottom) { chipSt.bottom = bottom; chip.style.bottom = bottom; }
  }

  // ---------------------------------------------------------------- API
  function open() {
    if (opened) return; opened = true; rootEl.classList.add('cm-open'); sizeCanvas();
    const p = (getState() || {}).player; if (p) { view.cx = p.x; view.cz = p.z; } clampView();
    anim = inertia = null; dirty = true; lastT = 0; sig = '';
    window.addEventListener('keydown', onKey, true);
    actions.onOpenChange?.(true);
    raf = requestAnimationFrame(tick);
    if (!searchIdx) setTimeout(() => { if (opened && !dead) SI(); }, 400);
  }
  function close() {
    if (!opened) return; opened = false; rootEl.classList.remove('cm-open');
    if (raf) cancelAnimationFrame(raf); raf = 0;
    window.removeEventListener('keydown', onKey, true);
    if (document.activeElement === input) input.blur();
    resEl.classList.remove('cm-show'); hideCard(); ptrs.clear(); drag = pinch = anim = inertia = null;
    trimTiles(24); bqueue.clear();
    actions.onOpenChange?.(false);
  }
  function markDirty() { dirty = true; }
  function refreshLang() {
    for (const [node, prop, en, bn] of I18) applyOne(node, prop, en, bn);
    twCache.clear(); chipSt.txt = ''; chipSt.road = -1;
    if (lastState) updateHUD(lastState);
    if (sel) showCard(sel);
    if (input.value.trim() && resEl.classList.contains('cm-show')) renderResults();
    dirty = true;
  }
  function destroy() {
    close(); dead = true; bcache.clear(); mosqueMap.clear();
    window.removeEventListener('resize', onResize);
    document.fonts?.removeEventListener?.('loadingdone', onFonts);
    rootEl.remove(); chip.remove(); styleEl.remove();
    trimTiles(0); for (const c of pool) c.width = 0; pool.length = 0; base.width = base.height = 0; if (mini) mini.cv.width = 0; mini = null;
  }
  const api = {
    open, close, toggle: () => (opened ? close() : open()), isOpen: () => opened,
    markDirty, drawMini, updateHUD: s => { lastState = s || lastState; updateHUD(s); }, refreshLang, destroy,
    stats: () => ({ ...stats, baseS, baseMP: +(base.width * base.height / 1e6).toFixed(1), bTilesCached: bcache.size, bInflight: inflight, bQueued: bqueue.size, avgRedrawMs: stats.redraws ? stats.redrawMs / stats.redraws : 0, avgTileMs: stats.tilesMade ? stats.tileMs / stats.tilesMade : 0, tilesCached: tiles.size }),
    // dev/bench hooks: not needed by the game
    debug: {
      view, setView(cx, cz, s) { anim = inertia = null; view.cx = cx; view.cz = cz; view.s = s; clampView(); dirty = true; },
      flush() { const t1 = performance.now(); redraw(); while (want.length) { renderQueued(1e9); redraw(); } return performance.now() - t1; },
      redraw() { const t1 = performance.now(); redraw(); return performance.now() - t1; },
      nearestRoad: (x, z, o) => nearestRoad(RI, x, z, o), search: q => searchPlaces(SI(), q, view.cx, view.cz, 8),
      hits: () => hits.map(h => h.title), tilesWithDeps: () => [...tiles.values()].filter(t => t.dep).length,
    },
  };
  return api;
}
