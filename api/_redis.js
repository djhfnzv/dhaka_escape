// Tiny Upstash Redis REST client (no dependencies). The Upstash integration from the Vercel Marketplace
// sets KV_REST_API_URL / KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN).
const URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

export const configured = () => !!(URL && TOKEN);

// one command, e.g. redis('SET', 'k', 'v', 'EX', 60)
export async function redis(...cmd) {
  const r = await fetch(URL, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
// several commands atomically
export async function multi(cmds) {
  const r = await fetch(URL + '/multi-exec', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds) });
  const j = await r.json();
  if (!Array.isArray(j)) throw new Error(j.error || 'multi-exec failed');
  return j.map(x => { if (x.error) throw new Error(x.error); return x.result; });
}

// shared helpers for the API routes
export const ID = /^[A-Za-z0-9_-]{1,40}$/;
export const CODE = /^[A-HJ-NP-Z2-9]{5}$/;              // room codes: no O/0/I/1
export function send(res, status, body) { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); }
export async function readJson(req, max = 16384) {
  if (req.body && typeof req.body === 'object') return req.body;   // already parsed by the platform
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > max) throw new Error('too large'); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
// per-IP limit: n requests per window seconds (shared across both routes)
export async function limited(req, n = 120, windowS = 10) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'x').split(',')[0].trim().slice(0, 64);
  const k = `rl:${ip}:${Math.floor(Date.now() / 1000 / windowS)}`;
  const [count] = await multi([['INCR', k], ['EXPIRE', k, String(windowS * 2)]]);
  return count > n;
}
