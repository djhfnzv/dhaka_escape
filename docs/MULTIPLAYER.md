# Multiplayer: co-op survival over the internet, with text and voice chat

2 to 8 friends share one Dhaka. The world is deterministic (map, vehicle placement, building variants, metro timetable), so the network only carries what changes.

## Topology

- **One Node.js process** (`server/server.mjs`, run with `node server/server.mjs [port]`) serves the game's static files from `game/` **and** a WebSocket endpoint at `/ws` on the **same port** (default 8766). Using one port and one origin means a tunnel or cloud host only needs a single HTTP port.
  - There are **no npm dependencies**: the WebSocket protocol (RFC 6455) is implemented directly on `http` and `crypto`, covering text and binary frames, masking, fragmentation, ping/pong and close.
  - Static serving sends `Cache-Control: no-store` and correct MIME types (`.wasm`, `.glb`, `.hdr`, `.bin`, `.json`, `.js`).
  - It never serves outside `game/`: no path traversal, no directory listings.
- **Rooms:** a 5-character room code (uppercase letters and digits, without the ambiguous O/0/I/1), up to 8 players, created by "Host game".
- **Authority:**
  - **Server-authoritative:** room clock (time of day and day number), weather, emptied loot crates, fire barrels, shared quest stage, chat, and the player list and names.
  - **Owner-authoritative:** each client owns its own player and the vehicle it drives, sending pose snapshots at 15 Hz.
  - **Host-authoritative:** the room's **host** client runs Nishi and dog AI (it already runs in the browser via recast) and broadcasts their poses at 10 Hz. Other clients send their hits on Nishi to the host, and the host applies damage, deaths and kills. If the host leaves, the server promotes the longest-connected remaining player, who takes over AI from the last snapshot.
- **Interpolation:** remote entities render about 120 ms in the past, interpolating between snapshots, with a short extrapolation cap of 250 ms.

## Messages

JSON text frames, each `{ t: "<type>", ... }`, with these limits:
- at most 4 KB per message
- at most 60 messages per second per client
- chat at most 200 characters, with control characters stripped
- names at most 18 characters, with control characters stripped

Names and chat are always displayed with `textContent`, never `innerHTML`.

**Client → server:** `hello {v: 1, name, look}`, `host {}`, `join {code}`, `leave {}`, `pose {x, y, z, yaw, pitch, anim, veh: null | {id, t, x, y, z, a, pitch, roll, speed, lights}}`, `loot {i}`, `barrel {x, z}`, `quest {stage, accepted}`, `chat {text}`, `hit {nishi, dmg}` (forwarded to the host), and from the host only, `ai {nishi: [[id, x, y, z, yaw, anim, hp]...], dogs: [...], spawn, kill}`. For voice: `rtc {to, sdp | ice}`, relayed only between players in the same room.

**Server → client:** `welcome {id}`, `room {code, you, host, players: [{id, name, look}], clock: {t, day, rate}, weather, loot: [[i, emptyUntil]...], barrels, quest}`, `joined {player}`, `left {id}`, `host {id}`, `pose {id, ...}` (relayed at most 15 Hz per sender), `loot {i, by}`, `barrel {x, z, by}`, `quest {...}`, `chat {from, name, text, at}`, `hit {from, nishi, dmg}` (to the host only), `ai {...}` (relayed from the host), `rtc {from, ...}`, `error {msg}`.

## Client (`game/net.js` plus a hook-up in `main.js`)

- **Lobby panel** on the start screen:
  - Single player, Host co-op, or Join with a code, plus a name field. The name and look come from the character creator.
  - Shows the room code, a copy button and the list of players in the room.
  - Bilingual through `pick()`.
- **Remote players:**
  - `makeCharacter(look)` models with name tags, driven by the `anim` field (the names in `net.js` ANIMS: walking, bat, eating, bench, falling, Revive, ...).
  - Remote vehicles are drawn with the same models, and the parked instance is hidden while someone drives it.
  - A minimap and city-map marker for each player.
- **Shared world:**
  - The room clock replaces the local `game.t` / `game.day`.
  - Loot and barrels come from server events.
  - The quest stage is shared (talking to a survivor advances it for everyone).
  - Dying respawns you at the nearest teammate after 10 s instead of ending the game, and the run ends only when everyone is down.
- **Text chat:** Enter opens a chat box (game keys are blocked while typing). Messages fade from the log after 20 s, and a few quick phrases sit on number keys while the chat box is open.
- **Voice chat:**
  - WebRTC peer-to-peer audio, a full mesh for up to 8 players, with signalling over `rtc` messages. ICE servers come from `api/turn.js`: public STUN, plus a TURN relay when one is configured.
  - Push-to-talk on **B**, with an optional open-mic toggle. Microphone permission is requested only when the player first turns voice on.
  - Per-player mute, plus a speaking indicator over name tags.
  - Positional audio: a PannerNode at each remote player, so friends sound nearer or further.
  - Without a TURN relay configured, strict networks can't connect; voice then fails gracefully while text keeps working.
- **Offline:** single player must keep working exactly as now. All networking is skipped if no room is joined.


## As built (December 2026)

The protocol above was extended during implementation. `game/netroom.js` is the reference; `server/netroom.js` re-exports it.

- `room.loot` and `loot` events carry seconds left (`left`, 900 s), not timestamps; looting an empty crate gets a resync.
- `room` includes `chat`, the last 30 messages.
- `barrel` events carry `drop: [[x, z]…]`, barrels removed by the cap (4 per player, 32 per room), rounded to 0.1 m.
- New `shove { v: [[vehicle id, type, x, y, z, a, pitch, roll, moving]] }`: parked vehicles that this player's vehicle knocked, about 12 times a second while they slide and once at rest (at most 12 per message). Only the driver's game works out the push; the others show the poses with the same delay as the teammate's vehicle. The room keeps the last 400 and sends them in `room.veh` to late joiners.
- New `traf { v: [[n, type, x, z, heading, colour, knocked, (y, pitch, roll)]], f: frozen }`, host only, about 6 times a second: the moving traffic (`game/traffic.js`) within 300 m of the other players, at most 70 vehicles. The others show it. A client that knocks one reports it with `shove`, as vehicle id 500000 + n; those are relayed but not remembered.
- New `clock { clock: {t, day, rate} }` every 10 s and on day change; new `weather { rain, target, left, flood, did1 }`.
- The quest stage only moves forward (current or current + 1); otherwise `error` and a `quest` resync.
- `rtc` messages may be up to 16 KB (SDP); everything else 4 KB.
- Rate limits: chat burst 5 then 1/s, loot burst 6 then 1/s, barrels 0.5 s apart, `hello` within 20 s.
- `leave` also sends `left {id: you}` to the leaver. Player ids are server-assigned integers.
- Transports: `ws` (Node server, `/ws`) is tried first; without it the browser hosts over WebRTC (`p2p`, DataChannels `rel`, `pose`, `sig`), with signalling through `api/` on Vercel or `?signal=local` between tabs.
- ICE servers: `GET /api/turn` returns STUN, plus TURN from Cloudflare Realtime, Metered or fixed env credentials (README, *Relay for strict networks*). The client asks once per page and falls back to STUN only.
- Network blips: on `disconnected` or `failed`, the joiner restarts ICE. Renegotiation goes through the signalling mailbox while the link is down, and either side drops the peer after 15 to 16 s without recovery. `net.js` then rejoins.
- Hidden tabs: the room tick, pings, signalling polls and ICE timers run on `bgTimer` (signal.js, a dedicated worker's timers, which browsers don't slow in background tabs). While a co-op tab draws no frames, main.js steps `update()` and `coopFrame()` at 10 Hz without rendering.
- Interpolation delay adapts to jitter: 120 ms on a steady link, growing to as much as 450 ms when snapshots arrive late, then settling back over a few seconds.
