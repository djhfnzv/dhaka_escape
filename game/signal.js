// signal.js: WebRTC signalling for peer-to-peer co-op (the host's browser runs the room, see net.js).
//
// Two back ends with one interface:
//   createHttpSignal({ base: '/api' })  the Vercel API in api/ (room.js, signal.js):
//       POST /api/room -> { code }                  GET /api/room?code=XXXXX -> { exists }
//       POST /api/signal { room, from, to, kind, data } -> { ok }   (kind: hello offer answer ice bye; 404 = no room)
//       GET  /api/signal?room=XXXXX&me=<id> -> { msgs: [{ from, kind, data, at }] }   (drains the mailbox)
//       503 { error } = no Upstash Redis on the deployment yet; 429 = rate limited (back off)
//   createLocalSignal()  an in-browser shim over BroadcastChannel, so two tabs on one machine can connect with no API
//       (python tools/serve.py, or ?signal=local)
// Both: { kind, createRoom() -> code, roomExists(code) -> bool, send(room, from, to, kind, data), poll(room, me) -> msgs,
//         listen?(room, me) }.
// createSignalSession(sig, room, me, onMsg) polls one mailbox: every 400 ms while peers are connecting (hurry()), every
// `idle` ms otherwise (0 = not at all), and sends in order (one request at a time).
// pickSignal({ base, mode }) chooses: 'local' / 'http' forced, else probes GET /api/room.
// The host's id is the literal 'host'.

export const CODE_RE = /^[A-HJ-NP-Z2-9]{5}$/;
export const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const makeCode = (rnd = Math.random) => { let s = ''; for (let i = 0; i < 5; i++) s += ALPHA[Math.floor(rnd() * ALPHA.length) % ALPHA.length]; return s; };
export const randomId = (n = 10, rnd = Math.random) => { const A = 'abcdefghijkmnpqrstuvwxyz23456789'; let s = 'p'; for (let i = 0; i < n; i++) s += A[Math.floor(rnd() * A.length) % A.length]; return s; };

// Timers that keep running in a hidden tab. Browsers slow a background tab's own timers to once a second, and after
// five minutes to once a minute, which froze a co-op room whenever its host switched tab or minimised the window. A
// dedicated worker's timers are not slowed, so the room's clock, pings and signalling polls run from one (plain timers
// where there is no Worker, e.g. node tests). Ids are strings 'b1', 'b2'...; bgTimer.clear() takes either kind.
let bgW = null, bgN = 0; const bgFns = new Map();
function bgWorker() {
  if (bgW !== null) return bgW;
  bgW = false;
  try {
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof document === 'undefined') return bgW;
    const src = 'const T=new Map();onmessage=e=>{const[k,id,ms]=e.data;if(k==="s")T.set(id,setTimeout(()=>{T.delete(id);postMessage(id)},ms));else if(k==="i")T.set(id,setInterval(()=>postMessage(id),ms));else{const t=T.get(id);clearTimeout(t);clearInterval(t);T.delete(id)}}';
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = e => { const f = bgFns.get(e.data); if (!f) return; if (f.once) bgFns.delete(e.data); try { f.fn(); } catch (err) { console.error('[bgTimer]', err); } };
    w.onerror = () => { bgW = false; }; // blocked (e.g. a strict CSP): later timers fall back to plain ones
    bgW = w;
  } catch { bgW = false; }
  return bgW;
}
export const bgTimer = {
  setTimeout(fn, ms) { const w = bgWorker(); if (!w) return setTimeout(fn, ms); const id = 'b' + (++bgN); bgFns.set(id, { fn, once: true }); w.postMessage(['s', id, ms]); return id; },
  setInterval(fn, ms) { const w = bgWorker(); if (!w) return setInterval(fn, ms); const id = 'b' + (++bgN); bgFns.set(id, { fn, once: false }); w.postMessage(['i', id, ms]); return id; },
  clear(id) {
    if (id == null) return;
    if (typeof id === 'string' && id[0] === 'b') { bgFns.delete(id); if (bgW) bgW.postMessage(['c', id]); }
    else { clearTimeout(id); clearInterval(id); }
  },
};

export class SignalError extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
  get notConfigured() { return this.status === 503; }
  get rateLimited() { return this.status === 429; }
  get noRoom() { return this.status === 404; }
}

export function createHttpSignal({ base = '/api', fetchFn = globalThis.fetch?.bind(globalThis) } = {}) {
  async function req(method, path, body) {
    let r;
    try {
      r = await fetchFn(base + path, { method, cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
    } catch (e) { throw new SignalError('network error: ' + (e && e.message || e), 0); }
    let j = null; try { j = await r.json(); } catch { /* not JSON */ }
    if (!r.ok) throw new SignalError((j && j.error) || 'http ' + r.status, r.status);
    return j || {};
  }
  return {
    kind: 'http',
    async createRoom() { const j = await req('POST', '/room', {}); if (!CODE_RE.test(j.code || '')) throw new SignalError('bad room code from server', 500); return j.code; },
    async roomExists(code) { if (!CODE_RE.test(code)) return false; const j = await req('GET', '/room?code=' + encodeURIComponent(code)); return !!j.exists; },
    async send(room, from, to, kind, data) { await req('POST', '/signal', { room, from, to, kind, data }); },
    async poll(room, me) { const j = await req('GET', '/signal?room=' + encodeURIComponent(room) + '&me=' + encodeURIComponent(me)); return Array.isArray(j.msgs) ? j.msgs : []; },
  };
}

// In-memory shim: mailboxes per (room, me) in this tab, filled from a BroadcastChannel shared by all tabs of this origin.
// Rooms are listed in localStorage (in memory where there is none, e.g. node tests: then only one process sees them).
export function createLocalSignal({ channel = 'nishi-signal', BC = globalThis.BroadcastChannel, storage = globalThis.localStorage } = {}) {
  const boxes = new Map(), mem = {};
  const bc = BC ? new BC(channel) : null;
  const key = (room, me) => room + '|' + me;
  const deliver = m => { const b = boxes.get(key(m.room, m.to)); if (b) b.push({ from: m.from, kind: m.kind, data: m.data, at: m.at }); };
  if (bc) bc.onmessage = e => { const m = e.data; if (m && typeof m === 'object' && m.room && m.to) deliver(m); };
  const rooms = () => { try { return JSON.parse(storage.getItem('nishiLocalRooms') || '{}'); } catch { return mem; } };
  const saveRooms = r => { try { storage.setItem('nishiLocalRooms', JSON.stringify(r)); } catch { Object.assign(mem, r); } };
  return {
    kind: 'local',
    async createRoom() {
      const r = rooms(), now = Date.now();
      for (const c of Object.keys(r)) if (now - r[c] > 6 * 3600e3) delete r[c];
      let code; do code = makeCode(); while (r[code]);
      r[code] = now; saveRooms(r); return code;
    },
    async roomExists(code) { return !!rooms()[code]; },
    listen(room, me) { if (!boxes.has(key(room, me))) boxes.set(key(room, me), []); },
    async send(room, from, to, kind, data) {
      if (!rooms()[room]) throw new SignalError('no such room', 404);
      const m = { room, from, to, kind, data: JSON.parse(JSON.stringify(data ?? null)), at: Date.now() };
      deliver(m); bc?.postMessage(m);
    },
    async poll(room, me) { this.listen(room, me); const b = boxes.get(key(room, me)); return b.splice(0); },
    close() { bc?.close(); },
  };
}

// Which signalling back end this page has. mode: 'http' | 'local' | 'auto' (default; ?signal=local|http overrides).
export async function pickSignal({ base = '/api', mode = 'auto', fetchFn = globalThis.fetch?.bind(globalThis) } = {}) {
  if (mode === 'local') return createLocalSignal();
  if (mode === 'http') return createHttpSignal({ base, fetchFn });
  try {
    const r = await fetchFn(base + '/room?code=AAAAA', { cache: 'no-store' });
    const ct = r.headers.get('content-type') || '';
    if (ct.includes('json')) return createHttpSignal({ base, fetchFn }); // 200 { exists } or 503 { error }: the API is there
  } catch { /* no API */ }
  return createLocalSignal();
}

export function createSignalSession(sig, room, me, onMsg, { fast = 400, idle = 0, onError = () => {}, now = () => Date.now() } = {}) {
  let timer = null, fastUntil = 0, stopped = true, busy = false, backoff = 0, chain = Promise.resolve();
  const delay = () => backoff || (now() < fastUntil ? fast : idle);
  function schedule() {
    if (stopped || busy || timer) return;
    const d = delay(); if (!d) return;
    timer = bgTimer.setTimeout(run, d);
  }
  async function run() {
    timer = null; if (stopped || busy) return;
    busy = true;
    try {
      const msgs = await sig.poll(room, me);
      backoff = 0;
      for (const m of msgs) { try { onMsg(m); } catch (e) { onError(e); } }
    } catch (e) {
      backoff = e && e.status === 429 ? Math.min(10000, (backoff || 1000) * 2) : 2000;
      onError(e);
    } finally { busy = false; }
    schedule();
  }
  return {
    start() { stopped = false; sig.listen?.(room, me); run(); },
    stop() { stopped = true; if (timer) bgTimer.clear(timer); timer = null; },
    // poll every `fast` ms for the next ms milliseconds (a peer is connecting)
    hurry(ms = 20000) { fastUntil = Math.max(fastUntil, now() + ms); if (timer) { bgTimer.clear(timer); timer = null; } if (!stopped) schedule(); },
    calm() { fastUntil = 0; },
    send(to, kind, data) {
      const p = chain.then(() => sig.send(room, me, to, kind, data));
      chain = p.catch(e => onError(e));
      return p;
    },
    get active() { return !stopped; },
  };
}
