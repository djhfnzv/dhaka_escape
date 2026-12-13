# The Mufti's look, and the outfit options behind it (`game/characters.js`)

Mufti Abdul Hakim of Baitul Mukarram should read at a glance as an elder: a long white beard, a white tupi on the crown, and an off-white jubba down to the ankles with long sleeves. Until now `makeMufti` gave him white pants and a short-sleeved panjabi. His beard also came out dark, because the beard shared the `Hair` material and `look.beard` only switched it on.

This is now a set of general look options in the character system. `MUFTI_LOOK` is a ready preset built from them.

Dev page: `game/dev/people.html`. It shows MUFTI_LOOK in four clips (Idle, Walk, Sit, Run), then the old Mufti look, Rahim and Ayesha (ELDER_LOOKS), and a plain player. There are buttons for front, side, back, close-up, "Mufti side" and "Face side", and a clip picker. Tests: `game/dev/test/character_gear.test.mjs`, which runs the builders on the real `human_m.glb` and `human_f.glb`.

## What main.js must change (the only wiring needed)

```js
// import
import { loadCharacterAssets, makeCharacter, makeNishi, makeDog, dogReady, MUFTI_LOOK } from './characters.js';

// makeMufti: replace the inline look with the preset
function makeMufti(x, y, z) {
  const made = makePerson(MUFTI_LOOK, pick('Mufti Abdul Hakim', 'মুফতি আব্দুল হাকিম'), pick('Baitul Mukarram', 'বায়তুল মোকাররম'));
  ...rest unchanged...
}
```

That is all. `makePerson` passes the look through `lookOf` (which keeps every key) to `makeCharacter`, and to `buildPerson` for the simple stand-in. Both now understand the new keys. `updateMufti`, seating (`play('Sit')`), the launch and the train need no change. Do not pass `lowerType` with the jubba: it is ignored anyway.

Optional, for the other elders (suggestions; they keep their current skin tones):

```js
import { ELDER_LOOKS } from './characters.js';
// NPCS.rahim.look  = ELDER_LOOKS.rahim   // lungi, off-white half-sleeve vest-shirt, short grey beard, grey hair, white tupi, brown koti
// NPCS.ayesha.look = ELDER_LOOKS.ayesha  // saree (maroon blouse, mustard saree) with long sleeves, the saree's end over her head
```

Even without that, Rahim's current look (`beard: 0xdedede`) now gets a light grey beard instead of a dark one, because the beard has its own colour.

## The look options (all optional; old looks behave as before)

| Key | Values | What it does |
| --- | --- | --- |
| `beard` | `'none'` \| `'short'` \| `'long'` (a number is the old form: a short beard of that colour; `true` is short) | Short: the `Beard` mesh from the .glb. Long: built from it (below). Men only. |
| `beardColor` | hex (default: `hair`) | The beard gets its own material, so it is no longer tied to the hair. A light beard also lightens the brows (`HairFine`). |
| `top` | `'shirt'` (default) \| `'jubba'` | A jubba is an ankle-length robe in the `shirt` colour, with long sleeves. Men: the shirt over the full-length lungi tube, both in the robe colour, so it walks, sits and hitches to the knee to run exactly like a lungi (its weights are already tuned for that). Women: the kameez over the salwar. `lowerType` and `lower` are ignored under it. |
| `sleeves` | `'short'` (default) \| `'long'` | Long sleeves to the wrist under the top's own sleeve. Always long with a jubba. It does nothing on a top whose sleeves already reach most of the forearm. |
| `vest` | hex \| `null` | A sleeveless waistcoat (koti) over the top, with armholes and a V-neck, in that colour. |
| `hat` | `'tupi'` with `cap: hex` (unchanged) | The round knitted prayer cap from the .glb, already fitted over the crown, with hair trimmed under it. |
| `hair` | hex | Light colours (grey, white) now show on the textured hair too. The tint cap went from 2.5x to 12x for hair. |

`resolveLook(look)` (exported) fills in the defaults. It is what `makeCharacter` uses.

```js
export const MUFTI_LOOK = Object.freeze({
  female: false, skin: 0xb57a52, shirt: 0xebe5d5, top: 'jubba', hat: 'tupi', cap: 0xfbfbf7,
  beard: 'long', beardColor: 0xf6f6f4, hair: 0xc4c2bc, vest: null,
});
```

The jubba is a warm off-white and the beard a cooler, brighter white, so the beard stays visible against the robe. For a koti over the jubba, use `{ ...MUFTI_LOOK, vest: 0x6b6458 }`.

## How it is built (performance)

- Long sleeves, the long beard and the vest are generated once per body model (`human_m`, `human_f`) by pure builders: `buildSleeve`, `buildLongBeard`, `buildVest` and `slimLegs` (exported, tested in node). The result is cached as a `BufferGeometry` and shared by every person. Each person only adds a `SkinnedMesh` bound to its own cloned skeleton (`bind(body.skeleton, body.bindMatrix)`), in its own already-cloned `Top` or `Beard` material, or a `Vest` material when there is a vest. Nothing new is loaded and the .glb files are unchanged.
- Cost for the Mufti: 3 extra skinned draw calls (two sleeves and the beard), about 110 vertices. A vest adds 1 more draw call, about 200 vertices.
- **Sleeves**: an 8-sided tube with 7 rings. Its girth comes from the body's arm vertices plus 1.4 cm, wider at the elbow. The top end starts 4 cm inside the shirt's sleeve. It follows the upper arm above the elbow and the forearm below, with a smooth blend across the elbow.
- **Long beard**: the short beard below the mouth is stretched down 11 cm and narrowed towards the tip. Where it would sink into the chest (body and shirt), it is pushed out in front of it and thinned towards the tip. The tip follows the chest up to 60%, so it rests on the chest when the head moves.
- **Robe and legs**: under a jubba the body's legs are drawn in towards their bones (`slimLegs`, radius x 0.55, between the ankle and the hips; feet and hips untouched). A striding or sitting leg therefore stays inside the robe's tube, where an ordinary lungi wearer shows the calf at full stride. When the robe is hitched up for Run, Jog, Sprint or RunBack, the full-size legs come back.
- **Fallback** (`models.js` `buildPerson`, used only if the character .glb files fail to load): the jubba is the lungi cylinder plus the torso in the robe colour, with forearms in the robe colour; the long beard adds a cone.

## Checked

- `node --test game/dev/test/*.test.mjs`: all pass, including `character_gear.test.mjs` (6 tests). Those cover `resolveLook` (defaults and the old forms), MUFTI_LOOK, sleeves enclosing the forearm to the wrist (men's shirt, women's shirt and kameez), the beard clear of the chest, the vest outside the top with open armholes and V-neck, and `slimLegs` leaving the feet and hips alone.
- In the browser (own server on 8785): the dev page from the front, side and close-up in Idle, Walk, Sit and Run, and in game at Low quality (`setQuality(0)`). Three Mufti models were added next to the player there: standing, walking and sitting.

Known limits:

- The tupi is the existing .glb cap, fitted over the fairly full MPFB hair, so it sits a little high, like a soft cap.
- The long beard is low-poly, with a slightly jagged lower edge that comes from the short beard's outline.
- The robe hitches to the knee while running, which is also how people run in a lungi.
