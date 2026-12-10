// Nishi: Dhaka After Dark, multiplayer server (spec: docs/MULTIPLAYER.md).
// One process, one port: static files from game/ plus a WebSocket endpoint at /ws (RFC 6455, implemented here).
// All room logic lives in ./netroom.js, which is isomorphic so the host's browser can run the same rooms.
// No npm dependencies. Usage: node server/server.mjs [port]   (or PORT=8766)
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib'; // built in; gzip for the world data
import { fileURLToPath } from 'node:url';
import { createRoomServer } from './netroom.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '..', 'game');
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME = 64 * 1024;          // a larger frame (or fragmented message) closes the socket with 1009
const MAX_CONNECTIONS = 512;
const SEND_DROP_BYTES = 256 * 1024;   // a socket this far behind skips droppable realtime messages
const SEND_KILL_BYTES = 8 * 1024 * 1024;
const GZIP_EXT = new Set(['.json', '.js', '.mjs', '.html', '.bin', '.css', '.svg', '.wasm', '.txt', '.md']);
const GZIP_CACHE_MAX = 256 * 1024 * 1024;

export const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.hdr': 'image/vnd.radiance', '.bin': 'application/octet-stream',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.ktx2': 'image/ktx2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
  '.wav': 'audio/wav', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
};

const ts = () => new Date().toISOString();

// ======================================================================== static files
function inside(child, parent) {
  const c = process.platform === 'win32' ? child.toLowerCase() : child, p = process.platform === 'win32' ? parent.toLowerCase() : parent;
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
}

/** Maps a raw request URL to a regular file inside root, or null (always answered with 404). */
export async function resolveStatic(root, realRoot, rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.startsWith('/')) return null;
  let pathname = rawUrl.split('#')[0].split('?')[0];
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  if (decoded === '/') decoded = '/index.html';
  if (/[\0\\:]/.test(decoded) || decoded.startsWith('//')) return null; // NUL, backslash, drive letters, streams, UNC
  const segs = decoded.split('/').slice(1);
  if (segs.some(s => s === '' || s.startsWith('.'))) return null;          // '..', '.', dotfiles, empty segments
  const full = path.resolve(root, ...segs);
  if (!inside(full, root) || full === root) return null;
  let real, st;
  try { real = await fs.promises.realpath(full); } catch { return null; }
  if (!inside(real, realRoot)) return null;                               // symlink or junction out of the root
  try { st = await fs.promises.stat(real); } catch { return null; }
  if (!st.isFile()) return null;                                          // no directory listings
  return { file: real, stat: st };
}

function makeGzipCache() {
  const cache = new Map(), pending = new Map(); let total = 0;
  return async function get(file, st) {
    const key = file, hit = cache.get(key);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) { cache.delete(key); cache.set(key, hit); return hit.gz; }
    const pk = `${file}|${st.mtimeMs}|${st.size}`;
    if (pending.has(pk)) return pending.get(pk);
    const job = (async () => {
      const raw = await fs.promises.readFile(file);
      const gz = await new Promise((res, rej) => zlib.gzip(raw, { level: 6 }, (e, b) => e ? rej(e) : res(b)));
      const old = cache.get(key); if (old) { total -= old.gz.length; cache.delete(key); }
      cache.set(key, { mtimeMs: st.mtimeMs, size: st.size, gz }); total += gz.length;
      for (const [k, v] of cache) { if (total <= GZIP_CACHE_MAX) break; cache.delete(k); total -= v.gz.length; }
      return gz;
    })();
    pending.set(pk, job);
    try { return await job; } finally { pending.delete(pk); }
  };
}

function parseRange(h, size) { // single byte range only; null means "ignore the header", false means unsatisfiable
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(h).trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start, end;
  if (m[1] === '') { const n = Number(m[2]); if (n === 0) return false; start = Math.max(0, size - n); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return false;
  return { start, end };
}

function acceptsGzip(h) {
  if (!h) return false;
  for (const part of String(h).split(',')) {
    const [enc, ...params] = part.trim().split(';');
    if (enc.trim().toLowerCase() !== 'gzip') continue;
    const q = params.map(s => s.trim()).find(s => s.startsWith('q='));
    return !q || Number(q.slice(2)) > 0;
  }
  return false;
}

function makeStaticHandler(root, realRoot) {
  const gzipOf = makeGzipCache();
  const base = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  const notFound = res => { res.writeHead(404, { ...base, 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); };
  return async function handle(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { ...base, Allow: 'GET, HEAD' }); return res.end(); }
    const hit = await resolveStatic(root, realRoot, req.url);
    if (!hit) return notFound(res);
    const { file, stat } = hit, ext = path.extname(file).toLowerCase();
    const headers = { ...base, 'Content-Type': MIME[ext] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Last-Modified': stat.mtime.toUTCString() };
    const head = req.method === 'HEAD';
    if (req.headers.range) {
      const r = parseRange(req.headers.range, stat.size);
      if (r === false) { res.writeHead(416, { ...headers, 'Content-Range': `bytes */${stat.size}` }); return res.end(); }
      if (r) {
        res.writeHead(206, { ...headers, 'Content-Range': `bytes ${r.start}-${r.end}/${stat.size}`, 'Content-Length': r.end - r.start + 1 });
        if (head) return res.end();
        return pipeFile(fs.createReadStream(file, { start: r.start, end: r.end }), res);
      }
    }
    if (GZIP_EXT.has(ext) && stat.size >= 256) {
      headers.Vary = 'Accept-Encoding';
      if (acceptsGzip(req.headers['accept-encoding'])) {
        let gz;
        try { gz = await gzipOf(file, stat); } catch { return notFound(res); }
        res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': gz.length });
        return res.end(head ? undefined : gz);
      }
    }
    res.writeHead(200, { ...headers, 'Content-Length': stat.size });
    if (head) return res.end();
    pipeFile(fs.createReadStream(file), res);
  };
}
function pipeFile(stream, res) {
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

// ======================================================================== RFC 6455 WebSocket connection
const validCloseCode = c => (c >= 1000 && c <= 1003) || (c >= 1007 && c <= 1011) || (c >= 3000 && c <= 4999);
const utf8 = new TextDecoder('utf-8', { fatal: true });

export class WsConn {
  constructor(socket, head, { onMessage, onClose, onPing } = {}) {
    this.socket = socket; this.buf = Buffer.alloc(0); this.frag = null; this.fragLen = 0;
    this.state = 'open'; this.lastSeen = Date.now(); this.closeCode = 1006;
    this.onMessage = onMessage || (() => {}); this.onClose = onClose || (() => {}); this.onPing = onPing || (() => true);
    socket.setNoDelay(true); socket.setTimeout(0);
    socket.on('data', d => this._data(d));
    socket.on('error', () => {});
    socket.on('close', () => this._closed());
    socket.on('end', () => { if (this.state === 'open') this.close(1000); });
    if (head && head.length) this._data(head);
  }
  get open() { return this.state === 'open'; }
  get buffered() { return this.socket.writableLength; }

  _frame(op, payload) { // server frames are never masked
    const n = payload.length;
    const h = n < 126 ? Buffer.alloc(2) : n < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
    h[0] = 0x80 | op;
    if (n < 126) h[1] = n; else if (n < 65536) { h[1] = 126; h.writeUInt16BE(n, 2); } else { h[1] = 127; h.writeUInt32BE(Math.floor(n / 2 ** 32), 2); h.writeUInt32BE(n >>> 0, 6); }
    this.socket.write(Buffer.concat([h, payload]));
  }
  sendText(text) { if (this.state === 'open' && !this.socket.destroyed) this._frame(0x1, Buffer.from(text, 'utf8')); }
  ping(data = Buffer.alloc(0)) { if (this.state === 'open' && !this.socket.destroyed) this._frame(0x9, data); }

  close(code = 1000, reason = '') {
    if (this.state !== 'open') return;
    this.state = 'closing'; this.closeCode = code;
    try {
      const r = Buffer.from(String(reason).slice(0, 100), 'utf8').subarray(0, 123), p = Buffer.alloc(2 + r.length);
      p.writeUInt16BE(code, 0); r.copy(p, 2);
      this._frame(0x8, p); this.socket.end();
    } catch { /* socket already gone */ }
    this.killTimer = setTimeout(() => this.socket.destroy(), 3000); this.killTimer.unref?.();
  }
  terminate() { this.state = 'closing'; this.socket.destroy(); }
  _fail(code, reason) { this.buf = Buffer.alloc(0); this.close(code, reason); }
  _closed() {
    if (this.state === 'closed') return;
    this.state = 'closed'; clearTimeout(this.killTimer);
    this.onClose(this.closeCode);
  }

  _data(chunk) {
    if (this.state !== 'open') return;
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    while (this.state === 'open') {
      const b = this.buf; if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0, rsv = b[0] & 0x70, op = b[0] & 0x0f, masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f, off = 2;
      if (rsv) return this._fail(1002, 'reserved bits set');
      if (!masked) return this._fail(1002, 'client frames must be masked');
      if (op >= 0x8 && (!fin || len > 125)) return this._fail(1002, 'bad control frame');
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; if (b.readUInt32BE(2) !== 0) return this._fail(1009, 'frame too big'); len = b.readUInt32BE(6); off = 10; }
      if (len > MAX_FRAME) return this._fail(1009, 'frame too big');
      if (b.length < off + 4 + len) return;
      const mask = b.subarray(off, off + 4), payload = Buffer.from(b.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
      this.buf = b.subarray(off + 4 + len);
      this.lastSeen = Date.now();
      this._handle(fin, op, payload);
    }
  }
  _handle(fin, op, payload) {
    switch (op) {
      case 0x0: // continuation
        if (!this.frag) return this._fail(1002, 'unexpected continuation');
        this.fragLen += payload.length;
        if (this.fragLen > MAX_FRAME) return this._fail(1009, 'message too big');
        this.frag.parts.push(payload);
        if (fin) { const { op: o, parts } = this.frag; this.frag = null; this.fragLen = 0; this._deliver(o, Buffer.concat(parts)); }
        return;
      case 0x1: case 0x2:
        if (this.frag) return this._fail(1002, 'expected continuation');
        if (fin) return this._deliver(op, payload);
        this.frag = { op, parts: [payload] }; this.fragLen = payload.length;
        return;
      case 0x8: {
        let code = 1000;
        if (payload.length === 1) return this._fail(1002, 'bad close payload');
        if (payload.length >= 2) {
          code = payload.readUInt16BE(0);
          if (!validCloseCode(code)) return this._fail(1002, 'bad close code');
          try { utf8.decode(payload.subarray(2)); } catch { return this._fail(1007, 'bad close reason'); }
        }
        return this.close(code); // echo the code, then close
      }
      case 0x9: if (this.onPing()) this._frame(0xA, payload); return;
      case 0xA: return; // pong: lastSeen already updated
      default: return this._fail(1002, 'unknown opcode');
    }
  }
  _deliver(op, data) {
    if (op === 0x2) return this.onMessage(data, true);
    let text;
    try { text = utf8.decode(data); } catch { return this._fail(1007, 'invalid UTF-8'); }
    this.onMessage(text, false);
  }
}

// ======================================================================== the server
export function startServer(opts = {}) {
  const root = path.resolve(opts.root || DEFAULT_ROOT);
  const realRoot = fs.realpathSync(root);
  const heartbeatMs = opts.heartbeatMs ?? 20000, deadMs = opts.deadMs ?? 45000;
  const quiet = opts.log === false;
  const log = line => { if (!quiet) console.log(`[${ts()}] ${line}`); };
  const salt = crypto.randomBytes(16);
  const peerTag = ip => crypto.createHash('sha256').update(salt).update(String(ip)).digest('hex').slice(0, 8); // no raw IPs in logs
  const rooms = createRoomServer({
    log, limits: opts.limits, dayRate: opts.dayRate,
    random: () => crypto.randomBytes(6).readUIntBE(0, 6) / 2 ** 48, // uniform in [0, 1)
  });
  const conns = new Map(); // peerId -> WsConn
  let peerSeq = 0;
  const staticHandler = makeStaticHandler(root, realRoot);

  const server = http.createServer((req, res) => {
    staticHandler(req, res).catch(() => { if (!res.headersSent) { res.writeHead(500, { 'Cache-Control': 'no-store' }); } res.end(); });
  });
  server.headersTimeout = 15000; server.requestTimeout = 60000; server.keepAliveTimeout = 5000;
  server.on('clientError', (err, socket) => { if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); else socket.destroy(); });

  server.on('upgrade', (req, socket, head) => {
    const reject = (status, text) => { socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); socket.destroy(); };
    const urlPath = String(req.url || '').split('?')[0];
    const key = req.headers['sec-websocket-key'];
    if (urlPath !== '/ws') return reject(404, 'Not Found');
    if (req.method !== 'GET' || String(req.headers.upgrade).toLowerCase() !== 'websocket' || !/\bupgrade\b/i.test(String(req.headers.connection))) return reject(400, 'Bad Request');
    if (req.headers['sec-websocket-version'] !== '13') { socket.end('HTTP/1.1 426 Upgrade Required\r\nSec-WebSocket-Version: 13\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); return socket.destroy(); }
    if (typeof key !== 'string' || Buffer.from(key, 'base64').length !== 16) return reject(400, 'Bad Request');
    if (conns.size >= MAX_CONNECTIONS) return reject(503, 'Service Unavailable');
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);

    const peerId = ++peerSeq;
    const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || socket.remoteAddress;
    let pings = 0, pingWindow = Date.now();
    const conn = new WsConn(socket, null, {
      onMessage: (data, binary) => { try { rooms.message(peerId, binary ? null : data); } catch (e) { log(`message error peer=${peerId}: ${e.message}`); } },
      onClose: code => { conns.delete(peerId); rooms.disconnect(peerId); log(`ws close peer=${peerId} code=${code}`); },
      onPing: () => { // ping floods bypass the room rate limit, so cap them here
        const t = Date.now(); if (t - pingWindow > 10000) { pingWindow = t; pings = 0; }
        if (++pings > 100) { conn.close(1008, 'ping flood'); return false; }
        return true;
      },
    });
    conns.set(peerId, conn);
    const h = rooms.connect(peerId, (text, droppable) => {
      if (!conn.open) return;
      if (conn.buffered > SEND_KILL_BYTES) return conn.close(1008, 'too slow');
      if (droppable && conn.buffered > SEND_DROP_BYTES) return;
      conn.sendText(text);
    }, { close: (code, reason) => conn.close(code, reason) });
    log(`ws open peer=${peerId} player=#${h.id} from=${peerTag(ip)} origin=${JSON.stringify(String(req.headers.origin || '-').slice(0, 120))}`);
    if (head && head.length) conn._data(head); // bytes that arrived with the upgrade request, now that the peer exists
  });

  let last = Date.now();
  const tickTimer = setInterval(() => {
    const t = Date.now();
    try { rooms.tick((t - last) / 1000); } catch (e) { log(`tick error: ${e.message}`); }
    last = t;
  }, 25);
  const deadTimer = setInterval(() => {
    const t = Date.now();
    for (const [id, c] of conns) if (t - c.lastSeen > deadMs) { log(`ws dead peer=${id} (no traffic for ${Math.round((t - c.lastSeen) / 1000)} s)`); c.terminate(); }
  }, Math.min(1000, Math.max(50, deadMs / 4)));
  const pingTimer = setInterval(() => { for (const c of conns.values()) c.ping(); }, heartbeatMs);

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 8766, opts.host ?? '0.0.0.0', () => {
      const port = server.address().port;
      log(`Nishi server on http://0.0.0.0:${port}/ (game: ${root}, WebSocket: /ws)`);
      resolve({
        server, port, rooms, conns,
        close: () => new Promise(done => {
          clearInterval(tickTimer); clearInterval(deadTimer); clearInterval(pingTimer);
          for (const c of conns.values()) c.terminate();
          server.closeAllConnections?.();
          server.close(() => done());
        }),
      });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] || process.env.PORT || 8766);
  if (!Number.isInteger(port) || port < 0 || port > 65535) { console.error('Usage: node server/server.mjs [port]'); process.exit(1); }
  startServer({ port }).catch(e => { console.error(`[${ts()}] could not start: ${e.message}`); process.exit(1); });
}
