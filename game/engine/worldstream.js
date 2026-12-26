// Streaming world engine, main-thread side (docs/ENGINE.md). Fetches DKB1 building tiles around the player, has
// geom.worker.js build their geometry (WASM kernel, JS fallback), uploads at most a few meshes per frame, keeps a
// collision grid of the loaded buildings and answers spatial queries. three.js comes in through opts.THREE.
//
//   const world = createWorldStream({ THREE, scene, baseUrl: 'world/', manifest, materials: { wall: [m0, m1], shop, roof, ad } });
//   await world.ready(x, z);              // before the player spawns
//   world.update(x, z);                   // about every 0.3 s
//   world.collide(p, r); world.insideBuilding(x, z); world.nearBuildings(x, z, b => ...);
//
// Building records (nearBuildings callbacks, tile.buildings): { ring, pts (= ring), h, flags, storeys, id, variant,
// mosque, minx, maxx, minz, maxz, cx, cz, tile }. ring is a Float32Array of world x,z pairs, clockwise.
// variant: 0 normal, 1 unfinished (bare concrete top storeys), 2 collapsed (broken top, rubble; rubble is not solid).
import { createGeomHandler, loadKernel, tileBuildings } from './kernel.js';

const CELL = 25;
const k2 = (ix, iz) => (ix + 3000) * 8000 + (iz + 3000);
const GROUP_NAMES = ['wall0', 'wall1', 'shop', 'roof', 'ad'];

export function createWorldStream(opts) {
  const { THREE, scene, manifest } = opts;
  const baseUrl = opts.baseUrl ?? 'world/';
  const radius = opts.radius ?? 900, dropRadius = Math.max(opts.dropRadius ?? 1150, radius + 50);
  const maxWorkers = opts.maxWorkers ?? 4, uploadsPerFrame = opts.uploadsPerFrame ?? 2, maxFetches = opts.maxFetches ?? 6;
  const skipBuilding = opts.skipBuilding || null, variants = opts.variants !== false;
  const drawMeshes = opts.meshes !== false; // false: decode, collide and answer queries, but build no geometry (another module draws the buildings)
  const readyRadius = opts.readyRadius ?? 400;
  let mats = { wall: [...opts.materials.wall], shop: opts.materials.shop, roof: opts.materials.roof, ad: opts.materials.ad };
  const TS = manifest.tileSize || 500, [HX, HZ] = manifest.half;
  const tileUrl = (ix, iz) => baseUrl + manifest.buildings.replace('{ix}', ix).replace('{iz}', iz);

  // ---------------------------------------------------------------- tiles
  // state: idle -> fetching -> fetched -> working -> uploading -> built (or failed); dropping returns to idle
  const tiles = new Map(), active = new Set();
  let minTX = Infinity, maxTX = -Infinity, minTZ = Infinity, maxTZ = -Infinity;
  for (const [ix, iz, count, bytes] of manifest.tiles) {
    tiles.set(k2(ix, iz), { ix, iz, key: k2(ix, iz), count, bytes, state: 'idle', d: 0, buf: null, abort: null, worker: null, job: 0,
      tile: null, all: null, cells: null, meshes: [], pending: null, tris: 0, t0: 0, urgent: false, announced: false });
    minTX = Math.min(minTX, ix); maxTX = Math.max(maxTX, ix); minTZ = Math.min(minTZ, iz); maxTZ = Math.max(maxTZ, iz);
  }
  const rectDist = (e, x, z) => {
    const x0 = e.ix * TS, z0 = e.iz * TS;
    const dx = x < x0 ? x0 - x : x > x0 + TS ? x - x0 - TS : 0, dz = z < z0 ? z0 - z : z > z0 + TS ? z - z0 - TS : 0;
    return Math.hypot(dx, dz);
  };
  let px = 0, pz = 0, jobSeq = 1;
  const jobs = new Map(); // job id -> { e, kind, resolve? }

  // ---------------------------------------------------------------- stats
  const S = { meshes: 0, triangles: 0, wasm: false, kernelError: null, failed: 0, buildMs: [], workerMs: [], mainMs: [] };
  const avg = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
  const push = (a, v) => { a.push(v); if (a.length > 32) a.shift(); };

  // ---------------------------------------------------------------- workers (or inline)
  const pool = [];
  const nWorkers = Math.max(1, Math.min(maxWorkers, ((globalThis.navigator && navigator.hardwareConcurrency) || 2) - 1));
  const useWorkers = opts.inline !== true && typeof Worker === 'function';
  const onReply = (w, m) => {
    if (m.type === 'ready') { w.ready = true; w.wasm = m.wasm; S.wasm = pool.some(p => p.wasm); if (m.error) S.kernelError = m.error; pump(); return; }
    handleReply(w, m);
  };
  if (useWorkers) {
    for (let i = 0; i < nWorkers; i++) {
      const w = { busy: 0, ready: false, wasm: false, port: new Worker(new URL('./geom.worker.js', import.meta.url), { type: 'module' }) };
      w.port.onmessage = e => onReply(w, e.data);
      w.port.onerror = e => { console.error('[worldstream] worker error', e.message || e); };
      pool.push(w);
    }
  } else { // same protocol on the main thread, for environments without module workers (and the node tests)
    const w = { busy: 0, ready: false, wasm: false, port: null };
    const wasmUrl = opts.wasmUrl ?? new URL('./wasm/kernels.wasm', import.meta.url);
    loadKernel(wasmUrl).then(({ kernel, error }) => {
      const handle = createGeomHandler(kernel);
      w.port = { postMessage: m => queueMicrotask(() => { const out = handle(m); if (out) onReply(w, out.msg); }), terminate() {} };
      onReply(w, { type: 'ready', wasm: kernel.wasm, error });
    });
    pool.push(w);
  }
  const freeWorker = () => pool.find(w => w.ready && !w.busy);
  const send = (w, m, transfer) => w.port.postMessage(m, transfer);

  // ---------------------------------------------------------------- scheduling
  function update(x, z) {
    px = x; pz = z;
    const r = Math.ceil(radius / TS) + 1, cx = Math.floor(x / TS), cz = Math.floor(z / TS);
    for (let ix = Math.max(minTX, cx - r); ix <= Math.min(maxTX, cx + r); ix++) for (let iz = Math.max(minTZ, cz - r); iz <= Math.min(maxTZ, cz + r); iz++) {
      const e = tiles.get(k2(ix, iz)); if (!e) continue;
      e.d = rectDist(e, x, z);
      if (e.d < radius && e.state === 'idle') { e.state = 'queued'; e.t0 = performance.now(); active.add(e); }
    }
    for (const e of active) { e.d = rectDist(e, x, z); if (e.d > dropRadius) dropTile(e); }
    pump();
  }
  function pump() {
    // fetches, nearest first
    let fetching = 0; for (const e of active) if (e.state === 'fetching') fetching++;
    if (fetching < maxFetches) {
      const q = [...active].filter(e => e.state === 'queued').sort((a, b) => (b.urgent - a.urgent) || a.d - b.d);
      for (const e of q) { if (fetching >= maxFetches) break; startFetch(e); fetching++; }
    }
    // ring jobs first (cheap, the map is waiting), then tiles nearest first
    for (let w = freeWorker(); w && ringQueue.length; w = freeWorker()) startRings(w, ringQueue.shift());
    let w = freeWorker();
    if (w) {
      const q = [...active].filter(e => e.state === 'fetched').sort((a, b) => (b.urgent - a.urgent) || a.d - b.d);
      for (const e of q) { if (!w) break; startWork(w, e); w = freeWorker(); }
    }
  }
  function startFetch(e) {
    e.state = 'fetching';
    const ac = typeof AbortController === 'function' ? new AbortController() : null; e.abort = ac;
    fetch(tileUrl(e.ix, e.iz), ac ? { signal: ac.signal } : undefined)
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
      .then(buf => { if (e.state !== 'fetching' || e.abort !== ac) return; e.abort = null; e.buf = buf; e.state = 'fetched'; pump(); })
      .catch(err => {
        if (e.state !== 'fetching' || e.abort !== ac) return;
        e.abort = null; console.warn(`[worldstream] tile ${e.ix},${e.iz}: ${err.message || err}`);
        failTile(e); pump();
      });
  }
  function startWork(w, e) {
    const id = jobSeq++;
    e.state = 'working'; e.job = id; e.worker = w; w.busy = id;
    jobs.set(id, { e, kind: 'tile' });
    const buf = e.buf; e.buf = null;
    send(w, { type: 'tile', id, buf, variants, phase: skipBuilding || !drawMeshes ? 'collide' : 'all' }, [buf]);
  }
  function handleReply(w, m) {
    const j = jobs.get(m.id);
    if (m.type === 'rings') { w.busy = 0; jobs.delete(m.id); finishRings(j, m); pump(); return; }
    if (!j) { w.busy = 0; pump(); return; }
    const e = j.e, stale = e.job !== m.id || (e.state !== 'working' && e.state !== 'meshing');
    if (m.error) {
      jobs.delete(m.id); w.busy = 0;
      if (!stale) { console.warn(`[worldstream] tile ${e.ix},${e.iz}: ${m.error}`); failTile(e); }
      pump(); return;
    }
    if (m.type === 'tile') {
      if (m.groups) push(S.workerMs, m.ms); else j.ms = m.ms;
      if (stale) { jobs.delete(m.id); if (!m.groups) send(w, { type: 'drop', id: m.id }); w.busy = 0; pump(); return; }
      const t0 = performance.now();
      const all = tileBuildings(m.res);
      const tile = { ix: e.ix, iz: e.iz, buildings: null };
      let mask = null;
      if (skipBuilding) {
        mask = new Uint8Array(all.length);
        all.forEach((b, i) => { if (skipBuilding(b.ring, b.h, b.id, b.flags)) mask[i] = 1; });
      }
      for (const b of all) { b.pts = b.ring; b.mosque = (b.flags & 1) === 1; b.tile = tile; b.q = 0; }
      tile.buildings = mask ? all.filter((b, i) => !mask[i]) : all;
      e.tile = tile; e.all = all;
      addToGrid(e, m.grid, all, mask);
      push(S.mainMs, performance.now() - t0);
      if (m.groups) { jobs.delete(m.id); w.busy = 0; queueUpload(e, m.groups, m.roofTris); }
      else if (!drawMeshes) { jobs.delete(m.id); w.busy = 0; send(w, { type: 'drop', id: m.id }); finishTile(e); }
      else { e.state = 'meshing'; send(w, { type: 'mesh', id: m.id, mask }, mask ? [mask.buffer] : []); }
      pump(); return;
    }
    if (m.type === 'mesh') {
      jobs.delete(m.id); w.busy = 0;
      push(S.workerMs, (j.ms || 0) + m.ms);
      if (!stale) queueUpload(e, m.groups, m.roofTris);
      pump();
    }
  }

  // ---------------------------------------------------------------- collision grid
  const grid = new Map();
  function addToGrid(e, g, all, mask) {
    const cells = [];
    for (let c = 0; c < g.start.length - 1; c++) {
      const key = k2(g.keys[c * 2], g.keys[c * 2 + 1]);
      let list = null;
      for (let i = g.start[c]; i < g.start[c + 1]; i++) {
        const b = g.items[i]; if (mask && mask[b]) continue;
        if (!list) { list = grid.get(key); if (!list) grid.set(key, list = []); cells.push(key); }
        list.push(all[b]);
      }
    }
    e.cells = cells;
  }
  function removeFromGrid(e) {
    if (!e.cells) return;
    const t = e.tile;
    for (const key of e.cells) {
      const list = grid.get(key); if (!list) continue;
      let n = 0; for (let i = 0; i < list.length; i++) if (list[i].tile !== t) list[n++] = list[i];
      list.length = n; if (!n) grid.delete(key);
    }
    e.cells = null;
  }
  let stamp = 0;
  function nearBuildings(x, z, cb) {
    stamp++;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const list = grid.get(k2(cx + a, cz + b)); if (!list) continue;
      for (let i = 0; i < list.length; i++) { const o = list[i]; if (o.q === stamp) continue; o.q = stamp; cb(o); }
    }
  }
  function inPoly(x, z, pts) {
    let ins = false;
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
      const xi = pts[i], zi = pts[i + 1], xj = pts[j], zj = pts[j + 1];
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins;
    }
    return ins;
  }
  function insideBuilding(x, z) {
    let hit = false;
    nearBuildings(x, z, b => { if (!hit && x > b.minx && x < b.maxx && z > b.minz && z < b.maxz && inPoly(x, z, b.ring)) hit = true; });
    return hit;
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function collide(p, r) {
    for (let it = 0; it < 2; it++) nearBuildings(p.x, p.z, b => {
      if (p.x < b.minx - r || p.x > b.maxx + r || p.z < b.minz - r || p.z > b.maxz + r) return;
      const pts = b.ring; let best = 1e18, bx = 0, bz = 0;
      for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
        const ax = pts[j], az = pts[j + 1], ex = pts[i] - ax, ez = pts[i + 1] - az;
        const t = clamp(((p.x - ax) * ex + (p.z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
        const qx = ax + ex * t, qz = az + ez * t, d = (p.x - qx) ** 2 + (p.z - qz) ** 2;
        if (d < best) { best = d; bx = qx; bz = qz; }
      }
      const d = Math.sqrt(best) || 1e-4;
      if (inPoly(p.x, p.z, pts)) { p.x = bx - (p.x - bx) / d * r; p.z = bz - (p.z - bz) / d * r; }
      else if (d < r) { p.x = bx + (p.x - bx) / d * r; p.z = bz + (p.z - bz) / d * r; }
    });
    p.x = clamp(p.x, -HX, HX); p.z = clamp(p.z, -HZ, HZ);
  }
  function buildingsInRect(minx, minz, maxx, maxz, cb) {
    for (const e of active) {
      if (!e.tile || e.state === 'failed') continue;
      const x0 = e.ix * TS, z0 = e.iz * TS;
      if (x0 > maxx + 200 || x0 + TS < minx - 200 || z0 > maxz + 200 || z0 + TS < minz - 200) continue; // buildings overhang their tile
      for (const b of e.tile.buildings) if (b.maxx >= minx && b.minx <= maxx && b.maxz >= minz && b.minz <= maxz) cb(b.ring, b.h, b.flags, b.id, b);
    }
  }

  // ---------------------------------------------------------------- mesh upload, a few per frame
  const uploads = [];
  let rafOn = false;
  const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : f => setTimeout(() => f(performance.now()), 16);
  function queueUpload(e, groups, roofTris) {
    e.state = 'uploading';
    e.pending = groups.filter(g => g.count > 0);
    if (e.urgent) { while (e.pending.length) uploadOne(e); finishTile(e); return; }
    uploads.push(e);
    if (!rafOn) { rafOn = true; raf(frame); }
  }
  function frame() {
    let budget = uploadsPerFrame;
    while (budget > 0 && uploads.length) {
      let bi = 0; for (let i = 1; i < uploads.length; i++) if (uploads[i].d < uploads[bi].d) bi = i;
      const e = uploads[bi];
      if (e.state !== 'uploading') { uploads.splice(bi, 1); continue; }
      if (e.pending.length) { uploadOne(e); budget--; }
      if (!e.pending.length) { uploads.splice(bi, 1); finishTile(e); }
    }
    if (uploads.length) raf(frame); else rafOn = false;
  }
  function materialFor(name) { return name === 'wall0' ? mats.wall[0] : name === 'wall1' ? mats.wall[1] : mats[name]; }
  function uploadOne(e) {
    const gr = e.pending.shift(), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(gr.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(gr.normal, 3));
    if (gr.uv) g.setAttribute('uv', new THREE.BufferAttribute(gr.uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(gr.color, 3));
    const b = gr.bounds;
    g.boundingBox = new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5]));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, materialFor(gr.name));
    m.name = `bld ${e.ix},${e.iz} ${gr.name}`;
    m.castShadow = m.receiveShadow = true;
    m.matrixAutoUpdate = false; m.updateMatrix();
    m.userData.group = gr.name;
    if (gr.name === 'wall0' || gr.name === 'wall1') m.userData.wall = gr.name === 'wall0' ? 0 : 1;
    e.meshes.push(m); e.tris += gr.count / 3;
    S.meshes++; S.triangles += gr.count / 3;
    scene.add(m);
  }
  function finishTile(e) {
    e.state = 'built'; e.pending = null; e.urgent = false;
    push(S.buildMs, performance.now() - e.t0);
    e.announced = true;
    for (const cb of loadedCbs) try { cb(e.tile); } catch (err) { console.error(err); }
    checkReady();
  }
  function failTile(e) {
    S.failed++; e.state = 'failed'; e.urgent = false;
    if (e.worker && e.worker.busy === e.job) e.worker.busy = 0;
    checkReady();
  }
  function dropTile(e) {
    if (e.abort) { e.abort.abort(); e.abort = null; }
    if (e.state === 'meshing' && e.worker) send(e.worker, { type: 'drop', id: e.job });
    for (const m of e.meshes) { scene.remove(m); m.geometry.dispose(); S.meshes--; }
    S.triangles -= e.tris;
    removeFromGrid(e);
    const wasAnnounced = e.announced, tile = e.tile;
    Object.assign(e, { state: 'idle', buf: null, meshes: [], pending: null, tris: 0, tile: null, all: null, urgent: false, announced: false, job: 0 });
    active.delete(e);
    if (wasAnnounced) for (const cb of unloadedCbs) try { cb(tile); } catch (err) { console.error(err); }
  }

  // ---------------------------------------------------------------- ready()
  const waiters = [];
  function tilesAround(x, z, r) {
    const out = [], n = Math.ceil(r / TS) + 1, cx = Math.floor(x / TS), cz = Math.floor(z / TS);
    for (let ix = cx - n; ix <= cx + n; ix++) for (let iz = cz - n; iz <= cz + n; iz++) { const e = tiles.get(k2(ix, iz)); if (e && rectDist(e, x, z) <= r) out.push(e); }
    return out;
  }
  const done = e => e.state === 'built' || e.state === 'failed';
  function checkReady() {
    for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i].list.every(done)) { waiters[i].resolve(); waiters.splice(i, 1); }
  }
  function ready(x, z) {
    const list = tilesAround(x, z, readyRadius);
    for (const e of list) e.urgent = true;
    update(x, z);
    for (const e of list) if (e.state === 'uploading') { while (e.pending.length) uploadOne(e); const i = uploads.indexOf(e); if (i >= 0) uploads.splice(i, 1); finishTile(e); }
    return new Promise(resolve => { waiters.push({ list, resolve }); checkReady(); });
  }
  /** True when every tile that could hold a building within r m of (x, z) is built (buildings overhang tiles by up to ~150 m). */
  function covered(x, z, r = 0) { return tilesAround(x, z, r + 150).every(done); }

  // ---------------------------------------------------------------- fetchTileRings (decode only)
  const ringQueue = [], ringCache = new Map();
  function fetchTileRings(ix, iz) {
    const e = tiles.get(k2(ix, iz));
    if (!e) return Promise.resolve([]);
    if (e.all && (e.state === 'uploading' || e.state === 'built' || e.state === 'meshing')) return Promise.resolve(e.all.map(plainRec));
    const key = e.key;
    if (ringCache.has(key)) { const p = ringCache.get(key); ringCache.delete(key); ringCache.set(key, p); return p; }
    const p = fetch(tileUrl(ix, iz)).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
      .then(buf => new Promise((resolve, reject) => { ringQueue.push({ buf, resolve, reject }); pump(); }));
    p.catch(() => ringCache.delete(key));
    ringCache.set(key, p);
    while (ringCache.size > 64) ringCache.delete(ringCache.keys().next().value);
    return p;
  }
  const plainRec = b => ({ ring: b.ring, h: b.h, flags: b.flags, storeys: b.storeys, id: b.id, variant: b.variant, minx: b.minx, maxx: b.maxx, minz: b.minz, maxz: b.maxz, cx: b.cx, cz: b.cz });
  function startRings(w, r) {
    const id = jobSeq++; w.busy = id;
    jobs.set(id, { kind: 'rings', resolve: r.resolve, reject: r.reject });
    send(w, { type: 'rings', id, buf: r.buf, variants }, [r.buf]);
  }
  function finishRings(j, m) {
    if (!j) return;
    if (m.error) j.reject(new Error(m.error)); else j.resolve(tileBuildings(m.res));
  }

  // ---------------------------------------------------------------- events, stats, materials
  const loadedCbs = new Set(), unloadedCbs = new Set();
  function stats() {
    let loaded = 0, pending = 0;
    for (const e of active) { if (e.state === 'built') loaded++; else if (e.state !== 'failed') pending++; }
    return {
      loaded, pending, meshes: S.meshes, triangles: S.triangles, avgBuildMs: Math.round(avg(S.buildMs) * 10) / 10,
      workerMs: Math.round(avg(S.workerMs) * 100) / 100, wasm: S.wasm,
      workers: pool.length, inline: !useWorkers, uploadQueue: uploads.length, failed: S.failed, mainMs: Math.round(avg(S.mainMs) * 100) / 100,
      kernelError: S.kernelError,
    };
  }
  function setMaterials(m) {
    if (m.wall) mats.wall = [...m.wall];
    for (const k of ['shop', 'roof', 'ad']) if (m[k]) mats[k] = m[k];
    for (const e of active) for (const mesh of e.meshes) mesh.material = materialFor(mesh.userData.group);
  }
  function dispose() {
    for (const e of [...active]) dropTile(e);
    for (const w of pool) w.port && w.port.terminate && w.port.terminate();
    pool.length = 0;
  }
  return {
    update, ready, insideBuilding, collide, nearBuildings, buildingsInRect, fetchTileRings,
    onTileLoaded(cb) { loadedCbs.add(cb); return () => loadedCbs.delete(cb); },
    onTileUnloaded(cb) { unloadedCbs.add(cb); return () => unloadedCbs.delete(cb); },
    stats,
    // extras beyond ENGINE.md
    covered, setMaterials, dispose,
    loadedTiles: () => [...active].filter(e => e.state === 'built').map(e => e.tile),
    manifest, tileSize: TS, groups: GROUP_NAMES,
  };
}
