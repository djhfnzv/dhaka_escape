// Today's main.js building code, copied verbatim where possible (PALETTE, bld records, addBox, addArr, addMosque,
// addBillboard, buildTile, flatMesh normals), run headless with the real three r170 to produce reference buffers.
import * as THREE from './three-ref/three.module.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const col = new THREE.Color();
const rgbOf = hex => { col.setHex(hex); return [col.r, col.g, col.b]; };
function pushTriUp(P, C, a, b, c, y, rgb) {
  if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) { const t = b; b = c; c = t; }
  P.push(a[0], y, a[1], b[0], y, b[1], c[0], y, c[1]);
  for (let i = 0; i < 3; i++) C.push(rgb[0], rgb[1], rgb[2]);
}
const BOXT = new THREE.BoxGeometry(1, 1, 1).toNonIndexed().attributes.position.array;
function addBox(P, C, x, y, z, sx, sy, sz, rgb) {
  for (let k = 0; k < 36; k++) { P.push(x + BOXT[k * 3] * sx, y + (BOXT[k * 3 + 1] + 0.5) * sy, z + BOXT[k * 3 + 2] * sz); C.push(rgb[0], rgb[1], rgb[2]); }
}
function inPoly(x, z, pts) {
  let ins = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i], zi = pts[i + 1], xj = pts[j], zj = pts[j + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}
export const PALETTE = [0xf1ece1, 0xe9dfc8, 0xf3e2b3, 0xe7c9c2, 0xcfe0d3, 0xd8d6d0, 0xbfb8ad, 0xb5614a, 0xe9e4f0, 0xf0d9a8, 0xc9d7df, 0xdcc6a0];
export const DOME = new THREE.SphereGeometry(1, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed().attributes.position.array;
export const CYL = new THREE.CylinderGeometry(1, 1, 1, 12).translate(0, 0.5, 0).toNonIndexed().attributes.position.array;
export const CONE = new THREE.ConeGeometry(1, 1, 12).translate(0, 0.5, 0).toNonIndexed().attributes.position.array;
export { BOXT, THREE };

/** bld records exactly as main.js makes them (no metro skip). */
export function makeBld(M) {
  const mosqueSet = new Set(M.mosques || []), bld = [];
  for (let bi = 0; bi < M.buildings.length; bi++) {
    const rec = M.buildings[bi], n = (rec.length - 1) / 2;
    let area = 0, cx = 0, cz = 0, minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for (let i = 0; i < n; i++) {
      const ax = rec[1 + i * 2], az = rec[2 + i * 2], j = (i + 1) % n, bx = rec[1 + j * 2], bz = rec[2 + j * 2];
      area += ax * bz - bx * az; cx += ax; cz += az;
      if (ax < minx) minx = ax; if (ax > maxx) maxx = ax; if (az < minz) minz = az; if (az > maxz) maxz = az;
    }
    const pts = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const s = area > 0 ? n - 1 - i : i; pts[i * 2] = rec[1 + s * 2]; pts[i * 2 + 1] = rec[2 + s * 2]; }
    cx /= n; cz /= n;
    bld.push({ mosque: mosqueSet.has(bi), pts, minx, maxx, minz, maxz, h: rec[0], cx, cz, ci: (bi * 2654435761 >>> 0) % PALETTE.length, sh: 0.9 + ((bi * 40503) % 19) / 100 });
  }
  return bld;
}

function addArr(P, C, A, x, y, z, sx, sy, sz, rgb) { for (let i = 0; i < A.length; i += 3) { P.push(x + A[i] * sx, y + A[i + 1] * sy, z + A[i + 2] * sz); C.push(rgb[0], rgb[1], rgb[2]); } }
function addMosque(P, C, b, pts, h, bi) {
  const r = clamp(Math.min(b.maxx - b.minx, b.maxz - b.minz) * 0.28, 1.8, 9), domeC = rgbOf(bi % 3 === 0 ? 0x2f7d4a : 0xf4f1ea), trim = rgbOf(0xe7dcc4), gold = rgbOf(0xd4af37);
  if (inPoly(b.cx, b.cz, pts)) {
    addArr(P, C, CYL, b.cx, h, b.cz, r * 0.9, r * 0.35, r * 0.9, trim);
    addArr(P, C, DOME, b.cx, h + r * 0.35, b.cz, r, r * 1.05, r, domeC);
    addArr(P, C, CYL, b.cx, h + r * 1.38, b.cz, 0.07, 1.4, 0.07, gold);
  }
  let mx = pts[0], mz = pts[1]; const dx = b.cx - mx, dz = b.cz - mz, dl = Math.hypot(dx, dz) || 1; mx += dx / dl * Math.min(2, dl * 0.4); mz += dz / dl * Math.min(2, dl * 0.4);
  const H = h + 10 + r * 1.5, white = rgbOf(0xf4f1ea);
  addArr(P, C, CYL, mx, 0, mz, 0.9, H, 0.9, white); addArr(P, C, CYL, mx, H * 0.72, mz, 1.3, 0.35, 1.3, trim);
  addArr(P, C, CYL, mx, H, mz, 1.1, 0.3, 1.1, trim); addArr(P, C, CONE, mx, H + 0.3, mz, 1.0, 2.8, 1.0, domeC);
}
function addBillboard(BB, P, C, pts, n, h, bi) {
  let best = -1, bl = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, l = Math.hypot(pts[j * 2] - pts[i * 2], pts[j * 2 + 1] - pts[i * 2 + 1]); if (l > bl) { bl = l; best = i; } }
  if (bl < 10) return;
  const j = (best + 1) % n, px = pts[best * 2], pz = pts[best * 2 + 1], qx = pts[j * 2], qz = pts[j * 2 + 1], ex = (qx - px) / bl, ez = (qz - pz) / bl, nx = -ez, nz = ex;
  const mx = (px + qx) / 2 - nx * 1.6, mz = (pz + qz) / 2 - nz * 1.6, y0 = h + 2.2, y1 = y0 + 3.6, W2 = 4.1, k = (bi >> 3) % 4;
  const ax = mx - ex * W2, az = mz - ez * W2, bx = mx + ex * W2, bz = mz + ez * W2, v0 = (3 - k) / 4, v1 = (4 - k) / 4;
  BB.p.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
  BB.u.push(0, v0, 1, v0, 1, v1, 0, v0, 1, v1, 0, v1);
  for (let q = 0; q < 6; q++) { BB.n.push(nx, 0, nz); BB.c.push(1, 1, 1); }
  const dark = rgbOf(0x3a3d42), ox = -nx * 0.12, oz = -nz * 0.12;
  P.push(bx + ox, y0, bz + oz, ax + ox, y0, az + oz, ax + ox, y1, az + oz, bx + ox, y0, bz + oz, ax + ox, y1, az + oz, bx + ox, y1, bz + oz);
  for (let q = 0; q < 6; q++) C.push(dark[0], dark[1], dark[2]);
  addBox(P, C, ax + ex * 1.2 + ox, h, az + ez * 1.2 + oz, 0.25, 2.4, 0.25, dark); addBox(P, C, bx - ex * 1.2 + ox, h, bz - ez * 1.2 + oz, 0.25, 2.4, 0.25, dark);
}
const TANK = rgbOf(0x1b1b1d);

/** main.js buildTile(t) for t.list, returning { wall0, wall1, shop, roof, ad } as Float32 attribute arrays. */
export function buildTileOld(bld, list) {
  const W = [0, 1].map(() => ({ p: [], n: [], u: [], c: [] })), SH = { p: [], n: [], u: [], c: [] }, BB = { p: [], n: [], u: [], c: [] }, rp = [], rc = [];
  const WHITE3 = [1, 1, 1];
  const quad = (T, px, pz, qx, qz, y0, y1, u0, u1, v0, v1, nx, nz, rgb, cb = 1, ct = 1) => {
    rgb = rgb || WHITE3;
    T.p.push(px, y0, pz, qx, y0, qz, qx, y1, qz, px, y0, pz, qx, y1, qz, px, y1, pz);
    T.u.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    for (const f of [cb, cb, ct, cb, ct, ct]) { T.n.push(nx, 0, nz); T.c.push(rgb[0] * f, rgb[1] * f, rgb[2] * f); }
  };
  for (const bi of list) {
    const b = bld[bi], pts = b.pts, n = pts.length / 2, h = b.h, WT = W[bi % 2];
    if (b.mosque) col.setHex(0xf1ede4); else col.setHex(PALETTE[b.ci]).multiplyScalar(b.sh); const rgb = [col.r, col.g, col.b], shop = (bi * 7) % 8;
    let u = 0;
    for (let i = 0; i < n; i++) {
      const px = pts[i * 2], pz = pts[i * 2 + 1], j = (i + 1) % n, qx = pts[j * 2], qz = pts[j * 2 + 1], len = Math.hypot(qx - px, qz - pz) || 1;
      const nx = -(qz - pz) / len, nz = (qx - px) / len;
      const su0 = shop / 8 + u / 48, su1 = su0 + len / 48;
      if (h > 3.6) {
        if (b.mosque) quad(WT, px, pz, qx, qz, 0, 3.2, u / 16, (u + len) / 16, 0, 0.25, nx, nz, rgb, 0.6, 0.9);
        else quad(SH, px, pz, qx, qz, 0, 3.2, su0, su1, 0, 1, nx, nz, null, 0.5, 1);
        quad(WT, px, pz, qx, qz, 3.2, h, u / 16, (u + len) / 16, 0.25, h / 12.8, nx, nz, rgb, 0.88, 1.04);
      } else quad(SH, px, pz, qx, qz, 0, h, su0, su1, 0, h / 3.2, nx, nz, null, 0.5, 1);
      if (h > 6) {
        rp.push(px, h, pz, qx, h, qz, qx, h + 0.9, qz, px, h, pz, qx, h + 0.9, qz, px, h + 0.9, pz);
        for (let k = 0; k < 6; k++) rc.push(rgb[0] * .95, rgb[1] * .95, rgb[2] * .95);
      }
      u += len;
    }
    const ring = []; for (let i = 0; i < n; i++) ring.push([pts[i * 2], pts[i * 2 + 1]]);
    const rr = [rgb[0] * .72, rgb[1] * .7, rgb[2] * .68];
    for (const tr of THREE.ShapeUtils.triangulateShape(ring.map(p => new THREE.Vector2(p[0], p[1])), [])) pushTriUp(rp, rc, ring[tr[0]], ring[tr[1]], ring[tr[2]], h, rr);
    if (h > 6 && b.maxx - b.minx > 9 && b.maxz - b.minz > 9 && inPoly(b.cx, b.cz, pts)) {
      addBox(rp, rc, b.cx, h, b.cz, 2.6, 2.5, 2.6, [rgb[0] * .9, rgb[1] * .9, rgb[2] * .9]);
      if (inPoly(b.cx + 2.3, b.cz, pts)) addBox(rp, rc, b.cx + 2.3, h, b.cz, 1.1, 1.3, 1.1, TANK);
    }
    if (b.mosque) addMosque(rp, rc, b, pts, h, bi);
    else if (h > 14 && bi % 9 === 0) addBillboard(BB, rp, rc, pts, n, h, bi);
  }
  const out = T => ({ position: new Float32Array(T.p), normal: new Float32Array(T.n), uv: new Float32Array(T.u), color: new Float32Array(T.c) });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3));
  g.computeVertexNormals();
  return { wall0: out(W[0]), wall1: out(W[1]), shop: out(SH), ad: out(BB), roof: { position: g.attributes.position.array, normal: g.attributes.normal.array, uv: null, color: g.attributes.color.array } };
}
