# Walking on the metro track (`game/metro.js`)

Players can now get down from any station platform onto the MRT Line 6 track bed, walk along the viaduct (for example to the stalled train between Bangladesh Secretariat and Motijheel), and climb back up at any platform end. All of it lives in `game/metro.js` and goes through the existing `metro.heightAt` and `metro.collide` hooks, so **`main.js` needs no changes**. `physics.js` is unchanged too: the track, like the stations, has no Rapier colliders. The walker capsule picks it up through `createCharacter({ extra })`, which runs per frame with no allocations. The viaduct pillars stay streamed pillar colliders from `metro.debug.COLS`, as before. Their tops are under the deck.

Tests: `node game/dev/test/metro_track.test.mjs`, plus `--roads` for real rail levels. The suite also runs `stalled_train.test.mjs`, adapted to these changes.

## What changed

| Part | Before | Now |
| --- | --- | --- |
| Track bed between the platforms | `heightAt` held anyone at track level or above at platform level, and `collide` pushed walkers onto the platform | Walkable at rail level - 0.25 (the deck top, 12.25 m on the flat line), like the open viaduct |
| Platform screen doors (half height, 1.6 m) | Collider over the whole 170 m platform | Visual and collider stop **8 m short of each platform end** (`END_OPEN`). An end post marks where they stop. At the open ends you step or fall 1.35 m onto the track bed. With the 11 m/s fall-damage threshold in main.js, this does no damage. |
| Platform edge, seen from the track | Not needed | A wall from the deck to platform level (1.35 m), so a walker on the track bed cannot snap up onto the platform. A well-timed jump can still get up, but nothing relies on that. |
| End railings | Solid. The two stalled-train "maintenance gates" opened only while the train was shown. | Every platform end, on both sides, has a 1 m opening at the track end (`|o|` from 3.65 to 4.65) |
| Service stairs | Only the two stalled-train gate stairs, shown only with the train | **At every platform end, on both sides**, always there: 7 steps over 2.7 m (`GATE_RUN`, 0.19 m risers, a smooth ramp in `heightAt`), from platform level at the end face down to the track bed, on the cess between `|o|` 3.5 (clear of the train body at 3.47) and the parapet (4.45). There is a handrail on the parapet side. The parapet holds walkers on the stair (`|o|` <= 4.05), and the stair's side is a wall to anyone on the track bed below it. |
| Viaduct parapets | Held walkers on the deck | Unchanged |
| `metro.update()` return | Returned a platform spot for anyone standing on the track deck (the "stranded" rescue) | Returns a safe spot only when a train is about to hit the walker (see below). Otherwise it returns `null`. |
| `metro.escapeTrack()` | Platform spot for anyone on the track deck | Unchanged. main.js still calls it after a load, so a save made on the track loads on the nearest platform. |
| Stalled train | Gate panels and gate stairs as separate meshes (`XGM.closed` / `XGM.open`) | Those meshes are gone because the stairs are always there. `XGM.cross`, the turn-back crossover, is unchanged. `info().gates` still gives the same deck points at the foot of the stairs facing the span. |

Station rail levels are flat, so the deck under the stairs is `st.rY - 0.25`. Where roads raise the line just beyond a platform end, that differs from the real deck by about 1 mm.

## Trains and walkers (the chosen behaviour)

Trains never stop and never change for walkers. The timetable, the co-op clock and `haltTrain` are all untouched, and a test checks this against a line with no walker. Walkers get out of the way instead:

1. **`metro.update(dt, { x, z, y })` returns a safe spot.** This happens when a walker at track-bed level (deck - 0.6 to deck + 1.25) is inside a service train's body or less than `1.5 m + 0.6 s x speed` ahead of its nose (about 14.7 m at 80 km/h). The driven stalled train counts too while it moves. The spot is one reused object: `{ x, y, z, nameEn, nameBn, pushed: true, msg }`.
   - In a station's track zone (the platform length, plus the platform ends and the service stairs): the platform on the walker's side, 1.2 m in from the edge, at platform level. `msg` (Bangla or English) is "A train! You scramble up onto the platform."
   - Between stations: the cess beside that train's track, `|o|` = 3.92, on the track bed and clear of the body. `msg` is "A train! You press yourself flat against the parapet."
   - main.js already does `const esc = metro.update(dt, PS); if (esc && !player.veh && !metro.riding()) placePlayer(esc.x, esc.y, esc.z);`, so this works as it is. **Optional:** add `if (esc?.msg) say(esc.msg)` so the player knows why they moved. Nothing else changes in main.js.
2. **`metro.collide` makes service trains solid** to walkers on the track bed (r <= 0.55). It pushes them sideways out of the body: outwards to the cess, or inwards between the tracks along a platform, where the platform edge leaves no room. For a standing train, if it is shorter, it pushes them off the nose or the tail instead. Walkers can therefore walk up to a standing or halted train without passing through it.

Walkers on the platforms, on the cess or on the other track are never moved. A test checks this over 900 s of trains.

## Coordinates near the stalled train

World x/z from `world/base.json` with roads, as main.js builds it. Rail 12.50, track bed 12.25, platform 13.60 at both stations. Line positions: Secretariat s0 = 19231, Motijheel s0 = 20480, stalled train centre s = 19856 at world (1589.9, 2183.7), body s from 19796 to 19916.

| Station, platform end | Side | Stair top (platform level) | Open platform edge, 4 m in from the end | Stair foot on the cess (track bed) |
| --- | --- | --- | --- | --- |
| Secretariat, far end (towards Motijheel) | o < 0, the gate side, -2 track, away from the stalled train | (1051.5, 2210.2) | (1047.5, 2211.4) | (1055.2, 2210.0) |
| Secretariat, far end | o > 0, the stalled train's +2 track | (1051.1, 2202.2) | (1047.1, 2201.4) | (1054.8, 2202.1) |
| Motijheel, near end (towards Secretariat) | o < 0, the gate side | (2071.1, 2383.9) | (2074.0, 2386.8) | (2068.0, 2381.9) |
| Motijheel, near end | o > 0, the train's arrival platform | (2075.4, 2377.1) | (2079.3, 2378.3) | (2072.2, 2375.2) |

`metro.stalled.info().gates` gives Secretariat (1055.6, 2209.7) and Motijheel (2067.7, 2381.4), both at y 12.25 on the gate side. Use them for pins or spawns. Each platform end is about 480 m from the end of the stalled train along either cess or the -2 track bed. With the stalled train shown, service trains turn back at Secretariat, so that span has no other trains. To get any platform end in code, use `metro.debug.wpos(st.s0 ± 85, ±4)` with `st` from `metro.debug.ST`.

## API additions (metro.js)

- `metro.update()` now returns the train-safety spot described above, where it used to return the stranded-on-track rescue.
- `metro.debug.track`: `{ svcH, trainCol, trackGuard, inTrackZone, END_OPEN, SVC_IN, GATE_RUN, GATE_W, PSD, PARA_IN, DECK_TOP, LP, HALF_W, HALF_L, CESS_O }`, for tests and dev pages.
- Removed: `metro.debug.stalled.gateH`, and the `XGM.closed` / `XGM.open` meshes.

## Not done / notes

- `docs/integration/metro_stalled_train.md` still describes the old gates, which only opened while the train was shown. The stairs are now always open.
- The Nishi (ai.js) still have no way onto the viaduct. If a zombie ever reaches a platform, `metro.heightAt` now lets it drop onto the track as well.
