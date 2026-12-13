# The launch sails: MV Bhorer Alo on the Buriganga (`game/landmarks.js`, `game/physics.js`)

Story beats 11 to 13 (`docs/STORY_HANDOFF.md`, WP8, section 5 item 6, section 7). The launch leaves Sadarghat with everyone aboard. Players keep walking on her decks while she moves. The searchlight, the engine and the wheel can be switched and worked. With the engine cut she drifts to a bank, and Asif can steer her away from it.

## What changed

- **landmarks.js** splits the launch into the **pontoon** and the **ship**. The pontoon, the gangway and the shore steps stay at the ghat on fixed colliders, as before (ids `launch0..`), and `L.launchGate` is unchanged. The ship (hull, decks, rails, stairs, cabins, wheelhouse) is one group that moves, and its 86 colliders move with it.
- The **wheelhouse** is now a room. Its floor is level with the roof deck, the door is aft, the windows are open, and it has a console and a wheel. The forward roof rail has a gap for the door.
- New on the ship:
  - the **searchlight** on the wheelhouse roof (lens, beam cone, a pool of light on the water, one `SpotLight`), with a yellow switch box beside the wheelhouse door;
  - the **engine-room hatch** and the fuel cock on the main deck, aft;
  - a **gate** that closes the gangway gap in the side rail once she sails;
  - a **wake** behind the stern that grows with speed.
- **The river path:** the pivot of the launch (local u 0, v 17, the middle of the beam) follows a fixed path. She goes 50 m straight along the bank, which takes the stern clear of the pontoon. A quintic Hermite curve then takes her to mid-river, and she runs down the centreline **downstream to the south-east** (the real Barishal route). The path is **2640 m** long. At 4.5 m/s that is about 10 minutes, or about 14 minutes with the engine-cut scene. The minimum turning radius is about 160 m. The path is generated offline from `base.json` water by `game/dev/launch_path.mjs` and is embedded as `RIVER` in landmarks.js, with the bank room on both sides of every vertex.
- **Why the voyage is not longer, or upstream:** the only longer stretch of water is downstream, and it ends at the **Postogola bridge**. That road deck is at 7 m, which is lower than the roof deck (7.8 m) and the wheelhouse roof (10.7 m). The path's pivot stops 130 m short of it on the centreline, which leaves the bow tip about 100 m from the deck. Upstream, the Babubazar bridge is 800 m away. The lead asked for "south-west/west", but going that way would cut the voyage to under 1 km.
- **physics.js** has a new API for moving platforms: `addKinematicBoxes`, `setKinematicPose`, `setKinematicEnabled` and `removeKinematic`. The walker also has `ch.shift(dx, dy, dz)`. The colliders have no body. They are fixed colliders that are moved directly, so queries see the new place at once, whether or not a physics step ran. Colliders attached to a Rapier kinematic body block the character controller's sideways moves in Rapier 0.21; a test confirmed it. To the walker, the wheels and raycasts they behave like static geometry (`kind 'static'`, ids `launch/k`).

## API (`marks.launch`)

| Member | What it does |
| --- | --- |
| `depart({ light = true })` | Casts off. The gate closes, the engine starts and the searchlight comes on. Calling it again does nothing. |
| `update(dt)` | Advances the voyage and moves the ship: meshes, colliders, posts, searchlight and wake. Call it **every frame, before `phys.step`**. While she is moored it does nothing. |
| `carry(x, y, z)` | Returns `{ dx, dy, dz, dyaw }`: how this frame's `update` moved the deck point under (x, z). Add it to anyone standing on her. `dyaw` goes on their heading (three.js `rotation.y` convention, the same as `player.yaw`). The object is reused. |
| `setEngine(on, { side, drift })` | With the engine off she slows to the current (0.35 m/s, still downstream) and drifts sideways to the nearer bank at `drift` m/s (default 1.4). She takes about 25 s from the departure curve, or 60 to 100 s from mid-river. `side` -1 or +1 forces the bank. With the engine back on she returns to cruise and to the middle. |
| `steer(-1..1)` | **+1 means port, the same as A** (local -v, the city bank at the mooring). The wheel is stronger than the drift (2.2 m/s against 1.4). Under power, any steer overrides the autopilot, which takes her back to the middle once steer is 0. **The value is held until you change it**, so set it to 0 when nobody is at the wheel. |
| `setCruise(mps)` | Cruise speed, default 4.5 m/s. |
| `setSearchlight(on)`, `searchlight` | Lens, beam and pool on or off. The `SpotLight` is added to the scene when the module loads and only its intensity changes, so the light count stays fixed. |
| `state()` | Returns `{ departed, moving, engine, speed, s, length, progress, off, drift, driftSide, bankDist, atBank, arrived, steer, x, z, a }`. `x, z` is the pivot (the middle of the hull) and `a` is the heading. `drift` is the speed toward the bank in m/s. `bankDist` is the water left between the hull and the bank, about 2.5 m when she is against it. **Use `bankDist < 5` as "at the bank"**, because `atBank` flickers while she follows a bank that curves away. `arrived` means she has stopped at the end of the path. The object is reused. |
| `posts` | `{ searchlight, engine, stern, wheel }`, each `{ x, y, z, u, v, a }` in world coordinates and updated as she moves. `y` is the floor height where a player stands: searchlight switch on the roof deck (7.8), engine hatch on the main deck (1.8), stern rail (1.8), wheel in the wheelhouse (7.8). |
| `lamp` | `{ x, y, z }`: the searchlight lens in world coordinates. |
| `deckSpot(k)` | `{ x, y, z }`: one of 12 open spots on the main deck, for spawns, NPCs and someone pulled out of the river. `deckSpots` is the count. |
| `toWorld(u, v)` / `W(u, v)`, `toLocal(x, z)` / `L(x, z)`, `a` | Convert between her moving local frame and the world (u along the hull to the bow, v across to starboard; the main deck is v 11..23, u -30..37). `a` is the current heading. |
| `snapshot()` / `applySnapshot(arr)` | Co-op sync: an array of 12 numbers (voyage state and the searchlight). A client applies it and keeps calling `update`. The jump goes into that frame's `carry`, so people on deck stay put. |
| `reset()` | Puts her back at the mooring: the gate opens, the light goes off and the engine stops. |
| `g`, `pontoon`, `voyage` | The ship group, the pontoon group, and the controller underneath. |

`marks.aboard(x, y, z)` and `marks.indoors(x, y, z)` use her moving frame. `indoors` now also counts the wheelhouse. `aboard` covers every deck up to 6 m above the roof deck. Use it before `update` in a frame, so the test uses the same pose that `carry` starts from.

Pure helpers with no three.js: `createVoyage({ x, z, a, inWater })` and `riverPath()` are exported for tests and tools. The constants are in `VOYAGE`.

## main.js: the code to add

### 1. Pass `inWater` (exact bank test)

`inWater` is defined at about line 345, before `createLandmarks`:

```js
const marks = createLandmarks({ THREE, scene, inWater, launchAt: { x: 1121.6, z: 4891.7, a: Math.atan2(-0.5121, 0.8589) } });
```

This is optional. Without it she uses the bank widths embedded in `RIVER`, which are conservative and tested along the whole path for both banks. With it, she also runs an exact hull-footprint test against the water polygons, but only when she is within 25 m of a bank.

### 2. Every frame: sail, and carry the walker

In `update(dt)`, put this right after `director.update(dt); updateMufti(dt);` and **before** `updateDeckFoes(dt); updateLaunchNpcs(dt);`. Those two read her frame, and `phys.step` comes later in the frame. Replace the existing `director.atWheel()` steering line with the steering shown here.

```js
  // the launch (landmarks.js): steer, sail (meshes, colliders, posts), and carry the walker standing on her decks
  { const Lc = marks.launch;
    if (Lc && Lc.update) {
      const onDeck = !player.veh && !ride && !travelling && !metro.riding() && marks.aboard(player.x, player.y, player.z);
      if (director.atWheel()) Lc.steer(clamp((keys.KeyA ? 1 : 0) - (keys.KeyD ? 1 : 0) - GP.mx - TC.mx, -1, 1));
      else if (!coop() || net.isHost) Lc.steer(0);
      Lc.update(dt);
      if (onDeck) { const c = Lc.carry(player.x, player.y, player.z); pc.shift(c.dx, c.dy, c.dz); player.x += c.dx; player.z += c.dz; player.yaw += c.dyaw; }
    } }
```

`pc.shift` moves the capsule without collision checks and keeps its fall speed and grounded state. The deck colliders have already moved by the same amount inside `Lc.update`, so the walker's following `pc.move` starts from the same spot on deck. If the player is passive (`ride`, `travelling`), carry them some other way, or not at all.

NPCs on board: `updateLaunchNpcs` already keeps them in her local frame (`n.onLaunch = { u, v }` plus `Lc.W`), and the deck foes do the same, so they need no `carry`. For anything else that stands on deck and is moved in world coordinates, add `Lc.carry(x, y, z)` after `Lc.update(dt)`.

### 3. Boarding: start the river instead of `win()`

In the final-goal block (about line 2214), the story mode no longer wins on boarding. `story_director.js` starts the river (`BEAT.RIVER`, then `riverStart()`, then `ctx.launch.depart()`). The classic quest line can also sail:

```js
  if (game.q >= QUESTS.length) {
    const Lc = marks.launch, g = marks.launchGate || GHAT, onBoard = marks.launchGate ? marks.aboard(player.x, player.y, player.z) : Math.hypot(GHAT.x - player.x, GHAT.z - player.z) < 30;
    if (Lc && Lc.voyage.departed) {                       // under way: the story (or the classic ending) runs from here
      if (!game.story && Lc.state().s > 600) return win(); // classic mode: the ending once she is well out on the river
    } else if (onBoard && game.t >= 5 && game.t < 7) {
      if (!Lc || !Lc.depart) return win();                 // no launch: the old ending
      if (!game.story) { Lc.depart(); say(pick('MV Bhorer Alo casts off. Hold on.', 'এমভি ভোরের আলো ঘাট ছাড়ল। শক্ত করে ধরুন।')); }
      // story mode: story_director.js decides (all aboard / the horn), then riverStart() -> depart()
    } else if (onBoard || Math.hypot(g.x - player.x, g.z - player.z) < 40) {
      ghatMsg -= dt; /* … the existing "the launch leaves at dawn" messages … */
    }
  }
```

### 4. Someone falls in the river

The deck rails are solid and the gate closes the gangway gap. Someone can still go over the side, for example at the open bow tip or off the stern after Rahim. That person lands in the river (the physics ground is y 0) and she sails on without them. Pull them back aboard:

```js
let overboardT = 0; // module scope
// in update(), after the movement block:
  { const Lc = marks.launch;
    const st = Lc && Lc.voyage.departed ? Lc.state() : null;
    if (st && !player.veh && player.y < 1 && inWater(player.x, player.z) && Math.hypot(player.x - st.x, player.z - st.z) < 150) {
      overboardT += dt;
      if (overboardT > 2) { overboardT = 0; const p = Lc.deckSpot((Math.random() * Lc.deckSpots) | 0); placePlayer(p.x, p.y + 0.05, p.z); say(pick('Hands pull you back over the rail.', 'কারা যেন রেলিং টপকে আপনাকে টেনে তুলল।')); }
    } else overboardT = 0; }
```

### 5. Co-op

Every client runs the voyage itself. The director's beats arrive at about the same time everywhere (`depart`, `setEngine(false)` at +48 s, the restart). The host keeps everyone on the same pose:

- **Host:** about twice a second while `Lc.voyage.departed`, send `Lc.snapshot()` (12 numbers) in an existing story or state message. Clients call `Lc.applySnapshot(arr)` when it arrives. The correction is a few centimetres and passes through `carry`, so nobody slides on deck.
- **The wheel:** Asif's client may not be the host. While he is at the wheel, his client sends its steer value when it changes (or sends its own snapshots), and the host applies it with `Lc.steer(v)`. `steer` is part of the snapshot, so every client follows him. The `else if (!coop() || net.isHost) Lc.steer(0)` line in step 2 leaves steering to the host when nobody is at the wheel.

Remote players' avatars come from their own (carried) positions, so they need nothing extra.

### 6. Other details

- **Clock:** one game hour is 25 real seconds (`DAY_SECONDS = 600`), and the whole voyage takes 10 to 14 minutes. Hold or slow the clock during the river (`director.clockHold()`) if first light should come at a set point in the voyage. Otherwise she reaches the end of the path, stops in mid-river (`state().arrived`) and waits there.
- **Audio:** engine hum from `state().engine` and `state().speed`. The drift is silent.
- **New game or load before the river:** call `marks.launch.reset()` if the page is not reloaded.
- **Cost:** `update` takes about 0.005 ms a frame without physics. With physics it moves 87 colliders a frame (172 WASM calls). The exact water test (21 `inWater` points) runs only within 25 m of a bank. The ship has 2.5k triangles in 11 meshes, about 0.2k more than before: the gate, lens, beam, pool and wake. There is one extra `SpotLight` with no shadow, always in the scene and at 0 intensity unless the searchlight is on and the ship is within view range.
- The physics dev page (`game/dev/physics.html`) does not draw the moving colliders.

## How it was tested

`node game/dev/test/launch.test.mjs` runs 16 tests. The 14 pure ones always run, against `base.json` water and roads:

- The path starts exactly at the moored pose. It is 2.5 to 3 km long with a turning radius over 140 m. The hull keeps 3 m of water around it everywhere on the centre line. The bow ends 90 to 400 m short of the nearest raised road (the Postogola bridge).
- Under power she reaches cruise, sails the whole path without touching land, and stops at the end (`arrived`).
- With the engine off she slows to the current, reaches the nearer bank in 30 to 200 s and never touches land. Without `inWater`, drifts to either bank from four points along the path never touch land either.
- The wheel beats the drift (+1 goes to port). With the engine restarted she returns to the middle at cruise. A forced drift side and a custom drift speed both work.
- `carry`: four deck points carried for 300 s of sailing, drifting and steering keep their local place to 1e-6 m, and the summed `dyaw` equals the heading change. Carry is zero while moored and 4.5/60 m a frame at cruise.
- A snapshot applied to a second voyage lands on the same pose, and the two stay within 0.1 m for 5 s. `reset` works.

The two optional tests need real modules (node cannot import from the CDN). Download them into a scratch folder with `npm pack three@0.170.0` and `npm pack @dimforge/rapier3d-compat@0.21.0`, untar, and run:

```
THREE=…/package/build/three.module.js RAPIER=…/package/dist/rapier.mjs node game/dev/test/launch.test.mjs
```

- **[three]:** `createLandmarks` builds. The posts are aboard, and they are indoors or outdoors as intended. After 60 s of sailing the posts, `aboard`, `indoors` and `deckSpot` follow her, and the old spot is open water. `launchGate` stays at the pontoon. The light count never changes, the spot intensity follows the switch, and the mesh matrix matches the pose. The snapshot round-trips the searchlight.
- **[rapier]:** physics.js with real Rapier and five walkers using `carry` and `ch.shift` over 90 s of sailing, with the engine cut at 50 s:
  - two walkers standing still (main deck, at the wheel) stay within 0.3 m of their deck spot, on the floor;
  - one walks 30 m forward along the moving main deck;
  - one climbs the stairs to the cabin deck;
  - one walks from the roof deck through the door into the wheelhouse;
  - a walker pushing out through the gangway gap is held by the gate.

`node --check` passes on landmarks.js, physics.js, `game/dev/launch_path.mjs` and the test. Nothing was run in a browser, so the beam, pool and wake brightness and the `SpotLight` intensity (260) still need checking by eye.

Regenerate the path after a change to the mooring or the water: `node game/dev/launch_path.mjs`, then paste its `P:` and `B:` lines into `RIVER` in landmarks.js. It prints the bridge it stopped for, the length and the narrowest room.
