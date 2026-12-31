// net.js: the co-op client for Nishi (docs/MULTIPLAYER.md): protocol, transports, interpolation buffers, reconnect with
// back-off, latency, and voice chat. No DOM or three.js at module level, so node can import it (tests, dev/mp_bot.mjs).
//
// Transports share one interface: { kind, open(): Promise, send(text) -> bool, onmessage(text), onclose(info), close(),
// rtt?, code?, voiceLink?(playerId), onremotetrack?(playerId, stream), setMyId?(id) }
//   ws      a WebSocket to /ws on this host (server/server.mjs serves the game and the room on one port)
//   p2p     the host's browser runs the room (netroom.js createRoomServer) and accepts joiners over WebRTC
//           DataChannels: 'rel' (ordered, reliable: events, chat), 'pose' (unordered, maxRetransmits 0: pose and AI
//           snapshots) and 'sig' (renegotiation for voice, transport pings). Signalling: signal.js (Vercel API or a
//           BroadcastChannel shim for two local tabs).
//   inproc  a room server in this process (the p2p host's own client; tests and bots)
// createNet() is the client: connect({ transport: 'auto' | 'ws' | 'p2p' | 'inproc', mode: 'host' | 'join', code, name, look })
// resolves with the `room` message; events through net.on(type, cb).

import { createSignalSession, pickSignal, randomId, CODE_RE, bgTimer } from './signal.js';

export const PROTO_V = 1;
export const POSE_HZ = 15, AI_HZ = 10, INTERP_MS = 120, EXTRAP_MS = 250;
export const MAX_MSG = 4096, CHAT_MAX = 200, NAME_MAX = 18, MSG_RATE = 60;
export const ICE_SERVERS = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
// STUN and, when the deployment has a TURN service (api/turn.js), relay servers: players whose networks block direct
// connections (most mobile data in Bangladesh sits behind carrier-grade NAT) go through the relay. Asked once a page.
let iceCache = null;
export function fetchIce({ base = '/api', fetchFn = globalThis.fetch?.bind(globalThis), timeout = 4000 } = {}) {
  if (iceCache) return iceCache;
  iceCache = (async () => {
    try {
      const ac = typeof AbortController !== 'undefined' ? new AbortController() : null, to = setTimeout(() => ac?.abort(), timeout);
      const r = await fetchFn(base + '/turn', { cache: 'no-store', signal: ac?.signal }); clearTimeout(to);
      const j = r.ok ? await r.json() : null;
      if (j && Array.isArray(j.iceServers) && j.iceServers.length) return j.iceServers;
    } catch { /* no API here (local server, node): STUN only */ }
    iceCache = null; return ICE_SERVERS; // asked again next time
  })();
  return iceCache;
}
export const DEFAULT_DAY_SECONDS = 600; // one in-game day = 10 real minutes (main.js DAY_SECONDS)

// ------------------------------------------------------------------ pure helpers (tested in node)
// Names and chat: control characters and bidi overrides stripped (ZWJ / ZWNJ stay: Bangla needs them), spaces folded.
export function cleanText(s, max) {
  const t = String(s ?? '').replace(/[\t\n\r\v\f]/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩﻿]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(t).slice(0, max).join('');
}
export const normCode = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
export const validCode = s => CODE_RE.test(s);
export const wsUrlFor = loc => `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}/ws`;
export const backoffMs = (n, base = 500, cap = 15000, rnd = Math.random) => Math.round(Math.min(cap, base * 2 ** n) * (0.75 + 0.5 * rnd()));
const utf8 = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
export const byteLen = s => utf8 ? utf8.encode(s).length : s.length * 3;
export const channelOf = text => /^\{"t":"(pose|ai|traf)"/.test(text) ? 'pose' : 'rel';
const r2 = n => Math.round((+n || 0) * 100) / 100, r3 = n => Math.round((+n || 0) * 1000) / 1000;
const num = (v, lo, hi, d) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d;

// token bucket: rate per second, burst tokens
export function createLimiter(rate = MSG_RATE * 0.85, burst = 20, now = () => Date.now()) {
  let tokens = burst, last = now();
  return {
    take(cost = 1) {
      const t = now(); tokens = Math.min(burst, tokens + (t - last) / 1000 * rate); last = t;
      if (tokens < cost) return false; tokens -= cost; return true;
    },
    get tokens() { return tokens; },
  };
}

export const STORY_ROLES = ['asif', 'saadad', 'shihab', 'mueen', 'nowshad']; // netroom.js ROLES
export const ANIMS = ['Idle', 'Walk', 'Run', 'Swing', 'Pedal', 'Sit', 'Death', 'Talk',
  // the owner's clips (2026-12-30; acts.js SOLO): what a teammate is seen doing
  'Swing2', 'BatHeavy', 'HitReact', 'Eat', 'Drink', 'Bandage', 'Interact', 'Beckon', 'Wave', 'WipeSweat', 'LookAround', 'Downed', 'JumpStart', 'Fall', 'Land', 'LandHard', 'Dodge', 'GetUp', 'Revive', 'PickUp', 'Search',
  'BatIdle', 'Tired', 'Stretch', 'Sneak', 'Listen', 'Talk2', 'Talk3', 'BenchSitDown', 'BenchSit', 'BenchTea', 'BenchTalk', 'BenchStandUp', 'PassengerSit'];
export const RIDE_RE = /^v?\d{1,10}:[0-9]$/; // 'v<vehicle id>:seat': sitting in a parked vehicle; // a passenger's seat in a teammate's vehicle: 'driverId:seat'
export const GIVE_ITEMS = ['food', 'water', 'med', 'fuel', 'scrap'], GIVE_MAX = 50;
const LOWER = ['lungi', 'pants', 'salwar', 'saree'], HATS = ['none', 'tupi', 'gamchha', 'cap', 'hijab', 'orna'];
const hex = v => Number.isInteger(+v) && +v >= 0 && +v <= 0xffffff ? +v : undefined;
// a look from the character creator (main.js personOpts), checked field by field: remote looks are untrusted
export function cleanLook(l) {
  l = l && typeof l === 'object' ? l : {};
  return { female: !!l.female, skin: hex(l.skin), shirt: hex(l.shirt), lower: hex(l.lower), lowerType: LOWER.includes(l.lowerType) ? l.lowerType : undefined, hat: HATS.includes(l.hat) ? l.hat : undefined };
}

export function lerpAngle(a, b, f) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * f; }
const ANGLE_KEYS = new Set(['yaw', 'a', 'roll', 'pitch']);
// interpolate state objects (numbers lerp, angle keys take the short way, one nested level such as veh when the ids
// match; anything else switches at the half-way point)
export function lerpState(a, b, f, out = {}) {
  for (const k in b) {
    const va = a[k], vb = b[k];
    if (typeof vb === 'number' && typeof va === 'number') out[k] = ANGLE_KEYS.has(k) ? lerpAngle(va, vb, f) : va + (vb - va) * f;
    else if (vb && va && typeof vb === 'object' && typeof va === 'object' && !Array.isArray(vb) && va.id === vb.id && va.t === vb.t) out[k] = lerpState(va, vb, f, out[k] && typeof out[k] === 'object' ? out[k] : {});
    else out[k] = f < 0.5 ? (va === undefined ? vb : va) : vb;
    if (out[k] && typeof out[k] === 'object' && out[k] === vb) out[k] = { ...vb }; // never hand out the buffered object
  }
  return out;
}
// Snapshot buffer: render `delay` ms in the past, interpolating between snapshots, extrapolating at most `extrap` ms
// past the newest. Times: the sender's clock (ts) mapped onto ours with a low-envelope offset when given, else the
// arrival time. Older or duplicate snapshots (unordered channel) are dropped.
// The delay grows with the link's jitter (how late snapshots arrive past the fastest one seen, a peak that decays over
// a few seconds), up to maxDelay: on a steady link it stays at `delay`; on mobile data teammates glide a little further
// behind instead of freezing and jumping.
export function createInterp({ delay = INTERP_MS, extrap = EXTRAP_MS, max = 40, maxDelay = 450, adaptive = delay > 0 } = {}) {
  const buf = []; let off = null, jit = 0;
  const lag = () => adaptive ? Math.min(maxDelay, Math.max(delay, jit + 60)) : delay;
  return {
    push(s, recvT, sendT) {
      let t = recvT;
      if (Number.isFinite(sendT)) {
        const o = recvT - sendT;
        if (off === null || o < off || Math.abs(o - off) > 5000) off = o; else off += (o - off) * 0.01;
        t = sendT + off;
        jit = Math.max(o - off, jit * 0.985);
      }
      const L = buf.length ? buf[buf.length - 1].t : -Infinity;
      if (t <= L) { if (t < L - 3000) buf.length = 0; else return false; }
      buf.push({ t, s }); if (buf.length > max) buf.shift();
      return true;
    },
    sample(now, out = {}) {
      if (!buf.length) return null;
      const rt = now - lag();
      while (buf.length > 2 && buf[1].t <= rt) buf.shift();
      const a = buf[0];
      if (buf.length === 1 || rt <= a.t) return lerpState(a.s, a.s, 1, out);
      const b = buf[1], span = b.t - a.t;
      if (rt <= b.t) return lerpState(a.s, b.s, (rt - a.t) / span, out);
      if (span > 600) return lerpState(b.s, b.s, 1, out); // a long gap: hold, do not fling
      return lerpState(a.s, b.s, 1 + Math.min(rt - b.t, extrap) / span, out);
    },
    get last() { return buf.length ? buf[buf.length - 1].s : null; },
    get lastT() { return buf.length ? buf[buf.length - 1].t : -Infinity; },
    get size() { return buf.length; },
    get delay() { return lag(); },
    clear() { buf.length = 0; off = null; jit = 0; },
  };
}

// Room clock {t, day, rate}: t hours, day number; rate is read as hours per real second (<= 0.5), a speed multiplier
// (<= 20) or seconds per in-game day (more). Missing: the single-player pace.
export function clockRate(rate, daySeconds = DEFAULT_DAY_SECONDS) {
  const base = 24 / daySeconds;
  if (!Number.isFinite(rate) || rate <= 0) return base;
  if (rate <= 0.5) return rate; if (rate <= 20) return base * rate; return 24 / rate;
}
export function advanceClock(c, secs) {
  let t = c.t + c.hps * secs, day = c.day;
  if (t >= 24) { day += Math.floor(t / 24); t %= 24; }
  return { t, day };
}

// ------------------------------------------------------------------ messages (client -> server)
export const msg = {
  hello: (name, look, role, tok) => ({ t: 'hello', v: PROTO_V, name: cleanText(name, NAME_MAX), look: cleanLook(look), ...(STORY_ROLES.includes(role) ? { role } : {}), ...(typeof tok === 'string' && /^[A-Za-z0-9]{8,32}$/.test(tok) ? { tok } : {}) }),
  start: () => ({ t: 'start' }),
  progress: s => ({ t: 'progress', s }),
  story: (beat, arg) => ({ t: 'story', beat: beat | 0, ...(arg === undefined ? {} : { arg }) }),
  task: (id, done) => ({ t: 'task', id: String(id), done: !!done }),
  flags: f => ({ t: 'flags', flags: f }),
  host: () => ({ t: 'host' }),
  join: code => ({ t: 'join', code: normCode(code) }),
  leave: () => ({ t: 'leave' }),
  pose: p => ({ t: 'pose', x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r3(p.yaw), pitch: r2(p.pitch), anim: ANIMS.includes(p.anim) ? p.anim : 'Idle', ...(p.bat === 0 ? { bat: 0 } : {}),
    veh: p.veh ? { id: p.veh.id | 0, t: String(p.veh.t), x: r2(p.veh.x), y: r2(p.veh.y), z: r2(p.veh.z), a: r3(p.veh.a), pitch: r3(p.veh.pitch), roll: r3(p.veh.roll), speed: r2(p.veh.speed), lights: !!p.veh.lights } : null,
    ride: typeof p.ride === 'string' && RIDE_RE.test(p.ride) ? p.ride : null, // passenger seat 'driverId:seat'
    ts: Math.round(p.ts || 0) }),
  loot: i => ({ t: 'loot', i: i | 0 }),
  shove: rows => ({ t: 'shove', v: rows.map(q => [q[0] | 0, String(q[1]), r2(q[2]), r2(q[3]), r2(q[4]), r3(q[5]), r3(q[6]), r3(q[7]), q[8] ? 1 : 0]) }), // knocked parked vehicles
  barrel: (x, z) => ({ t: 'barrel', x: r2(x), z: r2(z) }),
  quest: (stage, accepted) => ({ t: 'quest', stage: stage | 0, accepted: !!accepted }),
  chat: text => ({ t: 'chat', text: cleanText(text, CHAT_MAX) }),
  give: (to, item, n) => ({ t: 'give', to: to | 0, item: GIVE_ITEMS.includes(item) ? item : '', n: Math.max(1, Math.min(GIVE_MAX, n | 0)) }),
  hit: (nishi, dmg) => ({ t: 'hit', nishi, dmg: num(dmg, 0, 50, 1) }),
  // nishi: [[id, x, y, z, yaw, anim, hp, variant, fade]], dogs: [[id, x, y, z, yaw, anim, coat]]; spawn / kill: ids
  ai: s => ({ t: 'ai', nishi: (s.nishi || []).map(n => [n[0], r2(n[1]), r2(n[2]), r2(n[3]), r2(n[4]), n[5], n[6] | 0, n[7], r2(n[8] ?? 1)]),
    dogs: (s.dogs || []).map(d => [d[0], r2(d[1]), r2(d[2]), r2(d[3]), r2(d[4]), d[5], d[6] | 0]),
    bots: (s.bots || []).map(b => [b[0], r2(b[1]), r2(b[2]), r2(b[3]), r2(b[4]), b[5], b[6] | 0]), spawn: s.spawn || [], kill: s.kill || [], tgt: s.tgt ?? null, ts: Math.round(s.ts || 0) }),
  rtc: (to, payload) => ({ t: 'rtc', to, ...payload }),
};
// JSON text, or null when it would break the 4 KB limit
export function encode(o) { const s = JSON.stringify(o); return byteLen(s) <= MAX_MSG ? s : null; }

// ------------------------------------------------------------------ transports
export function createWsTransport(url, { WS = globalThis.WebSocket, timeout = 4000 } = {}) {
  let ws = null, byUs = false;
  const tr = {
    kind: 'ws', onmessage: null, onclose: null, url,
    open() {
      return new Promise((res, rej) => {
        let done = false; byUs = false;
        try { ws = new WS(url); } catch (e) { rej(e); return; }
        const to = setTimeout(() => { if (done) return; done = true; try { ws.close(); } catch { /* */ } rej(new Error('timeout')); }, timeout);
        ws.onopen = () => { if (done) return; done = true; clearTimeout(to); res(); };
        ws.onerror = () => { if (done) return; done = true; clearTimeout(to); rej(new Error('websocket error')); };
        ws.onclose = e => { if (!done) { done = true; clearTimeout(to); rej(new Error('closed ' + e.code)); return; } if (!byUs) tr.onclose?.({ code: e.code, reason: e.reason }); };
        ws.onmessage = e => { if (typeof e.data === 'string') tr.onmessage?.(e.data); };
      });
    },
    send(text) {
      if (!ws || ws.readyState !== 1) return false;
      if (ws.bufferedAmount > (channelOf(text) === 'pose' ? 64e3 : 1e6)) return false; // a choked link: drop poses first
      ws.send(text); return true;
    },
    close() { byUs = true; try { ws?.close(1000); } catch { /* */ } },
    get ready() { return !!ws && ws.readyState === 1; },
  };
  return tr;
}

export function createInprocTransport(room, peerId) {
  let on = false;
  const tr = {
    kind: 'inproc', onmessage: null, onclose: null,
    async open() { on = true; room.connect(peerId, text => { if (on) queueMicrotask(() => { if (on) tr.onmessage?.(text); }); }); },
    send(text) { if (!on) return false; room.message(peerId, text); return true; },
    close() { if (!on) return; on = false; room.disconnect(peerId); },
    get ready() { return on; },
  };
  return tr;
}

// Perfect negotiation (W3C pattern) on one RTCPeerConnection; send(m) carries { sdp } / { ice: [candidates] }.
// Candidates are batched (one signalling request per ~250 ms) and queued until the remote description is set.
function negotiator(pc, polite, send, { batch = true } = {}) {
  let making = false, ignore = false, iceOut = [], iceT = null; const iceIn = [];
  pc.onnegotiationneeded = async () => {
    try { making = true; await pc.setLocalDescription(); send({ sdp: pc.localDescription.toJSON ? pc.localDescription.toJSON() : pc.localDescription }); }
    catch (e) { console.warn('[net] negotiation', e); } finally { making = false; }
  };
  pc.onicecandidate = ({ candidate }) => {
    if (!candidate) return;
    const c = candidate.toJSON ? candidate.toJSON() : candidate;
    if (!batch) { send({ ice: c }); return; } // rtc messages through the room carry one candidate each
    iceOut.push(c);
    if (!iceT) iceT = setTimeout(() => { iceT = null; const c = iceOut; iceOut = []; if (c.length) send({ ice: c }); }, 250);
  };
  const addIce = async c => { try { await pc.addIceCandidate(c); } catch (e) { if (!ignore) console.warn('[net] ice', e); } };
  return {
    async onSig({ sdp, ice }) {
      if (sdp) {
        const collision = sdp.type === 'offer' && (making || pc.signalingState !== 'stable');
        ignore = !polite && collision; if (ignore) return;
        await pc.setRemoteDescription(sdp);
        for (const c of iceIn.splice(0)) await addIce(c);
        if (sdp.type === 'offer') { await pc.setLocalDescription(); send({ sdp: pc.localDescription.toJSON ? pc.localDescription.toJSON() : pc.localDescription }); }
      } else if (ice) {
        for (const c of [].concat(ice)) { if (!pc.remoteDescription) iceIn.push(c); else await addIce(c); }
      }
    },
    setSend(fn) { send = fn; },
  };
}
// the link carries traffic (else renegotiation goes through the signalling mailbox); no state at all = a test double
const iceUp = pc => !pc.iceConnectionState || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed';
const sendSig = (ch, m) => { if (ch && ch.readyState === 'open') { ch.send(JSON.stringify(m)); return true; } return false; };
function pickChannel(rel, pose, text) {
  const ch = channelOf(text) === 'pose' && pose && pose.readyState === 'open' ? pose : rel;
  if (!ch || ch.readyState !== 'open') return false;
  if (ch.bufferedAmount > (ch === pose ? 64e3 : 1e6)) return false;
  ch.send(text); return true;
}

// The joiner's side: one RTCPeerConnection to 'host'.
export function createP2PJoin({ signal, code, iceServers = ICE_SERVERS, me = randomId(), timeout = 25000, RTC = globalThis.RTCPeerConnection } = {}) {
  let pc = null, rel = null, pose = null, sig = null, session = null, closed = false, neg = null, pingT = null;
  const tr = {
    kind: 'p2p', role: 'join', code, me, onmessage: null, onclose: null, onremotetrack: null, rtt: 0, hostPlayerId: null,
    async open() {
      if (!RTC) throw new Error('WebRTC is not available in this browser');
      if (!(await signal.roomExists(code))) { const e = new Error('no such room'); e.noRoom = true; throw e; }
      pc = new RTC({ iceServers });
      session = createSignalSession(signal, code, me, m => onHttp(m), { fast: 400, idle: 0 });
      neg = negotiator(pc, true, m => { if (!(iceUp(pc) && sendSig(sig, m))) session.send('host', m.sdp ? m.sdp.type : 'ice', m.sdp || m.ice); });
      pc.ontrack = e => tr.onremotetrack?.(tr.hostPlayerId, e.streams[0] || new MediaStream([e.track]));
      const opened = new Promise((res, rej) => {
        const to = setTimeout(() => rej(new Error('could not reach the host (network blocks peer-to-peer?)')), timeout);
        rel = pc.createDataChannel('rel', { ordered: true });
        pose = pc.createDataChannel('pose', { ordered: false, maxRetransmits: 0 });
        sig = pc.createDataChannel('sig', { ordered: true });
        rel.onopen = () => { clearTimeout(to); res(); };
        pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') { clearTimeout(to); rej(new Error('peer-to-peer connection failed')); } };
      });
      for (const ch of [rel, pose]) ch.onmessage = e => { if (typeof e.data === 'string') tr.onmessage?.(e.data); };
      sig.onmessage = e => onSigMsg(e.data);
      session.start(); session.hurry(timeout);
      await session.send('host', 'hello', { v: PROTO_V });
      try { await opened; } finally { session.stop(); }
      for (const ch of [rel, sig]) ch.onclose = () => end('closed');
      // a network blip (phone changing towers, wifi to mobile data): ask for new routes over the signalling mailbox, and
      // give up only if nothing works for 15 s (then net.js rejoins from scratch)
      let lostT = null;
      const lost = () => {
        if (closed || lostT) return;
        session.start(); session.hurry(15000); try { pc.restartIce?.(); } catch { /* */ }
        lostT = bgTimer.setTimeout(() => { lostT = null; if (pc && !iceUp(pc)) end('disconnected'); }, 15000);
      };
      pc.onconnectionstatechange = () => {
        const s = pc.connectionState;
        if (s === 'closed') end(s);
        else if (s === 'failed' || s === 'disconnected') lost();
        else if (s === 'connected' && lostT) { bgTimer.clear(lostT); lostT = null; session.stop(); }
      };
      pingT = bgTimer.setInterval(() => sendSig(sig, { k: 'ping', c: Date.now() }), 2000);
    },
    send: text => pickChannel(rel, pose, text),
    close() { closed = true; try { sendSig(sig, { k: 'bye' }); } catch { /* */ } cleanup(); },
    get ready() { return !!rel && rel.readyState === 'open'; },
    setMyId(id) { tr.myPlayerId = id; sendSig(sig, { k: 'me', id }); },
    voiceLink(playerId) { return pc && playerId != null && playerId === tr.hostPlayerId ? { pc, kind: 'link' } : null; },
  };
  function onHttp(m) {
    if (m.from !== 'host') return;
    if (m.kind === 'answer' || m.kind === 'offer') neg.onSig({ sdp: m.data });
    else if (m.kind === 'ice') neg.onSig({ ice: m.data });
    else if (m.kind === 'bye') end('bye');
  }
  function onSigMsg(text) {
    let m; try { m = JSON.parse(text); } catch { return; }
    if (m.sdp || m.ice) neg.onSig(m);
    else if (m.k === 'ping') sendSig(sig, { k: 'pong', c: m.c });
    else if (m.k === 'pong') { const r = Date.now() - m.c; tr.rtt = tr.rtt ? tr.rtt * 0.8 + r * 0.2 : r; }
    else if (m.k === 'me') { tr.hostPlayerId = m.id; if (tr.myPlayerId != null) sendSig(sig, { k: 'me', id: tr.myPlayerId, ack: 1 }); }
    else if (m.k === 'bye') end('bye');
  }
  function cleanup() { bgTimer.clear(pingT); session?.stop(); try { pc?.close(); } catch { /* */ } }
  function end(why) { if (closed) return; closed = true; cleanup(); tr.onclose?.({ reason: why }); }
  return tr;
}

// The host's side: runs the room server here, its own client in process, and one RTCPeerConnection per joiner.
// Joiners' `join` carries the share code; it is rewritten to the room server's own code, and `host` from a joiner is
// refused, so the in-browser server is used exactly like the node one.
export function createP2PHost({ signal, createRoomServer, roomOpts = {}, iceServers = ICE_SERVERS, RTC = globalThis.RTCPeerConnection, idlePoll = 2500, tickMs = 50 } = {}) {
  let room = null, session = null, tickT = null, pingT = null, lastTick = 0, innerCode = null, closed = false, localOn = false;
  const peers = new Map(); // signalling id -> { id, pc, rel, pose, sig, neg, attached, playerId, rtt }
  const tr = {
    kind: 'p2p', role: 'host', code: null, onmessage: null, onclose: null, onremotetrack: null, onpeer: null, rtt: 0, peers,
    async open() {
      if (!RTC) throw new Error('WebRTC is not available in this browser');
      tr.code = await signal.createRoom();
      room = createRoomServer({ now: () => Date.now(), random: Math.random, makeCode: () => tr.code, ...roomOpts }); // the room's code = the share code
      lastTick = Date.now();
      tickT = bgTimer.setInterval(() => { const t = Date.now(); room.tick?.(Math.min(5, (t - lastTick) / 1000)); lastTick = t; }, tickMs); // keeps going in a hidden tab
      room.connect('local', text => {
        if (!innerCode && text.startsWith('{"t":"room"')) { try { innerCode = JSON.parse(text).code; } catch { /* */ } }
        queueMicrotask(() => { if (localOn) tr.onmessage?.(text); });
      });
      localOn = true;
      session = createSignalSession(signal, tr.code, 'host', onHttp, { fast: 400, idle: idlePoll, onError: e => { if (e && e.status === 503) tr.onstatus?.('notConfigured'); } });
      session.start();
      pingT = bgTimer.setInterval(() => { for (const p of peers.values()) sendSig(p.sig, { k: 'ping', c: Date.now() }); }, 2000);
    },
    send(text) { if (!localOn) return false; room.message('local', text); return true; },
    close() {
      if (closed) return; closed = true; localOn = false;
      for (const p of peers.values()) { sendSig(p.sig, { k: 'bye' }); setTimeout(() => dropPeer(p, true), 250); } // let the bye go out first
      try { room.disconnect('local'); } catch { /* */ }
      bgTimer.clear(tickT); bgTimer.clear(pingT); session?.stop();
    },
    get ready() { return localOn; },
    get room() { return room; },
    setMyId(id) { tr.myPlayerId = id; for (const p of peers.values()) sendSig(p.sig, { k: 'me', id }); },
    voiceLink(playerId) { for (const p of peers.values()) if (p.playerId === playerId && p.pc) return { pc: p.pc, kind: 'link' }; return null; },
    peerOf(playerId) { for (const p of peers.values()) if (p.playerId === playerId) return p; return null; },
  };
  function onHttp(m) {
    if (!m || !m.from || closed) return;
    let p = peers.get(m.from);
    if (m.kind === 'hello') { if (p) dropPeer(p); p = newPeer(m.from); session.hurry(); return; }
    if (m.kind === 'bye') { if (p) dropPeer(p); return; }
    if (!p) { if (m.kind !== 'offer') return; p = newPeer(m.from); session.hurry(); }
    if (m.kind === 'offer' || m.kind === 'answer') p.neg.onSig({ sdp: m.data }).catch(e => console.warn('[net] host sdp', e));
    else if (m.kind === 'ice') p.neg.onSig({ ice: m.data }).catch(() => {});
  }
  function newPeer(id) {
    const pc = new RTC({ iceServers }), p = { id, pc, rel: null, pose: null, sig: null, attached: false, playerId: null, rtt: 0, t0: Date.now() };
    p.neg = negotiator(pc, false, m => { if (!(iceUp(pc) && sendSig(p.sig, m))) session.send(id, m.sdp ? m.sdp.type : 'ice', m.sdp || m.ice); });
    pc.ondatachannel = e => {
      const ch = e.channel; p[ch.label] = ch;
      if (ch.label === 'rel' || ch.label === 'pose') ch.onmessage = ev => { if (typeof ev.data === 'string' && p.attached) fromPeer(p, ev.data); };
      if (ch.label === 'sig') { ch.onmessage = ev => onPeerSig(p, ev.data); ch.onopen = () => { if (tr.myPlayerId != null) sendSig(ch, { k: 'me', id: tr.myPlayerId }); }; }
      if (ch.label === 'rel') {
        const attach = () => { if (p.attached || closed) return; p.attached = true; room.connect(id, text => pickChannel(p.rel, p.pose, text), { close: () => { sendSig(p.sig, { k: 'bye' }); dropPeer(p); } }); tr.onpeer?.('open', p); if (![...peers.values()].some(q => !q.attached)) session.calm(); };
        if (ch.readyState === 'open') attach(); else ch.onopen = attach;
        ch.onclose = () => dropPeer(p);
      }
    };
    pc.ontrack = e => tr.onremotetrack?.(p.playerId, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'closed') dropPeer(p);
      else if ((s === 'failed' || s === 'disconnected') && p.attached && !p.lostT) { // the joiner restarts ICE: listen for it
        session.hurry(15000);
        p.lostT = bgTimer.setTimeout(() => { p.lostT = null; if (!iceUp(pc)) dropPeer(p); }, 16000);
      } else if (s === 'failed' && !p.attached) dropPeer(p);
      else if (s === 'connected' && p.lostT) { bgTimer.clear(p.lostT); p.lostT = null; }
    };
    setTimeout(() => { if (!p.attached && peers.get(id) === p) dropPeer(p); }, 30000); // never connected: forget it
    peers.set(id, p); return p;
  }
  function fromPeer(p, text) {
    if (/^\{"t":"(join|host|hello)"/.test(text)) {
      let m; try { m = JSON.parse(text); } catch { return; }
      if (m.t === 'host' || m.t === 'join') { m = { t: 'join', code: innerCode || m.code }; text = JSON.stringify(m); }
    }
    room.message(p.id, text);
  }
  function onPeerSig(p, text) {
    let m; try { m = JSON.parse(text); } catch { return; }
    if (m.sdp || m.ice) p.neg.onSig(m).catch(e => console.warn('[net] renegotiate', e));
    else if (m.k === 'ping') sendSig(p.sig, { k: 'pong', c: m.c });
    else if (m.k === 'pong') { const r = Date.now() - m.c; p.rtt = p.rtt ? p.rtt * 0.8 + r * 0.2 : r; }
    else if (m.k === 'me') { p.playerId = m.id; tr.onpeer?.('id', p); }
    else if (m.k === 'bye') dropPeer(p);
  }
  function dropPeer(p, quiet) {
    if (peers.get(p.id) !== p) return;
    peers.delete(p.id); bgTimer.clear(p.lostT);
    if (p.attached) { p.attached = false; try { room.disconnect(p.id); } catch { /* */ } }
    try { p.pc.close(); } catch { /* */ }
    if (!quiet) tr.onpeer?.('close', p);
  }
  return tr;
}

// ------------------------------------------------------------------ the client
// events: room joined left host pose loot barrel quest chat hit ai rtc clock weather error status close hostleft
export function createNet({ now = () => (globalThis.performance ? performance.now() : Date.now()), loc = globalThis.location, log = () => {} } = {}) {
  const handlers = new Map();
  const emit = (type, data) => { for (const cb of handlers.get(type) || []) { try { cb(data); } catch (e) { console.error('[net] handler', type, e); } } };
  const limiter = createLimiter(MSG_RATE * 0.85, 30);
  let tr = null, opts = null, pending = null, leaving = false, reconnectN = 0, pingT = null, lastPose = -1e9, lastAI = -1e9;
  const net = {
    state: 'idle', id: null, hostId: null, code: null, room: null, transport: null, rtt: 0,
    players: new Map(), // id -> { id, name, look, buf, raw, lastT }
    clock: null,        // { t, day, hps, at }
    ai: { nishi: new Map(), dogs: new Map(), bots: new Map(), tgt: null, lastT: -1e9 }, // bots: role -> the host's bot friend
    get inRoom() { return net.state === 'inroom' || net.state === 'reconnecting'; },
    get isHost() { return net.inRoom && net.id != null && net.id === net.hostId; },
    get kind() { return tr ? tr.kind : null; },
    on(type, cb) { if (!handlers.has(type)) handlers.set(type, []); handlers.get(type).push(cb); return () => handlers.set(type, handlers.get(type).filter(f => f !== cb)); },
    emit,
    send(o) {
      if (!tr || !tr.ready) return false;
      const s = encode(o); if (!s) { log('message too large', o.t); return false; }
      if (!limiter.take()) return false;
      return tr.send(s);
    },
    async connect(o) {
      if (net.state !== 'idle' && net.state !== 'closed') throw new Error('already connected');
      opts = { transport: 'auto', ...o }; leaving = false; reconnectN = 0;
      net.state = 'connecting'; emit('status', { state: 'connecting' });
      try {
        const room = await open(opts.mode, opts.code);
        return room;
      } catch (e) { teardown(); net.state = 'closed'; throw e; }
    },
    leave() {
      leaving = true;
      if (tr) net.send(msg.leave());
      teardown(); net.state = 'closed'; emit('close', { reason: 'left' });
    },
    sendPose(p) {
      const t = now(); if (t - lastPose < 1000 / POSE_HZ - 4) return false;
      lastPose = t; return net.send(msg.pose({ ...p, ts: Date.now() }));
    },
    sendAI(s) {
      const t = now(); if (t - lastAI < 1000 / AI_HZ - 4) return false;
      lastAI = t; let m = msg.ai({ ...s, ts: Date.now() });
      if (!encode(m)) { m.dogs = []; if (!encode(m)) m.nishi = m.nishi.slice(0, 20); }
      return net.send(m);
    },
    start: () => net.send(msg.start()),
    progress: s => net.send(msg.progress(s)),
    loot: i => net.send(msg.loot(i)),
    shove: rows => net.send(msg.shove(rows)),
    traf: (v, f) => net.send({ t: 'traf', v, f: f ? 1 : 0 }), // the host's moving traffic (traffic.js rows)
    barrel: (x, z) => net.send(msg.barrel(x, z)),
    quest: (stage, accepted) => net.send(msg.quest(stage, accepted)),
    story: (beat, arg) => net.send(msg.story(beat, arg)),
    task: (id, done) => net.send(msg.task(id, done)),
    flags: f => net.send(msg.flags(f)),
    chat: text => { const m = msg.chat(text); return m.text ? net.send(m) : false; },
    hit: (nishi, dmg) => net.send(msg.hit(nishi, dmg)),
    give: (to, item, n) => net.send(msg.give(to, item, n)),
    rtc: (to, payload) => net.send(msg.rtc(to, payload)),
    // the room clock now: { t, day } (null when not in a room)
    clockNow() { const c = net.clock; return c ? advanceClock(c, (now() - c.at) / 1000) : null; },
    sample(id, t, out) { const p = net.players.get(id); return p ? p.buf.sample(t ?? now(), out) : null; },
    sampleAI(kind, id, t, out) { const e = net.ai[kind].get(id); return e ? e.buf.sample(t ?? now(), out) : null; },
    get rttMs() { return Math.round(tr && tr.rtt ? tr.rtt : net.rtt); },
  };

  async function chooseTransport(mode, code) {
    const want = opts.transport;
    if (want === 'inproc') return createInprocTransport(opts.room, opts.peerId || 'local');
    if (want === 'ws' || want === 'auto') {
      const url = opts.url || (loc ? wsUrlFor(loc) : null);
      if (url) {
        const w = createWsTransport(url, { timeout: want === 'ws' ? 6000 : 1800 });
        try { await w.open(); return w; } catch (e) { if (want === 'ws') throw new Error('could not reach the game server (' + e.message + ')'); }
      }
    }
    const signal = opts.signal || await pickSignal({ mode: opts.signalMode || 'auto' });
    const iceServers = opts.iceServers || (signal.kind === 'http' ? await fetchIce() : ICE_SERVERS);
    if (mode === 'host') {
      const mod = opts.createRoomServer ? { createRoomServer: opts.createRoomServer } : await import('./netroom.js');
      return createP2PHost({ signal, createRoomServer: mod.createRoomServer, roomOpts: opts.roomOpts, iceServers });
    }
    return createP2PJoin({ signal, iceServers, code: normCode(code), timeout: net.state === 'reconnecting' ? 10000 : 30000 }); // a relay takes a little longer
  }
  async function open(mode, code) {
    const t = await chooseTransport(mode, code);
    t.onmessage = onText; t.onclose = onClose; // before open(): an in-process room answers at once
    t.onstatus = s => emit('status', { state: s });
    tr = t; net.transport = t;
    if (t.kind !== 'ws') { try { await t.open(); } catch (e) { tr = null; net.transport = null; t.onmessage = t.onclose = null; try { t.close(); } catch { /* */ } throw e; } }
    opts.transport = t.kind === 'inproc' ? 'inproc' : t.kind; // reconnects use the same kind
    const got = new Promise((res, rej) => { pending = { res, rej, to: setTimeout(() => { pending = null; rej(new Error('no answer from the room')); }, 12000) }; });
    net.send(msg.hello(opts.name, opts.look, opts.role, opts.tok));
    if (t.kind === 'p2p' && t.role === 'join') net.send(msg.join(code));
    else if (mode === 'host') net.send(msg.host());
    else net.send(msg.join(code));
    const room = await got;
    if (t.kind === 'p2p' && t.role === 'host') net.code = t.code; // the share code; the in-browser room keeps its own
    startPing();
    return room;
  }
  function teardown() {
    clearInterval(pingT); pingT = null;
    if (pending) { clearTimeout(pending.to); pending.rej(new Error('closed')); pending = null; }
    if (tr) { tr.onmessage = tr.onclose = null; try { tr.close(); } catch { /* */ } }
    tr = null; net.transport = null;
    net.players.clear(); net.ai.nishi.clear(); net.ai.dogs.clear(); net.ai.bots.clear();
  }
  // Latency: the protocol has no ping, but a second hello is answered at once with an error ('hello already received',
  // throttled by the server to one per 2 s), so every 3 s that round trip is timed. p2p joiners use the transport's own
  // DataChannel ping instead (tr.rtt).
  let pingAt = 0;
  function startPing() {
    clearInterval(pingT); pingT = null;
    if (!tr || (tr.kind === 'p2p' && tr.role === 'join')) return;
    pingT = setInterval(() => { if (tr && tr.ready && net.inRoom) { pingAt = now(); net.send(msg.hello(opts.name, opts.look, opts.role, opts.tok)); } }, 3000);
  }
  function setClock(c) {
    if (!c || !Number.isFinite(+c.t)) return;
    net.clock = { t: +c.t % 24, day: Math.max(1, +c.day || 1), hps: clockRate(+c.rate), at: now() };
    emit('clock', net.clock);
  }
  const addPlayer = p => {
    if (!p || p.id == null || p.id === net.id) return null;
    const ex = net.players.get(p.id);
    const role = STORY_ROLES.includes(p.role) ? p.role : null;
    if (ex) { ex.name = cleanText(p.name, NAME_MAX) || ex.name; ex.look = cleanLook(p.look); ex.role = role; return ex; }
    const q = { id: p.id, name: cleanText(p.name, NAME_MAX) || '?', look: cleanLook(p.look), role, buf: createInterp(), raw: null, lastT: -1e9 };
    net.players.set(p.id, q); return q;
  };
  function onText(text) {
    let m; try { m = JSON.parse(text); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    const t = now();
    switch (m.t) {
      case 'welcome': net.id = m.id; break;
      case 'room': {
        if (m.you != null) net.id = m.you;
        net.hostId = m.host ?? net.hostId; net.code = m.code ?? net.code; net.room = m;
        const seen = new Set();
        for (const p of m.players || []) { if (p.id === net.id) continue; addPlayer(p); seen.add(p.id); }
        for (const id of [...net.players.keys()]) if (!seen.has(id)) net.players.delete(id);
        if (m.clock) setClock(m.clock);
        tr?.setMyId?.(net.id);
        const first = !!pending;
        net.state = 'inroom'; reconnectN = 0;
        if (pending) { clearTimeout(pending.to); const p = pending; pending = null; p.res(m); }
        emit('room', { ...m, first });
        break;
      }
      case 'joined': { const p = addPlayer(m.player); if (p) emit('joined', p); break; }
      case 'left': { const p = net.players.get(m.id); net.players.delete(m.id); emit('left', p || { id: m.id, name: '?' }); break; }
      case 'host': { const was = net.hostId; net.hostId = m.id; if (was !== m.id) emit('host', { id: m.id, me: m.id === net.id, was }); break; }
      case 'pose': {
        if (m.id === net.id) break;
        const p = net.players.get(m.id) || addPlayer({ id: m.id, name: '?' }); if (!p) break;
        const s = { x: +m.x || 0, y: +m.y || 0, z: +m.z || 0, yaw: +m.yaw || 0, pitch: +m.pitch || 0, anim: ANIMS.includes(m.anim) ? m.anim : 'Idle', bat: m.bat === 0 ? 0 : 1, veh: m.veh && typeof m.veh === 'object' ? m.veh : null, ride: typeof m.ride === 'string' && RIDE_RE.test(m.ride) ? m.ride : null };
        p.buf.push(s, t, Number.isFinite(m.ts) && m.ts > 0 ? m.ts : undefined); p.raw = s; p.lastT = t;
        break;
      }
      case 'ai': {
        if (net.isHost) break; // our own snapshots coming back
        const A = net.ai, ts = Number.isFinite(m.ts) && m.ts > 0 ? m.ts : undefined, live = new Set();
        for (const n of Array.isArray(m.nishi) ? m.nishi : []) {
          if (!Array.isArray(n)) continue; const id = n[0]; live.add('n' + id);
          let e = A.nishi.get(id); if (!e) A.nishi.set(id, e = { id, buf: createInterp({ delay: INTERP_MS + 40 }), v: 'nishi', hp: 3, anim: 'Float', fade: 1 });
          e.buf.push({ x: +n[1], y: +n[2], z: +n[3], yaw: +n[4] }, t, ts);
          e.anim = String(n[5] || 'Float'); e.hp = +n[6] || 0; e.v = typeof n[7] === 'string' ? n[7] : 'nishi'; e.fade = n[8] === undefined ? 1 : +n[8]; e.seen = t;
        }
        for (const d of Array.isArray(m.dogs) ? m.dogs : []) {
          if (!Array.isArray(d)) continue; const id = d[0]; live.add('d' + id);
          let e = A.dogs.get(id); if (!e) A.dogs.set(id, e = { id, buf: createInterp({ delay: INTERP_MS + 40 }), anim: 'Idle', coat: 0 });
          e.buf.push({ x: +d[1], y: +d[2], z: +d[3], yaw: +d[4] }, t, ts); e.anim = String(d[5] || 'Idle'); e.coat = d[6] | 0; e.seen = t;
        }
        for (const b of Array.isArray(m.bots) ? m.bots : []) { // [role, x, y, z, yaw, anim, shown]
          if (!Array.isArray(b) || typeof b[0] !== 'string') continue; const id = b[0]; live.add('b' + id);
          let e = A.bots.get(id); if (!e) A.bots.set(id, e = { id, buf: createInterp({ delay: INTERP_MS + 40 }), anim: 'Idle', shown: 1 });
          e.buf.push({ x: +b[1], y: +b[2], z: +b[3], yaw: +b[4] }, t, ts); e.anim = String(b[5] || 'Idle'); e.shown = b[6] | 0; e.seen = t;
        }
        for (const id of [...A.bots.keys()]) if (!live.has('b' + id)) A.bots.delete(id);
        for (const id of [...A.nishi.keys()]) if (!live.has('n' + id)) A.nishi.delete(id);
        for (const id of [...A.dogs.keys()]) if (!live.has('d' + id)) A.dogs.delete(id);
        A.tgt = m.tgt ?? null; A.lastT = t;
        emit('ai', m);
        break;
      }
      case 'clock': setClock(m.clock || m); break;
      case 'error': {
        if (m.msg === 'hello already received') { if (pingAt) { const r = now() - pingAt; pingAt = 0; net.rtt = net.rtt ? net.rtt * 0.7 + r * 0.3 : r; } break; } // our latency probe
        // while connecting or reconnecting, an error answers our hello / host / join
        if (pending) { clearTimeout(pending.to); const p = pending; pending = null; p.rej(Object.assign(new Error(String(m.msg || 'error')), { server: true })); break; }
        emit('error', m); break;
      }
      default:
        if (m.clock) setClock(m.clock);
        emit(m.t, m);
    }
  }
  async function onClose(info) {
    if (leaving || !tr) return;
    const was = tr; was.onmessage = was.onclose = null; tr = null; net.transport = null;
    clearInterval(pingT); pingT = null;
    const wasHost = net.isHost, kind = was.kind, role = was.role;
    if (kind === 'p2p' && role === 'host') { teardown(); net.state = 'closed'; emit('close', { reason: 'host transport closed' }); return; }
    if (kind === 'p2p' && info && info.reason === 'bye') { teardown(); net.state = 'closed'; emit('hostleft', { reason: 'bye' }); return; }
    net.state = 'reconnecting'; emit('status', { state: 'reconnecting', info });
    const maxN = kind === 'p2p' ? 2 : 8;
    while (!leaving && reconnectN < maxN) {
      await new Promise(r => setTimeout(r, backoffMs(reconnectN++, kind === 'p2p' ? 1000 : 500)));
      if (leaving) return;
      emit('status', { state: 'reconnecting', attempt: reconnectN });
      try {
        net.players.clear();
        const room = await open('join', net.code);
        emit('status', { state: 'reconnected', room });
        return;
      } catch (e) {
        if (tr) { tr.onmessage = tr.onclose = null; try { tr.close(); } catch { /* */ } tr = null; }
        if (kind === 'p2p' && (e.noRoom || reconnectN >= maxN)) break;
        if (e.server && kind === 'ws') { // the room is gone (we were alone in it): open a new one with the same state
          net.rehosting = true; // the 'room' that follows is empty: the game pushes its own state into it
          try { const room = await open('host'); emit('status', { state: 'rehosted', room, wasHost }); return; } catch { /* keep trying */ } finally { net.rehosting = false; }
        }
      }
    }
    if (leaving) return;
    teardown(); net.state = 'closed';
    emit(kind === 'p2p' ? 'hostleft' : 'close', { reason: 'lost connection' });
  }
  return net;
}

// ------------------------------------------------------------------ voice chat (WebRTC audio)
// Full mesh of audio between players. With the p2p transport the link to the host reuses that RTCPeerConnection
// (the track is added and renegotiated over its 'sig' channel); every other pair (ws mode, or joiner to joiner) gets its
// own connection signalled with `rtc` messages through the room. The microphone is asked for only on enable().
// Remote audio: MediaStreamSource -> analyser (speaking level) -> gain (mute) -> near gain -> PannerNode at the player ->
// speakers, on the game's AudioContext; the AudioListener follows the camera (update()).
// The team radio (setRadio(true), after the relay task): a player more than `range` m (60) away is routed around the
// panner instead, through a walkie-talkie chain (300-3000 Hz band-pass, light overdrive, a compressor for one fixed
// level wherever they are, a faint hiss while they talk) with a squelch click as they start and a squelch tail as they
// stop. Nearer players stay positional. Off by default. isRadio(id): heard over the radio right now.
export function createVoice({ net, getAC, getPos, onStatus = () => {}, onChange = () => {}, iceServers = ICE_SERVERS, RTC = globalThis.RTCPeerConnection, getOut = () => null } = {}) {
  const peers = new Map();  // player id -> { pc?, neg?, link?, sender?, stream?, nodes?, el?, level, muted, far?, radio?, rtalk? }
  const muted = new Set();
  let local = null, track = null, openMic = false, ptt = false, enabling = null, localAn = null, localLevel = 0, buf = null;
  let radio = false, radioRange = 60, hissBuf = null;
  const RADIO_LEVEL = 0.9;
  const voice = {
    get enabled() { return !!track; }, get openMic() { return openMic; }, get talking() { return !!track && track.enabled; },
    get localLevel() { return localLevel; },
    async enable() {
      if (track) return true; if (enabling) return enabling;
      enabling = (async () => {
        try {
          if (!globalThis.navigator?.mediaDevices?.getUserMedia) throw new Error('nomedia');
          local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
          track = local.getAudioTracks()[0]; track.enabled = openMic;
          const AC = getAC(); if (AC) { localAn = AC.createAnalyser(); localAn.fftSize = 512; AC.createMediaStreamSource(local).connect(localAn); }
          for (const id of net.players.keys()) ensurePeer(id, true);
          onStatus('on'); onChange(); return true;
        } catch (e) {
          local = track = null;
          onStatus(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : e && e.name === 'NotFoundError' ? 'nomic' : 'error', e);
          return false;
        } finally { enabling = null; }
      })();
      return enabling;
    },
    disable() { // mic off for good (tracks stopped); connections stay for listening
      if (!track) return; track.stop(); for (const p of peers.values()) if (p.sender) { try { p.sender.replaceTrack(null); } catch { /* */ } }
      local = track = null; localAn = null; onStatus('off'); onChange();
    },
    setOpenMic(on) { openMic = !!on; if (track) track.enabled = openMic || ptt; onChange(); },
    setPTT(down) { if (ptt === !!down) return; ptt = !!down; if (track) track.enabled = openMic || ptt; onChange(); },
    mute(id, on) { if (on) muted.add(id); else muted.delete(id); const p = peers.get(id); if (p?.nodes) p.nodes.gain.gain.value = on ? 0 : 1; onChange(); },
    isMuted: id => muted.has(id),
    // the team radio: far players (beyond `range` m) come over the walkie-talkie chain at a fixed level
    setRadio(on, { range } = {}) {
      radio = !!on; if (range > 0) radioRange = range;
      if (!radio) { const AC = getAC(); for (const p of peers.values()) if (p.far) route(p, false, AC); }
      onChange();
    },
    get radio() { return radio; },
    get radioRange() { return radioRange; },
    isRadio: id => !!peers.get(id)?.far,
    level: id => peers.get(id)?.level || 0,
    speaking: id => (peers.get(id)?.level || 0) > 0.025,
    hasAudio: id => !!peers.get(id)?.nodes,
    // player joined (call for everyone already there too): connect if our mic is on
    playerJoined(id) { if (track) ensurePeer(id, true); },
    playerLeft(id) { drop(id); },
    remoteTrack(id, stream) { if (id == null) return; const p = peers.get(id) || newEntry(id); p.stream = stream; attach(p); },
    // `rtc` message from the room
    async onRtc(m) {
      if (m.from == null || (!m.sdp && !m.ice)) return;
      const p = ensurePeer(m.from, false); if (!p || !p.neg) return;
      try { await p.neg.onSig({ sdp: m.sdp, ice: m.ice }); } catch (e) { console.warn('[voice] signalling', e); }
    },
    update(cam) { // per frame: listener at the camera, panners at the players, speaking levels
      const AC = getAC(); if (!AC) return;
      const L = AC.listener, e = cam.matrixWorld && cam.matrixWorld.elements, up = cam.up;
      if (e) { const n = Math.hypot(e[8], e[9], e[10]) || 1; _dir.x = -e[8] / n; _dir.y = -e[9] / n; _dir.z = -e[10] / n; } // the camera looks down its -Z
      const f = _dir;
      if (L.positionX) { L.positionX.value = cam.position.x; L.positionY.value = cam.position.y; L.positionZ.value = cam.position.z; L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z; L.upX.value = up.x; L.upY.value = up.y; L.upZ.value = up.z; }
      else { L.setPosition?.(cam.position.x, cam.position.y, cam.position.z); L.setOrientation?.(f.x, f.y, f.z, up.x, up.y, up.z); }
      for (const p of peers.values()) {
        if (p.stream && !p.nodes) attach(p);
        if (!p.nodes) continue;
        const pos = getPos(p.id);
        if (pos) { const P = p.nodes.pan; if (P.positionX) { P.positionX.value = pos.x; P.positionY.value = pos.y + 1.6; P.positionZ.value = pos.z; } else P.setPosition?.(pos.x, pos.y + 1.6, pos.z); }
        p.level = p.level * 0.7 + rms(p.nodes.an) * 0.3;
        if (radio && pos) { // over the radio beyond the range (4 m of hysteresis so a player at the edge does not flicker)
          const d = Math.hypot(pos.x - cam.position.x, pos.z - cam.position.z), far = p.far ? d > radioRange - 4 : d > radioRange + 4;
          if (far !== !!p.far) route(p, far, AC);
        }
        if (p.far) squelchUpdate(p, AC);
      }
      localLevel = localAn && track && track.enabled ? localLevel * 0.7 + rms(localAn) * 0.3 : 0;
    },
    closeAll() { for (const id of [...peers.keys()]) drop(id); if (track) track.stop(); local = track = null; localAn = null; },
    get peers() { return peers; },
  };
  const _dir = { x: 0, y: 0, z: -1 };
  function rms(an) {
    if (!buf || buf.length !== an.fftSize) buf = new Float32Array(an.fftSize);
    an.getFloatTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }
  function newEntry(id) { const p = { id, level: 0 }; peers.set(id, p); return p; }
  function ensurePeer(id, withMic) {
    if (id == null || id === net.id || !RTC) return null;
    let p = peers.get(id) || newEntry(id);
    const link = net.transport?.voiceLink?.(id);
    if (link) { // reuse the data connection to/from the host
      p.link = link.pc;
      if (withMic && track && !p.sender) { try { p.sender = link.pc.addTrack(track, local); } catch (e) { console.warn('[voice] addTrack', e); } }
      return p;
    }
    if (!p.pc) {
      const pc = new RTC({ iceServers }); p.pc = pc;
      p.neg = negotiator(pc, +net.id > +id, m => net.rtc(id, m), { batch: false });
      pc.ontrack = e => { p.stream = e.streams[0] || new MediaStream([e.track]); attach(p); };
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') onStatus('peerFailed', id); };
    }
    if (withMic && track && !p.sender) {
      const tx = p.pc.getTransceivers?.().find(t => t.receiver.track?.kind === 'audio' && !t.sender.track);
      if (tx) { tx.direction = 'sendrecv'; tx.sender.replaceTrack(track); p.sender = tx.sender; } // the direction change renegotiates
      else p.sender = p.pc.addTrack(track, local);
    }
    return p;
  }
  function attach(p) {
    const AC = getAC(); if (!AC || p.nodes || !p.stream) return;
    try {
      const el = new Audio(); el.srcObject = p.stream; el.muted = true; el.play?.().catch(() => {}); p.el = el; // Chrome only feeds WebAudio from a playing element
      const src = AC.createMediaStreamSource(p.stream), an = AC.createAnalyser(), gain = AC.createGain(), pan = AC.createPanner();
      an.fftSize = 512; gain.gain.value = muted.has(p.id) ? 0 : 1;
      pan.panningModel = 'HRTF'; pan.distanceModel = 'inverse'; pan.refDistance = 4; pan.maxDistance = 120; pan.rolloffFactor = 1.1;
      const near = AC.createGain(); near.gain.value = 1;
      src.connect(an); src.connect(gain); gain.connect(near); near.connect(pan); pan.connect(getOut() || AC.destination); // (the mixer's voice bus)
      p.nodes = { src, an, gain, near, pan }; onChange();
    } catch (e) { console.warn('[voice] audio graph', e); }
  }
  // ---- the team radio
  const setG = (prm, v, AC) => { if (prm.setTargetAtTime && AC && Number.isFinite(AC.currentTime)) { prm.cancelScheduledValues?.(AC.currentTime); prm.setTargetAtTime(v, AC.currentTime, 0.06); } else prm.value = v; };
  function radioChain(p, AC) { // mute gain -> band-pass -> overdrive -> compressor -> level -> the chat bus (built on first use)
    if (p.radio) return p.radio;
    try {
      const hp = AC.createBiquadFilter(), lp = AC.createBiquadFilter(), drive = AC.createGain(), sh = AC.createWaveShaper(), comp = AC.createDynamicsCompressor(), out = AC.createGain();
      hp.type = 'highpass'; hp.frequency.value = 300; hp.Q.value = 0.7; lp.type = 'lowpass'; lp.frequency.value = 3000; lp.Q.value = 0.9;
      drive.gain.value = 2.5; const c = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 127.5 - 1; c[i] = Math.tanh(x * 1.6) / Math.tanh(1.6); } sh.curve = c;
      comp.threshold.value = -32; comp.knee.value = 8; comp.ratio.value = 8; comp.attack.value = 0.005; comp.release.value = 0.15; out.gain.value = 0;
      p.nodes.gain.connect(hp); hp.connect(lp); lp.connect(drive); drive.connect(sh); sh.connect(comp); comp.connect(out); out.connect(getOut() || AC.destination);
      p.radio = { hp, lp, drive, sh, comp, out, fx: lp, hiss: null };
    } catch (e) { console.warn('[voice] radio chain', e); p.radio = null; }
    return p.radio;
  }
  function route(p, far, AC) {
    if (!p.nodes) return;
    if (far && !radioChain(p, AC)) far = false; // no radio graph (old browser): stay positional
    p.far = far;
    setG(p.nodes.near.gain, far ? 0 : 1, AC);
    if (p.radio) setG(p.radio.out.gain, far ? RADIO_LEVEL : 0, AC);
    if (!far && p.rtalk) { squelch(p, false, AC); p.rtalk = false; }
    onChange();
  }
  function noise(AC) {
    if (!hissBuf) { hissBuf = AC.createBuffer(1, AC.sampleRate | 0, AC.sampleRate); const d = hissBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    return hissBuf;
  }
  // the squelch: a click and a hiss bed as they key up; the "kssh" tail as they let go
  function squelch(p, start, AC) {
    const R = p.radio; if (!R) return;
    if (!start && R.hiss) { try { R.hiss.stop(AC.currentTime + 0.03); } catch { /* */ } R.hiss = null; }
    if (muted.has(p.id)) return;
    try {
      const t = AC.currentTime + 0.01, s = AC.createBufferSource(), g = AC.createGain(); s.buffer = noise(AC); s.connect(g); g.connect(R.fx);
      if (start) {
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05); s.start(t, Math.random() * 0.5); s.stop(t + 0.06);
        const o = AC.createOscillator(), og = AC.createGain(); o.type = 'square'; o.frequency.value = 1250; o.connect(og); og.connect(R.fx);
        og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.12, t + 0.003); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.035); o.start(t); o.stop(t + 0.04);
        if (!R.hiss) { const h = AC.createBufferSource(), hg = AC.createGain(); h.buffer = noise(AC); h.loop = true; hg.gain.value = 0.012; h.connect(hg); hg.connect(R.fx); h.start(t); R.hiss = h; }
      } else {
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.01); g.gain.setValueAtTime(0.35, t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24); s.start(t, Math.random() * 0.5); s.stop(t + 0.26);
      }
    } catch (e) { console.warn('[voice] squelch', e); }
  }
  function squelchUpdate(p, AC) { // keyed up while they speak; let go after 0.35 s of quiet
    const now = Number.isFinite(AC.currentTime) ? AC.currentTime : 0, talk = p.level > 0.025;
    if (talk) { p.quietAt = null; if (!p.rtalk) { p.rtalk = true; squelch(p, true, AC); } }
    else if (p.rtalk) { if (p.quietAt == null) p.quietAt = now; else if (now - p.quietAt > 0.35) { p.rtalk = false; p.quietAt = null; squelch(p, false, AC); } }
  }
  function drop(id) {
    const p = peers.get(id); if (!p) return;
    peers.delete(id);
    if (p.nodes) { try { p.nodes.src.disconnect(); p.nodes.gain.disconnect(); p.nodes.near?.disconnect(); p.nodes.pan.disconnect(); } catch { /* */ } }
    if (p.radio) { try { p.radio.hiss?.stop(); p.radio.out.disconnect(); } catch { /* */ } }
    if (p.el) { p.el.srcObject = null; }
    if (p.pc) { try { p.pc.close(); } catch { /* */ } }
    if (p.link && p.sender) { try { p.link.removeTrack(p.sender); } catch { /* */ } }
    onChange();
  }
  return voice;
}
