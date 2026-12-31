# Rigged models (everything except people)

Built 2026-12-26 with Blender 5.3 from the scripts in `tools/blender/`. Tested in three.js r170 (the game's version). No Draco or meshopt, so the plain `GLTFLoader` is enough.
Vehicles face **+x**, animals **+z**, props have their front on **+z**. Everything stands on y = 0, in metres.

## 0. What the game uses (2026-12-26)

- **People:** `characters/player.glb` is the player (and the creator preview); `rahim_low`, `ayesha_low` and `mufti_low` are Rahim Chacha, Ayesha Apa and the Mufti (`characters.js` `PEOPLE`, picked with `look.model`). Their own Idle, Sneak and Wave play as they are; the game's other 38 clips are retargeted from `human_m` / `human_f` at load (`game/retarget.js`, about 60 ms each). The bat sits in a socket under `mixamorigRightHand`. The other friends and survivors still use the dressed rig.
- **Driven vehicles:** the rickshaw, CNG, bus and sedan you drive use their `_rig` bodies (`makeDriven` in `main.js`): wheels roll, the front steers, the rickshaw's pedals turn, the bus rides with both doors open. The static glass, lamps, plates, signs and cabins stay in place (same positions). Parked and passing vehicles stay instanced.
- **Animals:** the strays are dogs, cats, goats and cows (coat index 100-102 marks the non-dogs, so co-op peers see the same animal); the 16 crows overhead are the rigged crow (Fly, Glide).
- **Props:** `game/rigprops.js`, near the player only: shutters (half up, rattling when the shop is searched) and gates on shop fronts, laundry lines and flags on some low roofs, raised boom barriers beside police booths.
- **Trees:** all eight species, with `windify` (stronger in heavy rain).
- **Leguna, motorcycle, van-gari:** drivable (`VT` and `physics.js` `VEHICLES` keys `leguna`, `moto`, `van`). Parked and passing ones are the rig's rest pose made static (`rigged.js` `rigStatic`); size, wheels and seats come from the model. The van-gari is pedalled like the rickshaw (stamina, bell, no fuel); the motorcycle balances on four hidden physics wheels and leans into turns (the rider with it); legunas also pass in traffic (motorcycles do not: an empty saddle would show). Saves went to v4: a v3 save keeps everything but its moved vehicles, whose indices shifted.
- **Removed (2026-12-30, never loaded):** `utility_pole_rig`, `cable_span_rig` and the `_rig` trees. They are in git history (commit 1ce85e3) and in `models/dhaka_rigged_models.zip`.

## 1. Works by copying the files

| File | Replaces | Change |
|---|---|---|
| `game/assets/nature/tree_rain.glb`, `tree_mango.glb`, `tree_banyan.glb`, `palm.glb` | the four Kenney trees | none: the instanced forest in `main.js` loads them as they are |
| `game/assets/characters/dog.glb` | the current dog | none: same clip and material names (`Coat`, `CoatPatch`), plus a new `Sit` clip |

| `game/assets/vehicles/sedan.glb`, `sedan_cabin.glb` | the free3d.com sedan and its cabin | none: same contract. Dials, screen, horn pad, plates, lamps and seats line up |

The sedan is an original compact four-door (right-hand drive, no maker's shape or badge). Parked cars are 7.2k triangles each (were 3.9k); the cabin of the driven car is 33k (was 17k).

Measured in the game at the big park (277, 1343), Medium: 162 draw calls before and after, 295k -> 366k triangles.
Crowns are wider than before (rain tree about 13 m, was 8 m). If one pokes into a building, lower its scale range in `SPECIES`.

Three more light trees are in `nature/`: `tree_neem`, `tree_krishnachura`, `palm_royal`. To plant them, add them to `SPECIES` in `main.js` (the second number is the share; the shares should add up to 1):

```js
const SPECIES = [['tree_rain', 0.22, 0.75, 1.05], ['tree_mango', 0.2, 0.8, 1.1], ['palm', 0.16, 0.85, 1.15], ['tree_banyan', 0.08, 0.7, 1.0],
  ['tree_neem', 0.12, 0.8, 1.1], ['tree_krishnachura', 0.08, 0.8, 1.1], ['palm_royal', 0.06, 0.8, 1.05], ['bush', 0.08, 0.8, 1.4]];
```

Wind for the instanced trees (vertex shader, no bones), after the tree meshes are made:

```js
import { windify, windTime, windPower } from './rigged.js';
for (const m of models) for (const mat of m.material) windify(mat);   // where the tree models are loaded
windTime.value += dt; windPower.value = storm ? 3 : 1;                // every frame
```

## 2. Rigged files, driven by `game/rigged.js`

```js
import { loadRig, makeRig } from './rigged.js';
const asset = await loadRig('assets/rigged/vehicles/rickshaw_rig.glb');
const r = makeRig(asset, { paint: 0xe8317a }); scene.add(r.root);
r.roll(speed * dt); r.steer(angle); r.body(pitch, roll); r.open('Hood', 1); r.update(dt);
r.play('Pedal'); r.once('Hood_Fold'); r.stop();
```

A clip owns the bones it moves while it runs; call `stop()` before driving the bones by hand. Use rigs for what is near the player (the driven vehicle, the animals, props in use).
A skinned mesh cannot be instanced, so parked vehicles and the far forest should stay on the instanced path.

| Vehicle | Triangles | `open()` parts | Clips |
|---|---|---|---|
| `rickshaw_rig` | 8.8k | `Hood` | Pedal, Drive, Steer, Hood_Fold, Hood_Raise |
| `cng_rig` | 13.9k | `DoorL`, `DoorR` | Drive, Steer, EngineIdle, DoorL_Open, DoorR_Open |
| `bus_rig` | 8.0k, no cabin (`vehicles/bus_cabin.glb` is shown in it) | `DoorF`, `DoorR` | Drive, Steer, EngineIdle, DoorF_Open, DoorR_Open, Wipers |
| `sedan_rig` | 66.8k with cabin, engine bay and boot | `DoorFL`, `DoorFR`, `DoorRL`, `DoorRR`, `Bonnet`, `Boot` | Drive, Steer, EngineIdle, one per door, Doors_Open, Bonnet_Open, Boot_Open, Wipers |
| `leguna_rig` (new) | 7.1k | `DoorL`, `DoorR`, `Step` | Drive, Steer, EngineIdle, DoorL_Open, DoorR_Open, Step_Fold |
| `motorcycle_rig` (new) | 7.3k | `Stand` | Drive, Steer, EngineIdle, Stand_Down, Kick_Start, Lean |
| `vangari_rig` (new) | 10.7k | none; hide `Load` for an empty cart | Pedal, Drive, Steer |

Meshes keep the vehicle contract's names (`Paint`, `Trim`, `Glass`, `Head`, `Tail`, and `Cabin`). `scene.userData.dhaka_rig` holds wheel bones and radii, steering, parts, lamps, plates, bus signs and seats, in the units of `dhaka_vehicle`.
The bus doors are **closed** at rest; `open('DoorF', 1)` gives the open doorway the game has now.

**Swapping the driven vehicle in `makeDriven(v)`** needs a small code change, which has not been made: add `r.root` to the group in place of `paint`, `trim`, `glass`, `cabin` and `wheels`; in the drive loop call `r.roll(speed * dt)` and `r.steer(steer)` where the wheel pivots are turned now; keep the lamps, plates, signs and beam as they are.
The leguna, motorcycle and van-gari also need entries in `VT` (main.js) and `VEHICLES` (physics.js) before they can be driven.

| Animal | Triangles | Clips |
|---|---|---|
| `crow` | 6.0k | Idle, Hop, Walk, Peck, Caw, Fly, Glide, TakeOff |
| `cow` | 4.7k | Idle, Walk, Trot, Run, Graze, Lie, Moo |
| `goat` | 3.9k | Idle, Walk, Trot, Run, Graze, Lie, Bleat, Butt |
| `dog` (in `characters/`) | 4.7k | Idle, Walk, Trot, Run, Bark, Lie, Sniff, Sit |
| `cat` | 3.6k | Idle, Walk, Trot, Run, Sit, Lie, Hiss |

`info.speeds` gives the ground speed (m/s) at which each gait's feet do not slide: play with `speed = actual / info.speeds[clip]`.

| Prop | Triangles | Clips |
|---|---|---|
| `shop_shutter_rig` | 0.8k | Open, Close, HalfOpen, Rattle |
| `iron_gate_rig` | 3.6k | Open, Close, OpenOne, Rattle, Creak |
| `laundry_line_rig` | 2.1k | WindIdle, WindStorm |
| `flag_bd_rig` | 0.7k | Wave, Storm, Limp |
| `utility_pole_rig` | 5.5k | WindIdle, WindStorm, Spark |
| `cable_span_rig` | 4.5k | WindIdle, WindStorm (12 m along +x from the origin) |
| `boom_barrier_rig` | 1.0k | Raise, Lower, WindIdle |

Trees: `assets/rigged/trees/*_rig.glb`, 1.1k to 5k triangles, 40 to 62 bones, clips WindIdle and WindStorm. For a few trees beside the player or in a cutscene.

## 3. Rebuilding

The scripts run with Blender 5.3's Python (`pip install bpy numpy scipy scikit-image opencv-python-headless cairocffi`):

```
python tools/blender/make_tree_textures.py TEX_DIR
python tools/blender/make_trees.py TEX_DIR OUT_DIR BLEND_DIR [name ...]
python tools/blender/make_vehicles_rigged.py REPO_DIR OUT_DIR BLEND_DIR [name ...]
python tools/blender/make_sedan.py OUT_DIR BLEND_DIR
python tools/blender/make_animals.py OUT_DIR BLEND_DIR [name ...]
python tools/blender/make_props_rigged.py OUT_DIR BLEND_DIR [name ...]
```

## 4. Licences: add to `game/assets/LICENSES.md`

- Sedan (`vehicles/sedan.glb`, `vehicles/sedan_cabin.glb`, `rigged/vehicles/sedan_rig.glb`), trees, animals, street props, motorcycle, leguna, van-gari, rickshaw, bus: original models made for this project from code (textures included). No third-party assets.
- `rigged/vehicles/cng_rig.glb`: from "CNG" by asrafullislamsiam (https://sketchfab.com/3d-models/cng-011baf8efab94b37988e16756951a2b1), CC BY 4.0. Changes: skeleton, new front fork, wheels, handlebar and cage doors. **Keep this credit in the game.**
- The free3d.com sedan is no longer used once the two sedan files above are copied over.
