// DKB1 building-tile kernel for the streaming world engine (see docs/ENGINE.md).
//
// Decodes one tile, triangulates every roof with an earcut port (mapbox earcut v2.2.4, the version three r170 ships
// as THREE.ShapeUtils), and writes every vertex buffer that main.js buildTile() used to make: walls (two window
// styles), shopfronts, roofs (parapets, stair rooms, tanks, mosque domes and minarets, billboard backs and legs) and
// billboard faces. It also writes the collision rings and bounding boxes.
//
// There is no GC and no allocator: build with --runtime stub. Every buffer lives at an explicit offset in linear
// memory and the host reads them through the descriptor (DESC, u32 slots, layout below).
// game/engine/kernel.js holds kernelJS, a line-for-line plain-JS port; tests assert both give identical bytes.
// All arithmetic is f64 (as JS does) and stored as f32 (as Float32BufferAttribute does), so results match bit for bit.
//
// Memory map (byte offsets):
//   DESC  = heap base (64-aligned)   256 u32 descriptor slots
//   TAB   = DESC + 1024              tables written by the host at init: BOX, DOME, CYL, CONE (f32), colours (f64)
//   IN    = after tables             tile bytes, then an optional skip mask (1 byte per building, nonzero = skip)
//   dynamic, after the input         record offsets, rings, meta, ids, info, earcut scratch, 5 vertex groups
//
// Descriptor slots:
//   0 status (building count, or < 0 on error)  1 n  2 total ring vertices K  3 rings (f32 x,z pairs)
//   4 ringOff (u32 n+1, in vertices)  5 meta (f64 n*7: minx maxx minz maxz cx cz h)  6 ids (u32 n)
//   7 info (u32 n: flags | storeys << 8)  8 x0 (f32 bits)  9 z0 (f32 bits)  10 roof triangles from earcut
//   16 + g*16 for group g (0 wall0, 1 wall1, 2 shop, 3 roof, 4 ad): +0 vertex count, +1 pos, +2 normal, +3 uv
//   (0 for roof), +4 colour, +5..+10 bounds minx miny minz maxx maxy maxz (f32 bits)

const MAGIC: u32 = 0x31424b44; // "DKB1" little-endian

let DESC: usize = 0;
let TAB: usize = 0;
let IN: usize = 0;
let tBox: usize = 0, tDome: usize = 0, tCyl: usize = 0, tCone: usize = 0, tCol: usize = 0;
let nBox: i32 = 0, nDome: i32 = 0, nCyl: i32 = 0, nCone: i32 = 0;

// colour table indices (f64 triples, linear-space like THREE.Color.setHex)
const C_MOSQUE: i32 = 36, C_TANK: i32 = 39, C_DOMEG: i32 = 42, C_WHITE: i32 = 45, C_TRIM: i32 = 48, C_GOLD: i32 = 51, C_DARK: i32 = 54;
const C_CONC: i32 = 57, C_CDARK: i32 = 60, C_BRICK: i32 = 63, C_REBAR: i32 = 66, C_BAMBOO: i32 = 69, C_RUBL: i32 = 72;
const NCOL: i32 = 75;

@inline function a16(x: usize): usize { return (x + 15) & ~(<usize>15); }
@inline function a64(x: usize): usize { return (x + 63) & ~(<usize>63); }

function ensure(end: usize): void {
  const have = (<usize>memory.size()) << 16;
  if (end > have) {
    const pages = <i32>((end - have + 0xffff) >> 16);
    if (memory.grow(pages) < 0) unreachable();
  }
}

@inline function dset(slot: i32, v: u32): void { store<u32>(DESC + (<usize>slot << 2), v); }
@inline function dget(slot: i32): u32 { return load<u32>(DESC + (<usize>slot << 2)); }

/** Lays out the table area; returns its pointer. The host then writes BOX, DOME, CYL, CONE (f32) and colours (f64). */
export function init(boxN: i32, domeN: i32, cylN: i32, coneN: i32): usize {
  DESC = a64(__heap_base);
  TAB = DESC + 1024;
  nBox = boxN; nDome = domeN; nCyl = cylN; nCone = coneN;
  tBox = TAB;
  tDome = tBox + (<usize>boxN << 2);
  tCyl = tDome + (<usize>domeN << 2);
  tCone = tCyl + (<usize>cylN << 2);
  tCol = (tCone + (<usize>coneN << 2) + 7) & ~(<usize>7);
  IN = a64(tCol + (<usize>NCOL << 3));
  ensure(IN + 65536);
  return TAB;
}
export function descPtr(): usize { return DESC; }
export function colPtr(): usize { return tCol; }

/** Makes room for a tile of len bytes plus a skip mask of maskLen bytes; returns the input pointer. */
export function prepare(len: i32, maskLen: i32): usize {
  ensure(IN + <usize>len + <usize>maskLen + 64);
  return IN;
}

// ---------------------------------------------------------------- vertex groups
// per-group cursors (also mirrored into the descriptor at the end)
let gP0: usize = 0, gP1: usize = 0, gP2: usize = 0, gP3: usize = 0, gP4: usize = 0;
let gN0: usize = 0, gN1: usize = 0, gN2: usize = 0, gN3: usize = 0, gN4: usize = 0;
let gU0: usize = 0, gU1: usize = 0, gU2: usize = 0, gU4: usize = 0;
let gC0: usize = 0, gC1: usize = 0, gC2: usize = 0, gC3: usize = 0, gC4: usize = 0;
let gK0: i32 = 0, gK1: i32 = 0, gK2: i32 = 0, gK3: i32 = 0, gK4: i32 = 0;

@inline function gP(g: i32): usize { return g == 0 ? gP0 : g == 1 ? gP1 : g == 2 ? gP2 : g == 3 ? gP3 : gP4; }
@inline function gN(g: i32): usize { return g == 0 ? gN0 : g == 1 ? gN1 : g == 2 ? gN2 : g == 3 ? gN3 : gN4; }
@inline function gU(g: i32): usize { return g == 0 ? gU0 : g == 1 ? gU1 : g == 2 ? gU2 : g == 4 ? gU4 : 0; }
@inline function gC(g: i32): usize { return g == 0 ? gC0 : g == 1 ? gC1 : g == 2 ? gC2 : g == 3 ? gC3 : gC4; }
@inline function gK(g: i32): i32 { return g == 0 ? gK0 : g == 1 ? gK1 : g == 2 ? gK2 : g == 3 ? gK3 : gK4; }
@inline function gKset(g: i32, v: i32): void { if (g == 0) gK0 = v; else if (g == 1) gK1 = v; else if (g == 2) gK2 = v; else if (g == 3) gK3 = v; else gK4 = v; }

@inline function put3(p: usize, x: f64, y: f64, z: f64): void {
  store<f32>(p, <f32>x); store<f32>(p, <f32>y, 4); store<f32>(p, <f32>z, 8);
}

// wall quad: two triangles from (p,y0) to (q,y1) with a flat normal, the texture window [u0,u1]x[v0,v1] and colour
// rgb shaded by cb at the bottom edge and ct at the top (fake ambient occlusion), exactly as main.js quad()
function quad(g: i32, px: f64, pz: f64, qx: f64, qz: f64, y0: f64, y1: f64, u0: f64, u1: f64, v0: f64, v1: f64,
              nx: f64, nz: f64, r: f64, gg: f64, b: f64, cb: f64, ct: f64): void {
  const k = gK(g);
  const P = gP(g) + <usize>k * 12, N = gN(g) + <usize>k * 12, U = gU(g) + <usize>k * 8, C = gC(g) + <usize>k * 12;
  put3(P, px, y0, pz); put3(P + 12, qx, y0, qz); put3(P + 24, qx, y1, qz);
  put3(P + 36, px, y0, pz); put3(P + 48, qx, y1, qz); put3(P + 60, px, y1, pz);
  store<f32>(U, <f32>u0); store<f32>(U, <f32>v0, 4); store<f32>(U, <f32>u1, 8); store<f32>(U, <f32>v0, 12);
  store<f32>(U, <f32>u1, 16); store<f32>(U, <f32>v1, 20); store<f32>(U, <f32>u0, 24); store<f32>(U, <f32>v0, 28);
  store<f32>(U, <f32>u1, 32); store<f32>(U, <f32>v1, 36); store<f32>(U, <f32>u0, 40); store<f32>(U, <f32>v1, 44);
  for (let q = 0; q < 6; q++) {
    const f = (q == 2 || q == 4 || q == 5) ? ct : cb;
    put3(N + <usize>q * 12, nx, 0, nz);
    put3(C + <usize>q * 12, r * f, gg * f, b * f);
  }
  gKset(g, k + 6);
}

// broken wall: from the ground to a sloping top (ya at p, yb at q), window uvs, shaded dark towards the break
function quadT(g: i32, px: f64, pz: f64, qx: f64, qz: f64, ya: f64, yb: f64, u0: f64, u1: f64,
               nx: f64, nz: f64, r: f64, gg: f64, b: f64, cb: f64, ct: f64): void {
  const k = gK(g);
  const P = gP(g) + <usize>k * 12, N = gN(g) + <usize>k * 12, U = gU(g) + <usize>k * 8, C = gC(g) + <usize>k * 12;
  const va = ya / 12.8, vb = yb / 12.8;
  put3(P, px, 0, pz); put3(P + 12, qx, 0, qz); put3(P + 24, qx, yb, qz);
  put3(P + 36, px, 0, pz); put3(P + 48, qx, yb, qz); put3(P + 60, px, ya, pz);
  store<f32>(U, <f32>u0); store<f32>(U, 0, 4); store<f32>(U, <f32>u1, 8); store<f32>(U, 0, 12);
  store<f32>(U, <f32>u1, 16); store<f32>(U, <f32>vb, 20); store<f32>(U, <f32>u0, 24); store<f32>(U, 0, 28);
  store<f32>(U, <f32>u1, 32); store<f32>(U, <f32>vb, 36); store<f32>(U, <f32>u0, 40); store<f32>(U, <f32>va, 44);
  for (let q = 0; q < 6; q++) {
    const f = (q == 2 || q == 4 || q == 5) ? ct : cb;
    put3(N + <usize>q * 12, nx, 0, nz);
    put3(C + <usize>q * 12, r * f, gg * f, b * f);
  }
  gKset(g, k + 6);
}

// roof group vertex (normals are computed afterwards from the stored positions, like computeVertexNormals)
@inline function rv(x: f64, y: f64, z: f64, r: f64, g: f64, b: f64): void {
  const o = <usize>gK3 * 12;
  put3(gP3 + o, x, y, z); put3(gC3 + o, r, g, b);
  gK3++;
}

function addBox(x: f64, y: f64, z: f64, sx: f64, sy: f64, sz: f64, r: f64, g: f64, b: f64): void {
  for (let k = 0; k < 36; k++) {
    const t = tBox + <usize>k * 12;
    rv(x + <f64>load<f32>(t) * sx, y + (<f64>load<f32>(t, 4) + 0.5) * sy, z + <f64>load<f32>(t, 8) * sz, r, g, b);
  }
}

function addArr(A: usize, len: i32, x: f64, y: f64, z: f64, sx: f64, sy: f64, sz: f64, c: i32): void {
  const r = col(c), g = col(c + 1), b = col(c + 2);
  for (let i = 0; i < len; i += 3) {
    const t = A + <usize>i * 4;
    rv(x + <f64>load<f32>(t) * sx, y + <f64>load<f32>(t, 4) * sy, z + <f64>load<f32>(t, 8) * sz, r, g, b);
  }
}

@inline function col(i: i32): f64 { return load<f64>(tCol + (<usize>i << 3)); }

// ---------------------------------------------------------------- ring helpers
let RING: usize = 0; // current building ring (f32 x,z pairs)

@inline function rx(i: i32): f64 { return <f64>load<f32>(RING + (<usize>i << 3)); }
@inline function rz(i: i32): f64 { return <f64>load<f32>(RING + (<usize>i << 3), 4); }

function inPoly(x: f64, z: f64, n: i32): bool {
  let ins = false;
  for (let i = 0, j = n - 1; i < n; j = i, i++) {
    const xi = rx(i), zi = rz(i), xj = rx(j), zj = rz(j);
    if ((zi > z) != (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}

function pushTriUp(a: i32, b: i32, c: i32, y: f64, r: f64, g: f64, bl: f64): void {
  let ax = rx(a), az = rz(a), bx = rx(b), bz = rz(b), cx = rx(c), cz = rz(c);
  if ((bx - ax) * (cz - az) - (bz - az) * (cx - ax) > 0) { const tx = bx, tz = bz; bx = cx; bz = cz; cx = tx; cz = tz; }
  rv(ax, y, az, r, g, bl); rv(bx, y, bz, r, g, bl); rv(cx, y, cz, r, g, bl);
}

// ---------------------------------------------------------------- earcut (mapbox earcut 2.2.4, as in three r170)
// nodes are struct-of-arrays in linear memory; -1 is null. node.i is the vertex index.
let NI: usize = 0, NX: usize = 0, NY: usize = 0, NP: usize = 0, NN: usize = 0, NZ: usize = 0, NPZ: usize = 0, NNZ: usize = 0;
let nCount: i32 = 0, nCap: i32 = 0;
let TRI: usize = 0;
let ETOP: usize = 0; // per-edge wall top of a collapsed building (f64)
let triCount: i32 = 0;

@inline function I(p: i32): i32 { return load<i32>(NI + (<usize>p << 2)); }
@inline function X(p: i32): f64 { return load<f64>(NX + (<usize>p << 3)); }
@inline function Y(p: i32): f64 { return load<f64>(NY + (<usize>p << 3)); }
@inline function P(p: i32): i32 { return load<i32>(NP + (<usize>p << 2)); }
@inline function N(p: i32): i32 { return load<i32>(NN + (<usize>p << 2)); }
@inline function Z(p: i32): i32 { return load<i32>(NZ + (<usize>p << 2)); }
@inline function PZ(p: i32): i32 { return load<i32>(NPZ + (<usize>p << 2)); }
@inline function NZn(p: i32): i32 { return load<i32>(NNZ + (<usize>p << 2)); }
@inline function setP(p: i32, v: i32): void { store<i32>(NP + (<usize>p << 2), v); }
@inline function setN(p: i32, v: i32): void { store<i32>(NN + (<usize>p << 2), v); }
@inline function setZ(p: i32, v: i32): void { store<i32>(NZ + (<usize>p << 2), v); }
@inline function setPZ(p: i32, v: i32): void { store<i32>(NPZ + (<usize>p << 2), v); }
@inline function setNZ(p: i32, v: i32): void { store<i32>(NNZ + (<usize>p << 2), v); }

function createNode(i: i32, x: f64, y: f64): i32 {
  const p = nCount++;
  store<i32>(NI + (<usize>p << 2), i);
  store<f64>(NX + (<usize>p << 3), x);
  store<f64>(NY + (<usize>p << 3), y);
  setP(p, -1); setN(p, -1); setZ(p, 0); setPZ(p, -1); setNZ(p, -1);
  return p;
}

function insertNode(i: i32, x: f64, y: f64, last: i32): i32 {
  const p = createNode(i, x, y);
  if (last < 0) { setP(p, p); setN(p, p); }
  else { setN(p, N(last)); setP(p, last); setP(N(last), p); setN(last, p); }
  return p;
}

function removeNode(p: i32): void {
  setP(N(p), P(p));
  setN(P(p), N(p));
  if (PZ(p) >= 0) setNZ(PZ(p), NZn(p));
  if (NZn(p) >= 0) setPZ(NZn(p), PZ(p));
}

@inline function area(p: i32, q: i32, r: i32): f64 { return (Y(q) - Y(p)) * (X(r) - X(q)) - (X(q) - X(p)) * (Y(r) - Y(q)); }
@inline function equals(a: i32, b: i32): bool { return X(a) == X(b) && Y(a) == Y(b); }
@inline function sign(v: f64): i32 { return v > 0 ? 1 : v < 0 ? -1 : 0; }

function onSegment(p: i32, q: i32, r: i32): bool {
  return X(q) <= max<f64>(X(p), X(r)) && X(q) >= min<f64>(X(p), X(r)) && Y(q) <= max<f64>(Y(p), Y(r)) && Y(q) >= min<f64>(Y(p), Y(r));
}

function intersects(p1: i32, q1: i32, p2: i32, q2: i32): bool {
  const o1 = sign(area(p1, q1, p2)), o2 = sign(area(p1, q1, q2)), o3 = sign(area(p2, q2, p1)), o4 = sign(area(p2, q2, q1));
  if (o1 != o2 && o3 != o4) return true;
  if (o1 == 0 && onSegment(p1, p2, q1)) return true;
  if (o2 == 0 && onSegment(p1, q2, q1)) return true;
  if (o3 == 0 && onSegment(p2, p1, q2)) return true;
  if (o4 == 0 && onSegment(p2, q1, q2)) return true;
  return false;
}

function intersectsPolygon(a: i32, b: i32): bool {
  let p = a;
  do {
    if (I(p) != I(a) && I(N(p)) != I(a) && I(p) != I(b) && I(N(p)) != I(b) && intersects(p, N(p), a, b)) return true;
    p = N(p);
  } while (p != a);
  return false;
}

function locallyInside(a: i32, b: i32): bool {
  return area(P(a), a, N(a)) < 0 ? area(a, b, N(a)) >= 0 && area(a, P(a), b) >= 0 : area(a, b, P(a)) < 0 || area(a, N(a), b) < 0;
}

function middleInside(a: i32, b: i32): bool {
  let p = a, inside = false;
  const px = (X(a) + X(b)) / 2, py = (Y(a) + Y(b)) / 2;
  do {
    const n = N(p);
    if (((Y(p) > py) != (Y(n) > py)) && Y(n) != Y(p) && (px < (X(n) - X(p)) * (py - Y(p)) / (Y(n) - Y(p)) + X(p))) inside = !inside;
    p = n;
  } while (p != a);
  return inside;
}

function isValidDiagonal(a: i32, b: i32): bool {
  return I(N(a)) != I(b) && I(P(a)) != I(b) && !intersectsPolygon(a, b) &&
    (locallyInside(a, b) && locallyInside(b, a) && middleInside(a, b) && (area(P(a), a, P(b)) != 0 || area(a, P(b), b) != 0) ||
     equals(a, b) && area(P(a), a, N(a)) > 0 && area(P(b), b, N(b)) > 0);
}

function splitPolygon(a: i32, b: i32): i32 {
  const a2 = createNode(I(a), X(a), Y(a)), b2 = createNode(I(b), X(b), Y(b)), an = N(a), bp = P(b);
  setN(a, b); setP(b, a);
  setN(a2, an); setP(an, a2);
  setN(b2, a2); setP(a2, b2);
  setN(bp, b2); setP(b2, bp);
  return b2;
}

@inline function pointInTriangle(ax: f64, ay: f64, bx: f64, by: f64, cx: f64, cy: f64, px: f64, py: f64): bool {
  return (cx - px) * (ay - py) >= (ax - px) * (cy - py) &&
         (ax - px) * (by - py) >= (bx - px) * (ay - py) &&
         (bx - px) * (cy - py) >= (cx - px) * (by - py);
}

function zOrder(px: f64, py: f64, minX: f64, minY: f64, invSize: f64): i32 {
  let x = <i32>((px - minX) * invSize), y = <i32>((py - minY) * invSize);
  x = (x | (x << 8)) & 0x00FF00FF; x = (x | (x << 4)) & 0x0F0F0F0F; x = (x | (x << 2)) & 0x33333333; x = (x | (x << 1)) & 0x55555555;
  y = (y | (y << 8)) & 0x00FF00FF; y = (y | (y << 4)) & 0x0F0F0F0F; y = (y | (y << 2)) & 0x33333333; y = (y | (y << 1)) & 0x55555555;
  return x | (y << 1);
}

function filterPoints(start: i32, end: i32): i32 {
  if (start < 0) return start;
  if (end < 0) end = start;
  let p = start, again = false;
  do {
    again = false;
    if (equals(p, N(p)) || area(P(p), p, N(p)) == 0) {
      removeNode(p);
      p = end = P(p);
      if (p == N(p)) break;
      again = true;
    } else p = N(p);
  } while (again || p != end);
  return end;
}

function isEar(ear: i32): bool {
  const a = P(ear), b = ear, c = N(ear);
  if (area(a, b, c) >= 0) return false;
  const ax = X(a), bx = X(b), cx = X(c), ay = Y(a), by = Y(b), cy = Y(c);
  const x0 = ax < bx ? (ax < cx ? ax : cx) : (bx < cx ? bx : cx), y0 = ay < by ? (ay < cy ? ay : cy) : (by < cy ? by : cy),
        x1 = ax > bx ? (ax > cx ? ax : cx) : (bx > cx ? bx : cx), y1 = ay > by ? (ay > cy ? ay : cy) : (by > cy ? by : cy);
  let p = N(c);
  while (p != a) {
    const px = X(p), py = Y(p);
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1 && pointInTriangle(ax, ay, bx, by, cx, cy, px, py) && area(P(p), p, N(p)) >= 0) return false;
    p = N(p);
  }
  return true;
}

function isEarHashed(ear: i32, minX: f64, minY: f64, invSize: f64): bool {
  const a = P(ear), b = ear, c = N(ear);
  if (area(a, b, c) >= 0) return false;
  const ax = X(a), bx = X(b), cx = X(c), ay = Y(a), by = Y(b), cy = Y(c);
  const x0 = ax < bx ? (ax < cx ? ax : cx) : (bx < cx ? bx : cx), y0 = ay < by ? (ay < cy ? ay : cy) : (by < cy ? by : cy),
        x1 = ax > bx ? (ax > cx ? ax : cx) : (bx > cx ? bx : cx), y1 = ay > by ? (ay > cy ? ay : cy) : (by > cy ? by : cy);
  const minZ = zOrder(x0, y0, minX, minY, invSize), maxZ = zOrder(x1, y1, minX, minY, invSize);
  let p = PZ(ear), n = NZn(ear);
  while (p >= 0 && Z(p) >= minZ && n >= 0 && Z(n) <= maxZ) {
    if (X(p) >= x0 && X(p) <= x1 && Y(p) >= y0 && Y(p) <= y1 && p != a && p != c &&
      pointInTriangle(ax, ay, bx, by, cx, cy, X(p), Y(p)) && area(P(p), p, N(p)) >= 0) return false;
    p = PZ(p);
    if (X(n) >= x0 && X(n) <= x1 && Y(n) >= y0 && Y(n) <= y1 && n != a && n != c &&
      pointInTriangle(ax, ay, bx, by, cx, cy, X(n), Y(n)) && area(P(n), n, N(n)) >= 0) return false;
    n = NZn(n);
  }
  while (p >= 0 && Z(p) >= minZ) {
    if (X(p) >= x0 && X(p) <= x1 && Y(p) >= y0 && Y(p) <= y1 && p != a && p != c &&
      pointInTriangle(ax, ay, bx, by, cx, cy, X(p), Y(p)) && area(P(p), p, N(p)) >= 0) return false;
    p = PZ(p);
  }
  while (n >= 0 && Z(n) <= maxZ) {
    if (X(n) >= x0 && X(n) <= x1 && Y(n) >= y0 && Y(n) <= y1 && n != a && n != c &&
      pointInTriangle(ax, ay, bx, by, cx, cy, X(n), Y(n)) && area(P(n), n, N(n)) >= 0) return false;
    n = NZn(n);
  }
  return true;
}

@inline function emitTri(a: i32, b: i32, c: i32): void {
  const t = TRI + (<usize>triCount * 12);
  store<i32>(t, a); store<i32>(t, b, 4); store<i32>(t, c, 8);
  triCount++;
}

function cureLocalIntersections(start: i32): i32 {
  let p = start;
  do {
    const a = P(p), b = N(N(p));
    if (!equals(a, b) && intersects(a, p, N(p), b) && locallyInside(a, b) && locallyInside(b, a)) {
      emitTri(I(a), I(p), I(b));
      removeNode(p);
      removeNode(N(p));
      p = start = b;
    }
    p = N(p);
  } while (p != start);
  return filterPoints(p, -1);
}

function splitEarcut(start: i32, minX: f64, minY: f64, invSize: f64): void {
  let a = start;
  do {
    let b = N(N(a));
    while (b != P(a)) {
      if (I(a) != I(b) && isValidDiagonal(a, b)) {
        if (nCount + 2 > nCap) return; // cannot happen with the scratch sizing below; guards memory anyway
        let c = splitPolygon(a, b);
        a = filterPoints(a, N(a));
        c = filterPoints(c, N(c));
        earcutLinked(a, minX, minY, invSize, 0);
        earcutLinked(c, minX, minY, invSize, 0);
        return;
      }
      b = N(b);
    }
    a = N(a);
  } while (a != start);
}

function indexCurve(start: i32, minX: f64, minY: f64, invSize: f64): void {
  let p = start;
  do {
    if (Z(p) == 0) setZ(p, zOrder(X(p), Y(p), minX, minY, invSize));
    setPZ(p, P(p));
    setNZ(p, N(p));
    p = N(p);
  } while (p != start);
  setNZ(PZ(p), -1);
  setPZ(p, -1);
  sortLinked(p);
}

function sortLinked(list: i32): void {
  let i: i32, p: i32, q: i32, e: i32, tail: i32, numMerges: i32, pSize: i32, qSize: i32, inSize: i32 = 1;
  do {
    p = list; list = -1; tail = -1; numMerges = 0;
    while (p >= 0) {
      numMerges++;
      q = p; pSize = 0;
      for (i = 0; i < inSize; i++) { pSize++; q = NZn(q); if (q < 0) break; }
      qSize = inSize;
      while (pSize > 0 || (qSize > 0 && q >= 0)) {
        if (pSize != 0 && (qSize == 0 || q < 0 || Z(p) <= Z(q))) { e = p; p = NZn(p); pSize--; }
        else { e = q; q = NZn(q); qSize--; }
        if (tail >= 0) setNZ(tail, e); else list = e;
        setPZ(e, tail);
        tail = e;
      }
      p = q;
    }
    setNZ(tail, -1);
    inSize *= 2;
  } while (numMerges > 1);
}

function earcutLinked(ear: i32, minX: f64, minY: f64, invSize: f64, pass: i32): void {
  if (ear < 0) return;
  if (pass == 0 && invSize != 0) indexCurve(ear, minX, minY, invSize);
  let stop = ear, prev: i32, next: i32;
  while (P(ear) != N(ear)) {
    prev = P(ear); next = N(ear);
    if (invSize != 0 ? isEarHashed(ear, minX, minY, invSize) : isEar(ear)) {
      emitTri(I(prev), I(ear), I(next));
      removeNode(ear);
      ear = N(next); stop = N(next);
      continue;
    }
    ear = next;
    if (ear == stop) {
      if (pass == 0) earcutLinked(filterPoints(ear, -1), minX, minY, invSize, 1);
      else if (pass == 1) earcutLinked(cureLocalIntersections(filterPoints(ear, -1)), minX, minY, invSize, 2);
      else if (pass == 2) splitEarcut(ear, minX, minY, invSize);
      break;
    }
  }
}

/** Triangulates RING[0..k) into TRI; returns the triangle count. */
function earcut(k: i32): i32 {
  nCount = 0; triCount = 0;
  // linkedList(data, 0, len, 2, clockwise = true)
  let sum: f64 = 0;
  for (let i = 0, j = k - 1; i < k; j = i, i++) sum += (rx(j) - rx(i)) * (rz(i) + rz(j));
  let last = -1;
  if (sum > 0) { for (let i = 0; i < k; i++) last = insertNode(i, rx(i), rz(i), last); }
  else { for (let i = k - 1; i >= 0; i--) last = insertNode(i, rx(i), rz(i), last); }
  if (last >= 0 && equals(last, N(last))) { removeNode(last); last = N(last); }
  if (last < 0 || N(last) == P(last)) return 0;
  let minX: f64 = 0, minY: f64 = 0, invSize: f64 = 0;
  if (k > 80) {
    minX = rx(0); let maxX = minX; minY = rz(0); let maxY = minY;
    for (let i = 1; i < k; i++) {
      const x = rx(i), y = rz(i);
      if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y;
    }
    invSize = max<f64>(maxX - minX, maxY - minY);
    invSize = invSize != 0 ? 32767 / invSize : 0;
  }
  earcutLinked(last, minX, minY, invSize, 0);
  return triCount;
}

/** Triangulates the f32 ring (x,z pairs) at ptr with k vertices, for tests; triangles at the returned pointer. */
export function triangulate(ptr: usize, k: i32): i32 {
  const save = RING; RING = ptr;
  const scratch = a16(ptr + (<usize>k << 3));
  setupEarcut(scratch, k);
  const t = earcut(k);
  RING = save;
  dset(10, t); dset(11, <u32>TRI);
  return t;
}

function setupEarcut(at: usize, kmax: i32): usize {
  nCap = kmax * 8 + 32;
  const c = <usize>nCap;
  NI = at; NX = a16(NI + c * 4); NY = NX + c * 8; NP = NY + c * 8; NN = NP + c * 4; NZ = NN + c * 4; NPZ = NZ + c * 4; NNZ = NPZ + c * 4;
  TRI = a16(NNZ + c * 4);
  ETOP = a16(TRI + c * 12);
  const end = a16(ETOP + <usize>kmax * 8);
  ensure(end);
  return end;
}

// ---------------------------------------------------------------- variants: unfinished and collapsed buildings
// A small deterministic random stream (mulberry32, as main.js wr()) seeded from the building id.
let rs: u32 = 0;
function rnd(): f64 {
  rs += 0x6D2B79F5;
  let t: u32 = (rs ^ (rs >>> 15)) * (1 | rs);
  t = (t + ((t ^ (t >>> 7)) * (61 | t))) ^ t;
  return <f64>(t ^ (t >>> 14)) / 4294967296.0;
}

function storeysOf(h: f64, st: u32): i32 { return st > 0 ? <i32>st : max<i32>(1, <i32>floor<f64>(h / 3.2 + 0.5)); }

/** 0 normal, 1 unfinished (about 6% of 3+ storeys), 2 collapsed (3% of 2-8 storeys, 1% taller); never mosques or sheds. */
function pickVariant(id: u32, fl: u32, st: u32, h: f64): u32 {
  if ((fl & 3) != 0) return 0;
  const F = storeysOf(h, st);
  rs = id ^ 0x5bd1e995;
  const r = rnd();
  if (F >= 3 && r < 0.06) return 1;
  if (F >= 2 && r >= 0.9 && r < 0.9 + (F <= 8 ? 0.03 : 0.01)) return 2;
  return 0;
}

// a vertical quad in the roof group (double-sided material)
function vquad(px: f64, pz: f64, qx: f64, qz: f64, y0: f64, y1: f64, r: f64, g: f64, b: f64): void {
  rv(px, y0, pz, r, g, b); rv(qx, y0, qz, r, g, b); rv(qx, y1, qz, r, g, b);
  rv(px, y0, pz, r, g, b); rv(qx, y1, qz, r, g, b); rv(px, y1, pz, r, g, b);
}

// a triangle in the roof group, wound so its computed normal points up
function triUp(ax: f64, ay: f64, az: f64, bx: f64, by: f64, bz: f64, cx: f64, cy: f64, cz: f64,
               ar: f64, ag: f64, ab: f64, br: f64, bg: f64, bb: f64, cr: f64, cg: f64, cbl: f64): void {
  if ((cz - bz) * (ax - bx) - (cx - bx) * (az - bz) < 0) {
    rv(ax, ay, az, ar, ag, ab); rv(cx, cy, cz, cr, cg, cbl); rv(bx, by, bz, br, bg, bb);
  } else {
    rv(ax, ay, az, ar, ag, ab); rv(bx, by, bz, br, bg, bb); rv(cx, cy, cz, cr, cg, cbl);
  }
}

// oriented box: centre c, half-axes A, B, T; faces is a bit mask of +A -A +B -B +T -T (2 triangles each)
function obox(cx: f64, cy: f64, cz: f64, ax: f64, ay: f64, az: f64, bx: f64, by: f64, bz: f64, tx: f64, ty: f64, tz: f64, r: f64, g: f64, b: f64, faces: i32): void {
  for (let f = 0; f < 6; f++) {
    if (((faces >> f) & 1) == 0) continue;
    // face f: axis (0 A, 1 B, 2 T) and sign; the other two axes span it
    const ax3 = f >> 1, sg: f64 = (f & 1) == 0 ? 1 : -1;
    for (let q = 0; q < 6; q++) {
      const corner = q == 0 || q == 3 ? 0 : q == 1 ? 1 : q == 2 || q == 4 ? 2 : 3;
      const s1: f64 = corner == 1 || corner == 2 ? 1 : -1, s2: f64 = corner >= 2 ? sg : -sg;
      let x = cx, y = cy, z = cz;
      if (ax3 == 0) { x += ax * sg + bx * s1 + tx * s2; y += ay * sg + by * s1 + ty * s2; z += az * sg + bz * s1 + tz * s2; }
      else if (ax3 == 1) { x += bx * sg + tx * s1 + ax * s2; y += by * sg + ty * s1 + ay * s2; z += bz * sg + tz * s1 + az * s2; }
      else { x += tx * sg + ax * s1 + bx * s2; y += ty * sg + ay * s1 + by * s2; z += tz * sg + az * s1 + bz * s2; }
      rv(x, y, z, r, g, b);
    }
  }
}

@inline function enx(i: i32, k: i32): f64 { const j = i + 1 == k ? 0 : i + 1, dx = rx(j) - rx(i), dz = rz(j) - rz(i); let l = sqrt<f64>(dx * dx + dz * dz); if (l == 0) l = 1; return -dz / l; }
@inline function enz(i: i32, k: i32): f64 { const j = i + 1 == k ? 0 : i + 1, dx = rx(j) - rx(i), dz = rz(j) - rz(i); let l = sqrt<f64>(dx * dx + dz * dz); if (l == 0) l = 1; return dx / l; }
@inline function elen(i: i32, k: i32): f64 { const j = i + 1 == k ? 0 : i + 1, dx = rx(j) - rx(i), dz = rz(j) - rz(i); return sqrt<f64>(dx * dx + dz * dz); }

function longestEdge(k: i32): i32 {
  let best = 0, bl: f64 = -1;
  for (let i = 0; i < k; i++) { const l = elen(i, k); if (l > bl) { bl = l; best = i; } }
  return best;
}

function slabTop(nt: i32, y: f64, r: f64, g: f64, b: f64): void {
  for (let t = 0; t < nt; t++) {
    const tp = TRI + <usize>t * 12;
    pushTriUp(load<i32>(tp), load<i32>(tp, 4), load<i32>(tp, 8), y, r, g, b);
  }
}

// a 0.35 m square column drawn as two crossed quads along its diagonals (4 triangles, double-sided material)
function column(cx: f64, cz: f64, ex: f64, ez: f64, y0: f64, y1: f64, r: f64, g: f64, b: f64): void {
  const hw: f64 = 0.175, ax = (ex - ez) * hw, az = (ez + ex) * hw, bx = (ex + ez) * hw, bz = (ez - ex) * hw;
  vquad(cx - ax, cz - az, cx + ax, cz + az, y0, y1, r, g, b);
  vquad(cx - bx, cz - bz, cx + bx, cz + bz, y0, y1, r, g, b);
}

const MAXCOL: i32 = 12;

function addUnfinished(k: i32, nt: i32, h: f64, hf: f64, U: i32): void {
  const sH = (h - hf) / <f64>U;
  const cr = col(C_CONC), cg = col(C_CONC + 1), cb = col(C_CONC + 2);
  const rr = col(C_REBAR), rg = col(C_REBAR + 1), rb = col(C_REBAR + 2);
  // slabs: top faces at every storey (the first one is the finished part's roof), 0.2 m edge bands above it
  for (let i = 0; i <= U; i++) {
    const y = i == U ? h : hf + sH * <f64>i, sh = 1.0 - 0.04 * <f64>i;
    slabTop(nt, y, cr * sh, cg * sh, cb * sh);
    if (i > 0) for (let e = 0; e < k; e++) { const j = e + 1 == k ? 0 : e + 1; vquad(rx(e), rz(e), rx(j), rz(j), y - 0.2, y, cr * .82, cg * .82, cb * .82); }
  }
  // columns at the corners (at most 8) and mid-way along edges over 9 m, each with a rebar stub on top
  const step = k <= 8 ? 1 : (k + 7) / 8;
  let nc = 0;
  for (let i = 0; i < k && nc < MAXCOL; i++) {
    const ip = i == 0 ? k - 1 : i - 1;
    const ex0 = enz(i, k), ez0 = -enx(i, k); // direction of edge i
    if (i % step == 0) {
      let inx = -(enx(ip, k) + enx(i, k)), inz = -(enz(ip, k) + enz(i, k));
      const l = sqrt<f64>(inx * inx + inz * inz);
      if (l < 1e-6) { inx = -enx(i, k); inz = -enz(i, k); } else { inx /= l; inz /= l; }
      const cx = rx(i) + inx * 0.25, cz = rz(i) + inz * 0.25;
      column(cx, cz, ex0, ez0, hf, h, cr * .9, cg * .9, cb * .9);
      if ((nc & 1) == 0) vquad(cx - (ex0 - ez0) * 0.025, cz - (ez0 + ex0) * 0.025, cx + (ex0 - ez0) * 0.025, cz + (ez0 + ex0) * 0.025, h, h + 0.8 + 0.4 * rnd(), rr, rg, rb);
      nc++;
    }
    if (elen(i, k) > 12 && nc < MAXCOL) {
      const j = i + 1 == k ? 0 : i + 1;
      const cx = (rx(i) + rx(j)) * 0.5 - enx(i, k) * 0.25, cz = (rz(i) + rz(j)) * 0.5 - enz(i, k) * 0.25;
      column(cx, cz, ex0, ez0, hf, h, cr * .9, cg * .9, cb * .9);
      if ((nc & 1) == 0) vquad(cx - (ex0 - ez0) * 0.025, cz - (ez0 + ex0) * 0.025, cx + (ex0 - ez0) * 0.025, cz + (ez0 + ex0) * 0.025, h, h + 0.8 + 0.4 * rnd(), rr, rg, rb);
      nc++;
    }
  }
  // partial red-brick infill on some bays of the lowest unfinished storey
  for (let e = 0; e < k; e++) {
    const j = e + 1 == k ? 0 : e + 1, r = rnd(), f = rnd();
    if (r < 0.35 && elen(e, k) > 1.5) {
      const s = 0.85 + 0.2 * f;
      vquad(rx(e), rz(e), rx(j), rz(j), hf, hf + (sH - 0.2) * (0.35 + 0.65 * f), col(C_BRICK) * s, col(C_BRICK + 1) * s, col(C_BRICK + 2) * s);
    }
  }
  // three bamboo scaffolding poles in front of the longest face
  if (U >= 2) {
    const e = longestEdge(k), j = e + 1 == k ? 0 : e + 1, nx = enx(e, k), nz = enz(e, k);
    for (let p = 0; p < 3; p++) {
      const t = 0.15 + 0.35 * <f64>p;
      const cx = rx(e) + (rx(j) - rx(e)) * t + nx * 0.8, cz = rz(e) + (rz(j) - rz(e)) * t + nz * 0.8;
      vquad(cx - nz * 0.05, cz + nx * 0.05, cx + nz * 0.05, cz - nx * 0.05, 0, h + 1.0, col(C_BAMBOO), col(C_BAMBOO + 1), col(C_BAMBOO + 2));
    }
  }
}

// a loose chunk: a squashed three-sided pyramid (3 triangles)
function chunk(x: f64, z: f64, s: f64, c: i32): void {
  const sh = 0.75 + 0.3 * rnd(), r = col(c) * sh, g = col(c + 1) * sh, b = col(c + 2) * sh;
  const a0 = s * (0.7 + 0.6 * rnd()), a1 = s * (0.7 + 0.6 * rnd()), a2 = s * (0.7 + 0.6 * rnd());
  const p0x = x + a0, p0z = z, p1x = x - 0.5 * a1, p1z = z + 0.8660254037844386 * a1, p2x = x - 0.5 * a2, p2z = z - 0.8660254037844386 * a2;
  const tx = x + (rnd() - 0.5) * s * 0.6, tz = z + (rnd() - 0.5) * s * 0.6, ty = s * (0.5 + 0.5 * rnd());
  const dr = r * .8, dg = g * .8, db = b * .8;
  triUp(p0x, 0, p0z, p1x, 0, p1z, tx, ty, tz, dr, dg, db, dr, dg, db, r, g, b);
  triUp(p1x, 0, p1z, p2x, 0, p2z, tx, ty, tz, dr, dg, db, dr, dg, db, r, g, b);
  triUp(p2x, 0, p2z, p0x, 0, p0z, tx, ty, tz, dr, dg, db, dr, dg, db, r, g, b);
}

// a low rubble mound along edge e: a lumpy ramp from the wall (0.5-2 m up) to the ground 2-4 m out, plus two chunks
function rubble(e: i32, k: i32): void {
  const j = e + 1 == k ? 0 : e + 1, px = rx(e), pz = rz(e), qx = rx(j), qz = rz(j), len = elen(e, k), nx = enx(e, k), nz = enz(e, k);
  const m = max<i32>(2, min<i32>(4, <i32>floor<f64>(len / 2.5)));
  let wx: f64 = 0, wy: f64 = 0, wz: f64 = 0, ox: f64 = 0, oz: f64 = 0;
  let wr: f64 = 0, wg: f64 = 0, wb: f64 = 0, or: f64 = 0, og: f64 = 0, ob: f64 = 0;
  for (let s = 0; s <= m; s++) {
    const t = 0.04 + 0.92 * <f64>s / <f64>m, prof = 4 * t * (1 - t);
    const bx = px + (qx - px) * t, bz = pz + (qz - pz) * t;
    const hw = (0.5 + 1.5 * rnd()) * (0.35 + 0.65 * prof) + 0.1, ro = (2 + 2 * rnd()) * (0.45 + 0.55 * prof);
    const Wx = bx + nx * 0.02, Wz = bz + nz * 0.02, Ox = bx + nx * ro, Oz = bz + nz * ro;
    let c = rnd() < 0.45 ? C_BRICK : C_RUBL, sh = 0.75 + 0.3 * rnd();
    const Wr = col(c) * sh, Wg = col(c + 1) * sh, Wb = col(c + 2) * sh;
    c = rnd() < 0.3 ? C_BRICK : C_CDARK; sh = 0.8 + 0.3 * rnd();
    const Or = col(c) * sh, Og = col(c + 1) * sh, Ob = col(c + 2) * sh;
    if (s > 0) {
      triUp(wx, wy, wz, Wx, hw, Wz, ox, 0.02, oz, wr, wg, wb, Wr, Wg, Wb, or, og, ob);
      triUp(ox, 0.02, oz, Wx, hw, Wz, Ox, 0.02, Oz, or, og, ob, Wr, Wg, Wb, Or, Og, Ob);
    }
    wx = Wx; wy = hw; wz = Wz; ox = Ox; oz = Oz;
    wr = Wr; wg = Wg; wb = Wb; or = Or; og = Og; ob = Ob;
  }
  for (let c = 0; c < 1; c++) {
    const t = 0.2 + 0.6 * rnd(), out = 0.8 + 1.6 * rnd(), s = 0.35 + 0.5 * rnd(), cc = rnd() < 0.5 ? C_BRICK : C_CONC;
    chunk(px + (qx - px) * t + nx * out, pz + (qz - pz) * t + nz * out, s, cc);
  }
}

function addCollapsed(k: i32, nt: i32, minx: f64, maxx: f64, minz: f64, maxz: f64): void {
  // debris floor inside the shell
  let lowTop: f64 = 1e9;
  for (let e = 0; e < k; e++) lowTop = min<f64>(lowTop, load<f64>(ETOP + (<usize>e << 3)));
  const dk = C_CDARK;
  slabTop(nt, max<f64>(0.5, lowTop * 0.3), col(dk) * .9, col(dk + 1) * .9, col(dk + 2) * .9);
  // one or two pancaked slabs hanging from the broken top into the shell (top, sides and low end: 8 triangles)
  const le = longestEdge(k), two = rnd() < 0.3;
  const nsl = two ? 2 : 1;
  for (let s = 0; s < nsl; s++) {
    let e = le;
    if (s == 1) { e = <i32>floor<f64>(rnd() * <f64>k); if (e >= k) e = k - 1; if (e == le) e = (le + k / 2) % k; }
    const j = e + 1 == k ? 0 : e + 1, len = elen(e, k);
    const d = 0.45 + 0.5 * rnd(), at = 0.5 + (rnd() - 0.5) * 0.3;
    if (len < 2) continue;
    const nx = enx(e, k), nz = enz(e, k), ex = nz, ez = -nx;
    const sl = sqrt<f64>(1 + d * d), dx = -nx / sl, dy = -d / sl, dz = -nz / sl;
    const hy = load<f64>(ETOP + (<usize>e << 3)) - 0.25;
    let L = max<f64>(2, min<f64>(6, min<f64>(maxx - minx, maxz - minz) * 0.45));
    if (hy + dy * L < 0.4) L = (hy - 0.4) / -dy;
    if (L < 1) continue;
    const W = min<f64>(len * 0.7, 8) * 0.5;
    const hx = rx(e) + (rx(j) - rx(e)) * at - nx * 0.2, hz = rz(e) + (rz(j) - rz(e)) * at - nz * 0.2;
    const tx = -ez * dy, ty = ez * dx - ex * dz, tz = ex * dy; // e x dir, unit
    const sh = 0.85 + 0.1 * <f64>s;
    obox(hx + dx * L * 0.5, hy + dy * L * 0.5, hz + dz * L * 0.5, ex * W, 0, ez * W, dx * L * 0.5, dy * L * 0.5, dz * L * 0.5,
         tx * 0.12, ty * 0.12, tz * 0.12, col(C_CONC) * sh, col(C_CONC + 1) * sh, col(C_CONC + 2) * sh, 23);
  }
  // rubble on the longest side, and sometimes a second side
  rubble(le, k);
  if (rnd() < 0.4) {
    let e = <i32>floor<f64>(rnd() * <f64>k); if (e >= k) e = k - 1;
    if (e != le && elen(e, k) > 3) rubble(e, k);
  }
}

// ---------------------------------------------------------------- the tile
function setGroup(g: i32, at: usize, cnt: i32, uv: bool): usize {
  const c = <usize>cnt;
  const p = at, n = p + c * 12, u = n + c * 12, cc = uv ? u + c * 8 : u;
  if (g == 0) { gP0 = p; gN0 = n; gU0 = u; gC0 = cc; gK0 = 0; }
  else if (g == 1) { gP1 = p; gN1 = n; gU1 = u; gC1 = cc; gK1 = 0; }
  else if (g == 2) { gP2 = p; gN2 = n; gU2 = u; gC2 = cc; gK2 = 0; }
  else if (g == 3) { gP3 = p; gN3 = n; gC3 = cc; gK3 = 0; }
  else { gP4 = p; gN4 = n; gU4 = u; gC4 = cc; gK4 = 0; }
  return a16(cc + c * 12);
}

export const F_MASK: i32 = 1, F_MESH: i32 = 2, F_NOVARIANTS: i32 = 4;

/**
 * Decodes the tile at IN (len bytes; a skip mask follows it when flags & F_MASK) and, with F_MESH, builds all geometry.
 * F_NOVARIANTS turns the unfinished/collapsed variants off (tests compare against the old buildTile with it).
 * Returns the building count, or -1 bad magic, -2 truncated.
 */
export function build(len: i32, flags: i32): i32 {
  const hasMask = (flags & F_MASK) != 0, wantMesh = (flags & F_MESH) != 0, variants = (flags & F_NOVARIANTS) == 0;
  const inp = IN, end = IN + <usize>len;
  for (let s = 0; s < 256; s++) dset(s, 0);
  if (len < 16 || load<u32>(inp) != MAGIC) { dset(0, <u32>-1); return -1; }
  const n = <i32>load<u32>(inp, 4);
  const x0 = <f64>load<f32>(inp, 8), z0 = <f64>load<f32>(inp, 12);
  const MASK = end;
  let dyn = a16(MASK + (hasMask ? <usize>n : 0));
  // pass 1: record offsets, vertex total
  const REC = dyn; dyn = a16(REC + <usize>n * 4);
  ensure(dyn);
  let p = inp + 16, K = 0, kmax = 3;
  for (let b = 0; b < n; b++) {
    if (p + 10 > end) { dset(0, <u32>-2); return -2; }
    const k = <i32>load<u16>(p, 8);
    store<u32>(REC + (<usize>b << 2), <u32>(p - inp));
    p += 10 + <usize>k * 4;
    if (p > end || k < 3) { dset(0, <u32>-2); return -2; }
    K += k; if (k > kmax) kmax = k;
  }
  const RINGS = dyn; dyn = a16(RINGS + <usize>K * 8);
  const ROFF = dyn; dyn = a16(ROFF + <usize>(n + 1) * 4);
  const META = dyn; dyn = a16(META + <usize>n * 56);
  const IDS = dyn; dyn = a16(IDS + <usize>n * 4);
  const INFO = dyn; dyn = a16(INFO + <usize>n * 4);
  ensure(dyn);
  // pass 2: decode rings (clockwise, world metres as f32), bounds, centroid, variant
  let vo = 0;
  for (let b = 0; b < n; b++) {
    const rp = inp + <usize>load<u32>(REC + (<usize>b << 2));
    const hd = load<u16>(rp), fl = <u32>load<u8>(rp, 2), st = <u32>load<u8>(rp, 3), id = load<u32>(rp, 4), k = <i32>load<u16>(rp, 8);
    const vp = rp + 10;
    let ar: f64 = 0;
    for (let i = 0; i < k; i++) {
      const j = i + 1 == k ? 0 : i + 1;
      ar += <f64>load<i16>(vp + (<usize>i << 2)) * <f64>load<i16>(vp + (<usize>j << 2), 2) - <f64>load<i16>(vp + (<usize>j << 2)) * <f64>load<i16>(vp + (<usize>i << 2), 2);
    }
    const rev = ar > 0;
    // bounds and centroid from the unrounded f64 coordinates in record order (as main.js did from dhaka.json)
    let minx: f64 = 1e9, maxx: f64 = -1e9, minz: f64 = 1e9, maxz: f64 = -1e9, cx: f64 = 0, cz: f64 = 0;
    for (let i = 0; i < k; i++) {
      const x = x0 + <f64>load<i16>(vp + (<usize>i << 2)) / 10, z = z0 + <f64>load<i16>(vp + (<usize>i << 2), 2) / 10;
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (z < minz) minz = z; if (z > maxz) maxz = z;
      cx += x; cz += z;
    }
    store<u32>(ROFF + (<usize>b << 2), <u32>vo);
    for (let i = 0; i < k; i++) {
      const s = rev ? k - 1 - i : i;
      const o = RINGS + (<usize>(vo + i) << 3);
      store<f32>(o, <f32>(x0 + <f64>load<i16>(vp + (<usize>s << 2)) / 10)); store<f32>(o, <f32>(z0 + <f64>load<i16>(vp + (<usize>s << 2), 2) / 10), 4);
    }
    const h = <f64>hd / 10;
    const m = META + <usize>b * 56;
    store<f64>(m, minx); store<f64>(m, maxx, 8); store<f64>(m, minz, 16); store<f64>(m, maxz, 24);
    store<f64>(m, cx / <f64>k, 32); store<f64>(m, cz / <f64>k, 40); store<f64>(m, h, 48);
    store<u32>(IDS + (<usize>b << 2), id);
    const v = variants ? pickVariant(id, fl, st, h) : 0;
    store<u32>(INFO + (<usize>b << 2), fl | (st << 8) | (v << 16));
    vo += k;
  }
  store<u32>(ROFF + (<usize>n << 2), <u32>vo);
  dset(0, <u32>n); dset(1, <u32>n); dset(2, <u32>K); dset(3, <u32>RINGS); dset(4, <u32>ROFF); dset(5, <u32>META);
  dset(6, <u32>IDS); dset(7, <u32>INFO); dset(8, reinterpret<u32>(<f32>x0)); dset(9, reinterpret<u32>(<f32>z0));
  if (!wantMesh) return n;

  // pass 3: vertex capacity per group (exact for normal walls, upper bounds otherwise)
  const CYLV = nCyl / 3, DOMEV = nDome / 3, CONEV = nCone / 3;
  let c0 = 0, c1 = 0, c2 = 0, c3 = 0, c4 = 0;
  for (let b = 0; b < n; b++) {
    if (hasMask && load<u8>(MASK + <usize>b) != 0) continue;
    const k = <i32>(load<u32>(ROFF + (<usize>(b + 1) << 2)) - load<u32>(ROFF + (<usize>b << 2)));
    const h = load<f64>(META + <usize>b * 56, 48), info = load<u32>(INFO + (<usize>b << 2)), id = load<u32>(IDS + (<usize>b << 2));
    const mosque = (info & 1) != 0, shed = (info & 2) != 0, v = info >> 16;
    let w = 0, s = 0;
    if (v == 2) { w = 18 * k; c3 += 21 * k + 200; }
    else {
      if (shed) w = 6 * k;
      else if (h > 3.6) { if (mosque) w = 12 * k; else { w = 6 * k; s = 6 * k; } }
      else s = 6 * k;
      if (v == 1) c3 += 45 * k + 18 * MAXCOL + 18;
      else c3 += 3 * k + (h > 6 ? 6 * k : 0) + 72 + (mosque ? 5 * CYLV + DOMEV + CONEV : 0);
    }
    if ((id & 1) == 0) c0 += w; else c1 += w;
    c2 += s;
    if (v == 0 && !mosque && h > 14 && id % 9 == 0) { c3 += 6 + 72; c4 += 6; }
  }
  dyn = setupEarcut(dyn, kmax);
  dyn = setGroup(0, dyn, c0, true);
  dyn = setGroup(1, dyn, c1, true);
  dyn = setGroup(2, dyn, c2, true);
  dyn = setGroup(3, dyn, c3, false);
  dyn = setGroup(4, dyn, c4, true);
  ensure(dyn);

  // pass 4: geometry, building by building, in main.js buildTile() order
  let roofTris = 0;
  for (let b = 0; b < n; b++) {
    if (hasMask && load<u8>(MASK + <usize>b) != 0) continue;
    const r0 = <i32>load<u32>(ROFF + (<usize>b << 2));
    const k = <i32>load<u32>(ROFF + (<usize>(b + 1) << 2)) - r0;
    RING = RINGS + (<usize>r0 << 3);
    const m = META + <usize>b * 56;
    const minx = load<f64>(m), maxx = load<f64>(m, 8), minz = load<f64>(m, 16), maxz = load<f64>(m, 24), cx = load<f64>(m, 32), cz = load<f64>(m, 40), h = load<f64>(m, 48);
    const info = load<u32>(INFO + (<usize>b << 2)), id = load<u32>(IDS + (<usize>b << 2));
    const mosque = (info & 1) != 0, shed = (info & 2) != 0, v = info >> 16;
    const WT: i32 = <i32>(id & 1);
    let cr: f64, cg: f64, cbl: f64;
    if (mosque) { cr = col(C_MOSQUE); cg = col(C_MOSQUE + 1); cbl = col(C_MOSQUE + 2); }
    else {
      const ci = <i32>((id * 2654435761) % 12), sh = 0.9 + <f64>((<u64>id * 40503) % 19) / 100;
      cr = col(ci * 3) * sh; cg = col(ci * 3 + 1) * sh; cbl = col(ci * 3 + 2) * sh;
    }
    const shop = <f64>((<u64>id * 7) % 8);
    // variant set-up: the unfinished building's finished height, the collapsed building's random stream
    let hw = h, U = 0;
    if (v != 0) rs = id ^ 0xa511e9b3;
    if (v == 1) {
      const F = storeysOf(h, (info >> 8) & 255);
      const r = rnd(); // 1-4 unfinished storeys, mostly 1 or 2
      U = min<i32>(1 + <i32>floor<f64>(r * r * 4), F - 1);
      hw = h * <f64>(F - U) / <f64>F;
    }
    let u: f64 = 0;
    for (let i = 0; i < k; i++) {
      const j = i + 1 == k ? 0 : i + 1;
      const px = rx(i), pz = rz(i), qx = rx(j), qz = rz(j);
      const dx = qx - px, dz = qz - pz;
      let len = sqrt<f64>(dx * dx + dz * dz); if (len == 0) len = 1;
      const nx = -(qz - pz) / len, nz = (qx - px) / len;
      if (v == 2) { // broken walls: 1-3 segments per edge, each keeping 30-70% of the height, a jagged dark band on top
        const ns = len > 14 ? 3 : len > 7 ? 2 : 1;
        let low: f64 = 1e9;
        for (let s = 0; s < ns; s++) {
          const t0 = <f64>s / <f64>ns, t1 = <f64>(s + 1) / <f64>ns;
          const ax = px + dx * t0, az = pz + dz * t0, bx = px + dx * t1, bz = pz + dz * t1;
          const ya = h * (1 - (0.3 + 0.4 * rnd())), yb = h * (1 - (0.3 + 0.4 * rnd()));
          quadT(WT, ax, az, bx, bz, ya, yb, (u + t0 * len) / 16, (u + t1 * len) / 16, nx, nz, cr, cg, cbl, 0.72, 0.42);
          if (ya < low) low = ya; if (yb < low) low = yb;
        }
        store<f64>(ETOP + (<usize>i << 3), low);
        u += len;
        continue;
      }
      const su0 = shop / 8 + u / 48, su1 = su0 + len / 48;
      if (shed) quad(WT, px, pz, qx, qz, 0, h, u / 16, (u + len) / 16, 0, h / 12.8, nx, nz, cr, cg, cbl, 0.6, 0.9);
      else if (hw > 3.6) {
        if (mosque) quad(WT, px, pz, qx, qz, 0, 3.2, u / 16, (u + len) / 16, 0, 0.25, nx, nz, cr, cg, cbl, 0.6, 0.9);
        else quad(2, px, pz, qx, qz, 0, 3.2, su0, su1, 0, 1, nx, nz, 1, 1, 1, 0.5, 1);
        quad(WT, px, pz, qx, qz, 3.2, hw, u / 16, (u + len) / 16, 0.25, hw / 12.8, nx, nz, cr, cg, cbl, 0.88, 1.04);
      } else quad(2, px, pz, qx, qz, 0, hw, su0, su1, 0, hw / 3.2, nx, nz, 1, 1, 1, 0.5, 1);
      if (v == 0 && h > 6) { // parapet
        const pr = cr * .95, pg = cg * .95, pb = cbl * .95;
        rv(px, h, pz, pr, pg, pb); rv(qx, h, qz, pr, pg, pb); rv(qx, h + 0.9, qz, pr, pg, pb);
        rv(px, h, pz, pr, pg, pb); rv(qx, h + 0.9, qz, pr, pg, pb); rv(px, h + 0.9, pz, pr, pg, pb);
      }
      u += len;
    }
    // roof
    let kk = k;
    if (kk > 2 && rx(kk - 1) == rx(0) && rz(kk - 1) == rz(0)) kk--; // ShapeUtils removeDupEndPts
    const nt = earcut(kk);
    roofTris += nt;
    if (v == 1) { addUnfinished(k, nt, h, hw, U); continue; }
    if (v == 2) { addCollapsed(k, nt, minx, maxx, minz, maxz); continue; }
    slabTop(nt, h, cr * .72, cg * .7, cbl * .68);
    if (h > 6 && maxx - minx > 9 && maxz - minz > 9 && inPoly(cx, cz, k)) { // stair room + black water tank
      addBox(cx, h, cz, 2.6, 2.5, 2.6, cr * .9, cg * .9, cbl * .9);
      if (inPoly(cx + 2.3, cz, k)) addBox(cx + 2.3, h, cz, 1.1, 1.3, 1.1, col(C_TANK), col(C_TANK + 1), col(C_TANK + 2));
    }
    if (mosque) addMosque(k, minx, maxx, minz, maxz, cx, cz, h, id);
    else if (h > 14 && id % 9 == 0) addBillboard(k, h, id);
  }
  dset(10, <u32>roofTris);

  // roof normals: per-face, as BufferGeometry.computeVertexNormals() + normalizeNormals() on a non-indexed mesh
  for (let v = 0; v < gK3; v += 3) {
    const a = gP3 + <usize>v * 12;
    const ax = <f64>load<f32>(a), ay = <f64>load<f32>(a, 4), az = <f64>load<f32>(a, 8);
    const bx = <f64>load<f32>(a, 12), by = <f64>load<f32>(a, 16), bz = <f64>load<f32>(a, 20);
    const qx = <f64>load<f32>(a, 24), qy = <f64>load<f32>(a, 28), qz = <f64>load<f32>(a, 32);
    const cbx = qx - bx, cby = qy - by, cbz = qz - bz, abx = ax - bx, aby = ay - by, abz = az - bz;
    // cross, stored to f32 first (setXYZ), then normalised from the f32 values
    const nx = <f64><f32>(cby * abz - cbz * aby), ny = <f64><f32>(cbz * abx - cbx * abz), nz = <f64><f32>(cbx * aby - cby * abx);
    let l = sqrt<f64>(nx * nx + ny * ny + nz * nz); if (l == 0) l = 1;
    const s = 1 / l;
    const o = gN3 + <usize>v * 12;
    put3(o, nx * s, ny * s, nz * s); put3(o + 12, nx * s, ny * s, nz * s); put3(o + 24, nx * s, ny * s, nz * s);
  }
  // descriptor
  for (let g = 0; g < 5; g++) {
    const base = 16 + g * 16, cnt = gK(g), P0 = gP(g);
    dset(base, <u32>cnt); dset(base + 1, <u32>P0); dset(base + 2, <u32>gN(g)); dset(base + 3, <u32>gU(g)); dset(base + 4, <u32>gC(g));
    let mnx: f32 = Infinity, mny: f32 = Infinity, mnz: f32 = Infinity, mxx: f32 = -Infinity, mxy: f32 = -Infinity, mxz: f32 = -Infinity;
    for (let q = 0; q < cnt; q++) {
      const o = P0 + <usize>q * 12, x = load<f32>(o), y = load<f32>(o, 4), z = load<f32>(o, 8);
      if (x < mnx) mnx = x; if (x > mxx) mxx = x; if (y < mny) mny = y; if (y > mxy) mxy = y; if (z < mnz) mnz = z; if (z > mxz) mxz = z;
    }
    dset(base + 5, reinterpret<u32>(mnx)); dset(base + 6, reinterpret<u32>(mny)); dset(base + 7, reinterpret<u32>(mnz));
    dset(base + 8, reinterpret<u32>(mxx)); dset(base + 9, reinterpret<u32>(mxy)); dset(base + 10, reinterpret<u32>(mxz));
  }
  return n;
}

function addMosque(k: i32, minx: f64, maxx: f64, minz: f64, maxz: f64, cx: f64, cz: f64, h: f64, id: u32): void {
  const r = max<f64>(1.8, min<f64>(9, min<f64>(maxx - minx, maxz - minz) * 0.28));
  const domeC = id % 3 == 0 ? C_DOMEG : C_WHITE;
  if (inPoly(cx, cz, k)) {
    addArr(tCyl, nCyl, cx, h, cz, r * 0.9, r * 0.35, r * 0.9, C_TRIM);
    addArr(tDome, nDome, cx, h + r * 0.35, cz, r, r * 1.05, r, domeC);
    addArr(tCyl, nCyl, cx, h + r * 1.38, cz, 0.07, 1.4, 0.07, C_GOLD);
  }
  let mx = rx(0), mz = rz(0);
  const dx = cx - mx, dz = cz - mz;
  let dl = sqrt<f64>(dx * dx + dz * dz); if (dl == 0) dl = 1;
  mx += dx / dl * min<f64>(2, dl * 0.4); mz += dz / dl * min<f64>(2, dl * 0.4);
  const H = h + 10 + r * 1.5;
  addArr(tCyl, nCyl, mx, 0, mz, 0.9, H, 0.9, C_WHITE); addArr(tCyl, nCyl, mx, H * 0.72, mz, 1.3, 0.35, 1.3, C_TRIM);
  addArr(tCyl, nCyl, mx, H, mz, 1.1, 0.3, 1.1, C_TRIM); addArr(tCone, nCone, mx, H + 0.3, mz, 1.0, 2.8, 1.0, domeC);
}

function addBillboard(n: i32, h: f64, id: u32): void {
  let best = -1, bl: f64 = 0;
  for (let i = 0; i < n; i++) {
    const j = i + 1 == n ? 0 : i + 1, dx = rx(j) - rx(i), dz = rz(j) - rz(i), l = sqrt<f64>(dx * dx + dz * dz);
    if (l > bl) { bl = l; best = i; }
  }
  if (bl < 10) return;
  const j = best + 1 == n ? 0 : best + 1, px = rx(best), pz = rz(best), qx = rx(j), qz = rz(j);
  const ex = (qx - px) / bl, ez = (qz - pz) / bl, nx = -ez, nz = ex;
  const mx = (px + qx) / 2 - nx * 1.6, mz = (pz + qz) / 2 - nz * 1.6, y0 = h + 2.2, y1 = y0 + 3.6, W2: f64 = 4.1, kk = <f64>((id >> 3) % 4);
  const ax = mx - ex * W2, az = mz - ez * W2, bx = mx + ex * W2, bz = mz + ez * W2, v0 = (3 - kk) / 4, v1 = (4 - kk) / 4;
  // face (ad group)
  const o = <usize>gK4;
  const Pp = gP4 + o * 12, Uu = gU4 + o * 8, Nn = gN4 + o * 12, Cc = gC4 + o * 12;
  put3(Pp, ax, y0, az); put3(Pp + 12, bx, y0, bz); put3(Pp + 24, bx, y1, bz); put3(Pp + 36, ax, y0, az); put3(Pp + 48, bx, y1, bz); put3(Pp + 60, ax, y1, az);
  store<f32>(Uu, 0); store<f32>(Uu, <f32>v0, 4); store<f32>(Uu, 1, 8); store<f32>(Uu, <f32>v0, 12); store<f32>(Uu, 1, 16); store<f32>(Uu, <f32>v1, 20);
  store<f32>(Uu, 0, 24); store<f32>(Uu, <f32>v0, 28); store<f32>(Uu, 1, 32); store<f32>(Uu, <f32>v1, 36); store<f32>(Uu, 0, 40); store<f32>(Uu, <f32>v1, 44);
  for (let q = 0; q < 6; q++) { put3(Nn + <usize>q * 12, nx, 0, nz); put3(Cc + <usize>q * 12, 1, 1, 1); }
  gK4 += 6;
  // back panel (roof material is double sided) and legs
  const dr = col(C_DARK), dg = col(C_DARK + 1), db = col(C_DARK + 2), ox = -nx * 0.12, oz = -nz * 0.12;
  rv(bx + ox, y0, bz + oz, dr, dg, db); rv(ax + ox, y0, az + oz, dr, dg, db); rv(ax + ox, y1, az + oz, dr, dg, db);
  rv(bx + ox, y0, bz + oz, dr, dg, db); rv(ax + ox, y1, az + oz, dr, dg, db); rv(bx + ox, y1, bz + oz, dr, dg, db);
  addBox(ax + ex * 1.2 + ox, h, az + ez * 1.2 + oz, 0.25, 2.4, 0.25, dr, dg, db);
  addBox(bx - ex * 1.2 + ox, h, bz - ez * 1.2 + oz, 0.25, 2.4, 0.25, dr, dg, db);
}
