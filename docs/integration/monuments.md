# Monuments and roundabouts, batches 1 to 4 (`game/monuments.js`)

Twenty-seven places as GLB models, made against commit 421e4e0.

- Batch 1: Central Shaheed Minar, July Memorial (Shahbagh), the Kawran Bazar fountain (SAARC Fountain island), Shapla Chattar, Doyel Chattar, TSC.
- Batch 2: Curzon Hall, Three Leaders' Mausoleum, Dhaka Gate, July Monument (Osmani Udyan), Golap Shah Mazar, Zero Point, Kadam Fountain.
- Batch 3: Jatiya Sangsad Bhaban, Ahsan Manzil, Swadhinata Stambha, Rayer Bazar memorial, Balaka Chattar, Mirpur 10.
- Batch 4: Mirpur memorial, Bahadur Shah Park, Eight Pillars (Palashi), Khamarbari, Gulshan 2, Arts Building, the Open Window (near Rokeya Hall), Fuller Road.
- Airport: Hazrat Shahjalal Airport, Terminals 1 and 2 (walk-in arrivals hall), Terminal 3 (walk-in arrivals and departures), control tower,
  domestic terminal, hangar, the airfield with runway 14/32, parked aircraft (invented airlines) and ground vehicles. New fields in
  monuments.json: `glb` (a shared model), `cover` (roofs: no rain below), `open` (forecourts kept clear of roadside buildings),
  pads with `soft` (open ground one may stand on: `monuments.solid` ignores it) and `up` (an upper floor), `nx` (navmesh outlines all in `nav`).
  `clearAirportBridges(M)` drops the map's Terminal 3 boarding bridges, which the model brings itself.

## Install

1. Copy `game/monuments.js` and `game/assets/monuments/` into the repo.
2. If any earlier batch is already installed, stop here: the wiring is the same. If not, run `git apply monuments_wiring.patch` from the repo's root. It changes `game/main.js` and one line plus one option in `game/ai.js`.

If the patch does not apply because `main.js` has moved on, these are the edits it makes:

| Where in main.js | Edit |
| --- | --- |
| imports | `import { createMonuments } from './monuments.js';` |
| just before `world = createWorldStream({` | `const monuments = await createMonuments({ THREE, scene, loader: new GLTFLoader() });` |
| `skipBuilding` | add `\|\| monuments.skipRing(ring)` (removes the blocks on the plots of the Shaheed Minar, Curzon Hall, the Three Leaders' Mausoleum, the parliament, Ahsan Manzil, the glass tower, the Mirpur memorial and the Bahadur Shah Park memorial) |
| `freeSpot`, trees, lamps, poles, `createStreetProps` | also test `monuments.blocks(x, z)`, so nothing is placed on a monument |
| `createAI({ ... })` | add `ground: (x, z) => monuments.heightAt(x, z, 99)` |
| before `marks.addColliders(phys, ai)` | `monuments.addColliders(phys, ai);` |
| after `marks.update(...)` in the 0.3 s block | `monuments.update(player.x, player.z, VR + 60, blackout ? 0 : 1 - dayNow);` |
| before `slowT -= dt;` | `monuments.tick(dt, !!game.story && game.story.beat < BEAT.DAY1 && !blackout);` |
| the `goto` lookup | loop over `[...marks.places, ...monuments.places]` |

In `ai.js`, `groundY` also asks `C.ground(x, z)`, so the Nishi walk up steps and terraces.

## What it does

- Models load when the player comes near. The full model shows within 90 m (further for the big ones, about 146 m for the parliament), the `_lod` model beyond that.
- `goto shaheed minar`, `goto shapla chattar`, `goto doyel chattar`, `goto saarc fountain`, `goto july memorial`, `goto tsc`, `goto curzon hall`, `goto three leaders`, `goto dhaka gate`, `goto osmani udyan`, `goto golap shah`, `goto zero point`, `goto kadam fountain`, `goto sangsad bhaban`, `goto ahsan manzil`, `goto glass tower`, `goto rayer bazar`, `goto balaka`, `goto mirpur golchottor`, `goto mirpur memorial`, `goto bahadur shah park`, `goto palashi`, `goto khamarbari`, `goto gulshan 2`, `goto arts building`, `goto khola janala`, `goto fuller road` work in the console, in Bangla too.
- The fountains run on the story's normal day and stop at the white light. Pass `true` to `tick` to run them always.
- The letters on both July monuments, the glass tower and the Gulshan roses light up from inside at night, like the mosque's floodlights.
- Curzon Hall and the Golap Shah shrine are closed. Players can walk under the Three Leaders' vaults, through the Dhaka Gate and up to the Osmani drum.
- The parliament and Ahsan Manzil are closed too, but their front stairs lead up to a terrace, and the Nishi follow. The eternal flame burns day and night.
- The Mirpur memorial has steps on all four sides, and the Nishi climb them. Players can walk through the Bahadur Shah memorial and over the book stairs of the Open Window.
- Mirpur 10 fits between the stairs of the game's footbridge. Balaka Chattar stands in the small park beside Motijheel station, because the real corner is full of roads and wires on this map.
- `assets/monuments/monuments.json` holds each place's position, heading, collision boxes `[cx, cy, cz, hx, hy, hz, heading]`, `pads` (the ground it takes, with floor heights) and `nav` (outlines the Nishi walk round).

## Models

Front is +z, y up, metres, origin on the ground. AO is baked into vertex colours. Material names: Marble, RedTile, Paver, Mosaic, Granite, Terracotta, Brass, Steel, Iron, Petal, Leaf, Feather, July, Page, Water, Jets and so on. `Water` and `Jets` are separate objects.

| Model | Triangles | Light version | Size of the full file |
| --- | --- | --- | --- |
| shaheed_minar | 5,260 | 2,600 | 533 KB |
| july_memorial | 2,468 | 1,116 | 484 KB |
| saarc_fountain | 32,546 | 6,580 | 1267 KB |
| shapla_chattar | 18,278 | 4,638 | 917 KB |
| doyel_chattar | 19,020 | 5,640 | 978 KB |
| tsc_pages | 4,562 | 1,608 | 399 KB |
| curzon_hall | 53,620 | 13,815 | 2150 KB |
| three_leaders | 10,072 | 2,568 | 475 KB |
| dhaka_gate | 16,020 | 5,078 | 568 KB |
| july_osmani | 12,224 | 2,946 | 1160 KB |
| golap_shah | 6,882 | 1,612 | 404 KB |
| zero_point | 2,970 | 1,497 | 332 KB |
| kadam_fountain | 25,168 | 5,010 | 1204 KB |
| sangsad_bhaban | 6,724 | 3,239 | 607 KB |
| ahsan_manzil | 45,648 | 8,570 | 2003 KB |
| swadhinata_stambha | 5,700 | 1,856 | 552 KB |
| rayer_bazar | 1,570 | 718 | 421 KB |
| balaka_chattar | 10,462 | 3,356 | 601 KB |
| mirpur_10 | 8,790 | 2,756 | 548 KB |
| mirpur_memorial | 394 | 244 | 358 KB |
| bahadur_shah | 5,108 | 1,756 | 468 KB |
| palashi_pillars | 1,606 | 974 | 471 KB |
| khamarbari_sprout | 22,386 | 3,474 | 1080 KB |
| gulshan_roses | 20,542 | 3,042 | 836 KB |
| arts_building | 1,667 | 581 | 359 KB |
| khola_janala | 7,666 | 2,132 | 673 KB |
| fuller_road | 2,306 | 1,118 | 596 KB |

Files from batch 2 onwards use `KHR_mesh_quantization`, which three.js and Blender read without extra setup.

## Credits and sources

All geometry and textures were made for this game, with no downloaded assets. Lettering is drawn with Baloo Da 2 and Hind Siliguri (SIL Open Font License).
The Shaheed Minar follows photos of the real one and its OpenStreetMap plan. The July Memorial follows the published size (18 ft by 6 ft), and its wording is new. The Kawran Bazar, Shapla, Doyel and TSC pieces are original designs, not copies of the sculptures that stand there.
Curzon Hall, the Three Leaders' Mausoleum, the Dhaka Gate and the Osmani monument follow photos and published sizes, fitted to the game's half-size plan. The names on the Osmani drum are an unreadable pattern, and its relief walls are abstract. Golap Shah Mazar is a simplified shrine. Zero Point and the Kadam Fountain are original designs.
The parliament, Ahsan Manzil, Swadhinata Stambha and the Rayer Bazar memorial follow photos, published sizes and their OpenStreetMap outlines. The palace's side details and the parliament's north front are simplified. The terracotta walls by the glass tower are abstract. Balaka Chattar and Mirpur 10 are original designs, not copies of what stands there.
The Mirpur memorial, the Bahadur Shah Park memorial and the Eight Pillars follow photos and written descriptions. Their heights are estimates, because no published sizes were found. The words on the eight pillars are the eight themes given in news reports of the opening. Khamarbari, Gulshan 2, the Arts Building piece, the Open Window and the Fuller Road piece are original designs, not copies of what stands there.
