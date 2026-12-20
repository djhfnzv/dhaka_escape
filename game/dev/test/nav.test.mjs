// node game/dev/test/nav.test.mjs: GPS routing and guidance (game/nav.js) on the real city (world/base.json) and on small
// made-up maps, the on-screen compass (createNavHud, a tiny DOM stub), the road strip (makeGpsStrip, a THREE stub) and the
// city map's route / fuel drawing (citymap.js drawMini and the big map, a recording canvas stub).
import assert from 'node:assert/strict';
import fs from 'node:fs';
const G = new URL('../../', import.meta.url);
const { buildRoadGraph, findRoute, routeGuide, projectToRoad, createNavHud, makeGpsStrip } = await import(new URL('nav.js', G).href);

let pass = 0, fail = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const M = JSON.parse(fs.readFileSync(new URL('world/base.json', G), 'utf8'));
const NG = buildRoadGraph(M);
const WS = M.scale || 1, W = (x, z) => [x * WS, z * WS]; // full-size metres -> the world's (half-size since tools/scale_world.py)
const PL = { // known places (x, z)
  karwan: W(-489, -133), shahbag: W(-205, 1164), mukarram: W(1550, 2268), lalbagh: W(-1039, 3427), ghat: M.spots.ghat,
  uttara: W(-3105, -13166), mirpur: W(-3030, -6452), khilkhet: W(2734, -9028), gulshan2: W(1600, -4943), farmgate: W(-851, -900), dhanmondi: M.spots.rahim,
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
// a made-up map: roads [width, x0, z0, ...], roadInfo [cls, flags, lanes, name, layer], roadH 0 | per-vertex heights
const mini = (roads) => ({ roads: roads.map(r => r.p), roadInfo: roads.map(r => r.info || [5, 0, 0, -1, 0]), roadH: roads.map(r => r.h || 0), roadNames: [['Test Road', 'টেস্ট রোড']], half: [1000, 1000] });

// ---------------------------------------------------------------- the graph
test('graph: >= 95% of road length in the main component (drive and walk), built in reasonable time', () => {
  const s = NG.stats;
  assert.ok(s.mainShareDrive >= 0.95, 'drive share ' + s.mainShareDrive);
  assert.ok(s.mainShareWalk >= 0.95, 'walk share ' + s.mainShareWalk);
  assert.ok(s.joinedNode + s.joinedSplit > 0, 'some way ends that stop short of a road were joined');
  assert.ok(s.buildMs < 3000, 'build ' + s.buildMs + ' ms');
});
test('graph: a way end stopping 1 m short of a road is joined; a deck end above a road it crosses is not', () => {
  const g = buildRoadGraph(mini([
    { p: [6, 0, 0, 200, 0] },                                   // 0 ground road along x
    { p: [6, 100, 100, 100, 1] },                                // 1 side street ending 1 m short of road 0
    { p: [8, 50, -100, 50, -0.5], h: [7, 7], info: [2, 2, 0, -1, 1] }, // 2 a deck ending 0.5 m from road 0 but 7 m up
  ]));
  assert.equal(g.drive.comp[g.segA[0]] === g.drive.comp[g.segB[g.NS - 1]], true, 'side street joined to road 0');
  const r = findRoute(g, 100, 60, 190, 0);
  assert.ok(r && r.pts.some(p => Math.abs(p[0] - 100) < 0.01 && Math.abs(p[1]) < 0.01), 'route turns at the new junction (100, 0)');
  const deckNode = g.segA.findIndex((a, s) => g.segR[s] === 2); // the deck's segment
  assert.notEqual(g.drive.comp[g.segA[deckNode]], g.drive.comp[g.segA[0]], 'deck not linked to the ground road under it');
  assert.ok(g.stats.refusedLevel >= 1);
});
test('graph: every join the builder adds is at one level (real city): a flyover never links to the road under it', () => {
  // OSM's own shared nodes are kept as they are; the builder's joins (segLink) must meet the roads at both ends at their level
  const at = (n, skip) => { const hs = []; for (let e = NG.off[n]; e < NG.off[n + 1]; e++) { const s = NG.eSeg[e]; if (s === skip || NG.segLink[s]) continue; hs.push(NG.segA[s] === n ? NG.segHA[s] : NG.segHB[s]); } return hs; };
  let links = 0;
  for (let s = 0; s < NG.NS; s++) {
    if (!NG.segLink[s]) continue; links++;
    const h = NG.segHA[s];
    for (const n of [NG.segA[s], NG.segB[s]]) { const hs = at(n, s); assert.ok(hs.some(v => Math.abs(v - h) <= NG.opts.LEVEL_TOL + 1e-6), `join at (${NG.X[n]}, ${NG.Z[n]}): ${h} vs ${hs}`); }
  }
  assert.equal(links, NG.stats.joinedNode + NG.stats.joinedSplit);
});

// ---------------------------------------------------------------- routes
test('routes between known places exist, end at the target and are < 1.6x the straight distance (drive and walk)', () => {
  const pairs = [['karwan', 'shahbag'], ['shahbag', 'mukarram'], ['mukarram', 'lalbagh'], ['lalbagh', 'ghat'], ['karwan', 'ghat'], ['mirpur', 'karwan'],
    ['uttara', 'mirpur'], ['khilkhet', 'karwan'], ['uttara', 'ghat'], ['gulshan2', 'farmgate'], ['khilkhet', 'gulshan2'], ['dhanmondi', 'ghat']];
  for (const mode of ['drive', 'walk']) for (const [a, b] of pairs) {
    const s = PL[a], t = PL[b], r = findRoute(NG, s[0], s[1], t[0], t[1], { mode });
    assert.ok(r, `${a}->${b} ${mode}: no route`);
    assert.deepEqual(r.pts[0], [s[0], s[1]]); assert.deepEqual(r.pts[r.pts.length - 1], [t[0], t[1]]);
    assert.equal(r.pts.length, r.ys.length);
    const k = r.len / dist(s, t); assert.ok(k < 1.6, `${a}->${b} ${mode}: ${r.len.toFixed(0)} m is ${k.toFixed(2)}x straight`);
    assert.ok(r.start.d < 120 && r.end.d < 120, `${a}->${b}: snapped ${r.start.d.toFixed(0)} / ${r.end.d.toFixed(0)} m`);
  }
});
test('drive routes keep to one-way rules on the real map (sample places)', () => {
  for (const [a, b] of [['khilkhet', 'gulshan2'], ['dhanmondi', 'ghat'], ['mukarram', 'lalbagh'], ['mirpur', 'karwan']]) {
    const r = findRoute(NG, ...PL[a], ...PL[b], { mode: 'drive' });
    let wrong = 0;
    for (let i = 3; i < r.pts.length - 2; i++) {
      const p = r.pts[i - 1], q = r.pts[i], L = dist(p, q); if (L < 1) continue;
      const pr = projectToRoad(NG, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, { mode: 'walk', y: (r.ys[i - 1] + r.ys[i]) / 2 });
      if (!pr || pr.d > 0.5 || !(M.roadInfo[NG.segR[pr.s]][1] & 1)) continue;
      const A = NG.segA[pr.s], B = NG.segB[pr.s];
      if ((NG.X[B] - NG.X[A]) * (q[0] - p[0]) + (NG.Z[B] - NG.Z[A]) * (q[1] - p[1]) < 0) wrong += L;
    }
    assert.ok(wrong < 30, `${a}->${b}: ${wrong.toFixed(0)} m against one-way`); // old main.js routing: up to 2.1 km
  }
});
test('one-way pair: drive takes its own carriageway, walk takes the shorter', () => {
  // two one-way carriageways 20 m apart, joined at both ends; eastbound on z = 0, westbound on z = 20
  const g = buildRoadGraph(mini([
    { p: [7, 0, 0, 500, 0], info: [2, 1, 0, -1, 0] }, { p: [7, 500, 20, 0, 20], info: [2, 1, 0, -1, 0] },
    { p: [6, 0, 0, 0, 20] }, { p: [6, 500, 0, 500, 20] },
  ]));
  const r = findRoute(g, 400, 20, 450, 20, { mode: 'drive' }); // on the westbound road, target 50 m east: go round
  assert.ok(r.len > 800, 'drove round: ' + r.len.toFixed(0));
  const w = findRoute(g, 400, 20, 450, 20, { mode: 'walk' });
  assert.ok(w.len < 60, 'walked straight: ' + w.len.toFixed(0));
});
test('start projection never doubles back (synthetic): the route starts on the road you stand on, forwards', () => {
  // vertices at x = 0 and x = 300 only; the player at x = 140 is nearer the x = 0 vertex (old code started there)
  const g = buildRoadGraph(mini([{ p: [6, 0, 0, 300, 0] }, { p: [6, 300, 0, 300, 200] }]));
  const r = findRoute(g, 140, 1, 300, 150);
  for (let i = 2; i < r.pts.length; i++) assert.ok(r.pts[i][0] >= r.pts[i - 1][0] - 1e-6, 'x never decreases: ' + JSON.stringify(r.pts));
  assert.ok(Math.abs(r.len - (1 + 160 + 150)) < 1, 'len ' + r.len);
  // facing west in a car, the same trip still goes east (the U-turn is cheaper than a detour that doesn't exist)
  const u = findRoute(g, 140, 1, 300, 150, { dir: { x: -1, z: 0 } }); assert.ok(u.pts[2][0] > 140);
});
test('start projection never doubles back on the real map (random trips from mid-road)', () => {
  let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const segs = []; M.roads.forEach((r, ri) => { if (M.roadInfo[ri][0] > 5 || M.roadH[ri]) return; for (let i = 1; i + 3 < r.length; i += 2) if (Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1]) > 20) segs.push(ri, i); });
  let n = 0, back = 0;
  for (let k = 0; k < 400; k++) {
    const s = Math.floor(rnd() * segs.length / 2) * 2, r = M.roads[segs[s]], i = segs[s + 1], u = 0.2 + rnd() * 0.6, a = rnd() * 6.283, d = 500 + rnd() * 3000;
    const sx = r[i] + (r[i + 2] - r[i]) * u, sz = r[i + 1] + (r[i + 3] - r[i + 1]) * u, rt = findRoute(NG, sx, sz, sx + Math.cos(a) * d, sz + Math.sin(a) * d);
    if (!rt) continue; n++;
    const P = rt.pts;
    for (let j = 1; j < Math.min(P.length - 1, 4); j++) {
      const ax = P[j][0] - P[j - 1][0], az = P[j][1] - P[j - 1][1], bx = P[j + 1][0] - P[j][0], bz = P[j + 1][1] - P[j][1], la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      if (la > 2 && lb > 2 && (ax * bx + az * bz) / (la * lb) < -0.85) { back++; break; }
    }
  }
  assert.ok(n > 300); assert.ok(back / n < 0.01, `doubled back in ${back}/${n} trips`); // old nearest-node start: ~38%
});
test('target inside a fenced island / building: routes on the main network, then straight to the target', () => {
  const r = findRoute(NG, ...PL.gulshan2, ...PL.farmgate); // Gulshan 2's nearest vertex is in a small island (old: no route)
  assert.ok(r && r.len > 4000 * WS && r.len < 1.6 * dist(PL.gulshan2, PL.farmgate));
  assert.equal(NG.drive.comp[NG.segA[projectToRoad(NG, r.pts[1][0], r.pts[1][1]).s]], NG.drive.main);
  const far = findRoute(NG, 0, 0, 20000, 0); assert.ok(far && far.pts.at(-1)[0] === 20000, 'a target off the map still gets a route');
});
test('drive mode never uses footways or steps', () => {
  const g = buildRoadGraph(mini([{ p: [6, 0, 0, 0, 400, 400, 400] }, { p: [2.5, 0, 0, 400, 400], info: [7, 0, 0, -1, 0] }]));
  assert.ok(findRoute(g, 0, 0, 400, 400, { mode: 'drive' }).len > 790);
  assert.ok(findRoute(g, 0, 0, 400, 400, { mode: 'walk' }).len < 570);
});
test('level-aware start: on a flyover deck the route starts on the deck, under it on the ground road', () => {
  const g = buildRoadGraph(mini([{ p: [6, -200, 0, 200, 0] }, { p: [10, 0, -200, 0, 200], h: [7, 7], info: [2, 2, 0, -1, 1] }]));
  assert.equal(projectToRoad(g, 0.5, 0.5, { y: 7 }).h, 7);
  assert.equal(projectToRoad(g, 0.5, 0.5, { y: 0 }).h, 0);
});
test('speed: typical route < 30 ms on the whole city', () => {
  let seed = 21; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const T = [];
  for (let k = 0; k < 120; k++) { const sx = (rnd() * 2 - 1) * 4000, sz = (rnd() * 2 - 1) * 12000, r = findRoute(NG, sx, sz, sx + (rnd() * 2 - 1) * 4000, sz + (rnd() * 2 - 1) * 4000); if (r) T.push(r.ms); }
  T.sort((a, b) => a - b); const med = T[T.length >> 1];
  console.log(`       route ms: median ${med.toFixed(1)}, p90 ${T[Math.floor(T.length * 0.9)].toFixed(1)}, max ${T[T.length - 1].toFixed(1)}; graph built in ${NG.stats.buildMs} ms`);
  assert.ok(med < 30, 'median ' + med);
});

// ---------------------------------------------------------------- guidance
test('turns and routeGuide: Karwan Bazar -> Baitul Mukarram has left/right turns and progress tracks the player', () => {
  const r = findRoute(NG, ...PL.karwan, ...PL.mukarram);
  assert.ok(r.turns.length >= 2 && r.turns.every(t => /left|right|uturn/.test(t.type)));
  for (let i = 1; i < r.turns.length; i++) assert.ok(r.turns[i].s > r.turns[i - 1].s);
  const t = r.turns[1], p = r.pts[t.i - 1]; // a point before the second turn
  const g = routeGuide(r, p[0], p[1]);
  assert.ok(g.off < 1 && g.next === t && Math.abs(g.distNext - (t.s - g.s)) < 1e-6);
  assert.ok(Math.abs(g.remaining - (r.len - g.s)) < 1e-6);
  const e = routeGuide(r, ...PL.mukarram); assert.ok(e.remaining < 1 && e.arrive);
});
test('collinear points are simplified', () => {
  const g = buildRoadGraph(mini([{ p: [6, 0, 0, 10, 0, 20, 0, 30, 0, 40, 0, 50, 0, 60, 0, 70, 0] }]));
  const r = findRoute(g, 0, 0, 70, 0); assert.ok(r.pts.length <= 3, JSON.stringify(r.pts));
});

// ---------------------------------------------------------------- HUD (DOM stub)
function stubDom() {
  class N {
    constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.style = {}; this.className = ''; this.textContent = ''; this.parentNode = null; }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v); } getAttribute(k) { return this.attrs[k]; }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; } append(...cs) { for (const c of cs) this.appendChild(c); }
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(x => x !== this); }
    get classList() { const el = this, set = () => new Set(el.className.split(/\s+/).filter(Boolean)); return { toggle: (c, on) => { const s = set(); if (on ?? !s.has(c)) s.add(c); else s.delete(c); el.className = [...s].join(' '); }, contains: c => set().has(c) }; }
  }
  const doc = { createElement: t => new N(t), createElementNS: (ns, t) => new N(t), head: new N('head'), body: new N('body') };
  doc.body.ownerDocument = doc; return doc;
}
test('nav HUD: builds its own DOM and style, points the chevron along the route, says the turn, hides with no target', () => {
  const doc = stubDom(), hud = createNavHud(doc.body);
  assert.equal(doc.head.children[0].tag, 'style'); assert.ok(doc.head.children[0].textContent.includes('.nav-hud'));
  const el = doc.body.children[0]; assert.ok(el.className.includes('nav-hud'));
  hud.update({}); assert.ok(el.className.includes('nav-off'), 'hidden without a target');
  // facing north (-z) with the target due east and no route: the chevron swings to +90 deg
  for (let i = 0; i < 60; i++) hud.update({ px: 0, pz: 0, dir: { x: 0, z: -1 }, target: { x: 100, z: 0 }, label: 'Pin 1', dt: 0.05 });
  assert.ok(!el.className.includes('nav-off')); assert.ok(Math.abs(hud.angle - Math.PI / 2) < 0.02, 'angle ' + hud.angle);
  // on a real route, right before its first turn: the text names the turn
  const r = findRoute(NG, ...PL.karwan, ...PL.mukarram), t = r.turns[1], p = r.pts[t.i - 1];
  hud.update({ px: p[0], pz: p[1], yaw: 0, route: r, target: { x: PL.mukarram[0], z: PL.mukarram[1] }, label: 'Baitul Mukarram', dt: 0.016 });
  const txt = JSON.stringify(el, (k, v) => k === 'parentNode' ? undefined : v);
  assert.ok(/ঘুরুন|যান|Turn|Bear|সোজা|Continue/.test(txt), 'turn hint shown');
  hud.setVisible(false); assert.ok(el.className.includes('nav-off'));
  hud.destroy(); assert.equal(doc.body.children.length, 0); assert.equal(doc.head.children.length, 0);
});

// ---------------------------------------------------------------- strip (THREE stub)
function threeStub() {
  class BA { constructor(a, n) { this.array = a; this.itemSize = n; this.needsUpdate = false; } setUsage() { return this; } }
  class BG { constructor() { this.attributes = {}; this.drawRange = { start: 0, count: Infinity }; } setAttribute(k, a) { this.attributes[k] = a; } setIndex(i) { this.index = i; } setDrawRange(s, c) { this.drawRange = { start: s, count: c }; } dispose() { this.disposed = true; } }
  class Color { constructor(h) { this.h = h; } setHex(h) { this.h = h; return this; } }
  class SM { constructor(o) { Object.assign(this, o); } dispose() {} }
  class Mesh { constructor(g, m) { this.geometry = g; this.material = m; this.visible = true; } }
  return { BufferAttribute: BA, BufferGeometry: BG, Color, ShaderMaterial: SM, Mesh, DynamicDrawUsage: 35048 };
}
test('GPS strip: one preallocated mesh, rebuilt per route, follows deck heights, animates by uniforms only', () => {
  const T = threeStub(), gps = makeGpsStrip(T, { heightAt: (x, z, y) => (y > 5 ? 7.4 : 0) });
  assert.equal(gps.mesh.visible, false);
  const r = findRoute(NG, ...PL.karwan, ...PL.shahbag), n = gps.setRoute(r);
  assert.ok(n > 50 && gps.mesh.visible && gps.mesh.geometry.drawRange.count === (n - 1) * 6);
  const pos = gps.mesh.geometry.attributes.position.array, sv = gps.mesh.geometry.attributes.sv.array;
  for (let i = 0; i < n * 6; i++) assert.ok(Number.isFinite(pos[i]));
  for (let i = 1; i < n; i++) assert.ok(sv[i * 4] >= sv[(i - 1) * 4], 'arc length grows');
  assert.ok(sv[(n - 1) * 4] <= 1500 + 10, 'about 1.5 km drawn');
  const geo = gps.mesh.geometry; gps.update(0.5, 40); assert.equal(gps.uniforms.uFrom.value, 40); assert.equal(gps.mesh.geometry, geo);
  const deck = { pts: [[0, 0], [100, 0]], ys: [7, 7], pin: true }; gps.setRoute(deck);
  assert.ok(Math.abs(gps.mesh.geometry.attributes.position.array[1] - 7.64) < 1e-3, 'on the deck, 0.24 m up');
  assert.equal(gps.uniforms.uColor.value.h, 0xe8317a);
  gps.setRoute(null); assert.equal(gps.mesh.visible, false);
});

// ---------------------------------------------------------------- citymap: route and pumps on the minimap and big map
test('citymap: minimap draws the outlined route with chevrons and petrol pumps; the big map draws both too', async () => {
  const calls = [];
  const mkCtx = () => new Proxy({ canvas: null }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createImageData' || k === 'getImageData') return (w, h) => ({ data: new Uint8ClampedArray(Math.max(1, (w | 0) * (h | 0) * 4)), width: w, height: h });
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => ({ addColorStop() {} });
      return (...a) => { calls.push([k, a]); };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  const el = tag => {
    const e = { tag, style: {}, children: [], attrs: {}, width: 300, height: 150, clientWidth: 800, clientHeight: 600, className: '', listeners: {},
      setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, appendChild(c) { this.children.push(c); return c; }, insertBefore(c) { this.children.push(c); return c; },
      addEventListener(k, f) { this.listeners[k] = f; }, removeEventListener() {}, remove() {}, focus() {}, blur() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setPointerCapture() {} };
    if (tag === 'canvas') { const c = mkCtx(); e.getContext = () => c; }
    return e;
  };
  const prev = { document: globalThis.document, window: globalThis.window, rAF: globalThis.requestAnimationFrame };
  globalThis.document = { createElement: el, createTextNode: t => ({ t }), head: el('head'), body: el('body'), activeElement: null, fonts: null };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1 };
  globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
  try {
    const { createCityMap } = await import(new URL('citymap.js', G).href);
    const r = findRoute(NG, ...PL.karwan, ...PL.shahbag);
    const st = { player: { x: PL.karwan[0], z: PL.karwan[1], dir: { x: 0, z: -1 } }, route: { ...r, pin: false }, objective: { x: PL.shahbag[0], z: PL.shahbag[1], text: 'Go' },
      fuel: [{ x: PL.karwan[0] + 30, z: PL.karwan[1] + 20, en: 'Test pump', bn: '' }] };
    const cm = createCityMap({ M: { ...M, buildings: undefined }, getState: () => st, root: el('div') });
    const mctx = mkCtx(); calls.length = 0; cm.drawMini(mctx, 200, 1);
    const names = calls.map(c => c[0]);
    assert.ok(names.filter(n => n === 'stroke').length >= 4, 'route outline, casing, colour, chevrons');
    assert.ok(calls.some(c => c[0] === 'drawImage' && c[1].length === 5 && c[1][3] < 22), 'a pump icon, scaled down');
    calls.length = 0; cm.open(); cm.debug.setView(PL.karwan[0], PL.karwan[1], 1); cm.debug.redraw();
    assert.ok(calls.filter(c => c[0] === 'drawImage').length >= 1 && calls.filter(c => c[0] === 'stroke').length >= 4);
    cm.close(); cm.destroy();
  } finally { globalThis.document = prev.document; globalThis.window = prev.window; globalThis.requestAnimationFrame = prev.rAF; }
});

// ---------------------------------------------------------------- run
for (const [name, fn] of tests) {
  try { await fn(); pass++; console.log('  ok   ', name); }
  catch (e) { fail++; console.log('  FAIL ', name, '\n       ', e && (e.stack || e.message)); }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
