# Character models (Blender, scripted)

`make_characters.py` builds every character from scratch in Blender: no downloaded assets and no add-ons. It writes:

| file | what |
|---|---|
| `game/assets/characters/human_m.glb` | adult man, 1.70 m |
| `game/assets/characters/human_f.glb` | adult woman, 1.58 m |
| `game/assets/characters/nishi.glb` | night spirit (clips `Float`, `Attack`) |
| `docs/previews/*.png` | QA renders (EEVEE) |

The script is deterministic: two runs give byte-identical GLBs.

## Command

From any folder (Windows, Blender 5.3):

```
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python D:\gameBuild\tools\blender\make_characters.py
```

Options go after `--`:

```
... --python D:\gameBuild\tools\blender\make_characters.py -- --no-previews      (GLBs only, about 10 s)
... --python D:\gameBuild\tools\blender\make_characters.py -- --only m,f          (m = man, f = woman, n = nishi)
```

A full run with previews takes about 45 s. At the end it prints a contract report from `check_glb.py`.

## Stray dog (`make_dogs.py`)

```
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python D:\gameBuild\tools\blender\make_dogs.py [-- --no-previews]
```

This writes `game/assets/characters/dog.glb` and `docs/previews/dog_*.png`, and reuses the helpers in `make_characters.py`. It is deterministic.

- **Size and orientation:** 0.56 m at the withers and 0.93 m from the nose to the tail base. Paws sit at y=0 and the dog faces glTF +Z.
- **Mesh:** one node, `Dog`, with four materials:
  - `Coat`: recoloured by the game.
  - `CoatPatch`: cream chest, throat, belly, socks, muzzle underside, inner ears and tail tip.
  - `Nose`: nose, lips and mouth interior.
  - `Eye`.
- **Bones (28):** `Hips, Spine, Chest, Neck, Head, Jaw, Tail1-4, Ear.L/R`, then 4 per leg:
  - Front, L/R: `Scapula, UpperArm, Forearm, FrontPaw`
  - Hind, L/R: `Thigh, Shin, Hock, HindPaw`
- **Clips:** `Idle 3.0 s, Walk 0.8 s, Trot 0.5 s, Run 0.4 s (rotary gallop), Bark 0.6 s, Lie 3.0 s` loop. `Sniff 1.6 s` is one-shot. All clips are in place.

## Nishi variants (`make_nishi_variants.py`)

```
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python D:\gameBuild\tools\blender\make_nishi_variants.py [-- --no-previews] [-- --only chaya,petni]
```

This writes `game/assets/characters/nishi_{nishi,chaya,petni,daanob}.glb` and `docs/previews/nishi_variants.png` (one row per variant: front, side, three-quarter, attack, death or wail). It reuses the helpers in `make_characters.py`, takes about 16 s and is deterministic. `nishi.glb` from `make_characters.py` is left as it is.

- **Shared contract:** every variant has the 25 bones of `nishi.glb` and the materials `Shroud`, `Skin` and `Glow` (Petni adds `Hair`). Each is built by warping the original spirit (width and depth by height, a forward hunch, height scale). Arms follow their shoulder unwarped.
- **Variants:**
  - `nishi`: the original, 1,322 triangles.
  - `chaya`: thin, 2.7 m, long tatters and arms, cold eyes. 1,322 triangles.
  - `petni`: pale ragged sari, long black hair parted over a pale face. 1,596 triangles.
  - `daanob`: hulking and hunched, horns, heavy arms, red-brown. 1,454 triangles.
- **Clips:** `Float` loops; `Attack` and `Death` (0.8 s, a dissolve) are one-shot. Petni also has `Wail` (a 2 s loop). Daanob's `Attack` is 1.5 s: a 0.8 s wind-up with the arms overhead, then the slam. The game lands the blow at 0.8 s.

## Sedan (`convert_sedan.py`)

The game's sedan body comes from a downloaded Blender model ("Compact Car (Generic)", Free3D), kept outside the repository in `data/asset_downloads/free3d_compact_car/`. The script keeps the visible car meshes, applies their modifiers with subdivision off, splits the triangles into `Paint` (the body, recoloured per car) and `Trim` (everything else, coloured from its materials), scales the car to 4.38 m, decimates it to about 3,600 triangles and writes `game/assets/vehicles/sedan.glb`. Wheel size and places, lamps and plates go in the scene extras; the game draws its own wheels there and sizes the physics wheels to match.

```
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --disable-autoexec "D:\gameBuild\data\asset_downloads\free3d_compact_car\unzipped\202009122216-2.blend" --python D:\gameBuild\tools\blender\convert_sedan.py
```

If the GLB is missing, the game falls back to the procedural sedan in `models.js`.

## Sedan cabin (`make_sedan_cabin.py`)

Builds the interior fitted to `sedan.glb` and writes `game/assets/vehicles/sedan_cabin.glb`: the cabin (one vertex-coloured mesh, about 14,200 triangles: a charcoal two-tone dashboard with a moulded binnacle, silver-ringed vents and the hazard switch between the centre vents) and the steering wheel as its own mesh, its node at the hub, which the game turns with the front wheels. The dials are drawn live (speed, revs). Its shell is the car body itself: the panels around the cabin are copied, pushed 2.5 cm inward and turned to face inside, then coloured by zone (headliner and pillars, sills, door cards, lower trim), so there are no gaps around the pillars, roof or doors. Inside it are a lofted, bevelled dashboard with vents, glovebox, centre stack and instrument hood; a three-spoke wheel on the right with column and stalks; pedals; a console with gear lever, handbrake and cupholders; cloth seats with bolsters and headrests (two in front, a bench for three); door armrests, handles and speakers; seat belts; visors, mirror and dome light. The game adds the lit dials and screen. Run it after `convert_sedan.py`:

```
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python D:\gameBuild\tools\blender\make_sedan_cabin.py [-- --preview D:\path\cabin.png]
```

If the GLB is missing, the game uses the simpler built-in cabin (`sedanCabin` in `models.js`).

## Checking a GLB

```
python D:\gameBuild\tools\blender\check_glb.py D:\gameBuild\game\assets\characters\human_m.glb
```

The report lists node, material and animation names, bones, triangles per mesh, the maximum number of influences per vertex, clip lengths and channels, and the bind-pose bounds.

## Asset contract (summary)

- **Units and orientation:** metres, feet at the origin, facing glTF +Z, character's left at +X. The rest pose has the arms about 14 degrees out from the sides.
- **Bones:** `Hips, Spine, Chest, Neck, Head, Shoulder.L/R, UpperArm.L/R, LowerArm.L/R, Hand.L/R, UpperLeg.L/R, LowerLeg.L/R, Foot.L/R`.
- **Meshes:**
  - Both: `Body, Head, HairShort, HairLong, Shirt, Pants, Cap, Sandals`
  - Man only: `Beard, Lungi, Tupi, Gamchha`
  - Woman only: `Kameez, Salwar, Saree, Hijab, Orna`
- **Materials:** `Skin, Hair, Eye, Top, Bottom, Accent, Hat, Shoe`. The man has no `Accent` because he has no saree, orna or hijab.
  - `Skin`, `Eye` and `Hat` use a small embedded multiply texture: face details, iris, gamchha checks. Recolouring `material.color` tints it. Body, tupi and cap UVs sit on a white texel.
- **Clips:** `Idle 3.0 s, Walk 1.0 s, Run 0.7 s, Swing 0.43 s (one-shot), Talk 3.0 s, Sit 2.0 s, Pedal 0.8 s, Death 1.33 s (one-shot)`.
  - Every clip keys all 19 bones and moves in place; root motion is left to the game.
  - Walk matches about 1.4 m/s. Run matches about 5 m/s.
- **Sit:** the hip joints sit at 0.50 m (man) or 0.47 m (woman), with the feet on the floor about 0.43 m ahead. The hands hold a steering wheel about 0.33 m ahead, a little below shoulder height.
- **Pedal:** the hip joints are at 1.00 m (man) or 0.935 m (woman).
  - The crank axle is 0.30 m (man) or 0.28 m (woman) up and about 0.15 m ahead; crank radius 0.17 m (man) or 0.16 m (woman).
  - The handlebar grips are at 1.12 m (man) or 1.05 m (woman) up, about 0.43 m ahead and ±0.27 m wide.

## three.js notes

- **Bone names lose their dots.** GLTFLoader sanitises node names and removes `.`. In three.js, `Hand.R` becomes `HandR`, `UpperArm.L` becomes `UpperArmL`, and so on. Clips still bind correctly.
- **Two nodes are named `Head`**, the bone and the mesh, as the contract asks. GLTFLoader renames whichever it creates second to `Head_1`. Find the mesh with `traverse` and a test such as `o.name.startsWith('Head') && !o.isBone`.
- **Multi-material meshes become a Group.** `Head` (Skin, Eye, Hair) and `Saree` (Bottom, Accent) load as a `Group` holding one `SkinnedMesh` per material. Toggle the group's `visible` flag.
- **Bat on `Hand.R`:**
  - The bone origin is the wrist.
  - Local +Y runs from the wrist to the fingertips. The palm centre is about 0.08 m along +Y.
  - Local +Z is the thumb side, which points forward when the arm hangs.
  - The palm faces local −X.
  - A bat gripped in the fist runs along local ±Z.
