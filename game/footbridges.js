// The foot overbridges as tools/foot_overbridges.mjs rebuilt them (world/footbridges.json): level decks right across the
// road with the stairs beside it, so nothing stands in the traffic. Put into the map before anything reads it (roads.js,
// physics, GPS, city map, street furniture).
//   applyFootbridges(M, data) -> number of new ways
export function applyFootbridges(M, F) {
  if (!F || !F.ways) return 0;
  const gone = i => { const r = M.roads[i]; M.roads[i] = [r[0], r[1], r[2], r[1], r[2]]; M.roadH[i] = 0; }; // (the index stays: other data counts on it)
  for (const i of F.ground) M.roadH[i] = 0; // a footpath that only shares a point with a bridge
  for (const i of F.drop) gone(i);
  for (const [id, from, P, H] of F.ways) {
    const i = id >= 0 ? id : M.roads.length, inf = M.roadInfo[from];
    M.roads[i] = [2.5, ...P]; M.roadH[i] = H; M.roadInfo[i] = [7, 2, inf[2], inf[3], ...inf.slice(4)];
  }
  index(F);
  return F.ways.length;
}

// onFootbridge(x, z, r, below = 99): is (x, z) within r of a rebuilt bridge where its floor is lower than `below`? Poles,
// trees and street furniture keep off (below = 5.5: only the stairs; low things may stand under the deck).
const CELL = 16, grid = new Map();
export function onFootbridge(x, z, r = 0, below = 99) {
  for (const s of grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) || []) {
    const dx = s[2] - s[0], dz = s[3] - s[1]; let t = ((x - s[0]) * dx + (z - s[1]) * dz) / (dx * dx + dz * dz || 1); t = t < 0 ? 0 : t > 1 ? 1 : t;
    if (Math.hypot(s[0] + dx * t - x, s[1] + dz * t - z) < 1.6 + r && s[4] + (s[5] - s[4]) * t < below) return true;
  }
  return false;
}
function index(F) {
  grid.clear();
  for (const [, , P, H] of F.ways) for (let k = 0; k + 1 < H.length; k++) {
    const s = [P[2 * k], P[2 * k + 1], P[2 * k + 2], P[2 * k + 3], H[k], H[k + 1]], m = 4;
    for (let a = Math.floor((Math.min(s[0], s[2]) - m) / CELL); a <= Math.floor((Math.max(s[0], s[2]) + m) / CELL); a++) for (let b = Math.floor((Math.min(s[1], s[3]) - m) / CELL); b <= Math.floor((Math.max(s[1], s[3]) + m) / CELL); b++) { const q = a + ',' + b; let l = grid.get(q); if (!l) grid.set(q, l = []); l.push(s); }
  }
}
