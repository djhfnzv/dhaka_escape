// metro.js: Dhaka Metro Rail (MRT Line 6) for Nishi. A double-track viaduct over the avenue medians, single
// round columns with flared heads, ten elevated stations with walkable stairs, concourse and platforms, and
// 6-car trains that run the line on a fixed timetable (and that the player can ride).
//
// No three.js import: THREE is passed in, so the whole build, the lookups and the timetable also run in node
// with a stub. Static geometry is merged per 600 m tile into two meshes (struct + lit) sharing one procedural
// canvas atlas; the lit mesh's emissive map is the same atlas, so glazing, light strips and signs glow at night.
// Trains are 7 InstancedMeshes (cab, mid with pantograph, mid, cab windows, mid windows, headlights, tail lights).
//
// Local frame: everything along the line is placed in (s, o): s = metres along the smoothed centreline,
// o = metres to its left (left of +s is (tz, -tx)). Trains heading +s run on o = +2 (left-hand running).
//
// The OSM line is merged from its two direction ways, smoothed, and shifted sideways (<= 10 m) onto the avenue
// median where OSM has it beside the median. Rail level is 12.5 m, raised (<= 3.5 % grades) wherever a road deck
// would come within 7 m; stations are flat. Columns avoid carriageways, decks, footbridges and buildings.
//
// API
//   createMetroAsync({ THREE, scene, M, roads, insideBuilding, createCanvas, trains = 3 }) => {
//     setVisibleAround(x, z, R),        show tiles whose centre is within R (trains are drawn within R + 400)
//     update(dt, { x, z, y, day, time }),  trains, night lighting (day = main.js dayRaw), the rider; returns null, or a
//                                       safe spot { x, y, z, nameEn, nameBn, pushed: true, msg } when a walker at (x, z, y)
//                                       stands on the track bed in a train's way (see "Track access" below): put them there
//     heightAt(x, z, y = 0),            highest metro walk surface (stairs, landings, concourse, platforms, track bed,
//                                       service stairs) at most 1 m above y, else -Infinity: take Math.max with roads.heightAt.
//     collide(p, r, y = 0),             pushes p {x, z} out of columns, station walls, platform screen doors, the platform
//                                       edge (from the track bed), balustrades, stair sides and solid stair bodies, viaduct
//                                       parapets, service trains (walkers on the track bed); true if pushed.
//                                       Anything wider than r = 0.55 (vehicles) treats whole stair flights as solid.
//     prompt(x, z, y = 0),              { id, text } or null (ids 'metro:board' | 'metro:alight' | 'metro:info')
//     interact(id),                     board: { ride: true, msg, x, y, z }; alight: { ride: false, msg, x, y, z }
//                                       (put the player there); info: { msg }; anything else: null
//     riding(), riderPose(),            pose { x, y (floor), z, heading (vehicle convention), yaw (= heading - PI/2,
//                                       main.js player.yaw convention), dHeading (turn since last update), moving, station,
//                                       halted (the train stands between stations: haltTrain) }
//     cancelRide(),                     drop the rider (death, load); then escapeTrack() finds a platform
//     escapeTrack(x, z, y),             a platform spot { x, y, z, nameEn, nameBn } if (x, z, y) is on the track deck, else null
//                                       (main.js calls it after a load; metro.update no longer does: the track is walkable)
//     skipRing(ring, h),                true for a footprint ([x0, z0, x1, z1, ...], any winding) that a station replaces or the
//                                       viaduct cuts through; fast reject away from the line (for the streaming skipBuilding hook)
//     skipBuildings,                    Set of M.buildings indices that the stations/viaduct replace (OSM station outlines,
//                                       buildings the girder would cut through): main.js should neither draw nor collide them
//     stations,                         [{ x, z, y (platform), nameEn, nameBn, s, platformY, concourseY, railY }]
//     trains,                           live states [{ x, y, z, heading, speed, s, o, f, stopped, station, next, dwellLeft, eta }]
//     trainAt(x, z, r = 4, y),          the train whose body is within r of (x, z) (and near height y if given), else null
//     tiles, stats, materials, debug
//     haltTrain(seconds = 30, x?, z?)   a night event: the running service train nearest (x, z) (default: the last update
//                                       position) that is cruising between stations brakes gently to a stop, waits
//                                       `seconds`, then goes on (the delay is made good by shorter dwells). Returns the
//                                       train state (tr.halted is true while it stands) or null if no train qualifies now.
//     stalled                           the story's stalled train (below); inert stub if the line has no Secretariat/Motijheel
//   }
// stalled: a 6-car set halted mid-span between Bangladesh Secretariat and Motijheel (on the track towards Motijheel), not part
// of the service. Inactive (invisible, no effect at all) until setActive(true) / reset(). While it is shown, service trains
// turn back at Secretariat (a crossover appears there), so that span's track bed is a quiet walkway (escapeTrack leaves it
// alone), reached by the service stairs at Secretariat's far platform end and Motijheel's near one (info().gates).
// It appears once no service train is in the span. metro.update() steps it, carries its lights and its riders' motion.
// Track access: the whole track bed (between the parapets, and between the platforms in the stations) is walkable at
// rail level - 0.25. The platform screen doors stop END_OPEN (8) m short of each platform end, so a walker can step or jump
// off the platform edge there; the platform edge (1.35 m) is a wall seen from the track bed. Beyond each platform end, on
// both sides, a service stair (GATE_RUN 2.7 m long, |o| from SVC_IN 3.5 to the parapet) runs from platform level down to
// the track bed through an opening in the end railing (|o| from PSD to PSD + GATE_W). Service trains are solid to walkers
// on the track bed (pushed out sideways, or off the nose of a standing train), and a train about to run into one (inside
// its body, or less than 1.5 m + 0.6 s ahead of its nose) makes metro.update return a safe spot: the platform on the
// walker's side inside a station (platform ends and service stairs included), else the cess beside that track (|o| 3.92,
// clear of the train). Trains never stop or change for walkers; the stalled train counts too while it is driven.
//     setActive(on), reset()            show it / hide it (normal service returns); reset = halted mid-span, doors jammed, dark
//     available, active, shown, arrived, inCab, doors ('jammed' | 'open')   read-only
//     prompt(x, z, y), interact(id)     { id, text, hint } like metro.prompt: 'metro:stalled:force' (beside a jammed door on the
//                                       walkway side), 'metro:stalled:cab' (inside, at the front cab door), 'metro:stalled:drive'
//                                       (in the cab), 'metro:stalled:exit' (in the cab at Motijheel). interact runs the default
//                                       action (forceDoors / enterCab / exitCab) and returns its result; main.js decides who may.
//     forceDoors()                      opens the walkway-side doors (detrainment steps drop): { doors: 'open', msg } or null
//     enterCab() / exitCab()            { cab: true, x, y, z, yaw, msg } (power on, lights on) / { cab: false, x, y, z, yaw, msg }
//                                       (a spot in the front car); with nobody in the cab the train coasts to a stop
//     setInput(throttle, brake)         0..1 each, read while someone is in the cab
//     cabPose()                         { x, y (eye), z, floorY, yaw, pitch, heading, dYaw, kmh, toStop } for the driver's camera
//     muftiPose()                       { x, y (floor), z, yaw, heading, modelYaw (rotation.y of a +z-facing model, as ai.js) }:
//                                       standing in the second car, facing the walkway-side doors
//     pos(), door(x, z), cab()          story points { x, y, z }: the train's centre (rail level); the deck spot in front of the
//                                       walkway-side door nearest (x, z); the front cab door inside the first car (floor level)
//     carry(x, y, z)                    { dx, dy, dz, dYaw } the train moved a body standing in it during the last update, or null
//     state()                           { active, shown, doors, moving, arrived, x, y, z, s, speed, kmh, toStop, inCab, power, blocking }
//     snapshot(), applySnapshot(snap)   compact state for co-op: the driver's client sends, the others follow
//     info()                            { sMid, sStop, from, to, gates: [{ x, z, y (deck), platformY, station }] }
//     update(dt)                        only for pages that never call metro.update (a no-op right after metro.update)
// Driving: 40 km/h cap, throttle 0.6 m/s2, brake 0.9 m/s2, and train protection that brakes at 0.6 m/s2 so it always stops
// exactly at Motijheel's platform; arriving sets arrived and opens the platform-side doors.
// Pure helpers exported for tests: driveStep(v, s, stop, dt, throttle, brake, opts, out), clampToBoxes(u, d, r, boxes, n, out).
// Buildings: with M.buildings (dhaka.json) the module indexes them itself and ignores the ones it asks main.js to skip
// (call it before main.js deletes M.buildings). Without M.buildings (world/base.json + streamed tiles) it falls back to
// the optional insideBuilding(x, z) for column/stair placement; pass skipRing to the stream's skipBuilding callback.
import { lang, pick, digits } from './i18n.js';

const TAU = Math.PI * 2;
const DS = 4, FT = 600, GC = 32, GMG = 44;                 // centreline sample step, tile size, lookup grid
const DECK_HW = 4.75, PARA_IN = 4.45, DECK_TOP = -0.25, DECK_BOT = -2.0, PARA_TOP = 1.0; // relative to rail top
const TRACK_O = 2.0, GAUGE = 0.7175;
const COL_STEP = 32, MAST_STEP = 50;
const PLAT_H = 1.1, CONC_D = 5.0, SLAB_T = 0.6;            // platform above rail, concourse floor below rail
const LP = 85, LC = 72, WC = 12, WP = 9.6, PSD = 3.65, ROOF_W = 12.8, EAVE = 4.6, RISE = 3.2;
const SLOPE = 0.6, STAIR_HW = 1.9, LAND_HW = 1.8, LAND_S = 64;
const PST_O0 = 5.4, PST_O1 = 8.2, PST_S = 16;
const CAR_L = 19.5, CAR_P = 20, NCAR = 6, BOGIE = 7;
const VMAX = 22, ACC = 0.9, DWELL = 20, TERM_DWELL = 45;
const EYE = 1.7, STEP_OVER = 0.45;
// the stalled train (story): body half-width, interior half-width, train half-length (nose to nose), door half-width,
// detrainment step depth, maintenance-gate gap width and stair run at the platform ends, driving numbers
const HALF_W = 1.47, IN_W = 1.42, HALF_L = 59.9, DOOR_HW = 0.7, RAMP_D = 1.6, GATE_W = 1.0, GATE_RUN = 2.7;
// track access (see the header): screen doors open for the last END_OPEN m of each platform, service stairs from SVC_IN out
// to the parapet, a train's lead zone ahead of its nose (LEAD_0 + speed * LEAD_T), the cess spot beside a track
const END_OPEN = 8, SVC_IN = 3.5, LEAD_0 = 1.5, LEAD_T = 0.6, CESS_O = 3.92;
const ST_VMAX = 40 / 3.6, ST_ACC = 0.6, ST_BRK = 0.9, ST_ATP = 0.6, ST_DRAG = 0.04, HALT_BR = 0.9;

// colours (sRGB hex)
const K = {
  under: 0x5c5955, girder: 0xb4b0a8, girderLo: 0x9c988f, paraTop: 0xc9c5bc, bed: 0x5f5a54, sleeper: 0x9b978f,
  railTop: 0xb2b6ba, railSide: 0x5b5248, col: 0xbcb7ad, colHead: 0xaea99f, bearing: 0x6f6c66, mast: 0x7d848a, wire: 0x26282b,
  floor: 0xd8d3c9, plat: 0xcdc8be, tactile: 0xe3b524, ledge: 0x6c6f73, slabSide: 0xb8b3a9, ceiling: 0x8d8a84,
  facade: 0xa0a6ab, roof: 0x23955a, roofUnder: 0xdfe2df, fascia: 0xb7333b, gable: 0x1c7f4b, truss: 0xe6e9eb, concrete: 0xb9b5ab, stair: 0xb2ada4, riser: 0x8d887f,
  esc: 0x3a3d42, glass: 0x9cc0cc, rail: 0x2c2f33, canopy: 0x23955a, canopyU: 0xd3d8d5, white: 0xffffff, dark: 0x2a2c30,
  trainW: 0xe8ebee, trainS: 0xc7ccd1, red: 0xc61f2e, green: 0x08784a, skirt: 0x4a4e54, bogie: 0x2b2d30, roofT: 0xa9aeb3,
  inFloor: 0x6d7176, inWall: 0xdde1e4, seat: 0x3d6ea8, gangway: 0x55595f, wind: 0x1d2a33, machine: 0x2f6f55,
};

// ------------------------------------------------------------------ small helpers
const s2l = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const colCache = new Map();
function lin(hex) { // sRGB hex -> linear bytes (three treats vertex colours as linear)
  let c = colCache.get(hex);
  if (!c) { c = new Uint8Array([Math.round(s2l((hex >> 16 & 255) / 255) * 255), Math.round(s2l((hex >> 8 & 255) / 255) * 255), Math.round(s2l((hex & 255) / 255) * 255)]); colCache.set(hex, c); }
  return c;
}
function mulberry(a) { return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const gk = (ix, iz) => (ix + 32768) * 65536 + (iz + 32768);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth01 = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
function plen(a) { let L = 0; for (let i = 1; i < a.length; i++) L += Math.hypot(a[i][0] - a[i - 1][0], a[i][1] - a[i - 1][1]); return L; }

// ------------------------------------------------------------------ stalled train: pure helpers (exported for tests)
// One step of the driven train along the line towards `stop` (s increasing): throttle and brake 0..1, a speed cap, and an
// automatic protection curve that brakes gently (atp m/s^2) so the train always comes to rest exactly at `stop`.
// Returns out = { v, s, arrived }.
export function driveStep(v, s, stop, dt, thr, brk, o, out = { v: 0, s: 0, arrived: false }) {
  const vmax = o && o.vmax != null ? o.vmax : ST_VMAX, acc = o && o.acc != null ? o.acc : ST_ACC, br = o && o.brk != null ? o.brk : ST_BRK;
  const atp = o && o.atp != null ? o.atp : ST_ATP, drag = o && o.drag != null ? o.drag : ST_DRAG;
  const a = clamp(thr || 0, 0, 1) * acc - clamp(brk || 0, 0, 1) * br - (v > 0 ? drag : 0);
  v = clamp(v + a * dt, 0, vmax);
  const rem = stop - s, vAllow = Math.sqrt(2 * atp * Math.max(0, rem));
  if (v > vAllow) v = vAllow;
  out.arrived = false;
  if (rem <= 0.03 || (v > 0 && rem - v * dt <= 0.03)) { out.v = 0; out.s = stop; out.arrived = true; return out; }
  out.v = v; out.s = s + v * dt; return out;
}
// Keep a disc of radius r inside a union of axis-aligned boxes B = [u0, u1, d0, d1, ...] (first n numbers): unchanged
// when it fits in one box, else moved to the nearest spot where it fits in some box. out = { u, d }; true if moved.
export function clampToBoxes(u, d, r, B, n, out) {
  let best = Infinity, bu = u, bd = d;
  for (let i = 0; i + 3 < n; i += 4) {
    const u0 = B[i] + r, u1 = B[i + 1] - r, d0 = B[i + 2] + r, d1 = B[i + 3] - r; if (u0 > u1 || d0 > d1) continue;
    const cu = u < u0 ? u0 : u > u1 ? u1 : u, cd = d < d0 ? d0 : d > d1 ? d1 : d, e = (cu - u) * (cu - u) + (cd - d) * (cd - d);
    if (e < best) { best = e; bu = cu; bd = cd; if (e === 0) break; }
  }
  out.u = bu; out.d = bd; return best > 0 && best < Infinity;
}
// What createMetroAsync hands out when there is no stalled train (no line, or the stations are missing).
function stalledStub() {
  return { available: false, active: false, shown: false, arrived: false, inCab: false, doors: 'jammed', setActive() {}, reset() {}, forceDoors: () => null, enterCab: () => null, exitCab: () => null,
    cabPose: () => null, muftiPose: () => null, carry: () => null, setInput() {}, update() {}, prompt: () => null, interact: () => null,
    state: () => ({ active: false, shown: false, doors: 'jammed', moving: false, arrived: false, x: 0, y: 0, z: 0, s: 0, speed: 0, kmh: 0, toStop: 0, inCab: false, power: false, blocking: false }),
    snapshot: () => null, applySnapshot() {}, info: () => null };
}

// ------------------------------------------------------------------ geometry buffer
// position f32, normal i8, colour u8 (linear), uv f32, index u32
class GB {
  constructor(cap = 1024) { this.n = 0; this.m = 0; this.P = new Float32Array(cap * 3); this.N = new Int8Array(cap * 3); this.C = new Uint8Array(cap * 3); this.U = new Float32Array(cap * 2); this.I = new Uint32Array(cap * 2); }
  grow() { const g = A => { const B = new A.constructor(A.length * 2); B.set(A); return B; }; this.P = g(this.P); this.N = g(this.N); this.C = g(this.C); this.U = g(this.U); }
  v(x, y, z, nx, ny, nz, c, u, w) {
    if (this.n * 3 + 3 > this.P.length) this.grow();
    const a = this.n * 3, b = this.n * 2;
    this.P[a] = x; this.P[a + 1] = y; this.P[a + 2] = z;
    this.N[a] = Math.round(nx * 127); this.N[a + 1] = Math.round(ny * 127); this.N[a + 2] = Math.round(nz * 127);
    this.C[a] = c[0]; this.C[a + 1] = c[1]; this.C[a + 2] = c[2]; this.U[b] = u; this.U[b + 1] = w;
    return this.n++;
  }
  t(a, b, c) { if (this.m + 3 > this.I.length) { const B = new Uint32Array(this.I.length * 2); B.set(this.I); this.I = B; } this.I[this.m++] = a; this.I[this.m++] = b; this.I[this.m++] = c; }
}

// ------------------------------------------------------------------ atlas: 4x4 cells of 256 px, then 10+ sign slots
const AW = 1024, AH = 2048, CELL = 256, SLOT0 = 1024;
// board slots share the lower 1024 px: 100 px each for up to 10 stations, thinner when the line has more
const slotH = nst => Math.min(100, Math.floor(1024 / Math.max(10, nst)));
const CI = { white: 0, posterA: 1, posterB: 2, posterC: 3, glazing: 4, perf: 5, trainWin: 6, door: 7, logo: 8, psd: 9, esc: 10, platSign: 11, exitSign: 12, ticket: 13, brick: 14, brickL: 15 };
function cellRect(i) { const x = (i % 4) * CELL, y = Math.floor(i / 4) * CELL; return [(x + 6) / AW, (y + 6) / AH, (x + CELL - 6) / AW, (y + CELL - 6) / AH]; }
function slotRect(k, nst) { const h = slotH(nst), y = SLOT0 + k * h; return [4 / AW, (y + h * 0.03) / AH, (AW - 4) / AW, (y + h * 0.94) / AH]; }
const WR = cellRect(CI.white), WU = (WR[0] + WR[2]) / 2, WV = (WR[1] + WR[3]) / 2;
const UVW = [WU, WV, WU, WV, WU, WV, WU, WV];
// uv for a quad given as (bottom-left, bottom-right, top-right, top-left) as seen from its front
const uvQ = (r, u0 = 0, u1 = 1) => { const a = r[0] + (r[2] - r[0]) * u0, b = r[0] + (r[2] - r[0]) * u1; return [a, r[3], b, r[3], b, r[1], a, r[1]]; };

function drawAtlas(cv, boards) {
  cv.width = AW; cv.height = AH;
  const g = cv.getContext ? cv.getContext('2d') : null; if (!g) return false;
  const R = mulberry(606), rr = (a, b) => a + R() * (b - a);
  const font = (px, w = 700) => `${w} ${px}px "Hind Siliguri", "Baloo Da 2", sans-serif`;
  const fit = (s, x, y, maxW, px, col, w = 700) => { g.font = font(px, w); const m = g.measureText(s).width; if (m > maxW) g.font = font(px * maxW / m, w); g.fillStyle = col; g.fillText(s, x, y); };
  const cell = (i, fn) => { g.save(); g.translate((i % 4) * CELL, Math.floor(i / 4) * CELL); g.beginPath(); g.rect(0, 0, CELL, CELL); g.clip(); g.textAlign = 'center'; g.textBaseline = 'middle'; fn(); g.restore(); };
  const speck = (n, lo, hi, al) => { for (let i = 0; i < n; i++) { const v = rr(lo, hi) | 0; g.fillStyle = `rgba(${v},${v},${v},${al})`; g.fillRect(R() * CELL, R() * CELL, 1 + R() * 2, 1 + R() * 2); } };
  const logo = (cx, cy, r) => { // invented mark: green disc, white ring, two rails and a red sun
    g.fillStyle = '#0a7a4a'; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = r * 0.12; g.beginPath(); g.arc(cx, cy, r * 0.8, 0, TAU); g.stroke();
    g.fillStyle = '#d42a33'; g.beginPath(); g.arc(cx, cy - r * 0.18, r * 0.3, 0, TAU); g.fill();
    g.fillStyle = '#fff'; g.fillRect(cx - r * 0.55, cy + r * 0.22, r * 1.1, r * 0.1); g.fillRect(cx - r * 0.55, cy + r * 0.42, r * 1.1, r * 0.1);
  };
  g.fillStyle = '#fff'; g.fillRect(0, 0, AW, AH);
  cell(CI.posterA, () => {
    g.fillStyle = '#f3d348'; g.fillRect(0, 0, CELL, CELL); g.fillStyle = '#c0262d'; g.fillRect(0, 0, CELL, 70);
    fit('মেধা একাডেমি', 128, 36, 236, 40, '#fff', 800); fit('ভর্তি চলছে', 128, 120, 236, 46, '#1d1d1d', 800);
    fit('এসএসসি · এইচএসসি', 128, 172, 230, 26, '#1d1d1d', 600); fit('০১৭১১-০০০০০০', 128, 220, 230, 28, '#c0262d', 700); speck(900, 80, 200, 0.2);
  });
  cell(CI.posterB, () => {
    g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, CELL, CELL); g.fillStyle = '#1f4e9c'; g.fillRect(0, 186, CELL, 70);
    fit('জরুরি নিয়োগ', 128, 54, 236, 48, '#b3122a', 800); fit('বিক্রয় প্রতিনিধি', 128, 112, 236, 32, '#111', 700);
    fit('বেতন আলোচনা সাপেক্ষে', 128, 152, 236, 24, '#111', 600); fit('যোগাযোগ: মতিঝিল অফিস', 128, 221, 236, 22, '#fff', 600); speck(900, 80, 200, 0.25);
  });
  cell(CI.posterC, () => {
    const gr = g.createLinearGradient(0, 0, 0, CELL); gr.addColorStop(0, '#3a1458'); gr.addColorStop(1, '#a0225a'); g.fillStyle = gr; g.fillRect(0, 0, CELL, CELL);
    g.fillStyle = '#ffd84a'; g.beginPath(); g.arc(128, 70, 42, 0, TAU); g.fill();
    fit('বাউল সন্ধ্যা', 128, 140, 236, 46, '#fff', 800); fit('শুক্রবার সন্ধ্যা ৭টা', 128, 188, 230, 26, '#ffd84a', 700); fit('শিল্পকলা মঞ্চ', 128, 226, 230, 24, '#fff', 600);
  });
  cell(CI.glazing, () => {
    const gr = g.createLinearGradient(0, 0, CELL, CELL); gr.addColorStop(0, '#b9d3dc'); gr.addColorStop(0.5, '#8fb2c0'); gr.addColorStop(1, '#a9c6d1'); g.fillStyle = gr; g.fillRect(0, 0, CELL, CELL);
    g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.moveTo(30, 0); g.lineTo(90, 0); g.lineTo(20, 256); g.lineTo(-40, 256); g.fill();
    g.fillStyle = '#5d666d'; g.fillRect(0, 0, CELL, 10); g.fillRect(0, CELL - 10, CELL, 10); g.fillRect(0, 0, 8, CELL); g.fillRect(CELL - 8, 0, 8, CELL); g.fillRect(124, 0, 8, CELL); g.fillRect(0, 150, CELL, 6);
  });
  cell(CI.perf, () => {
    g.fillStyle = '#a7adb2'; g.fillRect(0, 0, CELL, CELL); g.fillStyle = '#6e757b';
    for (let y = 8; y < CELL; y += 12) for (let x = (y / 12 & 1) * 6 + 6; x < CELL; x += 12) g.fillRect(x, y, 4, 4);
    g.fillStyle = '#7f868c'; g.fillRect(0, 0, 4, CELL); g.fillRect(0, 0, CELL, 3);
  });
  cell(CI.trainWin, () => {
    g.fillStyle = '#566b7c'; g.fillRect(0, 0, CELL, CELL); g.fillStyle = '#8aa0b0'; g.fillRect(0, 0, CELL, 60);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(20, 0, 50, CELL);
    g.fillStyle = '#20262b'; for (let x = 0; x <= CELL; x += 64) g.fillRect(x - 5, 0, 10, CELL); g.fillRect(0, 0, CELL, 8); g.fillRect(0, CELL - 8, CELL, 8);
  });
  cell(CI.door, () => {
    g.fillStyle = '#d5d9dd'; g.fillRect(0, 0, CELL, CELL); g.fillStyle = '#333'; g.fillRect(126, 0, 4, CELL); g.fillRect(0, 0, 6, CELL); g.fillRect(CELL - 6, 0, 6, CELL);
    g.fillStyle = '#3b4c58'; g.fillRect(30, 40, 76, 100); g.fillRect(150, 40, 76, 100); g.fillStyle = '#c61f2e'; g.fillRect(6, 168, 244, 16);
  });
  cell(CI.logo, () => { g.fillStyle = '#fff'; g.fillRect(0, 0, CELL, CELL); logo(128, 128, 110); });
  // the stations' red brick cladding (a 4 m bay: courses of 8 px, joints offset), plain and with a louvred vent
  const brick = () => {
    g.fillStyle = '#b5563d'; g.fillRect(0, 0, CELL, CELL);
    for (let y = 0, r = 0; y < CELL; y += 8, r++) for (let x = (r & 1) * 16 - 16; x < CELL; x += 32) { const v = rr(-14, 14) | 0; g.fillStyle = `rgb(${181 + v},${86 + v * 0.6 | 0},${61 + v * 0.5 | 0})`; g.fillRect(x + 1, y + 1, 30, 6); }
    g.fillStyle = 'rgba(214,196,176,.9)'; for (let y = 0; y < CELL; y += 8) g.fillRect(0, y, CELL, 1.5);
    speck(500, 60, 140, 0.18);
    g.fillStyle = '#9d9a92'; g.fillRect(0, 0, CELL, 6); g.fillRect(0, CELL - 6, CELL, 6); // concrete lintel and sill
  };
  cell(CI.brick, brick);
  cell(CI.brickL, () => {
    brick();
    g.fillStyle = '#8f8c85'; g.fillRect(58, 70, 140, 100); g.fillStyle = '#4b4f53'; g.fillRect(66, 78, 124, 84);
    for (let y = 82; y < 160; y += 10) { g.fillStyle = '#c9ccce'; g.fillRect(66, y, 124, 5); g.fillStyle = '#7d8185'; g.fillRect(66, y + 5, 124, 2); }
  });
  cell(CI.psd, () => {
    g.fillStyle = '#a9c9d4'; g.fillRect(0, 0, CELL, CELL); g.fillStyle = '#596067'; g.fillRect(0, 0, CELL, 14); g.fillRect(0, 0, 10, CELL); g.fillRect(CELL - 10, 0, 10, CELL);
    g.fillStyle = '#e3b524'; g.fillRect(60, 14, 4, CELL); g.fillRect(192, 14, 4, CELL); g.fillStyle = '#fff'; g.fillRect(84, 120, 88, 40);
    fit('সাবধান', 128, 140, 84, 22, '#c61f2e', 800);
  });
  cell(CI.esc, () => { g.fillStyle = '#34373b'; g.fillRect(0, 0, CELL, CELL); g.fillStyle = '#55595e'; for (let x = 0; x < CELL; x += 8) g.fillRect(x, 0, 3, CELL); g.fillStyle = '#e3b524'; g.fillRect(0, 0, 10, CELL); g.fillRect(CELL - 10, 0, 10, CELL); });
  const sign = (i, bg, a, b, arrow) => cell(i, () => {
    g.fillStyle = bg; g.fillRect(0, 0, CELL, CELL); g.save(); g.scale(1, 4); // a 2 m x 0.5 m panel
    fit(a, 128, 22, 200, 28, '#fff', 800); fit(b, 128, 48, 200, 18, '#ffe9a8', 600); g.restore();
    if (arrow) { g.fillStyle = '#fff'; g.beginPath(); g.moveTo(240, 128); g.lineTo(204, 64); g.lineTo(204, 192); g.fill(); }
  });
  sign(CI.platSign, '#0d5236', 'প্ল্যাটফর্ম', 'To platforms', true);
  sign(CI.exitSign, '#1b7a3a', 'বাহির', 'Exit', true);
  cell(CI.ticket, () => {
    g.fillStyle = '#2f6f55'; g.fillRect(0, 0, CELL, CELL); g.fillStyle = '#0f1418'; g.fillRect(40, 30, 176, 110);
    g.fillStyle = '#4fb1d8'; g.fillRect(50, 40, 156, 90); fit('টিকিট', 128, 170, 200, 36, '#fff', 800); fit('Ticket', 128, 210, 200, 24, '#ffe9a8', 600);
  });
  boards.forEach((b, k) => {
    const sh = slotH(boards.length), y0 = SLOT0 + k * sh; g.save(); g.translate(0, y0); g.scale(1, sh / 100); g.textAlign = 'center'; g.textBaseline = 'middle'; // drawn in a 100 px design box
    g.fillStyle = '#f7f7f3'; g.fillRect(0, 0, AW, 97); g.fillStyle = '#0d7a46'; g.fillRect(0, 84, AW, 13); g.fillStyle = '#c61f2e'; g.fillRect(0, 80, AW, 4);
    logo(52, 42, 34); logo(AW - 52, 42, 34);
    fit(b.bn, AW / 2, 32, 820, 46, '#1b1d1f', 700); fit(b.en, AW / 2, 66, 820, 24, '#0d6b3e', 600);
    g.restore();
  });
  return true;
}

// ------------------------------------------------------------------ polyline helpers
// join ways end to end into chains. Longest ways seed first; at each open end the straightest continuation wins
// (turns over 35 degrees are refused), so depot spurs and branches stay separate chains instead of hijacking the line.
function joinChains(ways, tol) {
  const used = new Array(ways.length).fill(false), chains = [], d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const dirAt = (c, end) => { // unit direction leaving the chain at its end (end = 1) or start (end = 0), over ~10 m
    const n = c.length, a = end ? c[n - 1] : c[0]; let b = a;
    for (let k = 1; k < n; k++) { b = end ? c[n - 1 - k] : c[k]; if (d(a, b) > 10) break; }
    const l = d(a, b) || 1; return [(a[0] - b[0]) / l, (a[1] - b[1]) / l];
  };
  const order = ways.map((w, i) => i).sort((a, b) => plen(ways[b]) - plen(ways[a]));
  for (const i of order) {
    if (used[i]) continue; used[i] = true; let c = ways[i].slice();
    for (const end of [1, 0]) for (;;) {
      const p = end ? c[c.length - 1] : c[0], dc = dirAt(c, end); let best = -1, bestCos = Math.cos(35 * Math.PI / 180), bestRev = false;
      for (let j = 0; j < ways.length; j++) {
        if (used[j]) continue; const w = ways[j];
        for (const rev of [false, true]) {
          const q = rev ? w[w.length - 1] : w[0]; if (d(p, q) >= tol) continue;
          const ww = rev ? w.slice().reverse() : w, dw = dirAt(ww, 0), cs = -(dc[0] * dw[0] + dc[1] * dw[1]); // dw points back into the way
          if (cs > bestCos) { bestCos = cs; best = j; bestRev = rev; }
        }
      }
      if (best < 0) break;
      used[best] = true; const w = bestRev ? ways[best].slice().reverse() : ways[best];
      c = end ? c.concat(w.slice(1)) : w.slice(1).reverse().concat(c);
    }
    chains.push(c);
  }
  return chains;
}
function clipChain(c, bx, bz) {
  const inside = p => Math.abs(p[0]) <= bx && Math.abs(p[1]) <= bz;
  const cross = (a, b) => { let lo = 0, hi = 1; const ia = inside(a); for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2, p = [a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m]; if (inside(p) === ia) lo = m; else hi = m; } const m = ia ? lo : hi; return [a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m]; };
  const runs = []; let cur = null;
  for (let i = 0; i < c.length; i++) {
    const p = c[i];
    if (inside(p)) { if (!cur) { cur = []; if (i > 0) cur.push(cross(c[i - 1], p)); } cur.push(p); }
    else if (cur) { cur.push(cross(c[i - 1], p)); runs.push(cur); cur = null; }
  }
  if (cur) runs.push(cur);
  runs.sort((a, b) => plen(b) - plen(a));
  return runs[0] || null;
}
function resample(P, ds) {
  const out = [[P[0][0], P[0][1]]]; let need = ds;
  for (let i = 1; i < P.length; i++) {
    let ax = P[i - 1][0], az = P[i - 1][1]; const bx = P[i][0], bz = P[i][1]; let L = Math.hypot(bx - ax, bz - az);
    while (L >= need) { const t = need / L; ax += (bx - ax) * t; az += (bz - az) * t; out.push([ax, az]); L -= need; need = ds; }
    need -= L;
  }
  return out;
}
function smoothPts(P, W) {
  const n = P.length, out = new Array(n);
  for (let i = 0; i < n; i++) { const k = Math.min(W, i, n - 1 - i); let sx = 0, sz = 0; for (let j = i - k; j <= i + k; j++) { sx += P[j][0]; sz += P[j][1]; } out[i] = [sx / (2 * k + 1), sz / (2 * k + 1)]; }
  return out;
}
function smoothArr(A, W) {
  const n = A.length, out = new Float64Array(n);
  for (let i = 0; i < n; i++) { const k = Math.min(W, i, n - 1 - i); let s = 0; for (let j = i - k; j <= i + k; j++) s += A[j]; out[i] = s / (2 * k + 1); }
  return out;
}
function nearestOn(P, x, z) {
  let bd = Infinity, bx = 0, bz = 0;
  for (let i = 0; i + 1 < P.length; i++) {
    const ax = P[i][0], az = P[i][1], dx = P[i + 1][0] - ax, dz = P[i + 1][1] - az, l2 = dx * dx + dz * dz || 1;
    let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + dx * t, qz = az + dz * t, d = (qx - x) ** 2 + (qz - z) ** 2; if (d < bd) { bd = d; bx = qx; bz = qz; }
  }
  return { x: bx, z: bz, d: Math.sqrt(bd) };
}

// Bangla names for stations whose OSM name has none
const BN = {
  'Agargaon': 'আগারগাঁও', 'Shewrapara': 'শেওড়াপাড়া', 'Kazipara': 'কাজীপাড়া', 'Bijoy Sarani': 'বিজয় সরণি', 'Farmgate': 'ফার্মগেট',
  'Karwan Bazar': 'কারওয়ান বাজার', 'Kawran Bazar': 'কারওয়ান বাজার', 'Shahbagh': 'শাহবাগ', 'Shahbag': 'শাহবাগ', 'Dhaka University': 'ঢাকা বিশ্ববিদ্যালয়',
  'Bangladesh Secretariat': 'বাংলাদেশ সচিবালয়', 'Motijheel': 'মতিঝিল', 'Kamalapur': 'কমলাপুর', 'Mirpur 10': 'মিরপুর ১০', 'Mirpur 11': 'মিরপুর ১১',
  'Pallabi': 'পল্লবী', 'Uttara North': 'উত্তরা উত্তর', 'Uttara Center': 'উত্তরা সেন্টার', 'Uttara South': 'উত্তরা দক্ষিণ',
};
const FIX_EN = { 'Bijoy Sarawni': 'Bijoy Sarani' };

// ================================================================== build
export async function createMetroAsync({ THREE, scene, M, roads, insideBuilding = () => false, createCanvas = () => document.createElement('canvas'), trains: NTRAIN = 3 }) {
  const now = () => (globalThis.performance ? performance.now() : Date.now());
  const doc = globalThis.document;
  if (doc && doc.fonts && doc.fonts.ready) { try { await doc.fonts.ready; } catch (e) { /* fall back to system fonts */ } }
  const T0 = now();
  const tick = () => (doc ? new Promise(r => setTimeout(r, 0)) : null);
  const R = roads || { heightAt: () => 0, nearestRoad: () => null };
  const [HX, HZ] = M.half;
  const BASE = (M.metro && M.metro[0] && M.metro[0].h) || 12.5;
  const stats = { buildMs: 0, lineLength: 0, stations: 0, columns: 0, columnsSkipped: 0, columnsOnCarriageway: 0, maxSpan: 0, maxTurnDegPer4m: 0, minRadius: 0, raisedLength: 0, maxRail: BASE, maxGrade: 0, stairsOffRoad: 0, stairsCompromised: 0, tiles: 0, meshes: 0, triangles: 0, trainTriangles: 0 };

  // ---------------------------------------------------------------- centreline: join ways into the two tracks, merge, smooth
  const ways = (M.metro || []).map(w => {
    const a = []; for (let i = 0; i + 1 < w.pts.length; i += 2) { const x = w.pts[i], z = w.pts[i + 1]; if (!a.length || Math.hypot(x - a[a.length - 1][0], z - a[a.length - 1][1]) > 0.05) a.push([x, z]); }
    return a;
  }).filter(a => a.length >= 2 && plen(a) >= 3); // tiny connector bits are ignored; short track pieces still join
  const chains = joinChains(ways, 1.5).map(c => clipChain(c, HX + 150, HZ + 150)).filter(c => c && plen(c) > 300).sort((a, b) => plen(b) - plen(a));
  const empty = () => ({ skipBuildings: new Set(), skipRing: () => false, escapeTrack: () => null, setVisibleAround() {}, update() {}, heightAt: () => -Infinity, collide: () => false, prompt: () => null, interact: () => null, riding: () => false, riderPose: () => null, cancelRide() {}, stations: [], trains: [], trainAt: () => null, stats, debug: {}, stalled: stalledStub(), haltTrain: () => null });
  if (!chains.length) return empty();
  const A = chains[0];
  let B = null;
  for (let k = 1; k < chains.length && !B; k++) {
    if (plen(chains[k]) < plen(A) * 0.4) continue;
    let sum = 0, cnt = 0; for (let i = 0; i < A.length; i += 4) { sum += nearestOn(chains[k], A[i][0], A[i][1]).d; cnt++; }
    if (sum / cnt < 15) B = chains[k];
  }
  const ra = resample(A, DS);
  let mid = ra.map(([x, z]) => { if (!B) return [x, z]; const q = nearestOn(B, x, z); return q.d < 20 ? [(x + q.x) / 2, (z + q.z) / 2] : [x, z]; });
  for (let pass = 0; pass < 3; pass++) mid = smoothPts(mid, 6);
  const CP0 = resample(mid, DS);
  if (CP0.length < 4) return empty();

  // a polyline sampled every DS metres with tangents and a lookup grid (inserted with a margin: a point query reads one cell)
  function makeLine(P) {
    const n = P.length, CX = new Float64Array(n), CZ = new Float64Array(n), TX = new Float64Array(n), TZ = new Float64Array(n);
    for (let i = 0; i < n; i++) { CX[i] = P[i][0]; CZ[i] = P[i][1]; }
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = CX[b] - CX[a], dz = CZ[b] - CZ[a], l = Math.hypot(dx, dz) || 1; TX[i] = dx / l; TZ[i] = dz / l; }
    const segG = new Map();
    for (let i = 0; i < n - 1; i++) {
      const x0 = Math.min(CX[i], CX[i + 1]) - GMG, x1 = Math.max(CX[i], CX[i + 1]) + GMG, z0 = Math.min(CZ[i], CZ[i + 1]) - GMG, z1 = Math.max(CZ[i], CZ[i + 1]) + GMG;
      for (let a = Math.floor(x0 / GC); a <= Math.floor(x1 / GC); a++) for (let b = Math.floor(z0 / GC); b <= Math.floor(z1 / GC); b++) { const k = gk(a, b); let l = segG.get(k); if (!l) segG.set(k, l = []); l.push(i); }
    }
    const L = { s: 0, o: 0, i: 0, tx: 1, tz: 0 };
    function locate(x, z) {
      const list = segG.get(gk(Math.floor(x / GC), Math.floor(z / GC))); if (!list) return false;
      let best = Infinity, bi = -1, bt = 0;
      for (let q = 0; q < list.length; q++) {
        const i = list[q], ax = CX[i], az = CZ[i], dx = CX[i + 1] - ax, dz = CZ[i + 1] - az, l2 = dx * dx + dz * dz || 1;
        let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = ax + dx * t - x, ez = az + dz * t - z, d = ex * ex + ez * ez; if (d < best) { best = d; bi = i; bt = t; }
      }
      if (bi < 0 || best > GMG * GMG) return false;
      const i = bi, dx = CX[i + 1] - CX[i], dz = CZ[i + 1] - CZ[i], l = Math.hypot(dx, dz) || 1, tx = dx / l, tz = dz / l;
      L.i = i; L.s = (i + bt) * DS; L.tx = tx; L.tz = tz; L.o = (x - CX[i]) * tz - (z - CZ[i]) * tx;
      return true;
    }
    return { n, CX, CZ, TX, TZ, Ltot: (n - 1) * DS, L, locate };
  }

  // buildings near the line (own index: main.js's insideBuilding would include the station outlines it should drop)
  const BB = [], bGrid = new Map(), BCELL = 25, skipB = new Set();
  {
    const near = new Set(); for (const [x, z] of CP0) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) near.add(gk(Math.floor(x / 64) + a, Math.floor(z / 64) + b));
    const blds = M.buildings || [];
    for (let bi = 0; bi < blds.length; bi++) {
      const rec = blds[bi]; if (!rec || rec.length < 7 || !near.has(gk(Math.floor(rec[1] / 64), Math.floor(rec[2] / 64)))) continue;
      const nv = (rec.length - 1) / 2, pts = new Float64Array(nv * 2); let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, cx = 0, cz = 0;
      for (let k = 0; k < nv; k++) { const x = rec[1 + 2 * k], z = rec[2 + 2 * k]; pts[2 * k] = x; pts[2 * k + 1] = z; cx += x; cz += z; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
      const b = { i: bi, h: rec[0], pts, x0, x1, z0, z1, cx: cx / nv, cz: cz / nv }; BB.push(b);
      for (let a = Math.floor(x0 / BCELL); a <= Math.floor(x1 / BCELL); a++) for (let c = Math.floor(z0 / BCELL); c <= Math.floor(z1 / BCELL); c++) { const k = gk(a, c); let l = bGrid.get(k); if (!l) bGrid.set(k, l = []); l.push(b); }
    }
  }
  const inPoly = (x, z, p) => { let ins = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins; } return ins; };
  const bldIn = (x, z) => {
    const l = bGrid.get(gk(Math.floor(x / BCELL), Math.floor(z / BCELL)));
    if (l) for (const b of l) if (!skipB.has(b.i) && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && inPoly(x, z, b.pts)) return true;
    return !M.buildings && insideBuilding(x, z);
  };
  // station outlines from OSM (building=train_station) sit where the stations are drawn: find them on the raw line
  const line0 = makeLine(CP0);
  const stationBoxes = line => { const out = []; for (const rec of M.metroStations || []) if (line.locate(rec[0], rec[1])) out.push(line.L.s); return out; };
  function markStationBuildings(line, sPad, oPad) {
    const S0 = stationBoxes(line);
    for (const b of BB) {
      if (skipB.has(b.i)) continue;
      let inside = 0; const nv = b.pts.length / 2;
      const inBox = (x, z) => line.locate(x, z) && S0.some(s0 => Math.abs(line.L.s - s0) <= LP + sPad) && Math.abs(line.L.o) <= WC + oPad;
      for (let k = 0; k < nv; k++) if (inBox(b.pts[2 * k], b.pts[2 * k + 1])) inside++;
      if (inBox(b.cx, b.cz) || inside >= nv * 0.5) skipB.add(b.i);
    }
    for (const rec of M.metroStations || []) { const l = bGrid.get(gk(Math.floor(rec[0] / BCELL), Math.floor(rec[1] / BCELL))); if (l) for (const b of l) if (inPoly(rec[0], rec[1], b.pts) && b.x1 - b.x0 + b.z1 - b.z0 > 60) skipB.add(b.i); }
  }
  markStationBuildings(line0, 12, 4);

  // OSM puts the line up to ~10 m off the avenue median in places: shift it sideways onto the nearest median
  // (or the nearest clear strip), smoothed over ~150 m, so the single columns stand on the median and not in traffic
  const shift = new Float64Array(line0.n); let shiftRaw = null;
  {
    // cost of each lateral offset (-10..10 m, 0.5 m steps) every 8 m, then the cheapest path that moves <= 0.5 m per 8 m
    const NO = 89, NSt = 41, clr = new Float64Array(NO), carr = new Uint8Array(NO), NM = Math.ceil(line0.n / 2);
    const cost = new Float32Array(NM * NSt);
    for (let m = 0; m < NM; m++) {
      const i = Math.min(line0.n - 1, 2 * m), x0 = line0.CX[i], z0 = line0.CZ[i], nx = line0.TZ[i], nz = -line0.TX[i];
      for (let k = 0; k < NO; k++) {
        const o = -22 + k * 0.5, x = x0 + nx * o, z = z0 + nz * o; carr[k] = 0;
        if (bldIn(x, z) || R.heightAt(x, z, 99) > 0.5) { clr[k] = -1; continue; }
        const r = R.nearestRoad(x, z, 0); clr[k] = !r ? 9 : r.cls === 7 ? 5 : r.dist; if (r && r.cls !== 7 && r.dist < 0.05) carr[k] = 1;
      }
      for (let st = 0; st < NSt; st++) {
        const k = 24 + st, o = -10 + st * 0.5; let c;
        if (clr[k] < 0) c = 8; else if (clr[k] < 0.8) c = carr[k] ? 4 : 3;
        else { let l = false, r = false; for (let d = 1; d <= 24 && !(l && r); d++) { if (k - d >= 0 && carr[k - d]) l = true; if (k + d < NO && carr[k + d]) r = true; } c = l && r ? 0 : 1.5; }
        cost[m * NSt + st] = c + 0.08 * Math.abs(o);
      }
    }
    const Dp = new Float32Array(NM * NSt), back = new Int8Array(NM * NSt), STEP = 0.4;
    for (let st = 0; st < NSt; st++) Dp[st] = cost[st];
    for (let m = 1; m < NM; m++) for (let st = 0; st < NSt; st++) {
      let b = Infinity, bk = 0;
      for (let d = -1; d <= 1; d++) { const q = st + d; if (q < 0 || q >= NSt) continue; const v = Dp[(m - 1) * NSt + q] + STEP * Math.abs(d); if (v < b) { b = v; bk = d; } }
      Dp[m * NSt + st] = cost[m * NSt + st] + b; back[m * NSt + st] = bk;
    }
    let st = 0, bv = Infinity; for (let q = 0; q < NSt; q++) if (Dp[(NM - 1) * NSt + q] < bv) { bv = Dp[(NM - 1) * NSt + q]; st = q; }
    const path = new Float64Array(NM);
    for (let m = NM - 1; m >= 0; m--) { path[m] = -10 + st * 0.5; st += back[m * NSt + st]; }
    for (let i = 0; i < line0.n; i++) { const m = i / 2, a = Math.floor(m), b = Math.min(NM - 1, a + 1); shift[i] = path[a] + (path[b] - path[a]) * (m - a); }
    shiftRaw = Float64Array.from(shift);
    const sm = smoothArr(smoothArr(shift, 6), 6);
    for (let i = 0; i < line0.n; i++) shift[i] = clamp(sm[i], -10, 10);
  }
  stats.maxShift = +Math.max(...Array.from(shift, Math.abs)).toFixed(1);
  const CP = resample(smoothPts(CP0.map(([x, z], i) => [x + line0.TZ[i] * shift[i], z - line0.TX[i] * shift[i]]), 3), DS);
  const LN = makeLine(CP);
  const { n, CX, CZ, TX, TZ, Ltot, L, locate } = LN;
  if (n < 4) return empty();
  stats.lineLength = Math.round(Ltot);
  { let mt = 0; for (let i = 0; i + 1 < n; i++) { const c = TX[i] * TX[i + 1] + TZ[i] * TZ[i + 1]; mt = Math.max(mt, Math.acos(clamp(c, -1, 1))); } stats.maxTurnDegPer4m = +(mt * 180 / Math.PI).toFixed(2); stats.minRadius = Math.round(mt > 1e-6 ? DS / mt : 1e9); }

  const RY = new Float64Array(n).fill(BASE);
  const F = { x: 0, z: 0, tx: 1, tz: 0, nx: 0, nz: -1, y: 0 };
  function frame(s) {
    if (s < 0) s = 0; else if (s > Ltot) s = Ltot;
    let i = Math.floor(s / DS); if (i > n - 2) i = n - 2; const t = s / DS - i;
    F.x = CX[i] + (CX[i + 1] - CX[i]) * t; F.z = CZ[i] + (CZ[i + 1] - CZ[i]) * t;
    let tx = TX[i] + (TX[i + 1] - TX[i]) * t, tz = TZ[i] + (TZ[i + 1] - TZ[i]) * t; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    F.tx = tx; F.tz = tz; F.nx = tz; F.nz = -tx; F.y = RY[i] + (RY[i + 1] - RY[i]) * t;
    return F;
  }
  function ryAt(s) { if (s < 0) s = 0; else if (s > Ltot) s = Ltot; let i = Math.floor(s / DS); if (i > n - 2) i = n - 2; const t = s / DS - i; return RY[i] + (RY[i + 1] - RY[i]) * t; }
  const pt = (s, o, y) => { frame(s); return [F.x + F.nx * o, y, F.z + F.nz * o]; };
  const xz = (s, o) => { frame(s); return [F.x + F.nx * o, F.z + F.nz * o]; };

  // ---------------------------------------------------------------- stations: snap to the line
  const ST = [];
  for (const rec of M.metroStations || []) {
    const [x, z, en0, bn0] = rec; if (!locate(x, z)) continue;
    const en = FIX_EN[en0] || en0, bn = bn0 || BN[en] || BN[en0] || en;
    ST.push({ s0: clamp(L.s, LP + 12, Ltot - LP - 12), en, bn });
  }
  ST.sort((a, b) => a.s0 - b.s0);
  for (let k = ST.length - 1; k > 0; k--) if (ST[k].s0 - ST[k - 1].s0 < 2 * LP + 60) ST.splice(k, 1);
  ST.forEach((st, k) => { st.idx = k; });
  stats.stations = ST.length;
  // the stalled train sits between Bangladesh Secretariat and Motijheel (the terminus). The service stairs at the platform
  // ends facing that span (Secretariat's far end, Motijheel's near end), on the side away from the stalled train's track,
  // are the story's "gates" (info().gates).
  const SEC = ST.findIndex(st => /secretariat/i.test(st.en)), MOT = ST.findIndex(st => /motijheel/i.test(st.en));
  let HAS_STALL = SEC >= 1 && MOT === SEC + 1 && MOT === ST.length - 1;
  const GSG = -1; // gate side (the stalled train runs on o = +TRACK_O, towards Motijheel)

  // ---------------------------------------------------------------- rail level: clear every road deck by 7 m, flat stations, <= 3.5 % grades
  const dk = [];
  const decks = (x, z) => { dk.length = 0; let y = 99; for (let k = 0; k < 6; k++) { const h = R.heightAt(x, z, y); if (!(h > 0.5)) break; dk.push(h); y = h - 2; } return dk; };
  const req = new Float64Array(n).fill(BASE), reqHard = new Float64Array(n).fill(BASE);
  const inStation = s => ST.some(st => Math.abs(s - st.s0) <= LP + 5);
  for (let i = 0; i < n; i++) {
    const s = i * DS, stz = inStation(s), offs = stz ? [-13, -9, -4.5, 0, 4.5, 9, 13] : [-5.6, -2.8, 0, 2.8, 5.6];
    frame(s);
    for (const o of offs) {
      for (const h of decks(F.x + F.nx * o, F.z + F.nz * o)) {
        if (stz) { if (h < BASE + PLAT_H + EAVE + RISE + 1.5) { reqHard[i] = Math.max(reqHard[i], h + 7.9); req[i] = Math.max(req[i], h + 8.3); } }
        else if (h < BASE + 7.7) { reqHard[i] = Math.max(reqHard[i], h + 7.0); req[i] = Math.max(req[i], h + 7.4); }
      }
    }
  }
  const G = 0.035 * DS;
  const tent = q => { const r = Float64Array.from(q); for (let i = 1; i < n; i++) r[i] = Math.max(r[i], r[i - 1] - G); for (let i = n - 2; i >= 0; i--) r[i] = Math.max(r[i], r[i + 1] - G); return r; };
  const stIdxRange = (st, pad) => [Math.max(0, Math.floor((st.s0 - LP - pad) / DS)), Math.min(n - 1, Math.ceil((st.s0 + LP + pad) / DS))];
  let prof = tent(req);
  for (let it = 0; it < 3; it++) {
    for (const st of ST) { const [a, b] = stIdxRange(st, 25); let m = 0; for (let i = a; i <= b; i++) m = Math.max(m, prof[i]); for (let i = a; i <= b; i++) req[i] = Math.max(req[i], m); }
    prof = tent(req);
  }
  prof = smoothArr(smoothArr(prof, 5), 5);
  for (let i = 0; i < n; i++) { RY[i] = Math.max(prof[i], reqHard[i]); if (RY[i] > BASE + 0.05) stats.raisedLength += DS; if (RY[i] > stats.maxRail) stats.maxRail = RY[i]; if (i) stats.maxGrade = Math.max(stats.maxGrade, Math.abs(RY[i] - RY[i - 1]) / DS); }
  stats.maxGrade = +(stats.maxGrade * 100).toFixed(2); stats.maxRail = +stats.maxRail.toFixed(2);
  for (const st of ST) { st.rY = ryAt(st.s0); st.pY = st.rY + PLAT_H; st.cY = st.rY - CONC_D; }
  await tick();

  // buildings the stations replace (OSM station outlines) or the girder / a station would pass through.
  // skipRing(ring, h) answers for one footprint; corridor cells (16 m, within 20 m of the line) reject most at once.
  const CC = 16, corr = new Set();
  for (let i = 0; i < n; i++) for (let a = Math.floor((CX[i] - 20) / CC); a <= Math.floor((CX[i] + 20) / CC); a++) for (let b = Math.floor((CZ[i] - 20) / CC); b <= Math.floor((CZ[i] + 20) / CC); b++) corr.add(gk(a, b));
  const NODES = (M.metroStations || []).map(r => [r[0], r[1]]);
  function skipRing(ring, h = 0) {
    const nv = ring.length >> 1; if (nv < 3) return false;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, cx = 0, cz = 0;
    for (let k = 0; k < nv; k++) { const x = ring[2 * k], z = ring[2 * k + 1]; cx += x; cz += z; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    let near = false;
    for (let a = Math.floor(x0 / CC); a <= Math.floor(x1 / CC) && !near; a++) for (let b = Math.floor(z0 / CC); b <= Math.floor(z1 / CC); b++) if (corr.has(gk(a, b))) { near = true; break; }
    if (!near) return false;
    cx /= nv; cz /= nv;
    // station outline: centroid in a station box, half its corners in it, or it contains the OSM station node
    const inBox = (x, z) => { if (!locate(x, z) || Math.abs(L.o) > WC + 3) return false; for (const st of ST) if (Math.abs(L.s - st.s0) <= LP + 10) return true; return false; };
    if (inBox(cx, cz)) return true;
    let inside = 0; for (let k = 0; k < nv; k++) if (inBox(ring[2 * k], ring[2 * k + 1])) inside++;
    if (inside >= nv * 0.5) return true;
    if (x1 - x0 + z1 - z0 > 60) for (const [px, pz] of NODES) if (px > x0 && px < x1 && pz > z0 && pz < z1 && inPoly(px, pz, ring)) return true;
    // girder / station body: any point of the outline (every 2 m) or its centroid inside the structure and the building tall enough to reach it
    if (h < 6) return false;
    const hits = (x, z) => {
      if (!locate(x, z)) return false; const s = L.s, ao = Math.abs(L.o);
      let st = null; for (const q of ST) if (Math.abs(s - q.s0) <= LP + 1) { st = q; break; }
      return st ? ao <= WC + 0.8 && h > st.cY - 0.8 : ao <= DECK_HW + 0.3 && h > ryAt(s) + DECK_BOT - 0.3;
    };
    if (hits(cx, cz)) return true;
    for (let k = 0; k < nv; k++) {
      const j = k + 1 === nv ? 0 : k + 1, ax = ring[2 * k], az = ring[2 * k + 1], bx = ring[2 * j], bz = ring[2 * j + 1], m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let q = 0; q < m; q++) if (hits(ax + (bx - ax) * q / m, az + (bz - az) * q / m)) return true;
    }
    return false;
  }
  skipB.clear(); // the raw-line station marks only guided the median shift; the final set is exactly what skipRing says
  for (const b of BB) if (skipRing(b.pts, b.h)) skipB.add(b.i);
  stats.skipBuildings = skipB.size;

  // ---------------------------------------------------------------- placement checks
  const onCarriageway = (x, z) => { const r = R.nearestRoad(x, z, 0); return !!(r && r.cls !== 7 && r.dist < 0.05); };
  function columnSpot(x, z, rad, ry, strict = true) {
    if (bldIn(x, z)) return false;
    for (let k = 0; k < 8; k++) {
      const a = k * TAU / 8, px = x + Math.cos(a) * (rad + 0.3), pz = z + Math.sin(a) * (rad + 0.3);
      if (bldIn(px, pz) || R.heightAt(px, pz, 99) > 0.5) return false;
      const qx = x + Math.cos(a) * 2.6, qz = z + Math.sin(a) * 2.6; // flared head: no deck may come near it
      for (const h of decks(qx, qz)) if (h > ry - 7.5) return false;
    }
    if (R.heightAt(x, z, 99) > 0.5) return false;
    if (strict) { const r = R.nearestRoad(x, z, 0); if (r && r.cls !== 7 && r.dist < rad * 0.6) return false; }
    return true;
  }
  const COLS = []; // { x, z, r, bot, top }
  const addCol = (x, z, r, bot, top) => COLS.push({ x, z, r, bot, top });
  const colsAlong = []; // s positions of line supports, for the span report
  const SHIFTS = [0, 2, -2, 4, -4, 6, -6, 8, -8, 10, -10], LATS = [0, 1.2, -1.2, 2.4, -2.4, 3.4, -3.4]; // (sideways up to 3.4 m: still under the 4.75 m deck, and off the road lanes more often)
  // first a spot off the carriageways; with relax, one on a carriageway (never on a deck or in a building)
  function findSpot(s, rad, maxShift, extra, relax) {
    for (const sh of SHIFTS) {
      if (Math.abs(sh) > maxShift) continue; const ss = s + sh; if (ss < 6 || ss > Ltot - 6) continue; if (extra && !extra(ss)) continue;
      const ry = ryAt(ss); for (const lo of LATS) { const [x, z] = xz(ss, lo); if (columnSpot(x, z, rad, ry, true)) return { s: ss, o: lo, x, z }; }
    }
    if (!relax) return null;
    // no clean spot: the one standing least deep in a carriageway (at the road's edge rather than mid-lane)
    const depth = (x, z) => { if (!R.cwAt) return 0; for (const d of [3, 2, 1.5, 1, 0.5, 0, -rad]) if (R.cwAt(x, z, -1, d)) return d + rad; return 0; };
    let best = null;
    for (const sh of SHIFTS) {
      if (Math.abs(sh) > maxShift) continue; const ss = s + sh; if (ss < 6 || ss > Ltot - 6) continue; if (extra && !extra(ss)) continue;
      const ry = ryAt(ss); for (const lo of LATS) { const [x, z] = xz(ss, lo); if (!columnSpot(x, z, rad, ry, false)) continue; const d = depth(x, z) + Math.abs(sh) * 0.02; if (!best || d < best.d) best = { d, s: ss, o: lo, x, z }; }
    }
    if (best) stats.columnsOnCarriageway++;
    return best;
  }
  // street stairs: pick the lateral offset (and, if the default spot is not clean, the landing position and whether
  // the flight descends away from or towards the station centre) that lands the stair on a pavement
  function stairCost(st, sg, sl, d, os) {
    const run = st.cY / SLOPE, sTop = sl + d * LAND_HW, sFoot = sTop + d * run; let bad = 0;
    for (let k = 0; k <= 6; k++) {
      const s = sTop + (sFoot - sTop) * k / 6;
      for (const w of [-STAIR_HW, 0, STAIR_HW]) { const [x, z] = xz(s, sg * (os + w)); if (bldIn(x, z)) bad += 3; if (R.heightAt(x, z, 99) > 0.5) bad += 5; else if (onCarriageway(x, z)) bad += 1; }
    }
    for (const w of [-STAIR_HW, 0, STAIR_HW]) { const [x, z] = xz(sFoot + d * 1.5, sg * (os + w)); if (bldIn(x, z)) bad += 3; }
    for (let o = WC; o <= os + STAIR_HW; o += 1.5) for (const ds of [-LAND_HW, LAND_HW]) { const [x, z] = xz(sl + ds, sg * o); for (const h of decks(x, z)) if (h + 2.6 > st.cY - 0.4) bad += 5; }
    { const [x, z] = xz(sl, sg * os); for (let k = 0; k <= 8; k++) { const a = k * TAU / 8, rr = k === 8 ? 0 : 0.8; if (R.heightAt(x + Math.cos(a) * rr, z + Math.sin(a) * rr, 99) > 0.5) bad += 5; } if (bldIn(x, z)) bad += 3; } // landing support column
    return bad;
  }
  function stairSpot(st, sg, e) {
    let best = null;
    for (const [ls, dd] of [[LAND_S, 1], [58, 1], [52, 1], [LAND_S, -1], [58, -1], [52, -1]]) {
      const sl = st.s0 + e * ls, d = e * dd;
      for (let os = WC + STAIR_HW + 0.3; os <= 27.01; os += 0.5) {
        const bad = stairCost(st, sg, sl, d, os) + (ls !== LAND_S || dd < 0 ? 0.5 : 0);
        if (!best || bad < best.bad) best = { bad, os, sl, d }; if (bad < 1) break;
      }
      if (best.bad < 1) break;
    }
    const run = st.cY / SLOPE, sTop = best.sl + best.d * LAND_HW, sFoot = sTop + best.d * run;
    best.bad = Math.floor(best.bad); if (best.bad === 0) stats.stairsOffRoad++; else stats.stairsCompromised++;
    return { os: best.os, bad: best.bad, sl: best.sl, d: best.d, sTop, sFoot, run };
  }

  // ---------------------------------------------------------------- tiles and emitters
  const tileMap = new Map();
  function tileAt(x, z) { const ix = Math.floor(x / FT), iz = Math.floor(z / FT), k = ix + ',' + iz; let t = tileMap.get(k); if (!t) tileMap.set(k, t = { cx: (ix + 0.5) * FT, cz: (iz + 0.5) * FT, S: new GB(), L: new GB() }); return t; }
  // quad A,B,C,D (points [x,y,z]); uv 8 numbers in A..D order; want = desired normal (winding is flipped to match)
  function quad(g, A, B, C, D, col, uv, want) {
    let ex = B[0] - A[0], ey = B[1] - A[1], ez = B[2] - A[2], fx = C[0] - A[0], fy = C[1] - A[1], fz = C[2] - A[2];
    let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx, l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) { ex = C[0] - A[0]; ey = C[1] - A[1]; ez = C[2] - A[2]; fx = D[0] - A[0]; fy = D[1] - A[1]; fz = D[2] - A[2]; nx = ey * fz - ez * fy; ny = ez * fx - ex * fz; nz = ex * fy - ey * fx; l = Math.hypot(nx, ny, nz); if (l < 1e-9) return; }
    nx /= l; ny /= l; nz /= l;
    const flip = want && nx * want[0] + ny * want[1] + nz * want[2] < 0; if (flip) { nx = -nx; ny = -ny; nz = -nz; }
    const c = lin(col), u = uv || UVW;
    const a = g.v(A[0], A[1], A[2], nx, ny, nz, c, u[0], u[1]), b = g.v(B[0], B[1], B[2], nx, ny, nz, c, u[2], u[3]), cc = g.v(C[0], C[1], C[2], nx, ny, nz, c, u[4], u[5]), d = g.v(D[0], D[1], D[2], nx, ny, nz, c, u[6], u[7]);
    if (flip) { g.t(a, cc, b); g.t(a, d, cc); } else { g.t(a, b, cc); g.t(a, cc, d); }
  }
  function tri(g, A, B, C, col, want) {
    let ex = B[0] - A[0], ey = B[1] - A[1], ez = B[2] - A[2], fx = C[0] - A[0], fy = C[1] - A[1], fz = C[2] - A[2];
    let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx, l = Math.hypot(nx, ny, nz); if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l; const flip = want && nx * want[0] + ny * want[1] + nz * want[2] < 0; if (flip) { nx = -nx; ny = -ny; nz = -nz; }
    const c = lin(col), a = g.v(A[0], A[1], A[2], nx, ny, nz, c, WU, WV), b = g.v(B[0], B[1], B[2], nx, ny, nz, c, WU, WV), d = g.v(C[0], C[1], C[2], nx, ny, nz, c, WU, WV);
    if (flip) g.t(a, d, b); else g.t(a, b, d);
  }
  // sweep a cross-section (flat [o0,y0, o1,y1, ...], counter-clockwise in the (o right, y up) plane) along s.
  // y is relative to the rail level unless opts.abs. Each piece goes into the tile under its midpoint, or opts.tile.
  function sweep(sA, sB, prof, cols, opts = {}) {
    const np = prof.length / 2, ne = opts.open ? np - 1 : np, step = opts.step || 8;
    let a = sA;
    while (a < sB - 1e-6) {
      let b = Math.min(sB, (Math.floor(a / step + 1e-9) + 1) * step); if (b - a < 0.05 && b < sB) b = Math.min(sB, b + step);
      frame((a + b) / 2); const mnx = F.nx, mnz = F.nz, T = opts.tile || tileAt(F.x, F.z), g = opts.lit ? T.L : T.S;
      frame(a); const ax = F.x, az = F.z, anx = F.nx, anz = F.nz, ay = opts.abs ? 0 : F.y;
      frame(b); const bx = F.x, bz = F.z, bnx = F.nx, bnz = F.nz, by = opts.abs ? 0 : F.y;
      for (let e = 0; e < ne; e++) {
        const p = e, q = (e + 1) % np, po = prof[2 * p], py = prof[2 * p + 1], qo = prof[2 * q], qy = prof[2 * q + 1];
        const dO = qo - po, dY = qy - py;
        quad(g, [ax + anx * po, ay + py, az + anz * po], [ax + anx * qo, ay + qy, az + anz * qo], [bx + bnx * qo, by + qy, bz + bnz * qo], [bx + bnx * po, by + py, bz + bnz * po],
          cols[e % cols.length], null, [dY * mnx, -dO, dY * mnz]);
      }
      a = b;
    }
  }
  // flat panel along s at offset o, facing +N (face = 1) or -N (face = -1); texture runs left to right as seen from the front
  function longPanel(g, sA, sB, o, y0, y1, face, col, rect, step = 4) {
    let a = sA;
    while (a < sB - 1e-6) {
      const b = Math.min(sB, a + step);
      const ua = face > 0 ? (sB - a) / (sB - sA) : (a - sA) / (sB - sA), ub = face > 0 ? (sB - b) / (sB - sA) : (b - sA) / (sB - sA);
      frame(a); const ax = F.x + F.nx * o, az = F.z + F.nz * o; frame((a + b) / 2); const want = [F.nx * face, 0, F.nz * face]; frame(b); const bx = F.x + F.nx * o, bz = F.z + F.nz * o;
      let uv = UVW;
      if (rect) { const u0 = rect[0] + (rect[2] - rect[0]) * ua, u1 = rect[0] + (rect[2] - rect[0]) * ub; uv = [u0, rect[3], u1, rect[3], u1, rect[1], u0, rect[1]]; }
      quad(g, [ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], col, uv, want);
      a = b;
    }
  }
  // repeated panels: one texture cell per bay
  function bays(g, sA, sB, o, y0, y1, face, col, rect, bay = 4) { const nb = Math.max(1, Math.round((sB - sA) / bay)), w = (sB - sA) / nb; for (let k = 0; k < nb; k++) longPanel(g, sA + k * w, sA + (k + 1) * w, o, y0, y1, face, col, rect, w + 1); }
  // free-standing vertical panel at world (cx, cz) facing (nx, nz), texture upright
  function vpanel(g, cx, cz, nx, nz, w, y0, y1, col, rect) {
    const rx = nz, rz = -nx, hw = w / 2;
    quad(g, [cx - rx * hw, y0, cz - rz * hw], [cx + rx * hw, y0, cz + rz * hw], [cx + rx * hw, y1, cz + rz * hw], [cx - rx * hw, y1, cz - rz * hw], col, rect ? uvQ(rect) : null, [nx, 0, nz]);
  }
  // quad across the line at s (facing +T if face > 0) between offsets oa..ob and heights y0..y1
  function capQuad(g, s, oa, ob, y0, y1, face, col, rect) {
    frame(s); const want = [F.tx * face, 0, F.tz * face];
    const A = [F.x + F.nx * oa, y0, F.z + F.nz * oa], B = [F.x + F.nx * ob, y0, F.z + F.nz * ob], C = [F.x + F.nx * ob, y1, F.z + F.nz * ob], D = [F.x + F.nx * oa, y1, F.z + F.nz * oa];
    // a viewer facing this quad (looking along -face*T) has +N * face on the right
    let uv = null; if (rect) uv = (face > 0) === (oa < ob) ? uvQ(rect) : uvQ(rect, 1, 0);
    quad(g, A, B, C, D, col, uv, want);
  }
  // convex polygon across the line at s ([o, y] pairs), facing +T if face > 0
  function capPoly(g, s, poly, face, col) {
    frame(s); const want = [F.tx * face, 0, F.tz * face], P = []; for (let k = 0; k < poly.length; k += 2) P.push([F.x + F.nx * poly[k], poly[k + 1], F.z + F.nz * poly[k]]);
    for (let k = 1; k + 1 < P.length; k++) tri(g, P[0], P[k], P[k + 1], col, want);
  }
  // box in the line frame at s: centre offset o, half-length hl along T, half-width hw along N, y0..y1 (absolute)
  function obox(g, s, o, hl, hw, y0, y1, col, faces = 61) { // faces: 1 top, 2 bottom, 4 +T, 8 -T, 16 +N, 32 -N
    frame(s); const tx = F.tx, tz = F.tz, nx = F.nx, nz = F.nz, cx = F.x + nx * o, cz = F.z + nz * o;
    const p = (i, j, y) => [cx + tx * hl * i + nx * hw * j, y, cz + tz * hl * i + nz * hw * j];
    if (faces & 1) quad(g, p(-1, -1, y1), p(1, -1, y1), p(1, 1, y1), p(-1, 1, y1), col, null, [0, 1, 0]);
    if (faces & 2) quad(g, p(-1, -1, y0), p(1, -1, y0), p(1, 1, y0), p(-1, 1, y0), col, null, [0, -1, 0]);
    if (faces & 4) quad(g, p(1, -1, y0), p(1, 1, y0), p(1, 1, y1), p(1, -1, y1), col, null, [tx, 0, tz]);
    if (faces & 8) quad(g, p(-1, -1, y0), p(-1, 1, y0), p(-1, 1, y1), p(-1, -1, y1), col, null, [-tx, 0, -tz]);
    if (faces & 16) quad(g, p(-1, 1, y0), p(1, 1, y0), p(1, 1, y1), p(-1, 1, y1), col, null, [nx, 0, nz]);
    if (faces & 32) quad(g, p(-1, -1, y0), p(1, -1, y0), p(1, -1, y1), p(-1, -1, y1), col, null, [-nx, 0, -nz]);
  }
  // elliptic prism / frustum: radius a along (ux, uz), b across; radii go from (a0, b0) at y0 to (a1, b1) at y1
  function prism(g, x, z, ux, uz, a0, b0, a1, b1, y0, y1, sides, col, top) {
    const vx = uz, vz = -ux;
    const p = (th, a, b, y) => { const c = Math.cos(th), s = Math.sin(th); return [x + ux * a * c + vx * b * s, y, z + uz * a * c + vz * b * s]; };
    for (let k = 0; k < sides; k++) {
      const t0 = k * TAU / sides, t1 = (k + 1) * TAU / sides, tm = (t0 + t1) / 2, c = Math.cos(tm), s = Math.sin(tm);
      const wx = ux * c / Math.max(a0, a1) + vx * s / Math.max(b0, b1), wz = uz * c / Math.max(a0, a1) + vz * s / Math.max(b0, b1);
      quad(g, p(t0, a0, b0, y0), p(t1, a0, b0, y0), p(t1, a1, b1, y1), p(t0, a1, b1, y1), col, null, [wx, 0, wz]);
    }
    if (top) for (let k = 1; k + 1 < sides; k++) tri(g, p(0, a1, b1, y1), p(k * TAU / sides, a1, b1, y1), p((k + 1) * TAU / sides, a1, b1, y1), col, [0, 1, 0]);
  }
  // thin box between two points (wires, arms, braces)
  function beam(g, P0, P1, w, h, col) {
    let dx = P1[0] - P0[0], dy = P1[1] - P0[1], dz = P1[2] - P0[2]; const l = Math.hypot(dx, dy, dz); if (l < 1e-6) return; dx /= l; dy /= l; dz /= l;
    let sx = dz, sy = 0, sz = -dx, sl = Math.hypot(sx, sz); if (sl < 1e-3) { sx = 1; sz = 0; sl = 1; } sx /= sl; sz /= sl; // side = d x up
    const ux = sy * dz - sz * dy, uy = sz * dx - sx * dz, uz = sx * dy - sy * dx;          // up' = side x d
    const c = (P, i, j) => [P[0] + sx * w / 2 * i + ux * h / 2 * j, P[1] + sy * w / 2 * i + uy * h / 2 * j, P[2] + sz * w / 2 * i + uz * h / 2 * j];
    quad(g, c(P0, 1, -1), c(P1, 1, -1), c(P1, 1, 1), c(P0, 1, 1), col, null, [sx, sy, sz]);
    quad(g, c(P0, -1, -1), c(P1, -1, -1), c(P1, -1, 1), c(P0, -1, 1), col, null, [-sx, -sy, -sz]);
    quad(g, c(P0, -1, 1), c(P1, -1, 1), c(P1, 1, 1), c(P0, 1, 1), col, null, [ux, uy, uz]);
    quad(g, c(P0, -1, -1), c(P1, -1, -1), c(P1, 1, -1), c(P0, 1, -1), col, null, [-ux, -uy, -uz]);
  }
  const rnd = mulberry(6106);

  // ---------------------------------------------------------------- stations: layout, walk surfaces, walls
  for (const st of ST) {
    const { s0, rY, pY, cY } = st;
    st.surf = []; st.walls = []; st.ramps = []; st.stairs = []; st.pstairs = [];
    const surf = (sa, sb, oa, ob, ha, hb) => { if (sa > sb) { [sa, sb] = [sb, sa]; [ha, hb] = [hb, ha]; } if (oa > ob) [oa, ob] = [ob, oa]; st.surf.push({ sa, sb, oa, ob, ha, hb }); };
    const wall = (sa, oa, sb, ob, y0, y1, y0b = y0, y1b = y1) => st.walls.push({ sa, oa, sb, ob, y0a: y0, y1a: y1, y0b, y1b });
    const ramp = (sa, sb, oa, ob, ha, hb, base) => { if (sa > sb) { [sa, sb] = [sb, sa]; [ha, hb] = [hb, ha]; } if (oa > ob) [oa, ob] = [ob, oa]; st.ramps.push({ sa, sb, oa, ob, ha, hb, base }); };
    // street stairs (two per side, one near each end), chosen before the walls so the facade has openings
    for (const sg of [-1, 1]) for (const e of [-1, 1]) { const sp = stairSpot(st, sg, e); st.stairs.push(Object.assign(sp, { sg, e })); }
    const runP = (pY - cY) / SLOPE;
    for (const sg of [-1, 1]) for (const e of [-1, 1]) st.pstairs.push({ sg, e, sFoot: s0 + e * PST_S, sTop: s0 + e * (PST_S + runP), oa: sg * PST_O0, ob: sg * PST_O1 });
    // concourse
    surf(s0 - LC, s0 + LC, -WC, WC, cY, cY);
    wall(s0 - LC, -WC, s0 - LC, WC, cY, cY + 3); wall(s0 + LC, -WC, s0 + LC, WC, cY, cY + 3);
    for (const sg of [-1, 1]) {
      const cuts = st.stairs.filter(t => t.sg === sg).map(t => t.sl).sort((a, b) => a - b);
      let a = s0 - LC; for (const c of cuts) { wall(a, sg * WC, c - LAND_HW, sg * WC, cY, cY + 3); a = c + LAND_HW; } wall(a, sg * WC, s0 + LC, sg * WC, cY, cY + 3);
    }
    // platforms with stair holes
    for (const sg of [-1, 1]) {
      const holes = st.pstairs.filter(p => p.sg === sg).map(p => [Math.min(p.sFoot, p.sTop), Math.max(p.sFoot, p.sTop)]).sort((a, b) => a[0] - b[0]);
      let a = s0 - LP;
      for (const [h0, h1] of holes) { surf(a, h0, sg * PSD, sg * WP, pY, pY); surf(h0, h1, sg * PSD, sg * PST_O0, pY, pY); surf(h0, h1, sg * PST_O1, sg * WP, pY, pY); a = h1; }
      surf(a, s0 + LP, sg * PSD, sg * WP, pY, pY);
      wall(s0 - LP + END_OPEN, sg * PSD, s0 + LP - END_OPEN, sg * PSD, pY, pY + 1.6); // platform screen doors (open at the ends)
      st.walls[st.walls.length - 1].psd = true;
      wall(s0 - LP, sg * PSD, s0 + LP, sg * PSD, rY + DECK_TOP, pY);  // the platform edge, a wall to walkers on the track bed
      wall(s0 - LP, sg * WP, s0 + LP, sg * WP, pY, pY + 1.1);        // outer balustrade
      for (const f of [-1, 1]) wall(s0 + f * LP, sg * (PSD + GATE_W), s0 + f * LP, sg * WP, pY, pY + 1.1); // end railings, open onto the service stairs
    }
    for (const p of st.pstairs) {
      surf(p.sFoot, p.sTop, p.oa, p.ob, cY, pY);
      ramp(p.sFoot, p.sTop, p.oa, p.ob, cY, pY, cY);
      for (const o of [p.oa, p.ob]) { wall(p.sFoot, o, p.sTop, o, cY - 0.1, cY + 1.0, pY - 0.1, pY + 1.0); wall(p.sFoot, o, p.sTop, o, pY, pY + 1.1); }
      wall(p.sFoot, p.oa, p.sFoot, p.ob, pY, pY + 1.1);
    }
    for (const t of st.stairs) {
      const { sg, d, sl, sTop, sFoot, os } = t, oIn = sg * (os - STAIR_HW), oOut = sg * (os + STAIR_HW);
      surf(sl - LAND_HW, sl + LAND_HW, sg * (WC - 0.5), oOut, cY, cY);
      surf(sTop, sFoot, oIn, oOut, cY, 0);
      ramp(sTop, sFoot, oIn, oOut, cY, 0, 0);
      wall(sl - d * LAND_HW, sg * WC, sl - d * LAND_HW, oOut, cY, cY + 1.1);   // landing: side away from the stair
      if (Math.abs(oIn) > WC + 0.05) wall(sl + d * LAND_HW, sg * WC, sl + d * LAND_HW, oIn, cY, cY + 1.1);
      wall(sl - LAND_HW, oOut, sl + LAND_HW, oOut, cY, cY + 1.1);                // landing: far end
      for (const o of [oIn, oOut]) wall(sTop, o, sFoot, o, cY - 0.1, cY + 1.0, -0.1, 1.0);
    }
    let lo = Infinity, hi = -Infinity;
    for (const q of st.surf) { lo = Math.min(lo, q.sa); hi = Math.max(hi, q.sb); }
    st.sMin = Math.min(lo, s0 - LP - 6) - 2; st.sMax = Math.max(hi, s0 + LP + 6) + 2;
  }
  const STI = new Int16Array(n).fill(-1);
  for (const st of ST) for (let i = Math.max(0, Math.floor(st.sMin / DS)); i <= Math.min(n - 1, Math.ceil(st.sMax / DS)); i++) STI[i] = st.idx;
  const stationOfS = s => { const i = Math.floor(s / DS); return i >= 0 && i < n && STI[i] >= 0 ? ST[STI[i]] : null; };
  const inPlatformZone = s => { const st = stationOfS(s); return st && s > st.s0 - LP && s < st.s0 + LP ? st : null; };
  await tick();

  // ---------------------------------------------------------------- viaduct: U-girder, track bed, rails, sleepers
  const UPROF = [-3.2, DECK_BOT, 3.2, DECK_BOT, DECK_HW, -0.6, DECK_HW, PARA_TOP, PARA_IN, PARA_TOP, PARA_IN, DECK_TOP, -PARA_IN, DECK_TOP, -PARA_IN, PARA_TOP, -DECK_HW, PARA_TOP, -DECK_HW, -0.6];
  const UCOL = [K.under, K.girderLo, K.girder, K.paraTop, K.girder, K.bed, K.girder, K.paraTop, K.girder, K.girderLo];
  const SPROF = [-PSD, DECK_BOT, PSD, DECK_BOT, PSD, DECK_TOP, -PSD, DECK_TOP];
  const SCOL = [K.under, K.girder, K.bed, K.girder];
  const cuts = ST.map(st => [st.s0 - LP, st.s0 + LP]);
  { let a = 0; for (const [c0, c1] of cuts) { sweep(a, c0, UPROF, UCOL); a = c1; } sweep(a, Ltot, UPROF, UCOL); }
  for (const [c0, c1] of cuts) {
    sweep(c0, c1, SPROF, SCOL);
    for (const [s, face] of [[c0, 1], [c1, -1]]) { // girder ends against the station
      const T = tileAt(...xz(s, 0)), ry = ryAt(s);
      capPoly(T.S, s, [-3.2, ry + DECK_BOT, 3.2, ry + DECK_BOT, DECK_HW, ry - 0.6, DECK_HW, ry + DECK_TOP, -DECK_HW, ry + DECK_TOP, -DECK_HW, ry - 0.6], face, K.girder);
      for (const sg of [-1, 1]) capQuad(T.S, s, sg * PARA_IN, sg * DECK_HW, ry + DECK_TOP, ry + PARA_TOP, face, K.girder);
    }
  }
  for (const ot of [-TRACK_O, TRACK_O]) for (const d of [-GAUGE, GAUGE]) { const o = ot + d; sweep(0, Ltot, [o + 0.036, -0.17, o + 0.036, 0, o - 0.036, 0, o - 0.036, -0.17], [K.railSide, K.railTop, K.railSide], { open: true, step: 8 }); }
  for (let s = 0.6; s < Ltot; s += 1.25) {
    frame(s); const T = tileAt(F.x, F.z), y = F.y - 0.13;
    for (const ot of [-TRACK_O, TRACK_O]) obox(T.S, s, ot, 0.12, 1.25, y - 0.1, y, K.sleeper, 1);
  }
  // terminus crossovers (scissor-free: arriving trains swap tracks just before the last platform)
  const nS = ST.length;
  const XK = nS ? [ST[0].s0 + LP + 15, ST[0].s0 + LP + 75] : [0, 0];
  const XM = nS ? [ST[nS - 1].s0 - LP - 75, ST[nS - 1].s0 - LP - 15] : [0, 0];
  const crossK = s => -TRACK_O + 2 * TRACK_O * smooth01((XK[1] - s) / (XK[1] - XK[0]));  // +2 near Kazipara end, -2 beyond
  const crossM = s => TRACK_O - 2 * TRACK_O * smooth01((s - XM[0]) / (XM[1] - XM[0]));   // +2 before, -2 near the far terminus
  if (nS >= 2) for (const [x0, x1, fn] of [[XK[0], XK[1], crossK], [XM[0], XM[1], crossM]]) {
    for (let s = x0; s < x1 - 1e-6; s += 2) {
      const sb = Math.min(x1, s + 2); frame((s + sb) / 2); const T = tileAt(F.x, F.z);
      for (const d of [-GAUGE, GAUGE]) {
        const oa = fn(s) + d, ob = fn(sb) + d, ya = ryAt(s) + 0.005, yb = ryAt(sb) + 0.005;
        const A0 = pt(s, oa - 0.036, ya), A1 = pt(s, oa + 0.036, ya), B1 = pt(sb, ob + 0.036, yb), B0 = pt(sb, ob - 0.036, yb);
        quad(T.S, A0, A1, B1, B0, K.railTop, null, [0, 1, 0]);
        quad(T.S, pt(s, oa - 0.036, ya - 0.17), A0, B0, pt(sb, ob - 0.036, yb - 0.17), K.railSide, null, null);
        quad(T.S, pt(s, oa + 0.036, ya - 0.17), A1, B1, pt(sb, ob + 0.036, yb - 0.17), K.railSide, null, null);
      }
    }
  }

  // ---------------------------------------------------------------- catenary: masts every 50 m (not in stations), contact + messenger wires
  for (let s = MAST_STEP / 2; s < Ltot - 2; s += MAST_STEP) {
    if (inPlatformZone(s) || stationOfS(s) && Math.abs(s - stationOfS(s).s0) < LP + 3) continue;
    frame(s); const T = tileAt(F.x, F.z), ry = F.y;
    for (const sg of [-1, 1]) {
      const om = sg * (DECK_HW - 0.15);
      obox(T.S, s, om, 0.14, 0.14, ry + PARA_TOP, ry + 6.5, K.mast, 61);
      beam(T.S, pt(s, om, ry + 6.25), pt(s, sg * 1.5, ry + 6.25), 0.12, 0.12, K.mast);
      beam(T.S, pt(s, om, ry + 5.3), pt(s, sg * 2.1, ry + 6.2), 0.08, 0.08, K.mast);
      beam(T.S, pt(s, sg * TRACK_O, ry + 6.2), pt(s, sg * TRACK_O, ry + 5.12), 0.05, 0.05, K.mast);
    }
  }
  for (let s = 0; s < Ltot - 1e-6; s += 25) {
    const sb = Math.min(Ltot, s + 25); frame((s + sb) / 2); const T = tileAt(F.x, F.z), ya = ryAt(s), yb = ryAt(sb);
    for (const ot of [-TRACK_O, TRACK_O]) {
      beam(T.S, pt(s, ot, ya + 5.15), pt(sb, ot, yb + 5.15), 0.04, 0.04, K.wire);
      beam(T.S, pt(s, ot, ya + 6.05), pt(sb, ot, yb + 6.05), 0.04, 0.04, K.wire);
      if (inPlatformZone(s)) beam(T.S, pt(s, ot, ya + 6.05), pt(s, ot, ya + 8.6), 0.04, 0.04, K.wire); // droppers to the roof
    }
  }
  await tick();

  // ---------------------------------------------------------------- columns along the viaduct
  const POSTERS = [CI.posterA, CI.posterB, CI.posterC].map(cellRect);
  let lastCol = -1e9;
  for (let s = 16; s < Ltot - 6; s += COL_STEP) {
    const st = stationOfS(s); if (st && Math.abs(s - st.s0) < LP + 6) { lastCol = st.s0 + LP; continue; }
    const near = ST.find(q => Math.abs(s - q.s0) < LP + 6 + 10);
    const sp = findSpot(s, 1.0, near ? 4 : 10, null, s - lastCol > 60);
    if (!sp || (near && Math.abs(sp.s - near.s0) < LP + 6)) { stats.columnsSkipped++; continue; }
    const ry = ryAt(sp.s); frame(sp.s); const tx = F.tx, tz = F.tz, nx = F.nx, nz = F.nz, T = tileAt(sp.x, sp.z), g = T.S;
    const yTop = ry + DECK_BOT, yCap = yTop - 0.55, yFl = yCap - 3.4;
    prism(g, sp.x, sp.z, tx, tz, 1.0, 0.8, 1.0, 0.8, 0, yFl, 12, K.col, false);
    prism(g, sp.x, sp.z, tx, tz, 1.0, 0.8, 1.25, 3.2, yFl, yCap, 12, K.colHead, true);
    obox(g, sp.s, sp.o, 1.25, 3.3, yCap, yTop, K.bearing, 63);
    if (rnd() < 0.45) for (const sg of [-1, 1]) { if (rnd() < 0.3) continue; const c = POSTERS[Math.floor(rnd() * 3)], h = 1.8 + rnd() * 0.5; vpanel(g, sp.x + nx * sg * 0.83, sp.z + nz * sg * 0.83, nx * sg, nz * sg, 0.95, h, h + 1.25, K.white, c); }
    addCol(sp.x, sp.z, 0.95, 0, yTop); colsAlong.push(sp.s); lastCol = sp.s;
  }

  // ---------------------------------------------------------------- stations: geometry
  const GLZ = cellRect(CI.glazing), PERF = cellRect(CI.perf), PSDR = cellRect(CI.psd), ESC = cellRect(CI.esc), BRK = cellRect(CI.brick), BRKL = cellRect(CI.brickL);
  // a barrel-vault canopy (the street entrances): across lo..hi, rising `bow` m in the middle, from s0 at y0 to s1 at y1
  function vault(g, s0, s1, lo, hi, y0, y1, bow) {
    const N = 6, at = (k, s, y) => { const t = k / N, o = lo + (hi - lo) * t; return pt(s, o, y + bow * 4 * t * (1 - t)); };
    for (let k = 0; k < N; k++) { const A = at(k, s0, y0), B = at(k, s1, y1), C = at(k + 1, s1, y1), D = at(k + 1, s0, y0); quad(g, A, B, C, D, K.canopy, null, [0, 1, 0]); quad(g, A, B, C, D, K.canopyU, null, [0, -1, 0]); }
    for (const [ss, yy] of [[s0, y0], [s1, y1]]) for (let k = 0; k < N; k++) beam(g, at(k, ss, yy - 0.08), at(k + 1, ss, yy - 0.08), 0.12, 0.12, K.truss);
  }
  function stairGeo(T, sTop, sFoot, oa, ob, yTop, yFoot, escOuter, canopy) {
    const dir = Math.sign(sFoot - sTop), len = Math.abs(sFoot - sTop), H = yTop - yFoot, nStep = Math.max(2, Math.round(H / 0.18)), rise = H / nStep, tread = len / nStep;
    const lo = Math.min(oa, ob), hi = Math.max(oa, ob), om = (lo + hi) / 2;
    const [eLo, eHi, sLo, sHi] = (escOuter === (Math.abs(hi) > Math.abs(lo))) ? [om + 0.1, hi, lo, om - 0.1] : [lo, om - 0.1, om + 0.1, hi];
    const sMid = (sTop + sFoot) / 2, hs = s => yFoot + H * (sFoot - s) / (sFoot - sTop);
    for (let j = 0; j < nStep; j++) { // steps, from the foot up
      const sa = sFoot - dir * j * tread, sb = sFoot - dir * (j + 1) * tread, yt = yFoot + (j + 1) * rise;
      obox(T.S, (sa + sb) / 2, (sLo + sHi) / 2, tread / 2, (sHi - sLo) / 2, yt - rise, yt, K.stair, 1 | (dir > 0 ? 4 : 8));
    }
    // escalator: sloped belt between flat combs
    quad(T.S, pt(sFoot, eLo, yFoot + 0.05), pt(sFoot, eHi, yFoot + 0.05), pt(sTop, eHi, yTop + 0.02), pt(sTop, eLo, yTop + 0.02), K.white, uvQ(ESC), [0, 1, 0]);
    // stringers, balustrades, handrails, divider
    for (const [o, out] of [[lo, -1], [hi, 1], [om, 0]]) {
      const P = (s, dy) => pt(s, o, hs(s) + dy);
      frame(sMid); const n0 = [F.nx, 0, F.nz];
      if (out) quad(T.S, P(sTop, -0.55), P(sFoot, -0.55), P(sFoot, 0.12), P(sTop, 0.12), K.slabSide, null, [n0[0] * out, 0, n0[2] * out]);
      for (const f of [-1, 1]) quad(T.S, P(sTop, 0.12), P(sFoot, 0.12), P(sFoot, 1.0), P(sTop, 1.0), K.glass, null, [n0[0] * f, 0, n0[2] * f]);
      beam(T.S, P(sTop, 1.02), P(sFoot, 1.02), 0.08, 0.06, K.rail);
    }
    quad(T.S, pt(sTop, lo, yTop - 0.55), pt(sFoot, lo, yFoot - 0.3), pt(sFoot, hi, yFoot - 0.3), pt(sTop, hi, yTop - 0.55), K.ceiling, null, [0, -1, 0]);
    if (canopy) {
      vault(T.S, sTop, sFoot + Math.sign(sFoot - sTop) * 0.8, lo - 0.45, hi + 0.45, yTop + 3.0, yFoot + 2.8, 0.9);
      for (const o of [lo - 0.3, hi + 0.3]) for (const s of [sTop, sMid, sFoot]) beam(T.S, pt(s, o, hs(s) + 0.1), pt(s, o, hs(s) + 2.85 + 0.2 * (s === sTop ? 1 : s === sMid ? 0.5 : 0)), 0.1, 0.1, K.mast);
    }
  }
  const boards = ST.map(st => ({ en: st.en, bn: st.bn }));
  const XG = { cross: new GB(64) }; // stalled-train extras: the turn-back crossover
  for (const st of ST) {
    const { s0, rY, pY, cY } = st, T = tileAt(...xz(s0, 0)), S = T.S, Lm = T.L, yE = pY + EAVE, SR = slotRect(st.idx, ST.length);
    const tileOpt = { tile: T, abs: true, step: 6 };
    // concourse slab, end caps, floor lights
    sweep(s0 - LC, s0 + LC, [-WC, cY - SLAB_T, WC, cY - SLAB_T, WC, cY, -WC, cY], [K.under, K.slabSide, K.floor, K.slabSide], tileOpt);
    for (const f of [-1, 1]) capQuad(S, s0 + f * LC, -WC, WC, cY - SLAB_T, cY, f, K.slabSide);
    // platform slabs (with stair holes) and the ledge out to the facade
    for (const sg of [-1, 1]) {
      const holes = st.pstairs.filter(p => p.sg === sg).map(p => [Math.min(p.sFoot, p.sTop), Math.max(p.sFoot, p.sTop)]).sort((a, b) => a[0] - b[0]);
      const pieces = []; let a = s0 - LP; for (const h of holes) { pieces.push([a, h[0], true]); pieces.push([h[0], h[1], false]); a = h[1]; } pieces.push([a, s0 + LP, true]);
      const bands = [[PSD, PSD + 0.55, K.tactile], [PSD + 0.55, PST_O0, K.plat], [PST_O0, PST_O1, K.plat], [PST_O1, WP, K.plat], [WP, WC, K.ledge]];
      for (const [pa, pb, full] of pieces) for (const [o0, o1, c] of bands) {
        if (!full && o0 >= PST_O0 && o1 <= PST_O1) continue;
        const oa = sg * o0, ob = sg * o1, lo = Math.min(oa, ob), hi = Math.max(oa, ob);
        sweep(pa, pb, [hi, pY, lo, pY], [c], Object.assign({ open: true }, tileOpt));
        sweep(pa, pb, [lo, pY - 0.5, hi, pY - 0.5], [K.ceiling], Object.assign({ open: true }, tileOpt));
      }
      // edge faces: platform edge above the track bed, and the step in the concourse ceiling
      sweep(s0 - LP, s0 + LP, sg > 0 ? [PSD, pY, PSD, rY + DECK_TOP] : [-PSD, rY + DECK_TOP, -PSD, pY], [K.slabSide], Object.assign({ open: true }, tileOpt));
      sweep(s0 - LP, s0 + LP, sg > 0 ? [PSD, rY + DECK_BOT, PSD, pY - 0.5] : [-PSD, pY - 0.5, -PSD, rY + DECK_BOT], [K.ceiling], Object.assign({ open: true }, tileOpt));
      for (const f of [-1, 1]) capQuad(S, s0 + f * LP, sg * PSD, sg * WC, pY - 0.5, pY, f, K.slabSide);
      // hole edges
      for (const p of st.pstairs.filter(q => q.sg === sg)) for (const o of [p.oa, p.ob]) longPanel(S, Math.min(p.sFoot, p.sTop), Math.max(p.sFoot, p.sTop), o, pY - 0.5, pY, Math.abs(o) === PST_O0 ? sg : -sg, K.slabSide, null, 12);
      // platform screen doors (both faces), outer balustrade, end railings
      for (const f of [-1, 1]) bays(S, s0 - LP + END_OPEN, s0 + LP - END_OPEN, sg * (PSD + 0.04), pY, pY + 1.6, f, K.white, PSDR, 2.6);
      for (const f of [-1, 1]) obox(S, s0 + f * (LP - END_OPEN), sg * (PSD + 0.04), 0.06, 0.06, pY, pY + 1.7, K.mast, 1 | 4 | 8 | 16 | 32); // end posts
      for (const f of [-1, 1]) longPanel(S, s0 - LP, s0 + LP, sg * WP, pY, pY + 1.05, f, K.glass, null, 6);
      sweep(s0 - LP, s0 + LP, [sg * WP - 0.04, pY + 1.05, sg * WP + 0.04, pY + 1.05, sg * WP + 0.04, pY + 1.12, sg * WP - 0.04, pY + 1.12], [K.rail], tileOpt);
      for (const f of [-1, 1]) {
        for (const ff of [-1, 1]) capQuad(S, s0 + f * LP, sg * (PSD + GATE_W), sg * WP, pY, pY + 1.05, ff, K.glass);
        // service stairs beyond the platform end: the opening in the end railing, steps down to the track bed on the cess,
        // a handrail on the parapet side; the hollow under the platform end closed off behind them
        const sE = s0 + f * LP, dk0 = rY + DECK_TOP, nS7 = 7, tr = GATE_RUN / nS7, drop = pY - dk0, om = sg * (SVC_IN + PARA_IN - 0.05) / 2, hw = (PARA_IN - 0.05 - SVC_IN) / 2;
        for (let k = 1; k <= nS7; k++) obox(S, sE + f * (k - 0.5) * tr, om, tr / 2, hw, dk0, pY - (k - 0.5) * drop / nS7, K.stair, 1 | (f > 0 ? 4 : 8) | (sg < 0 ? 16 : 32));
        capQuad(S, sE, sg * PSD, sg * PARA_IN, dk0, pY - 0.5, f, K.slabSide);
        const oR = sg * (PARA_IN - 0.08);
        beam(S, pt(sE, oR, pY + 0.95), pt(sE + f * GATE_RUN, oR, dk0 + 0.95), 0.06, 0.06, K.rail);
        for (const k of [0, 1]) { const s = sE + f * k * GATE_RUN, yb = k ? dk0 : pY; beam(S, pt(s, oR, yb), pt(s, oR, yb + 0.97), 0.06, 0.06, K.rail); }
      }
      // facade: concourse glazing (lit) with openings, perforated band, platform-level band with glazed bays, fascia
      const openings = st.stairs.filter(t => t.sg === sg).map(t => t.sl).sort((x, y) => x - y);
      let a2 = s0 - LC; const segs = []; for (const c of openings) { segs.push([a2, c - LAND_HW]); a2 = c + LAND_HW; } segs.push([a2, s0 + LC]);
      // the Dhaka MRT look: red brick in a grey concrete frame on the concourse, a concrete band, a brick parapet on the
      // platform level and open above it under the green roof
      for (const [sa, sb] of segs) { const nb2 = Math.max(1, Math.round((sb - sa) / 4)), w2 = (sb - sa) / nb2; for (let k = 0; k < nb2; k++) longPanel(S, sa + k * w2, sa + (k + 1) * w2, sg * (WC + 0.03), cY, cY + 3, sg, K.white, k % 2 ? BRKL : BRK, w2 + 1); longPanel(S, sa, sb, sg * (WC - 0.03), cY, cY + 3, -sg, K.inWall, null, 6); }
      longPanel(S, s0 - LC, s0 + LC, sg * (WC + 0.03), cY + 3, pY + 0.3, sg, K.concrete, null, 6);
      longPanel(S, s0 - LC, s0 + LC, sg * (WC - 0.03), cY + 3, pY - 0.5, -sg, K.facade, null, 6);
      for (const f of [-1, 1]) longPanel(S, f < 0 ? s0 - LP : s0 + LC, f < 0 ? s0 - LC : s0 + LP, sg * (WC + 0.03), pY - 0.5, pY + 0.3, sg, K.slabSide, null, 6);
      const nb = 34, bw = 2 * LP / nb;
      for (let k = 0; k < nb; k++) { // platform level: a brick parapet, open above (the trains show from the street)
        const sa = s0 - LP + k * bw, sb = sa + bw;
        longPanel(S, sa, sb, sg * (WC + 0.03), pY + 0.3, pY + 1.5, sg, K.white, BRK, bw + 1);
        longPanel(S, sa, sb, sg * (WC - 0.03), pY + 0.3, pY + 1.5, -sg, K.concrete, null, bw + 1);
      }
      sweep(s0 - LP, s0 + LP, sg > 0 ? [WC - 0.05, pY + 1.5, WC + 0.08, pY + 1.5, WC + 0.08, pY + 1.62, WC - 0.05, pY + 1.62] : [-WC - 0.08, pY + 1.5, -WC + 0.05, pY + 1.5, -WC + 0.05, pY + 1.62, -WC - 0.08, pY + 1.62], [K.concrete], tileOpt); // parapet coping
      // concrete pilasters: the frame around the brick, from under the concourse up to the eaves
      for (let s = s0 - LC; s <= s0 + LC + 0.01; s += (2 * LC) / 12) obox(S, s, sg * (WC + 0.2), 0.35, 0.2, cY - SLAB_T, s >= s0 - LP && s <= s0 + LP ? pY + 1.62 : cY + 3, K.concrete, 1 | 4 | 8 | (sg > 0 ? 16 : 32));
      // concourse end walls
      for (const f of [-1, 1]) for (const ff of [-1, 1]) capQuad(S, s0 + f * LC + ff * 0.03 * f, -WC, WC, cY, cY + 3, f * ff, ff > 0 ? K.white : K.inWall, ff > 0 ? BRK : null);
      for (const f of [-1, 1]) capQuad(S, s0 + f * (LC + 0.03), sg * PSD, sg * WC, cY + 3, pY - 0.5, f, K.concrete);
      // station name board on the outer face, lit
      longPanel(Lm, s0 - 15, s0 + 15, sg * (WC + 0.12), pY + 0.9, pY + 3.7, sg, K.white, SR, 2);
      obox(S, s0, sg * (WC + 0.07), 15.2, 0.05, pY + 0.8, pY + 3.8, K.concrete, 1 | 2 | 4 | 8);
      // hanging boards over each platform, facing the tracks, lit
      for (let k = -2; k <= 2; k++) {
        const sc = s0 + k * 34; if (st.pstairs.some(p => p.sg === sg && sc > Math.min(p.sFoot, p.sTop) - 4 && sc < Math.max(p.sFoot, p.sTop) + 4)) continue;
        longPanel(Lm, sc - 3.5, sc + 3.5, sg * (WP - 0.3), pY + 2.75, pY + 3.45, -sg, K.white, SR, 7);
        longPanel(S, sc - 3.5, sc + 3.5, sg * (WP - 0.26), pY + 2.75, pY + 3.45, sg, K.dark, null, 7);
        for (const d of [-3, 3]) beam(S, pt(sc + d, sg * (WP - 0.28), pY + 3.45), pt(sc + d, sg * (WP - 0.28), yE + RISE * (1 - ((WP - 0.28) / ROOF_W) ** 2) - 0.1), 0.04, 0.04, K.rail);
      }
      // ceiling lights in the concourse and under the roof
      for (const o of [sg * 7, sg * 1.5]) sweep(s0 - LC + 2, s0 + LC - 2, [o - 0.2, pY - 0.52 - (Math.abs(o) < PSD ? 2.6 : 0), o + 0.2, pY - 0.52 - (Math.abs(o) < PSD ? 2.6 : 0)], [K.white], Object.assign({ open: true, lit: true }, tileOpt));
      const ol = sg * 6.6, yl = yE + RISE * (1 - (6.6 / ROOF_W) ** 2) - 0.2;
      sweep(s0 - LP + 1, s0 + LP - 1, [ol - 0.2, yl, ol + 0.2, yl], [K.white], Object.assign({ open: true, lit: true }, tileOpt));
      // roof columns on the ledge
      for (let s = s0 - LP + 2; s <= s0 + LP - 1; s += 17) { const [x, z] = xz(s, sg * 10.8); prism(S, x, z, 1, 0, 0.18, 0.18, 0.18, 0.18, pY, yE + RISE * (1 - (10.8 / ROOF_W) ** 2) - 0.1, 6, K.mast, false); }
      // ticket machines along the concourse facade
      for (const sm of [-40, -36, 36, 40]) { const s = s0 + sm, o = sg * (WC - 0.55); obox(S, s, o, 0.45, 0.35, cY, cY + 1.9, K.machine, 61); frame(s); vpanel(S, F.x + F.nx * (o - sg * 0.36), F.z + F.nz * (o - sg * 0.36), -sg * F.nx, -sg * F.nz, 0.85, cY + 0.6, cY + 1.75, K.white, cellRect(CI.ticket)); frame(s); addCol(F.x + F.nx * o, F.z + F.nz * o, 0.5, cY, cY + 1.9); }
    }
    // roof: curved arch over everything, with fascia and gable bands
    const NA = 14, arch = []; for (let k = 0; k <= NA; k++) { const o = -ROOF_W + 2 * ROOF_W * k / NA; arch.push(o, yE + RISE * (1 - (o / ROOF_W) ** 2)); }
    const top = [], und = []; for (let k = NA; k >= 0; k--) top.push(arch[2 * k], arch[2 * k + 1]); for (let k = 0; k <= NA; k++) und.push(arch[2 * k], arch[2 * k + 1] - 0.15);
    sweep(s0 - LP - 3, s0 + LP + 3, top, [K.roof], Object.assign({ open: true }, tileOpt));
    sweep(s0 - LP - 3, s0 + LP + 3, und, [K.roofUnder], Object.assign({ open: true }, tileOpt));
    for (const sg of [-1, 1]) sweep(s0 - LP - 3, s0 + LP + 3, sg > 0 ? [ROOF_W, yE - 0.32, ROOF_W, yE] : [-ROOF_W, yE, -ROOF_W, yE - 0.32], [K.gable], Object.assign({ open: true }, tileOpt));
    for (const sg of [-1, 1]) sweep( // (the red strip under the green edge)
      s0 - LP - 3, s0 + LP + 3, sg > 0 ? [ROOF_W, yE - 0.6, ROOF_W, yE - 0.32] : [-ROOF_W, yE - 0.32, -ROOF_W, yE - 0.6], [K.fascia], Object.assign({ open: true }, tileOpt));
    for (const f of [-1, 1]) { frame(s0 + f * (LP + 3)); for (let k = 0; k < NA; k++) { const oa = arch[2 * k], ya = arch[2 * k + 1], ob = arch[2 * k + 2], yb = arch[2 * k + 3]; const P = (o, y) => [F.x + F.nx * o, y, F.z + F.nz * o]; quad(S, P(oa, ya - 0.6), P(ob, yb - 0.6), P(ob, yb + 0.02), P(oa, ya + 0.02), K.gable, null, [F.tx * f, 0, F.tz * f]); } }
    for (let s = s0 - LP - 2.5; s <= s0 + LP + 2.6; s += (2 * LP + 5) / 10) { // the arched trusses: top chord under the sheet, bottom chord, struts
      for (let k = 0; k < NA; k++) { const oa = arch[2 * k], ya = arch[2 * k + 1], ob = arch[2 * k + 2], yb = arch[2 * k + 3]; beam(S, pt(s, oa, ya - 0.3), pt(s, ob, yb - 0.3), 0.16, 0.2, K.truss); beam(S, pt(s, oa * 0.97, ya - 1.25), pt(s, ob * 0.97, yb - 1.25), 0.12, 0.12, K.truss); if (k % 2) beam(S, pt(s, oa, ya - 0.3), pt(s, ob * 0.97, yb - 1.25), 0.07, 0.07, K.truss); }
    }
    // platform stairs (concourse to platform) and their signs
    const PS = cellRect(CI.platSign), EX = cellRect(CI.exitSign);
    for (const p of st.pstairs) {
      stairGeo(T, p.sTop, p.sFoot, p.oa, p.ob, pY, cY, true, false);
      const s = p.sFoot - p.e * 2.5; frame(s); const om = (p.oa + p.ob) / 2;
      vpanel(Lm, F.x + F.nx * om, F.z + F.nz * om, -p.e * F.tx, -p.e * F.tz, 2.2, cY + 2.45, cY + 3.0, K.white, PS);
      vpanel(S, F.x + F.nx * om + p.e * F.tx * 0.02, F.z + F.nz * om + p.e * F.tz * 0.02, p.e * F.tx, p.e * F.tz, 2.2, cY + 2.45, cY + 3.0, K.dark, null);
    }
    // street stairs: landing bridge, flight with escalator, canopy, supports, exit sign
    for (const t of st.stairs) {
      const { sg, d, sl, sTop, sFoot, os } = t, oIn = sg * (os - STAIR_HW), oOut = sg * (os + STAIR_HW), oa = sg * (WC - 0.5);
      const lo = Math.min(oa, oOut), hi = Math.max(oa, oOut);
      sweep(sl - LAND_HW, sl + LAND_HW, [lo, cY - 0.4, hi, cY - 0.4, hi, cY, lo, cY], [K.under, K.slabSide, K.floor, K.slabSide], tileOpt);
      for (const f of [-1, 1]) capQuad(S, sl + f * LAND_HW, lo, hi, cY - 0.4, cY, f, K.slabSide);
      // landing railings
      const rl = (sa, o0, sb, o1) => { const A0 = pt(sa, o0, cY), B0 = pt(sb, o1, cY); for (const f of [-1, 1]) { const want = [(B0[2] - A0[2]) * f, 0, -(B0[0] - A0[0]) * f]; quad(S, A0, B0, pt(sb, o1, cY + 1.05), pt(sa, o0, cY + 1.05), K.glass, null, want); } beam(S, pt(sa, o0, cY + 1.07), pt(sb, o1, cY + 1.07), 0.08, 0.06, K.rail); };
      rl(sl - d * LAND_HW, sg * WC, sl - d * LAND_HW, oOut);
      if (Math.abs(oIn) > WC + 0.05) rl(sl + d * LAND_HW, sg * WC, sl + d * LAND_HW, oIn);
      rl(sl - LAND_HW, oOut, sl + LAND_HW, oOut);
      stairGeo(T, sTop, sFoot, oIn, oOut, cY, 0, false, true);
      // landing canopy
      vault(S, sl - LAND_HW - 0.3, sl + LAND_HW + 0.3, lo, hi + sg * 0.35, cY + 3.0, cY + 3.0, 0.7);
      // supports
      for (const [s, o, y1] of [[sl, sg * os, cY - 0.4], [(sTop + sFoot) / 2, sg * os, cY / 2 - 0.5]]) { obox(S, s, o, 0.3, 0.3, 0, y1, K.col, 61); const [x, z] = xz(s, o); addCol(x, z, 0.45, 0, y1); }
      { // the station's name over the entrance, facing the street (lit), with a dark back
        const dr = Math.sign(sFoot - sTop), sF = sFoot + dr * 0.85; frame(sF); const om2 = sg * os;
        vpanel(Lm, F.x + F.nx * om2, F.z + F.nz * om2, dr * F.tx, dr * F.tz, 3.6, 2.85, 3.45, K.white, SR);
        vpanel(S, F.x + F.nx * om2 - dr * F.tx * 0.03, F.z + F.nz * om2 - dr * F.tz * 0.03, -dr * F.tx, -dr * F.tz, 3.6, 2.85, 3.45, K.concrete, null);
      }
      // exit sign inside the concourse, over the opening
      frame(sl); const o = sg * (WC - 0.9);
      vpanel(Lm, F.x + F.nx * o, F.z + F.nz * o, -sg * F.nx, -sg * F.nz, 2.0, cY + 2.4, cY + 2.9, K.white, EX);
      vpanel(S, F.x + F.nx * (o + sg * 0.02), F.z + F.nz * (o + sg * 0.02), sg * F.nx, sg * F.nz, 2.0, cY + 2.4, cY + 2.9, K.dark, null);
    }
    // piers: hammerhead under the concourse (or platform slab), pier column through the concourse
    for (let k = -3.5; k <= 3.5; k++) {
      // the hammerhead spans the whole width: no deck may pass within 2.5 m under it
      const hamOK = ss => { const top = Math.abs(ss - s0) <= LC - 1.5 ? cY - SLAB_T : pY - 0.5; for (const d of [-1.3, 0, 1.3]) for (let o = -WC; o <= WC; o += 2) { const [x, z] = xz(ss + d, o); for (const h of decks(x, z)) if (h + 2.5 > top - 1.8 && h < pY + 1) return false; } return true; };
      const want = s0 + k * 24, sp = findSpot(want, 1.25, 5, hamOK, true); if (!sp) { stats.columnsSkipped++; continue; }
      const inC = Math.abs(sp.s - s0) <= LC - 1.5, hTop = inC ? cY - SLAB_T : pY - 0.5, hb = hTop - 1.8;
      frame(sp.s); const tx = F.tx, tz = F.tz;
      prism(S, sp.x, sp.z, tx, tz, 1.25, 1.25, 1.25, 1.25, 0, hb + 0.2, 14, K.col, false);
      sweep(sp.s - 1.1, sp.s + 1.1, [-3, hb, 3, hb, WC - 0.3, hTop - 0.5, WC - 0.3, hTop, -(WC - 0.3), hTop, -(WC - 0.3), hTop - 0.5], [K.colHead, K.colHead, K.slabSide, K.colHead, K.slabSide, K.colHead], tileOpt);
      for (const f of [-1, 1]) capPoly(S, sp.s + f * 1.1, [-3, hb, 3, hb, WC - 0.3, hTop - 0.5, WC - 0.3, hTop, -(WC - 0.3), hTop, -(WC - 0.3), hTop - 0.5], f, K.colHead);
      addCol(sp.x, sp.z, 1.3, 0, hb);
      if (inC) { prism(S, sp.x, sp.z, tx, tz, 0.9, 0.9, 0.9, 0.9, cY, rY + DECK_BOT, 12, K.inWall, false); addCol(sp.x, sp.z, 0.95, cY, rY + DECK_BOT); }
      colsAlong.push(sp.s);
    }
  }
  stats.columns = COLS.length;
  colsAlong.sort((a, b) => a - b);
  for (let k = 1; k < colsAlong.length; k++) stats.maxSpan = Math.max(stats.maxSpan, Math.round(colsAlong[k] - colsAlong[k - 1]));
  const colG = new Map();
  COLS.forEach((c, id) => { const m = c.r + 1.5; for (let a = Math.floor((c.x - m) / GC); a <= Math.floor((c.x + m) / GC); a++) for (let b = Math.floor((c.z - m) / GC); b <= Math.floor((c.z + m) / GC); b++) { const k = gk(a, b); let l = colG.get(k); if (!l) colG.set(k, l = []); l.push(id); } });
  await tick();

  // ---------------------------------------------------------------- materials and tile meshes
  const canvas = createCanvas(); const drawn = drawAtlas(canvas, boards);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = 4;
  const matS = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex });
  const matL = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex, emissive: new THREE.Color(0xfff0d6), emissiveMap: tex, emissiveIntensity: 0 });
  const matW = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex, emissive: new THREE.Color(0xffe8c4), emissiveMap: tex, emissiveIntensity: 0 }); // train windows
  const toGeo = gb => {
    const g = new THREE.BufferGeometry(), nv = gb.n;
    g.setAttribute('position', new THREE.BufferAttribute(gb.P.slice(0, nv * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(gb.N.slice(0, nv * 3), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(gb.C.slice(0, nv * 3), 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(gb.U.slice(0, nv * 2), 2));
    g.setIndex(new THREE.BufferAttribute(nv < 65536 ? Uint16Array.from(gb.I.subarray(0, gb.m)) : gb.I.slice(0, gb.m), 1));
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity; const P = gb.P;
    for (let i = 0; i < nv * 3; i += 3) { if (P[i] < x0) x0 = P[i]; if (P[i] > x1) x1 = P[i]; if (P[i + 1] < y0) y0 = P[i + 1]; if (P[i + 1] > y1) y1 = P[i + 1]; if (P[i + 2] < z0) z0 = P[i + 2]; if (P[i + 2] > z1) z1 = P[i + 2]; }
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 1);
    return g;
  };
  const tiles = [];
  for (const t of tileMap.values()) {
    const ms = [];
    for (const [gb, mat, shadow] of [[t.S, matS, true], [t.L, matL, false]]) {
      if (!gb.m) continue;
      const m = new THREE.Mesh(toGeo(gb), mat); m.castShadow = shadow; m.receiveShadow = true;
      if (m.updateMatrix) { m.matrixAutoUpdate = false; m.updateMatrix(); }
      stats.triangles += gb.m / 3; stats.meshes++; ms.push(m); if (scene) scene.add(m);
    }
    t.S = t.L = null; if (ms.length) tiles.push({ cx: t.cx, cz: t.cz, meshes: ms });
  }
  stats.tiles = tiles.length;

  // ---------------------------------------------------------------- trains: geometry (model space: +x forward, y up from rail top, z lateral)
  const BODY = [[-1.45, 0.75, K.bogie], [1.45, 0.75, K.skirt], [1.45, 1.0, K.red], [1.45, 1.3, K.trainW], [1.45, 1.45, K.trainS], [1.45, 2.55, K.green], [1.45, 2.72, K.trainW], [1.45, 3.35, K.roofT], [1.2, 3.8, K.roofT],
    [-1.2, 3.8, K.roofT], [-1.45, 3.35, K.trainW], [-1.45, 2.72, K.green], [-1.45, 2.55, K.trainS], [-1.45, 1.45, K.trainW], [-1.45, 1.3, K.red], [-1.45, 1.0, K.skirt]];
  const DOORS = [-6.9, -2.3, 2.3, 6.9];
  const WINS = [[-9.4, -7.65], [-6.15, -3.05], [-1.55, 1.55], [3.05, 6.15], [7.65, 9.4]];
  const WINR = cellRect(CI.trainWin), DOORR = cellRect(CI.door), LOGO = cellRect(CI.logo);
  const P3 = (x, y, z) => [x, y, z];
  function bodySweep(g, x0, x1, prof) {
    for (let e = 0; e < prof.length; e++) {
      const p = prof[e], q = prof[(e + 1) % prof.length], mw = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
      quad(g, P3(x0, p[1], p[0]), P3(x0, q[1], q[0]), P3(x1, q[1], q[0]), P3(x1, p[1], p[0]), p[2], null, [0, my - 2.3, mw]);
    }
  }
  function bodyCap(g, x, prof, face, col) { for (let e = 0; e < prof.length; e++) { const p = prof[e], q = prof[(e + 1) % prof.length]; tri(g, P3(x, 2.3, 0), P3(x, p[1], p[0]), P3(x, q[1], q[0]), col, [face, 0, 0]); } }
  // stalled-train variant (V): real door openings in the body (the leaves are separate instances), walk-through gangways
  const HOLE_Y0 = 1.1, HOLE_Y1 = 3.05;
  const DOOR_X = DOORS.map(d => [d - DOOR_HW, d + DOOR_HW]);
  function bodySweepHoles(g, x0, x1, prof) {
    const xs = [x0]; for (const [a, b] of DOOR_X) if (a > x0 && b < x1) xs.push(a, b); xs.push(x1); xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k++) {
      const xa = xs[k], xb = xs[k + 1], xm = (xa + xb) / 2, hole = DOOR_X.some(([a, b]) => xm > a && xm < b);
      for (let e = 0; e < prof.length; e++) {
        const p = prof[e], q = prof[(e + 1) % prof.length], mw = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
        if (hole && p[0] === q[0] && Math.abs(p[0]) === 1.45) { // a vertical side strip: keep what is below and above the opening
          const lo = Math.min(p[1], q[1]), hi = Math.max(p[1], q[1]);
          for (const [ya, yb] of [[lo, Math.min(hi, HOLE_Y0)], [Math.max(lo, HOLE_Y1), hi]]) if (yb > ya + 1e-6) quad(g, P3(xa, ya, p[0]), P3(xa, yb, p[0]), P3(xb, yb, p[0]), P3(xb, ya, p[0]), p[2], null, [0, 0, Math.sign(p[0])]);
        } else quad(g, P3(xa, p[1], p[0]), P3(xa, q[1], q[0]), P3(xb, q[1], q[0]), P3(xb, p[1], p[0]), p[2], null, [0, my - 2.3, mw]);
      }
    }
  }
  function frameWall(g, x, face, zi, y0, y1, yo, col) { // a wall across the car (|z| <= zi) with an opening |z| < 0.55, y0..yo
    const R = (z0, z1, ya, yb) => quad(g, P3(x, ya, z0), P3(x, ya, z1), P3(x, yb, z1), P3(x, yb, z0), col, null, [face, 0, 0]);
    R(-zi, -0.55, y0, y1); R(0.55, zi, y0, y1); R(-0.55, 0.55, yo, y1);
  }
  function gangCap(g, x, face) { // outer end with the gangway opening, plus a short bellows out to the half gap between cars
    quad(g, P3(x, 0.75, -1.45), P3(x, 0.75, 1.45), P3(x, 1.1, 1.45), P3(x, 1.1, -1.45), K.gangway, null, [face, 0, 0]);
    frameWall(g, x, face, 1.45, 1.1, 3.35, 3.0, K.gangway);
    quad(g, P3(x, 3.35, -1.45), P3(x, 3.35, 1.45), P3(x, 3.8, 1.2), P3(x, 3.8, -1.2), K.gangway, null, [face, 0, 0]);
    const xb = x + face * 0.26;
    for (const sd of [-1, 1]) for (const f of [-1, 1]) quad(g, P3(x, 1.1, sd * 0.6), P3(xb, 1.1, sd * 0.6), P3(xb, 3.05, sd * 0.6), P3(x, 3.05, sd * 0.6), K.bogie, null, [0, 0, sd * f]);
    for (const f of [-1, 1]) quad(g, P3(x, 3.05, -0.6), P3(xb, 3.05, -0.6), P3(xb, 3.05, 0.6), P3(x, 3.05, 0.6), K.bogie, null, [0, f, 0]);
    quad(g, P3(x, 1.1, -0.6), P3(xb, 1.1, -0.6), P3(xb, 1.1, 0.6), P3(x, 1.1, 0.6), K.inFloor, null, [0, 1, 0]);
  }
  function carGeo(cab, panto, V = false) {
    const S = new GB(), Lg = new GB(), xe = cab ? 8.3 : 9.75;
    if (V) { bodySweepHoles(S, -9.75, xe, BODY); gangCap(S, -9.75, -1); } else { bodySweep(S, -9.75, xe, BODY); bodyCap(S, -9.75, BODY, -1, K.gangway); }
    if (cab) { // nose: loft to a smaller, lower front
      const front = BODY.map(([w, y, c]) => [w * 0.86, 0.75 + (y - 0.75) * 0.82, c]);
      for (let e = 0; e < BODY.length; e++) {
        const p = BODY[e], q = BODY[(e + 1) % BODY.length], pf = front[e], qf = front[(e + 1) % BODY.length], mw = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
        quad(S, P3(8.3, p[1], p[0]), P3(8.3, q[1], q[0]), P3(9.9, qf[1], qf[0]), P3(9.9, pf[1], pf[0]), p[2], null, [0.35, my - 2.3, mw]);
      }
      bodyCap(S, 9.9, front, 1, K.trainW);
      quad(S, P3(9.91, 1.85, -1.0), P3(9.91, 1.85, 1.0), P3(9.91, 2.75, 1.0), P3(9.91, 2.75, -1.0), K.wind, null, [1, 0, 0]);
      quad(S, P3(9.91, 1.0, -1.18), P3(9.91, 1.0, 1.18), P3(9.91, 1.3, 1.18), P3(9.91, 1.3, -1.18), K.red, null, [1, 0, 0]);
      quad(S, P3(9.91, 2.9, -0.9), P3(9.91, 2.9, 0.9), P3(9.91, 3.05, 0.9), P3(9.91, 3.05, -0.9), K.green, null, [1, 0, 0]);
    } else if (V) gangCap(S, 9.75, 1); else bodyCap(S, 9.75, BODY, 1, K.gangway);
    for (const sd of [-1, 1]) {
      const w = sd * 1.47, want = [0, 0, sd];
      // as seen from outside on side sd, the viewer's right is -x when sd > 0
      const side = (x0, x1, y0, y1, g, col, r) => { const [xa, xb] = sd > 0 ? [x1, x0] : [x0, x1]; quad(g, P3(xa, y0, w), P3(xb, y0, w), P3(xb, y1, w), P3(xa, y1, w), col, r ? uvQ(r) : null, want); };
      for (const [a, b] of WINS) { if (cab && a > 7) continue; side(a, b, 1.5, 2.5, Lg, K.white, WINR); }
      if (!V) for (const d of DOORS) side(d - 0.7, d + 0.7, 1.08, 3.05, S, K.white, DOORR);
      if (cab) side(7.8, 8.25, 1.55, 2.05, S, K.white, LOGO);
      side(-0.45, 0.45, 2.78, 3.25, S, K.white, LOGO);
    }
    // interior: floor, ceiling, wall bands under and over the windows, seats, end walls
    quad(S, P3(-9.6, 1.1, -1.42), P3(xe - 0.15, 1.1, -1.42), P3(xe - 0.15, 1.1, 1.42), P3(-9.6, 1.1, 1.42), K.inFloor, null, [0, 1, 0]);
    quad(S, P3(-9.6, 3.5, -1.42), P3(xe - 0.15, 3.5, -1.42), P3(xe - 0.15, 3.5, 1.42), P3(-9.6, 3.5, 1.42), K.inWall, null, [0, -1, 0]);
    if (!V) {
      for (const sd of [-1, 1]) for (const [y0, y1] of [[1.1, 1.5], [2.5, 3.5]]) quad(S, P3(-9.6, y0, sd * 1.42), P3(xe - 0.15, y0, sd * 1.42), P3(xe - 0.15, y1, sd * 1.42), P3(-9.6, y1, sd * 1.42), K.inWall, null, [0, 0, -sd]);
      for (const x of [-9.6, xe - 0.15]) quad(S, P3(x, 1.1, -1.42), P3(x, 1.1, 1.42), P3(x, 3.5, 1.42), P3(x, 3.5, -1.42), K.gangway, null, [x < 0 ? 1 : -1, 0, 0]);
    } else {
      const xs = [-9.6]; for (const [a, b] of DOOR_X) xs.push(a, b); xs.push(xe - 0.15);
      for (let k = 0; k + 1 < xs.length; k += 2) for (const sd of [-1, 1]) for (const [y0, y1] of [[1.1, 1.5], [2.5, 3.5]]) quad(S, P3(xs[k], y0, sd * 1.42), P3(xs[k + 1], y0, sd * 1.42), P3(xs[k + 1], y1, sd * 1.42), P3(xs[k], y1, sd * 1.42), K.inWall, null, [0, 0, -sd]);
      for (const x of [-9.6, xe - 0.15]) frameWall(S, x, x < 0 ? 1 : -1, 1.42, 1.1, 3.5, 3.0, K.gangway);
      if (cab) { // driver's cab behind the windscreen: floor, ceiling, side walls under and over the side windows, console
        quad(S, P3(xe - 0.15, 1.1, -1.25), P3(9.7, 1.1, -1.25), P3(9.7, 1.1, 1.25), P3(xe - 0.15, 1.1, 1.25), K.inFloor, null, [0, 1, 0]);
        quad(S, P3(xe - 0.15, 3.3, -1.25), P3(9.7, 3.3, -1.25), P3(9.7, 3.3, 1.25), P3(xe - 0.15, 3.3, 1.25), K.inWall, null, [0, -1, 0]);
        for (const sd of [-1, 1]) for (const [y0, y1] of [[1.1, 1.75], [2.7, 3.3]]) quad(S, P3(xe - 0.15, y0, sd * 1.25), P3(9.6, y0, sd * 1.25), P3(9.6, y1, sd * 1.25), P3(xe - 0.15, y1, sd * 1.25), K.inWall, null, [0, 0, -sd]);
        const cb = (x0, x1, y0, y1, w, col) => { quad(S, P3(x0, y1, -w), P3(x1, y1, -w), P3(x1, y1, w), P3(x0, y1, w), col, null, [0, 1, 0]); quad(S, P3(x0, y0, -w), P3(x0, y0, w), P3(x0, y1, w), P3(x0, y1, -w), col, null, [-1, 0, 0]); for (const sd of [-1, 1]) quad(S, P3(x0, y0, sd * w), P3(x1, y0, sd * w), P3(x1, y1, sd * w), P3(x0, y1, sd * w), col, null, [0, 0, sd]); };
        cb(9.15, 9.75, 1.1, 1.85, 1.05, K.dark); cb(9.25, 9.6, 1.85, 1.95, 0.5, K.machine); cb(8.45, 8.85, 1.1, 1.6, 0.3, K.seat);
      }
    }
    for (const sd of [-1, 1]) for (const [a, b] of [[-9.4, -7.65], [-6.15, -3.05], [-1.55, 1.55], [3.05, 6.15], [7.65, 9.4]]) {
      if (cab && a > 7) continue;
      quad(S, P3(a, 1.55, sd * 1.42), P3(b, 1.55, sd * 1.42), P3(b, 1.55, sd * 0.98), P3(a, 1.55, sd * 0.98), K.seat, null, [0, 1, 0]);
      quad(S, P3(a, 1.1, sd * 0.98), P3(b, 1.1, sd * 0.98), P3(b, 1.55, sd * 0.98), P3(a, 1.55, sd * 0.98), K.seat, null, [0, 0, -sd]);
    }
    // under-floor: bogies and equipment; roof: air conditioners (and pantograph)
    const box = (x0, x1, y0, y1, w, col) => { const c = (x, y, z) => P3(x, y, z); quad(S, c(x0, y1, -w), c(x1, y1, -w), c(x1, y1, w), c(x0, y1, w), col, null, [0, 1, 0]); for (const sd of [-1, 1]) quad(S, c(x0, y0, sd * w), c(x1, y0, sd * w), c(x1, y1, sd * w), c(x0, y1, sd * w), col, null, [0, 0, sd]); for (const x of [x0, x1]) quad(S, c(x, y0, -w), c(x, y0, w), c(x, y1, w), c(x, y1, -w), col, null, [x === x0 ? -1 : 1, 0, 0]); };
    for (const x of [-BOGIE, BOGIE]) box(x - 1.3, x + 1.3, 0.15, 0.75, 1.1, K.bogie);
    box(-3, 3, 0.45, 0.75, 1.2, K.skirt);
    box(-5, -3, 3.8, 4.12, 0.8, K.trainS); box(3, 5, 3.8, 4.12, 0.8, K.trainS);
    if (panto) {
      box(-0.8, 0.8, 3.8, 3.95, 0.6, K.bogie);
      beam(S, P3(-0.9, 3.95, 0), P3(0.25, 4.6, 0), 0.07, 0.07, K.mast); beam(S, P3(0.25, 4.6, 0), P3(-0.25, 5.08, 0), 0.06, 0.06, K.mast);
      beam(S, P3(-0.25, 5.12, -0.85), P3(-0.25, 5.12, 0.85), 0.06, 0.05, K.rail);
    }
    return { S, L: Lg };
  }
  function lampGeo() { const g = new GB(); for (const sd of [-1, 1]) quad(g, P3(9.93, 1.12, sd * 0.55), P3(9.93, 1.12, sd * 1.0), P3(9.93, 1.42, sd * 1.0), P3(9.93, 1.42, sd * 0.55), K.white, null, [1, 0, 0]); return g; }
  const gCab = carGeo(true, false), gMidP = carGeo(false, true), gMid = carGeo(false, false), gLamp = lampGeo();
  const NT = nS >= 2 ? Math.max(0, NTRAIN | 0) : 0;
  const mkIM = (gb, mat, count, shadow) => {
    const im = new THREE.InstancedMesh(toGeo(gb), mat, Math.max(1, count)); im.frustumCulled = false; im.castShadow = shadow; im.receiveShadow = !!shadow;
    if (im.instanceMatrix.setUsage && THREE.DynamicDrawUsage) im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.instanceMatrix.array.fill(0); im.count = count; stats.trainTriangles += gb.m / 3 * count; if (scene && count) scene.add(im); return im;
  };
  const matHead = new THREE.MeshBasicMaterial({ color: 0xfff4d6 }), matTail = new THREE.MeshBasicMaterial({ color: 0xff2a18 });
  const IM = {
    cab: mkIM(gCab.S, matS, NT * 2, true), midP: mkIM(gMidP.S, matS, NT * 2, true), mid: mkIM(gMid.S, matS, NT * 2, true),
    litCab: mkIM(gCab.L, matW, NT * 2, false), litMid: mkIM(gMid.L, matW, NT * 4, false), head: mkIM(gLamp, matHead, NT, false), tail: mkIM(gLamp, matTail, NT, false),
  };
  stats.trainTriangles = Math.round(stats.trainTriangles);

  // ---------------------------------------------------------------- timetable: dwell at every station, reverse at the ends
  const SS = ST.map(st => st.s0);
  const DA = VMAX * VMAX / (2 * ACC);
  const runTime = D => (D >= 2 * DA ? 2 * VMAX / ACC + (D - 2 * DA) / VMAX : 2 * Math.sqrt(D / ACC));
  const RP = { d: 0, v: 0 };
  function runPos(D, t) {
    if (D >= 2 * DA) { const ta = VMAX / ACC, tc = (D - 2 * DA) / VMAX, T = 2 * ta + tc; if (t < ta) { RP.d = ACC * t * t / 2; RP.v = ACC * t; } else if (t < ta + tc) { RP.d = DA + VMAX * (t - ta); RP.v = VMAX; } else { const r = Math.max(0, T - t); RP.d = D - ACC * r * r / 2; RP.v = ACC * r; } }
    else { const tm = Math.sqrt(D / ACC); if (t < tm) { RP.d = ACC * t * t / 2; RP.v = ACC * t; } else { const r = Math.max(0, 2 * tm - t); RP.d = D - ACC * r * r / 2; RP.v = ACC * r; } }
    return RP;
  }
  const EV = []; let Tc = 0;
  if (nS >= 2) {
    const push = e => { e.t0 = Tc; Tc += e.dur; EV.push(e); };
    push({ kind: 0, a: 0, dur: TERM_DWELL, f0: -1, flip: true });
    for (let i = 0; i < nS - 1; i++) { const D = SS[i + 1] - SS[i]; push({ kind: 1, a: i, b: i + 1, dir: 1, D, dur: runTime(D) }); push({ kind: 0, a: i + 1, dur: i + 1 === nS - 1 ? TERM_DWELL : DWELL, f0: 1, flip: i + 1 === nS - 1 }); }
    for (let i = nS - 1; i > 0; i--) { const D = SS[i] - SS[i - 1]; push({ kind: 1, a: i, b: i - 1, dir: -1, D, dur: runTime(D) }); if (i - 1 > 0) push({ kind: 0, a: i - 1, dur: DWELL, f0: -1, flip: false }); }
  }
  const trains = [];
  for (let k = 0; k < NT; k++) trains.push({ k, x: 0, y: 0, z: 0, heading: 0, speed: 0, s: 0, o: 0, oc: 0, f: 1, cross: 0, stopped: true, station: -1, next: -1, dwellLeft: 0, eta: 0, visible: true, fx: 0, fz: 0, rx: 0, rz: 0, halted: false, ev: 0, et: 0, lag: 0, halt: null });
  function evalTrain(tc, tr) {
    let lo = 0, hi = EV.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (EV[m].t0 <= tc) lo = m; else hi = m - 1; }
    const e = EV[lo], t = tc - e.t0; tr.ev = lo; tr.et = t;
    if (e.kind === 0) {
      tr.s = SS[e.a]; tr.speed = 0; tr.stopped = true; tr.station = e.a; tr.dwellLeft = e.dur - t; tr.cross = 0;
      tr.f = e.flip ? (t < e.dur / 2 ? e.f0 : -e.f0) : e.f0;
      tr.oc = e.a === 0 ? TRACK_O : e.a === nS - 1 ? -TRACK_O : tr.f * TRACK_O;
      tr.next = clamp(e.a + tr.f, 0, nS - 1); tr.eta = tr.dwellLeft + runTime(Math.abs(SS[tr.next] - SS[e.a]));
    } else {
      const r = runPos(e.D, t); tr.s = SS[e.a] + e.dir * r.d; tr.speed = r.v; tr.stopped = false; tr.station = -1; tr.dwellLeft = 0; tr.f = e.dir;
      tr.cross = e.dir > 0 && e.b === nS - 1 ? 2 : e.dir < 0 && e.b === 0 ? 1 : 0; tr.oc = e.dir * TRACK_O; tr.next = e.b; tr.eta = e.dur - t;
    }
  }
  // while the stalled train blocks the last span, trains turn back at Secretariat and cross to their track beyond it
  const XS = HAS_STALL ? [SS[SEC] - LP - 75, SS[SEC] - LP - 15] : [0, 1];
  const crossS = s => TRACK_O - 2 * TRACK_O * smooth01((XS[1] - s) / (XS[1] - XS[0]));  // +2 at Secretariat, -2 towards Dhaka University
  const trackO = (tr, s) => (tr.cross === 1 ? crossK(s) : tr.cross === 2 ? crossM(s) : tr.cross === 3 ? crossS(s) : tr.oc);
  const WPt = { x: 0, y: 0, z: 0, tx: 1, tz: 0 };
  function wpos(s, o) {
    if (s < 0) s = 0; else if (s > Ltot) s = Ltot;
    let i = Math.floor(s / DS); if (i > n - 2) i = n - 2; const t = s / DS - i;
    let tx = TX[i] + (TX[i + 1] - TX[i]) * t, tz = TZ[i] + (TZ[i + 1] - TZ[i]) * t; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    WPt.x = CX[i] + (CX[i + 1] - CX[i]) * t + tz * o; WPt.z = CZ[i] + (CZ[i + 1] - CZ[i]) * t - tx * o; WPt.y = RY[i] + (RY[i + 1] - RY[i]) * t; WPt.tx = tx; WPt.tz = tz;
  }
  function setM(im, idx, x, y, z, a, p, hide) {
    const A = im.instanceMatrix.array, o = idx * 16;
    if (hide) { for (let q = 0; q < 16; q++) A[o + q] = 0; return; }
    const c = Math.cos(a), s = Math.sin(a), cp = Math.cos(p), sp = Math.sin(p);
    A[o] = c * cp; A[o + 1] = sp; A[o + 2] = -s * cp; A[o + 3] = 0;
    A[o + 4] = -c * sp; A[o + 5] = cp; A[o + 6] = s * sp; A[o + 7] = 0;
    A[o + 8] = s; A[o + 9] = 0; A[o + 10] = c; A[o + 11] = 0;
    A[o + 12] = x; A[o + 13] = y; A[o + 14] = z; A[o + 15] = 1;
  }
  let clock = 0, viewR = 1500, px = 0, pz = 0;
  const phase = k => (k * Tc) / Math.max(1, NT);
  function placeTrain(tr, hide, ims = null, onCar = null) { // ims: other instanced meshes (the stalled train), onCar(j, x, y, z, a, p, nose)
    const k = tr.k, f = tr.f, I = ims || IM;
    for (let j = 0; j < NCAR; j++) {
      const sc = tr.s + f * (2.5 - j) * CAR_P;
      const sF = sc + BOGIE, sR = sc - BOGIE;
      wpos(sF, trackO(tr, sF)); const xf = WPt.x, yf = WPt.y, zf = WPt.z;
      wpos(sR, trackO(tr, sR)); const xr = WPt.x, yr = WPt.y, zr = WPt.z;
      const x = (xf + xr) / 2, y = (yf + yr) / 2, z = (zf + zr) / 2;
      const nose = j === NCAR - 1 ? -f : f; // car 0 and the middle cars face the travel direction; the last cab faces back
      const dx = (xf - xr) * nose, dz = (zf - zr) * nose, a = Math.atan2(-dz, dx), p = Math.atan2((yf - yr) * nose, 2 * BOGIE);
      if (j === 0) { setM(I.cab, 2 * k, x, y, z, a, p, hide); setM(I.litCab, 2 * k, x, y, z, a, p, hide); setM(I.head, k, x, y, z, a, p, hide); tr.fx = x + Math.cos(a) * CAR_L / 2; tr.fz = z - Math.sin(a) * CAR_L / 2; }
      else if (j === NCAR - 1) { setM(I.cab, 2 * k + 1, x, y, z, a, p, hide); setM(I.litCab, 2 * k + 1, x, y, z, a, p, hide); setM(I.tail, k, x, y, z, a, p, hide); tr.rx = x + Math.cos(a) * CAR_L / 2; tr.rz = z - Math.sin(a) * CAR_L / 2; }
      else if (j === 1 || j === NCAR - 2) setM(I.midP, 2 * k + (j === 1 ? 0 : 1), x, y, z, a, p, hide);
      else setM(I.mid, 2 * k + (j === 2 ? 0 : 1), x, y, z, a, p, hide);
      if (j > 0 && j < NCAR - 1) setM(I.litMid, 4 * k + j - 1, x, y, z, a, p, hide);
      if (onCar) onCar(j, x, y, z, a, p, nose);
    }
    wpos(tr.s, trackO(tr, tr.s)); tr.x = WPt.x; tr.z = WPt.z; tr.y = WPt.y; tr.o = trackO(tr, tr.s);
    tr.heading = Math.atan2(-WPt.tz * f, WPt.tx * f);
  }
  // the turn-back at Secretariat: the five timetable events from the dwell before the last span to the dwell after it
  // become one hold at Secretariat (arrived on +2, the train reverses at half time), and the next run crosses to -2
  let iD1 = -1, HOLD_T = 0;
  if (HAS_STALL) {
    iD1 = EV.findIndex(e => e.kind === 0 && e.a === SEC && e.f0 === 1);
    const ok = iD1 >= 0 && iD1 + 5 < EV.length && EV[iD1 + 1].kind === 1 && EV[iD1 + 1].b === MOT && EV[iD1 + 2].kind === 0 && EV[iD1 + 2].a === MOT
      && EV[iD1 + 3].kind === 1 && EV[iD1 + 3].b === SEC && EV[iD1 + 4].kind === 0 && EV[iD1 + 4].a === SEC && EV[iD1 + 5].kind === 1 && EV[iD1 + 5].b === SEC - 1;
    if (!ok && NT) HAS_STALL = false; else if (ok) HOLD_T = EV[iD1 + 4].t0 + EV[iD1 + 4].dur - EV[iD1].t0;
  }
  let block = false; // service trains turn back at Secretariat (the stalled train is on the line)
  const heldEv = i => i >= iD1 && i <= iD1 + 4;
  const unsafeEv = i => i > iD1 && i <= iD1 + 5; // a train here would jump if the turn-back started or ended now
  const spanClear = () => { for (const tr of trains) if (unsafeEv(tr.ev)) return false; return true; };
  function stepTrains(dt = 0) {
    for (const tr of trains) {
      // a halt (haltTrain): the train's timetable clock slows to a stop, holds, then picks up again; the lag it built up
      // is made good later by shorter dwells
      if (tr.halt) {
        const h = tr.halt;
        if (h.ph === 0) { h.r = Math.max(0, h.r - dt / h.tb); if (h.r === 0) h.ph = 1; }
        else if (h.ph === 1) { h.hold -= dt; if (h.hold <= 0) h.ph = 2; }
        else { h.r = Math.min(1, h.r + dt / h.tb); if (h.r === 1) tr.halt = null; }
        tr.lag += (1 - (tr.halt ? h.r : 1)) * dt;
      } else if (tr.lag > 0 && tr.stopped && tr.dwellLeft > 4) tr.lag = Math.max(0, tr.lag - dt * 0.75);
      const tc = ((clock + phase(tr.k) - tr.lag) % Tc + Tc) % Tc;
      evalTrain(tc, tr);
      if (block && heldEv(tr.ev)) {
        const tH = tc - EV[iD1].t0;
        tr.s = SS[SEC]; tr.speed = 0; tr.stopped = true; tr.station = SEC; tr.dwellLeft = HOLD_T - tH; tr.cross = 0;
        tr.f = tH < HOLD_T / 2 ? 1 : -1; tr.oc = TRACK_O; tr.next = SEC - 1; tr.eta = tr.dwellLeft + runTime(SS[SEC] - SS[SEC - 1]);
      } else if (block && tr.ev === iD1 + 5) tr.cross = 3;
      tr.halted = !!tr.halt;
      if (tr.halt) tr.speed *= tr.halt.r;
      wpos(tr.s, 0); const far = (WPt.x - px) ** 2 + (WPt.z - pz) ** 2 > (viewR + 400) ** 2;
      tr.visible = !far; placeTrain(tr, far);
    }
    for (const k in IM) IM[k].instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- riding
  let rider = null;
  const pose = { x: 0, y: 0, z: 0, heading: 0, yaw: 0, dHeading: 0, moving: false, station: -1, halted: false };
  const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
  function updRider() {
    const tr = trains[rider.k];
    if (tr.f !== rider.f) { rider.u = -rider.u; rider.f = tr.f; }
    const s = tr.s + tr.f * rider.u; wpos(s, trackO(tr, s));
    const at = Math.atan2(-WPt.tz, WPt.tx); // heading of +s
    pose.dHeading = rider.at == null ? 0 : wrapA(at - rider.at); rider.at = at;
    pose.x = WPt.x; pose.z = WPt.z; pose.y = WPt.y + PLAT_H; pose.heading = tr.f > 0 ? at : wrapA(at + Math.PI); pose.yaw = pose.heading - Math.PI / 2;
    pose.moving = !tr.stopped && !tr.halted; pose.station = tr.station; pose.halted = !!tr.halted;
  }

  // ---------------------------------------------------------------- the stalled train (story)
  // A 6-car set halted mid-span between Bangladesh Secretariat and Motijheel on the +2 track (towards Motijheel), not part
  // of the timetable. While it is shown, service trains turn back at Secretariat, so the span's track deck is a walkway
  // (reached by the maintenance stairs at the two platform ends). Doors: [0] inner side (towards the middle of the
  // viaduct), [1] outer side (Motijheel's platform). The inner doors are jammed until forceDoors(); the outer ones open on
  // arrival. Train-local coordinates: u = metres from the train's centre towards Motijheel, d = o - track offset.
  const S_MID = HAS_STALL ? (SS[SEC] + LP + SS[MOT] - LP) / 2 : 0, S_STOP = HAS_STALL ? SS[MOT] : 0;
  const SV = { k: 0, x: 0, y: 0, z: 0, heading: 0, speed: 0, s: S_MID, o: TRACK_O, oc: TRACK_O, f: 1, cross: 0, stopped: true, station: -1, fx: 0, fz: 0, rx: 0, rz: 0 };
  const STL = { active: false, shown: false, doors: [false, false], doorT: [0, 0], arrived: false, inCab: false, power: false, thr: 0, brk: 0, sPrev: S_MID, ds: 0, dHead: 0, net: null, netAge: 0 };
  const CPS = Array.from({ length: NCAR }, () => ({ x: 0, y: 0, z: 0, a: 0, p: 0, nose: 1 }));
  const CAR_U = Array.from({ length: NCAR }, (_, j) => (NCAR / 2 - 0.5 - j) * CAR_P);
  const UD = []; for (const uc of CAR_U) for (const d of DOORS) UD.push(uc + d);
  const BX = new Float64Array(4 * (2 * NCAR - 1 + 2 * UD.length)); let BX0 = 0;
  { // car interiors (the cabs end at their cab walls), gangways overlapping 1 m into each car
    const put = (u0, u1, d0, d1) => { BX[BX0++] = u0; BX[BX0++] = u1; BX[BX0++] = d0; BX[BX0++] = d1; };
    CAR_U.forEach((uc, j) => put(j === NCAR - 1 ? uc - 8.15 : uc - 9.6, j === 0 ? uc + 8.15 : uc + 9.6, -IN_W, IN_W));
    for (let j = 0; j + 1 < NCAR; j++) put(CAR_U[j + 1] + 9.6 - 1, CAR_U[j] - 9.6 + 1, -0.55, 0.55);
  }
  const TL = { u: 0, d: 0, s: 0, o: 0 }, CLP = { u: 0, d: 0 };
  const sNear = (s, o) => { TL.u = (s - SV.s) * SV.f; TL.d = o - SV.oc; return Math.abs(TL.d) < HALF_W + RAMP_D + 1 && Math.abs(TL.u) < HALF_L + 2; };
  const passable = side => STL.doorT[side] > 0.9 && SV.speed < 0.3 && (side === 1 || !inPlatformZone(SV.s));
  const inDoor = (u, d, r) => { const side = d < 0 ? 0 : 1; if (!passable(side)) return false; for (const ud of UD) if (Math.abs(u - ud) < DOOR_HW - r + 0.05) return true; return false; };
  function interiorBoxes() {
    let n = BX0;
    for (const side of [0, 1]) if (passable(side)) for (const ud of UD) { BX[n++] = ud - DOOR_HW; BX[n++] = ud + DOOR_HW; BX[n++] = side ? 0 : -9; BX[n++] = side ? 9 : 0; }
    return n;
  }
  const rampsOn = () => passable(0);
  // the story's gates: the service stairs (see svcH) at Secretariat's far platform end and Motijheel's near one, gate side
  const GATES = HAS_STALL ? [[ST[SEC], 1], [ST[MOT], -1]].map(([st, e]) => ({ st, e, sEnd: st.s0 + e * LP, deck: ryAt(st.s0 + e * LP) + DECK_TOP })) : [];
  // stalled-train surfaces at (s, o): the car floor (inside the body), the detrainment steps at open inner doors;
  // -Infinity elsewhere. Only ones at most 0.4 m above y (a walker steps onto them, never snaps up a wall).
  let SH_IN = false; // set by stalledH: (s, o, y) is on the car floor
  function stalledH(s, o, y) {
    SH_IN = false; if (!STL.shown) return -Infinity;
    let h = -Infinity;
    if (sNear(s, o)) {
      const fl = ryAt(s) + PLAT_H, ad = Math.abs(TL.d);
      if (ad < HALF_W && Math.abs(TL.u) < HALF_L) { if (y >= fl - 1.0) { SH_IN = true; return fl; } }
      else if (TL.d < 0 && ad < HALF_W + RAMP_D && rampsOn()) for (const ud of UD) if (Math.abs(TL.u - ud) < DOOR_HW) { const r = fl + (ryAt(s) + DECK_TOP - fl) * (ad - HALF_W) / RAMP_D; if (r <= y + 0.4) h = r; break; }
    }
    return h;
  }
  // collision with the stalled train: 0 = not involved, 1 = pushed out of the body (TL.s, TL.o), 2 = inside the cars,
  // held in by the walls (TL.s, TL.o); open doors let walkers through when the train stands still
  function stalledCol(s, o, r, y) {
    if (!STL.shown || !sNear(s, o)) return 0;
    const u = TL.u, d = TL.d, ad = Math.abs(d), ry = ryAt(s), fl = ry + PLAT_H;
    if (y < ry + DECK_BOT - EYE || y > fl + 3.5) return 0;
    if (y >= fl - 0.6 && ad < HALF_W && Math.abs(u) < HALF_L) {
      clampToBoxes(u, d, r, BX, interiorBoxes(), CLP);
      TL.s = SV.s + CLP.u * SV.f; TL.o = SV.oc + CLP.d; return 2;
    }
    if (ad >= HALF_W + r || Math.abs(u) >= HALF_L + r || inDoor(u, d, r)) return 0;
    const pd = HALF_W + r - ad, pf = HALF_L + r - u, pb = u + HALF_L + r;
    TL.s = s; TL.o = o;
    if (pd <= pf && pd <= pb) TL.o = SV.oc + (d < 0 ? -1 : 1) * (HALF_W + r);
    else TL.s = SV.s + (pf <= pb ? 1 : -1) * (HALF_L + r) * SV.f;
    return 1;
  }
  // inside the span the stalled train blocks (track deck, gate stairs) or inside the train: no escapeTrack there
  function stalledHolds(s, o) {
    if (!STL.shown) return false;
    if (s > SS[SEC] + LP - 0.5 && s < SS[MOT] - LP + 0.5) return true;
    return sNear(s, o) && Math.abs(TL.d) < HALF_W + 0.5 && Math.abs(TL.u) < HALF_L + 0.5;
  }

  // stalled train meshes: the 7 train parts (variant cars with door openings), door leaves, detrainment steps,
  // and the turn-back crossover at Secretariat
  function leafGeo() {
    const g = new GB(), x0 = -DOOR_HW / 2, x1 = DOOR_HW / 2, y0 = 1.08, y1 = 3.05, t = 0.015, U = uvQ(DOORR, 0, 0.5);
    for (const sd of [-1, 1]) { const [xa, xb] = sd > 0 ? [x1, x0] : [x0, x1]; quad(g, P3(xa, y0, sd * t), P3(xb, y0, sd * t), P3(xb, y1, sd * t), P3(xa, y1, sd * t), K.white, U, [0, 0, sd]); }
    for (const x of [x0, x1]) quad(g, P3(x, y0, -t), P3(x, y0, t), P3(x, y1, t), P3(x, y1, -t), K.dark, null, [Math.sign(x), 0, 0]);
    quad(g, P3(x0, y1, -t), P3(x1, y1, -t), P3(x1, y1, t), P3(x0, y1, t), K.dark, null, [0, 1, 0]);
    return g;
  }
  function rampGeo() { // two steps from the car floor down to the deck; outwards is +z
    const g = new GB(), w = DOOR_HW - 0.1, y0 = DECK_TOP;
    for (const [z0, z1, yt] of [[0, RAMP_D / 2, 0.62], [RAMP_D / 2, RAMP_D, 0.18]]) {
      quad(g, P3(-w, yt, z0), P3(w, yt, z0), P3(w, yt, z1), P3(-w, yt, z1), K.mast, null, [0, 1, 0]);
      quad(g, P3(-w, y0, z1), P3(w, y0, z1), P3(w, yt, z1), P3(-w, yt, z1), K.mast, null, [0, 0, 1]);
      for (const sx of [-1, 1]) quad(g, P3(sx * w, y0, z0), P3(sx * w, y0, z1), P3(sx * w, yt, z1), P3(sx * w, yt, z0), K.mast, null, [sx, 0, 0]);
    }
    return g;
  }
  // instance matrix for a part at car-local (lx, ly, lz) of car pose C (flip: turned 180 degrees about y)
  function setML(im, idx, C, lx, ly, lz, flip, hide) {
    const A = im.instanceMatrix.array, o = idx * 16;
    if (hide) { for (let q = 0; q < 16; q++) A[o + q] = 0; return; }
    const c = Math.cos(C.a), s = Math.sin(C.a), cp = Math.cos(C.p), sp = Math.sin(C.p), fl = flip ? -1 : 1;
    A[o] = c * cp * fl; A[o + 1] = sp * fl; A[o + 2] = -s * cp * fl; A[o + 3] = 0;
    A[o + 4] = -c * sp; A[o + 5] = cp; A[o + 6] = s * sp; A[o + 7] = 0;
    A[o + 8] = s * fl; A[o + 9] = 0; A[o + 10] = c * fl; A[o + 11] = 0;
    A[o + 12] = C.x + lx * c * cp - ly * c * sp + lz * s; A[o + 13] = C.y + lx * sp + ly * cp; A[o + 14] = C.z - lx * s * cp + ly * s * sp + lz * c; A[o + 15] = 1;
  }
  function l2w(C, lx, ly, lz, out) {
    const c = Math.cos(C.a), s = Math.sin(C.a), cp = Math.cos(C.p), sp = Math.sin(C.p);
    out.x = C.x + lx * c * cp - ly * c * sp + lz * s; out.y = C.y + lx * sp + ly * cp; out.z = C.z - lx * s * cp + ly * s * sp + lz * c; return out;
  }
  let SIM = null, leafIM = null, rampIM = null, matWS = null, matHeadS = null, matTailS = null; const TAIL_ON = [1, 0.2, 0.1];
  const XGM = {};
  {
    const mkMesh = gb => { if (!gb.m) return null; const m = new THREE.Mesh(toGeo(gb), matS); m.castShadow = true; m.receiveShadow = true; if (m.updateMatrix) { m.matrixAutoUpdate = false; m.updateMatrix(); } if (scene) scene.add(m); return m; };
    if (HAS_STALL) {
      for (let s = XS[0]; s < XS[1] - 1e-6; s += 2) { // the turn-back crossover (shown while trains turn back)
        const sb = Math.min(XS[1], s + 2);
        for (const d of [-GAUGE, GAUGE]) {
          const oa = crossS(s) + d, ob = crossS(sb) + d, ya = ryAt(s) + 0.005, yb = ryAt(sb) + 0.005;
          const A0 = pt(s, oa - 0.036, ya), A1 = pt(s, oa + 0.036, ya), B1 = pt(sb, ob + 0.036, yb), B0 = pt(sb, ob - 0.036, yb);
          quad(XG.cross, A0, A1, B1, B0, K.railTop, null, [0, 1, 0]);
          quad(XG.cross, pt(s, oa - 0.036, ya - 0.17), A0, B0, pt(sb, ob - 0.036, yb - 0.17), K.railSide, null, null);
          quad(XG.cross, pt(s, oa + 0.036, ya - 0.17), A1, B1, pt(sb, ob + 0.036, yb - 0.17), K.railSide, null, null);
        }
      }
      const gCabV = carGeo(true, false, true), gMidPV = carGeo(false, true, true), gMidV = carGeo(false, false, true);
      matWS = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex, emissive: new THREE.Color(0xffe8c4), emissiveMap: tex, emissiveIntensity: 0 });
      matHeadS = new THREE.MeshBasicMaterial({ color: 0xfff4d6 }); matTailS = new THREE.MeshBasicMaterial({ color: 0xff2a18 });
      TAIL_ON[0] = matTailS.color.r; TAIL_ON[1] = matTailS.color.g; TAIL_ON[2] = matTailS.color.b;
      const mk = (gb, mat, count, shadow) => {
        const im = new THREE.InstancedMesh(toGeo(gb), mat, count); im.frustumCulled = false; im.castShadow = shadow; im.receiveShadow = !!shadow;
        if (im.instanceMatrix.setUsage && THREE.DynamicDrawUsage) im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.instanceMatrix.array.fill(0); im.visible = false; if (scene) scene.add(im); return im;
      };
      SIM = { cab: mk(gCabV.S, matS, 2, true), midP: mk(gMidPV.S, matS, 2, true), mid: mk(gMidV.S, matS, 2, true), litCab: mk(gCabV.L, matWS, 2, false), litMid: mk(gMidV.L, matWS, 4, false), head: mk(gLamp, matHeadS, 1, false), tail: mk(gLamp, matTailS, 1, false) };
      leafIM = mk(leafGeo(), matS, UD.length * 4, true); rampIM = mk(rampGeo(), matS, UD.length, true);
    }
    XGM.cross = mkMesh(XG.cross);
    if (XGM.cross) XGM.cross.visible = false;
    XG.cross = null;
  }
  const onStalledCar = (j, x, y, z, a, p, nose) => { const C = CPS[j]; C.x = x; C.y = y; C.z = z; C.a = a; C.p = p; C.nose = nose; };
  function placeStalled(hide) {
    const h0 = CPS[0].a;
    placeTrain(SV, hide, SIM, onStalledCar);
    STL.dHead = wrapA(CPS[0].a - h0);
    const ramps = !hide && rampsOn(); let li = 0, ri = 0;
    for (let j = 0; j < NCAR; j++) {
      const C = CPS[j], sdIn = Math.sign(SV.oc) * C.nose; // car-local +z is -nose * N and the inner side is -sign(oc) * N
      for (const d of DOORS) {
        for (const sd of [-1, 1]) { const t = smooth01(STL.doorT[sd === sdIn ? 0 : 1]); for (const hs of [-1, 1]) setML(leafIM, li++, C, d + hs * (DOOR_HW / 2 + 0.66 * t), 0, sd * 1.488, false, hide); }
        setML(rampIM, ri++, C, d, 0, sdIn * HALF_W, sdIn < 0, !ramps);
      }
    }
    for (const k in SIM) SIM[k].instanceMatrix.needsUpdate = true;
    leafIM.instanceMatrix.needsUpdate = true; rampIM.instanceMatrix.needsUpdate = true;
  }
  function showStalled(v) {
    if (!SIM) return;
    for (const k in SIM) SIM[k].visible = v; leafIM.visible = v; rampIM.visible = v;
  }
  function arrive() {
    STL.arrived = true; SV.s = S_STOP; SV.speed = 0; STL.doors[1] = true;
  }
  const DS_OUT = { v: 0, s: 0, arrived: false }; let autoStepped = false;
  function stalledStep(dt) {
    if (!HAS_STALL) return;
    // show / hide, and the service turn-back, only while no service train is in the span (or about to cross)
    if (STL.active && !STL.shown && spanClear()) { STL.shown = true; block = true; }
    if (!STL.active && STL.shown) { STL.shown = false; STL.inCab = false; }
    if (!STL.shown && block && spanClear()) block = false;
    if (XGM.cross) XGM.cross.visible = block;
    STL.ds = 0;
    if (!STL.shown) { showStalled(false); return; }
    for (const i of [0, 1]) STL.doorT[i] = clamp(STL.doorT[i] + (STL.doors[i] ? 1 : -1) * dt / 1.4, 0, 1);
    const sPrev = SV.s;
    if (STL.net && !STL.inCab) { // following the driver's client (applySnapshot)
      STL.netAge += dt; const tgt = STL.net.s + STL.net.v * Math.min(STL.netAge, 1);
      SV.speed = STL.net.v; SV.s += SV.speed * dt; SV.s += Math.abs(tgt - SV.s) > 8 ? tgt - SV.s : (tgt - SV.s) * Math.min(1, dt * 3);
      if (STL.net.ar && !STL.arrived) arrive();
      if (STL.netAge > 2) STL.net = null;
    } else if (!STL.arrived) {
      // nobody in the cab: the train coasts to a stop (gentle automatic brake)
      driveStep(SV.speed, SV.s, S_STOP, dt, STL.inCab ? STL.thr : 0, STL.inCab ? STL.brk : 0.6, null, DS_OUT);
      SV.speed = DS_OUT.v; SV.s = DS_OUT.s; if (DS_OUT.arrived) arrive();
    }
    if (STL.arrived) { SV.s = S_STOP; SV.speed = 0; }
    SV.stopped = SV.speed < 0.05; STL.sPrev = sPrev; STL.ds = SV.s - sPrev;
    wpos(SV.s, 0); const far = (WPt.x - px) ** 2 + (WPt.z - pz) ** 2 > (viewR + 400) ** 2;
    showStalled(!far); placeStalled(far);
  }

  const CAB = { x: 0, y: 0, z: 0, floorY: 0, yaw: 0, pitch: -0.05, heading: 0, dYaw: 0, kmh: 0, toStop: 0 }, MUF = { x: 0, y: 0, z: 0, yaw: 0, heading: 0, modelYaw: 0, car: 1 };
  const PPOS = { x: 0, y: 0, z: 0 }, PDOOR = { x: 0, y: 0, z: 0, u: 0 }, PCAB = { x: 0, y: 0, z: 0 };
  const CR = { dx: 0, dy: 0, dz: 0, dYaw: 0 }, TMP = { x: 0, y: 0, z: 0 };
  function cabPose() {
    if (!STL.shown) return null;
    const C = CPS[0]; l2w(C, 8.75, 2.5, 0, CAB); CAB.floorY = l2w(C, 8.75, PLAT_H, 0, TMP).y;
    CAB.heading = C.a; CAB.yaw = C.a - Math.PI / 2; CAB.dYaw = STL.dHead; CAB.kmh = Math.round(SV.speed * 3.6); CAB.toStop = Math.max(0, S_STOP - SV.s);
    return CAB;
  }
  function muftiPose() {
    if (!STL.shown) return null;
    const C = CPS[1], sdIn = Math.sign(SV.oc) * C.nose; l2w(C, 4.6, PLAT_H, -sdIn * 0.8, MUF);
    const vx = sdIn * Math.sin(C.a), vz = sdIn * Math.cos(C.a); // he faces the inner doors
    MUF.yaw = Math.atan2(-vx, -vz); MUF.heading = MUF.yaw + Math.PI / 2; MUF.modelYaw = Math.atan2(vx, vz); return MUF;
  }
  // how the train moved a body standing in it during the last update (call once per frame per body, after update)
  function carry(x, y, z) {
    if (!STL.shown || !STL.ds || !locate(x, z)) return null;
    const s = L.s, o = L.o, u = (s - STL.sPrev) * SV.f, d = o - SV.oc, fl = ryAt(s) + PLAT_H;
    if (Math.abs(d) > HALF_W + 0.3 || Math.abs(u) > HALF_L + 0.3 || y < fl - 0.8 || y > fl + 3) return null;
    wpos(s, o); const x1 = WPt.x, z1 = WPt.z, h1 = Math.atan2(-WPt.tz, WPt.tx);
    const s2 = s + STL.ds; wpos(s2, o);
    CR.dx = WPt.x - x1; CR.dz = WPt.z - z1; CR.dy = ryAt(s2) - ryAt(s); CR.dYaw = wrapA(Math.atan2(-WPt.tz, WPt.tx) - h1);
    return CR;
  }
  function forceDoors() {
    if (!STL.shown || STL.doors[0]) return null;
    STL.doors[0] = true;
    return { doors: 'open', msg: pick('The jammed doors grind open.', 'আটকে থাকা দরজাগুলো ঘষটে খুলে গেল।') };
  }
  function enterCab() {
    if (!STL.shown || STL.inCab) return null;
    STL.inCab = true; STL.power = true; STL.thr = 0; STL.brk = 0;
    const p = cabPose();
    return { cab: true, x: p.x, y: p.floorY, z: p.z, yaw: p.yaw, msg: STL.arrived ? pick(`The train stands at ${ST[MOT].en}.`, `ট্রেন ${ST[MOT].bn} স্টেশনে দাঁড়িয়ে।`)
      : pick(`You open the panel and wake the train by hand. W throttle, S brake. Take it into ${ST[MOT].en}.`, `প্যানেল খুলে হাতে ট্রেন চালু করলেন। W গতি, S ব্রেক। ${ST[MOT].bn} স্টেশনে নিয়ে চলুন।`) };
  }
  function exitCab() {
    if (!STL.inCab) return null;
    STL.inCab = false; STL.thr = 0; STL.brk = 0;
    l2w(CPS[0], 7.2, PLAT_H, 0, TMP);
    return { cab: false, x: TMP.x, y: TMP.y, z: TMP.z, yaw: CPS[0].a - Math.PI / 2, msg: STL.arrived ? pick(`${ST[MOT].en}. Everyone off.`, `${ST[MOT].bn}। সবাই নামুন।`) : pick('You leave the cab. The train coasts to a stop.', 'ক্যাব ছেড়ে দিলেন। ট্রেন ধীরে থেমে যাবে।') };
  }
  const SP = { id: '', text: '', hint: '' };
  function stalledPrompt(x, z, y = 0) {
    if (!STL.shown) return null;
    SP.hint = '';
    if (STL.inCab) {
      if (STL.arrived) { SP.id = 'metro:stalled:exit'; SP.text = pick(`E  Leave the cab · ${ST[MOT].en}`, `E  ক্যাব থেকে বের হোন · ${ST[MOT].bn}`); return SP; }
      const kmh = Math.round(SV.speed * 3.6), m = Math.max(0, Math.round(S_STOP - SV.s));
      SP.id = 'metro:stalled:drive';
      SP.text = pick(`W throttle · S brake · E leave the cab · ${kmh} km/h · ${ST[MOT].en} ${m} m`, `W গতি · S ব্রেক · E ক্যাব ছাড়ুন · ${digits(kmh)} কিমি/ঘণ্টা · ${ST[MOT].bn} ${digits(m)} মি.`);
      return SP;
    }
    if (!locate(x, z) || !sNear(L.s, L.o)) return null;
    const u = TL.u, d = TL.d, ad = Math.abs(d), ry = ryAt(L.s), fl = ry + PLAT_H;
    if (ad < HALF_W && Math.abs(u) < HALF_L && y > fl - 0.7) {
      if (!STL.arrived && u > CAR_U[0] + 2 && SV.speed < 0.3) { SP.id = 'metro:stalled:cab'; SP.text = pick('E  Take the driver\'s cab', 'E  চালকের কেবিনে বসুন'); return SP; }
      return null;
    }
    if (!STL.doors[0] && d < 0 && ad < HALF_W + 2 && Math.abs(y - (ry + DECK_TOP)) < 1.2) for (const ud of UD) if (Math.abs(u - ud) < 1.6) {
      SP.id = 'metro:stalled:force'; SP.text = pick('E  Force the jammed doors', 'E  আটকে থাকা দরজা খুলুন');
      SP.hint = pick('The doors are jammed shut. A mechanic can force them.', 'দরজাগুলো আটকে আছে। মেকানিক জোর করে খুলতে পারবে।'); return SP;
    }
    return null;
  }
  function stalledInteract(id) {
    if (id === 'metro:stalled:force') return forceDoors();
    if (id === 'metro:stalled:cab') return enterCab();
    if (id === 'metro:stalled:exit' || id === 'metro:stalled:drive') return exitCab();
    return null;
  }
  function stalledReset() {
    if (!HAS_STALL) return;
    STL.active = true; STL.doors[0] = STL.doors[1] = false; STL.doorT[0] = STL.doorT[1] = 0; STL.arrived = false; STL.inCab = false; STL.power = false;
    STL.thr = STL.brk = 0; STL.net = null; STL.ds = 0; SV.s = STL.sPrev = S_MID; SV.speed = 0; SV.stopped = true;
    if (!block) STL.shown = false; // shown again once the span is clear of service trains
  }
  const stalled = {
    get available() { return HAS_STALL; },
    get active() { return STL.active; }, get shown() { return STL.shown; }, get arrived() { return STL.arrived; }, get inCab() { return STL.inCab; },
    get doors() { return STL.doors[0] ? 'open' : 'jammed'; },
    setActive(on) { if (!HAS_STALL) return; STL.active = !!on; if (!on) { STL.inCab = false; STL.net = null; } },
    reset: stalledReset, forceDoors, enterCab, exitCab, cabPose, muftiPose, carry,
    // story points: the train (rail level), where to stand to force the nearest walkway-side door (deck level), the cab door
    pos: () => { if (!STL.shown) return null; PPOS.x = SV.x; PPOS.y = SV.y; PPOS.z = SV.z; return PPOS; },
    door(x = px, z = pz) {
      if (!STL.shown) return null; let bu = UD[0], bd = Infinity;
      for (const ud of UD) { wpos(SV.s + ud * SV.f, SV.oc - HALF_W - 0.9); const d = (WPt.x - x) ** 2 + (WPt.z - z) ** 2; if (d < bd) { bd = d; bu = ud; } }
      wpos(SV.s + bu * SV.f, SV.oc - HALF_W - 0.9); PDOOR.x = WPt.x; PDOOR.z = WPt.z; PDOOR.y = WPt.y + DECK_TOP; PDOOR.u = bu; return PDOOR;
    },
    cab: () => { if (!STL.shown) return null; l2w(CPS[0], 7.2, PLAT_H, 0, PCAB); return PCAB; },
    setInput(throttle = 0, brake = 0) { STL.thr = clamp(+throttle || 0, 0, 1); STL.brk = clamp(+brake || 0, 0, 1); },
    update: dt => { if (autoStepped) { autoStepped = false; return; } stalledStep(Math.min(Math.max(dt || 0, 0), 0.5)); }, // metro.update already does this
    prompt: stalledPrompt, interact: stalledInteract,
    state: () => ({ active: STL.active, shown: STL.shown, doors: STL.doors[0] ? 'open' : 'jammed', moving: SV.speed > 0.05, arrived: STL.arrived, x: SV.x, y: SV.y, z: SV.z, s: SV.s, speed: SV.speed, kmh: Math.round(SV.speed * 3.6), toStop: Math.max(0, S_STOP - SV.s), inCab: STL.inCab, power: STL.power, blocking: block }),
    snapshot: () => ({ a: STL.active ? 1 : 0, s: Math.round(SV.s * 100) / 100, v: Math.round(SV.speed * 100) / 100, d: (STL.doors[0] ? 1 : 0) | (STL.doors[1] ? 2 : 0), ar: STL.arrived ? 1 : 0, pw: STL.power ? 1 : 0 }),
    applySnapshot(n) {
      if (!n || !HAS_STALL) return;
      if (!!n.a !== STL.active) { if (n.a) stalledReset(); else { STL.active = false; STL.inCab = false; } }
      STL.doors[0] = !!(n.d & 1); STL.doors[1] = !!(n.d & 2); STL.power = !!n.pw;
      if (n.ar && !STL.arrived) arrive(); else if (!n.ar && STL.arrived) { STL.arrived = false; }
      if (!STL.inCab) { STL.net = { s: +n.s || S_MID, v: +n.v || 0, ar: !!n.ar }; STL.netAge = 0; }
    },
    // positions along the line (metres) and the stations either side, for tests and story placement
    info: () => (HAS_STALL ? { sMid: S_MID, sStop: S_STOP, from: { nameEn: ST[SEC].en, nameBn: ST[SEC].bn, s: SS[SEC] }, to: { nameEn: ST[MOT].en, nameBn: ST[MOT].bn, s: SS[MOT] }, gates: GATES.map(g => { wpos(g.sEnd + g.e * (GATE_RUN + 1.5), GSG * 3.7); return { x: WPt.x, z: WPt.z, y: g.deck, platformY: g.st.pY, station: g.st.en }; }) } : null),
  };

  // a night event: the nearest running service train between stations slows to a stop, waits, then goes on
  function haltTrain(seconds = 30, x = px, z = pz) {
    let best = null, bd = Infinity;
    for (const tr of trains) {
      if (tr.halt || tr.stopped) continue;
      const e = EV[tr.ev]; if (!e || e.kind !== 1 || (block && unsafeEv(tr.ev))) continue;
      const v = tr.speed; if (v < VMAX - 0.5) continue; const tb = v / HALT_BR; // at cruising speed, so it brakes evenly
      if (e.dur - tr.et - tb / 2 < VMAX / ACC + 2) continue; // and stops before its own braking for the next station
      const d = (tr.x - x) ** 2 + (tr.z - z) ** 2; if (d < bd) { bd = d; best = tr; }
    }
    if (!best) return null;
    best.halt = { ph: 0, r: 1, tb: best.speed / HALT_BR, hold: Math.max(0, +seconds || 0) };
    return best;
  }

  // ---------------------------------------------------------------- pure lookups
  // service stairs beyond the platform ends of station st (both sides): platform level at the end, down to the track bed
  // GATE_RUN further out, between SVC_IN and the parapet; -Infinity off them
  function svcH(st, s, o) {
    const ao = o < 0 ? -o : o; if (ao < SVC_IN || ao > PARA_IN) return -Infinity;
    const dd = (s < st.s0 ? st.s0 - s : s - st.s0) - LP; if (dd < 0 || dd > GATE_RUN) return -Infinity;
    return st.pY - (st.pY - st.rY - DECK_TOP) * dd / GATE_RUN;
  }
  // a station's track zone: its platforms, their ends and the service stairs (inside it walkers are lifted onto a platform)
  const inTrackZone = (st, s) => !!st && Math.abs(s - st.s0) < LP + GATE_RUN + 2;
  function heightAt(x, z, y = 0) {
    if (!locate(x, z)) return -Infinity;
    const s = L.s, o = L.o; let best = -Infinity;
    if (STL.shown) { const h = stalledH(s, o, y); if (SH_IN) return h; if (h > best) best = h; }
    const st = stationOfS(s), inPZ = st && s > st.s0 - LP && s < st.s0 + LP;
    if (inPZ) { if (Math.abs(o) < PSD) { const h = st.rY + DECK_TOP; if (h <= y + 1 && h > best) best = h; } } // the track bed between the platforms
    else if (Math.abs(o) < PARA_IN) { const h = ryAt(s) + DECK_TOP; if (h <= y + 1 && h > best) best = h; }
    if (st) {
      const A2 = st.surf;
      for (let q = 0; q < A2.length; q++) { const S2 = A2[q]; if (s < S2.sa || s > S2.sb || o < S2.oa || o > S2.ob) continue; const h = S2.sb > S2.sa ? S2.ha + (S2.hb - S2.ha) * (s - S2.sa) / (S2.sb - S2.sa) : S2.ha; if (h <= y + 1 && h > best) best = h; }
      if (!inPZ) { const h = svcH(st, s, o); if (h <= y + 0.4 && h > best) best = h; } // stepped onto, never snapped up from the side
    }
    return best;
  }
  // service trains against a walker on the track bed at (s, o, y): 0 = clear, else 1 and TL.s / TL.o = where to push them:
  // sideways out of the body (outwards to the cess; inwards between the tracks along a platform, where the platform edge
  // leaves no room outside), or off the nose / tail of a standing train when that is the shorter way out
  function trainCol(s, o, r, y, st) {
    const dk = ryAt(s) + DECK_TOP; if (y < dk - 0.6 || y > dk + 1.25) return 0;
    let got = 0;
    for (let k = 0; k < trains.length; k++) {
      const tr = trains[k], u = (s - tr.s) * tr.f; if (u <= -HALF_L - r || u >= HALF_L + r) continue;
      const oT = trackO(tr, s), d = o - oT; if (d <= -HALF_W - r || d >= HALF_W + r) continue;
      const sgT = oT > 0.5 ? 1 : oT < -0.5 ? -1 : (d < 0 ? -1 : 1), side = st && Math.abs(s - st.s0) < LP + r ? -sgT : sgT;
      const oN = oT + side * (HALF_W + r); let sN = s;
      if (tr.speed < 0.3) { const pf = HALF_L + r - u, pb = u + HALF_L + r, pl = Math.abs(oN - o); if (pf < pl && pf <= pb) sN = tr.s + (HALF_L + r) * tr.f; else if (pb < pl) sN = tr.s - (HALF_L + r) * tr.f; }
      if (sN !== s) { TL.s = sN; TL.o = o; } else { TL.s = s; TL.o = oN; }
      s = TL.s; o = TL.o; got = 1;
    }
    return got;
  }
  function collide(p, r, y = 0) {
    let hit = false;
    const CL = colG.get(gk(Math.floor(p.x / GC), Math.floor(p.z / GC)));
    if (CL) for (let q = 0; q < CL.length; q++) {
      const c = COLS[CL[q]]; if (y >= c.top || y <= c.bot - EYE) continue;
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = r + c.r;
      if (d < m) { if (d < 1e-6) p.x += m; else { p.x += dx / d * (m - d); p.z += dz / d * (m - d); } hit = true; }
    }
    if (!locate(p.x, p.z)) return hit;
    const s0 = L.s, o0 = L.o, tx = L.tx, tz = L.tz; let s = s0, o = o0;
    let doorEdge = false; // stalled train: through an open door onto Motijheel's platform
    if (STL.shown) {
      const m = stalledCol(s, o, r, y);
      if (m === 1 || (m === 2 && (TL.s !== s || TL.o !== o))) { s = TL.s; o = TL.o; hit = true; }
      if (m === 2) { const ds = s - s0, dO = o - o0; if (ds || dO) { p.x += ds * tx + dO * tz; p.z += ds * tz - dO * tx; } return hit; }
      doorEdge = sNear(s, o) && TL.d > 0 && inDoor(TL.u, TL.d, r);
    }
    let st = stationOfS(s);
    if (r <= 0.55 && NT && Math.abs(o) < PARA_IN + 0.5 && trainCol(s, o, r, y, st)) { s = TL.s; o = TL.o; hit = true; st = stationOfS(s); }
    const inPZ = st && s > st.s0 - LP - 0.3 && s < st.s0 + LP + 0.3;
    if (!inPZ) { // viaduct parapets
      const ry = ryAt(s);
      if (y > ry + DECK_BOT - EYE && y < ry + PARA_TOP - STEP_OVER) {
        const ao = Math.abs(o), sg = o < 0 ? -1 : 1;
        if (y > ry - 1.0) { if (ao > PARA_IN - r && ao < DECK_HW + 0.6) { o = sg * (PARA_IN - r); hit = true; } }
        else if (ao < DECK_HW + r) { o = sg * (DECK_HW + r); hit = true; }
      }
    }
    if (st) {
      const W2 = st.walls;
      for (let q = 0; q < W2.length; q++) {
        const w = W2[q]; if (w.psd && doorEdge) continue;
        const dx = w.sb - w.sa, dz = w.ob - w.oa, l2 = dx * dx + dz * dz || 1e-9;
        let t = ((s - w.sa) * dx + (o - w.oa) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const y0 = w.y0a + (w.y0b - w.y0a) * t, y1 = w.y1a + (w.y1b - w.y1a) * t;
        if (y <= y0 - EYE || y >= y1 - STEP_OVER) continue;
        const ex = s - (w.sa + dx * t), ez = o - (w.oa + dz * t), d = Math.hypot(ex, ez), m = r + 0.08;
        if (d >= m) continue;
        if (d < 1e-6) { const l = Math.sqrt(l2); s += -dz / l * m; o += dx / l * m; } else { s += ex / d * (m - d); o += ez / d * (m - d); }
        hit = true;
      }
      const R2 = st.ramps, wide = r > 0.55; // vehicles (half-width >= 0.62) can't use stairs: the whole flight is solid to them
      for (let q = 0; q < R2.length; q++) {
        const w = R2[q], cs = s < w.sa ? w.sa : s > w.sb ? w.sb : s, co = o < w.oa ? w.oa : o > w.ob ? w.ob : o;
        if ((s - cs) ** 2 + (o - co) ** 2 >= r * r) continue;
        const h = wide ? Math.max(w.ha, w.hb) : w.ha + (w.hb - w.ha) * (cs - w.sa) / (w.sb - w.sa);
        if (y >= h - STEP_OVER || y <= w.base - EYE) continue;
        const d1 = s - w.sa + r, d2 = w.sb - s + r, d3 = o - w.oa + r, d4 = w.ob - o + r, mn = Math.min(d1, d2, d3, d4);
        if (mn === d1) s = w.sa - r; else if (mn === d2) s = w.sb + r; else if (mn === d3) o = w.oa - r; else o = w.ob + r;
        hit = true;
      }
      // service stairs: the parapet beside them (they rise above it), and their side seen from the track bed
      const dd = (s < st.s0 ? st.s0 - s : s - st.s0) - LP;
      if (dd >= 0 && dd <= GATE_RUN + 0.5 && y > st.rY - 1.0) {
        const ao = Math.abs(o), sg = o < 0 ? -1 : 1;
        if (ao > PARA_IN - r) { if (ao < DECK_HW + 0.6) { o = sg * (PARA_IN - r); hit = true; } }
        else if (dd < GATE_RUN && ao > SVC_IN - r && ao < SVC_IN + 0.25 && y < st.pY - (st.pY - st.rY - DECK_TOP) * dd / GATE_RUN - STEP_OVER) { o = sg * (SVC_IN - r); hit = true; }
      }
    }
    const ds = s - s0, dO = o - o0;
    if (ds || dO) { p.x += ds * tx + dO * tz; p.z += ds * tz - dO * tx; }
    return hit;
  }
  function trainAt(x, z, r = 4, y) {
    let best = null, bd = Infinity;
    for (const tr of trains) {
      if (y != null && Math.abs(y - (tr.y + 2)) > 3) continue;
      const dx = tr.fx - tr.rx, dz = tr.fz - tr.rz, l2 = dx * dx + dz * dz || 1; let t = ((x - tr.rx) * dx + (z - tr.rz) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(tr.rx + dx * t - x, tr.rz + dz * t - z) - 1.5; if (d < r && d < bd) { bd = d; best = tr; }
    }
    return best;
  }

  // someone on the track deck (a save made while riding, a glitch): the nearest platform spot, else null
  function escapeTrack(x, z, y = 0) {
    if (STL.shown && locate(x, z) && stalledHolds(L.s, L.o)) return null; // the stalled train's walkway, or inside it
    if (!locate(x, z) || !nS || y < ryAt(L.s) - 1.5 || Math.abs(L.o) > (inPlatformZone(L.s) ? PSD - 0.1 : PARA_IN + 0.5)) return null;
    let st = ST[0]; for (const q of ST) if (Math.abs(q.s0 - L.s) < Math.abs(st.s0 - L.s)) st = q;
    const sg = L.o < 0 ? -1 : 1, s = clamp(L.s, st.s0 - LP + 4, st.s0 + LP - 4); wpos(s, sg * (PSD + 1.2));
    return { x: WPt.x, y: st.pY, z: WPt.z, nameEn: st.en, nameBn: st.bn };
  }

  // a walker on the track bed in a train's way: inside its body, or less than LEAD_0 + speed * LEAD_T ahead of its nose.
  // A safe spot (GS, reused): the platform on the walker's side in a station's track zone, else the cess beside the train's
  // track (clear of its body); null when nobody is in danger. Trains themselves never change.
  const GS = { x: 0, y: 0, z: 0, nameEn: '', nameBn: '', pushed: true, msg: '' };
  function threat(sT, f, speed, oT, s, o) {
    const u = (s - sT) * f, lead = speed > 0.3 ? LEAD_0 + speed * LEAD_T : 0;
    return u > -HALF_L - 0.3 && u < HALF_L + lead && Math.abs(o - oT) < HALF_W + 0.3;
  }
  function trackGuard(x, z, y) {
    if (!locate(x, z)) return null;
    const s = L.s, o = L.o, dk = ryAt(s) + DECK_TOP;
    if (y < dk - 0.6 || y > dk + 1.25 || Math.abs(o) > PARA_IN) return null;
    let oT = 0, hitT = false;
    for (let k = 0; k < trains.length && !hitT; k++) { const tr = trains[k], ot = trackO(tr, s); if (threat(tr.s, tr.f, tr.speed, ot, s, o)) { hitT = true; oT = ot; } }
    if (!hitT && STL.shown && SV.speed > 0.3 && threat(SV.s, SV.f, SV.speed, SV.oc, s, o)) { hitT = true; oT = SV.oc; }
    if (!hitT) return null;
    const st = stationOfS(s);
    if (inTrackZone(st, s)) {
      const sg = o < -0.05 ? -1 : o > 0.05 ? 1 : (oT < 0 ? -1 : 1);
      wpos(clamp(s, st.s0 - LP + 4, st.s0 + LP - 4), sg * (PSD + 1.2)); GS.y = st.pY; GS.nameEn = st.en; GS.nameBn = st.bn;
      GS.msg = pick('A train! You scramble up onto the platform.', 'ট্রেন আসছে! আপনি হাঁচড়ে-পাঁচড়ে প্ল্যাটফর্মে উঠে পড়লেন।');
    } else {
      const sg = oT > 0.5 ? 1 : oT < -0.5 ? -1 : (o < oT ? -1 : 1);
      wpos(s, sg * CESS_O); GS.y = WPt.y + DECK_TOP; GS.nameEn = ''; GS.nameBn = '';
      GS.msg = pick('A train! You press yourself flat against the parapet.', 'ট্রেন আসছে! আপনি রেলিংয়ের গা ঘেঁষে সেঁটে দাঁড়ালেন।');
    }
    GS.x = WPt.x; GS.z = WPt.z; return GS;
  }

  // ---------------------------------------------------------------- prompts and interaction
  const P_BOARD = { id: 'metro:board', text: '' }, P_ALIGHT = { id: 'metro:alight', text: '' }, P_INFO = { id: 'metro:info', text: '' };
  let boardK = -1, boardS = 0;
  const stName = i => (i >= 0 && i < nS ? pick(ST[i].en, ST[i].bn) : '');
  function prompt(x, z, y = 0) {
    if (rider) {
      const tr = trains[rider.k];
      if (tr.halted) { P_INFO.text = pick('The train has stopped between stations…', 'ট্রেনটা দুই স্টেশনের মাঝখানে থেমে গেছে…'); return P_INFO; }
      if (tr.stopped && tr.dwellLeft > 1.2) { P_ALIGHT.text = pick('E  Get off', 'E  নামুন') + ' · ' + stName(tr.station); return P_ALIGHT; }
      P_INFO.text = pick(`Next station: ${stName(tr.next)} (${Math.ceil(tr.eta)} s)`, `পরবর্তী স্টেশন: ${stName(tr.next)} (${digits(Math.ceil(tr.eta))} সে.)`); return P_INFO;
    }
    if (!NT || !locate(x, z)) return null;
    const st = inPlatformZone(L.s); if (!st) return null;
    const ao = Math.abs(L.o), ls = L.s; if (ao < PSD || ao > PSD + 1.6 || Math.abs(y - st.pY) > 0.8) return null;
    const side = L.o < 0 ? -1 : 1;
    if (Math.abs(heightAt(x, z, y) - st.pY) > 0.1) return null; // standing on the platform floor itself
    for (const tr of trains) if (tr.stopped && tr.station === st.idx && Math.sign(tr.oc) === side && tr.dwellLeft > 2.5 && Math.abs(ls - tr.s) <= NCAR * CAR_P / 2) {
      boardK = tr.k; boardS = ls; P_BOARD.text = pick('E  Board the train', 'E  ট্রেনে উঠুন'); return P_BOARD;
    }
    return null;
  }
  function interact(id) {
    if (id === 'metro:board') {
      const tr = trains[boardK]; if (!tr || rider || !tr.stopped || tr.dwellLeft <= 0.5) return null;
      const half = NCAR * CAR_P / 2 - 3;
      rider = { k: tr.k, u: clamp((boardS - tr.s) * tr.f, -half, half), f: tr.f, at: null }; updRider(); pose.dHeading = 0;
      return { ride: true, x: pose.x, y: pose.y, z: pose.z, msg: pick(`You board the train. Next stop: ${ST[tr.next].en}.`, `ট্রেনে উঠলেন। পরবর্তী স্টেশন: ${ST[tr.next].bn}।`) };
    }
    if (id === 'metro:alight') {
      if (!rider) return null; const tr = trains[rider.k]; if (!tr.stopped || tr.station < 0) return null;
      const st = ST[tr.station], s = clamp(tr.s + tr.f * rider.u, st.s0 - LP + 4, st.s0 + LP - 4), side = Math.sign(tr.oc) || 1;
      wpos(s, side * (PSD + 1.2)); rider = null;
      return { ride: false, x: WPt.x, y: st.pY, z: WPt.z, msg: pick(`You get off at ${st.en}.`, `${st.bn} স্টেশনে নামলেন।`) };
    }
    if (id === 'metro:info') { if (!rider) return null; const tr = trains[rider.k]; return { msg: P_INFO.text || stName(tr.next) }; }
    return null;
  }

  // ---------------------------------------------------------------- per-frame
  function setVisibleAround(x, z, Rv) { // by distance to each tile's square (a centre test hid the tile underfoot near its corners)
    viewR = Rv; const r2 = Rv * Rv;
    for (const t of tiles) { const dx = Math.max(0, Math.abs(t.cx - x) - FT / 2), dz = Math.max(0, Math.abs(t.cz - z) - FT / 2), v = dx * dx + dz * dz < r2; for (const m of t.meshes) m.visible = v; }
  }
  function update(dt, state) {
    if (state) { if (state.x != null) px = state.x; if (state.z != null) pz = state.z; }
    const dtc = Math.min(Math.max(dt || 0, 0), 0.5); clock += dtc;
    const day = state && state.day != null ? clamp(state.day, 0, 1) : 1, night = 1 - day;
    matL.emissiveIntensity = night * 1.35; matW.emissiveIntensity = night * 3.2;
    matHead.color.setRGB(0.75 + 0.25 * night, 0.72 + 0.24 * night, 0.62 + 0.2 * night);
    if (NT && Tc > 0) { stepTrains(dtc); if (rider) updRider(); }
    if (HAS_STALL) { // the stalled train: dark until someone wakes it from the cab
      stalledStep(dtc); autoStepped = true;
      const on = STL.power ? 1 : 0; matWS.emissiveIntensity = night * 3.2 * on;
      if (on) { matHeadS.color.setRGB(matHead.color.r, matHead.color.g, matHead.color.b); matTailS.color.setRGB(TAIL_ON[0], TAIL_ON[1], TAIL_ON[2]); }
      else { matHeadS.color.setRGB(0.05, 0.05, 0.045); matTailS.color.setRGB(0.06, 0.012, 0.008); }
    }
    // a walker on the track bed in a train's way: hand main.js a safe spot to put them on (platform or cess)
    if (!rider && state && state.x != null && state.y != null && state.y > 5) return trackGuard(state.x, state.z, state.y);
    return null;
  }
  if (NT && Tc > 0) stepTrains();

  const stations = ST.map(st => { frame(st.s0); return { x: F.x, z: F.z, y: st.pY, nameEn: st.en, nameBn: st.bn, s: st.s0, platformY: st.pY, concourseY: st.cY, railY: st.rY }; });
  stats.buildMs = Math.round(now() - T0);
  stats.cycleSeconds = Math.round(Tc);
  stats.trains = NT;
  stats.atlasDrawn = drawn;
  return {
    setVisibleAround, update, heightAt, collide, prompt, interact, trainAt, escapeTrack,
    stalled: HAS_STALL ? stalled : stalledStub(), haltTrain,
    riding: () => !!rider, riderPose: () => (rider ? pose : null), cancelRide: () => { rider = null; },
    stations, trains, tiles, stats, skipBuildings: skipB, skipRing, materials: { struct: matS, lit: matL, windows: matW, atlas: tex },
    debug: { shift, shiftRaw, line0, ST, COLS, RY, CX, CZ, n, Ltot, locate, L, frame, xz, ryAt, stationOfS, EV, Tc: () => Tc, clock: () => clock, setClock: t => { clock = t; }, evalTrain, trackO, crossK, crossM, IM, UPROF, wpos, WPt, sweepCheck: { UPROF, SPROF },
      stalled: { SV, STL, CPS, GATES, XS, crossS, SIM, XGM, block: () => block, spanClear, iD1, HOLD_T, S_MID, S_STOP, SEC, MOT, stalledH, stalledCol, TL },
      track: { svcH, trainCol, trackGuard, inTrackZone, END_OPEN, SVC_IN, GATE_RUN, GATE_W, PSD, PARA_IN, DECK_TOP, LP, HALF_W, HALF_L, CESS_O } },
  };
}
