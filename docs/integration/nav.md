# GPS navigation: routing, guidance HUD, road strip, map: integration notes

Files: `game/nav.js` (new), `game/citymap.js` (edited, API unchanged). Tests: `node game/dev/test/nav.test.mjs` (17 tests on the real city plus small made-up maps). All of `node --test game/dev/test/*.test.mjs` pass (13 files).

Nothing changes in the game until main.js is wired as in section 3. The citymap changes are live right away, because main.js already passes `route`, `objective` and `fuel` in `getState`.

## 1. What was wrong (diagnosis on `world/base.json`, 29,371 ways, 152,730 vertices)

I loaded the map in node and ran the current main.js graph and A* exactly as written, against 1,309 random trips. Each trip starts in the middle of a drivable road and has a target 0.5 to 4 km away. I also routed between the named places.

| Root cause | Effect the player sees | Measured (old code) |
| --- | --- | --- |
| **The route starts at the nearest graph vertex**, not at the player's position on the road. OSM roads have long straight segments with vertices far apart, so the nearest vertex is often behind the player, and 3.4% of the time it is on a different road. | The route drives backwards first, then turns round and comes back past the player ("wrong direction"). | **37.9%** of trips double back at the start |
| **One-way roads are ignored.** 2,441 ways are one-way, flag bit 1, and divided roads are mapped as two one-way carriageways. | The route goes down the wrong carriageway or the wrong way up a one-way street. | Up to **2.1 km** against the traffic on one route: Khilkhet to Gulshan 2 had 2,143 m, Dhanmondi to Sadarghat 1,895 m, Baitul Mukarram to Lalbagh 1,524 m |
| **The target snaps to its nearest vertex even when that vertex is on a small island**, such as a campus, a lake path or a gated compound. A* then fails, and main.js falls back to a straight line. | A line straight through buildings. | 51 of 1,309 trips (3.9%) got no route. 1.8% of random targets snap into an island. Gulshan 2 to Farmgate: no route |
| Footways (class 7) only cost 1.3 times as much, so they get used. They are selected by `r[0] < 3`, where `r[0]` is the road width, not the class. Steps, alleys and minor tunnels (building passages) are not penalised at all. | Drives "through buildings" on footpaths and passages. | 109 m of footway on the Dhanmondi routes |
| The strip is flat at y = 0.24. | When the route is on a flyover, the strip is underneath the deck and cannot be seen. | Every deck section |
| Graph fragmentation (minor). | A few dead ends. | 189 components, but the largest holds 98.9% of road length. 49 way ends stop less than 1.5 m short of another road, 10 of them at a different level |

What was **not** a cause: decks wrongly linked to the ground roads they cross. Ways join only where OSM shares a node. 24 nodes are shared between a deck vertex above 3 m and a ground vertex. These are real OSM junctions with odd ramp heights left by the builder, not crossings in plan. The new builder keeps OSM's shared nodes. Every join it adds itself is checked to be at a single level.

## 2. What `nav.js` does

- **`buildRoadGraph(M, opts)`** builds the graph from OSM shared nodes, using exact coordinates to 1 cm.
  - A way end that stops short of another road is joined to it: within 1.5 m, or 4 m for ramps, links and deck ends. It joins to the nearest vertex, or splits the segment there. A join is made only at the same level: `M.roadH` heights within 1.5 m, and tunnels only join tunnels.
  - Edges are directed. Driving the wrong way on a one-way road costs 40 times as much. This is soft, so bad data never leaves the player stranded.
  - Cost per class, driving: motorway 0.9, trunk 0.95, primary and secondary 1, tertiary 1.05, residential 1.15, service 1.45, construction 1.25. Alleys cost 1.3 times more and minor tunnels 2 times more. Footways and steps are never used.
  - Walking: every class costs 1 except the motorway at 3, and one-way rules are ignored.
  - Components and the main network are worked out separately for driving and walking.
  - On the real map: 86 joins (41 to a vertex, 45 by splitting a segment) and 12 refused because the levels differ. The main component holds 99.3% of road length for driving and 99.0% for walking. Build time is about 260 ms in node and about 450 ms in Chrome; the old graph took about 150 ms.
- **`findRoute(NG, sx, sz, tx, tz, { mode, y, ty, dir, uturn })`** returns `{ pts, len, ys, turns, mode, start, end, cost, expanded, ms }`. `pts` and `len` have the same shape as before: `pts[0]` is the player and the last point is the target.
  - The start is the projection onto the nearest usable road segment, with both directions of that segment considered. `y` makes it prefer the level the player is on, so on a flyover the route starts on the deck.
  - `dir` is the heading in a vehicle. Starting in the opposite direction then costs a 60 m U-turn penalty.
  - The target end uses the projection plus up to 5 other segments within 30 m, such as the far carriageway, so a target beside a divided road does not force a loop.
  - If the start and the target are on different islands, both snap to the main network, and the route ends with a straight walk to the target.
  - `ys` holds the deck height at each point. `turns` is a list of `{ s, x, z, ang, type, road: [en, bn] | null, i }`. Turns are reported only at real junctions (3 or more arms). Twin-carriageway crossings are merged into one turn, and roundabout jogs count as straight on.
  - Points that lie in a straight line are removed (0.3 m tolerance).
  - It returns `null` only when the graph is empty. A target off the map still gets a route.
- **`routeGuide(route, px, pz)`** returns `{ s, off, here, ahead, next, distNext, remaining, arrive }`. It keeps a search hint on the route object, so per-frame calls are cheap.
- **`createNavHud(root)`** builds its own DOM and injects its own `<style>`; all class names start with `nav-`.
  - It is a pill at the top centre: a gold chevron in a ring, plus one line of text and one sub-line.
  - The chevron turns smoothly (exponential lerp) towards a point 25 m further along the route. When the player is more than 40 m off the route, it points back to the route. With no route, it points at the target.
  - The text reads like "Turn left in 80 m onto Mirpur Road" or "Continue 1.2 km", then "Arrive in 40 m", then "You have arrived", and "Back to the route · 60 m" when off the route. It is in Bangla or English through `i18n.pick`.
  - A hidden `role=status` element announces each turn once.
  - It moves down when `body.incarfp` is set, so it clears the `#veh` panel and the road-name chip. On narrow screens it sits above the prompt.
- **`makeGpsStrip(THREE, { heightAt, width = 2.2, maxLen = 1500 })`** returns `{ mesh, setRoute, update, setOpacity, dispose }`.
  - It is one preallocated mesh with one ShaderMaterial, so one draw call and no allocation per route.
  - The base is a dark translucent band with bright edges and gold (objective) or pink (pin) chevrons that move along the route. The animation is driven by a uniform.
  - The part behind the player is hidden through a uniform, and the far end fades out at about 420 m.
  - Heights follow `route.ys`, corrected by `roads.heightAt`, so the strip sits on the deck on flyovers.
  - Vertices are rebuilt only in `setRoute`.

## 3. Wiring in main.js

1. **Import** next to the other imports:
   ```js
   import { buildRoadGraph, findRoute as navRoute, routeGuide, createNavHud, makeGpsStrip } from './nav.js';
   ```
2. **Replace the old graph and router** (`const RG = (() => {...})();`, `nearestNode`, and `function findRoute(...)`, about lines 954–981). Nothing else uses `RG` or `nearestNode`.
   ```js
   const NAVG = buildRoadGraph(M); // ~0.3-0.5 s: road graph for GPS routes (nav.js)
   ```
   You can wrap it in its own `await stage(...)` step if you want it on the loading bar.
3. **Replace the strip** (`gpsMat`, `gpsMesh` and `function buildGpsStrip()`):
   ```js
   const gps = makeGpsStrip(THREE, { heightAt: roads.heightAt }); scene.add(gps.mesh);
   const navHud = createNavHud(document.body);
   ```
4. **`updateRoute(force)`**: add the mode to the key, use the new router, and re-route as soon as the player leaves the route.
   ```js
   function updateRoute(force) {
     const tg = navTarget(), mode = player.veh ? 'drive' : 'walk', key = tg ? Math.round(tg.x) + ',' + Math.round(tg.z) + ',' + mode : '';
     if (!tg) { if (route) { route = null; routeKey = ''; gps.setRoute(null); cityMap?.markDirty(); } return; }
     const off = route ? (routeGuide(route, player.x, player.z)?.off ?? 0) : 0;
     if (!force && key === routeKey && off < 30 && Math.hypot(player.x - routeFrom.x, player.z - routeFrom.z) < 35) return;
     const dir = player.veh ? { x: Math.cos(player.veh.a), z: -Math.sin(player.veh.a) } : null;
     route = navRoute(NAVG, player.x, player.z, tg.x, tg.z, { mode, y: player.y, dir: dir && Math.abs(drive?.speed || 0) > 2 ? dir : null })
       || { pts: [[player.x, player.z], [tg.x, tg.z]], len: Math.hypot(tg.x - player.x, tg.z - player.z) };
     route.pin = !!tg.pin; routeKey = key; routeFrom = { x: player.x, z: player.z }; gps.setRoute(route); cityMap?.markDirty();
   }
   ```
   `dir` uses the same vehicle heading formula as `playerDir()`. The existing call every 0.3 s (`slowT`) and the forced calls (`pinChanged`, line ~2914) stay as they are. Each recompute takes 0.4 ms median and 16 ms at worst.
5. **Opacity** (line ~2071): replace `gpsMat.opacity = 0.3 + 0.3 * dayRaw;` with:
   ```js
   gps.setOpacity(0.8 + 0.2 * dayRaw);
   ```
   The dark base keeps it readable at night, and the chevrons bloom a little.
6. **Every frame**, in `frame()` after `update(dt)`. This must run every frame for a smooth chevron and strip animation. `navTarget()` and `objective()` are better cached at the 10 Hz `hud()` rate:
   ```js
   // in hud(): navCache = { tg: navTarget(), label: ... } where label = tg.pin ? t('Waypoint {n}', { n: tg.pin.n }) : objective()?.text
   const _cd = camera.getWorldDirection(_navV); // _navV = new THREE.Vector3(), allocated once
   const gd = navHud.update({ px: player.x, pz: player.z, dir: { x: _cd.x, z: _cd.z }, route, target: navCache.tg, label: navCache.label, dt });
   gps.update(dt, gd ? gd.s : 0);
   navHud.setVisible(!game.paused && !game.dead && !cityMap.isOpen() && $('start').style.display === 'none');
   ```
   Pass the camera direction, not the body yaw, so the chevron matches what the player sees in first person, third person and the car cameras.
7. **Optional**: in `hud()`, `$('obj')` could also show the road distance for the objective: `route && !route.pin ? route.len : Math.hypot(...)`. That line belongs to the UI agent and index.html.

The `route` object keeps its `{ pts, len, pin }` shape, so `mapState()`, the `$('obj')` line and co-op need no change.

## 4. citymap.js changes (public API unchanged, no new required `getState` fields)

- **Route line**: drawn on both the big map and the minimap with a dark navy outline, a white casing and the route colour. White chevrons along it every 46 px (big map) or 30 px (minimap) point the way. The minimap marks the route's end with a dot. Before, the minimap had only a white casing and no direction.
- **Objective**: on the big map it is a gold drop pin with a star, which is easier to see than the old bare star. Its hit area is unchanged. The minimap star, and the rim arrow when the objective is off the minimap, stay as they were.
- **Petrol pumps**: shown on the **minimap** too, using the same yellow pump sprite, scaled by minimap zoom (11 to 15 px).
  - On the big map they now scale with zoom (13 px when zoomed out, up to 25 px).
  - Both maps use `getState().fuel` when present (main.js passes the stations from `loot`), and fall back to the `M.pois` kind `'p'` entries (156 stations).
  - The big map's existing "Fuel" layer button controls the minimap as well.
- The map has no legend, so I added no legend entry. The Fuel layer button serves as the toggle.
- `route.turns` and `route.ys` are ignored by citymap. Extra fields are harmless.

## 5. Before and after

1,309 random trips, each starting mid-road on a drivable ground road, with a target 0.5 to 4 km away:

| | Old (main.js) | New (nav.js, drive) |
| --- | --- | --- |
| No route, so a straight line through buildings | 51 (3.9%) | **0** |
| Route doubles back at the start | 496 (**37.9%**) | 3 (**0.2%**) |
| Route time: median / p90 / max | 0.8 / 2.1 / 75.7 ms | **0.4 / 1.4 / 16.3 ms** |
| Graph build | 154 ms | 260–300 ms (node), ~450 ms (Chrome) |

The new routes are slightly longer, because they follow one-way rules and prefer main roads. Over the random trips, the median ratio of route length to straight distance went from 1.41 to 1.47.

Named places, driving (route length as a multiple of straight distance; wrong-way metres on one-way roads):

| Trip | Old ratio, wrong-way | New ratio, wrong-way |
| --- | --- | --- |
| Karwan Bazar → Shahbag | 1.04, 0 m | 1.04, 0 m |
| Shahbag → Baitul Mukarram | 1.28, 564 m | 1.40, 0 m |
| Baitul Mukarram → Lalbagh | 1.35, 1524 m | 1.39, 0 m |
| Lalbagh → Sadarghat | 1.23, 133 m | 1.25, 0 m |
| Karwan Bazar → Sadarghat | 1.13, 76 m | 1.14, 0 m |
| Mirpur → Karwan Bazar | 1.05, 608 m | 1.05, 0 m |
| Uttara → Mirpur | 1.02, 0 m | 1.02, 0 m |
| Khilkhet → Karwan Bazar | 1.14, 0 m | 1.16, 0 m |
| Uttara → Sadarghat (18.5 km) | 1.08, 684 m | 1.08, 0 m (6.4 ms) |
| Gulshan 2 → Farmgate | **no route** (straight line) | 1.30, 0 m |
| Khilkhet → Gulshan 2 | 1.24, 2143 m | 1.29, 0 m |
| Dhanmondi → Sadarghat | 1.20, 1895 m, 109 m footway | 1.20, 0 m, 0 m footway |

All 12 pairs are under 1.6 times the straight distance in both drive and walk mode. The test suite asserts this.

## 6. Known limits

- Ground roads that cross in plan without a shared OSM node are not joined: there are 66 such crossings at the same OSM layer. Joining crossings in plan would also join real over/underpasses, so this is deliberate.
- Turns come from geometry and junction degree, with no lane data. A fork at less than 30 degrees produces no instruction.
- Graph build is synchronous, about 0.45 s in the browser. If that shows on the loading bar, put it in its own `stage()` or build it after the first frame. `findRoute` returns `null` until the graph exists, and main.js already falls back to a straight line.
