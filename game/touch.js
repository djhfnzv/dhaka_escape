// touch.js: on-screen controls for phones and tablets.
//
// Desktop and mobile are two separate layouts: the start screen's 📱/🖥 button picks one and remembers it. The first
// time, a finger as the main pointer ((pointer: coarse)) or a first touch picks mobile; ?touch=1 forces it (to try it
// with a mouse). Like gamepad.js, buttons become the keyboard events the game already handles, so every guard in
// main.js applies unchanged; the joystick gives analogue values.
//
//   Left half of the screen   joystick (appears under the thumb): walk; in a vehicle up = throttle, down = brake or
//                             reverse, sideways = steer
//   Right half                drag to look around
//   Buttons                   on foot: attack, jump (hold), run (toggle), E use, F vehicle; in a vehicle: handbrake
//                             (hold), horn or bell, E, F; co-op: talk (hold B). The minimap opens the city map.
//   ☰ menu                    map, camera, light, fire barrel or fuel can, goto console, chat and give (co-op), full
//                             screen, pause
//
// API: const touch = createTouch({ onLook(dx, dy), onSwing(), onPause() });
//      touch.update(ctx) once per frame, ctx = { screen: 'game'|'map'|other, inVehicle, riding, coop }
//      touch.state  { active, mx, mz, steer, thr, brk, sprint }

const CSS = `
#touch{position:fixed;inset:0;z-index:4;display:none;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
#touch .tb{position:absolute;width:58px;height:58px;border-radius:50%;background:#141634a8;border:2px solid #f6b93bcc;color:#fff;
  display:flex;flex-direction:column;align-items:center;justify-content:center;font:600 20px/1 system-ui,sans-serif;box-shadow:0 2px 8px #0006}
#touch .tb small{font:600 10px/1.1 "Hind Siliguri",system-ui,sans-serif;opacity:.9;margin-top:2px}
#touch .tb.big{width:84px;height:84px;font-size:30px;border-color:#e8317a;background:#e8317a66}
#touch .tb.sm{width:44px;height:44px;font-size:17px}
#touch .tb.on{background:#f6b93b;color:#141634}
#touch .tb.dn{transform:scale(.92);filter:brightness(1.4)}
#touch .tb{display:none}
#touch.m-foot .w-foot,#touch.m-veh .w-veh,#touch.m-ride .w-ride,#touch.m-map .w-map{display:flex}
#touch:not(.coop) .w-coop{display:none!important}
#tmenu{position:absolute;right:62px;top:136px;z-index:3;display:none;grid-template-columns:repeat(3,60px);gap:8px;padding:10px;background:#141634ee;border:2px solid #f6b93b;border-radius:16px;box-shadow:0 6px 20px #0008}
#tmenu.open{display:grid}
#tmenu .tb{position:relative;width:60px;height:54px;border-radius:12px;font-size:20px}
#touch .tb[data-id=menu].on{background:#f6b93b;color:#141634}
#tjoy{position:absolute;width:128px;height:128px;margin:-64px;border-radius:50%;border:2px solid #ffffff66;background:#14163455;display:none;pointer-events:none}
#tjoy i{position:absolute;left:50%;top:50%;width:56px;height:56px;margin:-28px;border-radius:50%;background:#f6b93bcc;box-shadow:0 2px 8px #0008}
#tjoyHint{position:absolute;left:70px;bottom:90px;width:96px;height:96px;border-radius:50%;border:2px dashed #ffffff40;pointer-events:none}
#touch.m-veh #tjoyHint::after,#touch.m-foot #tjoyHint::after{content:'';position:absolute;left:50%;top:50%;width:36px;height:36px;margin:-18px;border-radius:50%;background:#ffffff30}
#tmode{position:absolute;top:18px;right:150px;font-size:15px;padding:4px 12px;min-height:40px}
@media(max-width:700px){#tmode{top:64px;right:22px}}
#trotate{position:fixed;inset:0;z-index:60;background:#141634f2;color:#fff;display:none;place-items:center;text-align:center;font:600 20px/1.5 "Hind Siliguri",system-ui,sans-serif;padding:24px}
@media (orientation:portrait){body.touch #trotate{display:grid}}
body.touch #mini{width:118px;height:118px}
body.touch #clock{right:142px;top:10px;font-size:16px}
body.touch #loc{font-size:15px;max-width:calc(100vw - 300px)}
body.touch #obj{top:50px;font-size:12px;max-width:42vw;padding:3px 8px}
body.touch #bars{top:86px;bottom:auto;width:130px;gap:1px;font-size:10px;line-height:1.1}
body.touch #inv{left:38%;bottom:6px;transform:translateX(-50%);max-width:none;flex-wrap:nowrap;gap:4px;z-index:6;pointer-events:auto}
body.touch #inv .slot{font-size:11px;padding:5px 6px;cursor:pointer;white-space:nowrap}
body.touch #log{top:86px;bottom:auto;left:52%;right:auto;transform:translateX(-50%);width:min(400px,42vw);align-items:center;font-size:12px;max-height:26vh;overflow:hidden}
body.touch #veh{bottom:50px;left:38%;font-size:12px;padding:4px 10px}
body.touch #veh small{display:none}
body.touch #prompt{bottom:auto;top:26%;font-size:14px}
body.touch #cross,body.touch #headBtn{display:none}
body.tmap #inv,body.touch:not(.tgame) #inv{display:none}
`;
// [id, icon, label en, label bn, modes, position (CSS, or 'menu' for the ☰ menu), kind ('tap' | 'hold' | 'toggle'), key
// or action, size]. On screen only what the thumbs need all the time; everything else waits in the ☰ menu.
const BTN = [
  ['atk', '🏏', 'Hit', 'আঘাত', 'w-foot', 'right:20px;bottom:20px', 'tap', 'swing', 'big'],
  ['jump', '⤒', 'Jump', 'লাফ', 'w-foot', 'right:112px;bottom:12px', 'hold', 'Space'],
  ['run', '🏃', 'Run', 'দৌড়', 'w-foot', 'right:30px;bottom:112px', 'toggle', 'run'],
  ['use', 'E', 'Use', 'ব্যবহার', 'w-foot w-veh', 'right:112px;bottom:80px', 'tap', 'KeyE'],
  ['veh', 'F', 'Vehicle', 'গাড়ি', 'w-foot w-veh w-ride', 'right:178px;bottom:40px', 'tap', 'KeyF'],
  ['hb', '⛔', 'Brake', 'হ্যান্ডব্রেক', 'w-veh', 'right:20px;bottom:20px', 'hold', 'Space', 'big'],
  ['horn', '📯', 'Horn', 'হর্ন', 'w-veh', 'right:30px;bottom:112px', 'hold', 'KeyH'],
  ['menu', '☰', 'Menu', 'মেনু', 'w-foot w-veh w-ride', 'right:10px;top:136px', 'tap', 'menu', 'sm'],
  ['talk', '🎙', 'Talk', 'কথা', 'w-foot w-veh w-ride w-coop', 'right:58px;top:136px', 'hold', 'Talk', 'sm'],
  ['bat', '🏏', 'Bat', 'ব্যাট', 'w-foot', 'menu', 'tap', 'KeyB'],
  ['map', '🗺', 'Map', 'ম্যাপ', 'w-foot w-veh w-ride', 'menu', 'tap', 'KeyM'],
  ['cam', '🎥', 'View', 'ক্যামেরা', 'w-foot w-veh w-ride', 'menu', 'tap', 'Tab'],
  ['lights', '💡', 'Light', 'আলো', 'w-foot w-veh', 'menu', 'tap', 'KeyT'],
  ['fire', '🔥', 'Fire', 'আগুন', 'w-foot', 'menu', 'tap', 'KeyC'],
  ['fuel', '⛽', 'Fuel', 'জ্বালানি', 'w-veh', 'menu', 'tap', 'KeyR'],
  ['con', '⌨', 'goto', 'goto', 'w-foot w-veh w-ride', 'menu', 'tap', 'Backquote'],
  ['chat', '💬', 'Chat', 'চ্যাট', 'w-foot w-veh w-ride w-coop', 'menu', 'tap', 'Enter'],
  ['give', '🎁', 'Give', 'দিন', 'w-foot w-ride w-coop', 'menu', 'tap', 'KeyY'],
  ['mute', '🔇', 'Mute', 'শব্দ', 'w-foot w-veh w-ride', 'menu', 'tap', 'KeyU'],
  ['full', '⛶', 'Full', 'পূর্ণ', 'w-foot w-veh w-ride', 'menu', 'tap', 'full'],
  ['pause', '⏸', 'Pause', 'বিরতি', 'w-foot w-veh w-ride', 'menu', 'tap', 'pause'],
];

export function createTouch({ onLook = () => {}, onSwing = () => {}, onPause = () => {}, lang = () => 'bn' } = {}) {
  const state = { active: false, mx: 0, mz: 0, steer: 0, thr: 0, brk: 0, sprint: false };
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const root = document.createElement('div'); root.id = 'touch';
  const joy = document.createElement('div'); joy.id = 'tjoy'; joy.appendChild(document.createElement('i'));
  const hint = document.createElement('div'); hint.id = 'tjoyHint';
  const menu = document.createElement('div'); menu.id = 'tmenu';
  root.append(hint, joy, menu);
  const menuOpen = on => { menu.classList.toggle('open', on); btns.get('menu')?.b.classList.toggle('on', on); };
  const rot = document.createElement('div'); rot.id = 'trotate';
  document.body.append(root, rot);
  const btns = new Map(), held = new Set();
  const mbtn = document.createElement('button'); mbtn.id = 'tmode'; mbtn.type = 'button';
  const send = (code, down) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code === 'Backquote' ? '`' : code === 'Enter' ? 'Enter' : code === 'Space' ? ' ' : code.replace(/^Key|^Digit/, '').toLowerCase() }));
  const hold = (code, on) => { if (on && !held.has(code)) { held.add(code); send(code, true); } else if (!on && held.has(code)) { held.delete(code); send(code, false); } };
  const tap = code => { send(code, true); send(code, false); };

  function goFull() {
    const d = document.documentElement;
    if (!document.fullscreenElement && d.requestFullscreen) d.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen?.();
  }
  for (const [id, icon, en, bn, modes, pos, kind, act, size] of BTN) {
    const b = document.createElement('div'); b.className = `tb ${modes} ${size || ''}`; if (pos !== 'menu') b.style.cssText = pos; b.dataset.id = id;
    b.innerHTML = `<span>${icon}</span><small></small>`; b.dataset.en = en; b.dataset.bn = bn;
    (pos === 'menu' ? menu : root).appendChild(b); btns.set(id, { b, kind, act });
  }
  function refreshLabels() { drawMode(); for (const { b } of btns.values()) b.querySelector('small').textContent = lang() === 'bn' ? b.dataset.bn : b.dataset.en; rot.textContent = lang() === 'bn' ? 'খেলতে ফোনটি আড়াআড়ি ঘোরান ↻' : 'Turn your phone sideways to play ↻'; }

  // pointers: each finger is a button press, the joystick (left half) or looking (right half)
  const fingers = new Map(); // pointerId -> { kind: 'btn'|'joy'|'look', id?, x, y, cx?, cy? }
  const R = 56;
  function setJoy(dx, dy) {
    const l = Math.hypot(dx, dy), k = l > R ? R / l : 1; dx *= k; dy *= k;
    joy.firstChild.style.transform = `translate(${dx}px,${dy}px)`;
    let x = dx / R, y = dy / R; const m = Math.hypot(x, y); if (m < 0.12) x = y = 0; // dead zone
    state.mx = x; state.mz = y; state.steer = x; state.thr = Math.max(0, -y * 1.15); state.brk = Math.max(0, y * 1.15);
    if (state.thr > 1) state.thr = 1; if (state.brk > 1) state.brk = 1;
    if (!x && !y) { state.sprint = false; btns.get('run').b.classList.remove('on'); } // stopping ends the run, like the gamepad
  }
  root.addEventListener('pointerdown', e => {
    e.preventDefault(); try { root.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer tracks */ }
    const el = e.target.closest('.tb'), wasOpen = menu.classList.contains('open');
    if (wasOpen && (!el || !menu.contains(el))) { menuOpen(false); if (!el || el.dataset.id === 'menu') return; } // a tap outside closes the menu
    if (!el) { // the minimap opens the city map
      const mr = document.getElementById('mini')?.getBoundingClientRect();
      if (mr && e.clientX >= mr.left && e.clientX <= mr.right && e.clientY >= mr.top && e.clientY <= mr.bottom) { tap('KeyM'); return; }
    }
    if (el) {
      if (el.dataset.id === 'menu') { menuOpen(true); return; }
      if (menu.contains(el)) setTimeout(() => menuOpen(false), 120);
      const B = btns.get(el.dataset.id); el.classList.add('dn'); fingers.set(e.pointerId, { kind: 'btn', id: el.dataset.id });
      if (B.kind === 'hold') hold(B.act, true);
      else if (B.kind === 'toggle') { state.sprint = !state.sprint; el.classList.toggle('on', state.sprint); }
      else if (B.act === 'swing') { state.swingHeld = true; onSwing(); } /* (held: the overhead blow) */ else if (B.act === 'pause') onPause(); else if (B.act === 'full') goFull(); else tap(B.act);
      return;
    }
    if (e.clientX < innerWidth * 0.42 && ![...fingers.values()].some(f => f.kind === 'joy')) {
      const cx = Math.max(70, Math.min(e.clientX, innerWidth * 0.42 - 40)), cy = Math.max(80, Math.min(e.clientY, innerHeight - 70));
      fingers.set(e.pointerId, { kind: 'joy', cx, cy }); joy.style.left = cx + 'px'; joy.style.top = cy + 'px'; joy.style.display = 'block'; hint.style.display = 'none';
      setJoy(e.clientX - cx, e.clientY - cy);
    } else fingers.set(e.pointerId, { kind: 'look', x: e.clientX, y: e.clientY });
  });
  root.addEventListener('pointermove', e => {
    const f = fingers.get(e.pointerId); if (!f) return; e.preventDefault();
    if (f.kind === 'joy') setJoy(e.clientX - f.cx, e.clientY - f.cy);
    else if (f.kind === 'look') { onLook(e.clientX - f.x, e.clientY - f.y); f.x = e.clientX; f.y = e.clientY; }
  });
  const up = e => {
    const f = fingers.get(e.pointerId); if (!f) return; fingers.delete(e.pointerId);
    if (f.kind === 'joy') { joy.style.display = 'none'; hint.style.display = ''; setJoy(0, 0); } // letting go stops (and ends a run)
    else if (f.kind === 'btn') { const B = btns.get(f.id); B.b.classList.remove('dn'); if (B.kind === 'hold') hold(B.act, false); if (B.act === 'swing') state.swingHeld = false; }
  };
  root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up); root.addEventListener('lostpointercapture', up);
  root.addEventListener('contextmenu', e => e.preventDefault());

  function releaseAll() { state.swingHeld = false;
    for (const c of [...held]) hold(c, false);
    for (const [id, f] of fingers) if (f.kind === 'btn') btns.get(f.id).b.classList.remove('dn');
    fingers.clear(); joy.style.display = 'none'; hint.style.display = ''; menuOpen(false);
    Object.assign(state, { mx: 0, mz: 0, steer: 0, thr: 0, brk: 0, sprint: false }); btns.get('run').b.classList.remove('on');
  }
  function enable() {
    if (state.active) return; state.active = true; document.body.classList.add('touch'); refreshLabels();
  }
  // mobile: full screen and landscape when a game starts (needs the tap itself)
  document.addEventListener('click', e => { if (state.active && e.target.closest?.('#go,#cont,#cStart,#again') && !document.fullscreenElement) goFull(); }, true);
  function disable() {
    if (!state.active) return; releaseAll(); state.active = false; document.body.classList.remove('touch');
    root.style.display = 'none'; mode = '';
  }
  // Desktop (keyboard and mouse) or Mobile (touch) controls: the start screen's button switches and remembers it;
  // the first time, a phone or tablet gets Mobile and a computer Desktop. ?touch=1 forces Mobile (for testing).
  const KEY = 'nishiControls', saved = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
  const forced = /[?&]touch=1\b/.test(location.search);
  if (forced || saved === 'touch' || (!saved && matchMedia('(pointer: coarse)').matches)) enable();
  if (!saved && !forced) addEventListener('touchstart', () => { enable(); drawMode(); }, { passive: true, once: true });
  function drawMode() { mbtn.textContent = state.active ? (lang() === 'bn' ? '📱 মোবাইল' : '📱 Mobile') : (lang() === 'bn' ? '🖥 ডেস্কটপ' : '🖥 Desktop'); mbtn.title = lang() === 'bn' ? 'নিয়ন্ত্রণ: ডেস্কটপ বা মোবাইল (বদলাতে চাপুন)' : 'Controls: desktop or mobile (click to switch)'; }
  mbtn.onclick = () => { if (state.active) disable(); else enable(); try { localStorage.setItem(KEY, state.active ? 'touch' : 'desk'); } catch { /* private mode */ } drawMode(); };
  document.querySelector('#start .langBtn')?.after(mbtn); drawMode();

  let mode = '', coopOn = null;
  function update(ctx) {
    if (!state.active) return;
    const m = ctx.screen === 'game' ? (ctx.riding ? 'ride' : ctx.inVehicle ? 'veh' : 'foot') : ctx.screen === 'map' ? 'map' : '';
    if (m !== mode) {
      if (mode && (m === '' || m === 'map' || (mode === 'veh') !== (m === 'veh'))) releaseAll();
      mode = m; root.className = m ? 'm-' + m : ''; document.body.classList.toggle('tmap', m === 'map'); document.body.classList.toggle('tgame', m !== '' && m !== 'map'); root.style.display = m ? 'block' : 'none'; if (coopOn) root.classList.add('coop');
      if (m === 'map') root.style.pointerEvents = 'none'; else root.style.pointerEvents = '';
    }
    if (ctx.coop !== coopOn) { coopOn = ctx.coop; root.classList.toggle('coop', !!coopOn); }
  }
  if (mode === '') root.style.display = 'none';
  return { state, update, refreshLabels, releaseAll, enable, disable };
}
