// soundscape.js: what an emptied Dhaka sounds like, all synthesised (plus the CC0 samples main.js has loaded).
//
// Day: a vacant city. Wind in the wires and gusts between the towers, crows, a stray dog far off, and now and then a
// sign of the few who survived: a distant rickshaw bell, someone hammering, a single horn, a voice calling out.
// Night: a different place. A low drone and crickets (main.js), dog howls, tin sheets creaking in the wind, whispers,
// and the Nishi calling your name: twice, never three times, from the dark where one of them waits (Nishi folklore:
// a nishi calls only twice, so the old advice is to answer only on the third call).
// The tune: a tanpura drone with a bansuri melody in a Bhairavi-like scale; sparse and hopeful by day, low and slow
// at night, with long silences between phrases. N toggles it.
//
// const sc = createSoundscape({ getAC, playSnd, SND, getOut });   getOut() -> { amb, music } mixer buses (else the speakers)
// sc.update(dt, { day, rain, playerName, nishiDir: {x, z} | null (unit vector to the nearest lurking Nishi), onCall(text) })
//   threat: 0..1 how close the nearest Nishi is (0 = none near, 1 = on top of you), threatPan: -1..1 where it is;
//   drives the Nishi score (below). sc.stinger(): a sharp hit when one lunges (rate-limited).
//
// The Nishi score: a horror cue that rises with the threat, on the music bus. A low breathing drone first; then a
// dissonant cluster (D, E-flat, A-flat: a minor second and a tritone) wavering in and out, and glassy gliding tones that
// ring in a cave of reverb; closer still a heartbeat that quickens from 60 to 130 a minute; when one lunges, a stinger.
// The tanpura tune steps aside while it plays.
// sc.setMusic(on), sc.music
//
// Story additions (docs/integration/voices_radio.md):
// sc.nameCall(name, { voice, x, z, fake = true, radio, reps = 2, gain = 1, lang, tts, onCall }) -> { dur, stop() } | null
//   a name called in a voice (voices.js CAST_VOICES or a survivor's VOICES id: 'mother', 'asif', 'family_woman', ...)
//   from x metres to the right and z metres ahead of the listener (HRTF panner, night reverb, on the voice bus so it
//   cuts through sc.silence()). fake: a Nishi wearing the voice; then, if the listener has the radio perk
//   (sc.setRadioPerk(true), or radio: true), sc.radioCrackle() bursts at the same moment. English (lang 'en') adds the
//   browser's text-to-speech of the name; Bangla is the synthesised voice alone. No voice: the old breathy call.
//   With s.callVoice set (and s.callFake), update()'s own night calls use it.
// sc.radioCrackle({ dur, gain }): static, squelch and pops on the voice bus.  sc.setRadioPerk(on)
// sc.registerAzan(kind, url), sc.preloadAzan(kind), sc.azan(kind, { cutAt, offset, gain, onEnd }) -> Promise<{ duration,
//   synthetic } | null>, sc.stopAzan(fade = 0.6), sc.azanPlaying: an azan from a distant loudspeaker (kind 'fajr' |
//   'dhuhr' | 'asr' | 'maghrib' | 'isha') through the music bus. A registered recording is fetched on first use; with
//   none (or if it fails to load) a synthesised placeholder plays: a sustained, ornamented line in a Bayati-like mode on
//   a sung-vowel voice. cutAt (s after it starts) cuts it dead, as the power dies; the city's echo rings on briefly.
// sc.silence(on, fade = 1.5), sc.silenced: every ambience and music bus fades to nothing (the white light, Rahim's
//   betrayal) and back. Voices, name calls, effects and vehicles are untouched.

import { CAST_VOICES, synthCall } from './voices.js';
import { VOICES as SURVIVOR_VOICES } from './survivor_lines.js';

const SCALE = [0, 1, 3, 5, 7, 8, 10]; // Sa re(komal) ga(komal) ma Pa dha(komal) ni(komal)
const SA = 146.83; // D3

// the whispering voice is an English one: a name in Bangla script is spelled out in Latin letters for it (রাফি -> Rafi)
const BC = { 'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng', 'চ': 'ch', 'ছ': 'chh', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n', 'ট': 't', 'ঠ': 'th', 'ড': 'd', 'ঢ': 'dh', 'ণ': 'n',
  'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n', 'প': 'p', 'ফ': 'f', 'ব': 'b', 'ভ': 'bh', 'ম': 'm', 'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh', 'স': 's',
  'হ': 'h', 'ড়': 'r', 'ঢ়': 'rh', 'য়': 'y', 'ৎ': 't', 'ং': 'ng', 'ঁ': 'n', 'ঃ': 'h' };
const BV = { 'অ': 'o', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u', 'ঋ': 'ri', 'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou' };
const BS = { 'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'ri', 'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou', '্': '' };
function toLatin(name) {
  if (!/[\u0980-\u09FF]/.test(name)) return name;
  const cs = [...name.normalize('NFC').replace(/\u09AF\u09BC/g, 'y').replace(/\u09A1\u09BC/g, 'r').replace(/\u09A2\u09BC/g, 'rh')]; let out = ''; // য় ড় ঢ় stay decomposed
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i], nx = cs[i + 1] || '';
    if (BC[c] !== undefined) { out += BC[c]; if (!(nx in BS) && /[\u0995-\u09B9\u09DC-\u09DF]/.test(c) && nx && /[\u0980-\u09FF]/.test(nx)) out += 'o'; } // inherent vowel, silent at the end
    else if (BV[c] !== undefined) out += BV[c];
    else if (BS[c] !== undefined) out += BS[c];
    else out += c;
  }
  return out.replace(/(^|\s)\S/g, m => m.toUpperCase());
}

export function createSoundscape({ getAC, playSnd, SND, getOut = () => null, getLang = () => 'en' }) {
  let ready = false, AC = null, master, musicBus, windGain, windBP, noiseBuf;
  let whiteBuf = null, callBus = null, callVerb = null, azanBus = null, paIR = null, radioPerk = false;
  let silenced = false, silSaved = null, azanNow = null, azanTok = null;
  const azanFiles = {}, azanBufs = new Map(); // kind -> url; kind -> AudioBuffer | 'missing' | Promise
  let music = true;
  try { music = localStorage.getItem('nishiMusic') !== '0'; } catch { /* default on */ }
  const T = { phrase: 6, tanpura: 0, day: 30, night: 20, call: 50, gust: 0 };
  let tanStep = 0, callSeries = 0, callX = 0, callZ = 0;
  let score = null, threat = 0, lastStinger = -99;
  const rnd = (a, b) => a + Math.random() * (b - a);

  function init() {
    AC = getAC(); if (!AC) return false;
    const out = getOut();
    master = AC.createGain(); master.gain.value = 1; master.connect(out ? out.amb : AC.destination);
    musicBus = AC.createGain(); musicBus.gain.value = music ? 1 : 0; musicBus.connect(out ? out.music : master);
    const n = AC.sampleRate * 3; noiseBuf = AC.createBuffer(1, n, AC.sampleRate); const d = noiseBuf.getChannelData(0);
    let last = 0; for (let i = 0; i < n; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; } // brown noise
    const src = AC.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    windBP = AC.createBiquadFilter(); windBP.type = 'bandpass'; windBP.frequency.value = 420; windBP.Q.value = 0.7;
    windGain = AC.createGain(); windGain.gain.value = 0; src.connect(windBP); windBP.connect(windGain); windGain.connect(master); src.start();
    whiteBuf = AC.createBuffer(1, AC.sampleRate | 0, AC.sampleRate); const w = whiteBuf.getChannelData(0); for (let i = 0; i < w.length; i++) w[i] = Math.random() * 2 - 1;
    // name calls and the radio on the voice bus (trimmed x3 in main.js, so a third here), the azan on the music bus
    // (not the N toggle's bus: the azan is part of the world, not the score)
    callBus = AC.createGain(); callBus.gain.value = out ? 0.34 : 1; callBus.connect(out ? out.voice : AC.destination);
    callVerb = AC.createConvolver(); callVerb.buffer = makeIR(2.6, 2.4, 0.45, [[0.09, 0.5], [0.23, 0.3]]); callVerb.connect(callBus);
    azanBus = AC.createGain(); azanBus.gain.value = 1; azanBus.connect(out ? out.music : AC.destination);
    ready = true; return true;
  }
  // a generated stereo impulse response: decaying noise that darkens as it fades (`dark` 0..1), plus discrete echoes
  // [[delay s, level]] (buildings across the street, rooftops far off)
  function makeIR(sec, pow, dark, echoes = []) {
    const len = AC.sampleRate * sec | 0, ir = AC.createBuffer(2, len, AC.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c); let lp = 0;
      for (let i = 0; i < len; i++) { const k = i / len; lp += (Math.random() * 2 - 1 - lp) * (0.6 - dark * k); d[i] = lp * Math.pow(1 - k, pow) * 0.6; }
      for (const [dt, lv] of echoes) { const j = (dt * (1 + 0.04 * c) * AC.sampleRate) | 0; for (let i = 0; i < 400 && j + i < len; i++) d[j + i] += lv * (Math.random() * 2 - 1) * (1 - i / 400); }
    }
    return ir;
  }

  // ---- building blocks
  function panner(x) { const p = AC.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, x)); return p; }
  function voiceOut(gain, pan = 0, lp = 0) {
    const g = AC.createGain(); g.gain.value = gain; let head = g;
    if (lp) { const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; g.connect(f); head = f; }
    const p = panner(pan); head.connect(p); p.connect(master); return g;
  }
  function env(g, t, a, hold, r, peak = 1) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.setValueAtTime(peak, t + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + r); }

  // a bansuri note: soft sine with breath, vibrato and an optional glide (meend) from the previous note
  function flute(f, from, t, dur, vol) {
    const o = AC.createOscillator(), o2 = AC.createOscillator(), g = AC.createGain(), vib = AC.createOscillator(), vg = AC.createGain();
    o.type = 'sine'; o2.type = 'triangle'; o2.detune.value = 1200; // a little second-octave edge
    o.frequency.setValueAtTime(from || f, t); if (from) o.frequency.exponentialRampToValueAtTime(f, t + Math.min(0.25, dur * 0.4));
    o2.frequency.setValueAtTime(from || f, t); if (from) o2.frequency.exponentialRampToValueAtTime(f, t + Math.min(0.25, dur * 0.4));
    vib.frequency.value = 5.2; vg.gain.value = f * 0.012; vib.connect(vg); vg.connect(o.frequency); vg.connect(o2.frequency);
    const mix = AC.createGain(); mix.gain.value = 0.18; o2.connect(mix);
    o.connect(g); mix.connect(g); g.connect(musicBus); env(g, t, 0.09, dur * 0.7, dur * 0.5, vol);
    const b = AC.createBufferSource(), bf = AC.createBiquadFilter(), bg = AC.createGain(); b.buffer = noiseBuf; bf.type = 'bandpass'; bf.frequency.value = f * 2; bf.Q.value = 2;
    b.connect(bf); bf.connect(bg); bg.connect(musicBus); env(bg, t, 0.05, dur * 0.4, 0.3, vol * 0.25);
    for (const x of [o, o2, vib]) { x.start(t); x.stop(t + dur * 1.3 + 0.1); } b.start(t, Math.random() * 2); b.stop(t + dur + 0.2);
  }
  // a tanpura string: bright pluck with a long buzzing decay
  function pluck(f, t, vol) {
    const o = AC.createOscillator(), o2 = AC.createOscillator(), f1 = AC.createBiquadFilter(), g = AC.createGain();
    o.type = 'sawtooth'; o2.type = 'sawtooth'; o.frequency.value = f; o2.frequency.value = f * 1.003;
    f1.type = 'lowpass'; f1.frequency.setValueAtTime(f * 9, t); f1.frequency.exponentialRampToValueAtTime(f * 2.5, t + 3); f1.Q.value = 3;
    o.connect(f1); o2.connect(f1); f1.connect(g); g.connect(musicBus); env(g, t, 0.01, 0.05, 3.6, vol);
    o.start(t); o2.start(t); o.stop(t + 4); o2.stop(t + 4);
  }
  const note = (deg, oct) => { const k = ((deg % 7) + 7) % 7, o = Math.floor(deg / 7) + oct; return SA * Math.pow(2, (SCALE[k] + 12 * o) / 12); };

  function playPhrase(day) {
    const t0 = AC.currentTime + 0.05, n = day ? 4 + (Math.random() * 5 | 0) : 3 + (Math.random() * 3 | 0);
    let deg = day ? [4, 2, 0, 5][Math.random() * 4 | 0] : [0, 3, 4][Math.random() * 3 | 0], t = t0, prev = 0;
    const oct = day ? 1 : 0, vol = day ? 0.05 : 0.04;
    for (let i = 0; i < n; i++) {
      const dur = (day ? rnd(0.45, 1.1) : rnd(0.9, 2.0)) * (i === n - 1 ? 2.2 : 1);
      const f = note(deg, oct); flute(f, prev && Math.random() < 0.45 ? prev : 0, t, dur, vol);
      prev = f; t += dur * (day ? 0.85 : 1);
      deg += [-2, -1, -1, 1, 1, 2, 0][Math.random() * 7 | 0]; deg = Math.max(-3, Math.min(9, deg));
      if (i === n - 2) deg = Math.random() < 0.6 ? 0 : 4; // resolve to Sa or Pa
    }
    return t - t0;
  }

  // a dog howling somewhere in the dark
  function howl(pan, vol) {
    const t = AC.currentTime + 0.05, o = AC.createOscillator(), vib = AC.createOscillator(), vg = AC.createGain(), out = voiceOut(1, pan, 1800);
    const g = AC.createGain(); o.type = 'sine'; const b = rnd(380, 520);
    o.frequency.setValueAtTime(b, t); o.frequency.linearRampToValueAtTime(b * 1.45, t + 0.6); o.frequency.linearRampToValueAtTime(b * 1.3, t + 1.8); o.frequency.linearRampToValueAtTime(b * 0.8, t + 2.6);
    vib.frequency.value = 6; vg.gain.value = 9; vib.connect(vg); vg.connect(o.frequency);
    o.connect(g); g.connect(out); env(g, t, 0.4, 1.6, 0.8, vol); o.start(t); vib.start(t); o.stop(t + 3); vib.stop(t + 3);
  }
  function creak(pan, vol) { // a loose tin sheet working in the wind
    const t = AC.currentTime + 0.05, o = AC.createOscillator(), g = AC.createGain(), out = voiceOut(1, pan, 2500);
    o.type = 'sawtooth'; const b = rnd(70, 140); o.frequency.setValueAtTime(b, t); o.frequency.linearRampToValueAtTime(b * rnd(1.3, 1.8), t + 0.7);
    o.connect(g); g.connect(out); env(g, t, 0.15, 0.4, 0.4, vol); o.start(t); o.stop(t + 1.2);
  }
  function clank(pan, vol) { // someone hammering, far away
    const t0 = AC.currentTime + 0.05, n = 3 + (Math.random() * 4 | 0), out = voiceOut(1, pan, 2200);
    for (let i = 0; i < n; i++) { const t = t0 + i * rnd(0.45, 0.6), o = AC.createOscillator(), g = AC.createGain(); o.type = 'square'; o.frequency.value = rnd(900, 1100); o.connect(g); g.connect(out); env(g, t, 0.003, 0.01, 0.25, vol); o.start(t); o.stop(t + 0.3); }
  }
  // breathy whisper syllables (formant-filtered noise), panned to where the voice is
  function whisper(pan, vol, syll = 4) {
    const out = voiceOut(1, pan, 5000); let t = AC.currentTime + 0.05;
    for (let i = 0; i < syll; i++) {
      const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain(); s.buffer = noiseBuf;
      f.type = 'bandpass'; f.frequency.value = rnd(1400, 3200); f.Q.value = 5; s.connect(f); f.connect(g); g.connect(out);
      const d = rnd(0.12, 0.3); env(g, t, 0.04, d * 0.4, d * 0.6, vol * 4); s.start(t, Math.random() * 2); s.stop(t + d + 0.05); t += d + rnd(0.03, 0.15);
    }
    return t - AC.currentTime;
  }
  // the Nishi calls your name: a long, low, breathy call from one direction (the original call, no voice)
  function legacyCall(name, pan, onCall) {
    whisper(pan, 0.02, 2);
    try {
      if (typeof speechSynthesis !== 'undefined') {
        const vs = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)), fem = vs.find(v => /zira|female/i.test(v.name));
        const spoken = toLatin(name), u = new SpeechSynthesisUtterance(`${spoken}... ${spoken}...`);
        if (fem || vs[0]) u.voice = fem || vs[0];
        u.pitch = 0.35; u.rate = 0.55; u.volume = 0.32; speechSynthesis.speak(u);
      }
    } catch { /* no speech: the whisper and the text still come */ }
    const lowDrone = AC.createOscillator(), g = AC.createGain(), out = voiceOut(1, pan, 600); const t = AC.currentTime + 0.05;
    lowDrone.type = 'sine'; lowDrone.frequency.setValueAtTime(55, t); lowDrone.frequency.linearRampToValueAtTime(49, t + 3);
    lowDrone.connect(g); g.connect(out); env(g, t, 0.8, 1.2, 1.5, 0.06); lowDrone.start(t); lowDrone.stop(t + 4);
    onCall?.(name);
  }

  // ---- a name called in someone's voice, from a place in the dark
  const voiceParams = id => (id && (SURVIVOR_VOICES[id] || CAST_VOICES[id])) || null;
  // a point x m to the right and z m ahead of the listener: an HRTF panner placed in the AudioListener's frame (net.js
  // moves the listener to the camera in co-op; alone it stays at the origin looking down -Z), else a stereo pan, distance
  // gain and a dull filter for behind. Returns { input, setPos(x, z) }; input also feeds the night reverb, wetter far off.
  function spatial(x, z) {
    const input = AC.createGain(), send = AC.createGain(); input.connect(send); send.connect(callVerb);
    const L = AC.listener; let setPos;
    if (L && L.positionX && L.forwardX && AC.createPanner) {
      const p = AC.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 6; p.rolloffFactor = 0.9; p.maxDistance = 400;
      input.connect(p); p.connect(callBus);
      setPos = (x, z) => {
        const px = L.positionX.value, py = L.positionY.value, pz = L.positionZ.value;
        let fx = L.forwardX.value, fy = L.forwardY.value, fz = L.forwardZ.value; const ux = L.upX.value, uy = L.upY.value, uz = L.upZ.value;
        let rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux; const rn = Math.hypot(rx, ry, rz) || 1, fn = Math.hypot(fx, fy, fz) || 1;
        rx /= rn; ry /= rn; rz /= rn; fx /= fn; fy /= fn; fz /= fn;
        const X = px + rx * x + fx * z, Y = py + ry * x + fy * z - 0.3, Z = pz + rz * x + fz * z;
        if (p.positionX) { p.positionX.value = X; p.positionY.value = Y; p.positionZ.value = Z; } else p.setPosition?.(X, Y, Z);
        send.gain.value = Math.min(0.9, 0.25 + Math.hypot(x, z) / 60);
      };
    } else {
      const g = AC.createGain(), lp = AC.createBiquadFilter(), sp = panner(0); lp.type = 'lowpass';
      input.connect(g); g.connect(lp); lp.connect(sp); sp.connect(callBus);
      setPos = (x, z) => {
        const d = Math.max(1, Math.hypot(x, z)); sp.pan.value = Math.max(-1, Math.min(1, x / d));
        g.gain.value = 6 / (6 + 0.9 * Math.max(0, d - 6)); lp.frequency.value = z < 0 ? 2200 : 12000; send.gain.value = Math.min(0.9, 0.25 + d / 60);
      };
    }
    setPos(x, z); return { input, setPos };
  }
  function speakName(name, V, fake, gain) { // English mode: the browser says the name too (not positional; quiet under the call)
    if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') return;
    try {
      const vs = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)); if (!vs.length) return;
      const fem = v => /zira|female|susan|hazel|samantha|aria|jenny/i.test(v.name), pool = vs.filter(v => v.localService).length ? vs.filter(v => v.localService) : vs;
      const spoken = toLatin(name), u = new SpeechSynthesisUtterance(`${spoken}... ${spoken}...`);
      u.voice = (V.gender === 'f' ? pool.find(fem) : pool.find(v => !fem(v))) || pool[0];
      u.pitch = Math.max(0.1, V.ttsPitch * (fake ? 0.72 : 0.95)); u.rate = V.ttsRate * 0.6; u.volume = Math.min(1, 0.3 * gain);
      speechSynthesis.speak(u);
    } catch { /* no speech: the synthesised call carries it */ }
  }
  function callName(name, o = {}) {
    if (typeof o === 'number') { if (ready || init()) legacyCall(name, o, arguments[2]); return null; } // the old (name, pan, onCall)
    if (!ready && !init()) return null;
    const { voice = null, fake = true, reps = 2, gain = 1, onCall = null } = o;
    const x = Number.isFinite(o.x) ? o.x : rnd(-25, 25), z = Number.isFinite(o.z) ? o.z : rnd(-25, 25);
    const V = voiceParams(voice);
    if (!V) { legacyCall(name, Math.max(-1, Math.min(1, x / Math.max(1, Math.hypot(x, z)))), onCall); if (fake && (o.radio ?? radioPerk)) radioCrackle({ gain }); return { dur: 4, stop() {} }; }
    const sp = spatial(x, z), t0 = AC.currentTime + 0.05, en = (o.lang || getLang()) === 'en' && o.tts !== false;
    const call = synthCall(AC, name, V, sp.input, { t0, reps, eerie: fake, gain: gain * (en ? 0.7 : 1), noise: whiteBuf });
    if (en) speakName(name, V, fake, gain);
    const extra = [];
    if (fake) { // what is under it: a low breath and a sub that should not be there
      const w = AC.createBufferSource(), wf = AC.createBiquadFilter(), wg = AC.createGain(); w.buffer = noiseBuf; w.loop = true; wf.type = 'bandpass'; wf.frequency.value = 900; wf.Q.value = 1.5;
      w.connect(wf); wf.connect(wg); wg.connect(sp.input); env(wg, t0, 0.8, call.dur * 0.6, call.dur * 0.4, 0.05 * gain); w.start(t0, Math.random() * 2); w.stop(t0 + call.dur + 0.2);
      const d = AC.createOscillator(), dg = AC.createGain(); d.type = 'sine'; d.frequency.setValueAtTime(55, t0); d.frequency.linearRampToValueAtTime(48, t0 + call.dur);
      d.connect(dg); dg.connect(sp.input); env(dg, t0, 0.8, call.dur * 0.5, call.dur * 0.5, 0.05 * gain); d.start(t0); d.stop(t0 + call.dur + 0.2);
      extra.push(w, d);
      if (o.radio ?? radioPerk) radioCrackle({ dur: Math.min(2.2, call.dur * 0.5), gain });
    }
    onCall?.(name);
    return { dur: call.dur, setPos: sp.setPos, stop() { call.stop(); for (const s of extra) try { s.stop(); } catch { /* done */ } } };
  }

  // ---- the radio: static, a squelch at each end and pops, band-limited like a walkie-talkie, on the voice bus
  function radioCrackle({ dur = 1.4, gain = 1 } = {}) {
    if (!ready && !init()) return;
    const t = AC.currentTime + 0.03, s = AC.createBufferSource(), hp = AC.createBiquadFilter(), lp = AC.createBiquadFilter(), sh = AC.createWaveShaper(), g = AC.createGain(), out = AC.createGain();
    s.buffer = whiteBuf; s.loop = true; hp.type = 'highpass'; hp.frequency.value = 300; lp.type = 'lowpass'; lp.frequency.value = 3000;
    const curve = new Float32Array(256); for (let i = 0; i < 256; i++) { const k = i / 127.5 - 1; curve[i] = Math.tanh(k * 3); } sh.curve = curve;
    out.gain.value = 0.5 * gain; s.connect(hp); hp.connect(lp); lp.connect(sh); sh.connect(g); g.connect(out); out.connect(callBus);
    // the crackle: the level jumps every few milliseconds, with the odd loud pop and a dropout
    g.gain.setValueAtTime(0.0001, t);
    for (let k = t + 0.02; k < t + dur; k += rnd(0.012, 0.05)) { const r = Math.random(); g.gain.setValueAtTime(r < 0.08 ? 1 : r < 0.18 ? 0.02 : rnd(0.12, 0.4), k); }
    g.gain.setValueAtTime(0.5, t + dur); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.18); // the squelch tail
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.25);
    for (const k of [t, t + dur]) { // the squelch clicks
      const o = AC.createOscillator(), og = AC.createGain(); o.type = 'square'; o.frequency.value = rnd(1100, 1500); o.connect(og); og.connect(lp);
      og.gain.setValueAtTime(0.0001, k); og.gain.exponentialRampToValueAtTime(0.25, k + 0.004); og.gain.exponentialRampToValueAtTime(0.0001, k + 0.04); o.start(k); o.stop(k + 0.05);
    }
  }

  // ---- the azan, from a loudspeaker somewhere across the rooftops
  function registerAzan(kind, url) { azanFiles[kind] = url; azanBufs.delete(kind); }
  function loadAzan(kind) {
    const s = azanBufs.get(kind); if (s) return Promise.resolve(s);
    const url = azanFiles[kind]; if (!url || !AC) return Promise.resolve('missing');
    const p = fetch(url).then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(b => AC.decodeAudioData(b))
      .then(buf => { azanBufs.set(kind, buf); return buf; }, e => { console.warn(`azan ${kind} unavailable, using the placeholder`, e); azanBufs.set(kind, 'missing'); return 'missing'; });
    azanBufs.set(kind, p); return p;
  }
  function preloadAzan(kind) { if (!ready && !init()) return Promise.resolve(null); return loadAzan(kind); }
  // the PA: horn band (no lows, no air), a little overdrive, a gate (the cut), then a long city reverb with slap echoes
  function paChain(gain) {
    if (!paIR) paIR = makeIR(4.2, 1.8, 0.5, [[0.17, 0.45], [0.38, 0.32], [0.71, 0.22], [1.15, 0.14], [1.7, 0.08]]);
    const input = AC.createGain(), hp = AC.createBiquadFilter(), pk = AC.createBiquadFilter(), lp = AC.createBiquadFilter(), sh = AC.createWaveShaper(), gate = AC.createGain();
    const dry = AC.createGain(), verb = AC.createConvolver(), wet = AC.createGain(), out = AC.createGain();
    hp.type = 'highpass'; hp.frequency.value = 280; pk.type = 'peaking'; pk.frequency.value = 2000; pk.gain.value = 4; pk.Q.value = 0.8; lp.type = 'lowpass'; lp.frequency.value = 4300;
    const curve = new Float32Array(512); for (let i = 0; i < 512; i++) { const k = i / 255.5 - 1; curve[i] = Math.tanh(k * 1.8) / Math.tanh(1.8); } sh.curve = curve;
    verb.buffer = paIR; dry.gain.value = 0.4; wet.gain.value = 0.75; out.gain.value = gain;
    input.connect(hp); hp.connect(pk); pk.connect(lp); lp.connect(sh); sh.connect(gate); gate.connect(dry); gate.connect(verb); verb.connect(wet); dry.connect(out); wet.connect(out); out.connect(azanBus);
    return { input, gate, out };
  }
  // the placeholder: a sung line in a Bayati-like mode (D, E half-flat, F, G, A, B-flat, C) on a sustained vowel voice.
  // Each phrase recites on one tone, turns a slow melisma on its long vowel and holds its last vowel with a widening
  // vibrato, falling back to the phrase's rest note; the phrases climb through the call and come home to the tonic.
  // Vowel lengths only follow the azan's shape; nothing is spoken.
  const BAYATI = [0, 1.5, 3, 5, 7, 8, 10];
  const AZ_P = {
    takbir: [['a', 0.35], ['a', 1.7, 'm'], ['u', 0.35], ['a', 0.4], ['a', 2.6, 'h']],
    shahadaA: [['a', 0.3], ['a', 0.3], ['u', 0.3], ['a', 0.35], ['a', 1.3, 'm'], ['i', 0.3], ['a', 0.9, 'm'], ['a', 0.3], ['i', 0.3], ['a', 0.35], ['a', 2.4, 'h']],
    shahadaB: [['a', 0.3], ['a', 0.3], ['u', 0.3], ['a', 0.3], ['u', 0.3], ['a', 1.1, 'm'], ['a', 0.3], ['a', 0.3], ['u', 0.3], ['u', 0.3], ['a', 2.4, 'h']],
    hayya: [['a', 0.35], ['a', 1.5, 'm'], ['a', 0.4], ['a', 0.35], ['a', 0.35], ['a', 2.8, 'h']],
    fajr: [['a', 0.3], ['a', 0.3], ['a', 1.1, 'm'], ['u', 0.3], ['a', 0.35], ['u', 0.35], ['i', 0.3], ['a', 0.35], ['o', 2.4, 'h']],
    tahlil: [['a', 0.35], ['i', 0.3], ['a', 1.4, 'm'], ['i', 0.3], ['a', 0.3], ['a', 3.2, 'h']],
  };
  function azanPlan(kind) { // [phrase, base degree, rest degree]
    const p = [['takbir', 0, 0], ['takbir', 2, 0], ['takbir', 0, 0], ['takbir', 2, 0], ['shahadaA', 2, 1], ['shahadaA', 4, 2], ['shahadaB', 2, 1], ['shahadaB', 4, 2],
      ['hayya', 4, 2], ['hayya', 5, 4], ['hayya', 4, 2], ['hayya', 5, 4]];
    if (kind === 'fajr') p.push(['fajr', 2, 1], ['fajr', 4, 2]);
    p.push(['takbir', 2, 0], ['takbir', 0, 0], ['tahlil', 0, 0]);
    return p;
  }
  function synthAzan(kind, dest, t0) {
    const T = 220, f = d => { const k = ((d % 7) + 7) % 7, o = Math.floor(d / 7); return T * Math.pow(2, (BAYATI[k] + 12 * o) / 12); };
    const slow = kind === 'fajr' ? 1.15 : kind === 'maghrib' ? 0.92 : 1, gap = kind === 'maghrib' ? 2.4 : 3.2;
    const srcs = []; let t = t0;
    for (const [name, base, rest] of azanPlan(kind)) {
      const syl = AZ_P[name], len = syl.reduce((a, s) => a + s[1], 0) * slow, end = t + len;
      const o1 = AC.createOscillator(), o2 = AC.createOscillator(), mix = AC.createGain(), vib = AC.createOscillator(), vg = AC.createGain(), e = AC.createGain();
      const b1 = AC.createBiquadFilter(), b2 = AC.createBiquadFilter(), b3 = AC.createBiquadFilter(), body = AC.createBiquadFilter(), g3 = AC.createGain(), gb = AC.createGain();
      o1.type = 'sawtooth'; o2.type = 'triangle'; o2.detune.value = 4; mix.gain.value = 0.5; o1.connect(mix); o2.connect(mix);
      vib.frequency.value = 5.3; vg.gain.value = 0; vib.connect(vg); vg.connect(o1.frequency); vg.connect(o2.frequency);
      b1.type = b2.type = b3.type = 'bandpass'; b1.Q.value = 5; b2.Q.value = 7; b3.frequency.value = 2900; b3.Q.value = 4; g3.gain.value = 0.45; // the singer's ring
      body.type = 'lowpass'; body.frequency.value = 700; gb.gain.value = 0.25;
      mix.connect(b1); mix.connect(b2); mix.connect(b3); mix.connect(body); b3.connect(g3); body.connect(gb);
      for (const n of [b1, b2, g3, gb]) n.connect(e);
      e.connect(dest);
      // breath before the phrase
      const br = AC.createBufferSource(), bf = AC.createBiquadFilter(), bg = AC.createGain(); br.buffer = whiteBuf; bf.type = 'bandpass'; bf.frequency.value = 1200; bf.Q.value = 1;
      br.connect(bf); bf.connect(bg); bg.connect(e); bg.gain.setValueAtTime(0.0001, t - 0.35); bg.gain.exponentialRampToValueAtTime(0.06, t - 0.12); bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      br.start(Math.max(AC.currentTime, t - 0.35), Math.random() * 0.5); br.stop(t + 0.1);
      e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(0.6, t + 0.18);
      let k = t; const fr = [o1.frequency, o2.frequency];
      for (const x of fr) x.setValueAtTime(f(base) * 0.985, t);
      for (const [vw, d0, shape] of syl) {
        const d = d0 * slow, [F1, F2] = { a: [780, 1200], u: [330, 800], i: [300, 2200], o: [500, 860] }[vw];
        b1.frequency.setTargetAtTime(F1, k, 0.03); b2.frequency.setTargetAtTime(F2, k, 0.03);
        if (k > t + 0.05) { e.gain.setTargetAtTime(0.42, k - 0.03, 0.012); e.gain.setTargetAtTime(0.6, k + 0.02, 0.03); } // the syllable's onset
        if (shape === 'm') { // the melisma: a slow turn around the note above
          const path = [base + 1, base + 2, base + 1, base, base + 1, base], step = d / path.length;
          path.forEach((dg, i) => { const from = f(i ? path[i - 1] : base); for (const x of fr) { x.setValueAtTime(from, k + i * step + step * 0.55); x.exponentialRampToValueAtTime(f(dg), k + (i + 1) * step); } }); // hold, then glide
        } else if (shape === 'h') { // the held vowel: up a step, settle, widening vibrato, then down to rest
          for (const x of fr) { x.exponentialRampToValueAtTime(f(base + 1), k + d * 0.15); x.setValueAtTime(f(base + 1), k + d * 0.3); x.exponentialRampToValueAtTime(f(base), k + d * 0.42); x.setValueAtTime(f(base), k + d * 0.78); x.exponentialRampToValueAtTime(f(rest), k + d * 0.97); }
          vg.gain.setValueAtTime(0, k); vg.gain.linearRampToValueAtTime(f(base) * 0.012, k + d * 0.7);
        } else for (const x of fr) x.exponentialRampToValueAtTime(f(base), k + Math.min(0.08, d * 0.5));
        k += d;
      }
      e.gain.setValueAtTime(0.6, end - 0.5); e.gain.exponentialRampToValueAtTime(0.0001, end + 0.25);
      for (const n of [o1, o2, vib]) { n.start(t); n.stop(end + 0.3); srcs.push(n); }
      srcs.push(br); t = end + gap * (0.85 + Math.random() * 0.3);
    }
    return { dur: t - t0, stop() { for (const s of srcs) try { s.stop(); } catch { /* done */ } } };
  }
  async function azan(kind, { cutAt = null, offset = 0, gain = 1, onEnd = null } = {}) {
    if (!ready && !init()) return null;
    stopAzan(0.3);
    const tok = azanTok = {};
    const buf = azanFiles[kind] ? await loadAzan(kind) : 'missing';
    if (azanTok !== tok) return null; // stopped or replaced while it loaded
    const ch = paChain(gain), t0 = AC.currentTime + 0.05; let play;
    if (buf && buf !== 'missing') {
      const s = AC.createBufferSource(); s.buffer = buf; s.connect(ch.input); s.start(t0, Math.max(0, Math.min(offset, buf.duration - 0.1)));
      play = { dur: buf.duration - offset, stop: () => { try { s.stop(); } catch { /* done */ } } };
    } else play = synthAzan(kind, ch.input, t0); // (offset applies to recordings only)
    let dur = play.dur;
    if (Number.isFinite(cutAt) && cutAt >= 0) { // the power dies mid-word: the dry signal stops dead, the echo rings out
      const tc = t0 + cutAt; ch.gate.gain.setValueAtTime(1, tc); ch.gate.gain.linearRampToValueAtTime(0, tc + 0.006);
      dur = Math.min(dur, cutAt);
    }
    const cur = azanNow = { kind, t0, dur, synthetic: !(buf && buf !== 'missing'), ch, stop: play.stop, timer: null };
    cur.timer = setTimeout(() => { if (azanNow === cur) { azanNow = null; setTimeout(() => cur.stop(), 4500); } onEnd?.(kind); }, (dur + 0.1) * 1000);
    return { duration: dur, synthetic: cur.synthetic };
  }
  function stopAzan(fade = 0.6) {
    azanTok = null; const a = azanNow; if (!a) return; azanNow = null; clearTimeout(a.timer);
    const t = AC.currentTime, g = a.ch.out.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + Math.max(0.005, fade));
    setTimeout(() => a.stop(), (Math.max(0.005, fade) + 0.1) * 1000);
  }

  // ---- silence: every ambience and music bus fades out (and back to where it was)
  function silence(on, fade = 1.5) {
    if (!ready && !init()) return;
    on = !!on; if (on === silenced) return; silenced = on;
    const out = getOut(), t = AC.currentTime, f = Math.max(0.005, fade);
    const gs = out ? { amb: out.amb.gain, music: out.music.gain } : { amb: master.gain, music: musicBus.gain };
    if (on) silSaved = { amb: gs.amb.value, music: gs.music.value };
    for (const k of ['amb', 'music']) {
      const g = gs[k]; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(on ? 0 : (silSaved ? silSaved[k] : 1), t + f);
    }
  }

  // ---- the Nishi score
  function initScore() {
    const t = AC.currentTime, out = AC.createGain(); out.gain.value = 1; out.connect(musicBus);
    // a cave: a generated 3.5 s impulse (decaying noise, darker as it fades)
    const len = AC.sampleRate * 3.5 | 0, ir = AC.createBuffer(2, len, AC.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0; for (let i = 0; i < len; i++) { const k = i / len; lp += (Math.random() * 2 - 1 - lp) * (0.5 - 0.42 * k); d[i] = lp * Math.pow(1 - k, 2.2); } }
    const verb = AC.createConvolver(); verb.buffer = ir; const wet = AC.createGain(); wet.gain.value = 0.9; verb.connect(wet); wet.connect(out);
    // drone: D1 and a beating neighbour through a breathing low-pass
    const dA = AC.createOscillator(), dB = AC.createOscillator(), dF = AC.createBiquadFilter(), dG = AC.createGain(), br = AC.createOscillator(), brG = AC.createGain();
    dA.type = dB.type = 'sawtooth'; dA.frequency.value = 36.7; dB.frequency.value = 37.25; dF.type = 'lowpass'; dF.frequency.value = 120; dF.Q.value = 4;
    br.frequency.value = 0.11; brG.gain.value = 70; br.connect(brG); brG.connect(dF.frequency);
    dA.connect(dF); dB.connect(dF); dF.connect(dG); dG.gain.value = 0; dG.connect(out); dG.connect(verb);
    // cluster: D3, E-flat 3, A-flat 3, each swelling at its own slow rate
    const cG = AC.createGain(); cG.gain.value = 0; const cF = AC.createBiquadFilter(); cF.type = 'bandpass'; cF.frequency.value = 600; cF.Q.value = 0.8; cF.connect(cG); cG.connect(out); cG.connect(verb);
    const sweep = AC.createOscillator(), swG = AC.createGain(); sweep.frequency.value = 0.05; swG.gain.value = 380; sweep.connect(swG); swG.connect(cF.frequency); sweep.start(t);
    for (const [f, r] of [[146.83, 0.13], [155.56, 0.19], [207.65, 0.08], [311.13, 0.23]]) {
      const o = AC.createOscillator(), g = AC.createGain(), l = AC.createOscillator(), lg = AC.createGain();
      o.type = 'triangle'; o.frequency.value = f; o.detune.value = (Math.random() - 0.5) * 14; l.frequency.value = r; lg.gain.value = 0.5; g.gain.value = 0.5;
      l.connect(lg); lg.connect(g.gain); o.connect(g); g.connect(cF); o.start(t); l.start(t);
    }
    dA.start(t); dB.start(t); br.start(t);
    score = { out, verb, dG, cG, cF, nextBeat: 0, nextGlass: 2, nextWhoosh: 6 };
  }
  // one heartbeat: lub-dub, a felt thump more than a sound
  function beat(t, vol) {
    for (const [dt, k] of [[0, 1], [0.17, 0.7]]) {
      const o = AC.createOscillator(), g = AC.createGain(); o.type = 'sine';
      o.frequency.setValueAtTime(62, t + dt); o.frequency.exponentialRampToValueAtTime(34, t + dt + 0.16);
      o.connect(g); g.connect(score.out); env(g, t + dt, 0.012, 0.03, 0.18, vol * k); o.start(t + dt); o.stop(t + dt + 0.3);
    }
  }
  // a glassy glide: a sine sliding between two dissonant pitches, with a slow vibrato, ringing in the reverb
  function glass(vol, pan) {
    const t = AC.currentTime + 0.05, o = AC.createOscillator(), vib = AC.createOscillator(), vg = AC.createGain(), g = AC.createGain(), p = panner(pan);
    const base = [587.3, 622.3, 830.6, 932.3, 1244.5][Math.random() * 5 | 0], dur = rnd(2.5, 5);
    o.type = 'sine'; o.frequency.setValueAtTime(base, t); o.frequency.exponentialRampToValueAtTime(base * (Math.random() < 0.5 ? 0.94 : 1.06), t + dur);
    vib.frequency.value = rnd(4, 7); vg.gain.value = base * 0.006; vib.connect(vg); vg.connect(o.frequency);
    o.connect(g); g.connect(p); p.connect(score.verb); p.connect(score.out);
    env(g, t, dur * 0.4, dur * 0.2, dur * 0.5, vol); o.start(t); vib.start(t); o.stop(t + dur * 1.2); vib.stop(t + dur * 1.2);
  }
  // a breath drawn in: noise swelling through a rising band
  function whoosh(vol, pan) {
    const t = AC.currentTime + 0.05, s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain(), p = panner(pan), d = rnd(1.4, 2.4);
    s.buffer = noiseBuf; f.type = 'bandpass'; f.Q.value = 3; f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(2400, t + d);
    s.connect(f); f.connect(g); g.connect(p); p.connect(score.verb); p.connect(score.out);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + d * 0.92); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.12);
    s.start(t, Math.random()); s.stop(t + d + 0.2);
  }
  // the stinger: a dissonant stab with a falling sub and a burst of air
  function stinger() {
    if (!ready || !score || AC.currentTime - lastStinger < 10) return;
    lastStinger = AC.currentTime; const t = AC.currentTime + 0.02;
    for (const f of [73.4, 77.8, 110, 155.6, 233.1, 466.2]) {
      const o = AC.createOscillator(), g = AC.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.97, t + 1.6);
      o.connect(g); g.connect(score.out); g.connect(score.verb); env(g, t, 0.008, 0.08, 1.5, 0.035); o.start(t); o.stop(t + 1.8);
    }
    const sub = AC.createOscillator(), sg = AC.createGain(); sub.type = 'sine'; sub.frequency.setValueAtTime(80, t); sub.frequency.exponentialRampToValueAtTime(28, t + 1.2);
    sub.connect(sg); sg.connect(score.out); env(sg, t, 0.005, 0.1, 1.1, 0.22); sub.start(t); sub.stop(t + 1.4);
    const n = AC.createBufferSource(), nf = AC.createBiquadFilter(), ng = AC.createGain(); n.buffer = noiseBuf; nf.type = 'highpass'; nf.frequency.value = 900;
    n.connect(nf); nf.connect(ng); ng.connect(score.verb); env(ng, t, 0.005, 0.05, 0.6, 0.12); n.start(t); n.stop(t + 0.8);
  }
  function updateScore(dt, s) {
    const want = Math.max(0, Math.min(1, s.threat || 0));
    threat += (want - threat) * Math.min(1, dt * (want > threat ? 1.2 : 0.35)); // swells in fast, lingers going out
    if (threat < 0.01 && !score) return;
    if (!score) initScore();
    const t = AC.currentTime, k = threat;
    score.dG.gain.setTargetAtTime(0.08 * Math.pow(k, 0.6), t, 0.3);
    score.cG.gain.setTargetAtTime(0.035 * Math.max(0, (k - 0.2) / 0.8) ** 1.3, t, 0.4);
    if (k > 0.35 && (score.nextBeat -= dt) <= 0) { // the heartbeat, quickening
      const bpm = 60 + 70 * (k - 0.35) / 0.65; score.nextBeat = 60 / bpm; beat(t + 0.02, 0.1 + 0.14 * k);
    }
    if (k > 0.15 && (score.nextGlass -= dt) <= 0) { score.nextGlass = rnd(2.5, 6) / (0.5 + k); glass(0.012 + 0.02 * k, (s.threatPan || 0) * 0.7 + rnd(-0.3, 0.3)); }
    if (k > 0.5 && (score.nextWhoosh -= dt) <= 0) { score.nextWhoosh = rnd(5, 11); whoosh(0.03 + 0.04 * k, s.threatPan || 0); }
  }

  function update(dt, s) {
    if (!ready && !init()) return;
    const day = s.day, night = day < 0.15, rainy = 1 - Math.min(0.8, s.rain);
    // wind: stronger and lower at night, gusting
    if ((T.gust -= dt) <= 0) {
      T.gust = rnd(3, 9); const t = AC.currentTime, base = night ? 0.055 : 0.035;
      windGain.gain.cancelScheduledValues(t); windGain.gain.setTargetAtTime(base * rainy * rnd(0.5, 1.6), t, rnd(0.8, 2.5));
      windBP.frequency.setTargetAtTime(night ? rnd(220, 380) : rnd(350, 650), t, 1.5);
    }
    if (music) updateScore(dt, s);
    const hush = threat > 0.15 || !!azanNow || silenced; // the tune steps aside for the Nishi score and the azan
    // the tune
    if (music && !hush && (T.phrase -= dt) <= 0) {
      const len = s.rain > 0.7 ? 0 : playPhrase(!night);
      T.phrase = len + (night ? rnd(14, 30) : rnd(10, 24));
    }
    if (music && !hush && (T.tanpura -= dt) <= 0) { // Pa Sa Sa Sa(low), round and round, quieter at night
      const f = [SA * 1.5 / 2, SA, SA, SA / 2][tanStep++ % 4]; pluck(f, AC.currentTime + 0.02, (night ? 0.018 : 0.022) * rainy); T.tanpura = night ? 1.6 : 1.25;
    }
    // day: a vacant city, and the few who are left
    if (!night && (T.day -= dt) <= 0) {
      T.day = rnd(25, 60) / Math.max(0.3, day);
      const r = Math.random(), pan = rnd(-0.9, 0.9);
      if (r < 0.3) playSnd('bell_rickshaw', 0.025 * rainy, rnd(0.85, 1), 0, 'amb');
      else if (r < 0.5) clank(pan, 0.012 * rainy);
      else if (r < 0.65) playSnd('dog_bark', 0.03 * rainy, rnd(0.8, 0.95), 0, 'amb');
      else if (r < 0.75) playSnd('horn_beep', 0.012 * rainy, rnd(0.9, 1), 0, 'amb');
      else creak(pan, 0.01 * rainy);
    }
    // night: a different place
    if (night && (T.night -= dt) <= 0) {
      T.night = rnd(12, 30);
      const r = Math.random(), pan = rnd(-1, 1);
      if (r < 0.35) howl(pan, 0.035 * rainy);
      else if (r < 0.6) creak(pan, 0.018);
      else whisper(pan, 0.012, 3 + (Math.random() * 4 | 0));
    }
    // the name call: a series of two, a few minutes apart, from the nearest lurking Nishi (or somewhere unseen in the dark)
    if (night && s.playerName) {
      T.call -= dt;
      if (callSeries > 0 && T.call <= 0) {
        // in a voice (s.callVoice: a friend's, from night 2) from about 25 m off, else the old breathy call
        if (s.callVoice) callName(s.playerName, { voice: s.callVoice, x: callX * 25, z: callZ * 25, fake: s.callFake ?? true, onCall: s.onCall });
        else legacyCall(s.playerName, callX, s.onCall);
        callSeries--; T.call = callSeries ? rnd(4, 7) : rnd(70, 150);
      } else if (callSeries === 0 && T.call <= 0) { // from a lurking Nishi, or somewhere unseen
        callX = s.nishiDir ? s.nishiDir.x : rnd(-1, 1);
        callZ = s.nishiDir && s.nishiDir.z ? s.nishiDir.z : (Math.random() < 0.5 ? -1 : 1) * Math.sqrt(Math.max(0, 1 - callX * callX));
        callSeries = 2; T.call = 0;
      }
    } else if (!night) { callSeries = 0; T.call = Math.max(T.call, 25); }
  }

  function setMusic(on) {
    music = on; try { localStorage.setItem('nishiMusic', on ? '1' : '0'); } catch { /* not saved */ }
    if (musicBus) musicBus.gain.setTargetAtTime(on ? 1 : 0, AC.currentTime, 0.3);
  }

  return {
    update, setMusic, stinger, get music() { return music; }, get threat() { return threat; },
    nameCall: callName, radioCrackle, setRadioPerk(on) { radioPerk = !!on; }, get radioPerk() { return radioPerk; },
    registerAzan, preloadAzan, azan, stopAzan, get azanPlaying() { return azanNow ? { kind: azanNow.kind, synthetic: azanNow.synthetic, at: AC.currentTime - azanNow.t0, dur: azanNow.dur } : null; },
    silence, get silenced() { return silenced; }, voiceParams,
  };
}
