// voices.js: survivors speak. Three layers, best first:
//   1. a recorded clip: assets/voices/<survivor>/<key>_<lang>.mp3 (bn or en), used when it exists (none ship yet)
//   2. in English, the browser's text-to-speech with that survivor's pitch and pace (there is no Bangla browser voice)
//   3. a synthesised voice of murmured syllables, its own pitch, timbre and pace per survivor, following the line's
//      length and intonation (a rise on questions). Works offline and in Bangla.
// Only one survivor talks at a time; a new line cuts the old one.
//
// const voices = createVoices({ getAC: () => audioContext or null, getLang: () => 'bn' | 'en', VOICES })
// voices.say(id, text, { key, gain })    key names a recorded clip (e.g. 'idle2'); gain 0..1 for distance
// voices.stop(), voices.speaking(), voices.voiceOf(id) -> the voice parameters (survivor or story cast) or null
//
// The story cast (CAST_VOICES, below) speaks through the same say(): the five friends (asif, saadad, shihab, mueen,
// nowshad), 'mother' (each player's mother), Rahim's family ('family_woman', 'family_child') and 'mufti'. Survivor ids
// in the VOICES passed in win over cast ids of the same name.
// synthCall(AC, name, V, dest, opts): a name called out across the dark in voice V (soundscape.js nameCall uses it).

const F = { a: [800, 1250], e: [480, 1900], i: [300, 2300], o: [520, 880], u: [340, 820], O: [600, 950] }; // vowel formants; O = Bangla inherent অ
const VOWELS = Object.values(F);
// the line's own vowels, syllable by syllable: Bangla vowel signs and letters, the inherent অ after a bare consonant,
// or English vowels. The murmur then carries the rhythm and vowel colour of what the subtitle says.
const BN_SIGN = { 'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'i', 'ে': 'e', 'ৈ': 'i', 'ো': 'o', 'ৌ': 'u', 'অ': 'O', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u', 'এ': 'e', 'ঐ': 'i', 'ও': 'o', 'ঔ': 'u' };
function vowelsOf(text) {
  const out = [], cs = [...text];
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i], code = c.codePointAt(0);
    if (BN_SIGN[c]) out.push(BN_SIGN[c]);
    else if (code >= 0x0995 && code <= 0x09B9 || code === 0x09DC || code === 0x09DF) { // a consonant: inherent vowel unless a sign or hasanta follows
      const nx = cs[i + 1] || '';
      if (!BN_SIGN[nx] && nx !== '্' && nx && !/[\s,.!?।]/.test(nx)) out.push('O'); // word-final অ is silent
    } else if (/[aeiou]/i.test(c)) out.push(c.toLowerCase());
    else if (/[,.!?।]/.test(c)) out.push('|'); // a breath
  }
  return out;
}

// the story cast: same fields as survivor_lines.js VOICES (base pitch Hz, formant scale, syllables per second, pitch
// wobble, waveform; text-to-speech gender, pitch and rate for English). Five young men kept apart in pitch, timbre and
// pace (the survivors sit at 92, 105, 128 and 140 Hz), two women, a child and an old man.
export const CAST_VOICES = {
  asif: { pitch: 116, formant: 0.98, rate: 8.0, wobble: 0.06, wave: 'sawtooth', gender: 'm', ttsPitch: 0.92, ttsRate: 1.0 }, // the engineer: level, steady
  saadad: { pitch: 134, formant: 1.05, rate: 9.2, wobble: 0.05, wave: 'triangle', gender: 'm', ttsPitch: 1.08, ttsRate: 1.12 }, // the radio operator: quick, clear
  shihab: { pitch: 150, formant: 1.08, rate: 8.4, wobble: 0.08, wave: 'sawtooth', gender: 'm', ttsPitch: 1.2, ttsRate: 1.02 }, // the medical student: lightest
  mueen: { pitch: 110, formant: 0.95, rate: 9.8, wobble: 0.13, wave: 'square', gender: 'm', ttsPitch: 0.85, ttsRate: 1.2 }, // the cricketer: fast, bouncy
  nowshad: { pitch: 97, formant: 0.89, rate: 7.0, wobble: 0.07, wave: 'square', gender: 'm', ttsPitch: 0.68, ttsRate: 0.94 }, // the mechanic: low, unhurried
  mother: { pitch: 200, formant: 1.12, rate: 6.2, wobble: 0.09, wave: 'triangle', gender: 'f', ttsPitch: 0.88, ttsRate: 0.84 }, // warm, older, slow
  family_woman: { pitch: 218, formant: 1.16, rate: 6.8, wobble: 0.11, wave: 'triangle', gender: 'f', ttsPitch: 1.0, ttsRate: 0.88 }, // Rahim's wife
  family_child: { pitch: 305, formant: 1.32, rate: 8.2, wobble: 0.1, wave: 'triangle', gender: 'f', ttsPitch: 1.75, ttsRate: 1.0 }, // Rahim's grandchild
  mufti: { pitch: 96, formant: 0.9, rate: 5.4, wobble: 0.05, wave: 'sawtooth', gender: 'm', ttsPitch: 0.7, ttsRate: 0.8 }, // older man, calm
};

// a name called out across the dark: the name's own vowels, the last one held with the rise and fall of a call
// ("Aa-siiif"), sung `reps` times with a breath between. `eerie` (a Nishi wearing the voice): each repeat a little slower,
// lower and darker, and breathier, so it is almost right. Renders into `dest` (any AudioNode); returns { dur, stop() }.
// opts: { t0, reps = 2, eerie = false, gain = 1, noise: AudioBuffer (white or brown noise for breath; made if absent) }
export function synthCall(AC, name, V, dest, { t0 = AC.currentTime + 0.05, reps = 2, eerie = false, gain = 1, noise = null } = {}) {
  let vs = vowelsOf(String(name || '')).filter(v => v !== '|').slice(0, 4);
  if (!vs.length) vs = ['a', 'o'];
  if (!noise) { noise = AC.createBuffer(1, AC.sampleRate | 0, AC.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const out = AC.createGain(); out.gain.value = 0.3 * gain; out.connect(dest);
  const srcs = [], pace = Math.sqrt(7 / V.rate);
  let t = t0;
  for (let r = 0; r < reps; r++) {
    const slow = 1 + (eerie ? 0.3 * r : 0.08 * r), low = eerie ? 1 - 0.07 * r : 1, fm = V.formant * (eerie ? 1 - 0.05 * r : 1), breath = eerie ? 0.35 + 0.15 * r : 0.12;
    for (let i = 0; i < vs.length; i++) {
      const last = i === vs.length - 1, dur = (last ? 0.85 : 0.24) * slow * pace, f = V.pitch * 1.22 * low * (1 + 0.05 * i); // a raised calling voice
      const [F1, F2] = F[vs[i]] || F.a;
      if (i > 0) { // the consonant before the syllable: a short hiss
        const c = AC.createBufferSource(), hp = AC.createBiquadFilter(), cg = AC.createGain(); c.buffer = noise; hp.type = 'highpass'; hp.frequency.value = 2600;
        c.connect(hp); hp.connect(cg); cg.connect(out); cg.gain.setValueAtTime(0.0001, t - 0.06); cg.gain.exponentialRampToValueAtTime(0.18, t - 0.03); cg.gain.exponentialRampToValueAtTime(0.0001, t);
        c.start(t - 0.06, Math.random() * 0.5); c.stop(t + 0.01); srcs.push(c);
      }
      const o = AC.createOscillator(), env = AC.createGain(), b1 = AC.createBiquadFilter(), b2 = AC.createBiquadFilter(), b3 = AC.createBiquadFilter();
      o.type = V.wave; o.frequency.setValueAtTime(f, t);
      if (last) { o.frequency.linearRampToValueAtTime(f * 1.12, t + dur * 0.35); o.frequency.linearRampToValueAtTime(f * (eerie ? 0.8 : 0.88), t + dur); } // the call's rise and fall
      else o.frequency.linearRampToValueAtTime(f * 1.03, t + dur);
      if (last) { const vib = AC.createOscillator(), vg = AC.createGain(); vib.frequency.value = 5 + Math.random(); vg.gain.value = f * (V.wobble * 0.12); vib.connect(vg); vg.connect(o.frequency); vib.start(t); vib.stop(t + dur + 0.05); srcs.push(vib); }
      b1.type = b2.type = b3.type = 'bandpass'; b1.frequency.value = F1 * fm; b2.frequency.value = F2 * fm; b3.frequency.value = 2800 * fm; b1.Q.value = 6; b2.Q.value = 8; b3.Q.value = 5;
      const g3 = AC.createGain(); g3.gain.value = 0.35; b3.connect(g3); g3.connect(env);
      o.connect(b1); o.connect(b2); o.connect(b3); b1.connect(env); b2.connect(env); env.connect(out);
      const n = AC.createBufferSource(), ng = AC.createGain(); n.buffer = noise; n.loop = true; ng.gain.value = breath; n.connect(ng); ng.connect(b1); ng.connect(b2); // breath through the same vowel
      const rel = last ? 0.35 : 0.06;
      env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(1, t + 0.05); env.gain.setValueAtTime(1, t + dur - rel); env.gain.exponentialRampToValueAtTime(0.0001, t + dur + rel);
      o.start(t); o.stop(t + dur + rel + 0.02); n.start(t, Math.random() * 0.5); n.stop(t + dur + rel + 0.02); srcs.push(o, n);
      t += dur + (last ? 0 : 0.03);
    }
    t += 0.7 * slow; // the breath between the two calls
  }
  return { dur: t - t0, stop() { for (const s of srcs) try { s.stop(); } catch { /* done */ } } };
}

export function createVoices({ getAC, getLang, VOICES, getOut = () => null }) {
  const voiceOf = id => (VOICES && VOICES[id]) || CAST_VOICES[id] || null;
  const outOf = AC => getOut() || AC.destination; // the mixer's voice bus
  const clipState = new Map(); // url -> 'missing' | AudioBuffer | Promise
  let current = null, endsAt = 0;

  function stop() {
    if (current) { try { current.stop(); } catch { /* already stopped */ } current = null; }
    try { if (speechSynthesis.speaking) speechSynthesis.cancel(); } catch { /* no TTS */ }
    endsAt = 0;
  }
  const now = () => performance.now() / 1000;
  const speaking = () => now() < endsAt || (typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking);

  function loadClip(url, AC) {
    const s = clipState.get(url);
    if (s) return s;
    const p = fetch(url).then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(b => AC.decodeAudioData(b))
      .then(buf => { clipState.set(url, buf); return buf; }, () => { clipState.set(url, 'missing'); return 'missing'; });
    clipState.set(url, p); return p;
  }

  function playBuffer(AC, buf, gain) {
    const s = AC.createBufferSource(), g = AC.createGain(); s.buffer = buf; g.gain.value = gain;
    s.connect(g); g.connect(outOf(AC)); s.start(); current = { stop: () => s.stop() }; endsAt = now() + buf.duration;
  }

  // English text-to-speech, local voices first (they do not send the text anywhere)
  let ttsVoices = null;
  function ttsVoice(gender) {
    if (typeof speechSynthesis === 'undefined') return null;
    ttsVoices = ttsVoices && ttsVoices.length ? ttsVoices : speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang));
    if (!ttsVoices.length) return null;
    const local = ttsVoices.filter(v => v.localService), pool = local.length ? local : ttsVoices;
    const fem = v => /zira|female|susan|hazel|samantha|aria|jenny/i.test(v.name);
    return (gender === 'f' ? pool.find(fem) : pool.find(v => !fem(v))) || pool[0];
  }
  function tts(text, V, gain, id) {
    const voice = ttsVoice(V.gender); if (!voice) return false;
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice; u.lang = voice.lang; u.pitch = V.ttsPitch; u.rate = V.ttsRate; u.volume = Math.min(1, gain * 1.6);
    // two male survivors would otherwise share a voice: alternate between the male voices by survivor
    if (V.gender === 'm') { const males = ttsVoices.filter(v => v.localService && !/zira|female/i.test(v.name)); if (males.length > 1) u.voice = males[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % males.length]; }
    speechSynthesis.speak(u); endsAt = now() + text.length / (14 * V.ttsRate);
    return true;
  }

  // the synthesised voice: one formant-filtered syllable after another
  function babble(AC, text, V, gain) {
    const vs = vowelsOf(text).slice(0, 34), n = Math.max(3, vs.filter(v => v !== '|').length), t0 = AC.currentTime + 0.03;
    const out = AC.createGain(); out.gain.value = 0.22 * gain;
    const soft = AC.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 3600; out.connect(soft); soft.connect(outOf(AC));
    const nodes = [], question = /[?？]\s*$/.test(text);
    let t = t0, i = -1;
    for (const vw of vs.length ? vs : Array(n).fill('a')) {
      if (vw === '|') { t += 0.16; continue; }
      i++;
      const dur = (0.55 + Math.random() * 0.7) / V.rate, k = i / Math.max(1, n - 1);
      const contour = question ? 1 + 0.25 * Math.max(0, k - 0.7) / 0.3 : 1.08 - 0.16 * k; // falling statements, rising questions
      const f = V.pitch * contour * (1 + (Math.random() * 2 - 1) * V.wobble);
      const [F1, F2] = F[vw] || VOWELS[(Math.random() * VOWELS.length) | 0];
      const o = AC.createOscillator(), env = AC.createGain(), b1 = AC.createBiquadFilter(), b2 = AC.createBiquadFilter();
      o.type = V.wave; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * (0.94 + Math.random() * 0.1), t + dur);
      b1.type = b2.type = 'bandpass'; b1.frequency.value = F1 * V.formant; b2.frequency.value = F2 * V.formant; b1.Q.value = 7; b2.Q.value = 9;
      env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(1, t + 0.018); env.gain.setValueAtTime(1, t + dur * 0.65); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(b1); o.connect(b2); b1.connect(env); b2.connect(env); env.connect(out); o.start(t); o.stop(t + dur + 0.02);
      nodes.push(o);
      t += dur + (Math.random() < 0.18 ? 0.09 : 0.012); // the odd pause between words
    }
    current = { stop: () => { for (const o of nodes) try { o.stop(); } catch { /* done */ } } };
    endsAt = now() + (t - t0);
  }

  async function say(id, text, { key = null, gain = 1 } = {}) {
    const AC = getAC(), V = voiceOf(id); if (!V || !text) return;
    stop();
    const lang = getLang();
    if (AC && key) {
      const clip = await loadClip(`assets/voices/${id}/${key}_${lang}.mp3`, AC);
      if (clip !== 'missing' && clip) { stop(); playBuffer(AC, clip, gain); return; }
    }
    if (lang === 'en' && tts(text, V, gain, id)) return;
    if (AC) babble(AC, text, V, gain);
  }

  return { say, stop, speaking, voiceOf };
}
