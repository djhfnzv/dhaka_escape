// WebRTC signalling mailbox for peer-to-peer co-op (the host's browser runs the room).
// POST /api/signal  { room, from, to, kind: 'hello'|'offer'|'answer'|'ice'|'bye', data }  -> { ok }
// GET  /api/signal?room=XXXXX&me=<id>  -> { msgs: [{ from, kind, data, at }] }   (drains the mailbox)
// Only used while peers are connecting; game traffic then flows directly between browsers.
import { multi, redis, configured, send, readJson, CODE, ID, limited } from './_redis.js';

const KINDS = new Set(['hello', 'offer', 'answer', 'ice', 'bye']);
const BOX_TTL = 600, BOX_MAX = 200;

export default async function handler(req, res) {
  if (!configured()) return send(res, 503, { error: 'multiplayer storage not configured (add Upstash Redis to the Vercel project)' });
  try {
    if (await limited(req, 300)) return send(res, 429, { error: 'slow down' });
    if (req.method === 'POST') {
      const b = await readJson(req);
      const room = String(b.room || '').toUpperCase(), from = String(b.from || ''), to = String(b.to || ''), kind = String(b.kind || '');
      if (!CODE.test(room) || !ID.test(from) || !ID.test(to) || !KINDS.has(kind)) return send(res, 400, { error: 'bad message' });
      const data = JSON.stringify(b.data ?? null);
      if (data.length > 12000) return send(res, 413, { error: 'too large' });
      if ((await redis('EXISTS', `room:${room}`)) !== 1) return send(res, 404, { error: 'no such room' });
      const box = `sig:${room}:${to}`;
      await multi([['RPUSH', box, JSON.stringify({ from, kind, data: JSON.parse(data), at: Date.now() })], ['LTRIM', box, String(-BOX_MAX), '-1'], ['EXPIRE', box, String(BOX_TTL)]]);
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET') {
      const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
      const room = String(q.room || '').toUpperCase(), me = String(q.me || '');
      if (!CODE.test(room) || !ID.test(me)) return send(res, 400, { error: 'bad query' });
      const box = `sig:${room}:${me}`;
      const [list] = await multi([['LRANGE', box, '0', '-1'], ['DEL', box]]);
      const msgs = (list || []).map(s => { try { return JSON.parse(s); } catch { return null; } }).filter(Boolean);
      return send(res, 200, { msgs });
    }
    res.setHeader('Allow', 'GET, POST'); return send(res, 405, { error: 'method not allowed' });
  } catch (e) { return send(res, e.message === 'too large' ? 413 : 500, { error: e.message === 'too large' ? 'too large' : 'server error' }); }
}
