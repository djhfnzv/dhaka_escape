// metro_track.test.mjs: walking on the metro track (metro.js "Track access"), in node.
//   node game/dev/test/metro_track.test.mjs            (from the repo root; a few seconds)
//   node game/dev/test/metro_track.test.mjs --roads    (build roads.js first, as main.js does: real rail levels and columns)
// Builds the metro from game/world/base.json with a three.js stub (no roads: rail level is flat 12.5 m), then:
//   1. heightAt: platform vs track bed (between the platforms and on the viaduct) vs service stairs vs off the viaduct
//   2. a walker like main.js's (heightAt snap up to 0.4 m, gravity, collide after each move), at every platform end of
//      every station: off the platform where the screen doors stop, held by the screen doors further in, held by the
//      platform edge from the track bed, and back up the service stair; the parapets and end railings still hold
//   3. the stalled train is reachable along the track from Secretariat's and Motijheel's platforms
//   4. trains: a walker on the track is put on the cess (between stations) or the platform (in a station) before a train
//      gets to them, the trains never change, standing trains are solid, nobody is rescued who isn't in danger
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { THREE, stubScene } from './three_stub.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { createMetroAsync } = await import(pathToFileURL(join(ROOT, 'game', 'metro.js')).href);

let fails = 0, passes = 0;
const ok = (cond, msg) => { if (cond) passes++; else { fails++; console.log('  FAIL', msg); } };
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const section = t => console.log('\n# ' + t);

const M = JSON.parse(readFileSync(join(ROOT, 'game', 'world', 'base.json'), 'utf8'));
let roads = null;
if (process.argv.includes('--roads')) { const { createRoadsAsync } = await import(pathToFileURL(join(ROOT, 'game', 'roads.js')).href); roads = await createRoadsAsync({ THREE, scene: stubScene(), M, lazy: true, createCanvas: () => ({}) }); console.log('(with roads)'); }
const build = () => createMetroAsync({ THREE, scene: stubScene(), M, roads, createCanvas: () => ({}) });
const metro = await build();
const D = metro.debug, T = D.track, ST = D.ST, stl = metro.stalled;
const { LP, PSD, PARA_IN, GATE_RUN, END_OPEN, SVC_IN, HALF_W, HALF_L, CESS_O } = T;
const R = 0.4, DK = -0.25; // walker radius, track bed below rail level
const at = (s, o) => { D.wpos(s, o); return [D.WPt.x, D.WPt.z]; };
const H = (s, o, y) => metro.heightAt(...at(s, o), y);
const deckAt = s => D.ryAt(s) + DK;
console.log(`  ${ST.length} stations, line ${D.Ltot.toFixed(0)} m`);

// ------------------------------------------------------------------ 1. heightAt
section('heightAt: platform, track bed, service stairs');
{
  let bad = [];
  for (const st of ST) for (const sg of [-1, 1]) {
    const dk = st.rY + DK, chk = (c, m) => { if (!c) bad.push(`${st.en} sg ${sg}: ${m}`); };
    chk(near(H(st.s0 + 40, sg * 5, st.pY), st.pY, 1e-9), 'platform');
    chk(near(H(st.s0 + 40, sg * 2, st.pY), dk, 1e-9), 'track bed between the platforms, seen from the platform');
    chk(near(H(st.s0 - 40, sg * 0.1, dk), dk, 1e-9), 'track bed between the platforms');
    chk(near(H(st.s0 + LP - 2, sg * 3.0, st.pY), dk, 1e-9), 'over the track at the open platform end');
    for (const f of [-1, 1]) {
      const sE = st.s0 + f * LP;
      chk(near(H(sE + f * GATE_RUN / 2, sg * 4.0, st.pY), (st.pY + dk) / 2, 0.01), 'service stair, half way');
      chk(near(H(sE + f * 0.05, sg * 4.0, st.pY), st.pY - 1.35 * 0.05 / GATE_RUN, 0.01), 'service stair, top');
      chk(near(H(sE + f * GATE_RUN / 2, sg * 4.0, dk), dk, 0.01), 'service stair seen from the track bed: not snapped up');
      chk(near(H(sE + f * (GATE_RUN + 1), sg * 4.0, dk), dk, 0.01), 'cess beyond the stair foot');
      chk(near(H(sE + f * GATE_RUN / 2, sg * 3.2, st.pY), dk, 0.01), 'beside the stair, over the track');
    }
  }
  ok(bad.length === 0, `platform / track bed / stairs at every station (${bad.length} wrong${bad.length ? ': ' + bad.slice(0, 3).join('; ') : ''})`);
  const s = (ST[2].s0 + ST[3].s0) / 2, dk = deckAt(s);
  ok(near(H(s, 2, dk), dk, 1e-9) && near(H(s, -4.3, dk), dk, 1e-9) && near(H(s, 0, dk + 0.6), dk, 1e-9), 'track bed and cess on the viaduct between stations');
  ok(H(s, 6, dk) === -Infinity && H(s, 2, dk - 1.5) === -Infinity, 'nothing beyond the parapet, nor from under the deck');
}

// ------------------------------------------------------------------ 2. the walker
const W = { x: 0, z: 0, y: 0, vy: 0 };
const place = (s, o, y) => { D.wpos(s, o); W.x = D.WPt.x; W.z = D.WPt.z; W.y = y; W.vy = 0; };
function move(dx, dz, dt = 1 / 60) {
  const prev = W.y; W.x += dx; W.z += dz;
  W.vy -= 14 * dt; W.y += W.vy * dt;
  metro.collide(W, R, W.y);
  const h = metro.heightAt(W.x, W.z, Math.max(W.y, prev));
  if (h >= W.y - 0.3 && h <= prev + 0.4) { W.y = h; W.vy = 0; } else if (W.y < 0) { W.y = 0; W.vy = 0; }
}
const so = () => { D.locate(W.x, W.z); return { s: D.L.s, o: D.L.o }; };
function walkTo(s, o, maxT = 30, speed = 4.4) { // straight at a point in (s, o); true when there
  for (let t = 0; t < maxT; t += 1 / 60) {
    D.wpos(s, o); const dx = D.WPt.x - W.x, dz = D.WPt.z - W.z, d = Math.hypot(dx, dz); if (d < 0.08) return true;
    const k = Math.min(d, speed / 60) / d; move(dx * k, dz * k);
  }
  return false;
}
const settle = () => { for (let k = 0; k < 90; k++) move(0, 0); };

section('every platform end: down onto the track, held by the screen doors and the platform edge, back up the stairs');
{
  const bad = []; let n = 0;
  for (const st of ST) for (const sg of [-1, 1]) for (const f of [-1, 1]) {
    const dk = st.rY + DK, tag = `${st.en} sg ${sg} f ${f}`, chk = (c, m) => { if (!c) bad.push(`${tag}: ${m} (s ${(so().s - st.s0).toFixed(2)}, o ${so().o.toFixed(2)}, y ${W.y.toFixed(2)})`); return c; };
    n++;
    // off the platform where the screen doors stop
    place(st.s0 + f * (LP - END_OPEN / 2), sg * 5, st.pY); settle();
    chk(near(W.y, st.pY, 1e-9), 'standing on the platform');
    walkTo(st.s0 + f * (LP - END_OPEN / 2), sg * 2.0); settle();
    chk(near(W.y, dk, 1e-6) && near(so().o, sg * 2.0, 0.1), 'stepped off the open platform end onto the track bed');
    // the platform edge holds from the track bed (no snapping up 1.35 m)
    chk(!walkTo(st.s0 + f * (LP - END_OPEN / 2), sg * 5, 3) && Math.abs(so().o) <= PSD - R - 0.08 + 1e-6 && near(W.y, dk, 1e-6), 'platform edge holds from the track bed');
    // back up the service stair: along the track bed past the platform end, onto the cess, up the steps, onto the platform
    chk(walkTo(st.s0 + f * (LP + GATE_RUN + 2), sg * 2.5) && near(W.y, deckAt(so().s), 1e-6), 'along the track bed beyond the platform end');
    chk(walkTo(st.s0 + f * (LP + GATE_RUN + 1), sg * 3.95), 'onto the cess at the stair foot');
    chk(walkTo(st.s0 + f * (LP + GATE_RUN / 2), sg * 3.95) && near(W.y, (st.pY + dk) / 2, 0.05), 'half way up the service stair');
    chk(walkTo(st.s0 + f * (LP - 3), sg * 4.0) && near(W.y, st.pY, 1e-9), 'back up on the platform');
    // the screen doors hold further in
    place(st.s0 + f * 30, sg * 5, st.pY); settle();
    chk(!walkTo(st.s0 + f * 30, sg * 2.0, 3) && Math.abs(so().o) >= PSD + R + 0.08 - 1e-6 && near(W.y, st.pY, 1e-9), 'screen doors hold along the train');
    // the end railing holds away from the opening, the stair's parapet side holds at the top
    place(st.s0 + f * (LP - 2), sg * 6.5, st.pY); settle();
    chk(!walkTo(st.s0 + f * (LP + 3), sg * 6.5, 3) && (so().s - st.s0) * f <= LP - R - 0.08 + 0.1, 'end railing holds');
    place(st.s0 + f * (LP + 0.3), sg * 4.0, st.pY - 0.2); settle();
    chk(!walkTo(st.s0 + f * (LP + 0.3), sg * 7, 3) && Math.abs(so().o) <= PARA_IN - R + 1e-6 && W.y > dk + 1, 'parapet side of the stair holds');
    // and the stair's side holds from the track bed
    place(st.s0 + f * (LP + 0.8), sg * 2.5, dk); settle();
    chk(!walkTo(st.s0 + f * (LP + 0.8), sg * 4.0, 3) && Math.abs(so().o) <= SVC_IN - R + 1e-6 && near(W.y, dk, 1e-6), 'stair side holds from the track bed');
  }
  ok(bad.length === 0, `${n} platform ends (${bad.length} problems${bad.length ? ': ' + bad.slice(0, 4).join('; ') : ''})`);
}
section('the viaduct parapets still hold');
{
  const s = (ST[3].s0 + ST[4].s0) / 2;
  place(s, 2, deckAt(s)); settle();
  ok(!walkTo(s, 8, 3) && near(so().o, PARA_IN - R, 1e-6) && near(W.y, deckAt(s), 1e-6), `held at the parapet (o ${so().o.toFixed(2)})`);
  ok(!walkTo(s, -8, 4) && near(so().o, -(PARA_IN - R), 1e-6), 'both sides');
  ok(walkTo(s + 150, -2, 60) && near(W.y, deckAt(s + 150), 1e-6), 'walks along the track bed');
}

// ------------------------------------------------------------------ 3. the stalled train
section('the stalled train, reached along the track from both stations');
{
  const step = dt => metro.update(dt, { x: W.x, z: W.z, y: W.y, day: 0.5 });
  stl.reset(); let w = 0; while (!stl.shown && w < 600) { step(0.5); w += 0.5; }
  ok(stl.shown, `shown (after ${w} s)`);
  const info = stl.info(), SEC = ST[D.stalled.SEC], MOT = ST[D.stalled.MOT];
  console.log(`  ${SEC.en} far platform end s ${(SEC.s0 + LP).toFixed(1)}, ${MOT.en} near end s ${(MOT.s0 - LP).toFixed(1)}, train ${(info.sMid - HALF_L).toFixed(0)}..${(info.sMid + HALF_L).toFixed(0)}`);
  const walk = (s, o, t = 200) => { for (let k = 0; k < t * 60; k++) { const e = step(1 / 60); if (e) return 'rescued'; if (walkTo(s, o, 1e-9)) return true; } return false; };
  for (const [st, f, sg] of [[SEC, 1, -1], [SEC, 1, 1], [MOT, -1, -1], [MOT, -1, 1]]) {
    place(st.s0 + f * (LP - 6), sg * 4.6, st.pY); settle();
    const r1 = walk(st.s0 + f * (LP + 1), sg * 3.95, 10), r2 = r1 === true && walk(st.s0 + f * (LP + GATE_RUN + 1.5), sg * 3.95, 10);
    const goal = info.sMid - f * (HALF_L + 1.5), r3 = r2 === true && walk(goal, sg * 3.95);
    ok(r3 === true && near(W.y, deckAt(goal), 1e-6), `${st.en} (${sg < 0 ? 'gate' : 'train'} side): down the service stair and along the cess to the train (${[r1, r2, r3].join(', ')})`);
    if (sg < 0) { const r4 = walk(goal, -2, 10) === true && walk(info.sMid, -2, 60) === true; ok(r4 && near(W.y, deckAt(info.sMid), 1e-6), `${st.en}: along the -2 track bed beside the train`); }
  }
  { const g = info.gates; ok(g.length === 2 && g.every(q => near(metro.heightAt(q.x, q.z, q.y), q.y, 1e-6)), 'info().gates are on the track bed'); }
  stl.setActive(false); for (let k = 0; k < 2400 && D.stalled.block(); k++) step(0.5);
  ok(!stl.shown && !D.stalled.block(), 'stalled train hidden again');
}

// ------------------------------------------------------------------ 4. trains
section('trains: walkers on the track are put aside, trains never change');
{
  const ref = await build(); // the same line without a walker
  for (const m of [metro, ref]) m.debug.setClock(0);
  let rescues = [], inBody = 0, extra = 0, sameObj = true, lastSpot = null;
  const watch = (s, o, waitMax) => { // stand at (s, o) on the track bed until rescued, then on until the train has passed
    place(s, o, deckAt(s)); settle(); let spot = null, tr0 = null, after = 0;
    for (let t = 0; t < waitMax; t += 1 / 20) {
      const e = metro.update(1 / 20, { x: W.x, z: W.z, y: W.y, day: 0.5 }); ref.update(1 / 20, { x: 0, z: 0, y: 0, day: 0.5 });
      for (let k = 0; k < metro.trains.length; k++) { const a = metro.trains[k], b = ref.trains[k]; if (Math.abs(a.x - b.x) > 1e-9 || Math.abs(a.z - b.z) > 1e-9 || a.speed !== b.speed) extra++; }
      if (e) {
        if (lastSpot && e !== lastSpot) sameObj = false; lastSpot = e;
        if (spot) { extra++; continue; }
        D.locate(W.x, W.z); const ws = D.L.s, wo = D.L.o; // the train on the walker's track, nose nearest
        tr0 = metro.trains.filter(tr => Math.abs(wo - D.trackO(tr, ws)) < HALF_W + 0.3).map(tr => ({ tr, u: (ws - tr.s) * tr.f - HALF_L })).sort((a, b) => Math.abs(a.u) - Math.abs(b.u))[0];
        spot = { x: e.x, y: e.y, z: e.z, msg: e.msg, pushed: e.pushed, nameEn: e.nameEn, u: tr0 ? tr0.u : NaN, v: tr0 ? tr0.tr.speed : NaN };
        W.x = e.x; W.z = e.z; W.y = e.y; W.vy = 0;
      }
      move(0, 0, 1 / 20);
      if (spot) { // nobody inside a train body while it passes
        D.locate(W.x, W.z); const ws = D.L.s, wo = D.L.o;
        for (const tr of metro.trains) { const u = (ws - tr.s) * tr.f, d = wo - D.trackO(tr, ws); if (Math.abs(u) < HALF_L && Math.abs(d) < HALF_W + R - 0.02 && Math.abs(W.y - deckAt(ws)) < 1.25) inBody++; }
        if (tr0 && Math.abs((ws - tr0.tr.s) * tr0.tr.f) > HALF_L + 20 && ++after > 10) break;
      }
    }
    return spot;
  };
  // between stations, on the +2 track (trains towards the higher stations)
  const sA = (ST[2].s0 + ST[3].s0) / 2;
  const sp1 = watch(sA, 2, 1600);
  ok(!!sp1, 'a walker on the +2 track between stations is rescued');
  if (sp1) console.log(`  rescued between stations: nose ${sp1.u.toFixed(1)} m away at ${(sp1.v * 3.6).toFixed(0)} km/h`);
  if (sp1) {
    D.locate(sp1.x, sp1.z);
    ok(near(D.L.o, CESS_O, 0.01) && near(sp1.y, deckAt(D.L.s), 1e-6) && near(D.L.s, sA, 0.01), `put on the cess beside the track (o ${D.L.o.toFixed(2)}, y ${sp1.y.toFixed(2)})`);
    ok(sp1.u > 0 && sp1.u <= 1.5 + sp1.v * 0.6 + 0.01 && sp1.v > 5, `before the train got there (nose ${sp1.u.toFixed(1)} m away at ${(sp1.v * 3.6).toFixed(0)} km/h)`);
    ok(sp1.pushed === true && typeof sp1.msg === 'string' && sp1.msg.length > 5, `msg: ${sp1.msg}`);
  }
  // in a station, on the open platform end of the -2 track
  const st = ST[4]; const sp2 = watch(st.s0 + LP - END_OPEN / 2, -2, 1600);
  ok(!!sp2, `a walker on the track at ${st.en}'s platform end is rescued`);
  if (sp2) {
    D.locate(sp2.x, sp2.z);
    ok(near(sp2.y, st.pY, 1e-9) && near(D.L.o, -(PSD + 1.2), 0.01) && near(metro.heightAt(sp2.x, sp2.z, sp2.y), st.pY, 1e-9) && sp2.nameEn === st.en, `put on the platform (o ${D.L.o.toFixed(2)}, y ${sp2.y.toFixed(2)})`);
  }
  // on a service stair, low down, beside the track: in the station's track zone, so onto the platform too
  ok(inBody === 0, `nobody inside a passing train (${inBody})`);
  ok(extra === 0, `trains identical to a line without walkers, one rescue each (${extra})`);
  ok(sameObj, 'the rescue spot is one reused object');

  // nobody rescued who is not in danger: on the cess, on the platform, on the other track
  let wrong = 0;
  const safe = [[sA, CESS_O, deckAt(sA)], [sA, -CESS_O, deckAt(sA)], [st.s0, 5, st.pY], [st.s0 + 20, -5, st.pY]];
  for (let t = 0; t < 900; t += 0.25) { metro.update(0.25, { x: 0, z: 0, y: 0 }); for (const [s, o, y] of safe) { const [x, z] = at(s, o); if (D.track.trackGuard(x, z, y)) wrong++; } }
  ok(wrong === 0, `walkers on the cess and the platforms are never moved (${wrong})`);

  // a standing train is solid: pushed out sideways (between the tracks along a platform) or off its nose
  let tr = null; for (let t = 0; t < 1200 && !tr; t += 0.5) { metro.update(0.5, { x: 0, z: 0, y: 0 }); tr = metro.trains.find(q => q.stopped && q.station > 0 && q.station < ST.length - 1 && q.dwellLeft > 8); }
  ok(!!tr, 'a train standing at a station');
  if (tr) {
    const s0 = tr.s, ry = D.ryAt(s0), p = { x: 0, z: 0 };
    [p.x, p.z] = at(s0 + 10, tr.oc * 0.9); metro.collide(p, R, ry + DK); D.locate(p.x, p.z);
    ok(near(Math.abs(D.L.o - tr.oc), HALF_W + R, 1e-6) && Math.abs(D.L.o) < Math.abs(tr.oc), `pushed out of the body between the tracks (o ${D.L.o.toFixed(2)})`);
    [p.x, p.z] = at(s0 + tr.f * (HALF_L + 0.2), tr.oc); metro.collide(p, R, ry + DK); D.locate(p.x, p.z);
    ok(near((D.L.s - s0) * tr.f, HALF_L + R, 1e-6) && near(D.L.o, tr.oc, 1e-6), 'pushed off the nose');
    ok(D.track.trackGuard(...at(s0 + 10, tr.oc), ry + DK) !== null, 'inside a standing train: rescued onto the platform');
  }
}

console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
