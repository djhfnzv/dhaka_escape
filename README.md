# Dhaka Escape

An open-world co-op survival game (working title "Nishi: Dhaka After Dark") set on the real streets of Dhaka, from Old Dhaka and Sadarghat to Dhanmondi, Tejgaon and Gulshan. The city is built from OpenStreetMap data: about 149,000 buildings, 10,000 roads (with real flyovers, the Elevated Expressway and 114 footbridges), 13,000 real shops and 263 mosques. It runs in a web browser with three.js and needs no game engine or build step. The game is in Bangla by default, with English one click away.

## Run it

You need **Python 3** and a modern desktop browser (Chrome, Edge or Firefox).

- **Windows:** double-click `start.bat`. It starts a small local server and opens the game.
- **Any system:** run `python tools/serve.py`, then open <http://127.0.0.1:8765/index.html>.

The server sends no-cache headers, so a browser refresh always loads your latest changes. The page loads three.js and Google Fonts from public CDNs, so the first load needs an internet connection.

## Multiplayer

Co-op for 2 to 8 players needs **Node.js 24** or newer (no `npm install`). One process serves the game and the co-op rooms on a single port, 8766 by default.

- **Windows:** double-click `start-multiplayer.bat`.
- **Any system:** run `node server/server.mjs 8766`, then open <http://127.0.0.1:8766/index.html>. You can also set the port with the `PORT` environment variable.

**On your home network (LAN):** start the server, then find your computer's LAN IP address (on Windows, run `ipconfig` and look for the IPv4 address, such as `192.168.1.20`). Friends on the same network open `http://192.168.1.20:8766/index.html`. If they can't connect, allow Node.js through the firewall for private networks when Windows asks, or allow port 8766.

**Over the internet:** your friends can't reach a home computer directly. You need either a tunnel (a service that gives your local port 8766 a public HTTPS address) or a cloud host running `node server/server.mjs`. Exact steps will be added here.

The server tests run with `node --test server/test/`.

## Controls

| Key | Action |
| --- | --- |
| W A S D, mouse | Move and look; click to swing the bat |
| Shift, Space | Sprint, jump |
| E | Search a shop, talk, have tea at a tea stall, drink, fill the tank at a fuel station |
| 1 2 3 | Eat, drink, use a medkit |
| F | Get in or out of a car, CNG or rickshaw |
| Tab (or Q) | Switch between first-person and third-person view |
| H, T, R | Horn or bell, torch or headlights, use a fuel can |
| C, V | Build a fire barrel, upgrade the bat |
| M | City map: search, layers, drag, scroll to zoom; click for an info card, click a pin to select it, right-click to remove |
| Z, G | Minimap zoom, graphics quality (High, Medium, Low) |

The game saves to the browser's local storage every 20 seconds and whenever you pause.

## Rebuild the map from OpenStreetMap

The processed map `game/dhaka.json` is included. To download fresh data and rebuild it:

```
python tools/fetch_map.py
python tools/build_map.py game/dhaka.json data/raw/tile_*.json data/raw/metro.json
```

`fetch_map.py` queries the public Overpass API in four strips and retries when the server is busy, which is common. To cover a different area, change `STRIPS`, `WEST` and `EAST` in `fetch_map.py` and the matching bounds `S, W, N, E` in `build_map.py`. The survivors' positions are set as latitude and longitude in the `spots` table of `build_map.py`.

## Project layout

| Path | What it is |
| --- | --- |
| `game/index.html` | The page: on-screen display, menus, character creator, styles |
| `game/main.js` | The game: world streaming, roads and buildings, vehicles, weather, quests, GPS, saving |
| `game/models.js` | Procedural models: the sedan, CNG, rickshaw, bus and people |
| `game/roads.js` | Roads from OpenStreetMap: surfaces by road class, lane markings, zebra crossings, raised pavements with black-and-white kerbs, medians with railings, speed breakers, and drivable flyovers, the Elevated Expressway and footbridges (heights, collisions) |
| `game/streetprops.js` | Street furniture: traffic signals, police booths, bus shelters, road signs, direction boards, barrier panels, banners, tea stalls and fruit carts (press E), pushable cones and barriers, manholes |
| `game/citymap.js` | Google-Maps-style city map: road names along roads, search in Bangla or English, layers, info card, pins, the minimap and the street-name chip |
| `game/dev/*.html` | Standalone viewers for the three modules above |
| `docs/MODULES.md` | Shared conventions and the data format for the modules |
| `game/i18n.js` | English and Bangla text |
| `game/dhaka.json` | The processed city map (generated) |
| `tools/serve.py` | Local web server with caching off |
| `server/server.mjs` | Multiplayer server: the game files plus co-op rooms over WebSocket at `/ws` (Node.js, no dependencies) |
| `server/netroom.js` | Co-op room logic (rooms, clock, weather, loot, barrels, quest, chat, limits), shared by the server and a hosting browser |
| `server/test/` | Server tests (`node --test server/test/`) |
| `tools/fetch_map.py` | Downloads the raw OpenStreetMap data |
| `tools/build_map.py` | Turns raw OpenStreetMap data into `dhaka.json` |
| `data/raw/` | Downloaded OpenStreetMap tiles (raw input) |

## Credits and licences

- Map data © OpenStreetMap contributors, available under the Open Database License (ODbL). The game shows this credit on screen. If you share the game or `dhaka.json`, keep the credit and the ODbL terms for the data.
- [three.js](https://threejs.org) (MIT licence), loaded from jsDelivr.
- Fonts: Baloo Da 2 and Hind Siliguri from Google Fonts (SIL Open Font License).
- The vehicles are original procedural models. The white sedan is shaped like a 2014-era compact notchback but carries no maker's name or badge. Shop names, billboards and posters are invented.
