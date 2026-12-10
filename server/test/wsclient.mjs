// A tiny raw WebSocket client for the tests (node:net plus RFC 6455 framing), so the tests can also send
// malformed, oversized, fragmented and unanswered-ping traffic that a real client library would refuse.
import net from 'node:net';
import crypto from 'node:crypto';

export function frame(op, payload, { fin = true, mask = true, rsv = 0 } = {}) {
  payload = Buffer.isBuffer(payload) ? payload : Buffer.from(payload ?? '', 'utf8');
  const n = payload.length;
  const lenBytes = n < 126 ? 0 : n < 65536 ? 2 : 8;
  const h = Buffer.alloc(2 + lenBytes + (mask ? 4 : 0));
  h[0] = (fin ? 0x80 : 0) | rsv | op;
  h[1] = (mask ? 0x80 : 0) | (n < 126 ? n : n < 65536 ? 126 : 127);
  if (lenBytes === 2) h.writeUInt16BE(n, 2);
  if (lenBytes === 8) { h.writeUInt32BE(Math.floor(n / 2 ** 32), 2); h.writeUInt32BE(n >>> 0, 6); }
  if (!mask) return Buffer.concat([h, payload]);
  const key = crypto.randomBytes(4); key.copy(h, 2 + lenBytes);
  const body = Buffer.from(payload); for (let i = 0; i < n; i++) body[i] ^= key[i & 3];
  return Buffer.concat([h, body]);
}

export class TestClient {
  static connect(port, { autoPong = true, path = '/ws', origin = 'http://test.local' } = {}) {
    return new Promise((resolve, reject) => {
      const sock = net.connect(port, '127.0.0.1');
      const key = crypto.randomBytes(16).toString('base64');
      const c = new TestClient(sock, autoPong);
      let head = Buffer.alloc(0);
      const onData = d => {
        head = Buffer.concat([head, d]);
        const i = head.indexOf('\r\n\r\n'); if (i < 0) return;
        sock.off('data', onData);
        const text = head.subarray(0, i).toString();
        c.handshake = text;
        const status = Number(text.split(' ')[1]);
        if (status !== 101) { sock.destroy(); return reject(Object.assign(new Error('handshake ' + status), { status, text })); }
        const accept = /sec-websocket-accept:\s*(\S+)/i.exec(text)?.[1];
        const want = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
        if (accept !== want) { sock.destroy(); return reject(new Error('bad Sec-WebSocket-Accept')); }
        sock.on('data', x => c._data(x));
        const rest = head.subarray(i + 4); if (rest.length) c._data(rest);
        resolve(c);
      };
      sock.on('data', onData);
      sock.on('error', reject);
      sock.on('connect', () => sock.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\nOrigin: ${origin}\r\n\r\n`));
    });
  }
  constructor(sock, autoPong) {
    this.sock = sock; this.autoPong = autoPong; this.buf = Buffer.alloc(0);
    this.msgs = []; this.waiters = []; this.pings = 0; this.closeCode = null; this.closed = false;
    this.closedP = new Promise(r => { sock.on('close', () => { this.closed = true; r(this.closeCode); this._wake(); }); });
    sock.on('error', () => {});
  }
  _data(d) {
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      const b = this.buf; if (b.length < 2) return;
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; len = b.readUInt32BE(6); off = 10; }
      if (b.length < off + len) return;
      const op = b[0] & 0x0f, p = b.subarray(off, off + len); this.buf = b.subarray(off + len);
      if (op === 0x1) { this.msgs.push(JSON.parse(p.toString('utf8'))); this._wake(); }
      else if (op === 0x9) { this.pings++; if (this.autoPong) this.sock.write(frame(0xA, p)); }
      else if (op === 0xA) { this.pongs = (this.pongs || 0) + 1; this._wake(); }
      else if (op === 0x8) { this.closeCode = p.length >= 2 ? p.readUInt16BE(0) : 1005; this.sock.end(); }
    }
  }
  _wake() { const w = this.waiters; this.waiters = []; w.forEach(f => f()); }
  send(obj) { this.sock.write(frame(0x1, typeof obj === 'string' ? obj : JSON.stringify(obj))); }
  raw(buf) { this.sock.write(buf); }
  /** Waits for the next message matching pred (consuming it and everything before it). */
  next(pred = () => true, ms = 2000) {
    if (typeof pred === 'string') { const t = pred; pred = m => m.t === t; }
    return new Promise((resolve, reject) => {
      const check = () => {
        const i = this.msgs.findIndex(pred);
        if (i >= 0) { const m = this.msgs[i]; this.msgs.splice(0, i + 1); clearTimeout(timer); return resolve(m); }
        if (this.closed) { clearTimeout(timer); return reject(new Error('closed while waiting')); }
        this.waiters.push(check);
      };
      const timer = setTimeout(() => { this.waiters = this.waiters.filter(f => f !== check); reject(new Error('timeout waiting for message; have ' + JSON.stringify(this.msgs.slice(-5)))); }, ms);
      check();
    });
  }
  drain() { const m = this.msgs; this.msgs = []; return m; }
  close() { if (!this.closed) { this.sock.write(frame(0x8, Buffer.from([0x03, 0xe8]))); } return this.closedP; }
  destroy() { this.sock.destroy(); }
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Connects, says hello and returns { c, id }. */
export async function player(port, name = 'P', look = { body: 'm', skin: 1 }) {
  const c = await TestClient.connect(port);
  c.send({ t: 'hello', v: 1, name, look });
  const w = await c.next('welcome');
  c.id = w.id;
  return c;
}
