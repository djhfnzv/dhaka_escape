// Dev: physical road-blockage scan, run in the game page (it uses the game's own physics, so it sees everything solid:
// building walls, medians, ramp and footbridge walls and decks, pillars, parked vehicles, props).
//   const m = await import('./dev/road_scan.js'); m.start({ dhanmondi: [-1100, 300], ... });   // then poll window.__scan
// For each area it moves the player over a 3 x 3 grid of 400 m cells (waiting for buildings, physics cells and parked
// vehicles to stream in) and, every 2 m along every ground carriageway (cls 0-6), casts a 2.2 m ray along each lane in
// both directions at 0.7 m (above pavements and speed breakers). A hit that lies on a carriageway (0.3 m inside its edge)
// is a blockage. The last 4 m of a way that ends in nothing (a dead end into a building or a gate) are skipped.
// window.__scan = { stage, running, done: [[area, hits]], hits: [{ x, z, kind, id, cls, depth, what }], spots() }
export function start(areas, { cell = 400, wait = 2500 } = {}) {
  const S = window.__scan = { stage: 'boot', running: true, done: [], hits: [] };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  (async () => {
    while (!window.__game) await sleep(500);
    const G = window.__game, RR = G.roads.debug.roads, P = G.phys, GR = P.GROUPS;
    const vk = (x, z) => Math.round(x * 20) + ',' + Math.round(z * 20), vc = new Map();
    for (let i = 0; i < RR.PX.length; i++) { const X = RR.PX[i], s = new Set(); for (let k = 0; k < X.length; k += 2) s.add(vk(X[k], X[k + 1])); for (const q of s) vc.set(q, (vc.get(q) || 0) + 1); }
    const SC = 20, grid = new Map(), K = (a, b) => a * 100000 + b;
    for (let i = 0; i < RR.PX.length; i++) {
      if (RR.CLS[i] > 6 || RR.PH[i] || (RR.FL[i] & 8)) continue; const X = RR.PX[i];
      for (let k = 0; k + 3 < X.length; k += 2) { const ax = X[k], az = X[k + 1], bx = X[k + 2], bz = X[k + 3]; for (let a = Math.floor((Math.min(ax, bx) - 6) / SC); a <= Math.floor((Math.max(ax, bx) + 6) / SC); a++) for (let b = Math.floor((Math.min(az, bz) - 6) / SC); b <= Math.floor((Math.max(az, bz) + 6) / SC); b++) { const key = K(a, b); let L = grid.get(key); if (!L) grid.set(key, L = []); L.push(i, k); } }
    }
    const onCw = (x, z, inset = 0.3) => {
      const L = grid.get(K(Math.floor(x / SC), Math.floor(z / SC))); if (!L) return null; let best = null;
      for (let q = 0; q < L.length; q += 2) { const i = L[q], k = L[q + 1], X = RR.PX[i]; const ax = X[k], az = X[k + 1], dx = X[k + 2] - ax, dz = X[k + 3] - az, l2 = dx * dx + dz * dz; if (l2 < 1e-6) continue; const t = ((x - ax) * dx + (z - az) * dz) / l2; if (t < 0 || t > 1) continue; const d = Math.abs(((x - ax) * dz - (z - az) * dx) / Math.sqrt(l2)); const depth = RR.W[i] / 2 - d; if (depth > inset && (!best || depth > best.depth)) best = { i, depth: +depth.toFixed(2), cls: RR.CLS[i], w: RR.W[i] }; }
      return best;
    };
    const scanCell = async (fx, fz) => {
      G.placePlayer(fx, 0.3, fz); await Promise.race([G.world.ready(fx, fz), sleep(15000)]); await sleep(wait); P.setRoadArea(fx, fz); P.flush(); P.step(1 / 60); P.step(1 / 60);
      const x0 = fx - cell / 2, x1 = fx + cell / 2, z0 = fz - cell / 2, z1 = fz + cell / 2, O = { x: 0, y: 0.7, z: 0 }, D = { x: 0, y: 0, z: 0 };
      for (let i = 0; i < RR.PX.length; i++) {
        if (RR.CLS[i] > 6 || RR.PH[i] || (RR.FL[i] & 8)) continue;
        const X = RR.PX[i], w = RR.W[i], n = X.length / 2; let inb = false; for (let k = 0; k < n; k++) if (X[2 * k] >= x0 - 5 && X[2 * k] <= x1 + 5 && X[2 * k + 1] >= z0 - 5 && X[2 * k + 1] <= z1 + 5) { inb = true; break; } if (!inb) continue;
        const deadA = (vc.get(vk(X[0], X[1])) || 0) < 2, deadB = (vc.get(vk(X[2 * n - 2], X[2 * n - 1])) || 0) < 2; let L = 0; for (let k = 0; k < n - 1; k++) L += Math.hypot(X[2 * k + 2] - X[2 * k], X[2 * k + 3] - X[2 * k + 1]);
        const offs = w >= 6 ? [-w / 4, w / 4] : [0]; let s0 = 0;
        for (let k = 0; k < n - 1; k++) {
          const ax = X[2 * k], az = X[2 * k + 1], dx = X[2 * k + 2] - ax, dz = X[2 * k + 3] - az, l = Math.hypot(dx, dz); if (l < 0.05) continue; const ux = dx / l, uz = dz / l, nx = -uz, nz = ux;
          for (let t = 0; t < l; t += 2) {
            const s = s0 + t, px = ax + ux * t, pz = az + uz * t; if (px < x0 || px >= x1 || pz < z0 || pz >= z1) continue; if ((deadA && s < 4) || (deadB && s > L - 4)) continue;
            for (const o of offs) for (const dir of [1, -1]) {
              O.x = px + nx * o; O.z = pz + nz * o; D.x = ux * dir; D.z = uz * dir;
              const h = P.raycast(O, D, 2.2, GR.STATIC | GR.PARKED | GR.PROP);
              if (h && h.kind !== 'vehicle' && h.kind !== 'ground') { const cw = onCw(h.x, h.z); if (cw) S.hits.push({ x: +h.x.toFixed(1), z: +h.z.toFixed(1), kind: h.kind, id: String(h.id).slice(0, 40), road: i, cls: cw.cls, depth: cw.depth }); }
            }
          }
          s0 += l;
        }
      }
    };
    for (const [name, [x, z]] of Object.entries(areas)) {
      S.stage = name; const b = S.hits.length;
      for (let fx = x - cell; fx <= x + cell; fx += cell) for (let fz = z - cell; fz <= z + cell; fz += cell) await scanCell(fx, fz);
      S.done.push([name, S.hits.length - b]);
    }
    S.stage = 'done'; S.running = false;
  })().catch(e => { S.err = String(e && e.stack || e); S.running = false; });
  // distinct spots (4 m), each labelled with what the roads.js record nearest to it is
  S.spots = () => {
    const G = window.__game, B = G.roads.debug.BAR, RR = G.roads.debug.roads;
    const segd = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1; let t = ((px - ax) * dx + (pz - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(ax + dx * t - px, az + dz * t - pz); };
    const m = new Map(); for (const h of S.hits) { const k = Math.round(h.x / 4) + ',' + Math.round(h.z / 4) + ',' + h.kind; const e = m.get(k) || { ...h, n: 0 }; e.n++; m.set(k, e); }
    const out = [...m.values()];
    for (const s of out) {
      if (s.kind !== 'road') { s.what = s.kind; continue; }
      let best = null; for (const b of B) { const d = b.t === 1 ? Math.hypot(b.x - s.x, b.z - s.z) - b.r : segd(s.x, s.z, b.ax, b.az, b.bx, b.bz); if (d < 1.5 && (!best || d < best.d)) best = { d, b }; }
      if (best) { s.what = best.b.t === 1 ? 'pillar' : best.b.t === 0 ? 'median' : 'deck edge'; continue; }
      let deck = null; for (let i = 0; i < RR.PX.length && !deck; i++) { if (!RR.PH[i]) continue; const X = RR.PX[i]; for (let k = 0; k + 3 < X.length; k += 2) if (segd(s.x, s.z, X[k], X[k + 1], X[k + 2], X[k + 3]) < RR.W[i] / 2 + 1.5) { deck = RR.CLS[i]; break; } }
      s.what = deck === null ? 'road-other' : deck === 7 ? 'footbridge deck' : 'ramp deck';
    }
    return out;
  };
  return S;
}
