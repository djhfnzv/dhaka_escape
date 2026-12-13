// cinema.js: full-screen story moments for Dhaka Escape, drawn in the DOM above the HUD.
//
//   const cine = createCinema();            // root defaults to document.body
//   await cine.titleCard({ title: 'পর্ব ১', sub: 'সাদা আলো', hold: 2.6 });   // black screen, white letters, then back
//   await cine.sleep({ ms: 2200 });         // the eyelids close and the screen goes black
//   await cine.blink({ open: true });       // waking up: the lids flutter open, the world comes out of a blur
//   await cine.blink({ open: false });      // the lids close and stay closed
//   await cine.fade(1, 800); await cine.fade(0, 800);   // a plain black fade (0 clear .. 1 black)
//   await cine.flash({ color: '#fffdf6', ms: 3000 });    // a white light that fades out (the light over Old Dhaka)
//   cine.letterbox(true);                   // thin film bars while people talk (body.cine-lb lets the HUD step back)
//   cine.busy                               // true while any of the above is playing or waiting
//   cine.reset()                            // cut everything now (quit to menu): every waiting promise resolves
//
// Calls queue: a second titleCard() while one plays runs after it, and nothing here throws. Only CSS transitions are
// used (opacity, transform, a little blur); under prefers-reduced-motion the moves become short fades. The layer
// ignores the pointer except while a skippable title card waits for a click.

const CSS = `
.cine{position:fixed;inset:0;z-index:20;pointer-events:none;overflow:hidden;contain:strict}
.cine>*{position:absolute;pointer-events:none}
.cine-black{inset:0;background:#000;opacity:0}
.cine-flash{inset:0;opacity:0}
.cine-haze{inset:0;opacity:0;-webkit-backdrop-filter:blur(7px) brightness(.85);backdrop-filter:blur(7px) brightness(.85)}
/* the lids: full-screen black with a soft elliptical bite out of the edge that meets the other lid, so the opening between
   them is lens-shaped with a feathered rim; closed, each lid's bite is covered by the other lid */
.cine-lid{left:0;top:0;width:100%;height:100%;will-change:transform}
.cine-lid.t{transform:translateY(-101%);background:radial-gradient(ellipse 90% 22% at 50% 100%,transparent 62%,#000 100%)}
.cine-lid.b{transform:translateY(101%);background:radial-gradient(ellipse 90% 22% at 50% 0%,transparent 62%,#000 100%)}
.cine-bar{left:0;right:0;height:9vh;background:#000;transition:transform .45s cubic-bezier(.2,.8,.2,1)}
.cine-bar.t{top:0;transform:translateY(-101%)}.cine-bar.b{bottom:0;transform:translateY(101%)}
.cine.lb .cine-bar{transform:none}
.cine-title{inset:0;display:grid;place-content:center;justify-items:center;gap:14px;padding:6vh 8vw;text-align:center;color:#fff;opacity:0}
.cine-title.skip{pointer-events:auto;cursor:pointer}
.cine-title h1{margin:0;font:700 clamp(34px,6vw,68px)/1.15 "Baloo Da 2","Hind Siliguri",sans-serif;letter-spacing:.01em;text-wrap:balance;
  opacity:0;transform:translateY(8px);filter:blur(6px);transition:opacity .9s ease-out,transform .9s cubic-bezier(.2,.8,.2,1),filter .9s ease-out}
.cine-title i{display:block;width:56px;height:2px;border-radius:1px;background:#f6b93b;transform:scaleX(0);transition:transform .8s cubic-bezier(.2,.8,.2,1) .25s}
.cine-title p{margin:0;max-width:40ch;font:400 clamp(16px,1.9vw,21px)/1.5 "Hind Siliguri",sans-serif;color:rgba(255,255,255,.72);
  opacity:0;transform:translateY(6px);transition:opacity .8s ease-out .35s,transform .8s cubic-bezier(.2,.8,.2,1) .35s}
.cine-title p:empty,.cine-title p:empty+i{display:none}
.cine-title.in h1,.cine-title.in p{opacity:1;transform:none;filter:none}
.cine-title.in i{transform:none}
@media (prefers-reduced-motion:reduce){
  .cine-title h1,.cine-title p,.cine-title i{transition:opacity .3s linear!important;transform:none!important;filter:none!important}
  .cine-bar{transition:opacity .2s linear!important;transform:none!important;opacity:0}.cine.lb .cine-bar{opacity:1}
  .cine-haze{display:none}
}
`;

const reducedMotion = () => { try { return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

// Remove a card built with the ui-* classes (index.html) after its exit animation: adds .is-out, removes the element
// when the animation ends (or after `ms` as a fallback). Safe to call twice or on an element already gone.
export function dismiss(el, ms = 260) {
  if (!el || el.dataset?.out) return; if (el.dataset) el.dataset.out = '1';
  const done = () => el.remove?.();
  if (reducedMotion() || !el.isConnected) { done(); return; }
  el.classList?.add('is-out'); el.addEventListener?.('animationend', done, { once: true }); setTimeout(done, ms);
}

export function createCinema(root = document.body) {
  const doc = root.ownerDocument || document;
  if (!doc.getElementById('cine-css')) { const st = doc.createElement('style'); st.id = 'cine-css'; st.textContent = CSS; doc.head.append(st); }
  const mk = (cls, parent, tag = 'div') => { const e = doc.createElement(tag); e.className = cls; parent.append(e); return e; };
  const layer = mk('cine', root);
  const haze = mk('cine-haze', layer), lidT = mk('cine-lid t', layer), lidB = mk('cine-lid b', layer);
  const black = mk('cine-black', layer), flashEl = mk('cine-flash', layer);
  const titleBox = mk('cine-title', layer), tH = mk('', titleBox, 'h1'), tI = mk('', titleBox, 'i'), tP = mk('', titleBox, 'p');
  titleBox.setAttribute('role', 'status'); titleBox.setAttribute('aria-live', 'polite');
  const barT = mk('cine-bar t', layer), barB = mk('cine-bar b', layer);
  for (const e of [haze, lidT, lidB, black, flashEl, tI, barT, barB]) e.setAttribute('aria-hidden', 'true');

  const flush = el => { void el.offsetWidth; }; // the browser sees the old value before the new one (one tiny element)
  const raw = (el, styles) => { el.style.transition = 'none'; Object.assign(el.style, styles); flush(el); };
  const LID = { open: ['translateY(-101%)', 'translateY(101%)'], closed: ['translateY(0)', 'translateY(0)'], slit: ['translateY(-42%)', 'translateY(42%)'], half: ['translateY(-61%)', 'translateY(61%)'] };

  // Jobs run one after another. gen counts reset()s: a job queued before a reset never starts, and one playing during
  // it stops touching the screen (its helpers check their own generation) while its waits end at once.
  let gen = 0, pending = 0, queue = Promise.resolve();
  const wakers = new Set();
  const wakeAll = () => { for (const w of [...wakers]) w(); };
  function helpers(g) {
    const live = () => g === gen;
    const wait = ms => new Promise(r => {
      if (!live()) { r(false); return; }
      const w = () => { clearTimeout(t); wakers.delete(w); r(false); };
      const t = setTimeout(() => { wakers.delete(w); r(live()); }, Math.max(0, ms)); wakers.add(w);
    });
    const set = (el, styles) => { if (live()) raw(el, styles); };
    function tween(el, styles, ms, ease = 'cubic-bezier(.2,.8,.2,1)') {
      if (!live()) return Promise.resolve(false);
      const props = Object.keys(styles).map(k => k.replace(/[A-Z]/g, c => '-' + c.toLowerCase()));
      el.style.transition = ms > 0 ? props.map(p => `${p} ${Math.round(ms)}ms ${ease}`).join(',') : 'none';
      flush(el); Object.assign(el.style, styles);
      return ms > 0 ? wait(ms + 20) : Promise.resolve(true);
    }
    const lids = (k, ms, ease) => Promise.all([tween(lidT, { transform: LID[k][0] }, ms, ease), tween(lidB, { transform: LID[k][1] }, ms, ease)]);
    const setLids = k => { set(lidT, { transform: LID[k][0] }); set(lidB, { transform: LID[k][1] }); };
    return { live, wait, set, tween, lids, setLids, rm: reducedMotion() };
  }
  function enqueue(fn) {
    pending++; const g = gen;
    const p = queue.then(() => (g === gen ? fn(helpers(g)) : undefined))
      .catch(e => console.warn('[cinema]', e)).finally(() => { pending--; });
    queue = p; return p.then(() => undefined);
  }

  // ---- the moments
  function fade(to = 1, ms = 700) {
    const o = typeof to === 'boolean' ? (to ? 1 : 0) : Math.max(0, Math.min(1, +to || 0));
    return enqueue(c => c.tween(black, { opacity: String(o) }, c.rm ? Math.min(ms, 250) : ms, 'ease-out'));
  }

  function titleCard({ title = '', sub = '', hold = 2.6, out = true, skip = false } = {}) {
    return enqueue(async c => {
      tH.textContent = title; tP.textContent = sub || ''; titleBox.classList.remove('in', 'skip');
      c.set(titleBox, { opacity: '1' });
      if ((+getComputedStyle(black).opacity || 0) < 0.99) await c.tween(black, { opacity: '1' }, c.rm ? 200 : 600, 'ease-out');
      if (!c.live()) return;
      flush(titleBox); titleBox.classList.add('in');
      if (skip) { titleBox.classList.add('skip'); titleBox.onclick = () => wakeAll(); } // a click ends the hold
      await c.wait((c.rm ? 300 : 900) + Math.max(0.5, +hold || 0) * 1000);
      titleBox.classList.remove('skip'); titleBox.onclick = null;
      await c.tween(titleBox, { opacity: '0' }, c.rm ? 200 : 550, 'ease-in');
      if (c.live()) titleBox.classList.remove('in');
      if (out) await c.tween(black, { opacity: '0' }, c.rm ? 250 : 900, 'ease-out');
    });
  }

  function blink({ open = true, ms = 2200 } = {}) {
    return enqueue(async c => {
      const total = Math.max(400, +ms || 2200);
      if (open) {
        const u = total / 2240; // the steps below add up to 2240 at u = 1
        if (c.rm) { c.setLids('open'); await c.tween(black, { opacity: '0' }, Math.min(total, 400), 'ease-out'); return; }
        // from black (or closed lids): heavy lids, a flutter, then open; the world comes out of the blur
        c.setLids('closed'); c.set(black, { opacity: '0' }); c.set(haze, { opacity: '1' });
        await c.lids('slit', 380 * u, 'ease-out');
        await c.lids('closed', 220 * u, 'ease-in');
        await c.wait(120 * u);
        await c.lids('half', 420 * u, 'ease-out');
        await Promise.all([c.lids('open', 640 * u, 'cubic-bezier(.3,.7,.2,1)'), c.tween(haze, { opacity: '0' }, 1100 * u, 'ease-out')]);
      } else {
        if (c.rm) { await c.tween(black, { opacity: '1' }, Math.min(total, 400), 'ease-out'); return; }
        c.set(haze, { opacity: '0' });
        await Promise.all([c.lids('closed', total, 'cubic-bezier(.5,0,.75,0)'), c.tween(haze, { opacity: '1' }, total, 'ease-in')]);
      }
    });
  }

  function sleep({ ms = 2400 } = {}) {
    return enqueue(async c => {
      if (c.rm) { await c.tween(black, { opacity: '1' }, Math.min(ms, 500), 'ease-out'); return; }
      const u = Math.max(400, +ms || 2400) / 2500; // the steps below add up to 2500 at u = 1
      c.set(haze, { opacity: '0' });
      await Promise.all([c.lids('half', 700 * u, 'ease-in-out'), c.tween(haze, { opacity: '1' }, 900 * u, 'ease-in')]);
      await c.lids('slit', 450 * u, 'ease-out');                  // a drowsy reopen
      await c.lids('closed', 650 * u, 'cubic-bezier(.5,0,.75,0)');
      await c.tween(black, { opacity: '1' }, 500 * u, 'ease-in');
      c.setLids('open'); c.set(haze, { opacity: '0' });           // black holds the screen now; the lids are ready again
    });
  }

  function flash({ color = '#fffdf6', ms = 3000, hold = 0 } = {}) {
    return enqueue(async c => {
      c.set(flashEl, { background: color, opacity: '1' });
      if (hold) await c.wait(hold);
      await c.tween(flashEl, { opacity: '0' }, c.rm ? Math.min(ms, 600) : ms, 'ease-in');
    });
  }

  let lb = false;
  function letterbox(on = true) {
    on = !!on; if (on === lb) return; lb = on;
    layer.classList.toggle('lb', on); doc.body?.classList.toggle('cine-lb', on);
  }

  function reset() {
    gen++; wakeAll(); queue = Promise.resolve();
    for (const e of [black, flashEl, titleBox, haze]) raw(e, { opacity: '0' });
    titleBox.classList.remove('in', 'skip'); titleBox.onclick = null;
    raw(lidT, { transform: LID.open[0] }); raw(lidB, { transform: LID.open[1] }); letterbox(false);
  }

  return {
    titleCard, blink, sleep, fade, flash, letterbox, reset,
    get busy() { return pending > 0; },
    get letterboxed() { return lb; },
    el: layer,
  };
}
