// Static file serving: MIME types, gzip, ranges, no-store, and path containment.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server.mjs';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'game');
let srv, port;
before(async () => { srv = await startServer({ port: 0, host: '127.0.0.1', log: false }); port = srv.port; });
after(async () => { await srv.close(); });

function get(p, headers = {}, method = 'GET', usePort = port) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: usePort, path: p, method, headers }, res => {
      const chunks = []; res.on('data', c => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject); req.end();
  });
}
function rawStatus(target, usePort = port) { // the request line is sent exactly as written
  return new Promise(resolve => {
    const s = net.connect(usePort, '127.0.0.1', () => s.write(`GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
    let out = ''; s.on('data', d => { out += d.toString('latin1'); }); s.on('close', () => resolve(Number(out.split(' ')[1]) || 0)); s.on('error', () => resolve(0));
  });
}

test('index.html loads with the right headers and bytes', async () => {
  const r = await get('/index.html');
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'text/html; charset=utf-8');
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.ok(r.body.equals(fs.readFileSync(path.join(GAME, 'index.html'))));
  const root = await get('/');
  assert.equal(root.status, 200); assert.ok(root.body.equals(r.body));
});

test('MIME types', async () => {
  const want = {
    '/engine/wasm/kernels.wasm': 'application/wasm',
    '/assets/characters/dog.glb': 'model/gltf-binary',
    '/assets/sky/rooftop_night_2k.hdr': 'image/vnd.radiance',
    '/main.js': 'text/javascript; charset=utf-8',
    '/world/manifest.json': 'application/json; charset=utf-8',
    '/world/b/-10_-1.bin': 'application/octet-stream',
  };
  for (const [p, type] of Object.entries(want)) {
    const r = await get(p, {}, 'HEAD');
    assert.equal(r.status, 200, p); assert.equal(r.headers['content-type'], type, p); assert.equal(r.headers['cache-control'], 'no-store');
  }
});

test('gzip responses decode to the original bytes (and are cached)', async () => {
  for (const p of ['/main.js', '/index.html', '/world/manifest.json', '/world/b/-10_-1.bin', '/dhaka.json']) {
    const orig = fs.readFileSync(path.join(GAME, p));
    const r = await get(p, { 'Accept-Encoding': 'gzip, deflate, br' });
    assert.equal(r.status, 200, p);
    assert.equal(r.headers['content-encoding'], 'gzip', p);
    assert.equal(r.headers.vary, 'Accept-Encoding');
    assert.equal(Number(r.headers['content-length']), r.body.length);
    assert.ok(zlib.gunzipSync(r.body).equals(orig), p);
    const again = await get(p, { 'Accept-Encoding': 'gzip' });
    assert.ok(again.body.equals(r.body), 'cached copy is identical');
    const plain = await get(p);
    assert.equal(plain.headers['content-encoding'], undefined); assert.ok(plain.body.equals(orig));
  }
  const no = await get('/main.js', { 'Accept-Encoding': 'gzip;q=0' });
  assert.equal(no.headers['content-encoding'], undefined);
});

test('Range requests', async () => {
  const p = '/assets/characters/dog.glb', orig = fs.readFileSync(path.join(GAME, p));
  const r = await get(p, { Range: 'bytes=10-109' });
  assert.equal(r.status, 206); assert.equal(r.headers['content-range'], `bytes 10-109/${orig.length}`);
  assert.ok(r.body.equals(orig.subarray(10, 110)));
  const tail = await get(p, { Range: 'bytes=-16' });
  assert.ok(tail.body.equals(orig.subarray(orig.length - 16)));
  const open = await get(p, { Range: `bytes=${orig.length - 5}-` });
  assert.equal(open.body.length, 5);
  const bad = await get(p, { Range: `bytes=${orig.length + 10}-` });
  assert.equal(bad.status, 416);
  const gzRange = await get('/main.js', { Range: 'bytes=0-9', 'Accept-Encoding': 'gzip' }); // ranges are served uncompressed
  assert.equal(gzRange.status, 206); assert.equal(gzRange.headers['content-encoding'], undefined); assert.equal(gzRange.body.length, 10);
});

test('path traversal and odd paths return 404', async () => {
  const drive = GAME.slice(0, 2); // e.g. D:
  const attempts = [
    '/../start.bat', '/..%2fstart.bat', '/%2e%2e/start.bat', '/%2e%2e%2fstart.bat', '/%2E%2E/%2E%2E/start.bat', '/..%5cstart.bat', '/%2e%2e%5cstart.bat',
    '/assets/../../start.bat', '/assets/%2e%2e/%2e%2e/README.md', '/..\\start.bat', '/.%2e/start.bat',
    `/${drive}/gameBuild/start.bat`, `/${drive}%5cgameBuild%5cstart.bat`, `//${drive}/gameBuild/start.bat`, '/C:/Windows/win.ini', '/c:%5cwindows%5cwin.ini',
    '//etc/passwd', '/%00', '/index.html%00.js', '/index.html::$DATA', '/CON', '/NUL', '/aux.txt', '/%c0%ae%c0%ae/start.bat', '/%',
    '/assets/', '/assets', '/world', '/.hidden', '/assets/.', '/nope.html', 'http://127.0.0.1/../start.bat', '*',
  ];
  for (const a of attempts) assert.equal(await rawStatus(a), 404, a);
  // nothing outside game/ ever came back as 200 with that body
  assert.equal((await get('/index.html', {}, 'POST')).status, 405);
});

test('symlinks and junctions out of the root are refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nishi-root-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'nishi-outside-'));
  fs.writeFileSync(path.join(dir, 'ok.txt'), 'fine');
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret');
  let linked = true;
  try { fs.symlinkSync(outside, path.join(dir, 'link'), 'junction'); } catch { linked = false; }
  try { fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(dir, 'file.txt'), 'file'); } catch { /* file symlinks need privileges on Windows */ }
  const s = await startServer({ port: 0, host: '127.0.0.1', root: dir, log: false });
  try {
    assert.equal((await get('/ok.txt', {}, 'GET', s.port)).status, 200);
    if (linked) assert.equal(await rawStatus('/link/secret.txt', s.port), 404);
    assert.equal(await rawStatus('/file.txt', s.port), 404);
  } finally {
    await s.close();
    fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true });
  }
  if (!linked) console.log('# note: could not create a junction here; the junction case was skipped');
});
