// node voices_radio.test.mjs: the story's voices, name calls, team radio, azan and silence (voices.js, soundscape.js,
// net.js createVoice) against a fake AudioContext that records every node, connection and automation.
import assert from 'node:assert/strict';
const G = new URL('../../', import.meta.url).href; // game/
const { CAST_VOICES, synthCall, createVoices } = await import(G + 'voices.js');
const { VOICES } = await import(G + 'survivor_lines.js');
const { createSoundscape } = await import(G + 'soundscape.js');
const net = await import(G + 'net.js');

let pass = 0, fail = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------- a fake Web Audio graph
function param(v = 0) {
  const p = { value: v, events: [] };
  for (const k of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues']) {
    p[k] = (val, t) => {
      if (k === 'exponentialRampToValueAtTime' && !(val > 0)) throw new RangeError('exponential ramp to ' + val);
      if (k !== 'cancelScheduledValues' && !Number.isFinite(val)) throw new TypeError(k + ' got ' + val);
      p.events.push([k, val, t]); if (k !== 'cancelScheduledValues') p.value = val; return p;
    };
  }
  return p;
}
function fakeAC() {
  const nodes = [];
  const AC = { currentTime: 1, sampleRate: 8000, nodes, destination: { kind: 'destination', connect() {}, disconnect() {} } };
  const mk = (kind, extra = {}) => {
    const n = { kind, outs: [], started: null, stopped: null, connect(d) { n.outs.push(d); return d; }, disconnect() { n.outs = []; }, start(t = 0) { n.started = t; }, stop(t = 0) { n.stopped = t; }, ...extra };
    nodes.push(n); return n;
  };
  AC.listener = { positionX: param(0), positionY: param(0), positionZ: param(0), forwardX: param(0), forwardY: param(0), forwardZ: param(-1), upX: param(0), upY: param(1), upZ: param(0) };
  AC.createGain = () => mk('gain', { gain: param(1) });
  AC.createBiquadFilter = () => mk('biquad', { type: 'lowpass', frequency: param(350), Q: param(1), gain: param(0) });
  AC.createOscillator = () => mk('osc', { type: 'sine', frequency: param(440), detune: param(0) });
  AC.createBufferSource = () => mk('src', { buffer: null, loop: false, playbackRate: param(1) });
  AC.createStereoPanner = () => mk('stereo', { pan: param(0) });
  AC.createPanner = () => mk('panner', { positionX: param(0), positionY: param(0), positionZ: param(0) });
  AC.createConvolver = () => mk('convolver', { buffer: null });
  AC.createWaveShaper = () => mk('shaper', { curve: null });
  AC.createDynamicsCompressor = () => mk('comp', { threshold: param(-24), knee: param(30), ratio: param(12), attack: param(0.003), release: param(0.25) });
  AC.createAnalyser = () => mk('analyser', { fftSize: 2048, level: 0.2, getFloatTimeDomainData(b) { b.fill(this.level); } });
  AC.createMediaStreamSource = () => mk('stream');
  AC.createBuffer = (ch, len, sr) => { const d = Array.from({ length: ch }, () => new Float32Array(len)); return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: c => d[c] }; };
  AC.decodeAudioData = async () => AC.createBuffer(1, 8000 * 90, 8000); // a 90 s "recording"
  return AC;
}
const reaches = (n, target, seen = new Set()) => n === target || (!seen.has(n) && (seen.add(n), (n.outs || []).some(o => reaches(o, target, seen))));
const mixer = AC => { const B = {}; for (const k of ['sfx', 'veh', 'amb', 'music', 'voice', 'chat']) B[k] = AC.createGain(); return B; };

// ---------------------------------------------------------------- voices.js
test('cast voices: the five friends, mother, Rahim\'s family and the Mufti, in the survivor voice format', () => {
  const ids = ['asif', 'saadad', 'shihab', 'mueen', 'nowshad', 'mother', 'family_woman', 'family_child', 'mufti'];
  const keys = Object.keys(VOICES.rahim).sort();
  for (const id of ids) {
    assert.ok(CAST_VOICES[id], id);
    assert.deepEqual(Object.keys(CAST_VOICES[id]).sort(), keys, id + ' has the same fields as VOICES');
    assert.ok(!(id in VOICES), id + ' does not shadow a survivor');
  }
  const men = ['asif', 'saadad', 'shihab', 'mueen', 'nowshad'].map(id => CAST_VOICES[id]);
  assert.ok(men.every(v => v.gender === 'm'));
  const pitches = [...men.map(v => v.pitch), ...Object.values(VOICES).map(v => v.pitch)];
  assert.equal(new Set(pitches).size, pitches.length, 'every male voice has its own pitch');
  assert.ok(CAST_VOICES.mother.gender === 'f' && CAST_VOICES.family_woman.gender === 'f' && CAST_VOICES.family_child.pitch > 280);
  assert.ok(CAST_VOICES.mufti.rate < 6, 'the Mufti speaks slowly');
});
test('voices.say speaks cast lines (Bangla through the synthesised voice); survivors are unchanged', async () => {
  const AC = fakeAC(), B = mixer(AC);
  const v = createVoices({ getAC: () => AC, getLang: () => 'bn', VOICES, getOut: () => B.voice });
  assert.equal(v.voiceOf('mother'), CAST_VOICES.mother); assert.equal(v.voiceOf('rahim'), VOICES.rahim); assert.equal(v.voiceOf('nobody'), null);
  const n0 = AC.nodes.length; await v.say('mufti', 'আল্লাহ ভরসা।');
  const oscs = AC.nodes.slice(n0).filter(n => n.kind === 'osc');
  assert.ok(oscs.length >= 3 && oscs.every(o => o.type === 'sawtooth'), 'the Mufti\'s syllables');
  assert.ok(AC.nodes.slice(n0).some(n => reaches(n, B.voice)), 'on the voice bus');
  assert.ok(v.speaking());
  const n1 = AC.nodes.length; await v.say('nusrat', 'Hello?'); assert.ok(AC.nodes.length > n1, 'a survivor still speaks');
  v.stop();
});
test('synthCall: the name\'s vowels, twice, the eerie version slower and lower', () => {
  const AC = fakeAC(), dest = AC.createGain();
  const a = synthCall(AC, 'আসিফ', CAST_VOICES.mother, dest, { eerie: false });
  const b = synthCall(AC, 'Asif', CAST_VOICES.mother, dest, { eerie: true });
  assert.ok(a.dur > 1.5 && a.dur < 8, 'dur ' + a.dur); assert.ok(b.dur > a.dur, 'the Nishi drags it out');
  a.stop(); b.stop();
});

// ---------------------------------------------------------------- soundscape.js
function scape(lang = 'bn') {
  const AC = fakeAC(), B = mixer(AC);
  const sc = createSoundscape({ getAC: () => AC, playSnd: () => false, SND: {}, getOut: () => B, getLang: () => lang });
  return { AC, B, sc };
}
test('nameCall: in a voice, at a place (HRTF panner in the listener frame), with reverb, on the voice bus', () => {
  const { AC, B, sc } = scape();
  AC.listener.positionX.value = 100; AC.listener.positionZ.value = 50; // listener moved (co-op camera), still looking down -Z
  let called = null;
  const h = sc.nameCall('Asif', { voice: 'mother', x: 10, z: 20, fake: false, onCall: n => { called = n; } });
  assert.ok(h && h.dur > 1, 'a handle'); assert.equal(called, 'Asif');
  const P = AC.nodes.filter(n => n.kind === 'panner').at(-1);
  assert.deepEqual([P.positionX.value, P.positionZ.value], [110, 30], '10 m right, 20 m ahead of the listener');
  assert.ok(reaches(P, B.voice) && !reaches(P, B.amb), 'voice bus, not ambience');
  assert.ok(AC.nodes.some(n => n.kind === 'convolver' && reaches(n, B.voice)), 'reverb');
  // turned to face +X: "ahead" is now +X
  AC.listener.forwardX.value = 1; AC.listener.forwardZ.value = 0; h.setPos(0, 20);
  assert.deepEqual([Math.round(P.positionX.value), Math.round(P.positionZ.value)], [120, 50]);
  h.stop();
});
test('nameCall: a fake call crackles the radio only for the radio operator', () => {
  const { AC, sc } = scape();
  const shapers = () => AC.nodes.filter(n => n.kind === 'shaper').length;
  let s0 = shapers(); sc.nameCall('Saadad', { voice: 'asif', x: -5, z: 30, fake: true }); assert.equal(shapers(), s0, 'no radio perk: no crackle');
  sc.setRadioPerk(true); assert.equal(sc.radioPerk, true);
  s0 = shapers(); sc.nameCall('Saadad', { voice: 'asif', x: -5, z: 30, fake: true }); assert.equal(shapers(), s0 + 1, 'the crackle');
  s0 = shapers(); sc.nameCall('Saadad', { voice: 'asif', x: -5, z: 30, fake: false }); assert.equal(shapers(), s0, 'a real voice does not crackle');
  s0 = shapers(); sc.setRadioPerk(false); sc.nameCall('Saadad', { voice: 'asif', fake: true, radio: true }); assert.equal(shapers(), s0 + 1, 'radio: true overrides');
});
test('nameCall: the old signature and no voice still work; unknown voice falls back to the old call', () => {
  const { sc } = scape('en');
  let n = 0; sc.nameCall('রাফি', 0.5, () => n++); sc.nameCall('Rafi', { x: 3, z: -4, onCall: () => n++ }); sc.nameCall('Rafi', { voice: 'nobody', onCall: () => n++ });
  assert.equal(n, 3);
});
test('radioCrackle: static through the band, on the voice bus', () => {
  const { AC, B, sc } = scape();
  sc.radioCrackle({ dur: 1 });
  const sh = AC.nodes.filter(n => n.kind === 'shaper').at(-1); assert.ok(reaches(sh, B.voice));
  const bands = AC.nodes.filter(n => n.kind === 'biquad' && reaches(n, sh));
  assert.ok(bands.some(b => b.type === 'highpass' && b.frequency.value === 300) && bands.some(b => b.type === 'lowpass' && b.frequency.value === 3000));
});
test('azan: the placeholder when nothing is registered; cutAt cuts it dead; stopAzan', async () => {
  const { AC, B, sc } = scape();
  const r = await sc.azan('maghrib', { cutAt: 7 });
  assert.equal(r.synthetic, true); assert.equal(r.duration, 7);
  assert.ok(sc.azanPlaying && sc.azanPlaying.kind === 'maghrib');
  const gate = AC.nodes.find(n => n.kind === 'gain' && n.gain.events.some(([k, v]) => k === 'linearRampToValueAtTime' && v === 0) && reaches(n, B.music));
  assert.ok(gate, 'the gate closes'); const [, , tc] = gate.gain.events.at(-1); assert.ok(Math.abs(tc - (AC.currentTime + 0.05 + 7.006)) < 1e-6);
  assert.ok(AC.nodes.some(n => n.kind === 'convolver' && reaches(n, B.music)), 'the city reverb, on the music bus');
  sc.stopAzan(0); assert.equal(sc.azanPlaying, null);
  const full = await sc.azan('fajr'); const isha = await sc.azan('isha');
  assert.ok(full.duration > isha.duration && isha.duration > 60, `fajr ${full.duration} > isha ${isha.duration}`);
  sc.stopAzan();
});
test('azan: a registered recording is fetched once, lazily, and played instead', async () => {
  const { AC, sc } = scape(); let fetched = 0;
  const f0 = globalThis.fetch; globalThis.fetch = async () => { fetched++; return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) }; };
  try {
    sc.registerAzan('isha', 'assets/azan/isha.mp3'); assert.equal(fetched, 0, 'lazy');
    const r = await sc.azan('isha', { offset: 10 }); assert.equal(r.synthetic, false); assert.equal(r.duration, 80); assert.equal(fetched, 1);
    const src = AC.nodes.filter(n => n.kind === 'src' && n.buffer && n.buffer.duration === 90).at(-1); assert.ok(src && src.started != null);
    await sc.azan('isha'); assert.equal(fetched, 1, 'cached');
    sc.registerAzan('dhuhr', 'missing.mp3'); globalThis.fetch = async () => ({ ok: false, status: 404 });
    const w = console.warn; console.warn = () => {}; const m = await sc.azan('dhuhr'); console.warn = w;
    assert.equal(m.synthetic, true, 'a missing file falls back to the placeholder');
    // stopped while loading: nothing plays
    sc.registerAzan('asr', 'slow.mp3'); globalThis.fetch = () => sleep(30).then(() => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
    const p = sc.azan('asr'); sc.stopAzan(); assert.equal(await p, null);
  } finally { globalThis.fetch = f0; sc.stopAzan(0); }
});
test('silence: ambience and music fade out and come back; voices are untouched', () => {
  const { B, sc } = scape();
  B.amb.gain.value = 0.9; B.music.gain.value = 0.6;
  sc.silence(true, 2); assert.equal(sc.silenced, true);
  assert.deepEqual(B.amb.gain.events.at(-1).slice(0, 2), ['linearRampToValueAtTime', 0]);
  assert.deepEqual(B.music.gain.events.at(-1).slice(0, 2), ['linearRampToValueAtTime', 0]);
  assert.equal(B.voice.gain.events.length, 0);
  sc.silence(true); assert.equal(B.amb.gain.events.filter(e => e[0] === 'linearRampToValueAtTime').length, 1, 'idempotent');
  sc.silence(false, 1); assert.equal(sc.silenced, false);
  assert.deepEqual(B.amb.gain.events.at(-1).slice(0, 2), ['linearRampToValueAtTime', 0.9]);
  assert.deepEqual(B.music.gain.events.at(-1).slice(0, 2), ['linearRampToValueAtTime', 0.6]);
});
test('update: night calls use s.callVoice when set (and the old call otherwise)', () => {
  const { AC, sc } = scape();
  const calls = [], s = { day: 0, rain: 0, playerName: 'Mueen', nishiDir: { x: 0.6, z: 0 }, onCall: n => calls.push(n), callVoice: 'shihab', callFake: true };
  for (let i = 0; i < 70 && !calls.length; i++) { sc.update(1, s); AC.currentTime += 1; }
  assert.deepEqual(calls, ['Mueen']);
  const P = AC.nodes.filter(n => n.kind === 'panner').at(-1); assert.ok(P && Math.abs(P.positionX.value - 15) < 1e-9, 'from the lurking Nishi\'s side, 25 m off');
});

// ---------------------------------------------------------------- net.js createVoice: the team radio
function radioRig() {
  globalThis.Audio = class { play() { return Promise.resolve(); } };
  const AC = fakeAC(), chat = AC.createGain(), fakeNet = { id: 1, players: new Map([[2, {}]]), transport: null, rtc() {} };
  const pos = { 2: { x: 10, y: 0, z: 0 } };
  const v = net.createVoice({ net: fakeNet, getAC: () => AC, getPos: id => pos[id], getOut: () => chat, RTC: class { getTransceivers() { return []; } } });
  v.remoteTrack(2, { id: 'stream' });
  const cam = { position: { x: 0, y: 2, z: 0 }, up: { x: 0, y: 1, z: 0 }, matrixWorld: { elements: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] } };
  return { AC, chat, v, pos, cam, p: () => v.peers.get(2) };
}
test('radio: off by default; far players stay positional', () => {
  const { v, pos, cam, p } = radioRig();
  assert.equal(v.radio, false); pos[2].x = 500; v.update(cam);
  assert.equal(v.isRadio(2), false); assert.equal(p().radio, undefined, 'no radio graph until it is used');
  v.closeAll(); delete globalThis.Audio;
});
test('radio: beyond 60 m a player comes over the band-passed walkie-talkie chain; near again, positional', () => {
  const { AC, chat, v, pos, cam, p } = radioRig();
  v.setRadio(true); assert.equal(v.radio, true); assert.equal(v.radioRange, 60);
  pos[2].x = 50; v.update(cam); assert.equal(v.isRadio(2), false);
  pos[2].x = 70; v.update(cam); assert.equal(v.isRadio(2), true);
  const R = p().radio, N = p().nodes;
  assert.ok(R.hp.type === 'highpass' && R.hp.frequency.value === 300 && R.lp.type === 'lowpass' && R.lp.frequency.value === 3000);
  assert.ok(reaches(N.gain, R.hp) && reaches(R.out, chat), 'after the mute gain, into the chat bus');
  assert.ok(!reaches(R.hp, N.pan), 'around the panner');
  assert.equal(N.near.gain.events.at(-1)[1], 0); assert.equal(R.out.gain.events.at(-1)[1], 0.9);
  pos[2].x = 62; v.update(cam); assert.equal(v.isRadio(2), true, 'hysteresis');
  pos[2].x = 40; v.update(cam); assert.equal(v.isRadio(2), false);
  assert.equal(N.near.gain.events.at(-1)[1], 1); assert.equal(R.out.gain.events.at(-1)[1], 0);
  pos[2].x = 200; v.update(cam); assert.equal(v.isRadio(2), true);
  v.setRadio(false); assert.equal(v.isRadio(2), false); assert.equal(N.near.gain.events.at(-1)[1], 1);
  v.setRadio(true, { range: 300 }); v.update(cam); assert.equal(v.isRadio(2), false, 'a custom range');
  v.closeAll(); delete globalThis.Audio;
});
test('radio: a squelch click as they start talking, a hiss bed while they talk, the tail when they stop', () => {
  const { AC, v, pos, cam, p } = radioRig();
  v.setRadio(true); pos[2].x = 300; const an = () => p().nodes.an;
  v.update(cam); const R = p().radio; assert.ok(R);
  const srcsInto = () => AC.nodes.filter(n => n.kind === 'src' && reaches(n, R.fx)).length;
  // the analyser reads 0.2: talking from the first frames
  for (let i = 0; i < 3; i++) v.update(cam);
  assert.equal(p().rtalk, true); assert.ok(R.hiss && R.hiss.loop, 'hiss'); const s1 = srcsInto(); assert.ok(s1 >= 2, 'click + hiss');
  an().level = 0; for (let i = 0; i < 20; i++) v.update(cam); // level decays below the threshold
  AC.currentTime += 0.5; v.update(cam);
  assert.equal(p().rtalk, false); assert.equal(R.hiss, null); assert.ok(R.out && srcsInto() === s1 + 1, 'the tail');
  // muted: no squelch sounds at all
  v.mute(2, true); an().level = 0.2; for (let i = 0; i < 5; i++) v.update(cam);
  assert.equal(srcsInto(), s1 + 1);
  v.playerLeft(2); assert.equal(v.peers.size, 0);
  delete globalThis.Audio;
});

for (const [name, fn] of tests) {
  try { await fn(); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name); console.log(e); }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
