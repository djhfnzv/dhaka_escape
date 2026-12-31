// seatik.js: the driver's hands on the wheel or the handlebar and feet on the pedals, footrests or floor; and the feet of
// everyone on foot nearby on the ground they really stand on (kerbs, ramps, stairs).
// The Sit and Pedal clips are retargeted from the game rig onto the owner's Mixamo people (retarget.js), so their hands
// float where the old rig's were. After the clip, a two-bone IK puts each wrist on its grip; the grips hang off the
// vehicle's Steer bone or SteeringWheel node, so the hands turn with the bars and the wheel.
//
//   const ik = createSeatIK(THREE);
//   ik.attach(char, D, type)   once on getting in: finds the bones and the steering part, places the grips on it
//   ik.apply(char)             every frame after char.update(dt) (and after the model is placed on its seat)
//   ik.detach(char)
//   ik.plant(char, dt, y, groundAt)   on foot, after char.update(dt): y is the height the model stands at. On level ground it
//                              costs two height lookups; the legs are only solved where a foot is higher or lower than y
// Grips are in the vehicle's own frame (x forward, y up, z to the driver's right), measured on the models:
// the handlebar ends (rigs: vertices weighted to Steer), or a steering wheel's rim at ten to two.
const GRIP = {
  cng: { l: [0.56, 1.05, -0.29], r: [0.56, 1.05, 0.29] },
  moto: { l: [0.27, 1.03, -0.3], r: [0.27, 1.03, 0.3] },
  rick: { l: [0.6, 1.2, -0.34], r: [0.6, 1.2, 0.34] },
  van: { l: [0.6, 1.2, -0.34], r: [0.6, 1.2, 0.34] },
  sedan: { wheel: 0.16, back: 0.05 }, leguna: { wheel: 0.17, back: 0.05 }, bus: { wheel: 0.24, back: -0.08 },
};
// the ankles, in the vehicle's frame: a car's pedals, a motorcycle's footrests, the CNG's floor. Rickshaws: on the turning
// pedals (the rig's PedalL and PedalR bones), the ankle a little behind and above the pedal.
const FEET = { sedan: { l: [0.62, 0.3, 0.27], r: [0.64, 0.3, 0.45] }, moto: { l: [-0.13, 0.36, -0.2], r: [-0.13, 0.36, 0.2] },
  cng: { l: [0.52, 0.39, -0.12], r: [0.52, 0.39, 0.12] }, rick: { pedal: [-0.1, 0.1, 0] }, van: { pedal: [-0.1, 0.1, 0] } };
// hands: how far each finger joint closes (radians)
const FIST = { bar: [0.95, 1.25, 0.8], wheel: [0.6, 0.9, 0.6] };
// leaning forward over the wheel or the tank (radians, over Spine and Spine1): the arms reach it from the seat
const LEAN = { sedan: 0.2, moto: 0.32, bus: 0.16 };

export function createSeatIK(THREE) {
  const V = () => new THREE.Vector3(), a = V(), b = V(), c = V(), t = V(), p = V(), u = V(), w = V(), ax = V();
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qp = new THREE.Quaternion();
  const ps = V(), sc = V(), qf = new THREE.Quaternion(), at = (o, v) => v.setFromMatrixPosition(o.matrixWorld); // (matrices are kept up to date here: no walk up the tree for every point)
  const bone = (root, n) => { let r = null; root.traverse(o => { if (!r && o.isBone && o.name === n) r = o; }); return r; };
  function rotWorld(o, q) { // turn bone o by the world rotation q (about its own position)
    o.parent.matrixWorld.decompose(ps, qp, sc); qb.copy(qp).invert().multiply(q).multiply(qp); o.quaternion.premultiply(qb); o.updateMatrixWorld(true);
  }
  // two-bone IK: A (shoulder or hip), B (elbow or knee), C (wrist or ankle); target T and pole P in world space
  function solve(A, B, C, T, P) {
    at(A, a); at(B, b); at(C, c);
    const l1 = a.distanceTo(b), l2 = b.distanceTo(c), d = Math.min(Math.max(a.distanceTo(T), 0.05), (l1 + l2) * 0.998);
    // 1. the elbow's opening, from the law of cosines
    const want = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2))));
    u.subVectors(a, b).normalize(); w.subVectors(c, b).normalize();
    const now = Math.acos(Math.min(1, Math.max(-1, u.dot(w))));
    ax.crossVectors(w, u); // turning w about this opens the elbow
    if (ax.lengthSq() < 1e-8) { ax.subVectors(P, b).cross(u); } // straight arm: bend towards the pole
    ax.normalize();
    if (Math.abs(want - now) > 1e-4) rotWorld(B, qa.setFromAxisAngle(ax, now - want));
    // 2. the whole chain swung from A onto the target
    at(C, c); u.subVectors(c, a).normalize(); w.subVectors(T, a).normalize();
    rotWorld(A, qa.setFromUnitVectors(u, w));
    // 3. turned about the line A..T so that B leans towards the pole
    at(B, b); ax.subVectors(T, a).normalize();
    u.subVectors(b, a); u.addScaledVector(ax, -u.dot(ax)); w.subVectors(P, a); w.addScaledVector(ax, -w.dot(ax));
    if (u.lengthSq() > 1e-8 && w.lengthSq() > 1e-8) {
      u.normalize(); w.normalize(); const s = Math.sign(p.crossVectors(u, w).dot(ax)) || 1;
      rotWorld(A, qa.setFromAxisAngle(ax, s * Math.acos(Math.min(1, Math.max(-1, u.dot(w))))));
    }
  }
  // a clip that does not move leaves bones alone (three writes a bone only when its value changes): a bone still as the IK
  // left it gets the clip's pose back before it is solved again, so nothing piles up from frame to frame
  const free = o => { const d = o.userData; if (d.ikOut && o.quaternion.equals(d.ikOut)) o.quaternion.copy(d.ikIn); (d.ikIn ||= o.quaternion.clone()).copy(o.quaternion); };
  const done = o => { const d = o.userData; (d.ikOut ||= o.quaternion.clone()).copy(o.quaternion); };
  const back = o => { const d = o.userData; if (d.ikOut && o.quaternion.equals(d.ikOut)) o.quaternion.copy(d.ikIn); d.ikOut = d.ikIn = null; };
  const turnTo = (o, q) => { o.parent.matrixWorld.decompose(ps, qp, sc); o.quaternion.copy(qp.invert().multiply(q)); o.updateMatrixWorld(true); }; // bone o to the world rotation q
  // closes the fingers (no clip moves them) and works out the hand's own frame: fingers, palm. Undone in detach.
  const mb = new THREE.Matrix4(), hf = V(), hn = V(), hx = V();
  const frameQ = (f, n, q) => { hx.crossVectors(f, n).normalize(); n.crossVectors(hx, f).normalize(); return q.setFromRotationMatrix(mb.makeBasis(f, n, hx)); };
  function gripHand(root, side, H, s, fist) {
    const j = n => bone(root, 'mixamorig' + side + 'Hand' + n), mid = j('Middle1'), ix = j('Index1'), pk = j('Pinky1') || j('Ring1'), fingers = []; if (!mid || !ix || !pk) return null;
    for (const F of ['Index', 'Middle', 'Ring', 'Pinky']) for (let k = 1; k <= 3; k++) { const b = j(F + k); if (b?.userData.rest) { b.userData.pose = b.quaternion.clone(); b.quaternion.copy(b.userData.rest); } } // (closed from the open hand, whatever the clip's fingers do)
    root.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(H.matrixWorld).invert(), L = o => at(o, V()).applyMatrix4(inv), f = L(mid).normalize(), n = V().crossVectors(f, L(ix).sub(L(pk))).multiplyScalar(-s).normalize();
    const axis = V().crossVectors(f, n).normalize().transformDirection(H.matrixWorld), rest = frameQ(f.clone(), n.clone(), new THREE.Quaternion()).invert();
    for (const F of ['Index', 'Middle', 'Ring', 'Pinky']) for (let k = 1; k <= 3; k++) { const b = j(F + k); if (!b) continue; b.matrixWorld.decompose(ps, qp, sc); fingers.push({ b, was: b.userData.pose || b.quaternion.clone(), q: b.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis.clone().applyQuaternion(qp.invert()), fist[k - 1])) }); }
    return { fingers, rest };
  }
  function attach(ch, D, type) {
    const g = GRIP[type]; if (!ch || !g) { if (ch) ch.seatIK = null; return; }
    const root = ch.root, frame = D.g; frame.updateMatrixWorld(true);
    const B = n => bone(root, 'mixamorig' + n);
    const arms = { l: [B('LeftArm'), B('LeftForeArm'), B('LeftHand')], r: [B('RightArm'), B('RightForeArm'), B('RightHand')] };
    if (!arms.l[2] || !arms.r[2]) { ch.seatIK = null; return; }
    let steer = D.rig ? bone(D.rig.root, 'Steer') : null;
    if (!steer) frame.traverse(o => { if (!steer && /SteeringWheel/i.test(o.name)) steer = o; });
    const holder = steer || frame; holder.updateMatrixWorld(true);
    const grips = {};
    if (g.wheel) { // a little above a quarter to three on the rim, a little in front of the driver's side of it
      if (!steer) { ch.seatIK = null; return; }
      steer.getWorldPosition(c); frame.worldToLocal(c);
      for (const [k, s] of [['l', -1], ['r', 1]]) grips[k] = holder.worldToLocal(frame.localToWorld(V().set(c.x - g.back, c.y + g.wheel * 0.22, c.z + s * g.wheel * 0.95)));
    } else for (const k of ['l', 'r']) grips[k] = holder.worldToLocal(frame.localToWorld(V().fromArray(g[k])));
    const f = FEET[type], legs = f && { l: [B('LeftUpLeg'), B('LeftLeg'), B('LeftFoot')], r: [B('RightUpLeg'), B('RightLeg'), B('RightFoot')] };
    const pb = f?.pedal && D.rig ? { l: bone(D.rig.root, 'PedalL'), r: bone(D.rig.root, 'PedalR') } : null, feet = f && (f.l || (pb?.l && pb.r)) ? { off: V(), l: V(), r: V(), pb } : null;
    if (feet) if (pb) feet.off.fromArray(f.pedal); else { feet.l.fromArray(f.l); feet.r.fromArray(f.r); }
    const hands = { l: gripHand(root, 'Left', arms.l[2], -1, g.wheel ? FIST.wheel : FIST.bar), r: gripHand(root, 'Right', arms.r[2], 1, g.wheel ? FIST.wheel : FIST.bar) };
    ch.seatIK = { hands, bars: !g.wheel, arms, grips, holder, frame, lean: LEAN[type] || 0, spine: [B('Spine'), B('Spine1')], legs: feet && legs.l[2] && legs.r[2] ? legs : null, feet, all: [] };
    ch.seatIK.all = [...arms.l, ...arms.r, ...(ch.seatIK.legs ? [...legs.l, ...legs.r] : [])];
  }
  const qh = new THREE.Quaternion(), T = V(), P = V(), fx = V(), up = V(), side = V();
  function apply(ch, k1 = 1) { // k1: how far the hands and feet have got from where the clip has them to their places
    const S = ch?.seatIK; if (!S || !S.holder.parent) return;
    for (const o of S.all) free(o); ch.root.updateMatrixWorld(true);
    const F = S.frame.matrixWorld; fx.setFromMatrixColumn(F, 0).normalize(); up.setFromMatrixColumn(F, 1).normalize(); side.setFromMatrixColumn(F, 2).normalize();
    if (S.lean) for (const sp of S.spine) if (sp) { // (about the vehicle's right: -angle tips the head forward)
      const d = sp.userData; // the clip may leave the spine alone: lean from its own pose, never on top of last frame's lean
      if (d.leanAfter && sp.quaternion.equals(d.leanAfter)) sp.quaternion.copy(d.leanBefore);
      (d.leanBefore ||= sp.quaternion.clone()).copy(sp.quaternion);
      rotWorld(sp, qa.setFromAxisAngle(side, -S.lean * k1 / 2)); (d.leanAfter ||= sp.quaternion.clone()).copy(sp.quaternion);
    }
    for (const k of ['l', 'r']) {
      const [A, Bn, C] = S.arms[k], s = k === 'l' ? -1 : 1;
      S.holder.localToWorld(T.copy(S.grips[k])); const h = S.hands[k];
      if (h) { for (const x of h.fingers) { if (x.set && !x.b.quaternion.equals(x.set)) x.was.copy(x.b.quaternion); /* (the clip moved it) */ (x.set ||= new THREE.Quaternion()).copy(x.was).slerp(x.q, k1); x.b.quaternion.copy(x.set); }
        if (S.bars) { // over the bar: the wrist behind and above the grip, fingers forward and round it
          hf.copy(fx).addScaledVector(side, s * 0.4).addScaledVector(up, -0.28).normalize(); hn.copy(up).negate(); frameQ(hf, hn, qh).multiply(h.rest); T.addScaledVector(hf, -0.085).addScaledVector(hn, -0.03);
        } else { // round the rim from outside: fingers up and forward, the palm towards the hub
          hf.copy(up).multiplyScalar(0.75).addScaledVector(fx, 0.6).addScaledVector(side, -s * 0.1).normalize(); hn.copy(side).multiplyScalar(-s * 0.8).addScaledVector(fx, 0.45); frameQ(hf, hn, qh).multiply(h.rest); T.addScaledVector(hf, -0.075).addScaledVector(hn, -0.032);
        } }
      at(A, P); P.addScaledVector(up, -0.45).addScaledVector(side, s * 0.3).addScaledVector(fx, -0.1); // elbows down and out
      solve(A, Bn, C, T, P); if (h) turnTo(C, qh);
    }
    if (S.legs) for (const k of ['l', 'r']) {
      const [A, Bn, C] = S.legs[k];
      if (S.feet.pb) { S.feet.pb[k].getWorldPosition(T); S.frame.worldToLocal(T).add(S.feet.off); S.frame.localToWorld(T); } else S.frame.localToWorld(T.copy(S.feet[k]));
      C.matrixWorld.decompose(ps, qf, sc); // the sole keeps the angle the clip gives it
      at(A, P); P.addScaledVector(fx, 0.7).addScaledVector(up, 0.5); // knees up and forward
      solve(A, Bn, C, T, P); turnTo(C, qf);
    }
    for (const o of S.all) { if (k1 < 1) o.quaternion.copy(qh.copy(o.userData.ikIn).slerp(o.quaternion, k1)); done(o); }
  }
  function detach(ch) { // out of the seat: a spine the clips do not rewrite gets its own pose back
    const S = ch?.seatIK; if (!S) return;
    for (const sp of S.spine) if (sp) { const d = sp.userData; if (d.leanAfter && sp.quaternion.equals(d.leanAfter)) sp.quaternion.copy(d.leanBefore); d.leanAfter = d.leanBefore = null; }
    for (const h of [S.hands.l, S.hands.r]) if (h) for (const x of h.fingers) x.b.quaternion.copy(x.was);
    for (const o of S.all) back(o); ch.seatIK = null;
  }
  // ---- on foot
  const STILL = new Set(['Sit', 'Pedal', 'Death', 'Float', 'Downed', 'GetUp', 'JumpStart', 'Fall', 'PassengerSit', 'BenchSitDown', 'BenchSit', 'BenchTea', 'BenchTalk', 'BenchStandUp', 'SitFire', 'Squat', 'Radio', 'Knead', 'Tend', 'Revive', 'Hammer', 'EnterCar', 'ExitCar', 'MountBike', 'DismountBike']), LEGS = [['mixamorigHips', 'mixamorigLeftUpLeg', 'mixamorigLeftLeg', 'mixamorigLeftFoot', 'mixamorigRightUpLeg', 'mixamorigRightLeg', 'mixamorigRightFoot'], ['Hips', 'UpperLegL', 'LowerLegL', 'FootL', 'UpperLegR', 'LowerLegR', 'FootR']];
  const fw = V(), foot = [V(), V()], qft = [new THREE.Quaternion(), new THREE.Quaternion()];
  function legsOf(ch) {
    for (const L of LEGS) { const b = L.map(n => bone(ch.root, n)); if (b.every(Boolean)) return { hips: b[0], legs: [b.slice(1, 4), b.slice(4, 7)], all: b.slice(1), off: [0, 0], hipIn: V(), hipOut: V(), on: false }; }
    return false;
  }
  function letGo(L) { if (!L.on) return; L.on = false; for (const o of L.all) back(o); if (L.hips.position.equals(L.hipOut)) L.hips.position.copy(L.hipIn); }
  function plant(ch, dt, y, groundAt) {
    if (ch.planted === undefined) ch.planted = legsOf(ch); const L = ch.planted; if (!L) return;
    if (ch.seatIK || STILL.has(ch.current())) { letGo(L); L.off[0] = L.off[1] = 0; return; }
    const k = Math.min(1, dt * 14);
    for (let i = 0; i < 2; i++) { // the ground under each foot (where it was last frame), against the height the model stands at
      const e = L.legs[i][2].matrixWorld.elements, h = groundAt(e[12], e[14], y) - y, want = Math.abs(h) < 0.03 || Math.abs(h) > 0.34 ? 0 : h; // (more than a step away: another deck, a boat, a train)
      L.off[i] += (want - L.off[i]) * k; if (!want && Math.abs(L.off[i]) < 0.004) L.off[i] = 0;
    }
    if (!L.off[0] && !L.off[1]) return letGo(L);
    const H = L.hips, low = Math.min(0, L.off[0], L.off[1]);
    if (L.on && H.position.equals(L.hipOut)) H.position.copy(L.hipIn); L.hipIn.copy(H.position);
    for (const o of L.all) free(o); L.on = true; ch.root.updateWorldMatrix(true, false); ch.root.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) L.legs[i][2].matrixWorld.decompose(foot[i], qft[i], sc);
    if (low) { H.parent.matrixWorld.decompose(ps, qp, sc); H.position.add(u.set(0, low, 0).applyQuaternion(qp.invert()).divide(sc)); H.updateMatrixWorld(true); } // the hips come down so that the lower foot reaches
    L.hipOut.copy(H.position); fw.setFromMatrixColumn(ch.root.matrixWorld, 2).normalize();
    for (let i = 0; i < 2; i++) { const [A, B, C] = L.legs[i]; at(B, P).addScaledVector(fw, 0.4); T.copy(foot[i]); T.y += L.off[i]; solve(A, B, C, T, P); turnTo(C, qft[i]); } // knees forward, soles as the clip has them
    for (const o of L.all) done(o);
  }
  return { attach, apply, detach, plant };
}
