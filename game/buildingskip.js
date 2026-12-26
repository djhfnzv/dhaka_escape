// Buildings in the way of a road (main.js skipBuilding; also used by game/dev/audit_world.mjs and tools/trim_buildings.mjs,
// so the game, the audit and the offline trim agree on which OSM outlines the game leaves out).
// Cells of 3 m along the core of each carriageway (ground roads up to cls 4, every deck) hold the lowest deck height there
// (0 = ground). Residential and service lanes (cls 5, 6) are checked per building from a bucket index of their segments
// (a grid for all of them would cost ~100 MB): in the half-size city a lane with a building across it is a dead end.
// RR is roads.debug.roads from roads.js: { PX, PH, W, CLS, FL, ORIG }.
export function ringHas(ring, x, z, off = 0, n = (ring.length - off) / 2) {
  let inside = false;
  for (let a = 0, b = n - 1; a < n; b = a++) { const ax = ring[off + 2 * a], az = ring[off + 2 * a + 1], bx = ring[off + 2 * b], bz = ring[off + 2 * b + 1]; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside; }
  return inside;
}
export function createRoadBuildingSkip(RR) {
  const roadCore = (() => {
    const C = 3, map = new Map(), K = (ix, iz) => (ix + 32768) * 65536 + (iz + 32768);
    for (let i = 0; i < RR.PX.length; i++) {
      const cls = RR.CLS[i], ph = RR.PH[i]; if (cls === 7 || (!ph && cls > 4)) continue;
      const P = RR.PX[i], n = P.length / 2, core = Math.max(0.5, RR.W[i] / 2 - (ph ? 0.6 : 0.75));
      for (let k = 0; k < n - 1; k++) {
        const ax = P[2 * k], az = P[2 * k + 1], dx = P[2 * k + 2] - ax, dz = P[2 * k + 3] - az, l = Math.hypot(dx, dz); if (l < 1e-6) continue;
        const nx = -dz / l, nz = dx / l;
        for (let t = 0; t <= l; t += C * 0.7) for (let o = -core; o <= core + 1e-6; o += Math.min(core * 2 || 1, C * 0.7)) {
          const f = t / l, h = ph ? ph[k] + (ph[k + 1] - ph[k]) * f : 0; if (ph && h < 2.5) continue; // ramp feet stay ground-free only as ground roads
          const x = ax + dx * f + nx * o, z = az + dz * f + nz * o, key = K(Math.round(x / C), Math.round(z / C)), old = map.get(key);
          if (old === undefined || h < old) map.set(key, h);
        }
      }
    }
    return { C, map, K };
  })();
  const laneIdx = (() => { // residential and service ground lanes: segment (road, vertex) pairs in 64 m buckets
    const B = 64, cells = new Map(), K = (ix, iz) => (ix + 32768) * 65536 + (iz + 32768);
    for (let i = 0; i < RR.PX.length; i++) {
      if ((RR.CLS[i] !== 5 && RR.CLS[i] !== 6) || RR.PH[i]) continue;
      const P = RR.PX[i];
      for (let k = 0; k + 3 < P.length; k += 2) {
        const ix0 = Math.floor(Math.min(P[k], P[k + 2]) / B), ix1 = Math.floor(Math.max(P[k], P[k + 2]) / B), iz0 = Math.floor(Math.min(P[k + 1], P[k + 3]) / B), iz1 = Math.floor(Math.max(P[k + 1], P[k + 3]) / B);
        for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) { const key = K(ix, iz); let a = cells.get(key); if (!a) cells.set(key, a = []); a.push(i, k); }
      }
    }
    return { B, cells, K, P: RR.PX };
  })();
  const LANE_CORE = [0, -1, 1];
  function laneInBuilding(ring, x0, z0, x1, z1) { // >= 2 points (1.5 m apart) of a lane's core (centreline +- 1 m) inside the outline
    const { B, cells, K, P } = laneIdx, seen = new Set(); let hits = 0;
    for (let ix = Math.floor(x0 / B); ix <= Math.floor(x1 / B); ix++) for (let iz = Math.floor(z0 / B); iz <= Math.floor(z1 / B); iz++) {
      const a = cells.get(K(ix, iz)); if (!a) continue;
      for (let j = 0; j < a.length; j += 2) {
        const id = a[j] * 100000 + a[j + 1]; if (seen.has(id)) continue; seen.add(id);
        const Q = P[a[j]], k = a[j + 1], ax = Q[k], az = Q[k + 1], dx = Q[k + 2] - ax, dz = Q[k + 3] - az, l = Math.hypot(dx, dz);
        if (Math.max(ax, ax + dx) < x0 - 1 || Math.min(ax, ax + dx) > x1 + 1 || Math.max(az, az + dz) < z0 - 1 || Math.min(az, az + dz) > z1 + 1 || !(l > 0)) continue;
        const nx = -dz / l, nz = dx / l;
        for (let t = 0; t <= l; t += 1.5) for (const o of LANE_CORE) {
          const x = ax + dx * t / l + nx * o, z = az + dz * t / l + nz * o; if (x < x0 || x > x1 || z < z0 || z > z1) continue;
          if (ringHas(ring, x, z) && ++hits >= 2) return true;
        }
      }
    }
    return false;
  }
  function roadInBuilding(ring, h) {
    const { C, map, K } = roadCore, n = ring.length / 2; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < n; k++) { const x = ring[2 * k], z = ring[2 * k + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    let ground = 0;
    for (let ix = Math.round(x0 / C); ix <= Math.round(x1 / C); ix++) for (let iz = Math.round(z0 / C); iz <= Math.round(z1 / C); iz++) {
      const H = map.get(K(ix, iz)); if (H === undefined) continue;
      const x = ix * C, z = iz * C; let inside = false;
      for (let a = 0, b = n - 1; a < n; b = a++) { const ax = ring[2 * a], az = ring[2 * a + 1], bx = ring[2 * b], bz = ring[2 * b + 1]; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside; }
      if (!inside) continue;
      if (H > 0) { if (h > H - 1) return true; } else if (++ground >= 1) return true; // a deck through it / a cell of road core inside (half-size city: a corner in the carriageway pinches it shut)
    }
    return laneInBuilding(ring, x0, z0, x1, z1);
  }
  return { roadInBuilding, roadCore, laneIdx };
}

// The reviewed list of OSM buildings the game leaves out (game/world/skip_buildings.json, written by
// tools/make_skip_list.mjs): { buildings: [{ sid, x, z, ... }] }. A building is skipped when its stable id matches and its
// corner mean is within 1 m of the listed position (ids are crc32 of OSM way ids; the position guards against a clash).
export function createSkipList(json) {
  const by = new Map();
  for (const b of (json && json.buildings) || []) { let l = by.get(b.sid >>> 0); if (!l) by.set(b.sid >>> 0, l = []); l.push(b.x, b.z); }
  const has = (ring, id) => {
    const l = by.get(id >>> 0); if (!l) return false;
    const n = ring.length / 2; let x = 0, z = 0; for (let k = 0; k < n; k++) { x += ring[2 * k]; z += ring[2 * k + 1]; } x /= n; z /= n;
    for (let i = 0; i < l.length; i += 2) if (Math.abs(l[i] - x) < 1 && Math.abs(l[i + 1] - z) < 1) return true;
    return false;
  };
  return { has, size: [...by.values()].reduce((s, l) => s + l.length / 2, 0) };
}
