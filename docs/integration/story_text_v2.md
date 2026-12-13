# story_text.js v2: the writer's dialogue script

`game/story_text.js` now follows the writer's script "নিশি: সংলাপ" (`docs/DIALOGUE_SCRIPT_raw.txt`) word for word. The script is canon. Test: `node --test game/dev/test/story_text.test.mjs`.

## Line fields (beyond `{ who, en, bn }`)

| field | meaning |
|---|---|
| `dir {en,bn}` | stage direction for the line. Never speak it. You may show it in brackets in a debug view. |
| `stage: true` | the whole line is a stage direction: show it as a caption and never voice it. `who` is `narrator`, or the actor (for example Rahim's "Silent. He adds wood to the fire."). The director already handles this. |
| `via` | `phone`, `radio` (Rahim's radio or a broadcast), `teamRadio` (the relay radio, so every player hears it), `morse` |
| `only` | a CAST id: only that player hears or sees the line |
| `to` | who the line is spoken to |
| `calls`, `voice`, `from` | for a Nishi line: who it calls, whose voice it uses (a CAST id, `mother`, `woman`, `child`, or a list), and where it comes from (`dark` or `shore`) |
| `crackle: true` | the radio crackles under the line. This is how players tell a Nishi call from a friend. |
| `whisper: true` | whispered: it does not wake the Nishi |
| `cue`, `at` | a named moment in the scene, and the suggested number of seconds after the scene starts (used in FLASH) |
| `clue: n` | the line carries Rahim's clue n |
| `needsRahim: true` | drop the line if Rahim was left behind (flag `rahimLeft`) |
| `needsFuel: true` | play the line only if the fuel cans were brought |
| `recorded: true`, `audio` | the line must use a real recording (Rahim's last two lines, the Isha and Fajr azans) |
| `fx` | the scene effects the line implies (`musicStop`, `searchlightOff`, `fuelLineCut`, `drift`, `horn`, `radioOn`, …) |
| `pause` | extra seconds of silence after the line |

New `who` ids: `nishi`, `family`, `signal`, `all`. `whoName()` returns `''` for these ids. Use `SPEAKERS[id]` for the label (it also has the script's spelling **মুঈন**; CAST in story.js has মুয়ীন).

## Exports: what they are and when they play

| export | shape | scene | when it plays (from the script's scene header) |
|---|---|---|---|
| `PARTS`, `partForBeat(b)` | `[{ id, beats[], start, en, bn, sub{en,bn} }]` | part titles | Show a title card when a part's `start` scene begins. Part 5 starts at 5.1 (day 3, still beat 7), not at beat 8. |
| `SCENES` | `{ '0.1': { part, beat, title, when, note?, optional? } }` | every scene | Reference only: `when` is the trigger the script gives. |
| `SPEAKERS` | `{ id: {en,bn} }` | – | speaker labels |
| `PHONE` | `{ from, time, text, when, reply }` | 0.1 | Day 0, 4:44 PM, on all five phones at once (`note` removed) |
| `CAR` | `{ when, lines }` (cue `leaveKhilkhet` / `airport`) | 0.2 | When Asif's car starts moving (Asif, Shihab). The `airport` lines play when Saadad gets in. |
| `GROUP_CALL` | `{ when, lines }` (via phone) | 0.3 | After the car gets on the expressway. Every player hears it. |
| `JOURNEYS[start]` | `{ place, intro, text, goal, lines }` | 0.2/0.3 | `intro` 3 s after the phone card (already wired). `lines` = this start's car lines. |
| `JOURNEY_BARKS` | CAR + GROUP_CALL | 0.2–0.3 | kept |
| `ADDA` | 9 lines | 0.4 | When everyone is within 15 m of the stall (already wired) |
| `FLASH` | 16 lines, each with `cue` and `at` | part 1 | 6:15 PM. **Retime the director to use `l.at`.** The old CUE table plays only 10 of the cues, and in a different order. The new cues are `car`, `phone`, `ammu`, `answered`, `noCall`, `wood`. The `mother` line (all names) is the per-player `FLASH_CALL`. |
| `FLASH_CALL[0]` | `{name}… {name}… বাবা, বাসায় আয়…` | part 1 | each player's own name in their mother's voice |
| `WAKE`, `DAY1_RULE` | stage line; 5 lines | 2.1 | Day 1, 8 AM, waking by the fire. The last line of DAY1_RULE is the group job (feed_rahim). |
| `JOINT_TASK.parts[].ask` | lines | 2.2 | When each part starts, Rahim tells that player (`to`). `done` is now a HUD confirmation with `speaker: 'narrator'`, because the script has no done lines: show it with `say`, not `talk`. |
| `RADIO_FRAGMENTS` | `intro` (stage), `fragments[role]` = **a line** `{who:'radio', only, district}`, `after` | 2.3 | When the radio is switched on. Each player hears only their own fragment. This fixes the old code that pushed `{district,line}` as a line. |
| `MOSQUE` | `{ note{title,text,from}, enter, read, radio, lines, located }` | 3.1 | Day 1, noon, in Baitul Mukarram. When the note is found, show `note` to every player and play `lines` (already wired). **`located` plays once Saadad has listened from two stations.** Nowshad's line in it is clue 4. |
| `TRAIN` | `{ when, lines }` with cue `dusk`, `doors`, `found`, `treat`, `petni`, `walkway`, `cab`, `depart` | 3.2 | At dusk on the viaduct. Play each line at its rescue step. |
| `DUSK` | stage line | 3.2 | when the train is reached (already wired) |
| `FIRST_AZAN` | `{ ask, azan, after, revival }` | 3.3 | Back at the mosque: `ask` first (fuel and wudu), then at 8 PM the `azan` (a real recording), then `after` and `revival` |
| `MUFTI` | as before. `search` = MOSQUE.lines, `located`, `rescue[].bark`, `petniSides`, `firstWords`, `generator`, `wudu`, `isha`, `revival`, `fajr` = FAJR.lines | 3.x, 9.3 | as wired. `generator.done` and `wudu.done` are HUD text. |
| `DROPOFF.stops[]` | `{ id, who, pin, lines }` | 4.1 | Day 2, dawn: the first line at the mosque, then the lines at each stop as the passenger gets out |
| `MENTORS` | `{ babul, nusrat, sumon, imran, rahim }`, each `{ to, lines }` | 4.2 | When each player reaches their district. Rahim's line goes to Mueen **over the radio, once the stadium lights are on**. main.js `QUESTS` still has its own mentor text, so replace it with these lines. |
| `RELAY` | 2 lines (teamRadio) | 4.3 | When Saadad sets up the antenna at Uttara North. `DISTRICT_TASKS.relay.done` = line 0. |
| `DISTRICT_TASKS[]` | as before, plus `ask` (the mentor's script line) | 4.2 | `done` is the script line for relay and stadium and HUD text for the others |
| `FIRST_NIGHT_ALONE` | `{ when, lines }` | 4.4 | Night 2. A fake Asif calls Saadad, and a fake Shihab calls Nowshad (`only`, `crackle`). The replies come on the team radio. Mueen sees the umbrella man. |
| `NIGHT_CALLS` | as before. `calls` are templates from 4.4, `saadadWarn` has `{friend}`, `chaya` = Mueen's line | 4.4 | other nights |
| `IMRAN_BROADCAST` | `{ intro[2], on, off }` | 5.1 | Day 3, Gulshan 2, after Saadad brings 3 water. Saadad chooses: play `on` or `off`. `CHOICES.imran` points at these lines (`atGhat` removed). |
| `SIGNALS_NINE` | `{ arrive, real, fake, realise[3], plan[4], lines }` | 5.2 | Day 3, 9 PM, both signals at once. **The fake signal is now "Tonight. The ghat upriver. Come alone."** and is no longer "day 5, 04:00". |
| `CHOICES.signals` | `real.at5/at7` (the same text), `fake.text`, `real.outcome` = the Lalbagh plan, `fake.realise` | 5.2 | The script has no choice here. Saadad works it out (see the mechanics below). `fake.outcome` and `ambush` were removed. |
| `PICKUP` | `start`, `stops[]` (ids `uttara mirpur tejgaon kawran shahbag dhanmondi mosque lalbagh`), `whisper`, `nightfall`, `nightBarks` | 6.1 | Day 4, 5 PM: one line at each stop. The stop id is now `kawran`, to match the director key, which fixes the old `kawranbazar` miss. The two whispers after Rahim boards are heard only by Saadad and Mueen if you like. Play `nightfall` as darkness falls. |
| `CHOICES.leaveRahim` | `title, prompt, take, leave, left` = 6.2 lines | 6.2 | The driver drives past Dhanmondi |
| `RAHIM_LEFT_RADIO` | `{ bus{when,lines}, river{when,lines} }` | 6.2, 7.4 | `bus`: Rahim over the radio as the bus passes. `river`: plays on the launch instead of the betrayal, and the engine is **not** cut. |
| `AYESHA` | `welcome`, `reveal[4]`, `clue[3]` (the last is `way`), `tunnel`, `touched`, `objective` | 6.3 | Day 4 night, at the bakery (welcome + reveal + clue, already wired). **Filter `needsRahim` when `rahimLeft`.** |
| `TUNNEL` | `{ when, lines }`, cues `enter`, `answered`, `middle`, `near`, `exit` | 6.4 | Under the fort: `enter` on entry, `answered` at the first sleepwalkers, `middle` halfway, `near` (Rahim, `needsRahim`) near the end, `exit` when the ghat light is seen. Whispers do not wake the Nishi. |
| `GHAT` | `start`, `fuel`, `noFuel`, `daanob`, `hornStage`, `horn`, `at5`, `at7`, `countdown`, `barks` | 7.1 | From the tunnel exit until dawn: `start`, then `fuel` or `noFuel`, then `daanob` when the first Daanob appears, then `hornStage` and `horn` at 05:00 or 07:00 (`horn` is wired) |
| `RIVER` | `start` (Saadad's roles line), `calls` (the shore call), `exchange[2]`, `attack` = [calls, …exchange], `betrayal`, `betrayalRadio`, `engine` [start, done], `wheel` [take, clear], `posts`, `hud`, `overrun`, `answer` | 7.2 | After leaving the ghat. `motive` was removed: the script never explains it. |
| `BETRAYAL` | `{ note, lines }`, cues `walk plead searchlight engineDead what musicStop lastLine family step after` | 7.3 | On the river (wired at 40–62 s). **The music stops on `musicStop`, immediately before the last line.** The two Rahim lines are real recordings. |
| `RAHIM_LAST_LINE`, `FAMILY_VOICES` | as before (+ `dir`, `recorded`) | 7.3 | |
| `LAST_FIGHT` | `{ lines, reviveTpl }`, cues `take engineStart stern revive engineDone clear` | 9.1 | After Rahim is gone, as the Nishi climb aboard: `take` when Asif takes the wheel, `engineStart` and `engineDone` for Nowshad's restart, `revive` when Shihab lifts a downed friend (`reviveTpl` has `{name}`) |
| `AYESHA_SACRIFICE` | `{ order, ayesha[2], babul[1], sumon[1] }` | 9.2 | When the deck is overrun (see the mechanics below) |
| `FAJR` | 3 lines | 9.3 | First light: the Mufti gives the Fajr azan on deck (a real recording), then Saadad and Asif |
| `ENDINGS` | `dawn`, `ayesha`, `riverTakesMore`, `alone` (the script's four, see `order`) + `oneOfUs` (an alias of riverTakesMore) + `leftBehind` (an alias of dawn). Each has `{ title, lines, names: 'none' or 'ayesha' or 'lost', nameTpl }`. `firstLight.name` = the name template. | 9.4 | Play only the lines of the ending that comes |
| `AFTER_CREDITS` | stage line + Rahim (via radio) | 9.5 | 9 PM on the launch, after the credits |
| `CLUES` | `{ id, beat, scene, lines: [], refs, recall }` | – | The clues now play inside their scenes (`clue: n` on the lines). `lines` is empty so the director's 25 s replay does nothing. Use `refs` to mark a clue as found. |
| `OBJECTIVES`, `OBJECTIVES_DRIVER`, `TASK_GATES` | unchanged HUD text | – | |

## New mechanics the script implies

1. **Part title cards** (`PARTS`), including part 5 inside beat 7.
2. **Per-player lines**: radio fragments (`only`), Rahim's asks at the joint task (`to`), mentors on arrival, and fake friend calls to one player (`only`).
3. **Team radio** (`via: 'teamRadio'`) after the relay. Everyone hears it, wherever they are. A fake voice comes with **radio crackle** (`crackle`) and only the target hears it.
4. **Two-station radio fix** in 3.1 before `MOSQUE.located`.
5. **The Isha azan at 8 PM and the Fajr azan on deck** are real recordings (`audio: 'azan:isha'`, `'azan:fajr'`). The Mufti stands on the deck for Fajr.
6. **Fake signal**: it says "tonight, the ghat upriver, come alone", it crackles more, and it comes from Dhanmondi. Saadad works this out without a choice. The Lalbagh plan is set on the team radio (`SIGNALS_NINE.plan`).
7. **The bus at the Dhanmondi stop**: stopping or driving past sets `rahimLeft`. When it is set, drop every line with `needsRahim` (6.1 whispers, 6.3 Rahim and the clue line, the 6.4 whisper) and play `RAHIM_LEFT_RADIO.river` instead of the betrayal. The engine is not cut in that case.
8. **The tunnel stealth rule**: loud talk or touching anyone wakes the Nishi. Whispers (`whisper`) are safe.
9. **The ghat**: Nowshad's `fuel` or `noFuel` line decides 05:00 or 07:00. Shihab's `daanob` warning plays when a Daanob appears: "move when it raises its arms" (a telegraphed arm-raise attack).
10. **Music stops before Rahim's last line** (`fx: ['musicStop']`), and the music stays silent through the family voices and his step into the dark.
11. **Shihab revives a downed friend on deck** (`LAST_FIGHT.reviveTpl`).
12. **Ayesha's sacrifice**: if the deck is overrun, Ayesha walks to the stern rail and answers, and everyone shouts "Apa, no!!". If the deck is still overrun, Babul goes, then Sumon. The ending follows from who is lost: nobody lost → `dawn`, Ayesha only → `ayesha`, more than Ayesha → `riverTakesMore`, every friend down → `alone`. The director's current `firstLight()` key logic (`oneOfUs` and `leftBehind`) needs this mapping, and Rahim's name should not be read (the script reads only the lost).
13. **The `alone` ending** uses Rahim's and Ayesha's voices from the bank, as a Nishi.
14. **After the credits**: the radio switches itself on at 9 PM, and Rahim speaks "from the north".

## Script issues (for the writer)
- The 7.4 header says Rahim is left "at Lalbagh". In 6.2 he is left at Dhanmondi. The text is kept as written.
- In 0.2 and 4.4, the script's English is "Karwan Bazar". The HUD and map labels use "Kawran Bazar".
- Mueen is মুঈন in the script and মুয়ীন in CAST (story.js).
