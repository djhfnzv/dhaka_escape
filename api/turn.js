// GET /api/turn -> { iceServers: [...], relay: bool }
// The STUN + TURN servers co-op peers use. STUN alone fails between many mobile and home networks (carrier-grade and
// symmetric NAT), so when a TURN service is set up on the Vercel project, a relay is offered too and players who cannot
// reach each other directly go through it. Set ONE of these in Vercel -> Project -> Settings -> Environment Variables:
//   Cloudflare Realtime TURN (free up to 1000 GB a month):  CLOUDFLARE_TURN_KEY_ID + CLOUDFLARE_TURN_API_TOKEN
//   Metered.ca (free 500 MB a month):                       METERED_DOMAIN (e.g. myapp.metered.live) + METERED_API_KEY
//   any other TURN server, fixed credentials:               TURN_URLS (comma separated) + TURN_USERNAME + TURN_CREDENTIAL
// Without any of them only STUN is offered (as before). Short-lived credentials are cached in this instance for an hour.
const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
const TTL = 6 * 3600;
let cache = null, cacheUntil = 0;

function send(res, status, body) { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); }
// browsers time out on TURN over port 53 (Cloudflare's docs say to leave those out)
const no53 = s => { const u = [].concat(s.urls || []).filter(x => !/:53(\?|$)/.test(x)); return u.length ? { ...s, urls: u } : null; };

async function relays() {
  const env = process.env;
  if (env.CLOUDFLARE_TURN_KEY_ID && env.CLOUDFLARE_TURN_API_TOKEN) {
    const call = path => fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.CLOUDFLARE_TURN_KEY_ID)}/credentials/${path}`, {
      method: 'POST', headers: { Authorization: `Bearer ${env.CLOUDFLARE_TURN_API_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: TTL }),
    });
    let r = await call('generate-ice-servers');
    if (r.status === 404) r = await call('generate'); // the older route: { iceServers: { urls, username, credential } }
    if (!r.ok) throw new Error('cloudflare ' + r.status);
    const j = await r.json();
    return [].concat(j.iceServers || []).map(no53).filter(Boolean);
  }
  if (env.METERED_DOMAIN && env.METERED_API_KEY) {
    const r = await fetch(`https://${env.METERED_DOMAIN.replace(/^https?:\/\//, '').replace(/\/.*$/, '')}/api/v1/turn/credentials?apiKey=${encodeURIComponent(env.METERED_API_KEY)}`);
    if (!r.ok) throw new Error('metered ' + r.status);
    const j = await r.json();
    return [].concat(j || []).map(no53).filter(Boolean);
  }
  if (env.TURN_URLS) {
    return [{ urls: env.TURN_URLS.split(',').map(s => s.trim()).filter(Boolean), username: env.TURN_USERNAME || '', credential: env.TURN_CREDENTIAL || '' }];
  }
  return [];
}

export default async function handler(req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return send(res, 405, { error: 'method not allowed' }); }
  const now = Date.now();
  if (!cache || now > cacheUntil) {
    try {
      const r = await relays();
      cache = { iceServers: [...STUN, ...r], relay: r.some(s => [].concat(s.urls).some(u => /^turns?:/.test(u))) };
      cacheUntil = now + (r.length ? 3600e3 : 300e3);
    } catch (e) {
      console.warn('[turn]', e && e.message);
      cache = { iceServers: STUN, relay: false }; cacheUntil = now + 60e3; // try the provider again in a minute
    }
  }
  return send(res, 200, cache);
}
