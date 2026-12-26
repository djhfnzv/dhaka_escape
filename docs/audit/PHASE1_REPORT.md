# Phase 0–1 report: baseline and structural world audit

This answers phases 0 and 1 of `Dhaka_Open_World_Environment_Audit_Handoff.md`. It is the audit only: **no world geometry was changed**. Phase 2 (corrections) waits for the owner's go-ahead on the proposals in section 5.

Date: 2026-12-25. Working tree on top of `421e4e0`, uncommitted. That tree also holds the graphics changes from `docs/GRAPHICS_HANDOFF.md`.

---

## 1. Phase 0: baseline

### 1.1 Repository state

- Branch `main`, last commit `421e4e0`.
- Uncommitted from before this work: `game/main.js` and `game/roads.js` (the graphics pass, verified against the source: every item in `GRAPHICS_HANDOFF.md` section 1 is present).
- Added in this phase:

| File | What |
|---|---|
| `game/dev/audit_world.mjs` | the audit (Node, no browser; about 15 s for the whole city) |
| `game/auditoverlay.js` | the in-game debug overlay |
| `game/main.js` | `audit` console command (about 20 lines) and one `auditOv.update` call per frame |
| `docs/audit/WORLD_AUDIT.md` | generated summary |
| `docs/audit/world_audit.json` | generated, every defect with full fields |
| `game/dev/audit/world_audit.json` | generated, compact copy read by the overlay |

### 1.2 Tests (run after the audit changes)

| Test | Result |
|---|---|
| character_gear, story_text, nav, launch, net, voices_radio | all pass |
| metro_track | 28 pass, **2 fail** (known since the half-size map: Uttara North and Farmgate platform ends and service stairs) |
| stalled_train | 83 pass, **2 fail** (known: the walk to the stalled train's cab door) |

The two known failures are unchanged and unrelated to roads, buildings or fences.

### 1.3 Performance reference

Measured on the owner's machine in Chrome, 1536 × 770 at DPR 1.25, Medium quality, at the Dhanmondi street `(-1022.95, 456.8)`, once loaded:
- **54 fps**, 174 draw calls, 293k triangles;
- dips while tiles stream in.

Memory was not measured. The machine has limited RAM, which is why the audit streams tiles and keeps rings in one typed array.

⚠ **Found while measuring (an existing bug):** when the Chrome window is in the background, Chrome throttles the page to about 3 fps. The auto-tuner reads that as a slow GPU and drops the quality level ("গ্রাফিক্স নিম্ন করা হলো"). It should ignore frames while `document.hidden` is true or the window has no focus. This probably explains the frequent "graphics lowered" messages reported earlier.

### 1.4 Source-system map (where each thing comes from)

| Thing | Source data | Built by | Runtime clean-up |
|---|---|---|---|
| Roads, footways, decks | `game/world/base.json` `roads` (`[width, x0, z0, …]`), `roadInfo` (`[cls, flags, lanes, name, layer]`), `roadH` | `tools/build_world.py` from OSM; halved by `tools/scale_world.py` (widths floored to 3.6 m, footways to 1.5 m) | `roads.js` `build()`: elevated-structure clean-up, footbridge heights, pavements; `main.js`: Lalbagh paths become footways, lake bridges raised |
| Buildings | `game/world/b/{ix}_{iz}.bin` (DKB1: height, flags, stable id, ring in dm) | `tools/build_world.py`, halved | `main.js` `skipBuilding`: `roadInBuilding` (road core grid for cls ≤ 4 and decks; residential/service lane core ±1 m, at least 2 hits), metro stations, fuel station lots, landmarks (Lalbagh Fort) |
| Railings and medians | none (procedural) | `roads.js` (`BAR`: walls, pillars, deck edges) | colliders in `physics.js` |
| Pavements and kerbs | none (procedural) | `roads.js` (`PAV`: centreline piece plus an offset band) | `heightAt` never raises the ground on a carriageway (`roads.js:1866`) |
| Street props | none (procedural) | `streetprops.js` `buildStreetPropData` (avoids carriageways itself) | colliders and push props |
| Fences | **none exist.** OSM barriers are not imported. The only walls are the Lalbagh Fort walls (`landmarks.js`) | | |
| Navigation | built from `base.json` | `nav.js` `buildRoadGraph`: joins way ends within 1.5 m (4 m on ramps) at one level | used by GPS, traffic, bots |

So "fences on roads" in this game can only mean the procedural railings and kerbs, or the fort walls. All three were checked.

---

## 2. Method

`node game/dev/audit_world.mjs` rebuilds in Node what the game builds at start-up: roads (lazy), metro, the road graph, street props, and the start-up map edits. It reads all 516,763 buildings and **removes the ones the game removes**, using the same rules copied from `main.js`. It then checks what the player actually sees.

| Code | Check | Severity rule |
|---|---|---|
| BLD | every ground carriageway sampled every 2 m across its width; free width left by kept buildings | P0 if under 1.6 m free (no car gets through) or the centreline is blocked for at least 4 m; P1 if under 2.2 m, or on a main road under min(w − 1.5, 5) m; P2 if the way simply ends inside a building (an OSM driveway) |
| BAR | railing pieces crossing another road's carriageway (more than 30° off its direction) | P0 if more than 1.2 m in, else P1 |
| KRB | pavement bands drawn over another road's carriageway | P2: visual only, because walking height is never raised on a carriageway |
| PRP | solid props (signals, booths, shelters, signs, boards, stalls, carts) on a carriageway | P1 |
| DED | drivable way ends 1.5–10 m short of another road at the same level | P0 if the two are not connected anywhere else, else P2. Ends with no road within 10 m are treated as intentional (6,551 of 8,602) |
| ISL | drivable pieces over 40 m not connected to the main network | P0 if over 400 m or a main road, else P1 |
| WID | a way continuing straight into another of the same class with a width change of at least 1.6× and 2.5 m | P2 |
| OVL | `roads.js`'s own elevated clash report after its clean-up | P1 |

Each defect has a stable id (category plus rounded position), coordinates, source ids (road index in `base.json`, building stable ids) and a reason. A re-run after a fix shows what is gone.

**False positives found and fixed during the audit:**
- The first version treated `PAV` records as kerb lines. They are a centreline plus an offset band, which produced 23,700 false "kerb across road" hits.
- The first version also counted walls grazing a lane's edge (2.5 m left on a 3.6 m lane) as blockages.

Both rules were corrected before the counts below.

---

## 3. Results

### 3.1 Totals

| Category | P0 | P1 | P2 | Verified in the game |
|---|---|---|---|---|
| BLD: building over a carriageway | 598 | 2,820 | 439 | yes: two samples confirmed (section 3.2) |
| ISL: cut-off road network | 7 | 30 | 0 | gaps measured; cause not yet checked against OSM |
| DED: way end short of a road | 38 | 0 | 2,013 | not yet |
| BAR: railing across a road | 0 | 1 | 0 | inconclusive from overhead |
| PRP: solid prop on a carriageway | 0 | 1 | 0 | not yet |
| KRB: pavement drawn over a road | 0 | 0 | 10,089 | visual only (see above) |
| WID: width jump | 0 | 0 | 19 | not yet |
| OVL: overlapping elevated structures | 0 | 0 | 0 | the clash report lists 24 deck/deck clashes, but no worst-case positions were exposed |

Context:
- The game already removes 71,269 buildings that sit over road cores, plus 328 for the metro and 7 in the fort.
- The road graph has 62 drivable pieces; the main one holds **99.3%** of drivable length.

### 3.2 BLD: the main structural defect, with one root cause

- **93% of the P0/P1 building hits (3,189 of 3,418) are on lanes at exactly 3.6 m.** That is `tools/scale_world.py`'s minimum width (`MIN_W`, line 23).
- When the city was halved, buildings shrank to half size but lanes were held at 3.6 m. At real scale that is 7.2 m, wider than most Old Dhaka and Mirpur lanes.
- So the drawn carriageway now overlaps the corners and fronts of buildings beside it. The game's own clean-up removes a building only if it sits on the lane's middle 2 m at two or more points, which is why these survive.
- Clusters: Mirpur (around x −1000, z −3800 to −4200, "Line 10" and service lanes), Old Dhaka (around x 1150–1220, z 2450–2940), Jigatola and Hazaribagh.

Verified in the game, overhead:

| Location | What it shows |
|---|---|
| `BLD--1223_625` (Abdul Hatem Lane) | a building corner sits on the lane at a junction, leaving about 2 m |
| `BLD--1402_573` (Moneshwar Road) | a tall building's corner and a smaller one pinch the junction |

### 3.3 ISL: cut-off networks (P0)

| id | Length | Gap to the main network | Probable cause, to check against OSM |
|---|---|---|---|
| `ISL--2812_-6811` | 6.0 km | 108 m | joined only through 2 bridge ways and a footway. The bridge level likely doesn't match: the graph refused 28 level-mismatched joins city-wide |
| `ISL-1065_-7713` (Dhaka Dyeing Road) | 2.5 km | 27 m | likely a missing link in the OSM data |
| `ISL--2851_-7620` | 1.3 km | 18.5 m | likely a missing link |
| `ISL--3098_-2713` | 0.9 km | 57 m | near the west map edge; a footway is the only link |
| `ISL-3471_-7723` | 0.6 km | 121 m | east map edge: the road is likely clipped by the map bounding box |
| `ISL--3069_-7326` | 0.6 km | 625 m | west map edge: clipped, so intentional |
| `ISL--532_-3255` | 0.45 km | 20 m | possibly a gated compound; check OSM `access` |

### 3.4 Reliability

- **BLD and ISL:** checked against the game and the graph; reliable.
- **DED P0 (38):** reliable as "end near another road, not connected". Whether each one *should* connect needs a look at the OSM way (a wall or a level difference may be real).
- **BAR and PRP:** one hit each, not confirmed.
- **KRB:** 10,089 places where pavement is drawn over another road's carriageway at junctions. It has no gameplay effect, but it is the likely cause of the stepped pavement corners from the graphics handoff.

---

## 4. The debug overlay (built)

In the game console (`` ` ``):

| Command | Effect |
|---|---|
| `audit` | pillars at every defect within 600 m, plus counts nearby and city-wide |
| `audit BLD ISL` | one or more categories only |
| `audit P0` | one severity only |
| `audit next` | jump to the nearest defect not visited yet, and print its id and reason. Visited pillars dim |
| `audit off` | hide the pillars |

Colours follow the handoff's legend:
- red: building over a road (BLD);
- orange: railing or prop on a road (BAR, PRP);
- yellow: cut-off network (ISL);
- blue: navigation dead end (DED);
- purple: overlap (OVL, KRB);
- cyan: width jump (WID).

Height shows severity: P0 tall, P2 short. Pillars are drawn through buildings.

Regenerate after any world change: `node game/dev/audit_world.mjs`.

---

## 5. Proposed Phase 2 corrections (need the owner's decision)

In order of value. None of these delete OSM buildings wholesale.

1. **BLD: trim building footprints back to the carriageway edge** (recommended).
   - Change: in `tools/scale_world.py` (offline), move ring vertices that fall inside a ground carriageway out to its edge plus 0.3 m, and drop a building only if it would lose more than half its area.
   - Why: keeps every road at its width and keeps the buildings, with slightly shaved corners.
   - Done when: BLD P0/P1 go to near zero; nav and launch tests pass; spot-check the Mirpur and Old Dhaka clusters.
   - Alternative: let lanes go down to 3.0 m where buildings are close. Fewer changed buildings, but narrower driving.
2. **The game's own lane rule** (`main.js` `laneInBuilding`).
   - Change: widen the checked core from ±1 m to ±(w/2 − 0.4) m, so a building over most of a lane is removed at runtime too. Keep the audit's copy in step.
   - Note: this is quick, but it deletes buildings, so it is better as a fallback after option 1.
3. **ISL:** check the four P0 islands with real gaps (`ISL--2812_-6811`, `ISL-1065_-7713`, `ISL--2851_-7620`, `ISL--532_-3255`) against OSM.
   - Fix bridge levels where they mismatch.
   - Add a joining way where OSM is incomplete, as an explicit, documented patch list in `tools/`, not a guess.
   - Leave the map-edge islands as they are.
4. **DED P0 (38):** review each with `audit DED` then `audit next`, and join the ones that should connect through the same patch list.
5. **KRB / stepped corners:** in `roads.js`, clip each pavement band against crossing carriageways where the band is built (the pavement code near line 1469), instead of only skipping its walking height.
6. **Auto-tuner:** ignore frames while the page is hidden or unfocused (section 1.3).
7. BAR, PRP, WID: check the one railing, the one prop and the 19 width jumps by hand with the overlay.

Then Phase 3 onward (ground, vegetation, pedestrians, buildings, street life) as in the handoff.

---

## 6. Open questions for the owner

- Option 1 (shave building corners, keep 3.6 m lanes) or option 1's alternative (narrower 3.0 m lanes)?
- May the ISL and DED fixes add short joining ways that are not in OSM (kept in a reviewed patch list and credited as game edits)?
- Should map-edge islands stay drivable dead ends, or be trimmed away?
