// shots.js: test helper for the browser (not deployed): const S = await import('/dev/shots.js'); await S.ready();
// grid([...]) photographs a list of places into one sheet over the page; fps(name, views) times them.
const wait = ms => new Promise(r => setTimeout(r, ms)), G = () => window.__game;
export { wait };
export async function ready() { while (!(G() && !document.getElementById('go').disabled)) await wait(500); if (!G().game.dev) { document.getElementById('dev').click(); await wait(3000); } return 'ready'; }
export const key = async c => { dispatchEvent(new KeyboardEvent('keydown', { code: c })); dispatchEvent(new KeyboardEvent('keyup', { code: c })); await wait(400); };
export async function go(o) { // { t, at: [x, y, z], look: [x, y, z], q, rain, wait, cam: fov }
  const g = G(); if (o.at) { g.placePlayer(...o.at); g.planTiles(o.at[0], o.at[2]); } if (o.wait) await wait(o.wait); if (g.gfx !== o.q) { g.setQuality(o.q ?? 1); await wait(1600); }
  if (o.look) { const p = g.player, dx = o.look[0] - p.x, dz = o.look[2] - p.z, dy = o.look[1] - (p.y + 1.65); p.yaw = Math.atan2(-dx, -dz); p.pitch = Math.atan2(dy, Math.hypot(dx, dz)); }
  if (o.pre) await o.pre(); for (let k = 0; k < 9; k++) { g.setTime(o.t); g.weather.rain = g.weather.target = o.rain || 0; g.weather.flood = 0; g.torch.intensity = 0; await wait(100); }
}
export async function grid(list, cols = 3, W = 512, R = 0.5) {
  const g = G(), H = Math.round(W * R), cv = document.createElement('canvas'); cv.width = W * cols; cv.height = H * Math.ceil(list.length / cols); const c = cv.getContext('2d'); let i = 0;
  for (const o of list) {
    await go(o); g.composer.render(); const D = g.renderer.domElement, z = o.zoom || 1, w = D.width / z, h = w * R; c.drawImage(D, (D.width - w) / 2, (D.height - h) / 2, w, h, (i % cols) * W, Math.floor(i / cols) * H, W, H);
    c.fillStyle = '#fff'; c.font = '15px sans-serif'; c.fillText(`${o.n || ''} ${o.t}h q${g.gfx}`, (i % cols) * W + 8, Math.floor(i / cols) * H + 18); i++;
  }
  let im = document.getElementById('dbg'); if (!im) { im = document.createElement('img'); im.id = 'dbg'; im.style.cssText = 'position:fixed;inset:0;width:100%;z-index:99999'; document.body.appendChild(im); } im.src = cv.toDataURL('image/jpeg', 0.95); return 'done';
}
export const clear = () => document.getElementById('dbg')?.remove();
export const run = (ms = 1500) => new Promise(res => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 < ms ? requestAnimationFrame(f) : res(+(n / ((performance.now() - t0) / 1000)).toFixed(1)); }; requestAnimationFrame(f); });
// gpu(frames): what the graphics card needs for a frame (ms, the middle value), from its own timer; steadier than fps
export async function gpu(frames = 40) {
  const g = G(), gl = g.renderer.getContext(), X = gl.getExtension('EXT_disjoint_timer_query_webgl2'); if (!X) return null; const C = g.composer, o = C.render, Q = [];
  C.render = function (...a) { if (Q.length >= frames) return o.apply(C, a); const q = gl.createQuery(); gl.beginQuery(X.TIME_ELAPSED_EXT, q); o.apply(C, a); gl.endQuery(X.TIME_ELAPSED_EXT); Q.push(q); };
  const t0 = performance.now(); while (Q.length < frames && performance.now() - t0 < 9000) await wait(50); delete C.render; if (C.render !== o) C.render = o; await wait(300);
  const v = []; for (const q of Q) { if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) v.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); } v.sort((a, b) => a - b); return +(v[v.length >> 1] || 0).toFixed(2);
}
