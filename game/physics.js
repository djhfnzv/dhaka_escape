// physics.js: Rapier (WebAssembly) physics for Nishi's Dhaka: ray-cast vehicles, a kinematic on-foot character,
// streamed static colliders (ground, building walls, road decks, parapets, pillars, medians, pavements, speed
// breakers), parked vehicles that stay fixed until hit hard, and light dynamic props (cones, water barriers).
//
// Rapier: @dimforge/rapier3d-compat 0.21.0 (ES module build, WASM inlined as base64), loaded at runtime from
// jsDelivr. No three.js import: THREE is accepted for API symmetry but not needed, so this also runs in node.
//
// API
//   const P = await createPhysics({ THREE, roads, gravity = -14, M, metro, streetProps, RAPIER, roadRadius = 300 })
//     metro: optional metro.js object: its ground-standing columns (metro.debug.COLS) become pillar colliders.
//     streetProps: optional streetprops.js object: its fixed furniture (data.col kinds 0-1: poles, booths, shelters,
//            stalls, barrier panels) becomes part of the road cells. Its cones and water barriers are addProp's job.
//     roads: the object from roads.js (uses roads.debug for deck/parapet/pillar/median/pavement/bump records and
//            roads.nearestRoad to tell railed medians). Without roads.debug, pass M (dhaka.json or base.json):
//            decks and simple parapets are then built from M.roads + M.roadH (no pavements or medians).
//     RAPIER: an already-initialised Rapier module (node tests); otherwise loaded from RAPIER_URL.
//   P.step(dt)                       fixed 60 Hz substeps, at most 4 per call (backlog dropped); poses interpolate
//   P.addBuildingTile(key, buildings), P.removeBuildingTile(key)
//                                    buildings: [{ ring: Float32Array [x0, z0, x1, z1, ...], h }]. Walls only (no
//                                    roofs) as fixed trimeshes, one per 125 m sub-cell of the tile, created only
//                                    within the streaming radius of the focus (see setRoadArea)
//   P.setRoadArea(x, z, R = roadRadius)
//                                    the streaming focus: call every frame with the player position (cheap). Only
//                                    when the focus has moved 150 m (or R changed) does it drop cells beyond R + 125 m
//                                    and queue missing ones (road statics and building walls, 125 m cells, one
//                                    trimesh collider each), nearest first; cells within 90 m are built at once, the
//                                    rest by step() within buildBudgetMs (2 ms) per frame. Returns true on a rebuild.
//   P.flush()                        build every queued cell now (after a teleport / before spawning)
//                                    The first setRoadArea also builds the road index (~150-300 ms, once): call it
//                                    on the loading screen. New colliders are seen by raycast() after the next step.
//   P.createVehicle(type, { x, y, z, a }) -> veh       type: 'sedan' | 'cng' | 'rick' (| 'bus')
//     veh.setInput({ throttle, brake, steer, handbrake, speedScale = 1 })   0..1, 0..1, -1..1 (+ = left, like A
//                                    in main.js), bool; brake reverses once nearly stopped (like S in main.js);
//                                    speedScale multiplies the top speed (floods, the rickshaw perk)
//     veh.pose() -> { x, y, z, a, pitch, roll, q: { x, y, z, w }, speed, vy, grounded,
//                     wheels: [{ y, spin, steer }] }     (one reused object per vehicle)
//                    (x, y, z) = model origin (ground under the car at rest), a = heading (forward = (cos a, -sin a)),
//                    pitch about the car's z (nose up +), roll about its x: Euler order 'YZX', so in three.js:
//                    g.rotation.set(roll, a, pitch, 'YZX')  or simply  g.quaternion.set(q.x, q.y, q.z, q.w).
//                    speed = forward m/s (negative reversing). wheels in models.js wheelPos order: y = local height
//                    of the wheel centre (pivot.position.y), spin = wheel angle for spin.rotation.z, steer = angle.
//     veh.teleport(x, y, z, a), veh.destroy(), veh.type, veh.body
//   P.createCharacter({ x, y, z, r = 0.4, h = 1.75, extra }) -> ch     (y = feet)
//                    extra (optional): { heightAt(x, z, y), collide(p, r, y) } for walk surfaces that have no colliders,
//                    e.g. metro.js stations (pass metro.heightAt / metro.collide): snapped onto / pushed out after
//                    the physics move. ch.setExtra(extra) changes it.
//     ch.move(dx, dz, jump, dt) -> { x, y, z, grounded, vy, fall }   dx, dz = wanted horizontal displacement this
//                    frame (metres); jump = true to jump when grounded; fall = impact speed (m/s, > 0) on the frame
//                    it lands, else 0. One reused object.
//     ch.teleport(x, y, z), ch.destroy(), ch.position() -> same object as move
//     ch.shift(dx, dy, dz)          moved without collision checks, keeping vy and grounded (carried by a moving deck)
//   P.addParked(id, type, x, y, z, a), P.removeParked(id), P.parkedPose(id)
//   P.parkedAwake(id), P.moveParked(id, x, y, z, q)   knocked and still moving here; move a fixed one (q: quaternion)
//   P.onParkedMoved(cb(id, pose))    pose: { x, y, z, a, pitch, roll, q, moving } (reused); called every frame while a
//                                    knocked parked vehicle moves, then once with moving = false when it settles
//                                    (it turns fixed again there)
//   P.addProp(id, kind, x, y, z, a = 0), P.removeProp(id)     kind: 'cone' | 'wbar' (water barrier) (0 / 1 also ok)
//   P.onPropMoved(cb(id, pose))      same pattern as onParkedMoved
//   P.onImpact(cb(e))                e (reused): { veh, kind, id, impulse, dv, speed } once per frame per vehicle:
//                                    kind 'building' | 'road' | 'ground' | 'static' | 'parked' | 'prop' | 'vehicle'
//                                    (largest contact that frame) or 'land' (wheels touch down after a fall: dv = fall
//                                    speed). impulse in N s; dv = impulse / vehicle mass (m/s), the crash severity.
//   P.addBox(id, x, y, z, hx, hy, hz, a = 0), P.removeBox(id)   extra fixed boxes (centre, half extents, heading)
//   P.addKinematicBoxes(id, boxes, { x, y, z, a })   a moving platform (the launch): boxes [[cu, cy, cv, hu, hy, hv]]
//                                    in its frame (centre, half extents); body-less colliders moved as one; static to all
//   P.setKinematicPose(id, x, y, z, a)   move it now (a teleport, seen by queries at once). P.setKinematicEnabled(id, on),
//                                    P.removeKinematic(id). Characters on it are carried by the caller: ch.shift(dx, dy, dz)
//   P.raycast(origin, dir, maxDist, mask) -> { x, y, z, dist, nx, ny, nz, kind, id } | null   (reused object;
//                                    dir normalised; ignores the character; mask = P.GROUPS bits, default all)
//   P.stats() -> { substeps, stepMs, stepMsMax, buildMs, bodies, colliders, roadCells, buildingCells, queued,
//                  vehicles, parked, parkedDynamic, props, propsAwake, staticTris, roadIndexMs, droppedUnderDecks }
//   P.debug = { world, RAPIER, onCell(add(kind, key, V, I), remove(kind, key)) }   (dev page: draws the colliders)
//
// Heights match roads.heightAt: ground 0, pavements 0.2, deck tops at the deck height (meshes are drawn ~0.1 higher).
// The ground is the solid half-space y < 0. Medians, pavements and speed breakers lying under a low deck (0.02-5 m,
// i.e. a ramp leaving the ground) are dropped: the map runs some ground-road medians into ramp lanes (Khilgaon).

export const RAPIER_VERSION = '0.21.0';
export const RAPIER_URL = `https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@${RAPIER_VERSION}/dist/rapier.mjs`;
let rapierP = null;
export function loadRapier(url = RAPIER_URL) {
  if (!rapierP) rapierP = import(url).then(async m => { const R = m.default || m; await R.init(); return R; });
  return rapierP;
}

const H = 1 / 60, CS = 125, D2R = Math.PI / 180, SPLIT = 40; // SPLIT: longest deck / parapet piece filed in one cell (m)
// collision groups: (membership << 16) | filter
export const GROUPS = { STATIC: 1, VEH: 2, PARKED: 4, PROP: 8, CHAR: 16, QUERY: 32 };
const { STATIC, VEH, PARKED, PROP, CHAR, QUERY } = GROUPS;
const grp = (m, f) => ((m & 0xffff) << 16 | (f & 0xffff)) >>> 0;
const G_STATIC = grp(STATIC, VEH | PARKED | PROP | CHAR | QUERY);
const G_VEHC = grp(VEH, STATIC | VEH | PARKED | PROP | CHAR | QUERY);
const G_PARKC = grp(PARKED, STATIC | VEH | PARKED | PROP | CHAR | QUERY);
const G_PROPC = grp(PROP, STATIC | VEH | PARKED | PROP | CHAR | QUERY);
const G_CHARC = grp(CHAR, 0);                                      // no contacts: moved by its controller only
const Q_WHEEL = grp(VEH, STATIC);                                  // wheels roll on static geometry only
const Q_CHAR = grp(CHAR, STATIC | VEH | PARKED | PROP);

// ---------------------------------------------------------------- vehicle tuning (model frame: x forward, y up)
// wheels: [x, z] from models.js wheelPos (same order); steer / drive / hand: wheel bitmasks.
// engine N (total), brake N (total), coast = rolling resistance (m/s^2), k = suspension stiffness (per kg, as in
// Bullet), comp / relax = damping, rest / travel = suspension metres, slip = tyre grip (friction slip), hbSlip =
// rear grip with the handbrake, Iroll x = extra roll inertia, up/upAir = self-righting spring, down = downforce.
export const VEHICLES = {
  sedan: { mass: 1150, hl: 2.2, hw: 0.85, y0: 0.34, y1: 1.42, com: 0.36, r: 0.31,
    wheels: [[1.3, 0.76], [1.3, -0.76], [-1.3, 0.76], [-1.3, -0.76]], steer: 0b0011, drive: 0b0011, hand: 0b1100,
    vmax: 200 / 3.6, engine: 6200, brake: 9500, coast: 0.45, maxSteer: 0.6, steerFall: 0.1,
    k: 32, comp: 2.6, relax: 3.4, rest: 0.32, travel: 0.26, slip: 1.5, side: 1.0, hbSlip: 0.7, hbBrake: 9000, yaw: 0.8,
    rollX: 1.6, up: 14, upD: 4, upAir: 5, upAirD: 2.5, down: 0.004 },
  cng: { mass: 350, hl: 1.32, hw: 0.66, y0: 0.3, y1: 1.72, com: 0.33, r: 0.25,
    wheels: [[1.12, 0], [-0.75, 0.62], [-0.75, -0.62]], steer: 0b001, drive: 0b110, hand: 0b110,
    vmax: 100 / 3.6, engine: 1500, brake: 3000, coast: 0.5, maxSteer: 0.62, steerFall: 0.1,
    k: 36, comp: 2.6, relax: 3.4, rest: 0.28, travel: 0.24, slip: 1.4, side: 1.0, hbSlip: 0.7, hbBrake: 2600, yaw: 0.3,
    rollX: 2.2, up: 22, upD: 5, upAir: 6, upAirD: 3, down: 0.004 },
  rick: { mass: 120, hl: 1.22, hw: 0.62, y0: 0.34, y1: 1.9, com: 0.42, r: 0.36,
    wheels: [[0.8, 0], [-0.8, 0.6], [-0.8, -0.6]], steer: 0b001, drive: 0b110, hand: 0b110,
    vmax: 50 / 3.6, engine: 340, brake: 1000, coast: 0.6, maxSteer: 0.62, steerFall: 0.08,
    k: 36, comp: 2.6, relax: 3.4, rest: 0.3, travel: 0.24, slip: 1.3, side: 1.0, hbSlip: 0.7, hbBrake: 800, yaw: 0.3,
    rollX: 2.2, up: 22, upD: 5, upAir: 6, upAirD: 3, down: 0 },
  bus: { mass: 9000, hl: 5.3, hw: 1.27, y0: 0.42, y1: 3.1, com: 0.9, r: 0.5,
    wheels: [[3.4, 1.12], [3.4, -1.12], [-3.2, 1.12], [-3.2, -1.12]], steer: 0b0011, drive: 0b1100, hand: 0b1100,
    vmax: 180 / 3.6, engine: 30000, brake: 80000, coast: 0.4, maxSteer: 0.5, steerFall: 0.05,
    k: 30, comp: 2.6, relax: 3.4, rest: 0.35, travel: 0.26, slip: 2.0, side: 1.0, hbSlip: 0.9, hbBrake: 30000, yaw: 0.8,
    rollX: 1.6, up: 14, upD: 4, upAir: 5, upAirD: 2.5, down: 0.002 },
  // the owner's rigged vehicles (assets/rigged/vehicles; main.js sets wheels, r, hl, hw and y1 from the model at load)
  leguna: { mass: 1000, hl: 2.05, hw: 0.8, y0: 0.32, y1: 2.0, com: 0.5, r: 0.27,
    wheels: [[1.3, 0.62], [1.3, -0.62], [-1.3, 0.62], [-1.3, -0.62]], steer: 0b0011, drive: 0b1100, hand: 0b1100,
    vmax: 80 / 3.6, engine: 3800, brake: 7000, coast: 0.5, maxSteer: 0.55, steerFall: 0.1,
    k: 30, comp: 2.6, relax: 3.4, rest: 0.3, travel: 0.26, slip: 1.5, side: 1.0, hbSlip: 0.75, hbBrake: 6000, yaw: 0.6,
    rollX: 1.8, up: 16, upD: 4, upAir: 5, upAirD: 2.5, down: 0.003 },
  // a motorcycle balances: two outrigger wheels each end (not drawn) and a strong self-righting spring keep it up
  moto: { mass: 180, hl: 1.0, hw: 0.4, y0: 0.32, y1: 1.2, com: 0.4, r: 0.3,
    wheels: [[0.68, 0.2], [0.68, -0.2], [-0.68, 0.2], [-0.68, -0.2]], steer: 0b0011, drive: 0b1100, hand: 0b1100,
    vmax: 120 / 3.6, engine: 1400, brake: 2400, coast: 0.45, maxSteer: 0.55, steerFall: 0.12,
    k: 40, comp: 2.8, relax: 3.6, rest: 0.3, travel: 0.2, slip: 1.6, side: 1.0, hbSlip: 0.7, hbBrake: 1800, yaw: 0.3,
    rollX: 4, up: 40, upD: 8, upAir: 10, upAirD: 4, down: 0.004 },
  van: { mass: 140, hl: 1.3, hw: 0.62, y0: 0.34, y1: 1.2, com: 0.4, r: 0.36,
    wheels: [[0.85, 0], [-0.85, 0.6], [-0.85, -0.6]], steer: 0b001, drive: 0b110, hand: 0b110,
    vmax: 40 / 3.6, engine: 300, brake: 1000, coast: 0.6, maxSteer: 0.62, steerFall: 0.08,
    k: 36, comp: 2.6, relax: 3.4, rest: 0.3, travel: 0.24, slip: 1.3, side: 1.0, hbSlip: 0.7, hbBrake: 800, yaw: 0.3,
    rollX: 2.2, up: 22, upD: 5, upAir: 6, upAirD: 3, down: 0 },
};
const PROPS = { cone: { mass: 3.5 }, wbar: { mass: 28 } };
const PARK_DV = 1.6;          // m/s of the hitter's velocity change that wakes a fixed parked vehicle
const IMPACT_DV = 0.8;        // minimum dv reported by onImpact
const BETA_MAX = 32 * Math.PI / 180, BETA_K = 30, BETA_C = 5; // drift limiter: slip angle, spring, yaw damping
// road static dimensions (roads.js constants)
const DECK_T = 1.1, FB_T = 0.5, FB_HW = 1.5, PAVE_H = 0.2, MED_H = 0.37, MED_RAIL_H = 1.57, BUMP_H = 0.12, BUMP_L = 0.9;

// ---------------------------------------------------------------- small math (no allocation)
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function eulerYZX(q, out) { // heading a (about y), pitch (about local z), roll (about local x), three.js 'YZX' order
  const x = q.x, y = q.y, z = q.z, w = q.w;
  const m11 = 1 - 2 * (y * y + z * z), m21 = 2 * (x * y + w * z), m31 = 2 * (x * z - w * y);
  const m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - w * x), m13 = 2 * (x * z + w * y), m33 = 1 - 2 * (x * x + y * y);
  out.pitch = Math.asin(clamp(m21, -1, 1));
  if (Math.abs(m21) < 0.9999999) { out.roll = Math.atan2(-m23, m22); out.a = Math.atan2(-m31, m11); } else { out.roll = 0; out.a = Math.atan2(m13, m33); }
}
const yawQ = (a, out) => { out.x = 0; out.y = Math.sin(a / 2); out.z = 0; out.w = Math.cos(a / 2); return out; };
const ckey = (kx, kz) => (kx + 4096) * 8192 + (kz + 4096);

// ================================================================================================================
export async function createPhysics({ THREE = null, roads = null, gravity = -14, M = null, metro = null, streetProps = null, RAPIER = null, roadRadius = 300,
  rebuildDist = 150, syncRadius = 90, buildBudgetMs = 2, maxSubsteps = 4 } = {}) {
  const R = RAPIER || await loadRapier();
  const now = () => (globalThis.performance ? performance.now() : Date.now());
  const world = new R.World({ x: 0, y: gravity, z: 0 });
  world.timestep = H;
  const events = new R.EventQueue(true);
  const byHandle = new Map(); // collider handle -> { kind, id, ref }
  const G = -gravity;

  // scratch (reused everywhere)
  const _p = { x: 0, y: 0, z: 0 }, _q = { x: 0, y: 0, z: 0, w: 1 }, _lv = { x: 0, y: 0, z: 0 }, _av = { x: 0, y: 0, z: 0 };
  const _n = { x: 0, y: 0, z: 0 }, _t = { x: 0, y: 0, z: 0 }, _e = { a: 0, pitch: 0, roll: 0 };

  // ---------------------------------------------------------------- ground: the solid half-space y < 0
  // (a 12 km cuboid loses precision in the shape casts: a standing capsule sank 0.1-0.3 m into it, and even a
  // 600 m one fails near its corners; the half-space is exact everywhere and costs the same)
  {
    const desc = R.HalfSpace ? new R.ColliderDesc(new R.HalfSpace({ x: 0, y: 1, z: 0 })) : R.ColliderDesc.cuboid(250, 2, 250).setTranslation(0, -2, 0);
    const c = world.createCollider(desc.setFriction(0.7).setCollisionGroups(G_STATIC));
    byHandle.set(c.handle, { kind: 'ground', id: null, ref: null });
  }

  // ================================================================ static cells (trimesh per 125 m cell)
  let SV = new Float32Array(3 * 8192), SI = new Uint32Array(3 * 16384), nv = 0, ni = 0;
  const vtx = (x, y, z) => {
    if (nv * 3 + 3 > SV.length) { const b = new Float32Array(SV.length * 2); b.set(SV); SV = b; }
    const o = nv * 3; SV[o] = x; SV[o + 1] = y; SV[o + 2] = z; return nv++;
  };
  const tri = (a, b, c) => {
    if (ni + 3 > SI.length) { const n2 = new Uint32Array(SI.length * 2); n2.set(SI); SI = n2; }
    SI[ni++] = a; SI[ni++] = b; SI[ni++] = c;
  };
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  // a slab over the quadrilateral A B C D (in order around), bottom/top heights per corner; bottom face optional
  function slab(ax, az, bx, bz, cx, cz, dx, dz, a0, a1, b0, b1, c0, c1, d0, d1, bottom) {
    const v0 = vtx(ax, a0, az), v1 = vtx(bx, b0, bz), v2 = vtx(cx, c0, cz), v3 = vtx(dx, d0, dz);
    const v4 = vtx(ax, a1, az), v5 = vtx(bx, b1, bz), v6 = vtx(cx, c1, cz), v7 = vtx(dx, d1, dz);
    quad(v4, v5, v6, v7); quad(v0, v1, v5, v4); quad(v1, v2, v6, v5); quad(v2, v3, v7, v6); quad(v3, v0, v4, v7);
    if (bottom) quad(v3, v2, v1, v0);
  }
  // a box along segment a-b, offsets lo..hi along the left normal (uz, -ux), heights y0..y1
  function segBox(ax, az, bx, bz, lo, hi, y0, y1) {
    const L = Math.hypot(bx - ax, bz - az); if (L < 1e-3) return;
    const lx = (bz - az) / L, lz = -(bx - ax) / L;
    slab(ax + lx * lo, az + lz * lo, bx + lx * lo, bz + lz * lo, bx + lx * hi, bz + lz * hi, ax + lx * hi, az + lz * hi, y0, y1, y0, y1, y0, y1, y0, y1, false);
  }

  // ---------------------------------------------------------------- road statics index (built on first use)
  // records (Float32Array, fixed strides) bucketed into 125 m cells by midpoint
  let RIDX = null; // { cells: Map<key, Int32Array refs (type << 24 | index)>, DS, WL, MD, PL, PV, BU }
  const T_DECK = 0, T_WALL = 1, T_MED = 2, T_PIL = 3, T_PAV = 4, T_BUMP = 5, T_FURN = 6;
  function buildRoadIndex() {
    const t0 = now(), buckets = new Map();
    const put = (x, z, ref) => { const k = ckey(Math.floor(x / CS), Math.floor(z / CS)); let a = buckets.get(k); if (!a) buckets.set(k, a = []); a.push(ref); };
    const D = roads && roads.debug;
    let PX, PH, W, CLS;
    if (D && D.roads) ({ PX, PH, W, CLS } = D.roads);
    else if (M && M.roads) { PX = M.roads.map(r => r.slice(1)); PH = M.roadH || []; W = M.roads.map(r => r[0]); CLS = M.roads.map((r, i) => (M.roadInfo && M.roadInfo[i] ? M.roadInfo[i][0] : 5)); }
    else { PX = []; PH = []; W = []; CLS = []; }
    // deck segments: stride 12 = ax az bx bz ha hb  mlax mlaz mlbx mlbz (mitred half-width offsets)  th fb
    const ds = []; let lowDeckCut = 0;
    for (let i = 0; i < PX.length; i++) {
      const Hh = PH[i]; if (!Hh || !Hh.length) continue;
      const P = PX[i], n = P.length / 2; if (n < 2) continue;
      const fb = CLS[i] === 7, hw = fb ? FB_HW : W[i] / 2 + 0.6, th = fb ? FB_T : DECK_T;
      let mx = new Float32Array(n), mz = new Float32Array(n);
      for (let k = 0; k < n; k++) {
        let lx = 0, lz = 0;
        for (const [a, b] of [[k - 1, k], [k, k + 1]]) {
          if (a < 0 || b >= n) continue;
          const ex = P[2 * b] - P[2 * a], ez = P[2 * b + 1] - P[2 * a + 1], L = Math.hypot(ex, ez) || 1;
          lx += ez / L; lz += -ex / L;
        }
        const L = Math.hypot(lx, lz) || 1; lx /= L; lz /= L;
        // mitre: scale by 1 / cos(half angle), measured against the next (or previous) segment's normal
        const b = k + 1 < n ? k + 1 : k, a = b - 1;
        const ex = P[2 * b] - P[2 * a], ez = P[2 * b + 1] - P[2 * a + 1], Ls = Math.hypot(ex, ez) || 1;
        const c = Math.max(0.5, lx * ez / Ls + lz * -ex / Ls);
        mx[k] = lx * hw / c; mz[k] = lz * hw / c;
      }
      for (let k = 0; k < n - 1; k++) {
        const ha = +Hh[k] || 0, hb = +Hh[k + 1] || 0; if (Math.max(ha, hb) < 0.05) continue;
        const ax = P[2 * k], az = P[2 * k + 1], bx = P[2 * k + 2], bz = P[2 * k + 3];
        // long segments (the expressway has spans of 700 m between vertices) in pieces of at most SPLIT m, each filed in
        // the cell of its own middle: filed whole, a span was solid only while the cell of its midpoint was streamed in,
        // and a car arriving from one end drove onto a deck that was drawn but not there
        // (where it comes down below 2.5 m, in short pieces: 1 m on a footbridge, 2 m on a ramp, so the low-deck rule below
        // judges each stretch by its own height and not by the high end of a long sloping segment)
        const segL = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.ceil(segL / SPLIT), Math.min(ha, hb) < 2.5 ? Math.ceil(segL / (fb ? 1 : 2)) : 1);
        for (let q = 0; q < m; q++) {
          const t0 = q / m, t1 = (q + 1) / m, L = (a, b, t) => a + (b - a) * t;
          const x0 = L(ax, bx, t0), z0 = L(az, bz, t0), x1 = L(ax, bx, t1), z1 = L(az, bz, t1);
          // low decks over another ground road (the half-size city made some ramps and stair feet overlap the road beside
          // them): a footbridge's foot under 2.2 m standing on a carriageway gets no slab (traffic passes, people walk at
          // ground level there); a vehicle ramp under 2.5 m keeps no side margin, so its slab stays off the next road
          const hmax = Math.max(L(ha, hb, t0), L(ha, hb, t1)), cwAt = roads && roads.cwAt;
          if (cwAt && fb && hmax < 2.2 && cwAt((x0 + x1) / 2, (z0 + z1) / 2, i, 0.3)) { lowDeckCut++; continue; }
          const sh = cwAt && !fb && hmax < 2.5 ? (W[i] / 2) / hw : 1;
          put((x0 + x1) / 2, (z0 + z1) / 2, T_DECK << 24 | ds.length / 12);
          ds.push(x0, z0, x1, z1, L(ha, hb, t0), L(ha, hb, t1), L(mx[k], mx[k + 1], t0) * sh, L(mz[k], mz[k + 1], t0) * sh, L(mx[k], mx[k + 1], t1) * sh, L(mz[k], mz[k + 1], t1) * sh, th, fb ? 1 : 0);
        }
      }
    }
    // deck cover: medians, pavements and speed breakers under a low deck (0.02-5 m: a ramp leaving the ground)
    // are dropped, so a ground road's railed median that the map runs into a ramp's lane does not wall it off
    const DG = new Map(), DGC = 32, dsn = ds.length / 12;
    for (let s = 0; s < dsn; s++) {
      const o = s * 12, hw = Math.hypot(ds[o + 6], ds[o + 7]), x0 = Math.min(ds[o], ds[o + 2]) - hw, x1 = Math.max(ds[o], ds[o + 2]) + hw, z0 = Math.min(ds[o + 1], ds[o + 3]) - hw, z1 = Math.max(ds[o + 1], ds[o + 3]) + hw;
      for (let i = Math.floor(x0 / DGC); i <= Math.floor(x1 / DGC); i++) for (let j = Math.floor(z0 / DGC); j <= Math.floor(z1 / DGC); j++) { const k = ckey(i, j); let a = DG.get(k); if (!a) DG.set(k, a = []); a.push(s); }
    }
    const lowDeck = (x, z) => {
      const L = DG.get(ckey(Math.floor(x / DGC), Math.floor(z / DGC))); if (!L) return false;
      for (const s of L) {
        const o = s * 12, ax = ds[o], az = ds[o + 1], dx = ds[o + 2] - ax, dz = ds[o + 3] - az, l2 = dx * dx + dz * dz || 1;
        let t = ((x - ax) * dx + (z - az) * dz) / l2; if (t < -0.02 || t > 1.02) continue; t = clamp(t, 0, 1);
        const hw = Math.hypot(ds[o + 6], ds[o + 7]) * (1 - t) + Math.hypot(ds[o + 8], ds[o + 9]) * t, h = ds[o + 4] + (ds[o + 5] - ds[o + 4]) * t;
        if (h > 0.02 && h < 5 && Math.hypot(ax + dx * t - x, az + dz * t - z) < hw) return true;
      }
      return false;
    };
    const underDeck = (ax, az, bx, bz) => lowDeck(ax, az) || lowDeck(bx, bz) || lowDeck((ax + bx) / 2, (az + bz) / 2);
    let dropped = 0;
    // parapets / trusses (stride 11: ax az bx bz ha hb nx nz lo hi th), medians (6: ax az bx bz hw h), pillars (4)
    const wl = [], md = [], pl = [], pv = [], bu = [];
    const BAR = D && D.BAR, PAV = D && D.PAV, BUMP = D && D.BUMP; // (getters: read each once)
    if (BAR) {
      for (const b of BAR) {
        if (b.t === 2) { // parapets: split like the decks
          const m = Math.max(1, Math.ceil(Math.hypot(b.bx - b.ax, b.bz - b.az) / SPLIT));
          for (let q = 0; q < m; q++) {
            const t0 = q / m, t1 = (q + 1) / m, x0 = b.ax + (b.bx - b.ax) * t0, z0 = b.az + (b.bz - b.az) * t0, x1 = b.ax + (b.bx - b.ax) * t1, z1 = b.az + (b.bz - b.az) * t1;
            put((x0 + x1) / 2, (z0 + z1) / 2, T_WALL << 24 | wl.length / 11); wl.push(x0, z0, x1, z1, b.ha + (b.hb - b.ha) * t0, b.ha + (b.hb - b.ha) * t1, b.nx, b.nz, b.lo, b.hi, b.th);
          }
        }
        else if (b.t === 0) {
          if (underDeck(b.ax, b.az, b.bx, b.bz)) { dropped++; continue; }
          const mxp = (b.ax + b.bx) / 2, mzp = (b.az + b.bz) / 2, nr = roads.nearestRoad ? roads.nearestRoad(mxp, mzp, 0) : null;
          put(mxp, mzp, T_MED << 24 | md.length / 6); md.push(b.ax, b.az, b.bx, b.bz, b.ht, nr && nr.cls <= 2 ? MED_RAIL_H : MED_H);
        } else if (b.t === 1) { put(b.x, b.z, T_PIL << 24 | pl.length / 4); pl.push(b.x, b.z, b.r, b.top); }
      }
    } else { // fallback: plain parapets along both edges of decks higher than 1 m
      for (let s = 0; s < ds.length / 12; s++) {
        const o = s * 12; if (Math.min(ds[o + 4], ds[o + 5]) < 1) continue;
        for (const sg of [1, -1]) {
          const ax = ds[o] + ds[o + 6] * sg, az = ds[o + 1] + ds[o + 7] * sg, bx = ds[o + 2] + ds[o + 8] * sg, bz = ds[o + 3] + ds[o + 9] * sg;
          const L = Math.hypot(ds[o + 6], ds[o + 7]) || 1, nx = -ds[o + 6] / L * sg, nz = -ds[o + 7] / L * sg; // inward
          put((ax + bx) / 2, (az + bz) / 2, T_WALL << 24 | wl.length / 11); wl.push(ax - nx * 0.25, az - nz * 0.25, bx - nx * 0.25, bz - nz * 0.25, ds[o + 4], ds[o + 5], nx, nz, -1, 1, 0.25);
        }
      }
    }
    // metro.js viaduct and station columns that reach the ground (metro.debug.COLS: { x, z, r, bot, top })
    const MC = metro && metro.debug && metro.debug.COLS;
    if (MC) for (const c of MC) if (c.bot <= 0.5) { put(c.x, c.z, T_PIL << 24 | pl.length / 4); pl.push(c.x, c.z, c.r, c.top); }
    // street furniture from streetprops.js (data.col): kind 0 = post/pole (radius a), kind 1 = box (half a x b,
    // rotation cos c / sin s); kinds 2-3 are the pushable cones and barriers (use addProp for those)
    const fu = [], SC = streetProps && streetProps.data && streetProps.data.col;
    if (SC) for (let j = 0; j < SC.n; j++) { const k = SC.kind[j]; if (k > 1) continue; put(SC.x[j], SC.z[j], T_FURN << 24 | fu.length / 8); fu.push(k, SC.x[j], SC.z[j], SC.a[j], SC.b[j], SC.c[j], SC.s[j], SC.h[j]); }
    if (PAV) for (const p of PAV) { if (underDeck(p.ax, p.az, p.bx, p.bz)) { dropped++; continue; } put((p.ax + p.bx) / 2, (p.az + p.bz) / 2, T_PAV << 24 | pv.length / 6); pv.push(p.ax, p.az, p.bx, p.bz, p.lo, p.hi); }
    if (BUMP) for (const b of BUMP) { if (lowDeck(b.x, b.z)) { dropped++; continue; } put(b.x, b.z, T_BUMP << 24 | bu.length / 5); bu.push(b.x, b.z, b.ux, b.uz, b.hw); }
    const cells = new Map(); for (const [k, a] of buckets) cells.set(k, Int32Array.from(a));
    RIDX = { cells, DS: Float32Array.from(ds), WL: Float32Array.from(wl), MD: Float32Array.from(md), PL: Float32Array.from(pl), PV: Float32Array.from(pv), BU: Float32Array.from(bu), FU: Float32Array.from(fu), dropped, ms: now() - t0 };
  }
  function emitRoadCell(refs) {
    const { DS, WL, MD, PL, PV, BU, FU } = RIDX;
    for (let q = 0; q < refs.length; q++) {
      const t = refs[q] >>> 24, i = refs[q] & 0xffffff;
      if (t === T_DECK) {
        const o = i * 12, ax = DS[o], az = DS[o + 1], bx = DS[o + 2], bz = DS[o + 3], ha = DS[o + 4], hb = DS[o + 5], th = DS[o + 10];
        const max = DS[o + 6], maz = DS[o + 7], mbx = DS[o + 8], mbz = DS[o + 9];
        slab(ax + max, az + maz, bx + mbx, bz + mbz, bx - mbx, bz - mbz, ax - max, az - maz, ha - th, ha, hb - th, hb, hb - th, hb, ha - th, ha, true);
      } else if (t === T_WALL) {
        const o = i * 11, ax = WL[o], az = WL[o + 1], bx = WL[o + 2], bz = WL[o + 3], ha = WL[o + 4], hb = WL[o + 5], nx = WL[o + 6], nz = WL[o + 7], lo = WL[o + 8], hi = WL[o + 9], th = WL[o + 10];
        slab(ax, az, bx, bz, bx - nx * th, bz - nz * th, ax - nx * th, az - nz * th, ha + lo, ha + hi, hb + lo, hb + hi, hb + lo, hb + hi, ha + lo, ha + hi, true);
      } else if (t === T_MED) {
        const o = i * 6; segBox(MD[o], MD[o + 1], MD[o + 2], MD[o + 3], -MD[o + 4], MD[o + 4], 0, MD[o + 5]);
      } else if (t === T_PIL) {
        const o = i * 4, x = PL[o], z = PL[o + 1], r = PL[o + 2], top = PL[o + 3], base = nv;
        for (let k = 0; k < 8; k++) { const an = k * Math.PI / 4, cx = x + Math.cos(an) * r, cz = z + Math.sin(an) * r; vtx(cx, 0, cz); vtx(cx, top, cz); }
        for (let k = 0; k < 8; k++) { const a = base + 2 * k, b = base + 2 * ((k + 1) & 7); quad(a, b, b + 1, a + 1); }
        for (let k = 1; k < 7; k++) tri(base + 1, base + 2 * k + 1, base + 2 * k + 3);
      } else if (t === T_PAV) {
        const o = i * 6; segBox(PV[o], PV[o + 1], PV[o + 2], PV[o + 3], PV[o + 4], PV[o + 5], 0, PAVE_H);
      } else if (t === T_BUMP) { // a ridge across the carriageway: 0 at +-BUMP_L along the road, BUMP_H in the middle
        const o = i * 5, x = BU[o], z = BU[o + 1], ux = BU[o + 2], uz = BU[o + 3], hw = BU[o + 4], lx = uz, lz = -ux;
        const a0 = vtx(x - ux * BUMP_L + lx * hw, 0, z - uz * BUMP_L + lz * hw), a1 = vtx(x + lx * hw, BUMP_H, z + lz * hw), a2 = vtx(x + ux * BUMP_L + lx * hw, 0, z + uz * BUMP_L + lz * hw);
        const b0 = vtx(x - ux * BUMP_L - lx * hw, 0, z - uz * BUMP_L - lz * hw), b1 = vtx(x - lx * hw, BUMP_H, z - lz * hw), b2 = vtx(x + ux * BUMP_L - lx * hw, 0, z + uz * BUMP_L - lz * hw);
        quad(a0, a1, b1, b0); quad(a1, a2, b2, b1); tri(a0, a1, a2); tri(b2, b1, b0);
      } else if (t === T_FURN) {
        const o = i * 8, x = FU[o + 1], z = FU[o + 2], ha = FU[o + 3], h = FU[o + 7] > 0.2 ? FU[o + 7] : 1;
        const round = FU[o] === 0, hb = round ? ha : FU[o + 4], c = round ? 1 : FU[o + 5], sn = round ? 0 : FU[o + 6];
        const X = (u, v) => x + u * c + v * sn, Z = (u, v) => z - u * sn + v * c;
        slab(X(-ha, -hb), Z(-ha, -hb), X(ha, -hb), Z(ha, -hb), X(ha, hb), Z(ha, hb), X(-ha, hb), Z(-ha, hb), 0, h, 0, h, 0, h, 0, h, false);
      }
    }
  }
  function emitBuildings(list) {
    for (let q = 0; q < list.length; q++) {
      const b = list[q], r = b.ring, h = b.h, k = r.length >> 1; if (!(h > 0.3) || k < 3) continue;
      const base = nv;
      for (let j = 0; j < k; j++) { vtx(r[2 * j], 0, r[2 * j + 1]); vtx(r[2 * j], h, r[2 * j + 1]); }
      for (let j = 0; j < k; j++) { const a = base + 2 * j, c = base + 2 * (j + 1 < k ? j + 1 : 0); quad(a, c, c + 1, a + 1); }
    }
  }
  const cellHooks = { add: null, remove: null };
  let staticTris = 0;
  function makeTrimesh(kind, key) {
    if (ni < 3) { nv = ni = 0; return null; }
    const V = SV.slice(0, nv * 3), I = SI.slice(0, ni); nv = ni = 0;
    const c = world.createCollider(R.ColliderDesc.trimesh(V, I).setFriction(kind === 'building' ? 0.3 : 0.7).setCollisionGroups(G_STATIC));
    byHandle.set(c.handle, { kind, id: key, ref: null }); staticTris += I.length / 3;
    c.userTris = I.length / 3;
    if (cellHooks.add) cellHooks.add(kind, key, V, I);
    return c;
  }
  const dropCollider = (c, kind, key) => { if (!c) return; byHandle.delete(c.handle); staticTris -= c.userTris || 0; world.removeCollider(c, false); if (cellHooks.remove) cellHooks.remove(kind, key); };

  // streamed state
  const roadBuilt = new Map(); // key -> collider | null
  const tiles = new Map(); // tileKey -> { subs: Map<subKey, { list, cx, cz, col, built, key }> }
  let fx = 0, fz = 0, fR = roadRadius, focused = false, queue = [], qi = 0, buildMs = 0;
  const cellDist = (kx, kz) => Math.hypot((kx + 0.5) * CS - fx, (kz + 0.5) * CS - fz) - CS * 0.7071;
  function buildRoad(key) {
    if (roadBuilt.has(key)) return;
    const refs = RIDX.cells.get(key); if (refs) emitRoadCell(refs);
    roadBuilt.set(key, makeTrimesh('road', key));
  }
  function buildSub(s) { if (s.built) return; emitBuildings(s.list); s.col = makeTrimesh('building', s.key); s.built = true; }
  function dropSub(s) { if (!s.built) return; dropCollider(s.col, 'building', s.key); s.col = null; s.built = false; }
  function refresh() {
    if (!RIDX) buildRoadIndex();
    const t0 = now(), keep = fR + CS, want = [];
    for (const [key, c] of roadBuilt) {
      const kx = Math.floor(key / 8192) - 4096, kz = key % 8192 - 4096;
      if (cellDist(kx, kz) > keep) { dropCollider(c, 'road', key); roadBuilt.delete(key); }
    }
    const k0x = Math.floor((fx - fR) / CS), k1x = Math.floor((fx + fR) / CS), k0z = Math.floor((fz - fR) / CS), k1z = Math.floor((fz + fR) / CS);
    for (let kx = k0x; kx <= k1x; kx++) for (let kz = k0z; kz <= k1z; kz++) {
      const key = ckey(kx, kz); if (roadBuilt.has(key) || !RIDX.cells.has(key)) continue;
      const d = cellDist(kx, kz); if (d <= fR) want.push({ d, road: key, sub: null });
    }
    for (const T of tiles.values()) for (const s of T.subs.values()) {
      const d = Math.hypot(s.cx - fx, s.cz - fz) - CS * 0.7071;
      if (s.built && d > keep) dropSub(s); else if (!s.built && d <= fR) want.push({ d, road: -1, sub: s });
    }
    want.sort((a, b) => a.d - b.d);
    queue = []; qi = 0;
    for (const w of want) { if (w.d <= syncRadius) { if (w.sub) buildSub(w.sub); else buildRoad(w.road); } else queue.push(w); }
    buildMs = now() - t0;
  }
  function work(budget) {
    const t0 = now();
    while (qi < queue.length && now() - t0 < budget) {
      const w = queue[qi++];
      if (w.sub) { if (!w.sub.dead && Math.hypot(w.sub.cx - fx, w.sub.cz - fz) - CS * 0.7071 <= fR + CS) buildSub(w.sub); }
      else buildRoad(w.road);
    }
    if (qi >= queue.length && queue.length) { queue = []; qi = 0; }
    return now() - t0;
  }
  function setRoadArea(x, z, Rr = roadRadius) {
    if (focused && (x - fx) ** 2 + (z - fz) ** 2 < rebuildDist * rebuildDist && Rr === fR) return false;
    fx = x; fz = z; fR = Rr; focused = true; refresh(); return true;
  }
  function addBuildingTile(key, buildings) {
    removeBuildingTile(key);
    const subs = new Map();
    for (const b of buildings) {
      const r = b.ring; let cx = b.cx, cz = b.cz;
      if (cx === undefined) { let a = Infinity, c = -Infinity, d = Infinity, e = -Infinity; for (let j = 0; j < r.length; j += 2) { if (r[j] < a) a = r[j]; if (r[j] > c) c = r[j]; if (r[j + 1] < d) d = r[j + 1]; if (r[j + 1] > e) e = r[j + 1]; } cx = (a + c) / 2; cz = (d + e) / 2; }
      const kx = Math.floor(cx / CS), kz = Math.floor(cz / CS), sk = ckey(kx, kz);
      let s = subs.get(sk); if (!s) subs.set(sk, s = { list: [], cx: (kx + 0.5) * CS, cz: (kz + 0.5) * CS, col: null, built: false, key: key + '/' + kx + '_' + kz, dead: false });
      s.list.push(b);
    }
    tiles.set(key, { subs });
    if (focused) for (const s of subs.values()) { // join the stream at once (near cells now, others queued)
      const d = Math.hypot(s.cx - fx, s.cz - fz) - CS * 0.7071;
      if (d <= syncRadius) buildSub(s); else if (d <= fR) { queue.push({ d, road: -1, sub: s }); }
    }
  }
  function removeBuildingTile(key) {
    const T = tiles.get(key); if (!T) return;
    for (const s of T.subs.values()) { dropSub(s); s.dead = true; }
    tiles.delete(key);
  }
  function flush() { work(1e9); }

  // ================================================================ extra fixed boxes
  const boxes = new Map();
  function addBox(id, x, y, z, hx, hy, hz, a = 0) {
    removeBox(id);
    const c = world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setRotation(yawQ(a, _q)).setFriction(0.7).setCollisionGroups(G_STATIC));
    byHandle.set(c.handle, { kind: 'static', id, ref: null }); boxes.set(id, c);
    if (cellHooks.add) { // a box mesh for the dev page
      const c0 = Math.cos(a), s0 = Math.sin(a), px = (u, v) => x + u * c0 + v * s0, pz = (u, v) => z - u * s0 + v * c0;
      slab(px(-hx, -hz), pz(-hx, -hz), px(hx, -hz), pz(hx, -hz), px(hx, hz), pz(hx, hz), px(-hx, hz), pz(-hx, hz), y - hy, y + hy, y - hy, y + hy, y - hy, y + hy, y - hy, y + hy, true);
      cellHooks.add('static', id, SV.slice(0, nv * 3), SI.slice(0, ni)); nv = ni = 0;
    }
  }
  function removeBox(id) { const c = boxes.get(id); if (!c) return; byHandle.delete(c.handle); world.removeCollider(c, false); boxes.delete(id); if (cellHooks.remove) cellHooks.remove('static', id); }

  // ================================================================ kinematic platforms (moving decks: the launch)
  // Cuboids given in the platform's own frame: [cu, cy, cv, hu, hy, hv] (centre, half extents); the pose (x, y, z, a)
  // maps local (u, y, v) to world like addBox's heading: (x + u cos a + v sin a, y, z - u sin a + v cos a).
  // They are body-less (fixed) colliders that setKinematicPose moves directly: queries see them at once, step or not,
  // so a character shifted by the same motion (ch.shift) keeps its place on deck. (Colliders on a Rapier kinematic
  // body block the character controller's sideways moves in 0.21: a walker could not cross the deck.) They act as
  // static geometry for the walker, the wheels and raycasts (kind 'static', id 'id/k').
  const kins = new Map();
  function addKinematicBoxes(id, list, { x = 0, y = 0, z = 0, a = 0 } = {}) {
    removeKinematic(id);
    const cols = list.map((b, k) => {
      const c = world.createCollider(R.ColliderDesc.cuboid(b[3], b[4], b[5]).setFriction(0.7).setCollisionGroups(G_STATIC));
      byHandle.set(c.handle, { kind: 'static', id: id + '/' + k, ref: null }); return c;
    });
    const K = { cols, loc: list.map(b => [b[0], b[1], b[2]]), on: true, x: NaN, y: NaN, z: NaN, a: NaN };
    kins.set(id, K); setKinematicPose(id, x, y, z, a);
  }
  function setKinematicPose(id, x, y, z, a) {
    const K = kins.get(id); if (!K || (K.x === x && K.y === y && K.z === z && K.a === a)) return;
    K.x = x; K.y = y; K.z = z; K.a = a; yawQ(a, _q);
    const c = Math.cos(a), s = Math.sin(a);
    for (let k = 0; k < K.cols.length; k++) {
      const L = K.loc[k]; _p.x = x + L[0] * c + L[2] * s; _p.y = y + L[1]; _p.z = z - L[0] * s + L[2] * c;
      K.cols[k].setTranslation(_p); K.cols[k].setRotation(_q);
    }
  }
  function setKinematicEnabled(id, on) { const K = kins.get(id); if (!K || K.on === !!on) return; K.on = !!on; for (const c of K.cols) c.setEnabled(K.on); }
  function removeKinematic(id) { const K = kins.get(id); if (!K) return; for (const c of K.cols) { byHandle.delete(c.handle); world.removeCollider(c, false); } kins.delete(id); }

  // ================================================================ vehicles
  const vehicles = [];
  const impactCbs = [], parkedCbs = [], propCbs = [];
  const IMP = { veh: null, kind: '', id: null, impulse: 0, dv: 0, speed: 0 };
  function chassisDesc(T, parked) {
    const L = 2 * T.hl, Wd = 2 * T.hw, y0 = parked ? 0.02 : T.y0, Hh = T.y1 - y0, m = T.mass;
    const ix = m / 12 * (Hh * Hh + Wd * Wd) * (parked ? 1 : T.rollX), iy = m / 12 * (L * L + Wd * Wd), iz = m / 12 * (L * L + Hh * Hh);
    return R.ColliderDesc.cuboid(T.hl, Hh / 2, T.hw).setTranslation(0, y0 + Hh / 2, 0)
      .setMassProperties(m, { x: 0, y: T.com, z: 0 }, { x: ix, y: iy, z: iz }, { x: 0, y: 0, z: 0, w: 1 })
      .setFriction(parked ? 0.55 : 0.25).setRestitution(0.05)
      .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(m * G * 1.6);
  }
  let vehSeq = 0;
  function createVehicle(type, { x = 0, y = 0, z = 0, a = 0 } = {}) {
    const T = VEHICLES[type]; if (!T) throw new Error('physics: unknown vehicle type ' + type);
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y + 0.03, z).setRotation(yawQ(a, _q)).setCcdEnabled(true).setCanSleep(false).setAngularDamping(0.15).setLinearDamping(0.02));
    const col = world.createCollider(chassisDesc(T, false).setCollisionGroups(G_VEHC), body);
    const vc = world.createVehicleController(body);
    vc.indexUpAxis = 1; vc.setIndexForwardAxis = 0;
    const nW = T.wheels.length;
    // static load share per wheel (COM at x = 0): front axle carries -xr / (xf - xr)
    let xf = 0, xr = 0, nf = 0, nr = 0; for (const [wx] of T.wheels) { if (wx > 0) { xf += wx; nf++; } else { xr += wx; nr++; } }
    xf /= nf; xr /= nr; const shareF = -xr / (xf - xr), shareR = 1 - shareF;
    const connY = new Float32Array(nW);
    T.wheels.forEach(([wx, wz], i) => {
      const share = wx > 0 ? shareF / nf : shareR / nr, sag = share * G / T.k;
      connY[i] = T.r + T.rest - sag;
      vc.addWheel({ x: wx, y: connY[i], z: wz }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, T.rest, T.r);
      vc.setWheelSuspensionStiffness(i, T.k); vc.setWheelSuspensionCompression(i, T.comp); vc.setWheelSuspensionRelaxation(i, T.relax);
      vc.setWheelMaxSuspensionTravel(i, T.travel); vc.setWheelMaxSuspensionForce(i, T.mass * G * 3.2 * share);
      vc.setWheelFrictionSlip(i, T.slip); vc.setWheelSideFrictionStiffness(i, T.side);
    });
    let nDrive = 0; for (let i = 0; i < nW; i++) if (T.drive >> i & 1) nDrive++;
    const Iroll = T.mass / 12 * ((T.y1 - T.y0) ** 2 + 4 * T.hw * T.hw) * T.rollX, Iyaw = T.mass / 12 * (4 * T.hl * T.hl + 4 * T.hw * T.hw);
    const V = {
      id: ++vehSeq, type, T, body, col, vc, nW, nDrive, connY, Iroll, Iyaw,
      thr: 0, brk: 0, steerIn: 0, hb: false, vs: 1, st: 0, speed: 0, contacts: 0, air: 0, minVy: 0, flipT: 0,
      wE: new Float64Array(nW).fill(NaN), wB: new Float64Array(nW).fill(NaN), wS: new Float64Array(nW).fill(NaN), wF: new Float64Array(nW).fill(NaN),
      prev: new Float64Array(7), cur: new Float64Array(7), pv: { x: 0, y: 0, z: 0 },
      impJ: 0, impMax: 0, impOther: null, landDv: 0, dead: false, spinSign: -1,
      P: { x, y, z, a, pitch: 0, roll: 0, q: { x: 0, y: 0, z: 0, w: 1 }, speed: 0, vy: 0, grounded: false, wheels: T.wheels.map(() => ({ y: T.r, spin: 0, steer: 0 })) },
    };
    readPose(V, V.cur); V.prev.set(V.cur);
    const api = V.api = {
      type, body, get id() { return V.id; },
      setInput(i) { V.thr = clamp(+i.throttle || 0, 0, 1); V.brk = clamp(+i.brake || 0, 0, 1); V.steerIn = clamp(+i.steer || 0, -1, 1); V.hb = !!i.handbrake; V.vs = i.speedScale > 0 ? +i.speedScale : 1; },
      pose: () => vehPose(V),
      teleport(x2, y2, z2, a2 = 0) { _p.x = x2; _p.y = y2 + 0.03; _p.z = z2; body.setTranslation(_p, true); body.setRotation(yawQ(a2, _q), true); _p.x = _p.y = _p.z = 0; body.setLinvel(_p, true); body.setAngvel(_p, true); readPose(V, V.cur); V.prev.set(V.cur); },
      destroy() {
        if (V.dead) return; V.dead = true;
        byHandle.delete(col.handle); world.removeVehicleController(vc); world.removeRigidBody(body);
        const k = vehicles.indexOf(V); if (k >= 0) vehicles.splice(k, 1);
      },
    };
    byHandle.set(col.handle, { kind: 'vehicle', id: V.id, ref: V });
    vehicles.push(V);
    return api;
  }
  function readPose(V, out) {
    V.body.translation(_p); V.body.rotation(_q);
    out[0] = _p.x; out[1] = _p.y; out[2] = _p.z; out[3] = _q.x; out[4] = _q.y; out[5] = _q.z; out[6] = _q.w;
  }
  let alpha = 0;
  function vehPose(V) {
    const P = V.P, a = V.prev, b = V.cur, t = alpha;
    P.x = a[0] + (b[0] - a[0]) * t; P.y = a[1] + (b[1] - a[1]) * t; P.z = a[2] + (b[2] - a[2]) * t;
    const s = a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6] < 0 ? -1 : 1;
    let qx = a[3] + (b[3] * s - a[3]) * t, qy = a[4] + (b[4] * s - a[4]) * t, qz = a[5] + (b[5] * s - a[5]) * t, qw = a[6] + (b[6] * s - a[6]) * t;
    const l = Math.hypot(qx, qy, qz, qw) || 1; P.q.x = qx / l; P.q.y = qy / l; P.q.z = qz / l; P.q.w = qw / l;
    eulerYZX(P.q, _e); P.a = _e.a; P.pitch = _e.pitch; P.roll = _e.roll;
    P.speed = V.speed; P.grounded = V.contacts > 0;
    if (!V.dead) {
      V.body.linvel(_lv); P.vy = _lv.y;
      for (let i = 0; i < V.nW; i++) {
        const w = P.wheels[i], sl = V.vc.wheelSuspensionLength(i);
        w.y = V.connY[i] - (sl == null ? V.T.rest : sl); w.spin = V.spinSign * (V.vc.wheelRotation(i) || 0); w.steer = V.T.steer >> i & 1 ? V.st : 0;
      }
    }
    return P;
  }
  const kSteer = 1 - Math.exp(-12 * H);
  function setW(V, arr, i, v, fn) { if (arr[i] !== v) { arr[i] = v; fn.call(V.vc, i, v); } }
  function vehPre(V) {
    const T = V.T, b = V.body, vc = V.vc;
    b.rotation(_q); b.linvel(_lv); b.angvel(_av);
    const qx = _q.x, qy = _q.y, qz = _q.z, qw = _q.w;
    const fx2 = 1 - 2 * (qy * qy + qz * qz), fy2 = 2 * (qx * qy + qw * qz), fz2 = 2 * (qx * qz - qw * qy);
    const ux = 2 * (qx * qy - qw * qz), uy = 1 - 2 * (qx * qx + qz * qz), uz = 2 * (qy * qz + qw * qx);
    const vf = _lv.x * fx2 + _lv.y * fy2 + _lv.z * fz2; V.speed = vf;
    V.pv.x = _lv.x; V.pv.y = _lv.y; V.pv.z = _lv.z;
    // ground contact (from the previous update), airborne time and landing
    let nc = 0, nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < V.nW; i++) if (vc.wheelIsInContact(i)) { vc.wheelContactNormal(i, _n); nx += _n.x; ny += _n.y; nz += _n.z; nc++; }
    if (nc) { const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; } else { nx = 0; ny = 1; nz = 0; }
    if (nc === 0) { V.air += H; if (_lv.y < V.minVy) V.minVy = _lv.y; }
    else { if (V.air > 0.12 && V.minVy < -4 && -V.minVy > V.landDv) V.landDv = -V.minVy; V.air = 0; V.minVy = 0; }
    V.contacts = nc;
    // steering, engine and brakes
    const target = V.steerIn * T.maxSteer / (1 + Math.abs(vf) * T.steerFall);
    V.st += (target - V.st) * kSteer;
    let F = 0, Bf = 0; const vmax = T.vmax * V.vs;
    if (V.thr > 0) { if (vf < -0.8) Bf = T.brake * V.thr; else F = T.engine * V.thr * clamp((vmax - vf) / (0.2 * T.vmax), 0, 1); }
    if (V.brk > 0) { if (vf > 0.8) Bf = Math.max(Bf, T.brake * V.brk); else if (!(V.thr > 0)) F = -T.engine * 0.7 * V.brk * clamp((vmax * 0.3 + vf) / (0.1 * T.vmax), 0, 1); }
    if (!(V.thr > 0) && !(V.brk > 0)) Bf = T.mass * T.coast;
    if (vf > vmax * 1.08 + 0.5 || vf < -vmax * 0.4 - 0.5) Bf = Math.max(Bf, T.mass * 2.5);
    for (let i = 0; i < V.nW; i++) {
      let eng = T.drive >> i & 1 ? F / V.nDrive : 0, br = Bf / V.nW, slip = T.slip;
      if (V.hb && T.hand >> i & 1) { eng = 0; br = T.hbBrake; slip = T.hbSlip; }
      setW(V, V.wE, i, eng, vc.setWheelEngineForce); setW(V, V.wB, i, br * H, vc.setWheelBrake);
      setW(V, V.wS, i, T.steer >> i & 1 ? V.st : 0, vc.setWheelSteering); setW(V, V.wF, i, slip, vc.setWheelFrictionSlip);
    }
    // stability: self-righting toward the wheel contact normal (world up in the air), roll/pitch rate limit,
    // downforce, handbrake yaw assist, and a reset when stuck on the side or roof
    const ex = uy * nz - uz * ny, ey = uz * nx - ux * nz, ez = ux * ny - uy * nx;
    const wn = _av.x * nx + _av.y * ny + _av.z * nz, wpx = _av.x - nx * wn, wpy = _av.y - ny * wn, wpz = _av.z - nz * wn;
    const ground = nc >= 2, k = ground ? T.up : T.upAir, c = ground ? T.upD : T.upAirD, I = V.Iroll * H;
    let tx = I * (k * ex - c * wpx), ty = I * (k * ey - c * wpy), tz = I * (k * ez - c * wpz);
    if (V.hb && nc && Math.abs(vf) > 2) { const yv = V.steerIn * V.Iyaw * T.yaw * Math.min(1, Math.abs(vf) / 8) * Math.sign(vf) * H; tx += ux * yv; ty += uy * yv; tz += uz * yv; }
    // drift limiter (arcade): past BETA_MAX of slip angle, counter-yaw so a slide stays a slide, not a spin
    if (nc >= 2 && vf > 3) {
      const rx = 2 * (qx * qz + qw * qy), ry = 2 * (qy * qz - qw * qx), rz = 1 - 2 * (qx * qx + qy * qy);
      const vr = _lv.x * rx + _lv.y * ry + _lv.z * rz, beta = Math.atan2(vr, vf), ab = Math.abs(beta);
      if (ab > BETA_MAX) {
        const sg = beta > 0 ? 1 : -1, wy = _av.x * ux + _av.y * uy + _av.z * uz;
        const yv = -sg * V.Iyaw * (BETA_K * (ab - BETA_MAX) + BETA_C * Math.max(0, sg * wy)) * H;
        tx += ux * yv; ty += uy * yv; tz += uz * yv;
      }
    }
    _t.x = tx; _t.y = ty; _t.z = tz; b.applyTorqueImpulse(_t, true);
    const wp = Math.hypot(wpx, wpy, wpz), WMAX = 3.5;
    if (wp > WMAX) { const s = WMAX / wp; _t.x = nx * wn + wpx * s; _t.y = ny * wn + wpy * s; _t.z = nz * wn + wpz * s; b.setAngvel(_t, true); }
    if (nc && T.down) { const d = -T.mass * T.down * Math.min(vf * vf, 900) * H; _t.x = ux * d; _t.y = uy * d; _t.z = uz * d; b.applyImpulse(_t, true); }
    if (uy < 0.25 && Math.hypot(_lv.x, _lv.y, _lv.z) < 1.5) {
      V.flipT += H;
      if (V.flipT > 2) { V.flipT = 0; b.translation(_p); _p.y += 0.8; b.setTranslation(_p, true); b.setRotation(yawQ(Math.atan2(-fz2, fx2), _q), true); _t.x = _t.y = _t.z = 0; b.setLinvel(_t, true); b.setAngvel(_t, true); }
    } else V.flipT = 0;
    vc.updateVehicle(H, R.QueryFilterFlags.EXCLUDE_SENSORS, Q_WHEEL);
  }

  // ================================================================ parked vehicles (fixed until hit hard)
  const parked = new Map(), dynParked = [];
  const PPOSE = { x: 0, y: 0, z: 0, a: 0, pitch: 0, roll: 0, q: { x: 0, y: 0, z: 0, w: 1 }, moving: false };
  function addParked(id, type, x, y, z, a) {
    removeParked(id);
    const T = VEHICLES[type] || VEHICLES.sedan;
    const body = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(x, y, z).setRotation(yawQ(a, _q)).setCcdEnabled(true).setAngularDamping(0.4).setLinearDamping(0.1));
    const col = world.createCollider(chassisDesc(T, true).setCollisionGroups(G_PARKC), body);
    const P = { id, type, T, body, col, dynamic: false, still: 0, pv: { x: 0, y: 0, z: 0 }, mass: T.mass };
    byHandle.set(col.handle, { kind: 'parked', id, ref: P }); parked.set(id, P);
  }
  function removeParked(id) {
    const P = parked.get(id); if (!P) return;
    byHandle.delete(P.col.handle); world.removeRigidBody(P.body); parked.delete(id);
    const k = dynParked.indexOf(P); if (k >= 0) dynParked.splice(k, 1);
  }
  function poseOf(body, out) { body.translation(_p); body.rotation(out.q); out.x = _p.x; out.y = _p.y; out.z = _p.z; eulerYZX(out.q, _e); out.a = _e.a; out.pitch = _e.pitch; out.roll = _e.roll; return out; }
  function parkedPose(id) { const P = parked.get(id); return P ? poseOf(P.body, PPOSE) : null; }
  const parkedAwake = id => !!parked.get(id)?.dynamic;
  function moveParked(id, x, y, z, q) { const P = parked.get(id); if (P && !P.dynamic) { P.body.setTranslation({ x, y, z }, false); P.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, false); } } // co-op: moved by a teammate
  function wakeParked(P, hitter, hitterMass, hv, J) {
    // turn dynamic and share the hitter's momentum along the line of impact (perfectly inelastic, as if it had
    // been dynamic all along: the hitter lost its normal velocity against the fixed body during this step)
    P.body.translation(_p); const px = _p.x, pz = _p.z;
    hitter.translation(_n); let nx = px - _n.x, nz = pz - _n.z; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    const vn = hv.x * nx + hv.z * nz; if (vn < 0.3) return false;
    const m2 = P.mass, u = hitterMass * vn / (hitterMass + m2);
    P.body.setBodyType(R.RigidBodyType.Dynamic, true); P.dynamic = true; P.still = 0; dynParked.push(P);
    hitter.linvel(_lv); _lv.x = hv.x - nx * (vn - u); _lv.z = hv.z - nz * (vn - u); hitter.setLinvel(_lv, true);
    let cx = (px + _n.x) / 2, cy = _p.y + 0.6, cz = (pz + _n.z) / 2;
    world.contactPair(P.col, hitter.collider(0), m => { if (m.numSolverContacts() > 0) { m.solverContactPoint(0, _t); cx = _t.x; cy = _t.y; cz = _t.z; } });
    _t.x = nx * m2 * u; _t.y = 0; _t.z = nz * m2 * u; _n.x = cx; _n.y = cy; _n.z = cz;
    P.body.applyImpulseAtPoint(_t, _n, true);
    return true;
  }

  // ================================================================ props
  const props = new Map(), propList = [], sleepQ = [];
  function addProp(id, kind, x, y, z, a = 0) {
    removeProp(id);
    const k = kind === 1 || kind === 'wbar' || kind === 'barrier' ? 'wbar' : 'cone', m = PROPS[k].mass;
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y, z).setRotation(yawQ(a, _q)).setSleeping(true).setCcdEnabled(true).setLinearDamping(0.3).setAngularDamping(0.6));
    const desc = k === 'cone'
      ? R.ColliderDesc.cylinder(0.36, 0.2).setTranslation(0, 0.36, 0).setMassProperties(m, { x: 0, y: 0.16, z: 0 }, { x: 0.12, y: 0.07, z: 0.12 }, { x: 0, y: 0, z: 0, w: 1 })
      : R.ColliderDesc.cuboid(0.6, 0.4, 0.23).setTranslation(0, 0.4, 0).setMassProperties(m, { x: 0, y: 0.3, z: 0 }, { x: m / 12 * (0.64 + 0.21), y: m / 12 * (1.44 + 0.21), z: m / 12 * (1.44 + 0.64) }, { x: 0, y: 0, z: 0, w: 1 });
    const col = world.createCollider(desc.setFriction(0.6).setRestitution(0.15).setCollisionGroups(G_PROPC), body);
    const P = { id, kind: k, body, col, awake: false, dead: false };
    sleepQ.push(P); // new bodies wake during their first step: put it to sleep right after that step
    byHandle.set(col.handle, { kind: 'prop', id, ref: P }); props.set(id, P); propList.push(P);
  }
  function removeProp(id) {
    const P = props.get(id); if (!P) return;
    byHandle.delete(P.col.handle); world.removeRigidBody(P.body); props.delete(id); P.dead = true;
    const k = propList.indexOf(P); if (k >= 0) { propList[k] = propList[propList.length - 1]; propList.pop(); }
  }

  // ================================================================ contact force events
  function onForce(ev) {
    const J = ev.totalForceMagnitude() * H, A = byHandle.get(ev.collider1()), B = byHandle.get(ev.collider2());
    if (A && A.kind === 'vehicle') vehHit(A.ref, B, J);
    if (B && B.kind === 'vehicle') vehHit(B.ref, A, J);
    if (A && A.kind === 'parked' && !A.ref.dynamic && B) parkedHit(A.ref, B, J);
    if (B && B.kind === 'parked' && !B.ref.dynamic && A) parkedHit(B.ref, A, J);
  }
  function vehHit(V, other, J) { V.impJ += J; if (J > V.impMax) { V.impMax = J; V.impOther = other || null; } }
  function parkedHit(P, other, J) {
    let body, mass, pv;
    if (other.kind === 'vehicle') { body = other.ref.body; mass = other.ref.T.mass; pv = other.ref.pv; }
    else if (other.kind === 'parked' && other.ref.dynamic) { body = other.ref.body; mass = other.ref.mass; pv = other.ref.pv; }
    else return;
    if (J / mass < PARK_DV) return;
    wakeParked(P, body, mass, pv, J);
  }

  // ================================================================ character
  function createCharacter({ x = 0, y = 0, z = 0, r = 0.4, h = 1.75, extra = null } = {}) {
    const hh = Math.max(0.05, h / 2 - r), half = h / 2;
    const LIFT = 0.03; // start clear of the floor: a capsule spawned exactly touching it can pass through
    const col = world.createCollider(R.ColliderDesc.capsule(hh, r).setTranslation(x, y + half + LIFT, z).setCollisionGroups(G_CHARC));
    const cc = world.createCharacterController(0.02);
    cc.setUp({ x: 0, y: 1, z: 0 }); cc.setSlideEnabled(true);
    cc.enableAutostep(0.35, 0.15, false); cc.setMaxSlopeClimbAngle(40 * D2R); cc.setMinSlopeSlideAngle(42 * D2R);
    cc.enableSnapToGround(0.3); cc.setApplyImpulsesToDynamicBodies(true); cc.setCharacterMass(75);
    const S = { x, y, z, grounded: false, vy: 0, fall: 0 }, D = { x: 0, y: 0, z: 0 }, Mv = { x: 0, y: 0, z: 0 }, C = { x, y: y + half + LIFT, z };
    let snap = true, dead = false, ext = extra; const PP = { x: 0, z: 0 };
    const api = {
      collider: col, controller: cc, jumpSpeed: 5.2,
      move(dx, dz, jump, dt) {
        if (dead) return S;
        dt = clamp(dt || 0, 0, 0.1); S.fall = 0;
        if (jump && S.grounded) { S.vy = api.jumpSpeed; S.grounded = false; }
        S.vy += gravity * dt; if (S.vy < -55) S.vy = -55;
        const up = S.vy > 0; if (up === snap) { snap = !up; if (snap) cc.enableSnapToGround(0.3); else cc.disableSnapToGround(); }
        D.x = dx; D.y = S.vy * dt; D.z = dz;
        cc.computeColliderMovement(col, D, R.QueryFilterFlags.EXCLUDE_SENSORS, Q_CHAR);
        cc.computedMovement(Mv);
        const prevFeet = C.y - half;
        C.x += Mv.x; C.y += Mv.y; C.z += Mv.z;
        let g = cc.computedGrounded();
        if (ext) { // non-physics walk surfaces / walls (metro.js stations, stairs, platforms)
          const feet = C.y - half;
          if (ext.collide) { PP.x = C.x; PP.z = C.z; if (ext.collide(PP, r, feet)) { C.x = PP.x; C.z = PP.z; } }
          if (ext.heightAt && S.vy <= 0) { const hE = ext.heightAt(C.x, C.z, Math.max(feet, prevFeet)); if (hE >= feet - 0.3 && hE <= prevFeet + 0.4) { C.y = hE + half; g = true; } }
        }
        col.setTranslation(C);
        if (g && S.vy <= 0) { if (!S.grounded) S.fall = -S.vy; S.vy = 0; }
        else if (up && Mv.y < D.y * 0.5) S.vy = 0; // head bumped
        if (C.y < half - 1) { C.y = half; col.setTranslation(C); S.vy = 0; } // fell through: back onto the ground
        S.grounded = g; S.x = C.x; S.y = C.y - half; S.z = C.z;
        return S;
      },
      setExtra(e) { ext = e; },
      // carried by a moving deck (setKinematicPose): moved by (dx, dy, dz) without collision checks, keeping the fall
      // speed and the grounded state (call it before the deck's pose changes or before the next move)
      shift(dx, dy, dz) { if (dead) return S; C.x += dx; C.y += dy; C.z += dz; col.setTranslation(C); S.x = C.x; S.y = C.y - half; S.z = C.z; return S; },
      teleport(x2, y2, z2) { C.x = x2; C.y = y2 + half + LIFT; C.z = z2; col.setTranslation(C); S.x = x2; S.y = y2; S.z = z2; S.vy = 0; S.grounded = false; },
      position: () => S,
      destroy() { if (dead) return; dead = true; world.removeCharacterController(cc); world.removeCollider(col, false); },
    };
    return api;
  }

  // ================================================================ raycast
  const ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const HIT = { x: 0, y: 0, z: 0, dist: 0, nx: 0, ny: 0, nz: 0, kind: '', id: null };
  function raycast(o, d, maxDist, mask = STATIC | VEH | PARKED | PROP) {
    ray.origin.x = o.x; ray.origin.y = o.y; ray.origin.z = o.z; ray.dir.x = d.x; ray.dir.y = d.y; ray.dir.z = d.z;
    const h = world.castRayAndGetNormal(ray, maxDist, true, undefined, grp(QUERY, mask));
    if (!h) return null;
    const t = h.timeOfImpact, info = byHandle.get(h.collider.handle);
    HIT.x = o.x + d.x * t; HIT.y = o.y + d.y * t; HIT.z = o.z + d.z * t; HIT.dist = t;
    HIT.nx = h.normal.x; HIT.ny = h.normal.y; HIT.nz = h.normal.z; HIT.kind = info ? info.kind : ''; HIT.id = info ? info.id : null;
    return HIT;
  }

  // ================================================================ step
  let acc = 0, lastSub = 0, stepMs = 0, stepMsMax = 0, maxWin = 0, frames = 0, propsAwake = 0;
  function step(dt) {
    const t0 = now();
    acc += clamp(dt || 0, 0, 0.25);
    let n = 0;
    for (const V of vehicles) { V.impJ = 0; V.impMax = 0; V.impOther = null; V.landDv = 0; }
    while (acc >= H && n < maxSubsteps) {
      for (let i = 0; i < vehicles.length; i++) { const V = vehicles[i]; V.prev.set(V.cur); vehPre(V); }
      for (let i = 0; i < dynParked.length; i++) { const P = dynParked[i]; P.body.linvel(_lv); P.pv.x = _lv.x; P.pv.y = _lv.y; P.pv.z = _lv.z; }
      world.step(events);
      events.drainContactForceEvents(onForce);
      if (sleepQ.length) { for (let i = 0; i < sleepQ.length; i++) if (!sleepQ[i].dead) sleepQ[i].body.sleep(); sleepQ.length = 0; }
      for (let i = 0; i < vehicles.length; i++) readPose(vehicles[i], vehicles[i].cur);
      acc -= H; n++;
    }
    if (acc >= H) acc %= H;
    alpha = acc / H; lastSub = n;
    // impacts (one per vehicle per frame)
    for (let i = 0; i < vehicles.length && impactCbs.length; i++) {
      const V = vehicles[i], m = V.T.mass;
      if (V.landDv > 0) emitImpact(V, 'land', null, V.landDv * m, V.landDv);
      else if (V.impJ / m > IMPACT_DV) emitImpact(V, V.impOther ? V.impOther.kind : 'static', V.impOther ? V.impOther.id : null, V.impJ, V.impJ / m);
    }
    // knocked parked vehicles: report, and turn fixed again once settled
    for (let i = dynParked.length - 1; i >= 0; i--) {
      const P = dynParked[i]; P.body.linvel(_lv); P.body.angvel(_av);
      const still = Math.hypot(_lv.x, _lv.y, _lv.z) < 0.08 && Math.hypot(_av.x, _av.y, _av.z) < 0.1;
      P.still = still ? P.still + dt : 0;
      poseOf(P.body, PPOSE); PPOSE.moving = P.still < 1;
      if (!PPOSE.moving) { P.body.setBodyType(R.RigidBodyType.Fixed, false); P.dynamic = false; dynParked.splice(i, 1); }
      for (const cb of parkedCbs) cb(P.id, PPOSE);
    }
    // props: report the awake ones, plus once when they fall asleep
    propsAwake = 0;
    for (let i = 0; i < propList.length; i++) {
      const P = propList[i], awake = !P.body.isSleeping();
      if (awake) propsAwake++;
      if (awake || P.awake) { poseOf(P.body, PPOSE); PPOSE.moving = awake; P.awake = awake; for (const cb of propCbs) cb(P.id, PPOSE); }
    }
    const t1 = now(), ms = t1 - t0;
    stepMs = frames ? stepMs * 0.95 + ms * 0.05 : ms; frames++;
    maxWin = Math.max(maxWin * 0.995, ms); stepMsMax = maxWin;
    if (qi < queue.length) buildMs = work(buildBudgetMs);
  }
  function emitImpact(V, kind, id, J, dv) {
    IMP.veh = V.api; IMP.kind = kind; IMP.id = id; IMP.impulse = J; IMP.dv = dv; IMP.speed = Math.abs(V.speed);
    for (const cb of impactCbs) cb(IMP);
  }

  function stats() {
    let bc = 0; for (const T of tiles.values()) for (const s of T.subs.values()) if (s.built) bc++;
    let rc = 0; for (const c of roadBuilt.values()) if (c) rc++;
    return { substeps: lastSub, stepMs: +stepMs.toFixed(3), stepMsMax: +stepMsMax.toFixed(3), buildMs: +buildMs.toFixed(2),
      bodies: world.bodies.len(), colliders: world.colliders.len(), roadCells: rc, buildingCells: bc, queued: queue.length - qi,
      vehicles: vehicles.length, parked: parked.size, parkedDynamic: dynParked.length, props: props.size, propsAwake, staticTris,
      roadIndexMs: RIDX ? Math.round(RIDX.ms) : null, droppedUnderDecks: RIDX ? RIDX.dropped : null };
  }

  return {
    RAPIER: R, world, GROUPS, VEHICLES,
    step, setRoadArea, flush, addBuildingTile, removeBuildingTile, addBox, removeBox,
    addKinematicBoxes, setKinematicPose, setKinematicEnabled, removeKinematic,
    createVehicle, createCharacter, addParked, removeParked, parkedPose, parkedAwake, moveParked, addProp, removeProp, raycast, stats,
    onImpact: cb => { impactCbs.push(cb); }, onParkedMoved: cb => { parkedCbs.push(cb); }, onPropMoved: cb => { propCbs.push(cb); },
    debug: { world, RAPIER: R, onCell(add, remove) { cellHooks.add = add; cellHooks.remove = remove; }, get index() { return RIDX; } },
  };
}
