# The stalled metro train (WP3) and `metro.haltTrain` (WP5): integration notes

Everything lives in `game/metro.js`. Nothing in `main.js` was changed. Until `main.js` calls `metro.stalled.reset()` (or `setActive(true)`), the line behaves exactly as before. The test compares it with the committed `metro.js` and finds the same triangles, the same train positions over a whole timetable cycle, and the same `heightAt`, `collide`, `escapeTrack` and `prompt` results on 6000 points.

## What it is

- **The train.** A 6-car set stands halted mid-span between Bangladesh Secretariat (s ≈ 19233) and Motijheel (s ≈ 20480, the terminus), centred about 620 m before Motijheel's platform. It is on the track towards Motijheel (o = +2). Its body has real door openings. The door leaves are separate instances that slide open, the gangways between cars can be walked through, and the front cab has a floor, a console and a driver's seat.
- **Walkway side.** The doors facing the middle of the viaduct are on the "walkway side". They are jammed until `forceDoors()` is called. Then they slide open and a two-step detrainment step drops from each door to the track deck. The doors on the other side open by themselves when the train arrives at Motijheel, onto the platform.
- **While the train is shown:**
  - Service trains turn back at Secretariat. They hold there with the doors open, reverse, and cross back to their own track over a crossover that appears for this. No service train enters the span, so its track deck is a walkway. This is where Mueen "holds the track walkway".
  - Two maintenance gates open with stairs down to the deck: one at Secretariat's far platform end and one at Motijheel's near platform end, both on the side away from the stalled train (o < 0). With the gates closed (the default), the glass panel and the end-wall collision are exactly as before.
  - `escapeTrack` (the "stranded on the track, back to a platform" rescue) leaves the span and the inside of the train alone.
- **Lights.** The train is dark until someone enters the cab (`power`). After that its windows, headlights and tail lights work like any train's.
- **Driving.** The cap is 40 km/h, with throttle 0.6 m/s² and brake 0.9 m/s². Train protection brakes at 0.6 m/s² so the train always stops exactly at Motijheel's platform; holding W all the way in covers the 624 m in about 75 s. Arriving sets `arrived` and opens the platform-side doors. With nobody in the cab, the train coasts to a stop.
- **When it appears.** The train shows up only when no service train is in the span or about to cross. This takes up to about 5 minutes of metro time in the worst case (311 s) and is usually immediate. Turn it on well before the players get there, for example at the start of beat 5.

## API (`metro.stalled`)

| Call | Returns / does |
| --- | --- |
| `available` | false if the line has no Secretariat → Motijheel span (then every call is a harmless no-op) |
| `reset()` | show it (once the span is clear): halted mid-span, doors jammed, dark, nobody in the cab |
| `setActive(on)` | `false` hides it; the service goes back to Motijheel once no train is mid-turn-back |
| `active`, `shown`, `arrived`, `inCab`, `doors` | read-only; `doors` is `'jammed'` or `'open'` |
| `prompt(x, z, y)` | `{ id, text, hint }` or null, EN/BN via `pick` like the other metro prompts. Ids: `metro:stalled:force` (on the deck beside a jammed walkway-side door; `hint` says a mechanic can force them), `metro:stalled:cab` (inside, at the front cab door), `metro:stalled:drive` (in the cab: speed and metres to go), `metro:stalled:exit` (in the cab at Motijheel) |
| `interact(id)` | the default action for a prompt id (`forceDoors`, `enterCab` or `exitCab`) and its result; `main.js` / the director decide who may do it and what it costs |
| `forceDoors()` | `{ doors: 'open', msg }`, or null if already open |
| `enterCab()` | `{ cab: true, x, y, z, yaw, msg }`; powers the train on |
| `exitCab()` | `{ cab: false, x, y, z, yaw, msg }`: a spot inside the front car to `placePlayer` at |
| `setInput(throttle, brake)` | each 0..1; read while someone is in the cab |
| `cabPose()` | `{ x, y (eye), z, floorY, yaw, pitch, heading, dYaw, kmh, toStop }` for the driver's camera; `yaw` uses `player.yaw`'s convention |
| `muftiPose()` | `{ x, y (floor), z, yaw, heading, modelYaw }`: he stands in the second car facing the walkway-side doors. `modelYaw` is `rotation.y` for a +z-facing model (ai.js convention). It follows the train while it moves |
| `carry(x, y, z)` | `{ dx, dy, dz, dYaw }`: how far the train moved a body standing in it during the last `metro.update`, or null. Call it once per frame per body, after `metro.update` |
| `pos()`, `door(x, z)`, `cab()` | story points `{ x, y, z }`: the train's centre (rail level); the deck spot in front of the walkway-side door nearest (x, z); the cab door inside the front car (floor level) |
| `state()` | `{ active, shown, doors, moving, arrived, x, y, z, s, speed, kmh, toStop, inCab, power, blocking }` |
| `snapshot()`, `applySnapshot(s)` | small object `{ a, s, v, d, ar, pw }` for co-op: the client that changed something sends it, the others apply it and follow a moving train smoothly |
| `info()` | `{ sMid, sStop, from, to, gates: [{ x, z, y (deck), platformY, station }] }`; `gates` are points at the foot of each gate stair, for pins or spawns |
| `update(dt)` | only for pages that never call `metro.update` (`metro.update` already steps the train; right after it this is a no-op) |

Walk surfaces and collision need no new code in `main.js`. The car floor, the detrainment steps, the gate stairs and the deck all come through `metro.heightAt`, and the car walls, the body, the open doorways and the gates through `metro.collide`. `main.js` already feeds both to the walker (`pc` extra), `groundAt` and `collideAll`.

`metro.haltTrain(seconds = 30, x?, z?)` takes the service train nearest (x, z) (by default the last `metro.update` position) that is cruising between stations. That train brakes at 0.9 m/s² to a stop well clear of both stations, stands for `seconds`, then goes on. The delay is made good later by shorter dwells. It returns the train state, or null if no train qualifies right now (call it again later). While a train is halted, `tr.halted` is true and a rider's `riderPose().halted` is true. The rider's prompt then reads "The train has stopped between stations…" / "ট্রেনটা দুই স্টেশনের মাঝখানে থেমে গেছে…", and they cannot get off.

## What `main.js` should add

Line numbers are from the working tree at the time of writing; the code anchors are what matter.

### 1. The `storyTrain` adapter the director already expects

`story_director.js` calls `tr.pos()`, `tr.door()`, `tr.cab()`, `tr.arrived()`, `tr.forceDoors()` and `tr.enterCab()`. Replace `let storyTrain = null, muftiNpc = null;` (around line 2476) with:

```js
const STT = metro.stalled;
let storyTrain = STT.available ? {
  pos: () => STT.pos(), door: () => STT.door(player.x, player.z), cab: () => STT.cab(),
  arrived: () => STT.arrived,
  forceDoors() { const r = STT.forceDoors(); if (r) say(r.msg); return r; },
  enterCab() { const r = STT.enterCab(); if (r) { say(r.msg); player.yaw = r.yaw; player.pitch = 0; } return r; },
} : null, muftiNpc = null;
```

(`player` and `say` exist by then.)

### 2. Turn it on for beat 5 and off afterwards: in the frame, just before `metro.update`

Add `MUFTI_STEPS` to the import: `import { createDirector, BEAT, MUFTI_STEPS } from './story_director.js';`. Then, just before `{ const esc = metro.update(dt, PS); … }` (around line 2049):

```js
{ // the stalled train exists while the Mufti is being found (beat 5), until the train has reached Motijheel
  const S5 = game.story, i = S5 ? MUFTI_STEPS.indexOf(S5.mufti || 'to_mosque') : -1;
  const want = !!S5 && S5.beat === BEAT.MUFTI && i <= MUFTI_STEPS.indexOf('drive_train');
  if (want && !metro.stalled.active) { metro.stalled.reset(); if (i > MUFTI_STEPS.indexOf('doors')) metro.stalled.forceDoors(); } // a load mid-rescue
  else if (!want && metro.stalled.active && !metro.stalled.inCab) metro.stalled.setActive(false);
  if (metro.stalled.inCab) metro.stalled.setInput((keys.KeyW ? 1 : 0) + Math.max(0, -(GP.mz + TC.mz)), (keys.KeyS ? 1 : 0) + Math.max(0, GP.mz + TC.mz));
}
```

(`game.story.mufti` is where `nextStep()` keeps the step; adjust if the director stores it elsewhere.) If you would rather keep the train standing at Motijheel until the drop-off, use `S5.beat === BEAT.MUFTI` alone as `want`.

### 3. The driver's camera: in the movement chain, before `else if (metro.riding()) {` (around line 2074)

```js
else if (metro.stalled.inCab) { // driving the stalled train from its front cab
  const cp = metro.stalled.cabPose();
  player.x = cp.x; player.y = cp.floorY; player.z = cp.z; player.vy = 0; player.yaw += cp.dYaw; rodeTrain = true;
  camera.position.set(cp.x, cp.y, cp.z); camera.rotation.set(player.pitch, player.yaw, 0);
  updatePlayerModel(dt, false, false);
}
```

### 4. Passengers ride along: in the walking branch, just before `const s = pc.move(dx, dz, jump, dt);`

```js
{ const cr = metro.stalled.carry(player.x, player.y, player.z); if (cr) { dx += cr.dx; dz += cr.dz; player.yaw += cr.dYaw; } } // standing in the moving stalled train
```

(`dx` and `dz` are `let` there. The floor height follows through `heightAt`.)

### 5. E in the cab, and the HUD prompt

In `interact()`, as the first line (before `if (director.interact()) return;`):

```js
if (metro.stalled.inCab) { const r = metro.stalled.exitCab(); if (r) { say(r.msg); placePlayer(r.x, r.y, r.z); player.yaw = r.yaw; } return; }
```

In the HUD prompt block (the line with `mp = metro.prompt(player.x, player.z, player.y);`, around line 2272), give the stalled train's prompt priority:

```js
const stp = metro.stalled.prompt(player.x, player.z, player.y);
if (stp) msg = stp.text;
else if (mp) msg = mp.text;   // (the existing chain continues unchanged)
```

The force and cab actions themselves are already the director's: its `doors` and `drive_train` steps check the role and the cost and call the adapter. Outside the story, nothing activates the train.

### 6. The Mufti on the train: at the top of `updateMufti(dt)`

```js
if (muftiNpc && metro.stalled.shown && !metro.stalled.arrived) { // standing in the stalled train, riding along
  const n = muftiNpc, mp = metro.stalled.muftiPose();
  if (n.aid != null) { ai.removeAgent(n.aid); n.aid = null; } n.onTrain = true;
  n.x = mp.x; n.y = mp.y; n.z = mp.z; n.g.position.set(mp.x, mp.y, mp.z); n.g.rotation.y = mp.modelYaw;
  if (n.ch) { n.ch.play('Idle', 0.4); n.ch.update(dt); } return;
}
if (muftiNpc?.onTrain && metro.stalled.arrived) { // Motijheel: down to the street, so he can walk to the mosque (to_mosque2)
  muftiNpc.onTrain = false; const m = metro.stations.find(s => /motijheel/i.test(s.nameEn)); if (m) host.moveNpc('mufti', m.x + 18, m.z);
}
```

`host.moveNpc` gives him an AI agent again; use whatever name the story host object has in `main.js`. The navmesh does not reach the viaduct, so he has to be put down at street level before `muftiWalkTo`.

### 7. The other places that check `metro.riding()`

Treat the cab like riding:

- keydown, around line 1711: `if (e.code === 'KeyF' && (metro.riding() || metro.stalled.inCab)) return;`
- `swing:` (around line 1662), `batMesh.visible` (around 2177), `locomote(…, metro.riding())` (around 2381) and `playerChar.bat.visible` (around 2385): use `(metro.riding() || metro.stalled.inCab)`.
- Death or down (the lines with `metro.cancelRide()`, around 2241, 2482 and 3175): add `if (metro.stalled.inCab) metro.stalled.exitCab();`.

### 8. Co-op

Each client carries its own player through `carry()`, so remote avatars inside the train look right from their own poses. The train itself must be shared. The driver's client (while `metro.stalled.inCab`), and any client right after `forceDoors()`, should send `metro.stalled.snapshot()` (about 4 Hz while moving, once on change otherwise). Every other client calls `metro.stalled.applySnapshot(snap)`. The pose message is whitelisted in `net.js` and `netroom.js`, so it needs a field on the story channel WP3 adds (for example `story { beat, train: snapshot }`) or a `task` payload. This is for the `net.js` / `netroom.js` owner.

`metro.haltTrain` acts on the local timetable. Each client's metro clock is its own, so call it locally on every client: it is an atmosphere event, not shared state.

### 9. WP5 night event (example)

```js
// in the night block (after the Nishi spawn timer), days 2 to 4
if ((trainHaltT -= dt) <= 0) { trainHaltT = rand(300, 700); const tr = metro.haltTrain(rand(25, 50), player.x, player.z);
  if (tr && metro.riding() && metro.riderPose().halted) say(pick('The train shudders to a stop between stations. The lights hum. Something taps on the roof.', 'ট্রেনটা দুই স্টেশনের মাঝে ঝাঁকুনি দিয়ে থেমে গেল। বাতি গুনগুন করছে। ছাদে কিছু একটা টোকা দিচ্ছে।')); }
```

(`let trainHaltT = 300;` next to the other frame timers.)

## Known limits

- Nishi (ai.js) do not collide with the stalled train and cannot reach the viaduct deck, because the navmesh is at street level. Waves spawned with `spawnWave(tr.pos(), n)` gather below. "Holding the walkway" against Nishi on the deck needs deck agents. The deck points are `metro.stalled.door()` and `info().gates`, and `metro.heightAt` gives the deck height there.
- The car floor height follows the rail under each point, not the car's pitch. On this span the rail is flat (12.5 m), so this makes no difference.
- After arrival, the inner (walkway-side) doors are not passable while the train stands in Motijheel's platform zone, so nobody steps out onto the track between the platforms. The platform side is the way out.

## How it was tested

- `node --check game/metro.js`
- `node game/dev/test/stalled_train.test.mjs`: 85 checks, a few seconds. Add `--roads` to build `roads.js` first, as `main.js` does; this gives real rail levels and columns, and everything still passes. `--no-head` skips the comparison with `HEAD`. The test builds the line from `game/world/base.json` with a three.js stub (`game/dev/test/three_stub.mjs`) and checks:
  - `driveStep`: the 40 km/h cap, gentle braking, and an exact stop at the platform. `clampToBoxes` is checked too.
  - With the train inactive: identical to the committed `metro.js` (stats, train positions and instance matrices over a whole cycle, and lookups on 6000 points).
  - After `reset()`: no service train passes Secretariat for a whole cycle, none jumps, and they hold and use the crossover.
  - A walker like `main.js`'s (heightAt snap 0.4 m up and 0.3 m down, gravity, collide):
    - Goes down Secretariat's gate stairs and back up, then walks to the train.
    - Is held off by the closed body and gets the force prompt (BN by default, EN after `setLang('en')`).
    - After `forceDoors`, climbs the step, goes through the door and the gangway to the cab door, and gets the cab prompt.
  - The Mufti's pose is on the floor, clear of the walls and facing the doors.
  - `enterCab` and full throttle: a carried passenger stays put in car 3 all the way to an exact stop at Motijheel. The top speed is 40 km/h and the braking is at most 0.6 m/s².
  - `exitCab`, then out through the platform-side door onto Motijheel's platform and back in.
  - The car side holds between doors.
  - `reset`, `snapshot`, `applySnapshot` (a moving remote train), and `setActive(false)`, after which the normal service resumes.
  - `haltTrain`: a smooth stop clear of stations, a 20 s hold, the train goes on, and the lag is made good.
- `game/dev/stalled_train.html` is a viewer for a browser check; it was not opened here, and only its module script was syntax-checked. It has reset, hide, force doors, cab and halt buttons. Its walker uses WASD and E, and is carried by the train. In the cab, W and S drive.
