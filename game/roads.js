// roads.js: road surfaces, markings, raised pavements, medians, elevated decks, footbridges and speed
// breakers for the Dhaka map, plus pure lookups over plain arrays (heightAt, collide, nearestRoad, junctions).
//
// No three.js import: THREE is passed in, so the whole build (and every lookup) also runs in node with a stub.
// Everything is merged per 600 m tile into up to THREE meshes that share one procedural texture atlas:
//   flat    road/footway surfaces, paint, decals, speed breakers (polygon offset)   receiveShadow
//   solid   deck slabs, parapets, pillars, stairs                                   castShadow + receiveShadow
//   raised  pavements, kerbs, medians, railings, trusses, banners, posters          receiveShadow (no offset, no shadow:
//           alpha-cut railings would cast solid shadows, and a slope-scaled offset would let kerbs poke through things)
// A custom shader picks the atlas cell per vertex and applies a per-vertex depth bias, so overlapping flat
// layers (footway < alley < service < minor < major < decals < paint) never z-fight inside one draw call.
//
// API
//   createRoads({ THREE, scene, M, createCanvas, pavementInHeight = true, drawRail = true,
//                 lazy = false, tileBudgetMs = 4, dropMargin = 300, clashReport = !lazy })
//   createRoadsAsync({ ...same, sliceMs = 12 })  same result as a Promise; yields to the browser between slices
//   lazy: true builds only the global data at startup (lookups, junctions, clash fixes, deck heights); tile meshes
//     are built on demand by setVisibleAround, nearest first, a few runs at a time, and disposed beyond R + dropMargin.
//     The geometry of a lazy tile is identical to the eager build's. clashReport adds the "before" clash count.
//   => {
//     tiles,                      [{ cx, cz, meshes }] (1-3 meshes each, in the scene); live list when lazy
//     setVisibleAround(x, z, R, budgetMs = tileBudgetMs)
//                                 show tiles whose square comes within R of (x, z). Lazy: also builds missing ones within
//                                 R for up to budgetMs (call it with a big budget once before spawning), drops tiles
//                                 beyond R + dropMargin, and returns how many tiles within R are still unbuilt
//     lazyStats(),                { built, live, pending, buildMs, meshes, triangles }
//     heightAt(x, z, y = 0),      highest deck under (x, z) at most 1 m above y, else ground: 0 + speed breaker bump,
//                                 or 0.2 on a raised pavement (pavementInHeight: false keeps pavements at 0); never 0.2
//                                 on a ground carriageway
//     collide(p, r, y = 0),       pushes p {x, z} out of medians (y < 1), pillars (below their top) and deck parapets /
//                                 footbridge trusses (within 1.5 m of the deck: kept inside; beside it: kept outside).
//                                 Parapets exist only where the deck union really ends: none where another deck at the
//                                 same height overlaps, merges, branches or crosses, and collide re-checks that union.
//     nearestRoad(x, z, y = 0),   { i, cls, nameIdx, dist } or null; dist = metres beyond the carriageway edge (<= 4)
//     junctions,                  [{ x, z, y, roads, major, minCls, arms }]: vertices shared by 2+ roads with 3+ arms
//                                 (y = deck height for elevated ones); major = 2+ roads with cls <= 3 AND 3+ arms of them
//     materials, stats, debug     stats.pedestrian: pavement / footway clean-up totals (metres); debug.sidewalks,
//                                 debug.xings: dropped sidewalks and footway zebras (positions)
//   }
//   drawRail draws M.rail (ballast + steel rails), replacing the rail ribbons main.js used to draw.
//
// Carriageways first (startup pass, cached per run, so eager and lazy builds match and heightAt / collide follow):
//   a raised pavement narrows, then stops (below 0.6 m), where it would sit on another ground carriageway (or on its own
//   road's asphalt round a tight bend), and opens where a footway zebra meets it; a side median stops where a crossing
//   road (not the parallel opposite carriageway) runs through it; footways are cut where they run onto a carriageway and
//   dropped where they only duplicate a generated pavement (separately mapped sidewalks: parallel, within 0.6 m of
//   it); a footway passing right across a carriageway (away from junctions and dead ends) gets a zebra; lane markings
//   stop where the run lies inside a wider carriageway (overlapping parallel ways).
// Markings: solid white edge lines on major roads, dashed white lane lines, a yellow centre line on two-way major roads
//   without a median (dashed up to 3 lanes, solid double from 4), dashed white on tertiary roads; zebras and stop lines.
//
// Elevated-structure clean-up (before anything is built; geometry, heightAt and collide all use the result):
//   ways not tagged as bridges that the map build lifted by sharing a node with a bridge go back to the ground;
//   footbridges below 4.5 m over a carriageway rise to 5.5 m; then each clash (plan overlap with < 4.5 m headroom
//   over a vehicle deck, < 2.6 m over a footbridge floor, or unconnected decks crossing at one level) is settled by
//   easing the less important structure (7-10 % for decks, stairs for footbridges) over or under the other, or by
//   levelling staggered twin ramps, accepted only if it creates no new clash; footbridges that cannot pass are cut
//   short of the deck; decks that cannot be separated but already meet at one level are joined as one elevated
//   junction. Counts and the worst spots are in stats.clashes.

const FT = 600, CELL = 32;
// visual heights of the flat layers, just above the ground that heightAt and the physics use (0), so wheels and feet
// stand on the asphalt (they sank ~0.12 m into layers drawn at 0.10-0.15); the shader's per-vertex depth bias (BI)
// keeps them clear of the ground plane and of each other
const Y = { foot: 0.02, alley: 0.024, service: 0.028, minor: 0.034, major: 0.038, rail: 0.044, decal: 0.05, paint: 0.058 };
const PAVE_TOP = 0.2, PAVE_H = 0.2, PAVE_W = 2.2, KERB_W = 0.25, FIL_R = 1.8; // the pavement is drawn at the height it is walked at
const MED_TOP = 0.37, MED_W = 0.9, RAIL_H = 1.2;
const DECK_Y = 0, DECK_T = 1.1, /* deck surface = heightAt (it was drawn 0.1 m above) */ PARA_H = 0.9, PARA_T = 0.25;
const FB_W = 3, FB_T = 0.5, TRUSS_H = 1.8, STAIR = 0.62;
const BUMP_H = 0.12, BUMP_L = 0.9;
// atlas cells (4 columns x 6 rows of 256 px, 224 px of content each)
const C = { major: 0, minor: 1, worn: 2, paving: 3, plain: 4, kerb: 5, bump: 6, concrete: 7, under: 8, railing: 9, truss: 10, patch: 11, bannerA: 12, dash: 13, bannerB: 14, bannerC: 15, posterA: 16, posterB: 17, zebra: 18, steel: 19, planks: 20, wood: 21 };
// per-vertex depth bias steps: a larger value wins where coplanar layers overlap
const BI = { solid: 0, foot: 2, alley: 4, ballast: 5, service: 6, minor: 8, major: 10, decal: 12, steel: 13, paint: 14 };
const UP = 0, DOWN = 1, LEFT = 2, RIGHT = 3;
// constants for tools and tests (atlas cells, depth bias steps, flat layer heights)
export const ROAD_CONST = { C, BI, Y, PAVE_W, PAVE_H, KERB_W, MED_W };

// ------------------------------------------------------------------ small helpers
const s2l = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const colCache = new Map();
function lin(hex) { // sRGB hex -> linear bytes (three treats vertex colours as linear)
  let c = colCache.get(hex);
  if (!c) { c = new Uint8Array([Math.round(s2l((hex >> 16 & 255) / 255) * 255), Math.round(s2l((hex >> 8 & 255) / 255) * 255), Math.round(s2l((hex & 255) / 255) * 255)]); colCache.set(hex, c); }
  return c;
}
function mulberry(a) { return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const gk = (ix, iz) => (ix + 32768) * 65536 + (iz + 32768);
// numeric key of a map vertex (coordinates have 0.1 m resolution): exact-equality junction matching, no strings
const vk = (x, z) => (Math.round(x * 10) + 16777216) * 33554432 + (Math.round(z * 10) + 16777216);

// spatial hash of ids; segments are inserted with a margin, so a point query reads one cell
class Grid {
  constructor(cell) { this.c = cell; this.m = new Map(); }
  _add(k, id) { let a = this.m.get(k); if (!a) this.m.set(k, a = []); if (a[a.length - 1] !== id) a.push(id); }
  seg(id, ax, az, bx, bz, mg) {
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / (this.c * 0.5))), c = this.c;
    for (let p = 0; p < n; p++) {
      const x0 = ax + (bx - ax) * p / n, z0 = az + (bz - az) * p / n, x1 = ax + (bx - ax) * (p + 1) / n, z1 = az + (bz - az) * (p + 1) / n;
      const i0 = Math.floor((Math.min(x0, x1) - mg) / c), i1 = Math.floor((Math.max(x0, x1) + mg) / c);
      const j0 = Math.floor((Math.min(z0, z1) - mg) / c), j1 = Math.floor((Math.max(z0, z1) + mg) / c);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) this._add(gk(i, j), id);
    }
  }
  circle(id, x, z, r) { const c = this.c; for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) this._add(gk(i, j), id); }
  at(x, z) { return this.m.get(gk(Math.floor(x / this.c), Math.floor(z / this.c))); }
}

// dense cell grid over a fixed box (the map), filled once and then frozen into compact CSR arrays:
// cell c lists items[off[c] .. off[c + 1])
const SER = { v: 0, stamp: null };
class DGrid {
  constructor(cell, x0, z0, x1, z1) {
    this.c = cell; this.ix0 = Math.floor(x0 / cell) - 1; this.iz0 = Math.floor(z0 / cell) - 1;
    this.nx = Math.floor(x1 / cell) - this.ix0 + 2; this.nz = Math.floor(z1 / cell) - this.iz0 + 2;
    const N = this.nx * this.nz; if (!SER.stamp || SER.stamp.length < N) SER.stamp = new Int32Array(N);
    this.pc = new Int32Array(8192); this.pi = new Int32Array(8192); this.np = 0; this.off = null; this.items = null;
  }
  _add(i, k, id, ser) {
    if (i < 0 || k < 0 || i >= this.nx || k >= this.nz) return;
    const c = k * this.nx + i; if (SER.stamp[c] === ser) return; SER.stamp[c] = ser;
    if (this.np === this.pc.length) { const a = new Int32Array(this.np * 2), b = new Int32Array(this.np * 2); a.set(this.pc); b.set(this.pi); this.pc = a; this.pi = b; }
    this.pc[this.np] = c; this.pi[this.np++] = id;
  }
  seg(id, ax, az, bx, bz, mg) {
    const ser = ++SER.v, c = this.c, L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / (c * 0.5)));
    for (let p = 0; p < n; p++) {
      const x0 = ax + (bx - ax) * p / n, z0 = az + (bz - az) * p / n, x1 = ax + (bx - ax) * (p + 1) / n, z1 = az + (bz - az) * (p + 1) / n;
      const i0 = Math.floor((Math.min(x0, x1) - mg) / c) - this.ix0, i1 = Math.floor((Math.max(x0, x1) + mg) / c) - this.ix0;
      const k0 = Math.floor((Math.min(z0, z1) - mg) / c) - this.iz0, k1 = Math.floor((Math.max(z0, z1) + mg) / c) - this.iz0;
      for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) this._add(i, k, id, ser);
    }
  }
  circle(id, x, z, r) { const ser = ++SER.v, c = this.c; for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) for (let k = Math.floor((z - r) / c); k <= Math.floor((z + r) / c); k++) this._add(i - this.ix0, k - this.iz0, id, ser); }
  freeze() {
    const N = this.nx * this.nz, off = new Int32Array(N + 1), items = new Int32Array(this.np);
    for (let p = 0; p < this.np; p++) off[this.pc[p] + 1]++;
    for (let c = 0; c < N; c++) off[c + 1] += off[c];
    const cur = off.slice(0, N); for (let p = 0; p < this.np; p++) items[cur[this.pc[p]]++] = this.pi[p];
    this.off = off; this.items = items; this.pc = this.pi = null;
  }
  cell(x, z) { const i = Math.floor(x / this.c) - this.ix0, k = Math.floor(z / this.c) - this.iz0; return i < 0 || k < 0 || i >= this.nx || k >= this.nz ? -1 : k * this.nx + i; }
  at(x, z) { const c = this.cell(x, z); return c < 0 || this.off[c] === this.off[c + 1] ? null : this.items.subarray(this.off[c], this.off[c + 1]); }
  get bytes() { return (this.off ? this.off.byteLength + this.items.byteLength : 0); }
}
// growable typed record buffer with a fixed stride
class FBuf {
  constructor(stride, T = Float64Array) { this.s = stride; this.a = new T(stride * 1024); this.n = 0; }
  push(...v) { if ((this.n + 1) * this.s > this.a.length) { const b = new this.a.constructor(this.a.length * 2); b.set(this.a); this.a = b; } const o = this.n * this.s; for (let k = 0; k < v.length; k++) this.a[o + k] = v[k]; return this.n++; }
  trim() { this.a = this.a.slice(0, this.n * this.s); return this; }
}

// growable geometry buffer: position f32, normal i8, colour u8, uv f32, aSurf u8 (cell, bias), index u32
class GB {
  constructor() { this.n = 0; this.m = 0; this.P = new Float32Array(3 * 2048); this.N = new Int8Array(3 * 2048); this.C = new Uint8Array(3 * 2048); this.U = new Float32Array(2 * 2048); this.S = new Uint8Array(2 * 2048); this.I = new Uint32Array(6 * 2048); }
  grow() {
    const g = (A, k) => { const B = new A.constructor(A.length * 2); B.set(A); return B; };
    this.P = g(this.P); this.N = g(this.N); this.C = g(this.C); this.U = g(this.U); this.S = g(this.S);
  }
  v(x, y, z, nx, ny, nz, col, u, w, cell, bias) {
    if (this.n * 3 + 3 > this.P.length) this.grow();
    const n = this.n, a = n * 3, b = n * 2;
    this.P[a] = x; this.P[a + 1] = y; this.P[a + 2] = z;
    this.N[a] = nx * 127; this.N[a + 1] = ny * 127; this.N[a + 2] = nz * 127;
    this.C[a] = col[0]; this.C[a + 1] = col[1]; this.C[a + 2] = col[2];
    this.U[b] = u; this.U[b + 1] = w; this.S[b] = cell; this.S[b + 1] = bias;
    return this.n++;
  }
  t(a, b, c) {
    if (this.m + 3 > this.I.length) { const B = new Uint32Array(this.I.length * 2); B.set(this.I); this.I = B; }
    this.I[this.m++] = a; this.I[this.m++] = b; this.I[this.m++] = c;
  }
}

// ------------------------------------------------------------------ procedural texture atlas
const AW = 1024, AH = 1536, SLOT = 256, IN = 224, PAD = 16;
function drawAtlas(createCanvas) {
  const cv = createCanvas(); cv.width = AW; cv.height = AH;
  const g = cv.getContext ? cv.getContext('2d') : null; if (!g) return cv;
  const tmp = createCanvas(); tmp.width = tmp.height = IN; const t = tmp.getContext('2d');
  const R = mulberry(4242), rr = (a, b) => a + R() * (b - a);
  const speckle = (n, lo, hi, al, sz = 2) => { for (let i = 0; i < n; i++) { const v = rr(lo, hi) | 0; t.fillStyle = `rgba(${v},${v},${v},${al})`; t.fillRect(R() * IN, R() * IN, 1 + R() * sz, 1 + R() * sz); } };
  const blobs = (n, col, r0, r1) => { for (let i = 0; i < n; i++) { const r = rr(r0, r1); t.fillStyle = col; t.beginPath(); t.ellipse(R() * IN, R() * IN, r, r * rr(0.4, 1), R() * 3, 0, 7); t.fill(); } };
  const crack = (n, col, w, step) => { t.strokeStyle = col; t.lineWidth = w; for (let k = 0; k < n; k++) { t.beginPath(); let x = R() * IN, y = R() * IN; t.moveTo(x, y); for (let j = 0; j < 9; j++) { x += rr(-1, 1) * step; y += rr(-1, 1) * step; t.lineTo(x, y); } t.stroke(); } };
  const font = (px, w = 700) => `${w} ${px}px "Hind Siliguri", "Baloo Da 2", sans-serif`;
  const fitText = (s, x, y, maxW, px, col, w) => { t.font = font(px, w); let m = t.measureText(s).width; if (m > maxW) { px = px * maxW / m; t.font = font(px, w); } t.fillStyle = col; t.fillText(s, x, y); };
  const cell = (idx, draw) => {
    t.setTransform(1, 0, 0, 1, 0, 0); t.clearRect(0, 0, IN, IN); t.save(); draw(); t.restore();
    const ox = (idx % 4) * SLOT, oy = Math.floor(idx / 4) * SLOT;
    g.save(); g.beginPath(); g.rect(ox, oy, SLOT, SLOT); g.clip();
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) g.drawImage(tmp, ox + PAD + a * IN, oy + PAD + b * IN);
    g.restore();
  };
  // asphalt is dark and calm (big soft mottles, fine low-contrast aggregate: little to shimmer at a distance), clearly
  // darker than the pavements, footways and the dirt ground; service lanes and alleys are worn but still asphalt-dark
  // (2026-12-26, the owner's reference photo: an even, mid-grey fine asphalt, a little lighter than before)
  cell(C.major, () => { t.fillStyle = '#56585b'; t.fillRect(0, 0, IN, IN); blobs(16, 'rgba(40,40,44,.13)', 14, 46); blobs(10, 'rgba(120,120,124,.08)', 10, 34); speckle(4200, 50, 140, 0.22); speckle(420, 150, 200, 0.14, 1); });
  cell(C.minor, () => { t.fillStyle = '#5e5f61'; t.fillRect(0, 0, IN, IN); blobs(18, 'rgba(44,44,47,.15)', 12, 44); blobs(9, 'rgba(140,136,128,.10)', 8, 26); speckle(4400, 55, 150, 0.22); crack(3, 'rgba(34,34,34,.30)', 1, 14); });
  cell(C.worn, () => {
    t.fillStyle = '#625f59'; t.fillRect(0, 0, IN, IN); speckle(3500, 50, 150, 0.26);
    for (let i = 0; i < 7; i++) { t.fillStyle = R() < 0.6 ? 'rgba(50,50,54,.8)' : 'rgba(90,86,80,.75)'; t.fillRect(R() * IN, R() * IN, rr(18, 80), rr(14, 50)); }
    blobs(12, 'rgba(70,62,52,.2)', 8, 28); crack(8, 'rgba(28,26,24,.5)', 1.2, 12);
    for (let i = 0; i < 4; i++) { const x = R() * IN, y = R() * IN, r = rr(4, 9); t.fillStyle = 'rgba(120,112,100,.7)'; t.beginPath(); t.ellipse(x, y, r + 2, r * 0.8 + 2, 0, 0, 7); t.fill(); t.fillStyle = '#24221f'; t.beginPath(); t.ellipse(x, y, r, r * 0.7, R(), 0, 7); t.fill(); }
    speckle(500, 30, 80, 0.35);
  });
  cell(C.paving, () => { // grey concrete bricks in running bond (8 rows x 4 bricks of about 0.3 x 0.15 m in a 2.4 m repeat), some
    // darker and weathered, fine aggregate, dark joints (the owner's reference photo)
    const rows = 16, bwid = IN / 8, bh = IN / rows;
    t.fillStyle = '#5f6062'; t.fillRect(0, 0, IN, IN); // the joints
    for (let y = 0; y < rows; y++) for (let x = -1; x < 8; x++) {
      const x0 = x * bwid + (y % 2 ? bwid / 2 : 0), v = rr(-10, 10) | 0, dark = R() < 0.22;
      t.fillStyle = dark ? `rgb(${104 + v},${106 + v},${110 + v})` : `rgb(${168 + v},${170 + v},${174 + v})`;
      t.fillRect(x0 + 1, y * bh + 1, bwid - 2, bh - 2);
      if (R() < 0.35) { t.fillStyle = `rgba(${dark ? '150,152,156' : '120,122,126'},${rr(0.25, 0.5)})`; t.fillRect(x0 + 1 + R() * bwid * 0.5, y * bh + 1, bwid * rr(0.2, 0.5), bh - 2); } // wear
    }
    speckle(2600, 90, 210, 0.18); blobs(5, 'rgba(70,72,76,.18)', 6, 20);
  });
  cell(C.plain, () => { t.fillStyle = '#fff'; t.fillRect(0, 0, IN, IN); });
  cell(C.kerb, () => { t.fillStyle = '#1e1e1f'; t.fillRect(0, 0, IN / 2, IN); t.fillStyle = '#f2f1ec'; t.fillRect(IN / 2, 0, IN / 2, IN); speckle(900, 60, 160, 0.2); blobs(5, 'rgba(90,80,60,.15)', 4, 16); });
  cell(C.bump, () => { t.fillStyle = '#e9b81e'; t.fillRect(0, 0, IN, IN); t.fillStyle = '#1c1c1c'; for (let k = -2; k < 4; k++) { t.beginPath(); const x = k * IN / 2; t.moveTo(x, 0); t.lineTo(x + IN / 4, 0); t.lineTo(x + IN / 4 + IN, IN); t.lineTo(x + IN, IN); t.fill(); } speckle(1500, 50, 160, 0.3); });
  cell(C.concrete, () => { t.fillStyle = '#c6c2b9'; t.fillRect(0, 0, IN, IN); blobs(20, 'rgba(140,134,124,.22)', 8, 40); speckle(2500, 120, 230, 0.25); t.fillStyle = 'rgba(110,104,96,.35)'; for (let y = 0; y < IN; y += 56) t.fillRect(0, y, IN, 2); for (let i = 0; i < 5; i++) { t.fillStyle = 'rgba(90,84,74,.18)'; t.fillRect(R() * IN, R() * IN, rr(3, 8), rr(30, 90)); } });
  cell(C.under, () => { t.fillStyle = '#7d7a72'; t.fillRect(0, 0, IN, IN); blobs(22, 'rgba(50,46,40,.25)', 10, 40); speckle(3000, 60, 160, 0.4); });
  cell(C.railing, () => {
    t.fillStyle = '#9aa0a6'; t.fillRect(0, 6, IN, 10); t.fillRect(0, 104, IN, 6); t.fillRect(0, 196, IN, 8);
    for (let x = 7; x < IN; x += 14) t.fillRect(x, 16, 3, 180);
    t.fillStyle = '#7d8389'; t.fillRect(0, 0, 9, IN); t.fillStyle = 'rgba(40,40,40,.4)'; t.fillRect(0, 14, IN, 2);
  });
  cell(C.truss, () => {
    t.fillStyle = '#3f5f58'; t.fillRect(0, 0, IN, 14); t.fillRect(0, IN - 16, IN, 16); t.fillRect(0, 0, 9, IN); t.fillRect(IN - 9, 0, 9, IN);
    t.lineWidth = 9; t.strokeStyle = '#3f5f58'; t.beginPath(); t.moveTo(0, IN); t.lineTo(IN, 0); t.stroke();
    t.fillStyle = 'rgba(160,170,160,.9)'; for (let x = 0; x < IN; x += 8) t.fillRect(x, 100, 3, 3); // mesh rivets
    t.fillStyle = '#56756d'; t.fillRect(0, 108, IN, 5);
  });
  cell(C.patch, () => { t.fillStyle = '#3c3d40'; t.fillRect(0, 0, IN, IN); speckle(5000, 20, 120, 0.55); blobs(8, 'rgba(20,20,22,.3)', 8, 30); });
  const banner = (idx, bg, fg, big, small) => cell(idx, () => {
    t.fillStyle = bg; t.fillRect(0, 0, IN, IN); t.scale(1, IN / 67); // a 4 m x 1.2 m panel stretches this 224 x 67 drawing
    t.fillStyle = 'rgba(255,255,255,.12)'; t.fillRect(0, 0, IN, 6); t.textAlign = 'center'; t.textBaseline = 'middle';
    fitText(big, IN / 2, 28, IN - 16, 34, fg, 800); fitText(small, IN / 2, 54, IN - 30, 14, fg, 600);
    t.strokeStyle = 'rgba(0,0,0,.25)'; t.lineWidth = 3; t.strokeRect(2, 2, IN - 4, 63);
  });
  banner(C.bannerA, '#c62f2f', '#fff6e0', 'নিরাপদ সড়ক চাই', 'ট্রাফিক আইন মেনে চলুন');
  banner(C.bannerB, '#17784a', '#ffd84a', 'সোনালী চা', 'এক কাপেই চাঙ্গা');
  banner(C.bannerC, '#1f4e9c', '#ffffff', 'আলো মোবাইল', 'সারা দেশে দ্রুত নেটওয়ার্ক');
  cell(C.dash, () => { t.fillStyle = '#fff'; t.fillRect(0, 0, IN / 3, IN); });
  cell(C.zebra, () => { t.fillStyle = '#fff'; t.fillRect(0, 0, IN / 2, IN); });
  cell(C.posterA, () => {
    t.fillStyle = '#f3d348'; t.fillRect(0, 0, IN, IN); t.textAlign = 'center'; t.textBaseline = 'middle';
    t.fillStyle = '#c0262d'; t.fillRect(0, 0, IN, 60); fitText('মেধা কোচিং', IN / 2, 32, IN - 20, 40, '#fff', 800);
    fitText('ভর্তি চলছে', IN / 2, 110, IN - 20, 40, '#1d1d1d', 800); fitText('০১৭১১-০০০০০০', IN / 2, 170, IN - 30, 26, '#c0262d', 600);
    speckle(900, 80, 200, 0.2);
  });
  cell(C.posterB, () => {
    t.fillStyle = '#f4f1ea'; t.fillRect(0, 0, IN, IN); t.textAlign = 'center'; t.textBaseline = 'middle';
    fitText('টু-লেট', IN / 2, 60, IN - 20, 64, '#b3122a', 800); fitText('বাসা ভাড়া হবে', IN / 2, 130, IN - 20, 34, '#111', 700);
    fitText('২ রুম, ১ বাথ', IN / 2, 180, IN - 20, 26, '#111', 600); speckle(900, 80, 200, 0.25);
  });
  cell(C.steel, () => { t.fillStyle = '#8f969c'; t.fillRect(0, 0, IN, IN); speckle(2000, 90, 200, 0.3); blobs(6, 'rgba(120,80,50,.25)', 4, 14); });
  // a boardwalk's deck: boards across the walkway (u runs along it; 8 boards of about 15 cm in a 1.2 m repeat), weathered
  // teak browns, grain along each board, dark gaps between them, nail heads over the two joists
  cell(C.planks, () => {
    const nb = 8, bw = IN / nb;
    for (let b = 0; b < nb; b++) {
      const v = rr(-14, 14) | 0, x0 = b * bw; t.fillStyle = `rgb(${142 + v},${98 + v},${62 + v})`; t.fillRect(x0, 0, bw, IN);
      for (let g = 0; g < 7; g++) { t.fillStyle = `rgba(${R() < 0.5 ? '70,45,25' : '190,150,110'},${rr(0.12, 0.28)})`; t.fillRect(x0 + rr(2, bw - 3), 0, rr(0.6, 1.6), IN); } // grain
      t.fillStyle = 'rgba(60,40,25,.25)'; for (let k = 0; k < 2; k++) { const y = R() * IN; t.beginPath(); t.ellipse(x0 + bw / 2 + rr(-6, 6), y, rr(2, 4), rr(4, 8), 0, 0, 7); t.fill(); } // knots
      t.fillStyle = '#2b1e14'; t.fillRect(x0 + bw - 2, 0, 2, IN); // the gap
      t.fillStyle = 'rgba(40,35,30,.8)'; for (const y of [IN * 0.12, IN * 0.88]) for (const dx of [bw * 0.3, bw * 0.65]) t.fillRect(x0 + dx - 1, y - 1, 2.4, 2.4); // nails over the joists
    }
    speckle(1200, 40, 120, 0.12);
  });
  cell(C.wood, () => { t.fillStyle = '#6e4a2f'; t.fillRect(0, 0, IN, IN); for (let g = 0; g < 40; g++) { t.fillStyle = `rgba(${R() < 0.5 ? '40,25,15' : '150,110,75'},${rr(0.1, 0.3)})`; t.fillRect(0, R() * IN, IN, rr(0.6, 2)); } speckle(800, 30, 100, 0.15); });
  return cv;
}

const FRAG = `#ifdef USE_MAP
{
  float cid = floor(vCell + 0.5);
  vec2 cO = vec2(mod(cid, 4.0) * 256.0 + 16.0, floor(cid / 4.0) * 256.0 + 16.0);
  vec2 aUv = (cO + fract(vMapUv) * 224.0) / vec2(1024.0, 1536.0);
  vec2 sc = vec2(224.0 / 1024.0, 224.0 / 1536.0);
  vec2 gX = dFdx(vMapUv) * sc, gY = dFdy(vMapUv) * sc;
  float mg = 12.0 / 1024.0, lX = length(gX), lY = length(gY);
  if (lX > mg) gX *= mg / lX;
  if (lY > mg) gY *= mg / lY;
  vec4 sampledDiffuseColor = textureGrad(map, aUv, gX, gY);
  if (sampledDiffuseColor.a < 0.5) discard;
  if (roadK > 0.0 && (cid < 8.5 || cid > 10.5 && cid < 11.5 || cid > 18.5)) roadS = (textureGrad(roadN, aUv, gX, gY).xy * 2.0 - 1.0) * roadK * (cid < 2.5 || cid > 10.5 && cid < 11.5 ? 0.4 : 1.0); // relief of asphalt, paving, kerbs, boards
  diffuseColor *= sampledDiffuseColor;
  // large patches over world x/z on the asphalt and paving cells (not signs, posters or paint): resurfaced darker
  // stretches, dusty lighter ones, so a long road is not one repeated tile
  if (cid < 3.5 || cid > 10.5 && cid < 11.5) {
    vec2 q = vRW.xz * 0.045; vec2 i0 = floor(q), f0 = fract(q); f0 = f0 * f0 * (3.0 - 2.0 * f0);
    float h00 = fract(sin(dot(i0, vec2(127.1, 311.7))) * 43758.5453), h10 = fract(sin(dot(i0 + vec2(1, 0), vec2(127.1, 311.7))) * 43758.5453);
    float h01 = fract(sin(dot(i0 + vec2(0, 1), vec2(127.1, 311.7))) * 43758.5453), h11 = fract(sin(dot(i0 + vec2(1, 1), vec2(127.1, 311.7))) * 43758.5453);
    float n = mix(mix(h00, h10, f0.x), mix(h01, h11, f0.x), f0.y);
    diffuseColor.rgb *= mix(0.82, 1.14, n);
  }
  // the photographed surface over it (pbr.js packs: slope, roughness, brightness), laid out over the ground in metres
  bool tar = cid < 2.5 || cid > 10.5 && cid < 11.5; vec2 wp = vRW.xz + vRW.y, wx = dFdx(wp), wy = dFdy(wp);
  if (tar) { vec4 q = textureGrad(roadA, wp / 3.0, wx / 3.0, wy / 3.0); diffuseColor.rgb *= mix(1.0, q.a * 2.0, 0.75); roadR = q.b; if (roadK > 0.0) roadS += (q.xy * 2.0 - 1.0) * 0.8; }
  else if (cid < 8.5) { vec4 q = textureGrad(roadC, wp / 2.2, wx / 2.2, wy / 2.2); diffuseColor.rgb *= mix(1.0, q.a * 2.0, 0.5); roadR = mix(0.7, q.b, 0.7); if (roadK > 0.0) roadS += (q.xy * 2.0 - 1.0) * 0.4; }
  else roadR = cid < 10.5 || cid > 18.5 && cid < 19.5 ? 0.45 : 0.75; // metal; paint, boards, posters
  if (roadW > 0.01) { // rain: a dark shining film, and standing water in the hollows
    vec2 q = vRW.xz * 0.42, i0 = floor(q), f0 = fract(q); f0 = f0 * f0 * (3.0 - 2.0 * f0);
    float k = mix(mix(rh(i0), rh(i0 + vec2(1, 0)), f0.x), mix(rh(i0 + vec2(0, 1)), rh(i0 + vec2(1, 1)), f0.x), f0.y) * 0.8 + roadR * 0.25;
    float pool = (tar ? 1.0 : 0.75) * smoothstep(1.24 - 0.55 * roadW, 1.29 - 0.55 * roadW, k + 0.15) * step(cid, 11.5); 
    diffuseColor.rgb *= mix(1.0, 0.48, roadW) * mix(1.0, 0.55, pool); roadR = mix(roadR, 0.5, roadW * 0.6); roadS *= 1.0 - 0.95 * pool; roadP = max(pool, 0.22 * roadW * step(cid, 11.5));
  }
}
#endif`;
// the relief (ROAD_BUMP, set by main.js from the atlas: normals.js) tips the normal along the texture's own axes
const FRAG_N = `#include <normal_fragment_maps>
if (roadS != vec2(0.0)) {
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(vMapUv), s1 = dFdy(vMapUv);
  vec3 p1 = cross(q1, normal), p0 = cross(normal, q0), T = p1 * s0.x + p0 * s1.x, B = p1 * s0.y + p0 * s1.y; float dt = max(dot(T, T), dot(B, B));
  if (dt > 0.0) normal = normalize(normal + (T * roadS.x + B * roadS.y) * inversesqrt(dt) * faceDirection);
}`;
// puddles mirror the sky (main.js SKY_GLSL) and, where water.js draws its mirror picture, the street itself
const POOL = `if (roadP > 0.01) {
  vec3 V = normalize(cameraPosition - vRW), R = normalize(vec3(-V.x + roadS.x * 0.12, V.y + 0.01, -V.z + roadS.y * 0.12)); float F = 0.03 + 0.80 * pow(1.0 - clamp(V.y, 0.0, 1.0), 3.6);
  vec3 seen = min(skyColor(R, true), vec3(1.4));
  if (mirOn > 0.0) { vec4 q = mirM * vec4(vRW + R * 30.0, 1.0), m = texture2D(mirT, clamp(q.xy / q.w, 0.002, 0.998)); seen = mix(seen, m.rgb / max(m.a, 0.001), m.a); }
  outgoingLight = mix(outgoingLight, seen * 0.9, F * roadP);
}`;
function makeMaterials(THREE, canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = 16; // (clamped to the GPU's maximum)
  const patch = sh => {
    sh.uniforms.roadN = ROAD_BUMP.map; sh.uniforms.roadK = ROAD_BUMP.k; sh.uniforms.roadA = ROAD_BUMP.tar; sh.uniforms.roadC = ROAD_BUMP.stone; sh.uniforms.roadW = ROAD_BUMP.wet;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aSurf;\nvarying float vCell;\nvarying vec3 vRW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvCell = aSurf.x;\nvRW = (modelMatrix * vec4(transformed, 1.0)).xyz;\ngl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - aSurf.y * 0.0002), 1.0);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCell;\nvarying vec3 vRW;\nuniform sampler2D roadN; uniform float roadK, roadW; uniform sampler2D roadA, roadC; vec2 roadS = vec2(0.0); float roadR = 0.8, roadP = 0.0; ' + (ROAD_BUMP.sky ? ROAD_BUMP.sky.glsl + '\nuniform sampler2D mirT; uniform mat4 mirM; uniform float mirOn;' : '') + ' float rh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }')
      .replace('#include <map_fragment>', FRAG).replace('#include <normal_fragment_maps>', FRAG_N).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roadR;')
      .replace('#include <opaque_fragment>', ROAD_BUMP.sky ? POOL + '\n#include <opaque_fragment>' : '#include <opaque_fragment>');
    if (ROAD_BUMP.sky) Object.assign(sh.uniforms, ROAD_BUMP.sky.uniforms);
  };
  const mk = off => {
    const m = new (THREE.MeshStandardMaterial || THREE.MeshLambertMaterial)(Object.assign({ vertexColors: true, map: tex }, off ? { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 } : {}));
    m.onBeforeCompile = patch; m.customProgramCacheKey = () => 'dhakaRoadsAtlas7'; ROAD_MATS.push(m); return m;
  };
  return { flat: mk(true), solid: mk(false), atlas: tex };
}

// footbridge ways come as tents (0 -> 5.5 -> 0 over 20-30 m): insert a vertex so each end is a stair and the middle is flat
function stairProfile(P, H) {
  const xs = [], hs = [], n = H.length;
  for (let k = 0; k < n; k++) {
    xs.push(P[2 * k], P[2 * k + 1]); hs.push(H[k]);
    if (k === n - 1) break;
    const ax = P[2 * k], az = P[2 * k + 1], bx = P[2 * k + 2], bz = P[2 * k + 3], ha = H[k], hb = H[k + 1], L = Math.hypot(bx - ax, bz - az);
    const dh = Math.abs(hb - ha);
    if (Math.min(ha, hb) < 0.3 && dh > 1 && L > 0.5) {
      const run = dh / STAIR;
      if (run < L - 0.3) { const t = ha < hb ? run / L : 1 - run / L; xs.push(ax + (bx - ax) * t, az + (bz - az) * t); hs.push(Math.max(ha, hb)); }
    }
  }
  return [Float64Array.from(xs), Float32Array.from(hs)];
}

// a run: x, z (and h for decks) per vertex, plus derived arc length, unit directions and mitred left normals
// (all Float32; lazy mode drops the derived arrays after the startup pass and re-derives them per tile)
// typed arrays carved out of big shared buffers: tens of thousands of small ArrayBuffers make the GC crawl
function makePool(T, chunk = 1 << 18) { let buf = null, used = 0; return n => { if (!buf || used + n > buf.length) { buf = new T(Math.max(chunk, n)); used = 0; } const a = buf.subarray(used, used + n); used += n; return a; }; }
const plainF32 = n => new Float32Array(n);
function derive(R, alloc = plainF32) {
  const x = R.x, z = R.z, n = x.length, s = alloc(n), ux = alloc(n), uz = alloc(n), mx = alloc(n), mz = alloc(n), closed = R.closed;
  let acc = 0;
  for (let k = 0; k < n - 1; k++) { const dx = x[k + 1] - x[k], dz = z[k + 1] - z[k], L = Math.hypot(dx, dz); acc += L; s[k + 1] = acc; if (L > 1e-9) { ux[k] = dx / L; uz[k] = dz / L; } else if (k) { ux[k] = ux[k - 1]; uz[k] = uz[k - 1]; } else { ux[k] = 1; } }
  ux[n - 1] = ux[n - 2]; uz[n - 1] = uz[n - 2];
  for (let k = 0; k < n; k++) {
    let p = k - 1, q = k;
    if (k === 0) p = closed ? n - 2 : -1;
    if (k === n - 1) q = closed ? 0 : -1;
    if (p < 0 || q < 0) { const j = p < 0 ? q : p; mx[k] = uz[j]; mz[k] = -ux[j]; continue; }
    const n1x = uz[p], n1z = -ux[p], n2x = uz[q], n2z = -ux[q]; let ax = n1x + n2x, az = n1z + n2z; const l = Math.hypot(ax, az);
    if (l < 1e-6) { mx[k] = n1x; mz[k] = n1z; continue; }
    ax /= l; az /= l; const sc = 1 / Math.max(0.5, ax * n1x + az * n1z); mx[k] = ax * sc; mz[k] = az * sc;
  }
  R.s = s; R.ux = ux; R.uz = uz; R.mx = mx; R.mz = mz; R.len = s[n - 1];
  return R;
}
const underive = R => { R.s = R.ux = R.uz = R.mx = R.mz = null; };
function prepRun(x, z, h, props, alloc = plainF32) { // x, z: arrays or array-likes (copied into Float32)
  const n = x.length, X = alloc(n), Z = alloc(n); X.set(x); Z.set(z);
  return derive(Object.assign({ x: X, z: Z, h, n, closed: n > 3 && X[0] === X[n - 1] && Z[0] === Z[n - 1] }, props), alloc);
}

// ================================================================== elevated-structure clashes
// Works on a list of plain road records { P: Float64Array x,z,..., H: Float32Array | null, w, cls, fl, lanes, name, orig }.
// Headroom rules: 4.5 m over a vehicle deck, 2.6 m over a footbridge floor. Undersides sit 1.0 m (vehicle deck)
// or FB_T (footbridge) below the surface height. Decks that share vertices (within two hops) and are within
// 2.5 m of each other are merges, not clashes; unconnected decks at one level that cross at > 25 deg are clashes.
const UNDER_V = DECK_T - DECK_Y, HEAD_V = 4.5, HEAD_P = 2.6;
const hwOfR = R => (R.cls === 7 ? FB_W / 2 : R.w / 2 + 0.6);
function detectClashes(L, only = null, skip = null, region = null) { // only: sample just these roads (inside region [x0, x1, z0, z1]); skip: pairs joined at grade
  const E = []; for (let i = 0; i < L.length; i++) if (L[i] && L[i].H) E.push(i);
  if (only) { // a local check: just the structures near the sampled ones
    const box = R => R._box || (R._box = boxOf(R));
    const boxOf = R => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; const P = R.P; for (let j = 0; j < P.length; j += 2) { if (P[j] < x0) x0 = P[j]; if (P[j] > x1) x1 = P[j]; if (P[j + 1] < z0) z0 = P[j + 1]; if (P[j + 1] > z1) z1 = P[j + 1]; } return [x0, x1, z0, z1]; };
    let X0 = Infinity, X1 = -Infinity, Z0 = Infinity, Z1 = -Infinity;
    if (region) [X0, X1, Z0, Z1] = region; else for (const i of only) { const b = box(L[i]); X0 = Math.min(X0, b[0]); X1 = Math.max(X1, b[1]); Z0 = Math.min(Z0, b[2]); Z1 = Math.max(Z1, b[3]); }
    const near = E.filter(i => { const b = box(L[i]); return b[1] > X0 - 60 && b[0] < X1 + 60 && b[3] > Z0 - 60 && b[2] < Z1 + 60; });
    E.length = 0; E.push(...near);
  }
  const km = new Map(), rg = region ? [region[0] - 60, region[1] + 60, region[2] - 60, region[3] + 60] : null;
  const inRg = (x, z) => !rg || (x > rg[0] && x < rg[1] && z > rg[2] && z < rg[3]);
  for (const i of E) { const P = L[i].P; for (let j = 0; j < P.length; j += 2) { if (!inRg(P[j], P[j + 1])) continue; const k = vk(P[j], P[j + 1]), a = km.get(k); if (!a) km.set(k, [i]); else if (!a.includes(i)) a.push(i); } }
  const adj = new Map(E.map(i => [i, new Set()]));
  for (const a of km.values()) if (a.length > 1) for (const x of a) for (const y of a) if (x !== y) adj.get(x).add(y);
  const n2c = new Map(), near2 = (a, b) => { const key = a * 1e6 + b; let v = n2c.get(key); if (v === undefined) { const A = adj.get(a); v = A.has(b); if (!v) for (const x of A) if (adj.get(x).has(b)) { v = true; break; } n2c.set(key, v); } return v; };
  const G = new Grid(CELL), SA = [];
  for (const i of E) { const P = L[i].P, n = P.length / 2; for (let j = 0; j < n - 1; j++) { if (rg && !inRg(P[2 * j], P[2 * j + 1]) && !inRg(P[2 * j + 2], P[2 * j + 3]) && (Math.max(P[2 * j], P[2 * j + 2]) < rg[0] || Math.min(P[2 * j], P[2 * j + 2]) > rg[1] || Math.max(P[2 * j + 1], P[2 * j + 3]) < rg[2] || Math.min(P[2 * j + 1], P[2 * j + 3]) > rg[3])) continue; const id = SA.length / 2; SA.push(i, j); G.seg(id, P[2 * j], P[2 * j + 1], P[2 * j + 2], P[2 * j + 3], hwOfR(L[i]) + 1); } }
  const stamp = new Uint32Array(SA.length / 2 + 1); let st = 0;
  const arcCache = new Map(), arcs = i => { let A = arcCache.get(i); if (!A) { const P = L[i].P, n = P.length / 2; A = new Float64Array(n); for (let k = 1; k < n; k++) A[k] = A[k - 1] + Math.hypot(P[2 * k] - P[2 * k - 2], P[2 * k + 1] - P[2 * k - 1]); arcCache.set(i, A); } return A; };
  const pairs = new Map();
  for (const a of E) {
    if (only && !only.has(a)) continue;
    const RA = L[a], P = RA.P, H = RA.H, n = P.length / 2, hwA = hwOfR(RA), fbA = RA.cls === 7;
    for (let j = 0; j < n - 1; j++) {
      const ax = P[2 * j], az = P[2 * j + 1], bx = P[2 * j + 2], bz = P[2 * j + 3], L0 = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.ceil(L0 / 2.5));
      if (Math.max(H[j], H[j + 1]) < 0.3) continue;
      if (region && (Math.max(ax, bx) < region[0] || Math.min(ax, bx) > region[1] || Math.max(az, bz) < region[2] || Math.min(az, bz) > region[3])) continue;
      // candidate segments of other roads whose bands can reach this segment's band
      st++; const cand = [];
      const i0 = Math.floor((Math.min(ax, bx) - 14) / CELL), i1 = Math.floor((Math.max(ax, bx) + 14) / CELL), k0 = Math.floor((Math.min(az, bz) - 14) / CELL), k1 = Math.floor((Math.max(az, bz) + 14) / CELL);
      for (let ci = i0; ci <= i1; ci++) for (let ck = k0; ck <= k1; ck++) {
        const lst = G.m.get(gk(ci, ck)); if (!lst) continue;
        for (const id of lst) {
          if (stamp[id] === st) continue; stamp[id] = st;
          const Q = L[SA[2 * id]].P, jb = SA[2 * id + 1], r = hwA + hwOfR(L[SA[2 * id]]);
          if (Math.max(Q[2 * jb], Q[2 * jb + 2]) < Math.min(ax, bx) - r || Math.min(Q[2 * jb], Q[2 * jb + 2]) > Math.max(ax, bx) + r || Math.max(Q[2 * jb + 1], Q[2 * jb + 3]) < Math.min(az, bz) - r || Math.min(Q[2 * jb + 1], Q[2 * jb + 3]) > Math.max(az, bz) + r) continue;
          // whole segments that cannot clash: the same footbridge, or a connected deck of the same kind whose heights
          // stay within 2.5 m of this one (a merge), or this road's own neighbouring segments
          const b = SA[2 * id], RB = L[b], hb0 = Math.min(RB.H[jb], RB.H[jb + 1]), hb1 = Math.max(RB.H[jb], RB.H[jb + 1]), ha0 = Math.min(H[j], H[j + 1]), ha1 = Math.max(H[j], H[j + 1]);
          if (hb1 < 0.3) continue;
          if (b === a) { if (fbA || Math.abs(jb - j) <= 1) continue; }
          else if ((RB.cls === 7) === fbA && (fbA || (ha1 - hb0 < 2.5 && hb1 - ha0 < 2.5)) && near2(a, b)) continue;
          cand.push(id);
        }
      }
      if (!cand.length) continue;
      for (let q = 0; q <= steps; q++) {
        const t = q / steps, x = ax + (bx - ax) * t, z = az + (bz - az) * t, h = H[j] + (H[j + 1] - H[j]) * t; if (h < 0.3) continue;
        {
          for (const id of cand) {
            const b = SA[2 * id], self = b === a;
            const RB = L[b], jb = SA[2 * id + 1], Q = RB.P, cx = Q[2 * jb], cz = Q[2 * jb + 1], dx = Q[2 * jb + 2] - cx, dz = Q[2 * jb + 3] - cz, l2 = dx * dx + dz * dz || 1;
            let u = ((x - cx) * dx + (z - cz) * dz) / l2; u = u < 0 ? 0 : u > 1 ? 1 : u;
            const hwB = hwOfR(RB), dd = Math.hypot(cx + dx * u - x, cz + dz * u - z); if (dd >= hwA + hwB - 0.3) continue;
            const hb = RB.H[jb] + (RB.H[jb + 1] - RB.H[jb]) * u; if (hb < 0.3 || (h < 1.5 && hb < 1.5)) continue;
            const fbB = RB.cls === 7, dh = Math.abs(h - hb);
            // a road may pass over itself (spiral loops), but not where its own band is simply continuous
            if (self && (fbA || Math.abs(arcs(a)[jb] + u * Math.sqrt(l2) - arcs(a)[j] - t * L0) < 3 * hwA + 4)) continue; // (folded stairs are fine)
            const conn = !self && near2(a, b); if (conn && fbA === fbB && (dh < 2.5 || fbA)) continue; // merge / branch / stairs of one bridge
            const sin = Math.abs((bx - ax) * dz - (bz - az) * dx) / ((L0 * Math.sqrt(l2)) || 1);
            // twin decks side by side: only shoulders touch, or they run together within 2.5 m (one wide deck with a step)
            if (!fbA && !fbB && sin < 0.42 && (dd >= (RA.w + RB.w) / 2 - 0.2 || dh < 2.5)) continue;
            let need, have;
            if (dh < 1) {
              if (fbA && fbB) continue;                                       // walkways meeting at one level
              if (!fbA && !fbB && sin < 0.42) continue;                       // side by side at one level: a wider deck
              need = HEAD_V; have = -1;                                       // crossing at grade in the air (or a road tied to a footbridge)
            } else {
              const lowA = h <= hb, hl = Math.min(h, hb), hu = Math.max(h, hb), fbLo = lowA ? fbA : fbB, fbUp = lowA ? fbB : fbA;
              need = fbLo ? HEAD_P : HEAD_V; have = hu - (fbUp ? FB_T : UNDER_V) - hl;
              if (have >= need) continue;
            }
            const k0 = Math.min(a, b), k1 = Math.max(a, b), key = k0 * 1e6 + k1; if (skip && skip.has(key)) continue;
            let pr = pairs.get(key);
            if (!pr) pairs.set(key, pr = { a: k0, b: k1, type: fbA && fbB ? 'footbridge/footbridge' : fbA || fbB ? 'footbridge/deck' : 'deck/deck', sev: -1, sA: [], sB: [] });
            (a === k0 ? pr.sA : pr.sB).push({ j, t, h, ho: hb, x, z });
            const sev = need - have; pr.conn = conn; pr.sin = sin; if (sev > pr.sev) { pr.sev = sev; pr.x = x; pr.z = z; pr.ha = a === k0 ? h : hb; pr.hb = a === k0 ? hb : h; }
          }
        }
      }
    }
  }
  return [...pairs.values()];
}
const arcOf = (P, j, t) => { let s = 0; for (let k = 0; k < j; k++) s += Math.hypot(P[2 * k + 2] - P[2 * k], P[2 * k + 3] - P[2 * k + 1]); return s + t * Math.hypot(P[2 * j + 2] - P[2 * j], P[2 * j + 3] - P[2 * j + 1]); };
function projectArc(R, x, z) { // arc length and height of the point of road R closest to (x, z)
  const P = R.P; let best = Infinity, bs = 0, bh = 0, acc = 0;
  for (let k = 0; k + 3 < P.length; k += 2) {
    const ax = P[k], az = P[k + 1], dx = P[k + 2] - ax, dz = P[k + 3] - az, l2 = dx * dx + dz * dz, l = Math.sqrt(l2);
    let t = l2 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z); if (d < best) { best = d; bs = acc + t * l; bh = R.H ? R.H[k / 2] + (R.H[k / 2 + 1] - R.H[k / 2]) * t : 0; }
    acc += l;
  }
  return [bs, bh];
}
function resample(R, step) { // insert vertices so no segment is longer than step (same polyline, same arc length)
  const P = R.P, H = R.H, n = P.length / 2, xs = [P[0], P[1]], hs = [H[0]];
  for (let k = 0; k < n - 1; k++) {
    const L = Math.hypot(P[2 * k + 2] - P[2 * k], P[2 * k + 3] - P[2 * k + 1]), m = Math.max(1, Math.ceil(L / step));
    for (let q = 1; q <= m; q++) { const t = q / m; if (q === m) xs.push(P[2 * k + 2], P[2 * k + 3]); else xs.push(P[2 * k] + (P[2 * k + 2] - P[2 * k]) * t, P[2 * k + 1] + (P[2 * k + 3] - P[2 * k + 1]) * t); hs.push(H[k] + (H[k + 1] - H[k]) * t); }
  }
  R.P = Float64Array.from(xs); R.H = Float32Array.from(hs);
}
function* resolveClashes(L, log) { // a generator, so createRoadsAsync can breathe between pairs
  // which roads use each vertex (to keep heights where a structure meets anything outside the edited network)
  // (only vertices of elevated structures matter, so only those keys are tracked)
  const keyAll = new Map();
  const addKeys = (i, create) => { const P = L[i].P; for (let j = 0; j < P.length; j += 2) { const k = vk(P[j], P[j + 1]), a = keyAll.get(k); if (!a) { if (create) keyAll.set(k, [i]); } else if (!a.includes(i)) a.push(i); } };
  for (let i = 0; i < L.length; i++) if (L[i] && L[i].H) addKeys(i, true);
  for (let i = 0; i < L.length; i++) if (L[i] && !L[i].H) addKeys(i, false);
  const heightOfAt = (k, x, z) => { const Q = L[k].P; if (!L[k].H) return 0; for (let q = 0; q < Q.length; q += 2) if (Q[q] === x && Q[q + 1] === z) return L[k].H[q / 2]; return 0; };
  // importance: cls 8 here is the Elevated Expressway still mapped as construction, so it ranks with cls 0
  const rank = i => (L[i].cls === 8 ? 0.5 : L[i].cls) * 10 + (L[i].fl & 4 ? 5 : 0) - L[i].w * 0.01 + i * 1e-7; // bigger = less important
  // ease heights along the mover's structure: dir +1 lifts to at least tgt - g*d, -1 lowers to at most tgt + g*d
  // the structure that moves with a deck: its end-to-end continuation (no branches), or a whole footbridge
  function netOf(mi, oi) {
    const fb = L[mi].cls === 7, net = new Set([mi]), todo = [mi];
    const ok = k => k !== oi && L[k] && L[k].H && (L[k].cls === 7) === fb;
    while (todo.length) {
      const r = todo.pop(), P = L[r].P, ends = fb ? P.length / 2 : 2;
      for (let e = 0; e < ends; e++) {
        const j = fb ? e : e ? P.length / 2 - 1 : 0, x = P[2 * j], z = P[2 * j + 1], h = L[r].H[j];
        const at = (keyAll.get(vk(x, z)) || []).filter(k => k !== r && Math.abs(heightOfAt(k, x, z) - h) < 1);
        if (fb) { for (const k of at) if (ok(k) && !net.has(k)) { net.add(k); todo.push(k); } }
        else if (at.length === 1 && ok(at[0]) && !net.has(at[0])) { net.add(at[0]); todo.push(at[0]); }
      }
    }
    return net;
  }
  function ease(mi, oi, ms, tgt, dir, g, step) {
    const net = netOf(mi, oi), inNet = i => net.has(i);
    // reach: as far as the eased profile can still differ from any height on this structure (no cliffs at the edge)
    let hlo = Infinity, hhi = -Infinity; for (const i of net) for (const v of L[i].H) { if (v < hlo) hlo = v; if (v > hhi) hhi = v; }
    const Rinf = Math.max(0, dir > 0 ? tgt - hlo : hhi - tgt) / g + step + 2;
    const arcs = ms.map(q => q.s);
    const dijkstra = () => {
      const D = new Map(), heap = [];
      const push = (d, i, j) => { let A = D.get(i); if (!A) D.set(i, A = new Float64Array(L[i].P.length / 2).fill(Infinity)); if (d >= A[j] || d > Rinf) return; A[j] = d; heap.push([d, i, j]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
      const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
      const P0 = L[mi].P; let acc = 0, k = 0; const n0 = P0.length / 2, sv = new Float64Array(n0);
      for (k = 1; k < n0; k++) { acc += Math.hypot(P0[2 * k] - P0[2 * k - 2], P0[2 * k + 1] - P0[2 * k - 1]); sv[k] = acc; }
      for (let v = 0; v < n0; v++) { let d = Infinity; for (const a of arcs) d = Math.min(d, Math.abs(sv[v] - a)); push(d, mi, v); }
      while (heap.length) {
        const [d, i, j] = pop(); if (d > D.get(i)[j]) continue;
        const P = L[i].P, n = P.length / 2;
        for (const j2 of [j - 1, j + 1]) if (j2 >= 0 && j2 < n) push(d + Math.hypot(P[2 * j2] - P[2 * j], P[2 * j2 + 1] - P[2 * j + 1]), i, j2);
        const lst = keyAll.get(vk(P[2 * j], P[2 * j + 1]));
        if (lst) for (const k2 of lst) if (k2 !== i && inNet(k2)) { const Q = L[k2].P; for (let q = 0; q < Q.length; q += 2) if (Q[q] === P[2 * j] && Q[q + 1] === P[2 * j + 1]) push(d, k2, q / 2); }
      }
      return D;
    };
    let D = dijkstra();
    const saved = new Map(); for (const i of D.keys()) saved.set(i, { P: L[i].P, H: L[i].H });
    for (const i of D.keys()) resample(L[i], step);
    D = dijkstra();
    for (const i of D.keys()) if (!saved.has(i)) saved.set(i, { P: L[i].P, H: L[i].H }); // so a rejected move undoes everything
    const newH = new Map(); let ok = true; const box = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [i, A] of D) {
      const R = L[i], H = Float32Array.from(R.H), P = R.P;
      for (let j = 0; j < A.length && ok; j++) {
        if (!(A[j] < Infinity)) continue;
        const h = R.H[j], hn = dir > 0 ? Math.max(h, tgt - g * A[j]) : Math.min(h, tgt + g * A[j]);
        if (Math.abs(hn - h) < 0.05) continue;
        if (h < 0.3) { ok = false; break; }                         // would lift a stair foot / ramp foot off the ground
        const lst = keyAll.get(vk(P[2 * j], P[2 * j + 1]));
        if (lst && lst.some(k => k !== i && !inNet(k) && Math.abs(heightOfAt(k, P[2 * j], P[2 * j + 1]) - h) < 1)) { ok = false; break; } // meets something fixed
        H[j] = hn; const x = P[2 * j], z = P[2 * j + 1];
        if (x < box[0]) box[0] = x; if (x > box[1]) box[1] = x; if (z < box[2]) box[2] = z; if (z > box[3]) box[3] = z;
      }
      if (!ok) break; newH.set(i, H);
    }
    if (!ok) { for (const [i, s] of saved) { L[i].P = s.P; L[i].H = s.H; } return false; }
    for (const [i, H] of newH) L[i].H = H;
    return { keys: [...D.keys()], saved, box };
  }
  // twin decks overlapping at different heights (staggered ramps): the mover follows the other's height where
  // they overlap and eases back to its own profile outside
  function follow(mi, oi, g) {
    const R0 = L[mi], saved = new Map([[mi, { P: R0.P, H: R0.H }]]); resample(R0, 2);
    const P = R0.P, H = R0.H, n = P.length / 2, O = L[oi], hwS = hwOfR(R0) + hwOfR(O) - 0.3, d = new Float64Array(n);
    let any = false;
    for (let j = 0; j < n; j++) {
      let best = Infinity, bh = 0; const x = P[2 * j], z = P[2 * j + 1], Q = O.P;
      for (let k = 0; k + 3 < Q.length; k += 2) { const dx = Q[k + 2] - Q[k], dz = Q[k + 3] - Q[k + 1], l2 = dx * dx + dz * dz || 1; let t = ((x - Q[k]) * dx + (z - Q[k + 1]) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; const dd = Math.hypot(Q[k] + dx * t - x, Q[k + 1] + dz * t - z); if (dd < best) { best = dd; bh = O.H[k / 2] + (O.H[k / 2 + 1] - O.H[k / 2]) * t; } }
      d[j] = best < hwS && bh > 0.3 ? bh - H[j] : NaN; if (d[j] === d[j]) any = true;
    }
    if (!any) { R0.P = saved.get(mi).P; R0.H = saved.get(mi).H; return false; }
    const f = new Float64Array(n), b = new Float64Array(n), toward0 = (v, m) => (v > 0 ? Math.max(0, v - m) : Math.min(0, v + m));
    for (let j = 0; j < n; j++) f[j] = d[j] === d[j] ? d[j] : j ? toward0(f[j - 1], g * Math.hypot(P[2 * j] - P[2 * j - 2], P[2 * j + 1] - P[2 * j - 1])) : 0;
    for (let j = n - 1; j >= 0; j--) b[j] = d[j] === d[j] ? d[j] : j < n - 1 ? toward0(b[j + 1], g * Math.hypot(P[2 * j + 2] - P[2 * j], P[2 * j + 3] - P[2 * j + 1])) : 0;
    const Hn = Float32Array.from(H);
    for (let j = 0; j < n; j++) {
      const dl = Math.abs(f[j]) > Math.abs(b[j]) ? f[j] : b[j]; if (Math.abs(dl) < 0.05) continue;
      const x = P[2 * j], z = P[2 * j + 1];
      if (H[j] < 0.3 || (keyAll.get(vk(x, z)) || []).some(k => k !== mi && Math.abs(heightOfAt(k, x, z) - H[j]) < 1)) { R0.P = saved.get(mi).P; R0.H = saved.get(mi).H; return false; }
      Hn[j] = Math.max(0.31, H[j] + dl);
    }
    const box = [Infinity, -Infinity, Infinity, -Infinity];
    for (let j = 0; j < n; j++) if (Hn[j] !== H[j]) { const x = P[2 * j], z = P[2 * j + 1]; if (x < box[0]) box[0] = x; if (x > box[1]) box[1] = x; if (z < box[2]) box[2] = z; if (z > box[3]) box[3] = z; }
    R0.H = Hn; return { keys: [mi], saved, box };
  }
  // cut the mover out of the clash footprint (plus a margin); the rest stays as separate pieces
  function drop(mi, ms, margin, step) {
    const R = L[mi]; resample(R, step);
    const arcs = ms.map(s => s.s).sort((a, b) => a - b), cuts = [];
    for (const a of arcs) { const c = cuts[cuts.length - 1]; if (c && a - c[1] < 6) c[1] = a; else cuts.push([a, a]); }
    const P = R.P, H = R.H, n = P.length / 2; let s = 0; const keepV = [];
    for (let j = 0; j < n; j++) { if (j) s += Math.hypot(P[2 * j] - P[2 * j - 2], P[2 * j + 1] - P[2 * j - 1]); keepV.push(!cuts.some(([a, b]) => s > a - margin && s < b + margin)); }
    const pieces = []; let cur = [];
    for (let j = 0; j <= n; j++) { if (j < n && keepV[j]) cur.push(j); else { if (cur.length >= 2) pieces.push(cur); cur = []; } }
    for (const k of keyAll.values()) { const x = k.indexOf(mi); if (x >= 0) k.splice(x, 1); }
    L[mi] = null;
    for (const pc of pieces) {
      const xs = [], hs = []; for (const j of pc) { xs.push(P[2 * j], P[2 * j + 1]); hs.push(H[j]); }
      const NRd = Object.assign({}, R, { P: Float64Array.from(xs), H: hs.some(v => v > 0.3) ? Float32Array.from(hs) : null });
      L.push(NRd); addKeys(L.length - 1, true);
    }
    return true;
  }
  // clash samples on the mover: its own, plus the other structure's samples projected onto it
  const moverSamples = (pr, mi) => {
    const own = mi === pr.a ? pr.sA : pr.sB, oth = mi === pr.a ? pr.sB : pr.sA, out = [];
    for (const q of own) out.push({ s: arcOf(L[mi].P, q.j, q.t), h: q.h, ho: q.ho });
    for (const q of oth) { const [sa, ha] = projectArc(L[mi], q.x, q.z); out.push({ s: sa, h: ha, ho: q.h }); }
    return out;
  };
  const done = { lifted: 0, lowered: 0, raised: 0, levelled: 0, dropped: 0, joinedAtGrade: 0 }, joined = new Set();
  const revert = mv => { for (const [i, sv] of mv.saved) { L[i].P = sv.P; L[i].H = sv.H; } };
  // a move is kept only if it settles its own pair and makes no other clash of the moved structure worse (no cascades)
  const clean = (mv, pr) => {
    // (pairs joined at grade are checked too: moving one of them must not leave it half lifted through the other)
    // only the stretch whose heights changed (plus a margin) can gain or lose clashes
    const b = mv.box, reg = b && b[0] <= b[1] ? [b[0] - 40, b[1] + 40, b[2] - 40, b[3] + 40] : null;
    const set = new Set(mv.keys), after = detectClashes(L, set, null, reg), key = c => c.a * 1e6 + c.b;
    const moved = mv.keys.map(i => [i, L[i].P, L[i].H]); revert(mv);
    const before = new Map(detectClashes(L, set, null, reg).filter(c => !joined.has(key(c))).map(c => [key(c), c.sev]));
    for (const [i, P, H] of moved) { L[i].P = P; L[i].H = H; }
    return after.every(c => c.sev <= 0.15 || (key(c) !== key(pr) && before.has(key(c)) && c.sev <= before.get(key(c)) + 0.15));
  };
  // steps: OSM joins decks of different layers end to end (the Elevated Expressway's 7 m pieces onto its 20.5 m
  // spans, flyover arms onto a higher level), each drawn at its own level, so the road ends in a cliff. The road that
  // ends there eases to the other's height (7 %, else 12 %) over its own length, lifting the lower first
  {
    const steps = [];
    for (const [k, lst] of keyAll) {
      if (lst.length < 2) continue;
      const at = [];
      for (const i of lst) { const R = L[i]; if (!R || !R.H || R.cls === 7) continue; const P = R.P, n = P.length / 2; for (let j = 0; j < n; j++) if (vk(P[2 * j], P[2 * j + 1]) === k) { at.push({ i, j, h: R.H[j], end: j === 0 || j === n - 1 }); break; } }
      if (at.length < 2) continue;
      for (const e of at) {
        if (!e.end || e.h < 0.3 || at.some(o => o !== e && Math.abs(o.h - e.h) < 1)) continue;
        const o = at.filter(q => q !== e && q.h > 0.3).sort((a, b) => Math.abs(a.h - e.h) - Math.abs(b.h - e.h))[0]; if (!o) continue;
        steps.push({ e, o });
      }
    }
    let stitched = 0, failed = 0; const seen = new Set(), why = { ease: 0, clash: 0 };
    // lifts first, the biggest steps first (an end-to-end pair appears twice: whichever moves first settles both)
    steps.sort((a, b) => (a.e.h < a.o.h ? 0 : 1) - (b.e.h < b.o.h ? 0 : 1) || Math.abs(b.o.h - b.e.h) - Math.abs(a.o.h - a.e.h));
    for (const { e, o } of steps) {
      yield;
      const R = L[e.i]; if (!R || !L[o.i]) continue;
      // (an earlier ease may have resampled it: take its end again)
      const P = R.P, n = P.length / 2, j = e.j === 0 ? 0 : n - 1, xe = P[2 * j], ze = P[2 * j + 1];
      const he = R.H[j], ho = heightOfAt(o.i, xe, ze); if (Math.abs(he - ho) < 1 || ho < 0.3) continue; // already settled
      const key = vk(xe, ze); if (seen.has(key + ':' + e.i)) continue; seen.add(key + ':' + e.i);
      const ms = [{ s: j === 0 ? 0 : arcOf(P, n - 2, 1) }], dir = ho > he ? 1 : -1;
      let ok = false;
      // kept only if it adds no clash (a lifted ramp must not rise into a deck above it)
      for (const g of [0.07, 0.12, 0.18]) { const m = ease(e.i, o.i, ms, ho, dir, g, 6); if (!m) { why.ease++; continue; } if (clean(m, { a: -1, b: -1 })) { ok = true; break; } why.clash++; revert(m); }
      // two ends that cannot meet either way: both ease to the middle height
      if (!ok && o.end) {
        const RO = L[o.i], no = RO.P.length / 2, jo = o.j === 0 ? 0 : no - 1;
        if (vk(RO.P[2 * jo], RO.P[2 * jo + 1]) === key) {
          const mid = (he + ho) / 2, mso = [{ s: jo === 0 ? 0 : arcOf(RO.P, no - 2, 1) }];
          for (const g of [0.07, 0.12, 0.18]) {
            const m1 = ease(e.i, o.i, ms, mid, mid > he ? 1 : -1, g, 6); if (!m1) continue;
            const m2 = ease(o.i, e.i, mso, mid, mid > ho ? 1 : -1, g, 6); if (!m2) { revert(m1); continue; }
            const both = { keys: [...new Set([...m1.keys, ...m2.keys])], saved: new Map([...m2.saved, ...m1.saved]), box: [Math.min(m1.box[0], m2.box[0]), Math.max(m1.box[1], m2.box[1]), Math.min(m1.box[2], m2.box[2]), Math.max(m1.box[3], m2.box[3])] };
            if (clean(both, { a: -1, b: -1 })) { ok = true; break; }
            revert(m2); revert(m1);
          }
        }
      }
      if (ok) stitched++; else failed++;
    }
    log.stitch = { found: steps.length, stitched, failed, why };
  }
  let pairs = null, again = true; const tried = new Set(), changed = new Set();
  for (let round = 0; ; round++) {
    // first round: everything; later rounds: keep untouched pairs and re-check only what moved or was cut
    if (!pairs) pairs = detectClashes(L, null, joined);
    else if (changed.size) {
      const live = new Set([...changed].filter(i => L[i])), key = c => c.a * 1e6 + c.b;
      const fresh = live.size ? detectClashes(L, live, joined) : [], have = new Set(fresh.map(key));
      pairs = fresh.concat(pairs.filter(c => !changed.has(c.a) && !changed.has(c.b) && !joined.has(key(c)) && !have.has(key(c))));
    }
    changed.clear();
    if (!pairs.length || round === 4 || !again) break;
    pairs.sort((p, q) => Math.min(rank(p.a), rank(p.b)) - Math.min(rank(q.a), rank(q.b)) || q.sev - p.sev);
    const busy = new Set(); let progress = false;
    for (const pr of pairs) {
      yield;
      if (busy.has(pr.a) || busy.has(pr.b) || !L[pr.a] || !L[pr.b]) continue;
      if (tried.has(pr.a * 1e6 + pr.b)) continue; // already failed with these two structures as they are
      const fa = L[pr.a].cls === 7, fb = L[pr.b].cls === 7;
      const order = fa !== fb ? [fa ? pr.a : pr.b] : rank(pr.a) > rank(pr.b) ? [pr.a, pr.b] : [pr.b, pr.a];
      let mv = null, what = '';
      for (const mi of order) {
        const oi = mi === pr.a ? pr.b : pr.a, ms = moverSamples(pr, mi); if (!ms.length) continue;
        const fbM = L[mi].cls === 7;
        let hoMin = Infinity, hoMax = -Infinity, hm = 0; for (const q of ms) { hoMin = Math.min(hoMin, q.ho); hoMax = Math.max(hoMax, q.ho); hm += q.h / ms.length; }
        const tries = [];
        if (fbM) { if (!fa || !fb) tries.push([hoMax + FB_T + HEAD_V + 0.3, 1, STAIR, 1.5, 'lifted']); }  // a footbridge goes over the deck
        else {
          const low = [hoMin - UNDER_V - HEAD_V - 0.3, -1, 0.07, 4, 'lowered'], high = [hoMax + UNDER_V + HEAD_V + 0.3, 1, 0.07, 4, 'raised'];
          // twin decks running together at different heights: bring the less important one level with the other
          if (pr.sin < 0.42) tries.push(hm < (hoMin + hoMax) / 2 ? [hoMax, 1, 0.07, 4, 'levelled'] : [hoMin, -1, 0.07, 4, 'levelled']);
          tries.push(...(hm <= (hoMin + hoMax) / 2 + 0.5 ? [low, high] : [high, low]));
        }
        if (!fbM && pr.sin < 0.42) { const m = follow(mi, oi, 0.07); if (m) { if (clean(m, pr)) { mv = m; what = 'levelled'; break; } revert(m); } }
        for (const [tgt, dir, g, step, w] of tries) {
          if ((dir < 0 && tgt < 5.5 && w !== 'levelled') || tgt > (fbM ? 13 : 24)) continue;
          const m = ease(mi, oi, ms, tgt, dir, g, step); if (!m) continue;
          if (clean(m, pr)) { mv = m; what = w; break; }
          revert(m);
        }
        if (mv) break;
      }
      if (mv) { done[what]++; progress = true; for (const i of mv.keys) { changed.add(i); busy.add(i); for (const k of [...tried]) if (Math.floor(k / 1e6) === i || k % 1e6 === i) tried.delete(k); } }
      else if (fa || fb) { // footbridges that cannot go over (the expressway) end short of the deck
        const mi = fa && fb ? order[0] : fa ? pr.a : pr.b, src = moverSamples(pr, mi); if (!src.length) continue;
        const n0 = L.length; drop(mi, src, 3, 1.5); done.dropped++; busy.add(mi); progress = true; changed.add(mi); for (let k = n0; k < L.length; k++) changed.add(k);
      } else if (Math.abs(pr.ha - pr.hb) < 1 && [...pr.sA, ...pr.sB].every(q => Math.abs(q.h - q.ho) < 1)) {
        joined.add(pr.a * 1e6 + pr.b); done.joinedAtGrade++; progress = true; // two decks that cannot be separated meet as one elevated junction
      } else tried.add(pr.a * 1e6 + pr.b);
      busy.add(pr.a); busy.add(pr.b);
    }
    again = progress;
  }
  if (log) Object.assign(log, done);
  const keepIdx = [], out = []; L.forEach((R, i) => { if (R) { keepIdx[i] = out.length; out.push(R); } });
  for (const c of pairs) { c.a = keepIdx[c.a]; c.b = keepIdx[c.b]; }
  return { list: out, remaining: pairs };
}

// ================================================================== build
// every road-surface material, so the game can darken them when the roads are wet
export const ROAD_MATS = [];
export const ROAD_BUMP = { map: { value: null }, k: { value: 0 }, tar: { value: null }, stone: { value: null }, wet: { value: 0 }, sky: null }; // sky: { glsl, uniforms } set by main.js before the roads are made // the atlas's normal map and its strength (0: flat)
export function createRoads(opts) { const it = build(opts); let r = it.next(); while (!r.done) r = it.next(); return r.value; }
export async function createRoadsAsync(opts) {
  const it = build(opts), now = () => (globalThis.performance ? performance.now() : Date.now());
  // yield with a MessageChannel task (setTimeout(0) is clamped to 4 ms after a few nested calls in browsers)
  let ch = null; const q = [];
  const pause = typeof MessageChannel !== 'undefined'
    ? (ch = new MessageChannel(), ch.port1.onmessage = () => q.shift()(), () => new Promise(r => { q.push(r); ch.port2.postMessage(0); }))
    : () => new Promise(r => setTimeout(r, 0));
  try {
    let t = now(), r = it.next();
    while (!r.done) { if (now() - t > (opts.sliceMs || 12)) { await pause(); t = now(); } r = it.next(); }
    return r.value;
  } finally { if (ch) { ch.port1.close(); ch.port2.close(); } }
}

function* build({ THREE, scene, M, createCanvas = () => document.createElement('canvas'), pavementInHeight = true, drawRail = true, lazy = false, clashReport = !lazy, tileBudgetMs = 4, dropMargin = 300 }) {
  const T0 = globalThis.performance ? performance.now() : Date.now(), now = () => (globalThis.performance ? performance.now() : Date.now());
  const roads = M.roads, info = M.roadInfo || [], RH = M.roadH || [], NR0 = roads.length;
  let rnd = mulberry(20140); const runRnd = R => { rnd = mulberry((R.id + 1) * 2654435761 | 0); }; // per run, so lazy tiles repeat exactly
  // emission switches: GEO builds vertices, LOGIC records collide/heightAt data, TF limits vertices to one tile
  let GEO = true, LOGIC = true, TF = -1;
  const phases = {}; let Tm = T0; const mark = n => { const t = now(); phases[n] = Math.round(t - Tm); Tm = t; };

  // ---------------------------------------------------------------- road records, then elevated-structure clean-up
  let RL = []; const rawFB = new Map(), pool64 = makePool(Float64Array), pool32 = makePool(Float32Array);
  let poolTmp = makePool(Float32Array); // derived run arrays (thrown away after the startup pass in lazy mode)
  for (let i = 0; i < NR0; i++) {
    const r = roads[i], inf = info[i] || [5, 0, 0, -1, 0];
    const P = pool64(r.length - 1); for (let k = 1; k < r.length; k++) P[k - 1] = r[k];
    let H = null; const h = RH[i];
    if (Array.isArray(h) && h.length * 2 === P.length) { let mx = 0; for (const v of h) if (v > mx) mx = v; if (mx > 0.3) H = Float32Array.from(h); }
    const R = { P, H, w: r[0], cls: inf[0], fl: inf[1], lanes: inf[2], name: inf[3] == null ? -1 : inf[3], orig: i };
    if (H && R.cls === 7) { rawFB.set(R, [P, H]); [R.P, R.H] = stairProfile(P, H); }
    RL.push(R);
  }
  const clashes = { before: {}, after: {}, worst: [], fixed: {} }, Tc = now();
  const tally = (list, into) => { for (const c of list) into[c.type] = (into[c.type] || 0) + 1; };
  {
    const before = clashReport ? detectClashes(RL) : []; if (clashReport) tally(before, clashes.before); else clashes.before = null;
    const distinct = []; for (const c of before.sort((a, b) => b.sev - a.sev)) if (distinct.length < 5 && distinct.every(d => Math.hypot(d.x - c.x, d.z - c.z) > 60)) distinct.push(c);
    clashes.worst = distinct.map(c => ({ x: +c.x.toFixed(1), z: +c.z.toFixed(1), type: c.type, roads: [RL[c.a].orig, RL[c.b].orig], heights: [+c.ha.toFixed(1), +c.hb.toFixed(1)], short: +c.sev.toFixed(1) }));
    // 1. ways not tagged as bridges that the map build lifted because they share a node with a bridge or
    //    footbridge go back to the ground (expressway ramps, cls 0, keep their heights)
    let flat = 0; for (const R of RL) if (R.H && R.cls !== 7 && R.cls !== 0 && !(R.fl & 2)) { R.H = null; flat++; }
    // 2. footbridges that cross a carriageway lower than 4.5 m are raised to the usual 5.5 m
    const fbs = RL.filter(R => R.H && R.cls === 7), comp = new Map(), km = new Map();
    for (const R of fbs) { comp.set(R, R); const P = R.P; for (let j = 0; j < P.length; j += 2) { const k = vk(P[j], P[j + 1]), o = km.get(k); if (o) { const f = x => { while (comp.get(x) !== x) x = comp.get(x); return x; }; comp.set(f(R), f(o)); } else km.set(k, R); } }
    const root = x => { while (comp.get(x) !== x) x = comp.get(x); return x; }, groups = new Map();
    for (const R of fbs) { const g = root(R); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(R); }
    // ground carriageways by 250 m cell (bounding boxes), built only if some footbridge needs the check
    let GC = null; const GCELL = 250;
    const groundCells = () => {
      GC = new Map();
      RL.forEach((G, gi) => {
        if (G.H || G.cls === 7) return; const Q = G.P; let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
        for (let q = 0; q < Q.length; q += 2) { if (Q[q] < a) a = Q[q]; if (Q[q] > b) b = Q[q]; if (Q[q + 1] < c) c = Q[q + 1]; if (Q[q + 1] > d) d = Q[q + 1]; }
        for (let i = Math.floor(a / GCELL); i <= Math.floor(b / GCELL); i++) for (let k = Math.floor(c / GCELL); k <= Math.floor(d / GCELL); k++) { const key = gk(i, k); let l = GC.get(key); if (!l) GC.set(key, l = []); l.push(gi); }
      });
    };
    const crossesRoad = list => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const R of list) for (let j = 0; j < R.P.length; j += 2) { x0 = Math.min(x0, R.P[j]); x1 = Math.max(x1, R.P[j]); z0 = Math.min(z0, R.P[j + 1]); z1 = Math.max(z1, R.P[j + 1]); }
      if (!GC) groundCells();
      const cand = new Set();
      for (let i = Math.floor((x0 - 15) / GCELL); i <= Math.floor((x1 + 15) / GCELL); i++) for (let k = Math.floor((z0 - 15) / GCELL); k <= Math.floor((z1 + 15) / GCELL); k++) for (const gi of GC.get(gk(i, k)) || []) cand.add(gi);
      for (const gi of cand) { const G = RL[gi];
        if (G.H || G.cls === 7) continue; const Q = G.P;
        for (let q = 0; q + 3 < Q.length; q += 2) {
          if (Math.max(Q[q], Q[q + 2]) < x0 - 15 || Math.min(Q[q], Q[q + 2]) > x1 + 15 || Math.max(Q[q + 1], Q[q + 3]) < z0 - 15 || Math.min(Q[q + 1], Q[q + 3]) > z1 + 15) continue;
          for (const R of list) for (let j = 0; j < R.P.length; j += 2) {
            if (R.H[j / 2] < 1.5) continue;
            const dx = Q[q + 2] - Q[q], dz = Q[q + 3] - Q[q + 1], l2 = dx * dx + dz * dz || 1; let t = ((R.P[j] - Q[q]) * dx + (R.P[j + 1] - Q[q + 1]) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
            if (Math.hypot(Q[q] + dx * t - R.P[j], Q[q + 1] + dz * t - R.P[j + 1]) < G.w / 2 + 1) return true;
          }
        }
      }
      return false;
    };
    let lowFb = 0;
    for (const list of groups.values()) {
      let mx = 0; for (const R of list) for (const v of R.H) mx = Math.max(mx, v);
      if (mx >= 4.5 || mx < 1.5 || !crossesRoad(list)) continue;
      for (const R of list) { const [P0, H0] = rawFB.get(R) || [R.P, R.H]; [R.P, R.H] = stairProfile(P0, H0.map(v => v * 5.5 / mx)); }
      lowFb += list.length;
    }
    // 3. remaining clashes: footbridges lifted over flyovers (or cut short of the expressway), the less important
    //    deck eased under or over the other, cut as a last resort
    yield; const res = yield* resolveClashes(RL, clashes.fixed); RL = res.list;
    clashes.fixed.flattenedGroundWays = flat; clashes.fixed.lowFootbridgesRaised = lowFb;
    const after = res.remaining; tally(after, clashes.after);
    clashes.ms = Math.round(now() - Tc);
    clashes.remaining = after.map(c => ({ x: +c.x.toFixed(1), z: +c.z.toFixed(1), type: c.type, roads: [RL[c.a].orig, RL[c.b].orig], heights: [+c.ha.toFixed(1), +c.hb.toFixed(1)], short: +c.sev.toFixed(1) }));
  }
  mark('records+clashes'); yield;
  const NR = RL.length;
  const PX = new Array(NR), PH = new Array(NR), ORIG = new Int32Array(NR);
  const W = new Float32Array(NR), CLS = new Uint8Array(NR), FL = new Uint8Array(NR), LN = new Uint8Array(NR), NM = new Int32Array(NR);
  RL.forEach((R, i) => { PX[i] = R.P; PH[i] = R.H; W[i] = R.w; CLS[i] = R.cls; FL[i] = R.fl; LN[i] = R.lanes; NM[i] = R.name; ORIG[i] = R.orig; });
  RL = null; rawFB.clear(); // (the lookups close over this scope, so drop what they do not need)
  const isFB = i => CLS[i] === 7;
  const deckHW = i => (isFB(i) ? FB_W / 2 : W[i] / 2 + 0.6);

  // ---------------------------------------------------------------- shared vertices -> clusters (junction finding)
  // shared vertices: sort all vertex keys once, then only keys that occur twice or more go into the map
  const nodeMap = new Map();
  {
    let NV = 0; for (let i = 0; i < NR; i++) NV += PX[i].length / 2;
    const K = new Float64Array(NV); let v = 0;
    for (let i = 0; i < NR; i++) { const P = PX[i]; for (let j = 0; j < P.length; j += 2) K[v++] = vk(P[j], P[j + 1]); }
    const S = K.slice().sort(), dup = new Set();
    for (let q = 1; q < NV; q++) if (S[q] === S[q - 1]) dup.add(S[q]);
    v = 0;
    for (let i = 0; i < NR; i++) { const n = PX[i].length / 2; for (let j = 0; j < n; j++, v++) { const key = K[v]; if (!dup.has(key)) continue; const a = nodeMap.get(key); if (a) a.push(i, j); else nodeMap.set(key, [i, j]); } }
  }
  const clusters = []; let nk = 0;
  yield;
  for (const [key, a] of nodeMap) {
    if (++nk % 20000 === 0) yield;
    if (a.length < 4) { nodeMap.delete(key); continue; }
    const ents = []; for (let q = 0; q < a.length; q += 2) ents.push({ i: a[q], j: a[q + 1], h: PH[a[q]] ? PH[a[q]][a[q + 1]] : 0 });
    ents.sort((p, q) => p.h - q.h);
    const groups = []; let cur = [ents[0]];
    for (let k = 1; k < ents.length; k++) { if (ents[k].h - cur[cur.length - 1].h < 1.0) cur.push(ents[k]); else { groups.push(cur); cur = [ents[k]]; } }
    groups.push(cur);
    const list = [];
    for (const gr of groups) {
      const rs = [...new Set(gr.map(e => e.i))]; if (rs.length < 2) continue;
      const P0 = PX[gr[0].i], x = P0[gr[0].j * 2], z = P0[gr[0].j * 2 + 1];
      let hs = 0; for (const e of gr) hs += e.h;
      const angs = [], majA = []; let minCls = 9, maxW = 0, nMaj = 0;
      for (const i of rs) { if (CLS[i] < minCls) minCls = CLS[i]; if (W[i] > maxW) maxW = W[i]; if (CLS[i] <= 3) nMaj++; }
      for (const e of gr) {
        const P = PX[e.i], n = P.length / 2;
        for (let d = -1; d <= 1; d += 2) {
          const j2 = e.j + d; if (j2 < 0 || j2 >= n) continue;
          const an = Math.atan2(P[2 * j2 + 1] - z, P[2 * j2] - x);
          const same = b => Math.abs(Math.atan2(Math.sin(an - b), Math.cos(an - b))) < 0.03;
          if (!angs.some(same)) angs.push(an);
          if (CLS[e.i] <= 3 && !majA.some(same)) majA.push(an);
        }
      }
      const c = { id: clusters.length, x, z, h: hs / gr.length, ents: gr, roads: rs, arms: angs.length, majorArms: majA.length, minCls, maxW, major: nMaj >= 2 && majA.length >= 3 };
      clusters.push(c); list.push(c);
    }
    if (list.length) nodeMap.set(key, list); else nodeMap.delete(key);
  }
  const clusterAt = (x, z, h) => { const L = nodeMap.get(vk(x, z)); if (!L) return null; for (const c of L) if (Math.abs(c.h - h) < 1.0) return c; return null; };
  const junctions = clusters.filter(c => c.arms >= 3).map(c => ({ x: c.x, z: c.z, y: c.h, roads: [...new Set(c.roads.map(r => ORIG[r]))], major: c.major, minCls: c.minCls, arms: c.arms }));
  yield;

  // ---------------------------------------------------------------- chains: compatible ways joined end to end
  mark('junctions'); const partner = new Int32Array(NR * 2).fill(-1);
  const compat = (a, b) => W[a] === W[b] && CLS[a] === CLS[b] && FL[a] === FL[b] && LN[a] === LN[b] && !PH[a] === !PH[b];
  for (const c of clusters) {
    if (c.ents.length !== 2 || c.arms !== 2) continue;
    const e0 = c.ents[0], e1 = c.ents[1]; if (e0.i === e1.i || !compat(e0.i, e1.i)) continue;
    const n0 = PX[e0.i].length / 2, n1 = PX[e1.i].length / 2;
    const end0 = e0.j === n0 - 1 ? 1 : e0.j === 0 ? 0 : -1, end1 = e1.j === n1 - 1 ? 1 : e1.j === 0 ? 0 : -1;
    if (end0 < 0 || end1 < 0 || (end0 === end1 && (FL[e0.i] & 1))) continue;
    const p0 = e0.i * 2 + end0, p1 = e1.i * 2 + end1; if (partner[p0] >= 0 || partner[p1] >= 0) continue;
    partner[p0] = p1; partner[p1] = p0;
  }
  const chainOf = new Int32Array(NR).fill(-1), chains = [];
  for (let i = 0; i < NR; i++) {
    if (chainOf[i] >= 0) continue;
    let hr = i, hrev = false; const seen = new Set([i]);
    for (;;) { const p = partner[hr * 2 + (hrev ? 1 : 0)]; if (p < 0) break; const k = p >> 1; if (seen.has(k) || chainOf[k] >= 0) break; hr = k; hrev = (p & 1) === 0; seen.add(k); }
    const cid = chains.length, list = [[hr, hrev]]; chainOf[hr] = cid;
    let cr = hr, crev = hrev;
    for (;;) { const p = partner[cr * 2 + (crev ? 0 : 1)]; if (p < 0) break; const k = p >> 1; if (chainOf[k] >= 0) break; cr = k; crev = (p & 1) === 1; chainOf[k] = cid; list.push([k, crev]); }
    const xs = [], zs = [], hs = PH[hr] ? [] : null;
    list.forEach(([r, rev], q) => {
      const P = PX[r], H = PH[r], n = P.length / 2;
      for (let a = 0; a < n; a++) { if (q && a === 0) continue; const j = rev ? n - 1 - a : a; xs.push(P[2 * j]); zs.push(P[2 * j + 1]); if (hs) hs.push(H[j]); }
    });
    chains.push({ id: cid, roads: list.map(l => l[0]), r0: hr, xs, zs, hs });
  }
  // runs: chains split into ground and elevated stretches
  const runs = [];
  // persistent x/z in the shared pool; derived arrays in the throw-away pool when lazy
  const mkRun = (xs, zs, hs, props) => { const n = xs.length, X = pool32(n), Z = pool32(n); X.set(xs); Z.set(zs); return derive(Object.assign({ x: X, z: Z, h: hs, n, closed: n > 3 && X[0] === X[n - 1] && Z[0] === Z[n - 1] }, props), lazy ? poolTmp : pool32); };
  for (const ch of chains) {
    const r0 = ch.r0, props = { chain: ch.id, road: r0, cls: CLS[r0], w: W[r0], fl: FL[r0], lanes: LN[r0] };
    const n = ch.xs.length; if (n < 2) continue;
    if (!ch.hs) { runs.push(mkRun(ch.xs, ch.zs, null, Object.assign({ deck: false }, props))); continue; }
    let a = 0;
    const el = k => Math.max(ch.hs[k], ch.hs[k + 1]) > 0.3;
    for (let k = 1; k <= n - 1; k++) {
      if (k === n - 1 || el(k) !== el(a)) {
        const e = el(a);
        runs.push(mkRun(ch.xs.slice(a, k + 1), ch.zs.slice(a, k + 1), e ? Float32Array.from(ch.hs.slice(a, k + 1)) : null, Object.assign({ deck: e }, props)));
        a = k;
      }
    }
  }
  runs.forEach((r, k) => { r.id = k; });
  for (const ch of chains) ch.xs = ch.zs = ch.hs = null;
  yield;

  // ---------------------------------------------------------------- logic tables: road segments
  mark('chains+runs'); let NS = 0; for (let i = 0; i < NR; i++) NS += PX[i].length / 2 - 1;
  const SAX = new Float32Array(NS), SAZ = new Float32Array(NS), SBX = new Float32Array(NS), SBZ = new Float32Array(NS);
  const SHA = new Float32Array(NS), SHB = new Float32Array(NS), SR = new Int32Array(NS), SEL = new Uint8Array(NS);
  let BX0 = Infinity, BX1 = -Infinity, BZ0 = Infinity, BZ1 = -Infinity;
  for (let i = 0; i < NR; i++) { const P = PX[i]; for (let j = 0; j < P.length; j += 2) { if (P[j] < BX0) BX0 = P[j]; if (P[j] > BX1) BX1 = P[j]; if (P[j + 1] < BZ0) BZ0 = P[j + 1]; if (P[j + 1] > BZ1) BZ1 = P[j + 1]; } }
  const mkG = () => new DGrid(CELL, BX0 - 100, BZ0 - 100, BX1 + 100, BZ1 + 100);
  const segG = mkG(), deckG = mkG();
  {
    let s = 0;
    for (let i = 0; i < NR; i++) {
      const P = PX[i], H = PH[i], n = P.length / 2;
      for (let k = 0; k < n - 1; k++, s++) {
        SAX[s] = P[2 * k]; SAZ[s] = P[2 * k + 1]; SBX[s] = P[2 * k + 2]; SBZ[s] = P[2 * k + 3]; SR[s] = i;
        SHA[s] = H ? H[k] : 0; SHB[s] = H ? H[k + 1] : 0; SEL[s] = H && Math.max(SHA[s], SHB[s]) > 0.3 ? 1 : 0;
        segG.seg(s, SAX[s], SAZ[s], SBX[s], SBZ[s], Math.max(W[i] / 2, SEL[s] ? deckHW(i) : 0) + 4.2);
        if (SEL[s]) deckG.seg(s, SAX[s], SAZ[s], SBX[s], SBZ[s], deckHW(i) + 0.4);
      }
      if (i % 2500 === 2499) yield;
    }
  }
  // is a ground circle clear of ground carriageways? (for pillar placement)
  // ...and of lower decks: a column for a deck at height top must not stand on a flyover underneath it
  const clearOfRoads = (x, z, r, top) => {
    const L = segG.at(x, z); if (!L) return true;
    for (const s of L) {
      const i = SR[s]; if (CLS[i] === 7 && !SEL[s]) continue;
      const dx = SBX[s] - SAX[s], dz = SBZ[s] - SAZ[s], l2 = dx * dx + dz * dz || 1;
      let t = ((x - SAX[s]) * dx + (z - SAZ[s]) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      if (SEL[s] && SHA[s] + (SHB[s] - SHA[s]) * t > top - 2) continue;
      if (Math.hypot(SAX[s] + dx * t - x, SAZ[s] + dz * t - z) < (SEL[s] ? deckHW(i) : W[i] / 2) + r + 0.3) return false;
    }
    return true;
  };
  // barriers for collide()
  segG.freeze(); deckG.freeze();
  const barG = mkG(), paveG = mkG(), bumpG = mkG();
  const BARB = new FBuf(13), PAVB = new FBuf(8, Float32Array), BUMPB = new FBuf(5, Float32Array), pillars = []; let pillarMoved = 0;
  const addMedianSeg = (ax, az, bx, bz, ht) => { if (!LOGIC) return; const id = BARB.push(0, ax, az, bx, bz, ht); barG.seg(id, ax, az, bx, bz, ht + 4); };
  const addPillar = (x, z, r, top) => { if (!LOGIC) return; const id = BARB.push(1, x, z, r, top); barG.circle(id, x, z, r + 4); pillars.push({ x, z, r, top }); };
  // is (x, z) on the walkable surface of a deck (other than chain ex) whose height there is within tol of h?
  const deckCover = (x, z, h, tol, ex) => {
    const L = deckG.at(x, z); if (!L) return false;
    for (let q = 0; q < L.length; q++) {
      const s = L[q], r = SR[s]; if (chainOf[r] === ex) continue;
      const ax = SAX[s], az = SAZ[s], dx = SBX[s] - ax, dz = SBZ[s] - az, l2 = dx * dx + dz * dz || 1;
      let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const hh = SHA[s] + (SHB[s] - SHA[s]) * t; if (Math.abs(hh - h) > tol) continue;
      const ex2 = ax + dx * t - x, ez2 = az + dz * t - z, w = deckHW(r); if (ex2 * ex2 + ez2 * ez2 <= w * w) return true;
    }
    return false;
  };
  let wallChain = -1; // chain id stamped on walls added by the current deck run
  const addWall = (ax, az, bx, bz, ha, hb, hx, hz, lo, hi, th) => { // (hx, hz) hints the inward side
    if (!LOGIC) return;
    const L = Math.hypot(bx - ax, bz - az); if (L < 1e-6) return;
    let nx = (bz - az) / L, nz = -(bx - ax) / L; if (nx * hx + nz * hz < 0) { nx = -nx; nz = -nz; }
    const id = BARB.push(2, ax, az, bx, bz, ha, hb, nx, nz, lo, hi, th, wallChain); barG.seg(id, ax, az, bx, bz, 4 + th); };

  mark('segments'); // ---------------------------------------------------------------- geometry emitters
  const tileMap = new Map();
  const tileOf = (x, z) => { const ix = Math.floor(x / FT), iz = Math.floor(z / FT), k = gk(ix, iz); if (TF !== -1 && k !== TF) return null; let t = tileMap.get(k); if (!t) tileMap.set(k, t = { cx: (ix + 0.5) * FT, cz: (iz + 0.5) * FT, g: [new GB(), new GB(), new GB()] }); return t; };
  // station scratch
  let SCAP = 0, SX, SZ, SH, SS, MX, MZ, NX, NZ, UX, UZ, OA, OB;
  const ensure = n => { if (n <= SCAP) return; SCAP = Math.max(n, SCAP * 2, 256); SX = new Float64Array(SCAP); SZ = new Float64Array(SCAP); SH = new Float64Array(SCAP); SS = new Float64Array(SCAP); MX = new Float64Array(SCAP); MZ = new Float64Array(SCAP); NX = new Float64Array(SCAP); NZ = new Float64Array(SCAP); UX = new Float64Array(SCAP); UZ = new Float64Array(SCAP); OA = new Float64Array(SCAP); OB = new Float64Array(SCAP); };
  ensure(256);
  const segIdx = (R, s) => { let lo = 0, hi = R.n - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (R.s[m] <= s) lo = m; else hi = m - 1; } return lo; };
  // a deck lower than this has solid sides down to the ground (a ramp's retained approach, as on the Dhaka Elevated
  // Expressway's ramps); columns start at 4.5 m
  const RAMP_SOLID = 4.5;
  let SN = 0;
  const pushV = (R, j) => {
    const c = SN++; SX[c] = R.x[j]; SZ[c] = R.z[j]; SH[c] = R.h ? R.h[j] : 0; SS[c] = R.s[j]; MX[c] = R.mx[j]; MZ[c] = R.mz[j];
    const l = Math.hypot(MX[c], MZ[c]) || 1; NX[c] = MX[c] / l; NZ[c] = MZ[c] / l; const q = j < R.n - 1 ? j : j - 1; UX[c] = R.ux[q]; UZ[c] = R.uz[q];
  };
  const pushAt = (R, s) => {
    const k = segIdx(R, s), L = R.s[k + 1] - R.s[k], t = L > 1e-9 ? (s - R.s[k]) / L : 0;
    if (t <= 1e-6) return pushV(R, k);
    if (t >= 1 - 1e-6) return pushV(R, k + 1);
    const c = SN++; SX[c] = R.x[k] + (R.x[k + 1] - R.x[k]) * t; SZ[c] = R.z[k] + (R.z[k + 1] - R.z[k]) * t; SH[c] = R.h ? R.h[k] + (R.h[k + 1] - R.h[k]) * t : 0; SS[c] = s;
    MX[c] = NX[c] = R.uz[k]; MZ[c] = NZ[c] = -R.ux[k]; UX[c] = R.ux[k]; UZ[c] = R.uz[k];
  };
  const stations = (R, s0, s1) => {
    // building one tile: only the stretch of the run near it (clipped at vertices, so the geometry is identical)
    if (R._clip) { if (s0 < R._clip[0]) s0 = R._clip[0]; if (s1 > R._clip[1]) s1 = R._clip[1]; if (s1 <= s0) { SN = 0; return 0; } }
    ensure(R.n + 4); SN = 0; pushAt(R, s0);
    for (let j = segIdx(R, s0) + 1; j < R.n && R.s[j] < s1 - 1e-6; j++) if (R.s[j] > s0 + 1e-6) pushV(R, j);
    pushAt(R, s1); return SN;
  };
  const firstAbove = (X, v) => { let lo = 0, hi = X.length; while (lo < hi) { const m = (lo + hi) >> 1; if (X[m] <= v) lo = m + 1; else hi = m; } return lo; };
  // the same, with extra stations at the sorted arc lengths X (a pavement's width samples) between the vertices
  const stationsX = (R, s0, s1, X) => {
    if (R._clip) { if (s0 < R._clip[0]) s0 = R._clip[0]; if (s1 > R._clip[1]) s1 = R._clip[1]; if (s1 <= s0) { SN = 0; return 0; } }
    let q = firstAbove(X, s0 + 0.05);
    ensure(R.n + Math.min(X.length - q, firstAbove(X, s1) - q + 1) + 4); SN = 0; pushAt(R, s0);
    for (let j = segIdx(R, s0) + 1; ; j++) {
      const sv = j < R.n && R.s[j] < s1 - 1e-6 ? R.s[j] : s1;
      for (; q < X.length && X[q] < sv - 0.05; q++) if (X[q] < s1 - 0.05) pushAt(R, X[q]);
      if (sv >= s1) break;
      if (sv > s0 + 1e-6) pushV(R, j);
      while (q < X.length && X[q] <= sv + 0.05) q++;
    }
    pushAt(R, s1); return SN;
  };
  const yAt = (i, off, ym) => { const h = SH[i]; return ym === 0 ? h + off : ym === 1 ? (h < RAMP_SOLID ? 0 : h + off) : ym === 2 ? Math.max(0.03, h + off) : off; };
  // a band between two left-positive offsets along the current stations; o1 === o2 makes a vertical wall
  // (o1 / o2 may also be per-station arrays: a band whose width varies along the run)
  function strip(cnt, solid, o1, o2, y1, y2, ym1, ym2, face, cell, bias, col, uvm, uvs) {
    if (!GEO) return;
    let gb = null, pa = -1, pb = -1, flip = 0;
    const V = (i, o0, yo, ym, side) => {
      const o = typeof o0 === 'number' ? o0 : o0[i], x = SX[i] + MX[i] * o, z = SZ[i] + MZ[i] * o, y = yAt(i, yo, ym);
      let nx = 0, ny = 1, nz = 0;
      if (face === DOWN) ny = -1; else if (face === LEFT) { nx = NX[i]; ny = 0; nz = NZ[i]; } else if (face === RIGHT) { nx = -NX[i]; ny = 0; nz = -NZ[i]; }
      const u = uvm === 0 ? x / uvs : SS[i] / uvs, v = uvm === 0 ? z / uvs : uvm === 1 ? (side === 1 ? 1 : 0) : -y / uvs;
      return gb.v(x, y, z, nx, ny, nz, col, u, v, cell, bias);
    };
    for (let i = 0; i < cnt - 1; i++) {
      const ax = SX[i], az = SZ[i], bx = SX[i + 1], bz = SZ[i + 1];
      { // winding per segment, so bands stay front-facing even where a way doubles back
        const ux = bx - ax, uz = bz - az;
        if (ux * ux + uz * uz < 1e-10) { if (!flip) continue; } else {
        const dO = (typeof o2 === 'number' ? o2 : o2[i]) - (typeof o1 === 'number' ? o1 : o1[i]);
        const sx = MX[i] * dO, sy = yAt(i, y2, ym2) - yAt(i, y1, ym1), sz = MZ[i] * dO;
        const cx = -uz * sy, cy = uz * sx - ux * sz, cz = ux * sy;
        const d = face === UP ? cy : face === DOWN ? -cy : face === LEFT ? cx * NX[i] + cz * NZ[i] : -(cx * NX[i] + cz * NZ[i]);
        flip = d >= 0 ? 1 : -1; }
      }
      const t = tileOf((ax + bx) / 2, (az + bz) / 2); if (!t) { gb = null; continue; } const g = t.g[solid];
      if (g !== gb) { gb = g; pa = V(i, o1, y1, ym1, 1); pb = V(i, o2, y2, ym2, 2); }
      const qa = V(i + 1, o1, y1, ym1, 1), qb = V(i + 1, o2, y2, ym2, 2);
      if (flip > 0) { gb.t(pa, qa, qb); gb.t(pa, qb, pb); } else { gb.t(pa, qb, qa); gb.t(pa, pb, qb); }
      pa = qa; pb = qb;
    }
  }
  // convex planar polygon; (hx,hy,hz) hints the outward side; uvm 0 world xz, 2 face-projected, or explicit uv list
  function poly(solid, pts, hx, hy, hz, col, cell, bias, uvm, uvs, uvl) {
    if (!GEO) return;
    const m = pts.length / 3; let nx = 0, ny = 0, nz = 0, cx = 0, cz = 0;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m, xi = pts[3 * i], yi = pts[3 * i + 1], zi = pts[3 * i + 2], xj = pts[3 * j], yj = pts[3 * j + 1], zj = pts[3 * j + 2];
      nx += (yi - yj) * (zi + zj); ny += (zi - zj) * (xi + xj); nz += (xi - xj) * (yi + yj); cx += xi; cz += zi;
    }
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const rev = nx * hx + ny * hy + nz * hz < 0; if (rev) { nx = -nx; ny = -ny; nz = -nz; }
    const t = tileOf(cx / m, cz / m); if (!t) return; const gb = t.g[solid], base = gb.n;
    let tx = -nz, tz = nx; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    for (let i = 0; i < m; i++) {
      const x = pts[3 * i], y = pts[3 * i + 1], z = pts[3 * i + 2];
      let u, v;
      if (uvl) { u = uvl[2 * i]; v = uvl[2 * i + 1]; } else if (uvm === 0 || Math.abs(ny) > 0.9) { u = x / uvs; v = z / uvs; } else { u = (x * tx + z * tz) / uvs; v = -y / uvs; }
      gb.v(x, y, z, nx, ny, nz, col, u, v, cell, bias);
    }
    for (let k = 1; k < m - 1; k++) { if (rev) gb.t(base, base + k + 1, base + k); else gb.t(base, base + k, base + k + 1); }
  }
  // closed hexahedron from 8 points (bottom ring 0-3, top ring 4-7, same order)
  function hexa(solid, p, col, cell, uvs, noBottom) {
    if (!GEO) return;
    let cx = 0, cy = 0, cz = 0; for (let i = 0; i < 8; i++) { cx += p[3 * i] / 8; cy += p[3 * i + 1] / 8; cz += p[3 * i + 2] / 8; }
    const F = [[4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]; if (!noBottom) F.push([0, 1, 2, 3]);
    for (const f of F) {
      const pts = []; let fx = 0, fy = 0, fz = 0;
      for (const k of f) { pts.push(p[3 * k], p[3 * k + 1], p[3 * k + 2]); fx += p[3 * k] / 4; fy += p[3 * k + 1] / 4; fz += p[3 * k + 2] / 4; }
      poly(solid, pts, fx - cx, fy - cy, fz - cz, col, cell, 0, 2, uvs);
    }
  }
  // oriented box: centre (x,z), axis (ux,uz) with half length a, lateral half b, from y0 to y1
  function box(solid, x, z, ux, uz, a, b, y0, y1, col, cell, uvs = 3, noBottom = true) {
    if (!GEO) return;
    const lx = uz, lz = -ux, p = [];
    for (const y of [y0, y1]) for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) p.push(x + ux * a * sa + lx * b * sb, y, z + uz * a * sa + lz * b * sb);
    hexa(solid, p, col, cell, uvs, noBottom);
  }
  function prism(solid, x, z, r, y0, y1, sides, col, cell) {
    if (!GEO) return;
    const top = [];
    for (let k = 0; k < sides; k++) {
      const a0 = (k + 0.5) / sides * Math.PI * 2, a1 = (k + 1.5) / sides * Math.PI * 2, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      poly(solid, [x + c0 * r, y0, z + s0 * r, x + c1 * r, y0, z + s1 * r, x + c1 * r, y1, z + s1 * r, x + c0 * r, y1, z + s0 * r], (c0 + c1), 0, (s0 + s1), col, cell, 0, 2, 3);
      top.push(x + c0 * r, y1, z + s0 * r);
    }
    poly(solid, top, 0, 1, 0, col, cell, 0, 0, 3);
  }
  function disc(solid, x, z, y, r, cell, bias, col, uvs, face = UP) {
    if (!GEO) return; const t = tileOf(x, z); if (!t) return;
    const N = r > 4 ? 12 : 8, gb = t.g[solid], ny = face === DOWN ? -1 : 1;
    const c = gb.v(x, y, z, 0, ny, 0, col, x / uvs, z / uvs, cell, bias);
    for (let k = 0; k < N; k++) { const a = k / N * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; gb.v(px, y, pz, 0, ny, 0, col, px / uvs, pz / uvs, cell, bias); }
    // angles grow from +x towards +z, which is clockwise seen from above (+y): (c, k+1, k) faces up
    for (let k = 0; k < N; k++) { const a = c + 1 + k, b = c + 1 + (k + 1) % N; if (ny > 0) gb.t(c, b, a); else gb.t(c, a, b); }
  }
  // point + direction at arc length s of a run
  const SP = { x: 0, z: 0, h: 0, ux: 1, uz: 0 };
  const sample = (R, s) => { s = Math.max(0, Math.min(R.len, s)); const k = segIdx(R, s), L = R.s[k + 1] - R.s[k], t = L > 1e-9 ? (s - R.s[k]) / L : 0; SP.x = R.x[k] + (R.x[k + 1] - R.x[k]) * t; SP.z = R.z[k] + (R.z[k + 1] - R.z[k]) * t; SP.h = R.h ? R.h[k] + (R.h[k + 1] - R.h[k]) * t : 0; SP.ux = R.ux[k]; SP.uz = R.uz[k]; return SP; };
  // end cap: a vertical quad across the band at arc length s, facing dir (-1 backwards, +1 forwards)
  function cap(solid, R, s, o1, o2, y0, y1, dir, col, cell, useH) {
    if (!GEO) return;
    const p = sample(R, s), lx = p.uz, lz = -p.ux, h = useH ? p.h : 0;
    poly(solid, [p.x + lx * o1, h + y0, p.z + lz * o1, p.x + lx * o2, h + y0, p.z + lz * o2, p.x + lx * o2, h + y1, p.z + lz * o2, p.x + lx * o1, h + y1, p.z + lz * o1], p.ux * dir, 0, p.uz * dir, col, cell, 0, 2, 2);
  }
  // complement of trim zones along a run; trims = [{ s, r }]
  const keep = (len, cuts, minLen) => {
    const iv = cuts.filter(c => c.r > 0).map(c => [c.s - c.r, c.s + c.r]).sort((a, b) => a[0] - b[0]);
    const out = []; let a = 0;
    for (const [c0, c1] of iv) { if (c0 > a) out.push([a, Math.min(c0, len)]); a = Math.max(a, c1); if (a >= len) break; }
    if (a < len) out.push([a, len]);
    return out.filter(([p, q]) => q - p >= minLen);
  };

  const zebraD = ow => Math.max(6, Math.min(10, ow + 2.5)); // junction zebra distance from the junction centre

  // ---------------------------------------------------------------- carriageways first: where pedestrian surfaces may go
  // A ground carriageway (a vehicle road drawn at ground level) wins over everything pedestrian: raised pavements and
  // side medians narrow or stop where they would sit on another road's asphalt (or on this road's own asphalt round a
  // sharp bend), footways stop at the carriageway edge and are dropped where they only duplicate a generated pavement
  // (separately mapped sidewalks), and footways that cross a carriageway get a zebra. Computed once per run in the
  // startup pass (the same in eager and lazy builds) and cached on the run; heightAt and the collider records follow.
  const SIDEWALKS = []; // where separately mapped sidewalks were dropped (debug)
  const PSTAT = { paveSides: 0, paveNarrowedM: 0, paveCutM: 0, medianCutM: 0, footRuns: 0, footClippedM: 0, sidewalkRuns: 0, sidewalkDroppedM: 0, footwayCrossings: 0, markingsCutM: 0 };
  // a ground carriageway segment covering (x, z), or -1: roads of chain ch count within W / 2 + ownM, others within W / 2 + othM
  function cwSeg(x, z, ch, ownM, othM) {
    const L = segG.at(x, z); if (!L) return -1;
    for (let q = 0; q < L.length; q++) {
      const s = L[q]; if (SEL[s]) continue; const i = SR[s]; if (CLS[i] === 7) continue;
      const r = W[i] / 2 + (chainOf[i] === ch ? ownM : othM); if (r <= 0) continue;
      const ax = SAX[s], az = SAZ[s], dx = SBX[s] - ax, dz = SBZ[s] - az, l2 = dx * dx + dz * dz || 1;
      let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax + dx * t - x, ez = az + dz * t - z; if (ex * ex + ez * ez < r * r) return s;
    }
    return -1;
  }
  const segDist = (ax, az, bx, bz, cx, cz, dx, dz) => { // distance between segments ab and cd
    const pd = (px, pz, qx, qz, rx, rz) => { const ux = rx - qx, uz = rz - qz, l2 = ux * ux + uz * uz || 1; let t = ((px - qx) * ux + (pz - qz) * uz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(qx + ux * t - px, qz + uz * t - pz); };
    const d1 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax), d2 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax), d3 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx), d4 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
    if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
    return Math.min(pd(ax, az, cx, cz, dx, dz), pd(bx, bz, cx, cz, dx, dz), pd(cx, cz, ax, az, bx, bz), pd(dx, dz, ax, az, bx, bz));
  };
  // clear width beside a run (side sg): null where nothing is in reach, else { S: arc lengths, D: widths } sampled at
  // the vertices and every metre where another carriageway comes near the band (only inside the kept stretches K, and
  // never inside a bend's mitre zone, where an extra station would fold the band). par: ignore nearly parallel roads
  // (a side median may sit against the opposite carriageway of its dual road, but not across a crossing road)
  const PV_MIN = 0.6, PST = { v: 0, a: new Int32Array(NS) };
  function paveProfiles(R, K, sides, par = false) {
    const key = par ? '_pvM' : '_pv'; if (R[key] !== undefined) return R[key];
    const hw = R.w / 2, n = R.n, ch = R.chain, X = R.x, Z = R.z, mid = hw + 1.25, NSd = sides.length;
    // this segment or a neighbour of it on the same road, meeting at a bend milder than ~110 deg (the mitred band never
    // reaches those; a hairpin's other leg is a real obstacle)
    const own = (s, k) => {
      const cx = SAX[s], cz = SAZ[s], dx = SBX[s], dz = SBZ[s], ax = X[k], az = Z[k], bx = X[k + 1], bz = Z[k + 1];
      if ((cx === ax && cz === az && dx === bx && dz === bz) || (cx === bx && cz === bz && dx === ax && dz === az)) return true;
      let vx, vz, px, pz, qx, qz; // shared vertex, our other end, its other end
      if (cx === ax && cz === az) { vx = ax; vz = az; px = bx; pz = bz; qx = dx; qz = dz; } else if (cx === bx && cz === bz) { vx = bx; vz = bz; px = ax; pz = az; qx = dx; qz = dz; }
      else if (dx === ax && dz === az) { vx = ax; vz = az; px = bx; pz = bz; qx = cx; qz = cz; } else if (dx === bx && dz === bz) { vx = bx; vz = bz; px = ax; pz = az; qx = cx; qz = cz; } else return false;
      const ux = px - vx, uz = pz - vz, wx = qx - vx, wz = qz - vz; return (ux * wx + uz * wz) / ((Math.hypot(ux, uz) * Math.hypot(wx, wz)) || 1) < 0.35;
    };
    // candidates per side and segment: carriageway segments listed in the grid cells along the middle line of the band
    // (a cell lists every segment within W / 2 + 4.2 m of it, which covers the whole band)
    const cands = sides.map(() => new Array(Math.max(0, n - 1)).fill(null)), any = sides.map(() => false), LN4 = new Float64Array(4 * NSd);
    for (let k = 0; k < n - 1; k++) {
      const s0 = R.s[k], L = R.s[k + 1] - s0; if (L < 1e-6) continue;
      // the part of the segment where there is pavement at all (K)
      let sa = Infinity, sb = -Infinity; for (const [a, b] of K) { const p = Math.max(a - 1, s0), q = Math.min(b + 1, s0 + L); if (q >= p) { if (p < sa) sa = p; if (q > sb) sb = q; } }
      if (sb < sa) continue;
      const ta = (sa - s0) / L, tb = (sb - s0) / L, steps = Math.max(1, Math.ceil((sb - sa) / 2)), st = ++PST.v;
      let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
      for (let d = 0; d < NSd; d++) {
        const nx = R.uz[k] * sides[d] * mid, nz = -R.ux[k] * sides[d] * mid, o = 4 * d;
        LN4[o] = X[k] + (X[k + 1] - X[k]) * ta + nx; LN4[o + 1] = Z[k] + (Z[k + 1] - Z[k]) * ta + nz; LN4[o + 2] = X[k] + (X[k + 1] - X[k]) * tb + nx; LN4[o + 3] = Z[k] + (Z[k + 1] - Z[k]) * tb + nz;
        bx0 = Math.min(bx0, LN4[o], LN4[o + 2]); bx1 = Math.max(bx1, LN4[o], LN4[o + 2]); bz0 = Math.min(bz0, LN4[o + 1], LN4[o + 3]); bz1 = Math.max(bz1, LN4[o + 1], LN4[o + 3]);
      }
      for (let d = 0; d < NSd; d++) {
        const o = 4 * d, ax = LN4[o], az = LN4[o + 1], bx = LN4[o + 2], bz = LN4[o + 3]; let c0 = -1, c1 = -1;
        for (let q = 0; q <= steps; q++) { // each grid cell along the line once
          const t = q / steps, c = segG.cell(ax + (bx - ax) * t, az + (bz - az) * t); if (c < 0 || c === c0 || c === c1) continue; c1 = c0; c0 = c;
          for (let j = segG.off[c], je = segG.off[c + 1]; j < je; j++) {
            const s = segG.items[j]; if (PST.a[s] === st) continue; PST.a[s] = st;
            if (SEL[s]) continue; const i = SR[s]; if (CLS[i] === 7) continue;
            const e = W[i] / 2 + 1.8, cx = SAX[s], cz = SAZ[s], dx = SBX[s], dz = SBZ[s]; // band half thickness 1.2 + margins
            if (Math.max(cx, dx) < bx0 - e || Math.min(cx, dx) > bx1 + e || Math.max(cz, dz) < bz0 - e || Math.min(cz, dz) > bz1 + e) continue;
            if (chainOf[i] === ch && own(s, k)) continue;
            if (par) { const ex = dx - cx, ez = dz - cz, l = Math.hypot(ex, ez) || 1; if (Math.abs(ex * R.ux[k] + ez * R.uz[k]) / l > 0.94) continue; }
            for (let d2 = 0; d2 < NSd; d2++) { const o2 = 4 * d2; if (segDist(LN4[o2], LN4[o2 + 1], LN4[o2 + 2], LN4[o2 + 3], cx, cz, dx, dz) < e) { (cands[d2][k] || (cands[d2][k] = [])).push(s); any[d2] = true; } }
          }
        }
      }
    }
    if (any.some(Boolean)) R._cwNear = true; // (markKeepCuts: nothing can overlap a run without candidates here)
    return (R[key] = sides.map((sg, d) => any[d] ? sideProfile(R, sg, K, cands[d]) : null));
  }
  function sideProfile(R, sg, K, cands) {
    const hw = R.w / 2, n = R.n, X = R.x, Z = R.z;
    // a street that ends on this run (a T-junction) ends flat there, not in a round cap reaching across to the far
    // footpath: an end on one of this run's own vertices does not count past itself
    const vkey = (x, z) => Math.round(x * 20) + ',' + Math.round(z * 20); // (5 cm: the grid's and the run's copies of a node)
    const VK = R._vk || (R._vk = new Set(Array.from({ length: n }, (_, k) => vkey(X[k], Z[k]))));
    // first offset along (mx, mz) from the kerb line out to the band's edge that touches a candidate carriageway
    const o0 = hw + 0.05, o1 = hw + PAVE_W + 0.25;
    const clear = (x, z, mx, mz, cl) => {
      let best = PAVE_W;
      const p0x = x + mx * sg * o0, p0z = z + mz * sg * o0, p1x = x + mx * sg * o1, p1z = z + mz * sg * o1;
      for (const s of cl) {
        const i = SR[s], r = W[i] / 2 + 0.1, ax = SAX[s], az = SAZ[s], dx = SBX[s] - ax, dz = SBZ[s] - az, l2 = dx * dx + dz * dz || 1;
        if (r <= 0 || segDist(p0x, p0z, p1x, p1z, ax, az, ax + dx, az + dz) >= r) continue; // misses the band
        const flatA = VK.has(vkey(ax, az)), flatB = VK.has(vkey(ax + dx, az + dz));
        for (let o = o0; o <= o1 + 1e-6 && o - 0.15 - hw < best; o += 0.2) {
          const px = x + mx * sg * o, pz = z + mz * sg * o;
          let t = ((px - ax) * dx + (pz - az) * dz) / l2; if ((t < 0 && flatA) || (t > 1 && flatB)) continue; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = ax + dx * t - px, ez = az + dz * t - pz; if (ex * ex + ez * ez < r * r) { best = Math.max(0, o - 0.15 - hw); break; }
        }
      }
      return best;
    };
    const zone = k => { if (k <= 0 || k >= n - 1) return 0.3; const c = R.ux[k - 1] * R.ux[k] + R.uz[k - 1] * R.uz[k], sn = Math.abs(R.ux[k - 1] * R.uz[k] - R.uz[k - 1] * R.ux[k]); return (hw + PAVE_W) * sn / Math.max(0.05, 1 + c) + 0.3; };
    const S = [], D = []; let hit = false;
    for (let k = 0; k < n; k++) {
      const c0 = k > 0 ? cands[k - 1] : null, c1 = k < n - 1 ? cands[k] : null;
      const d = c0 || c1 ? clear(X[k], Z[k], R.mx[k], R.mz[k], c0 && c1 ? c0.concat(c1) : c0 || c1) : PAVE_W;
      if (k && R.s[k] <= S[S.length - 1]) continue;
      S.push(R.s[k]); D.push(d); if (d < PAVE_W - 1e-3) hit = true;
      if (!c1) continue;
      // stretches of this segment beside a candidate (its projection, widened), inside K and outside the mitre zones
      const s0 = R.s[k], L = R.s[k + 1] - s0, a0 = s0 + zone(k), b0 = R.s[k + 1] - zone(k + 1); if (b0 < a0) continue;
      const ux = R.ux[k], uz = R.uz[k], iv = [];
      for (const s of c1) {
        const p1 = (SAX[s] - X[k]) * ux + (SAZ[s] - Z[k]) * uz, p2 = (SBX[s] - X[k]) * ux + (SBZ[s] - Z[k]) * uz, e = W[SR[s]] / 2 + 2;
        const a = Math.max(a0, s0 + Math.min(p1, p2) - e), b = Math.min(b0, s0 + Math.max(p1, p2) + e);
        for (const [ka, kb] of K) { const aa = Math.max(a, ka - 1), bb = Math.min(b, kb + 1); if (bb >= aa) iv.push([aa, bb]); }
      }
      iv.sort((p, q) => p[0] - q[0]);
      let last = -Infinity;
      for (const [a, b] of iv) {
        const st = Math.max(a, last + 0.5); if (b < st) continue;
        const m = Math.max(1, Math.ceil((b - st) / 1.0));
        for (let q = 0; q <= m; q++) {
          const sa = st + (b - st) * q / m; if (sa <= last + 0.05) continue;
          const t = (sa - s0) / (L || 1), dd = clear(X[k] + (X[k + 1] - X[k]) * t, Z[k] + (Z[k + 1] - Z[k]) * t, uz, -ux, c1);
          S.push(sa); D.push(dd); last = sa; if (dd < PAVE_W - 1e-3) hit = true;
        }
      }
    }
    if (!hit) return null;
    // drop samples that linear interpolation between their neighbours already gives (fewer stations and records):
    // never more than 3 cm wider than measured (towards the other carriageway), up to 25 cm narrower
    // (full-width samples next to narrower ones stay, so a taper starts exactly where the obstacle begins)
    const full = q => D[q] >= PAVE_W - 1e-3;
    let m = 1; for (let q = 1; q < S.length - 1; q++) { const t = (S[q] - S[m - 1]) / ((S[q + 1] - S[m - 1]) || 1), v = D[m - 1] + (D[q + 1] - D[m - 1]) * t; if (v - D[q] > 0.03 || D[q] - v > 0.25 || (full(q) && (!full(q - 1) || !full(q + 1)))) { S[m] = S[q]; D[m] = D[q]; m++; } }
    if (S.length > 1) { S[m] = S[S.length - 1]; D[m] = D[D.length - 1]; m++; }
    return { S: Float32Array.from(S.slice(0, m)), D: Float32Array.from(D.slice(0, m)) };
  }
  const widthAt = (P, s) => {
    const S = P.S; let lo = 0, hi = S.length - 1;
    if (s <= S[0]) return P.D[0]; if (s >= S[hi]) return P.D[hi];
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; }
    return P.D[lo] + (P.D[hi] - P.D[lo]) * (s - S[lo]) / ((S[hi] - S[lo]) || 1);
  };
  // parts of [a, b] where the clear width is at least minW (ends interpolated to where it crosses minW)
  const cutBy = (P, a, b, minW, minLen) => {
    const ps = [a], ds = [widthAt(P, a)];
    for (let q = firstAbove(P.S, a + 1e-4); q < P.S.length && P.S[q] < b - 1e-4; q++) { ps.push(P.S[q]); ds.push(P.D[q]); }
    ps.push(b); ds.push(widthAt(P, b));
    const out = []; let st = ds[0] >= minW ? a : -1;
    for (let q = 1; q < ps.length; q++) {
      const ok0 = ds[q - 1] >= minW, ok1 = ds[q] >= minW; if (ok0 === ok1) continue;
      const sc = ps[q - 1] + (ps[q] - ps[q - 1]) * (minW - ds[q - 1]) / (ds[q] - ds[q - 1]);
      if (ok0) { out.push([st, sc]); st = -1; } else st = sc;
    }
    if (st >= 0) out.push([st, b]);
    return out.filter(([p, q]) => q - p >= minLen);
  };
  // footways: kept stretches (not on a carriageway, not a sidewalk running along a generated pavement)
  function footKeep(R) {
    if (R._fk) return R._fk;
    const L = R.len, fw = R.w, m = Math.max(1, Math.round(L)), blk = new Uint8Array(m + 1);
    let nb = 0, nd = 0;
    for (let q = 0; q <= m; q++) {
      const p = sample(R, L * q / m), x = p.x, z = p.z, fux = p.ux, fuz = p.uz;
      if (cwSeg(x, z, -1, 0, 0.2) >= 0) { blk[q] = 1; continue; }
      const Ls = segG.at(x, z); if (!Ls) continue;
      for (let k = 0; k < Ls.length; k++) {
        const s = Ls[k]; if (SEL[s]) continue; const i = SR[s]; if (CLS[i] > 5 || (FL[i] & 32) || W[i] < 3) continue;
        const ax = SAX[s], az = SAZ[s], dx = SBX[s] - ax, dz = SBZ[s] - az, l2 = dx * dx + dz * dz; if (l2 < 0.25) continue;
        const l = Math.sqrt(l2), t = ((x - ax) * dx + (z - az) * dz) / l2; if (t < -0.05 || t > 1.05) continue;
        if (Math.abs(fux * dx + fuz * dz) / l < 0.9) continue; // not parallel
        const off = ((x - ax) * dz - (z - az) * dx) / l;
        if (off < 0 && (FL[i] & 1) && CLS[i] <= 3 && !(FL[i] & 4) && !(FL[i] & 2)) continue; // divided: no pavement on the median side
        if (Math.abs(off) - fw / 2 < W[i] / 2 + PAVE_W + 0.6) { blk[q] = 2; break; }
      }
    }
    // a sidewalk stretch shorter than 4 m (a path just touching the pavement) stays
    for (let q = 0; q <= m;) { if (blk[q] !== 2) { q++; continue; } let e = q; while (e + 1 <= m && blk[e + 1] === 2) e++; if ((e - q + 1) * L / m < 4) for (let k = q; k <= e; k++) blk[k] = 0; q = e + 1; }
    const out = [];
    for (let q = 0; q <= m;) {
      if (blk[q]) { if (blk[q] === 1) nb++; else nd++; q++; continue; }
      let e = q; while (e + 1 <= m && !blk[e + 1]) e++;
      const a = q === 0 ? 0 : (q - 0.5) * L / m, b = e === m ? L : (e + 0.5) * L / m; if (b - a >= 1.2) out.push([a, b]);
      q = e + 1;
    }
    if (LOGIC) {
      PSTAT.footRuns++; PSTAT.footClippedM += nb * L / m; PSTAT.sidewalkDroppedM += nd * L / m;
      if (nd) { PSTAT.sidewalkRuns++; const q = blk.indexOf(2), p = sample(R, L * q / m); SIDEWALKS.push({ x: +p.x.toFixed(1), z: +p.z.toFixed(1), m: Math.round(nd * L / m), road: ORIG[R.road] }); }
    }
    return (R._fk = out);
  }
  // lane markings stop where the run's centre line lies inside a wider ground carriageway (overlapping parallel ways)
  function markKeepCuts(R) {
    if (R._mk) return R._mk;
    const out = R._mk = []; if (R.deck || !R._cwNear) return out;
    const m = Math.max(1, Math.round(R.len / 2));
    for (let q = 0; q <= m; q++) {
      const p = sample(R, R.len * q / m), s = cwSeg(p.x, p.z, R.chain, -1e9, -0.3); if (s < 0) continue;
      const i = SR[s]; if (W[i] > R.w || (W[i] === R.w && chainOf[i] < R.chain)) out.push({ s: R.len * q / m, r: 1.2 });
    }
    PSTAT.markingsCutM += out.length * R.len / m;
    return out;
  }
  // footway crossings: a zebra where a footway passes right across a ground carriageway away from junctions
  const XZ = [], xingOfChain = new Map();
  {
    const cand = new Map();
    for (let i = 0; i < NR; i++) {
      if (CLS[i] !== 7 || PH[i]) continue;
      const P = PX[i], n = P.length / 2, seen = new Set();
      for (let j = 0; j < n - 1; j++) {
        const ax = P[2 * j], az = P[2 * j + 1], bx = P[2 * j + 2], bz = P[2 * j + 3], L = Math.hypot(bx - ax, bz - az); if (L < 1e-3) continue;
        seen.clear(); const steps = Math.max(1, Math.ceil(L / 16));
        for (let q = 0; q <= steps; q++) {
          const Ls = segG.at(ax + (bx - ax) * q / steps, az + (bz - az) * q / steps); if (!Ls) continue;
          for (let k = 0; k < Ls.length; k++) {
            const s = Ls[k]; if (seen.has(s)) continue; seen.add(s);
            const r = SR[s]; if (SEL[s] || CLS[r] > 5 || (FL[r] & 32) || W[r] < 5) continue;
            const cx = SAX[s], cz = SAZ[s], dx = SBX[s] - cx, dz = SBZ[s] - cz, Lr = Math.hypot(dx, dz); if (Lr < 1e-3) continue;
            const den = (bx - ax) * dz - (bz - az) * dx; if (Math.abs(den) < 0.5 * L * Lr) continue; // parallel-ish (< 30 deg)
            const t = ((cx - ax) * dz - (cz - az) * dx) / den, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
            if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) continue;
            const x = ax + (bx - ax) * t, z = az + (bz - az) * t, hw = W[r] / 2;
            let mask = 0; for (let v = 0; v < n; v++) { const off = ((P[2 * v] - cx) * dz - (P[2 * v + 1] - cz) * dx) / Lr; if (off > hw) mask |= 1; if (off < -hw) mask |= 2; }
            const key = chainOf[r] + ':' + Math.round(x / 3) + ':' + Math.round(z / 3);
            const c = cand.get(key); if (c) c.mask |= mask; else cand.set(key, { r, x, z, ux: dx / Lr, uz: dz / Lr, mask });
          }
        }
      }
    }
    // not at junctions (major ones have their own zebras; a zebra inside a junction box reads wrong)
    const JG = new Grid(CELL);
    for (const c of clusters) {
      if (c.h > 0.3 || c.arms < 3) continue;
      let ch0 = -1, multi = false, ow = 0; for (const r of c.roads) { if (CLS[r] === 7) continue; if (W[r] / 2 > ow) ow = W[r] / 2; if (ch0 < 0) ch0 = chainOf[r]; else if (chainOf[r] !== ch0) multi = true; }
      if (!multi) continue; c._xr = c.major ? zebraD(ow) + 4.5 : ow + 1.5; JG.circle(c.id, c.x, c.z, c._xr);
    }
    // a road end with no other carriageway there (a dead end): no zebra across its last metres
    const deadEnd = (r, x, z) => { const L = nodeMap.get(vk(x, z)); if (L) for (const c of L) for (const o of c.roads) if (o !== r && CLS[o] !== 7) return false; return true; };
    const nearDeadEnd = (r, x, z) => {
      const P = PX[r], n = P.length / 2, lim = W[r] / 2 + 2; let acc = 0, at = -1, tot = 0;
      for (let j = 0; j < n - 1; j++) {
        const ax = P[2 * j], az = P[2 * j + 1], dx = P[2 * j + 2] - ax, dz = P[2 * j + 3] - az, l = Math.hypot(dx, dz);
        if (at < 0 && l > 1e-6) { const t = ((x - ax) * dx + (z - az) * dz) / (l * l); if (t > -1e-3 && t < 1 + 1e-3 && Math.abs((x - ax) * dz - (z - az) * dx) / l < 0.05) at = acc + Math.max(0, Math.min(1, t)) * l; }
        acc += l;
      }
      tot = acc; if (at < 0) return false;
      return (at < lim && deadEnd(r, P[0], P[1])) || (tot - at < lim && deadEnd(r, P[2 * n - 2], P[2 * n - 1]));
    };
    const byChain = new Map();
    for (const c of cand.values()) {
      if (c.mask !== 3 || nearDeadEnd(c.r, c.x, c.z)) continue;
      const jl = JG.at(c.x, c.z); if (jl && jl.some(id => Math.hypot(clusters[id].x - c.x, clusters[id].z - c.z) < clusters[id]._xr)) continue;
      const ch = chainOf[c.r]; let l = byChain.get(ch); if (!l) byChain.set(ch, l = []);
      if (l.some(o => Math.hypot(o.x - c.x, o.z - c.z) < 6)) continue;
      l.push(c); XZ.push({ x: c.x, z: c.z, ux: c.ux, uz: c.uz, hl: W[c.r] / 2 - 0.3, chain: ch });
    }
    for (const [ch, l] of byChain) xingOfChain.set(ch, l.map(c => [c.x, c.z]));
    PSTAT.footwayCrossings = XZ.length;
  }

  // ---------------------------------------------------------------- styles
  const WHITE = lin(0xffffff), PAINT = lin(0xf4f4f0), YELLOW = lin(0xf0b819);
  const KERB_COL = lin(0xc9c7c1), PAVE_COL = lin(0xffffff), PAVE_SIDE = lin(0x9d998f);
  const surfOf = (cls, fl) => cls === 7 ? (fl & 16 ? S_STEPS : S_FOOT) : (fl & 32) && cls >= 5 ? S_ALLEY : cls === 6 ? S_SERVICE : cls <= 3 ? S_MAJOR : S_MINOR;
  const S_MAJOR = { cell: C.major, bias: BI.major, y: Y.major, col: WHITE, uvs: 9 };
  const S_MINOR = { cell: C.minor, bias: BI.minor, y: Y.minor, col: WHITE, uvs: 9 };
  const S_SERVICE = { cell: C.worn, bias: BI.service, y: Y.service, col: WHITE, uvs: 7 };
  const S_ALLEY = { cell: C.worn, bias: BI.alley, y: Y.alley, col: lin(0xd9d4ca), uvs: 6 };
  const S_FOOT = { cell: C.paving, bias: BI.foot, y: Y.foot, col: lin(0xe8e2d8), uvs: 2.4 };
  const S_STEPS = { cell: C.paving, bias: BI.foot, y: Y.foot, col: lin(0xc8c2b8), uvs: 2.4 };

  // trims at the junction clusters along a run (ow = widest other non-footway road there, half width)
  function trimsOf(R) {
    if (R._trims) return R._trims;
    const out = R._trims = [];
    for (let k = 0; k < R.n; k++) {
      const c = clusterAt(R.x[k], R.z[k], R.h ? R.h[k] : 0); if (!c || c.arms < 3) continue;
      let ow = 0, sides = 0;
      const q = k < R.n - 1 ? k : k - 1, ux = R.ux[q], uz = R.uz[q]; // the run's direction here; +side normal (uz, -ux)
      for (const r of c.roads) {
        if (chainOf[r] === R.chain || CLS[r] === 7) continue;
        if (W[r] / 2 > ow) ow = W[r] / 2;
        const P = PX[r], np = P.length / 2; let jj = 0, bd = 1e18;
        for (let v = 0; v < np; v++) { const d = (P[2 * v] - c.x) ** 2 + (P[2 * v + 1] - c.z) ** 2; if (d < bd) { bd = d; jj = v; } }
        for (const v of [jj - 1, jj + 1]) { if (v < 0 || v >= np) continue; const side = (P[2 * v] - P[2 * jj]) * uz - (P[2 * v + 1] - P[2 * jj + 1]) * ux; sides |= side > 0 ? 1 : 2; }
      }
      out.push({ s: R.s[k], ow, major: c.major, c, sides: sides || 3 }); // (a street joining from one side cuts only that side's footpath)
    }
    return out;
  }

  // ---------------------------------------------------------------- lane markings (ground and deck)
  // arc lengths of the footway zebras on a ground run
  function xingS(R) {
    if (R._xs) return R._xs;
    const out = R._xs = [], xs = R.deck ? null : xingOfChain.get(R.chain); if (!xs) return out;
    for (const [x, z] of xs) for (let k = 0; k < R.n - 1; k++) {
      const ax = R.x[k], az = R.z[k], dx = R.x[k + 1] - ax, dz = R.z[k + 1] - az, l2 = dx * dx + dz * dz || 1;
      let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      if (Math.hypot(ax + dx * t - x, az + dz * t - z) < 0.5) { out.push(R.s[k] + t * Math.sqrt(l2)); break; }
    }
    return out;
  }
  // edge lines (solid white) on major roads; lane lines dashed white; the centre of a two-way road without a median
  // yellow on major roads (dashed up to 3 lanes, a solid double line from 4) and dashed white on tertiary roads
  function markings(R, trims, yo) {
    const { cls, w, fl } = R; if (cls > 4 || w < 5 || cls === 7) return;
    const cuts = trims.map(t => ({ s: t.s, r: t.ow <= 0 ? 0 : t.major && !R.deck ? zebraD(t.ow) + 2.2 : t.ow + 0.5 }));
    for (const s of xingS(R)) cuts.push({ s, r: 2.1 }); // no lane lines through footway zebras
    for (const c of markKeepCuts(R)) cuts.push(c);
    const K = keep(R.len, cuts, 1.5);
    const nL = R.lanes > 0 ? R.lanes : Math.max(1, Math.round(w / 3.3)), oneway = fl & 1, cmed = !oneway && w >= 12 && !R.deck;
    const lines = []; let centre = 0; // 0 none, 1 dashed white, 2 dashed yellow, 3 double yellow
    if (oneway) for (let k = 1; k < nL; k++) lines.push(-w / 2 + k * w / nL);
    else {
      if (!cmed && nL >= 2) centre = cls <= 3 ? (nL >= 4 ? 3 : 2) : 1;
      const half = Math.max(1, Math.floor(nL / 2)), o0 = cmed ? MED_W / 2 : 0;
      for (let k = 1; k < half; k++) { const o = o0 + k * (w / 2 - o0) / half; lines.push(o, -o); }
    }
    for (const [a, b] of K) {
      const n = stations(R, a, b);
      if (cls <= 3) for (const o of [w / 2 - 0.35, -w / 2 + 0.35]) strip(n, 0, o - 0.1, o + 0.1, yo, yo, 0, 0, UP, C.plain, BI.paint, PAINT, 0, 4);
      for (const o of lines) strip(n, 0, o - 0.075, o + 0.075, yo, yo, 0, 0, UP, C.dash, BI.paint, PAINT, 1, 9);
      if (centre === 1 || centre === 2) strip(n, 0, -0.075, 0.075, yo, yo, 0, 0, UP, C.dash, BI.paint, centre === 2 ? YELLOW : PAINT, 1, 9);
      else if (centre === 3) for (const o of [-0.16, 0.16]) strip(n, 0, o - 0.07, o + 0.07, yo, yo, 0, 0, UP, C.plain, BI.paint, YELLOW, 0, 4);
    }
  }

  // ---------------------------------------------------------------- ground runs
  // ---------------------------------------------------------------- Dhanmondi Lake: a wooden boardwalk and its fence
  // (owner, 2026-12-26) The lakeside walkways are timber boardwalks like park boardwalks everywhere: boards across the
  // walk on joists, a little off the ground, with a timber railing (posts about every 1.5 m, two rails, ~1 m) on the
  // water side. A footway counts as lakeside when at least half of it runs within a few metres of the lake's water.
  const LAKE = (() => {
    const LX0 = -1380, LX1 = -890, LZ0 = -260, LZ1 = 660, box = (x, z) => x > LX0 && x < LX1 && z > LZ0 && z < LZ1;
    const polys = (M.water || []).filter(f => { if (f.length <= 40) return false; for (let i = 0; i < f.length; i += 2) if (box(f[i], f[i + 1])) return true; return false; })
      .map(f => { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (let i = 0; i < f.length; i += 2) { a = Math.min(a, f[i]); b = Math.max(b, f[i]); c = Math.min(c, f[i + 1]); d = Math.max(d, f[i + 1]); } return { f, a, b, c, d }; });
    const inW = (x, z) => { for (const p of polys) { if (x < p.a || x > p.b || z < p.c || z > p.d) continue; const f = p.f; let ins = false; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) { const xi = f[i], zi = f[i + 1], xj = f[j], zj = f[j + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins; } if (ins) return true; } return false; };
    return { box, inW, any: polys.length > 0 };
  })();
  function lakeSide(R) {
    if (R._lake !== undefined) return R._lake;
    R._lake = 0; if (!LAKE.any || R.deck || (R.fl & 16)) return 0;
    let near = 0, tot = 0, side = 0;
    for (let s = 0.5; s < R.len; s += 3) {
      const p = sample(R, s); if (!LAKE.box(p.x, p.z)) continue; tot++;
      for (const o of [R.w / 2 + 0.8, R.w / 2 + 2.5, R.w / 2 + 5]) {
        const l = LAKE.inW(p.x + p.uz * o, p.z - p.ux * o), r = LAKE.inW(p.x - p.uz * o, p.z + p.ux * o);
        if (l !== r) { near++; side += l ? 1 : -1; break; }
      }
    }
    if (tot >= 2 && near >= tot * 0.5) R._lake = side >= 0 ? 1 : -1; // + : the water is on the left (offset +)
    return R._lake;
  }
  const BW_Y = PAVE_H + 0.02, WOOD = lin(0x8a6040), WOOD_D = lin(0x5a3c26);
  function boardwalk(R) {
    const w = R.w, hw = w / 2 + 0.15, sg = R._lake, K = footKeep(R);
    for (const [a, b] of K) {
      const n = stations(R, a, b); if (n < 2) continue;
      strip(n, 2, -hw, hw, BW_Y, BW_Y, 0, 0, UP, C.planks, BI.solid, WHITE, 1, 1.2);                 // the boards
      strip(n, 2, hw, hw, 0, BW_Y, 0, 0, LEFT, C.wood, BI.solid, WOOD_D, 1, 2);                      // edge beams
      strip(n, 2, -hw, -hw, 0, BW_Y, 0, 0, RIGHT, C.wood, BI.solid, WOOD_D, 1, 2);
      const ro = sg * (hw - 0.06); // the railing, water side: two rails on posts
      for (const [y0, y1] of [[0.62, 0.7], [1.08, 1.18]]) { strip(n, 2, ro, ro, BW_Y + y0, BW_Y + y1, 0, 0, LEFT, C.wood, BI.solid, WOOD, 1, 2); strip(n, 2, ro, ro, BW_Y + y0, BW_Y + y1, 0, 0, RIGHT, C.wood, BI.solid, WOOD, 1, 2); }
      if (LOGIC) for (let i = 0; i < n - 1; i++) { // walk on the boards (pavement height), and the railing stops people
        const id = PAVB.push(SX[i], SZ[i], SX[i + 1], SZ[i + 1], -hw, hw, -hw, hw); paveG.seg(id, SX[i], SZ[i], SX[i + 1], SZ[i + 1], hw + 1);
        wallChain = R.chain; addWall(SX[i] + MX[i] * ro, SZ[i] + MZ[i] * ro, SX[i + 1] + MX[i + 1] * ro, SZ[i + 1] + MZ[i + 1] * ro, 0, 0, -MX[i] * sg, -MZ[i] * sg, 0, BW_Y + 1.18, 0.08);
      }
      if (GEO) for (let s = a + 0.4; s < b - 0.2; s += 1.5) { // posts
        const p = sample(R, s), x = p.x + p.uz * ro, z = p.z - p.ux * ro;
        box(2, x, z, p.ux, p.uz, 0.05, 0.05, 0, BW_Y + 1.24, WOOD_D, C.wood, 1.5);
      }
    }
    PSTAT.boardwalkM = (PSTAT.boardwalkM || 0) + K.reduce((t, [a, b]) => t + b - a, 0);
  }
  function groundRun(R) {
    runRnd(R);
    const { cls, w, fl } = R, sf = surfOf(cls, fl), foot = cls === 7;
    let n;
    if (foot && lakeSide(R)) return boardwalk(R);
    if (foot) { // footways: only the stretches off the carriageways that are not sidewalks along a generated pavement
      const K = footKeep(R), inK = s => K.some(([a, b]) => s > a + 0.5 && s < b - 0.5);
      for (const [a, b] of K) { n = stations(R, a, b); strip(n, 0, -w / 2, w / 2, sf.y, sf.y, 0, 0, UP, sf.cell, sf.bias, sf.col, 0, sf.uvs); }
      for (let k = 1; k < R.n - 1; k++) if (R.ux[k - 1] * R.ux[k] + R.uz[k - 1] * R.uz[k] < 0.5 && inK(R.s[k])) disc(0, R.x[k], R.z[k], sf.y, w / 2, sf.cell, sf.bias, sf.col, sf.uvs);
      if (R.closed && inK(0.6)) disc(0, R.x[0], R.z[0], sf.y, w / 2, sf.cell, sf.bias, sf.col, sf.uvs);
      return;
    }
    n = stations(R, 0, R.len);
    strip(n, 0, -w / 2, w / 2, sf.y, sf.y, 0, 0, UP, sf.cell, sf.bias, sf.col, 0, sf.uvs);
    for (let k = 1; k < R.n - 1; k++) if (R.ux[k - 1] * R.ux[k] + R.uz[k - 1] * R.uz[k] < 0.5) disc(0, R.x[k], R.z[k], sf.y, w / 2, sf.cell, sf.bias, sf.col, sf.uvs);
    if (R.closed) disc(0, R.x[0], R.z[0], sf.y, w / 2, sf.cell, sf.bias, sf.col, sf.uvs);
    const trims = trimsOf(R);
    const oneway = fl & 1, divided = oneway && cls <= 3 && !(fl & 4) && !(fl & 2);
    // raised pavements with kerbs, narrowed or stopped where another carriageway is in the way. Main and residential
    // streets (cls <= 5, not alleys; the owner's choice 2026-12-26: footpaths along every street):
    // residential lanes have none, their buildings front the lane (the owner's layout; tools/trim_buildings.mjs keeps
    // buildings off these pavements)
    if (cls <= 5 && !(fl & 32) && w >= 3) {
      // (open at junctions, kerb-free where a footway zebra meets the pavement, none round a hairpin)
      const tcuts = trims.map(t => ({ s: t.s, r: t.ow > 0 ? t.ow + PAVE_W + FIL_R : 0, sides: t.sides })); // (room for the corner curve: fillets)
      const both = xingS(R).map(s => ({ s, r: 1.5 }));
      for (let k = 1; k < R.n - 1; k++) if (R.ux[k - 1] * R.ux[k] + R.uz[k - 1] * R.uz[k] < -0.7) both.push({ s: R.s[k], r: w / 2 + PAVE_W + 0.5 }); // a way doubling back: its band would fold
      const cutsFor = m => both.concat(tcuts.filter(c => c.sides & m)); // a side's footpath stops only where a street meets it
      const K = keep(R.len, both.concat(tcuts.filter(c => c.sides === 3)), 2), KS = [keep(R.len, cutsFor(1), 2), keep(R.len, cutsFor(2), 2)];
      const kc = C.concrete, kcol = KERB_COL, pcol = PAVE_COL, KR = 0.05; // plain concrete kerb stones, their top edge rounded (KR)
      const sides = divided ? [1] : [1, -1], pfs = paveProfiles(R, K, sides);
      for (let d = 0; d < sides.length; d++) {
        const sg = sides[d], pf = pfs[d], oi = sg * w / 2, ok = sg * (w / 2 + KERB_W);
        if (LOGIC) PSTAT.paveSides++;
        // the stretches with pavement on this side (cached: lazy tiles cut the same way the startup pass did)
        const PC = R._pc || (R._pc = []);
        if (!PC[d]) {
          PC[d] = [];
          for (const [a0, b0] of KS[sg > 0 ? 0 : 1]) {
            const parts = pf ? cutBy(pf, a0, b0, PV_MIN, 2) : [[a0, b0]]; PC[d].push(...parts);
            if (pf) { let kept = 0; for (const [a, b] of parts) kept += b - a; PSTAT.paveCutM += b0 - a0 - kept; }
          }
        }
        for (const [a, b] of PC[d]) {
          let oo = sg * (w / 2 + PAVE_W);
          if (pf) { n = stationsX(R, a, b, pf.S); for (let i = 0; i < n; i++) OA[i] = sg * (w / 2 + widthAt(pf, SS[i])); oo = OA; } else n = stations(R, a, b);
          const oi2 = oi + sg * KR, face = sg > 0 ? RIGHT : LEFT;
          strip(n, 2, oi2, ok, PAVE_TOP, PAVE_TOP, 0, 0, UP, kc, BI.solid, kcol, 1, 2); // the kerb stones' top
          strip(n, 2, oi, oi2, PAVE_TOP - KR, PAVE_TOP, 0, 0, face, kc, BI.solid, kcol, 1, 2); // the rounded edge
          strip(n, 2, ok, oo, PAVE_TOP, PAVE_TOP, 0, 0, UP, C.paving, BI.solid, pcol, 0, 2.4); // the brick paving
          strip(n, 2, oi, oi, 0, PAVE_TOP - KR, 0, 0, face, kc, BI.solid, kcol, 1, 2);
          strip(n, 2, oo, oo, 0, PAVE_TOP, 0, 0, sg > 0 ? LEFT : RIGHT, C.concrete, BI.solid, PAVE_SIDE, 1, 2);
          const oa = pf ? sg * (w / 2 + widthAt(pf, a)) : oo, ob = pf ? sg * (w / 2 + widthAt(pf, b)) : oo;
          cap(2, R, a, oi, oa, 0, PAVE_TOP, -1, kcol, kc, false); cap(2, R, b, oi, ob, 0, PAVE_TOP, 1, kcol, kc, false);
          if (LOGIC) for (let i = 0; i < n - 1; i++) {
            // band offsets at both ends (a narrowing pavement is a trapezoid; the collider records get the narrower end)
            const pa = pf ? Math.abs(OA[i]) - w / 2 : PAVE_W, pb = pf ? Math.abs(OA[i + 1]) - w / 2 : PAVE_W;
            if (pf && Math.min(pa, pb) < PAVE_W - 0.15) PSTAT.paveNarrowedM += Math.hypot(SX[i + 1] - SX[i], SZ[i + 1] - SZ[i]);
            const id = sg > 0 ? PAVB.push(SX[i], SZ[i], SX[i + 1], SZ[i + 1], w / 2, w / 2 + pa, w / 2, w / 2 + pb) : PAVB.push(SX[i], SZ[i], SX[i + 1], SZ[i + 1], -(w / 2 + pa), -w / 2, -(w / 2 + pb), -w / 2);
            paveG.seg(id, SX[i], SZ[i], SX[i + 1], SZ[i + 1], w / 2 + PAVE_W + 1);
          }
        }
      }
    }
    // lane markings (after the pavements: their clean-up knows whether anything else is near this run)
    if (GEO) markings(R, trims, Y.paint);
    else if (cls <= 4 && w >= 5) markKeepCuts(R); // (computed in the startup pass, so lazy tiles stay cheap)
    // medians: right edge of one-way carriageways, centre of wide two-way roads
    const cmed = !oneway && w >= 12 && cls <= 5;
    if (divided || cmed) {
      const oc = divided ? -(w / 2 + MED_W / 2) : 0, h2 = MED_W / 2, rail = cls <= 2;
      const mcuts = trims.map(t => ({ s: t.s, r: t.ow <= 0 ? 0 : t.major ? zebraD(t.ow) + 3 : t.ow + 2 }));
      // and round a sharp bend (over 60 degrees): the mitred offset there swings the median right across the road
      for (let k = 1; k < R.n - 1; k++) if (R.ux[k - 1] * R.ux[k] + R.uz[k - 1] * R.uz[k] < 0.5) mcuts.push({ s: R.s[k], r: w / 2 + MED_W + 2 });
      const K0 = keep(R.len, mcuts, 3);
      // a side median stops where another road's carriageway takes its place
      let K = R._mc;
      if (!K) {
        const pf = divided ? paveProfiles(R, K0, [-1], true)[0] : null; K = R._mc = [];
        for (const [a0, b0] of K0) for (const iv of pf ? cutBy(pf, a0, b0, MED_W + 0.1, 3) : [[a0, b0]]) { K.push(iv); if (pf) PSTAT.medianCutM -= iv[1] - iv[0]; }
        if (pf) for (const [a0, b0] of K0) PSTAT.medianCutM += b0 - a0;
        // ... and wherever the median line runs inside another carriageway (overlapping parallel ways: paveProfiles' par
        // mode ignores those, so without this the median stood in the middle of the other road's lanes)
        const cuts = [];
        for (const [a0, b0] of K) for (let s0 = a0; s0 <= b0; s0 += 0.75) { const p = sample(R, s0); if (cwSeg(p.x + p.uz * oc, p.z - p.ux * oc, R.chain, divided ? -0.3 : -1e9, -0.3) >= 0) cuts.push({ s: s0, r: 1.0 }); } // (a side median inside even its own road: a way narrower than its run)
        if (cuts.length) { const K2 = []; for (const [a0, b0] of K) for (const [a1, b1] of keep(R.len, cuts, 3)) { const a = Math.max(a0, a1), b = Math.min(b0, b1); if (b - a >= 3) K2.push([a, b]); } K = R._mc = K2; PSTAT.medianInsideCut = (PSTAT.medianInsideCut || 0) + cuts.length * 0.75; }
      }
      for (const [a, b] of K) {
        n = stations(R, a, b);
        strip(n, 2, oc - h2, oc + h2, MED_TOP, MED_TOP, 0, 0, UP, C.concrete, BI.solid, PAVE_SIDE, 1, 4); // plain grey concrete on top: striped tops read as a zebra
        strip(n, 2, oc + h2, oc + h2, 0, MED_TOP, 0, 0, LEFT, C.kerb, BI.solid, WHITE, 1, 2);
        strip(n, 2, oc - h2, oc - h2, 0, MED_TOP, 0, 0, RIGHT, C.kerb, BI.solid, WHITE, 1, 2);
        cap(2, R, a, oc - h2, oc + h2, 0, MED_TOP, -1, WHITE, C.kerb, false); cap(2, R, b, oc - h2, oc + h2, 0, MED_TOP, 1, WHITE, C.kerb, false);
        if (rail) { strip(n, 2, oc, oc, MED_TOP, MED_TOP + RAIL_H, 0, 0, LEFT, C.railing, BI.solid, WHITE, 1, 2.5); strip(n, 2, oc, oc, MED_TOP, MED_TOP + RAIL_H, 0, 0, RIGHT, C.railing, BI.solid, WHITE, 1, 2.5); }
        for (let i = 0; i < n - 1; i++) addMedianSeg(SX[i] + MX[i] * oc, SZ[i] + MZ[i] * oc, SX[i + 1] + MX[i + 1] * oc, SZ[i + 1] + MZ[i + 1] * oc, h2);
      }
    }
    // speed breakers on residential, service and alley roads, clear of junctions
    if ((cls === 5 || cls === 6 || (fl & 32)) && R.len >= 50 && w >= 3) {
      const near = R._near || (R._near = []); if (!near.length) for (let k = 0; k < R.n; k++) if (clusterAt(R.x[k], R.z[k], 0)) near.push(R.s[k]);
      const cnt = Math.min(3, Math.max(1, Math.floor(R.len / 70)));
      for (let q = 0; q < cnt; q++) {
        const s = R.len * (q + 0.5) / cnt + (rnd() - 0.5) * 10;
        if (s < 12 || s > R.len - 12 || near.some(v => Math.abs(v - s) < 12)) continue;
        bump(R, s, sf.y);
      }
    }
    // patches and potholes
    const dens = cls === 6 || (fl & 32) ? 22 : cls === 5 ? 90 : cls === 4 ? 200 : 0;
    if (dens && w >= 3 && GEO) { // (decals come after the speed breakers, so skipping them keeps the random sequence)
      const cnt = Math.floor(R.len / dens), near = trims.map(t => t.s);
      for (let q = 0; q < cnt; q++) {
        const s = 3 + rnd() * (R.len - 6); if (near.some(v => Math.abs(v - s) < 8)) continue;
        const p = sample(R, s), lx = p.uz, lz = -p.ux;
        if (rnd() < 0.6) {
          const al = 0.6 + rnd() * 1.2, ac = 0.4 + rnd() * Math.min(1.1, w / 4), lat = (rnd() - 0.5) * Math.max(0, w - 2 * ac - 0.4), y = Y.decal;
          const pts = []; for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pts.push(p.x + p.ux * al * sa + lx * (lat + ac * sb), y, p.z + p.uz * al * sa + lz * (lat + ac * sb));
          poly(0, pts, 0, 1, 0, lin(rnd() < 0.5 ? 0xffffff : 0xcfcfcf), C.patch, BI.decal, 0, 3);
        } else {
          const r0 = 0.25 + rnd() * 0.35, lat = (rnd() - 0.5) * Math.max(0, w - 2 * r0 - 0.4), cx = p.x + lx * lat, cz = p.z + lz * lat, pts = [];
          for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2, rr = r0 * (0.75 + rnd() * 0.45); pts.push(cx + Math.cos(a) * rr, Y.decal + 0.002, cz + Math.sin(a) * rr); }
          poly(0, pts, 0, 1, 0, lin(0x6a625a), C.patch, BI.decal, 0, 1.5);
        }
      }
    }
  }
  function bump(R, s, y0) {
    const p = sample(R, s), px = p.x, pz = p.z, ux = p.ux, uz = p.uz, lx = uz, lz = -ux, hw = R.w / 2;
    if (LOGIC) { const id = BUMPB.push(px, pz, ux, uz, hw); bumpG.seg(id, px - ux * BUMP_L, pz - uz * BUMP_L, px + ux * BUMP_L, pz + uz * BUMP_L, hw + 1); }
    const t = GEO ? tileOf(px, pz) : null; if (!t) return; const gb = t.g[0];
    const prof = [-1, -0.5, 0, 0.5, 1], idx = [], col = WHITE;
    for (const q of prof) {
      const d = q * BUMP_L, y = y0 + BUMP_H * (0.5 + 0.5 * Math.cos(Math.PI * q)) + 0.004;
      for (const sb of [-1, 1]) idx.push(gb.v(px + ux * d + lx * hw * sb, y, pz + uz * d + lz * hw * sb, 0, 1, 0, col, hw * sb, d / 2, C.bump, BI.paint));
    }
    // u x l points up, so (a, d, b) and (a, c, d) face up
    for (let k = 0; k < prof.length - 1; k++) { const a = idx[2 * k], b = idx[2 * k + 1], c = idx[2 * k + 2], d = idx[2 * k + 3]; gb.t(a, d, b); gb.t(a, c, d); }
  }

  // ---------------------------------------------------------------- zebra crossings and stop lines at major junctions
  // a 3 m zebra across a carriageway at (x, z), road direction (ux, uz), half width L (stripes 0.5 m, along the road)
  function zebra(x, z, ux, uz, L) {
    const lx = uz, lz = -ux, y = Y.paint + 0.003, pts = [];
    for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pts.push(x + ux * 1.5 * sa + lx * L * sb, y, z + uz * 1.5 * sa + lz * L * sb);
    poly(0, pts, 0, 1, 0, PAINT, C.zebra, BI.paint, 0, 1, [-L, 0, -L, 0, L, 1, L, 1]);
  }
  const footZebras = list => { for (const k of list) { const c = XZ[k]; zebra(c.x, c.z, c.ux, c.uz, c.hl); } };
  function crossings(list) {
    const walk = (i, j, dir, dist) => { // point at distance along road i from vertex j, direction away from the junction
      const P = PX[i], n = P.length / 2; let acc = 0;
      for (let k = j; k + dir >= 0 && k + dir < n; k += dir) {
        const ax = P[2 * k], az = P[2 * k + 1], bx = P[2 * (k + dir)], bz = P[2 * (k + dir) + 1], L = Math.hypot(bx - ax, bz - az);
        if (acc + L >= dist && L > 1e-6) { const t = (dist - acc) / L; return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, ux: (bx - ax) / L, uz: (bz - az) / L }; }
        acc += L;
      }
      return null;
    };
    const nextJunction = (i, j, dir) => {
      const P = PX[i], n = P.length / 2; let acc = 0;
      for (let k = j; k + dir >= 0 && k + dir < n; k += dir) {
        acc += Math.hypot(P[2 * (k + dir)] - P[2 * k], P[2 * (k + dir) + 1] - P[2 * k + 1]);
        const c = clusterAt(P[2 * (k + dir)], P[2 * (k + dir) + 1], 0); if (c && c.arms >= 3) return acc;
      }
      return acc + 30;
    };
    for (const c of list) {
      if (!c.major || c.h > 0.3) continue;
      for (const e of c.ents) {
        const i = e.i; if (CLS[i] > 5 || (FL[i] & 4) || PH[i] || W[i] < 3) continue;
        let ow = 0; for (const r of c.roads) if (r !== i && chainOf[r] !== chainOf[i] && CLS[r] !== 7 && W[r] / 2 > ow) ow = W[r] / 2;
        if (ow <= 0) continue;
        const d0 = zebraD(ow), w = W[i];
        for (const dir of [-1, 1]) {
          if (nextJunction(i, e.j, dir) < 2 * d0 + 4) continue;
          const p = walk(i, e.j, dir, d0); if (!p) continue;
          zebra(p.x, p.z, p.ux, p.uz, w / 2 - 0.3);
          const oneway = FL[i] & 1; if (oneway && dir === 1) continue; // traffic leaves the junction here
          const q = walk(i, e.j, dir, d0 + 2.6); if (!q) continue;
          const a0 = -w / 2 + 0.2, a1 = oneway ? w / 2 - 0.2 : -0.1, sp = [], y = Y.paint + 0.003;
          for (const [sa, sb] of [[-1, a0], [1, a0], [1, a1], [-1, a1]]) sp.push(q.x + q.ux * 0.25 * sa + q.uz * sb, y, q.z + q.uz * 0.25 * sa - q.ux * sb);
          poly(0, sp, 0, 1, 0, PAINT, C.plain, BI.paint, 0, 4);
        }
      }
    }
  }

  // ---------------------------------------------------------------- elevated vehicle decks
  const CONC = WHITE, STEEL = WHITE;
  function deckRun(R) {
    runRnd(R);
    if (R.cls === 7) return footbridge(R);
    const hw = R.w / 2 + 0.6, hi = hw - PARA_T, n0 = stations(R, 0, R.len);
    strip(n0, 0, -hw, hw, DECK_Y, DECK_Y, 0, 0, UP, C.major, BI.major, WHITE, 0, 9);
    strip(n0, 1, -hw, hw, DECK_Y - DECK_T, DECK_Y - DECK_T, 2, 2, DOWN, C.under, BI.solid, CONC, 0, 6);
    // precast I-girders under the slab (Dhaka Elevated Expressway, flyovers): webs and bottom flanges, about every 2 m
    if (GEO) {
      const ng = Math.max(2, Math.round(hw * 2 / 2.1)), yT = DECK_Y - DECK_T, yB = yT - 0.95;
      for (let g = 0; g < ng; g++) {
        const o = -hw + 0.7 + (hw * 2 - 1.4) * g / (ng - 1);
        strip(n0, 1, o - 0.12, o - 0.12, yB + 0.18, yT, 2, 2, RIGHT, C.under, BI.solid, CONC, 1, 3);
        strip(n0, 1, o + 0.12, o + 0.12, yB + 0.18, yT, 2, 2, LEFT, C.under, BI.solid, CONC, 1, 3);
        strip(n0, 1, o - 0.32, o - 0.32, yB, yB + 0.18, 2, 2, RIGHT, C.under, BI.solid, CONC, 1, 3);
        strip(n0, 1, o + 0.32, o + 0.32, yB, yB + 0.18, 2, 2, LEFT, C.under, BI.solid, CONC, 1, 3);
        strip(n0, 1, o - 0.32, o + 0.32, yB, yB, 2, 2, DOWN, C.under, BI.solid, CONC, 0, 3);
      }
    }
    const trims = trimsOf(R); wallChain = R.chain;
    for (const sg of [1, -1]) {
      // parapet only where the deck really ends: cut at deck junctions and wherever another deck at this height
      // continues past the edge (overlaps, merges, slip roads splitting off, crossings without a shared vertex)
      const par = R._par || (R._par = []);
      if (!par[sg > 0 ? 0 : 1]) {
        const cuts = trims.map(t => ({ s: t.s, r: t.ow > 0 ? t.ow + 1 : 0 }));
        for (let s = 0; s <= R.len; s += 1) {
          const p = sample(R, s), o = sg * (hw + 0.3);
          if (deckCover(p.x + p.uz * o, p.z - p.ux * o, p.h, 1.0, R.chain)) cuts.push({ s, r: 1.2 });
          // (ramps keep their edge walls all the way down, also where they lie beside a ground road: without them a ramp read
          // as a dark hump rising out of the road, owner 2026-12-26)
        }
        par[sg > 0 ? 0 : 1] = keep(R.len, cuts, 1);
      }
      const K = par[sg > 0 ? 0 : 1];
      let last = 0; const gaps = [];
      for (const [a, b] of K) { if (a > last) gaps.push([last, a]); last = b; }
      if (last < R.len) gaps.push([last, R.len]);
      const side = sg > 0 ? LEFT : RIGHT, inner = sg > 0 ? RIGHT : LEFT, o = sg * hw, oi = sg * hi;
      for (const [a, b] of K) {
        const n = stations(R, a, b);
        strip(n, 1, o, o, DECK_Y - DECK_T, DECK_Y + PARA_H, 1, 0, side, C.concrete, BI.solid, CONC, 2, 3);
        strip(n, 1, oi, oi, DECK_Y, DECK_Y + PARA_H, 0, 0, inner, C.concrete, BI.solid, CONC, 2, 3);
        strip(n, 1, Math.min(o, oi), Math.max(o, oi), DECK_Y + PARA_H, DECK_Y + PARA_H, 0, 0, UP, C.concrete, BI.solid, CONC, 0, 3);
        if (a > 0.01) cap(1, R, a, oi, o, DECK_Y, DECK_Y + PARA_H, -1, CONC, C.concrete, true);
        if (b < R.len - 0.01) cap(1, R, b, oi, o, DECK_Y, DECK_Y + PARA_H, 1, CONC, C.concrete, true);
        for (let i = 0; i < n - 1; i++) addWall(SX[i] + MX[i] * oi, SZ[i] + MZ[i] * oi, SX[i + 1] + MX[i + 1] * oi, SZ[i + 1] + MZ[i + 1] * oi, SH[i], SH[i + 1], -NX[i] * sg, -NZ[i] * sg, -(DECK_T - DECK_Y), DECK_Y + PARA_H, PARA_T);
      }
      for (const [a, b] of gaps) strip(stations(R, a, b), 1, o, o, DECK_Y - DECK_T, DECK_Y, 1, 0, side, C.concrete, BI.solid, CONC, 2, 3);
    }
    // closed ends where the deck stops in the air
    for (const [s, dir, k] of [[0, -1, 0], [R.len, 1, R.n - 1]]) {
      const h = R.h[k]; if (h < 0.5) continue;
      const c = clusterAt(R.x[k], R.z[k], h); if (c) continue;
      const p = sample(R, s), lx = p.uz, lz = -p.ux, yb = h < RAMP_SOLID ? 0 : h + DECK_Y - DECK_T;
      poly(1, [p.x - lx * hw, yb, p.z - lz * hw, p.x + lx * hw, yb, p.z + lz * hw, p.x + lx * hw, h + DECK_Y + PARA_H, p.z + lz * hw, p.x - lx * hw, h + DECK_Y + PARA_H, p.z - lz * hw], p.ux * dir, 0, p.uz * dir, CONC, C.concrete, 0, 2, 3);
    }
    if (GEO) markings(R, trims, DECK_Y + 0.03);
    if (GEO && R.cls === 0) for (let s = 8, k = 0; s < R.len - 4; s += 30, k++) { // lamp posts on the parapet, alternate sides
      if (R._clip && (s < R._clip[0] || s > R._clip[1])) continue;
      const p = sample(R, s); if (p.h < 3) continue; const sg = k % 2 ? 1 : -1, lx = p.uz * sg, lz = -p.ux * sg, o = hw - PARA_T / 2;
      const bx = p.x + lx * o, bz = p.z + lz * o, y0 = p.h + DECK_Y + PARA_H, y1 = y0 + 4.2;
      box(1, bx, bz, p.ux, p.uz, 0.07, 0.07, y0, y1, STEEL, C.steel, 2);
      box(1, bx - lx * 0.7, bz - lz * 0.7, lx, lz, 0.75, 0.05, y1 - 0.08, y1, STEEL, C.steel, 2);
      box(1, bx - lx * 1.35, bz - lz * 1.35, lx, lz, 0.22, 0.1, y1 - 0.16, y1 - 0.02, WHITE, C.plain, 2);
    }
    // pillars every ~30 m; the expressway pairs its two carriageways on one T-headed column in between
    const cls0 = R.cls === 0;
    for (let s = 15; s < R.len - 4; s += 30) {
      if (R._clip && (s < R._clip[0] || s > R._clip[1])) continue; // building one tile: pillars far from it cannot land in it
      let p = sample(R, s); if (p.h < 4.5) continue;
      let px = p.x, pz = p.z, ex = p.uz, ez = -p.ux, span = hw, h = p.h, paired = false;
      if (cls0) {
        let best = null, bd = 16; const L = new Set();
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = deckG.at(px + a * CELL, pz + b * CELL); if (l) for (const v of l) L.add(v); }
        for (const sg of L) {
          const r = SR[sg]; if (CLS[r] !== 0 || chainOf[r] === R.chain) continue;
          const dx = SBX[sg] - SAX[sg], dz = SBZ[sg] - SAZ[sg], l2 = dx * dx + dz * dz || 1; let t = ((px - SAX[sg]) * dx + (pz - SAZ[sg]) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const qx = SAX[sg] + dx * t, qz = SAZ[sg] + dz * t, d = Math.hypot(qx - px, qz - pz), qh = SHA[sg] + (SHB[sg] - SHA[sg]) * t;
          if (d > 3 && d < bd && Math.abs(qh - h) < 2.5) { bd = d; best = { qx, qz, qh, ch: chainOf[r], hw2: deckHW(r) }; }
        }
        if (best) {
          if (best.ch < R.chain) continue; // the other carriageway places this pillar
          paired = true; ex = (best.qx - px) / bd; ez = (best.qz - pz) / bd; px = (px + best.qx) / 2; pz = (pz + best.qz) / 2; span = bd / 2 + Math.max(hw, best.hw2) - 0.3; h = Math.min(h, best.qh);
        }
      }
      // shift along the deck until the column foot is clear of the carriageways below
      const ux = -ez, uz = ex, twin = !cls0, off = twin ? span - 1.0 : 0, rad = twin ? 0.6 : 1.0;
      let ok = false, sx = 0;
      if (twin ? clearOfRoads(px + ex * off, pz + ez * off, rad, -Infinity) && clearOfRoads(px - ex * off, pz - ez * off, rad, -Infinity) && !(clearOfRoads(px + ex * off, pz + ez * off, rad, h) && clearOfRoads(px - ex * off, pz - ez * off, rad, h)) : clearOfRoads(px, pz, rad, -Infinity) && !clearOfRoads(px, pz, rad, h)) { if (LOGIC) pillarMoved++; }
      for (const d of [0, 4, -4, 8, -8, 12, -12]) {
        const cx = px + ux * d, cz = pz + uz * d;
        if (twin ? clearOfRoads(cx + ex * off, cz + ez * off, rad, h) && clearOfRoads(cx - ex * off, cz - ez * off, rad, h) : clearOfRoads(cx, cz, rad, h)) { ok = true; sx = d; break; }
      }
      if (!ok) continue;
      px += ux * sx; pz += uz * sx;
      if (sx) h = Math.min(h, sample(R, s + sx).h); // on a ramp the shifted column must stop under the deck there
      const under = h + DECK_Y - DECK_T;
      if (!twin) {
        // the Dhaka Elevated Expressway's single-column pier: a square column under a wide rectangular crossbeam whose lower
        // edges are chamfered (it carries the precast girders of both carriageways)
        const beamD = 1.5, colTop = under - beamD;
        box(1, px, pz, ux, uz, 0.8, 0.7, 0, colTop + 0.3, CONC, C.concrete, 3, true);
        box(1, px, pz, ux, uz, 0.85, span, colTop + 0.55, under, CONC, C.concrete, 3, false);
        const pts = [];
        for (const [y, b, a] of [[colTop, span - 0.9, 0.85], [colTop + 0.55, span, 0.85]]) for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pts.push(px + ux * a * sa + ex * b * sb, y, pz + uz * a * sa + ez * b * sb);
        hexa(1, pts, CONC, C.concrete, 3, false);
        for (const sg of [1, -1]) { // posters pasted on the column, facing the carriageways
          const fx = px + ex * 0.92 * sg, fz = pz + ez * 0.92 * sg, cell = rnd() < 0.5 ? C.posterA : C.posterB, y0 = 1.6, y1 = 3.2, a = 0.55;
          poly(2, [fx - ux * a, y0, fz - uz * a, fx + ux * a, y0, fz + uz * a, fx + ux * a, y1, fz + uz * a, fx - ux * a, y1, fz - uz * a], ex * sg, 0, ez * sg, WHITE, cell, 0, 0, 1,
            sg > 0 ? [0.98, 0.98, 0.02, 0.98, 0.02, 0.02, 0.98, 0.02] : [0.02, 0.98, 0.98, 0.98, 0.98, 0.02, 0.02, 0.02]);
        }
        addPillar(px, pz, 1.0, under);
      } else {
        for (const sg of [1, -1]) { const cx = px + ex * off * sg, cz = pz + ez * off * sg; box(1, cx, cz, ux, uz, 0.45, 0.45, 0, under - 0.9, CONC, C.concrete); addPillar(cx, cz, 0.6, under); }
        box(1, px, pz, ux, uz, 0.7, span - 0.2, under - 0.9, under, CONC, C.concrete, 3, false);
      }
    }
  }

  // ---------------------------------------------------------------- footbridges: steel truss deck, stairs, banners, thin columns
  function footbridge(R) {
    const hw = FB_W / 2, deckCol = lin(0xb8b4aa);
    // group segments into flat stretches and stairs
    const groups = []; let a = 0;
    const isSt = k => Math.abs(R.h[k + 1] - R.h[k]) / Math.max(0.01, R.s[k + 1] - R.s[k]) > 0.3;
    for (let k = 1; k <= R.n - 1; k++) if (k === R.n - 1 || isSt(k) !== isSt(a)) { groups.push([a, k, isSt(a)]); a = k; }
    for (const [k0, k1, st] of groups) {
      const s0 = R.s[k0], s1 = R.s[k1];
      if (!st) {
        const n = stations(R, s0, s1);
        strip(n, 2, -hw, hw, 0.05, 0.05, 0, 0, UP, C.concrete, BI.solid, deckCol, 0, 3);
        strip(n, 1, -hw, hw, -FB_T, -FB_T, 2, 2, DOWN, C.under, BI.solid, CONC, 0, 4);
        strip(n, 1, hw, hw, -FB_T, 0.05, 2, 0, LEFT, C.steel, BI.solid, STEEL, 2, 3);
        strip(n, 1, -hw, -hw, -FB_T, 0.05, 2, 0, RIGHT, C.steel, BI.solid, STEEL, 2, 3);
        // banners over the road
        for (let s = s0 + 1.5; s + 4 <= s1 - 1; s += 5.5) {
          const p0 = Object.assign({}, sample(R, s)), p1 = sample(R, s + 4); if (Math.min(p0.h, p1.h) < 4 || Math.hypot(p1.x - p0.x, p1.z - p0.z) < 3.97) continue; /* (round a bend it would cut across the deck) */
          const cell = [C.bannerA, C.bannerB, C.bannerC][(rnd() * 3) | 0];
          for (const sg of [1, -1]) {
            const o = (hw + 0.05) * sg, l0x = p0.uz, l0z = -p0.ux, l1x = p1.uz, l1z = -p1.ux, y0 = 0.25, y1 = 1.45;
            const pts = [p0.x + l0x * o, p0.h + y0, p0.z + l0z * o, p1.x + l1x * o, p1.h + y0, p1.z + l1z * o, p1.x + l1x * o, p1.h + y1, p1.z + l1z * o, p0.x + l0x * o, p0.h + y1, p0.z + l0z * o];
            poly(2, pts, l0x * sg, 0, l0z * sg, WHITE, cell, 0, 0, 1, sg > 0 ? [0.98, 0.98, 0.02, 0.98, 0.02, 0.02, 0.98, 0.02] : [0.02, 0.98, 0.98, 0.98, 0.98, 0.02, 0.02, 0.02]);
          }
        }
        // thin twin steel columns at the ends of the flat stretch and every ~20 m
        const cnt = Math.max(1, Math.round((s1 - s0) / 20));
        for (let q = 0; q <= cnt; q++) {
          const p = sample(R, s0 + (s1 - s0) * q / cnt); if (p.h < 3) continue;
          const lx = p.uz, lz = -p.ux, px = p.x, pz = p.z, ph = p.h, ux = p.ux, uz = p.uz;
          let sx = null; for (const d of [0, 1.5, -1.5, 3, -3]) { const cx = px + ux * d, cz = pz + uz * d; if (clearOfRoads(cx + lx * (hw - 0.25), cz + lz * (hw - 0.25), 0.3, ph) && clearOfRoads(cx - lx * (hw - 0.25), cz - lz * (hw - 0.25), 0.3, ph)) { sx = d; break; } }
          if (sx === null) { if (LOGIC) pillarMoved++; continue; }
          const ph2 = Math.min(ph, R.h ? sample(R, s0 + (s1 - s0) * q / cnt + sx).h : ph);
          for (const sg of [1, -1]) { const cx = px + ux * sx + lx * (hw - 0.25) * sg, cz = pz + uz * sx + lz * (hw - 0.25) * sg; box(1, cx, cz, ux, uz, 0.18, 0.18, 0, ph2 - FB_T, STEEL, C.steel, 2); addPillar(cx, cz, 0.3, ph2 - FB_T); }
        }
      } else {
        for (let k = k0; k < k1; k++) stairs(R, k, hw);
      }
    }
    // truss sides along the whole way (stairs included), open where other walkways branch off; walls for collide
    const cuts = []; wallChain = R.chain;
    for (let k = 0; k < R.n; k++) { const c = clusterAt(R.x[k], R.z[k], R.h[k]); if (c && c.arms >= 3) cuts.push({ s: R.s[k], r: hw + 0.4 }); }
    for (const [a, b] of keep(R.len, cuts, 0.5)) {
      const n = stations(R, a, b);
      for (const sg of [1, -1]) {
        strip(n, 2, hw * sg, hw * sg, 0.05, TRUSS_H, 0, 0, LEFT, C.truss, BI.solid, WHITE, 1, 3);
        strip(n, 2, hw * sg, hw * sg, 0.05, TRUSS_H, 0, 0, RIGHT, C.truss, BI.solid, WHITE, 1, 3);
      }
      for (let i = 0; i < n - 1; i++) for (const sg of [1, -1]) {
        const ax = SX[i] + MX[i] * hw * sg, az = SZ[i] + MZ[i] * hw * sg, bx = SX[i + 1] + MX[i + 1] * hw * sg, bz = SZ[i + 1] + MZ[i + 1] * hw * sg;
        // a stair foot that comes down on a carriageway (the half-size city made some reach into the road): no side wall
        // where it is lower than 2.5 m over another ground carriageway, so it does not stand across the traffic
        if (Math.min(SH[i], SH[i + 1]) < 2.5 && cwSeg((ax + bx) / 2, (az + bz) / 2, R.chain, -1e9, -0.3) >= 0) { PSTAT.fbWallCut = (PSTAT.fbWallCut || 0) + 1; continue; }
        addWall(ax, az, bx, bz, SH[i], SH[i + 1], -NX[i] * sg, -NZ[i] * sg, -FB_T, TRUSS_H, 0.1);
      }
    }
  }
  function stairs(R, k, hw) {
    let ax = R.x[k], az = R.z[k], ah = R.h[k], bx = R.x[k + 1], bz = R.z[k + 1], bh = R.h[k + 1];
    if (ah > bh) { [ax, bx] = [bx, ax]; [az, bz] = [bz, az]; [ah, bh] = [bh, ah]; }
    const L = Math.hypot(bx - ax, bz - az); if (L < 0.2) return;
    const ux = (bx - ax) / L, uz = (bz - az) / L, lx = uz, lz = -ux, n = Math.max(1, Math.ceil((bh - ah) / 0.18)), col = lin(0xb4b0a6);
    for (let q = 0; q < n; q++) {
      const t0 = q / n, t1 = (q + 1) / n, y0 = ah + (bh - ah) * t0 + 0.05, y1 = ah + (bh - ah) * t1 + 0.05;
      const x0 = ax + ux * L * t0, z0 = az + uz * L * t0, x1 = ax + ux * L * t1, z1 = az + uz * L * t1;
      poly(1, [x0 - lx * hw, y1, z0 - lz * hw, x0 + lx * hw, y1, z0 + lz * hw, x1 + lx * hw, y1, z1 + lz * hw, x1 - lx * hw, y1, z1 - lz * hw], 0, 1, 0, col, C.concrete, 0, 0, 2);
      poly(1, [x0 - lx * hw, y0 - 0.05, z0 - lz * hw, x0 + lx * hw, y0 - 0.05, z0 + lz * hw, x0 + lx * hw, y1, z0 + lz * hw, x0 - lx * hw, y1, z0 - lz * hw], -ux, 0, -uz, col, C.concrete, 0, 2, 2);
    }
    // sloped soffit and side stringers
    const d = 0.35;
    poly(1, [ax - lx * hw, ah - d, az - lz * hw, ax + lx * hw, ah - d, az + lz * hw, bx + lx * hw, bh - d, bz + lz * hw, bx - lx * hw, bh - d, bz - lz * hw], 0, -1, 0, CONC, C.under, 0, 0, 3);
    for (const sg of [1, -1]) poly(1, [ax + lx * hw * sg, Math.max(0, ah - d), az + lz * hw * sg, bx + lx * hw * sg, bh - d, bz + lz * hw * sg, bx + lx * hw * sg, bh + 0.25, bz + lz * hw * sg, ax + lx * hw * sg, ah + 0.25, az + lz * hw * sg], lx * sg, 0, lz * sg, STEEL, C.steel, 0, 2, 3);
  }

  // ---------------------------------------------------------------- build everything
  // junction fills: a disc of the widest road's surface wherever different chains share a vertex
  // ---------------------------------------------------------------- rounded junction corners (the owner's layout)
  // Where two main-road arms with pavements meet at a ground junction, the pavements used to stop square at the cut
  // distance (stepped corners). Each such corner now gets a curved pavement (a quadratic Bezier from one pavement's end
  // to the other's, tangent to both kerb lines, through their meeting point as control point), its kerb and outer faces,
  // and the asphalt between the kerb curve and the two kerb lines, so the road corner is rounded as well.
  // filletGeom(c) is worked out once per cluster; the start-up pass records the pavement bands (PAVB: heightAt, physics),
  // the tile builds draw them (fillets()).
  const paved = i => CLS[i] <= 5 && !(FL[i] & 32) && W[i] >= 3 && !PH[i];
  function armWalk(i, j, d, dist) { // point at distance dist from vertex j of way i walking towards j + d, with the direction there
    const P = PX[i], n = P.length / 2; let k = j, left = dist;
    while (k + d >= 0 && k + d < n) {
      const ax = P[2 * k], az = P[2 * k + 1], bx = P[2 * (k + d)], bz = P[2 * (k + d) + 1], l = Math.hypot(bx - ax, bz - az);
      if (l > 1e-6 && left <= l) { const ux = (bx - ax) / l, uz = (bz - az) / l; return { x: ax + ux * left, z: az + uz * left, ux, uz }; }
      left -= l; k += d;
    }
    // the way ended first (a street split into ways at a node): carry on along its last stretch, up to 12 m
    if (k !== j && left <= 12) { const ax = P[2 * (k - d)], az = P[2 * (k - d) + 1], bx = P[2 * k], bz = P[2 * k + 1], l = Math.hypot(bx - ax, bz - az); if (l > 1e-6) { const ux = (bx - ax) / l, uz = (bz - az) / l; return { x: bx + ux * left, z: bz + uz * left, ux, uz }; } }
    return null;
  }
  const FIL_N = 7;
  // (FIL_R: how far past the crossing road's footpath each footpath stops; the corner curve fills the rest, from kerb to
  // a square outer corner, so the paving meets with no bare ground left at the corner)
  function filletGeom(c) {
    if (c._fil !== undefined) return c._fil;
    c._fil = null; if (c.h >= 0.3) return null;
    const arms = [];
    for (const e of c.ents) {
      const P = PX[e.i], n = P.length / 2;
      for (let d = -1; d <= 1; d += 2) {
        const j2 = e.j + d; if (j2 < 0 || j2 >= n) continue;
        const ux0 = P[2 * j2] - c.x, uz0 = P[2 * j2 + 1] - c.z, l = Math.hypot(ux0, uz0); if (l < 1e-6) continue;
        const a = Math.atan2(uz0, ux0); if (arms.some(q => Math.abs(Math.atan2(Math.sin(q.a - a), Math.cos(q.a - a))) < 0.03)) continue;
        arms.push({ i: e.i, j: e.j, d, a, ux: ux0 / l, uz: uz0 / l });
      }
    }
    if (arms.length < 2) return null;
    arms.sort((p, q) => p.a - q.a);
    const out = [];
    for (let k = 0; k < arms.length; k++) {
      const A = arms[k], B = arms[(k + 1) % arms.length];
      let gap = B.a - A.a; if (gap <= 0) gap += Math.PI * 2;
      // both arms paved: the pavement curves from one to the other; one a lane without pavement: it curves round the
      // corner and tapers to nothing along the lane's kerb
      const pa = paved(A.i), pb = paved(B.i), lane = i => CLS[i] <= 6 && W[i] >= 3 && !PH[i];
      if (gap > 2.8 || gap < 0.35 || !(pa || pb) || !(pa || lane(A.i)) || !(pb || lane(B.i)) || A.i === B.i && arms.length < 3) { if (pa && pb) PSTAT.filSkipAngle = (PSTAT.filSkipAngle || 0) + 1; continue; }
      // a divided one-way carriageway has its pavement on its left (+) side only (groundRun's sides)
      const side = (R, v) => { const fwd = R.d > 0 ? 1 : -1, Lx = v.uz * fwd, Lz = -v.ux * fwd; return { Lx, Lz }; };
      const corner = (R, pv, toward) => { // kerb point, outer point and direction at the pavement end of arm R on the corner side
        let ow = 0; for (const r of c.roads) if (chainOf[r] !== chainOf[R.i] && CLS[r] !== 7 && W[r] / 2 > ow) ow = W[r] / 2;
        const pw = pv ? PAVE_W : 0; // (an unpaved lane: the taper ends on its kerb, just past the crossing road's pavement)
        const p = armWalk(R.i, R.j, R.d, ow + (pv ? PAVE_W + FIL_R : PAVE_W + 0.5)); if (!p) return null;
        let nx = -p.uz, nz = p.ux; if (nx * toward.x + nz * toward.z < 0) { nx = -nx; nz = -nz; }
        const div = (FL[R.i] & 1) && CLS[R.i] <= 3 && !(FL[R.i] & 4) && !(FL[R.i] & 2);
        if (pv && div) { const L = side(R, p); if (nx * L.Lx + nz * L.Lz < 0) return null; }
        const hw = W[R.i] / 2;
        return { kx: p.x + nx * hw, kz: p.z + nz * hw, ox: p.x + nx * (hw + pw), oz: p.z + nz * (hw + pw), ux: p.ux, uz: p.uz };
      };
      const ea = corner(A, pa, { x: B.ux - A.ux * (A.ux * B.ux + A.uz * B.uz), z: B.uz - A.uz * (A.ux * B.ux + A.uz * B.uz) });
      const eb = corner(B, pb, { x: A.ux - B.ux * (A.ux * B.ux + A.uz * B.uz), z: A.uz - B.uz * (A.ux * B.ux + A.uz * B.uz) });
      if (!ea || !eb) { if (pa && pb) PSTAT.filNoEnd = (PSTAT.filNoEnd || 0) + 1; continue; }
      // the kerb lines' (and the outer edges') meeting points: control points of the curves; both must lie back towards the junction
      const meet = (px, pz, ux, uz, qx, qz, vx, vz) => { const den = ux * vz - uz * vx; if (Math.abs(den) < 1e-4) return null; const al = ((qx - px) * vz - (qz - pz) * vx) / den, be = ((qx - px) * uz - (qz - pz) * ux) / den; return { x: px + ux * al, z: pz + uz * al, al, be }; };
      const K = meet(ea.kx, ea.kz, ea.ux, ea.uz, eb.kx, eb.kz, eb.ux, eb.uz), O = meet(ea.ox, ea.oz, ea.ux, ea.uz, eb.ox, eb.oz, eb.ux, eb.uz);
      if (!K || !O || K.al > -0.2 || K.be > -0.2 || K.al < -14 || K.be < -14 || O.al > 0.05 || O.be > 0.05) { if (pa && pb) PSTAT.filNoMeet = (PSTAT.filNoMeet || 0) + 1; continue; }
      const bez = (a, b, q, t) => { const u = 1 - t; return [u * u * a[0] + 2 * u * t * q[0] + t * t * b[0], u * u * a[1] + 2 * u * t * q[1] + t * t * b[1]]; };
      const kc = [], oc = [];
      const sq = t => t < 0.5 ? [ea.ox + (O.x - ea.ox) * t * 2, ea.oz + (O.z - ea.oz) * t * 2] : [O.x + (eb.ox - O.x) * (t - 0.5) * 2, O.z + (eb.oz - O.z) * (t - 0.5) * 2]; // ea.o -> O -> eb.o
      for (let q = 0; q <= FIL_N; q++) { const t = q / FIL_N; kc.push(bez([ea.kx, ea.kz], [eb.kx, eb.kz], [K.x, K.z], t)); oc.push(pa && pb ? sq(t) : bez([ea.ox, ea.oz], [eb.ox, eb.oz], [O.x, O.z], t)); }
      // guard: no point of either curve may lie inside a carriageway of the roads at this junction (a road that bends near
      // the junction can swing a curve onto the asphalt); such a corner keeps its square pavement ends
      const onCw = (x, z) => {
        if (cwSeg(x, z, -1, -0.3, -0.3) >= 0) return true; // any ground carriageway, the junction's or a neighbour's
        for (const r of c.roads) {
          if (CLS[r] > 6 || PH[r]) continue; const P = PX[r], hw = W[r] / 2 - 0.3;
          for (let q = 0; q + 3 < P.length; q += 2) {
            const ax = P[q], az = P[q + 1], dx = P[q + 2] - ax, dz = P[q + 3] - az, l2 = dx * dx + dz * dz; if (l2 < 1e-9) continue;
            if (Math.min(Math.abs(ax - c.x) + Math.abs(az - c.z), Math.abs(ax + dx - c.x) + Math.abs(az + dz - c.z)) > 60) continue;
            let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
            if (Math.hypot(ax + dx * t - x, az + dz * t - z) < hw) return true;
          }
        }
        return false;
      };
      let bad = false;
      for (let q = 0; q < FIL_N && !bad; q++) for (const f of [0.25, 0.75]) for (const g of [0.35, 1]) { // across each piece of the band
        const kx = kc[q][0] + (kc[q + 1][0] - kc[q][0]) * f, kz = kc[q][1] + (kc[q + 1][1] - kc[q][1]) * f;
        const ox = oc[q][0] + (oc[q + 1][0] - oc[q][0]) * f, oz = oc[q][1] + (oc[q + 1][1] - oc[q][1]) * f;
        if (onCw(kx + (ox - kx) * g, kz + (oz - kz) * g)) { bad = true; break; }
      }
      if (bad) { PSTAT.filletRefused = (PSTAT.filletRefused || 0) + 1; continue; }
      const wi = W[A.i] >= W[B.i] ? A.i : B.i, painted = false; // (plain concrete kerbs)
      out.push({ kc, oc, apex: [K.x, K.z], road: wi, painted }); if (pa && pb) PSTAT.filMade = (PSTAT.filMade || 0) + 1;
    }
    return (c._fil = out.length ? out : null);
  }
  function filletRecords(list) { // start-up pass: pavement bands for heightAt and physics (before paveG.freeze)
    for (const c of list) {
      const F = filletGeom(c); if (!F) continue;
      for (const f of F) for (let q = 0; q < FIL_N; q++) {
        const [ax, az] = f.kc[q], [bx, bz] = f.kc[q + 1], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz); if (l < 1e-3) continue;
        const off = ([x, z]) => ((x - ax) * dz - (z - az) * dx) / l; // left-positive, as heightAt
        const oa = off(f.oc[q]), ob = off(f.oc[q + 1]);
        const id = PAVB.push(ax, az, bx, bz, Math.min(0, oa), Math.max(0, oa), Math.min(0, ob), Math.max(0, ob));
        paveG.seg(id, ax, az, bx, bz, PAVE_W + 1);
        PSTAT.filletM = (PSTAT.filletM || 0) + l;
      }
    }
  }
  function fillets(list) { // geometry (per tile)
    if (!GEO) return;
    for (const c of list) {
      const F = filletGeom(c); if (!F) continue;
      for (const f of F) {
        const sf = surfOf(CLS[f.road], FL[f.road]), kcell = f.painted ? C.kerb : C.concrete, kcol = f.painted ? WHITE : KERB_COL;
        const [px, pz] = f.apex;
        for (let q = 0; q < FIL_N; q++) {
          const [k0x, k0z] = f.kc[q], [k1x, k1z] = f.kc[q + 1], [o0x, o0z] = f.oc[q], [o1x, o1z] = f.oc[q + 1];
          // asphalt between the kerb lines and the kerb curve
          poly(0, [px, sf.y, pz, k0x, sf.y, k0z, k1x, sf.y, k1z], 0, 1, 0, sf.col, sf.cell, sf.bias, 0, sf.uvs);
          // pavement top, kerb face (towards the road, i.e. the apex), outer face
          poly(2, [k0x, PAVE_TOP, k0z, k1x, PAVE_TOP, k1z, o1x, PAVE_TOP, o1z, o0x, PAVE_TOP, o0z], 0, 1, 0, PAVE_COL, C.paving, BI.solid, 0, 2.4);
          const mx = (k0x + k1x) / 2, mz = (k0z + k1z) / 2, nox = (o0x + o1x) / 2 - mx, noz = (o0z + o1z) / 2 - mz;
          poly(2, [k0x, 0, k0z, k1x, 0, k1z, k1x, PAVE_TOP, k1z, k0x, PAVE_TOP, k0z], -nox, 0, -noz, kcol, kcell, BI.solid, 2, 2);
          poly(2, [o0x, 0, o0z, o1x, 0, o1z, o1x, PAVE_TOP, o1z, o0x, PAVE_TOP, o0z], nox, 0, noz, PAVE_SIDE, C.concrete, BI.solid, 2, 2);
        }
      }
    }
  }
  function discs(list) {
    for (const c of list) {
      let ch0 = -1, multi = false; for (const r of c.roads) { if (ch0 < 0) ch0 = chainOf[r]; else if (chainOf[r] !== ch0) { multi = true; break; } } if (!multi) continue;
      let wi = c.roads[0]; for (const r of c.roads) if (W[r] > W[wi]) wi = r;
      if (c.h < 0.3) { const sf = surfOf(CLS[wi], FL[wi]); disc(0, c.x, c.z, sf.y, W[wi] / 2, sf.cell, sf.bias, sf.col, sf.uvs); continue; }
      let veh = -1; for (const r of c.roads) if (!isFB(r) && PH[r] && (veh < 0 || W[r] > W[veh])) veh = r;
      if (veh >= 0) { const r = deckHW(veh); disc(0, c.x, c.z, c.h + DECK_Y, r, C.major, BI.major, WHITE, 9); disc(1, c.x, c.z, c.h + DECK_Y - DECK_T, r, C.under, BI.solid, CONC, 6, DOWN); }
      else disc(2, c.x, c.z, c.h + 0.05, FB_W / 2, C.concrete, BI.solid, lin(0xb8b4aa), 3);
    }
  }
  // railways (moved here from main.js): ballast bed and two steel rails
  const railRuns = [];
  if (drawRail && M.rail) for (const f of M.rail) {
    if (f.length < 4) continue;
    const xs = [], zs = []; for (let k = 0; k < f.length; k += 2) { if (k && f[k] === f[k - 2] && f[k + 1] === f[k - 1]) continue; xs.push(f[k]); zs.push(f[k + 1]); }
    if (xs.length >= 2) railRuns.push(mkRun(xs, zs, null, {}));
  }
  const rail = R => {
    const n = stations(R, 0, R.len);
    strip(n, 0, -1.6, 1.6, Y.rail, Y.rail, 0, 0, UP, C.worn, BI.ballast, lin(0xb3a48f), 0, 5);
    for (const o of [-0.75, 0.75]) strip(n, 0, o - 0.04, o + 0.04, Y.rail + 0.02, Y.rail + 0.02, 0, 0, UP, C.steel, BI.steel, lin(0xc8ccd0), 0, 2);
  };
  // lazy: one pass for the collide / heightAt data only, geometry later per tile
  let cnt = 0; mark('setup'); GEO = !lazy;
  for (const R of runs) { if (R.deck) deckRun(R); else groundRun(R); if (++cnt % 400 === 0) yield; }
  yield;
  mark('runs');
  filletRecords(clusters); // (rounded junction corners: their pavement bands)
  barG.freeze(); paveG.freeze(); bumpG.freeze(); BARB.trim(); PAVB.trim(); BUMPB.trim();
  if (lazy) { for (const R of runs) underive(R); for (const R of railRuns) underive(R); poolTmp = null; }
  const BA = BARB.a, PA = PAVB.a, BU = BUMPB.a, NBAR = BARB.n;
  if (!lazy) { discs(clusters); fillets(clusters); crossings(clusters); footZebras(XZ.map((c, k) => k)); for (const R of railRuns) rail(R); }
  mark('discs+crossings+rail');
  GEO = true; LOGIC = false;

  // ---------------------------------------------------------------- meshes
  const atlasCanvas = drawAtlas(createCanvas), mats = makeMaterials(THREE, atlasCanvas);
  const tiles = []; let tris = 0, verts = 0, meshes = 0;
  const mkMesh = (gb, mat, solid) => {
    if (!gb.m) return null;
    const g = new THREE.BufferGeometry(), n = gb.n;
    g.setAttribute('position', new THREE.BufferAttribute(gb.P.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(gb.N.slice(0, n * 3), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(gb.C.slice(0, n * 3), 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(gb.U.slice(0, n * 2), 2));
    g.setAttribute('aSurf', new THREE.BufferAttribute(gb.S.slice(0, n * 2), 2));
    g.setIndex(new THREE.BufferAttribute(n < 65536 ? Uint16Array.from(gb.I.subarray(0, gb.m)) : gb.I.slice(0, gb.m), 1));
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity; const P = gb.P;
    for (let i = 0; i < n * 3; i += 3) { if (P[i] < x0) x0 = P[i]; if (P[i] > x1) x1 = P[i]; if (P[i + 1] < y0) y0 = P[i + 1]; if (P[i + 1] > y1) y1 = P[i + 1]; if (P[i + 2] < z0) z0 = P[i + 2]; if (P[i + 2] > z1) z1 = P[i + 2]; }
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 1);
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = solid;
    if (m.updateMatrix) { m.matrixAutoUpdate = false; m.updateMatrix(); }
    tris += gb.m / 3; verts += n; meshes++;
    return m;
  };
  const finishTile = t => {
    const ms = [mkMesh(t.g[0], mats.flat, false), mkMesh(t.g[1], mats.solid, true), mkMesh(t.g[2], mats.solid, false)].filter(Boolean);
    t.g = null; if (!ms.length) return null;
    if (scene) for (const m of ms) scene.add(m);
    return { cx: t.cx, cz: t.cz, meshes: ms };
  };
  if (!lazy) {
    for (const t of tileMap.values()) { if (tiles.length % 24 === 23) yield; const T = finishTile(t); if (T) tiles.push(T); }
    tileMap.clear();
  }
  // lazy: which runs, junction clusters and railways can put geometry into each 600 m tile
  const byTile = new Map(); // key -> { cx, cz, runs: [], clusters: [], rails: [] }
  if (lazy) {
    const addTo = (x0, x1, z0, z1, field, item) => {
      for (let i = Math.floor(x0 / FT); i <= Math.floor(x1 / FT); i++) for (let k = Math.floor(z0 / FT); k <= Math.floor(z1 / FT); k++) {
        const key = gk(i, k); let e = byTile.get(key); if (!e) byTile.set(key, e = { key, cx: (i + 0.5) * FT, cz: (k + 0.5) * FT, runs: [], clusters: [], rails: [], xings: [] }); e[field].push(item);
      }
    };
    const bb = (R, m, field, item) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let j = 0; j < R.n; j++) { if (R.x[j] < x0) x0 = R.x[j]; if (R.x[j] > x1) x1 = R.x[j]; if (R.z[j] < z0) z0 = R.z[j]; if (R.z[j] > z1) z1 = R.z[j]; } addTo(x0 - m, x1 + m, z0 - m, z1 + m, field, item); };
    for (const R of runs) bb(R, R.w / 2 + (R.deck ? 22 : PAVE_W + 6), 'runs', R);
    for (const c of clusters) addTo(c.x - 32, c.x + 32, c.z - 32, c.z + 32, 'clusters', c);
    for (const R of railRuns) bb(R, 3, 'rails', R);
    XZ.forEach((c, k) => addTo(c.x, c.x, c.z, c.z, 'xings', k));
  }
  // one tile's geometry, a few runs at a time (a generator, so setVisibleAround can spread it over frames)
  function* tileGen(e) {
    const set = () => { TF = e.key; GEO = true; LOGIC = false; };
    set(); tileMap.delete(e.key);
    const bx0 = e.cx - FT / 2 - 30, bx1 = e.cx + FT / 2 + 30, bz0 = e.cz - FT / 2 - 30, bz1 = e.cz + FT / 2 + 30;
    for (let i = 0; i < e.runs.length; i++) {
      const R = e.runs[i]; derive(R);
      let j0 = R.n, j1 = -1;
      for (let j = 0; j < R.n - 1; j++) if (Math.max(R.x[j], R.x[j + 1]) > bx0 && Math.min(R.x[j], R.x[j + 1]) < bx1 && Math.max(R.z[j], R.z[j + 1]) > bz0 && Math.min(R.z[j], R.z[j + 1]) < bz1) { if (j < j0) j0 = j; j1 = j + 1; }
      R._clip = j1 < 0 ? [0, 0] : [R.s[j0], R.s[j1]];
      if (R.deck) deckRun(R); else groundRun(R);
      R._clip = null; underive(R); TF = -1; yield; set();
    }
    discs(e.clusters); fillets(e.clusters); crossings(e.clusters); footZebras(e.xings); for (const R of e.rails) { derive(R); rail(R); underive(R); }
    TF = -1; const t = tileMap.get(e.key); tileMap.delete(e.key);
    return t ? finishTile(t) : null;
  }
  yield;

  // ================================================================ pure lookups
  // heightAt: highest deck under (x, z) that is at most 1 m above y; else ground (0 + speed breaker, + pavement)
  const HR = new Int32Array(32), HD = new Float64Array(32), HH = new Float64Array(32);
  function heightAt(x, z, y = 0) {
    let best = 0, c = bumpG.cell(x, z);
    if (c >= 0) for (let q = bumpG.off[c], e = bumpG.off[c + 1]; q < e; q++) {
      const o = bumpG.items[q] * 5, dx = x - BU[o], dz = z - BU[o + 1], ux = BU[o + 2], uz = BU[o + 3], s = dx * ux + dz * uz;
      if (s > -BUMP_L && s < BUMP_L && Math.abs(dx * uz - dz * ux) < BU[o + 4]) { const h = BUMP_H * (0.5 + 0.5 * Math.cos(Math.PI * s / BUMP_L)); if (h > best) best = h; }
    }
    c = paveG.cell(x, z);
    if (pavementInHeight && best < PAVE_H && c >= 0) for (let q = paveG.off[c], e = paveG.off[c + 1]; q < e; q++) {
      const o = paveG.items[q] * 8, ax = PA[o], az = PA[o + 1], dx = PA[o + 2] - ax, dz = PA[o + 3] - az, l2 = dx * dx + dz * dz; if (l2 < 1e-9) continue;
      const t = ((x - ax) * dx + (z - az) * dz) / l2; if (t < 0 || t > 1) continue;
      const off = ((x - ax) * dz - (z - az) * dx) / Math.sqrt(l2); // left-positive offset
      if (off >= PA[o + 4] + (PA[o + 6] - PA[o + 4]) * t && off <= PA[o + 5] + (PA[o + 7] - PA[o + 5]) * t) { if (cwSeg(x, z, -1, 0, 0) < 0) best = PAVE_H; break; } // (never on a carriageway)
    }
    // per deck road, the height of its nearest covering segment (so a ramp has no little steps at its vertices)
    c = deckG.cell(x, z); let nr = 0;
    if (c >= 0) for (let q = deckG.off[c], e = deckG.off[c + 1]; q < e; q++) {
      const s = deckG.items[q], ax = SAX[s], az = SAZ[s], dx = SBX[s] - ax, dz = SBZ[s] - az, l2 = dx * dx + dz * dz || 1;
      let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax + dx * t - x, ez = az + dz * t - z, r = deckHW(SR[s]) + 0.3, d2 = ex * ex + ez * ez;
      if (d2 > r * r) continue;
      const h = SHA[s] + (SHB[s] - SHA[s]) * t; if (h > y + 1.0) continue;
      const rd = SR[s]; let k = 0; while (k < nr && HR[k] !== rd) k++;
      if (k === nr) { if (nr === HR.length) continue; HR[nr] = rd; HD[nr] = d2; HH[nr] = h; nr++; }
      else if (d2 < HD[k] - 1e-6 || (d2 < HD[k] + 1e-6 && h > HH[k])) { HD[k] = d2; HH[k] = h; }
    }
    for (let k = 0; k < nr; k++) if (HH[k] > best) best = HH[k];
    return best;
  }
  // collide: push circle p {x, z} of radius r at height y out of medians, pillars and deck parapets
  let stamp = 0; const seen = new Uint32Array(NBAR + 1);
  function collide(p, r, y = 0) {
    let hit = false; stamp++;
    const R4 = r > 4 ? Math.ceil((r - 4) / CELL) : 0;
    for (let a = -R4; a <= R4; a++) for (let b = -R4; b <= R4; b++) {
      const c = barG.cell(p.x + a * CELL, p.z + b * CELL); if (c < 0) continue;
      for (let q = barG.off[c], e = barG.off[c + 1]; q < e; q++) {
        const id = barG.items[q]; if (seen[id] === stamp) continue; seen[id] = stamp;
        const o = id * 13, T = BA[o];
        if (T === 1) { // pillar
          if (y >= BA[o + 4]) continue;
          const dx = p.x - BA[o + 1], dz = p.z - BA[o + 2], d = Math.hypot(dx, dz), m = r + BA[o + 3];
          if (d < m) { if (d < 1e-6) { p.x += m; } else { p.x += dx / d * (m - d); p.z += dz / d * (m - d); } hit = true; }
          continue;
        }
        const ax = BA[o + 1], az = BA[o + 2], dx = BA[o + 3] - ax, dz = BA[o + 4] - az, l2 = dx * dx + dz * dz || 1;
        if (T === 0) { // median kerb strip (with or without railing)
          if (y >= 1) continue;
          let t = ((p.x - ax) * dx + (p.z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = p.x - (ax + dx * t), ez = p.z - (az + dz * t), d = Math.hypot(ex, ez), m = r + BA[o + 5];
          if (d < m) { if (d < 1e-6) { const l = Math.sqrt(l2); p.x += -dz / l * m; p.z += dx / l * m; } else { p.x += ex / d * (m - d); p.z += ez / d * (m - d); } hit = true; }
          continue;
        }
        // deck parapet / footbridge truss: keep things on the deck inside, things beside it outside
        const t = ((p.x - ax) * dx + (p.z - az) * dz) / l2; if (t < 0 || t > 1) continue;
        const ha = BA[o + 5], h = ha + (BA[o + 6] - ha) * t, nx = BA[o + 7], nz = BA[o + 8], th = BA[o + 11], ch = BA[o + 12], sd = (p.x - ax) * nx + (p.z - az) * nz;
        if (sd >= -th / 2) {
          if (Math.abs(y - h) < 1.5 && sd < r) {
            // just past this parapet's outer face: if another deck carries on there at this height, it is no edge
            const k = sd + th + 0.4;
            if (deckCover(p.x - nx * k, p.z - nz * k, y, 0.6, ch)) continue;
            p.x += nx * (r - sd); p.z += nz * (r - sd); hit = true;
          }
        } else {
          const bot = h < 2.5 ? -1e9 : h + BA[o + 9] - 0.2;
          if (y > bot && y < h + BA[o + 10] && sd > -th - r) {
            if (deckCover(p.x, p.z, y, 0.6, ch)) continue; // standing on another deck beside this one
            const k = -th - r - sd; p.x += nx * k; p.z += nz * k; hit = true;
          }
        }
      }
    }
    return hit;
  }
  // cwAt: is (x, z) at least inset inside a ground carriageway of a road other than road i (roads.debug.roads index)?
  // (physics.js: low ramp and stair-foot decks that overlap a ground road)
  const cwAt = (x, z, i = -1, inset = 0.3) => cwSeg(x, z, i >= 0 ? chainOf[i] : -1, i >= 0 ? -1e9 : -inset, -inset) >= 0;
  // nearestRoad: road under (x, z) or within 4 m of its edge; prefers the road whose surface height matches y
  function nearestRoad(x, z, y = 0) {
    const c = segG.cell(x, z); if (c < 0) return null;
    let best = -1, bs = Infinity, bd = 0;
    for (let q = segG.off[c], e = segG.off[c + 1]; q < e; q++) {
      const s = segG.items[q], ax = SAX[s], az = SAZ[s], dx = SBX[s] - ax, dz = SBZ[s] - az, l2 = dx * dx + dz * dz || 1;
      let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const i = SR[s]; let e = Math.hypot(ax + dx * t - x, az + dz * t - z) - W[i] / 2; if (e > 4) continue; if (e < 0) e = 0;
      const h = SEL[s] ? SHA[s] + (SHB[s] - SHA[s]) * t : 0;
      const sc = e + 2 * Math.max(0, Math.abs(h - y) - 1.5) + CLS[i] * 0.01;
      if (sc < bs) { bs = sc; best = i; bd = e; }
    }
    return best < 0 ? null : { i: ORIG[best], cls: CLS[best], nameIdx: NM[best], dist: bd };
  }
  // lazy mode: build missing tiles within R (nearest first, about tileBudgetMs per call), drop tiles beyond R + dropMargin
  const built = new Map(); let work = null, workKey = -1, buildMs = 0, builtCount = 0;
  const dropTile = T => { for (const m of T.meshes) { if (m.parent && m.parent.remove) m.parent.remove(m); else if (scene && scene.remove) scene.remove(m); if (m.geometry.dispose) m.geometry.dispose(); tris -= m.geometry.index.count / 3; verts -= m.geometry.attributes.position.count; meshes--; } const i = tiles.indexOf(T); if (i >= 0) tiles.splice(i, 1); };
  // distances to a tile's square (FT m), not its centre: a 600 m tile's centre can be 424 m from a point inside it, so a
  // centre test with a 300 m view radius skipped the very tile under the player near its corners
  const tileD2 = (t, x, z) => { const dx = Math.max(0, Math.abs(t.cx - x) - FT / 2), dz = Math.max(0, Math.abs(t.cz - z) - FT / 2); return dx * dx + dz * dz; };
  function setVisibleAround(x, z, R, budgetMs = tileBudgetMs) {
    const r2 = R * R;
    if (!lazy) { for (const t of tiles) { const v = tileD2(t, x, z) < r2; for (const m of t.meshes) m.visible = v; } return 0; }
    const far2 = (R + dropMargin) ** 2;
    for (const [key, T] of built) {
      const d2 = tileD2(T, x, z);
      if (d2 > far2) { if (T.meshes) dropTile(T); built.delete(key); } else if (T.meshes) { const v = d2 < r2; for (const m of T.meshes) m.visible = v; }
    }
    if (work) { const e = byTile.get(workKey); if (tileD2(e, x, z) > far2) { work = null; tileMap.delete(workKey); TF = -1; } }
    const want = []; for (const e of byTile.values()) { if (built.has(e.key) || e.key === workKey && work) continue; const d2 = tileD2(e, x, z); if (d2 < r2) want.push([d2 + ((e.cx - x) ** 2 + (e.cz - z) ** 2) * 1e-6, e]); } // the tile underfoot first
    want.sort((a, b) => a[0] - b[0]);
    const t0 = now(); let wi = 0;
    while (now() - t0 < budgetMs) {
      if (!work) { if (wi >= want.length) break; const e = want[wi++][1]; work = tileGen(e); workKey = e.key; }
      const r = work.next();
      if (r.done) {
        const T = r.value || { cx: byTile.get(workKey).cx, cz: byTile.get(workKey).cz, meshes: null };
        if (T.meshes) { tiles.push(T); const v = tileD2(T, x, z) < r2; for (const m of T.meshes) m.visible = v; }
        built.set(workKey, T); builtCount++; work = null; workKey = -1;
      }
    }
    buildMs += now() - t0;
    return want.length - wi + (work ? 1 : 0); // tiles still to build within R
  }

  // pillars (and footbridge columns) piercing another deck or footbridge below their top
  let pierce = 0;
  for (const pl of pillars) {
    const Lst = deckG.at(pl.x, pl.z); if (!Lst) continue;
    for (const sg of Lst) {
      const dx = SBX[sg] - SAX[sg], dz = SBZ[sg] - SAZ[sg], l2 = dx * dx + dz * dz || 1; let t = ((pl.x - SAX[sg]) * dx + (pl.z - SAZ[sg]) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const h = SHA[sg] + (SHB[sg] - SHA[sg]) * t; if (h < 0.3 || h > pl.top - 1.5) continue;
      if (Math.hypot(SAX[sg] + dx * t - pl.x, SAZ[sg] + dz * t - pl.z) < deckHW(SR[sg]) + pl.r) { pierce++; break; }
    }
  }
  if (clashes.before) clashes.before.pillar = pillarMoved; clashes.after.pillar = pierce;
  mark('meshes+pillarcheck'); const T1 = globalThis.performance ? performance.now() : Date.now();
  return {
    tiles, setVisibleAround, heightAt, collide, nearestRoad, cwAt, junctions,
    lazyStats: () => ({ built: builtCount, live: tiles.length, pending: work ? 1 : 0, buildMs: Math.round(buildMs), meshes, triangles: tris }),
    materials: mats,
    stats: { phases, clashes, buildMs: Math.round(T1 - T0), tiles: tiles.length, meshes, triangles: tris, vertices: verts, runs: runs.length, chains: chains.length, clusters: clusters.length, junctions: junctions.length, majorJunctions: junctions.filter(j => j.major).length, pillars: pillars.length, bumps: BUMPB.n, barriers: NBAR, get pedestrian() { const o = {}; for (const k in PSTAT) o[k] = Math.round(PSTAT[k]); return o; } },
    debug: {
      pillars, clusters,
      tileIndex: () => [...byTile.values()].map(e => ({ key: e.key, cx: e.cx, cz: e.cz, runs: e.runs.length, built: built.has(e.key), meshes: built.get(e.key)?.meshes?.length ?? null })), // (map survey)
      get BAR() { const out = []; for (let i = 0; i < NBAR; i++) { const o = i * 13, t = BA[o]; out.push(t === 1 ? { t, x: BA[o + 1], z: BA[o + 2], r: BA[o + 3], top: BA[o + 4] } : t === 0 ? { t, ax: BA[o + 1], az: BA[o + 2], bx: BA[o + 3], bz: BA[o + 4], ht: BA[o + 5] } : { t, ax: BA[o + 1], az: BA[o + 2], bx: BA[o + 3], bz: BA[o + 4], ha: BA[o + 5], hb: BA[o + 6], nx: BA[o + 7], nz: BA[o + 8], lo: BA[o + 9], hi: BA[o + 10], th: BA[o + 11], ch: BA[o + 12] }); } return out; },
      get PAV() { const out = []; for (let i = 0; i < PAVB.n; i++) { const o = i * 8; out.push({ ax: PA[o], az: PA[o + 1], bx: PA[o + 2], bz: PA[o + 3], lo: Math.max(PA[o + 4], PA[o + 6]), hi: Math.min(PA[o + 5], PA[o + 7]) }); } return out; }, // (the narrower end of a tapering piece)
      sidewalks: SIDEWALKS, xings: XZ, get BUMP() { const out = []; for (let i = 0; i < BUMPB.n; i++) { const o = i * 5; out.push({ x: BU[o], z: BU[o + 1], ux: BU[o + 2], uz: BU[o + 3], hw: BU[o + 4] }); } return out; }, runs: runs.length, roads: { PX, PH, W, CLS, FL, ORIG } }, // roads: final internal records (heights after clash fixes)
  };
}
