# Voices, name calls, the team radio and the azan: integration notes

Files: `game/voices.js`, `game/soundscape.js`, `game/net.js` (`createVoice` only). Tests: `node game/dev/test/voices_radio.test.mjs` (14 tests, fake Web Audio graph). `node game/dev/test/net.test.mjs` still passes 31 of 31.

Every existing API and behaviour is unchanged. Everything below is new and does nothing until main.js calls it.

## 1. Character voices (`voices.js`)

`CAST_VOICES` (exported) uses the same format as `survivor_lines.js` `VOICES`. Ids:

| Id | Who | Synth pitch (Hz) | Notes |
| --- | --- | --- | --- |
| `asif` | Asif | 116 | level, steady |
| `saadad` | Saadad | 134 | quick, clear |
| `shihab` | Shihab | 150 | lightest of the five |
| `mueen` | Mueen | 110 | fast, bouncy |
| `nowshad` | Nowshad | 97 | low, unhurried |
| `mother` | each player's mother | 200 | warm, older, slow (female TTS voice) |
| `family_woman` | Rahim's wife | 218 | female |
| `family_child` | Rahim's grandchild | 305 | TTS pitch 1.75 |
| `mufti` | Mufti Abdul Hakim | 96 | slowest (5.4 syllables/s) |

Every male voice, survivors included, has its own pitch. `voices.say(id, text, { key, gain })` now accepts these ids as well as the survivor ids. Bangla lines use the synthesised voice, English lines use `speechSynthesis`, and a recorded clip at `assets/voices/<id>/<key>_<lang>.mp3` beats both, as before. If a survivor id and a cast id ever clash, the survivor wins. `voices.voiceOf(id)` returns the parameters.

The cast ids match the story roles (`story.js ROLES`), so a player's synthetic voice is just `game.char.role`:

```js
voices.say('mufti', pick('Allahu akbar. Come inside.', 'আল্লাহু আকবার। ভেতরে আসো।'));
voices.say(game.char.role, line); // a friend's line, in their own voice
```

Rahim's last line (section 7) still needs a voice actor. These voices are placeholders for everything else.

## 2. Name calls (`soundscape.js`)

```js
scape.nameCall(name, { voice, x, z, fake = true, radio, reps = 2, gain = 1, lang, tts, onCall }) // -> { dur, stop(), setPos(x, z) } | null
```

- `voice`: any `CAST_VOICES` or survivor `VOICES` id (`'mother'`, `'asif'`, `'family_woman'`, `'rahim'` and so on). Leave it out, or pass an unknown id, to get the old breathy call.
- `x`, `z`: **listener-relative metres**. `x` is to the right and `z` is ahead (negative `z` is behind). These are not world coordinates. If you leave them out, the call comes from a random spot about 25 m away. The call goes through an HRTF `PannerNode` placed in the `AudioListener`'s frame. That works alone, where the listener sits at the origin, and in co-op, where `vchat.update(camera)` moves it. Browsers without listener AudioParams get a stereo pan with distance gain instead, plus a dull filter when the call is behind you. The night reverb gets wetter with distance. The call plays on the **voice bus**, so it still sounds after `scape.silence(true)`.
- What a call sounds like: the name's own vowels, sung twice, with the last vowel held in the rise and fall of a call ("Aa-siiif"). With `fake` (a Nishi wearing the voice), each repeat comes slower, lower, darker and breathier, with a breath and a sub drone underneath.
- `fake && (radio ?? radioPerk)` also plays `scape.radioCrackle()` at the same moment. Set the perk once per frame with `scape.setRadioPerk(on)`.
- Language: `lang` defaults to `getLang()`, a new optional `createSoundscape` option. In `'en'`, the browser's text-to-speech also says the name quietly in that voice's gender and pitch. It is not positional, so the synthesised call still gives the direction. In `'bn'` you hear only the synthesised call. Pass `tts: false` to turn the text-to-speech off.
- `onCall(name)` fires straight away (use it for the subtitle).
- The old form `scape.nameCall(name, pan, onCall)` still works.

Night calls: if `SCS.callVoice` is set, `update()`'s own two-call series uses that voice from about 25 m off, on the lurking Nishi's side. `SCS.callFake` defaults to true. If `callVoice` is not set, the calls are exactly as before.

```js
scape.radioCrackle({ dur = 1.4, gain = 1 }) // static, squelch clicks and pops, 300-3000 Hz, on the voice bus
```

## 3. Team radio (`net.js` `createVoice`)

```js
vchat.setRadio(on, { range = 60 } = {})   // default off
vchat.radio, vchat.radioRange, vchat.isRadio(id) // isRadio: heard over the radio right now (for a HUD icon)
```

When the radio is on, a remote player more than `range` m from the camera (with 4 m of hysteresis) skips the PannerNode. Their audio goes through a walkie-talkie chain instead: a 300-3000 Hz band-pass, light overdrive and a compressor, then out at one fixed level (0.9) into the chat bus. There is a squelch click and a faint hiss while they talk, and a squelch tail 0.35 s after they stop. Players nearer than `range` stay positional, as today. Mute still works, because the radio chain comes after the mute gain. The radio graph is only built the first time it is needed, so older browsers and the old tests are unaffected.

## 4. Azan (`soundscape.js`)

```js
scape.registerAzan(kind, url)  // kind: 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha'; nothing is fetched yet
scape.preloadAzan(kind)        // optional: fetch + decode now (do it a minute before a cut-off azan)
scape.azan(kind, { cutAt, offset = 0, gain = 1, onEnd }) // -> Promise<{ duration, synthetic } | null>
scape.stopAzan(fade = 0.6)     // 0 = dead stop
scape.azanPlaying              // { kind, synthetic, at, dur } | null
```

- The first `azan(kind)` fetches and decodes the registered file, then caches it. The sound goes through a distant loudspeaker chain: horn band (280 Hz to 4.3 kHz with a 2 kHz bump), slight overdrive, then a 4 s city reverb with slap echoes off far rooftops. It plays on `BUS.music`, not the N-toggle score bus, so turning the score off does not mute the azan. The music volume slider does scale it.
- `cutAt` is in seconds after playback starts. The dry signal stops dead, as if the power died mid-word, and the city's echo rings out for about a second. `offset` starts a recording partway in (recordings only).
- **Recordings: none are registered yet.** Until one is, or if a fetch fails, a **synthesised placeholder** plays. It follows the azan's phrase structure (4 takbir, 2+2 shahada, 2+2 hayya, the two extra Fajr phrases, 2 takbir, tahlil) as one sustained sung vowel line in a Bayati-like mode on A3. Each phrase recites on one tone, turns a slow melisma, holds its last vowel with a widening vibrato, and the line climbs through the call before resolving home. No words are spoken. It is meant to be respectful, but it is a stand-in: please replace it with permitted recordings (`maghrib` is a little quicker, `fajr` slower and longer). Lengths: about 2 min 40 s, and about 3 min for Fajr.
- While an azan plays, the tanpura tune steps aside.

## 5. Silence

```js
scape.silence(on, fade = 1.5); scape.silenced
```

`BUS.amb` and `BUS.music` fade to 0 over `fade` seconds. That covers wind, the city, rain, traffic, the night drone, the score and the azan. `silence(false)` ramps them back to the levels they had. Voices, name calls, the radio, effects and vehicles are left alone.

## 6. Exact code for main.js

**a. Create the soundscape with the language** (around line 1485):

```js
const scape = createSoundscape({ getAC: () => AC, playSnd, SND, getOut: () => BUS, getLang: () => lang });
```

**b. Keep silence through slider changes.** In `mixLevels()`, replace the `BUS.music` set and the `sfx/veh/amb` loop:

```js
  set(BUS.music, scape.silenced ? 0 : MIX_TRIM.music * VOL.music);
  for (const k of ['sfx', 'veh', 'amb']) set(BUS[k], k === 'amb' && scape.silenced ? 0 : MIX_TRIM[k] * VOL.sfx);
```

(`scape` is declared after `mixLevels`, but it is only read when the function runs, so this is fine.)

**c. Recordings** (when the other agent's files land; paths are an example):

```js
for (const k of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) scape.registerAzan(k, `assets/sounds/azan_${k}.mp3`);
```

Only register kinds whose files exist. A missing file just logs a warning and falls back to the placeholder.

**d. A helper for listener-relative positions** (next to `updateAmbience`):

```js
// a world point as metres to the right (x) and ahead (z) of where the player looks: for scape.nameCall
function relToMe(wx, wz) {
  const yaw = player.veh ? (player.veh.a - Math.PI / 2 + camState.yaw) : player.yaw, dx = wx - player.x, dz = wz - player.z;
  return { x: dx * Math.cos(yaw) - dz * Math.sin(yaw), z: -(dx * Math.sin(yaw) + dz * Math.cos(yaw)) };
}
```

**e. The radio perk and night calls in a friend's voice** (in `updateAmbience`, before `scape.update(dt, SCS)`):

```js
  scape.setRadioPerk(perk('radio'));
  // night 2 onwards (handoff beat 7): the Nishi call in a friend's voice, one friend per night
  const friends = ROLES.filter(r => r !== myRole());
  SCS.callVoice = game.day >= 2 && game.char?.role ? friends[game.day % friends.length] : null;
  SCS.callFake = true;
```

**f. The director's fx hooks.** Replace the current `nameCall` and `azan` entries in `fx` (around line 2464). The current `nameCall` passes world coordinates (`player.x + 30`) and probes `scape.nameCall.length`, which is 1, so today it always falls back to the old call:

```js
    nameCall(name, voice, o = {}) { // o: { x, z } relative to the player (relToMe), fake
      try { scape.nameCall(name, { voice, x: o.x ?? -10, z: o.z ?? -28, fake: o.fake ?? true, onCall: n => say(t('From the dark, someone calls your name: "{n}... {n}..." Do not answer.', { n })) }); }
      catch (e) { console.warn('[story] nameCall', e); }
    },
    azan(kind, cutAt) { return scape.azan(kind, cutAt == null ? {} : { cutAt }); },
    stopAzan(fade) { scape.stopAzan(fade); },
```

The existing `fx.silence(on)` (`scape.silence(on, 0.3)`) is right as it is.

**g. The white light** (`story_director.js` already calls `fx.azan('maghrib', 7.5)`, then at 7.5 s `fx.silence(true)`, then at 10 s `fx.nameCall(name, 'mother')`). That matches this API. Two suggestions:

- Call `scape.preloadAzan('maghrib')` when beat 2 (the adda) starts, so the cut lands 7.5 s into audible sound rather than 7.5 s after a download finishes.
- `azan()` returns a promise that resolves once playback starts. If the flash must sync exactly to the cut, start the flash timer from it: `ctx.fx.azan('maghrib', 7.5).then(() => { flashT = 0; })`.

**h. The team radio** (after the `relay` task, WP5, and whenever flags arrive):

```js
vchat.setRadio(!!game.flags?.relay);
```

Optional HUD: `vchat.isRadio(id)` tells you a teammate is coming over the radio.

**i. The river** (WP8, Rahim's betrayal):

```js
scape.silence(true, 0.2);                                   // music cuts to silence
// ... Rahim's recorded line on the voice bus ...
const shore = relToMe(bankX, bankZ);
scape.nameCall('রহিম', { voice: 'family_woman', ...shore, fake: true, reps: 2 });
setTimeout(() => scape.nameCall('রহিম', { voice: 'family_child', x: shore.x + 4, z: shore.z, fake: true, reps: 1 }), 1800);
// first light:
scape.silence(false, 3); scape.azan('fajr');
```

`fake: true` means the radio operator hears the crackle here too, which is the point. Use `fake: false` for a call that is really a person.

**j. After the credits** (beat 14): `voices.say('rahim', 'কেউ কি আছো? চা রেডি।')` followed by `scape.radioCrackle({ dur: 0.6 })` gives the radio feel. Use a recorded clip once one exists.

## 7. Levels (untested by ear)

Name calls play on the voice bus at 0.34 to cancel its ×3 trim, the synthesised call at 0.3, and the crackle at 0.5. The azan goes through `BUS.music` at `gain` (default 1). Radio voices play at 0.9 after the compressor. Tune these once you hear them in the game.
