// netroom.js: the co-op room server for Dhaka Escape (spec: docs/MULTIPLAYER.md).
// Pure and isomorphic: no imports, no DOM, no sockets, no timers. The same code runs inside the Node server
// (server/server.mjs wires it to WebSockets) and inside the host's browser (wired to WebRTC DataChannels).
// For the browser, this file is meant to be copied to game/netroom.js unchanged.
//
//   const rs = createRoomServer({ now, random, dayRate, log, makeCode, limits });
//   const h  = rs.connect(peerId, send, { close });  // send(text, droppable) delivers one JSON text to that peer;
//                                                     // droppable=true marks realtime data (pose, ai) a congested
//                                                     // transport may skip. close(code, reason) is called when the
//                                                     // room server kicks the peer (abuse); h.id is the player id.
//   rs.message(peerId, text)                          // one received message (a non-string counts as invalid)
//   rs.disconnect(peerId)                             // the transport closed
//   rs.tick(dt)                                       // dt in real seconds; call at 20 Hz or more (it flushes
//                                                     // throttled poses); the clock and weather advance by dt
//
// Player ids are assigned here and never taken from clients. Every message is validated field by field and
// rebuilt before it is relayed; unknown types are dropped.

export const PROTOCOL_VERSION = 1;

export const LIMITS = Object.freeze({
  maxPlayers: 8,          // players per room (free roam)
  storyMaxPlayers: 5,     // a story room: one player per character (STORY_HANDOFF.md)
  maxRooms: 256,          // rooms per room server
  maxMsgBytes: 4096,      // per message (UTF-8 bytes)
  maxRtcBytes: 16384,     // rtc messages only: an SDP offer with escaped line breaks can pass 4 KB
  rate: 60,               // messages per second per peer (token bucket refill)
  burst: 90,              // token bucket size: a short burst allowance above the rate
  abuseKick: 40,          // abuse score (decays with a 10 s time constant) that disconnects a peer
  nameMax: 18,
  giveMax: 50,            // items in one hand-over
  giveBurst: 10,          // hand-overs in a burst, then giveRate per second
  giveRate: 3,
  chatMax: 200,
  chatHistory: 30,
  chatBurst: 5,           // chat messages in a burst, then chatRate per second
  chatRate: 1,
  barrelsPerPlayer: 4,
  barrelsPerRoom: 32,
  barrelGapMs: 500,       // minimum time between two barrels from one player
  lootBurst: 6,           // crates in a burst, then lootRate per second
  lootRate: 1,
  lootMax: 3000,          // emptied crates tracked per room
  lootRespawnS: 900,      // DAY_SECONDS * 1.5, as in main.js
  shoveMax: 12,           // knocked parked vehicles in one message
  shovedMax: 400,         // moved parked vehicles remembered per room (for late joiners)
  poseHz: 15,
  roomTtlMs: 60000,       // an empty room is deleted after this
  helloTimeoutMs: 20000,  // a peer that has not sent hello by then is disconnected
  syncMs: 10000,          // periodic clock and weather resync
});

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no O / 0 / I / 1
const CODE_RE = /^[A-HJ-NP-Z2-9]{5}$/;
const DAY_SECONDS = 600; // main.js: one in-game day = 10 real minutes
const ANIM_RE = /^[A-Za-z_]{1,16}$/;
const VEH_T_RE = /^[a-z_]{1,12}$/;
// the story's five characters (story.js CAST): one each in a story room
export const ROLES = ['asif', 'saadad', 'shihab', 'mueen', 'nowshad'];
const TOK_RE = /^[A-Za-z0-9]{8,32}$/, TASK_RE = /^[a-z][a-z0-9_]{0,23}$/, FLAG_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,23}$/;
const RIDE_RE = /^v?\d{1,10}:[0-9]$/; // passenger seat: 'driverId:seat' in a teammate's vehicle, 'v<vehicle id>:seat' in a parked one
const GIVE_ITEMS = new Set(['food', 'water', 'med', 'fuel', 'scrap']);
const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,23}$/;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
// control characters, bidi overrides and invisible separators; ZWJ / ZWNJ stay because Bangla needs them
const STRIP_RE = /[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2028\u2029\u2066-\u2069\ufeff\ufff9-\ufffb]/g;
const LONE_SURROGATE_RE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

// ------------------------------------------------------------------ validation helpers
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const r3 = v => Math.round(v * 1000) / 1000;

export function utf8Len(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1; else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

/** Trims, strips control and bidi characters, collapses whitespace and cuts to max code points. */
export function cleanText(v, max) {
  if (typeof v !== 'string') return '';
  const s = v.slice(0, max * 4).replace(LONE_SURROGATE_RE, '').replace(/[\t\n\r\v\f]/g, ' ').replace(STRIP_RE, '').replace(/\s+/g, ' ').trim();
  const cps = Array.from(s);
  return (cps.length > max ? cps.slice(0, max).join('') : s).trim();
}

function cleanLook(v) { // the character-creator object: flat, small, primitives only
  if (!isObj(v)) return null;
  const out = {}; let n = 0;
  for (const k of Object.keys(v)) {
    if (n >= 16) break;
    if (!KEY_RE.test(k) || BAD_KEYS.has(k)) continue;
    const x = v[k];
    if (typeof x === 'number' && Number.isFinite(x)) out[k] = x;
    else if (typeof x === 'boolean' || x === null) out[k] = x;
    else if (typeof x === 'string') out[k] = cleanText(x, 32);
    else continue;
    n++;
  }
  return out;
}

function cleanJson(v, depth = 0) { // small generic JSON for ai.spawn / ai.kill; undefined means invalid
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string') return v.length <= 64 ? cleanText(v, 64) : undefined;
  if (depth >= 3) return undefined;
  if (Array.isArray(v)) {
    if (v.length > 64) return undefined;
    const out = [];
    for (const x of v) { const c = cleanJson(x, depth + 1); if (c === undefined) return undefined; out.push(c); }
    return out;
  }
  if (isObj(v)) {
    const keys = Object.keys(v); if (keys.length > 16) return undefined;
    const out = {};
    for (const k of keys) {
      if (!KEY_RE.test(k) || BAD_KEYS.has(k)) return undefined;
      const c = cleanJson(v[k], depth + 1); if (c === undefined) return undefined; out[k] = c;
    }
    return out;
  }
  return undefined;
}

function cleanAiList(v) { // [[id, x, y, z, yaw, anim, hp], ...]
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 64) return undefined;
  const out = [];
  for (const row of v) {
    if (!Array.isArray(row) || row.length > 10) return undefined;
    const r = [];
    for (const x of row) {
      if (typeof x === 'number') { if (!Number.isFinite(x) || Math.abs(x) > 1e7) return undefined; r.push(r3(x)); }
      else if (typeof x === 'string') { if (x.length > 24) return undefined; r.push(cleanText(x, 24)); }
      else if (typeof x === 'boolean' || x === null) r.push(x);
      else return undefined;
    }
    out.push(r);
  }
  return out;
}

const COORD = 20000; // the map is about ±3,060 m by ±5,530 m; this leaves room for anything a client can reach
function cleanPose(m) {
  if (!num(m.x, -COORD, COORD) || !num(m.y, -500, 5000) || !num(m.z, -COORD, COORD) || !num(m.yaw, -1e4, 1e4)) return null;
  const pitch = m.pitch === undefined ? 0 : m.pitch;
  if (!num(pitch, -10, 10)) return null;
  const anim = m.anim === undefined ? 'Idle' : m.anim;
  if (typeof anim !== 'string' || !ANIM_RE.test(anim)) return null;
  let veh = null;
  if (m.veh !== undefined && m.veh !== null) {
    const v = m.veh;
    if (!isObj(v)) return null;
    const idOk = int(v.id, 0, 1e6) || (typeof v.id === 'string' && /^[\w-]{1,24}$/.test(v.id));
    if (!idOk || typeof v.t !== 'string' || !VEH_T_RE.test(v.t)) return null;
    if (!num(v.x, -COORD, COORD) || !num(v.y ?? 0, -500, 5000) || !num(v.z, -COORD, COORD) || !num(v.a ?? 0, -1e4, 1e4)) return null;
    if (!num(v.pitch ?? 0, -10, 10) || !num(v.roll ?? 0, -10, 10) || !num(v.speed ?? 0, -1000, 1000)) return null;
    if (v.lights !== undefined && typeof v.lights !== 'boolean') return null;
    veh = { id: v.id, t: v.t, x: r3(v.x), y: r3(v.y ?? 0), z: r3(v.z), a: r3(v.a ?? 0), pitch: r3(v.pitch ?? 0), roll: r3(v.roll ?? 0), speed: r3(v.speed ?? 0), lights: !!v.lights };
  }
  let ride = null;
  if (m.ride !== undefined && m.ride !== null) { if (typeof m.ride !== 'string' || !RIDE_RE.test(m.ride)) return null; ride = m.ride; }
  const out = { x: r3(m.x), y: r3(m.y), z: r3(m.z), yaw: r3(m.yaw), pitch: r3(pitch), anim, veh, ride };
  if (m.bat === 0) out.bat = 0; // the bat is on their back (not sent: in the hand)
  return out;
}

const MOVING = 500000; // vehicle ids from here on are the moving traffic's (traffic.js): not remembered
function cleanShove(v, max) { // knocked parked vehicles: [[id, type, x, y, z, a, pitch, roll, moving 1 | 0], ...]; null means invalid
  if (!Array.isArray(v) || !v.length || v.length > max) return null;
  const out = [];
  for (const q of v) {
    if (!Array.isArray(q) || q.length !== 9 || !int(q[0], 0, 1e6) || typeof q[1] !== 'string' || !VEH_T_RE.test(q[1])) return null;
    if (!num(q[2], -COORD, COORD) || !num(q[3], -500, 5000) || !num(q[4], -COORD, COORD) || !num(q[5], -1e4, 1e4) || !num(q[6], -10, 10) || !num(q[7], -10, 10) || !int(q[8], 0, 1)) return null;
    out.push([q[0], q[1], r3(q[2]), r3(q[3]), r3(q[4]), r3(q[5]), r3(q[6]), r3(q[7]), q[8]]);
  }
  return out;
}

function cleanSdp(v) {
  if (!isObj(v) || !['offer', 'answer', 'pranswer', 'rollback'].includes(v.type)) return null;
  if (v.sdp !== undefined && (typeof v.sdp !== 'string' || v.sdp.length > 15000)) return null;
  return v.sdp === undefined ? { type: v.type } : { type: v.type, sdp: v.sdp };
}
function cleanIce(v) { // null means end of candidates; undefined means invalid
  if (v === null) return null;
  if (!isObj(v) || typeof v.candidate !== 'string' || v.candidate.length > 1024) return undefined;
  const out = { candidate: v.candidate };
  if (v.sdpMid !== undefined) { if (v.sdpMid !== null && (typeof v.sdpMid !== 'string' || v.sdpMid.length > 64)) return undefined; out.sdpMid = v.sdpMid; }
  if (v.sdpMLineIndex !== undefined) { if (v.sdpMLineIndex !== null && !int(v.sdpMLineIndex, 0, 64)) return undefined; out.sdpMLineIndex = v.sdpMLineIndex; }
  if (v.usernameFragment !== undefined) { if (v.usernameFragment !== null && (typeof v.usernameFragment !== 'string' || v.usernameFragment.length > 256)) return undefined; out.usernameFragment = v.usernameFragment; }
  return out;
}

// ------------------------------------------------------------------ the room server
export function createRoomServer(opts = {}) {
  const now = opts.now || (() => Date.now());
  const random = opts.random || Math.random;
  const dayRate = opts.dayRate ?? 24 / DAY_SECONDS; // in-game hours per real second (0.04)
  const L = { ...LIMITS, ...(opts.limits || {}) };
  const log = opts.log || (() => {});
  const peers = new Map(); // peerId -> peer
  const rooms = new Map(); // code -> room
  let nextId = 1;
  const poseGap = 1000 / L.poseHz;

  const rnd = (a, b) => a + random() * (b - a);
  const makeCode = opts.makeCode || (() => { let s = ''; for (let i = 0; i < 5; i++) s += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length) % CODE_ALPHABET.length]; return s; });

  // ---- sending
  function sendTo(p, obj, droppable = false) { if (!p.closed) { try { p.send(typeof obj === 'string' ? obj : JSON.stringify(obj), droppable); } catch { /* transport gone */ } } }
  function broadcast(room, obj, except = null, droppable = false) {
    const text = JSON.stringify(obj);
    for (const q of room.players.values()) if (q !== except) sendTo(q, text, droppable);
  }
  function error(p, msg) { // throttled per message text so a client stuck in a loop is not flooded
    const t = now(), last = p.errAt.get(msg) ?? -Infinity;
    if (t - last < 2000) return;
    if (p.errAt.size > 32) p.errAt.clear();
    p.errAt.set(msg, t); sendTo(p, { t: 'error', msg });
  }

  // ---- limits
  function bucket(p, key, rate, burst) { // token bucket stored on the peer; true if a token was taken
    const t = now(), b = p.buckets[key] || (p.buckets[key] = { tok: burst, at: t });
    b.tok = Math.min(burst, b.tok + Math.max(0, t - b.at) / 1000 * rate); b.at = t;
    if (b.tok < 1) return false;
    b.tok -= 1; return true;
  }
  function abuse(p, weight, why) {
    const t = now();
    p.abuse = p.abuse * Math.exp(-Math.max(0, t - p.abuseAt) / 10000) + weight; p.abuseAt = t;
    if (p.abuse > L.abuseKick) kick(p, 1008, why);
  }
  function kick(p, code, why) {
    if (p.closed) return;
    log(`kick player=#${p.id} reason=${why}`);
    const close = p.close;
    disconnect(p.peerId);
    try { close && close(code, why); } catch { /* ignore */ }
  }

  // ---- rooms
  function snapshotClock(r) { return { t: r3(r.clock.t), day: r.clock.day, rate: dayRate }; }
  function snapshotWeather(r) { const w = r.weather; return { rain: r3(w.rain), target: r3(w.target), left: r3(w.left), flood: r3(w.flood), did1: w.did1 }; }
  function lootLeft(r) { const t = now(), out = []; for (const [i, l] of r.loot) if (l.until > t) out.push([i, Math.ceil((l.until - t) / 1000)]); return out; }
  function playerInfo(p) { return { id: p.id, name: p.name, look: p.look, role: p.role || null }; }
  const roomMax = r => r.story ? L.storyMaxPlayers : L.maxPlayers;
  function roomMsg(r, p) {
    return { t: 'room', code: r.code, you: p.id, host: r.host, players: [...r.players.values()].map(playerInfo),
      clock: snapshotClock(r), weather: snapshotWeather(r), loot: lootLeft(r), barrels: r.barrels.map(b => [b.x, b.z, b.by]), veh: [...r.veh.values()],
      quest: { stage: r.quest.stage, accepted: r.quest.accepted }, chat: r.chat.slice(),
      story: r.story ? { beat: r.storyState.beat, tasks: { ...r.storyState.tasks }, flags: { ...r.storyState.flags } } : null,
      started: !!r.started, resume: p.role && r.saves[p.role] || null }; // started: the host has left the lobby; resume: this character's last progress
  }
  function newRoom() {
    let code = null;
    for (let i = 0; i < 100 && !code; i++) { const c = String(makeCode()).toUpperCase(); if (CODE_RE.test(c) && !rooms.has(c)) code = c; }
    if (!code) return null;
    const r = { code, players: new Map(), host: null, clock: { t: 8, day: 1 }, weather: { rain: 0, target: 0, left: 0, flood: 0, did1: false },
      loot: new Map(), barrels: [], veh: new Map(), quest: { stage: 0, accepted: false }, chat: [], emptySince: null, syncAt: now(),
      story: false, storyState: { beat: 0, tasks: {}, flags: {} }, started: false, saves: {} };
    rooms.set(code, r); return r;
  }
  function addToRoom(p, r) {
    p.room = r; p.joinedAt = now(); p.joinSeq = ++joinSeq; p.lastPoseAt = -Infinity; p.pendingPose = null;
    r.players.set(p.id, p); r.emptySince = null;
    if (r.host === null || !r.players.has(r.host)) r.host = p.id;
    sendTo(p, roomMsg(r, p));
    broadcast(r, { t: 'joined', player: playerInfo(p) }, p);
    log(`room ${r.code} join player=#${p.id} players=${r.players.size}${r.host === p.id ? ' (host)' : ''}`);
  }
  let joinSeq = 0;
  function leaveRoom(p, why) {
    const r = p.room; if (!r) return;
    r.players.delete(p.id); p.room = null; p.pendingPose = null;
    broadcast(r, { t: 'left', id: p.id });
    if (why === 'leave') sendTo(p, { t: 'left', id: p.id });
    log(`room ${r.code} ${why} player=#${p.id} players=${r.players.size}`);
    if (r.host === p.id) {
      r.host = null;
      let best = null; for (const q of r.players.values()) if (!best || q.joinSeq < best.joinSeq) best = q; // longest in the room
      if (best) { r.host = best.id; broadcast(r, { t: 'host', id: best.id }); log(`room ${r.code} host promoted player=#${best.id}`); }
    }
    if (r.players.size === 0) { r.emptySince = now(); log(`room ${r.code} empty, deleted in ${Math.round(L.roomTtlMs / 1000)} s unless someone joins`); }
  }

  // ---- message handlers: m is the parsed object, already known to be a plain object with a string t
  const H = {
    hello(p, m) {
      if (p.name !== null) return error(p, 'hello already received');
      if (m.v !== PROTOCOL_VERSION) { error(p, 'unsupported protocol version'); return kick(p, 1008, 'version'); }
      p.name = cleanText(m.name, L.nameMax) || `Player ${p.id}`;
      p.look = cleanLook(m.look);
      p.role = ROLES.includes(m.role) ? m.role : null;
      p.tok = typeof m.tok === 'string' && TOK_RE.test(m.tok) ? m.tok : null; // the same browser coming back (rejoin)
      sendTo(p, { t: 'welcome', id: p.id });
    },
    host(p) {
      if (rooms.size >= L.maxRooms) return error(p, 'server full');
      leaveRoom(p, 'leave');
      const r = newRoom(); if (!r) return error(p, 'could not create room');
      r.story = !!p.role; // a host playing a story character makes a story room (at most 5, one per character)
      log(`room ${r.code} created by player=#${p.id}`);
      addToRoom(p, r);
    },
    join(p, m) {
      if (typeof m.code !== 'string') return error(p, 'bad room code');
      const code = m.code.trim().toUpperCase();
      if (!CODE_RE.test(code)) return error(p, 'bad room code');
      const r = rooms.get(code);
      if (!r) return error(p, 'no such room');
      if (r === p.room) return error(p, 'already in this room');
      if (r.players.size >= roomMax(r)) return error(p, 'room full');
      if (r.story && p.role) {
        const q = [...r.players.values()].find(q => q.role === p.role);
        // the same player coming back while the room still holds their dropped connection: they take their character back
        if (q && p.tok && q.tok === p.tok) { log(`room ${r.code} player=#${q.id} replaced by its rejoin #${p.id}`); kick(q, 4000, 'rejoined'); }
        else if (q) return error(p, 'role taken');
      }
      leaveRoom(p, 'leave');
      addToRoom(p, r);
    },
    // the host leaves the lobby: everyone enters the world together
    start(p) {
      const r = p.room; if (!r || r.host !== p.id || r.started) return;
      r.started = true; log(`room ${r.code} started`);
      broadcast(r, { t: 'start' });
    },
    // each player's own progress (place, health, bag) about every 2 s: a rejoin with the same character resumes it
    progress(p, m) {
      const r = p.room; if (!r || !p.role) return;
      const s = cleanJson(m.s); if (!s || typeof s !== 'object' || Array.isArray(s)) return error(p, 'bad progress');
      r.saves[p.role] = s;
    },
    leave(p) { if (p.room) leaveRoom(p, 'leave'); },
    // ---- the story (story rooms): the host moves the beats and sets the shared flags; anyone completes tasks
    story(p, m) {
      const r = p.room; if (!r || !r.story) return;
      if (!int(m.beat, 0, 99)) return error(p, 'bad story');
      const arg = m.arg === undefined ? null : cleanJson(m.arg); if (arg === undefined) return error(p, 'bad story');
      if (r.host !== p.id) { // anyone may share a live pose (the train they drive, the wheel they hold) without moving the beat
        if (arg && typeof arg === 'object' && (arg.train || arg.steer !== undefined) && m.beat === r.storyState.beat) broadcast(r, { t: 'story', beat: m.beat, arg, by: p.id }, p);
        return;
      }
      r.storyState.beat = m.beat;
      broadcast(r, { t: 'story', beat: m.beat, arg, by: p.id });
    },
    task(p, m) {
      const r = p.room; if (!r || !r.story) return;
      if (typeof m.id !== 'string' || !TASK_RE.test(m.id) || typeof m.done !== 'boolean') return error(p, 'bad task');
      const T = r.storyState.tasks; if (!(m.id in T) && Object.keys(T).length >= 64) return error(p, 'too many tasks');
      T[m.id] = m.done;
      broadcast(r, { t: 'task', id: m.id, done: m.done, by: p.id });
    },
    flags(p, m) { // any player: the one who made a choice or finished a job sets the shared switch
      const r = p.room; if (!r || !r.story) return;
      if (!m.flags || typeof m.flags !== 'object' || Array.isArray(m.flags)) return error(p, 'bad flags');
      const F = r.storyState.flags;
      for (const [k, v] of Object.entries(m.flags)) {
        if (!FLAG_RE.test(k) || !(typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 24))) return error(p, 'bad flags');
        if (!(k in F) && Object.keys(F).length >= 24) return error(p, 'too many flags');
      }
      Object.assign(F, m.flags);
      broadcast(r, { t: 'flags', flags: { ...F }, by: p.id });
    },
    pose(p, m) {
      if (!p.room) return;
      const pose = cleanPose(m); if (!pose) return error(p, 'bad pose');
      const t = now();
      if (t - p.lastPoseAt >= poseGap) { p.lastPoseAt = t; p.pendingPose = null; broadcast(p.room, { t: 'pose', id: p.id, ...pose }, p, true); }
      else p.pendingPose = pose; // latest wins; tick() sends it when the next 15 Hz slot opens
    },
    shove(p, m) { // parked vehicles this player's vehicle knocked: relayed while they slide, and kept for late joiners
      const r = p.room; if (!r) return;
      const v = cleanShove(m.v, L.shoveMax); if (!v) return error(p, 'bad shove');
      for (const q of v) if (q[0] < MOVING) { r.veh.delete(q[0]); r.veh.set(q[0], [...q.slice(0, 8), 0]); if (r.veh.size > L.shovedMax) r.veh.delete(r.veh.keys().next().value); }
      // resting places go to everyone, the sender too: when two players knock the same car, all end with the same last one
      broadcast(r, { t: 'shove', by: p.id, v }, v.every(q => q[8]) ? p : null);
    },
    traf(p, m) { // the moving traffic, run by the host: rows of up to 10 numbers
      const r = p.room; if (!r || r.host !== p.id) return;
      if (!Array.isArray(m.v) || m.v.length > 80 || !m.v.every(q => Array.isArray(q) && q.length >= 7 && q.length <= 10 && q.every(x => num(x, -1e7, 1e7)))) return error(p, 'bad traffic');
      broadcast(r, { t: 'traf', v: m.v, f: m.f ? 1 : 0 }, p, true);
    },
    ai(p, m) {
      const r = p.room; if (!r || r.host !== p.id) return; // host only; a just-demoted host's late frames are dropped
      const nishi = cleanAiList(m.nishi), dogs = cleanAiList(m.dogs), bots = cleanAiList(m.bots); // bots: the host's bot friends
      const spawn = m.spawn === undefined ? null : cleanJson(m.spawn), kill = m.kill === undefined ? null : cleanJson(m.kill);
      if (nishi === undefined || dogs === undefined || bots === undefined || spawn === undefined || kill === undefined) return error(p, 'bad ai');
      broadcast(r, { t: 'ai', nishi, dogs, bots, spawn, kill }, p, true);
    },
    hit(p, m) {
      const r = p.room; if (!r || r.host === p.id) return;
      const nishiOk = int(m.nishi, 0, 1e6) || (typeof m.nishi === 'string' && /^[\w-]{1,24}$/.test(m.nishi));
      if (!nishiOk || !num(m.dmg, 0, 10000)) return error(p, 'bad hit');
      const host = r.players.get(r.host); if (host) sendTo(host, { t: 'hit', from: p.id, nishi: m.nishi, dmg: r3(m.dmg) });
    },
    loot(p, m) {
      const r = p.room; if (!r) return;
      if (!int(m.i, 0, 65535)) return error(p, 'bad loot');
      const t = now(), cur = r.loot.get(m.i);
      if (cur && cur.until > t) return sendTo(p, { t: 'loot', i: m.i, by: cur.by, left: Math.ceil((cur.until - t) / 1000) }); // already empty: resync the sender
      if (!bucket(p, 'loot', L.lootRate, L.lootBurst)) return error(p, 'looting too fast');
      if (!cur && r.loot.size >= L.lootMax) return error(p, 'too many empty crates');
      r.loot.set(m.i, { until: t + L.lootRespawnS * 1000, by: p.id });
      broadcast(r, { t: 'loot', i: m.i, by: p.id, left: L.lootRespawnS });
    },
    barrel(p, m) {
      const r = p.room; if (!r) return;
      if (!num(m.x, -COORD, COORD) || !num(m.z, -COORD, COORD)) return error(p, 'bad barrel');
      const t = now(); if (t - p.lastBarrelAt < L.barrelGapMs) return error(p, 'barrels too fast');
      p.lastBarrelAt = t;
      const b = { x: Math.round(m.x * 10) / 10, z: Math.round(m.z * 10) / 10, by: p.id }, drop = [];
      r.barrels.push(b);
      const mine = r.barrels.filter(q => q.by === p.id);
      if (mine.length > L.barrelsPerPlayer) { const old = mine[0]; r.barrels.splice(r.barrels.indexOf(old), 1); drop.push([old.x, old.z]); }
      while (r.barrels.length > L.barrelsPerRoom) { const old = r.barrels.shift(); drop.push([old.x, old.z]); }
      broadcast(r, { t: 'barrel', x: b.x, z: b.z, by: p.id, drop });
    },
    quest(p, m) {
      const r = p.room; if (!r) return;
      if (!int(m.stage, 0, 64) || typeof m.accepted !== 'boolean') return error(p, 'bad quest');
      const q = r.quest;
      if (m.stage < q.stage || m.stage > q.stage + 1) { error(p, 'quest out of sync'); return sendTo(p, { t: 'quest', stage: q.stage, accepted: q.accepted, by: null }); }
      if (m.stage === q.stage && m.accepted === q.accepted) return;
      q.stage = m.stage; q.accepted = m.accepted;
      broadcast(r, { t: 'quest', stage: q.stage, accepted: q.accepted, by: p.id });
      log(`room ${r.code} quest stage=${q.stage} accepted=${q.accepted}`);
    },
    give(p, m) { // one player hands items to another; the sender has already taken them out of their own inventory
      const r = p.room; if (!r) return;
      if (!int(m.to, 1, 2 ** 31) || m.to === p.id || typeof m.item !== 'string' || !GIVE_ITEMS.has(m.item) || !int(m.n, 1, L.giveMax)) return error(p, 'bad give');
      const to = r.players.get(m.to); if (!to) return error(p, 'give target not in room');
      if (!bucket(p, 'give', L.giveRate, L.giveBurst)) return error(p, 'giving too fast');
      sendTo(to, { t: 'give', from: p.id, name: p.name, item: m.item, n: m.n });
    },
    chat(p, m) {
      const r = p.room; if (!r) return;
      const text = cleanText(m.text, L.chatMax); if (!text) return;
      if (!bucket(p, 'chat', L.chatRate, L.chatBurst)) return error(p, 'chat too fast');
      const c = { from: p.id, name: p.name, text, at: now() };
      r.chat.push(c); if (r.chat.length > L.chatHistory) r.chat.splice(0, r.chat.length - L.chatHistory);
      broadcast(r, { t: 'chat', ...c });
    },
    rtc(p, m) {
      const r = p.room; if (!r) return;
      if (!int(m.to, 1, 2 ** 31) || m.to === p.id) return error(p, 'bad rtc target');
      const to = r.players.get(m.to); if (!to) return error(p, 'rtc target not in room');
      const hasSdp = m.sdp !== undefined, hasIce = m.ice !== undefined;
      if (hasSdp === hasIce) return error(p, 'bad rtc');
      if (hasSdp) { const sdp = cleanSdp(m.sdp); if (!sdp) return error(p, 'bad rtc'); return sendTo(to, { t: 'rtc', from: p.id, sdp }); }
      const ice = cleanIce(m.ice); if (ice === undefined) return error(p, 'bad rtc');
      sendTo(to, { t: 'rtc', from: p.id, ice });
    },
  };

  // ---- public API
  function connect(peerId, send, extra = {}) {
    if (peers.has(peerId)) disconnect(peerId);
    const t = now();
    const p = { peerId, id: nextId++, send, close: extra.close || null, name: null, look: null, room: null, joinedAt: 0, joinSeq: 0, connectedAt: t,
      buckets: {}, abuse: 0, abuseAt: t, lastPoseAt: -Infinity, pendingPose: null, lastBarrelAt: -Infinity, errAt: new Map(), closed: false };
    peers.set(peerId, p);
    return { id: p.id, peerId };
  }

  function message(peerId, data) {
    const p = peers.get(peerId); if (!p || p.closed) return;
    if (!bucket(p, 'msg', L.rate, L.burst)) { error(p, 'rate limit'); return abuse(p, 1, 'rate limit'); }
    if (typeof data !== 'string') { error(p, 'text JSON only'); return abuse(p, 1, 'binary'); }
    const bytes = data.length > L.maxRtcBytes ? Infinity : utf8Len(data);
    if (bytes > L.maxRtcBytes) { error(p, 'message too big'); return abuse(p, 5, 'oversize'); }
    let m;
    try { m = JSON.parse(data); } catch { error(p, 'bad JSON'); return abuse(p, 0.5, 'bad JSON'); }
    if (!isObj(m) || typeof m.t !== 'string') return abuse(p, 0.5, 'no type');
    if (m.t !== 'rtc' && bytes > L.maxMsgBytes) { error(p, 'message too big'); return abuse(p, 5, 'oversize'); }
    if (!Object.prototype.hasOwnProperty.call(H, m.t)) return abuse(p, 0.25, 'unknown type'); // dropped silently
    if (p.name === null && m.t !== 'hello') return error(p, 'say hello first');
    try { H[m.t](p, m); } catch (e) { log(`handler error type=${m.t}: ${e && e.message}`); error(p, 'server error'); }
  }

  function disconnect(peerId) {
    const p = peers.get(peerId); if (!p) return;
    p.closed = true; peers.delete(peerId);
    leaveRoom(p, 'disconnect');
  }

  function stepWeather(r, dt, hours) { // after updateWeather() in main.js
    const W = r.weather, c = r.clock, before = W.target;
    if (c.day === 1 && c.t >= 14 && !W.did1) { W.did1 = true; W.target = 0.95; W.left = 2.6; }
    else if (W.target === 0 && random() < 0.07 * hours) { W.target = rnd(0.45, 1); W.left = rnd(1, 4); }
    if (W.target > 0) { W.left -= hours; if (W.left <= 0) { W.target = 0; W.left = 0; } }
    W.rain += (W.target - W.rain) * (1 - Math.exp(-0.4 * dt));
    W.flood = Math.min(0.85, Math.max(0, W.flood + (W.rain > 0.45 ? 0.16 * W.rain : -0.09) * hours));
    return W.target !== before;
  }

  let lastTick = null;
  function tick(dt) {
    const t = now();
    if (dt === undefined) dt = lastTick === null ? 0 : (t - lastTick) / 1000;
    lastTick = t;
    dt = Math.max(0, Math.min(dt, 60));
    const hours = dt * dayRate;
    for (const p of [...peers.values()]) {
      if (p.pendingPose && p.room && t - p.lastPoseAt >= poseGap) {
        p.lastPoseAt = t; const pose = p.pendingPose; p.pendingPose = null;
        broadcast(p.room, { t: 'pose', id: p.id, ...pose }, p, true);
      }
      if (p.name === null && t - p.connectedAt > L.helloTimeoutMs) kick(p, 1008, 'hello timeout');
    }
    for (const r of [...rooms.values()]) {
      if (r.players.size === 0 && r.emptySince !== null && t - r.emptySince >= L.roomTtlMs) { rooms.delete(r.code); log(`room ${r.code} deleted (empty)`); continue; }
      r.clock.t += hours;
      let dayChanged = false;
      while (r.clock.t >= 24) { r.clock.t -= 24; r.clock.day++; dayChanged = true; }
      const weatherChanged = stepWeather(r, dt, hours);
      for (const [i, l] of r.loot) if (l.until <= t) r.loot.delete(i);
      const sync = t - r.syncAt >= L.syncMs;
      if (sync) r.syncAt = t;
      if (r.players.size) {
        if (sync || dayChanged) broadcast(r, { t: 'clock', clock: snapshotClock(r) });
        if (sync || weatherChanged) broadcast(r, { t: 'weather', ...snapshotWeather(r) });
      }
      if (weatherChanged) log(`room ${r.code} weather target=${r3(r.weather.target)} for ${r3(r.weather.left)} h`);
    }
  }

  return {
    connect, message, disconnect, tick, limits: L,
    stats: () => ({ peers: peers.size, rooms: rooms.size, players: [...rooms.values()].reduce((n, r) => n + r.players.size, 0) }),
    /** A read-only snapshot of one room, or null. */
    room: code => { const r = rooms.get(code); return r ? { code: r.code, host: r.host, players: [...r.players.keys()], clock: snapshotClock(r), weather: snapshotWeather(r), loot: lootLeft(r), barrels: r.barrels.map(b => [b.x, b.z, b.by]), quest: { ...r.quest }, chat: r.chat.slice() } : null; },
    /** Sets a room's clock (a host restoring a saved world, or tests) and broadcasts it. */
    setClock(code, t, day) { const r = rooms.get(code); if (!r || !num(t, 0, 24) || !int(day, 1, 1e6)) return false; r.clock.t = t % 24; r.clock.day = day; if (r.players.size) broadcast(r, { t: 'clock', clock: snapshotClock(r) }); return true; },
  };
}
