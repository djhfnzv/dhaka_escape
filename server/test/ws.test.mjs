// End-to-end tests over real sockets: RFC 6455 framing plus the room protocol through server.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import crypto from 'node:crypto';
import { startServer } from '../server.mjs';
import { TestClient, frame, player, sleep } from './wsclient.mjs';

let srv, port;
before(async () => { srv = await startServer({ port: 0, host: '127.0.0.1', log: false }); port = srv.port; });
after(async () => { await srv.close(); });

function rawHandshake(lines) {
  return new Promise(resolve => {
    const s = net.connect(port, '127.0.0.1', () => s.write(lines.join('\r\n') + '\r\n\r\n'));
    let out = ''; s.on('data', d => { out += d; }); s.on('close', () => resolve(out)); s.on('error', () => resolve(out));
    setTimeout(() => s.destroy(), 1500);
  });
}

test('handshake: Sec-WebSocket-Accept is correct; bad upgrades are refused', async () => {
  const c = await TestClient.connect(port); // verifies the accept hash itself
  assert.match(c.handshake, /^HTTP\/1\.1 101/);
  c.destroy();
  const key = crypto.randomBytes(16).toString('base64');
  const base = ['Host: x', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Key: ${key}`];
  assert.match(await rawHandshake(['GET /nope HTTP/1.1', ...base, 'Sec-WebSocket-Version: 13']), /^HTTP\/1\.1 404/);
  assert.match(await rawHandshake(['GET /ws HTTP/1.1', ...base, 'Sec-WebSocket-Version: 8']), /^HTTP\/1\.1 426/);
  assert.match(await rawHandshake(['GET /ws HTTP/1.1', 'Host: x', 'Upgrade: websocket', 'Connection: Upgrade', 'Sec-WebSocket-Key: short', 'Sec-WebSocket-Version: 13']), /^HTTP\/1\.1 400/);
});

test('host, join, leave, chat history over WebSocket', async () => {
  const a = await player(port, 'Asha'), b = await player(port, 'Bilal');
  a.send({ t: 'host' });
  const room = await a.next('room');
  a.send({ t: 'chat', text: 'hello\u0007 world' });
  assert.equal((await a.next('chat')).text, 'hello world');
  b.send({ t: 'join', code: room.code });
  const rb = await b.next('room');
  assert.equal(rb.players.length, 2); assert.equal(rb.host, a.id); assert.equal(rb.chat[0].text, 'hello world');
  assert.equal((await a.next('joined')).player.id, b.id);
  b.send({ t: 'leave' });
  assert.equal((await a.next('left')).id, b.id);
  a.destroy(); b.destroy();
});

test('8-player limit and host promotion when the host disconnects', async () => {
  const ps = [];
  for (let i = 0; i < 9; i++) ps.push(await player(port, 'p' + i));
  ps[0].send({ t: 'host' });
  const { code } = await ps[0].next('room');
  for (let i = 1; i < 8; i++) { ps[i].send({ t: 'join', code }); await ps[i].next('room'); }
  ps[8].send({ t: 'join', code });
  assert.equal((await ps[8].next('error')).msg, 'room full');
  ps[0].destroy(); // the host drops
  for (let i = 1; i < 8; i++) assert.equal((await ps[i].next('host')).id, ps[1].id);
  ps[8].send({ t: 'join', code }); // a slot is free again
  assert.equal((await ps[8].next('room')).host, ps[1].id);
  ps.forEach(p => p.destroy());
});

test('pose relay is throttled to 15 Hz per sender', async () => {
  const a = await player(port, 'A'), b = await player(port, 'B');
  a.send({ t: 'host' }); const { code } = await a.next('room');
  b.send({ t: 'join', code }); await b.next('room');
  const t0 = Date.now();
  for (let i = 0; i < 60; i++) { a.send({ t: 'pose', x: i, y: 0, z: 0, yaw: 0, pitch: 0, anim: 'Run', veh: null }); await sleep(16); }
  const secs = (Date.now() - t0) / 1000;
  await sleep(200);
  const poses = b.drain().filter(m => m.t === 'pose');
  const hz = poses.length / secs;
  assert.ok(hz <= 16.5 && poses.length >= 8, `${poses.length} poses in ${secs.toFixed(2)} s (${hz.toFixed(1)} Hz)`);
  assert.equal(poses.at(-1).x, 59);
  a.destroy(); b.destroy();
});

test('loot and barrel sync between two players', async () => {
  const a = await player(port, 'A'), b = await player(port, 'B');
  a.send({ t: 'host' }); const { code } = await a.next('room');
  b.send({ t: 'join', code }); await b.next('room');
  a.send({ t: 'loot', i: 42 });
  assert.deepEqual(await b.next('loot'), { t: 'loot', i: 42, by: a.id, left: 900 });
  b.send({ t: 'barrel', x: 10.04, z: -3.26 });
  assert.deepEqual(await a.next('barrel'), { t: 'barrel', x: 10, z: -3.3, by: b.id, drop: [] });
  const c = await player(port, 'C'); c.send({ t: 'join', code });
  const rc = await c.next('room');
  assert.deepEqual(rc.loot, [[42, 900]]); assert.deepEqual(rc.barrels, [[10, -3.3, b.id]]);
  a.destroy(); b.destroy(); c.destroy();
});

test('rate limiting: a flood is cut off with close code 1008', async () => {
  const a = await player(port, 'Flood');
  const burst = [];
  for (let i = 0; i < 400; i++) burst.push(frame(0x1, '{"t":"leave"}'));
  a.raw(Buffer.concat(burst));
  assert.equal((await a.next('error')).msg, 'rate limit');
  assert.equal(await a.closedP, 1008);
});

test('oversize: a >4 KB message gets an error, a >64 KB frame closes with 1009', async () => {
  const a = await player(port, 'Big');
  a.send({ t: 'chat', text: 'x'.repeat(5000) });
  assert.equal((await a.next('error')).msg, 'message too big');
  a.raw(frame(0x1, 'x'.repeat(70 * 1024)));
  assert.equal(await a.closedP, 1009);
  // the same limit applies to a fragmented message
  const b = await player(port, 'Frag');
  const part = 'y'.repeat(30 * 1024);
  b.raw(Buffer.concat([frame(0x1, part, { fin: false }), frame(0x0, part, { fin: false }), frame(0x0, part, { fin: true })]));
  assert.equal(await b.closedP, 1009);
});

test('fragmentation with an interleaved ping, client ping gets a pong, close is echoed', async () => {
  const c = await TestClient.connect(port);
  const msg = JSON.stringify({ t: 'hello', v: 1, name: 'Fragmented' });
  c.raw(Buffer.concat([frame(0x1, msg.slice(0, 5), { fin: false }), frame(0x9, 'hi'), frame(0x0, msg.slice(5, 20), { fin: false }), frame(0x0, msg.slice(20), { fin: true })]));
  assert.ok((await c.next('welcome')).id > 0);
  assert.equal(c.pongs, 1);
  await c.close();
  assert.equal(c.closeCode, 1000);
});

test('protocol errors: unmasked frame 1002, reserved bits 1002, bad UTF-8 1007, bad close code 1002', async () => {
  const cases = [
    [frame(0x1, '{"t":"leave"}', { mask: false }), 1002],
    [frame(0x1, '{}', { rsv: 0x40 }), 1002],
    [frame(0x1, Buffer.from([0xc3, 0x28])), 1007],
    [frame(0x8, Buffer.from([0x03, 0xed])), 1002], // 1005 may not be sent on the wire
    [frame(0x3, 'x'), 1002],
    [frame(0x0, 'x'), 1002],
  ];
  for (const [buf, code] of cases) {
    const c = await TestClient.connect(port);
    c.raw(buf);
    assert.equal(await c.closedP, code);
  }
});

test('binary frames and junk are dropped without breaking the connection', async () => {
  const a = await player(port, 'Bin');
  a.raw(frame(0x2, Buffer.from([1, 2, 3])));
  assert.equal((await a.next('error')).msg, 'text JSON only');
  a.send('{"t":"teleport","x":1}'); a.send('nope');
  a.send({ t: 'host' });
  assert.ok((await a.next('room')).code);
  a.destroy();
});

test('heartbeat: a client that never answers pings is dropped; one that does stays', async () => {
  const s2 = await startServer({ port: 0, host: '127.0.0.1', log: false, heartbeatMs: 100, deadMs: 450 });
  try {
    const silent = await TestClient.connect(s2.port, { autoPong: false });
    const alive = await TestClient.connect(s2.port, { autoPong: true });
    const t0 = Date.now();
    await silent.closedP;
    const took = Date.now() - t0;
    assert.ok(took >= 400 && took < 2000, `dropped after ${took} ms`);
    assert.ok(silent.pings >= 2);
    await sleep(300);
    assert.equal(alive.closed, false);
    assert.ok(alive.pings >= 5);
    alive.destroy();
  } finally { await s2.close(); }
});
