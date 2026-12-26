// Rigged vehicles, animals, trees and street props (assets/rigged/**, built by tools/blender/make_*_rigged.py, make_animals.py,
// make_trees.py). One small driver for all of them: play a clip, or move the bones yourself (steer, roll, open a door).
//
//   import { loadRig, makeRig, windify } from './rigged.js';
//   const asset = await loadRig('assets/rigged/vehicles/rickshaw_rig.glb');   // once
//   const r = makeRig(asset, { paint: 0xe8317a });                             // one per vehicle on the street
//   scene.add(r.root);
//   r.roll(speed * dt); r.steer(angle); r.open('Hood', 1); r.update(dt);        // every frame
//   r.play('WindIdle'); r.once('Doors_Open');                                  // or a clip
//
// Axes: vehicles face +x (as models.js), animals +z (as dog.glb), props have their front on +z. All stand on y = 0.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader(), AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const _q = new THREE.Quaternion(), clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export async function loadRig(url) {
  const g = await loader.loadAsync(url), u = g.scene.userData || {};
  return { url, scene: g.scene, clips: g.animations, info: u.dhaka_rig || u.dhaka_animal || u.dhaka_prop || u.dhaka_tree || {} };
}

// opts: paint (hex for the Paint material: bodywork, shutter, gate), tint ({ materialName: hex }, e.g. { Coat, CoatPatch } for the dog),
//       hide ([mesh or material names], e.g. ['Load'] for an empty van-gari, ['Cabin'] for a distant bus), shadows (default true)
export function makeRig(asset, opts = {}) {
  const root = SkeletonUtils.clone(asset.scene), I = asset.info, mats = new Map(), bones = new Map();
  root.traverse(o => {
    if (o.isBone) { bones.set(o.name, o); o.userData.rest = o.quaternion.clone(); o.userData.restP = o.position.clone(); }
    if (!o.isMesh) return;
    const tintHex = m => opts.tint?.[m.name] ?? (m.name === 'Paint' ? opts.paint : undefined);
    if (tintHex(o.material) !== undefined) { // only recoloured materials are cloned; the rest stay shared
      if (!mats.has(o.material.name)) { const m = o.material.clone(); m.color.setHex(tintHex(o.material)); mats.set(o.material.name, m); }
      o.material = mats.get(o.material.name);
    }
    if (opts.hide?.some(n => o.name === n || o.material.name === n)) o.visible = false;
    o.castShadow = opts.shadows !== false && o.material.name !== 'Glass'; o.receiveShadow = true;
    o.frustumCulled = false; // a skinned mesh's bounds are those of its rest pose
  });
  const turn = (name, axis, a) => { const b = bones.get(name); if (b) b.quaternion.copy(b.userData.rest).multiply(_q.setFromAxisAngle(AX[axis], a)); };
  const mixer = new THREE.AnimationMixer(root), actions = {}, wheels = (I.wheels || []).map(w => ({ ...w, a: 0 })), parts = I.parts || {}, partK = {};
  for (const c of asset.clips) actions[c.name] = mixer.clipAction(c);
  let current = null, crank = 0;
  const groupOf = n => Object.keys(parts).filter(k => k === n || parts[k].group === n);
  const api = {
    root, mixer, actions, bones, mats, info: I, clips: asset.clips.map(c => c.name),
    // ---- clips. While a clip runs it owns the bones it moves; stop() hands them back.
    play(name, fade = 0.25, speed = 1) { const a = actions[name]; if (!a) return api; a.timeScale = speed; if (a === current) return api; a.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).fadeIn(fade).play(); current?.fadeOut(fade); current = a; return api; },
    once(name, fade = 0.05) { const a = actions[name]; if (!a) return api; a.reset().setLoop(THREE.LoopOnce, 1).setEffectiveWeight(1).fadeIn(fade).play(); a.clampWhenFinished = true; if (current !== a) current?.fadeOut(fade); current = a; return api; },
    stop() { mixer.stopAllAction(); current = null; for (const b of bones.values()) { b.quaternion.copy(b.userData.rest); b.position.copy(b.userData.restP); b.scale.setScalar(1); } return api; },
    // ---- driving. roll(metres driven this frame): wheels turn by their own radius, pedals follow.
    roll(d) { for (const w of wheels) { w.a = (w.a - d / w.r) % (Math.PI * 2); turn(w.bone, w.axis, w.a); }
      if (I.crank && wheels[0]) { crank = (crank - d / wheels[0].r * I.crank.ratio) % (Math.PI * 2); turn(I.crank.bone, I.crank.axis, crank); for (const p of I.crank.pedals) turn(p, I.crank.axis, -crank); } return api; },
    // steer(radians, + = left, like the game's pivot.rotation.y): front wheels or fork, and the steering wheel in the cab
    steer(a) { const S = I.steer; if (!S) return api; a = clamp(a, -S.max, S.max); for (const b of S.bones) turn(b, S.axis, a); if (S.wheel) turn(S.wheel, 'y', a * S.wheelRatio); return api; },
    // bump(wheelBoneOrHub, metres up): suspension travel of one wheel (cars, bus, leguna, CNG rear: the Hub_ bones; motorcycle: Fork, Swingarm)
    bump(name, y) { const b = bones.get(name); if (b) b.position.y = b.userData.restP.y + y; return api; },
    // body(pitch, roll, heave): the body on its springs, over the wheels
    body(pitch = 0, roll = 0, y = 0) { const b = bones.get(I.body || 'Body'); if (b) { b.quaternion.copy(b.userData.rest).multiply(_q.setFromEuler(new THREE.Euler(roll, 0, pitch))); b.position.y = b.userData.restP.y + y; } return api; },
    // open(part or group, 0..1): 'DoorFL', 'Bonnet', 'Boot', 'Hood' (all three hoops), 'DoorF' (both leaves of the bus door), 'Step', ...
    open(name, k) { for (const n of groupOf(name)) { partK[n] = k; turn(n, parts[n].axis, parts[n].open * k); } return api; },
    opened: name => partK[groupOf(name)[0]] || 0,
    partNames: Object.keys(parts), turn,
    update(dt) { mixer.update(dt); },
  };
  return api;
}

// Wind for the instanced trees (assets/nature/*.glb drawn with InstancedMesh): bends the crown in the vertex shader, no bones, no cost
// on the CPU. Call once per material; then set windTime.value and windPower.value (0 calm .. 1 breeze .. 3 storm) each frame.
export const windTime = { value: 0 }, windPower = { value: 1 };
export function windify(material, height = 9) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (s, r) => {
    prev?.call(material, s, r); s.uniforms.uWindT = windTime; s.uniforms.uWindP = windPower;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWindT, uWindP;').replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 wp = position; float ph = 0.0;
      #ifdef USE_INSTANCING
        ph = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.09;
      #endif
        float k = clamp((wp.y - 1.5) / ${(height - 1.5).toFixed(2)}, 0.0, 1.2); k *= k;
        transformed.x += uWindP * k * (0.10 * sin(uWindT * 1.1 + ph) + 0.035 * sin(uWindT * 3.7 + wp.x * 1.3 + wp.z + ph));
        transformed.z += uWindP * k * (0.05 * sin(uWindT * 0.9 + ph * 1.7) + 0.030 * sin(uWindT * 4.3 + wp.z * 1.5 + ph)); }`);
  };
  material.customProgramCacheKey = () => 'wind' + height; return material;
}

// A rigged vehicle as static parts, for the instanced parked and passing pools (main.js MOD): each mesh's rest-pose
// geometry (non-indexed, position + normal + vertex colour times the material colour), the wheel centres (from the wheel
// bones) and the bounds. Only for rigs whose meshes sit untransformed under the scene (as the _rigkit exports do).
export function rigStatic(asset) {
  const geo = {}, box = new THREE.Box3(), v = new THREE.Vector3();
  asset.scene.updateMatrixWorld(true);
  asset.scene.traverse(o => {
    if (!o.isMesh) return;
    let g = o.geometry.clone(); if (g.index) g = g.toNonIndexed();
    const n = g.attributes.position.count, col = new Float32Array(n * 3), src = g.attributes.color, mc = o.material.color || new THREE.Color(1, 1, 1);
    for (let i = 0; i < n; i++) { col[i * 3] = (src ? src.getX(i) : 1) * mc.r; col[i * 3 + 1] = (src ? src.getY(i) : 1) * mc.g; col[i * 3 + 2] = (src ? src.getZ(i) : 1) * mc.b; }
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo[o.name] = g;
    g.computeBoundingBox(); box.union(g.boundingBox);
  });
  const I = asset.info || {};
  const wheelPos = (I.wheels || []).map(w => { const b = asset.scene.getObjectByName(w.bone); b.getWorldPosition(v); return [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)]; });
  return { geo, wheelPos, bounds: [box.min.toArray(), box.max.toArray()] };
}
