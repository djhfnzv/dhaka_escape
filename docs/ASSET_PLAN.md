# Asset download plan (CC0), awaiting approval

(2026-12-30: `game/assets/props/`, `nature/plant.glb`, `radio_static.mp3` and `metro_brake.ogg` were removed because the game never loaded them. Git history has them, up to commit 1ce85e3.)

Status: **approved and executed on 2026-12-10.** Trees use Option A (Kenney Nature Kit) and the furniture kit is included.
All downloaded byte counts matched this plan (Poly Haven files were also md5-checked).
The record of what was produced is `game/assets/LICENSES.md`. How the final picks differ from the planned names:
- bench comes from Retro Urban `detail-bench`.
- barrier_construction comes from Retro Urban `detail-barrier-type-a`, because the Roads `construction-barrier` is a concrete divider.
- utility_pole comes from `electricity-pole-single`, because `electricity-pole` is a two-pole gantry with wires.
- tree_mango is `tree_oak`, tree_banyan is `tree_detailed`, and bush is `tree_fat`, because the kit's `plant_bush*` models are spiky.
- An extra `nature/plant.glb` was added.
- No hydrant exists in any of the kits.

(Original discovery text follows.)
All sizes are exact byte counts from the Poly Haven API (`api.polyhaven.com/files/<id>`) or from the
`Content-Length` response header of the Kenney download (read with `curl --max-filesize 1`, so no body was kept).

## Licence checks

| Source | Where CC0 was confirmed |
|---|---|
| Poly Haven | https://polyhaven.com/license ("CC0 means absolute freedom"). The API asset list carries per-asset authors (listed below). |
| Kenney | Each kit page links `creativecommons.org/publicdomain/zero/1.0/` and says "CC0 licensed!" (nature-kit, city-kit-roads, retro-urban-kit, furniture-kit all checked). The previews carry a "CC0 1.0" badge. |
| ambientCG | Queried, **not used**. Its 1K-JPG zips are 5–11 MB each because they bundle displacement and both normal conventions. Eight sets would come to about 70 MB. Poly Haven serves each map as its own file. |
| Quaternius | Pack pages say CC0, **but downloads are Google Drive folder links** (`drive.google.com/drive/folders/...`), an interactive page on a site outside the approved list. Not used (see Trees). |

## 1. PBR textures: Poly Haven, 1K JPG, about 18.3 MB

Three files per set: `diff` (colour), `nor_gl` (OpenGL normal, **no green flip needed**) and `arm`
(R = AO, G = roughness, B = metalness). `rough.jpg` comes from the G channel and `ao.jpg` from the R channel.
That avoids downloading separate Rough and AO files and saves about 5 MB.
Source pages: `https://polyhaven.com/a/<id>`.

| Game name | PH id | Map | Direct URL | Bytes | Author | For |
|---|---|---|---|---|---|---|
| asphalt_fresh | clean_asphalt | diff | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/clean_asphalt/clean_asphalt_diff_1k.jpg | 697630 | Dimitrios Savva | main roads, new tarmac |
| asphalt_fresh | clean_asphalt | nor_gl | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/clean_asphalt/clean_asphalt_nor_gl_1k.jpg | 776360 | | |
| asphalt_fresh | clean_asphalt | arm | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/clean_asphalt/clean_asphalt_arm_1k.jpg | 760451 | | |
| asphalt_worn | asphalt_02 | diff | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_diff_1k.jpg | 731707 | Rob Tuytel | cracked, patched side streets |
| asphalt_worn | asphalt_02 | nor_gl | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_nor_gl_1k.jpg | 1240122 | | |
| asphalt_worn | asphalt_02 | arm | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_arm_1k.jpg | 296770 | | |
| concrete | concrete_floor_worn_001 | diff | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_floor_worn_001/concrete_floor_worn_001_diff_1k.jpg | 118806 | Dimitrios Savva, Rico Cilliers | kerbs, slabs, dividers, metro piers |
| concrete | concrete_floor_worn_001 | nor_gl | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_floor_worn_001/concrete_floor_worn_001_nor_gl_1k.jpg | 110906 | | |
| concrete | concrete_floor_worn_001 | arm | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_floor_worn_001/concrete_floor_worn_001_arm_1k.jpg | 152919 | | |
| plaster_painted | painted_plaster_wall | diff | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/painted_plaster_wall/painted_plaster_wall_diff_1k.jpg | 686726 | Amal Kumar | building walls (neutral light grey, tint per building) |
| plaster_painted | painted_plaster_wall | nor_gl | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/painted_plaster_wall/painted_plaster_wall_nor_gl_1k.jpg | 900461 | | |
| plaster_painted | painted_plaster_wall | arm | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/painted_plaster_wall/painted_plaster_wall_arm_1k.jpg | 511105 | | |
| brick_red | red_brick | diff | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/red_brick/red_brick_diff_1k.jpg | 766044 | Rob Tuytel | exposed brick walls |
| brick_red | red_brick | nor_gl | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/red_brick/red_brick_nor_gl_1k.jpg | 1052038 | | |
| brick_red | red_brick | arm | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/red_brick/red_brick_arm_1k.jpg | 701031 | | |
| pavers | concrete_pavers | diff | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_pavers/concrete_pavers_diff_1k.jpg | 757968 | Amal Kumar | interlocking footpath pavers |
| pavers | concrete_pavers | nor_gl | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_pavers/concrete_pavers_nor_gl_1k.jpg | 918300 | | |
| pavers | concrete_pavers | arm | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_pavers/concrete_pavers_arm_1k.jpg | 697269 | | |
| dirt | dirt_floor | diff | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/dirt_floor/dirt_floor_diff_1k.jpg | 903417 | eye-candy.xyz | bare ground, verges, lots |
| dirt | dirt_floor | nor_gl | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/dirt_floor/dirt_floor_nor_gl_1k.jpg | 1167485 | | |
| dirt | dirt_floor | arm | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/dirt_floor/dirt_floor_arm_1k.jpg | 652716 | | |
| grass | leafy_grass | diff | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/leafy_grass/leafy_grass_diff_1k.jpg | 1195394 | Charlotte Baglioni | parks, medians (olive-toned; tint greener in game if wanted) |
| grass | leafy_grass | nor_gl | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/leafy_grass/leafy_grass_nor_gl_1k.jpg | 1466049 | | |
| grass | leafy_grass | arm | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/leafy_grass/leafy_grass_arm_1k.jpg | 1010081 | | |
| **Subtotal** | | | | **18,271,755** | | |

Output: `game/assets/textures/<game name>/{color,normal,rough,ao}.jpg`, 1024², JPEG quality 85.
Pillow is **not** installed, so conversion uses Blender 5.3 in background mode.

## 2. Trees and plants: **substitution needed, choose A or B**

- Quaternius is not reachable by plain HTTP (Google Drive folders only).
- The Poly Haven fallback is a poor fit:
  - It has **no palm**.
  - Its broadleaf trees are photoscanned with alpha leaf cards and huge triangle counts: `jacaranda_tree` 312k, `island_tree_02` 1.76M, `tree_small_02` 4.65M.
  - Cutting those to about 3,000 triangles leaves an unrecognisable blob.
- **Option A (recommended): Kenney Nature Kit** (approved site, CC0, low-poly).
  - Has several palms (`tree_palm*`), broadleaf trees (`tree_default`, `tree_oak`, `tree_fat`, `tree_detailed` and others) and bushes (`plant_bush*`).
  - They are flat-coloured, need no textures, and fit well under 3,000 triangles each.
  - The style matches the Kenney road props.

| Item | Page | Download | Bytes | Licence | For |
|---|---|---|---|---|---|
| kenney_nature-kit.zip | https://kenney.nl/assets/nature-kit | signed link from `https://kenney.nl/download-link/6173736574732f6e61747572652d6b6974` (the link expires after minutes, so it is fetched fresh at download time) | 10,537,521 | CC0 (Kenney) | palm, 2–3 broadleaf, bush |

Planned outputs (exact source models picked after extraction):
`nature/palm.glb`, `nature/tree_rain.glb` (wide spreading crown), `nature/tree_mango.glb` (dense round crown),
`nature/tree_banyan.glb` (fat or large crown, optional), `nature/bush.glb`.

- The zip is about 10.5 MB, more than the 5 MB estimate, because it bundles several formats. The extracted output will be well under 1 MB.
- **Option B:** Poly Haven `jacaranda_tree` (or similar) decimated, with no palm. Not recommended.

## 3. Street props: Kenney, about 10.1 MB

| Item | Page | Download id (signed link fetched at download time) | Bytes | Licence | For |
|---|---|---|---|---|---|
| kenney_city-kit-roads.zip | https://kenney.nl/assets/city-kit-roads | `6173736574732f636974792d6b69742d726f616473` | 2,852,289 | CC0 | street lamps, traffic lights, signs, cones, construction barriers, utility poles and wires |
| kenney_retro-urban-kit.zip | https://kenney.nl/assets/retro-urban-kit | `6173736574732f726574726f2d757262616e2d6b6974` | 2,161,463 | CC0 | concrete jersey barriers, bench or concrete seat, railings and fences, dumpster or containers |
| kenney_furniture-kit.zip (optional) | https://kenney.nl/assets/furniture-kit | `6173736574732f6675726e69747572652d6b6974` | 5,130,729 | CC0 | `trashcan` as street bin, and a bench if the urban kits lack one |

- Seen in previews: lamp posts, traffic lights, gantry and road signs, cones, barriers and poles in Roads; jersey barriers, fences and benches in Retro Urban.
- **No Kenney kit preview shows a fire hydrant.** If the extracted files have none, I'll report it as a gap rather than take one from another source. Hydrants are rare on Dhaka streets anyway.
- Style note: Retro Urban is textured (gritty), while Roads and Nature are flat-coloured. Each prop will keep a texture of at most 512².

Planned outputs: `props/bench.glb`, `bin.glb`, `cone.glb`, `barrier_construction.glb`, `barrier_jersey.glb`,
`lamp_post.glb`, `traffic_light.glb`, `sign_*.glb`, `utility_pole.glb`, and `hydrant.glb` only if one exists.

## 4. Sky HDRI: Poly Haven, 2K, about 3.0 MB

| Item | Page | Direct URL | Bytes | Author | For |
|---|---|---|---|---|---|
| kloofendal_misty_morning_puresky | https://polyhaven.com/a/kloofendal_misty_morning_puresky | https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/kloofendal_misty_morning_puresky_2k.hdr | 2,958,072 | Greg Zaal | hazy, soft, whitish daytime sky (Dhaka smog). It is a pure-sky version, so no European buildings show in the backdrop. |

Alternates if a brighter overcast sky is preferred: `kloofendal_overcast_puresky` (4,335,717 B) or `mud_road_puresky` (4,302,862 B).
Output: `game/assets/sky/kloofendal_misty_morning_puresky_2k.hdr`.

## Totals

| Category | Bytes |
|---|---|
| Textures (24 files) | 18,271,755 |
| Trees (Option A, Kenney Nature Kit) | 10,537,521 |
| Props: roads and retro urban | 5,013,752 |
| Props: furniture kit (optional) | 5,130,729 |
| HDRI | 2,958,072 |
| **Total with furniture kit** | **41,911,829 (about 41.9 MB)** |
| Total without furniture kit | 36,781,100 (about 36.8 MB) |

Both are within the 45 MB cap.

## Handling (Step B and C)

- Each download goes into its own new folder: `data/asset_downloads/<source>/<asset>/`.
- Zips are opened with Python `zipfile` under `python -I`. Absolute paths and `..` are rejected. Only .glb, .gltf, .bin, .fbx, .obj, .mtl, .png, .jpg and .hdr/.exr are extracted. Nothing from the downloads is ever run.
- Blender scripts live in the scratch folder. Downloaded paths are passed as arguments.
- Output layout: `game/assets/{textures,nature,props,sky}/`, plus `LICENSES.md` and contact sheets in `docs/previews/assets_*.png`.

---

# Batch 2 (approved by the user, downloaded 2026-12-10)

Byte counts come from the ambientCG API (`1K-JPG` size), the Poly Haven API (`size`, md5 checked) and the received files (Freesound).
All downloaded sizes matched. Raw files are in `data/asset_downloads/{ambientcg,polyhaven,freesound}/<id>/`, and scripts are in `data/asset_scripts/`.

| Asset | Exact URL | Bytes | Licence | Output |
|---|---|---|---|---|
| CorrugatedSteel007A | https://ambientcg.com/get?file=CorrugatedSteel007A_1K-JPG.zip | 5,091,909 | CC0 | textures/tin_blue |
| CorrugatedSteel006A | https://ambientcg.com/get?file=CorrugatedSteel006A_1K-JPG.zip | 5,397,011 | CC0 | textures/tin_green_rust |
| CorrugatedSteel005 | https://ambientcg.com/get?file=CorrugatedSteel005_1K-JPG.zip | 5,894,008 | CC0 | textures/tin_rust (bare; 008A is yellow-painted) |
| Rust009 | https://ambientcg.com/get?file=Rust009_1K-JPG.zip | 7,743,455 | CC0 | textures/rust |
| Concrete035 | https://ambientcg.com/get?file=Concrete035_1K-JPG.zip | 4,299,782 | CC0 | textures/concrete_stained |
| Asphalt025C | https://ambientcg.com/get?file=Asphalt025C_1K-JPG.zip | 8,424,697 | CC0 | textures/asphalt_wet |
| rooftop_night 2K | https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/rooftop_night_2k.hdr | 6,509,158 | CC0 | sky/rooftop_night_2k.hdr |
| Freesound 182474 | https://cdn.freesound.org/previews/182/182474_3153523-hq.mp3 | 98,930 | CC0 | sounds/horn_car.mp3 |
| Freesound 423990 | https://cdn.freesound.org/previews/423/423990_4023430-hq.mp3 | 19,726 | CC0 | sounds/horn_beep.mp3 |
| Freesound 635681 | https://cdn.freesound.org/previews/635/635681_5685306-hq.mp3 | 105,246 | CC0 | sounds/horn_bus.mp3 |
| Freesound 81875 | https://cdn.freesound.org/previews/81/81875_791247-hq.mp3 | 42,792 | CC0 | sounds/bell_rickshaw.mp3 |
| Freesound 452714 | https://cdn.freesound.org/previews/452/452714_9402655-hq.mp3 | 300,104 | CC0 | sounds/crows.mp3 |
| Freesound 507902 | https://cdn.freesound.org/previews/507/507902_9004329-hq.mp3 | 1,046,448 | CC0 | sounds/rain_loop.mp3 |
| Freesound 715399 | https://cdn.freesound.org/previews/715/715399_15504679-hq.mp3 | 1,127,664 | CC0 | sounds/traffic_ambience.mp3 |
| Freesound 386766 | https://cdn.freesound.org/previews/386/386766_5768130-hq.mp3 | 35,781 | CC0 | sounds/dog_bark.mp3 |
| **Total** | | **46,136,711 (about 46.1 MB)** | | |

Notes:
- The `ambientcg.com/get` links redirect (302) to ambientCG's own file host, `acg-download.struffelproductions.com`.
- The Freesound API needs a token (account), so it was not used. The public search page (CC0 filter) was used instead, with the CC0 licence re-checked on each sound's page.
- Original Freesound downloads redirect to login, so the public `-hq.mp3` previews are used.
