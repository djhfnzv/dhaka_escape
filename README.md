# Dhaka Escape

An open-world co-op survival game (working title "Nishi: Dhaka After Dark") set on the real streets of **all of Dhaka**, from Uttara to Old Dhaka and Sadarghat, and from Mirpur and Mohammadpur to Badda. The city is built from OpenStreetMap data: about **517,000 buildings**, **29,000 roads** (with real flyovers, the Elevated Expressway and footbridges), **24,000 real shops** and the MRT Line 6 metro. The city is shrunk to half size on the ground (distances, road widths, footprints), so a trip across it takes half as long; heights stay real. It runs in a web browser with three.js and WebAssembly and needs no game engine or build step. The game is in Bangla by default, with English one click away.

The world streams around the player. Buildings come in 500 m tiles that Web Workers build with a WebAssembly kernel, roads are built per tile near the player, and only about 200 m around the player is drawn, fading into the haze.

## Play it

You need a modern desktop browser (Chrome, Edge or Firefox).

- **Single player, Windows:** double-click `start.bat`. It needs **Python 3** and opens <http://127.0.0.1:8765/index.html>.
- **Single player, any system:** run `python tools/serve.py`, then open that address.
- **Co-op on this computer or your home network:** double-click `start-multiplayer.bat`, or run `node server/server.mjs 8766` (needs **Node.js 24**, no `npm install`), then open <http://127.0.0.1:8766/index.html>.
  - **Friends on the same Wi-Fi:** find your computer's IPv4 address with `ipconfig` (for example `192.168.1.20`); they open `http://192.168.1.20:8766/index.html`. Allow Node.js through the Windows firewall for private networks if asked.
- **Co-op over the internet:** deploy to Vercel (below). The host's browser runs the co-op room, players connect browser to browser (WebRTC), and a small Vercel API only introduces them.

The local servers send no-cache headers, so a refresh always loads your latest changes. three.js, Rapier, recast-navigation and Google Fonts load from public CDNs, so the first load needs an internet connection.

## Deploy on Vercel (via GitHub)

1. Push this repository to GitHub. `.gitignore` keeps the raw downloads, `node_modules` and preview images out.
2. In Vercel: **Add New → Project**, import the repository, and leave the build settings empty. `vercel.json` serves `game/` as a static site, and the `api/` folder becomes the co-op signalling API. `.vercelignore` keeps tools, docs and dev-only files out of the deployment.
3. In the Vercel project: **Storage → Upstash Redis** (free tier), connected to the project. This sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`, which `api/` needs for room codes and connection messages. Redeploy once afterwards.
4. Open the `*.vercel.app` address and choose **Host co-op**. Share the 5-character room code; friends choose **Join** and enter it.

Every push to the main branch redeploys automatically.

Before pushing, check the sizes: `python tools/check_sizes.py`. It fails if any file is over 25 MB, or the deployed set is over 90 MB (Vercel Hobby allows 100 MB).

Tests (Node.js 24, no install): `node --test "server/test/*.test.mjs"` (server and room logic) and `node game/dev/test/net.test.mjs` (co-op client, peer-to-peer, signalling, voice, lobby). To try co-op alone, `node game/dev/mp_bot.mjs --room ABCDE --bots 2 --follow` adds test players to a room, and two tabs of `index.html?signal=local` can host and join each other with no API.

**Relay for strict networks (recommended).** Many mobile carriers and offices block direct browser-to-browser connections, and players on them can't join (*Could not reach the host*). `api/turn.js` hands the game a TURN relay for those players once one of these is set in **Vercel → Project → Settings → Environment Variables**, followed by a redeploy:

- **Cloudflare Realtime TURN** (free up to 1000 GB a month): in the Cloudflare dashboard, open **Realtime → TURN Server** and create a TURN key. Set `CLOUDFLARE_TURN_KEY_ID` to the key's ID and `CLOUDFLARE_TURN_API_TOKEN` to its API token.
- **or Metered.ca** (free 500 MB a month): `METERED_DOMAIN` (e.g. `yourapp.metered.live`) and `METERED_API_KEY`.
- **or any TURN server:** `TURN_URLS` (comma separated), `TURN_USERNAME` and `TURN_CREDENTIAL`.

`https://<your site>/api/turn` then answers with `"relay": true`. Without a relay, co-op still works for players whose networks allow direct connections.

The room keeps running while the host's tab is hidden or minimised. A worker timer keeps the room's clock and the host's Nishi and dogs going, and the game steps without drawing. A brief network drop, such as a phone changing towers, is retried for 15 s before the player is dropped.

## Controls

| Key | Action |
| --- | --- |
| W A S D, mouse | Move and look; click to swing the bat, hold for an overhead smash |
| B | Tap: take the bat out, or put it away on your back (striking also takes it out) |
| S S / X | Step back out of reach / crouch |
| Shift, Space | Sprint, jump |
| E | Search a shop, talk, have tea at a tea stall, board or leave the metro, drink, fill the tank |
| 1 2 3 | Eat, drink, use a medkit |
| F | Get in or out of a car, CNG or rickshaw. Co-op: beside a teammate's vehicle, F takes a passenger seat (car: driver + 4, one beside and three behind; CNG: driver + 3; rickshaw: rider + 2). Everyone in a car shows through its windows |
| Y | Co-op: give items to the teammate beside you (1-5 hand over one, Shift + number hands over five) |
| ` or ~ | Console (see below) |
| Tab (or Q) | Switch between first-person and third-person view |
| H, T, R | Horn or bell (hold for a long horn), torch or headlights, use a fuel can |
| U | Mute or unmute all sound (also in the pause menu and the phone ☰ menu; remembered) |
| N | Music on or off: the tanpura and bansuri tune, and the Nishi score (a horror cue that builds as a Nishi closes in: drone, dissonant cluster, a quickening heartbeat, a stinger when one lunges) |
| C, V | Build a fire barrel, upgrade the bat |
| M | City map: search, layers, drag, scroll to zoom; click for an info card, click a pin to select it, right-click to remove |
| Z, G | Minimap zoom, graphics quality (High, Medium, Low) |
| Enter, hold B | Co-op text chat, push-to-talk voice |

Single player saves to the browser's local storage every 20 seconds and whenever you pause. The pause screen (Esc, or ☰ → Pause on a phone) has volume sliders (all sound, music, effects; remembered), a mute button, **↻ Restart** (a new game from the tea stall; press twice to confirm, because it wipes the save; in co-op only you start over) and **⏏ Quit to menu** (saves, then back to the start screen, where Continue picks up again; in co-op it leaves the room). The death screen has Quit to menu too.

**Phones and tablets** get their own touch layout (the start screen's 📱 Mobile / 🖥 Desktop button switches and remembers it; a phone starts on Mobile, a computer on Desktop). Hold the phone sideways. A thumb anywhere on the left half is a joystick (walk; in a vehicle up = throttle, down = brake or reverse, sideways = steer); drag on the right half to look. Only the buttons the thumbs need stay on screen: on foot hit, jump (hold), run, E, F; in a vehicle handbrake (hold), horn, E, F; in co-op also talk (hold). Everything else is in the ☰ menu: map, camera, light, fire barrel or fuel can, `goto` console, chat and give, full screen, pause. Tap the minimap to open the city map; on the map, drag to pan and pinch with two fingers to zoom. Tap an item at the bottom to use it. Every menu screen (start, character, pause) fits one window or one phone screen without scrolling. `game/dev/phone.html` previews the game at 844 × 390.

**Console** (` or ~; `help` lists everything, ↑ ↓ recall earlier lines):

- `goto <place>`: travel to any named area, road, shop, park or metro station (`goto farmgate`, `goto gulshan 1`, `goto agargaon metro`). Also `goto <x> <z>`, `goto home` (Rahim Chacha's tea stall), `goto car`, `goto waypoint`, a story person (`goto babul`, `goto ghat`), `goto mosque` (Baitul Mukarram), `goto launch` or a teammate's name. In a vehicle, the vehicle comes along.
- `find <name>` lists up to 10 matches with distances; `goto <number>` then picks one. `places` lists the story places and metro stations; `pos` shows where you are.
- Dev: `rebirth` gets you back up where you fell; `step` finishes the current story step (the Mufti's next step, else the next part); `goto obj` travels to the objective; `coords` shows your x / z on screen; `controls` (or F1) shows the controls card.
- `give <teammate> <item> [n]`, `players` (co-op); `heal`, `add <item> [n]`, `fuel`; `time <0-24>` and `weather rain|storm|clear` (single player only: in co-op the room keeps the clock and weather).

## Rebuild the world from OpenStreetMap

The processed world `game/world/` is included. It holds `manifest.json`, `base.json` (roads, water, parks, metro, places and shops) and building tiles `b/{ix}_{iz}.bin`, a compact binary format described in `docs/ENGINE.md`. To download fresh data and rebuild it:

```
python tools/fetch_full.py          # all of Dhaka in small cells; resumable, retries busy servers
python tools/build_world.py         # about a minute; writes game/world/ atomically
python -I tools/scale_world.py      # the game's city is half size on the ground: x and z x 0.5, heights unchanged
node tools/trim_buildings.mjs       # cut building outlines back off the roads and main-road footpaths (--dry to only report)
node game/dev/audit_world.mjs       # structural audit: docs/audit/WORLD_AUDIT.md (+ the in-game `audit` overlay data)
node tools/make_skip_list.mjs       # buildings still on a road that can't be trimmed -> game/world/skip_buildings.json
node game/dev/audit_world.mjs       # again, with the skip list
python tools/check_world.py         # validates every tile
python tools/check_sizes.py         # GitHub/Vercel size limits
```

The buildings the game shows are the owner's models in rows along the main and residential roads, not the OSM footprints:

```
python -I tools/pack_buildings.py models/dhaka_buildings.zip game/assets/buildings   # 31 models -> buildings.glb + buildings_far.glb
node --max-old-space-size=3072 tools/roadside_buildings.mjs                          # rows along the roads -> game/world/rb/ (about 50 s)
node tools/foot_overbridges.mjs                                                       # decks and stairs of the foot overbridges clear of the traffic -> game/world/footbridges.json (run after the line above; 1 s)
```

`roadsidebuildings.js` draws them (one BatchedMesh per material and level of detail); the streamed `rb` tiles give
collision and building queries. Open the game with `?buildings=osm` for the old OSM footprints, or `?buildings=none`.

After a world rebuild, bump the `WV` stamp in `game/main.js` so browsers and Vercel don't serve cached tiles.

The public Overpass server is shared and often busy. `fetch_full.py` splits cells that keep failing, alternates between two mirrors, and skips cells it already has, so you can stop it and run it again. The older single-area pipeline (`fetch_map.py`, `build_map.py`, `game/dhaka.json`) is kept for the dev viewers.

The character models are rebuilt with Blender 5.3 from a script; see `tools/blender/README.md`. The WebAssembly kernel is rebuilt with AssemblyScript (`tools/wasm-kernels`, `npm install` then `npm run asbuild`).

## Project layout

| Path | What it is |
| --- | --- |
| `game/index.html` | The page: on-screen display, menus, lobby, character creator, styles |
| `game/main.js` | The game: wiring, player, vehicles, weather, quests, GPS, saving, co-op hooks |
| `game/engine/` | Streaming world: `worldstream.js` (tile manager), `geom.worker.js` (Web Worker), `kernel.js` (JS kernel), `wasm/kernels.wasm` (WebAssembly kernel) |
| `game/world/` | The processed city (generated by `tools/build_world.py`) |
| `game/roads.js` | Roads by class, markings, zebra crossings, kerbs, medians, speed breakers, and drivable flyovers, expressway and footbridges (decks that OSM joins at different levels are eased into ramps) |
| `game/metro.js` | MRT Line 6: viaduct, stations with stairs, trains you can ride |
| `game/streetprops.js` | Traffic signals, bus shelters, signs, barriers, banners, tea stalls (the carriageways themselves are kept clear) |
| `game/fuelstations.js` | Fuel stations at the 156 mapped ones: canopy on pillars, pump islands, shop, price board; drive in and press E to fill up |
| `game/landmarks.js` | Places you can walk into, built in code (the boxes you see are the walls you hit): Baitul Mukarram National Mosque on its real footprint (prayer hall, mihrab, galleries up two stairs, courtyard; the Nishi keep out), and the dawn launch *MV Bhorer Alo* at Sadarghat (pontoon, gangway, three decks). Boarding the launch between 5 and 7 AM ends the story |
| `game/citymap.js` | Google-Maps-style city map, minimap and street-name chip |
| `game/physics.js` | Rapier physics (WebAssembly): vehicles, collisions |
| `game/ai.js` | recast-navigation (WebAssembly): navmesh for Nishi, survivors and dogs |
| `game/characters.js`, `game/assets/characters/` | Blender-made rigged characters and their loader |
| `game/net.js`, `game/signal.js`, `game/netroom.js` | Co-op client, Vercel signalling client, shared room logic |
| `game/models.js` | Procedural vehicle models |
| `game/i18n.js` | English and Bangla text |
| `game/assets/` | CC0 textures, trees, props and sky (see `game/assets/LICENSES.md`) |
| `api/` | Vercel functions: `room.js` and `signal.js` (co-op room codes and WebRTC introductions, using Upstash Redis), `turn.js` (STUN/TURN servers for co-op) |
| `server/` | Node.js co-op server for local and LAN play (`server.mjs`), with tests |
| `tools/` | Data pipeline (`fetch_full.py`, `build_world.py`, `check_world.py`), size check, Blender scripts, WebAssembly kernel source |
| `docs/` | `MODULES.md` (world and road data), `ENGINE.md` (streaming and tile format), `MULTIPLAYER.md` (co-op protocol) |

## Credits and licences

- Map data © OpenStreetMap contributors, available under the Open Database License (ODbL). The game shows this credit on screen. If you share the game or its world data, keep the credit and the ODbL terms for the data.
- [three.js](https://threejs.org) (MIT), [Rapier](https://rapier.rs) (Apache-2.0) and [recast-navigation-js](https://github.com/isaac-mason/recast-navigation-js) (MIT), loaded from jsDelivr. [AssemblyScript](https://www.assemblyscript.org) (Apache-2.0) is used to build the WebAssembly kernel.
- Textures, trees, props and the sky HDRI are CC0, from [Poly Haven](https://polyhaven.com) and [Kenney](https://kenney.nl). Details are in `game/assets/LICENSES.md`.
- Fonts: Baloo Da 2 and Hind Siliguri from Google Fonts (SIL Open Font License).
- The people's bodies, skin, eyes, eyebrows and hair are made with [MPFB](https://static.makehumancommunity.org/mpfb.html) (the MakeHuman add-on for Blender) from the CC0 MakeHuman system assets, fitted onto the game's own rig and clothing by `tools/blender/make_mpfb_characters.py`.
- The characters' rig, clothing and the Nishi were generated by Blender scripts in this repository. Their animations are retargeted from motion capture: the data used in this project was obtained from mocap.cs.cmu.edu; the database was created with funding from NSF EIA-0196217. Rebuilding the characters expects those CMU trials in `data/mocap_cmu/`, which is not committed. The sedan body is "Compact Car (Generic)" by magildo_bernardes on Free3D, converted with `tools/blender/convert_sedan.py` (`game/assets/vehicles/sedan.glb`); its wheels are original procedural models. The cycle rickshaw and the Dhaka bus (with its cabin) are original models built by `tools/blender/make_rickshaw.py` and `tools/blender/make_bus.py` (`game/assets/vehicles/rickshaw.glb`, `bus.glb`, `bus_cabin.glb`). The CNG auto-rickshaw is "CNG" by asrafullislamsiam on Sketchfab (https://sketchfab.com/3d-models/cng-011baf8efab94b37988e16756951a2b1), licensed under Creative Commons Attribution (CC BY 4.0), converted and reduced with `tools/blender/convert_cng.py` (`game/assets/vehicles/cng.glb`). Shop names, billboards and posters are invented.
- The people's 66 clips each and the ghosts' Hit and Death (`game/assets/characters/anims/`) are the owner's, partly cut from the CMU motion capture database. `tools/pack_anims.mjs` packs them, `game/clips.js` reads them, `game/acts.js` decides who plays what.
