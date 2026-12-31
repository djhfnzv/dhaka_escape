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

## Realistic bodies (MPFB)

The shipped `human_m.glb` and `human_f.glb` carry realistic MakeHuman bodies made with `make_mpfb_characters.py`, on top of
the procedural characters above: it keeps their rig, all 42 clips, the clothing and the material names (so the game's
character creator works unchanged) and swaps the body. An MPFB human (MPFB 2.0.18, the MakeHuman add-on for Blender, with
the CC0 MakeHuman system assets: skin, low-poly eyes, eyebrows, eyelashes, short02 / long01 hair) is posed and stretched
onto the game rig's rest pose, its weights are folded onto the 19 game bones, the body is decimated to about 7000
triangles, and the skin under the fitted garments (shirt, kameez, pants, salwar) is drawn in under them and takes their
weights, so nothing shows through when they move; the skin every top covers is removed, and the tops bend with the
body's own weights around the shoulders (arms can rise without tearing). Loose garments are pushed out of the new skin;
the orna and hijab lie over the kameez (its weights, the kameez drawn in under them); each hat is slid and scaled over
the scalp, and a copy of the hair without what lies under it or pokes through (`HairShort_Tupi` etc.) is shown while it
is worn; a hijab hides the hair. The lungi gets new tube-skirt weights (`closed_skirt`): the cloth over each leg follows that leg, the
middle follows both, the back hem hangs from the shins and the front below the knee too, so it stays closed while walking
(it used to part into a front and a back panel). A knee-length copy, `LungiShort`, is the lungi hitched up to run: `characters.js` shows it
during Jog, Run, Sprint and RunBack (a closed ankle-length tube cannot hold a sprinting stride). The lungi's part under
the shirt moves with the shirt, so the waistband does not show through when the body bends. The skin and
hair textures carry their average colour in the scene extras (`skinAvg`, `hairAvg`): `characters.js` divides the
chosen tone by it, so the tint lands on that tone.

One-time setup (everything goes under `data/mpfb/`, which is not committed):

```
mkdir data\mpfb\dl
rem MPFB from https://extensions.blender.org/add-ons/mpfb/  -> data\mpfb\dl\mpfb-2.0.18.zip
rem MakeHuman system assets (CC0) from https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html
rem   -> data\mpfb\dl\makehuman_system_assets_cc0.zip
set BLENDER_USER_RESOURCES=D:\gameBuild\data\mpfb\blender_res
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --command extension install-file -r user_default -e D:\gameBuild\data\mpfb\dl\mpfb-2.0.18.zip
rem unzip the asset pack into data\mpfb\blender_res\extensions\.user\user_default\mpfb\data
```

`BLENDER_USER_RESOURCES` keeps MPFB in a project-local Blender profile, so your own Blender settings are untouched.
Build (the first run copies the procedural GLBs to `data/mpfb/src/` and builds from those; to rebuild from new
procedural characters, run `make_characters.py` and delete `data/mpfb/src/`):

```
set BLENDER_USER_RESOURCES=D:\gameBuild\data\mpfb\blender_res
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --python D:\gameBuild\tools\blender\make_mpfb_characters.py -- [--only m,f]
```

`preview_characters.py` renders a contact sheet of any character GLBs in chosen clips and frames (Workbench, front and
side): `blender -b --factory-startup --python tools\blender\preview_characters.py -- out.png human_m.glb human_f.glb
--poses Idle:0,Walk:8,Swing:9 [--outfit lungi|pants|saree|none] [--zoom 0.6 --cz 1.4]`.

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

## CNG auto-rickshaw (Sketchfab, CC BY 4.0)

`convert_cng.py` turns "CNG" by asrafullislamsiam (Sketchfab, CC BY 4.0; unzip the glTF download into
`data/asset_downloads/sketchfab_cng/unzipped/`) into `game/assets/vehicles/cng.glb`: the leaves, bolts and the model's
own wheels go (their centres and size are measured from its tyres), it is scaled to 1.8 m and stood on the ground, each
part is decimated to a budget (about 11k triangles in all) with its texture baked into vertex colours, and it is split
into Paint (the green faces, stored grey so each CNG takes its own shade), Trim, Glass, Head and Tail. Wheel, lamp, plate
and bounds data go in the scene extras (`dhaka_vehicle`), which `models.js` `loadVehicleGLB` reads; `main.js` fits the
CNG's physics wheels, size, seats and first-person eye to it.

```
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python D:\gameBuild\tools\blender\convert_cng.py
```

## Cycle rickshaw (our own model)

`make_rickshaw.py` builds `game/assets/vehicles/rickshaw.glb` from code, with no source model. It has:

- the bicycle front: fork, handlebar with grips, bell, mirrors, flags and plastic flowers, a sprung saddle, and the crank, pedals and chain
- the carriage: frame, leaf springs, footboard, the seat box with a tin panel facing the rider, and a padded bench for two with a backrest and armrests
- the folding hood on its hoops, with a striped lining, a patterned front band and tassels
- painted rickshaw art on the back: a peacock among flowers

It is about 5.4k triangles, vertex coloured. Paint (the seat box sides, mudguards and hood) takes each rickshaw's own
colour. It keeps the measurements the game is built around: wheels r = 0.36 at (0.8, 0) and (-0.8, +/-0.6), the saddle
top at 1.03 m and the bench cushion top at 0.975 m. So the pedalling rider and the two co-op passengers (main.js
`SEATS.rick`) sit as before.

```
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python D:\gameBuild\tools\blender\make_rickshaw.py
```

## Dhaka city bus and its cabin (our own model)

`make_bus.py` builds two files from code, with no source model. `_meshkit.py` is the small mesh kit it shares with
`make_rickshaw.py`.

`game/assets/vehicles/bus.glb` is a 10.6 m front-engined local bus:
- a boxy body with a crowned roof
- two open doorways on the left (kerb) side
- barred windows and a split, raked windscreen
- "rabbit ear" mirrors, a ladder at the back, painted stripes and a little grime

Its meshes are Paint (each bus takes its own colour), Trim, Glass, Head and Tail. Its scene extras `dhaka_vehicle` hold
the wheels, lamps, plates and bounds, plus:
- `signs`: boards the game paints with the route ("গুলিস্তান ⇄ মিরপুর ১০"), the invented company name and a "লোকাল" sticker (`models.js` `signTexture`)
- `seats`: the driver and 8 teammates
- `eye`: the driver's eye, for the first-person view

`game/assets/vehicles/bus_cabin.glb` is the bus's interior, the owner's (`make_bus_cabin.py`, about 39.6k triangles; only the
bus that a player drives has one). Its mesh Cabin has:
- the floor and door steps, the walls and the ceiling, with tube lights, caged fans and hanging straps
- the driver's seat, the dashboard with switches and radio, the engine cover and the gear lever
- 2 + 2 rows of patterned seats with head cloths, armrests and a back bench, grab rails and poles
- a fringe of tassels over the windscreen

`make_bus.py` writes the older, plainer cabin (4.9k) to the same file: run `make_bus_cabin.py` after it. The rig
(`bus_rig.glb`) is kept without its own copy of the interior: `node tools/strip_mesh.mjs <in> <out> Cabin` after building it.

Its mesh Wheel is the near-flat steering wheel, turned by the game. Its extras `dhaka_cabin` say where the lit dials go,
and how much light of its own the cabin has. WheelPad is the horn pad.

```
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python D:\gameBuild\tools\blender\make_bus.py
```
