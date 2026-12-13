// node net.test.mjs: tests for game/net.js and game/signal.js (pure parts, the client over an in-process room, the
// p2p transports over a fake RTCPeerConnection, the signalling clients) and a DOM smoke test of game/netui.js.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const G = new URL('../../', import.meta.url).href; // game/
const net = await import(G + 'net.js');
const sig = await import(G + 'signal.js');
const { createRoomServer } = await import(G + 'netroom.js');
const { FakePC } = await import(new URL('./fakertc.mjs', import.meta.url).href);

let pass = 0, fail = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 3000, what = 'condition') => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + what); await sleep(5); } };

// ---------------------------------------------------------------- pure helpers
test('cleanText strips controls and bidi, keeps Bangla ZWJ/ZWNJ, caps code points', () => {
  assert.equal(net.cleanText('  hi\u0000\u0007 there\u202e  ', 50), 'hi there');
  assert.equal(net.cleanText('ক্\u200dষ', 10), 'ক্\u200dষ');
  assert.equal(net.cleanText('😀'.repeat(30), 18), '😀'.repeat(18));
  assert.equal(net.cleanText(null, 5), '');
  assert.equal(net.cleanText('a\n\tb', 10), 'a b');
});
test('room codes: normalise and validate (no O/0/I/1)', () => {
  assert.equal(net.normCode(' ab-c2d9 '), 'ABC2D');
  assert.ok(net.validCode('ABC23')); assert.ok(!net.validCode('ABCO1')); assert.ok(!net.validCode('ABCD'));
  for (let i = 0; i < 200; i++) assert.ok(net.validCode(sig.makeCode()));
});
test('wsUrlFor follows the page: ws on http, wss on https, same host and port', () => {
  assert.equal(net.wsUrlFor({ protocol: 'http:', host: 'localhost:8766' }), 'ws://localhost:8766/ws');
  assert.equal(net.wsUrlFor({ protocol: 'https:', host: 'nishi.example.app' }), 'wss://nishi.example.app/ws');
  assert.equal(net.wsUrlFor({ protocol: 'http:', host: '192.168.1.20:8766' }), 'ws://192.168.1.20:8766/ws');
});
test('backoff grows exponentially with jitter and a cap', () => {
  assert.equal(net.backoffMs(0, 500, 15000, () => 0.5), 500);
  assert.equal(net.backoffMs(3, 500, 15000, () => 0.5), 4000);
  assert.equal(net.backoffMs(20, 500, 15000, () => 0.5), 15000);
  assert.equal(net.backoffMs(2, 500, 15000, () => 0), 1500);
  assert.equal(net.backoffMs(2, 500, 15000, () => 1), 2500);
});
test('rate limiter: burst, then the refill rate', () => {
  let t = 0; const L = net.createLimiter(10, 5, () => t);
  let n = 0; for (let i = 0; i < 20; i++) if (L.take()) n++;
  assert.equal(n, 5);
  t = 1000; n = 0; for (let i = 0; i < 20; i++) if (L.take()) n++;
  assert.equal(n, 5); // capped at the burst
  t = 1100; assert.equal(L.take(), true); assert.equal(L.take(), false);
});
test('client keeps under the server limit of 60 messages/s', async () => {
  const sent = []; const room = { connect() {}, message(_, s) { sent.push(s); }, disconnect() {} };
  const c = net.createNet();
  const p = c.connect({ transport: 'inproc', room, mode: 'host', name: 'x' }).catch(() => {});
  await sleep(5);
  sent.length = 0; for (let i = 0; i < 500; i++) c.send({ t: 'chat', text: 'x' });
  assert.ok(sent.length <= 31, 'sent ' + sent.length); // burst 30 (+ refill during the loop)
  c.leave(); await p;
});
test('lerpAngle takes the short way round', () => {
  const r = net.lerpAngle(3.0, -3.0, 0.5);
  assert.ok(Math.abs(Math.abs(r) - Math.PI) < 0.05, String(r));
  assert.ok(Math.abs(net.lerpAngle(0, 1, 0.25) - 0.25) < 1e-9);
});
test('interp: 120 ms in the past, linear between snapshots', () => {
  const B = net.createInterp({ delay: 120, extrap: 250 });
  B.push({ x: 0, z: 0, yaw: 0, anim: 'Idle', veh: null }, 1000); B.push({ x: 10, z: 0, yaw: 1, anim: 'Run', veh: null }, 1100);
  let s = B.sample(1170); assert.ok(Math.abs(s.x - 5) < 1e-9, String(s.x)); assert.ok(Math.abs(s.yaw - 0.5) < 1e-9); assert.equal(s.anim, 'Run');
  s = B.sample(1130); assert.equal(s.anim, 'Idle'); assert.ok(Math.abs(s.x - 1) < 1e-9);
  s = B.sample(1000); assert.equal(s.x, 0); // before the first: hold it
});
test('interp: extrapolation is capped at 250 ms', () => {
  const B = net.createInterp({ delay: 120, extrap: 250 });
  B.push({ x: 0 }, 1000); B.push({ x: 10 }, 1100); // 100 m/s
  assert.ok(Math.abs(B.sample(1320).x - 20) < 1e-9); // 100 ms past the newest
  assert.ok(Math.abs(B.sample(5000).x - 35) < 1e-9); // capped: 250 ms
});
test('interp: out-of-order and duplicate snapshots are dropped; long gaps hold', () => {
  const B = net.createInterp({ delay: 100 });
  assert.equal(B.push({ x: 0 }, 1000), true); assert.equal(B.push({ x: 5 }, 1200), true);
  assert.equal(B.push({ x: 99 }, 1100), false); assert.equal(B.push({ x: 99 }, 1200), false);
  assert.ok(Math.abs(B.sample(1200).x - 2.5) < 1e-9);
  const C = net.createInterp({ delay: 100 }); C.push({ x: 0 }, 0); C.push({ x: 10 }, 2000);
  assert.equal(C.sample(5000).x, 10); // 2 s apart: no flinging past the newest
});
test('interp: vehicle sub-state interpolates when the vehicle is the same, switches otherwise', () => {
  const B = net.createInterp({ delay: 0 });
  B.push({ x: 0, veh: { id: 3, t: 'sedan', x: 0, a: 0 } }, 0); B.push({ x: 2, veh: { id: 3, t: 'sedan', x: 2, a: 0.2 } }, 100);
  let s = B.sample(50); assert.ok(Math.abs(s.veh.x - 1) < 1e-9 && Math.abs(s.veh.a - 0.1) < 1e-9);
  const C = net.createInterp({ delay: 0 }); C.push({ x: 0, veh: null }, 0); C.push({ x: 2, veh: { id: 4, t: 'cng', x: 2 } }, 100);
  assert.equal(C.sample(25).veh, null); assert.equal(C.sample(75).veh.id, 4);
  const v = C.sample(75).veh; v.x = 999; assert.equal(C.last.veh.x, 2); // never the buffered object
});
test('interp: sender timestamps map onto the receiver clock (jitter removed)', () => {
  const B = net.createInterp({ delay: 0 });
  B.push({ x: 0 }, 5000 + 30, 0); B.push({ x: 1 }, 5000 + 66 + 90, 66); B.push({ x: 2 }, 5000 + 133 + 30, 133); // 30-90 ms jitter
  assert.ok(Math.abs(B.sample(5030 + 100).x - 1.5) < 0.02, String(B.sample(5130).x));
});
test('interp: the delay grows with jitter and settles back on a steady link', () => {
  const B = net.createInterp();
  for (let i = 0; i < 30; i++) B.push({ x: i }, 1000 + i * 66 + 5, i * 66);
  assert.equal(B.delay, net.INTERP_MS);
  for (let i = 30; i < 60; i++) B.push({ x: i }, 1000 + i * 66 + (i % 3 ? 5 : 260), i * 66); // every third one 255 ms late
  assert.ok(B.delay > 250 && B.delay <= 450, String(B.delay));
  for (let i = 60; i < 400; i++) B.push({ x: i }, 1000 + i * 66 + 5, i * 66);
  assert.equal(B.delay, net.INTERP_MS);
});
test('clock: hours per second, multiplier or seconds per day; days roll over', () => {
  assert.equal(net.clockRate(0.04), 0.04); assert.equal(net.clockRate(undefined), 0.04); assert.equal(net.clockRate(2), 0.08); assert.equal(net.clockRate(1200), 0.02);
  const c = net.advanceClock({ t: 23.9, day: 3, hps: 0.04 }, 10); assert.equal(c.day, 4); assert.ok(Math.abs(c.t - 0.3) < 1e-9);
});
test('messages: shapes, rounding and the 4 KB limit', () => {
  const p = net.msg.pose({ x: 1.23456, y: 0, z: -2, yaw: 3.14159, pitch: 0.1, anim: 'Fly', veh: { id: 7, t: 'rick', x: 1, y: 0, z: 2, a: 1, pitch: 0, roll: 0, speed: 3.333, lights: 1 }, ts: 5 });
  assert.deepEqual(Object.keys(p), ['t', 'x', 'y', 'z', 'yaw', 'pitch', 'anim', 'veh', 'ride', 'ts']);
  assert.equal(p.ride, null);
  assert.equal(net.msg.pose({ x: 0, y: 0, z: 0, yaw: 0, ride: '12:3' }).ride, '12:3');
  assert.equal(net.msg.pose({ x: 0, y: 0, z: 0, yaw: 0, ride: '12:4' }).ride, '12:4'); // the sedan's fifth seat
  assert.equal(net.msg.pose({ x: 0, y: 0, z: 0, yaw: 0, ride: '12:9' }).ride, '12:9'); assert.equal(net.msg.pose({ x: 0, y: 0, z: 0, yaw: 0, ride: '12:10' }).ride, null); // seats 0-9 (a bus: driver + 8)
  assert.deepEqual(net.msg.give(5, 'med', 80), { t: 'give', to: 5, item: 'med', n: 50 });
  assert.equal(net.msg.give(5, 'gold', 1).item, '');
  assert.equal(p.x, 1.23); assert.equal(p.yaw, 3.142); assert.equal(p.anim, 'Idle'); assert.equal(p.veh.speed, 3.33); assert.equal(p.veh.lights, true);
  assert.equal(net.msg.chat('x'.repeat(500)).text.length, 200);
  assert.equal(net.msg.hello('a'.repeat(40), { female: 1, skin: 'red', hat: 'crown', lowerType: 'saree', evil: '<b>' }).name.length, 18);
  assert.deepEqual(net.msg.hello('a', { female: 1, skin: 'red', hat: 'crown', lowerType: 'saree', evil: 1 }).look, { female: true, skin: undefined, shirt: undefined, lower: undefined, lowerType: 'saree', hat: undefined });
  assert.equal(net.encode({ t: 'chat', text: 'ক'.repeat(1400) }), null); // 4200 bytes of UTF-8
  assert.ok(net.encode({ t: 'chat', text: 'ক'.repeat(200) }));
  const ai = net.msg.ai({ nishi: [[1, 1.111, 0, 2, 0.5, 'Float', 3, 'chaya', 0.9]], dogs: [[2, 0, 0, 0, 0, 'Bark', 4]] });
  assert.deepEqual(ai.nishi[0], [1, 1.11, 0, 2, 0.5, 'Float', 3, 'chaya', 0.9]); assert.equal(ai.nishi[0].length <= 10, true);
  assert.equal(net.channelOf('{"t":"pose","x":1}'), 'pose'); assert.equal(net.channelOf('{"t":"ai"}'), 'pose'); assert.equal(net.channelOf('{"t":"chat"}'), 'rel');
});

// ---------------------------------------------------------------- the client over the real room server, in process
async function pair(n = 2) {
  const room = createRoomServer({}); const tick = setInterval(() => room.tick(), 20);
  const cs = [];
  for (let k = 0; k < n; k++) {
    const c = net.createNet(); cs.push(c);
    await c.connect({ transport: 'inproc', room, peerId: 'p' + k, mode: k ? 'join' : 'host', code: cs[0].code, name: 'P' + k, look: { female: !!k } });
  }
  return { room, cs, done() { clearInterval(tick); for (const c of cs) if (c.inRoom) c.leave(); } };
}
test('in-process: host and join, player lists, ids, the host flag', async () => {
  const { cs, done } = await pair(3);
  try {
    const [a, b, c] = cs;
    await until(() => a.players.size === 2 && b.players.size === 2 && c.players.size === 2, 1000, 'player lists');
    assert.equal(a.isHost, true); assert.equal(b.isHost, false); assert.equal(b.hostId, a.id);
    assert.equal(b.players.get(a.id).name, 'P0'); assert.equal(a.players.get(c.id).look.female, true);
    assert.ok(net.validCode(a.code)); assert.equal(b.code, a.code);
    assert.ok(b.clockNow().t >= 8 && b.clockNow().day === 1);
  } finally { done(); }
});
test('in-process: poses reach the others and interpolate; vehicles ride along', async () => {
  const { cs, done } = await pair(2);
  try {
    const [a, b] = cs;
    for (let i = 0; i <= 6; i++) { a.sendPose({ x: i, y: 0, z: 0, yaw: 0, pitch: 0, anim: 'Run', veh: i > 3 ? { id: 12, t: 'cng', x: i, y: 0, z: 0, a: 0.5, pitch: 0, roll: 0, speed: 4, lights: true } : null }); await sleep(70); }
    await sleep(200);
    const s = b.sample(a.id);
    assert.ok(s && s.x > 4.5, 'x ' + (s && s.x)); assert.equal(s.anim, 'Run'); assert.equal(s.veh.id, 12); assert.equal(s.veh.t, 'cng');
    assert.equal(a.sample(b.id), null); // b never moved
  } finally { done(); }
});
test('in-process: loot, barrel, quest, chat events; quest only moves forward', async () => {
  const { cs, done } = await pair(2);
  try {
    const [a, b] = cs, got = { loot: [], barrel: [], quest: [], chat: [], error: [] };
    for (const k of Object.keys(got)) b.on(k, m => got[k].push(m));
    a.on('error', m => got.error.push(m));
    a.loot(42); a.barrel(10.04, -3.33); a.quest(1, false); a.quest(5, false); a.chat('  hello\u0000 team  ');
    await until(() => got.loot.length && got.barrel.length && got.quest.length && got.chat.length, 1000, 'events');
    assert.equal(got.loot[0].i, 42); assert.equal(got.loot[0].by, a.id); assert.equal(got.loot[0].left, 900);
    assert.deepEqual([got.barrel[0].x, got.barrel[0].z], [10, -3.3]);
    assert.equal(got.quest[0].stage, 1); assert.equal(got.quest.length, 1); // stage 5 was refused
    assert.equal(got.chat[0].text, 'hello team'); assert.equal(got.chat[0].name, 'P0');
    await until(() => got.error.some(e => e.msg === 'quest out of sync'), 500, 'quest error');
  } finally { done(); }
});
test('in-process: passengers send their seat; items go to one teammate only', async () => {
  const { cs, done } = await pair(3);
  try {
    const [a, b, c] = cs, gotB = [], gotC = [], errs = [];
    b.on('give', m => gotB.push(m)); c.on('give', m => gotC.push(m)); a.on('error', m => errs.push(m));
    for (let i = 0; i < 4; i++) { a.sendPose({ x: 1, y: 0.5, z: 2, yaw: 0, pitch: 0, anim: 'Sit', ride: b.id + ':2' }); await sleep(70); }
    await sleep(200);
    assert.equal(c.sample(a.id).ride, b.id + ':2'); assert.equal(c.sample(a.id).anim, 'Sit');
    a.give(b.id, 'water', 3); a.give(b.id, 'gold', 1); a.give(a.id, 'food', 1);
    await until(() => gotB.length && errs.length, 1000, 'give'); // the room sends one error of a kind per second
    assert.deepEqual([gotB[0].from, gotB[0].name, gotB[0].item, gotB[0].n], [a.id, 'P0', 'water', 3]);
    await sleep(100); assert.equal(gotB.length, 1); assert.equal(gotC.length, 0);
    assert.ok(errs.every(e => e.msg === 'bad give'));
  } finally { done(); }
});
test('in-process: AI snapshots go host -> others only; hits go others -> host only', async () => {
  const { cs, done } = await pair(3);
  try {
    const [h, b, c] = cs; const hits = [], bAI = [];
    h.on('hit', m => hits.push(m)); b.on('ai', m => bAI.push(m));
    h.sendAI({ nishi: [[7, 1, 0, 2, 0.3, 'Attack', 3, 'daanob', 1]], dogs: [[9, 4, 0, 4, 0, 'Bark', 2]] });
    await until(() => b.ai.nishi.size === 1 && c.ai.dogs.size === 1, 1000, 'ai');
    const e = b.ai.nishi.get(7); assert.equal(e.v, 'daanob'); assert.equal(e.anim, 'Attack'); assert.equal(e.hp, 3);
    assert.equal(c.ai.dogs.get(9).anim, 'Bark'); assert.equal(c.ai.dogs.get(9).coat, 2);
    assert.equal(h.ai.nishi.size, 0);
    b.sendAI({ nishi: [[1, 0, 0, 0, 0, 'Float', 1, 'nishi', 1]] }); // not the host: dropped by the room
    b.hit(7, 2); c.hit(7, 1); h.hit(7, 5); // the host's own hit is not forwarded
    await until(() => hits.length === 2, 1000, 'hits');
    assert.deepEqual(hits.map(m => [m.from, m.nishi, m.dmg]).sort(), [[b.id, 7, 2], [c.id, 7, 1]].sort());
    await sleep(120); h.sendAI({ nishi: [], dogs: [] });
    await until(() => b.ai.nishi.size === 0 && b.ai.dogs.size === 0, 1000, 'ai cleared');
  } finally { done(); }
});
test('in-process: host leaves -> the longest-connected player is promoted and told', async () => {
  const { cs, done } = await pair(3);
  try {
    const [h, b, c] = cs, ev = [];
    b.on('host', x => ev.push(['b', x.me])); c.on('host', x => ev.push(['c', x.me]));
    h.leave();
    await until(() => ev.length === 2, 1000, 'host events');
    assert.equal(b.isHost, true); assert.equal(c.isHost, false); assert.deepEqual(ev.sort(), [['b', true], ['c', false]]);
  } finally { done(); }
});
test('latency: the hello echo is timed (no unknown message types sent)', async () => {
  const room = createRoomServer({}); const tick = setInterval(() => room.tick(), 20);
  const delayed = { connect(id, send) { room.connect(id, t => setTimeout(() => send(t), 40)); }, message(id, t) { setTimeout(() => room.message(id, t), 40); }, disconnect: id => room.disconnect(id) };
  const c = net.createNet(); const types = [];
  const orig = delayed.message; delayed.message = (id, t) => { types.push(JSON.parse(t).t); orig(id, t); };
  await c.connect({ transport: 'inproc', room: delayed, mode: 'host', name: 'L' });
  await sleep(3300);
  assert.ok(c.rttMs >= 70 && c.rttMs < 200, 'rtt ' + c.rttMs);
  assert.ok(types.every(t => ['hello', 'host', 'join', 'leave', 'pose', 'chat'].includes(t)), types.join());
  c.leave(); clearInterval(tick);
});

// ---------------------------------------------------------------- p2p over a fake RTCPeerConnection + BroadcastChannel signalling
test('p2p: host runs the room in process, joiners connect over data channels (local signalling)', async () => {
  globalThis.RTCPeerConnection = FakePC;
  const S = () => sig.createLocalSignal({ storage: { m: {}, getItem(k) { return globalThis.__rooms ?? null; }, setItem(k, v) { globalThis.__rooms = v; } } });
  const h = net.createNet(), j1 = net.createNet(), j2 = net.createNet();
  try {
    await h.connect({ transport: 'p2p', mode: 'host', name: 'Host', signal: S(), createRoomServer });
    assert.ok(net.validCode(h.code)); assert.equal(h.kind, 'p2p'); assert.equal(h.isHost, true);
    assert.equal(h.room.code, h.code); // makeCode: the room's own code is the share code
    await j1.connect({ transport: 'p2p', mode: 'join', code: h.code, name: 'J1', signal: S() });
    await j2.connect({ transport: 'p2p', mode: 'join', code: h.code, name: 'J2', signal: S() });
    await until(() => h.players.size === 2 && j1.players.size === 2 && j2.players.size === 2, 3000, 'players');
    assert.equal(j1.hostId, h.id);
    // chat on 'rel', poses on 'pose'
    const chats = []; j2.on('chat', m => chats.push(m.text));
    j1.chat('over the data channel');
    for (let i = 0; i < 4; i++) { j1.sendPose({ x: i, y: 0, z: 1, yaw: 0, pitch: 0, anim: 'Run', veh: null }); await sleep(80); }
    await until(() => chats.length === 1 && h.players.get(j1.id).raw && j2.players.get(j1.id).raw, 3000, 'relay');
    const ht = h.transport, p = [...ht.peers.values()][0];
    assert.ok(p.pose && p.rel && p.sig, 'three channels'); assert.equal(p.pose.opts.ordered, false); assert.equal(p.pose.opts.maxRetransmits, 0);
    await until(() => [...ht.peers.values()].every(q => q.playerId != null), 2000, 'peer ids');
    assert.ok(ht.voiceLink(j1.id) && ht.voiceLink(j2.id) && j1.transport.voiceLink(h.id) && !j1.transport.voiceLink(j2.id), 'voice links: host<->joiners only');
    // the host closes the room: joiners hear 'hostleft'
    const left = []; j1.on('hostleft', x => left.push(x)); j2.on('hostleft', x => left.push(x));
    h.leave();
    await until(() => left.length === 2, 4000, 'hostleft');
    assert.equal(j1.inRoom, false);
  } finally { for (const c of [h, j1, j2]) if (c.inRoom) c.leave(); delete globalThis.RTCPeerConnection; }
});
test('p2p: joining a code that does not exist fails fast with noRoom', async () => {
  globalThis.RTCPeerConnection = FakePC;
  try {
    const c = net.createNet();
    await assert.rejects(c.connect({ transport: 'p2p', mode: 'join', code: 'ZZZZZ', name: 'x', signal: sig.createLocalSignal({ storage: null }) }), e => e.noRoom === true);
    assert.equal(c.state, 'closed');
  } finally { delete globalThis.RTCPeerConnection; }
});

// ---------------------------------------------------------------- signalling clients
function fakeApi({ configured = true } = {}) { // the contract of api/room.js and api/signal.js, in memory
  const rooms = new Set(), boxes = new Map(), calls = [];
  const res = (status, body) => ({ ok: status < 300, status, headers: { get: () => 'application/json' }, json: async () => body });
  const fetchFn = async (url, o = {}) => {
    const u = new URL(url, 'http://x'), m = o.method || 'GET'; calls.push(m + ' ' + u.pathname);
    if (!configured) return res(503, { error: 'multiplayer storage not configured' });
    if (u.pathname === '/api/room') {
      if (m === 'POST') { const c = sig.makeCode(); rooms.add(c); return res(200, { code: c }); }
      const c = u.searchParams.get('code'); if (!sig.CODE_RE.test(c)) return res(400, { error: 'bad code' }); return res(200, { exists: rooms.has(c) });
    }
    if (u.pathname === '/api/signal') {
      if (m === 'POST') { const b = JSON.parse(o.body); if (!rooms.has(b.room)) return res(404, { error: 'no such room' }); if (!sig.ID_RE.test(b.from) || !sig.ID_RE.test(b.to)) return res(400, {}); const k = b.room + ':' + b.to; (boxes.get(k) || boxes.set(k, []).get(k)).push({ from: b.from, kind: b.kind, data: b.data, at: Date.now() }); return res(200, { ok: true }); }
      const k = u.searchParams.get('room') + ':' + u.searchParams.get('me'), msgs = boxes.get(k) || []; boxes.delete(k); return res(200, { msgs });
    }
    return res(404, {});
  };
  return { fetchFn, calls, rooms };
}
test('http signal: create, exists, send and drain; 404 and 503 surface as SignalError', async () => {
  const api = fakeApi(), S = sig.createHttpSignal({ fetchFn: api.fetchFn });
  const code = await S.createRoom(); assert.ok(sig.CODE_RE.test(code));
  assert.equal(await S.roomExists(code), true); assert.equal(await S.roomExists('ZZZZZ'), false); assert.equal(await S.roomExists('bad'), false);
  await S.send(code, 'pabc', 'host', 'hello', { v: 1 }); await S.send(code, 'pabc', 'host', 'offer', { type: 'offer', sdp: 'x' });
  const m = await S.poll(code, 'host'); assert.deepEqual(m.map(x => x.kind), ['hello', 'offer']); assert.equal((await S.poll(code, 'host')).length, 0);
  await assert.rejects(S.send('ZZZZZ', 'a', 'host', 'hello', 1), e => e.noRoom);
  const off = sig.createHttpSignal({ fetchFn: fakeApi({ configured: false }).fetchFn });
  await assert.rejects(off.createRoom(), e => e.notConfigured && /not configured/.test(e.message));
});
test('pickSignal: JSON API -> http, anything else -> local shim', async () => {
  assert.equal((await sig.pickSignal({ fetchFn: fakeApi().fetchFn })).kind, 'http');
  assert.equal((await sig.pickSignal({ fetchFn: fakeApi({ configured: false }).fetchFn })).kind, 'http'); // 503 JSON: the API is there, not configured
  const html = async () => ({ ok: false, status: 404, headers: { get: () => 'text/html' }, json: async () => { throw new Error('html'); } });
  const L = await sig.pickSignal({ fetchFn: html }); assert.equal(L.kind, 'local'); L.close();
  const N = await sig.pickSignal({ fetchFn: async () => { throw new Error('offline'); } }); assert.equal(N.kind, 'local'); N.close();
});
test('signal session: 400 ms while connecting, idle otherwise, ordered sends, 429 back-off', async () => {
  let polls = 0, fail429 = 0; const sent = [];
  const fake = { poll: async () => { polls++; if (fail429 > 0) { fail429--; throw new sig.SignalError('slow down', 429); } return [{ from: 'p1', kind: 'hello', data: 1 }]; }, send: async (r, f, t, k, d) => { await sleep(d === 0 ? 30 : 1); sent.push(d); } };
  const got = [];
  const ses = sig.createSignalSession(fake, 'ABCDE', 'host', m => got.push(m), { fast: 40, idle: 0 });
  ses.start(); await sleep(60); const idlePolls = polls; await sleep(150);
  assert.equal(polls, idlePolls); // idle 0: one poll at start, then nothing
  ses.hurry(300); await sleep(250); assert.ok(polls - idlePolls >= 4, 'fast polls ' + (polls - idlePolls));
  await sleep(200); const after = polls; await sleep(150); assert.equal(polls, after); // hurry window over
  await Promise.all([ses.send('x', 'ice', 0), ses.send('x', 'ice', 1), ses.send('x', 'ice', 2)]);
  assert.deepEqual(sent, [0, 1, 2]); // in order even when the first request is slow
  fail429 = 1; ses.hurry(2000); await sleep(200); const p0 = polls; await sleep(600); assert.equal(polls, p0); // backing off (1 s)
  ses.stop(); assert.ok(got.length > 3);
});

// ---------------------------------------------------------------- voice (fake AudioContext, getUserMedia, RTCPeerConnection)
function fakeAC() {
  const P = v => ({ value: v }), node = extra => ({ connect() {}, disconnect() {}, ...extra });
  const nodes = [];
  return { nodes, destination: node(), listener: { positionX: P(0), positionY: P(0), positionZ: P(0), forwardX: P(0), forwardY: P(0), forwardZ: P(0), upX: P(0), upY: P(1), upZ: P(0) },
    createAnalyser: () => node({ fftSize: 512, getFloatTimeDomainData(b) { b.fill(0.2); } }), createGain: () => node({ gain: P(1) }),
    createPanner: () => { const n = node({ positionX: P(0), positionY: P(0), positionZ: P(0) }); nodes.push(n); return n; }, createMediaStreamSource: () => node() };
}
test('voice: positional audio follows players and the camera; mute; leave cleans up', async () => {
  globalThis.Audio = class { play() { return Promise.resolve(); } };
  const AC = fakeAC(), fakeNet = { id: 1, players: new Map([[2, {}]]), transport: null, rtc() {} };
  const pos = { 2: { x: 10, y: 0, z: -5 } }, changes = [];
  const v = net.createVoice({ net: fakeNet, getAC: () => AC, getPos: id => pos[id], onChange: () => changes.push(1), RTC: FakePC });
  v.remoteTrack(2, { id: 'stream' });
  const cam = { position: { x: 1, y: 2, z: 3 }, up: { x: 0, y: 1, z: 0 }, matrixWorld: { elements: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] } };
  v.update(cam);
  assert.equal(AC.listener.positionX.value, 1); assert.equal(AC.listener.forwardZ.value, -1);
  assert.deepEqual([AC.nodes[0].positionX.value, AC.nodes[0].positionY.value, AC.nodes[0].positionZ.value], [10, 1.6, -5]);
  for (let i = 0; i < 10; i++) v.update(cam);
  assert.ok(v.speaking(2) && v.level(2) > 0.1, 'level ' + v.level(2));
  v.mute(2, true); assert.equal(v.isMuted(2), true); assert.equal(v.peers.get(2).nodes.gain.gain.value, 0);
  v.playerLeft(2); assert.equal(v.peers.size, 0); assert.equal(v.speaking(2), false);
  delete globalThis.Audio;
});
test('voice: the microphone is asked for only on enable(); refusal is reported, not thrown', async () => {
  const st = []; let asked = 0;
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => { asked++; throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); } } } });
  try {
    const v = net.createVoice({ net: { id: 1, players: new Map(), rtc() {} }, getAC: () => null, getPos: () => null, onStatus: k => st.push(k), RTC: FakePC });
    v.setOpenMic(true); v.setPTT(true); v.update({ position: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } });
    assert.equal(asked, 0);
    assert.equal(await v.enable(), false); assert.equal(asked, 1); assert.deepEqual(st, ['denied']); assert.equal(v.enabled, false);
  } finally { if (nav) Object.defineProperty(globalThis, 'navigator', nav); else delete globalThis.navigator; }
});
test('voice (mesh): enabling the mic offers to each player via rtc messages, one candidate per message; PTT gates the track', async () => {
  const sent = []; const track = { enabled: true, stop() {} }, stream = { getAudioTracks: () => [track] };
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => stream } } });
  try {
    const fakeNet = { id: 1, players: new Map([[2, {}], [3, {}]]), transport: null, rtc: (to, m) => sent.push([to, m]) };
    const v = net.createVoice({ net: fakeNet, getAC: () => null, getPos: () => null, RTC: FakePC });
    assert.equal(await v.enable(), true); assert.equal(track.enabled, false); // push to talk: muted until B
    v.setPTT(true); assert.equal(track.enabled, true); v.setPTT(false); assert.equal(track.enabled, false);
    v.setOpenMic(true); assert.equal(track.enabled, true);
    await until(() => sent.filter(([, m]) => m.sdp).length === 2 && sent.some(([, m]) => m.ice), 1000, 'offers');
    assert.deepEqual([...new Set(sent.filter(([, m]) => m.sdp).map(([to]) => to))].sort(), [2, 3]);
    assert.ok(sent.filter(([, m]) => m.ice).every(([, m]) => !Array.isArray(m.ice) && typeof m.ice.candidate === 'string'), 'single candidates (the room relays one per message)');
    for (const [, m] of sent) assert.ok(net.encode(net.msg.rtc(2, m)), 'fits');
    v.closeAll();
  } finally { if (nav) Object.defineProperty(globalThis, 'navigator', nav); else delete globalThis.navigator; }
});

// ---------------------------------------------------------------- netui.js against a minimal DOM (start-up must never throw)
test('netui: builds into the start, creator and pause panels; chat uses textContent', async () => {
  const D = await import(new URL('./minidom.mjs', import.meta.url).href); D.install();
  try {
    const ui = (await import(G + 'netui.js')).createNetUI({ onChat: t => sent.push(t) }); const sent = [];
    const start = D.document.getElementById('start').querySelector('.panel');
    assert.ok(start.children.some(c => c.className === 'mp'), 'lobby in the start panel');
    assert.equal(start.children[start.children.length - 1].tag, 'p'); // before the save note
    const create = D.document.getElementById('create').querySelector('.panel');
    assert.equal(create.children[create.children.length - 2].className, 'mp'); // just above the buttons row
    assert.equal(D.document.getElementById('go').parentElement.style.display, 'flex');
    ui.setMode('host'); assert.equal(D.document.getElementById('go').parentElement.style.display, 'none'); assert.equal(ui.mode, 'host');
    ui.setMode('single'); assert.equal(D.document.getElementById('go').parentElement.style.display, 'flex');
    ui.setRoom({ code: 'ABCDE', players: [{ id: 1, name: '<img src=x onerror=alert(1)>', me: true, host: true }, { id: 2, name: 'Rafi', muted: true }], voice: { enabled: false } });
    ui.addChat('<b>evil</b>', '<script>x</script>');
    const log = D.document.getElementById('mpLog');
    assert.equal(D.htmlWrites(), 0, 'no innerHTML anywhere');
    assert.ok(log.textAll().includes('<script>x</script>'));
    ui.speaking(new Map([[1, true]]));
    ui.status('hi', 'err'); ui.chip('Room ABCDE', true); ui.downed('down', 'sub'); ui.downed(null); ui.hostLeft(true); ui.refreshLang();
  } finally { D.uninstall(); }
});

for (const [name, fn] of tests) {
  try { await fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 4).join('\n       ')); }
}
console.log(`\n${pass} passed, ${fail} failed`);
setTimeout(() => process.exit(fail ? 1 : 0), 50);
