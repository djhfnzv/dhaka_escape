# Module spec: roads, street furniture, city map

Three new ES modules are being built in parallel and then integrated into `game/main.js` by the lead. Each module lives in its own file, creates everything it needs, and **must not edit** `game/main.js`, `game/index.html`, `game/i18n.js`, `game/models.js` or `game/dhaka.json`. Read those files freely to match conventions.

Run the game with `python tools/serve.py` and open http://127.0.0.1:8765/index.html (`start.bat` on Windows). The server has caching off. three.js r170 loads from jsDelivr through the import map in `game/index.html`: `import * as THREE from 'three'` and `'three/addons/...'`.

## World conventions

- Units are metres. `x` points east, `z` points south (north is `-z`), `y` is up. The ground plane is `y = 0`.
- The map covers `x ∈ [-HX, HX]`, `z ∈ [-HZ, HZ]` with `[HX, HZ] = M.half` (about 3057 × 5527).
- Traffic drives on the **left** (Bangladesh). For a carriageway heading along unit vector `(ux, uz)`, its left side is `(uz, -ux)`.
- Vehicle heading `a`: forward is `(cos a, -sin a)` (matching `Object3D.rotation.y = a` for a model built along +x).
- Existing flat layers sit at these heights, with `polygonOffset` against z-fighting: green 0.04, water 0.08, pavement 0.10, road 0.12, rail 0.14, footway 0.16, paint 0.18.
- Day and night: the main loop knows `dayRaw` (0 at night, 1 at noon). Modules get it via `update(dt, state)`.
- Performance target: at least 40 fps on "Medium" on a mid-range laptop GPU, with about 148k buildings already drawn. Merge static geometry per 600 m tile (as `flatTiles` does in `main.js`). For repeated props, use `InstancedMesh` pools refreshed around the player every ~0.3 s (as `refreshFurniture` does). No per-frame allocations in hot paths. Keep each module under roughly 120 draw calls near the player.
- Style: low-poly but believable, flat-shaded Lambert or Standard materials, procedural canvas textures (no image files, nothing downloaded). Signs use Bangla in the fonts "Hind Siliguri" / "Baloo Da 2", which the page loads (`await document.fonts.ready` before drawing text to canvas). All brand names are invented. Copy no logos.
- Bilingual text: `import { lang, pick, digits } from './i18n.js'`. `pick(en, bn)` returns the current language, and `digits(n)` gives Bangla digits in Bangla mode. Keep a module's own strings inside the module; don't edit `i18n.js`.

## Map data (`M = await (await fetch('dhaka.json')).json()`)

- `M.roads[i] = [width, x0, z0, x1, z1, ...]` is a road centreline polyline. `width` is the carriageway width in metres. A divided road is mapped as **two one-way ways**, one per carriageway, typically 8–25 m apart.
- `M.roadInfo[i] = [cls, flags, lanes, nameIdx, layer]`, parallel to `roads`.
  - `cls`: 0 motorway (Dhaka Elevated Expressway), 1 trunk, 2 primary, 3 secondary, 4 tertiary, 5 residential/unclassified/living street, 6 service, 7 footway/path/pedestrian/steps, 8 construction. `*_link` roads share their parent's class.
  - `flags` bits: 1 one-way, 2 bridge (elevated deck), 4 link/ramp, 8 tunnel or underpass, 16 steps, 32 alley/driveway/parking aisle.
  - `lanes`: OSM lane count or 0. `layer`: OSM layer.
- `M.roadNames[k] = [en, bn]`, where `bn` may be `""`. `nameIdx` is -1 for unnamed roads.
- `M.roadH[i]` is `0` for a road on the ground, or an array of deck heights, one per vertex, for flyovers, the elevated expressway (14–20 m), footbridges (5.5 m), and the ramps or stairs leading to them. Heights already ramp to 0 where a deck meets a ground road.
- Junctions: OSM ways share nodes, so two roads meet where they have **exactly equal** vertex coordinates.
- `M.metro[k] = { h, layer, name: [en, bn], pts: [x0, z0, ...] }` are the Dhaka Metro Rail (MRT Line 6) viaduct centrelines from OSM. There are 8 ways, usually one per direction, a few metres apart; some are tiny connector pieces. `h` is the base rail-level height, 12.5 m. `layer` is the raw OSM layer (2, 3 or 6), which is unreliable as a height.
- `M.metroStations[k] = [x, z, nameEn, nameBn]`: the 10 MRT Line 6 stations in the area (Agargaon, Shewrapara, Kazipara, Bijoy Sarani, Farmgate, Karwan Bazar, Shahbagh, Dhaka University, Bangladesh Secretariat, Motijheel). `nameBn` may be `""`.
- Also present: `buildings` (`[height, x0, z0, ...]` rings), `mosques` (building indices), `water` and `green` (flat polygons), `rail`, `pois` (`[x, z, kind, nameEn, nameBn]`), `labels` (`[x, z, kind, nameEn, nameBn]` with kind `area|park|water|place|road`), `spots`, `half`, `attribution`.

## What Dhaka's roads look like (from Google Street View, used only as reference)

- **Kazi Nazrul Islam Avenue (trunk):** the Elevated Expressway runs overhead. It's a grey concrete box-girder deck about 15 m up on single tall pillars with flared T-heads, standing in the median, with posters pasted on the pillars. The median is a raised concrete kerb painted in alternating black and white blocks (about 1 m each), with a grey steel railing fence about 1.2 m tall on top. The pavement kerb is painted the same black and white. There are white dashed lane lines, and traffic of white sedans, green CNGs and green, red and blue buses.
- **Mirpur Road / New Elephant Road (primary):** a steel truss **foot overbridge** crosses the road. Its deck is about 5.5 m up, with sides covered in banners and steel stairs going up on both pavements. Along the pavement run red painted metal barrier panels (about 1 m tall) carrying ad text, boundary walls with a grille fence on top, posters and banners strung between electric poles, roadside signs on thin posts, overhanging trees and parked cars along the kerb.
- **Kawran Bazar service lane:** a narrow concrete or patched asphalt lane, often with a steel railing along one side. There are tin-roofed kiosks and stalls with blue or black tarpaulin awnings, a parked covered van, building facades with sunshade louvres, and tangled overhead wires.

## Traffic and parked vehicles

- `game/traffic.js`: up to 84 moving vehicles within 500 m of the players (dev mode and the story's opening). They follow one another, take turns at junctions, go round obstacles and stop for people. The player's vehicle can knock them.
- `game/drivers.js`: the drivers and passengers in them. The game's own people are seated once in each vehicle with `seatik.js`, turned into still shapes in two sizes, and drawn as one `BatchedMesh`.
- `game/parking.js`: about 48,000 vehicles parked along the streets of the whole city, the same for every player. They come last in the vehicle list, so ids in saved games stay valid. `main.js` drops those that stand in something once the area loads.
- `game/fleet.js` draws all vehicles in three levels of detail (32 m and 85 m).
