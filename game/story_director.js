// story_director.js: runs the five-friends storyline (docs/STORY_HANDOFF.md) beat by beat. main.js gives it a ctx of
// game services (no three.js or DOM here beyond what ctx hands over); the story's words come from story_text.js.
//
// State lives in game.story (saved): { beat, tasks: {}, flags: {}, arrived: {}, clock }. In co-op the room's host moves
// the beats (net.story) and the shared flags (net.flags); anyone completes tasks (net.task); clients follow 'story' events.
//
// Beats (handoff section 4): 0 message, 1 journeys, 2 adda, 3 white light, 4 day 1 morning, 5 the Mufti, 6 drop-off,
// 7 apart, 8 two signals, 9 pickup, 10 Lalbagh, 11 ghat, 12 river, 13 first light, 14 after the credits.

export const BEAT = { MESSAGE: 0, JOURNEYS: 1, ADDA: 2, FLASH: 3, DAY1: 4, MUFTI: 5, DROPOFF: 6, APART: 7, SIGNALS: 8, PICKUP: 9, LALBAGH: 10, GHAT: 11, RIVER: 12, FIRSTLIGHT: 13, CREDITS: 14 };

// prologue starts (world metres; snapped to a road by main.js): handoff section 3
export const STARTS = {
  airport: { x: 400, z: -5475, name: ['Hazrat Shahjalal Airport, arrival gate', 'হযরত শাহজালাল বিমানবন্দর, অ্যারাইভাল গেট'] },
  khilkhet: { x: 1225, z: -4440, name: ['Khilkhet', 'খিলক্ষেত'] },
  mirpur: { x: -1775, z: -3075, name: ['Mirpur stadium, the practice nets', 'মিরপুর স্টেডিয়াম, প্র্যাকটিস নেট'] },
  rampura: { x: 1220, z: -1000, name: ['Rampura', 'রামপুরা'] },
};
export const PROLOGUE_T0 = 9, HOLD_T = 18 + 5 / 60, FLASH_T = 18.25, FLASH_LATEST = 18.5;
const PROLOGUE_REAL_S = 7 * 60; // 9:00 -> 18:05 takes about 7 real minutes (time to cross the city), then holds

// day 1 (WP3): the joint task's six parts (handoff section 6); role = who does it (anyone in solo, or when that
// character is not in the room)
export const JOINT = [
  { id: 'feed_rahim', role: null, en: 'Feed Rahim Chacha: 2 food', bn: 'রহিম চাচাকে খাওয়ান: ২টি খাবার' },
  { id: 'first_fire', role: 'nowshad', en: 'Build the first fire barrel at the stall (C)', bn: 'দোকানে প্রথম আগুনের ড্রাম বানান (C)' },
  { id: 'ring_of_fire', role: 'mueen', en: 'Two more fires by the lake: a ring of fire', bn: 'লেকের পাড়ে আরও দুটি আগুন: আগুনের বৃত্ত' },
  { id: 'rahims_hand', role: 'shihab', en: 'Dress Rahim Chacha\'s hand: 1 medkit', bn: 'রহিম চাচার হাতে পট্টি: ১টি মেডকিট' },
  { id: 'rahims_radio', role: 'saadad', en: 'Fix Rahim Chacha\'s radio: 2 parts (scrap)', bn: 'রহিম চাচার রেডিও সারান: ২টি যন্ত্রাংশ (স্ক্র্যাপ)' },
  { id: 'ride_for_later', role: 'asif', en: 'Park a working rickshaw at the stall', bn: 'দোকানের পাশে একটা চালু রিকশা রাখুন' },
];
// the Mufti's day (beat 5), steps in order
export const MUFTI_STEPS = ['to_mosque', 'note', 'find_train', 'doors', 'treat', 'hold', 'drive_train', 'to_mosque2', 'generator', 'wudu', 'isha'];
// story clock holds (solo and a p2p host): the day waits for the team at these hours
const HOLD = { day1_task: 11.5, day1_train: 18.4, day1_isha: 19.98 }; // (the rescue happens after dark: the Nishi gather below)
const AZAN_TIMES = [5, 13, 16.5, 18.25, 20]; // when the dead come back (after the Mufti's first azan)

// days 2-4 (WP4-WP6): each friend's district (drop-off pin) and tasks; mentor tasks reuse main.js QUESTS (by npc)
export const DISTRICTS = {
  asif: { pin: { x: -244.5, z: -66.5 }, name: ['Kawran Bazar', 'কারওয়ান বাজার'], tasks: ['peacock', 'lanes'] },
  saadad: { pin: { x: -1552.5, z: -6583 }, name: ['Uttara North', 'উত্তরা উত্তর'], tasks: ['relay', 'signal'] },
  shihab: { pin: { x: -102.5, z: 582 }, name: ['Shahbag', 'শাহবাগ'], tasks: ['wounded', 'halfanswered'] },
  mueen: { pin: { x: -1515, z: -3226 }, name: ['Mirpur 10', 'মিরপুর ১০'], tasks: ['stadium', 'petni'] },
  nowshad: { pin: { x: 61, z: -580 }, name: ['Tejgaon', 'তেজগাঁও'], tasks: ['scrap', 'fuel'] },
};
export const DROP_ORDER = ['shihab', 'nowshad', 'mueen', 'saadad', 'asif']; // Asif's route from the mosque (handoff section 5)
const TASK_OWNER = { peacock: 'asif', lanes: 'asif', relay: 'saadad', signal: 'saadad', wounded: 'shihab', halfanswered: 'shihab', stadium: 'mueen', petni: 'mueen', scrap: 'nowshad', fuel: 'nowshad' };
const MENTOR_TASK = { babul: 'peacock', nusrat: 'wounded', sumon: 'scrap', imran: 'signal' };
export const LANTERN_R = 12; // a fire this close counts: the marked spots can sit by buildings, and a barrel goes on the nearest free ground
export const LANTERNS = [{ x: -350, z: 950 }, { x: -430, z: 1325 }, { x: -490, z: 1600 }]; // Old Dhaka, towards Ayesha's bakery
const SPOTS = { relay: { x: -1552.5, z: -6583 }, halfanswered: { x: -1825, z: 450 }, stadium: { x: -1775, z: -3075 } };

// day 4 (WP7): the pickup run by bus (handoff section 5 item 5); npcs board only if their district task was done
export const PICKUP_STOPS = [
  { key: 'uttara', x: -1552.5, z: -6583, players: ['saadad'], npcs: ['imran'], name: ['Uttara', 'উত্তরা'] },
  { key: 'mirpur', x: -1515, z: -3226, players: ['mueen'], npcs: [], name: ['Mirpur', 'মিরপুর'] },
  { key: 'tejgaon', x: 61, z: -580, players: ['nowshad'], npcs: ['sumon'], name: ['Tejgaon', 'তেজগাঁও'] },
  { key: 'kawran', x: -244.5, z: -66.5, players: [], npcs: ['babul'], name: ['Kawran Bazar', 'কারওয়ান বাজার'] },
  { key: 'shahbag', x: -102.5, z: 582, players: ['shihab'], npcs: ['nusrat', 'dazed'], name: ['Shahbag', 'শাহবাগ'] },
  { key: 'dhanmondi', stall: true, players: [], npcs: ['rahim'], name: ['Dhanmondi', 'ধানমন্ডি'] },
  { key: 'mosque', x: 775, z: 1134, players: [], npcs: ['mufti'], name: ['Baitul Mukarram', 'বায়তুল মোকাররম'] },
  { key: 'lalbagh', x: -519.5, z: 1713.5, players: [], npcs: [], final: true, name: ['Lalbagh', 'লালবাগ'] },
];
const MENTOR_FLAG = { imran: 'mentorImran', sumon: 'mentorSumon', babul: 'mentorBabul', nusrat: 'mentorNusrat' }; // (flag keys: letters and digits only)

const FALLBACK = { // used until story_text.js has the line (the text agent writes the real ones)
  phone: { en: 'Come to the stall this evening, son. All of you. I have something to tell you.', bn: 'আজ সন্ধ্যায় অবশ্যই দোকানে আসবা, বাবা। সবাই। কথা আছে।' },
  toStall: { en: 'Get to Rahim Chacha\'s tea stall at Dhanmondi Lake before maghrib', bn: 'মাগরিবের আগে ধানমন্ডি লেকে রহিম চাচার চায়ের দোকানে পৌঁছান' },
  waitAll: { en: 'Wait at the stall for your friends', bn: 'দোকানে বন্ধুদের জন্য অপেক্ষা করুন' },
  adda: [{ who: 'rahim', en: 'Come, sit. The kettle is on.', bn: 'আসো, বসো। কেটলি চুলায়।' }, { who: 'mueen', en: 'Chacha, what did you want to tell us?', bn: 'চাচা, কী বলবেন বলছিলেন?' }, { who: 'rahim', en: 'Drink your tea first. I will tell you.', bn: 'চা খাও আগে। কইতাছি।' }],
  pull: { en: 'Here! To the fire! Don\'t answer them!', bn: 'এদিকে! আগুনের কাছে! সাড়া দিও না!' },
  wake: { en: 'Day 1. Rahim Chacha has kept the fire alive all night.', bn: 'দিন ১। রহিম চাচা সারা রাত আগুন জ্বালিয়ে রেখেছেন।' },
};

export function createDirector(ctx) {
  const { pick } = ctx;
  const T = () => ctx.text || {};
  const L = (x, fb) => { const v = x || fb; return v ? pick(v.en, v.bn) : ''; };
  const st = () => ctx.game.story;
  const fill = str => String(str).replace(/\{(\w+)\}/g, (_, k) => ({ name: ctx.myName(), me: ctx.myName() }[k] ?? ''));
  const tpl = (str, o) => str.replace(/\{(\w+)\}/g, (_, k) => o[k] ?? '');
  // the script's speakers (SPEAKERS has the voices from the dark, the shore and the Morse signal too)
  const nameOf = who => { const S = (T().SPEAKERS || {})[who]; return S ? L(S) : ctx.whoName(who); };
  // a line plays only for whom it is meant: `only` one friend, `needsRahim` (not when he was left behind), `needsFuel`
  const lineOk = l => !!l && !(l.who && skipped(l.who)) && !(l.only && l.only !== myRole()) && !(l.needsRahim && fl('rahimLeft')) && !(l.needsFuel && !(fl('fuel') || done('fuel')));
  function lineFx(l) { // what a line does to the scene (story_text.js `fx`, `crackle`, `audio`)
    const Lc = ctx.launch;
    for (const f of [].concat(l.fx || [])) {
      if (f === 'whiteLight') { ctx.fx.whiteLight(3); ctx.fx.silence(true); ctx.fx.traffic(0); }
      else if (f === 'lightsOut') ctx.fx.lightsOut(true);
      else if (f === 'azanCut') ctx.fx.stopAzan?.();
      else if (f === 'crowdWalksAway') crowdWalkAway();
      else if (f === 'fadeOut') ctx.fx.fade(true, 1.8);
      else if (f === 'searchlightOff') Lc?.setSearchlight?.(false);
      else if (f === 'fuelLineCut') { Lc?.setEngine?.(false); const s = st(); if (s) s.engineCut = true; }
      else if (f === 'musicStop') ctx.fx.silence(true);
      else if (f === 'horn') ctx.fx.horn?.();
      else if (f === 'radioOn') ctx.fx.radioCrackle?.();
      else ctx.fx.stage?.(f); // props on the stage (main.js stage: the kettle, the radio)
    }
    if (l.crackle || l.via === 'radio' || l.via === 'teamRadio') ctx.fx.radioCrackle?.();
    if (l.audio === 'azan:isha') ctx.fx.azan?.('isha');
    if (l.audio === 'azan:fajr') ctx.fx.azan?.('fajr');
    if (l.cue === 'family' && !ctx.hasVoice?.(l.who, l.bn)) ctx.fx.familyCall?.(); // (the recorded voices replace the synthetic call)
  }
  const bnName = role => ((T().SPEAKERS || {})[role] || {}).bn || '';
  const voiceBn = (l, name) => String(l.bn || '').replace(/\{(\w+)\}/g, (_, k) => k === 'name' || k === 'friend' ? (name || bnName(myRole())) : '');
  function showLine(l) { // returns how long it stays up (at least as long as its voice-over clip)
    lineFx(l);
    const txt = fill(pick(l.en, l.bn)); if (!txt) return 0.1;
    const d = l.stage ? 0 : (ctx.voice?.(l.who, voiceBn(l), l) || 0); if (d) l = { ...l, voiced: true };
    if (l.stage) ctx.say(txt, 'stage'); // a stage direction: a caption, never voiced
    else if (!l.who || l.who === 'narrator') ctx.say(txt);
    else if (l.recorded && l.who === 'rahim') ctx.subtitle(fill(l.bn), fill(l.en)); // his last line: big, centred
    else { ctx.talk(nameOf(l.who), txt, l); if (d) ctx.talkDone?.(d + 1.4); }
    // a voiced line: the next one starts as this voice ends (a short breath between speakers); unvoiced: reading time
    return (d ? d + 0.3 : Math.max(3.2, Math.min(7.5, txt.length * 0.075))) + (l.pause || 0);
  }
  const sayLine = (l, fb) => { const v = l || fb; if (!v) return; if (Array.isArray(v)) return queueLines(v); if (!lineOk(v)) return; if (((seq || seqQ.length) || ctx.hasVoice?.(v.who, voiceBn(v))) && v.who && v.who !== 'narrator' && !v.stage) return play({ lines: [v], i: 0, t: 0.3, local: true }); showLine(v); };
  const once = k => { const s = st(); if (!s) return false; s.once = s.once || {}; if (s.once[k]) return false; s.once[k] = true; return true; };
  const isStory = () => !!st();
  let crowd = [], crowdT = 0, seq = null, phoneShown = false, flashT = -1, flashShift = 0, flashBusy = 0;
  const flashDone = new Set();
  const FLASH_TALK = 10; // (the white light's script: the friends start talking at 11 s)
  // conversations flow one after another: a scene that starts while another is talking waits its turn
  const seqQ = [];
  const prefetch = q => { for (const l of q.lines) if (l && !l.stage && l.who && l.bn) ctx.prefetchVoice?.(l.who, voiceBn(l)); };
  const play = (q, front = false) => { if (!q || !q.lines) return; prefetch(q); if (!seq) { seq = q; return; } front ? seqQ.unshift(q) : seqQ.push(q); };
  const queueLines = (lines, then, local = true) => play({ lines, i: 0, t: 0.4, then, local });
  const talking = () => !!seq || seqQ.length > 0;

  // ---------------------------------------------------------------- start a new story game (solo or co-op)
  function start(role) {
    const g = ctx.game;
    g.story = { beat: BEAT.MESSAGE, tasks: {}, flags: {}, arrived: {}, clock: 0, role };
    g.day = 0; g.t = PROLOGUE_T0;
    const sp = startSpot(role);
    ctx.placePlayer(sp.x, 0, sp.z);
    phoneShown = false;
  }
  function startSpot(role) {
    const C = ctx.CAST[role] || ctx.CAST.asif, S0 = STARTS[C.start];
    const p = ctx.nearestRoadPoint(S0.x, S0.z, 4, 400) || S0;
    return { x: p.x, z: p.z, key: C.start };
  }
  // after the area is loaded: vehicles at the starts (Asif's and Nowshad's cars), the phone message
  function arrive() {
    const s = st(); if (!s || s.beat > BEAT.JOURNEYS) return;
    if (ctx.coop() && ctx.net.isHost && s.flags.cast == null) setFlag('cast', castMask([...roomRoles(), ...(ctx.botRoles ? ctx.botRoles() : [])])); // (a bot friend counts as in the game)
    const role = s.role, C = ctx.CAST[role] || ctx.CAST.asif;
    if (C.start === 'khilkhet' || role === 'nowshad') { // Asif's own car (Shihab rides in it); Nowshad's car at Rampura
      const v = ctx.parkCarNear(ctx.player.x, ctx.player.z, role === 'nowshad' ? 0x6b7076 : 0xf2f2ef);
      if (v) s.car = v.id;
    }
    if (C.start === 'airport' && !asifComing()) ctx.parkCarNear(ctx.player.x, ctx.player.z, 0x2f8f3a, 'cng'); // a CNG at the gate, only if Asif is not coming
    if (!phoneShown) partCard(0);
    if (!phoneShown) { phoneShown = true; const P = T().PHONE || {}; ctx.card(L(P.from, { en: 'Rahim Chacha', bn: 'রহিম চাচা' }), L(P.text, FALLBACK.phone), L(P.time, { en: '9:00', bn: '৯:০০' }) + (P.note ? ' · ' + L(P.note) : '')); const J = (T().JOURNEYS || {})[C.start]; if (J && J.intro) setTimeout(() => ctx.say(L(J.intro)), 3000); }
    setBeat(BEAT.JOURNEYS);
  }

  // ---------------------------------------------------------------- part title cards (black screen, white letters)
  function partCard(b) { const p = (T().PARTS || []).find(q => q.beats && q.beats[0] === b); if (!p || !once('part_' + p.id)) return null; return ctx.pov?.part?.({ title: L(p), sub: L(p.sub) }) || null; }
  // ---------------------------------------------------------------- beats
  function setBeat(b, arg, fromNet = false) {
    const s = st(); if (!s || b === s.beat && !fromNet) return;
    s.beat = b;
    if (ctx.coop() && ctx.net.isHost && !fromNet) ctx.net.story(b, arg);
    if (b !== BEAT.DAY1 && b !== BEAT.DROPOFF) partCard(b);
    if (b === BEAT.ADDA) startAdda();
    if (b === BEAT.FLASH) startFlash();
    if (b === BEAT.DAY1) wakeDay1();
    if (b === BEAT.DROPOFF) dawnTwo();
    if (b === BEAT.SIGNALS) signalsNine();
    if (b === BEAT.GHAT) ghatStart();
    { // Rahim's clues (WP9, handoff section 7): each plays once, a little after its beat starts, when nothing else is talking
      const C = (T().CLUES || []).filter(c => c.beat === b && !(st().clues || {})[c.id]);
      for (const c of C) setTimeout(() => { const s2 = st(); if (!s2 || talking() || s2.beat !== b) return; (s2.clues = s2.clues || {})[c.id] = true; seq = { lines: c.lines || [], i: 0, t: 0.5, then: () => {} }; }, 25000 + c.id * 4000);
    }
    if (b === BEAT.PICKUP) pickupStart();
    if (b === BEAT.LALBAGH) lalbaghStart();
    if (b === BEAT.RIVER) riverStart();
    if (b === BEAT.FIRSTLIGHT) firstLight();
    if (b === BEAT.CREDITS) afterCredits();
    ctx.onBeat?.(b, arg);
  }
  function onNet(type, m) { // co-op: the room's story events
    const s = st(); if (!s) return;
    if (type === 'story' && m.arg && m.arg.snap) { if (m.by !== ctx.net.id) ctx.launch?.applySnapshot?.(m.arg.snap); return; } // the host's launch pose
    if (type === 'story' && m.arg && m.arg.train) { if (m.by !== ctx.net.id) ctx.trainSnapshot?.(m.arg.train); return; } // the driver's stalled train
    if (type === 'story' && m.arg && m.arg.steer !== undefined) { if (ctx.net.isHost) ctx.launch?.steer?.(m.arg.steer); return; } // Asif at the wheel (not the host)
    if (type === 'story' && m.by !== ctx.net.id && m.beat !== s.beat) setBeat(m.beat, m.arg, true);
    if (type === 'task') { s.tasks[m.id] = m.done; syncFromTask(m.id); }
    if (type === 'flags') Object.assign(s.flags, m.flags);
    if (type === 'room' && m.story) { Object.assign(s.tasks, m.story.tasks); for (const id of Object.keys(m.story.tasks)) syncFromTask(id); Object.assign(s.flags, m.story.flags); if (m.story.beat > s.beat) setBeat(m.story.beat, null, true); }
  }
  function syncFromTask(id) { // progress someone else made: the Mufti's steps, the launch's engine
    const s = st(); if (!s) return;
    if (id.startsWith('m_')) { const k = id.slice(2), i = MUFTI_STEPS.indexOf(k), was = MUFTI_STEPS.indexOf(s.mufti || 'to_mosque'); if (i > was) { s.mufti = k; ctx.onStep?.(k); if (k === 'find_train' && was <= MUFTI_STEPS.indexOf('note')) noteRead(); stepLines(k); } }
    taskLines(id);
    if (id === 'engine_restarted' && !s.engineRestarted) { s.engineRestarted = true; s.engineOff = true; ctx.launch?.setEngine?.(true); ctx.launch?.setSearchlight?.(true); }
    if (id === 'atwheel_on') s.wheelTaken = true;
    if (id === 'tunnel_out' && s.beat === BEAT.LALBAGH && ctx.net.isHost) setBeat(BEAT.GHAT); // a friend reached the bank first
  }
  const setTask = (id, done = true) => { const s = st(); if (!s) return; s.tasks[id] = done; if (ctx.coop()) ctx.net.task(id, done); taskLines(id); };
  function taskLines(id) { // lines that follow a friend's work, on every screen
    if (id === 'relay' && once('relay')) queueLines(((T().RELAY || {}).lines) || []); // scene 4.3 on the team radio
    if (id.startsWith('dropped_') && once(id)) { const r = id.slice(8), S0 = ((T().DROPOFF || {}).stops || []).find(q => q.who === r); if (S0) queueLines(S0.lines); } // scene 4.1, at each stop
  }
  const setFlag = (k, v) => { const s = st(); if (!s) return; s.flags[k] = v; if (ctx.coop()) ctx.net.flags({ [k]: v }); };

  // ---------------------------------------------------------------- the prologue clock: slow until 18:05, then held
  function prologueClock(dt) {
    const s = st(); s.clock += dt;
    if (s.beat <= BEAT.ADDA) ctx.game.t = Math.min(HOLD_T, PROLOGUE_T0 + (HOLD_T - PROLOGUE_T0) * s.clock / PROLOGUE_REAL_S);
  }

  // ---------------------------------------------------------------- the crowd (day 0): strolling people near the player
  function crowdUpdate(dt) {
    crowdT -= dt;
    const P = ctx.player;
    for (let i = crowd.length - 1; i >= 0; i--) {
      const c = crowd[i], a = ctx.ai.agent(c.aid);
      if (!a || a.state === 'gone' || (c.leaving && (c.t += dt) > 9) || Math.hypot(a.x - P.x, a.z - P.z) > 220) { ctx.dropPerson(c); crowd.splice(i, 1); continue; }
      c.root.position.set(a.x, a.y, a.z); c.root.rotation.y = a.yaw;
      const sp = Math.hypot(a.vx, a.vz);
      if (c.ch) { c.ch.play(sp > 0.2 ? 'Walk' : 'Idle', 0.3, sp > 0.2 ? Math.min(1.4, sp / 1.3) : 1); if (Math.hypot(a.x - P.x, a.z - P.z) < 90) c.ch.update(dt); }
      if (c.leaving && c.root.userData.fadeMat) c.root.visible = c.t < 8;
      if (!c.leaving && (c.next -= dt) <= 0) { c.next = 6 + Math.random() * 10; const q = ctx.ai.randomPointNear(a.x, a.z, 35, { min: 8, kind: 'survivor' }); if (q) ctx.ai.setGoal(c.aid, q.x, q.z); }
    }
    const want = st().beat < BEAT.FLASH ? 24 : 0;
    if (crowdT <= 0 && crowd.length < want) {
      crowdT = 0.5;
      const q = ctx.ai.randomPointNear(P.x, P.z, 70, { min: 25, kind: 'survivor' });
      if (q) { const c = ctx.addPerson(q.x, q.z); if (c) { c.next = Math.random() * 4; crowd.push(c); } }
    }
  }
  function crowdWalkAway() { // the white light: everyone turns and walks into the dark
    for (const c of crowd) {
      c.leaving = true; c.t = 0;
      const a = ctx.ai.agent(c.aid); if (!a) continue;
      const q = ctx.ai.randomPointNear(a.x, a.z, 80, { min: 40, hidden: true, kind: 'survivor' }) || ctx.ai.randomPointNear(a.x, a.z, 80, { min: 40, kind: 'survivor' });
      if (q) ctx.ai.setGoal(c.aid, q.x, q.z);
    }
  }

  // ---------------------------------------------------------------- arrival and the adda
  function atStall() { const f = ctx.stall(); return Math.hypot(f.x - ctx.player.x, f.z - ctx.player.z) < 15; }
  function arrivalCheck() {
    const s = st();
    if (atStall() && !s.arrived.me) { s.arrived.me = true; ctx.say(L(T().ARRIVE, { en: 'You made it to the stall.', bn: 'আপনি দোকানে পৌঁছেছেন।' })); }
    if (!ctx.coop()) { if (s.arrived.me) setBeat(BEAT.ADDA); return; }
    if (!ctx.net.isHost) return;
    const all = s.arrived.me && ctx.teammates().every(r => { const f = ctx.stall(); return Math.hypot(f.x - r.x, f.z - r.z) < 15; });
    if (all) setBeat(BEAT.ADDA);
  }
  function startAdda() {
    ctx.fx.preloadAzan?.('maghrib'); // so the cut at the white light lands in audible sound
    const lines = (T().ADDA && T().ADDA.length ? T().ADDA : FALLBACK.adda);
    play({ lines, i: 0, t: 1.5, then: () => setBeat(BEAT.FLASH) });
  }
  function seqUpdate(dt) {
    if (!seq) return;
    seq.t -= dt; if (seq.t > 0) return;
    if (seq.i >= seq.lines.length) { // (local: this player's own scene or choice, not a shared beat)
      const f = seq.then, mine = seq.local; seq = null; if (mine || !ctx.coop() || ctx.net.isHost) f && f();
      if (!seq && seqQ.length) { seq = seqQ.shift(); seq.t = Math.max(seq.t || 0, 0.8); } // a short breath between scenes
      return;
    }
    const l = seq.lines[seq.i]; if (!l || (l.en == null && l.bn == null) || !lineOk(l)) { seq.i++; seq.t = 0.05; return; }
    // its voice still loading: the subtitle waits for it (up to 2.5 s, then it goes up and the clip joins when it comes)
    const loading = !l.stage && l.who && ctx.voiceReady && !ctx.voiceReady(l.who, voiceBn(l));
    if (loading && (seq.wait = (seq.wait || 0) + 0.1) < 2.5) { seq.t = 0.1; return; }
    seq.i++; seq.wait = 0; seq.t = showLine(l);
  }

  // ---------------------------------------------------------------- the white light (beat 3) and waking (beat 4)
  function startFlash() { seq = null; seqQ.length = 0; flashT = 0; flashShift = 0; flashBusy = 0; flashDone.clear(); prefetch({ lines: [...(T().FLASH || []), ...(T().FLASH_CALL || [])] }); /* the white light cuts off whatever was being said */ ctx.game.t = Math.max(ctx.game.t, 18.2); const F = T().FLASH || [], cut = (F.find(l => l.cue === 'azanCut') || {}).at || 7.5; ctx.fx.azan?.('maghrib', cut); }
  function flashUpdate(dt) {
    if (flashT < 0) return;
    const t0 = flashT; flashT += dt;
    const at = x => t0 < x && flashT >= x;
    const F = (T().FLASH || []).filter(l => l.at != null);
    // the spoken lines keep their order and never talk over each other: a voice that runs past the next line's moment
    // pushes the rest of the scene back (the narration before the first line, the azan and the light, stays on time)
    for (const l of F) {
      const spoken = l.who && l.who !== 'narrator', x = l.at + (l.at >= FLASH_TALK ? flashShift : 0);
      if (flashT < x || flashDone.has(l)) continue; // (each line once: a later push-back moves the moments of lines already said)
      if (l.at >= FLASH_TALK && flashT < flashBusy) { flashShift += flashBusy - flashT; continue; } // (the fade waits for the last voice too)
      flashDone.add(l);
      if (l.cue === 'mother') { // each friend hears their own name in their mother's voice
        ctx.game.t = Math.max(ctx.game.t, 18.6); const c = (T().FLASH_CALL || [])[0] || l;
        const d = ctx.voice?.('nishi', voiceBn(c), { who: 'nishi' }) || 0; if (!d) ctx.fx.nameCall(ctx.myName(), 'mother');
        ctx.talk(nameOf('nishi'), fill(pick(c.en, c.bn)), { voiced: true }); if (d) { ctx.talkDone?.(d + 1.4); flashBusy = flashT + d + 0.3; } continue;
      }
      if (lineOk(l)) { const d = showLine(l); if (spoken) flashBusy = flashT + d; }
    }
    if (!F.length) { // no script: the old fixed moments
      if (at(7.5)) { ctx.fx.whiteLight(3); ctx.fx.silence(true); ctx.fx.lightsOut(true); ctx.fx.traffic(0); crowdWalkAway(); ctx.say(pick('The sky over Old Dhaka turns white. Every light dies.', 'পুরান ঢাকার আকাশ সাদা হয়ে যায়। সব আলো নিভে যায়।')); }
      if (at(14)) ctx.talk(ctx.whoName('rahim'), L(null, FALLBACK.pull));
      if (at(17)) ctx.fx.fade(true, 1.8);
    }
    const end = F.length ? Math.max(...F.map(l => l.at)) + 3.5 + flashShift : 19.5;
    if (at(end)) { if (!ctx.coop() || ctx.net.isHost) setBeat(BEAT.DAY1); }
  }
  async function wakeDay1() {
    flashT = -1; seq = null;
    const g = ctx.game; g.day = 1; g.t = 8; if (ctx.coop() && ctx.net.isHost) ctx.setRoomClock?.(8, 1);
    for (const c of crowd) ctx.dropPerson(c); crowd = [];
    ctx.fx.silence(false); ctx.fx.lightsOut(false); ctx.fx.traffic(0);
    await ctx.placeAtFire();
    await partCard(BEAT.DAY1);
    if (ctx.pov?.wake) { ctx.fx.fade(false, 0.01); await ctx.pov.wake(); } else ctx.fx.fade(false, 1.5);
    sayLine(T().WAKE, FALLBACK.wake);
    setTimeout(teachRule, 1500);
  }

  // ---------------------------------------------------------------- day 1: the rule, the joint task, the Mufti
  const roomRoles = () => ctx.roomRoles ? ctx.roomRoles() : [];
  const asifComing = () => ctx.coop() && roomRoles().includes('asif') && !skipped('asif'); // Saadad waits for Asif's car (with Shihab) at the airport
  const myRole = () => ctx.game.char && ctx.game.char.role;
  // co-op: the friends who were in the room when the game started (the host writes it once, a bitmask flag). A friend
  // nobody played at the start is skipped: their lines, their tasks and their stops. One who drops out later is not:
  // they can rejoin, and meanwhile whoever is there does their part (mine(), mayDrive: the live room).
  const ROLE_BIT = { asif: 1, saadad: 2, shihab: 4, mueen: 8, nowshad: 16 };
  const castMask = rs => rs.reduce((m, r) => m | (ROLE_BIT[r] || 0), 0);
  const skipped = r => { if (!r || !ROLE_BIT[r] || !ctx.coop() || !st()) return false; const c = st().flags.cast; return typeof c === 'number' && c > 0 && !(c & ROLE_BIT[r]); };
  const needed = p => !skipped(p.role); // a joint-task part, a gate
  const mine = part => !part.role || !ctx.coop() || part.role === myRole() || !roomRoles().includes(part.role);
  const done = id => !!(st() && st().tasks[id]);
  const fl = k => st() && st().flags[k];
  function teachRule() {
    const lines = T().DAY1_RULE && T().DAY1_RULE.length ? T().DAY1_RULE : [{ who: 'rahim', en: 'Listen to me. At night they call you in the voice of someone you love. Never answer. Stay by the fire.', bn: 'শুনো। রাইতে ওরা তোমার আপন মানুষের গলায় ডাকে। কখনো সাড়া দিবা না। আগুনের কাছে থাকবা।' }];
    const said = new Set(lines.map(l => l.en)), asks = [];
    for (const p of JOINT) { const J = ((T().JOINT_TASK || {}).parts || []).find(j => j.id === p.id); if (J && J.ask && mine(p) && needed(p)) for (const l of [].concat(J.ask)) if (!said.has(l.en)) asks.push(l); }
    play({ lines: [...lines, ...asks], i: 0, t: 2.5, then: () => {} });
  }
  function jointUpdate() {
    const f = ctx.stall();
    if (!done('first_fire') && ctx.barrelsNear(f.x, f.z, 25) >= 1) setTask('first_fire');
    if (!done('ring_of_fire') && ctx.barrelsNear(f.x, f.z, 45) >= 3) setTask('ring_of_fire');
    if (!done('ride_for_later') && ctx.vehNear('rick', f.x, f.z, 14)) setTask('ride_for_later');
    if (JOINT.every(p => done(p.id) || !needed(p)) && !fl('jointDone') && (!ctx.coop() || ctx.net.isHost)) setFlag('jointDone', true);
    if (fl('jointDone') && once('radio')) { // scene 2.3: each friend hears only their own line; the host's copy moves the beat on
      const R = T().RADIO_FRAGMENTS || {}, frag = (R.fragments || {})[myRole() || 'saadad'];
      const lines = [...(R.intro ? [].concat(R.intro) : []), ...(frag ? [{ ...frag, only: undefined }] : [{ who: 'radio', en: '…all survivors… the Mufti… Baitul Mukarram… the train…', bn: '…সব বেঁচে থাকা মানুষ… মুফতি সাহেব… বায়তুল মোকাররম… ট্রেন…' }]), ...(R.after || [])];
      play({ lines, i: 0, t: 1, then: () => setBeat(BEAT.MUFTI) });
    }
  }
  // E near Rahim / the mosque / the train: the story's own interactions first (returns true when handled)
  function interact() {
    const s = st(); if (!s) return false;
    const P = ctx.player, f = ctx.stall(), nearRahim = Math.hypot(ctx.rahim().x - P.x, ctx.rahim().z - P.z) < 3.5;
    if (s.beat === BEAT.DAY1 && nearRahim) {
      const want = [['feed_rahim', { food: 2 }], ['rahims_hand', { med: 1 }], ['rahims_radio', { scrap: 2 }]].find(([id]) => { const p = JOINT.find(q => q.id === id); return !done(id) && needed(p) && mine(p); });
      if (!want) { ctx.talk(ctx.whoName('rahim'), L(T().RAHIM_WAIT, { en: 'Light the fires and bring a rickshaw. Then we listen to the radio.', bn: 'আগুন জ্বালাও, একটা রিকশা আনো। তারপর রেডিও শুনুম।' })); return true; }
      const [id, need] = want;
      if (!ctx.consume(need)) { ctx.say(pick('You need ', 'লাগবে: ') + ctx.listItems(need)); return true; }
      setTask(id); ctx.sfx('pick');
      const J = ((T().JOINT_TASK || {}).parts || []).find(j => j.id === id);
      if (J && J.done) { const sp = J.done.speaker || J.speaker; if (sp && sp !== 'narrator') ctx.talk(nameOf(sp), pick(J.done.en, J.done.bn)); else ctx.say(pick(J.done.en, J.done.bn)); } else ctx.say(pick('Done.', 'হয়ে গেছে।'));
      return true;
    }
    if (s.beat === BEAT.MUFTI) return muftiInteract();
    if (s.beat >= BEAT.DROPOFF && s.beat <= BEAT.SIGNALS) return districtInteract();
    if (s.beat === BEAT.RIVER) return riverInteract();
    return false;
  }
  // ---- beat 5: the Mufti
  const step = () => st().mufti || 'to_mosque';
  const nextStep = () => { const s = st(), i = MUFTI_STEPS.indexOf(step()); s.mufti = MUFTI_STEPS[Math.min(MUFTI_STEPS.length - 1, i + 1)]; if (ctx.coop()) ctx.net.task('m_' + s.mufti, true); ctx.onStep?.(s.mufti); stepLines(s.mufti); };
  // scene 3.2 (TRAIN cues) and 3.3 (FIRST_AZAN.ask): what the friends say as each rescue step begins, on every screen
  const STEP_CUES = { doors: ['dusk', 'doors'], hold: ['found', 'treat', 'petni', 'walkway'], drive_train: ['cab', 'depart'] };
  function stepLines(k) {
    if (!once('step_' + k)) return;
    const TL = (T().TRAIN || {}).lines || [];
    if (k === 'doors') sayLine(T().DUSK);
    if (STEP_CUES[k]) queueLines(STEP_CUES[k].flatMap(c => TL.filter(l => l.cue === c)));
    if (k === 'generator') sayLine((T().FIRST_AZAN || {}).ask);
  }
  function muftiUpdate(dt) {
    const P = ctx.player, M = ctx.mosque, tr0 = ctx.train, tr = tr0 && tr0.pos() ? tr0 : null; // (the train appears a moment after beat 5 starts)
    const st5 = step();
    if (st5 === 'to_mosque' && Math.hypot(M.door.x - P.x, M.door.z - P.z) < 45) nextStep();
    if ((!ctx.coop() || ctx.net.isHost) && tr && ((st5 === 'doors' && skipped('nowshad')) || (st5 === 'treat' && skipped('shihab')))) { if (st5 === 'doors') tr.forceDoors(); nextStep(); }
    if (st5 === 'find_train' && tr && Math.hypot(tr.pos().x - P.x, tr.pos().z - P.z) < 40) { nextStep(); ctx.setTime(Math.max(ctx.game.t, 18.3)); }
    if (st5 === 'hold') { const s = st(); s.holdT = (s.holdT || 45) - dt; if ((ctx.waveT = (ctx.waveT || 0) - dt) <= 0) { ctx.waveT = 9; ctx.spawnWave(tr ? tr.pos() : P, 3); } if (s.holdT <= 0) { nextStep(); ctx.say(L(T().HELD, { en: 'They fall back. Get the Mufti out: drive the train to Motijheel.', bn: 'ওরা পিছিয়ে গেছে। মুফতি সাহেবকে বের করুন: ট্রেন চালিয়ে মতিঝিল নিয়ে যান।' })); } }
    if (st5 === 'drive_train' && tr && tr.arrived()) { nextStep(); ctx.muftiWalkTo(M.door); }
    if (st5 === 'to_mosque2' && Math.hypot(M.door.x - P.x, M.door.z - P.z) < 30) nextStep();
    if (st5 === 'isha' && ctx.game.t >= 19.99 && !fl('mufti') && (!ctx.coop() || ctx.net.isHost)) setFlag('mufti', true);
    if (fl('mufti') && once('isha')) { // scene 3.3 on every friend's screen: the azan (a real recording), then the Mufti
      const A = T().FIRST_AZAN || {}, lines = [...[].concat(A.azan || []), ...[].concat(A.after || []), ...[].concat(A.revival || [])];
      if (!lines.some(l => l.audio === 'azan:isha')) ctx.fx.azan?.('isha');
      play({ lines: lines.length ? lines : [{ who: 'mufti', en: 'Whoever falls will return here at the azan, inshallah. But no azan can bring back one who answers.', bn: 'কেউ পড়ে গেলে আজানের সময় এখানে ফিরে আসবে, ইনশাআল্লাহ। কিন্তু যে সাড়া দেয়, তাকে কোনো আজান ফেরাতে পারে না।' }], i: 0, t: 2, local: true });
    }
  }
  // the Mufti's note by the mihrab (scene 3.1): whoever finds it, every friend sees the card and hears the scene
  function noteRead() {
    const Mo = T().MOSQUE || {}, N = Mo.note;
    ctx.card(N && N.title ? L(N.title) : pick('A note by the mihrab', 'মিহরাবের পাশে একটা চিরকুট'), N ? L(N.text || N) : pick('Going to help the people stuck on the metro. Abdul Hakim.', 'মেট্রোতে আটকে পড়া মানুষদের সাহায্যে যাচ্ছি। আব্দুল হাকিম।'), '');
    const Ls = [...((Mo.lines && Mo.lines.length ? Mo.lines : (T().MUFTI || {}).search) || []), ...(Mo.located || [])]; // the note, the recitation on the radio, then where the train is
    if (Ls.length) queueLines(Ls);
  }
  function muftiInteract() {
    const P = ctx.player, M = ctx.mosque, tr0 = ctx.train, tr = tr0 && tr0.pos() ? tr0 : null, st5 = step();
    const near = (q, r = 3) => q && Math.hypot(q.x - P.x, q.z - P.z) < r && Math.abs((q.y || P.y) - P.y) < 2.5;
    if (st5 === 'note' && near(M.mihrab, 4)) { noteRead(); nextStep(); return true; }
    if (st5 === 'doors' && tr && near(tr.door(), 3.5)) { if (!mine({ role: 'nowshad' })) { ctx.say(pick('Nowshad knows how to force these doors.', 'এই দরজা নওশাদ খুলতে জানে।')); return true; } if (!ctx.consume({ scrap: 1 })) { ctx.say(pick('Forcing the doors needs 1 scrap.', 'দরজা খুলতে ১টি স্ক্র্যাপ লাগবে।')); return true; } tr.forceDoors(); ctx.sfx('crash'); nextStep(); return true; }
    if (st5 === 'treat' && near(ctx.mufti(), 2.5)) { if (!mine({ role: 'shihab' })) { ctx.say(pick('Shihab should look at him.', 'শিহাব ওনাকে দেখুক।')); return true; } if (!ctx.consume({ water: 1, med: 1 })) { ctx.say(pick('He needs 1 water and 1 medkit.', 'ওনার ১টি পানি আর ১টি মেডকিট লাগবে।')); return true; } nextStep(); return true; } // (the treat and walkway lines: stepLines('hold'))
    if (st5 === 'drive_train' && tr && near(tr.cab(), 3)) { if (!ctx.mayDrive('train')) { ctx.say(pick('Only Asif can drive the train.', 'ট্রেন শুধু আসিফ চালাতে পারে।')); return true; } tr.enterCab(); return true; }
    if (st5 === 'generator' && near(M.generator, 3)) { if (!ctx.consume({ fuel: 1 })) { ctx.say(pick('The generator needs 1 fuel can.', 'জেনারেটরে ১টি জ্বালানির ক্যান লাগবে।')); return true; } nextStep(); ctx.sfx('pick'); sayLine(((T().MUFTI || {}).generator || {}).done, { en: 'The generator coughs and runs. The mosque\'s lights come on.', bn: 'জেনারেটর কেশে উঠে চলতে শুরু করে। মসজিদের আলো জ্বলে ওঠে।' }); return true; }
    if (st5 === 'wudu' && near(M.pool, 5)) { if (!ctx.consume({ water: 2 })) { ctx.say(pick('Wudu needs 2 water.', 'অজুর জন্য ২টি পানি লাগবে।')); return true; } nextStep(); sayLine(((T().MUFTI || {}).wudu || {}).done, { en: 'The Mufti makes wudu. At Isha, he will call the azan.', bn: 'মুফতি সাহেব অজু করছেন। ইশার সময় তিনি আজান দেবেন।' }); return true; }
    return false;
  }
  function muftiObjective() {
    const M = ctx.mosque, tr0 = ctx.train, tr = tr0 && tr0.pos() ? tr0 : null, O = T().MUFTI_OBJ || {}, o = (k, en, bn, at) => ({ text: O[k] ? pick(O[k].en, O[k].bn) : pick(en, bn), x: at.x, z: at.z });
    switch (step()) {
      case 'to_mosque': return o('to_mosque', 'Go to Baitul Mukarram with the team (Asif drives)', 'দলের সাথে বায়তুল মোকাররমে যান (আসিফ চালাবে)', M.door);
      case 'note': return o('note', 'Search the prayer hall: by the mihrab (E)', 'নামাজের ঘরে খুঁজুন: মিহরাবের পাশে (E)', M.mihrab);
      case 'find_train': return o('find_train', 'Find the stalled train on the Line 6 viaduct, between Bangladesh Secretariat and Motijheel', 'লাইন ৬-এর ভায়াডাক্টে আটকে থাকা ট্রেনটি খুঁজুন: বাংলাদেশ সচিবালয় আর মতিঝিলের মাঝে', tr ? tr.pos() : M.door);
      case 'doors': return o('doors', 'Force the jammed doors (Nowshad, 1 scrap, E)', 'আটকে যাওয়া দরজা খুলুন (নওশাদ, ১ স্ক্র্যাপ, E)', tr ? tr.door() : M.door);
      case 'treat': return o('treat', 'Treat the Mufti (Shihab: 1 water, 1 medkit, E)', 'মুফতি সাহেবের চিকিৎসা (শিহাব: ১ পানি, ১ মেডকিট, E)', ctx.mufti() || M.door);
      case 'hold': return o('hold', 'Hold the walkway until they fall back', 'ওরা না পিছানো পর্যন্ত হাঁটার পথ আটকে রাখুন', tr ? tr.pos() : M.door);
      case 'drive_train': return o('drive_train', 'Drive the train to Motijheel (Asif, front cab, E)', 'ট্রেন চালিয়ে মতিঝিল নিন (আসিফ, সামনের কেবিন, E)', tr ? tr.cab() : M.door);
      case 'to_mosque2': return o('to_mosque2', 'Bring the Mufti back to Baitul Mukarram', 'মুফতি সাহেবকে বায়তুল মোকাররমে ফিরিয়ে আনুন', M.door);
      case 'generator': return o('generator', 'Start the mosque generator (1 fuel can, E)', 'মসজিদের জেনারেটর চালু করুন (১ জ্বালানির ক্যান, E)', M.generator);
      case 'wudu': return o('wudu', 'Water for wudu at the pool (2 water, E)', 'হাউজে অজুর পানি (২ পানি, E)', M.pool);
      default: return o('isha', 'Stay in the mosque until the Isha azan (20:00)', 'ইশার আজান (২০:০০) পর্যন্ত মসজিদে থাকুন', M.door);
    }
  }
  // the day waits for the team (solo, or the co-op host's room clock)
  function clockHold() {
    { const h2 = clockHold2() ?? clockHold3() ?? clockHold4(); if (h2 != null) return h2; }
    const s = st(); if (!s || ctx.game.day !== 1) return null;
    if (s.beat === BEAT.DAY1) return HOLD.day1_task;
    if (s.beat === BEAT.MUFTI) { const i = MUFTI_STEPS.indexOf(step()); if (i < MUFTI_STEPS.indexOf('drive_train')) return i >= MUFTI_STEPS.indexOf('find_train') ? HOLD.day1_train : 16.5; if (step() !== 'isha') return HOLD.day1_isha; }
    return null;
  }
  // the last night waits for the pickup run, Lalbagh and the tunnel: day 5 stops at 04:00 until the friends reach the ghat
  function clockHold4() { const s = st(); return s && s.beat >= BEAT.PICKUP && s.beat < BEAT.GHAT && ctx.game.day >= 5 ? 4.0 : null; }
  function clockHold3() { const s = st(); return s && s.beat === BEAT.RIVER && !s.engineRestarted ? 4.4 : null; } // the river stays dark until the engine runs again
  function clockHold2() { const s = st(); if (!s || s.beat < BEAT.APART || s.beat > BEAT.SIGNALS || ctx.game.day < 4) return null; return (gateOk('signal') && gateOk('lanes') && fl('signal')) ? null : 16.95; }
  // revival (WP3): after the Mufti's first azan the dead come back in the prayer hall at the next azan; before it, and on
  // the final night, death is final
  const revivalOn = () => !!fl('mufti') && (st().beat || 0) < BEAT.RIVER;
  function nextAzan(t) { for (const a of AZAN_TIMES) if (a > t + 0.01) return a; return AZAN_TIMES[0] + 24; }

  async function dawnTwo() {
    if (ctx.pov?.sleep && once('sleep2')) await ctx.pov.sleep();
    await partCard(BEAT.DROPOFF);
    if (ctx.pov?.wake) await ctx.pov.wake();
    const S0 = ((T().DROPOFF || {}).stops || []).find(q => q.id === 'mosque'); if (S0 && once('drop_mosque')) queueLines(S0.lines);
  }
  // ---------------------------------------------------------------- days 2-4: drop-off, districts, choices
  const ownerOf = id => TASK_OWNER[id];
  const mineTask = id => !skipped(ownerOf(id)) && mine({ role: ownerOf(id) });
  const gateOk = id => done(id) || skipped(ownerOf(id)); // the pickup's gates (the signal, the lanterns)
  const DT = id => (T().DISTRICT_TASKS || []).find(d => d.id === id);
  const myDistrict = () => DISTRICTS[myRole()] || DISTRICTS.asif;
  let dazed = [], petniKills = 0;
  function dropoffUpdate() {
    const s = st(), P = ctx.player, me = myRole() || 'asif', D = myDistrict();
    if (!done('dropped_' + me) && Math.hypot(D.pin.x - P.x, D.pin.z - P.z) < 70 && !ctx.inVehicle()) { setTask('dropped_' + me); sayLine((T().DROPOFF || {}).unlocked, { en: 'Your district is open. Your tasks are on the map.', bn: 'আপনার এলাকা খুলে গেছে। কাজগুলো ম্যাপে আছে।' }); }
    if ((!ctx.coop() || ctx.net.isHost) && (ctx.coop() ? roomRoles().filter(r => !skipped(r)) : [me]).every(r => done('dropped_' + r))) setBeat(BEAT.APART);
  }
  function districtUpdate(dt) {
    const s = st(), P = ctx.player;
    { // scene 4.2: each friend's mentor speaks when they arrive (Mueen's is Rahim, on the radio once the stadium is lit)
      const me = myRole(), mid = me && (ctx.CAST[me] || {}).mentor, M = (T().MENTORS || {})[mid];
      if (M && mid !== 'rahim' && done('dropped_' + me)) { const n = ctx.npc(mid); if (n && Math.hypot(n.x - P.x, n.z - P.z) < 14 && once('mentor_' + mid)) queueLines(M.lines); }
      if (M && mid === 'rahim' && done('stadium') && once('mentor_rahim')) queueLines(M.lines);
    }
    if (ctx.game.day === 2 && ctx.game.t >= 22 && s.beat === BEAT.APART && once('nightAlone')) queueLines(((T().FIRST_NIGHT_ALONE || {}).lines) || []); // scene 4.4
    // lanterns: a fire barrel within 6 m of each spot
    if (!done('lanes') && !skipped('asif') && LANTERNS.every(l => ctx.barrelsNear(l.x, l.z, LANTERN_R) >= 1)) setTask('lanes');
    if (!done('fuel') && mineTask('fuel') && ctx.inv.fuel >= 3) setTask('fuel');
    if (!done('petni') && ctx.petniKills() >= 2 && ctx.game.t < 24) setTask('petni');
    // the half-answered follow the one who led them; at a fire they are safe
    for (const d of dazed) { if (d.follow) ctx.npcFollow(d, P); }
    if (!done('halfanswered') && dazed.length && dazed.every(d => ctx.barrelsNear(d.x, d.z, 7) >= 1)) { setTask('halfanswered'); setFlag('halfanswered', true); }
    // the two signals, day 3 at 21:00
    if (s.beat === BEAT.APART && ctx.game.day === 3 && ctx.game.t >= 21 && (!ctx.coop() || ctx.net.isHost)) setBeat(BEAT.SIGNALS);
    // day 4, 17:00: the pickup (needs the signal and the lanterns; the day waits for them)
    if ((!ctx.coop() || ctx.net.isHost) && ctx.game.day >= 4 && ctx.game.t >= 17 && gateOk('signal') && gateOk('lanes') && fl('signal')) setBeat(BEAT.PICKUP);
  }
  function signalsNine() { // scene 5.2: both signals at once; Saadad hears the crackle and works out where the second comes from
    const S9 = T().SIGNALS_NINE || {}, lines = S9.lines && S9.lines.length ? S9.lines : [...[].concat(S9.arrive || []), ...[].concat(S9.real || []), ...[].concat(S9.fake || []), ...(S9.realise || []), ...(S9.plan || [])];
    if (once('signals')) play({ lines, i: 0, t: 1, then: () => setFlag('signal', 'real') });
  }
  function askSignals() {
    const C = (T().CHOICES || {}).signals || {}, fuel = fl('fuel') || done('fuel');
    const sig = (o, at) => o ? L(o.label) + ': ' + L(o[at] || o.text || o.at7) + (o.direction ? ' (' + L(o.direction) + ')' : '') : '';
    if (C.real) C.real.labelText = sig(C.real, fuel ? 'at5' : 'at7'); if (C.fake) C.fake.labelText = sig(C.fake, 'text');
    const askNow = () => ctx.choice(pick('Two signals', 'দুটি সংকেত'), L(C.prompt, { en: 'Two Morse signals at once. One from the south-west, by the river: Lalbagh, the launch at dawn. One from Dhanmondi: an empty ghat upriver. Which do you trust?', bn: 'একসাথে দুটি মোর্স সংকেত। একটা দক্ষিণ-পশ্চিমে নদীর দিক থেকে: লালবাগ, ভোরে লঞ্চ। আরেকটা ধানমন্ডি থেকে: উজানে একটা ফাঁকা ঘাট। কোনটা বিশ্বাস করবেন?' }), [
      { label: C.real && C.real.labelText || pick('The river signal (south-west)', 'নদীর সংকেত (দক্ষিণ-পশ্চিম)'), fn: () => { setFlag('signal', 'real'); ctx.say(pick('The meeting point is Lalbagh. The launch leaves at dawn.', 'দেখা হবে লালবাগে। লঞ্চ ছাড়বে ভোরে।')); } },
      { label: C.fake && C.fake.labelText || pick('The Dhanmondi signal', 'ধানমন্ডির সংকেত'), fn: () => { setFlag('signal', 'fake'); ctx.say(pick('The meeting point is the ghat upriver.', 'দেখা হবে উজানের ঘাটে।')); } },
    ]);
    if (C.intro && C.intro.length) play({ lines: C.intro, i: 0, t: 0.5, then: askNow, local: true }); else askNow();
  }
  // E: mentor quests, the relay, the stadium, the dazed, Imran's broadcast
  function districtInteract() {
    const s = st(), P = ctx.player, near = (q, r) => q && Math.hypot(q.x - P.x, q.z - P.z) < r;
    const n = ctx.nearNpc(3.5);
    if (n && MENTOR_TASK[n.id]) return mentorTalk(n, MENTOR_TASK[n.id]);
    if (!done('relay') && mineTask('relay') && near(SPOTS.relay, 25) && P.y > 4) { if (!ctx.consume({ scrap: 2 })) { ctx.say(pick('Rigging the relay antenna needs 2 scrap.', 'রিলে অ্যান্টেনা লাগাতে ২টি স্ক্র্যাপ লাগবে।')); return true; } setTask('relay'); setFlag('relay', true); return true; } // (RELAY's lines: taskLines)
    if (!done('stadium') && mineTask('stadium') && near(SPOTS.stadium, 12)) { if (!ctx.consume({ fuel: 1 })) { ctx.say(pick('The floodlight generator needs 1 fuel can.', 'ফ্লাডলাইটের জেনারেটরে ১টি জ্বালানির ক্যান লাগবে।')); return true; } setTask('stadium'); setFlag('stadium', true); ctx.onStadium?.(); sayLine(DT('stadium')?.done, { en: 'The floodlights blaze over Mirpur. Nothing dark comes near them.', bn: 'মিরপুরের আকাশে ফ্লাডলাইট জ্বলে ওঠে। অন্ধকার কিছু কাছে আসে না।' }); return true; }
    for (const d of dazed) if (!d.follow && near(d, 2.5)) { d.follow = true; ctx.say(pick('They take your hand. Lead them to a fire.', 'ওরা আপনার হাত ধরে। ওদের আগুনের কাছে নিয়ে যান।')); return true; }
    return false;
  }
  function mentorTalk(n, id) {
    const s = st(), Q = ctx.QUESTS.find(q => q.npc === n.id); if (!Q) return false;
    if (done(id)) { ctx.talk(ctx.whoName(n.id), pick('We will be ready when the bus comes.', 'বাস এলে আমরা তৈরি থাকব।')); return true; }
    if (id === 'signal' && fl('imranAsked') === undefined && done('signal')) return true;
    s.accepted = s.accepted || {};
    if (!s.accepted[id]) { s.accepted[id] = true; ctx.talk(ctx.whoName(n.id), pick(Q.intro, Q.introBn)); if (id === 'peacock') ctx.placePeacock?.(); return true; }
    const ok = Q.need.bring === 'peacock' ? ctx.peacockBack(n) : Object.entries(Q.need).every(([k, v]) => (ctx.inv[k] || 0) >= v);
    if (!ok) { ctx.talk(ctx.whoName(n.id), Q.need.bring ? pick('My peacock rickshaw is still out there.', 'আমার ময়ূর রিকশা এখনো বাইরে।') : pick('I still need ', 'এখনো লাগবে: ') + ctx.listItems(Q.need)); return true; }
    if (!Q.need.bring) ctx.consume(Q.need);
    for (const [k, v] of Object.entries(Q.reward)) ctx.inv[k] = (ctx.inv[k] || 0) + v; ctx.renderInv();
    setTask(id); setFlag(MENTOR_FLAG[n.id] || 'mentor' + n.id, true); ctx.sfx('pick');
    ctx.talk(ctx.whoName(n.id), pick(Q.done, Q.doneBn));
    if (id === 'signal') setTimeout(() => {
      const C = (T().CHOICES || {}).imran || {};
      const opt = (o, fb) => o ? L(o.label, fb) + (o.desc ? ' — ' + L(o.desc) : '') : L(null, fb);
      const ask = () => ctx.choice(pick('Imran\'s broadcast', 'ইমরানের সম্প্রচার'), L(C.prompt, { en: 'Keep broadcasting? It could bring more survivors to the ghat, and more Nishi to the north.', bn: 'সম্প্রচার চালু রাখবেন? আরও মানুষ ঘাটে আসতে পারে, আবার উত্তরে নিশিও বাড়বে।' }), [
        { label: opt(C.on, { en: 'Keep it on', bn: 'চালু থাক' }), fn: () => { setFlag('imranOn', true); sayLine(C.on && C.on.outcome); } },
        { label: opt(C.off, { en: 'Switch it off', bn: 'বন্ধ করুন' }), fn: () => { setFlag('imranOn', false); sayLine(C.off && C.off.outcome); } },
      ]);
      if (C.intro && C.intro.length) play({ lines: C.intro, i: 0, t: 0.5, then: ask, local: true }); else ask();
    }, 4000);
    return true;
  }
  function spawnDazed() { // the two half-answered at the Mohammadpur embankment
    if (dazed.length || done('halfanswered')) return;
    for (let i = 0; i < 2; i++) { const d = ctx.addPerson(SPOTS.halfanswered.x + i * 3, SPOTS.halfanswered.z + i * 2); if (d) { d.follow = false; dazed.push(d); } }
  }
  function districtObjective() {
    const me = myRole() || 'asif', D = myDistrict(), s = st();
    if (s.beat === BEAT.DROPOFF) {
      if (me === 'asif' && ctx.coop() && ctx.inVehicle()) { const next = DROP_ORDER.find(r => r !== 'asif' && roomRoles().includes(r) && !skipped(r) && !done('dropped_' + r)); if (next) { const N = DISTRICTS[next]; return { text: tpl(pick('Drive {who} to {place}', '{who}-কে {place} পৌঁছে দিন'), { who: ctx.whoName(next), place: pick(N.name[0], N.name[1]) }), x: N.pin.x, z: N.pin.z }; } }
      if (!done('dropped_' + me)) return { text: tpl(pick('Go to your district: {place}', 'নিজের এলাকায় যান: {place}'), { place: pick(D.name[0], D.name[1]) }), x: D.pin.x, z: D.pin.z };
      return { text: pick('Wait for the others to reach their districts', 'বাকিরা নিজের এলাকায় পৌঁছানো পর্যন্ত অপেক্ষা করুন'), x: D.pin.x, z: D.pin.z };
    }
    if (s.beat === BEAT.SIGNALS && !fl('signal')) return { text: pick('Listen to the two signals (21:00)', 'দুটি সংকেত শুনুন (২১:০০)'), x: ctx.player.x, z: ctx.player.z };
    // my next undone task (or any undone gate when its owner is absent)
    const list = Object.keys(TASK_OWNER).filter(id => !done(id) && mineTask(id));
    const pri = ['signal', 'lanes', ...list].find(id => list.includes(id));
    if (!pri) return { text: pick('Hold out until day 4, 17:00: the pickup bus', '৪র্থ দিনের ১৭:০০ পর্যন্ত টিকে থাকুন: বাস আসবে'), x: D.pin.x, z: D.pin.z };
    const d = DT(pri), at = taskPos(pri);
    const nLit = LANTERNS.filter(l => ctx.barrelsNear(l.x, l.z, LANTERN_R)).length;
    return { text: (d && d.objective ? pick(d.objective.en, d.objective.bn) : pri).replace('{n}', ctx.digits(nLit)), x: at.x, z: at.z };
  }
  function taskPos(id) {
    const npc = Object.entries(MENTOR_TASK).find(([, t]) => t === id);
    if (npc) { const n = ctx.npc(npc[0]); if (id === 'peacock' && st().accepted && st().accepted.peacock && !ctx.peacockBack(n)) return ctx.peacockPos(); return n; }
    if (id === 'lanes') return LANTERNS.find(l => ctx.barrelsNear(l.x, l.z, LANTERN_R) < 1) || LANTERNS[0];
    if (id === 'halfanswered') return dazed[0] || SPOTS.halfanswered;
    if (id === 'fuel' || id === 'petni') return myDistrict().pin;
    return SPOTS[id] || myDistrict().pin;
  }

  // ---------------------------------------------------------------- day 4: the pickup run, Lalbagh
  const stopPos = S0 => S0.stall ? ctx.stall() : S0;
  const npcComes = id => id === 'rahim' ? !fl('rahimLeft') : id === 'mufti' ? !!fl('mufti') : id === 'dazed' ? !!fl('halfanswered') : !!fl(MENTOR_FLAG[id]);
  function pickupStart() {
    const s = st(); s.stop = 0;
    for (const S0 of PICKUP_STOPS) for (const id of S0.npcs) if (npcComes(id) && id !== 'rahim' && id !== 'dazed') ctx.moveNpc?.(id, S0.x + 3, S0.z + 3);
    if (!ctx.coop() || myRole() === 'asif' || !roomRoles().includes('asif')) { const v = ctx.parkCarNear(ctx.player.x, ctx.player.z, 0xb8322a, 'bus'); if (v) s.bus = v.id; }
    sayLine((T().PICKUP || {}).start, { en: 'Day 4, 17:00. Asif takes a bus across the city to bring everyone together.', bn: '৪র্থ দিন, ১৭:০০। সবাইকে এক করতে আসিফ একটা বাস নিয়ে শহর পাড়ি দেয়।' });
  }
  function pickupUpdate() {
    const s = st(), S0 = PICKUP_STOPS[s.stop || 0]; if (!S0) return;
    if (ctx.game.t >= 18.25 && once('nightfall')) sayLine((T().PICKUP || {}).nightfall);
    if (S0.players.length && S0.players.every(skipped) && !S0.npcs.some(npcComes) && !S0.final && !S0.stall) { s.stop = (s.stop || 0) + 1; return; }
    const bus = ctx.busPose(); if (!bus) return; // the driven bus (this player's or a teammate's)
    const at = stopPos(S0);
    if (Math.hypot(at.x - bus.x, at.z - bus.z) > (S0.final ? 90 : 30) || Math.abs(bus.speed) > 1.5) return; // Lalbagh: Old Dhaka's lanes are tight for a bus in the half-size city, so anywhere near will do
    if (S0.final) { ctx.unseatAll?.(at); if (!ctx.coop() || ctx.net.isHost) setBeat(BEAT.LALBAGH); return; }
    if (S0.key === 'dhanmondi' && npcComes('rahim')) {
      // the driver decides (Asif, or whoever drives when he is not in the room); the answer is a shared flag, so every
      // tab moves on together: rahimTaken boards him, rahimLeft drives on without him
      if (fl('rahimTaken')) { boardStop(S0); return; }
      if (!s.rahimAsked && pickupDriver()) {
        s.rahimAsked = true; const C = (T().CHOICES || {}).leaveRahim || {};
        ctx.choice(L(C.title, { en: 'Rahim Chacha', bn: 'রহিম চাচা' }), L(C.prompt, { en: 'He is waiting by his fire. Do you take him?', bn: 'উনি আগুনের পাশে অপেক্ষা করছেন। ওনাকে নেবেন?' }), [
          { label: L(C.take, { en: 'Take him', bn: 'ওনাকে নিন' }), fn: () => setFlag('rahimTaken', true) },
          { label: L(C.leave, { en: 'Leave him behind', bn: 'ওনাকে রেখে যান' }), fn: () => setFlag('rahimLeft', true) },
        ]);
      }
      return; // waiting for the driver's answer
    }
    if (S0.key === 'dhanmondi' && fl('rahimLeft') && !s.rahimSkipped) { s.rahimSkipped = true; s.stop = (s.stop || 0) + 1; return; }
    boardStop(S0);
  }
  function boardStop(S0) {
    const s = st();
    for (const id of S0.npcs) if (npcComes(id)) { if (id === 'dazed') { for (const d of dazed) ctx.seatPerson?.(d); } else ctx.seatNpc?.(id); }
    const P = (T().PICKUP || {}).stops; const line = Array.isArray(P) ? P.find(p => p.id === S0.key || p.key === S0.key) : P && P[S0.key];
    if (line && Array.isArray(line.lines) && line.lines.length) queueLines([...line.lines, ...(S0.key === 'dhanmondi' ? [].concat((T().PICKUP || {}).whisper || []) : [])]);
    else if (line && (line.line || line.en)) sayLine(line.line || line); else ctx.say(tpl(pick('{place}: everyone aboard.', '{place}: সবাই উঠলেন।'), { place: pick(S0.name[0], S0.name[1]) }));
    s.stop = (s.stop || 0) + 1;
  }
  const pickupDriver = () => !ctx.coop() || myRole() === 'asif' || !roomRoles().includes('asif');
  function pickupObjective() {
    const s = st(), S0 = PICKUP_STOPS[s.stop || 0] || PICKUP_STOPS[PICKUP_STOPS.length - 1], at = stopPos(S0), me = myRole();
    const driver = !ctx.coop() || me === 'asif' || !roomRoles().includes('asif');
    if (driver) return { text: tpl(pick('Drive the bus: {place}', 'বাস চালান: {place}'), { place: pick(S0.name[0], S0.name[1]) }) + ` (${ctx.digits((s.stop || 0) + 1)}/${ctx.digits(PICKUP_STOPS.length)})`, x: at.x, z: at.z };
    const myStop = PICKUP_STOPS.find(p => p.players.includes(me)) || PICKUP_STOPS[0];
    return ctx.inVehicle() ? { text: pick('Ride the bus to Lalbagh', 'বাসে চড়ে লালবাগ যান'), x: -519.5, z: 1713.5 } : { text: tpl(pick('Wait for the bus at {place} and get on (F, G)', '{place}-এ বাসের জন্য অপেক্ষা করুন, তারপর উঠুন (F, G)'), { place: pick(myStop.name[0], myStop.name[1]) }), x: myStop.x, z: myStop.z };
  }
  function lalbaghStart() {
    const A = T().AYESHA || {}, lines = [...(A.welcome ? [].concat(A.welcome) : []), ...(A.reveal || []), ...(A.clue ? [].concat(A.clue) : [])];
    play({ lines: lines.length ? lines : [{ who: 'ayesha', en: 'There is a tunnel under the fort. It reaches the river. Follow me, and touch no one you meet down there.', bn: 'কেল্লার নিচে একটা সুড়ঙ্গ আছে। নদী পর্যন্ত গেছে। আমার পেছনে আসো, নিচে কাউকে ছুঁয়ো না।' }], i: 0, t: 1, then: () => { const s2 = st(); if (s2) s2.cellarOpen = true; ctx.ayeshaToCellar?.(); ctx.say?.(pick('Ayesha lifts the trapdoor by the tandoor. Steps go down into lamplight.', 'তন্দুরের পাশের মেঝের দরজাটা আয়েশা আপা তুলে ধরেন। নিচে আলো, সিঁড়ি নেমে গেছে।')); }, local: true }); // every friend goes down, not only the host
  }

  function tunnelCue(cue) { const TL = (T().TUNNEL || {}).lines || []; if (once('tunnel_' + cue)) queueLines(TL.filter(l => l.cue === cue)); }
  // ---------------------------------------------------------------- the ghat, the river, first light (WP8)
  let riverT = -1, ghatWave = 0, engineHold = 0;
  const hornAt = () => fl('fuel') || done('fuel') ? 5 : 7;
  function ghatStart() { const G = T().GHAT || {}, fuel = fl('fuel') || done('fuel'); ghatWaves = 0; queueLines([...[].concat(G.start || []), ...[].concat((fuel ? G.fuel : G.noFuel) || [])]); }
  let ghatWaves = 0;
  function ghatUpdate(dt) {
    const s = st(), g = ctx.game, gate = ctx.launchGate();
    if ((ghatWave -= dt) <= 0 && (!ctx.coop() || ctx.net.isHost)) { ghatWave = 22; ghatWaves++; ctx.spawnWave(gate, 3); if (ghatWaves === 2) ctx.spawnNishiAt?.('daanob', gate.x + 24, gate.z + 10); }
    if ((ghatWaves >= 2 || (s.ghatT = (s.ghatT || 0) + dt) > 44) && once('daanob')) sayLine((T().GHAT || {}).daanob); // "move when it raises its arms"
    const ready = g.t >= hornAt() && g.t < 12;
    if (ready && !s.horn) { s.horn = true; const G = T().GHAT || {}; if (!G.hornStage) ctx.fx.horn?.(); queueLines([...[].concat(G.hornStage || []), ...[].concat(G.horn || [{ who: 'asif', en: 'Everyone aboard! MV Bhorer Alo, last trip!', bn: 'সবাই ওঠ! এমভি ভোরের আলো, শেষ ট্রিপ!' }])]); }
    if (s.horn && (!ctx.coop() || ctx.net.isHost) && ctx.allAboard()) { ctx.boardNpcs?.(); setBeat(BEAT.RIVER); }
  }
  function ghatObjective() {
    const s = st(), gate = ctx.launchGate(), h = hornAt();
    return s.horn ? { text: pick('Board MV Bhorer Alo!', 'এমভি ভোরের আলোতে উঠুন!'), x: gate.x, z: gate.z }
      : { text: tpl(pick('Hold the ghat with fire until the launch\'s horn ({h}:00)', 'লঞ্চের হর্ন ({h}:০০) পর্যন্ত আগুন দিয়ে ঘাট আগলে রাখুন'), { h: ctx.digits(String(h).padStart(2, '0')) }), x: gate.x, z: gate.z };
  }
  // the river: cue times in seconds after departure. 7.2 roles and the shore's calls; 7.3 Rahim's betrayal (or, if he was
  // left behind, his voice on the radio and the engine keeps running); 9.1 the last fight; 9.2 the deck overrun
  function riverStart() { riverT = 0; ctx.setTime(4.4); ctx.launch?.depart?.(); const R = T().RIVER || {}; queueLines([].concat(R.start || [{ who: 'saadad', en: 'The searchlight\'s mine. Mueen, the stern. Nowshad, the engine room.', bn: 'সার্চলাইট আমার। মুঈন পেছনের ডেক। নওশাদ ইঞ্জিন রুম।' }])); }
  const LF = cue => (((T().LAST_FIGHT || {}).lines) || []).filter(l => l.cue === cue);
  function riverUpdate(dt) {
    const s = st(), t0 = riverT; riverT += dt; const at = x => t0 < x && riverT >= x, R = T().RIVER || {}, host = !ctx.coop() || ctx.net.isHost;
    const left = !!fl('rahimLeft');
    if (at(18)) { ctx.deckFoes?.(3); const C0 = [].concat(R.calls || [])[0]; if (!(C0 && ctx.hasVoice?.(C0.who, C0.bn))) for (const n of ctx.aboardNames()) ctx.fx.nameCall(n, 'mother', { fake: true }); queueLines([...[].concat(R.calls || []), ...(R.exchange || [])]); }
    if (at(40)) {
      if (!left) { ctx.rahimToStern?.(); play({ lines: ((T().BETRAYAL || {}).lines) || [], i: 0, t: 0.2, local: true, then: () => { ctx.rahimGone?.(); afterBetrayal(); } }); }
      else play({ lines: (((T().RAHIM_LEFT_RADIO || {}).river || {}).lines) || [], i: 0, t: 0.2, local: true, then: () => { s.engineRestarted = true; s.noCut = true; queueLines(LF('stern')); } }); // 7.4: the engine is not cut
    }
    if ((s.engineOff || s.noCut) && (ctx.deckWave -= dt) <= 0) { ctx.deckWave = 14; ctx.deckFoes?.(2); }
    // 9.2: the deck overrun (the lower deck full of them, or every friend down): Ayesha answers, then Babul, then Sumon
    if (host && (s.engineOff || s.noCut) && !s.answering && ((ctx.deckFoeCount?.() || 0) >= 7 || ctx.allDown())) {
      const who = ['ayesha', 'babul', 'sumon'].find(id => !fl('lost_' + id) && ctx.npcAboard?.(id));
      if (who) { s.answering = true; setFlag('lost_' + who, true); setTimeout(() => { s.answering = false; }, 15000); }
      else if (ctx.allDown()) { setFlag('overrun', true); setBeat(BEAT.FIRSTLIGHT); }
    }
    for (const id of ['ayesha', 'babul', 'sumon']) if (fl('lost_' + id) && once('answer_' + id)) answerFor(id);
    if (s.engineRestarted && !s.dawnRun) { s.dawnRun = true; ctx.setTime(5.3); }
    if (s.engineRestarted && ctx.game.t >= 5.95 && host) setBeat(BEAT.FIRSTLIGHT);
  }
  function afterBetrayal() { // Rahim is gone: the music comes back, the Nishi climb aboard, 9.1 begins
    const s = st(); s.engineOff = true; ctx.fx.silence(false); ctx.deckFoes?.(4);
    queueLines([...LF('take'), ...LF('stern')]);
  }
  function answerFor(id) { // 9.2: one of them walks to the stern rail and answers; the deck is clear for a while
    const A = T().AYESHA_SACRIFICE || {};
    ctx.npcToStern?.(id); ctx.clearDeckFoes?.();
    play({ lines: [].concat(A[id] || []), i: 0, t: 0.2, local: true, then: () => ctx.npcGone?.(id) }, true);
  }
  // E on the launch: the engine (Nowshad holds it 6 s) and the wheel (Asif)
  function riverInteract(holding) {
    const s = st(), P = ctx.player, Lc = ctx.launch; if (!s.engineOff || s.engineRestarted || !Lc || !Lc.posts) return false;
    const near = (q, r) => q && Math.hypot(q.x - P.x, q.z - P.z) < r && Math.abs((q.y || 0) - P.y) < 2.5;
    if (near(Lc.posts.engine, 3)) { if (!mine({ role: 'nowshad' })) { ctx.say(pick('Nowshad knows this engine.', 'এই ইঞ্জিন নওশাদ চেনে।')); return true; } engineHold += 1; if (engineHold === 1) queueLines(LF('engineStart')); ctx.say(tpl(pick('Restarting the engine… {n}/6', 'ইঞ্জিন চালু হচ্ছে… {n}/৬'), { n: ctx.digits(Math.min(6, engineHold)) })); if (engineHold >= 6) { s.engineRestarted = true; Lc.setEngine?.(true); Lc.setSearchlight?.(true); setFlag('engine', true); setTask('engine_restarted'); queueLines([...LF('engineDone'), ...LF('clear')]); } return true; }
    if (near(Lc.posts.wheel, 3)) { if (!ctx.mayDrive('launch')) { ctx.say(pick('Asif takes the wheel.', 'হাল ধরবে আসিফ।')); return true; } s.atWheel = !s.atWheel; ctx.say(s.atWheel ? pick('You hold the wheel: A / D to steer away from the bank. E to let go.', 'আপনি হাল ধরেছেন: পাড় থেকে সরাতে A / D। ছাড়তে E।') : pick('You let go of the wheel.', 'হাল ছেড়ে দিলেন।')); return true; }
    return false;
  }
  function riverObjective() {
    const s = st(), Lc = ctx.launch, me = myRole();
    if (!s.engineOff) return { text: pick('Hold the deck', 'ডেক আগলে রাখুন'), x: ctx.player.x, z: ctx.player.z };
    if (!s.engineRestarted) { const p = Lc && Lc.posts; if (mine({ role: 'nowshad' }) && p) return { text: pick('Restart the engine (engine room, press E six times)', 'ইঞ্জিন চালু করুন (ইঞ্জিন রুম, ছয়বার E)'), x: p.engine.x, z: p.engine.z }; if (ctx.mayDrive('launch') && p) return { text: pick('Take the wheel and steer away from the bank (E)', 'হাল ধরে পাড় থেকে সরিয়ে নিন (E)'), x: p.wheel.x, z: p.wheel.z }; }
    return { text: pick('Hold the deck until first light', 'প্রথম আলো পর্যন্ত ডেক আগলে রাখুন'), x: ctx.player.x, z: ctx.player.z };
  }
  function firstLight() { // 9.3 the Mufti's Fajr azan on deck, then 9.4 the ending that came (the script's four)
    const s = st(); riverT = -1; ctx.fx.silence(false); ctx.clearDeckFoes?.();
    const lostNpc = ['ayesha', 'babul', 'sumon'].filter(id => fl('lost_' + id)), lostFriends = ctx.lostNames();
    const key = fl('overrun') && !ctx.anyAlive() ? 'alone' : (lostNpc.length + lostFriends.length > 1 || lostFriends.length) ? 'riverTakesMore' : lostNpc.length === 1 ? 'ayesha' : 'dawn';
    if (!ctx.coop() || ctx.net.isHost) setFlag('ending', key);
    const E = (T().ENDINGS || {})[key] || {}, lines = [].concat(E.lines || []).filter(l => l && (l.en || l.bn));
    const names = E.names === 'none' ? [] : [...lostNpc.map(id => nameOf(id)), ...(E.names === 'lost' ? lostFriends : [])];
    const F = (T().FAJR || {}).lines || [];
    if (!F.some(l => l.audio === 'azan:fajr')) ctx.fx.azan?.('fajr');
    // spoken before the card: the Fajr scene, the ending's own lines, then the Mufti reads each lost name
    const roleOf = n => Object.keys(ctx.CAST || {}).find(r => (ctx.CAST[r].name || []).includes(n));
    const said = new Set(lines.map(l => l.bn));
    const nameLines = E.names === 'none' ? [] : [...lostNpc, ...(E.names === 'lost' ? lostFriends.map(roleOf).filter(Boolean) : [])].map(id => {
      const t = E.nameTpl || ((T().ENDINGS || {}).firstLight || {}).name || { en: '{name}. May Allah keep them safe.', bn: '{name}। আল্লাহ তাঁকে হেফাজত করুন।' };
      return { who: 'mufti', en: t.en.replace('{name}', (T().SPEAKERS || {})[id]?.en || id), bn: t.bn.replace('{name}', bnName(id)) };
    }).filter(l => !said.has(l.bn));
    play({ lines: [...F, ...lines, ...nameLines], i: 0, t: 1, local: true, then: () => setTimeout(() => {
      ctx.ending(L(E.title, { en: 'Dawn on the Buriganga', bn: 'বুড়িগঙ্গার ভোর' }), lines.map(l => fill(pick(l.en, l.bn))).join('\n'), names, E.nameTpl ? { name: E.nameTpl } : (T().ENDINGS || {}).firstLight);
      setTimeout(() => { if (!ctx.coop() || ctx.net.isHost) setBeat(BEAT.CREDITS); }, 16000);
    }, 2500) }, true);
  }
  function afterCredits() { const A = T().AFTER_CREDITS || []; play({ lines: A.length ? A : [{ who: 'rahim', en: 'Is anyone there? The tea is ready.', bn: 'কেউ কি আছো? চা রেডি।' }], i: 0, t: 1.5, then: () => ctx.fx.radioCrackle?.() }); }

  // ---------------------------------------------------------------- per frame
  function update(dt) {
    const s = st(); if (!s) return;
    if (s.beat <= BEAT.ADDA) { prologueClock(dt); crowdUpdate(dt); ctx.fx.traffic(1); }
    else if (crowd.length) crowdUpdate(dt);
    if (s.beat === BEAT.JOURNEYS) { arrivalCheck(); if (myRole() === 'saadad' && !fl('saadadPicked') && ctx.inVehicle() && asifComing()) setFlag('saadadPicked', true); journeyLines(); }
    if (fl('rahimLeft') && s.beat >= BEAT.PICKUP && s.beat < BEAT.RIVER && once('leftRadio')) queueLines((((T().RAHIM_LEFT_RADIO || {}).bus || {}).lines) || []);
    if (s.beat === BEAT.ADDA && ctx.game.t >= FLASH_LATEST - 0.001 && !seq) setBeat(BEAT.FLASH);
    if (s.beat === BEAT.DAY1) jointUpdate();
    if (s.beat === BEAT.MUFTI) muftiUpdate(dt);
    if (s.beat === BEAT.MUFTI && fl('mufti') && ctx.game.day >= 2 && ctx.game.t >= 5 && (!ctx.coop() || ctx.net.isHost)) { ctx.fx.azan?.('fajr'); setBeat(BEAT.DROPOFF); }
    if (s.beat === BEAT.DROPOFF) dropoffUpdate();
    if (s.beat === BEAT.PICKUP) pickupUpdate();
    if (s.beat === BEAT.LALBAGH && s.cellarOpen && !ctx.tunnelExit?.() && ctx.nearCellar?.()) ctx.enterTunnel?.(); // down the cellar steps
    if (s.beat === BEAT.GHAT) ghatUpdate(dt);
    if (s.beat === BEAT.RIVER && riverT >= 0) riverUpdate(dt);
    if (s.beat >= BEAT.DROPOFF && s.beat <= BEAT.SIGNALS) { districtUpdate(dt); if (!skipped('shihab') && (myRole() === 'shihab' || !roomRoles().includes('shihab'))) spawnDazed(); }
    seqUpdate(dt); flashUpdate(dt);
  }
  function journeyLines() { // 0.2 in Asif's car (Asif and Shihab, then Saadad at the airport); 0.3 the group call, for everyone
    const s = st(), me = myRole(), C = (T().CAR || {}).lines || [], inCar = me === 'asif' || me === 'shihab' || me === 'saadad';
    if ((me === 'asif' || me === 'shihab') && ctx.inVehicle() && once('car')) queueLines(C.filter(l => l.cue === 'leaveKhilkhet'));
    if (inCar && fl('saadadPicked') && once('carAirport')) { s.pickedAt = s.clock; queueLines(C.filter(l => l.cue === 'airport')); }
    const ready = fl('saadadPicked') ? s.clock - (s.pickedAt ?? s.clock) > 35 : s.clock > (ctx.coop() && roomRoles().includes('saadad') && !skipped('saadad') ? 300 : 120);
    if (ready && once('groupCall')) queueLines(((T().GROUP_CALL || {}).lines) || []);
  }
  // the HUD objective while the story owns it (null: the classic quest objective)
  function objective() {
    const s = st(); if (!s) return null;
    const f = ctx.stall(), O = T().OBJECTIVES || {};
    if (s.beat <= BEAT.JOURNEYS) { // scene 0.2: Asif and Shihab drive from Khilkhet, pick Saadad up at the airport, then all go to the stall
      const gate = STARTS.airport, me = myRole(), picked = fl('saadadPicked');
      if (me === 'saadad' && asifComing() && !picked) return ctx.inVehicle() ? { text: pick('Ride with Asif to Rahim Chacha\'s stall', 'আসিফের সাথে রহিম চাচার দোকানে চলুন'), x: f.x, z: f.z } : { text: pick('Wait at the arrivals gate: Asif and Shihab are coming for you', 'অ্যারাইভাল গেটে অপেক্ষা করুন: আসিফ আর শিহাব আপনাকে নিতে আসছে'), x: gate.x, z: gate.z };
      if ((me === 'asif' || me === 'shihab') && roomRoles().includes('saadad') && !skipped('saadad') && !picked) return { text: me === 'asif' ? pick('Drive to the airport and pick up Saadad', 'এয়ারপোর্টে গিয়ে সাদাদকে তুলুন') : pick('Ride with Asif: first the airport for Saadad', 'আসিফের সাথে চলুন: আগে এয়ারপোর্ট, সাদাদের জন্য'), x: gate.x, z: gate.z };
      return { text: L(O[1], FALLBACK.toStall), x: f.x, z: f.z };
    }
    if (s.beat === BEAT.ADDA) return { text: L(O[2], FALLBACK.waitAll), x: f.x, z: f.z };
    if (s.beat === BEAT.FLASH) return null;
    if (s.beat === BEAT.DAY1) { const parts = JOINT.filter(needed), left = parts.filter(p => !done(p.id)), mineLeft = left.filter(mine), p = mineLeft[0] || left[0]; if (!p) return { text: pick('Listen to Rahim Chacha\'s radio', 'রহিম চাচার রেডিও শুনুন'), x: f.x, z: f.z }; const tp = ((T().JOINT_TASK || {}).parts || []).find(j => j.id === p.id); return { text: (tp && tp.objective ? pick(tp.objective.en, tp.objective.bn) : pick(p.en, p.bn)) + ' · ' + pick(`${parts.length - left.length}/${parts.length} done`, `${ctx.digits(parts.length - left.length)}/${ctx.digits(parts.length)} শেষ`), x: f.x, z: f.z }; }
    if (s.beat === BEAT.MUFTI) return muftiObjective();
    if (s.beat >= BEAT.DROPOFF && s.beat <= BEAT.SIGNALS) return districtObjective();
    if (s.beat === BEAT.PICKUP) return pickupObjective();
    if (s.beat === BEAT.GHAT) return ghatObjective();
    if (s.beat === BEAT.RIVER) return riverObjective();
    if (s.beat >= BEAT.FIRSTLIGHT) return null;
    if (s.beat === BEAT.LALBAGH) { const A = (T().AYESHA || {}).objective, ex = ctx.tunnelExit?.(), cel = s.cellarOpen ? ctx.cellarPos?.() : null; return { text: ex ? pick('Through the tunnel to the river. Touch no one.', 'সুড়ঙ্গ ধরে নদীর দিকে। কাউকে ছোঁবেন না।') : cel ? pick('Go down the cellar steps in Ayesha\'s bakery', 'আয়েশার বেকারির মেঝের সিঁড়ি দিয়ে নিচে নামুন') : A ? pick(A.en, A.bn) : pick('Follow Ayesha Apa into the tunnel under the fort', 'আয়েশা আপার পেছনে কেল্লার নিচের সুড়ঙ্গে যান'), x: ex ? ex.x : (cel || ctx.npc?.('ayesha') || { x: -519.5 }).x, z: ex ? ex.z : (cel || ctx.npc?.('ayesha') || { z: 1713.5 }).z }; }
    return undefined; // later beats: the classic chain until WP4+
  }
  const nishiAllowed = () => { const s = st(); return !s || s.beat >= BEAT.DAY1; };
  // Saadad waits at the airport gate (a tea stall there) until Asif's car comes with Shihab: only when Asif is in the room
  const pickupWait = () => { const s = st(); return !!s && s.beat <= BEAT.JOURNEYS && myRole() === 'saadad' && asifComing() && !fl('saadadPicked'); };
  // dev console (main.js 'step'): finish the current step: the Mufti's next step, else the next beat
  function devStep() {
    const s = st(); if (!s) return null;
    if (s.beat === BEAT.MUFTI) {
      const i = MUFTI_STEPS.indexOf(s.mufti || 'to_mosque');
      if (i >= 0 && i < MUFTI_STEPS.length - 1) { const k = MUFTI_STEPS[i + 1]; setTask('m_' + k); syncFromTask('m_' + k); return { mufti: k }; }
    }
    if (s.beat >= BEAT.CREDITS) return null;
    setBeat(s.beat + 1); return { beat: s.beat, name: Object.keys(BEAT).find(k => BEAT[k] === s.beat) };
  }
  return { devStep, skipped, pickupWait, tunnelCue, tunnelEnd: () => tunnelCue('exit'), atWheel: () => !!(st() && st().atWheel), dazedList: () => dazed, start, arrive, update, objective, onNet, setBeat, setTask, setFlag, isStory, nishiAllowed, startSpot, interact, clockHold, revivalOn, nextAzan, step: () => st() && step(), JOINT, get state() { return st(); }, get crowd() { return crowd; } };
}
