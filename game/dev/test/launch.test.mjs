// node game/dev/test/launch.test.mjs: the launch's voyage (landmarks.js riverPath / createVoyage): the river path,
// the controller (cruise, drift to a bank, the wheel, the end), carrying people on deck, co-op snapshots, and the bank
// test against base.json's water. Two optional parts, skipped unless their module is given (no CDN in node):
//   THREE=path/to/three.module.js    createLandmarks with real three.js: posts, aboard(), indoors() while she sails
//   RAPIER=path/to/rapier.mjs        physics.js: a walker standing on the moving deck (kinematic colliders + ch.shift)
// e.g. npm pack three@0.170.0 / @dimforge/rapier3d-compat@0.21.0 into a scratch folder, untar, point the variables at them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const G = new URL('../../', import.meta.url);
const { createVoyage, riverPath, VOYAGE, createLandmarks } = await import(new URL('landmarks.js', G).href);

let pass = 0, fail = 0, skip = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// base.json water, as main.js tests it
const M = JSON.parse(fs.readFileSync(new URL('world/base.json', G), 'utf8'));
const inPoly = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const polys = M.water.map(f => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < f.length; i += 2) { a = Math.min(a, f[i]); b = Math.max(b, f[i]); c = Math.min(c, f[i + 1]); d = Math.max(d, f[i + 1]); } return { pts: f, minx: a, maxx: b, minz: c, maxz: d }; });
const inWater = (x, z) => polys.some(w => x > w.minx && x < w.maxx && z > w.minz && z < w.maxz && inPoly(x, z, w.pts));

const WS = M.scale || 1; // the city is half size on the ground since tools/scale_world.py
const AT = { x: 1121.6 * WS, z: 4891.7 * WS, a: Math.atan2(-0.5121, 0.8589) }; // main.js launchAt
const W = (p, u, v) => ({ x: p.x + u * Math.cos(p.a) + v * Math.sin(p.a), z: p.z - u * Math.sin(p.a) + v * Math.cos(p.a) });
// the hull (u -30..37, v 11..23) with `m` metres around it all in water?
const hullWet = (p, m = 0) => { for (let u = -30 - m; u <= 37 + m; u += 67 / 12) for (const v of [11 - m, 17, 23 + m]) { const w = W(p, u, v); if (!inWater(w.x, w.z)) return false; } return true; };
const near = (a, b, e, msg) => assert.ok(Math.abs(a - b) <= e, `${msg}: ${a} vs ${b} (±${e})`);
const run = (V, sec, dt = 1 / 30, each) => { for (let t = 0; t < sec; t += dt) { V.update(dt); if (each) each(t); } };

// ---------------------------------------------------------------- the path
test('path starts exactly at the mooring, heading along the bank (bow first)', () => {
  const V = createVoyage(AT), p = V.reset();
  near(p.x, AT.x, 1e-6, 'x'); near(p.z, AT.z, 1e-6, 'z'); near(p.a, AT.a, 1e-9, 'a');
  const q = V.path.at(0); near(q.tx, Math.cos(AT.a), 1e-9, 'tx'); near(q.tz, -Math.sin(AT.a), 1e-9, 'tz');
});
test('path is smooth and 2.5-3 km long; samples ~1 m apart in s are ~1 m apart in space', () => {
  const P = riverPath(); assert.ok(WS < 1 ? P.len > 1100 && P.len < 1600 : P.len > 2500 && P.len < 3100, 'length ' + P.len); // half size: 1.1-1.6 km
  let prev = P.at(0), a0 = Math.atan2(-prev.tz, prev.tx), maxTurn = 0;
  for (let s = 1; s <= P.len; s += 1) {
    const q = P.at(s), d = Math.hypot(q.x - prev.x, q.z - prev.z); assert.ok(d > 0.85 && d < 1.15, `step at ${s}: ${d}`);
    const a1 = Math.atan2(-q.tz, q.tx); let da = Math.abs(a1 - a0); if (da > Math.PI) da = 2 * Math.PI - da; maxTurn = Math.max(maxTurn, da);
    prev = { x: q.x, z: q.z }; a0 = a1;
  }
  assert.ok(maxTurn < (WS < 1 ? 0.009 : 0.007), 'max heading change per metre (turning radius > 140 m, > 110 m in the half-size city): ' + maxTurn);
});
test('the hull stays in water with 3 m to spare along the whole path (centre line, no yaw)', () => {
  const V = createVoyage(AT), P = V.path;
  for (let s = 0; s <= P.len; s += 4) {
    const q = P.at(s), a = Math.atan2(-q.tz, q.tx), p = { x: q.x - 17 * Math.sin(a), z: q.z - 17 * Math.cos(a), a };
    assert.ok(hullWet(p, 3), 'dry at s = ' + s);
  }
});
test('the path ends before the Postogola bridge (the only raised road over it) with the bow 90 m clear', () => {
  const P = riverPath(), q = P.at(P.len), bow = { x: q.x + q.tx * 37, z: q.z + q.tz * 37 };
  // every raised road segment (roadH > 2) within 600 m of the end
  let dmin = Infinity;
  M.roads.forEach((r, i) => {
    const pts = r.slice(1), H = M.roadH[i] || [];
    for (let k = 0; k + 3 < pts.length; k += 2) {
      if (Math.max(+H[k / 2] || 0, +H[k / 2 + 1] || 0) < 2) continue;
      const ax = pts[k], az = pts[k + 1], dx = pts[k + 2] - ax, dz = pts[k + 3] - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((bow.x - ax) * dx + (bow.z - az) * dz) / l2)), d = Math.hypot(ax + dx * t - bow.x, az + dz * t - bow.z);
      if (d < dmin) dmin = d;
    }
  });
  assert.ok(dmin > (WS < 1 ? 25 : 90) && dmin < 400, 'bow to the nearest raised road: ' + dmin);
});

// ---------------------------------------------------------------- the controller
test('moored: update() does not move her; depart() starts the engine and she reaches cruise', () => {
  const V = createVoyage({ ...AT, inWater });
  run(V, 5); near(V.pose.x, AT.x, 1e-9, 'still moored');
  V.depart(); assert.equal(V.state().engine, true);
  run(V, 40); const s = V.state(); near(s.speed, VOYAGE.CRUISE, 0.05, 'cruise'); assert.ok(s.moving && s.s > 80 && s.s < 200, 's ' + s.s);
});
test('a full voyage under power: never aground, ends stopped at the end of the path', () => {
  const V = createVoyage({ ...AT, inWater }); V.depart(); let t = 0, n = 0;
  run(V, 1200, 1 / 20, () => { t += 1 / 20; if (++n % 20 === 0) assert.ok(hullWet(V.pose, 0.5), 'dry at s ' + V.state().s); });
  const s = V.state(); assert.ok(s.arrived && s.speed === 0, 'arrived'); near(s.s, s.length, 0.01, 'at the end');
  assert.ok(Math.abs(s.off) < 3, 'near the middle: ' + s.off);
});
test('engine off: she slows and drifts to the nearer bank, stops there without touching land', () => {
  const V = createVoyage({ ...AT, inWater }); V.depart(); run(V, 200); // mid-river, s ~ 850 m
  const s0 = V.state().s; V.setEngine(false);
  const st = V.state(); assert.equal(st.engine, false); assert.ok(st.driftSide === -1 || st.driftSide === 1);
  let t = 0, reached = -1;
  run(V, 240, 1 / 30, tt => { t = tt; if (reached < 0 && V.state().atBank) reached = tt; if (Math.round(tt * 30) % 15 === 0) assert.ok(hullWet(V.pose, 0.3), 'aground at ' + tt); });
  const e = V.state(); assert.ok(reached > 30 && reached < 200, 'reached the bank after ' + reached + ' s');
  assert.ok(e.speed <= VOYAGE.CURRENT + 0.01 && e.speed > 0.2, 'drifting with the current: ' + e.speed);
  assert.equal(Math.sign(e.off), e.driftSide); assert.ok(e.bankDist < VOYAGE.CLEAR + 0.6, 'bankDist ' + e.bankDist);
  assert.ok(e.s > s0, 'still going downstream');
});
test('without inWater (the path\'s bank widths only) she still never touches land, drifting to either bank anywhere', () => {
  for (const cut of [30, 120, 330, 520]) for (const side of [-1, 1]) {
    const V = createVoyage(AT); V.depart(); run(V, cut, 1 / 20); V.setEngine(false, { side, drift: 2.5 });
    let hit = false; run(V, 150, 1 / 20, tt => { if (V.state().bankDist < 4) hit = true; if (Math.round(tt * 20) % 10 === 0) assert.ok(hullWet(V.pose, 0), `aground: cut ${cut} s, side ${side}, s ${V.state().s.toFixed(0)}, off ${V.state().off.toFixed(1)}`); });
    assert.ok(hit, `reached the bank: cut ${cut}, side ${side}`);
  }
});
test('the wheel beats the drift; restarting the engine takes her back to the middle', () => {
  const V = createVoyage({ ...AT, inWater }); V.depart(); run(V, 200 * WS); V.setEngine(false); run(V, 60);
  const off0 = V.state().off, side = V.state().driftSide;
  V.steer(side); run(V, 20); // + steer = to port (-v): steer toward -side... sign check below
  const off1 = V.state().off; assert.ok(Math.sign(off1 - off0) === -side, `steer ${side} moved ${off0} -> ${off1}`);
  V.steer(0); V.setEngine(true); run(V, 180 * WS); // (a shorter river in the half-size city: she must not reach its end)
  const e = V.state(); assert.ok(Math.abs(e.off) < 6, 'back near the middle: ' + e.off); near(e.speed, VOYAGE.CRUISE, 0.1, 'cruise');
});
test('drift side can be forced; drift state reports metres per second toward the bank', () => {
  const V = createVoyage({ ...AT, inWater }); V.depart(); run(V, 200);
  V.setEngine(false, { side: 1, drift: 2 }); run(V, 10);
  const s = V.state(); assert.equal(s.driftSide, 1); assert.ok(s.drift > 1 && s.drift <= 2.01, 'drift ' + s.drift); assert.ok(s.off > 5);
});

// ---------------------------------------------------------------- carrying people
test('carry(): a deck point keeps its local place through the voyage (turns included)', () => {
  const V = createVoyage({ ...AT, inWater }); V.depart();
  const pts = [[-25, 14], [0, 17], [33, 17], [15, 21]].map(([u, v]) => ({ u, v, ...W(V.pose, u, v) }));
  let yaw = 0, maxDyaw = 0;
  for (let i = 0; i < 60 * 300; i++) {
    if (i === 60 * 120) V.setEngine(false); if (i === 60 * 200) { V.steer(-1); V.setEngine(true); }
    V.update(1 / 60);
    for (const p of pts) { const c = V.carry(p.x, 1.8, p.z); p.x += c.dx; p.z += c.dz; if (p === pts[0]) { yaw += c.dyaw; maxDyaw = Math.max(maxDyaw, Math.abs(c.dyaw)); } }
  }
  for (const p of pts) { const w = W(V.pose, p.u, p.v); near(p.x, w.x, 1e-6, 'x of ' + p.u); near(p.z, w.z, 1e-6, 'z of ' + p.u); }
  near(yaw, V.pose.a - AT.a, 1e-6, 'summed dyaw = heading change');
  assert.ok(maxDyaw < 0.01, 'gentle turns per frame: ' + maxDyaw);
});
test('carry() is zero while moored, and per-frame motion matches the speed', () => {
  const V = createVoyage(AT); V.update(1 / 60); const c = V.carry(AT.x, 2, AT.z); assert.equal(c.dx, 0); assert.equal(c.dz, 0); assert.equal(c.dyaw, 0);
  V.depart(); run(V, 60, 1 / 60); V.update(1 / 60); const d = V.carry(V.pose.x, 2, V.pose.z);
  near(Math.hypot(d.dx, d.dz), VOYAGE.CRUISE / 60, 0.01, 'metres per frame');
});

// ---------------------------------------------------------------- co-op
test('snapshot / applySnapshot: a client lands on the host pose and keeps in step', () => {
  const A = createVoyage({ ...AT, inWater }), B = createVoyage({ ...AT, inWater });
  A.depart(); run(A, 90); A.setEngine(false); run(A, 15);
  const snap = A.snapshot(); assert.ok(Array.isArray(snap) && snap.length === 11);
  B.applySnapshot(JSON.parse(JSON.stringify(snap))); B.update(1 / 60); A.update(1 / 60);
  near(B.pose.x, A.pose.x, 0.05, 'x'); near(B.pose.z, A.pose.z, 0.05, 'z'); near(B.pose.a, A.pose.a, 1e-3, 'a');
  run(A, 5, 1 / 60); run(B, 5, 1 / 60); near(B.pose.x, A.pose.x, 0.1, 'x after 5 s'); near(B.pose.z, A.pose.z, 0.1, 'z after 5 s');
  assert.equal(B.state().engine, false); B.applySnapshot(null); B.applySnapshot([1]); // ignored
});
test('reset() returns her to the mooring', () => {
  const V = createVoyage(AT); V.depart(); run(V, 30); V.reset();
  near(V.pose.x, AT.x, 1e-6, 'x'); assert.equal(V.state().departed, false); assert.equal(V.state().s, 0);
});

// ---------------------------------------------------------------- optional: createLandmarks with real three.js
const canvasStub = () => {
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  return { width: 1, height: 1, getContext: () => ctx, style: {} };
};
const THREE_PATH = process.env.THREE;
const THREE = THREE_PATH ? await import(pathToFileURL(THREE_PATH).href) : null;
const mkMarks = (phys) => {
  const scene = new THREE.Scene(), L = createLandmarks({ THREE, scene, launchAt: AT, createCanvas: canvasStub, inWater });
  if (phys) L.addColliders(phys, null);
  return { scene, L };
};
test('[three] posts, aboard() and indoors() follow her; the light count never changes', () => {
  if (!THREE) return 'skip';
  const { scene, L } = mkMarks(null), Ln = L.launch;
  const lights = () => { let n = 0; scene.traverse(o => { if (o.isLight) n++; }); return n; };
  const n0 = lights();
  const post0 = { ...Ln.posts.wheel };
  assert.ok(L.aboard(post0.x, post0.y + 0.1, post0.z), 'the wheel post is aboard'); assert.ok(L.indoors(post0.x, post0.y + 0.1, post0.z), 'the wheelhouse is indoors');
  const e = Ln.posts.engine; assert.ok(L.aboard(e.x, e.y, e.z) && L.indoors(e.x, e.y, e.z), 'engine post: aboard, under the cabin deck');
  const st = Ln.posts.stern; assert.ok(L.aboard(st.x, st.y, st.z) && !L.indoors(st.x, st.y, st.z), 'stern post: aboard, open');
  const sl = Ln.posts.searchlight; assert.ok(L.aboard(sl.x, sl.y, sl.z) && !L.indoors(sl.x, sl.y, sl.z), 'searchlight post: on the roof deck');
  Ln.depart(); assert.equal(Ln.searchlight, true);
  for (let i = 0; i < 60 * 60; i++) Ln.update(1 / 60);
  L.update(Ln.posts.wheel.x, Ln.posts.wheel.z, 300, 1);
  const p = Ln.posts.wheel; assert.ok(Math.hypot(p.x - post0.x, p.z - post0.z) > 150, 'the posts moved with her');
  assert.ok(L.aboard(p.x, p.y + 0.1, p.z) && L.indoors(p.x, p.y + 0.1, p.z), 'aboard and indoors in the moving frame');
  assert.ok(!L.aboard(post0.x, post0.y + 0.1, post0.z), 'the old spot is open water now');
  const ds = Ln.deckSpot(3); assert.ok(L.aboard(ds.x, ds.y, ds.z) && L.indoors(ds.x, ds.y, ds.z), 'deck spot on the main deck');
  const g = L.launchGate; assert.ok(Math.hypot(g.x - AT.x, g.z - AT.z) < 5, 'the gate stays at the pontoon');
  Ln.setSearchlight(false); Ln.setSearchlight(true);
  assert.equal(lights(), n0, 'light count fixed'); assert.equal(scene.getObjectByName('launch-searchlight').intensity > 0, true);
  Ln.setSearchlight(false); assert.equal(scene.getObjectByName('launch-searchlight').intensity, 0);
  // the mesh matrix matches the pose
  const m = Ln.g.matrix.elements; near(m[12], Ln.voyage.pose.x, 1e-6, 'matrix x'); near(m[14], Ln.voyage.pose.z, 1e-6, 'matrix z');
  const snap = Ln.snapshot(); assert.equal(snap.length, 12); Ln.reset(); assert.equal(Ln.searchlight, false); Ln.applySnapshot(snap); assert.equal(Ln.searchlight, false);
});

// ---------------------------------------------------------------- optional: physics.js with real Rapier
const RAPIER_PATH = process.env.RAPIER;
test('[rapier] walkers ride the launch (moved colliders + ch.shift): stand, walk, climb the stairs, enter the wheelhouse; the gate closes the gangway', async () => {
  if (!RAPIER_PATH || !THREE) return 'skip';
  const R = (m => m.default || m)(await import(pathToFileURL(RAPIER_PATH).href)); await R.init();
  const { createPhysics } = await import(new URL('physics.js', G).href);
  const phys = await createPhysics({ RAPIER: R, M: { roads: [], roadH: [] } });
  const { L } = mkMarks(phys), Ln = L.launch;
  // walkers: one standing on the main deck, one at the wheel; one walking 30 m forward along the main deck, one up the
  // stairs to the cabin deck (aft), one from the roof deck through the door into the wheelhouse (6 m forward)
  const { LN: K } = L.debug, wk = { x: 0, y: K.MID, z: 0 };
  const spots = [Ln.deckSpot(2), { ...Ln.posts.wheel }, Ln.deckSpot(10), { ...Ln.toWorld(-16, 22.15), y: K.MAIN }, { ...Ln.toWorld(K.WU0 - 3, K.VC), y: K.ROOF }];
  const walk = { 2: 30, 3: -11, 4: 6 }; // metres of input (stairs halve the pace)
  const ch = spots.map(p => phys.createCharacter({ x: p.x, y: p.y + 0.05, z: p.z }));
  for (let i = 0; i < 30; i++) { phys.step(1 / 60); ch.forEach(c => c.move(0, 0, false, 1 / 60)); }
  ch.forEach((c, k) => near(c.position().y, spots[k].y, 0.08, 'standing on the floor ' + k));
  const loc0 = ch.map(c => Ln.toLocal(c.position().x, c.position().z));
  Ln.depart();
  const walked = {};
  for (let i = 0; i < 60 * 90; i++) {
    if (i === 60 * 50) Ln.setEngine(false);
    Ln.update(1 / 60);
    for (const c of ch) { const p = c.position(); if (L.aboard(p.x, p.y, p.z)) { const d = Ln.carry(p.x, p.y, p.z); c.shift(d.dx, d.dy, d.dz); } }
    phys.step(1 / 60);
    ch.forEach((c, k) => {
      let dx = 0, dz = 0;
      const w = walk[k], done = walked[k] || 0;
      if (w && done < Math.abs(w)) { const a = Ln.voyage.pose.a, sg = Math.sign(w); dx = sg * Math.cos(a) * 3 / 60; dz = -sg * Math.sin(a) * 3 / 60; walked[k] = done + 3 / 60; } // along +-u
      c.move(dx, dz, false, 1 / 60);
    });
  }
  const p = ch.map(c => c.position());
  assert.ok(Ln.state().s > 200, 'she sailed ' + Ln.state().s);
  for (let k = 0; k < 2; k++) {
    const l = Ln.toLocal(p[k].x, p[k].z); assert.ok(L.aboard(p[k].x, p[k].y, p[k].z), 'still aboard ' + k);
    near(p[k].y, spots[k].y, 0.08, 'on the floor ' + k); near(l.u, loc0[k].u, 0.3, 'u ' + k); near(l.v, loc0[k].v, 0.3, 'v ' + k);
  }
  const l2 = Ln.toLocal(p[2].x, p[2].z); near(l2.u - loc0[2].u, 30, 1.5, 'walked 30 m forward on the moving deck'); near(p[2].y, K.MAIN, 0.08, 'walker on the main deck');
  const l3 = Ln.toLocal(p[3].x, p[3].z); near(p[3].y, K.MID, 0.08, 'climbed the stairs to the cabin deck (u ' + l3.u.toFixed(1) + ')'); assert.ok(l3.u < -21.5, 'on the cabin deck past the stair top: ' + l3.u);
  const l4 = Ln.toLocal(p[4].x, p[4].z); near(p[4].y, K.ROOF, 0.08, 'wheelhouse floor'); assert.ok(l4.u > K.WU0 + 2 && L.indoors(p[4].x, p[4].y + 0.1, p[4].z), 'went through the door: u ' + l4.u);
  // the gangway gap is closed: walking out to port at the gangway is blocked by the gate
  const g = phys.createCharacter({ ...Ln.toWorld(0, 12), y: 1.85 }); for (let i = 0; i < 10; i++) { phys.step(1 / 60); g.move(0, 0, false, 1 / 60); }
  const a = Ln.voyage.pose.a; for (let i = 0; i < 120; i++) { phys.step(1 / 60); g.move(-Math.sin(a) * 0.05, -Math.cos(a) * 0.05, false, 1 / 60); }
  const gl = Ln.toLocal(g.position().x, g.position().z); assert.ok(gl.v > 10.5 && g.position().y > 1.5, 'held by the gate: v ' + gl.v + ' y ' + g.position().y);
});

// ---------------------------------------------------------------- run
for (const [name, fn] of tests) {
  try { const r = await fn(); if (r === 'skip') { skip++; console.log('  skip ', name); } else { pass++; console.log('  ok   ', name); } }
  catch (e) { fail++; console.log('  FAIL ', name, '\n       ', e && e.message); }
}
console.log(`\n${pass} passed, ${fail} failed, ${skip} skipped`);
process.exit(fail ? 1 : 0);
