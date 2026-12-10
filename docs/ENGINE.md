# Engine v2: streaming all of Dhaka (JavaScript + WebAssembly + Web Workers)

Goal: play across the full city (about 300 km², 600k–1M buildings) without loading it all at once. Static data that is cheap and needed globally (roads, water, parks, rail, metro, labels, POIs, road names) loads once. Buildings stream in square tiles around the player. Geometry is built off the main thread in Web Workers by a WebAssembly kernel written in AssemblyScript.

Read `docs/MODULES.md` first: world conventions, road data format and the performance budget all still apply.

## Coordinates (unchanged)

- Same projection as today, so saves and the survivors' spots stay valid: `LAT0 = 23.750`, `LON0 = 90.398`, `x = (lon - LON0) * cos(LAT0) * 111320`, `z = -(lat - LAT0) * 110540`. Metres; `x` east, `z` south.
- `half = [HX, HZ]` is now the max absolute extent of the data, which makes the bounds symmetric. Code that clamps to ±HX/±HZ keeps working.

## Files (output of `tools/build_world.py`, served from `game/world/`)

### `world/manifest.json`
```json
{ "version": 2, "attribution": "...", "bbox": [S, W, N, E], "half": [HX, HZ],
  "tileSize": 500, "tiles": [[ix, iz, buildingCount, byteSize], ...],
  "base": "base.json", "buildings": "b/{ix}_{iz}.bin" }
```
A building tile `(ix, iz)` covers `x ∈ [ix*500, ix*500+500)`, `z ∈ [iz*500, iz*500+500)`. A building belongs to the tile containing its **centroid**, though its polygon may extend past the tile's edge.

### `world/base.json`
Everything that `game/dhaka.json` has today **except** `buildings` and `mosques`, with identical field formats:
`roads, roadInfo, roadNames, roadH, water, green, rail, metro, metroStations, pois, labels, spots, half, bbox, attribution`, plus `"world": true`.

### `world/b/{ix}_{iz}.bin`: building tile, little-endian binary

| Offset | Type | Meaning |
|---|---|---|
| 0 | 4 bytes | magic `DKB1` |
| 4 | u32 | building count `n` |
| 8 | f32, f32 | tile origin `x0 = ix*500`, `z0 = iz*500` |
| 16 | … | `n` building records, back to back |

Each building record:

| Type | Meaning |
|---|---|
| u16 | height in decimetres |
| u8 | flags: bit 0 mosque, bit 1 one-storey shed/kiosk (no shopfront) |
| u8 | storeys hint (0 if unknown) |
| u32 | stable id: crc32 of the OSM way id, used for deterministic colours and choices |
| u16 | vertex count `k` (3..4096), ring without the closing duplicate, **clockwise in x/z** (signed area ≤ 0 with the shoelace formula `Σ (x_i z_{i+1} − x_{i+1} z_i)`) |
| k × (i16, i16) | vertex `(dx, dz)` in **decimetres** relative to `(x0, z0)`: `x = x0 + dx/10`, `z = z0 + dz/10` |

There is no padding, so records are read sequentially.

## Engine modules (`game/engine/`)

- `worldstream.js`: main-thread API (below). It fetches tile files, hands them to workers, receives geometry buffers and collision data, creates meshes and answers spatial queries.
- `geom.worker.js`: a module worker. It decodes a tile, calls the WASM kernel to triangulate roofs and build every wall, shopfront, parapet, rooftop room or tank, mosque dome or minaret and billboard quad, and returns transferable typed arrays grouped by material.
- `wasm/`: an AssemblyScript project (`package.json` with an `asbuild` script). Source is in `wasm/assembly/`; the compiled `.wasm` goes to `wasm/build/kernels.wasm`, and that `.wasm` is committed so the game never needs npm at runtime. `geom.worker.js` must fall back to a plain-JS kernel if the WASM can't be instantiated.

Workers can't use import maps, so `geom.worker.js` must not import `three`. It produces raw arrays only.

## `createWorldStream(opts)` → API

`opts = { THREE, scene, baseUrl: 'world/', manifest, materials: { wall: [m0, m1], shop, roof, ad }, skipBuilding?: (ring: Float32Array, h: number) => boolean, radius = 900, dropRadius = 1150, maxWorkers = 4 }`

Returns:
- `update(x, z)`: call about every 0.3 s. It requests tiles within `radius` (nearest first), keeps at most 2 meshes' worth of GPU upload per frame, and frees tiles beyond `dropRadius` (geometry disposed, collision data dropped).
- `ready(x, z)`: a Promise resolving once every tile within 400 m of (x, z) is built, used before the player spawns.
- `insideBuilding(x, z)`, `collide(p, r)` (same semantics as today's main.js functions: push a circle `{x, z}` out of footprints), `nearBuildings(x, z, cb)`: answer only for **loaded** tiles, and return false or do nothing elsewhere.
- `buildingsInRect(minx, minz, maxx, maxz, cb(ring: Float32Array, h, flags, id))`: loaded tiles only, for the city map.
- `fetchTileRings(ix, iz) → Promise<[{ ring, h, flags, id }]>`: decode only, no meshes, for the city map at high zoom far from the player.
- `onTileLoaded(cb(tile))`, `onTileUnloaded(cb(tile))`. `tile = { ix, iz, buildings: [{ ring, h, flags, id, minx, maxx, minz, maxz, cx, cz }] }`.
- `stats()`: `{ loaded, pending, meshes, triangles, avgBuildMs, workerMs, wasm: bool }`.

The visual result must match today's `buildTile()` in `game/main.js` (walls with the window texture UVs, the shopfront band, fake ambient-occlusion shading, parapets, rooftop stair rooms and black tanks, mosque domes and minarets, rooftop billboards). Building colours come from the stable `id` instead of the array index.
