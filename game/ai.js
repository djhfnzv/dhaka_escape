// ai.js: navigation and behaviour for Nishi, survivors and stray dogs, on a tiled Recast/Detour navmesh that is
// built around the player in small time slices (recast-navigation-js, WebAssembly, loaded at runtime from jsDelivr).
//
// No three.js import: THREE is optional (only debugMesh() uses it), so the whole module also runs in node with the
// real WASM (see data/scratch/ai/) or with a mocked recast.
//
// API
//   const ai = await createAI({ THREE, roads, metro, recast?, ...options })
//     recast: an already initialised @recast-navigation/core module (tests, or a page that loads it itself);
//             default: loadRecast() from jsDelivr (pinned versions below).
//     roads / metro: optional. Medians (roads.debug.BAR, kerb strips higher than the 0.35 m climb) and ground pillars
//             (roads + metro.debug.COLS) are carved like buildings; roads.heightAt / metro.heightAt give agents' y.
//     options (defaults): navRadius 300 (m kept around the player), dropMargin 80, buildBudgetMs 4 (per frame),
//             maxAgents 64, cs 0.3 / ch 0.1 / tileCells 96 / partition 'layers', agentRadius 0.45, climb 0.35,
//             aggro 55 (Nishi notice the player), lose 95, attackRange 1.4, attackDy 1.5, attackCooldown 1.1,
//             safeMargin 1.5 (goals kept this far outside safe circles), flankRing 10, talkRange 6, campRadius 8,
//             skipBuilding(ring, h) (e.g. metro.skipRing), useRoads true, random / now (tests)
//   ai.addBuildingTile(key, buildings)    buildings: [{ ring: Float32Array [x0, z0, x1, z1, ...], h }] (extra fields
//                                         such as minx/maxx/minz/maxz from the stream are used when present)
//   ai.removeBuildingTile(key)
//   ai.update(dt, { player: { x, y, z, reach? }, safeSpots: [{ x, z, r }], night })
//   ai.addAgent(kind, { x, y, z }, opts?) -> id     kind 'nishi' | 'survivor' | 'dog' | 'ally' (a bot friend: only setGoal moves it)
//        opts: { speed }  nishi: { speed, group }  survivor: { camp: { x, z } (fire), home: { x, z } }
//   ai.removeAgent(id)
//   ai.agent(id) -> { id, kind, x, y, z, vx, vz, yaw, state, anim, fade, tx, tz } (live object, read only) | null
//        yaw follows main.js (rotation.y = atan2(dx, dz)); fade 1 -> 0 while a Nishi retreats at dawn or dies;
//        state 'gone' means: remove it (removeAgent) and its model.
//        nishi states: prowl hunt lurk flee retreat dead gone goto wait  (wait = no navmesh under it yet)
//        survivor:     idle wander return talk goto wait      dog: roam idle bark flee goto wait
//   ai.setGoal(id, x, z)                  scripted move (behaviour resumes on arrival); setGoal(id, null) cancels
//   ai.findPath(from, to, kind?) -> [[x, z], ...] | null    from/to: { x, z } or [x, z]; kind 'nishi' avoids fires
//   ai.randomPointNear(x, z, r, opts?) -> { x, z } | null   opts: { min, kind, hidden: true (navmesh raycast from
//                                         (x, z) must be blocked, i.e. behind a building), tries }
//   ai.onAttack(cb)                       cb(agentId) when a Nishi lands an attack in reach of the player
//   ai.onBark(cb)                         cb(agentId) when a dog starts barking at the player
//   ai.kill(id)                           a Nishi breaks into smoke: leaves the crowd, fades out, then state 'gone'
//   ai.nudge(id, dx, dz)                  knock back along the navmesh (bat hits)
//   ai.scare(id, x, z, secs = 3)          a dog runs from (x, z) for secs (vehicles)
//   ai.prebuild(x, z, r)                  build every navmesh tile within r now (loading screen), returns ms
//   ai.stats()                            { tiles, queued, buildMsAvg, buildMsMax, aiMs, aiMsMax, agents, ... }
//   ai.debugTiles(), ai.debugNavMesh() -> { positions, indices }, ai.debugMesh() -> THREE.Mesh (refreshed on call)
//
// Navmesh: one flat ground plane per tile (y = 0); building footprints, medians and pillars are marked unwalkable
// (rcMarkConvexPolyArea uses an even-odd point-in-polygon test, so concave rings work) before erosion by the agent
// radius. Safe spots are marked as a FIRE area (markCylinderArea after erosion); Nishi use a query filter that
// excludes FIRE polygons, everyone else walks through. Tiles are 96 cells (28.8 m at cs 0.3, layer partitioning:
// ~2-3 ms each in V8 on real Kawran Bazar data) and are kept within navRadius of the player, built nearest first
// within buildBudgetMs per frame (at least one per frame while any are queued), and dropped beyond navRadius +
// dropMargin. Changing buildings or safe spots re-queues just the tiles they touch (safe spots jump the queue).

export const RECAST_VERSION = '0.44.0';
export const RECAST_URLS = {
  core: `https://cdn.jsdelivr.net/npm/@recast-navigation/core@${RECAST_VERSION}/dist/index.mjs`,
  // the "compat" build embeds the .wasm as base64: no second fetch, no MIME or import.meta.url issues
  wasm: `https://cdn.jsdelivr.net/npm/@recast-navigation/wasm@${RECAST_VERSION}/dist/recast-navigation.wasm-compat.js`,
};

// core imports '@recast-navigation/wasm' only when init() gets no factory, so passing the factory avoids any
// bare specifier and works without an import map or bundler.
let recastPromise = null;
export function loadRecast(urls = RECAST_URLS) {
  if (!recastPromise) recastPromise = (async () => {
    const [core, wasm] = await Promise.all([import(urls.core), import(urls.wasm)]);
    await core.init(wasm.default);
    return core;
  })();
  return recastPromise;
}

// ------------------------------------------------------------------------------------------------ pure helpers
const TAU = Math.PI * 2;
export const wrapAngle = a => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };

// index of the first safe spot containing (x, z) with margin, or -1
export function insideSafe(x, z, spots, margin = 0) {
  if (!spots) return -1;
  for (let i = 0; i < spots.length; i++) { const s = spots[i], r = s.r + margin, dx = x - s.x, dz = z - s.z; if (dx * dx + dz * dz < r * r) return i; }
  return -1;
}

// push (x, z) radially out of every safe circle (+ margin); two passes settle overlapping circles
export function pushOutOfSafe(x, z, spots, margin = 0, out = { x: 0, z: 0, moved: false }) {
  out.x = x; out.z = z; out.moved = false;
  if (!spots || !spots.length) return out;
  for (let pass = 0; pass < 3; pass++) {
    let any = false;
    for (const s of spots) {
      const r = s.r + margin, dx = out.x - s.x, dz = out.z - s.z, d = Math.hypot(dx, dz);
      if (d >= r) continue;
      if (d < 1e-6) { out.x = s.x + r; } else { out.x = s.x + dx / d * r; out.z = s.z + dz / d * r; }
      any = out.moved = true;
    }
    if (!any) return out;
  }
  // overlapping circles can bounce the point between them: take the nearest point on the union's edge instead
  if (insideSafe(out.x, out.z, spots, margin - 1e-6) >= 0) {
    let bd = Infinity;
    for (const s of spots) for (let k = 0; k < 32; k++) {
      const a = k * TAU / 32, r = s.r + margin + 1e-3, cx = s.x + Math.cos(a) * r, cz = s.z + Math.sin(a) * r;
      if (insideSafe(cx, cz, spots, margin) >= 0) continue;
      const d = Math.hypot(cx - x, cz - z); if (d < bd) { bd = d; out.x = cx; out.z = cz; }
    }
  }
  return out;
}

// does segment a-b pass within r of c?
export function segmentHitsCircle(ax, az, bx, bz, cx, cz, r) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((cx - ax) * dx + (cz - az) * dz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = ax + dx * t - cx, ez = az + dz * t - cz;
  return ex * ex + ez * ez < r * r;
}
// does a polyline [[x, z], ...] cross any safe circle?
export function pathCrossesSafe(path, spots, margin = 0) {
  if (!path || !spots) return false;
  for (let i = 1; i < path.length; i++) for (const s of spots)
    if (segmentHitsCircle(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1], s.x, s.z, s.r + margin)) return true;
  return false;
}

// where a Nishi waits when the player stands inside safe spot s: on the circle edge, on the Nishi's side
export function lurkPoint(s, fromX, fromZ, margin = 1.5) {
  let dx = fromX - s.x, dz = fromZ - s.z; const d = Math.hypot(dx, dz);
  if (d < 1e-6) { dx = 1; dz = 0; } else { dx /= d; dz /= d; }
  return { x: s.x + dx * (s.r + margin), z: s.z + dz * (s.r + margin) };
}

// Flanking: spread the hunters' approach directions evenly around the player while keeping each within maxTurn of
// its own bearing, so a pack closes from several sides instead of queueing down one street.
// hunters: [{ id, x, z }]. Returns Map id -> { x, z, angle, direct } (direct: just go for the player).
export function flankGoals(px, pz, hunters, { ring = 10, minD = 6, maxTurn = 1.75, out = new Map() } = {}) {
  out.clear();
  const far = [];
  for (const h of hunters) {
    const dx = h.x - px, dz = h.z - pz, d = Math.hypot(dx, dz);
    if (d < minD) out.set(h.id, { x: px, z: pz, angle: Math.atan2(dz, dx), direct: true });
    else far.push({ id: h.id, b: Math.atan2(dz, dx), d, ring: h.flankRing ?? ring, mt: h.maxTurn ?? maxTurn });
  }
  const n = far.length;
  if (!n) return out;
  far.sort((a, b) => a.b - b.b);
  // rotation of the evenly spaced slots that best fits the sorted bearings (circular mean of the offsets)
  let sx = 0, sz = 0;
  for (let i = 0; i < n; i++) { const o = far[i].b - TAU * i / n; sx += Math.cos(o); sz += Math.sin(o); }
  const off = n > 1 ? Math.atan2(sz, sx) : far[0].b;
  for (let i = 0; i < n; i++) {
    const f = far[i];
    let dev = wrapAngle(off + TAU * i / n - f.b);
    if (dev > f.mt) dev = f.mt; else if (dev < -f.mt) dev = -f.mt;
    const a = f.b + dev, r = Math.min(f.ring, f.d * 0.5);
    out.set(f.id, { x: px + Math.cos(a) * r, z: pz + Math.sin(a) * r, angle: a, direct: false });
  }
  return out;
}

// Path request throttle: re-issue a move target only when the goal moved enough for the current distance, or the
// last request is stale. Keeps Detour's path queue short with 20+ agents chasing a moving player.
export function needsRepath(prev, gx, gz, ax, az, sinceT, { minMove = 0.75, rel = 0.12, stale = 2.5 } = {}) {
  if (!prev || !prev.has) return true;
  const moved = Math.hypot(gx - prev.x, gz - prev.z);
  const dist = Math.hypot(gx - ax, gz - az);
  if (moved > Math.max(minMove, dist * rel)) return true;
  return sinceT > stale && moved > 0.2;
}

// Loose groups: join the nearest group within joinDist that has room, else start a new one. groups: Map gid -> g
export function assignGroup(groups, x, z, { maxSize = 4, joinDist = 35, nextId } = {}) {
  let best = null, bd = joinDist;
  for (const g of groups.values()) { if (g.n >= maxSize) continue; const d = Math.hypot(g.x - x, g.z - z); if (d < bd) { bd = d; best = g; } }
  if (!best) { const id = nextId ?? (groups.size ? Math.max(...groups.keys()) + 1 : 1); best = { id, x, z, n: 0, t: 0, alert: false }; groups.set(id, best); }
  best.n++;
  return best;
}

export function ringBounds(ring) {
  let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
  for (let i = 0; i < ring.length; i += 2) { const x = ring[i], z = ring[i + 1]; if (x < minx) minx = x; if (x > maxx) maxx = x; if (z < minz) minz = z; if (z > maxz) maxz = z; }
  return { minx, maxx, minz, maxz };
}

// navmesh tiles (tx, tz) whose square is within R of (x, z), nearest first
export function tilesInRadius(x, z, R, tw, ox, oz) {
  const out = [];
  const t0x = Math.floor((x - R - ox) / tw), t1x = Math.floor((x + R - ox) / tw);
  const t0z = Math.floor((z - R - oz) / tw), t1z = Math.floor((z + R - oz) / tw);
  for (let tz = t0z; tz <= t1z; tz++) for (let tx = t0x; tx <= t1x; tx++) {
    const x0 = ox + tx * tw, z0 = oz + tz * tw;
    const cx = Math.max(x0, Math.min(x, x0 + tw)), cz = Math.max(z0, Math.min(z, z0 + tw));
    const d = Math.hypot(cx - x, cz - z);
    if (d <= R) out.push([tx, tz, d]);
  }
  out.sort((a, b) => a[2] - b[2]);
  return out;
}
export const tileKey = (tx, tz) => (tx + 32768) * 65536 + (tz + 32768);

// ------------------------------------------------------------------------------------------------ createAI
const RC_WALKABLE = 63, AREA_GROUND = 0, AREA_FIRE = 2, AREA_ROAD = 3, AREA_XING = 4;
const FLAG_WALK = 1, FLAG_FIRE = 2, FLAG_ROAD = 4; // road: a carriageway (people keep off it; they cross at junctions)
const DT_TILE_FREE_DATA = 1;
// Nishi variants (addAgent('nishi', pos, { variant })): speed range m/s, crowd radius, reach (m, on foot), attack cooldown
// (s), wind-up before the blow lands (s; the player can step out of reach), knockback factor (nudge), flanking ring and
// turn, holdBack (m: keeps this far off while other Nishi hunt) and wail (petni: rouses Nishi within range).
const T_LIE = { chaya: 1.6, petni: 1.6, skondhokata: 1.6 }; // s: the owner's ghosts fall and crumple (their Death clip) before they fade
export const NISHI_TYPES = {
  nishi:  { speed: [2.6, 3.6], radius: 0.45, reach: 1.4, cooldown: 1.1, windup: 0, knock: 1, flankRing: 10, maxTurn: 1.75, holdBack: 0 },
  chaya:  { speed: [3.7, 4.4], radius: 0.38, reach: 1.3, cooldown: 0.8, windup: 0, knock: 1.3, flankRing: 14, maxTurn: 2.5, holdBack: 0 },
  petni:  { speed: [2.5, 3.0], radius: 0.42, reach: 1.4, cooldown: 1.3, windup: 0, knock: 1, flankRing: 8, maxTurn: 1.2, holdBack: 13,
            wail: { range: 55, first: [2, 4], every: [10, 14], dur: 2.2, enrage: 6 } },
  daanob: { speed: [1.9, 2.4], radius: 0.58, reach: 1.9, cooldown: 1.6, windup: 0.8, knock: 0.2, flankRing: 6, maxTurn: 1.0, holdBack: 0 },
  // the headless Skondhokata: has no eyes, so he finds you only inside his lantern's light (aggro) and ignores the
  // group's alarm (blind); once on you he hurries (huntMul) and loses you further off (lose)
  skondhokata: { speed: [1.5, 1.9], radius: 0.45, reach: 1.6, cooldown: 1.4, windup: 0.4, knock: 0.6, flankRing: 6, maxTurn: 1.4, holdBack: 0, aggro: 11, lose: 32, blind: true, huntMul: 1.75 },
};
const KINDS = {
  nishi:    { radius: 0.45, height: 2.0, accel: 10, speed: 3.1, sep: 2.0, flags: 31, filter: 1 },
  survivor: { radius: 0.4, height: 1.75, accel: 6, speed: 1.15, sep: 1.0, flags: 15, filter: 2 }, // people: pavements, not the road
  dog:      { radius: 0.3, height: 0.6, accel: 14, speed: 1.5, sep: 1.0, flags: 15, filter: 0 },
  ally:     { radius: 0.4, height: 1.75, accel: 12, speed: 4.6, sep: 1.0, flags: 15, filter: 0 }, // a bot friend (main.js moves it with setGoal)
};

export async function createAI({ THREE = null, roads = null, metro = null, recast = null, ...options } = {}) {
  const R = recast || await loadRecast();
  const C = {
    cs: 0.3, ch: 0.1, tileCells: 96, agentRadius: 0.45, agentHeight: 1.8, climb: 0.35,
    navRadius: 300, dropMargin: 80, buildBudgetMs: 4, maxAgents: 64, partition: 'layers',
    aggro: 55, lose: 95, attackRange: 1.4, attackDy: 1.5, attackCooldown: 1.1, ground: null, attackAnim: 0.6,
    safeMargin: 1.5, flankRing: 10, talkRange: 6, campRadius: 8, dogFleeRange: 14, barkRange: 9,
    useRoads: true, detailSample: 12, random: Math.random, now: () => performance.now(),
    ...options,
  };
  const rnd = C.random, now = C.now;
  const rand = (a, b) => a + (b - a) * rnd();

  // ---- recast configuration (cells)
  const cs = C.cs, ch = C.ch, TC = C.tileCells, TW = TC * cs;
  const walkableHeight = Math.ceil(C.agentHeight / ch), walkableClimb = Math.floor(C.climb / ch), walkableRadius = Math.ceil(C.agentRadius / cs);
  const border = walkableRadius + 3, borderW = border * cs, gridW = TC + border * 2;
  const minRegionArea = 8 * 8, mergeRegionArea = 20 * 20, maxEdgeLen = Math.round(12 / cs), maxSimplificationError = 1.3, nvp = 6;
  const OX = -16384, OZ = -16384, HMIN = -1, HMAX = 6;

  // tile/poly bits: 22 between them (Detour leaves 10 for the salt)
  const needTiles = Math.ceil(Math.PI * ((C.navRadius + C.dropMargin + TW * 1.5) / TW) ** 2);
  let tileBits = Math.ceil(Math.log2(Math.max(64, needTiles)));
  tileBits = Math.min(tileBits, 12);
  const polyBits = 22 - tileBits;

  const navMesh = new R.NavMesh();
  if (!navMesh.initTiled(R.NavMeshParams.create({ orig: { x: OX, y: HMIN, z: OZ }, tileWidth: TW, tileHeight: TW, maxTiles: 1 << tileBits, maxPolys: 1 << polyBits })))
    throw new Error('ai.js: navmesh initTiled failed');
  const query = new R.NavMeshQuery(navMesh, { maxNodes: 4096 });
  const crowd = new R.Crowd(navMesh, { maxAgents: C.maxAgents, maxAgentRadius: 0.6 });
  const EXT = { x: 2, y: 4, z: 2 }, EXT_WIDE = { x: 6, y: 6, z: 6 };
  crowd.navMeshQuery.defaultQueryHalfExtents = EXT;
  const fAll = new R.QueryFilter(); fAll.includeFlags = 0xffff; fAll.excludeFlags = 0;
  const fNishi = new R.QueryFilter(); fNishi.includeFlags = 0xffff; fNishi.excludeFlags = FLAG_FIRE;
  // people (filter 2): a road costs 30 times a pavement, a crossing at a junction 2, so they walk the pavements and
  // cross where the roads meet; their random destinations are never on a road (fPedPick) nor in water (C.isWater)
  const people = f => { f.includeFlags = 0xffff; f.excludeFlags = 0; f.setAreaCost(AREA_GROUND, 1); f.setAreaCost(AREA_FIRE, 1); f.setAreaCost(AREA_ROAD, 30); f.setAreaCost(AREA_XING, 2); return f; };
  const fPeople = people(new R.QueryFilter()), fPedPick = people(new R.QueryFilter()); fPedPick.excludeFlags = FLAG_ROAD;
  { const f0 = crowd.getFilter(0); f0.includeFlags = 0xffff; f0.excludeFlags = 0; const f1 = crowd.getFilter(1); f1.includeFlags = 0xffff; f1.excludeFlags = FLAG_FIRE; people(crowd.getFilter(2)); }
  const filterFor = kind => kind === 'nishi' ? fNishi : kind === 'survivor' ? fPeople : fAll;
  const filterOf = n => n === 1 ? fNishi : n === 2 ? fPeople : fAll;

  // reusable WASM buffers
  const ctx = new R.RecastBuildContext(false);
  const gVerts = new R.VerticesArray(), gTris = new R.TrianglesArray(), gAreas = new R.TriangleAreasArray();
  gTris.copy([0, 3, 1, 1, 3, 2]); gAreas.copy([RC_WALKABLE, RC_WALKABLE]); // up-facing ground quad
  const polyVerts = new R.VerticesArray();

  // ---- obstacles: buildings (dynamic, per source key) and medians / pillars (static)
  const bBuckets = new Map(); // tileKey -> Set(rec)
  const bSources = new Map(); // key -> [rec]
  const statics = new Map();  // tileKey -> [{ xyz, n } | { x, z, r }]
  const forTilesOf = (minx, minz, maxx, maxz, fn) => {
    const t0x = Math.floor((minx - borderW - OX) / TW), t1x = Math.floor((maxx + borderW - OX) / TW);
    const t0z = Math.floor((minz - borderW - OZ) / TW), t1z = Math.floor((maxz + borderW - OZ) / TW);
    for (let tz = t0z; tz <= t1z; tz++) for (let tx = t0x; tx <= t1x; tx++) fn(tileKey(tx, tz));
  };
  const toXYZ = (ring, n) => { const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = ring[i * 2]; a[i * 3 + 1] = 0; a[i * 3 + 2] = ring[i * 2 + 1]; } return a; };
  if (C.useRoads) {
    let nMed = 0, nPil = 0;
    const addStatic = (o, minx, minz, maxx, maxz) => forTilesOf(minx, minz, maxx, maxz, k => { let l = statics.get(k); if (!l) statics.set(k, l = []); l.push(o); });
    try {
      for (const b of roads?.debug?.BAR || []) {
        if (b.t === 0) { // median kerb strip, half thickness ht
          const dx = b.bx - b.ax, dz = b.bz - b.az, l = Math.hypot(dx, dz); if (l < 1e-3) continue;
          const nx = -dz / l * b.ht, nz = dx / l * b.ht;
          const xyz = new Float32Array([b.ax + nx, 0, b.az + nz, b.bx + nx, 0, b.bz + nz, b.bx - nx, 0, b.bz - nz, b.ax - nx, 0, b.az - nz]);
          const bx0 = Math.min(b.ax, b.bx) - b.ht, bz0 = Math.min(b.az, b.bz) - b.ht, bx1 = Math.max(b.ax, b.bx) + b.ht, bz1 = Math.max(b.az, b.bz) + b.ht;
          addStatic({ xyz, n: 4, minx: bx0, minz: bz0, maxx: bx1, maxz: bz1, stamp: 0 }, bx0, bz0, bx1, bz1); nMed++;
        } else if (b.t === 1) { addStatic({ x: b.x, z: b.z, r: b.r, minx: b.x - b.r, minz: b.z - b.r, maxx: b.x + b.r, maxz: b.z + b.r, stamp: 0 }, b.x - b.r, b.z - b.r, b.x + b.r, b.z + b.r); nPil++; }
      }
      for (const c of metro?.debug?.COLS || []) if (c.bot < 1) { addStatic({ x: c.x, z: c.z, r: c.r, minx: c.x - c.r, minz: c.z - c.r, maxx: c.x + c.r, maxz: c.z + c.r, stamp: 0 }, c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r); nPil++; }
    } catch (e) { console.warn('ai.js: could not read road barriers', e); }
    C._statics = { medians: nMed, pillars: nPil };
    try { // the carriageways: a quad per segment and a disc per bend (AREA_ROAD), and the junctions (AREA_XING)
      const RD = roads?.debug?.roads; let nRoad = 0;
      if (RD) for (let i = 0; i < RD.PX.length; i++) {
        if (RD.CLS[i] === 7 || (RD.FL[i] & 2)) continue; // footways stay walkable; bridges are decks
        const P = RD.PX[i], H = RD.PH[i], hw = RD.W[i] / 2 - 0.2; if (!P || hw < 1) continue;
        for (let k = 0; k + 3 < P.length; k += 2) {
          if (H && Math.max(H[k / 2] || 0, H[k / 2 + 1] || 0) > 0.3) continue; // a raised deck
          const ax = P[k], az = P[k + 1], bx = P[k + 2], bz = P[k + 3], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz); if (l < 0.2) continue;
          const nx = -dz / l * hw, nz = dx / l * hw;
          const minx = Math.min(ax, bx) - hw, minz = Math.min(az, bz) - hw, maxx = Math.max(ax, bx) + hw, maxz = Math.max(az, bz) + hw;
          addStatic({ road: AREA_ROAD, xyz: new Float32Array([ax + nx, 0, az + nz, bx + nx, 0, bz + nz, bx - nx, 0, bz - nz, ax - nx, 0, az - nz]), n: 4, minx, minz, maxx, maxz, stamp: 0 }, minx, minz, maxx, maxz);
          if (k > 0) addStatic({ road: AREA_ROAD, x: ax, z: az, r: hw, minx: ax - hw, minz: az - hw, maxx: ax + hw, maxz: az + hw, stamp: 0 }, ax - hw, az - hw, ax + hw, az + hw);
          nRoad++;
        }
      }
      for (const j of roads?.junctions || []) { const r = 6; addStatic({ road: AREA_XING, x: j.x, z: j.z, r, minx: j.x - r, minz: j.z - r, maxx: j.x + r, maxz: j.z + r, stamp: 0 }, j.x - r, j.z - r, j.x + r, j.z + r); }
      C._statics.roads = nRoad;
    } catch (e) { console.warn('ai.js: could not read the roads for people', e); }
  }

  // ---- navmesh tiles
  const tiles = new Map(); // key -> { tx, tz, key, state: 'queued'|'built'|'empty', ref, polys, ms, sig }
  const queue = new Set(), urgent = new Set();
  let navVersion = 0, winX = NaN, winZ = NaN, winT = 0;
  const bst = { built: 0, ms: 0, max: 0, last: [] };

  const markDirty = k => { if (tiles.has(k)) queue.add(k); };

  function addBuildingTile(key, buildings) {
    if (bSources.has(key)) removeBuildingTile(key);
    const recs = [];
    for (const b of buildings || []) {
      const ring = b.ring; if (!ring || ring.length < 6) continue;
      if (C.skipBuilding && C.skipBuilding(ring, b.h)) continue;
      const bb = b.minx !== undefined ? b : ringBounds(ring);
      const n = ring.length >> 1;
      const rec = { xyz: toXYZ(ring, n), n, h: b.h || 3, keys: [], minx: bb.minx, maxx: bb.maxx, minz: bb.minz, maxz: bb.maxz, stamp: 0 };
      forTilesOf(bb.minx, bb.minz, bb.maxx, bb.maxz, k => { let s = bBuckets.get(k); if (!s) bBuckets.set(k, s = new Set()); s.add(rec); rec.keys.push(k); markDirty(k); });
      recs.push(rec);
    }
    bSources.set(key, recs);
  }
  function removeBuildingTile(key) {
    const recs = bSources.get(key); if (!recs) return;
    for (const rec of recs) for (const k of rec.keys) { const s = bBuckets.get(k); if (s) { s.delete(rec); if (!s.size) bBuckets.delete(k); } markDirty(k); }
    bSources.delete(key);
  }

  // safe spots currently marked into tiles
  let spotList = [];
  const spotsFor = (x0, z0, x1, z1) => spotList.filter(s => s.x + s.r > x0 && s.x - s.r < x1 && s.z + s.r > z0 && s.z - s.r < z1);
  const spotSig = list => list.map(s => `${Math.round(s.x * 2)},${Math.round(s.z * 2)},${Math.round(s.r * 2)}`).sort().join(';');
  let lastSpotsHash = 0;
  const validSpot = s => s && isFinite(s.x) && isFinite(s.z) && s.r > 0;
  function syncSafeSpots(spots) {
    // cheap allocation-free check first (half-metre rounding); per-tile signatures only when something changed
    let h = 7;
    if (spots) for (const s of spots) if (validSpot(s)) h = Math.imul(Math.imul(Math.imul(h, 31) + Math.round(s.x * 2), 31) + Math.round(s.z * 2), 31) + Math.round(s.r * 2) | 0;
    if (h === lastSpotsHash) return;
    lastSpotsHash = h;
    spotList = (spots || []).filter(validSpot).map(s => ({ x: s.x, z: s.z, r: s.r }));
    for (const t of tiles.values()) {
      const x0 = OX + t.tx * TW - borderW, z0 = OZ + t.tz * TW - borderW;
      const s = spotSig(spotsFor(x0, z0, x0 + TW + 2 * borderW, z0 + TW + 2 * borderW));
      if (s !== t.sig) { queue.add(t.key); urgent.add(t.key); }
    }
  }

  function buildTile(t) {
    const T0 = now();
    const x0 = OX + t.tx * TW, z0 = OZ + t.tz * TW, x1 = x0 + TW, z1 = z0 + TW;
    const bx0 = x0 - borderW, bz0 = z0 - borderW, bx1 = x1 + borderW, bz1 = z1 + borderW;
    const bmin = [bx0, HMIN, bz0], bmax = [bx1, HMAX, bz1];
    let hf = null, chf = null, cset = null, pmesh = null, dmesh = null, ok = false, npolys = 0;
    const fires = spotsFor(bx0, bz0, bx1, bz1);
    try {
      hf = R.allocHeightfield();
      if (!R.createHeightfield(ctx, hf, gridW, gridW, bmin, bmax, cs, ch)) throw new Error('heightfield');
      gVerts.copy([bx0, 0, bz0, bx1, 0, bz0, bx1, 0, bz1, bx0, 0, bz1]);
      if (!R.rasterizeTriangles(ctx, gVerts, 4, gTris, gAreas, 2, hf, walkableClimb)) throw new Error('rasterize');
      chf = R.allocCompactHeightfield();
      if (!R.buildCompactHeightfield(ctx, walkableHeight, walkableClimb, hf, chf)) throw new Error('compact');
      R.freeHeightfield(hf); hf = null;
      // obstacles, before erosion so the agent radius keeps clear of them
      const bs = bBuckets.get(t.key);
      if (bs) for (const b of bs) { polyVerts.copy(b.xyz); R.markConvexPolyArea(ctx, polyVerts, b.n, HMIN, HMAX, 0, chf); }
      const st = statics.get(t.key);
      if (st) for (const o of st) {
        if (o.road) continue; // (marked after erosion, below)
        if (o.xyz) { polyVerts.copy(o.xyz); R.markConvexPolyArea(ctx, polyVerts, o.n, HMIN, HMAX, 0, chf); }
        else R.markCylinderArea(ctx, [o.x, HMIN, o.z], o.r, HMAX - HMIN, 0, chf);
      }
      if (!R.erodeWalkableArea(ctx, walkableRadius, chf)) throw new Error('erode');
      if (st) for (const pass of [AREA_ROAD, AREA_XING]) for (const o of st) { // carriageways, then the junctions over them
        if (o.road !== pass) continue;
        if (o.xyz) { polyVerts.copy(o.xyz); R.markConvexPolyArea(ctx, polyVerts, o.n, HMIN, HMAX, pass, chf); }
        else R.markCylinderArea(ctx, [o.x, HMIN, o.z], o.r, HMAX - HMIN, pass, chf);
      }
      for (const s of fires) R.markCylinderArea(ctx, [s.x, HMIN, s.z], s.r, HMAX - HMIN, AREA_FIRE, chf);
      if (C.partition === 'monotone') { if (!R.buildRegionsMonotone(ctx, chf, border, minRegionArea, mergeRegionArea)) throw new Error('regions'); }
      else if (C.partition === 'layers') { if (!R.buildLayerRegions(ctx, chf, border, minRegionArea)) throw new Error('regions'); }
      else { if (!R.buildDistanceField(ctx, chf)) throw new Error('distance'); if (!R.buildRegions(ctx, chf, border, minRegionArea, mergeRegionArea)) throw new Error('regions'); }
      cset = R.allocContourSet();
      if (!R.buildContours(ctx, chf, maxSimplificationError, maxEdgeLen, cset, R.Recast.RC_CONTOUR_TESS_WALL_EDGES)) throw new Error('contours');
      pmesh = R.allocPolyMesh();
      if (!R.buildPolyMesh(ctx, cset, nvp, pmesh)) throw new Error('polymesh');
      dmesh = R.allocPolyMeshDetail();
      // sampleDist 0 (no detail samples) crashes the 0.44 WASM build; the ground is flat, so sparse samples cost little
      if (!R.buildPolyMeshDetail(ctx, pmesh, chf, cs * C.detailSample, ch, dmesh)) throw new Error('detail');
      npolys = pmesh.npolys();
      for (let i = 0; i < npolys; i++) {
        const a = pmesh.areas(i);
        if (a === AREA_FIRE) { pmesh.setFlags(i, FLAG_WALK | FLAG_FIRE); }
        else if (a === AREA_ROAD) { pmesh.setFlags(i, FLAG_WALK | FLAG_ROAD); }
        else if (a === AREA_XING) { pmesh.setFlags(i, FLAG_WALK); }
        else { pmesh.setAreas(i, AREA_GROUND); pmesh.setFlags(i, FLAG_WALK); }
      }
      const old = navMesh.getTileRefAt(t.tx, t.tz, 0);
      if (old) navMesh.removeTile(old);
      t.ref = 0;
      if (npolys > 0) {
        const p = new R.NavMeshCreateParams();
        p.setPolyMeshCreateParams(pmesh); p.setPolyMeshDetailCreateParams(dmesh);
        p.setWalkableHeight(walkableHeight * ch); p.setWalkableRadius(walkableRadius * cs); p.setWalkableClimb(walkableClimb * ch);
        p.setCellSize(cs); p.setCellHeight(ch); p.setBuildBvTree(true); p.setTileX(t.tx); p.setTileY(t.tz);
        const res = R.createNavMeshData(p); p.destroy();
        if (!res.success) throw new Error('navmesh data');
        const add = navMesh.addTile(res.navMeshData, DT_TILE_FREE_DATA, 0);
        if (R.statusFailed(add.status)) { res.navMeshData.destroy(); throw new Error('addTile ' + R.statusToReadableString(add.status)); }
        t.ref = add.tileRef;
      }
      ok = true;
    } catch (e) {
      if (!t.warned) { t.warned = true; console.warn(`ai.js: tile ${t.tx},${t.tz} failed:`, e.message); }
    } finally {
      if (hf) R.freeHeightfield(hf); if (chf) R.freeCompactHeightfield(chf); if (cset) R.freeContourSet(cset);
      if (pmesh) R.freePolyMesh(pmesh); if (dmesh) R.freePolyMeshDetail(dmesh);
    }
    t.state = ok ? (npolys ? 'built' : 'empty') : 'failed';
    t.polys = npolys; t.sig = spotSig(fires);
    const ms = now() - T0;
    t.ms = ms; bst.built++; bst.ms += ms; if (ms > bst.max) bst.max = ms;
    bst.last.push(ms); if (bst.last.length > 64) bst.last.shift();
    navVersion++;
    return ms;
  }

  function dropTile(t) {
    if (t.ref) { const old = navMesh.getTileRefAt(t.tx, t.tz, 0); if (old) navMesh.removeTile(old); }
    tiles.delete(t.key); queue.delete(t.key); urgent.delete(t.key); navVersion++;
  }

  function updateWindow(px, pz, force) {
    if (!force && Math.hypot(px - winX, pz - winZ) < 6) return;
    winX = px; winZ = pz;
    for (const [tx, tz] of tilesInRadius(px, pz, C.navRadius, TW, OX, OZ)) {
      const k = tileKey(tx, tz);
      if (!tiles.has(k)) { tiles.set(k, { tx, tz, key: k, state: 'queued', ref: 0, polys: 0, ms: 0, sig: '' }); queue.add(k); }
    }
    const far = C.navRadius + C.dropMargin;
    for (const t of [...tiles.values()]) {
      const x0 = OX + t.tx * TW, z0 = OZ + t.tz * TW;
      const cx = Math.max(x0, Math.min(px, x0 + TW)), cz = Math.max(z0, Math.min(pz, z0 + TW));
      if (Math.hypot(cx - px, cz - pz) > far) dropTile(t);
    }
  }
  function nextTile(px, pz) {
    const pick = set => { let best = null, bd = Infinity; for (const k of set) { const t = tiles.get(k); if (!t) { set.delete(k); continue; } const d = Math.hypot(OX + (t.tx + 0.5) * TW - px, OZ + (t.tz + 0.5) * TW - pz); if (d < bd) { bd = d; best = t; } } return best; };
    let t = urgent.size ? pick(urgent) : null;
    if (!t) t = pick(queue);
    if (t) { queue.delete(t.key); urgent.delete(t.key); }
    return t;
  }
  function prebuild(x, z, r = 120) {
    const T0 = now();
    updateWindow(x, z, true);
    for (const [tx, tz] of tilesInRadius(x, z, r, TW, OX, OZ)) { const t = tiles.get(tileKey(tx, tz)); if (t && queue.has(t.key)) { queue.delete(t.key); urgent.delete(t.key); buildTile(t); } }
    return now() - T0;
  }
  const tileReadyAt = (x, z) => { const t = tiles.get(tileKey(Math.floor((x - OX) / TW), Math.floor((z - OZ) / TW))); return !!t && (t.state === 'built' || t.state === 'empty') && !queue.has(t.key); };

  // ---- queries
  const snap = (x, z, filter = fAll, ext = EXT, y = 0) => {
    const r = query.findNearestPoly({ x, y, z }, { filter, halfExtents: ext });
    return r.success && r.nearestRef ? r : null;
  };
  const xzOf = p => Array.isArray(p) ? { x: p[0], z: p[1], y: p[2] ?? 0 } : { x: p.x, z: p.z, y: 0 };
  function findPath(from, to, kind) {
    const a = xzOf(from), b = xzOf(to), f = filterFor(kind);
    const r = query.computePath({ x: a.x, y: 0, z: a.z }, { x: b.x, y: 0, z: b.z }, { filter: f, halfExtents: EXT_WIDE, maxPathPolys: 1024, maxStraightPathPoints: 512 });
    if (!r.success || !r.path.length) return null;
    return r.path.map(p => [p.x, p.z]);
  }
  function randomPointNear(x, z, r, opts = {}) {
    const ped = opts.kind === 'survivor', f = ped ? fPedPick : filterFor(opts.kind), min = opts.min || 0, tries = opts.tries || 16;
    const start = snap(x, z, f, EXT_WIDE) || (ped ? snap(x, z, fPeople, EXT_WIDE) : null); if (!start) return null;
    for (let i = 0; i < tries; i++) {
      const res = query.findRandomPointAroundCircle({ x, y: 0, z }, r, { startRef: start.nearestRef, filter: f });
      if (!res.success || !res.randomPolyRef) continue;
      const p = res.randomPoint, d = Math.hypot(p.x - x, p.z - z);
      if (d > r * 1.1 || d < min) continue;
      if (opts.kind === 'nishi' && insideSafe(p.x, p.z, spotList, 0.5) >= 0) continue;
      if (ped && C.isWater && C.isWater(p.x, p.z)) continue; // people stay on dry ground
      if (opts.hidden) {
        const hit = query.raycast(start.nearestRef, start.nearestPoint, { x: p.x, y: 0, z: p.z }, { filter: fAll });
        if (!(hit.success && hit.t < 1)) continue;
      }
      return { x: p.x, z: p.z };
    }
    return null;
  }

  // ---- agents
  const agents = new Map();
  let nextId = 1;
  const groups = new Map();
  let groupSeq = 1;
  const attackCbs = [], barkCbs = [], startCbs = [], missCbs = [], wailCbs = [];
  let wailAnyT = 0; // global: at most one wail every few seconds, however many Petni
  const flankMap = new Map();
  let flankT = 0, time = 0;
  const pushTmp = { x: 0, z: 0, moved: false };
  const groundY = (x, z, y) => {
    let g = y; // navmesh y (ground), plus speed breakers / raised pavements / the first stair step
    if (roads?.heightAt) { const h = roads.heightAt(x, z, y); if (h > g && h < y + 1) g = h; }
    if (metro?.heightAt) { const h = metro.heightAt(x, z, y); if (h > g && h < y + 1) g = h; }
    if (C.ground && y < 1) { const h = C.ground(x, z); if (h > g) g = h; } // monuments.js: steps and terraces above the flat navmesh
    return g;
  };

  function addAgent(kind, pos, opts = {}) {
    const K = KINDS[kind]; if (!K) throw new Error('ai.js: unknown agent kind ' + kind);
    const id = nextId++;
    const a = {
      id, kind, K, ca: null, idx: -1, filter: K.filter, speed: 0,
      curSpeed: -1, x: pos.x, y: pos.y || 0, z: pos.z, vx: 0, vz: 0, yaw: rand(-Math.PI, Math.PI),
      state: 'wait', anim: kind === 'nishi' ? 'Float' : 'Idle', fade: 1, think: rnd() * 0.2,
      goal: { x: pos.x, z: pos.z, has: false, t: -99 }, manual: null, cd: 0, attackT: 0, timer: 0, barkT: 0, barkCd: 0,
      group: null, camp: opts.camp || null, home: opts.home || { x: pos.x, z: pos.z }, pub: null, alive: true,
    };
    if (kind === 'survivor' && !a.camp) a.camp = { x: pos.x, z: pos.z };
    if (kind === 'nishi') { const g = opts.group !== undefined ? groups.get(opts.group) : null; if (g) { g.n++; a.group = g; } else a.group = assignGroup(groups, pos.x, pos.z, { nextId: groupSeq++ }); }
    if (kind === 'nishi') {
      const T = a.T = NISHI_TYPES[opts.variant] || NISHI_TYPES.nishi;
      a.variant = NISHI_TYPES[opts.variant] ? opts.variant : 'nishi';
      a.speed = opts.speed ?? rand(T.speed[0], T.speed[1]); a.radius = T.radius; a.flankRing = T.flankRing; a.maxTurn = T.maxTurn;
      a.windT = 0; a.wailT = 0; a.enrageT = 0; a.wailCd = T.wail ? time + rand(T.wail.first[0], T.wail.first[1]) : Infinity;
    } else a.speed = opts.speed ?? K.speed;
    a.pub = { id, kind, variant: a.variant || null, x: a.x, y: a.y, z: a.z, vx: 0, vz: 0, yaw: a.yaw, state: a.state, anim: a.anim, fade: 1, tx: a.x, tz: a.z, windup: false, enraged: false };
    agents.set(id, a);
    tryActivate(a);
    return id;
  }
  function tryActivate(a) {
    if (a.ca || !a.alive) return !!a.ca;
    if (!tileReadyAt(a.x, a.z)) return false;
    // up to 6 m away: a spot given inside a footprint (or a kerb) pops out to the nearest walkable ground
    const s = snap(a.x, a.z, a.filter === 1 ? fNishi : fAll, EXT_WIDE) || snap(a.x, a.z, fAll, EXT_WIDE);
    if (!s) return false;
    const p = s.nearestPoint;
    if (crowd.getActiveAgentCount() >= C.maxAgents) return false;
    const K = a.K;
    const rad = a.radius || K.radius;
    const ca = crowd.addAgent(p, { radius: rad, height: K.height, maxAcceleration: K.accel, maxSpeed: a.speed, collisionQueryRange: rad * 8, pathOptimizationRange: rad * 30, separationWeight: K.sep, updateFlags: K.flags, obstacleAvoidanceType: 1, queryFilterType: a.filter });
    if (!ca || ca.agentIndex < 0 || ca.state() === 0) { if (ca && ca.agentIndex >= 0) crowd.removeAgent(ca.agentIndex); else delete crowd.agents[-1]; return false; }
    a.ca = ca; a.idx = ca.agentIndex; a.curSpeed = a.speed; a.x = p.x; a.z = p.z; a.goal.has = false;
    if (a.state === 'wait') a.state = a.kind === 'nishi' ? 'prowl' : a.kind === 'dog' ? 'roam' : 'idle';
    return true;
  }
  function deactivate(a) { if (a.ca) { crowd.removeAgent(a.idx); a.ca = null; a.idx = -1; } a.vx = a.vz = 0; }
  function removeAgent(id) {
    const a = agents.get(id); if (!a) return;
    deactivate(a); a.alive = false;
    if (a.group) { a.group.n--; if (a.group.n <= 0) groups.delete(a.group.id); }
    agents.delete(id);
  }
  function setParams(a, speed, filter) {
    if (!a.ca) return;
    if (Math.abs(speed - a.curSpeed) < 0.01 && filter === a.filter) return;
    a.curSpeed = speed; a.filter = filter;
    a.ca.updateParameters({ maxSpeed: speed, queryFilterType: filter });
  }
  // move target, snapped to the navmesh with the agent's filter; throttled by needsRepath unless forced
  function moveTo(a, x, z, force = false) {
    a.pub.tx = x; a.pub.tz = z;
    if (!a.ca) return false;
    if (!force && !needsRepath(a.goal, x, z, a.x, a.z, time - a.goal.t)) return true;
    const s = snap(x, z, filterOf(a.filter), EXT_WIDE) || snap(x, z, fAll, EXT_WIDE);
    if (!s) return false;
    const p = s.nearestPoint;
    crowd.raw.requestMoveTarget(a.idx, s.nearestRef, [p.x, p.y, p.z]);
    a.goal.x = x; a.goal.z = z; a.goal.has = true; a.goal.t = time;
    return true;
  }
  function stop(a) { if (a.ca && a.goal.has) { crowd.raw.resetMoveTarget(a.idx); a.goal.has = false; } }
  function setGoal(id, x, z) {
    const a = agents.get(id); if (!a) return false;
    if (x === null || x === undefined) { if (a.manual && a.ca) stop(a); a.manual = null; return true; } // (cancelled: it stops where it is)
    a.manual = { x, z }; a.goal.has = false;
    return true;
  }
  // run from (x, z) for secs (dogs; e.g. a vehicle coming at them)
  function scare(id, x, z, secs = 3) {
    const a = agents.get(id); if (!a || a.kind !== 'dog') return;
    if (!(a.scareT > time)) a.goal.has = false; // a fresh direction when newly scared
    a.scareX = x; a.scareZ = z; a.scareT = time + secs; a.think = 0;
  }
  // a passer-by in a hurry: walks (or runs) at `speed` m/s from now on, toward (x, z)
  function hurry(id, speed, x, z) { const a = agents.get(id); if (!a || a.kind !== 'survivor') return; a.speed = speed; if (a.ca) setParams(a, speed, a.filter); if (x !== undefined) setGoal(id, x, z); }
  function kill(id) { const a = agents.get(id); if (!a || a.state === 'dead' || a.state === 'gone') return; deactivate(a); a.direct = false; a.state = 'dead'; }
  function nudge(id, dx, dz) {
    const a = agents.get(id); if (!a) return;
    if (a.T) { dx *= a.T.knock; dz *= a.T.knock; } // a Daanob barely budges
    if (!a.ca) { pt.x = a.x + dx; pt.z = a.z + dz; pushOut(pt, a.K.radius, playerBld); a.x = pt.x; a.z = pt.z; return; }
    const s = snap(a.x, a.z, fAll); if (!s) return;
    const hit = query.raycast(s.nearestRef, s.nearestPoint, { x: a.x + dx, y: 0, z: a.z + dz }, { filter: fAll });
    const t = hit.success ? Math.min(1, hit.t) * 0.9 : 0;
    if (t <= 0.01) return;
    const p = { x: a.x + dx * t, y: s.nearestPoint.y, z: a.z + dz * t };
    a.ca.teleport(p); a.x = p.x; a.z = p.z; a.goal.has = false;
  }

  // ---- obstacle geometry for the final approach (the same rings the navmesh carves: buildings, parked cars, medians,
  // pillars), straight from the per-tile buckets
  let stampN = 0;
  function recsNear(minx, minz, maxx, maxz, fn) {
    stampN++;
    const t0x = Math.floor((minx - OX) / TW), t1x = Math.floor((maxx - OX) / TW), t0z = Math.floor((minz - OZ) / TW), t1z = Math.floor((maxz - OZ) / TW);
    for (let tz = t0z; tz <= t1z; tz++) for (let tx = t0x; tx <= t1x; tx++) {
      const k = tileKey(tx, tz);
      for (const list of [bBuckets.get(k), statics.get(k)]) if (list) for (const o of list) {
        if (o.stamp === stampN) continue; o.stamp = stampN;
        if (o.maxx < minx || o.minx > maxx || o.maxz < minz || o.minz > maxz) continue;
        if (fn(o) === true) return true;
      }
    }
    return false;
  }
  const pipXYZ = (x, z, v, n) => { let c = false; for (let i = 0, j = n - 1; i < n; j = i++) { const xi = v[i * 3], zi = v[i * 3 + 2], xj = v[j * 3], zj = v[j * 3 + 2]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
  // the building (or carved car) footprint containing (x, z), or null
  function buildingAt(x, z) { let found = null; recsNear(x, z, x, z, o => { if (o.keys && pipXYZ(x, z, o.xyz, o.n)) { found = o; return true; } }); return found; }
  // push p { x, z } out of footprints, medians and pillars (radius r), except `skip`
  function pushOut(p, r, skip) {
    for (let pass = 0; pass < 2; pass++) recsNear(p.x - r, p.z - r, p.x + r, p.z + r, o => {
      if (o === skip) return;
      if (!o.xyz) { const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), m = o.r + r; if (d < m) { if (d < 1e-6) p.x += m; else { p.x = o.x + dx / d * m; p.z = o.z + dz / d * m; } } return; }
      const v = o.xyz, n = o.n; let bd = Infinity, qx = 0, qz = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const ax = v[j * 3], az = v[j * 3 + 2], ex = v[i * 3] - ax, ez = v[i * 3 + 2] - az, l2 = ex * ex + ez * ez || 1;
        let t = ((p.x - ax) * ex + (p.z - az) * ez) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const cx = ax + ex * t, cz = az + ez * t, d2 = (cx - p.x) ** 2 + (cz - p.z) ** 2; if (d2 < bd) { bd = d2; qx = cx; qz = cz; }
      }
      const d = Math.sqrt(bd) || 1e-6;
      if (pipXYZ(p.x, p.z, v, n)) { p.x = qx + (qx - p.x) / d * r; p.z = qz + (qz - p.z) / d * r; }
      else if (d < r) { p.x = qx + (p.x - qx) / d * r; p.z = qz + (p.z - qz) / d * r; }
    });
  }
  const cross = (ax, az, bx, bz, cx, cz) => (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  // no footprint edge (other than skip's) between a and b
  function segClear(ax, az, bx, bz, skip) {
    return !recsNear(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), o => {
      if (o === skip || !o.xyz) return;
      const v = o.xyz, n = o.n;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const cx = v[j * 3], cz = v[j * 3 + 2], dx = v[i * 3], dz = v[i * 3 + 2];
        if (cross(ax, az, bx, bz, cx, cz) * cross(ax, az, bx, bz, dx, dz) < 0 && cross(cx, cz, dx, dz, ax, az) * cross(cx, cz, dx, dz, bx, bz) < 0) return true;
      }
    });
  }

  // ---- final approach: within DIRECT_IN m of the player, with a clear line (or after stalling), a hunting Nishi leaves
  // the crowd and steers straight at the player, colliding with footprints, medians and pillars but not with the
  // building the player stands in: the navmesh ends 0.6 m outside every wall, so a player whose own spot is off the
  // navmesh (inside a footprint, a carved car, a kerb) would otherwise be out of reach forever.
  const DIRECT_IN = 10, DIRECT_OUT = 15, pt = { x: 0, z: 0 };
  let playerBld = null;
  function enterDirect(a) { deactivate(a); a.direct = true; a.dStuck = 0; a.dTry = 0; }
  function exitDirect(a) { a.direct = false; if (tryActivate(a)) return true; a.direct = true; return false; }
  function directStep(a, P, dt, spots, playerSafe) {
    const dx = P.x - a.x, dz = P.z - a.z, d = Math.hypot(dx, dz);
    const keep = a.state === 'hunt' && playerSafe < 0 && d < DIRECT_OUT && Math.abs((P.y || 0) - a.y) < C.attackDy + 1 && !a.manual;
    if (!keep && time >= a.dTry) { a.dTry = time + 0.3; if (exitDirect(a)) return; } // back to the crowd when it can take it
    const busy = a.windT > 0 || a.wailT > 0; // planted for the wind-up or the wail
    const ox = a.x, oz = a.z, step = busy ? 0 : Math.min(a.speed * (keep ? 1.25 : 1) * (a.enrageT > time ? 1.3 : 1) * dt, Math.max(0, d - (keep ? 0.75 : 3))); // a lunge on the last stretch
    pt.x = a.x + dx / (d || 1) * step; pt.z = a.z + dz / (d || 1) * step;
    for (const o of agents.values()) if (o !== a && o.direct) { // keep a little apart from the others on the last stretch
      const ex = pt.x - o.x, ez = pt.z - o.z, e = Math.hypot(ex, ez);
      if (e < 0.9 && e > 1e-6) { pt.x += ex / e * (0.9 - e) * 0.5; pt.z += ez / e * (0.9 - e) * 0.5; }
    }
    pushOut(pt, a.K.radius, playerBld);
    if (spots.length) { pushOutOfSafe(pt.x, pt.z, spots, 0, pushTmp); pt.x = pushTmp.x; pt.z = pushTmp.z; }
    a.vx = (pt.x - ox) / dt; a.vz = (pt.z - oz) / dt; a.x = pt.x; a.z = pt.z; a.y = groundY(a.x, a.z, 0);
    // walled off after all: back to the crowd for a few seconds
    if (keep && d > C.attackRange && Math.hypot(a.vx, a.vz) < 0.3) { a.dStuck += dt; if (a.dStuck > 1.5 && exitDirect(a)) a.noDirect = time + 4; }
    else a.dStuck = 0;
  }

  // ---- behaviours
  function thinkNishi(a, P, spots, night, playerSafe) {
    const d = Math.hypot(P.x - a.x, P.z - a.z);
    if (!night) { a.state = 'retreat'; }
    if (a.state === 'retreat') {
      const dx = a.x - P.x, dz = a.z - P.z, l = Math.hypot(dx, dz) || 1;
      setParams(a, a.speed * 1.2, 1);
      moveTo(a, a.x + dx / l * 30, a.z + dz / l * 30);
      return;
    }
    if (a.manual) { a.state = 'goto'; return; }
    // inside a fire or camp circle: get out (the filter that allows FIRE polys, or the crowd could not plan)
    const si = insideSafe(a.x, a.z, spots, -0.3);
    if (si >= 0 || (a.state === 'flee' && insideSafe(a.x, a.z, spots, 0.6) >= 0)) {
      a.state = 'flee';
      pushOutOfSafe(a.x, a.z, spots, 3, pushTmp);
      setParams(a, a.speed * 1.3, 0);
      moveTo(a, pushTmp.x, pushTmp.z, true);
      return;
    }
    if (a.windT > 0 || a.wailT > 0) { stop(a); return; } // planted: winding up a blow, or wailing
    const T = a.T, rage = a.enrageT > time ? 1.3 : 1;
    if (a.filter !== 1) setParams(a, a.speed * rage, 1);
    const g = a.group;
    const hunting = a.state === 'hunt' || a.state === 'lurk';
    const aggro = T.aggro ?? C.aggro, lose = T.lose ?? C.lose; // (per kind: the Skondhokata only sees by his lantern)
    if (d < aggro || (!T.blind && g && g.alert && d < lose) || (hunting && d < lose) || rage > 1) {
      if (g && !T.blind) g.alert = true;
      if (playerSafe >= 0) {
        a.state = 'lurk';
        const lp = lurkPoint(spots[playerSafe], a.x, a.z, C.safeMargin);
        pushOutOfSafe(lp.x, lp.z, spots, C.safeMargin, pushTmp);
        setParams(a, a.speed * 0.6, 1);
        moveTo(a, pushTmp.x, pushTmp.z);
        return;
      }
      a.state = 'hunt';
      setParams(a, a.speed * rage * (T.huntMul || 1), 1);
      // Petni: wail now and then (rouses and enrages the Nishi around her), and hang back while others do the work
      if (T.wail && time >= a.wailCd && time >= wailAnyT && d < 40) {
        a.wailCd = time + rand(T.wail.every[0], T.wail.every[1]); wailAnyT = time + 4;
        a.wailT = T.wail.dur; stop(a);
        for (const o of agents.values()) {
          if (o === a || o.kind !== 'nishi' || o.state === 'dead' || o.state === 'gone' || o.state === 'retreat') continue;
          if (Math.hypot(o.x - a.x, o.z - a.z) > T.wail.range) continue;
          o.enrageT = time + T.wail.enrage; if (o.group) o.group.alert = true; o.think = 0;
        }
        for (const cb of wailCbs) cb(a.id);
        return;
      }
      if (T.holdBack && d > 4) {
        let allies = 0;
        for (const o of agents.values()) if (o !== a && o.kind === 'nishi' && o.variant !== 'petni' && o.state === 'hunt' && Math.hypot(o.x - P.x, o.z - P.z) < 45) allies++;
        if (allies) {
          const r = T.holdBack;
          pushOutOfSafe(P.x + (a.x - P.x) / (d || 1) * r, P.z + (a.z - P.z) / (d || 1) * r, spots, C.safeMargin, pushTmp);
          moveTo(a, pushTmp.x, pushTmp.z);
          return;
        }
      }
      // last stretch: straight at the player (see directStep)
      if (d < DIRECT_IN && !(a.noDirect > time) && Math.abs((P.y || 0) - a.y) < C.attackDy && (a.stallT > 1.2 || segClear(a.x, a.z, P.x, P.z, playerBld))) {
        let fire = false; for (const s of spots) if (segmentHitsCircle(a.x, a.z, P.x, P.z, s.x, s.z, s.r)) { fire = true; break; }
        if (!fire) { enterDirect(a); return; }
      }
      if (d < 1.0) { stop(a); return; }
      const fg = flankMap.get(a.id);
      let gx = P.x, gz = P.z;
      if (fg && !fg.direct) { gx = fg.x; gz = fg.z; }
      // close to the flank point: go straight for the player
      if (Math.hypot(gx - a.x, gz - a.z) < 3) { gx = P.x; gz = P.z; }
      pushOutOfSafe(gx, gz, spots, C.safeMargin, pushTmp);
      moveTo(a, pushTmp.x, pushTmp.z);
      return;
    }
    // prowl: the group drifts toward the player; members mill around its anchor
    if (g && g.alert && d > C.lose) g.alert = false;
    a.state = 'prowl';
    setParams(a, a.speed * 0.55, 1);
    if (g && g.t <= time) {
      g.t = time + rand(3, 5);
      const dx = P.x - g.x, dz = P.z - g.z, l = Math.hypot(dx, dz) || 1, step = Math.min(14, l * 0.3);
      const p = randomPointNear(g.x + dx / l * step, g.z + dz / l * step, 8, { kind: 'nishi' });
      if (p) { g.x = p.x; g.z = p.z; }
    }
    if (!a.goal.has || Math.hypot(a.goal.x - a.x, a.goal.z - a.z) < 1.5 || time - a.goal.t > 6) {
      const cx = g ? g.x : a.x, cz = g ? g.z : a.z;
      const p = randomPointNear(cx, cz, 6, { kind: 'nishi' });
      if (p) moveTo(a, p.x, p.z, true);
    }
  }

  function thinkSurvivor(a, P, night) {
    const dP = Math.hypot(P.x - a.x, P.z - a.z), camp = a.camp;
    if (a.manual) { a.state = 'goto'; return; }
    if (dP < C.talkRange && Math.abs((P.y || 0) - a.y) < 2) { a.state = 'talk'; stop(a); return; }
    if (a.state === 'talk') { a.state = 'idle'; a.timer = time + rand(1, 3); }
    if (night) {
      // back to the fire, then stand on the home side of it
      const hx = a.home.x - camp.x, hz = a.home.z - camp.z, hl = Math.hypot(hx, hz) || 1;
      const sx = camp.x + hx / hl * 1.6, sz = camp.z + hz / hl * 1.6;
      if (Math.hypot(sx - a.x, sz - a.z) > 0.9) { a.state = 'return'; setParams(a, a.speed * 1.4, 2); moveTo(a, sx, sz); }
      else { a.state = 'idle'; stop(a); }
      return;
    }
    setParams(a, a.speed, 2);
    if (a.state === 'wander') {
      if (Math.hypot(a.goal.x - a.x, a.goal.z - a.z) < 0.8 || time - a.goal.t > 25) { a.state = 'idle'; a.timer = time + rand(3, 9); stop(a); }
      return;
    }
    if (a.state !== 'idle') { a.state = 'idle'; a.timer = time + rand(1, 4); }
    if (time >= a.timer) {
      const p = randomPointNear(camp.x, camp.z, C.campRadius, { min: 1.5, kind: 'survivor' });
      if (p && moveTo(a, p.x, p.z, true)) a.state = 'wander'; else a.timer = time + 2;
    }
  }

  function thinkDog(a, P, night) {
    if (a.manual) { a.state = 'goto'; return; }
    // flee from the nearest Nishi in range
    let nx = 0, nz = 0, nd = C.dogFleeRange;
    if (a.scareT > time) { nx = a.scareX; nz = a.scareZ; nd = 0; } // scare(): a car, a shout
    else for (const o of agents.values()) {
      if (o.kind !== 'nishi' || o.state === 'dead' || o.state === 'gone' || o.state === 'retreat') continue;
      const dd = Math.hypot(o.x - a.x, o.z - a.z); if (dd < nd) { nd = dd; nx = o.x; nz = o.z; }
    }
    if (nd < C.dogFleeRange) {
      a.state = 'flee'; setParams(a, 6.5, 0);
      const dx = a.x - nx, dz = a.z - nz, l = Math.hypot(dx, dz) || 1;
      if (!a.goal.has || time - a.goal.t > 1.5 || Math.hypot(a.goal.x - a.x, a.goal.z - a.z) < 3) {
        const p = randomPointNear(a.x + dx / l * 18, a.z + dz / l * 18, 8);
        moveTo(a, p ? p.x : a.x + dx / l * 18, p ? p.z : a.z + dz / l * 18, true);
      }
      return;
    }
    const dP = Math.hypot(P.x - a.x, P.z - a.z);
    if (a.state === 'bark') {
      if (time < a.barkT) { stop(a); return; }
      a.state = 'idle'; a.timer = time + rand(2, 4); a.barkCd = time + rand(8, 15);
    }
    if (dP < C.barkRange && time >= a.barkCd && Math.abs((P.y || 0) - a.y) < 2) {
      a.state = 'bark'; a.barkT = time + rand(2, 3.5); stop(a);
      for (const cb of barkCbs) cb(a.id);
      return;
    }
    if (dP < 2.5) { // too close: back off a few metres
      const dx = a.x - P.x, dz = a.z - P.z, l = Math.hypot(dx, dz) || 1;
      a.state = 'roam'; setParams(a, 3, 0); moveTo(a, a.x + dx / l * 5, a.z + dz / l * 5, true); return;
    }
    setParams(a, a.speed, 0);
    if (a.state === 'roam') {
      if (Math.hypot(a.goal.x - a.x, a.goal.z - a.z) < 1 || time - a.goal.t > 30) { a.state = 'idle'; a.timer = time + rand(2, night ? 10 : 6); stop(a); }
      return;
    }
    if (a.state !== 'idle') { a.state = 'idle'; a.timer = time + rand(1, 3); }
    if (time >= a.timer) {
      const p = randomPointNear(a.x, a.z, 35, { min: 12 });
      if (p && moveTo(a, p.x, p.z, true)) a.state = 'roam'; else a.timer = time + 2;
    }
  }

  // ---- update
  const ast = { ms: 0, max: 0, avg: 0, frames: 0, crowdMs: 0 };
  let lastBuildMs = 0, wakeT = 0;
  function update(dt, st = {}) {
    const T0 = now();
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    time += dt;
    const P = st.player || { x: 0, y: 0, z: 0 }, night = !!st.night;
    const spots = st.safeSpots || [];
    // navmesh upkeep
    syncSafeSpots(spots);
    if (time >= winT) { winT = time + 0.25; updateWindow(P.x, P.z, false); }
    let built = 0;
    while (queue.size) {
      const el = now() - T0, avg = bst.built ? bst.ms / bst.built : 2;
      if (built > 0 && el + avg > C.buildBudgetMs) break;
      const t = nextTile(P.x, P.z); if (!t) break;
      buildTile(t); built++;
    }
    const T1 = now(); lastBuildMs = T1 - T0;

    // dormant agents: try to join the crowd
    if (time >= wakeT) { wakeT = time + 0.3; for (const a of agents.values()) if (!a.ca && !a.direct && a.alive && a.state !== 'dead' && a.state !== 'gone' && a.state !== 'retreat') tryActivate(a); }
    playerBld = buildingAt(P.x, P.z); // the footprint the player stands in, if any (final approach goes through its wall)

    const playerSafe = insideSafe(P.x, P.z, spots, 0.5);
    // flanking slots for every hunting Nishi, a few times a second
    if (time >= flankT) {
      flankT = time + 0.3;
      const hunters = [];
      for (const a of agents.values()) if (a.kind === 'nishi' && a.state === 'hunt') hunters.push(a);
      flankGoals(P.x, P.z, hunters, { ring: C.flankRing, out: flankMap });
    }

    for (const a of agents.values()) {
      if (a.kind === 'nishi') {
        if (a.state === 'dead') { if ((a.lieT = (a.lieT ?? T_LIE[a.variant] ?? 0) - dt) > 0) continue; a.fade -= dt * 1.4; if (a.fade <= 0) { a.fade = 0; a.state = 'gone'; } continue; } // 0.7 s: the Death clip plays
        if (a.state === 'gone') continue;
        if (a.state === 'retreat' || (!night && a.state !== 'wait')) { a.fade -= dt * 0.35; if (a.fade <= 0) { a.fade = 0; a.state = 'gone'; deactivate(a); continue; } }
        if (!night && !a.ca) { a.state = 'retreat'; }
        a.cd -= dt; a.attackT -= dt;
        if (a.wailT > 0) a.wailT -= dt;
        if (a.direct) { directStep(a, P, dt, spots, playerSafe); continue; }
      }
      if (a.manual && a.ca) {
        a.state = 'goto';
        if (Math.hypot(a.manual.x - a.x, a.manual.z - a.z) < 0.8) { a.manual = null; stop(a); }
        else moveTo(a, a.manual.x, a.manual.z);
      }
      a.think -= dt;
      if (a.think <= 0 && a.ca) {
        a.think = 0.2 + rnd() * 0.05;
        if (a.kind === 'nishi') thinkNishi(a, P, spots, night, playerSafe);
        else if (a.kind === 'survivor') thinkSurvivor(a, P, night);
        else if (a.kind === 'dog') thinkDog(a, P, night);
      }
    }

    const Tc = now();
    if (crowd.getActiveAgentCount() > 0) crowd.update(dt);
    ast.crowdMs = now() - Tc;

    // read back, attacks, animation names
    const reach = P.reach || C.attackRange;
    for (const a of agents.values()) {
      if (a.ca) {
        if (a.ca.state() === 0) { deactivate(a); if (a.state !== 'retreat') a.state = 'wait'; }
        else {
          const r = a.ca.raw;
          a.x = r.get_npos(0); a.z = r.get_npos(2); const ny = r.get_npos(1);
          a.vx = r.get_vel(0); a.vz = r.get_vel(2);
          a.y = groundY(a.x, a.z, ny);
        }
      }
      const sp = Math.hypot(a.vx, a.vz);
      if (a.kind === 'nishi') {
        const dx = P.x - a.x, dz = P.z - a.z, d = Math.hypot(dx, dz);
        if (a.ca && a.state === 'hunt' && d < 12 && d > reach && sp < 0.3) a.stallT = (a.stallT || 0) + dt; else a.stallT = 0;
        const T = a.T, rv = (a.variant === 'nishi' ? C.attackRange : T.reach) + reach - C.attackRange, dyOK = Math.abs((P.y || 0) - a.y) < C.attackDy;
        if (a.windT > 0) { // the blow lands at the end of the wind-up, if the player is still there
          a.windT -= dt;
          if (a.windT <= 0) {
            a.windT = 0; a.attackT = 0.5;
            if (a.state === 'hunt' && d < rv * 1.15 && dyOK) for (const cb of attackCbs) cb(a.id);
            else for (const cb of missCbs) cb(a.id);
          }
        } else if (a.state === 'hunt' && a.wailT <= 0 && d < rv && dyOK && a.cd <= 0) {
          a.cd = (a.variant === 'nishi' ? C.attackCooldown : T.cooldown) + T.windup;
          for (const cb of startCbs) cb(a.id);
          if (T.windup > 0) { a.windT = T.windup; stop(a); }
          else { a.attackT = C.attackAnim; for (const cb of attackCbs) cb(a.id); }
        }
        if (a.state === 'hunt' || a.state === 'lurk') { if (d > 0.01) a.yaw = Math.atan2(dx, dz); }
        else if (sp > 0.2) a.yaw = Math.atan2(a.vx, a.vz);
        a.anim = a.windT > 0 || a.attackT > 0 ? 'Attack' : a.wailT > 0 ? 'Wail' : a.state === 'dead' ? 'Death' : 'Float';
      } else if (a.kind === 'ally') {
        if (sp > 0.25) { a.yaw = Math.atan2(a.vx, a.vz); a.anim = sp > 2.4 ? 'Run' : 'Walk'; } else a.anim = 'Idle';
      } else if (a.kind === 'survivor') {
        if (a.state === 'talk') { a.yaw = Math.atan2(P.x - a.x, P.z - a.z); a.anim = 'Talk'; }
        else if (sp > 0.25) { a.yaw = Math.atan2(a.vx, a.vz); a.anim = sp > 2.2 ? 'Run' : 'Walk'; }
        else { if (night || a.state === 'idle') a.yaw = Math.atan2(a.camp.x - a.x, a.camp.z - a.z); a.anim = 'Idle'; }
      } else {
        if (a.state === 'bark') a.yaw = Math.atan2(P.x - a.x, P.z - a.z);
        else if (sp > 0.2) a.yaw = Math.atan2(a.vx, a.vz);
        a.anim = sp > 3 ? 'Run' : sp > 0.25 ? 'Walk' : 'Idle';
      }
      const o = a.pub;
      o.x = a.x; o.y = a.y; o.z = a.z; o.vx = a.vx; o.vz = a.vz; o.yaw = a.yaw; o.state = a.state; o.anim = a.anim; o.fade = a.fade;
      if (a.T) { o.windup = a.windT > 0; o.enraged = a.enrageT > time; }
    }
    const ms = now() - T1;
    ast.ms = ms; ast.frames++; ast.avg += (ms - ast.avg) * (ast.frames < 20 ? 1 / ast.frames : 0.05); if (ms > ast.max) ast.max = ms;
  }

  // ---- debug
  let dbgMesh = null, dbgVersion = -1;
  function debugNavMesh() { const [positions, indices] = R.getNavMeshPositionsAndIndices(navMesh); return { positions, indices }; }
  function debugMesh() {
    if (!THREE) return null;
    if (!dbgMesh) {
      dbgMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x20c0ff, transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      dbgMesh.renderOrder = 5; dbgMesh.frustumCulled = false;
    }
    if (dbgVersion !== navVersion) {
      dbgVersion = navVersion;
      const { positions, indices } = debugNavMesh();
      const pos = new Float32Array(positions); for (let i = 1; i < pos.length; i += 3) pos[i] += 0.25;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(indices);
      dbgMesh.geometry.dispose(); dbgMesh.geometry = g;
    }
    return dbgMesh;
  }
  const debugTiles = () => [...tiles.values()].map(t => ({ tx: t.tx, tz: t.tz, x0: OX + t.tx * TW, z0: OZ + t.tz * TW, x1: OX + (t.tx + 1) * TW, z1: OZ + (t.tz + 1) * TW, state: queue.has(t.key) ? 'queued' : t.state, polys: t.polys, ms: t.ms }));

  function stats() {
    let active = 0, dormant = 0; const byKind = { nishi: 0, survivor: 0, dog: 0 };
    for (const a of agents.values()) { if (a.ca) active++; else dormant++; byKind[a.kind]++; }
    let built = 0, polys = 0; for (const t of tiles.values()) if (t.state === 'built') { built++; polys += t.polys; }
    const last = bst.last.length ? bst.last.reduce((s, v) => s + v, 0) / bst.last.length : 0;
    return {
      recast: RECAST_VERSION, tileSize: TW, cellSize: cs, navRadius: C.navRadius,
      tiles: tiles.size, tilesBuilt: built, queued: queue.size, polys, tilesBuiltTotal: bst.built,
      buildMsAvg: bst.built ? bst.ms / bst.built : 0, buildMsRecent: last, buildMsMax: bst.max, buildMsFrame: lastBuildMs,
      aiMs: ast.ms, aiMsAvg: ast.avg, aiMsMax: ast.max, crowdMs: ast.crowdMs,
      agents: agents.size, active, dormant, ...byKind, groups: groups.size,
      buildingSources: bSources.size, safeSpots: spotList.length, statics: C._statics || null, navVersion,
    };
  }
  const resetStats = () => { bst.built = 0; bst.ms = 0; bst.max = 0; bst.last.length = 0; ast.max = 0; ast.frames = 0; ast.avg = 0; };

  return {
    addBuildingTile, removeBuildingTile, update, addAgent, removeAgent,
    agent: id => agents.get(id)?.pub || null,
    agents: () => [...agents.values()].map(a => a.pub),
    setGoal, findPath, randomPointNear, kill, nudge, scare, hurry, prebuild,
    onAttack: cb => { attackCbs.push(cb); }, onBark: cb => { barkCbs.push(cb); },
    onAttackStart: cb => { startCbs.push(cb); }, onAttackMiss: cb => { missCbs.push(cb); }, onWail: cb => { wailCbs.push(cb); },
    stats, resetStats, debugTiles, debugNavMesh, debugMesh,
    get navVersion() { return navVersion; },
    config: { ...C, tileWidth: TW, walkableRadius, walkableClimb, walkableHeight, border },
    raw: { recast: R, navMesh, query, crowd },
  };
}
