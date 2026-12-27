// seatik.js: the driver's hands on the wheel or the handlebar, and a car driver's feet on the pedals.
// The Sit and Pedal clips are retargeted from the game rig onto the owner's Mixamo people (retarget.js), so their hands
// float where the old rig's were. After the clip, a two-bone IK puts each wrist on its grip; the grips hang off the
// vehicle's Steer bone or SteeringWheel node, so the hands turn with the bars and the wheel.
//
//   const ik = createSeatIK(THREE);
//   ik.attach(char, D, type)   once on getting in: finds the bones and the steering part, places the grips on it
//   ik.apply(char)             every frame after char.update(dt) (and after the model is placed on its seat)
//   ik.detach(char)
// Grips are in the vehicle's own frame (x forward, y up, z to the driver's right), measured on the models:
// the handlebar ends (rigs: vertices weighted to Steer), or a steering wheel's rim at ten to two.
const GRIP = {
  cng: { l: [0.56, 1.05, -0.29], r: [0.56, 1.05, 0.29] },
  moto: { l: [0.27, 1.03, -0.3], r: [0.27, 1.03, 0.3] },
  rick: { l: [0.66, 1.22, -0.31], r: [0.66, 1.22, 0.31] },
  van: { l: [0.66, 1.22, -0.31], r: [0.66, 1.22, 0.31] },
  sedan: { wheel: 0.16, back: 0.05 }, leguna: { wheel: 0.17, back: 0.05 }, bus: { wheel: 0.2, back: 0.05 },
};
// a car driver's feet: on the pedals, in the vehicle's frame (the Sit clip alone drops the shins through the floor)
const FEET = { sedan: { l: [0.62, 0.3, 0.27], r: [0.64, 0.3, 0.45] } };
// leaning forward over the wheel or the tank (radians, over Spine and Spine1): the arms reach it from the seat
const LEAN = { sedan: 0.2, moto: 0.32 };

export function createSeatIK(THREE) {
  const V = () => new THREE.Vector3(), a = V(), b = V(), c = V(), t = V(), p = V(), u = V(), w = V(), ax = V();
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qp = new THREE.Quaternion();
  const bone = (root, n) => { let r = null; root.traverse(o => { if (!r && o.isBone && o.name === n) r = o; }); return r; };
  function rotWorld(o, q) { // turn bone o by the world rotation q (about its own position)
    o.parent.getWorldQuaternion(qp); qb.copy(qp).invert().multiply(q).multiply(qp); o.quaternion.premultiply(qb); o.updateMatrixWorld(true);
  }
  // two-bone IK: A (shoulder or hip), B (elbow or knee), C (wrist or ankle); target T and pole P in world space
  function solve(A, B, C, T, P) {
    A.updateMatrixWorld(true);
    A.getWorldPosition(a); B.getWorldPosition(b); C.getWorldPosition(c);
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
    C.getWorldPosition(c); u.subVectors(c, a).normalize(); w.subVectors(T, a).normalize();
    rotWorld(A, qa.setFromUnitVectors(u, w));
    // 3. turned about the line A..T so that B leans towards the pole
    B.getWorldPosition(b); ax.subVectors(T, a).normalize();
    u.subVectors(b, a); u.addScaledVector(ax, -u.dot(ax)); w.subVectors(P, a); w.addScaledVector(ax, -w.dot(ax));
    if (u.lengthSq() > 1e-8 && w.lengthSq() > 1e-8) {
      u.normalize(); w.normalize(); const s = Math.sign(p.crossVectors(u, w).dot(ax)) || 1;
      rotWorld(A, qa.setFromAxisAngle(ax, s * Math.acos(Math.min(1, Math.max(-1, u.dot(w))))));
    }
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
    if (g.wheel) { // ten to two on the rim, a little in front of the driver's side of it
      if (!steer) { ch.seatIK = null; return; }
      steer.getWorldPosition(c); frame.worldToLocal(c);
      for (const [k, s] of [['l', -1], ['r', 1]]) grips[k] = holder.worldToLocal(frame.localToWorld(V().set(c.x - g.back, c.y + g.wheel * 0.45, c.z + s * g.wheel * 0.88)));
    } else for (const k of ['l', 'r']) grips[k] = holder.worldToLocal(frame.localToWorld(V().fromArray(g[k])));
    const f = FEET[type], legs = f && { l: [B('LeftUpLeg'), B('LeftLeg'), B('LeftFoot')], r: [B('RightUpLeg'), B('RightLeg'), B('RightFoot')] };
    ch.seatIK = { arms, grips, holder, frame, lean: LEAN[type] || 0, spine: [B('Spine'), B('Spine1')], legs: legs && legs.l[2] && legs.r[2] ? legs : null, feet: f ? { l: V().fromArray(f.l), r: V().fromArray(f.r) } : null };
  }
  const T = V(), P = V(), fx = V(), up = V(), side = V();
  function apply(ch) {
    const S = ch?.seatIK; if (!S || !S.holder.parent) return;
    ch.root.updateMatrixWorld(true);
    const F = S.frame.matrixWorld; fx.setFromMatrixColumn(F, 0).normalize(); up.setFromMatrixColumn(F, 1).normalize(); side.setFromMatrixColumn(F, 2).normalize();
    if (S.lean) for (const sp of S.spine) if (sp) { // (about the vehicle's right: -angle tips the head forward)
      const d = sp.userData; // the clip may leave the spine alone: lean from its own pose, never on top of last frame's lean
      if (d.leanAfter && sp.quaternion.equals(d.leanAfter)) sp.quaternion.copy(d.leanBefore);
      (d.leanBefore ||= sp.quaternion.clone()).copy(sp.quaternion);
      rotWorld(sp, qa.setFromAxisAngle(side, -S.lean / 2)); (d.leanAfter ||= sp.quaternion.clone()).copy(sp.quaternion);
    }
    for (const k of ['l', 'r']) {
      const [A, Bn, C] = S.arms[k], s = k === 'l' ? -1 : 1;
      S.holder.localToWorld(T.copy(S.grips[k]));
      A.getWorldPosition(P); P.addScaledVector(up, -0.45).addScaledVector(side, s * 0.3).addScaledVector(fx, -0.1); // elbows down and out
      solve(A, Bn, C, T, P);
    }
    if (S.legs) for (const k of ['l', 'r']) {
      const [A, Bn, C] = S.legs[k];
      S.frame.localToWorld(T.copy(S.feet[k]));
      A.getWorldPosition(P); P.addScaledVector(fx, 0.7).addScaledVector(up, 0.5); // knees up and forward
      solve(A, Bn, C, T, P);
    }
  }
  function detach(ch) { // out of the seat: a spine the clips do not rewrite gets its own pose back
    const S = ch?.seatIK; if (!S) return;
    for (const sp of S.spine) if (sp) { const d = sp.userData; if (d.leanAfter && sp.quaternion.equals(d.leanAfter)) sp.quaternion.copy(d.leanBefore); d.leanAfter = d.leanBefore = null; }
    ch.seatIK = null;
  }
  return { attach, apply, detach };
}
