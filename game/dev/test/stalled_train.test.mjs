// stalled_train.test.mjs: the story's stalled metro train (metro.stalled) and metro.haltTrain, in node.
//   node game/dev/test/stalled_train.test.mjs            (from the repo root; a few seconds)
//   node game/dev/test/stalled_train.test.mjs --no-head  (skip the comparison with the committed metro.js)
//   node game/dev/test/stalled_train.test.mjs --roads    (build roads.js first, as main.js does: real rail levels and columns)
// Builds the metro from game/world/base.json with a three.js stub (no roads: rail level is flat 12.5 m), then:
//   1. pure helpers: driveStep (40 km/h cap, gentle braking, stops exactly at the platform), clampToBoxes
//   2. with the stalled train inactive (the default) the line behaves exactly like the committed metro.js
//      (trains over a whole timetable cycle, heightAt / collide / escapeTrack / prompt on points around the line, away
//      from the track bed, platform ends and service stairs that the track access changed: metro_track.test.mjs)
//   3. the rescue: service stairs from Secretariat's platform down to the deck, jammed doors (closed body, prompt),
//      forceDoors, in through a door step, along the cars, the cab, driving into Motijheel with a passenger carried,
//      out onto the platform; service trains turn back at Secretariat meanwhile and never enter the span
//   4. reset / state / snapshot; setActive(false) gives the normal timetable back
//   5. haltTrain: smooth stop between stations, hold, go on, lag made good later
import { readFileSync, mkdirSync, writeFileSync, copyFileSync } from 'fs';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { THREE, stubScene } from './three_stub.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { createMetroAsync, driveStep, clampToBoxes } = await import(pathToFileURL(join(ROOT, 'game', 'metro.js')).href);
const i18n = await import(pathToFileURL(join(ROOT, 'game', 'i18n.js')).href);

let fails = 0, passes = 0;
const ok = (cond, msg) => { if (cond) passes++; else { fails++; console.log('  FAIL', msg); } };
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const section = t => console.log('\n# ' + t);

const M = JSON.parse(readFileSync(join(ROOT, 'game', 'world', 'base.json'), 'utf8'));
let roads = null;
if (process.argv.includes('--roads')) { const { createRoadsAsync } = await import(pathToFileURL(join(ROOT, 'game', 'roads.js')).href); roads = await createRoadsAsync({ THREE, scene: stubScene(), M, lazy: true, createCanvas: () => ({}) }); console.log('(with roads)'); }
const build = fn => fn({ THREE, scene: stubScene(), M, roads, createCanvas: () => ({}) });

// ------------------------------------------------------------------ 1. pure helpers
section('driveStep / clampToBoxes');
{
  const out = { v: 0, s: 0, arrived: false }; let v = 0, s = 0, t = 0, vmax = 0, dmax = 0, prevV = 0; const stop = 600;
  while (t < 300) { driveStep(v, s, stop, 1 / 60, 1, 0, null, out); if (out.v > 0.3) dmax = Math.max(dmax, (prevV - out.v) * 60); prevV = out.v; v = out.v; s = out.s; vmax = Math.max(vmax, v); t += 1 / 60; if (out.arrived) break; }
  ok(out.arrived && s === stop, `full throttle reaches the stop exactly (s ${s.toFixed(2)}, ${t.toFixed(1)} s)`);
  ok(vmax <= 40 / 3.6 + 1e-9 && vmax > 40 / 3.6 - 0.01, `speed capped at 40 km/h (max ${(vmax * 3.6).toFixed(2)})`);
  ok(dmax < 0.75, `automatic braking is gentle (max ${dmax.toFixed(2)} m/s2)`);
  v = 8; s = 0; for (let k = 0; k < 600; k++) { driveStep(v, s, stop, 1 / 60, 0, 1, null, out); v = out.v; s = out.s; }
  ok(v === 0 && s < 50 && !out.arrived, `full brake stops short (${s.toFixed(1)} m), no arrival`);
  v = 0; s = 0; driveStep(v, s, stop, 1 / 60, 0, 0, null, out); ok(out.v === 0 && out.s === 0, 'no input: stays put');
  const B = [0, 10, -1, 1, 9, 12, -0.5, 0.5], o = { u: 0, d: 0 };
  ok(!clampToBoxes(5, 0, 0.4, B, 8, o) && o.u === 5, 'inside a box: unchanged');
  clampToBoxes(5, 0.9, 0.4, B, 8, o); ok(near(o.d, 0.6, 1e-9) && o.u === 5, 'pushed off the side wall');
  clampToBoxes(10.5, 0, 0.4, B, 8, o); ok(near(o.u, 10.5, 1e-9) && o.d === 0, 'through the narrow box (gangway)');
  clampToBoxes(10.5, 0.4, 0.4, B, 8, o); ok(o.u <= 9.6 + 1e-9 || Math.abs(o.d) <= 0.1 + 1e-9, 'corner into the narrow box resolved');
}

// ------------------------------------------------------------------ 2. inactive: identical to the committed metro.js
const metro = await build(createMetroAsync);
const D = metro.debug, SD = D.stalled, stl = metro.stalled;
let head = null;
if (!process.argv.includes('--no-head')) {
  try {
    const dir = join(tmpdir(), 'metro_head_' + process.pid); mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'metro.js'), execSync('git show HEAD:game/metro.js', { cwd: ROOT, maxBuffer: 1 << 26 }));
    copyFileSync(join(ROOT, 'game', 'i18n.js'), join(dir, 'i18n.js'));
    const H = await import(pathToFileURL(join(dir, 'metro.js')).href);
    head = await build(H.createMetroAsync);
  } catch (e) { console.log('  (no comparison with HEAD:', e.message.split('\n')[0] + ')'); }
}
section('inactive stalled train: same line as HEAD');
ok(stl.available, 'stalled train available (Secretariat and Motijheel found, Motijheel the terminus)');
ok(!stl.active && !stl.shown && stl.state().shown === false, 'inactive by default');
const info = stl.info();
console.log(`  span ${info.from.nameEn} ${info.from.s.toFixed(0)} -> ${info.to.nameEn} ${info.to.s.toFixed(0)}, train centre at s ${info.sMid.toFixed(0)}`);
// sample points around the line (both halves of the line, the gate ends, the span, inside where the train will stand)
const PTS = [];
{
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const ss = [info.from.s, info.to.s, info.sMid, info.from.s + 85, info.to.s - 85];
  for (let k = 0; k < 6000; k++) {
    const s = k < 3000 ? ss[k % 5] + (rnd() - 0.5) * (k % 2 ? 200 : 30) : rnd() * D.Ltot, o = (rnd() - 0.5) * 30, y = [0, 7.5, 12.25, 13.6, 14, 12.5, 9][k % 7];
    D.wpos(s, o); PTS.push([D.WPt.x, D.WPt.z, y]);
  }
}
// the track access (metro_track.test.mjs) changed the track bed, the platform edges and ends and the service stairs
const trackArea = (x, z) => { if (!D.locate(x, z)) return false; const s = D.L.s, ao = Math.abs(D.L.o), st = D.stationOfS(s); return ao < 5.2 || (!!st && Math.abs(Math.abs(s - st.s0) - 85) < 9 && ao < 10.5); };
const PTS0 = PTS.filter(([x, z]) => !trackArea(x, z));
const sampleAll = m => PTS0.map(([x, z, y]) => { const p = { x, z }; const hit = m.collide(p, 0.4, y); const e = m.escapeTrack(x, z, y); const pr = m.prompt(x, z, y); return [m.heightAt(x, z, y), +p.x.toFixed(6), +p.z.toFixed(6), hit, e ? e.x.toFixed(4) : '', pr ? pr.id : '']; });
if (head) {
  ok(JSON.stringify({ ...metro.stats, buildMs: 0, triangles: 0 }) === JSON.stringify({ ...head.stats, buildMs: 0, triangles: 0 }), 'stats identical (columns, stations, ...; triangles: the service stairs)');
  const a = sampleAll(metro), b = sampleAll(head); let diff = 0, first = -1;
  for (let i = 0; i < a.length; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) { diff++; if (first < 0) first = i; }
  ok(diff === 0, `heightAt / collide / escapeTrack / prompt identical on ${a.length} points` + (diff ? ` (${diff} differ, first ${JSON.stringify(PTS0[first])}: ${JSON.stringify(a[first])} vs ${JSON.stringify(b[first])})` : ''));
  let td = 0;
  for (let t = 0; t < D.Tc() + 30; t += 7) {
    metro.update(7, { x: 0, z: 0, y: 0, day: 0.5 }); head.update(7, { x: 0, z: 0, y: 0, day: 0.5 });
    for (let k = 0; k < metro.trains.length; k++) { const p = metro.trains[k], q = head.trains[k]; if (Math.abs(p.x - q.x) > 1e-6 || Math.abs(p.z - q.z) > 1e-6 || p.stopped !== q.stopped || p.next !== q.next) td++; }
  }
  ok(td === 0, `service trains identical over a whole cycle (${td} differences)`);
  const im = D.IM, imh = head.debug.IM; let md = 0; for (const k in im) for (let i = 0; i < im[k].instanceMatrix.array.length; i++) if (Math.abs(im[k].instanceMatrix.array[i] - imh[k].instanceMatrix.array[i]) > 1e-4) md++;
  ok(md === 0, 'train instance matrices identical');
  head = null;
}

// ------------------------------------------------------------------ 3. the rescue
section('activate: trains turn back at Secretariat');
const SEC = SD.SEC, MOT = SD.MOT, SS0 = D.ST[SEC].s0, SM0 = D.ST[MOT].s0, LP = 85;
const step = (dt = 1 / 30, at) => metro.update(dt, Object.assign({ day: 0.2 }, at || { x: 0, z: 0, y: 0 }));
stl.reset();
let waited = 0; while (!stl.shown && waited < 400) { step(0.5); waited += 0.5; }
ok(stl.shown && SD.block(), `shown, trains turning back (after ${waited} s)`);
ok(SD.XGM.cross.visible, 'crossover shown');
{ // a full cycle: no service train beyond Secretariat; held trains don't jump
  const prev = metro.trains.map(t => ({ x: t.x, z: t.z })); let beyond = 0, jump = 0, held = 0, crossed = 0;
  for (let t = 0; t < D.Tc() + 60; t += 0.5) {
    step(0.5);
    metro.trains.forEach((tr, k) => {
      if (tr.s > SS0 + 1) beyond++; if (tr.station === SEC && tr.stopped && tr.dwellLeft > 100) held++; if (tr.cross === 3) crossed++;
      const d = Math.hypot(tr.x - prev[k].x, tr.z - prev[k].z); if (d > 22 * 0.5 + 0.5) jump++; prev[k].x = tr.x; prev[k].z = tr.z;
    });
  }
  ok(beyond === 0, `no service train past Secretariat in a whole cycle (${beyond})`);
  ok(jump === 0, `no train jumps (${jump})`);
  ok(held > 0 && crossed > 0, `trains hold at Secretariat (${held}) and leave over the crossover (${crossed})`);
}
const st0 = stl.state();
ok(st0.doors === 'jammed' && !st0.moving && !st0.arrived && near(st0.s, info.sMid, 1e-6), 'halted mid-span, doors jammed');
console.log(`  train at x ${st0.x.toFixed(1)} z ${st0.z.toFixed(1)} y ${st0.y.toFixed(2)}; cycle ${D.Tc().toFixed(0)} s`);

// a walker like main.js's: heightAt snap (up to 0.4 m up, 0.3 m down), gravity otherwise, collide after each move
const W = { x: 0, z: 0, y: 0, vy: 0 }, R = 0.4;
const place = (s, o, y) => { D.wpos(s, o); W.x = D.WPt.x; W.z = D.WPt.z; W.y = y; W.vy = 0; };
function move(dx, dz, dt = 1 / 60) {
  const prev = W.y; W.x += dx; W.z += dz;
  W.vy -= 14 * dt; W.y += W.vy * dt;
  metro.collide(W, R, W.y);
  const h = metro.heightAt(W.x, W.z, Math.max(W.y, prev));
  if (h >= W.y - 0.3 && h <= prev + 0.4) { W.y = h; W.vy = 0; } else if (W.y < 0) { W.y = 0; W.vy = 0; }
}
const so = () => { D.locate(W.x, W.z); return { s: D.L.s, o: D.L.o }; };
const dk = () => railAt(so().s) - 0.25, fl = () => railAt(so().s) + 1.1; // track deck, car floor where the walker is
function walkTo(s, o, maxT = 60, speed = 4.4) { // straight at a point in (s, o); returns true when there
  for (let t = 0; t < maxT; t += 1 / 60) {
    D.wpos(s, o); const dx = D.WPt.x - W.x, dz = D.WPt.z - W.z, d = Math.hypot(dx, dz); if (d < 0.08) return true;
    const k = Math.min(d, speed / 60) / d; move(dx * k, dz * k);
  }
  return false;
}
const railAt = s => D.ryAt(s), platY = D.ST[SEC].pY;
const flAt = (x, z) => { D.locate(x, z); return railAt(D.L.s) + 1.1; };

section('service stairs: Secretariat platform down to the walkway');
place(SS0 + LP - 6, -4.6, platY); move(0, 0);
ok(near(W.y, platY, 1e-6), 'on the platform at the gate end');
ok(walkTo(SS0 + LP + 1.4, -3.75), 'through the gate onto the stairs');
ok(W.y < platY - 0.3 && W.y > dk() + 0.3, `half way down the stairs (y ${W.y.toFixed(2)})`);
ok(walkTo(SS0 + LP + 5, -3.0) && near(W.y, dk(), 0.01), `down on the track deck (y ${W.y.toFixed(2)})`);
ok(metro.escapeTrack(W.x, W.z, W.y) === null, 'escapeTrack leaves walkway walkers alone');
// and back up again
ok(walkTo(SS0 + LP + 1.0, -3.9) && walkTo(SS0 + LP - 3, -4.4) && near(W.y, platY, 1e-6), 'back up the stairs onto the platform');
ok(walkTo(SS0 + LP + 5, -3.0) && near(W.y, dk(), 0.01), 'and down again');
ok(walkTo(info.sMid - 70, -1.2, 120) && near(W.y, dk(), 0.01), 'along the walkway to the stalled train');
{ const t = metro.stalled.state(); console.log(`  walker at the rear of the train, ${Math.hypot(W.x - t.x, W.z - t.z).toFixed(1)} m from its centre`); }

section('jammed doors');
{ const dp = stl.door(W.x, W.z), cbp = stl.cab(), pp = stl.pos(); ok(dp && cbp && pp && Math.abs(dp.y - dk()) < 0.01 && Math.abs(cbp.y - (railAt(info.sMid) + 1.1)) < 0.05 && Math.hypot(pp.x - stl.state().x, pp.z - stl.state().z) < 1e-9, 'story points: pos, door, cab'); const p2 = stl.prompt(dp.x, dp.z, dp.y); ok(p2 && p2.id === 'metro:stalled:force', 'standing at door() gives the force prompt'); }
const uDoor = 30 + 2.3; // car 1 (second from the front), its forward middle door
ok(walkTo(info.sMid + uDoor, -1.0, 60) && near(W.y, dk(), 0.01), 'beside a door on the inner side');
let pr = stl.prompt(W.x, W.z, W.y);
ok(pr && pr.id === 'metro:stalled:force' && pr.text.length > 3 && pr.hint, `prompt: ${pr && pr.text}`);
ok(!walkTo(info.sMid + uDoor, 1.0, 3), 'the closed body stops the walker');
ok(so().o < 2 - 1.47 - R + 0.02, `held outside the body (o ${so().o.toFixed(2)})`);
i18n.lang === 'bn' && ok(/[ঀ-৿]/.test(pr.text), 'Bangla prompt by default');
const fr = stl.interact('metro:stalled:force');
ok(fr && fr.doors === 'open' && fr.msg && stl.doors === 'open', `forceDoors: ${fr && fr.msg}`);
ok(stl.forceDoors() === null, 'forcing twice does nothing');
for (let k = 0; k < 60; k++) step(1 / 30);
ok(stl.prompt(W.x, W.z, W.y) === null, 'no force prompt once open');
ok(D.stalled.CPS.length === 6, 'car poses');

section('in through the door, along the train');
ok(walkTo(info.sMid + uDoor, -1.0) && walkTo(info.sMid + uDoor, 0.2, 10) && W.y > dk() + 0.5 && W.y < fl() - 0.1, `up the detrainment step (y ${W.y.toFixed(2)})`);
ok(walkTo(info.sMid + uDoor, 1.4, 10), 'through the door');
ok(near(W.y, fl(), 0.02), `on the car floor (y ${W.y.toFixed(2)})`);
ok(metro.escapeTrack(W.x, W.z, W.y) === null, 'escapeTrack leaves passengers alone');
ok(walkTo(info.sMid + uDoor, 2.0 + 1.42, 3) === false && so().o < 2 + 1.42 - R + 0.01, `the far wall holds (o ${so().o.toFixed(2)})`);
ok(walkTo(info.sMid + 10, 2.0) && near(W.y, fl(), 0.02), 'through the gangway into the next car');
ok(walkTo(info.sMid + 40, 2.0) && walkTo(info.sMid + 50 + 7.6, 2.0), 'forward to the cab door');
ok(so().s - info.sMid <= 58.15 - R + 0.01, 'the cab wall holds');
pr = stl.prompt(W.x, W.z, W.y);
ok(pr && pr.id === 'metro:stalled:cab', `cab prompt: ${pr && pr.text}`);
const mp = stl.muftiPose();
ok(mp && near(metro.heightAt(mp.x, mp.z, mp.y), mp.y, 1e-6) && near(mp.y, flAt(mp.x, mp.z), 0.05), `muftiPose on the car floor (${mp.x.toFixed(1)}, ${mp.y.toFixed(2)}, ${mp.z.toFixed(1)})`);
{ const p = { x: mp.x, z: mp.z }; metro.collide(p, 0.35, mp.y); ok(near(p.x, mp.x, 1e-9) && near(p.z, mp.z, 1e-9), 'the Mufti stands clear of the walls'); }
{ D.locate(mp.x, mp.z); const o0 = D.L.o, fx = -Math.sin(mp.yaw), fz = -Math.cos(mp.yaw); D.locate(mp.x + fx * 0.5, mp.z + fz * 0.5); const wrap = v => Math.atan2(Math.sin(v), Math.cos(v));
  ok(D.L.o < o0 - 0.45 && o0 > 2.5 && Math.abs(wrap(mp.modelYaw - mp.yaw - Math.PI)) < 1e-9, 'he faces the open (inner) doors'); }

section('driving into Motijheel');
// a passenger standing in car 3
const P = { x: 0, z: 0, y: 0 }; D.wpos(info.sMid - 5, 1.6); P.x = D.WPt.x; P.z = D.WPt.z; P.y = railAt(info.sMid - 5) + 1.1;
const ec = stl.interact('metro:stalled:cab');
ok(ec && ec.cab && stl.inCab && ec.msg, `enterCab: ${ec && ec.msg}`);
let cp = stl.cabPose(); ok(cp && cp.y > cp.floorY + 0.8 && Math.abs(cp.yaw - (cp.heading - Math.PI / 2)) < 1e-9, 'cab pose (eye above the floor, yaw = heading - PI/2)');
pr = stl.prompt(W.x, W.z, W.y); ok(pr && pr.id === 'metro:stalled:drive', `in the cab: ${pr && pr.text}`);
{
  let t = 0, vmax = 0, dmax = 0, pv = 0, worst = 0, ok2 = true;
  stl.setInput(1, 0);
  while (!stl.arrived && t < 240) {
    step(1 / 60); t += 1 / 60;
    const c = stl.carry(P.x, P.y, P.z);
    if (stl.state().moving && !c) ok2 = false;
    if (c) { P.x += c.dx; P.z += c.dz; P.y += c.dy; }
    const p = { x: P.x, z: P.z }; metro.collide(p, 0.4, P.y); worst = Math.max(worst, Math.hypot(p.x - P.x, p.z - P.z)); // stays where it is in the car
    const h = metro.heightAt(P.x, P.z, P.y); if (h > -Infinity) P.y = h;
    const v = stl.state().speed; vmax = Math.max(vmax, v); if (v > 0.3) dmax = Math.max(dmax, (pv - v) * 60); pv = v;
    if (metro.escapeTrack(P.x, P.z, P.y)) ok2 = false;
  }
  ok(stl.arrived && stl.state().arrived && near(stl.state().s, info.sStop, 1e-6), `arrived at Motijheel after ${t.toFixed(0)} s`);
  ok(vmax <= 40 / 3.6 + 1e-6, `top speed ${(vmax * 3.6).toFixed(1)} km/h`);
  ok(dmax < 0.8, `gentle braking (max ${dmax.toFixed(2)} m/s2)`);
  ok(ok2 && worst < 0.01, `the passenger rode along, never pushed (${worst.toFixed(3)} m) or rescued`);
  D.locate(P.x, P.z); ok(near(D.L.s - info.sStop, info.sMid - 5 - info.sMid, 0.3) && near(D.L.o, 1.6, 0.05), `passenger still in car 3 (u ${(D.L.s - info.sStop).toFixed(2)}, o ${D.L.o.toFixed(2)})`);
  ok(near(P.y, D.ST[MOT].pY, 0.02), 'passenger at platform level');
}
pr = stl.prompt(W.x, W.z, W.y); ok(pr && pr.id === 'metro:stalled:exit', `arrived: ${pr && pr.text}`);
const xc = stl.interact(pr.id); ok(xc && !xc.cab && !stl.inCab, `exitCab: ${xc && xc.msg}`);
W.x = xc.x; W.z = xc.z; W.y = xc.y; W.vy = 0; move(0, 0);
for (let k = 0; k < 60; k++) step(1 / 30); // the platform-side doors slide open
ok(near(W.y, D.ST[MOT].pY, 0.02), 'out of the cab, standing in the front car');
{
  const sOut = info.sStop + 30 + 2.3; // car 1's door, outer side faces the platform
  ok(walkTo(sOut, 2.0) && walkTo(sOut, 4.6, 10), 'out through the outer door');
  const q = so(); ok(q.o > 3.65 + R - 0.01 && near(W.y, D.ST[MOT].pY, 1e-6), `on Motijheel's platform (o ${q.o.toFixed(2)}, y ${W.y.toFixed(2)})`);
  ok(walkTo(sOut, 6.5) && metro.escapeTrack(W.x, W.z, W.y) === null, 'walks on along the platform');
  ok(walkTo(sOut, 4.4) && walkTo(sOut, 2.0, 10) && near(W.y, D.ST[MOT].pY, 0.02), 'and back in (the screen doors stand open at the train doors)');
  ok(walkTo(sOut - 2.3, 2.0) && !walkTo(sOut - 2.3, 4.6, 3) && so().o < 2 + 1.42 - R + 0.01, `between doors the car side holds (o ${so().o.toFixed(2)})`);
}

section('state, snapshot, reset');
const s1 = stl.state(); ok(s1.arrived && !s1.moving && s1.doors === 'open' && s1.blocking, 'state after arrival');
const snap = stl.snapshot(); ok(snap.ar === 1 && snap.d === 3 && near(snap.s, info.sStop, 0.01), 'snapshot');
stl.reset(); for (let k = 0; k < 4; k++) step(0.25);
const s2 = stl.state(); ok(s2.doors === 'jammed' && !s2.arrived && near(s2.s, info.sMid, 1e-6) && s2.shown && !s2.power, 'reset: halted mid-span, jammed, dark');
stl.applySnapshot(snap); for (let k = 0; k < 30; k++) step(1 / 30);
ok(stl.arrived && stl.doors === 'open' && near(stl.state().s, info.sStop, 0.5), 'applySnapshot (a remote driver\'s state)');
stl.reset(); stl.applySnapshot({ a: 1, s: info.sMid + 100, v: 5, d: 1, ar: 0, pw: 1 }); for (let k = 0; k < 30; k++) step(1 / 30);
ok(near(stl.state().s, info.sMid + 105, 1.5), `follows a moving remote train (s ${stl.state().s.toFixed(1)})`);

section('deactivate: the normal timetable comes back');
stl.setActive(false); let tw = 0; while (SD.block() && tw < 600) { step(0.5); tw += 0.5; }
ok(!stl.shown && !SD.block() && !SD.XGM.cross.visible, `hidden, turn-back off after ${tw} s`);
{ D.wpos(info.sMid, 0); const e = metro.escapeTrack(D.WPt.x, D.WPt.z, 12.3); ok(!!e, 'the span is track again (escapeTrack works)'); }
{ let seen = false; for (let t = 0; t < D.Tc(); t += 2) { step(2); if (metro.trains.some(tr => tr.s > SS0 + 200 && tr.s < SM0 - 200)) seen = true; } ok(seen, 'trains run to Motijheel again'); }

section('haltTrain');
{
  let tr = null, t = 0;
  while (!tr && t < 600) { step(0.5); t += 0.5; tr = metro.haltTrain(20, 0, 0); }
  ok(!!tr, 'a running train halted');
  if (tr) {
    let pv = tr.speed, dmax = 0, stoppedT = 0, inPZ = false; const s0 = tr.s;
    for (let k = 0; k < 120 * 30 && (tr.halt || stoppedT === 0); k++) {
      step(1 / 30); dmax = Math.max(dmax, (pv - tr.speed) * 30); pv = tr.speed;
      if (tr.halted && tr.speed === 0) { stoppedT += 1 / 30; const st = D.stationOfS(tr.s); if (st && Math.abs(tr.s - st.s0) < LP + 62) inPZ = true; }
    }
    ok(dmax < 1.0, `smooth stop (max ${dmax.toFixed(2)} m/s2), ran ${Math.abs(tr.s - s0).toFixed(0)} m`);
    ok(stoppedT >= 19.9 && stoppedT < 21, `held ${stoppedT.toFixed(1)} s`);
    ok(!inPZ, 'stopped clear of the stations');
    ok(!tr.halted && tr.lag > 20, `going again (lag ${tr.lag.toFixed(1)} s)`);
    let tl = 0; while (tr.lag > 0 && tl < 4000) { step(1); tl++; }
    ok(tr.lag === 0, `lag made good at the next stations (${tl} s)`);
  }
}

section('English text');
{
  globalThis.document = { documentElement: {}, querySelectorAll: () => [] }; // what i18n.setLang touches
  i18n.setLang('en'); stl.reset(); let w = 0; while (!stl.shown && w < 600) { step(0.5); w += 0.5; }
  D.wpos(info.sMid + 32.3, -0.6); const p = stl.prompt(D.WPt.x, D.WPt.z, D.ryAt(info.sMid) - 0.25);
  ok(p && /Force the jammed doors/.test(p.text) && /mechanic/.test(p.hint), `English prompt: ${p && p.text}`);
  const f = stl.forceDoors(); ok(f && /doors/.test(f.msg), `English message: ${f && f.msg}`);
  stl.setActive(false);
}

console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
