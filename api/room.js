// POST /api/room            -> { code }        create a co-op room (lives 6 h)
// GET  /api/room?code=XXXXX -> { exists }      check a code before joining
import { redis, configured, send, CODE, limited } from './_redis.js';

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_TTL = 6 * 3600;

export default async function handler(req, res) {
  if (!configured()) return send(res, 503, { error: 'multiplayer storage not configured (add Upstash Redis to the Vercel project)' });
  try {
    if (await limited(req)) return send(res, 429, { error: 'slow down' });
    if (req.method === 'POST') {
      for (let attempt = 0; attempt < 8; attempt++) {
        let code = ''; const rnd = crypto.getRandomValues(new Uint8Array(5));
        for (const b of rnd) code += ALPHA[b % ALPHA.length];
        const ok = await redis('SET', `room:${code}`, JSON.stringify({ created: Date.now() }), 'NX', 'EX', String(ROOM_TTL));
        if (ok === 'OK') return send(res, 200, { code });
      }
      return send(res, 503, { error: 'could not allocate a room code' });
    }
    if (req.method === 'GET') {
      const code = String((req.query && req.query.code) || new URL(req.url, 'http://x').searchParams.get('code') || '').toUpperCase();
      if (!CODE.test(code)) return send(res, 400, { error: 'bad code' });
      return send(res, 200, { exists: (await redis('EXISTS', `room:${code}`)) === 1 });
    }
    res.setHeader('Allow', 'GET, POST'); return send(res, 405, { error: 'method not allowed' });
  } catch (e) { return send(res, 500, { error: 'server error' }); }
}
