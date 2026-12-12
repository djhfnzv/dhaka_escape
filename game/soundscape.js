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

export function createSoundscape({ getAC, playSnd, SND, getOut = () => null }) {
  let ready = false, AC = null, master, musicBus, windGain, windBP, noiseBuf;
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
    ready = true; return true;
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
  // the Nishi calls your name: a long, low, breathy call from one direction
  function nameCall(name, pan, onCall) {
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
    const hush = threat > 0.15; // the tune steps aside for the Nishi score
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
      if (callSeries > 0 && T.call <= 0) { nameCall(s.playerName, callX, s.onCall); callSeries--; T.call = callSeries ? rnd(4, 7) : rnd(70, 150); }
      else if (callSeries === 0 && T.call <= 0) { callX = s.nishiDir ? s.nishiDir.x : rnd(-1, 1); callSeries = 2; T.call = 0; } // from a lurking Nishi, or somewhere unseen
    } else if (!night) { callSeries = 0; T.call = Math.max(T.call, 25); }
  }

  function setMusic(on) {
    music = on; try { localStorage.setItem('nishiMusic', on ? '1' : '0'); } catch { /* not saved */ }
    if (musicBus) musicBus.gain.setTargetAtTime(on ? 1 : 0, AC.currentTime, 0.3);
  }

  return { update, setMusic, stinger, get music() { return music; }, get threat() { return threat; } };
}
