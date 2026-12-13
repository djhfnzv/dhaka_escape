# The tunnel under Lalbagh Fort (`game/tunnel.js`)

Story beats 10 and 11 (`docs/STORY_HANDOFF.md`, WP7). Ayesha leads the team from her bakery down a cellar stair into an old Mughal-era brick tunnel. The answered walk through it in silence towards the river. If you touch one, the Nishi wake. The far end opens on the Buriganga, and you come out on the bank by the launch gate.

Dev page: `game/dev/tunnel.html`. It has walk mode (WASD, mouse look, T for the torch), an overview mode (O; the vault is open from above), a reset, and logs for `onTouch` and the exit.

## Where it is and why

The physics ground is the solid half-space `y < 0`, so the tunnel cannot be underground. It is a closed interior at ground level, built at **ORIGIN (800, 10000)** on the empty land south of the river:

- It is inside the map (`base.json` half = 7336 x 15475), so the clamp in `main.js` (`Math.abs(player.x) > HX ...`) does not move the player.
- The nearest road or POI is about 1.3 km away and the nearest water, green area or building tile is about 1.8 km away (checked against `base.json` and `world/manifest.json`). No city geometry, collider or traffic is anywhere near.
- Going "down" and "up" are real stairs. The cellar landing and the river landing are platforms 2.4 m high, and the tunnel floor is the ground (y 0). Drawn floors sit at y 0.03 so they do not z-fight with the map's ground plane.

Layout in local metres from ORIGIN (x east, z south), about 175 m of walking:

| Part | Local extent | Notes |
| --- | --- | --- |
| Cellar | x -6..4 | Landing at y 2.4 (entry), the bakery door, flour sacks, Ayesha's hurricane lantern, 7 steps down |
| Leg A | x 4..64, z 0 | Pointed vault (3.4 m wide, 4.26 m crown), stone ribs every 9 m; side chamber C1 to the north with a lamp |
| J1 | x 64..71.6, z -3.8..3.8 | Collapsed corner: rubble, roots through the ceiling, one of the answered facing the corner |
| Leg B | x 67.8, z 3.8..43.8 | Side chamber C2 to the east with a lamp; one of the answered standing by the east wall |
| J2 | z 43.8..51.4 | Dark, with a large puddle |
| Leg C | x 71.6..112, z 47.6 | Side chamber C3 to the south, dark, with one of the answered |
| River end | x 112..126 | 7 steps up to a landing at y 2.4; an iron grille in a pointed arch; past it a ledge and the misty river at dawn (a large unlit panel 10 m out) |

Lighting is baked. Each vertex stores the light of the nearby oil lamps (warm) and of the river opening (blue-grey) as a vertex colour, and the brick, stone, floor, root and water materials add it as emission (a small `onBeforeCompile` patch). The tunnel looks the same at any hour, adds no lights to the scene, and the player's torch still lights the bricks. The lamps flicker together through one uniform. The answered use plain Lambert material, so they show as dark silhouettes against lit brick and the torch picks them out in the dark stretches (J2, C3, the end of leg A).

Budget: about 8.6k triangles (about 6.3k static and about 2.3k for the 12 instanced figures). Draw calls: 8 merged meshes (brick, stone, floor, water, root, prop, glow, river) plus 2 instanced meshes (figure bodies and legs). 69 fixed boxes.

## API

```js
import { createTunnel, ORIGIN } from './tunnel.js';
const tunnel = createTunnel({ THREE, scene, createCanvas });   // the group is added to scene, hidden
```

| Member | What it is |
| --- | --- |
| `tunnel.entry` | `{ x, y, z, yaw }`: top of the cellar stair (y = 2.4). `yaw` uses `player.yaw`'s convention (-PI/2 faces +x, down the stair) |
| `tunnel.exit`, `tunnel.exitR` | `{ x, z }` and 1.8 m: the trigger on the river landing (the player must be up on the landing) |
| `tunnel.addColliders(phys, ai)` | `phys.addBox('tunnel<k>', ...)` for every box. If `ai` is given, the ground-standing boxes become AI building tile `'tunnel'` so the Nishi navmesh sees the walls |
| `tunnel.removeColliders(phys, ai)` | The reverse (not needed in normal play) |
| `tunnel.update(dt, player)` | `player` = `{ x, y, z }`. Moves the answered, checks touches and calls `onTouch(i)` once per figure. Returns **true every frame while the player stands in the exit trigger**, so latch it. Does nothing and returns false while hidden |
| `tunnel.setVisible(on)` | Starts hidden |
| `tunnel.indoors(x, y, z)` | True anywhere inside: no rain, no random Nishi spawns |
| `tunnel.onTouch` | `null`, or `fn(i)`. `main.js` sets it to wake the Nishi |
| `tunnel.touch(i)` | Marks figure i as touched without calling `onTouch` (a co-op peer touched it) |
| `tunnel.answered` | `[{ x, y, z, yaw, still, touched, shown }]` in world coordinates, updated by `update()` |
| `tunnel.spawnPoints(x, z, n = 3)` | Up to n floor points (`{ x, z }`, y = 0) inside the tunnel, 12 to 30 m along the passage behind and ahead of (x, z). Spawn the woken Nishi there |
| `tunnel.reset()` | The answered go back to their places and nobody is touched |
| `tunnel.group`, `tunnel.debug` | `debug` = `{ solids, tris, ORIGIN, PATH_LEN, LAMPS, mats }` |

The answered: 8 walk at 0.33 to 0.45 m/s towards the river, in single file at small side offsets (never two abreast, so the player can always weave past). 4 stand still: in chamber C1, in J1 facing the corner, by the east wall of leg B, and in the dark chamber C3. The touch radius is 0.9 m (horizontal, with a height difference under 1.5 m). A touched figure stops and slowly turns to face the player. A walker that reaches the grille passes through it and fades into the light over 2.3 m. It comes back at the foot of the cellar stair once the player is more than 20 m from there, so the procession never runs out.

## Code for `main.js`

The anchors below are names, not line numbers, because `main.js` is changing.

### 1. Create, and add the colliders

Next to `const marks = createLandmarks(...)`:

```js
import { createTunnel } from './tunnel.js';
// the tunnel under Lalbagh Fort (tunnel.js): a closed interior on empty land south of the river, reached by a fade
const tunnel = createTunnel({ THREE, scene, createCanvas: () => document.createElement('canvas') });
```

Right after `marks.addColliders(phys, ai);`:

```js
tunnel.addColliders(phys, ai); // the vault walls, stairs, landings and the river grille (fixed boxes, far from the city)
```

### 2. A fade veil

Skip this if the story director already has a fade.

```js
const veil = Object.assign(document.createElement('div'), { style: 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity .9s;z-index:40' });
document.body.appendChild(veil);
const fadeTo = o => new Promise(r => { veil.style.opacity = o; setTimeout(r, 950); });
```

### 3. Enter from the bakery, leave at the bank

```js
let inTunnel = false, tunnelBusy = false;
async function enterTunnel() { // after Ayesha's reveal at the bakery (beat 10)
  if (inTunnel || tunnelBusy) return; tunnelBusy = true;
  await fadeTo(1);
  if (ride) leaveRide(false);
  if (metro.riding()) metro.cancelRide();
  // (if player.veh: get out of the vehicle first, the same way the E key does)
  tunnel.reset(); tunnel.setVisible(true);
  const e = tunnel.entry;
  placePlayer(e.x, e.y, e.z); await prepareArea(e.x, e.z); placePlayer(e.x, e.y, e.z); // prepareArea re-teleports to player.x/y/z
  player.yaw = e.yaw; player.pitch = 0;
  inTunnel = true; tunnelBusy = false;
  say(t('Ayesha Apa: "Do not touch them. Whatever you hear, do not touch them."'));
  await fadeTo(0);
}
async function leaveTunnel() { // the river landing reached (beat 11 starts at the ghat)
  if (!inTunnel || tunnelBusy) return; tunnelBusy = true;
  await fadeTo(1);
  inTunnel = false; tunnel.setVisible(false);
  // the tunnel's mouth in the bank: 14 m along the bank from the launch gate, 9 m inland, facing the river
  const L = marks.launch, g = marks.launchGate || GHAT;
  let p = L ? L.W(-14, -9) : { x: g.x, z: g.z };
  p = freeSpot(p.x, p.z, 0.5) || { x: g.x, z: g.z };
  placePlayer(p.x, groundAt(p.x, p.z, 0), p.z); await prepareArea(p.x, p.z); placePlayer(p.x, groundAt(p.x, p.z, 0), p.z);
  if (L) { const a = L.W(0, 0), b = L.W(0, 1); player.yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z)); } // face +v, the river
  player.pitch = 0;
  // remove the Nishi left behind in the tunnel (they are ~5 km away): e.g. despawn enemies with tunnel.indoors(e.x, 1, e.z)
  tunnelBusy = false;
  await fadeTo(0);
}
```

If `L.W(-14, -9)` lands on something awkward at Sadarghat, change the two numbers. `u` runs along the bank and `-v` goes inland (see the frame comment in `landmarks.js`).

### 4. Per frame

In `update(dt)`, after the on-foot movement block:

```js
if (inTunnel && !tunnelBusy && tunnel.update(dt, player)) leaveTunnel();
```

### 5. Touching one wakes the Nishi

```js
tunnel.onTouch = i => {
  say(t('It was cold. Its head turns towards you. Behind you, something wakes.'));
  sfx('hurt');
  if (coop()) { /* send story { beat: 'tunnelTouch', i } so the others call tunnel.touch(i) */ }
  if (!coop() || net.isHost) for (const p of tunnel.spawnPoints(player.x, player.z, 3)) spawnNishi(Math.random() < 0.6 ? 'chaya' : 'nishi', p.x, p.z);
};
```

`spawnNishi(variant, x, z)` puts them at y 0, which is the tunnel floor. Because `addColliders(phys, ai)` registered the walls as AI building tile `'tunnel'`, the Nishi path along the passage and not through the walls. A walk-through with no touches therefore has no fight, and every touch adds three Nishi.

### 6. No random spawns or rain inside

- The spawn timer condition (`if (spawnT <= 0 && (!coop() || net.isHost) && director.nishiAllowed() && ...)`): add `&& !inTunnel`. Otherwise `ai.randomPointNear` can drop Nishi inside or outside the shell. Only touches wake them here.
- The rain lines: `!marks.indoors(...)` becomes `!(marks.indoors(...) || tunnel.indoors(camera.position.x, camera.position.y - 1.6, camera.position.z))`.
- `sheltered` (`marks.indoors(player.x, player.y, player.z)`): OR it with `tunnel.indoors(player.x, player.y, player.z)`.
- Optional: duck the traffic and street ambience while `inTunnel`.

### 7. Co-op

- The host starts beat 10's walk-in with `story { beat: 'tunnel' }`, and every client runs `enterTunnel()`.
- Each client runs its own `tunnel.update`. The answered start from `reset()` at the same moment, so they stay close between clients.
- The client whose player touches a figure sends `story { beat: 'tunnelTouch', i }`. The others call `tunnel.touch(i)`. The host spawns the Nishi (spawns are host-authoritative, as today).
- Each player leaves through `leaveTunnel()` when they reach the trigger. Teammates arriving at different times is fine: the ghat defence starts at the bank.

## Checks done

- `node --check game/tunnel.js`; the dev page's module script also passes `node --check`.
- A node smoke test with a stub THREE:
  - It builds 8 meshes and 69 colliders, about 8.6k triangles, and a 175 m path.
  - The entry is indoors and a point outside the shell is not.
  - Walking the centre line from the entry to the exit touches the walkers (as designed: weave past them) and reaches the exit trigger.
  - After 10 minutes the walkers are still spread along the tunnel, looping through the grille.
  - `spawnPoints` returns points on the floor.
- Not yet checked in a browser: the look of the baked light, the shader patch on three 0.170 Lambert and Phong (`#include <color_fragment>` and `#include <emissivemap_fragment>` are both present), and walking on Rapier with the real `phys.addBox` boxes. Open `game/dev/tunnel.html` to check.
