// Fuel stations for Dhaka Escape: a red-and-white canopy on four pillars over two rows of pump islands, a shop with a
// glass front, a price pylon by the road and a concrete forecourt, built beside the nearest road at every mapped fuel
// station (OSM amenity=fuel, M.pois kind 'p').
//
//   const F = createFuelStations({ THREE, scene, M, roads, inWater })
//     F.sites            [{ i, x, z, a, poi, door: { x, z }, pump: { x, z }, rings }]  (i = index into M.pois)
//     F.skipRing(ring, h) true for an OSM building the station's lot replaces (worldstream skipBuilding hook)
//     F.addColliders(phys, ai)   fixed boxes for the shop, pillars, islands and pylon; the shop for the AI navmesh
//     F.update(x, z, R, night)   draws the stations within R (instanced), lights the canopy and signs at night
//     F.debug            { skipped: [...] (POIs with no room for a lot), lots }
//
// Local frame of a site: +x along the road, +z away from it (the lot's road side is z = -LOT_D / 2), y up. a is the
// heading of +x (three.js rotation.y = a). Placement is deterministic, so every player sees the same stations.

const LOT_W = 28, LOT_D = 21, ROAD_GAP = 2.2; // lot along the road, lot depth, from the road edge to the lot's front
const RED = 0xd8261d, WHITE = 0xf1f1ec, GREY = 0x9a9d9f, CONC = 0xb4b3ad, CREAM = 0xdcd3ad, GLASS = 0x40576a, DARK = 0x2a2d31;

// ================================================================ placement (pure; no THREE)
export function placeFuelStations(M, roads, inWater = () => false) {
  const RR = roads.debug.roads, nR = RR.PX.length;
  // ground carriageways (no footways, no decks), as segments in a 50 m grid
  const C = 50, grid = new Map(), K = (ix, iz) => (ix + 32768) * 65536 + (iz + 32768), seg = [];
  for (let i = 0; i < nR; i++) {
    if (RR.PH[i] || RR.CLS[i] === 7 || RR.CLS[i] === 8 || (RR.FL[i] & 8)) continue;
    const P = RR.PX[i];
    for (let k = 0; k + 3 < P.length; k += 2) {
      const s = seg.length; seg.push([P[k], P[k + 1], P[k + 2], P[k + 3], RR.W[i], i]);
      const x0 = Math.floor(Math.min(P[k], P[k + 2]) / C), x1 = Math.floor(Math.max(P[k], P[k + 2]) / C), z0 = Math.floor(Math.min(P[k + 1], P[k + 3]) / C), z1 = Math.floor(Math.max(P[k + 1], P[k + 3]) / C);
      for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) { const key = K(a, b); let l = grid.get(key); if (!l) grid.set(key, l = []); l.push(s); }
    }
  }
  const near = (x, z, r, fn) => { const seen = new Set(); for (let a = Math.floor((x - r) / C); a <= Math.floor((x + r) / C); a++) for (let b = Math.floor((z - r) / C); b <= Math.floor((z + r) / C); b++) { const l = grid.get(K(a, b)); if (l) for (const s of l) if (!seen.has(s)) { seen.add(s); fn(seg[s], s); } } };
  // distance from (x, z) to the nearest carriageway edge (negative inside one), other than segments of road `ex`
  const edgeDist = (x, z, ex) => {
    let best = Infinity;
    near(x, z, 30, q => { if (q[5] === ex) return; const dx = q[2] - q[0], dz = q[3] - q[1], l2 = dx * dx + dz * dz || 1; let t = ((x - q[0]) * dx + (z - q[1]) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; const d = Math.hypot(q[0] + dx * t - x, q[1] + dz * t - z) - q[4] / 2; if (d < best) best = d; });
    return best;
  };
  const sites = [], lots = [], skipped = [];
  for (let pi = 0; pi < M.pois.length; pi++) {
    const p = M.pois[pi]; if (p[2] !== 'p' || inWater(p[0], p[1])) continue;
    // candidate roads: the nearest few carriageways within 70 m (main roads first when about as near)
    const cand = [];
    near(p[0], p[1], 70, q => {
      const dx = q[2] - q[0], dz = q[3] - q[1], L = Math.hypot(dx, dz); if (L < 8) return;
      let t = ((p[0] - q[0]) * dx + (p[1] - q[1]) * dz) / (L * L); t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(q[0] + dx * t - p[0], q[1] + dz * t - p[1]); if (d > 70) return;
      cand.push({ q, t, d: d + RR.CLS[q[5]] * 3, L });
    });
    cand.sort((a, b) => a.d - b.d);
    let placed = null;
    for (const c of cand.slice(0, 6)) {
      const [ax, az, bx, bz, w, ri] = c.q, ux = (bx - ax) / c.L, uz = (bz - az) / c.L;
      let nx = -uz, nz = ux; // +z of the lot: the side of the road the station is on
      const px = ax + (bx - ax) * c.t, pz = az + (bz - az) * c.t; if ((p[0] - px) * nx + (p[1] - pz) * nz < 0) { nx = -nx; nz = -nz; }
      for (const shift of [0, 8, -8, 16, -16]) {
        const s0 = c.t * c.L + shift; if (s0 < -6 || s0 > c.L + 6) continue;
        const off = w / 2 + ROAD_GAP + LOT_D / 2, cx = ax + ux * s0 + nx * off, cz = az + uz * s0 + nz * off;
        // the whole lot must be off every other road, dry, clear of decks overhead and of other stations
        let ok = true;
        for (let gx = -LOT_W / 2; gx <= LOT_W / 2 && ok; gx += 3.5) for (let gz = -LOT_D / 2; gz <= LOT_D / 2 && ok; gz += 3.5) {
          const x = cx + ux * gx + nx * gz, z = cz + uz * gx + nz * gz;
          if (edgeDist(x, z, ri) < 0.5 || inWater(x, z) || roads.heightAt(x, z, 99) > 0.5) ok = false;
        }
        if (ok) for (const o of lots) if (Math.hypot(o.x - cx, o.z - cz) < LOT_W) { ok = false; break; }
        if (!ok) continue;
        placed = { cx, cz, ux, uz, nx, nz }; break;
      }
      if (placed) break;
    }
    if (!placed) { skipped.push(pi); continue; }
    const { cx, cz, nx, nz } = placed;
    // three.js turns local +z to (-uz, ux) when +x is (ux, uz): run +x along the road the way that puts +z on n
    let { ux, uz } = placed; if (nx * -uz + nz * ux < 0) { ux = -ux; uz = -uz; }
    const a = Math.atan2(-uz, ux);
    const W = (lx, lz) => ({ x: cx + ux * lx + nx * lz, z: cz + uz * lx + nz * lz });
    const lot = { x: cx, z: cz, ux, uz, nx, nz };
    lots.push(lot);
    sites.push({ i: pi, x: cx, z: cz, a, poi: p, lot, door: W(-1.2, 1.7), pump: W(6, -2), W }); // door: the supplies crate, by the shop front at the canopy
  }
  return { sites, skipped, lots };
}

// a footprint [x0, z0, x1, z1, ...] that overlaps a station lot at all: one of its corners inside the lot, or a point of
// the lot (2 m grid) inside it. Such buildings make way for the station.
function lotCovers(lot, ring) {
  const n = ring.length / 2;
  const loc = (x, z) => { const dx = x - lot.x, dz = z - lot.z; return [dx * lot.ux + dz * lot.uz, dx * lot.nx + dz * lot.nz]; };
  for (let k = 0; k < n; k++) { const [u, v] = loc(ring[2 * k], ring[2 * k + 1]); if (Math.abs(u) < LOT_W / 2 - 0.2 && Math.abs(v) < LOT_D / 2 - 0.2) return true; }
  const inRing = (x, z) => { let c = false; for (let a = 0, b = n - 1; a < n; b = a++) { const ax = ring[2 * a], az = ring[2 * a + 1], bx = ring[2 * b], bz = ring[2 * b + 1]; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c; } return c; };
  for (let u = -LOT_W / 2 + 0.3; u <= LOT_W / 2; u += 2) for (let v = -LOT_D / 2 + 0.3; v <= LOT_D / 2; v += 2) if (inRing(lot.x + lot.ux * u + lot.nx * v, lot.z + lot.uz * u + lot.nz * v)) return true;
  return false;
}

// ================================================================ the model (one geometry, vertex colours + a sign atlas)
function buildModel(THREE) {
  const body = { p: [], c: [], n: [] }, sign = { p: [], uv: [], n: [] }, glow = { p: [], n: [] };
  const col = new THREE.Color();
  const pushQuad = (G, v, nrm, colr, uv) => { // v: 4 corners [x,y,z] counter-clockwise seen from the normal
    for (const k of [0, 1, 2, 0, 2, 3]) {
      G.p.push(...v[k]); G.n.push(...nrm);
      if (colr !== undefined) { col.setHex(colr).convertSRGBToLinear(); G.c.push(col.r, col.g, col.b); }
      if (uv) G.uv.push(...uv[k]);
    }
  };
  const box = (x0, y0, z0, x1, y1, z1, c, faces = 'all') => {
    const F = {
      px: [[[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]], nx: [[[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]],
      py: [[[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]], ny: [[[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]],
      pz: [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]], nz: [[[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]],
    };
    for (const f of faces === 'all' ? Object.keys(F) : faces) pushQuad(body, F[f][0], F[f][1], c);
  };
  // a sign on the face of a box: plane at fixed coordinate, facing +/-x or +/-z; r = atlas rect [u0, v0, u1, v1]
  const signZ = (x0, x1, y0, y1, z, dir, r) => { const v = dir > 0 ? [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]] : [[x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z]]; pushQuad(sign, v, [0, 0, dir], undefined, [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]); };
  const signX = (z0, z1, y0, y1, x, dir, r) => { const v = dir > 0 ? [[x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1]] : [[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]]; pushQuad(sign, v, [dir, 0, 0], undefined, [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]); };
  // atlas regions (v up): logo, shop band, price board, pump face
  const LOGO = [0, 0.75, 0.5, 1], SHOP = [0, 0.5, 1, 0.75], PRICE = [0.5, 0.75, 0.75, 1], PUMP = [0.75, 0.75, 1, 1], LOGO2 = [0, 0.25, 0.5, 0.5];
  const hx = LOT_W / 2, hz = LOT_D / 2;
  // forecourt: concrete with a kerb along the sides and the back, open to the road
  box(-hx, 0, -hz, hx, 0.07, hz, CONC, ['py', 'nz', 'px', 'nx']);
  box(-hx, 0, -hz + 1.5, -hx + 0.3, 0.2, hz, GREY); box(hx - 0.3, 0, -hz + 1.5, hx, 0.2, hz, GREY); box(-hx, 0, hz - 0.3, hx, 0.2, hz, GREY);
  // canopy: x -1..13, z -7.5..3, underside at 5.1 m
  const c0 = -1, c1 = 13, d0 = -7.5, d1 = 3, cy0 = 5.1, cy1 = 6.0;
  box(c0, cy0, d0, c1, cy1, d1, WHITE);
  box(c0 - 0.06, cy0 + 0.42, d0 - 0.06, c1 + 0.06, cy1 + 0.05, d0, RED, ['nz', 'py']);  // red fascia, road side
  box(c1, cy0 + 0.42, d0 - 0.06, c1 + 0.06, cy1 + 0.05, d1 + 0.06, RED, ['px', 'py']);  // and both ends
  box(c0 - 0.06, cy0 + 0.42, d0 - 0.06, c0, cy1 + 0.05, d1 + 0.06, RED, ['nx', 'py']);
  box(c0 - 0.06, cy0 + 0.42, d1, c1 + 0.06, cy1 + 0.05, d1 + 0.06, RED, ['pz', 'py']);
  signZ(c1 - 3.4, c1 - 0.6, cy0 + 0.05, cy1 + 0.65, d0 - 0.09, -1, LOGO); // logo panels standing proud of the fascia
  box(c1 - 3.45, cy1, d0 - 0.08, c1 - 0.55, cy1 + 0.7, d0 - 0.02, RED, ['py', 'px', 'nx']);
  signX(d0 + 0.6, d0 + 3.4, cy0 + 0.05, cy1 + 0.65, c1 + 0.09, 1, LOGO);
  box(c1 + 0.02, cy1, d0 + 0.55, c1 + 0.08, cy1 + 0.7, d0 + 3.45, RED, ['py', 'pz', 'nz']);
  // downlights under the canopy (glow layer)
  for (let x = c0 + 1.5; x < c1; x += 2.6) for (let z = d0 + 1.3; z < d1; z += 2.4) { const s = 0.22; glow.p.push(x - s, cy0 - 0.01, z - s, x + s, cy0 - 0.01, z - s, x + s, cy0 - 0.01, z + s, x - s, cy0 - 0.01, z - s, x + s, cy0 - 0.01, z + s, x - s, cy0 - 0.01, z + s); for (let k = 0; k < 6; k++) glow.n.push(0, -1, 0); }
  // pump islands (two rows of two) with a pillar in each and a pump at either end
  for (const ix of [2.5, 9.5]) for (const iz of [-4.6, 0.2]) {
    box(ix - 2.3, 0.07, iz - 0.55, ix + 2.3, 0.28, iz + 0.55, 0xd6d6d0);
    box(ix - 2.3, 0.07, iz - 0.56, ix + 2.3, 0.18, iz - 0.55, 0xe8c21a, ['nz']); box(ix - 2.3, 0.07, iz + 0.55, ix + 2.3, 0.18, iz + 0.56, 0xe8c21a, ['pz']);
    box(ix - 0.24, 0.28, iz - 0.24, ix + 0.24, cy0, iz + 0.24, 0xc9cbcc);  // pillar
    for (const sx of [-1.45, 1.45]) {
      const x = ix + sx;
      box(x - 0.36, 0.28, iz - 0.27, x + 0.36, 0.75, iz + 0.27, RED);
      box(x - 0.36, 0.75, iz - 0.27, x + 0.36, 1.85, iz + 0.27, WHITE);
      box(x - 0.4, 1.85, iz - 0.3, x + 0.4, 2.15, iz + 0.3, RED);
      signZ(x - 0.3, x + 0.3, 0.95, 1.8, iz - 0.28, -1, PUMP); signZ(x - 0.3, x + 0.3, 0.95, 1.8, iz + 0.28, 1, PUMP);
      box(x + 0.36, 0.9, iz - 0.05, x + 0.46, 1.5, iz + 0.05, DARK); // nozzle holster
    }
    box(ix - 2.15, 0.28, iz - 0.12, ix - 1.95, 1.0, iz + 0.12, RED); box(ix + 1.95, 0.28, iz - 0.12, ix + 2.15, 1.0, iz + 0.12, RED); // bollards
  }
  // shop: x -13.3..-2.5, z 3.2..9.8, 4.4 m high, red band on top, glass front facing the forecourt (-z)
  const s0 = -13.3, s1 = -2.5, sz0 = 3.2, sz1 = 9.8, sh = 4.4;
  box(s0, 0.07, sz0, s1, sh - 1.1, sz1, CREAM, ['px', 'nx', 'pz']);
  box(s0, sh - 1.1, sz0 - 0.15, s1 + 0.15, sh, sz1, RED);
  box(s0 + 0.15, 0.07, sz0 + 0.1, s1 - 0.1, 0.07 + 0.01, sz1 - 0.1, 0x8d8a80, ['py']); // floor seen through the door
  box(s0, 0.07, sz0, s0 + 0.5, sh - 1.1, sz0 + 0.12, CREAM); box(s1 - 0.5, 0.07, sz0, s1, sh - 1.1, sz0 + 0.12, CREAM);
  box(s0 + 0.5, 0.07, sz0 + 0.02, s1 - 0.5, 0.6, sz0 + 0.12, CREAM, ['nz', 'py']);
  box(s0 + 0.5, 0.6, sz0 + 0.06, s1 - 0.5, sh - 1.1, sz0 + 0.1, GLASS, ['nz']);
  for (let x = s0 + 0.5; x <= s1 - 0.5 + 1e-6; x += (s1 - s0 - 1) / 6) box(x - 0.05, 0.6, sz0 - 0.01, x + 0.05, sh - 1.1, sz0 + 0.06, 0xe4e4e4, ['nz', 'px', 'nx']);
  box(s0, sh, sz0 - 0.15, s1 + 0.15, sh + 0.12, sz1, 0x707275, ['py']); // roof
  signZ(s0 + 1.2, s1 - 1.0, sh - 1.0, sh - 0.12, sz0 - 0.17, -1, SHOP);
  // price pylon at the road-side corner
  const px = hx - 1.3, pz = -hz + 1.6;
  box(px - 1.2, 0, pz - 0.6, px + 1.2, 0.3, pz + 0.6, 0xc8c8c2);
  box(px - 0.75, 0.3, pz - 0.1, px - 0.55, 4.2, pz + 0.1, 0xc9cbcc); box(px + 0.55, 0.3, pz - 0.1, px + 0.75, 4.2, pz + 0.1, 0xc9cbcc);
  box(px - 0.95, 4.2, pz - 0.18, px + 0.95, 7.6, pz + 0.18, RED, ['px', 'nx', 'py', 'ny']);
  signZ(px - 0.85, px + 0.85, 4.3, 7.5, pz - 0.19, -1, PRICE); signZ(px - 0.85, px + 0.85, 4.3, 7.5, pz + 0.19, 1, PRICE);
  // a small logo board on the shop's road-side end
  signX(sz0 + 1, sz0 + 3, sh - 0.95, sh - 0.15, s0 - 0.01, -1, LOGO2);
  const mk = (G, uv, c) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(G.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(G.n, 3)); if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2)); if (c) g.setAttribute('color', new THREE.Float32BufferAttribute(G.c, 3)); g.computeBoundingSphere(); return g; };
  return { body: mk(body, false, true), sign: mk(sign, true, false), glow: mk(glow, false, false) };
}

function drawAtlas(canvas) {
  const S = 1024; canvas.width = S; canvas.height = S; const g = canvas.getContext('2d');
  g.fillStyle = '#d8261d'; g.fillRect(0, 0, S, S);
  const bn = '"Hind Siliguri", "Baloo Da 2", sans-serif', en = '"Baloo Da 2", "Hind Siliguri", sans-serif';
  // logo (canvas y down: atlas v 0.75..1 is canvas y 0..256): white badge with a fuel drop
  const logo = (x, y, w, h) => {
    g.fillStyle = '#d8261d'; g.fillRect(x, y, w, h);
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(x + w * 0.08, y + h * 0.14); g.lineTo(x + w * 0.92, y + h * 0.14); g.lineTo(x + w * 0.84, y + h * 0.86); g.lineTo(x + w * 0.16, y + h * 0.86); g.closePath(); g.fill();
    g.fillStyle = '#d8261d'; const dx = x + w * 0.24, dy = y + h * 0.5; g.beginPath(); g.moveTo(dx, dy - h * 0.27); g.bezierCurveTo(dx + h * 0.2, dy - h * 0.02, dx + h * 0.15, dy + h * 0.24, dx, dy + h * 0.24); g.bezierCurveTo(dx - h * 0.15, dy + h * 0.24, dx - h * 0.2, dy - h * 0.02, dx, dy - h * 0.27); g.fill();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `800 ${Math.round(h * 0.36)}px ${bn}`; g.fillText('জ্বালানি', x + w * 0.6, y + h * 0.44, w * 0.56);
    g.font = `700 ${Math.round(h * 0.17)}px ${en}`; g.fillText('FUEL', x + w * 0.6, y + h * 0.72, w * 0.5);
  };
  logo(0, 0, 512, 256); logo(0, 512, 512, 256);
  // shop band
  g.fillStyle = '#d8261d'; g.fillRect(0, 256, 1024, 256); g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `800 120px ${bn}`; g.fillText('ফিলিং স্টেশন', 512, 352, 980); g.font = `700 64px ${en}`; g.fillText('FILLING STATION  ·  SHOP', 512, 456, 980);
  // price board (512..768 x 0..256 of the canvas = atlas [0.5, 0.75, 0.75, 1]): dark panel, rows of LED prices
  g.fillStyle = '#16181b'; g.fillRect(512, 0, 256, 256);
  g.fillStyle = '#d8261d'; g.fillRect(512, 0, 256, 44); g.fillStyle = '#ffffff'; g.font = `800 34px ${bn}`; g.fillText('জ্বালানি', 640, 24, 240);
  const rows = [['অকটেন', '১৩৫'], ['পেট্রোল', '১৩১'], ['ডিজেল', '১১৪'], ['সিএনজি', '৪৩']];
  rows.forEach(([name, price], k) => {
    const y = 64 + k * 50; g.fillStyle = '#c9cdd2'; g.font = `600 22px ${bn}`; g.textAlign = 'left'; g.fillText(name, 522, y, 100);
    g.fillStyle = '#000'; g.fillRect(636, y - 20, 124, 40); g.fillStyle = '#ffcf2e'; g.font = `700 32px ${bn}`; g.textAlign = 'right'; g.fillText('৳' + price, 754, y + 2, 116);
  });
  g.textAlign = 'center';
  // pump face: white with a red top and a small dark display
  g.fillStyle = '#f2f2ee'; g.fillRect(768, 0, 256, 256); g.fillStyle = '#d8261d'; g.fillRect(768, 0, 256, 40);
  g.fillStyle = '#1b1e22'; g.fillRect(800, 60, 192, 70); g.fillStyle = '#7dff8a'; g.font = `700 40px ${en}`; g.fillText('0.00', 896, 96, 180);
  g.fillStyle = '#2b2e33'; for (let k = 0; k < 3; k++) g.fillRect(812 + k * 64, 150, 40, 28);
  g.fillStyle = '#d8261d'; g.font = `800 34px ${bn}`; g.fillText('অকটেন', 896, 215, 220);
}

// ================================================================ the module
export function createFuelStations({ THREE, scene, M, roads, inWater, createCanvas = () => document.createElement('canvas'), cap = 24 }) {
  const { sites, skipped, lots } = placeFuelStations(M, roads, inWater);
  const model = buildModel(THREE);
  const canvas = createCanvas(); drawAtlas(canvas);
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const signMat = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xfff6e0 });
  const mk = (geo, mat, shadow) => { const m = new THREE.InstancedMesh(geo, mat, cap); m.count = 0; m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true; scene.add(m); return m; };
  const meshes = [mk(model.body, bodyMat, true), mk(model.sign, signMat, false), mk(model.glow, glowMat, false)];
  // a warm pool of light on the forecourt at night (additive, under the canopy)
  const pc = createCanvas(); pc.width = pc.height = 64; { const g = pc.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(255,240,210,1)'); gr.addColorStop(0.6, 'rgba(255,230,190,0.45)'); gr.addColorStop(1, 'rgba(255,220,180,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }
  const poolTex = new THREE.CanvasTexture(pc);
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const pool = mk(new THREE.PlaneGeometry(19, 15).rotateX(-Math.PI / 2).translate(6, 0.09, -2.2), poolMat, false); pool.receiveShadow = false; pool.renderOrder = 1;
  meshes.push(pool);
  const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  for (const s of sites) { q.setFromAxisAngle(Y, s.a); s.matrix = new THREE.Matrix4().compose(pos.set(s.x, 0, s.z), q, sc.set(1, 1, 1)); }

  function skipRing(ring) { const n = ring.length / 2; let x = 0, z = 0; for (let k = 0; k < n; k++) { x += ring[2 * k] / n; z += ring[2 * k + 1] / n; } for (const L of lots) if (Math.abs(L.x - x) < 90 && Math.abs(L.z - z) < 90 && lotCovers(L, ring)) return true; return false; }

  // colliders (station-local boxes: [x0, y0, z0, x1, y1, z1])
  const BOXES = [[-13.3, 0, 3.2, -2.5, 4.5, 9.8]];
  for (const ix of [2.5, 9.5]) for (const iz of [-4.6, 0.2]) BOXES.push([ix - 2.3, 0, iz - 0.55, ix + 2.3, 2.1, iz + 0.55]);
  BOXES.push([LOT_W / 2 - 2.5, 0, -LOT_D / 2 + 1.0, LOT_W / 2 - 0.1, 0.3, -LOT_D / 2 + 2.2], [LOT_W / 2 - 2.1, 0, -LOT_D / 2 + 1.45, LOT_W / 2 - 0.5, 4.3, -LOT_D / 2 + 1.75]);
  function addColliders(phys, ai) {
    for (const s of sites) {
      BOXES.forEach((b, k) => {
        const w = s.W((b[0] + b[3]) / 2, (b[2] + b[5]) / 2);
        phys.addBox(`fuel${s.i}_${k}`, w.x, (b[1] + b[4]) / 2, w.z, (b[3] - b[0]) / 2, (b[4] - b[1]) / 2, (b[5] - b[2]) / 2, s.a);
      });
      if (ai) { const b = BOXES[0], cs = [[b[0], b[2]], [b[3], b[2]], [b[3], b[5]], [b[0], b[5]]].map(([u, v]) => s.W(u, v)); ai.addBuildingTile('fuel' + s.i, [{ ring: new Float32Array(cs.flatMap(p => [p.x, p.z])), h: 4.5 }]); }
    }
  }
  function update(x, z, R, night) {
    let n = 0;
    for (const s of sites) { if (n >= cap) break; if (Math.abs(s.x - x) > R || Math.abs(s.z - z) > R || Math.hypot(s.x - x, s.z - z) > R) continue; for (const m of meshes) m.setMatrixAt(n, s.matrix); n++; }
    for (const m of meshes) { m.count = n; m.instanceMatrix.needsUpdate = true; }
    signMat.emissiveIntensity = 0.25 + 0.9 * night; glowMat.color.setScalar(0.75 + 0.6 * night); poolMat.opacity = 0.55 * night; pool.visible = night > 0.05;
  }
  return { sites, skipRing, addColliders, update, meshes, debug: { skipped, lots } };
}
