// netui.js: the co-op screens for Nishi, built in the DOM and styled like the game's panels (index.html, UI v2: its
// variables --gold --fg --surf-*, its keyframes fadeIn popIn riseIn; Baloo Da 2 titles, Hind Siliguri text). Every
// player-supplied string (names, chat) goes in with textContent only.
//   lobby on the start screen (Single player / Host co-op / Join with a code, name, status), a status strip in the
//   character creator, and a room box in the pause panel (code, Copy, players with mute buttons, voice, open mic, leave)
//   chat: Enter opens the box, Enter sends, Esc cancels; 1-5 in an empty box send a quick phrase; the log fades in 20 s
//   overlays: the HUD room chip, "you are down", "the host left"
import { pick, digits } from './i18n.js';

const CSS = `
.mp[hidden],.mp [hidden]{display:none!important}
.mp{margin:18px 0 4px;padding:14px 16px;border-radius:16px;background:rgba(255,255,255,.04);animation:fadeIn .25s ease-out}
.mp h3{margin:0 0 10px;font:600 13px/1.3 "Hind Siliguri",sans-serif;color:var(--fg-3,#fff9);letter-spacing:.04em;text-transform:uppercase}
.mp-modes{display:inline-flex;flex-wrap:wrap;gap:2px;padding:3px;border-radius:12px;background:rgba(255,255,255,.06)}
.mp button{font:500 14px/1.2 "Hind Siliguri",sans-serif;min-height:38px;padding:4px 14px;color:var(--fg,#fff);background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:10px}
.mp button:hover{background:rgba(255,255,255,.12)}
.mp-modes button{background:transparent;border-color:transparent;border-radius:9px;min-height:34px}
.mp-modes button[aria-pressed=true]{background:var(--gold);color:#17140c;font-weight:600}
.mp-row{display:flex;flex-wrap:wrap;gap:8px;align-items:end;margin-top:12px}
.mp-row label{display:grid;gap:3px;font:500 12px "Hind Siliguri",sans-serif;color:var(--fg-3,#fff9)}
.mp input{font:500 16px "Hind Siliguri",sans-serif;padding:7px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.05);color:var(--fg,#fff);min-height:40px;transition:border-color .15s}
.mp input:focus-visible{outline:none;border-color:var(--gold)}
.mp input.mp-code{width:7.2em;text-transform:uppercase;letter-spacing:.18em;font:700 19px "Baloo Da 2",sans-serif}
.mp .mp-next{background:var(--gold);color:#17140c;border:0;font:600 16px "Baloo Da 2",sans-serif;min-height:40px;padding:4px 18px}
.mp .mp-next:hover{background:#ffc75a}
.mp-status{margin:8px 0 0!important;font-size:13px;min-height:1.4em;color:var(--gold-2,#ffd27a)!important}
.mp-status:empty{min-height:0}
.mp-status.err{color:#ff9d9d!important}.mp-status.ok{color:#8fe3c8!important}
.mp-room{margin-top:10px;display:grid;gap:8px}
.mp-code-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px;color:var(--fg-3,#fff9)}
.mp-code-row b{font:700 28px/1 "Baloo Da 2",sans-serif;letter-spacing:.16em;color:var(--gold);padding:6px 4px 4px}
.mp-players{list-style:none;margin:0;padding:0;display:grid;gap:2px}
.mp-players li{display:flex;align-items:center;gap:10px;border-radius:10px;padding:3px 8px;min-height:38px;animation:fadeIn .2s ease-out}
.mp-players li:nth-child(odd){background:rgba(255,255,255,.035)}
.mp-players .nm{flex:1;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mp-players .tag{font:500 11px/1.6 "Hind Siliguri",sans-serif;color:var(--fg-2,#fffc);background:rgba(255,255,255,.08);border-radius:999px;padding:0 8px}
.mp-players .tag.h{background:var(--gold-a,#f6b93b29);color:var(--gold)}
.mp-players .dot{width:8px;height:8px;border-radius:50%;background:rgba(255,255,255,.2);flex:none;transition:background-color .12s,box-shadow .12s}
.mp-players .dot.on{background:#6fe39a;box-shadow:0 0 0 3px rgba(111,227,154,.28)}
.mp-players button{min-height:30px;padding:0 10px;font-size:12px}
.mp-players button[aria-pressed=true]{background:rgba(239,91,110,.2);border-color:rgba(239,91,110,.55);color:#ffc0c8}
.mp-voice{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.mp-voice button[aria-pressed=true]{background:var(--gold-a,#f6b93b29);border-color:var(--gold-b,#f6b93b80);color:var(--gold-2,#ffd27a)}
.mp-voice small{color:var(--fg-3,#fff9);font-size:12px}
#mpChip{top:var(--edge,14px);left:50%;translate:-50% 0;background:var(--surf-2,#0a0c18ad);border-radius:999px;padding:3px 14px;font:500 13px/1.5 "Hind Siliguri",sans-serif;display:none;white-space:nowrap;text-shadow:none;animation:popIn .2s ease-out}
body.incarfp #mpChip{top:94px} /* in a cab in first person the vehicle strip and the road name sit at the top */
#mpChip i{display:inline-block;width:8px;height:8px;border-radius:50%;background:#ef5b6e;margin-left:8px;vertical-align:middle;visibility:hidden}
#mpChip i.on{visibility:visible;box-shadow:0 0 0 3px rgba(239,91,110,.35);animation:mpPulse 1.2s ease-in-out infinite}
@keyframes mpPulse{50%{box-shadow:0 0 0 5px rgba(239,91,110,.12)}}
#mpChat{left:var(--edgeL,16px);bottom:168px;width:min(380px,calc(100vw - 32px));display:flex;flex-direction:column;gap:6px;z-index:2}
#mpLog{display:flex;flex-direction:column;gap:4px;font-size:14px;max-height:40vh;overflow:hidden;justify-content:flex-end;align-items:flex-start}
#mpLog div{max-width:100%;background:var(--surf-2,#0a0c18ad);padding:4px 12px 5px;border-radius:10px;line-height:1.4;text-shadow:none;animation:mpIn .22s ease-out both,mpfade .8s ease-in 19.2s forwards;overflow-wrap:anywhere}
#mpLog div b{color:var(--gold);font-weight:600}
#mpLog div.sys{color:var(--fg-2,#fffc);font-style:italic;background:var(--surf,#0a0c1880)}
@keyframes mpIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes mpfade{to{opacity:0}}
#mpChat.open #mpLog div{animation:none;opacity:1}
#mpBox{display:none;pointer-events:auto;background:var(--surf-3,#0c0e1cd6);-webkit-backdrop-filter:var(--blur,blur(14px));backdrop-filter:var(--blur,blur(14px));border-radius:14px;padding:8px;box-shadow:0 12px 34px rgba(0,0,0,.35)}
#mpChat.open #mpBox{display:grid;gap:6px;animation:popIn .18s ease-out}
#mpIn{width:100%;font:16px "Hind Siliguri",sans-serif;padding:7px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.05);color:var(--fg,#fff)}
#mpIn:focus-visible{outline:none;border-color:var(--gold)}
#mpQuick{display:flex;flex-wrap:wrap;gap:4px}
#mpQuick button{font:500 13px "Hind Siliguri",sans-serif;min-height:30px;padding:0 10px 0 4px;color:var(--fg,#fff);background:rgba(255,255,255,.06);border:0;border-radius:999px;display:inline-flex;align-items:center}
#mpQuick button:hover{background:var(--gold-a,#f6b93b29)}
#mpQuick kbd{display:inline-grid;place-items:center;min-width:20px;height:20px;border-radius:999px;background:var(--gold-a,#f6b93b29);color:var(--gold);font:600 11px/1 "Baloo Da 2";margin-right:6px}
#mpBox small{color:var(--fg-3,#fff9);font-size:12px;padding:0 4px}
#mpDown{inset:0;display:none;place-content:center;justify-items:center;gap:6px;text-align:center;padding:0 6vw 8vh;z-index:3;
  background:radial-gradient(ellipse at center,rgba(20,0,6,.12) 30%,rgba(30,0,8,.62) 100%);animation:fadeIn .5s ease-out both}
#mpDown span{font:700 clamp(28px,4.4vw,46px)/1.1 "Baloo Da 2",sans-serif;color:#fff;animation:riseIn .4s ease-out both}
#mpDown small{display:block;max-width:40ch;font:400 16px/1.5 "Hind Siliguri",sans-serif;color:var(--fg-2,#fffc);animation:riseIn .4s ease-out .1s both}
body.touch #mpDown span{font-size:26px}body.touch #mpDown small{font-size:13px}
#mpGone .panel{text-align:left}
`;

export const QUICK = [
  ['Over here!', 'এদিকে এসো!'], ['Nishi!', 'নিশি!'], ['Grab a car', 'গাড়ি নাও'], ['Need help!', 'সাহায্য লাগবে!'], ['Light a fire', 'আগুন জ্বালাও'],
];

const el = (tag, props = {}, kids = []) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e[k] = v; else e.setAttribute(k, v); } for (const c of [].concat(kids)) if (c) e.append(c); return e; };
const btn = (txt, onclick, props = {}) => el('button', { type: 'button', text: txt, onclick, ...props });

// cb: { onMode(mode), onNext(), onCopy(), onVoice(), onOpenMic(), onMute(id), onLeave(), onRehost(), onSolo(), onChat(text), onChatOpen(open) }
export function createNetUI(cb = {}) {
  document.head.append(el('style', { text: CSS }));
  const $ = id => document.getElementById(id);
  let mode = 'single', status = { text: '', kind: '' }, room = null, chatOpen = false;
  const statusEls = [], roomEls = [];
  const savedName = (() => { try { return localStorage.getItem('nishiMpName') || ''; } catch { return ''; } })();
  const urlCode = (() => { try { return (new URLSearchParams(location.search).get('room') || '').toUpperCase().slice(0, 5); } catch { return ''; } })();

  // ---- start screen lobby
  const startPanel = $('start').querySelector('.panel');
  const title = el('h3');
  const mSingle = btn('', () => setMode('single')), mHost = btn('', () => setMode('host')), mJoin = btn('', () => setMode('join'));
  const nameIn = el('input', { maxlength: '18', autocomplete: 'off', value: savedName, class: 'mp-name' });
  const codeIn = el('input', { maxlength: '5', autocomplete: 'off', class: 'mp-code', value: urlCode, inputmode: 'text', spellcheck: 'false' });
  codeIn.oninput = () => { const c = codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c !== codeIn.value) codeIn.value = c; };
  nameIn.oninput = () => { try { localStorage.setItem('nishiMpName', nameIn.value); } catch { /* */ } };
  const nameL = el('label', {}, [el('span'), nameIn]), codeL = el('label', {}, [el('span'), codeIn]);
  const next = btn('', () => cb.onNext?.(), { class: 'mp-next' });
  const row = el('div', { class: 'mp-row' }, [nameL, codeL, next]);
  const st1 = el('p', { class: 'mp-status', role: 'status', 'aria-live': 'polite' }); statusEls.push(st1);
  const room1 = roomBox(false); roomEls.push(room1);
  const lobby = el('div', { class: 'mp' }, [title, el('div', { class: 'mp-modes', role: 'group' }, [mSingle, mHost, mJoin]), row, st1, room1.root]);
  const note = [...startPanel.querySelectorAll('p')].pop();
  (note.parentNode || startPanel).insertBefore(lobby, note); // above the save note, wherever the layout put it

  // ---- creator strip
  const createPanel = $('create').querySelector('.panel');
  const st2 = el('p', { class: 'mp-status', role: 'status', 'aria-live': 'polite' }); statusEls.push(st2);
  const crTitle = el('h3');
  const strip = el('div', { class: 'mp' }, [crTitle, st2]);
  createPanel.insertBefore(strip, createPanel.querySelector(':scope > p:last-of-type'));

  // ---- pause panel room box
  const pausePanel = $('pause').querySelector('.panel');
  const st3 = el('p', { class: 'mp-status', role: 'status', 'aria-live': 'polite' }); statusEls.push(st3);
  const room3 = roomBox(true); roomEls.push(room3);
  const pTitle = el('h3');
  const pauseBox = el('div', { class: 'mp' }, [pTitle, room3.root, st3]);
  pausePanel.append(pauseBox);

  function roomBox(full) {
    const code = el('b'), copy = btn('', () => cb.onCopy?.()), list = el('ul', { class: 'mp-players' });
    const codeLbl = el('span');
    const kids = [el('div', { class: 'mp-code-row' }, [codeLbl, code, copy]), list];
    let vBtn = null, oBtn = null, leave = null, hint = null;
    if (full) {
      vBtn = btn('', () => cb.onVoice?.()); oBtn = btn('', () => cb.onOpenMic?.()); leave = btn('', () => cb.onLeave?.(), { class: 'ghost' }); hint = el('small');
      kids.push(el('div', { class: 'mp-voice' }, [vBtn, oBtn, hint]), el('div', { class: 'mp-voice' }, [leave]));
    }
    const root = el('div', { class: 'mp-room' }, kids); root.hidden = true;
    return { root, code, copy, list, codeLbl, vBtn, oBtn, leave, hint };
  }

  // ---- HUD: room chip, chat, downed
  const chip = el('div', { class: 'hud', id: 'mpChip' }, [el('span'), el('i')]);
  const log = el('div', { id: 'mpLog', 'aria-live': 'polite' });
  const input = el('input', { id: 'mpIn', maxlength: '200', autocomplete: 'off', enterkeyhint: 'send' });
  const quick = el('div', { id: 'mpQuick' });
  const boxHint = el('small');
  const chat = el('div', { class: 'hud', id: 'mpChat' }, [log, el('div', { id: 'mpBox' }, [input, quick, boxHint])]);
  const down = el('div', { class: 'hud', id: 'mpDown' }, [el('span'), el('small')]);
  document.body.append(chip, chat, down);
  input.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); const v = input.value.trim(); if (v) cb.onChat?.(v); closeChat(true); }
    else if (e.key === 'Escape') { e.preventDefault(); closeChat(false); }
    else if (!input.value && /^Digit[1-5]$/.test(e.code)) { e.preventDefault(); const q = QUICK[+e.code.slice(5) - 1]; cb.onChat?.(pick(q[0], q[1])); closeChat(true); }
  });
  input.addEventListener('keyup', e => e.stopPropagation());
  input.addEventListener('blur', () => { if (chatOpen) setTimeout(() => { if (chatOpen && document.activeElement !== input) closeChat(false); }, 300); });

  // ---- host left dialog
  const goneT = el('h2'), goneP = el('p'), rehost = btn('', () => cb.onRehost?.()), solo = btn('', () => cb.onSolo?.(), { class: 'ghost' });
  const gone = el('div', { class: 'screen', id: 'mpGone', style: 'display:none' }, [el('div', { class: 'panel' }, [goneT, goneP, el('p', { class: 'row' }, [rehost, solo])])]);
  document.body.append(gone);

  function setMode(m) {
    mode = m; cb.onMode?.(m); render();
  }
  function render() {
    title.textContent = pick('Play together', 'একসাথে খেলুন');
    mSingle.textContent = pick('Single player', 'একা খেলা'); mHost.textContent = pick('Host co-op', 'কো-অপ হোস্ট করুন'); mJoin.textContent = pick('Join with a code', 'কোড দিয়ে যোগ দিন');
    for (const [b, m] of [[mSingle, 'single'], [mHost, 'host'], [mJoin, 'join']]) b.setAttribute('aria-pressed', String(mode === m));
    nameL.firstChild.textContent = pick('Your name', 'আপনার নাম'); codeL.firstChild.textContent = pick('Room code', 'রুম কোড');
    codeIn.placeholder = 'ABCDE'; nameIn.placeholder = pick('Name', 'নাম');
    row.hidden = mode === 'single'; codeL.hidden = mode !== 'join';
    next.textContent = pick('Next: your character', 'পরের ধাপ: চরিত্র');
    { const b = $('go'); if (b) b.parentElement.style.display = mode !== 'single' ? 'none' : 'flex'; } // the Continue / New game row
    crTitle.textContent = mode === 'host' ? pick('Co-op: you will host a room', 'কো-অপ: আপনি রুম হোস্ট করবেন') : mode === 'join' ? pick('Co-op: joining room {c}', 'কো-অপ: {c} রুমে যোগ দিচ্ছেন').replace('{c}', codeIn.value || '?') : '';
    strip.hidden = mode === 'single';
    pTitle.textContent = pick('Co-op room', 'কো-অপ রুম'); pauseBox.hidden = !room;
    for (const s of statusEls) { s.textContent = status.text; s.className = 'mp-status ' + (status.kind || ''); }
    for (const r of roomEls) renderRoom(r);
    goneT.textContent = pick('The host left', 'হোস্ট চলে গেছেন'); goneP.textContent = pick('The room has ended. You can host a new room from where you were: the time, the quest, the looted shops and the fires carry over. Share the new code with your friends.', 'রুমটি শেষ হয়ে গেছে। যেখানে ছিলেন সেখান থেকেই নতুন রুম হোস্ট করতে পারেন: সময়, কাজের ধাপ, খোঁজা দোকান আর আগুন সব থাকবে। নতুন কোডটি বন্ধুদের পাঠান।');
    rehost.textContent = pick('Host a new room from here', 'এখান থেকে নতুন রুম হোস্ট করুন'); solo.textContent = pick('Back to the start screen', 'শুরুর পর্দায় ফিরুন');
    boxHint.textContent = pick('Enter sends · Esc cancels · 1-5 in an empty box: quick phrase', 'Enter পাঠায় · Esc বাতিল · খালি ঘরে ১-৫: ঝটপট বার্তা');
    quick.replaceChildren(...QUICK.map(([en, bn], i) => { const b = btn('', () => { cb.onChat?.(pick(en, bn)); closeChat(true); }); b.append(el('kbd', { text: digits(i + 1) }), pick(en, bn)); b.tabIndex = -1; b.onmousedown = e => e.preventDefault(); return b; }));
    input.placeholder = pick('Say something to your team…', 'দলকে কিছু বলুন…');
    renderChip();
  }
  function renderRoom(r) {
    r.root.hidden = !room;
    if (!room) return;
    r.codeLbl.textContent = pick('Room code', 'রুম কোড'); r.code.textContent = room.code || '·····'; r.copy.textContent = pick('Copy', 'কপি');
    const items = room.players.map(p => {
      const dot = el('span', { class: 'dot' + (p.speaking ? ' on' : ''), 'aria-hidden': 'true' });
      const li = el('li', {}, [dot, el('span', { class: 'nm', text: p.name })]);
      if (p.host) li.append(el('span', { class: 'tag h', text: pick('host', 'হোস্ট') }));
      if (p.me) li.append(el('span', { class: 'tag', text: pick('you', 'আপনি') }));
      if (!p.me && r.vBtn) { const m = btn(p.muted ? pick('Unmute', 'শব্দ চালু') : pick('Mute', 'চুপ করান'), () => cb.onMute?.(p.id)); m.setAttribute('aria-pressed', String(!!p.muted)); m.setAttribute('aria-label', (p.muted ? pick('Unmute', 'শব্দ চালু') : pick('Mute', 'চুপ করান')) + ' ' + p.name); li.append(m); }
      li.dataset.id = p.id; return li;
    });
    r.list.replaceChildren(...items);
    if (r.vBtn) {
      const v = room.voice || {};
      r.vBtn.textContent = v.enabled ? pick('Voice chat: on', 'ভয়েস চ্যাট: চালু') : pick('Voice chat: off', 'ভয়েস চ্যাট: বন্ধ'); r.vBtn.setAttribute('aria-pressed', String(!!v.enabled));
      r.oBtn.textContent = v.openMic ? pick('Open mic: on', 'খোলা মাইক: চালু') : pick('Open mic: off (hold B to talk)', 'খোলা মাইক: বন্ধ (কথা বলতে B চেপে ধরুন)'); r.oBtn.setAttribute('aria-pressed', String(!!v.openMic)); r.oBtn.disabled = !v.enabled;
      r.hint.textContent = pick('Enter: text chat · B: push to talk', 'Enter: লেখা চ্যাট · B: চেপে কথা বলুন');
      r.leave.textContent = pick('Leave the room', 'রুম ছেড়ে দিন');
    }
  }
  // cheap per-frame update of the speaking dots (no re-render)
  function speaking(map) { for (const r of roomEls) for (const li of r.list.children) { const on = !!map.get(li.dataset.id) || !!map.get(+li.dataset.id); li.firstChild.classList.toggle('on', on); } }
  let chipText = '', chipTalk = false;
  function renderChip() { chip.style.display = room ? 'block' : 'none'; chip.firstChild.textContent = chipText; chip.lastChild.classList.toggle('on', chipTalk); chip.lastChild.title = pick('Your microphone is live', 'আপনার মাইক চালু'); }
  // Sit just above the item buttons and bars (#inv), whose height changes with what the player carries.
  function placeChat() {
    const inv = document.getElementById('inv'); if (!inv || !inv.offsetParent) return;
    chat.style.bottom = Math.max(168, Math.round(innerHeight - inv.getBoundingClientRect().top + 10)) + 'px';
  }
  globalThis.addEventListener?.('resize', placeChat);
  function openChat() {
    if (chatOpen) return; chatOpen = true; placeChat(); chat.classList.add('open'); input.value = ''; cb.onChatOpen?.(true);
    setTimeout(() => input.focus(), 0);
  }
  function closeChat(sent) { if (!chatOpen) return; chatOpen = false; chat.classList.remove('open'); input.blur(); cb.onChatOpen?.(false, sent); }
  function addChat(name, text, sys = false) {
    const d = el('div', { class: sys ? 'sys' : '' });
    if (name) { d.append(el('b', { text: name + ': ' })); }
    d.append(document.createTextNode(text));
    placeChat(); log.append(d); setTimeout(() => d.remove(), 20500);
    while (log.children.length > 12) log.firstChild.remove();
  }
  render();
  return {
    get mode() { return mode; }, setMode,
    get name() { return nameIn.value.trim(); }, set name(v) { nameIn.value = v; },
    get code() { return codeIn.value.trim().toUpperCase(); }, focusCode() { codeIn.focus(); },
    status(text, kind = '') { status = { text, kind }; for (const s of statusEls) { s.textContent = text; s.className = 'mp-status ' + kind; } },
    setRoom(r) { room = r; render(); },
    chip(text, talk) { if (text === chipText && talk === chipTalk) return; chipText = text; chipTalk = talk; renderChip(); },
    speaking,
    get chatOpen() { return chatOpen; }, openChat, closeChat, addChat,
    downed(text, sub) { down.style.display = text ? 'grid' : 'none'; if (text) { down.firstChild.textContent = text; down.lastChild.textContent = sub || ''; } },
    hostLeft(show) { gone.style.display = show ? 'grid' : 'none'; rehost.disabled = false; },
    refreshLang: render,
  };
}
