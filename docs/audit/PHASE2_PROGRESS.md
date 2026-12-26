# Phase 2 progress: road and building geometry corrections

Plan: `PHASE2_CORRECTION_IMPLEMENTATION_PLAN.md` (owner, 2026-12-25).
Branch: `phase2-geometry`, from `421e4e0`. **Nothing committed yet.**

The before-state is in `docs/audit/before/` (Phase 1 audit). Git holds the previous world: `git checkout -- game/world` restores it.

## Owner decisions applied (2026-12-25)

| Topic | Decision |
|---|---|
| Building–road intersections | trim, keep road widths |
| Street layout | building / fence / bush / tree / stall │ footpath │ road │ footpath │ building / fence / bush / tree / stall, with rounded edges |
| Footpaths | **main roads only** (classes 0–4, 2.2 m). Residential lanes have none; their buildings front the lane |
| Buildings still on a road after trimming | **remove all** through a recorded, reversible skip list |
| Missing links | verified only (not started) |
| Map-edge islands | trim (not started) |

## Results (whole city, regenerated audit)

| Category | Phase 1 (P0 / P1 / P2) | Now (P0 / P1 / P2) |
|---|---|---|
| BLD: building over a carriageway | 598 / 2,820 / 439 | **6 / 39** / 149 |
| KRB: pavement drawn over a road | 0 / 0 / 10,089 | 0 / 0 / **85** |
| ISL, DED, BAR, PRP, WID | unchanged (workstreams B and D not started) | |

Other checks:
- **World validator** (`tools/check_world.py`): 51 problems, against 55 at `421e4e0`. All of them existed before the half-size map; none are new.
- **Tests:** character_gear, story_text, nav, launch, net and voices_radio pass. metro_track and stalled_train each keep only their 2 known failures.
- **Rendering cost:** same spot, same game state, Medium quality:

| Build | Draw calls | Triangles |
|---|---|---|
| `421e4e0` | 354 | 575k |
| now | 366 | 531k |

  Frame rate could not be compared fairly: the machine reported 100% CPU load during the session. The earlier "54 fps, 174 calls" reference came from a different game state (a resumed save without the story characters).

## What changed

### Workstream A: buildings off the roads

- **`tools/trim_buildings.mjs`** (new), an offline step after `scale_world.py`:
  - It clears each ground carriageway plus its pavement and kerb where `roads.js` draws one (main roads), plus a 0.3 m margin.
  - Method: half-plane cuts on the building's own side.
  - Guards: `centre` (the building straddles the road), `beyond` (the cut would remove corners past the segment that are not on any road), `concave`, `tile` (the building's centre would move into another tile), `loss` (less than 50% of the area kept), `invalid` and `degenerate`. A guarded building is left as it was and flagged. The tool never deletes.
  - City-wide: **105,096 buildings trimmed** (360,000 m² removed in total, about 3.4 m² each) and 10,605 flagged.
  - Report: `docs/audit/trim_report.json`.
- **`tools/make_skip_list.mjs`** (new) writes `game/world/skip_buildings.json`:
  - **1,065 buildings** still over a carriageway that the trim would not cut.
  - Median area 5.3 m² (kiosks and sheds in the road); 98 over 20 m², 21 over 50 m², largest 333 m².
  - The owner approved "remove all" when the list held 939. It grew to 1,065 once main-road footpaths were cleared too.
  - Each entry records the building's stable id, position, area, reason and defect id. Delete an entry to bring a building back.
- **`game/buildingskip.js`** (new): the game's rule for buildings in the way of a road, moved out of `main.js` unchanged. The game, the audit and the trim now share one copy. It also reads the skip list (`createSkipList`).
- **`game/main.js`**:
  - uses `buildingskip.js`;
  - loads `world/skip_buildings.json`;
  - world stamp `v=half2` changed to `v=trim1`, so cached tiles are not mixed with new ones.
- **Remaining BLD P0/P1 (45):** buildings that were partly trimmed (a guard stopped one of several cuts), and 3 untouched. All are narrow pinches, listed in `WORLD_AUDIT.md` and reachable with `audit BLD` then `audit next`.

### Footpaths: main roads only, rounded corners (`game/roads.js`)

- Pavements are drawn on classes 0–4 only (was 0–5). Residential lanes have none, as decided.
- **Rounded junction corners:**
  - Where two paved arms meet, or a paved arm meets a lane, the pavement now curves round the corner instead of stopping square.
  - The curve is a quadratic Bézier between the two pavement ends, tangent to both kerb lines, with kerb and outer faces.
  - Asphalt fills the corner between the kerb lines and the curve, so the road corner is rounded too.
  - On a lane, the curve tapers to nothing along the lane's kerb.
  - Curves are recorded as pavement bands, so the walking height and physics colliders follow them.
- **Guard:** a corner whose curve would touch any carriageway (a road bending near the junction, or a neighbouring junction) keeps its square ends. 916 corners stay square; **46 km** of curved kerb are built.

### Audit

`game/dev/audit_world.mjs` now uses `buildingskip.js` and the skip list. Its counts were confirmed identical after the refactor (16,055 defects before and after).

## Not done yet

| Item | What it needs |
|---|---|
| Workstream B: ISL (7 P0, 30 P1) and DED (38 P0) | checking each against OSM source, levels and access, then a reviewed patch list; trimming map-edge fragments. `ISL--3069_-7326` and `ISL-3471_-7723` are the likely map-edge cases. |
| Workstream D | BAR (1), PRP (1), WID (19): hand checks with the overlay |
| Background-tab auto-tuner fix | small, separate change. It also showed during testing: the quality dropped to Low while the window was in the background |
| Separate commits for buildings, footpaths and the auto-tuner | the owner asks before anything is committed |

## How to reproduce

```
git checkout -- game/world                 # the world as of 421e4e0
node tools/trim_buildings.mjs              # --dry to only report
node game/dev/audit_world.mjs
node tools/make_skip_list.mjs
node game/dev/audit_world.mjs
python -I tools/check_world.py
```


## Update 2026-12-26: remaining road blockages (owner: Kuril, Mohakhali, Banani, Panthapath, Dhanmondi, Khilkhet)

A new physical check, `game/dev/road_scan.js`, runs in the game page:
- It uses the game's own physics, so it sees everything solid.
- Every 2 m along every ground road, it casts a 2.2 m ray along each lane at car height (0.7 m).
- In each area it scans 3 × 3 cells of 400 m.

| | Blockage spots in the six areas |
|---|---|
| First scan | 194 (43 buildings, 132 road structures, 19 parked vehicles) |
| Now | **35** |

### Causes found and fixed

| Cause | Fix | Where |
|---|---|---|
| Building corners at bends and junction mouths. The straight cut was refused (`beyond`) because it would have sliced the building past the segment. | Cut out just that segment's rectangle where one corner pokes in (1,538 notches) | `tools/trim_buildings.mjs` |
| Buildings the trim could not cut that still stand on a carriageway, missed by the audit's 2 m samples | First a road-only trim (the building may keep the footpath; 2,726 buildings kept this way). Then the skip list takes every one still over 0.3 m² on a carriageway. | `tools/trim_buildings.mjs`, `tools/make_skip_list.mjs` |
| Medians standing inside another road's lanes (overlapping parallel ways; the cut ignored parallel roads): 31 km | Medians stop where their line runs inside another carriageway | `roads.js` |
| Medians zigzagging across a junction at a sharp bend (the mitred offset jumps) | Medians stop round bends of more than 60° | `roads.js` |
| Ramp edge walls under 2.5 m standing on a ground road (1,888 m) | No edge wall there | `roads.js` |
| Footbridge stair feet coming down in a carriageway: side walls (123 pieces) and slabs | No wall or slab under 2.2 m on another road; low decks are judged in 1–2 m pieces | `roads.js`, `physics.js` |
| Vehicle ramp slabs reaching 0.6 m past their edge onto the road beside | Ramps under 2.5 m keep no side margin | `physics.js` |
| Metro columns in the middle of a lane | Search up to 3.4 m sideways (still under the 4.75 m deck). If no clean spot, the one least deep in the road. City-wide: 13 → 9 on a carriageway. | `metro.js` |
| Kerbside parked cars on narrow roads and in junction mouths | Only where 2.8 m stays free and at least 6 m from a junction | `main.js` |

New helper: `roads.cwAt(x, z, road, inset)`, "is this point on another road's carriageway".

**Skip list:** 4,624 buildings. The median area is about 5 m²; 174 are over 50 m², and 43 over 200 m² (real buildings lying across roads in the half-size map). Every entry records its reason and position; delete an entry to bring the building back.

### Still in the six areas (35 spots)

| Spots | What | Note |
|---|---|---|
| 16 | Parked vehicles | Kept on purpose: the abandoned jams on roads 8 m or wider, and kerbside cars on two-lane roads (over 4.6 m left) |
| 7 | Vehicle ramp feet overlapping a lane of the road beside | OSM ways overlap; the ramp itself would have to move |
| 6 | Ramp or footbridge edges | e.g. (-1503.5, -30.1), (330.2, -1697.3) |
| 3 | Medians 0.3–0.5 m inside a lane edge | |
| 3 | Metro columns where the road is wider than the viaduct | (-521.8, -499.1), (-258.4, -4.7) |

### Checks

- Audit BLD: P0 0, P1 3.
- World validator: 51 problems (as before).
- Tests: all pass except the 2 known failures each in metro_track and stalled_train.

To scan an area in the game console:

```js
(await import('./dev/road_scan.js')).start({ name: [x, z] })
```

Then read `__scan.spots()`.
