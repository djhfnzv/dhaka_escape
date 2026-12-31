// traffic.js: Dhaka's moving traffic, with people in it: cars, CNGs, buses, legunas, rickshaws, motorcycles and van-garis on
// the road graph (nav.js buildRoadGraph) up to SIM metres round the players. It runs in dev mode and in the opening; at the
// white light every engine dies at once (freeze), and it is cleared when the story moves on (clear).
// They keep to the left, follow one another, take turns at junctions, slow down for bends, go round what is parked in their
// lane when nothing comes the other way, stop for people, honk when blocked, and light their lamps at dusk. The player's
// vehicle can knock them (main.js gives those near by a physics body). In co-op the room's host runs it and the others show it.
//
//   const tr = createTraffic({ THREE, scene, fleet, NG, M, MOD, VT, mats: { paint(k), trim, glass, cabin, blob }, cabins: { type: geometry }, blocked(x, z, r), obstacles(), honk(x, z, t), body: { add(c), move(c), remove(c), awake(c) }, createInterp })
//   tr.people = createDrivers(...)
//   tr.update(dt, { foci: [{ x, z }] (the local player first), camYaw (atan2 of the direction behind the camera: x = sin, z = cos), active, night, level 0..1, follow })
//   tr.freeze()   tr.clear()   tr.count   tr.list   tr.near(x, z, r)   tr.knock(n, pose)   tr.rows(foci)   tr.show(message)
const SIM = 500, MAX = 84, OUT = 540, BEHIND = 80, HIDDEN = 290, BODY = 55;
export const TRAFFIC_TYPES = ['sedan', 'cng', 'rick', 'bus', 'leguna', 'moto', 'van'];
const MIX = [['sedan', 0.34], ['cng', 0.2], ['rick', 0.17], ['moto', 0.12], ['bus', 0.08], ['leguna', 0.05], ['van', 0.04]]; // (a type whose model is missing is skipped)
const CAP = { sedan: 40, cng: 26, rick: 24, bus: 10, moto: 16, leguna: 8, van: 8 };
const SPEED = { sedan: 9.5, cng: 7.5, rick: 3.6, bus: 7, moto: 10, leguna: 7, van: 3 }; // m/s cruising: Dhaka at rush hour
const TWO = { sedan: 4, cng: 3.5, rick: 3.5, bus: 5, moto: 3.5, leguna: 4, van: 3.5 }, ONE = 3.3; // the narrowest road each drives: two-way, one-way
const COLS = { sedan: [0xf2f2ef, 0xe8e4da, 0xb9bdc3, 0x17191c, 0x6b7076, 0x5c1621, 0x223f72], cng: [0x2f8a3e, 0x3a9a48, 0x2b7a36], rick: [0xe8317a, 0x19a7a0, 0xf6b93b, 0x2f6fd6, 0xd93a2b], bus: [0xb8322a, 0x2a5aa8, 0x2f8a55, 0xd9a21b, 0x7a2e8c], moto: [0x17191c, 0xc0392b, 0x2a5aa8, 0xb9bdc3], leguna: [0x2f6fd6, 0xd93a2b, 0x2f8f3a, 0xe0e0d8, 0xf6b93b], van: [0x2f6fd6, 0x46b04a, 0xd93a2b, 0x8e6b3a] };
const RIDERS = { rick: [1], cng: [1], bus: [1, 3, 5, 8], sedan: [1] }; // seats that may be taken besides the driver's
const SEEN = { sedan: 34, bus: 34 }; // m: further off their glass is drawn dark (fleet.js), nobody to see inside

export function createTraffic(o) {
  const { THREE, scene, NG, M, MOD, VT } = o;
  const R = M.roads, INFO = M.roadInfo || [];
  const pools = {}, M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), Sc = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
  for (const k of TRAFFIC_TYPES) {
    const m = MOD[k], T = VT[k]; if (!m || !T) continue;
    const shade = new THREE.PlaneGeometry(T.hl * 2 + 0.6, T.hw * 2 + 0.7).rotateX(-Math.PI / 2).translate(0, 0.21, 0), open = m.trimOpen && m.glass;
    pools[k] = o.fleet.pool({ paint: [m.paint, o.mats.paint(k)], trim: [m.trimStatic, o.mats.trim], trimNear: open ? [m.trimOpen, o.mats.trim] : null, glass: open ? [m.glass, o.mats.glass] : null,
      inside: o.cabins?.[k] ? [o.cabins[k], o.mats.cabin] : null, shade: [shade, o.mats.blob], cap: CAP[k], r: Math.hypot(T.hl, T.hw) + 0.4, h: k === 'bus' ? 3.4 : 2.2 });
  }
  // lamps: two head and two tail per vehicle, small glowing quads (no real lights: those recompile every material)
  const lampMax = 4 * MAX + 40;
  const lamps = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.22, 0.12), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false }), lampMax);
  lamps.count = 0; lamps.frustumCulled = false; lamps.setColorAt(0, C.setHex(0xffffff)); scene.add(lamps);

  let cars = [], frozen = false, spawnT = 0, nextN = 1, following = false, tick = 0, heard = -1e9;
  const hold = new Map(); // junction node -> { c, seg, until }: whose turn it is
  const width = s => R[NG.segR[s]][0], oneway = s => (INFO[NG.segR[s]] || [5, 0])[1] & 1, lanes = w => w >= 6.3 ? Math.floor((w - 2) / 2.2) : 1;
  const okSeg = (s, t) => { // a road this vehicle drives: on the ground, wide enough, a real road (not a footway or steps)
    if (NG.segHA[s] !== 0 || NG.segHB[s] !== 0 || NG.FD[s] === Infinity || NG.segCls[s] > 6) return false;
    const fl = (INFO[NG.segR[s]] || [5, 0])[1]; if (fl & (2 | 8 | 16)) return false;
    return width(s) >= (fl & 1 ? ONE : TWO[t]) && (t !== 'bus' || NG.segCls[s] <= 4);
  };
  const okDir = (s, fwd) => fwd || !oneway(s);
  const pickType = () => { let r = Math.random(); for (const [k, w] of MIX) if ((r -= w) <= 0) return pools[k] ? k : 'sedan'; return 'sedan'; };
  const typeCount = k => cars.reduce((n, c) => n + (c.t === k), 0);
  const nearest = (f, x, z) => { let d = 1e9; for (const q of f) d = Math.min(d, Math.hypot(q.x - x, q.z - z)); return d; };
  const drop = c => { if (c.body) { c.body = false; o.body?.remove(c); } };

  // metres to the left of the road's middle, for the way it drives
  function lateral(c, w, one, lane) {
    if (!one) return c.dodge > 0 ? -w * 0.2 : w / 4;
    if (w < 4.9) return 0;
    const n = lanes(w), k = c.t === 'bus' ? n - 1 : Math.min(n - 1, lane); // (the leftmost 2 m are for parked vehicles)
    return w / 2 - 3.1 - 2.2 * k - (c.t === 'bus' ? 0.15 : 0);
  }
  function point(c, u, lane, out) {
    const s = c.s, a = c.fwd ? NG.segA[s] : NG.segB[s], b = c.fwd ? NG.segB[s] : NG.segA[s], L = NG.segL[s], f = Math.min(1, u / L);
    const ax = NG.X[a], az = NG.Z[a], fx = (NG.X[b] - ax) / L, fz = (NG.Z[b] - az) / L, l = lateral(c, width(s), oneway(s), lane);
    out.x = ax + fx * L * f + fz * l; out.z = az + fz * L * f - fx * l; out.fx = fx; out.fz = fz; return out;
  }
  const _p = {}, _q = {};
  function place(c) { point(c, c.u, c.lane, _p); c.tx = _p.x; c.tz = _p.z; c.fx = _p.fx; c.fz = _p.fz; c.ta = Math.atan2(-_p.fz, _p.fx); }
  function choose(c) { // the road after this one: mostly straight on; null at a dead end
    const node = c.fwd ? NG.segB[c.s] : NG.segA[c.s], opts = [];
    for (let e = NG.off[node]; e < NG.off[node + 1]; e++) {
      const s = NG.eSeg[e], fwd = !!NG.eFwd[e]; if (s === c.s || !okSeg(s, c.t) || !okDir(s, fwd)) continue;
      const b = fwd ? NG.segB[s] : NG.segA[s], L = NG.segL[s], ex = (NG.X[b] - NG.X[node]) / L, ez = (NG.Z[b] - NG.Z[node]) / L;
      const turn = ex * c.fx + ez * c.fz; if (turn < -0.3) continue; // no sharp turns back
      opts.push({ s, fwd, turn, w: 0.3 + Math.max(0, turn) * 2.6 + (NG.segCls[s] <= NG.segCls[c.s] ? 0.8 : 0) });
    }
    if (!opts.length) return null;
    let r = Math.random() * opts.reduce((n, x) => n + x.w, 0); return opts.find(x => (r -= x.w) <= 0) || opts[0];
  }
  function onward(c) { // onto the next road
    const nx = c.nx === undefined ? choose(c) : c.nx; c.nx = undefined; c.dodge = 0;
    if (!nx) { c.gone = true; if (!okDir(c.s, !c.fwd)) return false; c.fwd = !c.fwd; c.u = 0; return true; } // a dead end: turns round (or, out of sight, is gone)
    c.s = nx.s; c.fwd = nx.fwd; c.u = 0; return true;
  }
  function add(t, s, fwd, u) {
    const n = nextN++, c = { n, t, s, fwd, u, lane: (Math.random() * lanes(width(s))) | 0, v: 0, vmax: SPEED[t] * (0.8 + Math.random() * 0.4), wait: 0, honked: 0, dodge: 0, look: 0, y: 0, ci: (Math.random() * COLS[t].length) | 0 };
    place(c); c.x = c.tx; c.z = c.tz; c.a = c.ta; c.v = c.vmax * 0.7; return c;
  }
  function spawn(f, camYaw, fresh) {
    let t = pickType(); if (typeCount(t) >= CAP[t]) t = 'sedan'; if (typeCount(t) >= CAP[t]) return;
    const at = f[(Math.random() * f.length) | 0];
    for (let k = 0; k < 8; k++) {
      // somewhere in the area; once it runs, only where nobody sees it appear (far off, or behind the camera)
      const ang = Math.random() * 6.283, d = fresh ? 30 + Math.random() * (SIM - 30) : BEHIND + Math.random() * (SIM - BEHIND), x = at.x + Math.sin(ang) * d, z = at.z + Math.cos(ang) * d;
      if (!fresh && d < HIDDEN && (at !== f[0] || Math.cos(ang - camYaw) < 0.45)) continue;
      const cell = NG.grid.get((Math.floor(x / NG.cell) + 32768) * 65536 + (Math.floor(z / NG.cell) + 32768)); if (!cell || !cell.length) continue;
      const s = cell[(Math.random() * cell.length) | 0]; if (!okSeg(s, t) || (NG.segCls[s] >= 5 && Math.random() < 0.55)) continue; // fewer in the back streets
      const c = add(t, s, oneway(s) ? true : Math.random() < 0.5, Math.random() * NG.segL[s]);
      if (nearest(f, c.x, c.z) < (fresh ? 25 : BEHIND) || o.blocked(c.x, c.z, VT[t].hw + 0.4) || cars.some(q => Math.hypot(q.x - c.x, q.z - c.z) < 10)) continue;
      cars.push(c); return;
    }
  }
  function drive(c, dt, f, obs) {
    const T = VT[c.t], L = NG.segL[c.s], w = width(c.s), one = oneway(c.s); let want = c.vmax, by = null;
    // the ones near by: the vehicle ahead in the lane; at a crossing, the one that was there first
    for (const q of cars) {
      if (q === c) continue; const dx = q.x - c.x, dz = q.z - c.z; if (dx > 26 || dx < -26 || dz > 26 || dz < -26) continue;
      const ahead = dx * c.fx + dz * c.fz, side = Math.abs(dx * c.fz - dz * c.fx), Tq = VT[q.t]; if (ahead <= 0) continue;
      const dot = q.k ? 1 : q.fx * c.fx + q.fz * c.fz, cross = Math.abs(dot) < 0.7, reach = T.hw + (cross ? Tq.hl : Tq.hw) + 0.3; if (side > reach) continue;
      if (dot < -0.7 && !(c.dodge > 0)) continue; // comes the other way, in its own lane
      if (cross && (ahead > T.hl + Tq.hl + 5 || q.n > c.n)) continue;
      const gap = ahead - T.hl - (cross ? Tq.hw : Tq.hl) - 1.6; if (gap < c.v * 1.4 + 1) want = Math.min(want, Math.max(0, gap) * 0.9 + (cross || dot < 0 ? 0 : q.v * 0.6));
    }
    for (const b of obs) {
      const dx = b.x - c.x, dz = b.z - c.z, ahead = dx * c.fx + dz * c.fz, side = Math.abs(dx * c.fz - dz * c.fx);
      if (ahead > -1 && ahead < T.hl + 9 + b.r && side < T.hw + (b.w ?? b.r) + 0.5) { want = Math.min(want, Math.max(0, ahead - T.hl - b.r - 1.2)); by = b; }
    }
    // something parked in the lane: the next lane, or round it when nothing comes; else wait
    if ((c.look -= dt) <= 0) { c.look = 0.15; point(c, c.u + T.hl + 3, c.lane, _q); c.stop = o.blocked(_q.x, _q.z, T.hw + 0.3); }
    if (c.stop) {
      want = 0;
      if (one && lanes(w) > 1) { if ((c.swap = (c.swap || 0) - dt) <= 0) { c.lane = (c.lane + 1) % lanes(w); c.swap = 2; c.look = 0; } }
      else if (!one && !(c.dodge > 0) && !cars.some(q => q !== c && q.fx * c.fx + q.fz * c.fz < -0.5 && (q.x - c.x) * c.fx + (q.z - c.z) * c.fz > 0 && Math.hypot(q.x - c.x, q.z - c.z) < 32)) { c.dodge = 3.2; c.look = 0; }
    }
    if (c.dodge > 0) { c.dodge -= dt * Math.min(1, c.v / 2 + 0.15); want = Math.min(want, 4); }
    // the junction ahead: one road at a time, first come first served; slower for a bend
    const left = L - c.u, node = c.fwd ? NG.segB[c.s] : NG.segA[c.s];
    if (left < 14) {
      if (c.nx === undefined) c.nx = choose(c);
      if (!c.nx || c.nx.turn < 0.8) want = Math.min(want, 2.6 + left * 0.35);
      if (NG.jdeg[node] > 2 && left > 1.5) {
        const h = hold.get(node), over = !h || h.c.gone || h.until < tick, on = c.nx && c.nx.turn > 0.8;
        if (over) { hold.set(node, { c, seg: c.s, on, fx: c.fx, fz: c.fz, until: tick + 4.5 }); c.has = node; }
        else if (h.c === c || h.seg === c.s || (on && h.on && h.fx * c.fx + h.fz * c.fz < -0.9)) { /* its turn, or it follows, or both go straight on past each other */ } else want = Math.min(want, Math.max(0, left - w / 2 - 3.5) * 0.8);
      }
    }
    if (c.has !== undefined && c.has !== node && c.u > 6) { const h = hold.get(c.has); if (h && h.c === c) hold.delete(c.has); c.has = undefined; }
    c.v = Math.max(0, c.v + Math.max(-T.brake * dt * 1.5, Math.min(T.acc * 0.6 * dt, want - c.v)));
    if (c.v < 0.3 && want < 0.3) { c.wait += dt; if (by?.player && c.wait > 1.6 && c.honked <= 0 && c.t !== 'rick' && c.t !== 'van') { o.honk?.(c.x, c.z, c.t); c.honked = 4 + Math.random() * 3; } } else c.wait = 0;
    c.honked -= dt;
    c.u += c.v * dt;
    for (let i = 0; i < 6 && c.u >= NG.segL[c.s]; i++) { const rest = c.u - NG.segL[c.s]; if (!onward(c)) { c.u = NG.segL[c.s]; c.v = 0; break; } c.u = rest; }
    place(c);
    // smooth onto the target place (lane changes, corners); it turns only as it moves
    const k = 1 - Math.exp(-dt * (1.2 + c.v * 0.55)), ox = c.x, oz = c.z; c.x += (c.tx - c.x) * k; c.z += (c.tz - c.z) * k;
    const mx = c.x - ox, mz = c.z - oz, ml = Math.hypot(mx, mz), to = ml > dt * 0.8 && mx * c.fx + mz * c.fz > ml * 0.3 ? Math.atan2(-mz, mx) : c.ta; let da = to - c.a; da = Math.atan2(Math.sin(da), Math.cos(da)); c.a += da * (1 - Math.exp(-dt * Math.min(6, 0.5 + c.v)));
    const d = nearest(f, c.x, c.z); if (d > HIDDEN || (d > BEHIND && c.wait > 25)) { if (c.wait > 12) c.gone = true; } else if (c.gone && d < HIDDEN) c.gone = false; // stuck or at a dead end out of sight: it turns off somewhere
  }
  const matrix = c => { if (c.pitch || c.roll) Q.setFromEuler(E.set(c.roll || 0, c.a, c.pitch || 0, 'YZX')); else Q.setFromAxisAngle(UP, c.a); return M4.compose(P.set(c.x, c.y || 0, c.z), Q, Sc); };
  function draw(night, f) {
    const n = {}; for (const k in pools) n[k] = []; let L = 0; const me = f?.[0], pp = o.people || api.people; pp?.begin();
    for (const c of cars) {
      if (!pools[c.t]) continue; const d = me ? Math.hypot(c.x - me.x, c.z - me.z) : 0; if (d > HIDDEN + 60) continue; const it = c.it || (c.it = { m: new Float32Array(16) });
      matrix(c).toArray(it.m); it.y = c.y || 0; it.x = c.x; it.z = c.z; it.c = COLS[c.t][c.ci] ?? 0xffffff; n[c.t].push(it);
      if (pp && d < (SEEN[c.t] || 130)) { pp.put(M4, c.t, 0, (c.n * 7) % pp.looks, d); for (const s of RIDERS[c.t] || []) if ((c.n * 31 + s * 17) % 10 < 5) pp.put(M4, c.t, s, (c.n * 3 + s) % pp.looks, d); }
      if (night > 0.25 && !frozen && !c.k && c.t !== 'rick' && c.t !== 'van') { // head lamps (warm white) and tail lamps (red)
        const T = VT[c.t], fx = Math.cos(c.a), fz = -Math.sin(c.a), lx = fz, lz = -fx, h = c.t === 'bus' ? 1.0 : 0.7, sides = c.t === 'moto' ? [0] : [0.6, -0.6];
        for (const along of [T.hl + 0.02, -T.hl - 0.02]) for (const side of sides) {
          if (L >= lampMax) break;
          P.set(c.x + fx * along + lx * side * T.hw, h, c.z + fz * along + lz * side * T.hw); Q.setFromAxisAngle(UP, c.a + Math.PI / 2); M4.compose(P, Q, Sc);
          lamps.setMatrixAt(L, M4); lamps.setColorAt(L, C.setHex(along > 0 ? 0xfff1c4 : 0xff2a1a)); L++;
        }
      }
    }
    for (const k in pools) pools[k].set(n[k]); pp?.end();
    lamps.count = L; lamps.instanceMatrix.needsUpdate = true; if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  }
  function bodies(me) { // those near the local player are solid
    if (!o.body) return;
    for (const c of cars) { const d = Math.hypot(c.x - me.x, c.z - me.z); if (d < BODY) { if (!c.body) { c.body = true; o.body.add(c); } else if (!c.k) o.body.move(c); } else if (c.body && d > BODY + 15) drop(c); }
  }
  const api = {
    people: null,
    get count() { return cars.length; }, get frozen() { return frozen; }, get list() { return cars; },
    byN: n => cars.find(c => c.n === n), near: (x, z, r) => cars.filter(c => Math.abs(c.x - x) < r && Math.abs(c.z - z) < r),
    freeze() { frozen = true; for (const c of cars) c.v = 0; }, // the white light: every engine stops at once
    clear() { for (const c of cars) drop(c); cars = []; hold.clear(); frozen = false; draw(0); },
    knock(n, p, own = true) { const c = api.byN(n); if (!c) return; c.k = { at: tick, own }; c.v = 0; c.x = p.x; c.y = p.y; c.z = p.z; c.a = p.a; c.pitch = p.pitch; c.roll = p.roll; }, // hit by a player's vehicle: it stands where it was thrown, and drives on after a while if it can
    // co-op: the host's cars near the other players, small enough for one message
    rows(f) { return cars.map(c => [nearest(f, c.x, c.z), c]).filter(q => q[0] < 300).sort((a, b) => a[0] - b[0]).slice(0, 70).map(([, c]) => { const r = [c.n, TRAFFIC_TYPES.indexOf(c.t), +c.x.toFixed(1), +c.z.toFixed(1), +c.a.toFixed(2), c.ci, c.k ? 1 : 0]; if (c.k) r.push(+(c.y || 0).toFixed(2), +(c.pitch || 0).toFixed(2), +(c.roll || 0).toFixed(2)); return r; }); },
    show(m) {
      if (!following) return; const now = performance.now(), live = new Set(); heard = now; frozen = !!m.f;
      for (const r of Array.isArray(m.v) ? m.v : []) {
        if (!Array.isArray(r) || !r.every(Number.isFinite)) continue; const t = TRAFFIC_TYPES[r[1]]; if (!t || !pools[t]) continue; live.add(r[0]); let c = api.byN(r[0]);
        if (!c) { c = { n: r[0], t, ci: r[5] % COLS[t].length, x: r[2], y: 0, z: r[3], a: r[4], v: 0, fx: Math.cos(r[4]), fz: -Math.sin(r[4]), buf: o.createInterp({ delay: 260 }) }; cars.push(c); }
        c.buf.push({ x: r[2], y: r[7] || 0, z: r[3], a: r[4], pitch: r[8] || 0, roll: r[9] || 0 }, now); if (r[6]) { if (!c.k) c.k = { at: tick, own: false }; } else if (c.k && (!c.k.own || tick - c.k.at > 6) && !o.body?.awake(c)) c.k = null;
      }
      cars = cars.filter(c => live.has(c.n) || (drop(c), false));
    },
    update(dt, s) {
      const f = s.foci; if (!!s.follow !== following) { api.clear(); following = !!s.follow; }
      if (!s.active && !frozen && !cars.length) return;
      dt = Math.min(dt, 0.1); tick += dt;
      if (following) { // shown as the host reports it
        const now = performance.now(); if (cars.length && now - heard > 4000) return api.clear();
        for (const c of cars) { if (c.k?.own) continue; const p = c.buf.sample(now); if (!p) continue; c.v = Math.hypot(p.x - c.x, p.z - c.z) / Math.max(dt, 1e-3); c.x = p.x; c.y = p.y; c.z = p.z; c.a = p.a; c.pitch = p.pitch; c.roll = p.roll; c.fx = Math.cos(c.a); c.fz = -Math.sin(c.a); }
        bodies(f[0]); return draw(s.night || 0, f);
      }
      const max = Math.round(MAX * (s.level ?? 1));
      if (s.active && !frozen) {
        if (!cars.length) for (let i = 0; i < max * 5 && cars.length < max; i++) spawn(f, s.camYaw, true);
        else if (cars.length < max && (spawnT -= dt) <= 0) { spawnT = 0.12; spawn(f, s.camYaw, false); }
      }
      if (!frozen) { const obs = o.obstacles(); for (const c of cars) { if (c.k && tick - c.k.at > 6 && Math.abs(c.roll || 0) < 0.2 && Math.abs(c.pitch || 0) < 0.2 && !o.body?.awake(c)) { c.k = null; c.y = c.pitch = c.roll = 0; } if (!c.k) drive(c, dt, f, obs); } }
      cars = cars.filter(c => { const d = nearest(f, c.x, c.z); if (d > OUT || (c.gone && d > BEHIND) || (c.k && !frozen && tick - c.k.at > 25 && d > 90)) { drop(c); return false; } return true; });
      bodies(f[0]); draw(s.night || 0, f);
    },
  };
  return api;
}
