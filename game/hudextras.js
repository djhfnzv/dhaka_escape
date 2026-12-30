// HUD extras: the new-task popup, the controls card (first game), the floating objective marker in the world, the
// teammates' distances (co-op) and the x / z readout.
//
//   const hx = createHudExtras({ THREE, scene, pick, digits, fmtD })
//   hx.update(dt, { player: { x, z, yaw }, objective: { text, x, z } | null, mates: [{ name, color, x, z, down }],
//                   coords: bool, live: bool (the game is on screen: no menu, no cut-scene), groundY: (x, z) => y })
//   await hx.controlsOnce()   the controls card the first time a game starts (remembered: nishiHelpSeen); resolves when closed
//   hx.showControls()         the card again (console 'controls', F1)
//   hx.refreshLang()
const CSS = `
#taskPop{position:fixed;left:50%;top:31%;translate:-50% 0;z-index:30;max-width:min(560px,86vw);padding:14px 24px 16px;border-radius:18px;
  background:rgba(10,12,24,.82);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);box-shadow:0 18px 50px rgba(0,0,0,.45),inset 0 0 0 1px rgba(246,185,59,.35);
  color:#fff;text-align:center;pointer-events:none;display:none;font-family:"Hind Siliguri",sans-serif}
#taskPop small{display:block;font:700 12px/1.2 "Baloo Da 2",sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#f6b93b;margin-bottom:6px}
#taskPop p{margin:0;font-size:20px;line-height:1.45;font-weight:500}
#taskPop.in{display:block;animation:tpIn .35s cubic-bezier(.2,.8,.2,1) both}
#taskPop.out{display:block;animation:tpOut .7s cubic-bezier(.6,0,.4,1) both}
@keyframes tpIn{from{opacity:0;transform:translateY(-10px) scale(.94)}to{opacity:1;transform:none}}
@keyframes tpOut{to{opacity:0;transform:translate(var(--tx,-30vw),var(--ty,-14vh)) scale(.45)}}
#mates{position:fixed;top:calc(var(--edge,14px) + 212px);right:var(--edgeR,14px);z-index:5;display:flex;flex-direction:column;align-items:flex-end;gap:4px;pointer-events:none}
#mates:empty{display:none}
#mates div{background:var(--surf-2,rgba(10,12,24,.6));border-radius:999px;padding:2px 10px 3px 8px;font:500 13px/1.5 "Hind Siliguri",sans-serif;color:#fff;white-space:nowrap}
#mates i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;vertical-align:middle}
#mates b{font-weight:600;font-variant-numeric:tabular-nums;margin-left:6px}
#mates u{display:inline-block;text-decoration:none;margin-left:6px;color:#f6b93b;transition:rotate .2s linear}
#mates .down{opacity:.6}
#coords{position:fixed;top:calc(var(--edge,14px) + 54px);right:calc(var(--edgeR,14px) + 214px);z-index:5;font:500 12px/1.3 ui-monospace,Consolas,monospace;
  color:rgba(255,255,255,.85);text-shadow:0 1px 2px #000;pointer-events:none;white-space:nowrap}
body.cine-lb :is(#mates,#coords){opacity:0}
#helpCard{position:fixed;inset:0;z-index:60;display:none;place-items:center;background:rgba(4,6,12,.55);font-family:"Hind Siliguri",sans-serif}
#helpCard .hc{width:min(620px,92vw);max-height:88vh;overflow:auto;padding:20px 26px 22px;border-radius:20px;background:rgba(14,16,30,.94);color:#fff;
  box-shadow:0 24px 60px rgba(0,0,0,.5),inset 0 0 0 1px rgba(246,185,59,.3);animation:tpIn .3s cubic-bezier(.2,.8,.2,1) both}
#helpCard h2{margin:0 0 4px;font:700 22px/1.3 "Baloo Da 2",sans-serif;color:#f6b93b}
#helpCard p.sub{margin:0 0 14px;color:rgba(255,255,255,.75);font-size:14px}
#helpCard ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:6px 18px}
#helpCard li{font-size:14px;line-height:1.45;display:flex;gap:8px;align-items:baseline}
#helpCard kbd{flex:none;min-width:22px;padding:1px 7px;border-radius:6px;background:#f6b93b;color:#17140c;font:700 12px/1.5 "Baloo Da 2",sans-serif;text-align:center}
#helpCard button{margin-top:16px;width:100%;padding:10px;border:0;border-radius:12px;background:#f6b93b;color:#17140c;font:700 16px "Baloo Da 2",sans-serif;cursor:pointer}
@media (max-width:640px){#helpCard ul{grid-template-columns:1fr}}
`;
const KEYS = [
  ['W A S D', 'Walk · arrow keys to look', 'হাঁটুন · অ্যারো কি দিয়ে দেখুন'], ['Shift / Space', 'Run / jump', 'দৌড় / লাফ'],
  ['Click', 'Swing the bat · hold: overhead smash', 'ব্যাট চালান · চেপে ধরে: জোরে মারুন'], ['B', 'Take out or put away the bat', 'ব্যাট বের করুন বা রাখুন'], ['S S / X', 'Step back / crouch', 'পেছনে সরুন / নিচু হয়ে হাঁটুন'], ['E', 'Talk, search, use, have tea', 'কথা, খোঁজা, ব্যবহার, চা'],
  ['F', 'Get in or out of a vehicle', 'গাড়িতে ওঠা-নামা'], ['1 2 3', 'Eat, drink, medkit', 'খাওয়া, পানি, মেডকিট'],
  ['M', 'City map (★ = your task)', 'শহরের ম্যাপ (★ = আপনার কাজ)'], ['T / H', 'Torch or headlights / horn', 'টর্চ বা হেডলাইট / হর্ন'],
  ['C / V', 'Fire barrel / upgrade the bat', 'আগুনের ড্রাম / ব্যাট আপগ্রেড'], ['Tab', 'First / third person', 'ফার্স্ট / থার্ড পারসন'],
  ['Enter / hold B', 'Co-op chat / talk', 'কো-অপ চ্যাট / কথা (B চেপে)'], ['Esc', 'Pause', 'বিরতি'],
];
const TOUCH = [
  ['◐', 'Left thumb: walk (in a vehicle: drive)', 'বাঁ আঙুল: হাঁটুন (গাড়িতে: চালান)'], ['↔', 'Right thumb: look around', 'ডান আঙুল: চারদিকে দেখুন'],
  ['E', 'Talk, search, use', 'কথা, খোঁজা, ব্যবহার'], ['F', 'Get in or out of a vehicle', 'গাড়িতে ওঠা-নামা'],
  ['🗺', 'Tap the minimap: the city map', 'মিনিম্যাপে ছুঁয়ে: শহরের ম্যাপ'], ['☰', 'Menu: light, camera, pause and more', 'মেনু: আলো, ক্যামেরা, বিরতি আর বাকি সব'],
];

export function createHudExtras({ THREE, scene, pick, digits, fmtD }) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  const mk = (tag, id) => { const e = document.createElement(tag); if (id) e.id = id; document.body.append(e); return e; };
  const pop = mk('div', 'taskPop'), mates = mk('div', 'mates'), coords = mk('div', 'coords'), help = mk('div', 'helpCard');
  pop.innerHTML = '<small></small><p></p>';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------------------------------------------------------------- the new-task popup
  let lastText = null, popT = 0, popState = '';
  function showTask(text) {
    pop.children[0].textContent = pick('New task', 'নতুন কাজ'); pop.children[1].textContent = text;
    const o = document.getElementById('obj'); // fly toward the objective line when it goes
    if (o) { const r = o.getBoundingClientRect(), q = pop.getBoundingClientRect(); pop.style.setProperty('--tx', (r.left + 60 - (q.left + q.width / 2)) + 'px'); pop.style.setProperty('--ty', (r.top - q.top) + 'px'); }
    pop.className = ''; void pop.offsetWidth; pop.className = 'in'; popState = 'in'; popT = 3.6;
  }

  // ---------------------------------------------------------------- the floating marker over the objective
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const g2 = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true, sizeAttenuation: false }));
  sprite.scale.set(0.11, 0.055, 1); sprite.center.set(0.5, 0); sprite.renderOrder = 999; sprite.visible = false; sprite.name = 'objective-marker';
  scene.add(sprite);
  let lastLabel = '', bob = 0;
  function drawMarker(label) {
    g2.clearRect(0, 0, 256, 128);
    const cx = 128; // a gold pin with a star, the distance below it
    g2.fillStyle = 'rgba(10,12,24,.78)'; g2.beginPath(); g2.roundRect(cx - 62, 78, 124, 40, 20); g2.fill();
    g2.fillStyle = '#fff'; g2.font = '700 26px "Baloo Da 2", sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText(label, cx, 99);
    g2.fillStyle = '#f6b93b'; g2.strokeStyle = '#141634'; g2.lineWidth = 4;
    g2.beginPath(); g2.arc(cx, 34, 28, 0, Math.PI * 2); g2.fill(); g2.stroke();
    g2.fillStyle = '#141634'; g2.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 7 : 17; g2.lineTo(cx + Math.cos(a) * r, 34 + Math.sin(a) * r); }
    g2.closePath(); g2.fill();
    g2.fillStyle = '#f6b93b'; g2.beginPath(); g2.moveTo(cx - 9, 60); g2.lineTo(cx + 9, 60); g2.lineTo(cx, 74); g2.closePath(); g2.fill();
    tex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- the controls card
  let helpDone = null;
  function renderHelp() {
    const touch = document.body.classList.contains('touch'), rows = touch ? TOUCH : KEYS;
    help.innerHTML = `<div class="hc" role="dialog" aria-modal="true"><h2>${esc(pick('How to play', 'কীভাবে খেলবেন'))}</h2>` +
      `<p class="sub">${esc(pick('Follow the gold ★: it is your task, on the map and above the street. Survive the night.', 'সোনালি ★ অনুসরণ করুন: এটাই আপনার কাজ, ম্যাপে আর রাস্তার ওপরে। রাতটা টিকে থাকুন।'))}</p>` +
      `<ul>${rows.map(([k, en, bn]) => `<li><kbd>${esc(k)}</kbd><span>${esc(pick(en, bn))}</span></li>`).join('')}</ul>` +
      `<button type="button">${esc(pick('Got it', 'বুঝেছি'))}</button></div>`;
    help.querySelector('button').onclick = closeHelp;
  }
  function onHelpKey(e) { if (['Enter', 'Escape', 'Space', 'F1'].includes(e.code)) { e.preventDefault(); e.stopPropagation(); closeHelp(); } }
  function showControls() {
    if (help.style.display === 'grid') return helpDone ? helpDone.p : Promise.resolve();
    renderHelp(); help.style.display = 'grid'; document.exitPointerLock?.();
    let res; const p = new Promise(r => { res = r; }); helpDone = { p, res };
    setTimeout(() => addEventListener('keydown', onHelpKey, true), 250);
    return p;
  }
  function closeHelp() {
    help.style.display = 'none'; removeEventListener('keydown', onHelpKey, true);
    try { localStorage.setItem('nishiHelpSeen', '1'); } catch { /* storage off */ }
    const d = helpDone; helpDone = null; d?.res();
  }
  function controlsOnce() {
    let seen = false; try { seen = localStorage.getItem('nishiHelpSeen') === '1'; } catch { /* storage off */ }
    return seen ? Promise.resolve() : showControls();
  }

  // ---------------------------------------------------------------- per frame
  let slow = 0, mateSig = '';
  function update(dt, s) {
    const P = s.player, o = s.objective, live = s.live;
    // popup
    const text = o && o.text ? o.text : '';
    if (live && text !== lastText) { if (text) showTask(text); lastText = text; }
    if (popState) { popT -= dt; if (popT <= 0) { if (popState === 'in') { pop.className = 'out'; popState = 'out'; popT = 0.7; } else { pop.className = ''; popState = ''; } } }
    if (!live && popState) { pop.className = ''; popState = ''; }
    // marker
    const has = live && o && Number.isFinite(o.x) && Number.isFinite(o.z);
    const d = has ? Math.hypot(o.x - P.x, o.z - P.z) : 0;
    sprite.visible = has && d > 8;
    if (sprite.visible) {
      bob += dt; const gy = s.groundY ? s.groundY(o.x, o.z) : 0;
      sprite.position.set(o.x, gy + 4 + Math.min(10, d / 40) + Math.sin(bob * 2) * 0.25, o.z);
      const label = fmtD(d); if (label !== lastLabel) { lastLabel = label; drawMarker(label); }
    }
    slow -= dt; if (slow > 0) return; slow = 0.25;
    // teammates
    const ms = s.mates || [];
    const sig = ms.map(m => m.name + Math.round(Math.hypot(m.x - P.x, m.z - P.z) / 5) + Math.round(Math.atan2(m.x - P.x, m.z - P.z) * 8) + m.down + m.color).join('|') + Math.round(P.yaw * 8);
    if (sig !== mateSig) {
      mateSig = sig;
      mates.innerHTML = ms.map(m => {
        const dx = m.x - P.x, dz = m.z - P.z, rot = (Math.atan2(-dx, -dz) - P.yaw) * -180 / Math.PI; // 0 = straight ahead (player.yaw: -z is ahead at yaw 0)
        return `<div class="${m.down ? 'down' : ''}"><i style="background:${esc(m.color || '#19a7a0')}"></i>${esc(m.name)}<b>${esc(fmtD(Math.hypot(dx, dz)))}</b><u style="rotate:${rot.toFixed(0)}deg">▲</u></div>`;
      }).join('');
    }
    coords.style.display = s.coords && live ? 'block' : 'none';
    if (s.coords && live) coords.textContent = `x ${P.x.toFixed(1)}  z ${P.z.toFixed(1)}`;
  }
  function refreshLang() { lastText = null; lastLabel = ''; if (help.style.display === 'grid') renderHelp(); }
  return { update, controlsOnce, showControls, refreshLang, marker: sprite };
}
