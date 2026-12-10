// Building-tile kernel shared by geom.worker.js, worldstream.js and the node tests. No three.js import.
//
// - makeTables(): the primitive meshes (box, dome, cylinder, cone, exactly as three r170 makes them for main.js) and
//   the linear-space colour table (THREE.Color.setHex converts sRGB to linear).
// - createKernelJS(): a plain-JS port of tools/wasm-kernels/assembly/index.ts, line for line, so it gives identical
//   bytes. kernelJS is a ready instance.
// - instantiateKernelWasm(source): the same interface backed by game/engine/wasm/kernels.wasm.
// - kernel.build(bytes, mask, flags) -> result:
//     { n, K, x0, z0, rings: Float32Array(2K) world x,z (clockwise), ringOff: Uint32Array(n+1) in vertices,
//       meta: Float64Array(7n) [minx maxx minz maxz cx cz h], ids: Uint32Array(n),
//       info: Uint32Array(n) flags | storeys << 8 | variant << 16, roofTris,
//       groups: null | [{ name, count, position, normal, uv (null for roof), color, bounds: Float32Array(6) }] }
//   flags: F_MESH builds geometry, F_NOVARIANTS turns off unfinished/collapsed buildings; mask (Uint8Array, 1 = skip)
//   leaves buildings out of the geometry. Every typed array is freshly allocated, so it can be transferred.
// - tileGrid(result, cell, mask): the tile's collision grid (cells of `cell` metres covering each building's bbox).
// - tileBuildings(result, mask): building records { ring, h, flags, storeys, id, variant, minx, maxx, minz, maxz, cx, cz }.

export const GROUPS = ['wall0', 'wall1', 'shop', 'roof', 'ad'];
export const F_MASK = 1, F_MESH = 2, F_NOVARIANTS = 4;
export const VARIANT_NORMAL = 0, VARIANT_UNFINISHED = 1, VARIANT_COLLAPSED = 2;
export const MAGIC = 0x31424b44; // "DKB1"

const PALETTE = [0xf1ece1, 0xe9dfc8, 0xf3e2b3, 0xe7c9c2, 0xcfe0d3, 0xd8d6d0, 0xbfb8ad, 0xb5614a, 0xe9e4f0, 0xf0d9a8, 0xc9d7df, 0xdcc6a0];
// after the palette: mosque wall, tank, green dome, white, trim, gold, billboard dark,
// then the variants: concrete, dark broken concrete, brick, rebar, bamboo, light rubble
const EXTRA = [0xf1ede4, 0x1b1b1d, 0x2f7d4a, 0xf4f1ea, 0xe7dcc4, 0xd4af37, 0x3a3d42, 0x9c9a94, 0x55524d, 0xa4563c, 0x3a2e28, 0xb39a5c, 0xb0aaa0];
const C_MOSQUE = 36, C_TANK = 39, C_DOMEG = 42, C_WHITE = 45, C_TRIM = 48, C_GOLD = 51, C_DARK = 54;
const C_CONC = 57, C_CDARK = 60, C_BRICK = 63, C_REBAR = 66, C_BAMBOO = 69, C_RUBL = 72;
const NCOL = 75;

const srgbToLinear = c => (c < 0.04045) ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);

/** Primitive tables (non-indexed positions, f32) and colours (f64), as main.js gets them from three r170. */
export function makeTables() {
  // BoxGeometry(1, 1, 1).toNonIndexed()
  const boxV = [], boxI = [];
  const plane = (u, v, w, udir, vdir, width, height, depth) => {
    const base = boxV.length / 3;
    for (let iy = 0; iy < 2; iy++) {
      const y = iy * height - height / 2;
      for (let ix = 0; ix < 2; ix++) {
        const x = ix * width - width / 2, vec = { x: 0, y: 0, z: 0 };
        vec[u] = x * udir; vec[v] = y * vdir; vec[w] = depth / 2;
        boxV.push(vec.x, vec.y, vec.z);
      }
    }
    const a = base, b = base + 2, c = base + 3, d = base + 1;
    boxI.push(a, b, d, b, c, d);
  };
  plane('z', 'y', 'x', -1, -1, 1, 1, 1); plane('z', 'y', 'x', 1, -1, 1, 1, -1);
  plane('x', 'z', 'y', 1, 1, 1, 1, 1); plane('x', 'z', 'y', 1, -1, 1, 1, -1);
  plane('x', 'y', 'z', 1, -1, 1, 1, 1); plane('x', 'y', 'z', -1, -1, 1, 1, -1);
  // Float32BufferAttribute, then .toNonIndexed(); translate(0, ty, 0) adds ty to y in f64 and stores f32
  const unindex = (V, Ix, ty = 0) => {
    const f = new Float32Array(V), out = new Float32Array(Ix.length * 3);
    Ix.forEach((i, k) => { out[k * 3] = f[i * 3]; out[k * 3 + 1] = ty ? f[i * 3 + 1] + ty : f[i * 3 + 1]; out[k * 3 + 2] = f[i * 3 + 2]; });
    return out;
  };
  // SphereGeometry(1, 18, 9, 0, 2π, 0, π/2)
  const sV = [], sI = [], grid = [];
  { const W = 18, H = 9, tl = Math.PI / 2, thetaEnd = Math.min(tl, Math.PI); let idx = 0;
    for (let iy = 0; iy <= H; iy++) { const row = [], v = iy / H;
      for (let ix = 0; ix <= W; ix++) { const u = ix / W;
        sV.push(-1 * Math.cos(u * Math.PI * 2) * Math.sin(v * tl), Math.cos(v * tl), Math.sin(u * Math.PI * 2) * Math.sin(v * tl)); row.push(idx++); }
      grid.push(row); }
    for (let iy = 0; iy < H; iy++) for (let ix = 0; ix < W; ix++) {
      const a = grid[iy][ix + 1], b = grid[iy][ix], c = grid[iy + 1][ix], d = grid[iy + 1][ix + 1];
      if (iy !== 0) sI.push(a, b, d);
      if (iy !== H - 1 || thetaEnd < Math.PI) sI.push(b, c, d);
    } }
  // CylinderGeometry(rt, rb, 1, 12) translated up by 0.5
  const cyl = (rt, rb) => {
    const V = [], Ix = [], rows = [], seg = 12, half = 0.5, TL = Math.PI * 2; let index = 0;
    for (let y = 0; y <= 1; y++) { const row = [], v = y, radius = v * (rb - rt) + rt;
      for (let x = 0; x <= seg; x++) { const th = x / seg * TL; V.push(radius * Math.sin(th), -v * 1 + half, radius * Math.cos(th)); row.push(index++); }
      rows.push(row); }
    for (let x = 0; x < seg; x++) {
      const a = rows[0][x], b = rows[1][x], c = rows[1][x + 1], d = rows[0][x + 1];
      if (rt > 0) Ix.push(a, b, d);
      if (rb > 0) Ix.push(b, c, d);
    }
    const cap = top => {
      const start = index, r = top ? rt : rb, sg = top ? 1 : -1;
      for (let x = 1; x <= seg; x++) { V.push(0, half * sg, 0); index++; }
      const end = index;
      for (let x = 0; x <= seg; x++) { const th = x / seg * TL; V.push(r * Math.sin(th), half * sg, r * Math.cos(th)); index++; }
      for (let x = 0; x < seg; x++) { const c = start + x, i = end + x; if (top) Ix.push(i, i + 1, c); else Ix.push(i + 1, i, c); }
    };
    if (rt > 0) cap(true);
    if (rb > 0) cap(false);
    return unindex(V, Ix, 0.5);
  };
  const colors = new Float64Array(NCOL);
  [...PALETTE, ...EXTRA].forEach((hex, i) => {
    colors[i * 3] = srgbToLinear((hex >> 16 & 255) / 255); colors[i * 3 + 1] = srgbToLinear((hex >> 8 & 255) / 255); colors[i * 3 + 2] = srgbToLinear((hex & 255) / 255);
  });
  return { box: unindex(boxV, boxI), dome: unindex(sV, sI), cyl: cyl(1, 1), cone: cyl(0, 1), colors };
}

// ================================================================ the plain-JS kernel
export function createKernelJS(T = makeTables()) {
  const BOX = T.box, DOME = T.dome, CYL = T.cyl, CONE = T.cone, COL = T.colors;
  const nCyl = CYL.length, nDome = DOME.length, nCone = CONE.length;
  const col = i => COL[i];

  // ---------------------------------------------------------------- vertex groups
  const G = [0, 1, 2, 3, 4].map(() => ({ P: null, N: null, U: null, C: null, k: 0 }));
  let RP = null, RC = null, RK = 0; // roof group, cached for rv()

  function quad(g, px, pz, qx, qz, y0, y1, u0, u1, v0, v1, nx, nz, r, gg, b, cb, ct) {
    const T = G[g], k = T.k, P = T.P, N = T.N, U = T.U, C = T.C;
    let o = k * 3;
    P[o] = px; P[o + 1] = y0; P[o + 2] = pz; P[o + 3] = qx; P[o + 4] = y0; P[o + 5] = qz; P[o + 6] = qx; P[o + 7] = y1; P[o + 8] = qz;
    P[o + 9] = px; P[o + 10] = y0; P[o + 11] = pz; P[o + 12] = qx; P[o + 13] = y1; P[o + 14] = qz; P[o + 15] = px; P[o + 16] = y1; P[o + 17] = pz;
    const w = k * 2;
    U[w] = u0; U[w + 1] = v0; U[w + 2] = u1; U[w + 3] = v0; U[w + 4] = u1; U[w + 5] = v1;
    U[w + 6] = u0; U[w + 7] = v0; U[w + 8] = u1; U[w + 9] = v1; U[w + 10] = u0; U[w + 11] = v1;
    for (let q = 0; q < 6; q++) {
      const f = (q === 2 || q === 4 || q === 5) ? ct : cb;
      N[o] = nx; N[o + 1] = 0; N[o + 2] = nz;
      C[o] = r * f; C[o + 1] = gg * f; C[o + 2] = b * f;
      o += 3;
    }
    T.k = k + 6;
  }
  function quadT(g, px, pz, qx, qz, ya, yb, u0, u1, nx, nz, r, gg, b, cb, ct) {
    const T = G[g], k = T.k, P = T.P, N = T.N, U = T.U, C = T.C;
    const va = ya / 12.8, vb = yb / 12.8;
    let o = k * 3;
    P[o] = px; P[o + 1] = 0; P[o + 2] = pz; P[o + 3] = qx; P[o + 4] = 0; P[o + 5] = qz; P[o + 6] = qx; P[o + 7] = yb; P[o + 8] = qz;
    P[o + 9] = px; P[o + 10] = 0; P[o + 11] = pz; P[o + 12] = qx; P[o + 13] = yb; P[o + 14] = qz; P[o + 15] = px; P[o + 16] = ya; P[o + 17] = pz;
    const w = k * 2;
    U[w] = u0; U[w + 1] = 0; U[w + 2] = u1; U[w + 3] = 0; U[w + 4] = u1; U[w + 5] = vb;
    U[w + 6] = u0; U[w + 7] = 0; U[w + 8] = u1; U[w + 9] = vb; U[w + 10] = u0; U[w + 11] = va;
    for (let q = 0; q < 6; q++) {
      const f = (q === 2 || q === 4 || q === 5) ? ct : cb;
      N[o] = nx; N[o + 1] = 0; N[o + 2] = nz;
      C[o] = r * f; C[o + 1] = gg * f; C[o + 2] = b * f;
      o += 3;
    }
    T.k = k + 6;
  }
  function rv(x, y, z, r, g, b) {
    const o = RK * 3;
    RP[o] = x; RP[o + 1] = y; RP[o + 2] = z; RC[o] = r; RC[o + 1] = g; RC[o + 2] = b;
    RK++;
  }
  function addBox(x, y, z, sx, sy, sz, r, g, b) {
    for (let k = 0; k < 36; k++) rv(x + BOX[k * 3] * sx, y + (BOX[k * 3 + 1] + 0.5) * sy, z + BOX[k * 3 + 2] * sz, r, g, b);
  }
  function addArr(A, len, x, y, z, sx, sy, sz, c) {
    const r = col(c), g = col(c + 1), b = col(c + 2);
    for (let i = 0; i < len; i += 3) rv(x + A[i] * sx, y + A[i + 1] * sy, z + A[i + 2] * sz, r, g, b);
  }

  // ---------------------------------------------------------------- ring helpers
  let RINGS = null, RO = 0; // current building ring: RINGS[RO + 2i], RINGS[RO + 2i + 1]
  const rx = i => RINGS[RO + 2 * i], rz = i => RINGS[RO + 2 * i + 1];
  function inPoly(x, z, n) {
    let ins = false;
    for (let i = 0, j = n - 1; i < n; j = i, i++) {
      const xi = rx(i), zi = rz(i), xj = rx(j), zj = rz(j);
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins;
    }
    return ins;
  }
  function pushTriUp(a, b, c, y, r, g, bl) {
    const ax = rx(a), az = rz(a); let bx = rx(b), bz = rz(b), cx = rx(c), cz = rz(c);
    if ((bx - ax) * (cz - az) - (bz - az) * (cx - ax) > 0) { const tx = bx, tz = bz; bx = cx; bz = cz; cx = tx; cz = tz; }
    rv(ax, y, az, r, g, bl); rv(bx, y, bz, r, g, bl); rv(cx, y, cz, r, g, bl);
  }

  // ---------------------------------------------------------------- earcut (mapbox earcut 2.2.4, as in three r170)
  let NI = new Int32Array(0), NX = new Float64Array(0), NY = new Float64Array(0), NP = new Int32Array(0), NN = new Int32Array(0);
  let NZ = new Int32Array(0), NPZ = new Int32Array(0), NNZ = new Int32Array(0), TRI = new Int32Array(0), ETOP = new Float64Array(0);
  let nCount = 0, nCap = 0, triCount = 0;
  function setupEarcut(kmax) {
    nCap = kmax * 8 + 32;
    if (NI.length < nCap) {
      NI = new Int32Array(nCap); NX = new Float64Array(nCap); NY = new Float64Array(nCap); NP = new Int32Array(nCap); NN = new Int32Array(nCap);
      NZ = new Int32Array(nCap); NPZ = new Int32Array(nCap); NNZ = new Int32Array(nCap); TRI = new Int32Array(nCap * 3);
    }
    if (ETOP.length < kmax) ETOP = new Float64Array(kmax);
  }
  function createNode(i, x, y) {
    const p = nCount++;
    NI[p] = i; NX[p] = x; NY[p] = y; NP[p] = -1; NN[p] = -1; NZ[p] = 0; NPZ[p] = -1; NNZ[p] = -1;
    return p;
  }
  function insertNode(i, x, y, last) {
    const p = createNode(i, x, y);
    if (last < 0) { NP[p] = p; NN[p] = p; } else { NN[p] = NN[last]; NP[p] = last; NP[NN[last]] = p; NN[last] = p; }
    return p;
  }
  function removeNode(p) {
    NP[NN[p]] = NP[p];
    NN[NP[p]] = NN[p];
    if (NPZ[p] >= 0) NNZ[NPZ[p]] = NNZ[p];
    if (NNZ[p] >= 0) NPZ[NNZ[p]] = NPZ[p];
  }
  const area = (p, q, r) => (NY[q] - NY[p]) * (NX[r] - NX[q]) - (NX[q] - NX[p]) * (NY[r] - NY[q]);
  const equals = (a, b) => NX[a] === NX[b] && NY[a] === NY[b];
  const sign = v => v > 0 ? 1 : v < 0 ? -1 : 0;
  const onSegment = (p, q, r) => NX[q] <= Math.max(NX[p], NX[r]) && NX[q] >= Math.min(NX[p], NX[r]) && NY[q] <= Math.max(NY[p], NY[r]) && NY[q] >= Math.min(NY[p], NY[r]);
  function intersects(p1, q1, p2, q2) {
    const o1 = sign(area(p1, q1, p2)), o2 = sign(area(p1, q1, q2)), o3 = sign(area(p2, q2, p1)), o4 = sign(area(p2, q2, q1));
    if (o1 !== o2 && o3 !== o4) return true;
    if (o1 === 0 && onSegment(p1, p2, q1)) return true;
    if (o2 === 0 && onSegment(p1, q2, q1)) return true;
    if (o3 === 0 && onSegment(p2, p1, q2)) return true;
    if (o4 === 0 && onSegment(p2, q1, q2)) return true;
    return false;
  }
  function intersectsPolygon(a, b) {
    let p = a;
    do {
      if (NI[p] !== NI[a] && NI[NN[p]] !== NI[a] && NI[p] !== NI[b] && NI[NN[p]] !== NI[b] && intersects(p, NN[p], a, b)) return true;
      p = NN[p];
    } while (p !== a);
    return false;
  }
  const locallyInside = (a, b) => area(NP[a], a, NN[a]) < 0 ? area(a, b, NN[a]) >= 0 && area(a, NP[a], b) >= 0 : area(a, b, NP[a]) < 0 || area(a, NN[a], b) < 0;
  function middleInside(a, b) {
    let p = a, inside = false;
    const px = (NX[a] + NX[b]) / 2, py = (NY[a] + NY[b]) / 2;
    do {
      const n = NN[p];
      if (((NY[p] > py) !== (NY[n] > py)) && NY[n] !== NY[p] && (px < (NX[n] - NX[p]) * (py - NY[p]) / (NY[n] - NY[p]) + NX[p])) inside = !inside;
      p = n;
    } while (p !== a);
    return inside;
  }
  const isValidDiagonal = (a, b) => NI[NN[a]] !== NI[b] && NI[NP[a]] !== NI[b] && !intersectsPolygon(a, b) &&
    (locallyInside(a, b) && locallyInside(b, a) && middleInside(a, b) && (area(NP[a], a, NP[b]) !== 0 || area(a, NP[b], b) !== 0) ||
     equals(a, b) && area(NP[a], a, NN[a]) > 0 && area(NP[b], b, NN[b]) > 0);
  function splitPolygon(a, b) {
    const a2 = createNode(NI[a], NX[a], NY[a]), b2 = createNode(NI[b], NX[b], NY[b]), an = NN[a], bp = NP[b];
    NN[a] = b; NP[b] = a;
    NN[a2] = an; NP[an] = a2;
    NN[b2] = a2; NP[a2] = b2;
    NN[bp] = b2; NP[b2] = bp;
    return b2;
  }
  const pointInTriangle = (ax, ay, bx, by, cx, cy, px, py) =>
    (cx - px) * (ay - py) >= (ax - px) * (cy - py) && (ax - px) * (by - py) >= (bx - px) * (ay - py) && (bx - px) * (cy - py) >= (cx - px) * (by - py);
  function zOrder(px, py, minX, minY, invSize) {
    let x = (px - minX) * invSize | 0, y = (py - minY) * invSize | 0;
    x = (x | (x << 8)) & 0x00FF00FF; x = (x | (x << 4)) & 0x0F0F0F0F; x = (x | (x << 2)) & 0x33333333; x = (x | (x << 1)) & 0x55555555;
    y = (y | (y << 8)) & 0x00FF00FF; y = (y | (y << 4)) & 0x0F0F0F0F; y = (y | (y << 2)) & 0x33333333; y = (y | (y << 1)) & 0x55555555;
    return x | (y << 1);
  }
  function filterPoints(start, end) {
    if (start < 0) return start;
    if (end < 0) end = start;
    let p = start, again = false;
    do {
      again = false;
      if (equals(p, NN[p]) || area(NP[p], p, NN[p]) === 0) {
        removeNode(p);
        p = end = NP[p];
        if (p === NN[p]) break;
        again = true;
      } else p = NN[p];
    } while (again || p !== end);
    return end;
  }
  function isEar(ear) {
    const a = NP[ear], b = ear, c = NN[ear];
    if (area(a, b, c) >= 0) return false;
    const ax = NX[a], bx = NX[b], cx = NX[c], ay = NY[a], by = NY[b], cy = NY[c];
    const x0 = ax < bx ? (ax < cx ? ax : cx) : (bx < cx ? bx : cx), y0 = ay < by ? (ay < cy ? ay : cy) : (by < cy ? by : cy),
      x1 = ax > bx ? (ax > cx ? ax : cx) : (bx > cx ? bx : cx), y1 = ay > by ? (ay > cy ? ay : cy) : (by > cy ? by : cy);
    let p = NN[c];
    while (p !== a) {
      const px = NX[p], py = NY[p];
      if (px >= x0 && px <= x1 && py >= y0 && py <= y1 && pointInTriangle(ax, ay, bx, by, cx, cy, px, py) && area(NP[p], p, NN[p]) >= 0) return false;
      p = NN[p];
    }
    return true;
  }
  function isEarHashed(ear, minX, minY, invSize) {
    const a = NP[ear], b = ear, c = NN[ear];
    if (area(a, b, c) >= 0) return false;
    const ax = NX[a], bx = NX[b], cx = NX[c], ay = NY[a], by = NY[b], cy = NY[c];
    const x0 = ax < bx ? (ax < cx ? ax : cx) : (bx < cx ? bx : cx), y0 = ay < by ? (ay < cy ? ay : cy) : (by < cy ? by : cy),
      x1 = ax > bx ? (ax > cx ? ax : cx) : (bx > cx ? bx : cx), y1 = ay > by ? (ay > cy ? ay : cy) : (by > cy ? by : cy);
    const minZ = zOrder(x0, y0, minX, minY, invSize), maxZ = zOrder(x1, y1, minX, minY, invSize);
    let p = NPZ[ear], n = NNZ[ear];
    const hit = q => NX[q] >= x0 && NX[q] <= x1 && NY[q] >= y0 && NY[q] <= y1 && q !== a && q !== c &&
      pointInTriangle(ax, ay, bx, by, cx, cy, NX[q], NY[q]) && area(NP[q], q, NN[q]) >= 0;
    while (p >= 0 && NZ[p] >= minZ && n >= 0 && NZ[n] <= maxZ) {
      if (hit(p)) return false;
      p = NPZ[p];
      if (hit(n)) return false;
      n = NNZ[n];
    }
    while (p >= 0 && NZ[p] >= minZ) { if (hit(p)) return false; p = NPZ[p]; }
    while (n >= 0 && NZ[n] <= maxZ) { if (hit(n)) return false; n = NNZ[n]; }
    return true;
  }
  function emitTri(a, b, c) { const t = triCount * 3; TRI[t] = a; TRI[t + 1] = b; TRI[t + 2] = c; triCount++; }
  function cureLocalIntersections(start) {
    let p = start;
    do {
      const a = NP[p], b = NN[NN[p]];
      if (!equals(a, b) && intersects(a, p, NN[p], b) && locallyInside(a, b) && locallyInside(b, a)) {
        emitTri(NI[a], NI[p], NI[b]);
        removeNode(p);
        removeNode(NN[p]);
        p = start = b;
      }
      p = NN[p];
    } while (p !== start);
    return filterPoints(p, -1);
  }
  function splitEarcut(start, minX, minY, invSize) {
    let a = start;
    do {
      let b = NN[NN[a]];
      while (b !== NP[a]) {
        if (NI[a] !== NI[b] && isValidDiagonal(a, b)) {
          if (nCount + 2 > nCap) return;
          let c = splitPolygon(a, b);
          a = filterPoints(a, NN[a]);
          c = filterPoints(c, NN[c]);
          earcutLinked(a, minX, minY, invSize, 0);
          earcutLinked(c, minX, minY, invSize, 0);
          return;
        }
        b = NN[b];
      }
      a = NN[a];
    } while (a !== start);
  }
  function indexCurve(start, minX, minY, invSize) {
    let p = start;
    do {
      if (NZ[p] === 0) NZ[p] = zOrder(NX[p], NY[p], minX, minY, invSize);
      NPZ[p] = NP[p];
      NNZ[p] = NN[p];
      p = NN[p];
    } while (p !== start);
    NNZ[NPZ[p]] = -1;
    NPZ[p] = -1;
    sortLinked(p);
  }
  function sortLinked(list) {
    let i, p, q, e, tail, numMerges, pSize, qSize, inSize = 1;
    do {
      p = list; list = -1; tail = -1; numMerges = 0;
      while (p >= 0) {
        numMerges++;
        q = p; pSize = 0;
        for (i = 0; i < inSize; i++) { pSize++; q = NNZ[q]; if (q < 0) break; }
        qSize = inSize;
        while (pSize > 0 || (qSize > 0 && q >= 0)) {
          if (pSize !== 0 && (qSize === 0 || q < 0 || NZ[p] <= NZ[q])) { e = p; p = NNZ[p]; pSize--; }
          else { e = q; q = NNZ[q]; qSize--; }
          if (tail >= 0) NNZ[tail] = e; else list = e;
          NPZ[e] = tail;
          tail = e;
        }
        p = q;
      }
      NNZ[tail] = -1;
      inSize *= 2;
    } while (numMerges > 1);
  }
  function earcutLinked(ear, minX, minY, invSize, pass) {
    if (ear < 0) return;
    if (pass === 0 && invSize !== 0) indexCurve(ear, minX, minY, invSize);
    let stop = ear, prev, next;
    while (NP[ear] !== NN[ear]) {
      prev = NP[ear]; next = NN[ear];
      if (invSize !== 0 ? isEarHashed(ear, minX, minY, invSize) : isEar(ear)) {
        emitTri(NI[prev], NI[ear], NI[next]);
        removeNode(ear);
        ear = NN[next]; stop = NN[next];
        continue;
      }
      ear = next;
      if (ear === stop) {
        if (pass === 0) earcutLinked(filterPoints(ear, -1), minX, minY, invSize, 1);
        else if (pass === 1) earcutLinked(cureLocalIntersections(filterPoints(ear, -1)), minX, minY, invSize, 2);
        else if (pass === 2) splitEarcut(ear, minX, minY, invSize);
        break;
      }
    }
  }
  function earcut(k) {
    nCount = 0; triCount = 0;
    let sum = 0;
    for (let i = 0, j = k - 1; i < k; j = i, i++) sum += (rx(j) - rx(i)) * (rz(i) + rz(j));
    let last = -1;
    if (sum > 0) { for (let i = 0; i < k; i++) last = insertNode(i, rx(i), rz(i), last); }
    else { for (let i = k - 1; i >= 0; i--) last = insertNode(i, rx(i), rz(i), last); }
    if (last >= 0 && equals(last, NN[last])) { removeNode(last); last = NN[last]; }
    if (last < 0 || NN[last] === NP[last]) return 0;
    let minX = 0, minY = 0, invSize = 0;
    if (k > 80) {
      minX = rx(0); let maxX = minX; minY = rz(0); let maxY = minY;
      for (let i = 1; i < k; i++) {
        const x = rx(i), y = rz(i);
        if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y;
      }
      invSize = Math.max(maxX - minX, maxY - minY);
      invSize = invSize !== 0 ? 32767 / invSize : 0;
    }
    earcutLinked(last, minX, minY, invSize, 0);
    return triCount;
  }

  // ---------------------------------------------------------------- variants
  let rs = 0;
  function rnd() {
    rs = (rs + 0x6D2B79F5) | 0;
    let t = Math.imul(rs ^ (rs >>> 15), 1 | rs);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const storeysOf = (h, st) => st > 0 ? st : Math.max(1, Math.floor(h / 3.2 + 0.5));
  function pickVariant(id, fl, st, h) {
    if ((fl & 3) !== 0) return 0;
    const F = storeysOf(h, st);
    rs = (id ^ 0x5bd1e995) | 0;
    const r = rnd();
    if (F >= 3 && r < 0.06) return 1;
    if (F >= 2 && r >= 0.9 && r < 0.9 + (F <= 8 ? 0.03 : 0.01)) return 2;
    return 0;
  }
  function vquad(px, pz, qx, qz, y0, y1, r, g, b) {
    rv(px, y0, pz, r, g, b); rv(qx, y0, qz, r, g, b); rv(qx, y1, qz, r, g, b);
    rv(px, y0, pz, r, g, b); rv(qx, y1, qz, r, g, b); rv(px, y1, pz, r, g, b);
  }
  function triUp(ax, ay, az, bx, by, bz, cx, cy, cz, ar, ag, ab, br, bg, bb, cr, cg, cbl) {
    if ((cz - bz) * (ax - bx) - (cx - bx) * (az - bz) < 0) { rv(ax, ay, az, ar, ag, ab); rv(cx, cy, cz, cr, cg, cbl); rv(bx, by, bz, br, bg, bb); }
    else { rv(ax, ay, az, ar, ag, ab); rv(bx, by, bz, br, bg, bb); rv(cx, cy, cz, cr, cg, cbl); }
  }
  function obox(cx, cy, cz, ax, ay, az, bx, by, bz, tx, ty, tz, r, g, b, faces) {
    for (let f = 0; f < 6; f++) {
      if (((faces >> f) & 1) === 0) continue;
      const ax3 = f >> 1, sg = (f & 1) === 0 ? 1 : -1;
      for (let q = 0; q < 6; q++) {
        const corner = q === 0 || q === 3 ? 0 : q === 1 ? 1 : q === 2 || q === 4 ? 2 : 3;
        const s1 = corner === 1 || corner === 2 ? 1 : -1, s2 = corner >= 2 ? sg : -sg;
        let x = cx, y = cy, z = cz;
        if (ax3 === 0) { x += ax * sg + bx * s1 + tx * s2; y += ay * sg + by * s1 + ty * s2; z += az * sg + bz * s1 + tz * s2; }
        else if (ax3 === 1) { x += bx * sg + tx * s1 + ax * s2; y += by * sg + ty * s1 + ay * s2; z += bz * sg + tz * s1 + az * s2; }
        else { x += tx * sg + ax * s1 + bx * s2; y += ty * sg + ay * s1 + by * s2; z += tz * sg + az * s1 + bz * s2; }
        rv(x, y, z, r, g, b);
      }
    }
  }
  function enx(i, k) { const j = i + 1 === k ? 0 : i + 1, dx = rx(j) - rx(i), dz = rz(j) - rz(i); let l = Math.sqrt(dx * dx + dz * dz); if (l === 0) l = 1; return -dz / l; }
  function enz(i, k) { const j = i + 1 === k ? 0 : i + 1, dx = rx(j) - rx(i), dz = rz(j) - rz(i); let l = Math.sqrt(dx * dx + dz * dz); if (l === 0) l = 1; return dx / l; }
  function elen(i, k) { const j = i + 1 === k ? 0 : i + 1, dx = rx(j) - rx(i), dz = rz(j) - rz(i); return Math.sqrt(dx * dx + dz * dz); }
  function longestEdge(k) { let best = 0, bl = -1; for (let i = 0; i < k; i++) { const l = elen(i, k); if (l > bl) { bl = l; best = i; } } return best; }
  function slabTop(nt, y, r, g, b) { for (let t = 0; t < nt; t++) pushTriUp(TRI[t * 3], TRI[t * 3 + 1], TRI[t * 3 + 2], y, r, g, b); }
  function column(cx, cz, ex, ez, y0, y1, r, g, b) {
    const hw = 0.175, ax = (ex - ez) * hw, az = (ez + ex) * hw, bx = (ex + ez) * hw, bz = (ez - ex) * hw;
    vquad(cx - ax, cz - az, cx + ax, cz + az, y0, y1, r, g, b);
    vquad(cx - bx, cz - bz, cx + bx, cz + bz, y0, y1, r, g, b);
  }
  const MAXCOL = 12;
  function addUnfinished(k, nt, h, hf, U) {
    const sH = (h - hf) / U;
    const cr = col(C_CONC), cg = col(C_CONC + 1), cb = col(C_CONC + 2);
    const rr = col(C_REBAR), rg = col(C_REBAR + 1), rb = col(C_REBAR + 2);
    for (let i = 0; i <= U; i++) {
      const y = i === U ? h : hf + sH * i, sh = 1.0 - 0.04 * i;
      slabTop(nt, y, cr * sh, cg * sh, cb * sh);
      if (i > 0) for (let e = 0; e < k; e++) { const j = e + 1 === k ? 0 : e + 1; vquad(rx(e), rz(e), rx(j), rz(j), y - 0.2, y, cr * .82, cg * .82, cb * .82); }
    }
    const step = k <= 8 ? 1 : ((k + 7) / 8 | 0);
    let nc = 0;
    for (let i = 0; i < k && nc < MAXCOL; i++) {
      const ip = i === 0 ? k - 1 : i - 1;
      const ex0 = enz(i, k), ez0 = -enx(i, k);
      if (i % step === 0) {
        let inx = -(enx(ip, k) + enx(i, k)), inz = -(enz(ip, k) + enz(i, k));
        const l = Math.sqrt(inx * inx + inz * inz);
        if (l < 1e-6) { inx = -enx(i, k); inz = -enz(i, k); } else { inx /= l; inz /= l; }
        const cx = rx(i) + inx * 0.25, cz = rz(i) + inz * 0.25;
        column(cx, cz, ex0, ez0, hf, h, cr * .9, cg * .9, cb * .9);
        if ((nc & 1) === 0) vquad(cx - (ex0 - ez0) * 0.025, cz - (ez0 + ex0) * 0.025, cx + (ex0 - ez0) * 0.025, cz + (ez0 + ex0) * 0.025, h, h + 0.8 + 0.4 * rnd(), rr, rg, rb);
        nc++;
      }
      if (elen(i, k) > 12 && nc < MAXCOL) {
        const j = i + 1 === k ? 0 : i + 1;
        const cx = (rx(i) + rx(j)) * 0.5 - enx(i, k) * 0.25, cz = (rz(i) + rz(j)) * 0.5 - enz(i, k) * 0.25;
        column(cx, cz, ex0, ez0, hf, h, cr * .9, cg * .9, cb * .9);
        if ((nc & 1) === 0) vquad(cx - (ex0 - ez0) * 0.025, cz - (ez0 + ex0) * 0.025, cx + (ex0 - ez0) * 0.025, cz + (ez0 + ex0) * 0.025, h, h + 0.8 + 0.4 * rnd(), rr, rg, rb);
        nc++;
      }
    }
    for (let e = 0; e < k; e++) {
      const j = e + 1 === k ? 0 : e + 1, r = rnd(), f = rnd();
      if (r < 0.35 && elen(e, k) > 1.5) {
        const s = 0.85 + 0.2 * f;
        vquad(rx(e), rz(e), rx(j), rz(j), hf, hf + (sH - 0.2) * (0.35 + 0.65 * f), col(C_BRICK) * s, col(C_BRICK + 1) * s, col(C_BRICK + 2) * s);
      }
    }
    if (U >= 2) {
      const e = longestEdge(k), j = e + 1 === k ? 0 : e + 1, nx = enx(e, k), nz = enz(e, k);
      for (let p = 0; p < 3; p++) {
        const t = 0.15 + 0.35 * p;
        const cx = rx(e) + (rx(j) - rx(e)) * t + nx * 0.8, cz = rz(e) + (rz(j) - rz(e)) * t + nz * 0.8;
        vquad(cx - nz * 0.05, cz + nx * 0.05, cx + nz * 0.05, cz - nx * 0.05, 0, h + 1.0, col(C_BAMBOO), col(C_BAMBOO + 1), col(C_BAMBOO + 2));
      }
    }
  }
  function chunk(x, z, s, c) {
    const sh = 0.75 + 0.3 * rnd(), r = col(c) * sh, g = col(c + 1) * sh, b = col(c + 2) * sh;
    const a0 = s * (0.7 + 0.6 * rnd()), a1 = s * (0.7 + 0.6 * rnd()), a2 = s * (0.7 + 0.6 * rnd());
    const p0x = x + a0, p0z = z, p1x = x - 0.5 * a1, p1z = z + 0.8660254037844386 * a1, p2x = x - 0.5 * a2, p2z = z - 0.8660254037844386 * a2;
    const tx = x + (rnd() - 0.5) * s * 0.6, tz = z + (rnd() - 0.5) * s * 0.6, ty = s * (0.5 + 0.5 * rnd());
    const dr = r * .8, dg = g * .8, db = b * .8;
    triUp(p0x, 0, p0z, p1x, 0, p1z, tx, ty, tz, dr, dg, db, dr, dg, db, r, g, b);
    triUp(p1x, 0, p1z, p2x, 0, p2z, tx, ty, tz, dr, dg, db, dr, dg, db, r, g, b);
    triUp(p2x, 0, p2z, p0x, 0, p0z, tx, ty, tz, dr, dg, db, dr, dg, db, r, g, b);
  }
  function rubble(e, k) {
    const j = e + 1 === k ? 0 : e + 1, px = rx(e), pz = rz(e), qx = rx(j), qz = rz(j), len = elen(e, k), nx = enx(e, k), nz = enz(e, k);
    const m = Math.max(2, Math.min(4, Math.floor(len / 2.5)));
    let wx = 0, wy = 0, wz = 0, ox = 0, oz = 0;
    let wr = 0, wg = 0, wb = 0, or = 0, og = 0, ob = 0;
    for (let s = 0; s <= m; s++) {
      const t = 0.04 + 0.92 * s / m, prof = 4 * t * (1 - t);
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
  function addCollapsed(k, nt, minx, maxx, minz, maxz) {
    let lowTop = 1e9;
    for (let e = 0; e < k; e++) lowTop = Math.min(lowTop, ETOP[e]);
    const dk = C_CDARK;
    slabTop(nt, Math.max(0.5, lowTop * 0.3), col(dk) * .9, col(dk + 1) * .9, col(dk + 2) * .9);
    const le = longestEdge(k), two = rnd() < 0.3;
    const nsl = two ? 2 : 1;
    for (let s = 0; s < nsl; s++) {
      let e = le;
      if (s === 1) { e = Math.floor(rnd() * k); if (e >= k) e = k - 1; if (e === le) e = (le + (k / 2 | 0)) % k; }
      const j = e + 1 === k ? 0 : e + 1, len = elen(e, k);
      const d = 0.45 + 0.5 * rnd(), at = 0.5 + (rnd() - 0.5) * 0.3;
      if (len < 2) continue;
      const nx = enx(e, k), nz = enz(e, k), ex = nz, ez = -nx;
      const sl = Math.sqrt(1 + d * d), dx = -nx / sl, dy = -d / sl, dz = -nz / sl;
      const hy = ETOP[e] - 0.25;
      let L = Math.max(2, Math.min(6, Math.min(maxx - minx, maxz - minz) * 0.45));
      if (hy + dy * L < 0.4) L = (hy - 0.4) / -dy;
      if (L < 1) continue;
      const W = Math.min(len * 0.7, 8) * 0.5;
      const hx = rx(e) + (rx(j) - rx(e)) * at - nx * 0.2, hz = rz(e) + (rz(j) - rz(e)) * at - nz * 0.2;
      const tx = -ez * dy, ty = ez * dx - ex * dz, tz = ex * dy;
      const sh = 0.85 + 0.1 * s;
      obox(hx + dx * L * 0.5, hy + dy * L * 0.5, hz + dz * L * 0.5, ex * W, 0, ez * W, dx * L * 0.5, dy * L * 0.5, dz * L * 0.5,
        tx * 0.12, ty * 0.12, tz * 0.12, col(C_CONC) * sh, col(C_CONC + 1) * sh, col(C_CONC + 2) * sh, 23);
    }
    rubble(le, k);
    if (rnd() < 0.4) {
      let e = Math.floor(rnd() * k); if (e >= k) e = k - 1;
      if (e !== le && elen(e, k) > 3) rubble(e, k);
    }
  }
  function addMosque(k, minx, maxx, minz, maxz, cx, cz, h, id) {
    const r = Math.max(1.8, Math.min(9, Math.min(maxx - minx, maxz - minz) * 0.28));
    const domeC = id % 3 === 0 ? C_DOMEG : C_WHITE;
    if (inPoly(cx, cz, k)) {
      addArr(CYL, nCyl, cx, h, cz, r * 0.9, r * 0.35, r * 0.9, C_TRIM);
      addArr(DOME, nDome, cx, h + r * 0.35, cz, r, r * 1.05, r, domeC);
      addArr(CYL, nCyl, cx, h + r * 1.38, cz, 0.07, 1.4, 0.07, C_GOLD);
    }
    let mx = rx(0), mz = rz(0);
    const dx = cx - mx, dz = cz - mz;
    let dl = Math.sqrt(dx * dx + dz * dz); if (dl === 0) dl = 1;
    mx += dx / dl * Math.min(2, dl * 0.4); mz += dz / dl * Math.min(2, dl * 0.4);
    const H = h + 10 + r * 1.5;
    addArr(CYL, nCyl, mx, 0, mz, 0.9, H, 0.9, C_WHITE); addArr(CYL, nCyl, mx, H * 0.72, mz, 1.3, 0.35, 1.3, C_TRIM);
    addArr(CYL, nCyl, mx, H, mz, 1.1, 0.3, 1.1, C_TRIM); addArr(CONE, nCone, mx, H + 0.3, mz, 1.0, 2.8, 1.0, domeC);
  }
  function addBillboard(n, h, id) {
    let best = -1, bl = 0;
    for (let i = 0; i < n; i++) {
      const j = i + 1 === n ? 0 : i + 1, dx = rx(j) - rx(i), dz = rz(j) - rz(i), l = Math.sqrt(dx * dx + dz * dz);
      if (l > bl) { bl = l; best = i; }
    }
    if (bl < 10) return;
    const j = best + 1 === n ? 0 : best + 1, px = rx(best), pz = rz(best), qx = rx(j), qz = rz(j);
    const ex = (qx - px) / bl, ez = (qz - pz) / bl, nx = -ez, nz = ex;
    const mx = (px + qx) / 2 - nx * 1.6, mz = (pz + qz) / 2 - nz * 1.6, y0 = h + 2.2, y1 = y0 + 3.6, W2 = 4.1, kk = (id >>> 3) % 4;
    const ax = mx - ex * W2, az = mz - ez * W2, bx = mx + ex * W2, bz = mz + ez * W2, v0 = (3 - kk) / 4, v1 = (4 - kk) / 4;
    const T = G[4], o = T.k * 3, w = T.k * 2, P = T.P, U = T.U, N = T.N, C = T.C;
    P.set([ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az], o);
    U.set([0, v0, 1, v0, 1, v1, 0, v0, 1, v1, 0, v1], w);
    for (let q = 0; q < 6; q++) { N[o + q * 3] = nx; N[o + q * 3 + 1] = 0; N[o + q * 3 + 2] = nz; C[o + q * 3] = 1; C[o + q * 3 + 1] = 1; C[o + q * 3 + 2] = 1; }
    T.k += 6;
    const dr = col(C_DARK), dg = col(C_DARK + 1), db = col(C_DARK + 2), ox = -nx * 0.12, oz = -nz * 0.12;
    rv(bx + ox, y0, bz + oz, dr, dg, db); rv(ax + ox, y0, az + oz, dr, dg, db); rv(ax + ox, y1, az + oz, dr, dg, db);
    rv(bx + ox, y0, bz + oz, dr, dg, db); rv(ax + ox, y1, az + oz, dr, dg, db); rv(bx + ox, y1, bz + oz, dr, dg, db);
    addBox(ax + ex * 1.2 + ox, h, az + ez * 1.2 + oz, 0.25, 2.4, 0.25, dr, dg, db);
    addBox(bx - ex * 1.2 + ox, h, bz - ez * 1.2 + oz, 0.25, 2.4, 0.25, dr, dg, db);
  }

  function setGroup(g, cnt, uv) {
    const T = G[g];
    T.P = new Float32Array(cnt * 3); T.N = new Float32Array(cnt * 3); T.U = uv ? new Float32Array(cnt * 2) : null; T.C = new Float32Array(cnt * 3); T.k = 0;
  }

  // ---------------------------------------------------------------- the tile
  function build(bytes, mask = null, flags = F_MESH) {
    const hasMask = !!mask, wantMesh = (flags & F_MESH) !== 0, variants = (flags & F_NOVARIANTS) === 0;
    const len = bytes.byteLength, dv = new DataView(bytes.buffer, bytes.byteOffset, len);
    if (len < 16 || dv.getUint32(0, true) !== MAGIC) throw new Error('DKB1: bad magic');
    const n = dv.getUint32(4, true), x0 = dv.getFloat32(8, true), z0 = dv.getFloat32(12, true);
    const REC = new Uint32Array(n);
    let p = 16, K = 0, kmax = 3;
    for (let b = 0; b < n; b++) {
      if (p + 10 > len) throw new Error('DKB1: truncated');
      const k = dv.getUint16(p + 8, true);
      REC[b] = p; p += 10 + k * 4;
      if (p > len || k < 3) throw new Error('DKB1: truncated');
      K += k; if (k > kmax) kmax = k;
    }
    RINGS = new Float32Array(K * 2);
    const ringOff = new Uint32Array(n + 1), meta = new Float64Array(n * 7), ids = new Uint32Array(n), info = new Uint32Array(n);
    let vo = 0;
    for (let b = 0; b < n; b++) {
      const rp = REC[b];
      const hd = dv.getUint16(rp, true), fl = dv.getUint8(rp + 2), st = dv.getUint8(rp + 3), id = dv.getUint32(rp + 4, true), k = dv.getUint16(rp + 8, true);
      const vp = rp + 10;
      let ar = 0;
      for (let i = 0; i < k; i++) {
        const j = i + 1 === k ? 0 : i + 1;
        ar += dv.getInt16(vp + i * 4, true) * dv.getInt16(vp + j * 4 + 2, true) - dv.getInt16(vp + j * 4, true) * dv.getInt16(vp + i * 4 + 2, true);
      }
      const rev = ar > 0;
      let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9, cx = 0, cz = 0;
      for (let i = 0; i < k; i++) {
        const x = x0 + dv.getInt16(vp + i * 4, true) / 10, z = z0 + dv.getInt16(vp + i * 4 + 2, true) / 10;
        if (x < minx) minx = x; if (x > maxx) maxx = x; if (z < minz) minz = z; if (z > maxz) maxz = z;
        cx += x; cz += z;
      }
      ringOff[b] = vo;
      for (let i = 0; i < k; i++) {
        const s = rev ? k - 1 - i : i;
        RINGS[(vo + i) * 2] = x0 + dv.getInt16(vp + s * 4, true) / 10; RINGS[(vo + i) * 2 + 1] = z0 + dv.getInt16(vp + s * 4 + 2, true) / 10;
      }
      const h = hd / 10, m = b * 7;
      meta[m] = minx; meta[m + 1] = maxx; meta[m + 2] = minz; meta[m + 3] = maxz; meta[m + 4] = cx / k; meta[m + 5] = cz / k; meta[m + 6] = h;
      ids[b] = id;
      const v = variants ? pickVariant(id, fl, st, h) : 0;
      info[b] = (fl | (st << 8) | (v << 16)) >>> 0;
      vo += k;
    }
    ringOff[n] = vo;
    const res = { n, K, x0, z0, rings: RINGS, ringOff, meta, ids, info, roofTris: 0, groups: null };
    if (!wantMesh) return res;

    const CYLV = nCyl / 3, DOMEV = nDome / 3, CONEV = nCone / 3;
    let c0 = 0, c1 = 0, c2 = 0, c3 = 0, c4 = 0;
    for (let b = 0; b < n; b++) {
      if (hasMask && mask[b] !== 0) continue;
      const k = ringOff[b + 1] - ringOff[b], h = meta[b * 7 + 6], inf = info[b], id = ids[b];
      const mosque = (inf & 1) !== 0, shed = (inf & 2) !== 0, v = inf >>> 16;
      let w = 0, s = 0;
      if (v === 2) { w = 18 * k; c3 += 21 * k + 200; }
      else {
        if (shed) w = 6 * k;
        else if (h > 3.6) { if (mosque) w = 12 * k; else { w = 6 * k; s = 6 * k; } }
        else s = 6 * k;
        if (v === 1) c3 += 45 * k + 18 * MAXCOL + 18;
        else c3 += 3 * k + (h > 6 ? 6 * k : 0) + 72 + (mosque ? 5 * CYLV + DOMEV + CONEV : 0);
      }
      if ((id & 1) === 0) c0 += w; else c1 += w;
      c2 += s;
      if (v === 0 && !mosque && h > 14 && id % 9 === 0) { c3 += 6 + 72; c4 += 6; }
    }
    setupEarcut(kmax);
    setGroup(0, c0, true); setGroup(1, c1, true); setGroup(2, c2, true); setGroup(3, c3, false); setGroup(4, c4, true);
    RP = G[3].P; RC = G[3].C; RK = 0;

    let roofTris = 0;
    for (let b = 0; b < n; b++) {
      if (hasMask && mask[b] !== 0) continue;
      const r0 = ringOff[b], k = ringOff[b + 1] - r0;
      RO = r0 * 2;
      const m = b * 7;
      const minx = meta[m], maxx = meta[m + 1], minz = meta[m + 2], maxz = meta[m + 3], cx = meta[m + 4], cz = meta[m + 5], h = meta[m + 6];
      const inf = info[b], id = ids[b];
      const mosque = (inf & 1) !== 0, shed = (inf & 2) !== 0, v = inf >>> 16;
      const WT = id & 1;
      let cr, cg, cbl;
      if (mosque) { cr = col(C_MOSQUE); cg = col(C_MOSQUE + 1); cbl = col(C_MOSQUE + 2); }
      else {
        const ci = (Math.imul(id, 2654435761 | 0) >>> 0) % 12, sh = 0.9 + ((id * 40503) % 19) / 100;
        cr = col(ci * 3) * sh; cg = col(ci * 3 + 1) * sh; cbl = col(ci * 3 + 2) * sh;
      }
      const shop = (id * 7) % 8;
      let hw = h, U = 0;
      if (v !== 0) rs = (id ^ 0xa511e9b3) | 0;
      if (v === 1) {
        const F = storeysOf(h, (inf >>> 8) & 255);
        const r = rnd();
        U = Math.min(1 + Math.floor(r * r * 4), F - 1);
        hw = h * (F - U) / F;
      }
      G[3].k = RK;
      let u = 0;
      for (let i = 0; i < k; i++) {
        const j = i + 1 === k ? 0 : i + 1;
        const px = rx(i), pz = rz(i), qx = rx(j), qz = rz(j);
        const dx = qx - px, dz = qz - pz;
        let len = Math.sqrt(dx * dx + dz * dz); if (len === 0) len = 1;
        const nx = -(qz - pz) / len, nz = (qx - px) / len;
        if (v === 2) {
          const ns = len > 14 ? 3 : len > 7 ? 2 : 1;
          let low = 1e9;
          for (let s = 0; s < ns; s++) {
            const t0 = s / ns, t1 = (s + 1) / ns;
            const ax = px + dx * t0, az = pz + dz * t0, bx = px + dx * t1, bz = pz + dz * t1;
            const ya = h * (1 - (0.3 + 0.4 * rnd())), yb = h * (1 - (0.3 + 0.4 * rnd()));
            quadT(WT, ax, az, bx, bz, ya, yb, (u + t0 * len) / 16, (u + t1 * len) / 16, nx, nz, cr, cg, cbl, 0.72, 0.42);
            if (ya < low) low = ya; if (yb < low) low = yb;
          }
          ETOP[i] = low;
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
        if (v === 0 && h > 6) {
          const pr = cr * .95, pg = cg * .95, pb = cbl * .95;
          rv(px, h, pz, pr, pg, pb); rv(qx, h, qz, pr, pg, pb); rv(qx, h + 0.9, qz, pr, pg, pb);
          rv(px, h, pz, pr, pg, pb); rv(qx, h + 0.9, qz, pr, pg, pb); rv(px, h + 0.9, pz, pr, pg, pb);
        }
        u += len;
      }
      let kk = k;
      if (kk > 2 && rx(kk - 1) === rx(0) && rz(kk - 1) === rz(0)) kk--;
      const nt = earcut(kk);
      roofTris += nt;
      if (v === 1) { addUnfinished(k, nt, h, hw, U); continue; }
      if (v === 2) { addCollapsed(k, nt, minx, maxx, minz, maxz); continue; }
      slabTop(nt, h, cr * .72, cg * .7, cbl * .68);
      if (h > 6 && maxx - minx > 9 && maxz - minz > 9 && inPoly(cx, cz, k)) {
        addBox(cx, h, cz, 2.6, 2.5, 2.6, cr * .9, cg * .9, cbl * .9);
        if (inPoly(cx + 2.3, cz, k)) addBox(cx + 2.3, h, cz, 1.1, 1.3, 1.1, col(C_TANK), col(C_TANK + 1), col(C_TANK + 2));
      }
      if (mosque) addMosque(k, minx, maxx, minz, maxz, cx, cz, h, id);
      else if (h > 14 && id % 9 === 0) addBillboard(k, h, id);
    }
    G[3].k = RK;
    res.roofTris = roofTris;
    // roof normals, as computeVertexNormals() + normalizeNormals() on a non-indexed mesh
    const RN = G[3].N;
    for (let v = 0; v < RK; v += 3) {
      const a = v * 3;
      const ax = RP[a], ay = RP[a + 1], az = RP[a + 2], bx = RP[a + 3], by = RP[a + 4], bz = RP[a + 5], qx = RP[a + 6], qy = RP[a + 7], qz = RP[a + 8];
      const cbx = qx - bx, cby = qy - by, cbz = qz - bz, abx = ax - bx, aby = ay - by, abz = az - bz;
      const nx = Math.fround(cby * abz - cbz * aby), ny = Math.fround(cbz * abx - cbx * abz), nz = Math.fround(cbx * aby - cby * abx);
      let l = Math.sqrt(nx * nx + ny * ny + nz * nz); if (l === 0) l = 1;
      const s = 1 / l;
      for (let q = 0; q < 9; q += 3) { RN[a + q] = nx * s; RN[a + q + 1] = ny * s; RN[a + q + 2] = nz * s; }
    }
    res.groups = G.map((T, g) => {
      const cnt = T.k, P = T.P.slice(0, cnt * 3);
      const bounds = new Float32Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
      for (let q = 0; q < cnt * 3; q += 3) {
        const x = P[q], y = P[q + 1], z = P[q + 2];
        if (x < bounds[0]) bounds[0] = x; if (x > bounds[3]) bounds[3] = x; if (y < bounds[1]) bounds[1] = y; if (y > bounds[4]) bounds[4] = y; if (z < bounds[2]) bounds[2] = z; if (z > bounds[5]) bounds[5] = z;
      }
      return { name: GROUPS[g], count: cnt, position: P, normal: T.N.slice(0, cnt * 3), uv: T.U ? T.U.slice(0, cnt * 2) : null, color: T.C.slice(0, cnt * 3), bounds };
    });
    for (const T of G) { T.P = T.N = T.U = T.C = null; }
    RP = RC = null;
    return res;
  }

  /** Earcut on a Float32Array ring of k x,z pairs: Int32Array of vertex-index triples (as THREE.ShapeUtils). */
  function triangulate(ring, k = ring.length / 2) {
    RINGS = ring; RO = 0; setupEarcut(k);
    const t = earcut(k);
    return TRI.slice(0, t * 3);
  }
  return { wasm: false, build, triangulate };
}

export const kernelJS = createKernelJS();

// ================================================================ the WASM kernel, same interface
/** source: a Response or Promise<Response> (instantiateStreaming), or a BufferSource / WebAssembly.Module. */
export async function instantiateKernelWasm(source, T = makeTables()) {
  let inst;
  if (source instanceof WebAssembly.Module) inst = await WebAssembly.instantiate(source, {});
  else if (source instanceof ArrayBuffer || ArrayBuffer.isView(source)) inst = (await WebAssembly.instantiate(source, {})).instance;
  else {
    const res = await source;
    if (!res.ok) throw new Error('kernels.wasm: HTTP ' + res.status);
    try { inst = (await WebAssembly.instantiateStreaming(res.clone(), {})).instance; } // needs Content-Type: application/wasm
    catch { inst = (await WebAssembly.instantiate(await res.arrayBuffer(), {})).instance; }
  }
  const X = inst.exports, mem = X.memory;
  const tab = X.init(T.box.length, T.dome.length, T.cyl.length, T.cone.length);
  let o = tab;
  for (const A of [T.box, T.dome, T.cyl, T.cone]) { new Float32Array(mem.buffer, o, A.length).set(A); o += A.length * 4; }
  new Float64Array(mem.buffer, X.colPtr(), T.colors.length).set(T.colors);
  const DESC = X.descPtr();
  const F_MASK_ = X.F_MASK.value, F_MESH_ = X.F_MESH.value, F_NOV_ = X.F_NOVARIANTS.value;

  function build(bytes, mask = null, flags = F_MESH) {
    const len = bytes.byteLength, n = len >= 8 ? new DataView(bytes.buffer, bytes.byteOffset, len).getUint32(4, true) : 0;
    const inp = X.prepare(len, mask ? n : 0);
    new Uint8Array(mem.buffer, inp, len).set(bytes);
    if (mask) new Uint8Array(mem.buffer, inp + len, n).set(mask.subarray(0, n));
    const f = (mask ? F_MASK_ : 0) | (flags & F_MESH ? F_MESH_ : 0) | (flags & F_NOVARIANTS ? F_NOV_ : 0);
    const r = X.build(len, f);
    if (r === -1) throw new Error('DKB1: bad magic');
    if (r < 0) throw new Error('DKB1: truncated');
    const buf = mem.buffer, D = new Uint32Array(buf, DESC, 256), DF = new Float32Array(buf, DESC, 256);
    const K = D[2];
    const res = {
      n, K, x0: DF[8], z0: DF[9],
      rings: new Float32Array(buf, D[3], K * 2).slice(), ringOff: new Uint32Array(buf, D[4], n + 1).slice(),
      meta: new Float64Array(buf, D[5], n * 7).slice(), ids: new Uint32Array(buf, D[6], n).slice(), info: new Uint32Array(buf, D[7], n).slice(),
      roofTris: 0, groups: null,
    };
    if (!(flags & F_MESH)) return res;
    res.roofTris = D[10];
    res.groups = GROUPS.map((name, g) => {
      const s = 16 + g * 16, cnt = D[s];
      return {
        name, count: cnt,
        position: new Float32Array(buf, D[s + 1], cnt * 3).slice(), normal: new Float32Array(buf, D[s + 2], cnt * 3).slice(),
        uv: g === 3 ? null : new Float32Array(buf, D[s + 3], cnt * 2).slice(), color: new Float32Array(buf, D[s + 4], cnt * 3).slice(),
        bounds: DF.slice(s + 5, s + 11),
      };
    });
    return res;
  }
  function triangulate(ring, k = ring.length / 2) {
    const inp = X.prepare(k * 8, 0);
    new Float32Array(mem.buffer, inp, k * 2).set(ring.subarray(0, k * 2));
    const t = X.triangulate(inp, k), D = new Uint32Array(mem.buffer, DESC, 256);
    return new Int32Array(mem.buffer, D[11], t * 3).slice();
  }
  return { wasm: true, build, triangulate, memory: mem };
}

// ================================================================ helpers on results
/** Per-tile collision grid: cells of `cell` m covering each kept building's bbox. keys = [gx, gz, ...], CSR start/items. */
export function tileGrid(res, cell = 25, mask = null) {
  const { n, meta } = res, cells = new Map();
  for (let b = 0; b < n; b++) {
    if (mask && mask[b]) continue;
    const m = b * 7;
    const gx0 = Math.floor(meta[m] / cell), gx1 = Math.floor(meta[m + 1] / cell), gz0 = Math.floor(meta[m + 2] / cell), gz1 = Math.floor(meta[m + 3] / cell);
    for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
      const key = (gx + 32768) * 65536 + (gz + 32768); let a = cells.get(key);
      if (!a) cells.set(key, a = []);
      a.push(b);
    }
  }
  const nc = cells.size, keys = new Int32Array(nc * 2), start = new Uint32Array(nc + 1);
  let total = 0; for (const a of cells.values()) total += a.length;
  const items = new Uint32Array(total);
  let c = 0, o = 0;
  for (const [key, a] of cells) {
    keys[c * 2] = Math.floor(key / 65536) - 32768; keys[c * 2 + 1] = key % 65536 - 32768;
    start[c] = o; items.set(a, o); o += a.length; c++;
  }
  start[nc] = o;
  return { cell, keys, start, items };
}

/** Building records for a decoded tile (rings are views into res.rings). */
export function tileBuildings(res, mask = null) {
  const out = [];
  for (let b = 0; b < res.n; b++) {
    if (mask && mask[b]) continue;
    const m = b * 7, inf = res.info[b];
    out.push({
      ring: res.rings.subarray(res.ringOff[b] * 2, res.ringOff[b + 1] * 2), h: res.meta[m + 6], flags: inf & 255, storeys: (inf >>> 8) & 255,
      id: res.ids[b], variant: inf >>> 16, minx: res.meta[m], maxx: res.meta[m + 1], minz: res.meta[m + 2], maxz: res.meta[m + 3],
      cx: res.meta[m + 4], cz: res.meta[m + 5],
    });
  }
  return out;
}

// ================================================================ the geometry job handler (geom.worker.js, or inline)
/**
 * Message protocol, main thread -> worker:
 *   { type: 'tile', id, buf, variants, phase: 'all' | 'collide' }  decode (and with 'all' also build meshes)
 *   { type: 'mesh', id, mask }    second phase after 'collide': meshes from the kept tile without the masked buildings
 *   { type: 'rings', id, buf, variants }  decode only, nothing kept (fetchTileRings)
 *   { type: 'drop', id }          forget a kept tile
 * Worker -> main thread: { type, id, ms, res?, grid?, groups?, roofTris?, error? } with every typed array transferred.
 */
export function createGeomHandler(kernel) {
  const kept = new Map();
  const collision = r => ({ n: r.n, K: r.K, x0: r.x0, z0: r.z0, rings: r.rings, ringOff: r.ringOff, meta: r.meta, ids: r.ids, info: r.info });
  const xfer = (...arrs) => arrs.filter(Boolean).map(a => a.buffer);
  const groupXfer = gs => gs.flatMap(g => xfer(g.position, g.normal, g.uv, g.color, g.bounds));
  return function handle(m) {
    const t0 = performance.now();
    try {
      if (m.type === 'drop') { kept.delete(m.id); return null; }
      const vf = m.variants === false ? F_NOVARIANTS : 0;
      if (m.type === 'rings') {
        const r = kernel.build(new Uint8Array(m.buf), null, vf);
        const res = collision(r);
        return { msg: { type: 'rings', id: m.id, ms: performance.now() - t0, res }, transfer: xfer(res.rings, res.ringOff, res.meta, res.ids, res.info) };
      }
      if (m.type === 'tile') {
        const bytes = new Uint8Array(m.buf), all = m.phase !== 'collide';
        const r = kernel.build(bytes, null, (all ? F_MESH : 0) | vf), res = collision(r), grid = tileGrid(r, 25);
        if (!all) kept.set(m.id, { bytes, vf });
        const msg = { type: 'tile', id: m.id, ms: performance.now() - t0, res, grid, groups: all ? r.groups : null, roofTris: r.roofTris };
        return { msg, transfer: [...xfer(res.rings, res.ringOff, res.meta, res.ids, res.info, grid.keys, grid.start, grid.items), ...(all ? groupXfer(r.groups) : [])] };
      }
      if (m.type === 'mesh') {
        const k = kept.get(m.id); kept.delete(m.id);
        if (!k) throw new Error('mesh: tile ' + m.id + ' not kept');
        const r = kernel.build(k.bytes, m.mask || null, F_MESH | k.vf);
        return { msg: { type: 'mesh', id: m.id, ms: performance.now() - t0, groups: r.groups, roofTris: r.roofTris }, transfer: groupXfer(r.groups) };
      }
      throw new Error('unknown message ' + m.type);
    } catch (e) {
      kept.delete(m.id);
      return { msg: { type: m.type, id: m.id, ms: performance.now() - t0, error: String(e && e.message || e) }, transfer: [] };
    }
  };
}

/** Loads the WASM kernel (streaming, then ArrayBuffer), or falls back to kernelJS. Resolves to { kernel, error }. */
export async function loadKernel(wasmUrl, T = makeTables()) {
  try {
    if (typeof WebAssembly !== 'object') throw new Error('no WebAssembly');
    return { kernel: await instantiateKernelWasm(fetch(wasmUrl), T), error: null };
  } catch (e) {
    return { kernel: createKernelJS(T), error: String(e && e.message || e) };
  }
}
