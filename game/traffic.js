// traffic.js: Dhaka's moving traffic in the opening (before the white light): cars, CNGs, buses and rickshaws driving
// the road graph (nav.js buildRoadGraph) around the player. Cosmetic and local: not in the vehicle list, no physics, not
// shared in co-op. They keep to the left, follow one another, stop for people and parked jams, honk when blocked, and
// light their lamps at dusk. At the white light every engine dies at once: they stop where they are (freeze), and are
// cleared when the story moves on (clear).
//
//   const tr = createTraffic({ THREE, scene, NG, M, MOD, VT, mats: { paint(k), trim, blob }, blocked(x, z, r), obstacles(), honk(x, z, t) })
//   tr.update(dt, { px, pz, camYaw (atan2 of the direction behind the camera: x = sin, z = cos), active, night })   tr.freeze()   tr.clear()   tr.count

const MAX = 26, SPAWN_MIN = 80, SPAWN_MAX = 170, DESPAWN = 230;
const MIX = [['sedan', 0.42], ['cng', 0.26], ['rick', 0.14], ['bus', 0.11], ['leguna', 0.07]]; // (a type whose model is missing is skipped; no motorcycles: an empty saddle would show)
const CAP = { sedan: 16, cng: 12, rick: 8, bus: 6, moto: 8, leguna: 4 };
const SPEED = { sedan: 10, cng: 7.5, rick: 3.6, bus: 7, moto: 10, leguna: 7 }; // m/s cruising: Dhaka at rush hour
const MINW = { sedan: 6, cng: 5, rick: 4, bus: 8, moto: 4, leguna: 6 };
const COLS = { sedan: [0xf2f2ef, 0xe8e4da, 0xb9bdc3, 0x17191c, 0x6b7076, 0x5c1621, 0x223f72], cng: [0x2f8a3e, 0x3a9a48, 0x2b7a36], rick: [0xe8317a, 0x19a7a0, 0xf6b93b, 0x2f6fd6, 0xd93a2b], bus: [0xb8322a, 0x2a5aa8, 0x2f8a55, 0xd9a21b, 0x7a2e8c] , moto: [0x17191c, 0xc0392b, 0x2a5aa8, 0xb9bdc3], leguna: [0x2f6fd6, 0xd93a2b, 0x2f8f3a, 0xe0e0d8] };

export function createTraffic(o) {
  const { THREE, scene, NG, M, MOD, VT } = o;
  const R = M.roads, INFO = M.roadInfo || [];
  const pools = {}, M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), Sc = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
  for (const k of Object.keys(CAP)) {
    const m = MOD[k], T = VT[k]; if (!m || !T) continue;
    const paint = new THREE.InstancedMesh(m.paint, o.mats.paint(k), CAP[k]), trim = new THREE.InstancedMesh(m.trimStatic, o.mats.trim, CAP[k]);
    const shade = new THREE.InstancedMesh(new THREE.PlaneGeometry(T.hl * 2 + 0.6, T.hw * 2 + 0.7).rotateX(-Math.PI / 2).translate(0, 0.21, 0), o.mats.blob, CAP[k]);
    paint.setColorAt(0, C.setHex(0xffffff));
    for (const im of [paint, trim, shade]) { im.count = 0; im.frustumCulled = false; scene.add(im); }
    paint.castShadow = trim.castShadow = true;
    pools[k] = { paint, trim, shade };
  }
  // lamps: two head and two tail per vehicle, small glowing quads (no real lights: those recompile every material)
  const lampMax = 4 * Object.values(CAP).reduce((a, b) => a + b, 0);
  const lamps = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.22, 0.12), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false }), lampMax);
  lamps.count = 0; lamps.frustumCulled = false; lamps.setColorAt(0, C.setHex(0xffffff)); scene.add(lamps);

  const cars = []; let frozen = false, spawnT = 0;
  const width = s => R[NG.segR[s]][0];
  const oneway = s => (INFO[NG.segR[s]] || [5, 0])[1] & 1;
  const okSeg = (s, t) => { // a road this vehicle drives: on the ground, wide enough, a real road (not a footway or steps)
    if (NG.segHA[s] !== 0 || NG.segHB[s] !== 0 || NG.FD[s] === Infinity || NG.segCls[s] > 6) return false;
    const fl = (INFO[NG.segR[s]] || [5, 0])[1]; if (fl & (2 | 8 | 16)) return false;
    return width(s) >= MINW[t] && (t !== 'bus' || NG.segCls[s] <= 4);
  };
  const okDir = (s, fwd) => fwd || !oneway(s);
  const pickType = () => { let r = Math.random(); for (const [k, w] of MIX) if ((r -= w) <= 0) return pools[k] ? k : 'sedan'; return 'sedan'; };
  const typeCount = k => cars.reduce((n, c) => n + (c.t === k), 0);

  function place(c) { // where the car is: on its segment, at its distance, in its lane (left of the way it drives)
    const s = c.s, a = c.fwd ? NG.segA[s] : NG.segB[s], b = c.fwd ? NG.segB[s] : NG.segA[s];
    const ax = NG.X[a], az = NG.Z[a], dx = NG.X[b] - ax, dz = NG.Z[b] - az, L = NG.segL[s], f = Math.min(1, c.u / L);
    const fx = dx / L, fz = dz / L, w = width(s), lane = oneway(s) ? (c.lane - 0.5) * w * 0.5 : w * (0.16 + c.lane * 0.14);
    c.tx = ax + dx * f + fz * lane; c.tz = az + dz * f - fx * lane; c.ta = Math.atan2(-fz, fx); c.fx = fx; c.fz = fz;
  }
  function nextSeg(c) { // at the end of a segment: a road onwards, mostly straight on; a U-turn only at a dead end
    const node = c.fwd ? NG.segB[c.s] : NG.segA[c.s], opts = [];
    for (let e = NG.off[node]; e < NG.off[node + 1]; e++) {
      const s = NG.eSeg[e], fwd = !!NG.eFwd[e]; if (s === c.s || !okSeg(s, c.t) || !okDir(s, fwd)) continue;
      const b = fwd ? NG.segB[s] : NG.segA[s], L = NG.segL[s], ex = (NG.X[b] - NG.X[node]) / L, ez = (NG.Z[b] - NG.Z[node]) / L;
      const turn = ex * c.fx + ez * c.fz; if (turn < -0.3) continue; // no sharp turns back
      opts.push({ s, fwd, w: 0.4 + Math.max(0, turn) * 2.6 + (NG.segCls[s] <= NG.segCls[c.s] ? 0.6 : 0) });
    }
    if (!opts.length) { c.fwd = !c.fwd; c.u = 0; return okDir(c.s, c.fwd); } // a dead end: turn round (or stop on a one-way)
    let r = Math.random() * opts.reduce((n, x) => n + x.w, 0); const pick = opts.find(x => (r -= x.w) <= 0) || opts[0];
    c.s = pick.s; c.fwd = pick.fwd; c.u = 0; return true;
  }
  function spawn(px, pz, camYaw) {
    const t0 = pickType(); const t = typeCount(t0) < CAP[t0] ? t0 : 'sedan'; if (typeCount(t) >= CAP[t]) return;
    for (let k = 0; k < 8; k++) {
      // a point in a ring around the player, mostly behind the camera (cars appear out of sight, not in front of you)
      const behind = Math.random() < 0.7, ang = camYaw + (behind ? (Math.random() - 0.5) * 2.2 : (Math.random() - 0.5) * 6.2); // camYaw: the direction behind the camera
      const d = SPAWN_MIN + Math.random() * (SPAWN_MAX - SPAWN_MIN), x = px + Math.sin(ang) * d, z = pz + Math.cos(ang) * d;
      const cell = NG.grid.get((Math.floor(x / NG.cell) + 32768) * 65536 + (Math.floor(z / NG.cell) + 32768)); if (!cell || !cell.length) continue;
      const s = cell[(Math.random() * cell.length) | 0]; if (!okSeg(s, t)) continue;
      const fwd = oneway(s) ? true : Math.random() < 0.5;
      const c = { t, s, fwd, u: Math.random() * NG.segL[s], lane: oneway(s) ? Math.random() : (Math.random() < 0.7 ? 0 : 1), v: 0, vmax: SPEED[t] * (0.8 + Math.random() * 0.4), wait: 0, honked: 0, color: COLS[t][(Math.random() * COLS[t].length) | 0] };
      place(c); if (o.blocked(c.tx, c.tz, VT[t].hl + 1.5)) continue;
      if (cars.some(q => Math.hypot(q.x - c.tx, q.z - c.tz) < 12)) continue;
      c.x = c.tx; c.z = c.tz; c.a = c.ta; c.v = c.vmax * 0.8; cars.push(c); return;
    }
  }
  function draw(night) {
    const n = {}; for (const k in pools) n[k] = 0; let L = 0;
    for (const c of cars) {
      const p = pools[c.t]; if (!p) continue; const i = n[c.t]++;
      Q.setFromAxisAngle(UP, c.a); P.set(c.x, 0, c.z); M4.compose(P, Q, Sc);
      p.paint.setMatrixAt(i, M4); p.trim.setMatrixAt(i, M4); p.shade.setMatrixAt(i, M4); p.paint.setColorAt(i, C.setHex(c.color));
      if (night > 0.25 && !frozen) { // head lamps (warm white) and tail lamps (red)
        const T = VT[c.t], fx = Math.cos(c.a), fz = -Math.sin(c.a), lx = fz, lz = -fx, h = c.t === 'bus' ? 1.0 : 0.7;
        for (const [along, side, col] of [[T.hl + 0.02, 0.6, 0xfff1c4], [T.hl + 0.02, -0.6, 0xfff1c4], [-T.hl - 0.02, 0.6, 0xff2a1a], [-T.hl - 0.02, -0.6, 0xff2a1a]]) {
          if (L >= lampMax) break;
          P.set(c.x + fx * along + lx * side * T.hw, h, c.z + fz * along + lz * side * T.hw); Q.setFromAxisAngle(UP, c.a + Math.PI / 2); M4.compose(P, Q, Sc);
          lamps.setMatrixAt(L, M4); lamps.setColorAt(L, C.setHex(col)); L++;
        }
      }
    }
    for (const k in pools) { const p = pools[k]; for (const im of [p.paint, p.trim, p.shade]) { im.count = n[k]; im.instanceMatrix.needsUpdate = true; } if (p.paint.instanceColor) p.paint.instanceColor.needsUpdate = true; }
    lamps.count = L; lamps.instanceMatrix.needsUpdate = true; if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  }
  return {
    get count() { return cars.length; }, get frozen() { return frozen; }, get list() { return cars; },
    freeze() { frozen = true; for (const c of cars) c.v = 0; }, // the white light: every engine stops at once
    clear() { cars.length = 0; frozen = false; draw(0); },
    update(dt, s) {
      if (!s.active && !frozen && !cars.length) return;
      dt = Math.min(dt, 0.1);
      // spawn up to MAX around the player (not while frozen), drop the far ones
      for (let i = cars.length - 1; i >= 0; i--) if (Math.hypot(cars[i].x - s.px, cars[i].z - s.pz) > DESPAWN) cars.splice(i, 1);
      if (s.active && !frozen && cars.length < MAX && (spawnT -= dt) <= 0) { spawnT = cars.length < MAX / 2 ? 0.05 : 0.4; spawn(s.px, s.pz, s.camYaw); }
      if (!frozen) {
        const obs = o.obstacles(); // people and the vehicles they drive: [{ x, z, r }]
        for (const c of cars) {
          const T = VT[c.t]; let want = c.vmax;
          // the car ahead on the road, and whatever stands in the lane a few metres on
          for (const q of cars) {
            if (q === c) continue; const dx = q.x - c.x, dz = q.z - c.z, ahead = dx * c.fx + dz * c.fz, side = Math.abs(dx * c.fz - dz * c.fx);
            if (ahead > 0 && side < 2.2) { const gap = ahead - T.hl - VT[q.t].hl - 2.5; if (gap < c.v * 1.4 + 1) want = Math.min(want, Math.max(0, gap) * 0.9, q.v); }
          }
          let blockedBy = null;
          for (const b of obs) {
            const dx = b.x - c.x, dz = b.z - c.z, ahead = dx * c.fx + dz * c.fz, side = Math.abs(dx * c.fz - dz * c.fx);
            if (ahead > -1 && ahead < T.hl + 9 && side < T.hw + b.r + 0.6) { want = Math.min(want, Math.max(0, ahead - T.hl - b.r - 1.2)); blockedBy = b; }
          }
          const lookX = c.x + c.fx * (T.hl + 3), lookZ = c.z + c.fz * (T.hl + 3);
          if (o.blocked(lookX, lookZ, T.hw + 0.4)) { // a parked jam: try the other lane, else wait (and go, out of sight, after a while)
            if (!c.swapT || c.swapT < 0) { c.lane = oneway(c.s) ? 1 - c.lane : 1 - c.lane; c.swapT = 2; }
            want = 0;
          }
          c.swapT = (c.swapT || 0) - dt;
          c.v += Math.max(-T.brake * dt * 1.5, Math.min(T.acc * dt, want - c.v));
          if (c.v < 0.3 && want < 0.3) { c.wait += dt; if (blockedBy && blockedBy.player && c.wait > 1.6 && c.honked <= 0 && c.t !== 'rick') { o.honk?.(c.x, c.z, c.t); c.honked = 4; } }
          else c.wait = 0;
          c.honked -= dt;
          if (c.wait > 12 && Math.hypot(c.x - s.px, c.z - s.pz) > 60) c.gone = true; // stuck out of sight: it turns off somewhere
          c.u += c.v * dt;
          while (c.u >= NG.segL[c.s]) { const rest = c.u - NG.segL[c.s]; if (!nextSeg(c)) { c.u = NG.segL[c.s]; c.v = 0; break; } c.u = rest; }
          place(c);
          // smooth onto the target pose (lane changes, corners)
          const k = 1 - Math.exp(-dt * 6); c.x += (c.tx - c.x) * k; c.z += (c.tz - c.z) * k;
          let da = c.ta - c.a; da = Math.atan2(Math.sin(da), Math.cos(da)); c.a += da * (1 - Math.exp(-dt * 5));
        }
        for (let i = cars.length - 1; i >= 0; i--) if (cars[i].gone) cars.splice(i, 1);
      }
      draw(s.night || 0);
    },
  };
}
