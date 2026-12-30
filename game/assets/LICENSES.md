# Third-party asset licences

Every asset listed here is **CC0 1.0 Universal (public domain dedication)**,
https://creativecommons.org/publicdomain/zero/1.0/. No attribution is required; this file is a courtesy record.
All of them were downloaded on **2026-12-10**. Raw downloads are kept in `data/asset_downloads/`.
The game-ready conversion notes are in `docs/ASSET_PLAN.md`.

## Textures: Poly Haven (https://polyhaven.com/license)

Each set was made from the 1K `diff`, `nor_gl` and `arm` JPGs and resized or re-encoded to 1024², JPEG quality 85.
`rough.jpg` is the ARM green channel and `ao.jpg` is the ARM red channel. Normals use the OpenGL convention as published.

| Game asset | Source page | Author(s) | Licence |
|---|---|---|---|
| textures/asphalt_fresh | https://polyhaven.com/a/clean_asphalt | Dimitrios Savva | CC0 |
| textures/asphalt_worn | https://polyhaven.com/a/asphalt_02 | Rob Tuytel | CC0 |
| textures/concrete | https://polyhaven.com/a/concrete_floor_worn_001 | Dimitrios Savva, Rico Cilliers | CC0 |
| textures/plaster_painted | https://polyhaven.com/a/painted_plaster_wall | Amal Kumar | CC0 |
| textures/brick_red | https://polyhaven.com/a/red_brick | Rob Tuytel | CC0 |
| textures/pavers | https://polyhaven.com/a/concrete_pavers | Amal Kumar | CC0 |
| textures/dirt | https://polyhaven.com/a/dirt_floor | eye-candy.xyz | CC0 |
| textures/grass | https://polyhaven.com/a/leafy_grass | Charlotte Baglioni | CC0 (colour map tinted greener) |

## Sky: Poly Haven

| Game asset | Source page | Author | Licence |
|---|---|---|---|
| sky/kloofendal_misty_morning_puresky_2k.hdr | https://polyhaven.com/a/kloofendal_misty_morning_puresky | Greg Zaal | CC0 |
| sky/sky_day.webp | https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky | Greg Zaal, Jarod Guest | CC0 |
| sky/sky_dusk.webp | https://polyhaven.com/a/belfast_sunset_puresky | Dimitrios Savva, Greg Zaal, Jarod Guest | CC0 |
| sky/sky_night.webp | https://polyhaven.com/a/qwantani_night_puresky | Greg Zaal, Jarod Guest | CC0 |

The three sky_*.webp pictures are the visible sky, made from the 4k .hdr files by tools/sky_hdri.mjs (the night one keeps only its stars).

## Models: Kenney (https://kenney.nl, author Kenney / Kenney Vleugels)

All models were rescaled to metres, joined into one mesh, given an origin at the base centre and exported as GLB (Y-up).
Nature models were recoloured to natural greens and browns.

| Game asset | Source model | Kit page | Licence |
|---|---|---|---|
| ~~nature/palm.glb~~ (replaced 2026-12-26 by an original model, see below) | tree_palmDetailedTall | https://kenney.nl/assets/nature-kit | CC0 |
| ~~nature/tree_rain.glb~~ (replaced 2026-12-26 by an original model, see below) | tree_plateau | https://kenney.nl/assets/nature-kit | CC0 |
| ~~nature/tree_mango.glb~~ (replaced 2026-12-26 by an original model, see below) | tree_oak | https://kenney.nl/assets/nature-kit | CC0 |
| ~~nature/tree_banyan.glb~~ (replaced 2026-12-26 by an original model, see below) | tree_detailed | https://kenney.nl/assets/nature-kit | CC0 |
| nature/bush.glb | tree_fat | https://kenney.nl/assets/nature-kit | CC0 |
| nature/plant.glb | plant_bushDetailed | https://kenney.nl/assets/nature-kit | CC0 |
| props/bench.glb | detail-bench | https://kenney.nl/assets/retro-urban-kit | CC0 |
| props/barrier_construction.glb | detail-barrier-type-a | https://kenney.nl/assets/retro-urban-kit | CC0 |
| props/barrier_jersey.glb | detail-barrier-strong-type-a | https://kenney.nl/assets/retro-urban-kit | CC0 |
| props/bin.glb | trashcan | https://kenney.nl/assets/furniture-kit | CC0 |
| props/dumpster.glb | dumpster | https://kenney.nl/assets/city-kit-roads | CC0 |
| props/cone.glb | construction-cone | https://kenney.nl/assets/city-kit-roads | CC0 |
| props/lamp_post.glb | light-curved | https://kenney.nl/assets/city-kit-roads | CC0 |
| props/traffic_light.glb | traffic-light | https://kenney.nl/assets/city-kit-roads | CC0 |
| props/sign_stop.glb | road-sign-stop | https://kenney.nl/assets/city-kit-roads | CC0 |
| props/sign_warning.glb | road-sign-warning | https://kenney.nl/assets/city-kit-roads | CC0 |
| props/sign_street.glb | road-sign-street | https://kenney.nl/assets/city-kit-roads | CC0 |
| props/utility_pole.glb | electricity-pole-single | https://kenney.nl/assets/city-kit-roads | CC0 |

---

# Batch 2 (downloaded 2026-12-10)

## Textures: ambientCG (https://ambientcg.com/license, CC0 1.0)

Made from each 1K-JPG zip: Color, NormalGL (already OpenGL, not converted), Roughness, AmbientOcclusion where shipped, and Metalness where shipped (saved as `metal.jpg`).
Output is 1024², JPEG quality 85. Author: ambientCG (Lennart Demes).

| Game asset | Source page | Licence | Notes |
|---|---|---|---|
| textures/tin_blue | https://ambientcg.com/view?id=CorrugatedSteel007A | CC0 | includes metal.jpg |
| textures/tin_green_rust | https://ambientcg.com/view?id=CorrugatedSteel006A | CC0 | includes metal.jpg |
| textures/tin_rust | https://ambientcg.com/view?id=CorrugatedSteel005 | CC0 | bare galvanised tin. Substitute for CorrugatedSteel008A, which is yellow-painted. Includes metal.jpg |
| textures/rust | https://ambientcg.com/view?id=Rust009 | CC0 | |
| textures/concrete_stained | https://ambientcg.com/view?id=Concrete035 | CC0 | source is 1024x512, stacked twice vertically to make 1024² (keeps the aspect; no ao in source) |
| textures/asphalt_wet | https://ambientcg.com/view?id=Asphalt025C | CC0 | tagged wet, rain |

## Night sky: Poly Haven

| Game asset | Source page | Author | Licence |
|---|---|---|---|
| sky/rooftop_night_2k.hdr | https://polyhaven.com/a/rooftop_night | Greg Zaal | CC0 |

## Sounds: Freesound (CC0 1.0 only)

**Preview quality.** These are Freesound's public HQ preview MP3s (128 kbps), not the original uploads, because downloading originals requires a Freesound login. CC0 applies to the previews too.

| Game asset | Source page | Author (Freesound user) | Licence | Length |
|---|---|---|---|---|
| sounds/horn_car.mp3 | https://freesound.org/people/keweldog/sounds/182474/ | keweldog | CC0 | 4.3 s |
| sounds/horn_beep.mp3 | https://freesound.org/people/AmishRob/sounds/423990/ | AmishRob | CC0 | 0.7 s |
| sounds/horn_bus.mp3 | https://freesound.org/people/LaurenPonder/sounds/635681/ | LaurenPonder | CC0 | 4.5 s |
| sounds/bell_rickshaw.mp3 | https://freesound.org/people/bsumusictech/sounds/81875/ | bsumusictech | CC0 | 1.8 s (bicycle bell) |
| sounds/crows.mp3 | https://freesound.org/people/talatahmed/sounds/452714/ | talatahmed | CC0 | 12.8 s ("Crows of Dhaka") |
| sounds/rain_loop.mp3 | https://freesound.org/people/inuetc/sounds/507902/ | inuetc | CC0 | 54 s |
| sounds/traffic_ambience.mp3 | https://freesound.org/people/Balaram_Mahalder/sounds/715399/ | Balaram_Mahalder | CC0 | 61 s (recorded in Dhaka) |
| sounds/dog_bark.mp3 | https://freesound.org/people/ken788/sounds/386766/ | ken788 | CC0 | 2.6 s |

## Characters (characters/human_m.glb, characters/human_f.glb)

The bodies, skin textures, eyes, eyebrows, eyelashes and hair come from the MakeHuman system assets (CC0 1.0), placed
with MPFB 2.0.18 (the MakeHuman add-on for Blender) and fitted onto the game's own rig and clothing by
`tools/blender/make_mpfb_characters.py`: skins `young_asian_male` / `young_asian_female`, eyes `low-poly`, eyebrows
`eyebrow001` / `eyebrow010`, eyelashes `eyelashes01`, hair `short02` / `long01`.
Source: https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html

## Cycle rickshaw (vehicles/rickshaw.glb)

Original model for this project, built from code by tools/blender/make_rickshaw.py (no third-party assets).

## Dhaka city bus (vehicles/bus.glb, bus_cabin.glb)

Original model for this project, built from code by tools/blender/make_bus.py (no third-party assets). The company name
"নিশিপার পরিবহন" on its boards is invented.

## CNG auto-rickshaw (vehicles/cng.glb)

"CNG" by asrafullislamsiam (https://sketchfab.com/asrafullislamsiam), https://sketchfab.com/3d-models/cng-011baf8efab94b37988e16756951a2b1,
licensed under Creative Commons Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/). Changes: reduced from
271k to about 11k triangles, wheels, bolts and decorative leaves removed (the game draws its own wheels), textures baked
into vertex colours, split into body (recoloured per vehicle), trim, glass and lamps, scaled to 1.8 m
(tools/blender/convert_cng.py).

## Rigged models, trees, the sedan and the dog (made for this project, 2026-12-26)

Original models made for this project from code by the scripts in tools/blender/ (`_rigkit.py`, `make_trees.py`,
`make_tree_textures.py`, `make_vehicles_rigged.py`, `make_sedan.py`, `make_animals.py`, `make_props_rigged.py`),
textures included. No third-party assets. Details: docs/integration/rigged_models.md.

- nature/tree_rain.glb, tree_mango.glb, tree_banyan.glb, palm.glb (these replace the Kenney trees listed above),
  tree_neem.glb, tree_krishnachura.glb, palm_royal.glb
- characters/dog.glb
- vehicles/sedan.glb, vehicles/sedan_cabin.glb (an original compact four-door; these replace the free3d.com sedan)
- rigged/trees/*, rigged/animals/*, rigged/props/*, and in rigged/vehicles/: sedan_rig, rickshaw_rig, bus_rig,
  leguna_rig, motorcycle_rig, vangari_rig
- rigged/vehicles/cng_rig.glb: from "CNG" by asrafullislamsiam, CC BY 4.0, credited under "CNG auto-rickshaw" above.
  Changes: skeleton, new front fork, wheels, handlebar and cage doors.

## People (characters/player.glb, ayesha.glb, mufti.glb, rahim.glb and their _low versions)

Made by the project owner for this game (2026-12-26): the player character, Ayesha Apa, the Mufti and Rahim Chacha.
The skeleton uses Mixamo's bone names. The source files were named nishi_character / rahim_chacha.

## Buildings (buildings/buildings.glb, buildings/buildings_far.glb)

The 31 Dhaka building models (detailed and far versions, textures included) were made by the project owner for this
game (2026-12-26, models/dhaka_buildings.zip), packed into two files by tools/pack_buildings.py.

## Monuments (monuments/*.glb, monuments/monuments.json)

The 27 Dhaka monuments and roundabouts (full and _lod versions) were made by the project owner for this game
(2026-12-26, models/dhaka_monuments_complete.zip); no downloaded assets. Their lettering is drawn with Baloo Da 2 and
Hind Siliguri (SIL Open Font License). Sources and design notes: docs/integration/monuments.md.
The airport (Terminals 1 and 2, Terminal 3, control tower, domestic terminal, hangar, airfield, aircraft of invented
airlines and apron vehicles) was added by the owner on the same day (dhaka_game_models_with_airport.zip), made the same way.

## Ghosts (characters/ghosts/chhaya.glb, shakchunni.glb, skondhokata.glb)

The Chhaya, the Shakchunni and the Skondhokata (the low-detail versions; the full ones stay in models/) were made by
the project owner for this game (2026-12-26).

## Story sounds (sounds/story/)

Collected for the five-friends storyline; sources and full details in data/asset_downloads/story_audio/CREDITS.md.

| File | What | Author | Source | License |
| --- | --- | --- | --- | --- |
| azan_maghrib.mp3 | Adhan (Maghrib, cut off at the white light) | Asim Javed | https://archive.org/details/icr-friday-prayer-1st-adhan-17th-may-2024-9th-dhul-qadah-1445-by-asim-javed | CC0 1.0 |
| azan_isha.mp3 | Isha adhan | Moazzambeg Mirza | https://archive.org/details/IshaAzanByMoazzambegMirza07092013 | Public Domain Mark 1.0 |
| azan_day.mp3 | Evening adhan, Cumilla, Bangladesh (field recording; Dhuhr and Asr) | WallyRe (Radio Aporee) | https://archive.org/details/aporee_59180_67909 | Public Domain Mark 1.0 |
| ship_horn.ogg | Ship horn (the launch) | Tvabutzku1234 | https://commons.wikimedia.org/wiki/File:Cruise_ship_Albatros_ship_horn.ogg | CC0 1.0 |
| radio_static.mp3 | Radio static | xhunterko | https://opengameart.org/content/static | CC0 1.0 |
| metro_brake.ogg | Metro arriving and braking | Work With Sounds / La Fonderie | https://commons.wikimedia.org/wiki/File:WWS_Metro.ogg | CC BY 4.0 |

## Story voice-over (sounds/voice/)

The Bangla voice-over of the dialogue script (180 lines, 186 clips; manifest.json maps each line to its clips) was
generated with ElevenLabs (model eleven_v3) using these ElevenLabs Voice Library voices: Rahim Chacha: Kupjoler Manush;
the Mufti: Hamim; Asif: Rakin; Saadad: Tanvir (Bangla Storyteller); Shihab: Mahtab Sayem; Mueen: Tarikur Rahman;
Nowshad: Shishir (bangla ancholik); Ayesha Apa: Jahanara; Nusrat: Nusrat; Imran: Imran (Clear and Measured); Babul:
Sabbir; Sumon: Nayeem; the mothers and the voices from the dark: Sharmin, Shapla, Farzana, Habib.
The survivors' short lines (`bark_*.mp3`: greetings, night, rain, hurt, vehicle and quest lines; 54 clips) and the
airport tea seller's 2 lines (Habib) were made the same way with eleven_v4.
The Nishi's night name calls (`call_<name>.mp3`, 21 clips: the five friends, 15 common Bangladeshi names and one
nameless call) are whispers in the Shapla voice, eleven_v4, the same way.

**Licence status: development only.** These clips were generated on ElevenLabs free plans, which do not grant
commercial use. Before a public release, regenerate them on a paid ElevenLabs plan (same voices and lines; the tools
in the voice-over notes rebuild manifest.json), or replace them with recorded actors. Rahim Chacha's two last lines
(BETRAYAL "lastLine" and "walk") are meant to be a real actor's recording; the clips here are stand-ins.

## Townspeople (characters/man_low.glb, characters/woman_low.glb)

The customisable man and woman (outfits, hair, beards, hijab, tupi, colours; game/people.js, from the owner's customize.js)
were made by the project owner for this game (2026-12-26, models/man*.glb, woman*.glb); no downloaded assets.
