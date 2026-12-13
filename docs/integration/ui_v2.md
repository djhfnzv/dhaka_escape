# UI v2: calm, minimal HUD and screens, story cards, cinema.js

Owner of this pass: `game/index.html` (markup and CSS), `game/netui.js` (co-op UI), `game/cinema.js` (new).
`main.js`, `story_director.js` and `citymap.js` were not touched. Every id main.js, touch.js, gamepad.js, netui.js
and citymap.js read is kept, with the same structure (`#prog > b`, `#talk > #talkN + #talkT`, `#loc > #locN + #locS`,
the `.bar` rows, `#inv` children as the item slots, `.panel` inside each `.screen`, the save note as the last `<p>` of
the start panel, the creator's button row as the panel's last `<p>`).

## What changed

**Look.** One accent (gold, `--gold`), white text, translucent dark surfaces instead of the gold/pink/teal triple
borders. Baloo Da 2 for headings, Hind Siliguri for text. New CSS variables in `:root`: `--fg --fg-2 --fg-3`,
`--surf --surf-2 --surf-3` (dark surfaces, light to strong), `--line --line-2`, `--gold-2 --gold-a --gold-b`,
`--blur`, `--ease`, `--edge` (`--edgeL`/`--edgeR` include the phone safe areas). The old names (`--night --pink
--teal --ink --gold`) still exist for other modules.

**HUD.** Same places, quieter: location top left, objective under it (thin gold line, translucent), clock beside a
round minimap with a thin white ring, needs bars bottom left (thin 6 px bars on one surface; health red, food gold,
water blue, stamina white), item slots as pills with a gold key badge, messages bottom right as small pills that slide
in and fade out, prompt and vehicle info as pills at the bottom centre, dialogue box (`#talk`) as a blurred dark card
with the speaker's name in gold.
- **Quiet when idle** (small inline script at the end of index.html, no main.js change): `#obj` gets `.fresh`
  (bright, slides in) when the objective text changes and `.calm` (dimmer, lighter surface) 8 s later; distance
  updates do not count. `#bars` gets `.calm` (slightly dimmed) while every bar is at 60% or more.
- **Letterbox**: while `cinema.letterbox(true)` is on, `body.cine-lb` fades the edge HUD (location, objective,
  clock, minimap, bars, items, vehicle box, crosshair, co-op chip) and lifts the message log above the bar.
- Mobile: touch.js still places the HUD; index.html refines the look with `html body.touch …` rules.

**Screens.** Start, creator, pause, death and the co-op dialogs are one translucent panel each, fading/rising in
(`.screen` fades in 300 ms, `.panel` rises in 320 ms, every time main.js sets `display`). Buttons: gold = the primary
action, `.ghost` = everything else. With a save, Continue is gold and New game turns quiet. The death screen is a
dark red vignette with a centred title; `#dead.ending` (see below) is a dawn gradient with a gold title.

**Motion.** CSS only, 150-320 ms, ease-out, transform/opacity. `prefers-reduced-motion: reduce` turns all
animations and transitions off (cinema.js has its own short fallbacks). `prefers-reduced-transparency` and browsers
without `backdrop-filter` get solid surfaces. Blur is used only on small cards (talk, prompt, story cards, chat box),
never on full-screen panels.

**netui.js.** CSS restyled to match (segmented Single / Host / Join control, quiet buttons, the room code in gold,
player rows without boxes, chat pills, a blurred chat box). API, callbacks, ids and class names are unchanged.
`downed()` now shows a full-screen dark-red vignette with the text centred (`#mpDown` is `display:grid`).
The "host left" dialog's button row uses `class="row"`.

## main.js: switch these to the classes (the lead's change)

All cards below are `position:fixed` by their class; do not add `className = 'hud'` or inline styles. They animate in
by themselves when appended. To close one with its exit animation use `dismiss(el)` from cinema.js (adds `.is-out`,
removes the element after the animation, or at once under reduced motion; safe to call twice):

```js
import { createCinema, dismiss } from './cinema.js';
```

### storyChoice (decision card)

```html
<div class="ui-card ui-choice" role="dialog">
  <h3>Title</h3>
  <p>Body text</p>
  <div class="ui-opts">
    <button type="button"><kbd>১</kbd>First option</button>
    <button type="button"><kbd>২</kbd>Second option</button>
  </div>
</div>
```
Build each button as `x.append(kbd(digits(i + 1)), o.label)` (no `"1. "` prefix in the label). Optional: add
`is-picked` to the chosen button and call `dismiss(el)` instead of `el.remove()`, e.g.
`x.classList.add('is-picked'); dismiss(el);`. A keyboard pick can do the same with `row.children[k - 1]`.

### storyCard (phone message)

```html
<div class="ui-card ui-phone" role="status">
  <h3>Rahim Chacha</h3>               <!-- no '💬 ': the green dot is drawn by CSS -->
  <p>Message body</p>
  <small>Today, 4:44 PM · click to close</small>
</div>
```
It slides down from the top centre (a light notification card). Close with `dismiss(el)` in the click, key and
14 s handlers.

### vchoiceOpen (#vchoice, drive or get on)

```html
<div class="ui-card ui-vchoice" id="vchoice">
  <button type="button"><kbd>F</kbd>Drive the sedan</button>
  <button type="button"><kbd>G</kbd>Get on as a passenger</button>
  <small>Only Asif drives this while he is here.</small>   <!-- only when not drivable -->
</div>
```
Keep the id. Drop the inline `style` on the element, the buttons and the `<kbd>`. A disabled button is styled.
`vchoiceClose()` may use `dismiss(vchoice.el)`. It sits over the prompt it answers.

### storySubtitle

```html
<div class="ui-subtitle">বাংলা লাইন<span class="ui-en">The English line (English mode only)</span></div>
```
Replace the 9 s `el.remove()` with `dismiss(el)` (fades out). With the letterbox on it sits just above the bar.

### storyEnding and the death screens (#dead)

No markup change. For the story's ending add the class, and remove it wherever #dead is hidden or reused for a
normal death:
```js
$('dead').classList.add('ending');      // storyEnding()
$('dead').classList.remove('ending');   // die(), coopAllDown(), and where #dead is hidden
```
`#dead.ending #deadS` already has a scroll limit and a calm line height; the inline `whiteSpace = 'pre-line'` can
stay.

### #prompt (optional)

The prompt reads `"E  Talk to …"`. If main.js writes the key as a `<kbd>` it gets a gold key cap:
```js
const km = /^(\S)\s{2}([\s\S]*)$/.exec(msg);   // "E  Talk to Rahim" -> <kbd>E</kbd>Talk to Rahim
if (km) pr.replaceChildren(Object.assign(document.createElement('kbd'), { textContent: km[1] }), km[2]); else pr.textContent = msg;
```
(Only when `msg` changed, to keep the 10 Hz HUD cheap.) Plain text keeps working as it is.

### #obj waypoint (optional)

The waypoint line uses an inline pink `◆`; that is fine (it matches the map pins).

### givePanel (co-op give items)

```html
<div class="ui-card ui-give">
  <b>Give to Rafi</b>
  <span data-k="food"><kbd>1</kbd>Food ×3</span>
  <span data-k="water" class="off"><kbd>2</kbd>Water ×0</span>   <!-- .off when you have none -->
  <small>Shift + number gives 5 · Y closes</small>
  <span data-k="x">✕</span>
</div>
```
`givePanel.className = 'ui-card ui-give'`, no `style.cssText`; show/hide with `style.display` as now
(`'block'` / `'none'`). The `pointerdown` handler and `data-k` stay.

### Dev console (optional)

`conEl.className = 'ui-console'` replaces its `style.cssText` (keep `display:flex/none` toggling).

### Short notices (optional, new)

```html
<div class="ui-toast">Saved</div>
```
Top centre pill; append, then `setTimeout(() => dismiss(el), 2500)`.

### The full-screen fade overlay

`overlay`, `fadeTo()` and the director's `fx.fade` / `fx.whiteLight` can move to cinema.js:
```js
const cine = createCinema();
const fadeTo = o => cine.fade(o, 900);
fx: { fade(on, s = 1) { cine.fade(on ? 1 : 0, s * 1000); },
      whiteLight(s = 3) { cine.flash({ color: '#fffdf6', ms: s * 1000 }); sfx('crash'); }, … }
```
and on quit to menu / restart call `cine.reset()`.

## cinema.js API

```js
import { createCinema, dismiss } from './cinema.js';
const cine = createCinema(root = document.body);
```
One fixed layer (`.cine`, z-index 20: above the HUD, cards and screens; below the give panel, the console and the
"turn your phone" notice), its own `<style id="cine-css">`, `pointer-events: none` except a skippable title card.

| call | what it does | resolves |
| --- | --- | --- |
| `titleCard({ title, sub = '', hold = 2.6, out = true, skip = false })` | fades to black (if not black), white title in Baloo Da 2 with a short gold rule and the sub line, holds `hold` s, fades the words out, then fades back to the scene (`out: false` stays black). `skip: true` lets a click end the hold. | after the last fade |
| `blink({ open = true, ms = 2200 })` | `open`: waking up from black or closed lids: a slit, closes again, half open, open, while a blur clears; `ms` is the whole move. `open: false`: the lids close (with blur) and stay closed. | when done |
| `sleep({ ms = 2400 })` | lids droop, reopen a little, close, then fade to black; the screen stays black (follow with `blink({ open: true })` or `fade(0)`). | when black |
| `fade(to, ms = 700)` | black layer to `to` (0..1 or true/false). | when done |
| `flash({ color = '#fffdf6', ms = 3000, hold = 0 })` | full-screen colour that fades out (the white light). | when done |
| `letterbox(on)` | thin film bars (9vh) slide in/out; toggles `body.cine-lb` (the edge HUD steps back). Immediate, idempotent, not queued. | |
| `reset()` | cuts everything at once (clear screen, lids open, bars off); queued and playing moments resolve right away. | |
| `busy` | true while a moment plays or waits in the queue. | |
| `letterboxed` | current letterbox state. | |
| `el` | the layer element. | |
| `dismiss(el, ms = 260)` (named export) | exit animation for the `ui-*` cards, then removes the element. | |

Calls never throw and queue: a second `titleCard()` while one plays runs after it. Under
`prefers-reduced-motion` the lids are replaced by short fades and the title appears without movement.

Example (part titles and waking up):
```js
await cine.titleCard({ title: 'পর্ব ১', sub: 'সাদা আলো', hold: 2.6 });
await cine.sleep();                 // night falls on the friends
await cine.titleCard({ title: 'পর্ব ২', sub: '…', out: false });
await cine.blink({ open: true });   // and they wake
```
