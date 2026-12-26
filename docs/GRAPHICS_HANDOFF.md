# Graphics handoff: rendering and realism

Status: **not committed** (working tree only, on top of `421e4e0`).
Files touched: `game/main.js`, `game/roads.js`.

The goal was to fix four reported problems: blurry or pixelated image, flat lighting, flicker, and low detail. Grass, roads and buildings were the main targets.

Line numbers below are from the current working tree and will drift. Each item also gives a search string you can grep for.

---

## 1. What changed

### 1.1 Sharper image (blurry / pixelated)

| What | Where | Before | After |
|---|---|---|---|
| Hardware edge smoothing (MSAA) | `main.js:154`, search `antialias: START_GFX` | High only (`=== 2`) | Medium and High (`>= 1`) |
| Lowest resolution the auto-tuner may pick | `main.js:2250`, search `const RES_MIN` | `0.8` | `0.9` |
| When the auto-tuner drops a quality level | `main.js:4358`, search `fps < 36 && ++slowWins` | fps < 45, 4 slow seconds | fps < 36, 6 slow seconds |

Notes:
- `antialias` is fixed when the renderer is created. Switching to Medium mid-game with G does not turn it on until a reload.
- The auto-tuner's order is: turn off FXAA, then lower `resScale` down to `RES_MIN`, then drop one quality level once per session (`tuned`).

### 1.2 Lighting (flat / dull)

| What | Where | Before | After |
|---|---|---|---|
| Exposure | `main.js:158`, search `toneMappingExposure` | `1.12` | `1.0` |
| Hemisphere (fill) light by day | `main.js:2346`, search `hemi.intensity =` | `lerp(0.35, 1.3, day)` | `lerp(0.35, 1.0, day)` |
| Sun strength | `main.js:2347`, search `sun.intensity =` | `3.1 * day` | `3.5 * day` |
| Where the haze starts, as a share of the far distance | `main.js:2343`, search `const ff = (VR` | on foot 0.4, driving 0.58, on a deck 0.68 | on foot 0.55, driving 0.62, on a deck 0.7 |

Less fill and more sun gives stronger shadows and form. The lower exposure stops the pale pavements and dust from burning out.

### 1.3 Flicker

**Shadow snapping** (`main.js:2349`, search `shadow box follows the player`):
- Before, the sun and its shadow camera moved with the player every frame. Each texel of the 2048 shadow map slid across the ground, so shadow edges crawled and shimmered as you walked.
- Now the shadow centre is snapped to whole shadow-map texels in light space (`sunR`/`sunU` axes, declared at `main.js:203`). The shadows stay still when you move.

How it works:
- `tx` is the world size of one texel: (right − left) / mapSize.
- The player position is split into the sun's right, up and direction axes. Right and up are rounded to `tx`, and the point is rebuilt from them.
- The axes match three.js's own `lookAt` frame for the shadow camera (right = up × dir), so the snapping lines up with real texels.

What still moves: the sun angle follows game time, so shadows creep very slowly over the day. That is expected.

### 1.4 Ground, grass and roads (low detail / blocky)

**New helper `macroTint(mat, A, B, C, metres, key)`** (`main.js:282`):
- A shader patch for any Lambert or Standard material that has a `map`.
- It reads world x/z and builds two octaves of value noise. With that it blends three tints over the texture colour: A where the noise is low, B where it is high, and C as rarer extra patches. `metres` sets the patch size.
- Cost: a few ALU operations per pixel, with no new textures.
- ⚠ It **replaces** `onBeforeCompile`, so don't use it on a material that already has a shader patch.
- ⚠ Give each use its own `key`, because it becomes the program cache key.

Where it is used:

| Surface | Where | Tints (A / B / C) | Patch size |
|---|---|---|---|
| Bare ground (dirt PBR plane) | `main.js:303`, search `'ground'))` | `0xe2d8c6` dusty, `0x9a938a` grey packed, `0x8e9466` weedy olive. The base colour also changed from `0xd8cbb0` to `0xb4a991` (darker) | 34 m |
| Grass (OSM green layer, grass PBR) | `main.js:313`, search `18, 'grass'` | `0x9fc26a` lush, `0x5f8a3a` dark, `0xc9b878` dry yellow | 18 m |

**Roads** (`roads.js`, the `FRAG` shader at around line 265, search `large patches over world`):
- New world-space value noise multiplies brightness between 0.82 and 1.14 on patches about 22 m across. This gives darker resurfaced stretches and lighter dusty ones.
- It applies only to atlas cells 0–3 (major, minor, worn, paving) and 11 (patch). It skips signs, posters, banners, paint and railings.
- A new varying `vRW` (world position) is set in the vertex patch.
- The cache key changed from `dhakaRoadsAtlas2` to `dhakaRoadsAtlas3` (search `customProgramCacheKey`). **Bump it again whenever you change `FRAG`**, otherwise old programs can be reused.
- Pavement slabs (`roads.js:203`, `cell(C.paving`) are darker: grey goes from 206/200/190 to 184/178/168, and the red slabs from 184/140/124 to 166/124/110.

### 1.5 Building walls (`windowTextures`, `main.js:339`)

This redraws the shared 256 px wall atlas: 4 × 4 bays, two styles (grilled windows and balconies).
- **Glass:** each pane is a sky-blue-to-slate gradient with a diagonal sheen, instead of a flat dark grey box.
- **Detail:** white frames and mullions; curtains in 45% of panes; sunshades over the grilled windows; balcony slab shadows; potted plants; rain streaks down the plaster.
- **Roughness map:** drawn alongside the colour, with glass at 0x26 (glossy) and plaster at 0xf0 (matte). Before, it was a threshold of the colour image. Only `wallStd` uses it (High); `wallLam` (Medium/Low) ignores it.
- **Night glow:** the emissive map (`h`) is the same as before, with 38% lit windows, warm or cool.
- Anisotropy goes from 4 to 8.

---

## 2. A trap: long one-line statements in main.js

Many statements in `main.js` are long single lines with several statements on them. A `// comment` added in the middle comments out **everything after it on that line**.

This happened three times in this change and was caught by testing:
- the ground plane's `scene.add` went missing;
- the `side`, `road` and `foot` layer materials went missing;
- `hemi.color` went missing.

`node --check` does not catch it, because the result is still valid JavaScript. **Use `/* … */` for comments placed inside a line**, or put the comment on its own line.

---

## 3. How to test

```bash
node server/server.mjs 8805            # then open http://127.0.0.1:8805/index.html
```

In Chrome:
- Keep the window in the foreground. A background window is throttled to about 3 fps and renders a black canvas.
- Test hooks are on `window.__game`. Paste these in the console after the game starts:

```js
const G = __game;
G.setTime(10.5); G.weather.target = 0; G.weather.rain = 0;   // clear late morning
G.placePlayer(-1022.95, 0.3, 456.8);                          // Dhanmondi street: shops, road, pavements
G.player.yaw = Math.atan2(-102.7, 81.3); G.player.pitch = -0.06;
// other views: Dhanmondi lake (-1060, 395); Lalbagh Fort lawns (-498, 1745); night: G.setTime(21)
G.renderer.info.render;                                      // draw calls and triangles
```

Things to look at:
- shadows on the road stay still while walking;
- grass and dirt show large patches;
- windows read as glass;
- no white-out on pavements at noon;
- the G key cycles Low, Medium and High.

Last measured: Medium, 1536 × 770 at DPR 1.25. A busy street held about 54 fps once loaded, with 174 draw calls and 293k triangles. It dips while new tiles stream in.

Tests (all pass):
```bash
cd game
node --test dev/test/{character_gear,nav,launch,net,voices_radio,story_text}.test.mjs
```
`metro_track` and `stalled_train` each still have 2 known failures from the half-size map. Those failures are unrelated to this change.

---

## 4. Known issues not fixed

- **Stepped pavement corners at junctions.** They come from how `roads.js` builds the pavement polygons, not from rendering. Fixing it means a smoother offset or fillet at road joins.
- **Lit windows at night are flat glowing rectangles.** There are no frames or interior detail in the emissive map.
- **Hedges and some fort surfaces are flat colours** (the `landmarks.js` `CL.hedge` boxes have no texture).
- **Trees are low-poly blocks** with flat green canopies.
- **Roofs** are plain vertex-coloured Lambert (`roofMat`, `main.js:425`) with no texture or clutter.

---

## 5. Next steps toward realism (roughly by value for the effort)

1. **Grime at building bases and under slabs.** Use a `macroTint`-style patch on `wallStd`/`wallLam` that darkens the bottom metre of each wall (world y) and adds big streaks. Cheap, and a big realism gain.
2. **Real surface relief on walls.** `assets/textures/plaster_painted`, `brick_red` and `concrete_stained` (CC0 PBR) are already in the repo. Blend one of their normal maps on `wallStd` (High only) at a 2–3 m repeat.
3. **Rooftops.** Dhaka roofs have water tanks, railings, rooftop rooms, laundry and dish antennas. Add instanced props per building from the worldstream records; heights are already known. Give `roofMat` a concrete texture.
4. **Overhead wires and poles** along roads (`streetprops`). A tangle of cables along every street.
5. **Trees.** Replace the block canopies with instanced cross-billboards using a CC0 leaf texture with alpha. Keep the trunks.
6. **Grass blades near the player.** Instanced blades within about 25 m on green polygons, swaying in the vertex shader. High only.
7. **Ambient occlusion on High.** Add an SAO or GTAO pass to the composer (`main.js`, near the `bloom`/`fxaa` passes). It gives contact shadows where walls meet the ground. Watch the fps.
8. **Longer shadows.** Cascaded shadow maps (three's `CSM` addon) instead of the single 90 m box.
9. **Air and colour.** Warmer, browner Dhaka smog in `hazeDay`, plus a light colour-grading LUT pass.
10. **Wet roads.** `roadWet` already darkens `ROAD_MATS`. Add puddles in the road `FRAG` (noise mask, glossier and darker) when `roadWet > 0`.
11. **Night windows.** A second emissive atlas with curtains, a silhouette and a TV-blue flicker.
12. **Stepped pavement corners** (section 4).

Keep within the project rules: assets must be CC0, PD, CC BY or CC BY-SA (or procedural), credited in `game/assets/LICENSES.md`. The machine has limited memory, so prefer shader tricks and shared atlases over many new textures.

---

## 6. Changelog

| Date | Who | What |
|---|---|---|
| 2026-12-25 | Claude | The changes in section 1; not committed |
| | | |
