# Dhaka Escape: story handoff (five friends)

Repo checked at commit `13c3faa` (13 Dec 2026, 16:50): "Baitul Mukarram, the dawn launch at Sadarghat, and a new cycle rickshaw".
This file is the source of truth for the new storyline. The Bangla script is in `Dhaka Escape Full Story Bangla.docx`.

## 1. The story in one paragraph

On an ordinary evening, Rahim Chacha messages five friends to come to his tea stall at Dhanmondi Lake. Asif, an engineer who can drive anything, drives from Khilkhet with Shihab, picks Saadad up at the airport and heads south. Mueen takes the metro from Mirpur, and Nowshad drives from Rampura. At maghrib the sky over Old Dhaka flashes white, every light and engine dies, the azan breaks off, and voices call people into the dark. The next morning the five rebuild Rahim's camp, then rescue Mufti Abdul Hakim from a stalled metro train. His first azan makes revival at Baitul Mukarram possible. Asif drives the team across Dhaka to their districts. For two nights each player is alone, and the Nishi call them in a friend's voice. On day 4 Asif drives a bus across the city to collect everyone and their mentors. Ayesha leads them through the tunnel under Lalbagh Fort to Sadarghat. The team boards the launch MV Bhorer Alo at dawn. On the river Rahim betrays them: he kills the searchlight and the engine, says **"আমার পরিবারের কাছে যাওয়ার জন্য এত কিছু করলাম।"**, and walks into the dark to his family's voices. Nowshad restarts the engine, Asif takes the wheel, and the Mufti's Fajr azan ends the night.

## 2. Settled decisions

- The launch is the repo's **MV Bhorer Alo** (`landmarks.js`), not "Buriganga Rani".
- The Nishi never enter Baitul Mukarram (as the repo already does). At night they gather outside and wait, so leaving the mosque is the danger.
- Mueen starts in Mirpur. Shihab rides in Asif's car.
- Asif drives the team in every shared journey (section 5).
- Every ending starts with Rahim's betrayal. Rahim never reaches the other side.
- There is no hidden-traitor player. The traitor is Rahim, an NPC.
- Story rooms take at most 5 players: one per character.

## 3. Cast

### Players (preset characters, one per player, unique per room)

| Character | Role (`bg` key) | Prologue start | Brings to Rahim | Mentor | District (days 2 to 4) |
| --- | --- | --- | --- | --- | --- |
| Asif | Engineer and driver (`driver`, new; replaces `rickshaw`) | Khilkhet, in his own car | Tea leaves | Babul (Kawran Bazar) | Kawran Bazar to Old Dhaka |
| Saadad | Radio operator (`radio`, new) | Hazrat Shahjalal Airport, arrival gate | A new battery radio | Imran (Gulshan 2) | Uttara and Gulshan |
| Shihab | Medical student (`doctor`) | Khilkhet, rides with Asif | Bandages | Nusrat (Shahbag) | Shahbag and Mohammadpur |
| Mueen | Cricketer (`cricketer`) | Mirpur, practice nets at the stadium | His bat | Rahim (Dhanmondi) | Mirpur |
| Nowshad | Mechanic (`mechanic`) | Rampura, in a car | Rahim's mended kettle | Sumon (Tejgaon) | Tejgaon and Badda |

Perks (`perk()` in `main.js` reads `game.char.bg`):

- `driver` (new): keeps the old rickshaw perk (half pedal stamina, rickshaws 25% faster) and adds better top speed and steering in every vehicle. Only the driver can drive the stalled train, the bus and the launch's wheel. If no player is the driver, anyone can.
- `radio` (new): the radio crackles when a name call is a Nishi, and shows the Petni's wail on the minimap. After the relay task, the radio carries team voice across the city.
- `doctor`, `mechanic`, `cricketer`: keep today's perks. Add: the doctor revives a downed teammate instantly; the mechanic builds barricades and forces jammed doors; the cricketer can carry fire on the bat for 60 s.

### NPCs

| NPC | Status in repo | Story job |
| --- | --- | --- |
| Rahim Chacha | Exists (tea stall) | Mentor, then traitor on the river |
| Nusrat, Babul, Sumon, Imran | Exist | Mentors; collected by the pickup bus |
| Ayesha Apa | Exists (Lalbagh, bakery trade) | Meeting point; tells the tunnel secret; leads the team through it |
| Mufti Abdul Hakim | **New** | Trapped on a stalled train; gives the azans; revival |
| Prologue crowd | **New** | 20 to 30 people at the stall and near each start; walk into the dark at the flash; their looks come back as Chaya |
| Rahim's family | **New, voices only** | A woman's and a child's voice from the shore on the river |

## 4. Timeline

| # | Beat | Time | Place | What happens | Done when |
| --- | --- | --- | --- | --- | --- |
| 0 | The message | Day 0, 16:44 | Each start | Phone message from Rahim: "আজ সন্ধ্যায় অবশ্যই দোকানে আসবা, বাবা। সবাই। কথা আছে।" | Shown to all |
| 1 | Journeys | 16:44 to 18:00 | Airport, Khilkhet, Mirpur, Rampura | Busy city. Asif drives Khilkhet, then the airport, then the Elevated Expressway to Dhanmondi. Mueen takes Line 6 from Mirpur 10 to Karwan Bazar, then a rickshaw. Nowshad drives from Rampura via Hatirjheel. | Each player within 15 m of the stall |
| 2 | The adda | On arrival | Tea stall | Short scripted chat. Mueen asks what Rahim wanted to say; Rahim: "চা খাও আগে। কইতাছি।" He never says it. | All arrived and dialogue done |
| 3 | The white light | 18:15, or when beat 2 ends; at 18:30 at the latest | Whole map | Sky turns white over Old Dhaka; every lamp, sign, headlight and the traffic sound dies; the maghrib azan breaks off; the crowd walks into the dark; each player hears their name in their mother's voice; Rahim pulls them to his fire. | Fade to black |
| 4 | Empty city | Day 1, 08:00 | Tea stall | Players wake at the fire. Rahim teaches the rule. Joint task (section 6). | All six parts done |
| 5 | Find the Mufti | Day 1, 12:00 to 20:00 | Baitul Mukarram, Line 6 viaduct | Asif drives all five to the mosque, they follow the radio to the stalled train, rescue the Mufti, and he gives the Isha azan at 20:00. | Isha azan done; revival on |
| 6 | Drop-off run | Day 2, dawn | Across the map | Asif drives everyone from the mosque to their districts (section 5). | Each player dropped |
| 7 | Apart | Day 2 to day 4 dusk | Five districts | District tasks. First call in a friend's voice on night 2. | Tasks done or day 4, 17:00 |
| 8 | Two signals | Day 3, 21:00 | Gulshan (Saadad) | Two Morse signals: the launch crew's, and a fake from Dhanmondi. | Saadad picks one |
| 9 | Pickup run | Day 4, 17:00 | Across the map | Asif drives a bus: Uttara, Mirpur, Tejgaon, Kawran Bazar, Shahbag, Dhanmondi, Baitul Mukarram, then the edge of Old Dhaka. | Bus at Lalbagh |
| 10 | Lalbagh | Day 4, night | Ayesha's bakery | Ayesha tells her secret and leads everyone through the tunnel under the fort to the river. | Tunnel exit at the ghat |
| 11 | The ghat | Night 4 to 5 | Sadarghat | Defence with fires until the launch's horn: 05:00 if Nowshad brought the fuel, else 07:00. | All aboard MV Bhorer Alo |
| 12 | The river | After departure | The Buriganga | Attack on the moving launch; names called; Rahim's betrayal; last fight. | Engine restarted and the deck held, or someone answered |
| 13 | First light | About 06:00 | On the launch | The Mufti's Fajr azan; the Nishi fall back; the ending plays. | Credits |
| 14 | After the credits | 21:00 | On the launch | The radio switches on: Rahim's voice, "কেউ কি আছো? চা রেডি।" | End |

## 5. Asif's driving

1. **Prologue:** his car at Khilkhet (spawn it like today's `starter` sedan, `main.js` around line 901). Shihab takes the front passenger seat. Saadad boards at the airport arrival gate.
2. **Day 1:** tea stall to Baitul Mukarram with all five aboard (sedan: driver plus 4, as `SEATS.sedan` already allows).
3. **The stalled train:** after Nowshad forces the doors, Asif enters the front cab and drives the train along the viaduct into Motijheel station.
4. **Drop-off run, day 2 dawn:** Baitul Mukarram, then Shahbag (Shihab), Tejgaon (Nowshad), Mirpur 10 (Mueen), Uttara North (Saadad), then back to Kawran Bazar alone. Each pin unlocks that player's district tasks.
5. **Pickup run, day 4 dusk, by bus:** Uttara (Saadad and Imran), Mirpur (Mueen), Tejgaon (Nowshad and Sumon), Kawran Bazar (Babul), Shahbag (Shihab, Nusrat and the two half-answered), Dhanmondi (Rahim), Baitul Mukarram (the Mufti), then the edge of Old Dhaka near Lalbagh. Night falls during the run, so the last stops are under attack.
6. **The river:** after Rahim cuts the engine, Asif takes the wheel and steers the drifting launch away from the bank while Nowshad restarts the engine.

If the driver's player is absent or the run fails, every player can still travel on their own by metro, car, CNG or rickshaw.

## 6. Tasks

### Joint task, day 1 morning: "Tea, fire and the radio"

| Part | Done by | Needs |
| --- | --- | --- |
| Feed Rahim | Anyone | 2 food (today's first quest) |
| The first fire | Nowshad | Builds a fire barrel from pooled scrap (Y to give) |
| Ring of fire | Mueen | Carries fire on the bat to 2 more barrels by the lake |
| Rahim's hand | Shihab | 1 medkit |
| Rahim's radio | Saadad | 2 batteries from electronics shops |
| A ride for later | Asif | A working rickshaw parked at the stall |

Rahim's radio then gives each player a different broadcast fragment (their district), and Rahim says the Mufti must be found first. He mentions "the train" before anyone has found it (clue).

### Find the Mufti, day 1 afternoon (whole team)

1. Mosque: the Mufti's cap and a note in the prayer hall ("going to help people stuck on the metro").
2. Search: Saadad listens from two Line 6 stations; the radio narrows it to the viaduct between Bangladesh Secretariat and Motijheel.
3. Rescue at dusk, Nishi gathering below: Nowshad forces the doors (scrap), Shihab treats the Mufti (1 water, 1 medkit), Mueen holds the track walkway, Saadad calls the Petni's side, Asif drives the train to Motijheel.
4. At the mosque: 1 fuel can for the generator and 2 water for wudu. Isha azan at 20:00; set `game.flags.mufti = true`.
5. Until step 4, death is final (the dead player spectates).

### District tasks, days 2 to 4

| Id | Character | Place | What | Reward or unlock |
| --- | --- | --- | --- | --- |
| `peacock` | Asif | Kawran Bazar | Today's quest: return Babul's peacock rickshaw | Babul joins the pickup |
| `lanes` | Asif | Old Dhaka | Light 3 lanterns (fire barrels at marked spots) on the way to Ayesha's bakery | Safe route on every map; the meeting point at Lalbagh |
| `relay` | Saadad | Uttara North station | Carry the relay antenna to the platform | Team radio across the city |
| `signal` | Saadad | Gulshan 2 | Today's quest (3 water), then Imran's choice and the two signals | Launch time and the meeting point |
| `wounded` | Shihab | Shahbag | Today's quest: 2 medkits for Nusrat | Nusrat joins the pickup |
| `halfanswered` | Shihab | Mohammadpur embankment | Walk two dazed people back to a fire before dark | 2 extra survivors |
| `stadium` | Mueen | Mirpur stadium | Fuel the floodlight generator | Big safe zone and a map beacon |
| `petni` | Mueen | Mirpur | Break 2 Petni before midnight | Fewer Nishi in the north |
| `scrap` | Nowshad | Tejgaon | Today's quest: 6 scrap for Sumon | Sumon joins the pickup |
| `fuel` | Nowshad | Badda and Rampura | Fill 3 fuel cans; bring them on the bus | Launch leaves at 05:00 instead of 07:00 |

Gates: the pickup run needs `signal` and `lanes`. Everything else is optional and changes the endings.

### Choices

- **Imran's broadcast (day 3):** off keeps the north quieter; on brings a family from the prologue crowd to the ghat but makes Gulshan and Uttara nights harder.
- **Two signals (day 3, 21:00):** the real one names Lalbagh and 05:00 or 07:00; the fake names an empty ghat upriver, which becomes an ambush. The radio's direction points to Dhanmondi for the fake.
- **Leave Rahim behind (day 4):** players who read the clues can refuse to put Rahim on the bus. The river is then easier, his last line comes over the radio from the shore, and his kettle stays on the deck in the epilogue.

## 7. Rahim's betrayal

Motive: on the first night his family answered. The Nishi promised them back if he delivered every survivor to one place by the river.

Clues to build in:

1. He messaged all five minutes before the light, though he rarely messages, and never says what he wanted to say.
2. The Nishi never call his name and never attack his stall.
3. His radio chose each player's district: he split the team.
4. He knew about the train before Saadad found it.
5. The fake 21:00 signal comes from Dhanmondi.
6. Ayesha goes quiet when he speaks, and once says: "অন্ধকার থেকে যারা ফেরে, সবাই একা ফেরে না।"

River scene:

1. Rahim walks to the stern with his existing bark: "ত্রিশ বছর এই লেকের পাড়ে চা বেচি। এখন আর কই যামু?"
2. He switches off the searchlight and pulls the fuel line. The launch drifts to the bank, and the Nishi board.
3. Music cuts to silence. He turns to the players: **"আমার পরিবারের কাছে যাওয়ার জন্য এত কিছু করলাম।"** (English subtitle: "I did all of this just to get back to my family.")
4. A woman's and a child's voice from the shore: "রহিম…". He steps off the stern into the dark (despawn).
5. No boss fight, and no way to stop him once he reaches the rail.

Delivery: quiet, tired, close to tears, never gloating. Record it with a real voice actor; the synthetic voices in `voices.js` cannot carry this line. Always play it in Bangla, with the English subtitle in English mode.

## 8. Endings

| Ending | Condition | What plays |
| --- | --- | --- |
| Dawn on the Buriganga | Engine restarted, deck held, no one else answered | Everyone but Rahim survives. Nusrat pours tea from Rahim's kettle; nobody drinks. |
| One of us | Deck overrun and a player answers | That player steps off after Rahim; their name is read at first light. |
| The river takes more | Deck overrun, no player answers | Survivors answer one by one; all lost names are read at first light. |
| Alone on the water | No survivors reached the ghat | You are alone on deck and hear Rahim's voice call your name. |

A player who answers a call at any time and is not pulled back within the down timer is gone for good: the azan does not bring back the answered.

## 9. What already exists in the repo

| Piece | Where |
| --- | --- |
| Baitul Mukarram, walk-in, floodlit, Nishi keep out | `game/landmarks.js` (`L.safe`, `L.places`, `L.indoors`) |
| MV Bhorer Alo moored at Sadarghat, three decks; boarding 05:00 to 07:00 calls `win()` | `game/landmarks.js` (`L.aboard`, `L.launchGate`), `main.js` final-goal block |
| Peacock rickshaw model | `game/assets/vehicles/rickshaw.glb` |
| Line 6 trains you can ride, stations lit at night | `game/metro.js` |
| Passenger seats: sedan 5, CNG 4, rickshaw 3 | `SEATS` in `main.js` (around line 2912) |
| Four Nishi kinds, scripted spawns | `NISHI_KIND`, `spawnNishi(variant, x, z)` in `main.js`; `NISHI_TYPES` in `ai.js` |
| The name call | `nameCall` in `soundscape.js` |
| Shared quest stage, clock, weather, loot, barrels | `net.js`, `netroom.js`, `docs/MULTIPLAYER.md` |
| Downed, then up beside a teammate | `coopDown`, `coopRespawn` in `main.js` |
| Perks by background | `perk()` and `CH.bg` in `main.js` |
| Survivor barks and voices | `survivor_lines.js`, `voices.js` |

## 10. Changes needed, in build order

### WP1. Characters and roles

- Add presets `asif`, `saadad`, `shihab`, `mueen`, `nowshad` (name in EN/BN, `bg`, start spot, prologue item). Players still customise looks in the character creator.
- `CH.bg`: add `radio` and `driver`; drop `rickshaw` (its numbers move into `driver`).
- Lobby: each preset once per room. Add `role` to `hello` and to the room's player list in `netroom.js`; reject duplicates the same way `quest` is validated.
- Story rooms: `maxPlayers` 5 (keep 8 for free roam).

**Done when** five players can join, each with a different preset, and a sixth is refused.

### WP2. Prologue (day 0)

- New start: `game.day = 0`, `t = 16.73`. No Nishi spawns on day 0.
- Story spots: airport arrival gate, Khilkhet, Mirpur stadium nets, Rampura, added to `M.spots` (with `goto`).
- Phone message card at start (EN/BN).
- Busy city: jams of parked cars and buses on main roads near each player (`addVeh`), 20 to 30 strolling people (`ai.addAgent('survivor', …)` with a roam state), `traffic_ambience.mp3` on (loaded but unused today), lit shop signs.
- Adda dialogue when all players are within 15 m of the stall.
- The flash: white sky and bloom for about 3 s, then lamps, signs, headlights and traffic sound off; the maghrib azan cut off mid-word; the crowd walks off and despawns; `nameCall` per player in a mother's voice; fade; clock to day 1, 08:00; everyone placed at the stall fire.
- Co-op: the host triggers beats with a new `story {beat}` message; the room clock stays authoritative.

**Done when** all four start points play, the flash fires at 18:15 to 18:30, and everyone wakes at the stall.

### WP3. Day 1: joint task, the Mufti, revival

- `JOINT_TASK` (six parts, section 6), shared through the new `task` message.
- Mufti NPC (white panjabi, tupi, beard) via `makeCharacter`.
- Stalled train on the viaduct between Bangladesh Secretariat and Motijheel (`metro.js`): jammed doors (mechanic interaction), the Mufti inside, and a driver mode for the front cab (throttle and brake along the track) to reach Motijheel.
- Waves under the viaduct at dusk (`spawnNishi`).
- Mosque: generator (1 fuel), wudu (2 water), Isha azan at 20:00. Azan audio: record it yourself or use a recording you have permission for (all repo sounds are CC0 or credited).
- Revival: replace "up beside a teammate" in `coopRespawn` with a dead state. When `flags.mufti` is set and it is not the final night, the dead respawn in the prayer hall at the next azan (05:00, 13:00, 16:30, 18:15, 20:00) with 50 health and only the bat. Before the rescue, and on the final night, death is final and the player spectates.
- Night: Nishi lurk around the mosque perimeter instead of roaming away.

**Done when** the rescue can be completed by five players, the 20:00 azan plays, and a killed player returns at the next azan.

### WP4. Drop-off run (day 2 dawn)

- Route pins for the driver in order (section 5); a passenger who gets out at their pin unlocks their district.
- Message on the team chat if a passenger leaves early.

### WP5. District tasks and the team radio

- `ROLE_TASKS` table from section 6, saved in `game.tasks`, synced by `task`.
- Team radio: after `relay`, route remote voices around the PannerNode in `net.js` through a band-pass filter so far players are heard; keep positional voice nearby.
- First call on night 2: `nameCall` in a teammate's synthetic voice (give each player a `voices.js` voice made from their character). The radio's crackle marks the fake ones.
- Lit metro platforms as safe spots; a night event where a train stops between stations.

### WP6. Day 3 choices

- Imran's broadcast toggle (flag; changes northern spawn rates and adds the family at the ghat).
- Two signals at 21:00 with a radio direction readout; the choice sets the meeting pin (real: Lalbagh; fake: an empty ghat upriver with an ambush).

### WP7. Pickup run, Lalbagh and the tunnel

- Make the bus drivable: today `VT.bus` is `static: true`. Give it driving numbers and `SEATS.bus` with at least 12 seats.
- NPCs in seats: mentors sit in bus seats (remove their AI agent while seated, put it back on exit).
- Pickup route (section 5) with each mentor waiting at their spot.
- Ayesha's reveal at the bakery (dialogue).
- The tunnel under Lalbagh Fort: a short scripted interior (about 150 m) with the answered walking towards the river. Touching one wakes the Nishi. Exit by fade at the bank near the launch gate.

### WP8. The ghat, the river and the betrayal

- Boarding between 05:00 and 07:00 no longer calls `win()`: it starts the river sequence.
- Move MV Bhorer Alo: a kinematic path down the Buriganga centreline (water in `base.json`). Players and NPCs aboard (`L.aboard`) are carried by the launch's per-frame movement; deck colliders move with it.
- Three posts: searchlight (roof), engine room (main deck), stern rail.
- Attack: Chaya leap from the banks onto the deck, Daanob in the shallows, Petni on the shore; `nameCall` for every name aboard.
- Rahim's cutscene (section 7), then the last fight: Nowshad holds an interaction to restart the engine, Asif steers away from the bank, and the rest hold the deck until the Fajr azan at first light.
- Endings from flags (section 8), plus the "left Rahim behind" variant.

### WP9. Polish

- Chaya on nights 2 and 3 wear the prologue crowd's looks (same character looks with a shadow material).
- The six Rahim clues (section 7).
- After the credits: the 21:00 radio line.
- All new text in `i18n.js` and `survivor_lines.js`, EN and BN.

## 11. Network and save

| Message or field | Direction | Use |
| --- | --- | --- |
| `hello {…, role}` | Client to server | Preset character; unique per room |
| `task {id, done}` | Both | Joint and district tasks; validated like `quest` |
| `story {beat}` | Host to room | Prologue, flash, rescue, cutscenes, endings |
| `flags {mufti, relay, imranOn, signal, rahimLeft}` | In the room state | Shared story switches |
| Save | `game.tasks`, `game.flags`, `game.day` 0 allowed | Single player |

Update `docs/MULTIPLAYER.md` with these.

## 12. Content to produce

- Rahim's last line, recorded by a voice actor (Bangla).
- Rahim's family calling "রহিম…" (two voices).
- Azan recordings: maghrib (cut off), Isha, Fajr, with permission.
- The Mufti's character look.
- Five radio fragments, the adda dialogue and the Ayesha reveal in EN and BN (the Bangla script is in the docx).

## 13. Open questions

1. Do players keep their own display names in co-op, or always show the preset name (Asif, Saadad and so on)?
2. Exact coordinates for the airport arrival gate, Khilkhet and Rampura starts.
3. In solo play, which preset does the player get: their choice, or Saadad by default?

## 14. How to test

- `time <0-24>` and `goto <place>` in the console (single player) to jump to each beat.
- `node game/dev/mp_bot.mjs --room ABCDE --bots 4 --follow` to fill a room for co-op beats.
- Check each WP's "done when" line before moving on.
