// node story_text.test.mjs: checks game/story_text.js against the writer's dialogue script (docs/DIALOGUE_SCRIPT_raw.txt):
// every line has en and bn, no stage direction leaks into spoken text, placeholders match, ids are unique, every export
// the game code reads is there, PARTS covers every part and beat, every task id in docs/STORY_HANDOFF.md is there, and
// the lines the script fixes are word for word.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const G = new URL('../../', import.meta.url).href; // game/
const T = await import(G + 'story_text.js');
const { CAST } = await import(G + 'story.js');

let pass = 0, fail = 0;
const test = (name, fn) => { try { fn(); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n    ', e.message); } };

const WHO = new Set(['rahim', 'mufti', 'ayesha', 'nusrat', 'babul', 'sumon', 'imran', 'narrator', 'radio', 'nishi', 'family', 'signal', 'all', ...Object.keys(CAST)]);
// exports story_director.js / main.js read (T().X / STORY_TEXT.X), plus the older ones kept for them
const READ = ['PHONE', 'JOURNEYS', 'ADDA', 'FLASH', 'FLASH_CALL', 'WAKE', 'DAY1_RULE', 'JOINT_TASK', 'RADIO_FRAGMENTS', 'MOSQUE', 'MUFTI', 'DUSK',
  'DROPOFF', 'DISTRICT_TASKS', 'CHOICES', 'PICKUP', 'AYESHA', 'GHAT', 'RIVER', 'RAHIM_LAST_LINE', 'ENDINGS', 'AFTER_CREDITS', 'CLUES', 'OBJECTIVES'];
const KEPT = ['JOURNEY_BARKS', 'TASK_GATES', 'NIGHT_CALLS', 'FAMILY_VOICES', 'OBJECTIVES_DRIVER'];
const NEW = ['SPEAKERS', 'PARTS', 'SCENES', 'CAR', 'GROUP_CALL', 'TRAIN', 'FIRST_AZAN', 'MENTORS', 'RELAY', 'FIRST_NIGHT_ALONE', 'IMRAN_BROADCAST',
  'SIGNALS_NINE', 'RAHIM_LEFT_RADIO', 'TUNNEL', 'BETRAYAL', 'LAST_FIGHT', 'AYESHA_SACRIFICE', 'FAJR'];
const SECTIONS = [...READ, ...KEPT, ...NEW];

// every { en, bn } in a value, with its path (dir objects included)
function lines(v, path, out = []) {
  if (Array.isArray(v)) v.forEach((x, i) => lines(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') {
    if ('en' in v || 'bn' in v) out.push([path, v]);
    for (const [k, x] of Object.entries(v)) if (k !== 'en' && k !== 'bn') lines(x, `${path}.${k}`, out);
  }
  return out;
}
const all = SECTIONS.flatMap(s => lines(T[s], s));
const spoken = all.filter(([, l]) => 'who' in l);
const ph = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');

test('every export the code reads, every kept and every new export is there', () => { for (const s of SECTIONS) assert.ok(T[s], s); assert.equal(typeof T.fill, 'function'); });
test('every line has non-empty en and bn strings', () => {
  assert.ok(all.length > 300, 'lines: ' + all.length);
  for (const [p, l] of all) {
    assert.equal(typeof l.en, 'string', p + '.en'); assert.equal(typeof l.bn, 'string', p + '.bn');
    assert.ok(l.en.trim(), p + '.en empty'); assert.ok(l.bn.trim(), p + '.bn empty');
  }
});
test('bn is Bangla, en is not', () => {
  for (const [p, l] of all) {
    if (/^\{\w+\}$/.test(l.bn)) continue;
    assert.match(l.bn, /[ঀ-৿]/, p + '.bn has no Bangla');
    assert.doesNotMatch(l.en, /[ঀ-৿]/, p + '.en has Bangla');
  }
});
test('no stage direction in spoken text: no brackets in any line with a speaker', () => {
  for (const [p, l] of spoken) {
    assert.doesNotMatch(l.en, /[()]/, p + '.en: ' + l.en);
    assert.doesNotMatch(l.bn, /[()]/, p + '.bn: ' + l.bn);
  }
  for (const [p, l] of all) if (l.dir) { assert.ok(l.dir.en && l.dir.bn, p + '.dir'); assert.doesNotMatch(l.dir.en + l.dir.bn, /[()]/, p + '.dir'); }
});
test('narrator lines are stage directions, never spoken', () => {
  for (const [p, l] of spoken) if (l.who === 'narrator') assert.equal(l.stage, true, p);
});
test('placeholders match between en and bn', () => { for (const [p, l] of all) assert.equal(ph(l.en), ph(l.bn), p); });
test('every speaker is a known who, every only/calls/to/voice a known id', () => {
  const ids = new Set([...WHO, 'mother', 'woman', 'child']);
  for (const [p, l] of spoken) {
    assert.ok(WHO.has(l.who), `${p}: who ${l.who}`);
    for (const k of ['only', 'calls', 'to']) if (l[k]) assert.ok(WHO.has(l[k]), `${p}.${k} ${l[k]}`);
    if (l.voice) for (const v of [].concat(l.voice)) assert.ok(ids.has(v), `${p}.voice ${v}`);
    if (l.via) assert.ok(['phone', 'radio', 'teamRadio', 'morse'].includes(l.via), `${p}.via ${l.via}`);
  }
});
test('Nishi lines say whose voice; the fake friend calls crackle', () => {
  for (const [p, l] of spoken) if (l.who === 'nishi') assert.ok(l.voice || l.from === 'shore', p);
  for (const l of T.FIRST_NIGHT_ALONE.lines.filter(l => l.who === 'nishi')) { assert.ok(l.crackle && l.calls && l.only && CAST[l.voice], l.en); }
});
test('ids are unique in every list', () => {
  const lists = { joint: T.JOINT_TASK.parts, district: T.DISTRICT_TASKS, tasks: [...T.JOINT_TASK.parts, ...T.DISTRICT_TASKS], rescue: T.MUFTI.rescue,
    dropoff: T.DROPOFF.stops, pickup: T.PICKUP.stops, clues: T.CLUES, parts: T.PARTS };
  for (const [k, a] of Object.entries(lists)) {
    const ids = a.map(x => x.id);
    assert.equal(new Set(ids).size, ids.length, k + ': ' + ids.join(','));
  }
});
test('PARTS covers every part of the script and every beat 0-14, in order', () => {
  assert.deepEqual(T.PARTS.map(p => p.bn), ['প্রস্তাবনা', 'পর্ব ১', 'পর্ব ২', 'পর্ব ৩', 'পর্ব ৪', 'পর্ব ৫', 'পর্ব ৬', 'পর্ব ৭–৮', 'পর্ব ৯']);
  assert.deepEqual(T.PARTS.map(p => p.sub.bn), ['মেসেজ, যাত্রা আর আড্ডা', 'সাদা আলো', 'খালি শহর আর প্রথম কাজ', 'মুফতিকে উদ্ধার', 'পাঁচ দিকে পাঁচজন', 'দুটো সংকেত',
    'বাস, লালবাগ আর সুড়ঙ্গ', 'ঘাট আর নদী', 'ভোর, পরিণতি আর ক্রেডিটের পরে']);
  assert.deepEqual(T.PARTS.flatMap(p => p.beats), [...Array(15).keys()]);
  for (let b = 0; b <= 14; b++) assert.ok(T.partForBeat(b), 'beat ' + b);
  for (const p of T.PARTS) assert.ok(T.SCENES[p.start] && T.SCENES[p.start].part === p.id, p.id + ' start ' + p.start);
});
test('SCENES has every scene of the script', () => {
  const md = readFileSync(new URL('../../../docs/DIALOGUE_SCRIPT_raw.txt', import.meta.url), 'utf8');
  const bnd = s => s.replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d));
  const ids = [...md.matchAll(/^দৃশ্য ([০-৯]+\.[০-৯]+):/gm)].map(m => bnd(m[1]));
  assert.equal(ids.length, 29, 'script scenes: ' + ids.join(' '));
  for (const id of ids) assert.ok(T.SCENES[id], 'scene ' + id);
  assert.ok(T.SCENES['1'], 'part 1 (no scene number)');
});
test('every task id in the handoff is here, with the right character', () => {
  const md = readFileSync(new URL('../../../docs/STORY_HANDOFF.md', import.meta.url), 'utf8');
  const joint = ['feed_rahim', 'first_fire', 'ring_of_fire', 'rahims_hand', 'rahims_radio', 'ride_for_later'];
  const district = [...md.matchAll(/^\| `(\w+)` \| (\w+) \|/gm)].map(m => [m[1], m[2].toLowerCase()]);
  assert.equal(district.length, 10, 'handoff district table');
  assert.deepEqual(T.JOINT_TASK.parts.map(p => p.id), joint);
  assert.deepEqual(T.JOINT_TASK.parts.map(p => p.who), ['any', 'nowshad', 'mueen', 'shihab', 'saadad', 'asif']);
  for (const [id, who] of district) {
    const t = T.DISTRICT_TASKS.find(x => x.id === id);
    assert.ok(t, 'missing ' + id); assert.equal(t.who, who, id);
    for (const k of ['title', 'objective', 'done', 'reward', 'place']) assert.ok(t[k]?.en && t[k]?.bn, `${id}.${k}`);
    assert.ok(Array.isArray(t.ask), id + '.ask');
  }
  assert.equal(T.DISTRICT_TASKS.length, district.length);
  for (const p of T.JOINT_TASK.parts) { for (const k of ['title', 'objective', 'done']) assert.ok(p[k]?.en && p[k]?.bn, `${p.id}.${k}`); assert.ok(p.ask.length >= 1, p.id + '.ask'); }
  for (const id of ['peacock', 'lanes', 'wounded', 'halfanswered', 'scrap', 'fuel', 'signal']) assert.ok(T.DISTRICT_TASKS.find(x => x.id === id).ask.length, id + ' has its mentor line');
});
test('a radio fragment per player, heard only by them, and the train remark', () => {
  assert.deepEqual(Object.keys(T.RADIO_FRAGMENTS.fragments).sort(), Object.keys(CAST).sort());
  for (const [role, l] of Object.entries(T.RADIO_FRAGMENTS.fragments)) { assert.equal(l.who, 'radio'); assert.equal(l.only, role); assert.ok(l.en && l.bn && l.district.bn); }
  assert.ok(T.RADIO_FRAGMENTS.after.some(l => l.who === 'rahim' && l.bn.includes('ট্রেনে')));
});
test('the shapes the director reads', () => {
  for (const k of ['airport', 'khilkhet', 'mirpur', 'rampura']) assert.ok(T.JOURNEYS[k].intro.bn && Array.isArray(T.JOURNEYS[k].lines), k);
  assert.ok(T.MOSQUE.note.text.bn && T.MOSQUE.note.title.bn && T.MOSQUE.lines.length);
  assert.ok(T.MUFTI.search.length && T.MUFTI.firstWords.length && T.MUFTI.generator.done.bn && T.MUFTI.wudu.done.bn && T.MUFTI.isha.during.bn && T.MUFTI.revival.length && T.MUFTI.fajr.length);
  const keys = ['uttara', 'mirpur', 'tejgaon', 'kawran', 'shahbag', 'dhanmondi', 'mosque', 'lalbagh'];
  assert.deepEqual(T.PICKUP.stops.map(s => s.id), keys);
  for (const s of T.PICKUP.stops.slice(0, -1)) assert.ok(s.lines.length >= 1, s.id);
  assert.equal(T.PICKUP.whisper.length, 2); assert.ok(T.PICKUP.start.bn && T.PICKUP.nightfall.bn);
  assert.ok(T.CHOICES.leaveRahim.left.length && T.CHOICES.imran.on.outcome.who === 'saadad' && T.CHOICES.signals.real.at5.bn && T.CHOICES.signals.fake.text.bn);
  assert.ok(T.GHAT.horn.bn && T.GHAT.fuel.bn && T.GHAT.noFuel.bn && T.GHAT.daanob.bn);
  assert.ok(T.RIVER.start.bn && T.RIVER.attack[0].bn && T.RIVER.engine[0].bn && T.RIVER.engine[1].bn && T.RIVER.wheel.length === 2);
  assert.equal(T.AYESHA.tunnel[0].who, 'ayesha');
  assert.ok(T.ENDINGS.firstLight.name.bn.includes('{name}'));
  assert.ok(T.WAKE.stage && T.DUSK.stage);
});
test('the fixed lines are word for word', () => {
  assert.equal(T.PHONE.text.bn, 'আজ সন্ধ্যায় অবশ্যই দোকানে আসবা, বাবা। সবাই। কথা আছে।');
  assert.equal(T.PHONE.text.en, 'Come to the stall this evening, baba. All of you. I have something to tell you.');
  const last = T.ADDA.at(-1); assert.equal(last.who, 'rahim'); assert.equal(last.bn, 'চা খাও আগে। কইতাছি।');
  assert.equal(T.ADDA.at(-2).who, 'mueen');
  assert.equal(T.ADDA.length, 9);
  assert.equal(T.RAHIM_LAST_LINE.bn, 'আমার পরিবারের কাছে যাওয়ার জন্য এত কিছু করলাম।');
  assert.equal(T.RAHIM_LAST_LINE.en, 'I did all of this just to get back to my family.');
  assert.ok(T.RAHIM_LAST_LINE.recorded);
  assert.ok(T.RIVER.betrayal.some(l => l.cue === 'lastLine' && l.bn === T.RAHIM_LAST_LINE.bn));
  assert.ok(T.RIVER.betrayalRadio.some(l => l.cue === 'lastLine' && l.via === 'radio' && l.bn === T.RAHIM_LAST_LINE.bn));
  assert.equal(T.RIVER.betrayal[0].bn, 'ত্রিশ বছর এই লেকের পাড়ে চা বেচি। এখন আর কই যামু?');
  assert.equal(T.RIVER.betrayal[0].en, 'Thirty years I have sold tea by this lake. I am not leaving now.');
  const ls = T.BETRAYAL.lines, iStop = ls.findIndex(l => l.cue === 'musicStop'), iLast = ls.findIndex(l => l.cue === 'lastLine');
  assert.ok(iStop >= 0 && iStop === iLast - 1, 'the music stops right before the last line');
  assert.ok(T.FAMILY_VOICES.every(v => v.bn === 'রহিম…'));
  assert.ok(T.AYESHA.clue.some(l => l.who === 'ayesha' && l.bn === 'অন্ধকার থেকে যারা ফেরে, সবাই একা ফেরে না।'));
  assert.equal(T.AFTER_CREDITS.at(-1).bn, 'কেউ কি আছো? চা রেডি।');
  assert.equal(T.MOSQUE.note.text.bn, 'মেট্রোতে আটকে পড়া মানুষদের সাহায্যে যাচ্ছি। আব্দুল হাকিম।');
  assert.equal(T.TUNNEL.lines[0].en, 'Quiet. Touch no one. Touch one and they wake.');
  assert.equal(T.TUNNEL.lines.at(-1).en, 'There, that light. The ghat.');
  assert.equal(T.SIGNALS_NINE.real.bn, 'এমভি ভোরের আলো। দিন পাঁচ, ভোর। সদরঘাট। মিলনস্থল লালবাগ।');
  assert.equal(T.SIGNALS_NINE.fake.bn, 'এমভি ভোরের আলো। আজ রাত। উজানের ঘাট। একা আসুন।');
});
test('every spoken script line is in the file, word for word', () => {
  // a sample across all parts, Bangla as the script prints it (line breaks joined)
  const bn = new Set(spoken.map(([, l]) => l.bn));
  for (const s of ['চাচা মেসেজ দিছে? চাচা তো ফোনই ঠিকমতো ধরতে পারে না।', 'সাতটার আগে সবাই দোকানে। দেরি করলে বিল তোর।', 'ফোন ডেড। পুরা শহর অন্ধকার।',
    'নিয়মটা মনে রাখো। আলো আর আগুনের কাছে থাকবা। রাতে কোনো গলার জবাব দিবা না। ওরা নিশি। যে সাড়া দেয়, তারে নিয়া যায়।', '…মিরপুর… স্টেডিয়ামের আলো…',
    'ধর সবাই! মতিঝিল পর্যন্ত টানতেছি!', 'আজ রাতটা এখানেই থাকি। কাল থেকে… আলাদা।', 'পাঁচজন থেকে একজন। চল, কারওয়ান বাজার।', 'লঞ্চ চালাইতে তেল লাগবো। বাড্ডা-রামপুরার পাম্পে খোঁজেন। তিন ক্যান।',
    'জোরে আর পরিষ্কার। ভালো কাজ।', 'রেডিও খসখস করতেছে। ওইটা শিহাব না।', 'বন্ধ করেন। আগে আমরা বাঁচি।', 'চাকা থাকলে চালাই।', 'সবাই মাথা নিচু কর! জানালা থেকে দূরে!',
    'বাস থামাইলা না, বাবারা? আমি দাঁড়ায়া আছি…', 'গলিগুলা ওগো দখলে। নদীতে যাওনের একটাই রাস্তা: সুড়ঙ্গ।', 'আরেকটু… আরেকটু পরেই…', 'তেল নাই… সাতটা পর্যন্ত ধরে রাখতে হইব।',
    'সবাই ওঠ! এমভি ভোরের আলো, শেষ ট্রিপ!', 'তাহলে কী করব? কাউরে তো দিতে পারি না!', 'আমারে রাইখা গেলা, বাবারা?', 'চালু! আসিফ, ঘুরা!', 'আপা, না!!',
    'ইঞ্জিনটা দেখে রাইখো, নওশাদ। আমি আছি!', 'শেষ। সব শেষ।', 'চা খাও সবাই।', 'আয়েশা আপা। আল্লাহ তাঁকে হেফাজত করুন।', 'বাবা… চা রেডি… বাকরখানিও গরম আছে…'])
    assert.ok(bn.has(s), 'missing: ' + s);
});
test('endings: the four of the script plus the older keys the code uses', () => {
  for (const k of ['dawn', 'ayesha', 'riverTakesMore', 'alone', 'oneOfUs', 'leftBehind']) {
    const e = T.ENDINGS[k]; assert.ok(e.title.en && e.title.bn && e.lines.length >= 1, k); assert.ok(['none', 'ayesha', 'lost'].includes(e.names), k + '.names');
  }
  assert.deepEqual(T.ENDINGS.order.map(k => T.ENDINGS[k].title.bn), ['বুড়িগঙ্গার ভোর', 'আয়েশা আপার বিদায়', 'নদী আরও নেয়', 'একা জলে']);
  assert.deepEqual(T.AYESHA_SACRIFICE.order, ['ayesha', 'babul', 'sumon']);
});
test('six clues, an objective per beat, the FLASH timeline in script order', () => {
  assert.deepEqual(T.CLUES.map(c => c.id), [1, 2, 3, 4, 5, 6]);
  for (const c of T.CLUES) { assert.ok(c.refs.length >= 1, 'clue ' + c.id); assert.ok(c.refs.every(l => l.clue === c.id || l.cue === 'wood' || l.whisper), 'clue ' + c.id + ' refs'); }
  assert.equal(T.OBJECTIVES.length, 15);
  const at = T.FLASH.map(l => l.at); assert.ok(at.every((x, i) => typeof x === 'number' && (i === 0 || x > at[i - 1])), 'FLASH at: ' + at);
  assert.equal(new Set(T.FLASH.map(l => l.cue)).size, T.FLASH.length, 'FLASH cues unique');
  for (const c of ['azan', 'white', 'dark', 'azanCut', 'silence', 'calls', 'crowd', 'mother', 'rahim', 'fade']) assert.ok(T.FLASH.some(l => l.cue === c), 'cue ' + c);
});
test('fill replaces placeholders and leaves unknown ones', () => {
  assert.equal(T.fill(T.NIGHT_CALLS.calls[0].bn, { me: 'সাদাদ', friend: 'আসিফ' }), 'সাদাদ… আমি আসিফ। এদিকে আয়, তাড়াতাড়ি।');
  assert.equal(T.fill(T.FLASH_CALL[0].bn, { name: 'শিহাব' }), 'শিহাব… শিহাব… বাবা, বাসায় আয়…');
  assert.equal(T.fill(T.ENDINGS.firstLight.name.bn, { name: 'আয়েশা আপা' }), T.ENDINGS.ayesha.lines[0].bn);
  assert.equal(T.fill('{a} {b}', { a: 1 }), '1 {b}');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
