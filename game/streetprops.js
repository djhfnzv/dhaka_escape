// Street furniture for Nishi: traffic signals and police booths at big junctions, bus shelters,
// road signs, red barrier panels, cloth banners, tea stalls and fruit carts, cones and water barriers,
// manhole covers and drain grates.
//
// Placement is deterministic (seeded per road and per category), so a saved game finds the same streets.
// Definitions for the whole map live in typed arrays plus CSR spatial grids. Only props near the player
// are drawn, through InstancedMesh pools (one per prop part) refilled every ~0.3 s.
import { lang, pick, digits } from './i18n.js';

const TAU = Math.PI * 2;

// ---------------------------------------------------------------- prop types
export const PT = { SIGNAL: 0, BOOTH: 1, SHELTER: 2, SPEED: 3, NORICK: 4, ONEWAY: 5, BOARD: 6, BARRIER: 7, BANNER: 8, TEA: 9, CART: 10, CONE: 11, WBAR: 12, MANHOLE: 13, GRATE: 14 };
export const PT_NAMES = ['signal pole', 'police booth', 'bus shelter', 'speed sign', 'no-rickshaw sign', 'one-way sign', 'direction board', 'barrier panel', 'banner', 'tea stall', 'fruit cart', 'cone', 'water barrier', 'manhole', 'drain grate'];
const VIEW_R = [330, 330, 300, 240, 240, 240, 230, 200, 250, 200, 200, 200, 200, 110, 110]; // draw radius per type
const PROMPT_R = 2.5, COOLDOWN = 300, CYCLE = 30, GREEN = 12, AMBER = 3, MAX_DRIFT = 12, DECAL_Y = 0.185;

// ---------------------------------------------------------------- seeded RNG (mulberry32)
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const seedOf = (i, cat) => (Math.imul(i + 1, 0x9E3779B1) ^ Math.imul(cat + 101, 0x85EBCA77) ^ 0x5bd1e995) >>> 0;

// ---------------------------------------------------------------- CSR uniform grid (zero-allocation queries)
function makeGrid(half, cell) {
  const ox = -half[0] - 256, oz = -half[1] - 256;
  return { cell, ox, oz, nx: Math.ceil((half[0] * 2 + 512) / cell), nz: Math.ceil((half[1] * 2 + 512) / cell), start: null, items: null };
}
const gcx = (G, x) => Math.min(G.nx - 1, Math.max(0, Math.floor((x - G.ox) / G.cell)));
const gcz = (G, z) => Math.min(G.nz - 1, Math.max(0, Math.floor((z - G.oz) / G.cell)));
function gridBuild(G, n, x0, z0, x1, z1) {
  const N = G.nx * G.nz, cnt = new Int32Array(N + 1);
  for (let i = 0; i < n; i++) for (let iz = gcz(G, z0[i]), ez = gcz(G, z1[i]); iz <= ez; iz++) for (let ix = gcx(G, x0[i]), ex = gcx(G, x1[i]); ix <= ex; ix++) cnt[iz * G.nx + ix + 1]++;
  for (let c = 1; c <= N; c++) cnt[c] += cnt[c - 1];
  const items = new Int32Array(cnt[N]), fill = cnt.slice(0, N);
  for (let i = 0; i < n; i++) for (let iz = gcz(G, z0[i]), ez = gcz(G, z1[i]); iz <= ez; iz++) for (let ix = gcx(G, x0[i]), ex = gcx(G, x1[i]); ix <= ex; ix++) items[fill[iz * G.nx + ix]++] = i;
  G.start = cnt; G.items = items; return G;
}

// ================================================================ placement (pure; no THREE, no DOM)
export function buildStreetPropData(M, insideBuilding) {
  const R = M.roads, INFO = M.roadInfo, RH = M.roadH || [], HX = M.half[0], HZ = M.half[1], nR = R.length;
  const cls = new Uint8Array(nR), flg = new Uint8Array(nR), ground = new Uint8Array(nR);
  for (let i = 0; i < nR; i++) { const f = INFO[i] || [5, 0]; cls[i] = f[0]; flg[i] = f[1]; ground[i] = !Array.isArray(RH[i]) && !(f[1] & 10) ? 1 : 0; }
  // one-way carriageways of main roads: the right side holds the median, so use the left only
  // (applied up to cls 4, a safe superset of the cls <= 3 rule)
  const leftOnly = i => (flg[i] & 1) && cls[i] <= 4;
  const inMap = (x, z) => Math.abs(x) < HX - 3 && Math.abs(z) < HZ - 3;
  const nameOf = i => INFO[i] ? INFO[i][3] : -1;

  // ---- road segments of ground roads (no footways) for "is this spot on a carriageway?"
  const S0x = [], S0z = [], S1x = [], S1z = [], Shw = [], Sroad = [];
  for (let i = 0; i < nR; i++) {
    if (!ground[i] || cls[i] === 7) continue;
    const r = R[i];
    for (let k = 1; k + 3 < r.length; k += 2) { S0x.push(r[k]); S0z.push(r[k + 1]); S1x.push(r[k + 2]); S1z.push(r[k + 3]); Shw.push(r[0] / 2); Sroad.push(i); }
  }
  const nS = S0x.length, SG = makeGrid(M.half, 40);
  {
    const a = new Float32Array(nS), b = new Float32Array(nS), c = new Float32Array(nS), d = new Float32Array(nS);
    for (let j = 0; j < nS; j++) { const e = Shw[j] + 3; a[j] = Math.min(S0x[j], S1x[j]) - e; b[j] = Math.min(S0z[j], S1z[j]) - e; c[j] = Math.max(S0x[j], S1x[j]) + e; d[j] = Math.max(S0z[j], S1z[j]) + e; }
    gridBuild(SG, nS, a, b, c, d);
  }
  let segT = 0;
  function segD2(j, x, z) {
    const ax = S0x[j], az = S0z[j], ex = S1x[j] - ax, ez = S1z[j] - az, l2 = ex * ex + ez * ez;
    let t = l2 > 0 ? ((x - ax) * ex + (z - az) * ez) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; segT = t;
    const qx = ax + ex * t - x, qz = az + ez * t - z; return qx * qx + qz * qz;
  }
  function onRoad(x, z, margin) { // margin <= 3
    const c = gcz(SG, z) * SG.nx + gcx(SG, x);
    for (let q = SG.start[c], e = SG.start[c + 1]; q < e; q++) { const j = SG.items[q], l = Shw[j] + margin; if (segD2(j, x, z) < l * l) return true; }
    return false;
  }
  const NS = { j: -1, t: 0, d: 0 };
  function nearestSeg(x, z, maxD, ok) {
    NS.j = -1; let best = maxD * maxD; const cx = gcx(SG, x), cz = gcz(SG, z);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const ix = cx + a, iz = cz + b; if (ix < 0 || iz < 0 || ix >= SG.nx || iz >= SG.nz) continue;
      const c = iz * SG.nx + ix;
      for (let q = SG.start[c], e = SG.start[c + 1]; q < e; q++) { const j = SG.items[q]; if (!ok(Sroad[j])) continue; const d = segD2(j, x, z); if (d < best) { best = d; NS.j = j; NS.t = segT; } }
    }
    NS.d = Math.sqrt(best); return NS.j >= 0;
  }

  // ---- shared vertices: junctions are where roads have exactly equal coordinates
  const vmap = new Map();
  for (let i = 0; i < nR; i++) {
    if (cls[i] === 7) continue;
    const r = R[i], n = (r.length - 1) >> 1;
    for (let k = 0; k < n; k++) { const key = r[1 + 2 * k] + ',' + r[2 + 2 * k]; let e = vmap.get(key); if (!e) vmap.set(key, e = []); e.push(i, k); }
  }
  const bridgeAt = (i, k) => (flg[i] & 10) || (Array.isArray(RH[i]) && RH[i][k] > 0.3);
  const jvx = [], jvz = [], sigV = [];
  for (const e of vmap.values()) {
    if (e.length < 4) continue;
    let nd = 0, major = 0, gcount = 0, bridge = false;
    for (let p = 0; p < e.length; p += 2) {
      const i = e[p], br = bridgeAt(i, e[p + 1]); if (br) bridge = true;
      let dup = false; for (let q = 0; q < p; q += 2) if (e[q] === i) { dup = true; break; }
      if (dup) continue; nd++; if (cls[i] <= 3) major++; if (!br) gcount++;
    }
    if (nd < 2) continue;
    const x = R[e[0]][1 + 2 * e[1]], z = R[e[0]][2 + 2 * e[1]];
    if (gcount >= 2) { jvx.push(x); jvz.push(z); }
    if (major >= 2 && !bridge) sigV.push({ x, z, major, occ: e });
  }
  const JG = gridBuild(makeGrid(M.half, 40), jvx.length, jvx, jvz, jvx, jvz);
  function nearJunction(x, z, Rr) {
    const cx = gcx(JG, x), cz = gcz(JG, z), r2 = Rr * Rr;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const ix = cx + a, iz = cz + b; if (ix < 0 || iz < 0 || ix >= JG.nx || iz >= JG.nz) continue;
      const c = iz * JG.nx + ix;
      for (let q = JG.start[c], e = JG.start[c + 1]; q < e; q++) { const j = JG.items[q], dx = jvx[j] - x, dz = jvz[j] - z; if (dx * dx + dz * dz < r2) return true; }
    }
    return false;
  }

  // ---- prop records
  const pT = [], pX = [], pZ = [], pTh = [], pA = [], pB = [], pV = [], pRef = [];
  function addProp(t, x, z, th, a = 0, b = 0, v = 0, ref = -1) { pT.push(t); pX.push(x); pZ.push(z); pTh.push(th); pA.push(a); pB.push(b); pV.push(v); pRef.push(ref); return pT.length - 1; }
  const spotOK = (x, z, m) => inMap(x, z) && !insideBuilding(x, z) && !onRoad(x, z, m);
  function rectOK(x, z, th, hx, hz, m) { // centre and four corners of a footprint
    if (!spotOK(x, z, m)) return false;
    const c = Math.cos(th), s = Math.sin(th);
    for (let k = 0; k < 4; k++) { const lx = k & 1 ? hx : -hx, lz = k & 2 ? hz : -hz; if (!spotOK(x + lx * c + lz * s, z - lx * s + lz * c, m)) return false; }
    return true;
  }
  // simple proximity memory used to keep stops and stalls apart
  function prox(cell) {
    const m = new Map(), key = (a, b) => a * 65536 + b;
    return {
      add(x, z, v) { const k = key(Math.floor(x / cell), Math.floor(z / cell)); let a = m.get(k); if (!a) m.set(k, a = []); a.push(x, z, v); },
      near(x, z, Rr, test) {
        const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = m.get(key(cx + a, cz + b)); if (l) for (let q = 0; q < l.length; q += 3) if ((l[q] - x) ** 2 + (l[q + 1] - z) ** 2 < Rr * Rr && (!test || test(l[q + 2]))) return true; }
        return false;
      },
    };
  }

  // ---- arc-length walking along a road
  let CUM = new Float64Array(256);
  function prep(i) {
    const r = R[i], n = (r.length - 1) >> 1; if (n > CUM.length) CUM = new Float64Array(n * 2);
    CUM[0] = 0; for (let k = 1; k < n; k++) CUM[k] = CUM[k - 1] + Math.hypot(r[1 + 2 * k] - r[2 * k - 1], r[2 + 2 * k] - r[2 * k]);
    return n;
  }
  const W = { x: 0, z: 0, ux: 1, uz: 0 };
  function at(i, n, s) {
    const r = R[i]; let k = 0; while (k < n - 2 && CUM[k + 1] < s) k++;
    const x0 = r[1 + 2 * k], z0 = r[2 + 2 * k], x1 = r[3 + 2 * k], z1 = r[4 + 2 * k], L = CUM[k + 1] - CUM[k];
    if (L > 1e-6) { const t = Math.min(1, Math.max(0, (s - CUM[k]) / L)); W.x = x0 + (x1 - x0) * t; W.z = z0 + (z1 - z0) * t; W.ux = (x1 - x0) / L; W.uz = (z1 - z0) / L; }
    else { W.x = x0; W.z = z0; }
    return W;
  }

  // ================================================================ 1. junctions, signals, booths, direction boards
  const order = sigV.map((_, k) => k).sort((a, b) => sigV[b].major - sigV[a].major || sigV[a].x - sigV[b].x || sigV[a].z - sigV[b].z);
  const vProx = new Map(), VC = 32;
  sigV.forEach((v, k) => { const key = Math.floor(v.x / VC) * 65536 + Math.floor(v.z / VC); let a = vProx.get(key); if (!a) vProx.set(key, a = []); a.push(k); });
  const owner = new Int32Array(sigV.length).fill(-1), clusters = [];
  for (const a of order) {
    if (owner[a] >= 0) continue;
    const c = clusters.length, mem = [a], v = sigV[a]; owner[a] = c;
    const cx = Math.floor(v.x / VC), cz = Math.floor(v.z / VC);
    for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) { const l = vProx.get((cx + p) * 65536 + cz + q); if (l) for (const b of l) if (owner[b] < 0 && Math.hypot(sigV[b].x - v.x, sigV[b].z - v.z) < VC) { owner[b] = c; mem.push(b); } }
    clusters.push(mem);
  }
  const junctions = [], boards = [], jRnd = rng(0x51a7), diag = {};
  const DIRS = [1, -1];
  // signal pole candidates: [extra distance out along the arm, lateral offset beyond the kerb]
  const POLE_TRY = [0, 0.9, 0, 0.5, 2.5, 0.9, 2.5, 1.4, 5, 0.6, 5, 1.2, 8, 0.8, 11, 0.8, 14, 0.6, 0, 1.6];
  for (const mem of clusters) {
    let cx = 0, cz = 0; for (const m of mem) { cx += sigV[m].x; cz += sigV[m].z; } cx /= mem.length; cz /= mem.length;
    let Rc = 4; for (const m of mem) Rc = Math.max(Rc, Math.hypot(sigV[m].x - cx, sigV[m].z - cz));
    // arms: walk each ground road (cls <= 4) out of the junction
    const cands = [];
    for (const m of mem) {
      const v = sigV[m], occ = v.occ;
      for (let p = 0; p < occ.length; p += 2) {
        const i = occ[p], k = occ[p + 1]; if (!ground[i] || cls[i] > 4) continue;
        const r = R[i], n = (r.length - 1) >> 1;
        for (const dir of DIRS) {
          let kk = k + dir; if (kk < 0 || kk >= n) continue;
          let ex = r[1 + 2 * kk], ez = r[2 + 2 * kk];
          while (Math.hypot(ex - cx, ez - cz) < Rc + 22) { const k2 = kk + dir; if (k2 < 0 || k2 >= n) break; kk = k2; ex = r[1 + 2 * kk]; ez = r[2 + 2 * kk]; }
          const dd = Math.hypot(ex - cx, ez - cz); if (dd < Rc + 8) continue; // internal link
          const ow = flg[i] & 1;
          cands.push({ ang: Math.atan2(ez - cz, ex - cx), dx: (ex - cx) / dd, dz: (ez - cz) / dd, i, vx: v.x, vz: v.z, w: r[0], inc: !ow || dir < 0, out: !ow || dir > 0 });
        }
      }
    }
    cands.sort((a, b) => a.ang - b.ang || a.i - b.i);
    const arms = [];
    for (const c of cands) {
      let arm = null;
      for (const a of arms) { let d = Math.abs(c.ang - a.ang0); if (d > Math.PI) d = TAU - d; if (d < 0.45) { arm = a; break; } }
      if (!arm) arms.push(arm = { ang0: c.ang, sx: 0, sz: 0, cls: 9, name: -1, ncls: 9, mem: [] });
      arm.sx += c.dx; arm.sz += c.dz; arm.mem.push(c);
      if (cls[c.i] < arm.cls) arm.cls = cls[c.i];
      const ni = nameOf(c.i); if (ni >= 0 && cls[c.i] < arm.ncls) { arm.name = ni; arm.ncls = cls[c.i]; }
    }
    for (const a of arms) { const l = Math.hypot(a.sx, a.sz) || 1; a.dx = a.sx / l; a.dz = a.sz / l; a.ang = Math.atan2(a.dz, a.dx); }
    arms.sort((a, b) => a.ang - b.ang);
    if (arms.length < 3 || arms.filter(a => a.cls <= 3).length < 2) continue;
    let mhw = 0; for (const a of arms) for (const m of a.mem) mhw = Math.max(mhw, m.w / 2);
    const along = Rc + mhw + 2.5, J = junctions.length, a0 = arms[0].ang;
    const jun = { x: cx, z: cz, arms: arms.length, off: jRnd() * CYCLE, poles: 0, booth: false };
    junctions.push(jun);
    const poles = [];
    for (const a of arms) {
      const Lx = -a.dz, Lz = a.dx; // left of traffic approaching along -d
      let span = -1e9;
      for (const m of a.mem) if (m.inc) span = Math.max(span, (m.vx - cx) * Lx + (m.vz - cz) * Lz + m.w / 2);
      if (span < -1e8) continue; // exit-only arm (one-way away from the junction)
      a.inc = true; a.span = span = Math.max(span, 2.5);
      const g = Math.abs(Math.cos(a.ang - a0)) > 0.7071 ? 0 : 1, th = Math.atan2(a.dx, a.dz);
      let why = 0;
      for (let t = 0; t < POLE_TRY.length && why >= 0; t += 2) {
        const al = along + POLE_TRY[t], lat = span + POLE_TRY[t + 1], x = cx + a.dx * al + Lx * lat, z = cz + a.dz * al + Lz * lat;
        if (insideBuilding(x, z)) { why |= 1; continue; } if (onRoad(x, z, 0.3)) { why |= 2; continue; } if (!inMap(x, z) || poles.some(p => Math.hypot(p[0] - x, p[1] - z) < 3)) { why |= 4; continue; }
        addProp(PT.SIGNAL, x, z, th, 0, 0, g, J); poles.push([x, z]); jun.poles++; why = -1;
      }
      if (why >= 0) diag['pole' + why] = (diag['pole' + why] || 0) + 1;
      // green direction board some way before the junction, naming the crossing roads
      if (a.cls <= 3) {
        const hx = -a.dx, hz = -a.dz, lines = [];
        for (const b of arms) {
          if (b === a || b.name < 0 || b.name === a.name) continue;
          const kind = b.dx * hx + b.dz * hz > 0.6 ? 1 : b.dx * Lx + b.dz * Lz > 0 ? 0 : 2;
          if (!lines.some(l => l[0] === kind || l[1] === b.name)) lines.push([kind, b.name]);
        }
        if (lines.length) {
          lines.sort((p, q) => p[0] - q[0]);
          const c = Math.cos(th), s = Math.sin(th);
          for (const d of [30, 22, 40, 48]) {
            const al = along + d, lat = span + 1.7, x = cx + a.dx * al + Lx * lat, z = cz + a.dz * al + Lz * lat;
            if (spotOK(x, z, 0.2) && spotOK(x + 0.9 * c, z - 0.9 * s, 0.2) && spotOK(x - 0.9 * c, z + 0.9 * s, 0.2) && !nearJunction(x, z, 8)) {
              addProp(PT.BOARD, x, z, th, 0, 0, 0, boards.length); boards.push(lines); break;
            }
          }
        }
      }
    }
    // no-rickshaw signs where traffic turns into a trunk road or motorway (cls <= 1) from a lesser road
    if (arms.some(a => a.cls >= 2)) for (const a of arms) {
      if (a.cls > 1) continue;
      const Lx = a.dz, Lz = -a.dx; // left of traffic leaving along +d
      let span = -1e9; for (const m of a.mem) if (m.out) span = Math.max(span, (m.vx - cx) * Lx + (m.vz - cz) * Lz + m.w / 2);
      if (span < -1e8) continue;
      for (const d of [8, 12, 16]) {
        const al = along + d, x = cx + a.dx * al + Lx * (span + 0.7), z = cz + a.dz * al + Lz * (span + 0.7);
        if (spotOK(x, z, 0.2) && !poles.some(p => Math.hypot(p[0] - x, p[1] - z) < 2)) { addProp(PT.NORICK, x, z, Math.atan2(-a.dx, -a.dz)); break; }
      }
    }
    // traffic-police booth at the largest junctions, on a free corner
    if (arms.filter(a => a.cls <= 1).length >= 2) {
      for (let q = 0; q < arms.length && !jun.booth; q++) {
        const a1 = arms[q].ang; let gap = arms[(q + 1) % arms.length].ang - a1; if (gap <= 0) gap += TAU;
        if (gap < 0.9) continue;
        const bis = a1 + gap / 2, bx = Math.cos(bis), bz = Math.sin(bis);
        for (let t = 0; t < 3; t++) {
          const d = (Rc + mhw + 4) / Math.max(0.55, Math.sin(gap / 2)) + t * 3, x = cx + bx * d, z = cz + bz * d;
          if (!rectOK(x, z, 0, 0.85, 0.85, 0.3) || poles.some(p => Math.hypot(p[0] - x, p[1] - z) < 2.5)) continue;
          addProp(PT.BOOTH, x, z, Math.atan2(-bx, -bz), 0, 0, 0, J); jun.booth = true; break;
        }
      }
    }
  }
  const sigKeys = new Map(); // vertex key -> junction cluster centre, for barrier rows
  clusters.forEach(mem => { let cx = 0, cz = 0; for (const m of mem) { cx += sigV[m].x; cz += sigV[m].z; } cx /= mem.length; cz /= mem.length; let Rc = 4; for (const m of mem) Rc = Math.max(Rc, Math.hypot(sigV[m].x - cx, sigV[m].z - cz)); for (const m of mem) sigKeys.set(sigV[m].x + ',' + sigV[m].z, [cx, cz, Rc]); });

  // ================================================================ 2. bus stops on cls <= 2 roads
  const busP = prox(300);
  const BUS_TRY = [0, 1.2, 12, 1.2, -12, 1.2, 0, 0.95, 24, 1.2, -24, 1.2, 12, 0.95, -12, 0.95, 36, 1.2, -36, 1.2, 50, 1.2, 64, 1.2]; // [shift along, kerb offset]
  for (let i = 0; i < nR; i++) {
    if (!ground[i] || cls[i] > 2) continue;
    const n = prep(i), L = CUM[n - 1], w = R[i][0], rnd = rng(seedOf(i, 1));
    let s = 20 + rnd() * 500, side = leftOnly(i) ? 1 : rnd() < 0.5 ? 1 : -1;
    while (s < L - 12) {
      for (let t = 0; t < BUS_TRY.length; t += 2) {
        const ss = s + BUS_TRY[t]; if (ss < 8 || ss > L - 8) continue;
        at(i, n, ss);
        const lx = W.uz * side, lz = -W.ux * side, off = w / 2 + BUS_TRY[t + 1], x = W.x + lx * off, z = W.z + lz * off, th = Math.atan2(-lx, -lz);
        if (nearJunction(x, z, 20) || !rectOK(x, z, th, 2.25, 0.75, 0.1)) continue;
        const c = Math.cos(th), sn = Math.sin(th), px = x + 2.65 * c + 0.45 * sn, pz = z - 2.65 * sn + 0.45 * c;
        if (!spotOK(px, pz, 0.1) || busP.near(x, z, 250, v => Math.cos(v - th) > 0.5)) continue;
        addProp(PT.SHELTER, x, z, th, 0, 0, (rnd() * 4) | 0); busP.add(x, z, th); break;
      }
      s += 450 + rnd() * 150; if (!leftOnly(i)) side = -side;
    }
  }

  // ================================================================ 3. road signs
  for (let i = 0; i < nR; i++) {
    if (!ground[i] || cls[i] > 6 || cls[i] === 7) continue;
    const n = prep(i), L = CUM[n - 1], w = R[i][0], c = cls[i], ow = flg[i] & 1;
    // speed limit circles on main roads, on the left of each travel direction, facing the drivers
    if (c <= 4) {
      const rnd = rng(seedOf(i, 2)), step = c <= 3 ? 650 : 1000;
      for (const dir of DIRS) {
        if (ow && dir < 0) continue;
        for (let s = 60 + rnd() * step * 0.8; s < L - 30; s += step + rnd() * 250) {
          at(i, n, s); const gx = W.ux * dir, gz = W.uz * dir, off = w / 2 + 0.7, x = W.x + gz * off, z = W.z - gx * off;
          if (!nearJunction(x, z, 15) && spotOK(x, z, 0.2)) addProp(PT.SPEED, x, z, Math.atan2(-gx, -gz));
        }
      }
    }
    // no-rickshaw signs where traffic enters a trunk road or motorway
    if (c <= 1 && L > 50) {
      const r = R[i];
      for (const end of DIRS) {
        if (end < 0 && ow) continue; // one-way: traffic only enters at the start
        const k = end > 0 ? 0 : n - 1, e = vmap.get(r[1 + 2 * k] + ',' + r[2 + 2 * k]);
        let cont = false; if (e) for (let p = 0; p < e.length; p += 2) if (e[p] !== i && cls[e[p]] <= 1) cont = true;
        if (cont) continue;
        const s = end > 0 ? 20 : L - 20; at(i, n, s);
        const gx = W.ux * end, gz = W.uz * end, off = w / 2 + 0.7, x = W.x + gz * off, z = W.z - gx * off;
        if (spotOK(x, z, 0.2)) addProp(PT.NORICK, x, z, Math.atan2(-gx, -gz));
      }
    }
    // one-way arrows: blue plates on the left pavement facing across the road, arrow pointing along traffic
    if (ow && L > 35) {
      const rnd = rng(seedOf(i, 3));
      for (let s = 15; s < L - 15; s += c <= 4 ? 380 + rnd() * 150 : 1e9) {
        at(i, n, s); const off = w / 2 + 0.6, x = W.x + W.uz * off, z = W.z - W.ux * off;
        if (spotOK(x, z, 0.2)) addProp(PT.ONEWAY, x, z, Math.atan2(-W.uz, W.ux));
      }
    }
  }

  // ================================================================ 4. red barrier panels near junctions on cls <= 2 roads
  for (let i = 0; i < nR; i++) {
    if (!ground[i] || cls[i] > 2) continue;
    const r = R[i], n = prep(i), L = CUM[n - 1], w = R[i][0], rnd = rng(seedOf(i, 4));
    for (let k = 0; k < n; k++) {
      const J = sigKeys.get(r[1 + 2 * k] + ',' + r[2 + 2 * k]); if (!J) continue;
      const keep = J[2] + w / 2 + 9;
      for (const dir of DIRS) {
        for (const side of DIRS) {
          if (side < 0 && leftOnly(i)) continue;
          if (rnd() > 0.6) continue;
          const N = 3 + (rnd() * 5 | 0), v0 = rnd() * 4 | 0;
          for (let q = 0, placed = 0; placed < N && q < N + 40; q++) {
            const s = CUM[k] + dir * (6 + q * 2.05); if (s < 1 || s > L - 1) break;
            at(i, n, s); const lx = W.uz * side, lz = -W.ux * side, off = w / 2 + 0.55, x = W.x + lx * off, z = W.z + lz * off;
            if (Math.hypot(x - J[0], z - J[1]) < keep) continue; // still inside the junction box
            const th = Math.atan2(-lx, -lz); // ad faces the road
            if (!rectOK(x, z, th, 1.0, 0.05, 0.15)) break;
            addProp(PT.BARRIER, x, z, th, 0, 0, (v0 + q) % 4); placed++;
          }
        }
      }
    }
  }

  // ================================================================ 5. cloth banners across service and residential roads
  for (let i = 0; i < nR; i++) {
    if (!ground[i] || (cls[i] !== 5 && cls[i] !== 6) || R[i][0] > 12) continue;
    const n = prep(i), L = CUM[n - 1], w = R[i][0], rnd = rng(seedOf(i, 5)), lo = cls[i] === 6 ? 170 : 260, hi = cls[i] === 6 ? 300 : 420;
    for (let s = 30 + rnd() * lo; s < L - 15; s += lo + rnd() * (hi - lo)) {
      at(i, n, s);
      if (nearJunction(W.x, W.z, 12) || insideBuilding(W.x, W.z)) continue;
      // each end is a bamboo pole on the pavement, or the rope is tied to a building wall flush with the lane
      const o = w / 2 + 0.35, ax = W.x + W.uz * o, az = W.z - W.ux * o, bx = W.x - W.uz * o, bz = W.z + W.ux * o;
      if (!inMap(ax, az) || !inMap(bx, bz)) continue;
      const wa = insideBuilding(ax, az), wb = insideBuilding(bx, bz);
      if ((!wa && onRoad(ax, az, 0.1)) || (!wb && onRoad(bx, bz, 0.1))) continue;
      addProp(PT.BANNER, W.x, W.z, Math.atan2(W.ux, W.uz), o, Math.min(4.5, w * 0.75 + 0.6), ((rnd() * 6) | 0) | (wa ? 0 : 8) | (wb ? 0 : 16));
    }
  }

  // ================================================================ 6. tea stalls and fruit carts
  const stallP = prox(64), stallRoad = i => ground[i] && cls[i] >= 1 && cls[i] <= 6 && R[i][0] >= 3;
  function tryStall(i, x0, z0, ux, uz, side, rnd) {
    const w = R[i][0];
    const Lx = uz * side, Lz = -ux * side, th = Math.atan2(-Lx, -Lz);
    for (const off of [w / 2 + 1.1, w / 2 + 0.75]) {
      const x = x0 + Lx * off, z = z0 + Lz * off;
      if (stallP.near(x, z, 30) || nearJunction(x, z, 10) || busP.near(x, z, 15) || !rectOK(x, z, th, 0.8, 0.5, off - w / 2 - 0.6)) continue;
      addProp(rnd() < 0.72 ? PT.TEA : PT.CART, x, z, th); stallP.add(x, z, 0); return true;
    }
    return false;
  }
  for (let k = 0; k < M.pois.length; k++) {
    const p = M.pois[k]; if (p[2] !== 'f') continue;
    const rnd = rng(seedOf(k, 20)); if (rnd() > 0.45) continue;
    if (!nearestSeg(p[0], p[1], 35, stallRoad)) continue;
    const j = NS.j, i = Sroad[j], ex = S1x[j] - S0x[j], ez = S1z[j] - S0z[j], l = Math.hypot(ex, ez); if (l < 1e-3) continue;
    const ux = ex / l, uz = ez / l, x0 = S0x[j] + ex * NS.t, z0 = S0z[j] + ez * NS.t;
    let side = (p[0] - x0) * uz + (p[1] - z0) * -ux >= 0 ? 1 : -1; if (leftOnly(i)) side = 1;
    tryStall(i, x0, z0, ux, uz, side, rnd);
  }
  for (let i = 0; i < nR; i++) {
    if (!stallRoad(i) || cls[i] < 2) continue;
    const n = prep(i), L = CUM[n - 1], rnd = rng(seedOf(i, 6)), minor = cls[i] >= 5;
    for (let s = 40 + rnd() * 400; s < L - 20; s += (minor ? 450 : 600) + rnd() * 400) {
      if (rnd() > (minor ? 0.3 : 0.22)) continue;
      at(i, n, s); tryStall(i, W.x, W.z, W.ux, W.uz, leftOnly(i) || rnd() < 0.5 ? 1 : -1, rnd);
    }
  }

  // ================================================================ 7. cones and orange water-filled barriers
  for (let i = 0; i < nR; i++) {
    if (!ground[i]) continue;
    const n = prep(i), L = CUM[n - 1], w = R[i][0];
    if (cls[i] === 8) { // construction: cones along both edges at each end, barriers across the ends
      for (const end of DIRS) {
        for (let d = 3; d < Math.min(30, L / 2); d += 4) {
          at(i, n, end > 0 ? d : L - d);
          for (const side of DIRS) { const o = (w / 2 - 0.3) * side, x = W.x + W.uz * o, z = W.z - W.ux * o; if (inMap(x, z) && !insideBuilding(x, z)) addProp(PT.CONE, x, z, d * 1.3); }
        }
        at(i, n, end > 0 ? 1.5 : L - 1.5);
        for (let o = -w / 2 + 0.7; o <= w / 2 - 0.6; o += 1.3) { const x = W.x + W.uz * o, z = W.z - W.ux * o; if (inMap(x, z) && !insideBuilding(x, z)) addProp(PT.WBAR, x, z, Math.atan2(W.ux, W.uz)); }
      }
      continue;
    }
    if (cls[i] > 4 || L < 60) continue;
    const rnd = rng(seedOf(i, 7));
    for (let s = 150 + rnd() * 900; s < L - 40; s += 1200 + rnd() * 1000) {
      if (rnd() > 0.55) continue;
      const side = leftOnly(i) || rnd() < 0.5 ? 1 : -1;
      at(i, n, s); if (nearJunction(W.x, W.z, 25)) continue;
      for (let k = 0; k < 6; k++) {
        at(i, n, s + k * 3); const o = (w / 2 - 0.45 - k * 0.3) * side, x = W.x + W.uz * o, z = W.z - W.ux * o;
        if (inMap(x, z) && !insideBuilding(x, z)) addProp(PT.CONE, x, z, k * 2.1 + s);
      }
      for (let k = 0; k < 2; k++) {
        at(i, n, s + 19 + k * 1.3); const o = (w / 2 - 0.9) * side, x = W.x + W.uz * o, z = W.z - W.ux * o;
        if (inMap(x, z) && !insideBuilding(x, z)) addProp(PT.WBAR, x, z, Math.atan2(-W.uz, W.ux) + (rnd() - 0.5) * 0.2);
      }
    }
  }

  // ================================================================ 8. manhole covers and drain grates on service roads
  for (let i = 0; i < nR; i++) {
    if (!ground[i] || cls[i] !== 6) continue;
    const n = prep(i), L = CUM[n - 1], w = R[i][0], rnd = rng(seedOf(i, 8));
    for (let s = 15 + rnd() * 60; s < L - 5; s += 60 + rnd() * 60) {
      at(i, n, s); const o = (rnd() - 0.5) * w * 0.25, x = W.x + W.uz * o, z = W.z - W.ux * o;
      if (inMap(x, z) && !insideBuilding(x, z)) addProp(PT.MANHOLE, x, z, rnd() * TAU);
    }
    let side = rnd() < 0.5 ? 1 : -1;
    for (let s = 8 + rnd() * 30; s < L - 3; s += 35 + rnd() * 30) {
      at(i, n, s); const o = (w / 2 - 0.3) * side, x = W.x + W.uz * o, z = W.z - W.ux * o; side = -side;
      if (inMap(x, z) && !insideBuilding(x, z)) addProp(PT.GRATE, x, z, Math.atan2(-W.uz, W.ux));
    }
  }

  // ================================================================ pack into typed arrays, index
  const nP = pT.length;
  const P = { n: nP, type: Uint8Array.from(pT), x: Float32Array.from(pX), z: Float32Array.from(pZ), th: Float32Array.from(pTh), a: Float32Array.from(pA), b: Float32Array.from(pB), v: Uint8Array.from(pV), ref: Int32Array.from(pRef) };
  // stalls and pushables get their own index spaces
  const stallProp = [], pushProp = [];
  for (let i = 0; i < nP; i++) {
    const t = P.type[i];
    if (t === PT.TEA || t === PT.CART) { P.ref[i] = stallProp.length; stallProp.push(i); }
    else if (t === PT.CONE || t === PT.WBAR) { P.ref[i] = pushProp.length; pushProp.push(i); }
  }
  const stalls = { n: stallProp.length, prop: Int32Array.from(stallProp), x: new Float32Array(stallProp.length), z: new Float32Array(stallProp.length) };
  stallProp.forEach((i, k) => { stalls.x[k] = P.x[i]; stalls.z[k] = P.z[i]; });
  const push = { n: pushProp.length, prop: Int32Array.from(pushProp), kind: new Uint8Array(pushProp.length), hx: new Float32Array(pushProp.length), hz: new Float32Array(pushProp.length) };
  pushProp.forEach((i, k) => { push.kind[k] = P.type[i] === PT.WBAR ? 1 : 0; push.hx[k] = P.x[i]; push.hz[k] = P.z[i]; });

  // colliders: 0 circle, 1 oriented box, 2 pushable circle, 3 pushable box (current pose from runtime state)
  const cK = [], cX = [], cZ = [], cA = [], cB = [], cC = [], cS = [], cH = [], cR = [];
  function addC(kind, x, z, a, b, th, h, ref = -1) { cK.push(kind); cX.push(x); cZ.push(z); cA.push(a); cB.push(b); cC.push(Math.cos(th)); cS.push(Math.sin(th)); cH.push(h); cR.push(ref); }
  for (let i = 0; i < nP; i++) {
    const x = P.x[i], z = P.z[i], th = P.th[i], c = Math.cos(th), s = Math.sin(th), L = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
    switch (P.type[i]) {
      case PT.SIGNAL: addC(0, x, z, 0.16, 0, 0, 6); break;
      case PT.BOOTH: addC(0, x, z, 0.82, 0, 0, 3.2); break;
      case PT.SHELTER: { const b = L(0, -0.7); addC(1, b[0], b[1], 2.05, 0.08, th, 2.6); for (const sx of [-2, 2]) { const p = L(sx, 0.62); addC(0, p[0], p[1], 0.07, 0, 0, 2.6); } const p = L(2.65, 0.45); addC(0, p[0], p[1], 0.06, 0, 0, 2.7); break; }
      case PT.SPEED: case PT.NORICK: case PT.ONEWAY: addC(0, x, z, 0.06, 0, 0, 3); break;
      case PT.BOARD: for (const sx of [-0.9, 0.9]) { const p = L(sx, 0); addC(0, p[0], p[1], 0.07, 0, 0, 4); } break;
      case PT.BARRIER: addC(1, x, z, 1.0, 0.06, th, 0.95); break;
      case PT.BANNER: for (const sx of [-1, 1]) if (P.v[i] & (sx > 0 ? 8 : 16)) { const p = L(sx * P.a[i], 0); addC(0, p[0], p[1], 0.07, 0, 0, 6); } break;
      case PT.TEA: addC(1, x, z, 0.78, 0.48, th, 2.2); break;
      case PT.CART: addC(1, x, z, 0.9, 0.55, th, 1.3); break;
      case PT.CONE: addC(2, x, z, 0.22, 0, 0, 0.72, P.ref[i]); break;
      case PT.WBAR: addC(3, x, z, 0.6, 0.23, th, 0.8, P.ref[i]); break;
    }
  }
  const nC = cK.length;
  const col = { n: nC, kind: Uint8Array.from(cK), x: Float32Array.from(cX), z: Float32Array.from(cZ), a: Float32Array.from(cA), b: Float32Array.from(cB), c: Float32Array.from(cC), s: Float32Array.from(cS), h: Float32Array.from(cH), ref: Int32Array.from(cR) };
  const PG = gridBuild(makeGrid(M.half, 48), nP, P.x, P.z, P.x, P.z);
  const CG = gridBuild(makeGrid(M.half, 32), nC, col.x, col.z, col.x, col.z);
  const SGr = gridBuild(makeGrid(M.half, 32), stalls.n, stalls.x, stalls.z, stalls.x, stalls.z);
  const UG = gridBuild(makeGrid(M.half, 32), push.n, push.hx, push.hz, push.hx, push.hz);
  const jOff = Float32Array.from(junctions.map(j => j.off));
  const counts = {}; PT_NAMES.forEach(nm => { counts[nm] = 0; }); for (let i = 0; i < nP; i++) counts[PT_NAMES[P.type[i]]]++;
  return { diag, P, junctions, jOff, boards, stalls, push, col, PG, CG, SG: SGr, UG, counts, half: M.half };
}

// ================================================================ low-poly geometry builder (flat normals, vertex colours)
const s2l = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
const C = hex => [s2l((hex >> 16 & 255) / 255), s2l((hex >> 8 & 255) / 255), s2l((hex & 255) / 255)];
function GB() { return { p: [], n: [], c: [] }; }
function tri(g, ax, ay, az, bx, by, bz, cx, cy, cz, col, ox, oy, oz) { // winding fixed so the normal faces away from (ox, oy, oz)
  const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz); if (l < 1e-12) return; nx /= l; ny /= l; nz /= l;
  const mx = (ax + bx + cx) / 3 - ox, my = (ay + by + cy) / 3 - oy, mz = (az + bz + cz) / 3 - oz;
  if (nx * mx + ny * my + nz * mz < 0) { g.p.push(ax, ay, az, cx, cy, cz, bx, by, bz); nx = -nx; ny = -ny; nz = -nz; } else g.p.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  for (let k = 0; k < 3; k++) { g.n.push(nx, ny, nz); g.c.push(col[0], col[1], col[2]); }
}
const BOXF = [[0, 2, 6, 4], [1, 3, 7, 5], [0, 1, 5, 4], [2, 3, 7, 6], [0, 1, 3, 2], [4, 5, 7, 6]];
function box(g, cx, y0, cz, sx, sy, sz, col, tsx = 1, tsz = 1) { // y0 = bottom; tsx/tsz taper the top
  const P = [];
  for (let k = 0; k < 8; k++) { const top = k >> 1 & 1; P.push([cx + ((k & 1) - 0.5) * sx * (top ? tsx : 1), y0 + top * sy, cz + ((k >> 2 & 1) - 0.5) * sz * (top ? tsz : 1)]); }
  const ox = cx, oy = y0 + sy / 2, oz = cz;
  for (const f of BOXF) { const a = P[f[0]], b = P[f[1]], c = P[f[2]], d = P[f[3]]; tri(g, ...a, ...b, ...c, col, ox, oy, oz); tri(g, ...a, ...c, ...d, col, ox, oy, oz); }
}
function cyl(g, bx, by, bz, r0, r1, h, seg, col, axis = 'y', colFn = null) { // base centre, extends +h along axis
  const pt = (r, a, t) => axis === 'y' ? [bx + r * Math.cos(a), by + t * h, bz + r * Math.sin(a)] : axis === 'x' ? [bx + t * h, by + r * Math.cos(a), bz + r * Math.sin(a)] : [bx + r * Math.cos(a), by + r * Math.sin(a), bz + t * h];
  const o = pt(0, 0, 0.5), b0 = pt(0, 0, 0), t0 = pt(0, 0, 1);
  for (let k = 0; k < seg; k++) {
    const a0 = k / seg * TAU, a1 = (k + 1) / seg * TAU, cc = colFn ? colFn(k) : col;
    const A = pt(r0, a0, 0), B = pt(r0, a1, 0), Cc = pt(r1, a1, 1), Dd = pt(r1, a0, 1);
    tri(g, ...A, ...B, ...Cc, cc, ...o); tri(g, ...b0, ...A, ...B, cc, ...o);
    if (r1 > 0) { tri(g, ...A, ...Cc, ...Dd, cc, ...o); tri(g, ...t0, ...Dd, ...Cc, cc, ...o); }
  }
}
const COL = {
  steel: C(0x9aa3a8), grey: C(0x7d8288), dark: C(0x1e2022), black: C(0x111111), white: C(0xeeeeea), conc: C(0xcfcac0),
  blue: C(0x1f4fa0), red: C(0xc62828), orange: C(0xf26a12), wood: C(0x7a4a2a), woodL: C(0xa8733f), tarp: C(0x1f5fae),
};
function geoSignal() {
  const g = GB();
  for (let k = 0; k < 4; k++) cyl(g, 0, k * 0.3, 0, 0.1, 0.1, 0.3, 8, k & 1 ? COL.black : COL.white);
  cyl(g, 0, 1.2, 0, 0.09, 0.08, 4.3, 8, COL.grey);
  box(g, 1.6, 5.3, 0, 3.2, 0.1, 0.1, COL.grey); // mast arm over the road (local +x)
  box(g, 3.0, 5.15, 0, 0.06, 0.16, 0.06, COL.grey);
  const head = (x, y, z) => {
    box(g, x, y - 0.5, z, 0.36, 1.0, 0.24, COL.dark);
    box(g, x, y - 0.59, z - 0.13, 0.56, 1.18, 0.02, COL.black);
    for (const dy of [0.3, 0, -0.3]) box(g, x, y + dy + 0.11, z + 0.13, 0.28, 0.03, 0.15, COL.dark);
  };
  head(3.0, 4.65, 0); head(0, 3.0, 0.2);
  return g;
}
function geoLamp(row) { // the three lamp colours live in three meshes so one instance colour lights a whole row
  const g = GB(), dy = [0.3, 0, -0.3][row];
  cyl(g, 3.0, 4.65 + dy, 0.12, 0.1, 0.1, 0.02, 10, [1, 1, 1], 'z');
  cyl(g, 0, 3.0 + dy, 0.32, 0.1, 0.1, 0.02, 10, [1, 1, 1], 'z');
  return g;
}
function geoBooth() {
  const g = GB(), glass = C(0x24333d), stripe = C(0xf4f4f4), red = C(0xd32f2f);
  box(g, 0, 0, 0, 1.7, 0.22, 1.7, COL.conc);
  box(g, 0, 0.22, 0, 1.22, 0.62, 1.22, COL.blue);
  box(g, 0, 0.84, 0, 1.2, 1.0, 1.2, COL.white);
  box(g, 0, 1.12, 0.6, 0.9, 0.55, 0.03, glass); box(g, 0, 1.12, -0.6, 0.9, 0.55, 0.03, glass);
  box(g, 0.6, 1.12, 0, 0.03, 0.55, 0.9, glass); box(g, -0.6, 1.12, 0, 0.03, 0.55, 0.9, glass);
  box(g, 0, 1.84, 0, 1.4, 0.08, 1.4, COL.blue);
  box(g, 0, 1.92, 0.6, 1.24, 0.4, 0.03, COL.blue);
  cyl(g, 0, 1.92, 0, 0.035, 0.035, 1.1, 6, COL.grey);
  cyl(g, 0, 2.6, 0, 1.55, 0.04, 0.55, 12, red, 'y', k => k & 1 ? stripe : red); // striped umbrella
  return g;
}
function geoShelter() {
  const g = GB(), roof = C(0x2f6b5a), frame = C(0x5f6a70), side = C(0x6f8f9a);
  for (const sx of [-2, 2]) { cyl(g, sx, 0, -0.66, 0.05, 0.05, 2.55, 6, COL.steel); cyl(g, sx, 0, 0.62, 0.05, 0.05, 2.55, 6, COL.steel); }
  box(g, 0, 2.55, -0.02, 4.5, 0.07, 1.9, roof);
  box(g, 0, 2.5, 0.9, 4.5, 0.12, 0.06, roof);
  box(g, 0, 0.35, -0.71, 4.0, 1.95, 0.05, frame);
  box(g, 0, 0.45, -0.36, 3.0, 0.06, 0.42, COL.grey);
  for (const sx of [-1.3, 1.3]) box(g, sx, 0, -0.36, 0.06, 0.45, 0.36, COL.steel);
  for (const sx of [-2.03, 2.03]) box(g, sx, 0.5, -0.1, 0.03, 1.6, 1.0, side);
  cyl(g, 2.65, 0, 0.45, 0.04, 0.04, 2.75, 6, COL.steel);
  return g;
}
function geoBarrier() {
  const g = GB();
  for (const sx of [-0.98, 0.98]) { box(g, sx, 0, 0, 0.06, 1.0, 0.06, COL.dark); box(g, sx, 0, 0, 0.3, 0.04, 0.4, COL.dark); }
  box(g, 0, 0.22, 0, 1.9, 0.66, 0.03, COL.red);
  box(g, 0, 0.92, 0, 2.0, 0.06, 0.06, COL.white);
  box(g, 0, 0.15, 0, 2.0, 0.05, 0.05, COL.white);
  return g;
}
function geoTea() {
  const g = GB(), alu = C(0xc9ccd0), jar = C(0xe8e1c8), banana = C(0xe8c628);
  box(g, 0, 0, 0, 1.5, 0.95, 0.85, COL.wood);
  for (const y of [0.2, 0.45, 0.7]) box(g, 0, y, 0.43, 1.5, 0.04, 0.02, COL.woodL);
  box(g, 0, 0.95, 0, 1.62, 0.05, 0.95, COL.woodL);
  for (const [px, pz] of [[-0.76, -0.42], [0.76, -0.42], [-0.76, 0.42], [0.76, 0.42]]) box(g, px, 0, pz, 0.05, 2.15, 0.05, COL.wood);
  box(g, 0, 2.15, 0.2, 1.9, 0.04, 1.5, COL.tarp);
  cyl(g, -0.42, 1.0, 0.1, 0.14, 0.14, 0.07, 8, COL.dark); // stove
  cyl(g, -0.42, 1.07, 0.1, 0.12, 0.09, 0.18, 8, alu); // kettle
  cyl(g, -0.42, 1.25, 0.1, 0.05, 0.0, 0.06, 6, alu);
  box(g, -0.27, 1.12, 0.1, 0.12, 0.03, 0.03, alu);
  box(g, -0.56, 1.12, 0.1, 0.03, 0.12, 0.03, alu);
  [C(0xd84315), C(0xf9a825), C(0x2e7d32), C(0x1565c0)].forEach((lid, k) => { const x = 0.05 + k * 0.17; cyl(g, x, 1.0, -0.2, 0.07, 0.07, 0.2, 8, jar); cyl(g, x, 1.2, -0.2, 0.072, 0.072, 0.03, 8, lid); });
  box(g, 0.5, 1.6, 0.3, 0.05, 0.55, 0.05, COL.dark); box(g, 0.5, 1.45, 0.3, 0.26, 0.32, 0.18, banana); // hanging bananas
  box(g, 0, 0.4, 0.95, 1.4, 0.05, 0.3, COL.woodL);
  for (const sx of [-0.6, 0.6]) box(g, sx, 0, 0.95, 0.05, 0.4, 0.25, COL.wood);
  return g;
}
function geoCart() {
  const g = GB(), fruit = [C(0xf57c00), C(0x7cb342), C(0xc62828), C(0xfdd835)];
  box(g, 0, 0.78, 0, 1.7, 0.08, 0.95, COL.woodL);
  for (const sz of [-0.46, 0.46]) box(g, 0, 0.86, sz, 1.7, 0.08, 0.04, COL.wood);
  for (const sz of [-0.58, 0.53]) cyl(g, 0, 0.36, sz, 0.34, 0.34, 0.05, 10, COL.dark, 'z');
  cyl(g, 0, 0.36, -0.6, 0.03, 0.03, 1.2, 5, COL.grey, 'z');
  box(g, -0.8, 0, 0, 0.05, 0.78, 0.05, COL.wood);
  for (const sz of [-0.35, 0.35]) box(g, 1.1, 0.8, sz, 0.6, 0.04, 0.04, COL.wood);
  for (let k = 0; k < 4; k++) { const x = -0.6 + k * 0.4; cyl(g, x, 0.86, 0, 0.19, 0.04, k === 3 ? 0.12 : 0.2, 7, fruit[k]); }
  return g;
}
function geoCone() {
  const g = GB();
  box(g, 0, 0, 0, 0.42, 0.04, 0.42, COL.black);
  cyl(g, 0, 0.04, 0, 0.17, 0.12, 0.26, 10, COL.orange); cyl(g, 0, 0.3, 0, 0.12, 0.09, 0.14, 10, COL.white); cyl(g, 0, 0.44, 0, 0.09, 0.03, 0.28, 10, COL.orange);
  return g;
}
function geoWbar() {
  const g = GB();
  box(g, 0, 0, 0, 1.2, 0.8, 0.46, COL.orange, 0.94, 0.45);
  box(g, 0, 0.48, 0, 1.15, 0.1, 0.33, COL.white, 1, 0.92);
  cyl(g, 0.3, 0.8, 0, 0.06, 0.06, 0.03, 8, COL.dark);
  return g;
}
function geoRod() { const g = GB(); cyl(g, 0, 0, 0, 1, 1, 1, 6, [1, 1, 1]); return g; }

// ================================================================ texture art
const FB = '"Hind Siliguri", "Baloo Da 2", sans-serif', FT = '"Baloo Da 2", "Hind Siliguri", sans-serif';
function txt(g, s, x, y, size, weight, color, maxW, font = FB, align = 'center') { g.font = `${weight} ${size}px ${font}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(s, x, y, maxW); }
function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.arcTo(x + w, y, x + w, y + r, r); g.lineTo(x + w, y + h - r); g.arcTo(x + w, y + h, x + w - r, y + h, r); g.lineTo(x + r, y + h); g.arcTo(x, y + h, x, y + h - r, r); g.lineTo(x, y + r); g.arcTo(x, y, x + r, y, r); g.closePath(); }
function arrow(g, cx, cy, sz, dir, color) { // dir: 0 left, 1 up, 2 right
  const pts = [[0, -0.5], [0.45, 0], [0.18, 0], [0.18, 0.5], [-0.18, 0.5], [-0.18, 0], [-0.45, 0]]; // pointing up
  const rot = dir === 1 ? 0 : dir === 0 ? -Math.PI / 2 : Math.PI / 2, c = Math.cos(rot), s = Math.sin(rot);
  g.fillStyle = color; g.beginPath();
  pts.forEach(([x, y], k) => { const X = cx + (x * c - y * s) * sz, Y = cy + (x * s + y * c) * sz; if (k) g.lineTo(X, Y); else g.moveTo(X, Y); });
  g.closePath(); g.fill();
}
const ADS = [ // invented brands only
  ['#f6c21c', '#c0172b', 'টুনটুনি নুডলস', 'দুই মিনিটেই মজা!'],
  ['#e8317a', '#ffffff', 'ঝিলমিল সাবান', 'ত্বকে আনে ঝিলিক'],
  ['#0f8f86', '#ffffff', 'পদ্মাপাড় মোবাইল', '৫ জিবি মাত্র ৪৯ টাকা'],
  ['#1d3f8f', '#ffd54a', 'শাপলা কোচিং', 'ভর্তি চলছে!'],
];
const BAR_ADS = [['মজবুত সিমেন্ট', 'শক্ত ভিতের সাথী'], ['কুসুম সরিষার তেল', 'খাঁটি ঝাঁঝ, খাঁটি স্বাদ'], ['নিরাপদে রাস্তা পার হোন', 'ফুটওভারব্রিজ ব্যবহার করুন'], ['দ্রুত কুরিয়ার', 'সারা দেশে পরদিন ডেলিভারি']];
const BANNERS = [['#f2e8cf', '#b71c1c', 'শুভ নববর্ষ'], ['#1b5e20', '#ffffff', 'মহল্লা ক্রিকেট টুর্নামেন্ট'], ['#fff3e0', '#4a148c', 'বিনামূল্যে চক্ষু শিবির'], ['#b71c1c', '#ffffff', 'স্বেচ্ছায় রক্তদান কর্মসূচি'], ['#0d47a1', '#fff59d', 'পরিষ্কার মহল্লা, সুস্থ জীবন'], ['#ffeb3b', '#1b1b1b', 'ঈদ মোবারক']];
function atlasItems() {
  const it = [];
  ADS.forEach(([bg, fg, a, b], k) => it.push({ key: 'ad' + k, w: 360, h: 160, draw(g, x, y, w, h) {
    g.fillStyle = bg; g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.arc(x + w * 0.84, y + h * 0.5, h * 0.42, 0, TAU); g.fill();
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x, y + h - 22, w, 22);
    if (k === 0) { g.fillStyle = '#fff'; g.beginPath(); g.arc(x + w * 0.84, y + h * 0.52, 34, 0, Math.PI); g.fill(); g.strokeStyle = '#c0172b'; g.lineWidth = 3; for (let q = 0; q < 4; q++) { g.beginPath(); g.moveTo(x + w * 0.84 - 22 + q * 14, y + h * 0.5); g.quadraticCurveTo(x + w * 0.84 - 15 + q * 14, y + h * 0.28, x + w * 0.84 - 8 + q * 14, y + h * 0.5); g.stroke(); } }
    if (k === 1) { g.fillStyle = 'rgba(255,255,255,.7)'; for (let q = 0; q < 6; q++) { g.beginPath(); g.arc(x + w * 0.76 + (q % 3) * 26, y + 40 + (q >> 1) * 22, 6 + q % 3 * 3, 0, TAU); g.fill(); } }
    if (k === 2) { g.fillStyle = '#fff'; rrect(g, x + w * 0.8, y + 26, 46, 84, 8); g.fill(); g.fillStyle = '#0f8f86'; g.fillRect(x + w * 0.8 + 5, y + 34, 36, 62); }
    if (k === 3) { g.fillStyle = '#fff'; g.fillRect(x + w * 0.76, y + 44, 70, 52); g.fillStyle = '#ffd54a'; g.fillRect(x + w * 0.76 + 33, y + 44, 4, 52); }
    txt(g, a, x + 16, y + 56, 38, 800, fg, w * 0.68, FT, 'left');
    txt(g, b, x + 16, y + 102, 24, 600, fg, w * 0.68, FB, 'left');
    txt(g, '★ ★ ★', x + w / 2, y + h - 11, 14, 600, 'rgba(255,255,255,.8)', w);
  } }));
  BAR_ADS.forEach(([a, b], k) => it.push({ key: 'bar' + k, w: 360, h: 116, draw(g, x, y, w, h) {
    g.fillStyle = '#c62828'; g.fillRect(x, y, w, h); g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeRect(x + 5, y + 5, w - 10, h - 10);
    txt(g, a, x + w / 2, y + h * 0.4, 36, 800, '#ffffff', w - 24, FT); txt(g, b, x + w / 2, y + h * 0.74, 20, 600, '#ffe082', w - 24);
  } }));
  BANNERS.forEach(([bg, fg, a], k) => it.push({ key: 'ban' + k, w: 360, h: 80, draw(g, x, y, w, h) {
    g.fillStyle = bg; g.fillRect(x, y, w, h); g.fillStyle = fg; g.globalAlpha = 0.25; g.fillRect(x, y + 4, w, 4); g.fillRect(x, y + h - 8, w, 4); g.globalAlpha = 1;
    txt(g, a, x + w / 2, y + h / 2 + 2, 34, 800, fg, w - 20, FT);
  } }));
  it.push({ key: 'bus', w: 200, h: 150, draw(g, x, y, w, h) {
    g.fillStyle = '#1565c0'; rrect(g, x + 2, y + 2, w - 4, h - 4, 12); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 4; rrect(g, x + 8, y + 8, w - 16, h - 16, 8); g.stroke();
    g.fillStyle = '#fff'; rrect(g, x + 66, y + 20, 68, 52, 8); g.fill(); g.fillStyle = '#1565c0'; g.fillRect(x + 72, y + 28, 56, 20); g.fillStyle = '#fff'; g.beginPath(); g.arc(x + 80, y + 74, 7, 0, TAU); g.arc(x + 120, y + 74, 7, 0, TAU); g.fill();
    txt(g, pick('Bus stop', 'বাস স্টপ'), x + w / 2, y + 112, 34, 800, '#ffffff', w - 24, FT);
  } });
  it.push({ key: 'speed', w: 160, h: 160, draw(g, x, y, w, h) {
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x + w / 2, y + h / 2, 77, 0, TAU); g.fill();
    g.strokeStyle = '#d32f2f'; g.lineWidth = 18; g.beginPath(); g.arc(x + w / 2, y + h / 2, 66, 0, TAU); g.stroke();
    txt(g, digits(40), x + w / 2, y + h / 2 + 4, 64, 800, '#111', 96, FT);
  } });
  it.push({ key: 'norick', w: 160, h: 250, draw(g, x, y, w, h) {
    const cx = x + w / 2, cy = y + 80;
    g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, cy, 77, 0, TAU); g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 5; g.fillStyle = '#111';
    for (const dx of [-30, 26]) { g.beginPath(); g.arc(cx + dx, cy + 22, 16, 0, TAU); g.stroke(); }
    g.beginPath(); g.moveTo(cx - 30, cy + 22); g.lineTo(cx - 4, cy - 10); g.lineTo(cx + 26, cy + 22); g.stroke();
    g.fillRect(cx - 14, cy - 34, 34, 24); g.fillRect(cx - 40, cy - 14, 18, 6);
    g.strokeStyle = '#d32f2f'; g.lineWidth = 16; g.beginPath(); g.arc(cx, cy, 68, 0, TAU); g.stroke();
    g.beginPath(); g.moveTo(cx - 48, cy - 48); g.lineTo(cx + 48, cy + 48); g.stroke();
    g.fillStyle = '#fff'; g.fillRect(x + 4, y + 164, w - 8, 82); g.strokeStyle = '#d32f2f'; g.lineWidth = 5; g.strokeRect(x + 7, y + 167, w - 14, 76);
    const L = lang === 'bn' ? ['রিকশা চলাচল', 'নিষেধ'] : ['NO', 'RICKSHAWS'];
    txt(g, L[0], cx, y + 190, 24, 800, '#b71c1c', w - 20, FT); txt(g, L[1], cx, y + 220, 26, 800, '#b71c1c', w - 20, FT);
  } });
  it.push({ key: 'oneway', w: 300, h: 100, draw(g, x, y, w, h) {
    g.fillStyle = '#1565c0'; g.fillRect(x, y, w, h); g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeRect(x + 5, y + 5, w - 10, h - 10);
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x + 22, y + 34); g.lineTo(x + 210, y + 34); g.lineTo(x + 210, y + 16); g.lineTo(x + 280, y + 50); g.lineTo(x + 210, y + 84); g.lineTo(x + 210, y + 66); g.lineTo(x + 22, y + 66); g.closePath(); g.fill();
    txt(g, pick('ONE WAY', 'একমুখী'), x + 116, y + 51, 28, 800, '#111', 170, FT);
  } });
  it.push({ key: 'manhole', w: 128, h: 128, draw(g, x, y, w, h) {
    const cx = x + w / 2, cy = y + h / 2;
    g.fillStyle = '#3a3836'; g.beginPath(); g.arc(cx, cy, 62, 0, TAU); g.fill();
    g.strokeStyle = '#1f1e1d'; g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, 56, 0, TAU); g.stroke();
    g.save(); g.beginPath(); g.arc(cx, cy, 50, 0, TAU); g.clip(); g.strokeStyle = '#555250'; g.lineWidth = 3;
    for (let q = -60; q <= 60; q += 12) { g.beginPath(); g.moveTo(cx + q, cy - 60); g.lineTo(cx + q + 30, cy + 60); g.stroke(); g.beginPath(); g.moveTo(cx - 60, cy + q); g.lineTo(cx + 60, cy + q - 30); g.stroke(); }
    g.restore(); g.fillStyle = '#4a4744'; g.beginPath(); g.arc(cx, cy, 14, 0, TAU); g.fill();
  } });
  it.push({ key: 'grate', w: 160, h: 72, draw(g, x, y, w, h) {
    g.fillStyle = '#2c2b2a'; g.fillRect(x, y, w, h); g.fillStyle = '#0c0c0c'; for (let q = 0; q < 9; q++) g.fillRect(x + 10 + q * 16, y + 10, 8, h - 20);
  } });
  it.push({ key: 'tea', w: 200, h: 64, draw(g, x, y, w, h) {
    g.fillStyle = '#f3e5ab'; g.fillRect(x, y, w, h); g.strokeStyle = '#8d4f1f'; g.lineWidth = 4; g.strokeRect(x + 3, y + 3, w - 6, h - 6);
    txt(g, 'মামার চা', x + w / 2, y + h / 2 + 2, 36, 800, '#b71c1c', w - 16, FT);
  } });
  it.push({ key: 'booth', w: 240, h: 64, draw(g, x, y, w, h) {
    g.fillStyle = '#123f8c'; g.fillRect(x, y, w, h); g.fillStyle = '#ffd54a'; g.fillRect(x, y + h - 8, w, 8);
    txt(g, pick('TRAFFIC POLICE', 'ট্রাফিক পুলিশ'), x + w / 2, y + h / 2 - 2, 30, 800, '#ffffff', w - 16, FT);
  } });
  return it;
}
function drawBoard(g, X, Y, W, H, lines, nm) {
  g.clearRect(X, Y, W, H);
  g.fillStyle = '#0b6e3c'; rrect(g, X + 2, Y + 2, W - 4, H - 4, 10); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 4; rrect(g, X + 8, Y + 8, W - 16, H - 16, 7); g.stroke();
  const n = lines.length, lh = (H - 24) / Math.max(2, n), y0 = Y + H / 2 - lh * n / 2;
  lines.forEach(([kind, ni], q) => {
    const cy = y0 + lh * (q + 0.5);
    arrow(g, X + 30, cy, Math.min(30, lh * 0.8), kind, '#fff');
    txt(g, nm(ni), X + 52, cy + 2, Math.min(30, lh * 0.62), 600, '#fff', W - 64, FB, 'left');
  });
}

// ================================================================ runtime: pools, animation, collision, interaction
export function createStreetProps({ THREE, scene, M, insideBuilding, createCanvas = () => document.createElement('canvas') }) {
  const D = buildStreetPropData(M, insideBuilding), P = D.P;

  // ---- textures: one static atlas (signs, ads, banners, decals) and one slot atlas for direction boards
  const items = atlasItems(), AW = 1024, PAD = 4;
  for (const it of items) { it.dw = it.w; it.dh = it.h; const k = it.key === 'manhole' || it.key === 'grate' ? 1 : 0.92; it.w = Math.ceil(it.dw * k); it.h = Math.ceil(it.dh * k); } // drawn at design size, scaled into the slot
  {
    const order = items.map((_, k) => k).sort((a, b) => items[b].h - items[a].h || a - b);
    const rows = []; let y = PAD; // first-fit shelf packing, tallest first
    for (const k of order) {
      const it = items[k]; let row = rows.find(r => r.h >= it.h && r.x + it.w + PAD <= AW);
      if (!row) { rows.push(row = { y, h: it.h, x: PAD }); y += it.h + PAD; }
      it.x = row.x; it.y = row.y; row.x += it.w + PAD;
    }
    items.H = y;
  }
  let AH = 256; while (AH < items.H) AH *= 2;
  const atlasC = createCanvas(); atlasC.width = AW; atlasC.height = AH;
  const atlasG = atlasC.getContext('2d');
  const UV = {}; for (const it of items) UV[it.key] = new Float32Array([(it.x + 0.5) / AW, 1 - (it.y + it.h - 0.5) / AH, (it.w - 1) / AW, (it.h - 1) / AH]);
  const atlasTex = new THREE.CanvasTexture(atlasC); atlasTex.colorSpace = THREE.SRGBColorSpace; atlasTex.anisotropy = 4;
  const BW = 256, BH = 128, BCOLS = 4, BCAP = 32;
  const boardC = createCanvas(); boardC.width = BW * BCOLS; boardC.height = BH * (BCAP / BCOLS);
  const boardG = boardC.getContext('2d');
  const boardTex = new THREE.CanvasTexture(boardC); boardTex.colorSpace = THREE.SRGBColorSpace; boardTex.anisotropy = 4;
  const boardUV = new Float32Array(BCAP * 4);
  for (let s = 0; s < BCAP; s++) { const X = (s % BCOLS) * BW, Y = Math.floor(s / BCOLS) * BH; boardUV.set([(X + 0.5) / boardC.width, 1 - (Y + BH - 0.5) / boardC.height, (BW - 1) / boardC.width, (BH - 1) / boardC.height], s * 4); }
  const roadName = ni => { const r = M.roadNames[ni] || ['', '']; return pick(r[0], r[1]); };
  let textLang = lang;
  const TX = { tea: '', fruit: '' };
  function drawAtlas() {
    atlasG.clearRect(0, 0, AW, AH);
    for (const it of items) { atlasG.save(); atlasG.beginPath(); atlasG.rect(it.x, it.y, it.w, it.h); atlasG.clip(); atlasG.translate(it.x, it.y); atlasG.scale(it.w / it.dw, it.h / it.dh); it.draw(atlasG, 0, 0, it.dw, it.dh); atlasG.restore(); }
    atlasTex.needsUpdate = true;
  }
  const drawSlot = (s, b) => drawBoard(boardG, (s % BCOLS) * BW, Math.floor(s / BCOLS) * BH, BW, BH, D.boards[b], roadName);
  function refreshText() {
    textLang = lang; drawAtlas();
    for (let s = 0; s < BCAP; s++) if (slotBoard[s] >= 0) drawSlot(s, slotBoard[s]);
    boardTex.needsUpdate = true;
    TX.tea = pick('E  Have tea', 'E  চা খান'); TX.fruit = pick('E  Eat some fruit', 'E  ফল খান');
  }

  // ---- materials
  const uvPatch = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aUV;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\n\tvMapUv = aUV.xy + uv * aUV.zw;\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n\tif ( ! gl_FrontFacing ) diffuseColor.rgb = vec3( 0.30, 0.31, 0.33 );');
  };
  const matV = new THREE.MeshLambertMaterial({ vertexColors: true });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const rodMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const quadMat = new THREE.MeshLambertMaterial({ map: atlasTex, alphaTest: 0.5, side: THREE.DoubleSide }); quadMat.onBeforeCompile = uvPatch;
  const boardMat = new THREE.MeshLambertMaterial({ map: boardTex, alphaTest: 0.5, side: THREE.DoubleSide }); boardMat.onBeforeCompile = uvPatch;
  const decalMat = new THREE.MeshLambertMaterial({ map: atlasTex, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -12, polygonOffsetUnits: -12 }); decalMat.onBeforeCompile = uvPatch;

  // ---- geometry
  function toGeo(g) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(g.p), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(g.n), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.c), 3));
    return geo;
  }
  function quadGeo(flat, cap) {
    const geo = new THREE.BufferGeometry();
    const p = flat ? [-.5, 0, .5, .5, 0, .5, .5, 0, -.5, -.5, 0, .5, .5, 0, -.5, -.5, 0, -.5] : [-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, -.5, 0, .5, .5, 0, -.5, .5, 0];
    const n = []; for (let k = 0; k < 6; k++) flat ? n.push(0, 1, 0) : n.push(0, 0, 1);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), 2));
    geo.setAttribute('aUV', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4));
    return geo;
  }
  const CAP = { signal: 48, booth: 8, shelter: 16, rod: 200, quad: 240, board: BCAP, barrier: 160, tea: 32, cart: 16, cone: 64, wbar: 24, decal: 128 }; // about 2x the peak seen anywhere on the map
  const pools = [];
  function pool(name, geo, mat, cap, shadow, color = false) {
    const im = new THREE.InstancedMesh(geo, mat, cap);
    im.count = 0; im.frustumCulled = false; im.castShadow = shadow; im.receiveShadow = true; im.name = 'streetprops:' + name;
    if (color) im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    scene.add(im); pools.push(im); return im;
  }
  const pSig = pool('signal', toGeo(geoSignal()), matV, CAP.signal, true);
  const pLamp = [0, 1, 2].map(r => pool('lamp' + r, toGeo(geoLamp(r)), lampMat, CAP.signal, false, true));
  const pBooth = pool('booth', toGeo(geoBooth()), matV, CAP.booth, true);
  const pShel = pool('shelter', toGeo(geoShelter()), matV, CAP.shelter, true);
  const pBar = pool('barrier', toGeo(geoBarrier()), matV, CAP.barrier, true);
  const pTea = pool('tea', toGeo(geoTea()), matV, CAP.tea, true);
  const pCart = pool('cart', toGeo(geoCart()), matV, CAP.cart, true);
  const pCone = pool('cone', toGeo(geoCone()), matV, CAP.cone, true);
  const pWbar = pool('wbar', toGeo(geoWbar()), matV, CAP.wbar, true);
  const pRod = pool('rod', toGeo(geoRod()), rodMat, CAP.rod, true, true);
  const pQuad = pool('quad', quadGeo(false, CAP.quad), quadMat, CAP.quad, false);
  const pBoard = pool('board', quadGeo(false, CAP.board), boardMat, CAP.board, false);
  const pDecal = pool('decal', quadGeo(true, CAP.decal), decalMat, CAP.decal, false);
  pDecal.castShadow = false;

  // ---- runtime state (all preallocated)
  const U = D.push, nU = U.n;
  const ux = Float32Array.from(U.hx), uz = Float32Array.from(U.hz), uvx = new Float32Array(nU), uvz = new Float32Array(nU), uyaw = new Float32Array(nU), uspin = new Float32Array(nU), utilt = new Float32Array(nU), utx = new Float32Array(nU), utz = new Float32Array(nU);
  const utip = new Uint8Array(nU), uawake = new Uint8Array(nU), awakeList = new Int32Array(nU), uslot = new Int32Array(nU).fill(-1), pooledU = new Int32Array(CAP.cone + CAP.wbar);
  for (let k = 0; k < nU; k++) uyaw[k] = P.th[U.prop[k]];
  let nAwake = 0, nPooledU = 0;
  const cool = new Float64Array(D.stalls.n);
  const sigProp = new Int32Array(CAP.signal), sigState = new Int8Array(CAP.signal);
  const boardWant = new Int32Array(BCAP), boardSeen = new Int32Array(D.boards.length), bSlot = new Int16Array(D.boards.length).fill(-1), slotBoard = new Int32Array(BCAP).fill(-1);
  const TM = new Float64Array(2); // [clock seconds, time to next pool refresh]: typed slots so frame updates never box doubles
  let stamp = 0;
  let nSig = 0, nBooth = 0, nShel = 0, nBar = 0, nTea = 0, nCart = 0, nCone = 0, nWbar = 0, nRod = 0, nQuad = 0, nBW = 0, nDecal = 0;
  const VR2 = new Float32Array(VIEW_R.map(r => r * r));
  const RING = (() => { // grid cell offsets sorted by distance, so pools fill nearest-first
    const r = Math.ceil(Math.max(...VIEW_R) / D.PG.cell) + 1, l = [];
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) l.push([a, b, a * a + b * b]);
    l.sort((p, q) => p[2] - q[2]); return Int16Array.from(l.flatMap(p => [p[0], p[1]]));
  })();
  const LIT = [[1, 0.06, 0.03], [1, 0.5, 0.0], [0.1, 1, 0.42]], DARK = [[0.08, 0.015, 0.012], [0.08, 0.05, 0.01], [0.015, 0.07, 0.035]], LIT_K = 3.2;
  const PROMPT = { id: -1, text: '' };

  // ---- matrix writers (yaw-only frames write straight into the instance buffer)
  function wm(im, slot, x, y, z, c, s, sx, sy, sz) {
    const a = im.instanceMatrix.array, o = slot * 16;
    a[o] = c * sx; a[o + 1] = 0; a[o + 2] = -s * sx; a[o + 3] = 0;
    a[o + 4] = 0; a[o + 5] = sy; a[o + 6] = 0; a[o + 7] = 0;
    a[o + 8] = s * sz; a[o + 9] = 0; a[o + 10] = c * sz; a[o + 11] = 0;
    a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
  }
  function quad(x, y, z, c, s, w, h, uv) {
    if (nQuad >= CAP.quad) return; wm(pQuad, nQuad, x, y, z, c, s, w, h, 1);
    const a = pQuad.geometry.attributes.aUV.array, o = nQuad * 4; a[o] = uv[0]; a[o + 1] = uv[1]; a[o + 2] = uv[2]; a[o + 3] = uv[3]; nQuad++;
  }
  function rodCol(col) { const a = pRod.instanceColor.array, o = nRod * 3; a[o] = col[0]; a[o + 1] = col[1]; a[o + 2] = col[2]; }
  function rodV(x, z, y0, h, r, col) { if (nRod >= CAP.rod) return; wm(pRod, nRod, x, y0, z, 1, 0, r, h, r); rodCol(col); nRod++; }
  function rodH(x0, z0, x1, z1, y, r, col) { // horizontal rod: local y along the span, right-handed frame
    if (nRod >= CAP.rod) return;
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1e-3, a = pRod.instanceMatrix.array, o = nRod * 16;
    a[o] = 0; a[o + 1] = r; a[o + 2] = 0; a[o + 3] = 0;
    a[o + 4] = dx; a[o + 5] = 0; a[o + 6] = dz; a[o + 7] = 0;
    a[o + 8] = dz / L * r; a[o + 9] = 0; a[o + 10] = -dx / L * r; a[o + 11] = 0;
    a[o + 12] = x0; a[o + 13] = y; a[o + 14] = z0; a[o + 15] = 1;
    rodCol(col); nRod++;
  }
  const BAN_UV = [0, 1, 2, 3, 4, 5].map(k => UV['ban' + k]), BAR_UV = [0, 1, 2, 3].map(k => UV['bar' + k]), AD_UV = [0, 1, 2, 3].map(k => UV['ad' + k]);
  const STEEL = C(0x8d959b), BAMBOO = C(0xb08d57), ROPE = C(0x2a2622);
  function writePush(k) { // yaw, then tip over about a horizontal axis
    const im = U.kind[k] ? pWbar : pCone, a = im.instanceMatrix.array, o = uslot[k] * 16;
    const c = Math.cos(uyaw[k]), s = Math.sin(uyaw[k]), ph = utilt[k], cp = Math.cos(ph), sp = Math.sin(ph), kx = utz[k], kz = -utx[k];
    // rotate a column vector v by angle ph about axis (kx, 0, kz): v cos + (k x v) sin + k (k.v)(1 - cos)
    const col = (vx, vy, vz, j) => {
      const kd = (kx * vx + kz * vz) * (1 - cp);
      a[o + j] = vx * cp + (-kz * vy) * sp + kx * kd; a[o + j + 1] = vy * cp + (kz * vx - kx * vz) * sp; a[o + j + 2] = vz * cp + (kx * vy) * sp + kz * kd; a[o + j + 3] = 0;
    };
    col(c, 0, -s, 0); col(0, 1, 0, 4); col(s, 0, c, 8);
    a[o + 12] = ux[k]; a[o + 13] = sp * (U.kind[k] ? 0.23 : 0.17); a[o + 14] = uz[k]; a[o + 15] = 1;
    im.instanceMatrix.needsUpdate = true;
  }

  // ---- pool refill around the player
  function emit(i, t) {
    const x = P.x[i], z = P.z[i], th = P.th[i], c = Math.cos(th), s = Math.sin(th);
    switch (t) {
      case PT.SIGNAL: if (nSig < CAP.signal) { wm(pSig, nSig, x, 0, z, c, s, 1, 1, 1); for (let r = 0; r < 3; r++) wm(pLamp[r], nSig, x, 0, z, c, s, 1, 1, 1); sigProp[nSig] = i; sigState[nSig] = -1; nSig++; } break;
      case PT.BOOTH: if (nBooth < CAP.booth) { wm(pBooth, nBooth++, x, 0, z, c, s, 1, 1, 1); quad(x + 0.62 * s, 2.12, z + 0.62 * c, c, s, 1.16, 0.31, UV.booth); } break;
      case PT.SHELTER: if (nShel < CAP.shelter && nQuad + 3 <= CAP.quad) {
        wm(pShel, nShel++, x, 0, z, c, s, 1, 1, 1);
        quad(x - 0.68 * s, 1.33, z - 0.68 * c, c, s, 3.7, 1.64, AD_UV[P.v[i]]);
        const sx = x + 2.65 * c + 0.45 * s, sz = z - 2.65 * s + 0.45 * c, c2 = Math.cos(th + Math.PI / 2), s2 = Math.sin(th + Math.PI / 2);
        quad(sx + 0.045 * c, 2.42, sz - 0.045 * s, c2, s2, 0.62, 0.46, UV.bus); quad(sx - 0.045 * c, 2.42, sz + 0.045 * s, -c2, -s2, 0.62, 0.46, UV.bus);
      } break;
      case PT.SPEED: if (nRod < CAP.rod && nQuad < CAP.quad) { rodV(x, z, 0, 2.45, 0.035, STEEL); quad(x + 0.05 * s, 2.15, z + 0.05 * c, c, s, 0.62, 0.62, UV.speed); } break;
      case PT.NORICK: if (nRod < CAP.rod && nQuad < CAP.quad) { rodV(x, z, 0, 2.5, 0.035, STEEL); quad(x + 0.05 * s, 1.98, z + 0.05 * c, c, s, 0.58, 0.9, UV.norick); } break;
      case PT.ONEWAY: if (nRod < CAP.rod && nQuad < CAP.quad) { rodV(x, z, 0, 2.6, 0.035, STEEL); quad(x + 0.05 * s, 2.35, z + 0.05 * c, c, s, 0.9, 0.3, UV.oneway); } break;
      case PT.BOARD: if (nBW < BCAP) boardWant[nBW++] = i; break;
      case PT.BARRIER: if (nBar < CAP.barrier) { wm(pBar, nBar++, x, 0, z, c, s, 1, 1, 1); quad(x + 0.018 * s, 0.55, z + 0.018 * c, c, s, 1.86, 0.6, BAR_UV[P.v[i]]); } break;
      case PT.BANNER: if (nRod + 3 <= CAP.rod && nQuad + 2 <= CAP.quad) {
        const o = P.a[i], bw = P.b[i], ax = x + o * c, az = z - o * s, bx = x - o * c, bz = z + o * s;
        const v = P.v[i]; if (v & 8) rodV(ax, az, 0, 6, 0.05, BAMBOO); if (v & 16) rodV(bx, bz, 0, 6, 0.05, BAMBOO); rodH(ax, az, bx, bz, 5.48, 0.012, ROPE);
        const uv = BAN_UV[v & 7]; quad(x + 0.01 * s, 5.0, z + 0.01 * c, c, s, bw, 0.9, uv); quad(x - 0.01 * s, 5.0, z - 0.01 * c, -c, -s, bw, 0.9, uv);
      } break;
      case PT.TEA: if (nTea < CAP.tea) { wm(pTea, nTea++, x, 0, z, c, s, 1, 1, 1); quad(x + 0.96 * s, 1.98, z + 0.96 * c, c, s, 0.9, 0.29, UV.tea); } break;
      case PT.CART: if (nCart < CAP.cart) wm(pCart, nCart++, x, 0, z, c, s, 1, 1, 1); break;
      case PT.CONE: case PT.WBAR: {
        const k = P.ref[i], heavy = U.kind[k];
        if (heavy ? nWbar >= CAP.wbar : nCone >= CAP.cone) break;
        uslot[k] = heavy ? nWbar++ : nCone++; pooledU[nPooledU++] = k; writePush(k); break;
      }
      case PT.MANHOLE: case PT.GRATE: if (nDecal < CAP.decal) {
        const m = t === PT.MANHOLE; wm(pDecal, nDecal, x, DECAL_Y, z, c, s, m ? 0.75 : 0.9, 1, m ? 0.75 : 0.4);
        const a = pDecal.geometry.attributes.aUV.array, uv = m ? UV.manhole : UV.grate; a.set(uv, nDecal * 4); nDecal++;
      } break;
    }
  }
  function finishBoards() {
    stamp++;
    for (let q = 0; q < nBW; q++) boardSeen[P.ref[boardWant[q]]] = stamp;
    for (let s = 0; s < BCAP; s++) { const b = slotBoard[s]; if (b >= 0 && boardSeen[b] !== stamp) { bSlot[b] = -1; slotBoard[s] = -1; } }
    let drawn = false; const aUV = pBoard.geometry.attributes.aUV.array;
    for (let q = 0; q < nBW; q++) {
      const i = boardWant[q], b = P.ref[i];
      if (bSlot[b] < 0) { let s = 0; while (slotBoard[s] >= 0) s++; slotBoard[s] = b; bSlot[b] = s; drawSlot(s, b); drawn = true; }
      const x = P.x[i], z = P.z[i], th = P.th[i], c = Math.cos(th), s = Math.sin(th);
      wm(pBoard, q, x + 0.05 * s, 2.95, z + 0.05 * c, c, s, 2.4, 1.2, 1);
      for (let k = 0; k < 4; k++) aUV[q * 4 + k] = boardUV[bSlot[b] * 4 + k];
      rodV(x + 0.9 * c, z - 0.9 * s, 0, 3.55, 0.04, STEEL); rodV(x - 0.9 * c, z + 0.9 * s, 0, 3.55, 0.04, STEEL);
    }
    if (drawn) boardTex.needsUpdate = true;
  }
  function setCount(im, n) { im.count = n; im.instanceMatrix.needsUpdate = true; }
  function refresh(x, z) {
    nSig = nBooth = nShel = nBar = nTea = nCart = nCone = nWbar = nRod = nQuad = nBW = nDecal = 0;
    for (let q = 0; q < nPooledU; q++) uslot[pooledU[q]] = -1;
    nPooledU = 0;
    const G = D.PG, gx = gcx(G, x), gz = gcz(G, z), T = P.type;
    for (let o = 0; o < RING.length; o += 2) {
      const ix = gx + RING[o], iz = gz + RING[o + 1]; if (ix < 0 || iz < 0 || ix >= G.nx || iz >= G.nz) continue;
      const cell = iz * G.nx + ix;
      for (let q = G.start[cell], e = G.start[cell + 1]; q < e; q++) {
        const i = G.items[q], t = T[i], dx = P.x[i] - x, dz = P.z[i] - z;
        if (dx * dx + dz * dz <= VR2[t]) emit(i, t);
      }
    }
    finishBoards();
    setCount(pSig, nSig); for (let r = 0; r < 3; r++) setCount(pLamp[r], nSig);
    setCount(pBooth, nBooth); setCount(pShel, nShel); setCount(pBar, nBar); setCount(pTea, nTea); setCount(pCart, nCart); setCount(pCone, nCone); setCount(pWbar, nWbar);
    setCount(pRod, nRod); pRod.instanceColor.needsUpdate = true;
    setCount(pQuad, nQuad); pQuad.geometry.attributes.aUV.needsUpdate = true;
    setCount(pBoard, nBW); pBoard.geometry.attributes.aUV.needsUpdate = true;
    setCount(pDecal, nDecal); pDecal.geometry.attributes.aUV.needsUpdate = true;
  }

  // ---- signals
  function phase(j, g) { // 2 green, 1 amber, 0 red; the two approach groups alternate
    let t = (TM[0] + D.jOff[j]) % CYCLE; if (g) t = (t + CYCLE / 2) % CYCLE;
    return t < GREEN ? 2 : t < GREEN + AMBER ? 1 : 0;
  }
  function setLamps(k, st) {
    for (let r = 0; r < 3; r++) {
      const lit = (r === 0 && st === 0) || (r === 1 && st === 1) || (r === 2 && st === 2), a = pLamp[r].instanceColor.array, src = lit ? LIT[r] : DARK[r], m = lit ? LIT_K : 1;
      a[k * 3] = src[0] * m; a[k * 3 + 1] = src[1] * m; a[k * 3 + 2] = src[2] * m;
    }
  }

  // ---- pushables
  function wake(k) { if (!uawake[k]) { uawake[k] = 1; awakeList[nAwake++] = k; } }
  function stepPush(dt) {
    for (let q = 0; q < nAwake; q++) {
      const k = awakeList[q], heavy = U.kind[k], f = Math.exp(-(heavy ? 3.5 : 2.2) * dt);
      ux[k] += uvx[k] * dt; uz[k] += uvz[k] * dt; uyaw[k] += uspin[k] * dt;
      uvx[k] *= f; uvz[k] *= f; uspin[k] *= f;
      if (utip[k] && utilt[k] < Math.PI / 2) utilt[k] = Math.min(Math.PI / 2, utilt[k] + dt * (heavy ? 3 : 5));
      const dx = ux[k] - U.hx[k], dz = uz[k] - U.hz[k], d2 = dx * dx + dz * dz;
      if (d2 > MAX_DRIFT * MAX_DRIFT) { const d = Math.sqrt(d2); ux[k] = U.hx[k] + dx / d * MAX_DRIFT; uz[k] = U.hz[k] + dz / d * MAX_DRIFT; uvx[k] = uvz[k] = 0; }
      if (insideBuilding(ux[k], uz[k])) { ux[k] -= uvx[k] * dt * 1.5; uz[k] -= uvz[k] * dt * 1.5; uvx[k] *= -0.3; uvz[k] *= -0.3; }
      if (uslot[k] >= 0) writePush(k);
      if (uvx[k] * uvx[k] + uvz[k] * uvz[k] < 0.0025 && Math.abs(uspin[k]) < 0.05 && (!utip[k] || utilt[k] >= Math.PI / 2)) { uawake[k] = 0; awakeList[q--] = awakeList[--nAwake]; }
    }
  }
  function pushFrom(x, z, r, vx, vz) {
    const G = D.UG, cx = gcx(G, x), cz = gcz(G, z), sp = Math.hypot(vx, vz); let hit = false;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const ix = cx + a, iz = cz + b; if (ix < 0 || iz < 0 || ix >= G.nx || iz >= G.nz) continue;
      const cell = iz * G.nx + ix;
      for (let q = G.start[cell], e = G.start[cell + 1]; q < e; q++) {
        const k = G.items[q], heavy = U.kind[k], pr = heavy ? 0.6 : 0.22, rr = r + pr, dx = ux[k] - x, dz = uz[k] - z, d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 1e-3, nx = d2 > 1e-6 ? dx / d : 1, nz = d2 > 1e-6 ? dz / d : 0;
        ux[k] = x + nx * (rr + 0.02); uz[k] = z + nz * (rr + 0.02);
        const kv = heavy ? 0.55 : 1.05, kn = heavy ? 0.2 : 0.45, nvx = vx * kv + nx * (sp * kn + 0.3), nvz = vz * kv + nz * (sp * kn + 0.3);
        if (nvx * nvx + nvz * nvz > uvx[k] * uvx[k] + uvz[k] * uvz[k]) { uvx[k] = nvx; uvz[k] = nvz; }
        uspin[k] += (nx * vz - nz * vx) * (heavy ? 0.25 : 0.9);
        if (!utip[k] && sp > (heavy ? 8 : 2.2)) { const l = Math.hypot(nvx, nvz) || 1; utip[k] = 1; utx[k] = nvx / l; utz[k] = nvz / l; }
        wake(k); hit = true;
      }
    }
    return hit;
  }

  // ---- collision
  function collide(p, r, y = 0) {
    const Q = D.col, G = D.CG, cx = gcx(G, p.x), cz = gcz(G, p.z); let hit = false;
    if (!(y >= 0)) y = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const ix = cx + a, iz = cz + b; if (ix < 0 || iz < 0 || ix >= G.nx || iz >= G.nz) continue;
      const cell = iz * G.nx + ix;
      for (let q = G.start[cell], e = G.start[cell + 1]; q < e; q++) {
        const j = G.items[q], kind = Q.kind[j]; if (y > Q.h[j]) continue;
        let ox = Q.x[j], oz = Q.z[j], c = Q.c[j], s = Q.s[j];
        if (kind >= 2) { const k = Q.ref[j]; if (utilt[k] > 1.0) continue; ox = ux[k]; oz = uz[k]; if (kind === 3) { c = Math.cos(uyaw[k]); s = Math.sin(uyaw[k]); } }
        const dx = p.x - ox, dz = p.z - oz;
        if (kind === 0 || kind === 2) {
          const rr = r + Q.a[j], d2 = dx * dx + dz * dz; if (d2 >= rr * rr) continue;
          const d = Math.sqrt(d2) || 1e-4; p.x = ox + (d2 > 1e-8 ? dx / d : 1) * rr; p.z = oz + (d2 > 1e-8 ? dz / d : 0) * rr; hit = true;
        } else {
          const hx = Q.a[j], hz = Q.b[j], lx = dx * c - dz * s, lz = dx * s + dz * c;
          const qx = lx < -hx ? -hx : lx > hx ? hx : lx, qz = lz < -hz ? -hz : lz > hz ? hz : lz;
          let ex = lx - qx, ez = lz - qz, d2 = ex * ex + ez * ez, nlx, nlz;
          if (d2 > 1e-10) { if (d2 >= r * r) continue; const d = Math.sqrt(d2); nlx = qx + ex / d * r; nlz = qz + ez / d * r; }
          else { const px = hx - Math.abs(lx), pz = hz - Math.abs(lz); if (px < pz) { nlx = (lx < 0 ? -1 : 1) * (hx + r); nlz = lz; } else { nlx = lx; nlz = (lz < 0 ? -1 : 1) * (hz + r); } }
          p.x = ox + nlx * c + nlz * s; p.z = oz - nlx * s + nlz * c; hit = true;
        }
      }
    }
    return hit;
  }

  // ---- interaction (tea stalls and fruit carts)
  function prompt(x, z) {
    const G = D.SG, S = D.stalls, cx = gcx(G, x), cz = gcz(G, z); let best = -1, bd = PROMPT_R * PROMPT_R;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const ix = cx + a, iz = cz + b; if (ix < 0 || iz < 0 || ix >= G.nx || iz >= G.nz) continue;
      const cell = iz * G.nx + ix;
      for (let q = G.start[cell], e = G.start[cell + 1]; q < e; q++) { const k = G.items[q], d = (S.x[k] - x) ** 2 + (S.z[k] - z) ** 2; if (d < bd) { bd = d; best = k; } }
    }
    if (best < 0) return null;
    if (textLang !== lang) refreshText();
    PROMPT.id = best; PROMPT.text = P.type[S.prop[best]] === PT.TEA ? TX.tea : TX.fruit; return PROMPT;
  }
  const TEA_MSG = [
    ['Nobody is minding the stall. You brew a cup of milky tea yourself and your legs feel lighter.', 'দোকানে কেউ নেই। নিজেই এক কাপ দুধ চা বানিয়ে খেলেন, পা দুটো হালকা লাগছে।'],
    ['Strong red tea with ginger, poured from the dented kettle. Just like before.', 'তোবড়ানো কেটলি থেকে আদা দেওয়া কড়া লাল চা। ঠিক আগের মতো।'],
    ['The tea is too sweet, the way every Dhaka tong makes it. You feel awake again.', 'চায়ে চিনি একটু বেশি, ঢাকার সব টংয়ের মতোই। শরীরটা আবার চাঙ্গা।'],
  ];
  const FRUIT_MSG = [['Bananas and guavas, still good enough. You eat a couple.', 'কলা আর পেয়ারা, এখনো খাওয়া যায়। দুটো খেয়ে নিলেন।'], ['A sweet malta, juicy despite everything.', 'একটা মিষ্টি মাল্টা, এত কিছুর পরেও রসালো।']];
  function interact(id) {
    const S = D.stalls; if (!(id >= 0 && id < S.n)) return {};
    const tea = P.type[S.prop[id]] === PT.TEA, left = cool[id] - TM[0];
    if (left > 0) {
      const mins = digits(Math.max(1, Math.ceil(left / 60)));
      return { msg: tea ? pick(`The kettle is cold. Let the stove heat up again: about ${mins} min.`, `কেটলিটা ঠান্ডা। চুলা আবার গরম হতে আরও প্রায় ${mins} মিনিট লাগবে।`) : pick(`Only bruised fruit left here. Try again in about ${mins} min.`, `এখানে শুধু থেঁতলানো ফল পড়ে আছে। প্রায় ${mins} মিনিট পরে আবার দেখুন।`) };
    }
    cool[id] = TM[0] + COOLDOWN;
    const L = tea ? TEA_MSG : FRUIT_MSG, m = L[(id + Math.floor(TM[0])) % L.length];
    return tea ? { stamina: 35, water: 10, msg: pick(m[0], m[1]) } : { stamina: 20, water: 12, hp: 4, msg: pick(m[0], m[1]) };
  }

  // ---- per-frame update
  function update(dt, st) {
    TM[0] += dt;
    if (textLang !== lang) refreshText();
    TM[1] -= dt;
    if (TM[1] <= 0) { TM[1] = 0.3; refresh(st.x, st.z); }
    const day = st.day === undefined ? 1 : st.day, k = 1 + (1 - day) * 1.4;
    lampMat.color.setRGB(k, k, k);
    let ch = false;
    for (let q = 0; q < nSig; q++) { const i = sigProp[q], s = phase(P.ref[i], P.v[i]); if (s !== sigState[q]) { sigState[q] = s; setLamps(q, s); ch = true; } }
    if (ch) for (let r = 0; r < 3; r++) pLamp[r].instanceColor.needsUpdate = true;
    if (nAwake) stepPush(dt);
  }

  function stats() {
    const out = { counts: D.counts, junctions: D.junctions.length, boardsDefined: D.boards.length, pools: {}, drawCalls: 0 };
    for (const im of pools) { out.pools[im.name.slice(12)] = [im.count, im.instanceMatrix.count]; if (im.count > 0) out.drawCalls++; }
    return out;
  }

  refreshText();
  if (typeof document !== 'undefined' && document.fonts) {
    Promise.all(['600 30px "Hind Siliguri"', '800 30px "Baloo Da 2"'].map(f => document.fonts.load(f, 'বাংলা'))).then(() => document.fonts.ready).then(refreshText).catch(() => {});
  }
  return { update, collide, pushFrom, prompt, interact, refreshText, stats, data: D, phase: (j, g) => phase(j, g), get clock() { return TM[0]; } };
}
