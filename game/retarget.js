// Retargeting: play the game's character clips (human_m.glb / human_f.glb, a 19-bone rig) on another skeleton, such as
// the owner's people (assets/characters/player.glb, ayesha.glb, mufti.glb, rahim.glb: Mixamo bone names, 52 bones).
//
// Each mapped bone copies the source bone's rotation away from its rest pose, in world space. The two rest poses are
// lined up first: a swing turns the target bone's rest direction (its +Y, toward its child) onto the source's, so an A-pose
// target follows a T-pose source. Bones with no partner (fingers, toes, the middle spine) keep their own rest pose.
// The hips' movement is scaled by the ratio of hip heights. Done once per (source, target) pair at load, sampled at 30 fps.
// THREE is passed in (as characters.js does), so the module loads where 'three' is not installed (the node tests)
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// the game rig -> Mixamo (GLTFLoader drops ':' and '.' from names: mixamorig:Hips -> mixamorigHips, Hand.R -> HandR)
export const MIXAMO_MAP = {
  Hips: 'mixamorigHips', Spine: 'mixamorigSpine', Chest: 'mixamorigSpine2', Neck: 'mixamorigNeck', Head: 'mixamorigHead',
  ShoulderL: 'mixamorigLeftShoulder', UpperArmL: 'mixamorigLeftArm', LowerArmL: 'mixamorigLeftForeArm', HandL: 'mixamorigLeftHand',
  ShoulderR: 'mixamorigRightShoulder', UpperArmR: 'mixamorigRightArm', LowerArmR: 'mixamorigRightForeArm', HandR: 'mixamorigRightHand',
  UpperLegL: 'mixamorigLeftUpLeg', LowerLegL: 'mixamorigLeftLeg', FootL: 'mixamorigLeftFoot',
  UpperLegR: 'mixamorigRightUpLeg', LowerLegR: 'mixamorigRightLeg', FootR: 'mixamorigRightFoot',
};

const bonesOf = root => { const m = new Map(); root.traverse(o => { if (o.isBone) m.set(o.name, o); }); return m; };
// world rotations relative to the character's root (the root itself is at rest: identity)
function rootQ(o, root, out) {
  out.identity(); for (let p = o; p && p !== root; p = p.parent) out.premultiply(p.quaternion); return out;
}

// THREE: the three.js module; srcScene/srcClips: the game rig; dstScene: the target (not changed). Returns { clips, fix, ratio }:
//   clips: AnimationClips for the target, same names as the source's
//   fix(boneName): the quaternion that makes a child of that target bone sit as it would on the source bone (for things
//     held in the hand: a socket under the target hand with this rotation behaves like the source hand)
export function retargetClips(THREE, srcScene, srcClips, dstScene, map = MIXAMO_MAP, { fps = 30, skip = [] } = {}) {
  const Y = new THREE.Vector3(0, 1, 0);
  const src = SkeletonUtils.clone(srcScene), dst = SkeletonUtils.clone(dstScene);
  const S = bonesOf(src), D = bonesOf(dst), pairs = [];
  for (const [s, d] of Object.entries(map)) if (S.has(s) && D.has(d)) pairs.push({ s: S.get(s), d: D.get(d) });
  const hipS = S.get('Hips'), hipD = D.get(map.Hips);
  // the target's bones in parent-first order, each with its rest local rotation and (if mapped) its source partner
  const order = []; const partner = new Map(pairs.map(p => [p.d, p.s]));
  const dRoot = hipD; (function walk(b) { if (!b.isBone) return; order.push(b); for (const c of b.children) walk(c); })(dRoot);
  const restL = new Map(order.map(b => [b, b.quaternion.clone()]));
  // rest pose: world rotations of both, and the swing that lines the target's rest direction up with the source's
  const corr = new Map(); // target bone -> Qs0^-1 * C * Qt0 (so posed world = Qs(t) * corr)
  const fixes = new Map();
  for (const { s, d } of pairs) {
    const qs0 = rootQ(s, src, new THREE.Quaternion()), qt0 = rootQ(d, dst, new THREE.Quaternion());
    const C = new THREE.Quaternion().setFromUnitVectors(Y.clone().applyQuaternion(qt0), Y.clone().applyQuaternion(qs0));
    const k = qs0.clone().invert().multiply(C).multiply(qt0); corr.set(d, k);
    fixes.set(d.name, k.clone().invert()); // a child of d with this rotation turns as a child of s with identity
  }
  const ratio = hipS && hipD ? hipD.getWorldPosition(new THREE.Vector3()).y / Math.max(0.1, hipS.getWorldPosition(new THREE.Vector3()).y) : 1;
  const hipS0 = hipS ? hipS.position.clone() : null, hipD0 = hipD ? hipD.position.clone() : null;
  // the source hips' parent turns the hips' local offset into the character's space (an Armature at rest: none)
  const mixer = new THREE.AnimationMixer(src), clips = [];
  const qs = new THREE.Quaternion(), pw = new THREE.Quaternion(), W = new Map();
  for (const clip of srcClips) {
    if (skip.includes(clip.name)) continue;
    const n = Math.max(2, Math.ceil(clip.duration * fps) + 1), times = new Float32Array(n);
    const tracks = order.filter(b => partner.has(b)).map(b => ({ b, v: new Float32Array(n * 4) }));
    const pos = hipS && hipD ? new Float32Array(n * 3) : null;
    const act = mixer.clipAction(clip); act.reset().setLoop(THREE.LoopRepeat, Infinity).play();
    for (let i = 0; i < n; i++) {
      const t = Math.min(clip.duration, i / fps); times[i] = t;
      act.time = t; mixer.update(0);
      W.clear();
      for (const b of order) {
        const par = b.parent && W.get(b.parent); pw.copy(par || rootQ(b.parent, dst, pw));
        const s = partner.get(b);
        if (s) { const w = rootQ(s, src, qs).multiply(corr.get(b)); W.set(b, w.clone()); }
        else W.set(b, pw.clone().multiply(restL.get(b)));
      }
      for (const tr of tracks) {
        const par = W.get(tr.b.parent) || rootQ(tr.b.parent, dst, new THREE.Quaternion());
        const l = par.clone().invert().multiply(W.get(tr.b)); if (i && l.dot(new THREE.Quaternion().fromArray(tr.v, (i - 1) * 4)) < 0) l.set(-l.x, -l.y, -l.z, -l.w);
        l.toArray(tr.v, i * 4);
      }
      if (pos) { const p = hipS.position.clone().sub(hipS0).multiplyScalar(ratio).add(hipD0); p.toArray(pos, i * 3); }
    }
    act.stop(); mixer.uncacheAction(clip);
    const kt = tracks.map(tr => new THREE.QuaternionKeyframeTrack(`${tr.b.name}.quaternion`, times, tr.v));
    if (pos) kt.push(new THREE.VectorKeyframeTrack(`${hipD.name}.position`, times, pos));
    clips.push(new THREE.AnimationClip(clip.name, clip.duration, kt));
  }
  return { clips, ratio, fix: name => fixes.get(name)?.clone() || new THREE.Quaternion() };
}
