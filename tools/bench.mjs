// bench.mjs: frame times of the game at five places, on a chosen graphics card, in its own Chrome window with its own profile.
//   node tools/bench.mjs --url http://127.0.0.1:8807/ --gpu intel|nvidia [--q 0,1,2] [--at street,lake,road,airport,fires]
//        [--parts] [--shots dir] [--out file.json] [--profile] [--run "js"] [--size 1536x864]
//        [--keep] leaves the browser open: the next run with the same --gpu starts at once in the loaded page (--reload: fresh code); [--quit] closes it
// frame: ms from frame to frame with the 60 Hz cap off.  cpu: ms of our JavaScript per frame.  gpu: ms on the graphics card
// (its own timer).  --parts: the gpu ms split by pass, and draw calls and triangles by kind of object.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const A = process.argv.slice(2), opt = (k, d) => { const i = A.indexOf('--' + k); return i < 0 ? d : A[i + 1]; }, has = k => A.includes('--' + k);
const url = opt('url', 'http://127.0.0.1:8807/'), gpu = opt('gpu', 'intel'), Q = opt('q', '0,1,2').split(',').map(Number), size = opt('size', '1536x864').split('x'), port = +opt('port', gpu === 'nvidia' ? 9342 : 9341);
export const PLACES = {
  street: { t: 10, at: [-1034.4, 0.1, 408], look: [-1032.6, 1.9, 424] },
  lake: { t: 10, at: [-1041.8, 0.1, 401.5], look: [-1055, 2.4, 390] },
  road: { t: 10, at: [-1040, 0.1, -458], look: [-1164, 6, -454] },
  airport: { t: 10, at: [430, 0.1, -5345], look: [371, 6, -5390], settle: 7000 },
  // (not among the five by default: for comparing pictures, --at rain,sunset,glimpse,ease)
  rain: { t: 15, at: [-1034.4, 0.1, 408], look: [-1032.6, 1.9, 424], rain: 0.9 }, sunset: { t: 17.6, at: [-1041.8, 0.1, 401.5], look: [-1055, 2.4, 390] },
  glimpse: { t: 12, at: [-1030, 0.1, 398], look: [-1048, 1.0, 392] }, ease: { t: 10, at: [-1040, 0.1, -458], look: [-1164, 6, -454], ease: 2 },
  fires: { t: 21.5, at: [-1034.4, 0.1, 408], look: [-1032.6, 1.9, 424], fires: true },
};
const at = opt('at', 'street,lake,road,airport,fires').split(','), sleep = ms => new Promise(r => setTimeout(r, ms));
const dir = path.join(os.tmpdir(), 'dhaka-bench-' + port), tabs = async () => { try { return await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { return null; } }, open = !!(await tabs()); // (a warm shader cache in the same folder)
// (Windows can pin a browser to one card, whatever the flag says: Edge for the Intel card, Chrome for the NVIDIA; the card really used is printed)
const chrome = open || has('quit') ? null : spawn(gpu === 'nvidia' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [`--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, `--window-size=${size[0]},${size[1]}`, '--window-position=0,0', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--disable-extensions', '--disable-sync', '--disable-background-networking',
  '--disable-frame-rate-limit', '--disable-gpu-vsync', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion', gpu === 'nvidia' ? '--force_high_performance_gpu' : '--force_low_power_gpu', 'about:blank'], { stdio: 'ignore', detached: true }); chrome?.unref();
let ws, id = 0; const wait = new Map();
const send = (method, params = {}) => new Promise((ok, no) => { const n = ++id; wait.set(n, [ok, no]); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async code => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const log = (...a) => console.error(...a);
let failed = 0;
try {
  let page; for (let i = 0; i < 60 && !page; i++) { await sleep(250); page = (await tabs())?.find(p => p.type === 'page' && !/^(edge|chrome):/.test(p.url)); if (has('quit') && !page) process.exit(0); }
  ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
  const errs = []; ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w[1](new Error(m.error.message)) : w[0](m.result); } else if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description?.slice(0, 300)); else if (m.method === 'Runtime.consoleAPICalled' && /^ABL /.test(m.params.args[0]?.value || '')) log(m.params.args[0].value.slice(4)); else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errs.push(m.params.args.map(a => a.value || a.description).join(' ').slice(0, 300)); };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: +size[0], height: +size[1], deviceScaleFactor: 1.25, mobile: false });
  const loaded = page.url === url && !has('reload') && !has('quit') && await js(`return !!window.__bench`).catch(() => false);
  if (!loaded && !has('quit')) {
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__hold = true; { const R = window.requestAnimationFrame.bind(window), B = window.__B = { on: false, f: [], c: [], last: 0 }; window.requestAnimationFrame = fn => R(t => { const a = performance.now(); fn(t); if (fn.name === 'frame' && B.on) { const b = performance.now(); if (B.last) B.f.push(a - B.last); B.c.push(b - a); B.last = a; } }); }` });
  await send('Page.navigate', { url }); await sleep(2500);
  for (let i = 0; i < 240; i++) { if (await js(`return !!(window.__game && !document.getElementById('go').disabled)`)) break; await sleep(500); }
  }
  const card = has('quit') ? '' : await js(`const g = window.__game, gl = g.renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); if (!window.__S) { window.__S = await import('/dev/shots.js'); await __S.ready(); } return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : '?'`); log(card, loaded ? '(page kept)' : '');
  if (!has('quit')) await js(fs.readFileSync(new URL('./bench_page.js', import.meta.url), 'utf8'));
  const out = { url, card, size: size.join('x'), when: new Date().toISOString(), rows: [] };
  if (has('quit')) { /* below */ } else if (opt('run')) { const r = await js(opt('run')); console.log(typeof r === 'string' ? r : JSON.stringify(r, null, 1)); }
  else for (const n of at) for (const q of Q) {
    const P = PLACES[n]; await js(`await __bench.place(${JSON.stringify(P)}, ${q})`); const s = has('quick') ? 1200 : 2000;
    const r = { at: n, q, ...(await js(`return __bench.time(${s})`)) }; if (has('parts')) r.parts = await js('return __bench.parts()');
    if (has('profile')) { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 200 }); await send('Profiler.start'); await sleep(3000); const p = (await send('Profiler.stop')).profile, self = new Map(), dt = p.timeDeltas; p.samples.forEach((x, i) => self.set(x, (self.get(x) || 0) + dt[i])); const by = new Map(); let sum = 0; for (const nd of p.nodes) { const v = self.get(nd.id) || 0, c = nd.callFrame, k = `${c.functionName || '(anon)'} ${c.url.split('/').pop()}:${c.lineNumber + 1}`; by.set(k, (by.get(k) || 0) + v); sum += v; } r.hot = [...by].sort((a, b) => b[1] - a[1]).slice(0, 22).map(([k, v]) => [k, +(v / sum * 100).toFixed(1)]); }
    if (opt('shots')) { fs.mkdirSync(opt('shots'), { recursive: true }); const b = await js(`return __bench.shot()`); fs.writeFileSync(path.join(opt('shots'), `${n}_q${q}.jpg`), Buffer.from(b.split(',')[1], 'base64')); }
    out.rows.push(r); log(n.padEnd(8), 'q' + q, 'frame', r.frame, 'fps', r.fps, 'cpu', r.cpu, 'gpu', r.gpu, 'calls', r.calls, 'tris', r.tris); if (r.parts) log('   ', JSON.stringify(r.parts)); if (r.hot) log(r.hot.map(h => `    ${h[1]}% ${h[0]}`).join('\n'));
  }
  if (errs.length) log('PAGE ERRORS', [...new Set(errs)].slice(0, 6)); if (opt('out')) fs.writeFileSync(opt('out'), JSON.stringify(out, null, 1));
} catch (e) { console.error(e); failed = 1; }
if (has('keep') && !has('quit')) { ws.close(); process.exit(failed); }
try { await send('Browser.close'); } catch { /* closed */ } process.exit(failed);
