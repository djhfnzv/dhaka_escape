// parking.js: vehicles parked along the streets of the whole city. The same for every player (seeded per road and side).
// Narrow streets: up on the footpath, as in Dhaka, so the lane stays free. Wide one-way roads: in the road at the left kerb.
//
//   kerbside({ NG (nav.js graph), VT, known(t) })  ->  [{ t, x, z, a, foot }]   foot: stands on the footpath (0.2 m up)
// Whether a place is really free (buildings, poles, stalls, a footpath that narrows) is checked by main.js once the area loads.
const rng = s => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const MIX = [['sedan', 0.42], ['moto', 0.2], ['cng', 0.13], ['rick', 0.12], ['van', 0.06], ['leguna', 0.05], ['bus', 0.02]];
const PAVE = 2.2, KERB = 0.25, CLEAR = 8; // the footpath and its kerb stone (roads.js); m kept free before a junction

export function kerbside({ NG, VT, known }) {
  const out = [], R = NG.M.roads, INFO = NG.M.roadInfo || [];
  const along = [{ road: -1, left: 0, node: -1 }, { road: -1, left: 0, node: -1 }]; // per side: metres to the next group of vehicles
  let rnd = null, road = -1;
  for (let s = 0; s < NG.NS; s++) {
    if (NG.segHA[s] || NG.segHB[s] || NG.FD[s] === Infinity || NG.segLink[s]) continue;
    const c = NG.segCls[s], r = NG.segR[s], fl = (INFO[r] || [5, 0])[1], w = R[r][0]; if (c < 1 || c > 5 || fl & (2 | 4 | 8 | 16 | 32) || w < 3.3) continue;
    if (r !== road) { road = r; rnd = rng(r * 7919 + 13); for (const q of along) q.left = 6 + rnd() * 110; }
    const L = NG.segL[s], A = NG.segA[s], B = NG.segB[s], ux = (NG.X[B] - NG.X[A]) / L, uz = (NG.Z[B] - NG.Z[A]) / L, one = fl & 1;
    const from = NG.jdeg[A] > 2 ? CLEAR + w / 2 : 0.4, to = L - (NG.jdeg[B] > 2 ? CLEAR + w / 2 : 0.4);
    for (let side = 0; side < (one ? 1 : 2); side++) { // 0: left of A -> B, facing along it; 1: the other side, facing back
      const q = along[side], d = side ? -1 : 1, foot = !(one && w >= 4.9); let u = q.left;
      while (u < to) {
        let x = rnd(), t = 'sedan'; for (const [k, p] of MIX) if ((x -= p) <= 0) { t = k; break; }
        if (!known(t) || (t === 'bus' && foot)) t = 'sedan';
        const T = VT[t], at = Math.max(u, from) + T.hl; if (at + T.hl > to) break;
        const off = foot ? w / 2 + KERB + Math.max(T.hw + 0.06, (PAVE - KERB) / 2) : w / 2 - T.hw - 0.12, lx = uz * d, lz = -ux * d;
        out.push({ t, x: NG.X[A] + ux * at + lx * off, z: NG.Z[A] + uz * at + lz * off, a: Math.atan2(-uz * d, ux * d) + (rnd() - 0.5) * 0.05, foot });
        u = at + T.hl + (rnd() < 0.5 ? 0.6 + rnd() * 1.6 : c <= 4 ? 25 + rnd() * 80 : 60 + rnd() * 220); // the next one close behind, or a longer gap
      }
      q.left = Math.max(0, u - L);
    }
  }
  return out;
}
