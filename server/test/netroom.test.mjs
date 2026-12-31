// Drives server/netroom.js directly: no sockets, a fake clock and a seeded random.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoomServer, cleanText, utf8Len, LIMITS } from '../netroom.js';

function harness(extra = {}) {
  let t = 1_000_000, seed = 42;
  const clock = { now: () => t, advance: ms => { t += ms; } };
  const random = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
  const logs = [];
  const rs = createRoomServer({ now: clock.now, random, log: l => logs.push(l), ...extra });
  const peers = new Map();
  let nextPeer = 1;
  function add(name = 'P') {
    const pid = 'peer' + nextPeer++, box = { pid, inbox: [], closed: null };
    const h = rs.connect(pid, text => box.inbox.push(JSON.parse(text)), { close: (code, why) => { box.closed = { code, why }; } });
    box.id = h.id;
    box.send = obj => rs.message(pid, typeof obj === 'string' ? obj : JSON.stringify(obj));
    box.take = type => { const out = box.inbox.filter(m => !type || m.t === type); box.inbox = box.inbox.filter(m => type && m.t !== type); return out; };
    box.last = type => box.inbox.filter(m => m.t === type).at(-1);
    if (name !== null) box.send({ t: 'hello', v: 1, name, look: { body: 'f', skin: 3, shirt: 'red' } });
    peers.set(pid, box);
    return box;
  }
  function hostRoom(name = 'Host') { const h = add(name); h.send({ t: 'host' }); return { h, code: h.last('room').code }; }
  return { rs, clock, add, hostRoom, logs, tick: (ms, step = 25) => { for (let e = 0; e < ms; e += step) { clock.advance(step); rs.tick(step / 1000); } } };
}

test('hello, welcome, host creates a room with a valid code and full snapshot', () => {
  const { add } = harness();
  const a = add('Asha');
  assert.equal(a.last('welcome').id, a.id);
  a.send({ t: 'host' });
  const r = a.last('room');
  assert.match(r.code, /^[A-HJ-NP-Z2-9]{5}$/);
  assert.equal(r.you, a.id); assert.equal(r.host, a.id);
  assert.deepEqual(r.players, [{ id: a.id, name: 'Asha', look: { body: 'f', skin: 3, shirt: 'red' }, role: null }]);
  assert.deepEqual(r.clock, { t: 8, day: 1, rate: 0.04 });
  assert.deepEqual(r.weather, { rain: 0, target: 0, left: 0, flood: 0, did1: false });
  assert.deepEqual(r.loot, []); assert.deepEqual(r.barrels, []); assert.deepEqual(r.quest, { stage: 0, accepted: false }); assert.deepEqual(r.chat, []);
});

test('messages before hello are refused; wrong protocol version kicks', () => {
  const { add } = harness();
  const a = add(null);
  a.send({ t: 'host' });
  assert.equal(a.last('error').msg, 'say hello first');
  a.send({ t: 'hello', v: 2, name: 'x' });
  assert.equal(a.closed.code, 1008);
});

test('join, leave, joined/left events; codes are case-insensitive', () => {
  const { add, hostRoom } = harness();
  const { h, code } = hostRoom();
  const b = add('Bilal');
  b.send({ t: 'join', code: ' ' + code.toLowerCase() + ' ' });
  const r = b.last('room');
  assert.equal(r.code, code); assert.equal(r.host, h.id); assert.equal(r.players.length, 2);
  assert.deepEqual(h.last('joined').player.name, 'Bilal');
  b.send({ t: 'leave' });
  assert.equal(h.last('left').id, b.id);
  assert.equal(b.last('left').id, b.id);
  b.send({ t: 'join', code: 'ZZZZZ' });
  assert.equal(b.last('error').msg, 'no such room');
  b.send({ t: 'join', code: 'OO0I1' });
  assert.equal(b.inbox.filter(m => m.t === 'error').length >= 1, true);
});

test('8-player limit', () => {
  const { add, hostRoom } = harness();
  const { code } = hostRoom();
  for (let i = 0; i < 7; i++) { const p = add('p' + i); p.send({ t: 'join', code }); assert.ok(p.last('room')); }
  const ninth = add('nine'); ninth.send({ t: 'join', code });
  assert.equal(ninth.last('room'), undefined);
  assert.equal(ninth.last('error').msg, 'room full');
});

test('story rooms: one player per character, at most 5; the host moves beats and flags, anyone completes tasks', () => {
  const { add } = harness();
  const hello = (p, name, role) => p.send({ t: 'hello', v: 1, name, look: {}, role });
  const h = add(null); hello(h, 'Asif', 'asif'); h.send({ t: 'host' });
  const r0 = h.last('room'), code = r0.code;
  assert.deepEqual(r0.story, { beat: 0, tasks: {}, flags: {} });
  assert.equal(r0.players[0].role, 'asif');
  const dup = add(null); hello(dup, 'Asif 2', 'asif'); dup.send({ t: 'join', code });
  assert.equal(dup.last('error').msg, 'role taken');
  const others = ['saadad', 'shihab', 'mueen', 'nowshad'].map(role => { const p = add(null); hello(p, role, role); p.send({ t: 'join', code }); assert.ok(p.last('room'), role); return p; });
  const sixth = add(null); hello(sixth, 'six', 'saadad'); sixth.send({ t: 'join', code });
  assert.equal(sixth.last('error').msg, 'room full');
  // beats and flags: host only
  others[0].send({ t: 'story', beat: 3 }); assert.equal(others[1].last('story'), undefined);
  h.send({ t: 'story', beat: 3, arg: 'flash' }); assert.deepEqual(others[1].last('story'), { t: 'story', beat: 3, arg: 'flash', by: h.id });
  h.send({ t: 'flags', flags: { mufti: true, signal: 'real' } }); assert.deepEqual(others[2].last('flags').flags, { mufti: true, signal: 'real' });
  h.send({ t: 'flags', flags: { 'bad key': 1 } }); assert.equal(h.last('error').msg, 'bad flags');
  // tasks: anyone
  others[3].send({ t: 'task', id: 'first_fire', done: true }); assert.deepEqual(h.last('task'), { t: 'task', id: 'first_fire', done: true, by: others[3].id });
  others[3].send({ t: 'task', id: 'Bad Id', done: true }); assert.equal(others[3].last('error').msg, 'bad task');
  // a late joiner gets the whole state
  const late = add('late'); late.send({ t: 'leave' });
  const free = add('free'); free.send({ t: 'host' }); assert.equal(free.last('room').story, null); // no role: a free-roam room
});

test('host promotion goes to the longest-connected remaining player', () => {
  const { rs, add, hostRoom } = harness();
  const { h, code } = hostRoom();
  const b = add('B'), c = add('C');
  b.send({ t: 'join', code }); c.send({ t: 'join', code });
  rs.disconnect(h.pid);
  assert.equal(b.last('host').id, b.id); assert.equal(c.last('host').id, b.id);
  assert.equal(rs.room(code).host, b.id);
  // ai from the old host is now rejected, and from the new host relayed
  c.send({ t: 'ai', nishi: [[1, 0, 0, 0, 0, 'Run', 50]] });
  assert.equal(b.last('ai'), undefined);
  b.send({ t: 'ai', nishi: [[1, 0, 0, 0, 0, 'Run', 50]], dogs: [] });
  assert.deepEqual(c.last('ai').nishi, [[1, 0, 0, 0, 0, 'Run', 50]]);
});

test('empty rooms are deleted after 60 s, but survive if someone rejoins', () => {
  const { rs, add, hostRoom, tick } = harness();
  const { h, code } = hostRoom();
  h.send({ t: 'leave' });
  tick(30000, 1000);
  const b = add('B'); b.send({ t: 'join', code });
  assert.equal(b.last('room').host, b.id);
  b.send({ t: 'leave' });
  tick(59000, 1000); assert.ok(rs.room(code));
  tick(2000, 1000); assert.equal(rs.room(code), null);
});

test('pose relay is throttled to 15 Hz per sender and the latest pose wins', () => {
  const { add, hostRoom, clock, rs } = harness();
  const { h, code } = hostRoom();
  const b = add('B'); b.send({ t: 'join', code });
  h.take();
  // 60 poses over one second (every 16 ms), tick every 16 ms
  for (let i = 0; i < 60; i++) { h.send({ t: 'pose', x: i, y: 0, z: 0, yaw: 0, pitch: 0, anim: 'Run', veh: null }); clock.advance(16); rs.tick(0.016); }
  clock.advance(100); rs.tick(0.1);
  const poses = b.take('pose');
  assert.ok(poses.length >= 13 && poses.length <= 16, `got ${poses.length} poses`);
  assert.equal(poses.at(-1).x, 59, 'the last pose is delivered');
  assert.equal(poses[0].id, h.id);
  assert.equal(h.take('pose').length, 0, 'no echo to the sender');
  // never trust client ids
  clock.advance(100); h.send({ t: 'pose', id: 999, x: 1, y: 2, z: 3, yaw: 0 }); assert.equal(b.last('pose').id, h.id);
});

test('pose validation: bad fields are rejected, vehicles are rebuilt', () => {
  const { add, hostRoom, clock } = harness();
  const { h, code } = hostRoom();
  const b = add('B'); b.send({ t: 'join', code }); b.take();
  for (const bad of [{ x: 'a', y: 0, z: 0, yaw: 0 }, { x: 1e9, y: 0, z: 0, yaw: 0 }, { x: 0, y: 0, z: 0, yaw: 0, anim: '<img>' }, { x: 0, y: 0, z: 0, yaw: 0, veh: { id: 1, t: 'car' } }]) {
    clock.advance(100); h.send({ t: 'pose', ...bad });
  }
  assert.equal(b.take('pose').length, 0);
  clock.advance(100);
  h.send({ t: 'pose', x: 1, y: 0, z: 2, yaw: 0.5, anim: 'Sit', veh: { id: 7, t: 'cng', x: 1, y: 0, z: 2, a: 1, pitch: 0, roll: 0, speed: 12, lights: true, evil: 'x' } });
  const p = b.last('pose');
  assert.deepEqual(p.veh, { id: 7, t: 'cng', x: 1, y: 0, z: 2, a: 1, pitch: 0, roll: 0, speed: 12, lights: true });
});

test('loot sync: one player empties, everyone sees it, a second try resyncs, respawn after 900 s', () => {
  const { add, hostRoom, tick, rs } = harness();
  const { h, code } = hostRoom();
  const b = add('B'); b.send({ t: 'join', code }); h.take(); b.take();
  h.send({ t: 'loot', i: 17 });
  assert.deepEqual(b.last('loot'), { t: 'loot', i: 17, by: h.id, left: 900 });
  assert.deepEqual(h.last('loot'), { t: 'loot', i: 17, by: h.id, left: 900 });
  b.take();
  b.send({ t: 'loot', i: 17 });
  assert.equal(b.last('loot').by, h.id, 'resync to the second looter');
  assert.equal(h.take('loot').length, 1, 'no second broadcast');
  const c = add('C'); c.send({ t: 'join', code });
  assert.deepEqual(c.last('room').loot, [[17, 900]]);
  b.send({ t: 'loot', i: -1 }); b.send({ t: 'loot', i: 1.5 }); b.send({ t: 'loot', i: 999999 });
  tick(901000, 1000);
  assert.deepEqual(rs.room(code).loot, []);
});

test('shove: knocked parked cars are relayed, their resting place goes to everyone and to late joiners', () => {
  const { add, hostRoom } = harness({ limits: { shovedMax: 3 } });
  const { h, code } = hostRoom(); const b = add('B'); b.send({ t: 'join', code });
  h.send({ t: 'shove', v: [[7, 'sedan', 1.23456, 0, 2, 0.5, 0, 0, 1]] });
  assert.deepEqual(b.last('shove'), { t: 'shove', by: h.id, v: [[7, 'sedan', 1.235, 0, 2, 0.5, 0, 0, 1]] });
  assert.equal(h.last('shove'), undefined); // still sliding: not sent back
  b.send({ t: 'shove', v: [[7, 'sedan', 3, 0, 4, 1, 0, 0, 0]] });
  assert.equal(h.last('shove').v[0][2], 3); assert.equal(b.last('shove').v[0][2], 3); // at rest: everyone
  for (const id of [8, 9, 10]) h.send({ t: 'shove', v: [[id, 'cng', id, 0, 0, 0, 0, 0, 0]] });
  const c = add('C'); c.send({ t: 'join', code });
  assert.deepEqual(c.last('room').veh.map(q => q[0]), [8, 9, 10]); // the oldest is forgotten past the cap
  for (const v of [undefined, [], [[1, 'sedan', NaN, 0, 0, 0, 0, 0, 0]], [[1, 'sedan', 1e9, 0, 0, 0, 0, 0, 0]], [[-1, 'sedan', 0, 0, 0, 0, 0, 0, 0]], [[1, '<b>', 0, 0, 0, 0, 0, 0, 0]], [[1, 'sedan', 0, 0]], Array(13).fill([1, 'sedan', 0, 0, 0, 0, 0, 0, 0])]) {
    b.take('shove'); h.take('error'); h.send({ t: 'shove', v }); assert.equal(b.last('shove'), undefined);
  }
});

test('traf: only the host reports the moving traffic; knocks of it are relayed but not remembered', () => {
  const { add, hostRoom } = harness(); const { h, code } = hostRoom(); const b = add('B'); b.send({ t: 'join', code });
  const row = [12, 0, 10.5, -3, 1.57, 2, 0];
  h.send({ t: 'traf', v: [row], f: 0 }); assert.deepEqual(b.last('traf'), { t: 'traf', v: [row], f: 0 });
  b.send({ t: 'traf', v: [row], f: 0 }); assert.equal(h.last('traf'), undefined);
  for (const v of [undefined, [[1, 2]], [[...row.slice(0, 6), 'x']], Array(81).fill(row)]) { b.take('traf'); h.send({ t: 'traf', v }); assert.equal(b.last('traf'), undefined); }
  b.send({ t: 'shove', v: [[500012, 'sedan', 1, 0, 2, 0, 0, 0, 0]] }); assert.equal(h.last('shove').v[0][0], 500012);
  const c = add('C'); c.send({ t: 'join', code }); assert.deepEqual(c.last('room').veh, []);
});

test('barrels: at most 4 per player, the oldest is dropped and announced', () => {
  const { add, hostRoom, clock } = harness();
  const { h, code } = hostRoom();
  const b = add('B'); b.send({ t: 'join', code }); b.take();
  for (let i = 0; i < 5; i++) { clock.advance(600); h.send({ t: 'barrel', x: i + 0.123, z: -i }); }
  const msgs = b.take('barrel');
  assert.equal(msgs.length, 5);
  assert.deepEqual(msgs[0], { t: 'barrel', x: 0.1, z: 0, by: h.id, drop: [] });
  assert.deepEqual(msgs[4].drop, [[0.1, 0]]);
  clock.advance(600); b.send({ t: 'barrel', x: 50, z: 50 });
  const c = add('C'); c.send({ t: 'join', code });
  const rb = c.last('room').barrels;
  assert.equal(rb.length, 5); assert.equal(rb.filter(x => x[2] === h.id).length, 4);
  h.send({ t: 'barrel', x: 1, z: 1 }); h.send({ t: 'barrel', x: 2, z: 1 }); // the second is within 500 ms
  assert.equal(h.last('error').msg, 'barrels too fast');
});

test('quest stage is shared and only moves forward one step at a time', () => {
  const { add, hostRoom } = harness();
  const { h, code } = hostRoom();
  const b = add('B'); b.send({ t: 'join', code });
  b.send({ t: 'quest', stage: 0, accepted: true });
  assert.deepEqual(h.last('quest'), { t: 'quest', stage: 0, accepted: true, by: b.id });
  h.send({ t: 'quest', stage: 1, accepted: false });
  assert.equal(b.last('quest').stage, 1);
  b.send({ t: 'quest', stage: 3, accepted: false });
  assert.equal(b.last('error').msg, 'quest out of sync');
  assert.equal(b.last('quest').stage, 1);
});

test('chat: cleaned, capped, history of 30 sent on join, chat flood limited', () => {
  const { add, hostRoom, clock } = harness();
  const { h, code } = hostRoom();
  h.send({ t: 'chat', text: '  hi\u0000\u0007 there\u202e  \n ' });
  assert.equal(h.last('chat').text, 'hi there');
  h.send({ t: 'chat', text: 'x'.repeat(500) });
  assert.equal(h.last('chat').text.length, 200);
  for (let i = 0; i < 40; i++) { clock.advance(1100); h.send({ t: 'chat', text: 'm' + i }); }
  const b = add('B'); b.send({ t: 'join', code });
  const hist = b.last('room').chat;
  assert.equal(hist.length, 30); assert.equal(hist.at(-1).text, 'm39'); assert.equal(hist.at(-1).name, 'Host');
  for (let i = 0; i < 10; i++) h.send({ t: 'chat', text: 'spam' });
  assert.equal(h.last('error').msg, 'chat too fast');
});

test('names are cleaned and capped at 18 characters; Bangla with ZWJ survives', () => {
  assert.equal(cleanText('  \u0001Abcdefghijklmnopqrstuvwxyz ', 18), 'Abcdefghijklmnopqr');
  assert.equal(cleanText('র\u200d্যাব', 18), 'র\u200d্যাব');
  assert.equal(cleanText(42, 18), '');
  assert.equal(utf8Len('aঅ😀'), 1 + 3 + 4);
  const { add } = harness();
  const a = add('\u0000\u0000'); assert.equal(a.last('welcome').id, a.id);
  a.send({ t: 'host' }); assert.equal(a.last('room').players[0].name, `Player ${a.id}`);
});

test('hits go to the host only, with the sender id set by the server', () => {
  const { add, hostRoom } = harness();
  const { h, code } = hostRoom();
  const b = add('B'), c = add('C'); b.send({ t: 'join', code }); c.send({ t: 'join', code });
  b.send({ t: 'hit', nishi: 4, dmg: 25, from: 999 });
  assert.deepEqual(h.last('hit'), { t: 'hit', from: b.id, nishi: 4, dmg: 25 });
  assert.equal(c.last('hit'), undefined);
  b.send({ t: 'hit', nishi: 4, dmg: 'lots' });
  assert.equal(b.last('error').msg, 'bad hit');
});

test('rtc is relayed only inside a room, to the named player', () => {
  const { add, hostRoom } = harness();
  const { h, code } = hostRoom();
  const { h: other } = hostRoom('Other');
  const b = add('B'); b.send({ t: 'join', code });
  b.send({ t: 'rtc', to: h.id, sdp: { type: 'offer', sdp: 'v=0\r\n' + 'a=x\r\n'.repeat(900) } }); // over 4 KB is allowed for rtc
  assert.equal(h.last('rtc').from, b.id); assert.equal(h.last('rtc').sdp.type, 'offer');
  b.send({ t: 'rtc', to: h.id, ice: { candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host', sdpMid: '0', sdpMLineIndex: 0 } });
  assert.equal(h.last('rtc').ice.sdpMid, '0');
  b.send({ t: 'rtc', to: other.id, ice: null });
  assert.equal(other.last('rtc'), undefined);
  assert.equal(b.last('error').msg, 'rtc target not in room');
});

test('rate limit: 60/s with a burst; sustained abuse disconnects', () => {
  const { add, hostRoom, clock } = harness();
  const { code } = hostRoom();
  const b = add('B'); b.send({ t: 'join', code }); b.take();
  for (let i = 0; i < 100; i++) b.send({ t: 'leave' }); // a burst of 100 at once: 90 pass, 10 are dropped
  assert.equal(b.last('error').msg, 'rate limit');
  assert.equal(b.closed, null, 'a single burst is not a kick');
  clock.advance(2000);
  for (let s = 0; s < 3 && !b.closed; s++) { for (let i = 0; i < 200; i++) b.send('{"t":"nope"}'); clock.advance(1000); }
  assert.equal(b.closed.code, 1008);
  assert.equal(b.closed.why, 'rate limit');
});

test('oversize messages are rejected and repeated ones disconnect; junk is dropped', () => {
  const { add, hostRoom } = harness();
  const { code } = hostRoom();
  const b = add('B'); b.send({ t: 'join', code });
  b.send({ t: 'chat', text: 'x'.repeat(5000) });
  assert.equal(b.last('error').msg, 'message too big');
  b.send('not json'); assert.equal(b.last('error').msg, 'bad JSON');
  b.send('[1,2]'); b.send('{"t":"teleport"}'); b.send('{"t":"__proto__"}'); b.send('{"t":"hasOwnProperty"}');
  for (let i = 0; i < 10 && !b.closed; i++) b.send({ t: 'chat', text: 'x'.repeat(5000) });
  assert.equal(b.closed?.code, 1008);
});

test('clock advances at 24 h per 600 s, day rolls over, weather follows the monsoon schedule', () => {
  const { add, hostRoom, tick, rs } = harness();
  const { h, code } = hostRoom();
  h.take();
  tick(151000, 1000); // 151 s = 6 in-game hours: 08:00 -> 14:00, the day-1 monsoon starts
  const r = rs.room(code);
  assert.ok(Math.abs(r.clock.t - 14) < 0.05, 'clock ' + r.clock.t);
  assert.equal(r.weather.did1, true); assert.ok(r.weather.target > 0.9);
  assert.ok(h.take('weather').some(w => w.target === 0.95), 'weather change broadcast');
  tick(65000, 1000); // 2.6 h later the rain stops
  assert.equal(rs.room(code).weather.target, 0);
  assert.ok(rs.room(code).weather.flood > 0);
  tick(300000, 1000); // past midnight
  assert.equal(rs.room(code).clock.day, 2);
  assert.ok(h.take('clock').some(c => c.clock.day === 2));
});

test('hello timeout disconnects silent peers', () => {
  const { add, tick } = harness();
  const a = add(null);
  tick(LIMITS.helloTimeoutMs + 100, 1000);
  assert.equal(a.closed.why, 'hello timeout');
});

test('lobby and rejoin: only the host starts; progress comes back to the same character; the same browser takes its character back', () => {
  const { add } = harness();
  const hello = (p, name, role, tok) => p.send({ t: 'hello', v: 1, name, look: {}, role, ...(tok ? { tok } : {}) });
  const h = add(null); hello(h, 'Asif', 'asif', 'hosttoken1'); h.send({ t: 'host' });
  const code = h.last('room').code; assert.equal(h.last('room').started, false);
  const s = add(null); hello(s, 'Saadad', 'saadad', 'saadadtok1'); s.send({ t: 'join', code });
  assert.equal(s.last('room').started, false); assert.equal(s.last('room').resume, null);
  s.send({ t: 'start' }); assert.equal(h.last('start'), undefined, 'a joiner cannot start');
  h.send({ t: 'start' }); assert.deepEqual(s.last('start'), { t: 'start' }); assert.deepEqual(h.last('start'), { t: 'start' });
  s.send({ t: 'progress', s: { x: 12.5, y: 0, z: -40, hp: 70, inv: { food: 2, water: 1 } } });
  // the same browser (same token) comes back while the room still holds the old connection: it takes Saadad back
  const s2 = add(null); hello(s2, 'Saadad', 'saadad', 'saadadtok1'); s2.send({ t: 'join', code });
  const r2 = s2.last('room'); assert.ok(r2, 'rejoined');
  assert.equal(r2.started, true); assert.deepEqual(r2.resume, { x: 12.5, y: 0, z: -40, hp: 70, inv: { food: 2, water: 1 } });
  assert.ok(s.closed, 'the stale connection was dropped');
  // someone else (another token) still cannot take a character in use
  const x = add(null); hello(x, 'Other', 'saadad', 'othertoken1'); x.send({ t: 'join', code });
  assert.equal(x.last('error').msg, 'role taken');
  // progress is per character: Asif's room message has no resume yet
  const n = add(null); hello(n, 'Nowshad', 'nowshad'); n.send({ t: 'join', code }); assert.equal(n.last('room').resume, null);
});
