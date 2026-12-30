// monuments.js: Dhaka's monuments and roundabouts as GLB models (assets/monuments/), set on the game's half-size city.
// Batch 1: Central Shaheed Minar, July Memorial (Shahbagh), the Kawran Bazar fountain, Shapla Chattar, Doyel Chattar, TSC.
// Batch 2: Curzon Hall, Three Leaders' Mausoleum, Dhaka Gate, July Monument (Osmani Udyan), Golap Shah Mazar, Zero Point, Kadam Fountain.
// Batch 3: Jatiya Sangsad Bhaban, Ahsan Manzil, Swadhinata Stambha, Rayer Bazar memorial, Balaka Chattar, Mirpur 10.
// Airport: Hazrat Shahjalal International Airport: Terminals 1 and 2 (walk-in arrivals hall), Terminal 3 (walk-in arrivals and departures), control tower,
//          domestic terminal, hangar, the airfield with runway 14/32, parked aircraft (invented airlines) and ground vehicles.
// Batch 4: Mirpur memorial, Bahadur Shah Park, Eight Pillars (Palashi), Khamarbari, Gulshan 2, Arts Building, the Open Window (Rokeya Hall), Fuller Road.
//
//   const monuments = await createMonuments({ THREE, scene, loader: new GLTFLoader() });
//   monuments.skipRing(ring)          true for the OpenStreetMap outline a monument replaces (worldstream skipBuilding)
//   monuments.addColliders(phys, ai)  fixed boxes for the physics; walls, posts and basins for the Nishi's navmesh
//   monuments.blocks(x, z, m = 0)     true on a monument's own ground: no trees, poles, crates or parked things there
//   monuments.solid(x, z, m = 0)      the same, but false on open ground one may stand on (halls, aprons, the runway): for spawn points
//   monuments.heightAt(x, z, y = 0)   its floor under (x, z), at most 1 m above y (steps), else 0: feet of AI agents
//   monuments.update(x, z, R, night, day)  every ~0.3 s: loads and shows what is within R (the light model beyond 90 m, further for the big ones);
//                                     night 0..1 lights the two July monuments' lettering, the glass tower and the Gulshan roses from inside
//   monuments.tick(dt, power)         every frame: the fountains run only while the city has power
//   clearAirportBridges(M)            once, before roads.js: the map's boarding bridges, which Terminal 3's model brings itself
//   monuments.indoors(x, y, z)        true under the roofs of the airport: no rain there
//   monuments.places                  goto targets, like landmarks.js: [{ keys, x, z, name: [en, bn] }]
// Local frames map like landmarks.js: local (u, v) -> (x + u cos a + v sin a, z - u sin a + v cos a) = rotation.y = a.
const NEAR = 90, HYST = 8, PRELOAD = 160;

// The map draws Terminal 3's boarding bridges as footbridges hanging in the air; the model has its own. Drop their heights,
// so roads.js leaves them out like those of Terminal 1.
export function clearAirportBridges(M) {
  const c = -0.588, s = 0.809; let n = 0;
  M.roads.forEach((r, i) => {
    if (M.roadInfo[i][0] !== 7 || !M.roadH[i]) return;
    for (let k = 1; k < r.length; k += 2) { const x = r[k] - 690, z = r[k + 1] + 5135, u = x * c - z * s, v = x * s + z * c; if (u > -240 && u < 260 && v > -110 && v < 20) { M.roadH[i] = 0; n++; return; } }
  });
  return n;
}

export async function createMonuments({ THREE, scene, loader, base = 'assets/monuments/', water = null, bump = null, pbr = null, createCanvas = () => document.createElement('canvas') }) { // water: water.js material for the basins
  let list = [];
  try { list = await (await fetch(base + 'monuments.json')).json(); } catch (e) { console.warn('monuments: no data', e); }
  for (const m of list) { m.c = Math.cos(m.a); m.s = Math.sin(m.a); m.full = m.lod = null; m.state = 0; m.near = false; }
  const W = (m, u, v) => ({ x: m.x + u * m.c + v * m.s, z: m.z - u * m.s + v * m.c });
  const toU = (m, x, z) => (x - m.x) * m.c - (z - m.z) * m.s, toV = (m, x, z) => (x - m.x) * m.s + (z - m.z) * m.c;

  // falling water: soft streaks sliding down the jets (the tubes' v runs along the stream, in metres)
  const cv = createCanvas(); cv.width = 32; cv.height = 128; const t = cv.getContext('2d');
  t.fillStyle = '#777'; t.fillRect(0, 0, 32, 128);
  for (let i = 0; i < 46; i++) { const h = 10 + (i * 37) % 40, y = (i * 53) % 128, g = 120 + (i * 71) % 135; t.fillStyle = `rgba(${g},${g},${g},.6)`; t.fillRect((i * 11) % 32, y, 2 + i % 3, h); t.fillRect((i * 11) % 32, y - 128, 2 + i % 3, h); }
  const flow = new THREE.CanvasTexture(cv); flow.wrapS = flow.wrapT = THREE.RepeatWrapping;
  const jetMat = new THREE.MeshStandardMaterial({ color: 0xe6f4f7, roughness: 0.2, transparent: true, opacity: 0.62, alphaMap: flow, depthWrite: false, side: THREE.DoubleSide });
  const jets = [], glow = [], lamps = []; let powered = false, dark = 0;

  const FLAT = { Alpona: 2, Compass: 2, AirPaint: 3, AirYellow: 3, AirRed: 3, Apron: 1, Tarmac: 1, LotPave: 1, AirGrass: 1 }, flat = n => FLAT[n] || 0; // paint and paving on the ground
  const LAMP = { AirLight: [0.9, 1.2], Fids: [0.8, 1], AirSigns: [0.25, 0.9], AirGlass: [0, 0.55] }; // the airport's lights by day and by night, while the city has power
  const DIM = { AirWhite: 0.5, Terrazzo: 0.31, Apron: 0.5, LotPave: 0.5, Tarmac: 0.6, AirPaint: 0.6 }; // big pale surfaces
  function dress(root, near) {
    const seen = new Set();
    root.traverse(o => {
      if (!o.isMesh) return;
      const n = o.material.name;
      o.castShadow = near && n !== 'Water' && n !== 'Jets' && n !== 'Flame' && n !== 'HallGlass' && !flat(n); o.receiveShadow = n !== 'Jets';
      if (n === 'Jets') { o.material = jetMat; o.visible = powered; o.renderOrder = 2; jets.push(o); }
      if (n === 'HallGlass') { o.material.depthWrite = false; o.renderOrder = 1; }
      if (n === 'Water') { o.renderOrder = 1; if (water) { o.material = water; return; } o.material.depthWrite = false; }
      if (flat(n)) { o.material.polygonOffset = true; o.material.polygonOffsetFactor = o.material.polygonOffsetUnits = -flat(n); if (flat(n) > 1) { o.material.depthWrite = false; o.renderOrder = 1; } }
      if (LAMP[n]) { o.material.emissiveIntensity = 0; lamps.push(o.material); }
      if (n === 'July' || n === 'Names' || n === 'Tower' || n === 'RoseGlass') { o.material.emissiveIntensity = 0; o.material.userData.glow = n === 'RoseGlass' ? 0.5 : 1.3; glow.push(o.material); }
      if (!seen.has(o.material)) { seen.add(o.material); if (pbr && near) pbr.auto(o.material); if (bump && near) bump(o.material); o.material.envMapIntensity = 0.45; if (o.material !== jetMat) { o.material.color.multiplyScalar(DIM[n] || 0.72); paints.set(o.material, o.material.color.clone()); if (lit >= 0) shadeOne(o.material, paints.get(o.material)); } } // tuned to the game's bright sun and sky
    });
    return root;
  }
  const files = new Map(); // a model that stands in several places (aircraft, ground vehicles) is loaded once and shares its geometry
  function open(f, near) {
    let e = files.get(f); if (!e) files.set(f, e = { n: 0, p: loader.loadAsync(base + f).then(g => dress(g.scene, near)) });
    return e.p.then(o => (e.n++ ? o.clone() : o));
  }
  function load(m) {
    m.state = 1; const id = m.glb || m.id;
    const get = (f, near) => open(f, near).then(r => {
       r.name = 'monument-' + f; r.position.set(m.x, 0, m.z); r.rotation.y = m.a; r.visible = false;
      r.updateMatrixWorld(true); r.traverse(o => { o.matrixAutoUpdate = false; o.matrixWorldAutoUpdate = false; }); scene.add(r); return r;
    });
    Promise.all([get(id + '.glb', true), get(id + '_lod.glb', false)])
      .then(([a, b]) => { m.full = a; m.lod = b; m.state = 2; show(m); })
      .catch(e => { m.state = 3; console.warn('monuments: ' + m.id + ' did not load', e); });
  }
  function show(m) {
    if (m.state !== 2) return;
    m.full.visible = !!m.on && m.near; m.lod.visible = !!m.on && !m.near;
  }
  let lit = -1; const paints = new Map(); // material -> its own colour: like roadsidebuildings.js, walls darken with the sky (a pale wall must not glow at night)
  function update(x, z, R, night, day = 1) {
    if (Math.abs(day - lit) > 0.015) { lit = day; shade(); }
    for (const m of list) {
      const d = Math.hypot(m.x - x, m.z - z);
      if (m.state === 0 && d < R + PRELOAD + m.r) load(m);
      const big = Math.max(0, m.r - 20); // the parliament and the palaces reach far beyond their middle
      m.on = d < R + 40 + big; m.near = d < NEAR + big + (m.near ? HYST : 0); show(m);
    }
    for (const g of glow) g.emissiveIntensity = night > 0.25 ? g.userData.glow * night : 0;
    dark = night; light();
  }
  function shadeOne(m, c) { const k = 0.45 + 0.55 * lit; m.color.copy(c).multiplyScalar(k); m.envMapIntensity = 0.07 + 0.38 * lit; }
  function shade() { for (const [m, c] of paints) shadeOne(m, c); }
  function light() { for (const g of lamps) { const [d, n] = LAMP[g.name]; g.emissiveIntensity = powered ? d + (n - d) * Math.min(1, dark * 1.4) : 0; } }
  function tick(dt, power) {
    if (power !== powered) { powered = power; for (const j of jets) j.visible = power; light(); }
    if (powered) flow.offset.y = (flow.offset.y - dt * 2.6) % 1;
  }

  // ---------------------------------------------------------------- ground: where a monument stands
  // m.pads, topmost first: a circle { r, h } or an outline { p: [[u, v], ..], h | steps } in the monument's own frame
  function inPoly(P, u, v, m = 0) { // inside, or within m of the edge
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [a, b] = P[j], [p, q] = P[i];
      if ((q > v) !== (b > v) && u < (a - p) * (v - q) / (b - q) + p) c = !c;
      if (m > 0) { const dx = p - a, dy = q - b, t = Math.max(0, Math.min(1, ((u - a) * dx + (v - b) * dy) / (dx * dx + dy * dy))); if (Math.hypot(u - a - t * dx, v - b - t * dy) < m) return true; }
    }
    return c;
  }
  // soft: open ground; up: an upper floor over a lower one, left to the physics (the Nishi stay on the ground floor)
  function pad(m, x, z, k = 0, hard = false, floor = false) { // the topmost pad at (x, z), widened by k
    const d = Math.hypot(m.x - x, m.z - z); if (d > m.r + k) return null;
    for (const p of m.pads) if (!(hard && p.soft) && !(floor && p.up)) if (p.p ? inPoly(p.p, toU(m, x, z), toV(m, x, z), k) : d <= p.r + k) return p;
    return null;
  }
  function blocks(x, z, k = 0) { for (const m of list) if (pad(m, x, z, k)) return true; return false; }
  function solid(x, z, k = 0) { for (const m of list) if (pad(m, x, z, k, true)) return true; return false; }
  function heightAt(x, z, y = 0) {
    for (const m of list) {
      if (m.id === 'airfield') continue; // level ground under everything else at the airport
      const p = pad(m, x, z, 0, false, true); if (!p || (!p.h && !p.steps)) continue;
      let h = p.h || 0;
      if (p.steps) {
        const v = toV(m, x, z); let from = 1e9, prev = 0; // steps: [v, height] flat down to v, or [v, height, tread] a flight that ends at v
        for (const [to, q, tread] of p.steps) { if (v >= to) { h = tread ? prev + (q - prev) * Math.ceil((from - v) / tread) / Math.round((from - to) / tread) : q; break; } from = to; prev = q; }
      }
      return h < y + 1 ? h : 0;
    }
    return 0;
  }
  function indoors(x, y, z) { // under one of the big roofs (m.cover: [u0, v0, u1, v1, underside])
    for (const m of list) if (m.cover && Math.hypot(m.x - x, m.z - z) < m.r) { const u = toU(m, x, z), v = toV(m, x, z); for (const c of m.cover) if (u > c[0] && u < c[2] && v > c[1] && v < c[3] && y < c[4]) return true; }
    return false;
  }
  function skipRing(ring) {
    const n = ring.length / 2; let x = 0, z = 0; for (let k = 0; k < n; k++) { x += ring[2 * k] / n; z += ring[2 * k + 1] / n; }
    if (!list.some(m => Math.hypot(m.x - x, m.z - z) < m.r + 30)) return false;
    if (blocks(x, z)) return true;
    if (n === 4 && list.some(m => m.open && m.open.some(([a, b, r]) => Math.hypot(a - x, b - z) < r))) return true; // the forecourt stays open to the road
    if (n === 4) for (let k = 0; k < 4; k++) { // a roadside building (world/rb): no corner or side of it may stand in a monument
      const a = ring[2 * k], b = ring[2 * k + 1], c = ring[(2 * k + 2) % 8], d = ring[(2 * k + 3) % 8];
      for (let q = 0; q < 1; q += 0.125) if (blocks(a + (c - a) * q, b + (d - b) * q)) return true;
    }
    return false;
  }
  function addColliders(phys, ai) {
    for (const m of list) {
      const obstacles = [];
      m.boxes.forEach((b, k) => {
        const [cu, cy, cv, hu, hy, hv, a] = b, w = W(m, cu, cv), A = m.a + a; phys.addBox('monument-' + m.id + k, w.x, cy, w.z, hu, hy, hv, A);
        if (m.nx) return; // its outlines for the navmesh are all in m.nav
        const thin = Math.min(hu, hv), wide = Math.max(hu, hv), top = cy + hy;
        if (Math.abs(heightAt(w.x, w.z, 99) - top) < 0.12) return; // a floor or a stair to walk on, not an obstacle
        if ((thin < 0.6 && wide < 10 && top > 0.9 && hy > 0.3) || (wide < 1.7 && top > 2)) {
          const c = Math.cos(A), s = Math.sin(A), P = (p, q) => [w.x + p * c + q * s, w.z - p * s + q * c];
          obstacles.push({ ring: new Float32Array([...P(-hu, -hv), ...P(hu, -hv), ...P(hu, hv), ...P(-hu, hv)]), h: top });
        }
      });
      for (const n of m.nav || []) obstacles.push({ ring: new Float32Array(n.p.flatMap(([u, v]) => { const w = W(m, u, v); return [w.x, w.z]; })), h: n.h });
      if (ai) ai.addBuildingTile('monument-' + m.id, obstacles);
    }
  }
  const places = list.filter(m => m.keys.length).map(m => ({ keys: m.keys, ...W(m, m.stand[0], m.stand[1]), name: m.name }));
  return { list, skipRing, addColliders, blocks, solid, indoors, heightAt, update, tick, places, W };
}
