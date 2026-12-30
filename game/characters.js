// Rigged characters made in Blender (tools/blender/make_characters.py): load, clone, dress, recolour, animate.
// Contract: human_m.glb / human_f.glb with clothing meshes toggled by name, materials recoloured by name,
// clips Idle Walk Run Swing Talk Sit Pedal Death; nishi.glb with clips Float Attack; dog.glb (optional: a stray dog, node Dog,
// materials Coat CoatPatch Nose Eye, in-place clips Idle Walk Trot Run Bark Lie Sniff, facing +Z).
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { retargetClips } from './retarget.js';
import { dressPerson, lookFromOld, isPart } from './people.js';
import { loadClips } from './clips.js';
import { handProp } from './handprops.js';

let THREE = null, assets = null;
const ONE_SHOT = new Set(['Swing', 'Death', 'Attack', 'Hit']); // (the owner's people: from their clips' own notes)
const HITCHED = new Set(['Run', 'Sprint', 'Jog', 'RunBack']); // clips that hitch a lungi up to the knee

export async function loadCharacterAssets(three, base = 'assets/characters/') {
  THREE = three;
  const loader = new GLTFLoader();
  const dogP = loader.loadAsync(base + 'dog.glb').catch(e => { console.warn('dog.glb unavailable, strays use placeholder boxes', e); return null; });
  // Nishi variants (tools/blender/make_nishi_variants.py): each optional; a missing one falls back to nishi.glb, tinted
  const nvP = Promise.all(NISHI_VARIANTS.map(v => loader.loadAsync(base + 'nishi_' + v + '.glb').catch(e => { console.warn('nishi_' + v + '.glb unavailable, using nishi.glb', e); return null; })));
  // the owner's people (each optional: a missing one falls back to the dressed human_m / human_f)
  const pplP = Promise.all(Object.entries(PEOPLE).map(([k, P]) => loader.loadAsync(base + P.file).then(g => [k, g]).catch(e => { console.warn(P.file + ' unavailable, using the dressed rig', e); return [k, null]; })));
  // the owner's ghosts (each optional: a missing one falls back to the shrouded Nishi models)
  const ghP = Promise.all(Object.entries(GHOSTS).map(([k, f]) => loader.loadAsync(base + 'ghosts/' + f).then(g => [k, g]).catch(e => { console.warn(f + ' unavailable', e); return [k, null]; })));
  // the owner's clips for each of them, 66 a person (clips.js; without them: the game rig's clips, retargeted), and the ghosts' Hit and Death
  const clP = Promise.all([...Object.keys(PEOPLE), ...Object.values(GHOSTS).map(f => f.replace('.glb', ''))].map(k => loadClips(THREE, `${base}anims/${k}.clips`).then(c => [k, c]).catch(e => { console.warn(k + '.clips unavailable', e); return [k, null]; })));
  const [m, f, nishi, dog, nv, ppl, gh, cl] = await Promise.all([...['human_m.glb', 'human_f.glb', 'nishi.glb'].map(n => loader.loadAsync(base + n)), dogP, nvP, pplP, ghP, clP]);
  assets = { clips: Object.fromEntries(cl.filter(x => x[1])), m, f, nishi, dog, nv: Object.fromEntries(NISHI_VARIANTS.map((v, i) => [v, nv[i]])), people: Object.fromEntries(ppl.filter(x => x[1])), ghosts: Object.fromEntries(gh.filter(x => x[1])), rt: {} };
  return assets;
}
export const charactersReady = () => !!assets;
export const hasPerson = kind => !!assets?.people?.[kind];

// ---------------------------------------------------------------------------------------------- the owner's people
// Made by the project owner (2026-12-26): the player character and three of the cast, each with its own textures and a
// Mixamo-named skeleton. Their 66 clips each (2026-12-30, assets/characters/anims) were made by the owner for these
// bodies; should a file be missing, the game rig's clips are retargeted onto the person (retarget.js). The player is seen up
// close, so it uses the full model; the cast use the _low ones. look.model picks one: makeCharacter({ model: 'rahim' }).
export const PEOPLE = {
  player: { file: 'player.glb', rig: 'm' }, rahim: { file: 'rahim_low.glb', rig: 'm' },
  mufti: { file: 'mufti_low.glb', rig: 'm' }, ayesha: { file: 'ayesha_low.glb', rig: 'f' },
  // the owner's customisable townspeople (people.js): everyone else is one of these two, dressed by look
  man: { file: 'man_low.glb', rig: 'm' }, woman: { file: 'woman_low.glb', rig: 'f' },
};
const OWN_CLIPS = ['Idle', 'Sneak', 'Wave']; // the model's own clips kept over the retargeted ones (its own Walk and Run have no recorded speed)
function personClips(kind) {
  if (assets.rt[kind]) return assets.rt[kind];
  const g = assets.people[kind], src = PEOPLE[kind].rig === 'f' ? assets.f : assets.m;
  const N = assets.clips?.[kind];
  if (N) { // (no clips to retarget: only how things sit in the hand)
    const speeds = {}; for (const [k, i] of Object.entries(N.info)) if (i.speed) speeds[k] = i.speed;
    return (assets.rt[kind] = { clips: N.clips, info: N.info, sockets: N.sockets, fix: retargetClips(THREE, src.scene, [], g.scene).fix, speeds });
  }
  const t0 = performance.now(), R = retargetClips(THREE, src.scene, src.animations, g.scene, undefined, { skip: OWN_CLIPS });
  const own = g.animations.filter(c => OWN_CLIPS.includes(c.name));
  const speeds = {}; for (const [k, v] of Object.entries(src.scene.userData?.clips || {})) if (Array.isArray(v.speed)) speeds[k] = v.speed.map(x => x * R.ratio);
  console.log(`[people] ${kind}: ${R.clips.length} clips retargeted in ${Math.round(performance.now() - t0)} ms`);
  return (assets.rt[kind] = { clips: [...R.clips, ...own], fix: R.fix, speeds });
}
function makePersonModel(kind) {
  const g = assets.people[kind], P = personClips(kind), root = SkeletonUtils.clone(g.scene), mats = new Map();
  let hand = null, spine = null, chest = null;
  root.traverse(o => {
    if (o.isBone) o.userData.rest = o.quaternion.clone(); // (before any clip: the open hand, for seatik.js)
    if (o.isBone && o.name === 'mixamorigRightHand') hand = o;
    if (o.isBone && o.name === 'mixamorigSpine') spine = o;
    if (o.isBone && o.name === 'mixamorigSpine2') chest = o;
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    const cloned = list.map(m => { if (!mats.has(m.name)) mats.set(m.name, m.clone()); return mats.get(m.name); });
    o.material = Array.isArray(o.material) ? cloned : cloned[0];
  });
  // a socket in the right hand that holds things as the game rig's Hand.R does (the cricket bat)
  let handR = null;
  if (hand) { handR = new THREE.Object3D(); handR.name = 'HandRSocket'; handR.quaternion.copy(P.fix('mixamorigRightHand')); hand.add(handR); }
  return wrapAnimated(root, P.clips, { handR, mats, spine, chest, speeds: P.speeds, person: kind, info: P.info, sockets: P.sockets });
}
// a townsperson (people.js): look.custom is one of its looks (randomLook), else the older look is turned into one
// (lookFromOld, the same person on every client). ch.look is the look worn; ch.setLook(change) changes it later.
function makeTownsperson(L) {
  const ch = makePersonModel(L.sex), parts = {};
  ch.root.traverse(o => { if (o.isMesh && isPart(o.name)) parts[o.name] = o; });
  ch.custom = { root: ch.root, mats: ch.mats, parts };
  ch.look = dressPerson(THREE, ch.custom, L);
  ch.setLook = c => (ch.look = dressPerson(THREE, ch.custom, c));
  return ch;
}
export const dogReady = () => !!assets?.dog;

// ---------------------------------------------------------------------------------------------- outfit options
// On top of the meshes in the .glb, a few garments are built here, once per body (the geometry is cached and shared
// by every person; each person only gets a SkinnedMesh bound to its own skeleton, in its own cloned material):
//   beard: 'none' | 'short' | 'long'        (a number is the old form: a short beard of that colour)
//   beardColor: hex                          (default: the hair colour). The beard has its own material.
//   top: 'shirt' | 'jubba'                   jubba: an ankle-length robe in the shirt colour, with long sleeves. Men: the
//                                            shirt over the full-length lungi tube (Lungi), both in the robe colour, so
//                                            it walks, sits and hitches up to run like a lungi; women: the kameez over
//                                            the salwar. The chosen lowerType/lower colour are ignored under it, and the
//                                            legs are drawn in under it (slimLegs; full again while it is hitched up).
//   sleeves: 'short' | 'long'                long: sleeves down to the wrist under the top's own (jubba: always long)
//   vest: hex | null                         a sleeveless waistcoat (koti) over the top, in that colour
//   hat: 'tupi' (+ cap: hex, default off-white) the round prayer cap, fitted snug over the crown in the .glb
//   hair: hex                                light colours (grey, white) are reached on the textured hair too
export const BEARDS = ['none', 'short', 'long'];
export const TOPS = ['shirt', 'jubba'];
// Normalises a look: the options above with their defaults filled in (old looks keep meaning what they meant).
export function resolveLook(look = {}) {
  const f = !!look.female;
  let beard = look.beard, beardColor = look.beardColor;
  if (typeof beard === 'number') { beardColor ??= beard; beard = 'short'; } else if (beard === true) beard = 'short';
  if (f || !BEARDS.includes(beard)) beard = 'none';
  const top = TOPS.includes(look.top) ? look.top : 'shirt';
  const lowerType = top === 'jubba' ? (f ? 'salwar' : 'lungi') : (look.lowerType || (f ? 'salwar' : 'lungi'));
  return {
    ...look, female: f, beard, beardColor: beardColor ?? look.hair ?? 0x1a1512, top, lowerType,
    sleeves: top === 'jubba' || look.sleeves === 'long' ? 'long' : 'short', vest: look.vest ?? null,
    hat: look.hat || (f ? 'orna' : 'none'), robe: top === 'jubba' ? (look.shirt ?? 0xf4f2ea) : null,
  };
}

// The Mufti of Baitul Mukarram (Mufti Abdul Hakim): an elder in an off-white jubba to the ankles with long sleeves, a
// white knitted tupi snug on the crown, a long white beard and grey-white hair. makePerson(MUFTI_LOOK, …) in main.js.
export const MUFTI_LOOK = Object.freeze({
  female: false, skin: 0xb57a52, shirt: 0xebe5d5, top: 'jubba', hat: 'tupi', cap: 0xfbfbf7,
  beard: 'long', beardColor: 0xf6f6f4, hair: 0xc4c2bc, vest: null,
});
// Suggested looks for the other elders (same options; main.js NPCS[id].look may take them as they are)
export const ELDER_LOOKS = Object.freeze({
  // Rahim Chacha, the tea seller: a plain off-white half-sleeve vest-shirt, a checked-blue lungi, a short grey beard,
  // grey hair under a white tupi, and a brown koti over it against the morning chill
  rahim: Object.freeze({ shirt: 0xe9e4d8, lowerType: 'lungi', lower: 0x3f5b8c, hat: 'tupi', cap: 0xf4f4f0, beard: 'short', beardColor: 0xbdbcb6, hair: 0x9c9a94, vest: 0x5b4a3a }),
  // Ayesha Apa, the baker: an older woman in a saree (maroon blouse, mustard saree), long sleeves
  // (hat 'hijab' is in the saree's colour: the aanchal drawn over the head)
  ayesha: Object.freeze({ female: true, shirt: 0xb03a5b, lowerType: 'saree', lower: 0xf6b93b, hat: 'hijab', sleeves: 'long', hair: 0x3a3330 }),
});

// Which meshes to show for a look (resolveLook'ed: { female, lowerType, hat, beard, top })
function visibleSet(o) {
  const f = !!o.female, show = new Set(['Body', 'Head', 'Head_1', 'Sandals']);
  const lower = o.lowerType || (f ? 'salwar' : 'lungi'), hat = o.hat || (f ? 'orna' : 'none');
  const hairName = f ? 'HairLong' : 'HairShort', hatName = { tupi: 'Tupi', cap: 'Cap', gamchha: 'Gamchha' }[hat];
  if (hat !== 'hijab') show.add(hatName ? hairName + '_' + hatName : hairName); // (a hijab covers the hair; under a hat, the hair cut to it)
  if (!f && o.beard === 'short') show.add('Beard'); // (a long beard is built from it: BeardLong)
  show.add(f && lower === 'salwar' ? 'Kameez' : 'Shirt');
  show.add({ lungi: 'Lungi', pants: 'Pants', salwar: 'Salwar', saree: 'Saree' }[lower] || (f ? 'Salwar' : 'Lungi'));
  const h = { tupi: 'Tupi', cap: 'Cap', gamchha: 'Gamchha', hijab: 'Hijab', orna: 'Orna' }[hat];
  if (h) show.add(h);
  return show;
}
const MESH_NAMES = new Set(['LungiShort', 'Body', 'Head', 'Head_1', 'HairShort', 'HairLong', 'HairShort_Tupi', 'HairShort_Cap', 'HairShort_Gamchha', 'HairLong_Tupi', 'HairLong_Cap', 'HairLong_Gamchha', 'Beard', 'Shirt', 'Kameez', 'Lungi', 'Pants', 'Salwar', 'Saree', 'Tupi', 'Cap', 'Gamchha', 'Hijab', 'Orna', 'Sandals']);

// A dressed, animated person. look: { female, skin, shirt, lower, lowerType, hat, hair, cap, beard, beardColor, top,
// sleeves, vest } (see resolveLook)
export function makeCharacter(look) {
  if (look?.model && assets.people?.[look.model]) return makePersonModel(look.model);
  if (look?.custom && assets.people?.[look.custom.sex]) return makeTownsperson(look.custom);
  look = resolveLook(look);
  if (!look.model && assets.people?.[look.female ? 'woman' : 'man']) return makeTownsperson(lookFromOld(look));
  const src = look.female ? assets.f : assets.m;
  const root = SkeletonUtils.clone(src.scene);
  const show = visibleSet(look), mats = new Map();
  for (const n of [...show]) if (n.includes('_') && n.startsWith('Hair') && !src.scene.getObjectByName(n)) { show.delete(n); show.add(n.split('_')[0]); } // (older models: plain hair)
  let handR = null, spine = null, chest = null, body = null, beardMesh = null;
  root.traverse(o => {
    if (o.isSkinnedMesh && o.name === 'Body') body = o;
    if (o.isMesh && o.name === 'Beard') beardMesh = o;
    if (o.isBone && (o.name === 'HandR' || o.name === 'Hand.R')) handR = o;
    if (o.isBone && o.name === 'Spine') spine = o;
    if (o.isBone && o.name === 'Chest') chest = o;
    if (MESH_NAMES.has(o.name) && !o.isBone) o.visible = show.has(o.name);
    if (o.isMesh) {
      o.castShadow = true; o.frustumCulled = false;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      const cloned = list.map(m => { if (!mats.has(m.name)) mats.set(m.name, m.clone()); return mats.get(m.name); });
      o.material = Array.isArray(o.material) ? cloned : cloned[0];
    }
  });
  const col = (name, hex) => { const m = mats.get(name); if (m && hex !== undefined && hex !== null) m.color.setHex(hex); };
  col('Skin', look.skin ?? 0x8d5a3b);
  // a textured skin (the MPFB bodies, make_mpfb_characters.py): the tint is the chosen tone over the texture's own
  // average colour (scene extras skinAvg), so the skin comes out at that tone with the texture's detail
  const toneOver = (m, avg, hex, most = 2.5) => { // tint m so its texture averages to hex
    if (!m || !m.map || !Array.isArray(avg)) return;
    const a = new THREE.Color().setRGB(avg[0], avg[1], avg[2], THREE.SRGBColorSpace), c = new THREE.Color().setHex(hex);
    m.color.setRGB(Math.min(most, c.r / a.r), Math.min(most, c.g / a.g), Math.min(most, c.b / a.b));
  };
  toneOver(mats.get('Skin'), src.scene.userData?.skinAvg, look.skin ?? 0x8d5a3b);
  // MPFB hair, at the chosen colour (dark textured hair needs a strong tint to reach grey or white: up to 12x)
  toneOver(mats.get('HairTex'), src.scene.userData?.hairAvg, look.hair ?? 0x1a1512, 12);
  col('Hair', look.hair ?? 0x1a1512); col('Top', look.shirt ?? 0x3b6ea5);
  col('Bottom', look.robe ?? look.lower ?? 0x2f5d3a); col('Accent', look.lower ?? 0x2f5d3a); col('Shoe', 0x6b4a32);
  col('Hat', look.hat === 'tupi' ? (look.cap ?? 0xf4f4f0) : look.hat === 'cap' ? 0x1d4f9c : look.hat === 'gamchha' ? 0xc0392b : 0xffffff);
  // the beard in its own colour (in the .glb it shares the Hair material); grey or white brows go with a light beard
  if (beardMesh && mats.get('Hair')) {
    const bm = mats.get('Hair').clone(); bm.name = 'Beard'; bm.color.setHex(look.beardColor); mats.set('Beard', bm); beardMesh.material = bm;
  }
  if (look.beard !== 'none' && lum(look.beardColor) > 0.45) toneOver(mats.get('HairFine'), [0.2, 0.17, 0.15], look.beardColor, 4);
  dressExtras(src, root, body, look, mats);
  // each locomotion clip's own speed (m/s forward, left) from the export, to play it at the speed the player moves
  const speeds = {}; for (const [k, v] of Object.entries(src.scene.userData?.clips || {})) if (Array.isArray(v.speed)) speeds[k] = v.speed;
  // a lungi wearer gets both lengths: the full one shows, the hitched one (LungiShort, if the model has it) while running
  let lungi = null, lungiShort = null;
  root.traverse(o => { if (o.name === 'Lungi' && !o.isBone) lungi = o; if (o.name === 'LungiShort' && !o.isBone) lungiShort = o; });
  if (lungiShort) lungiShort.visible = false;
  if (!lungi || !lungi.visible) lungi = lungiShort = null;
  // under a robe the legs are drawn in (slimLegs); hitched up to run, the full legs show again
  const legs = body && body.userData.fullGeometry ? { body, full: body.userData.fullGeometry, slim: body.geometry } : null;
  return wrapAnimated(root, src.animations, { handR, mats, spine, chest, speeds, lungi, lungiShort, legs });
}

// ---- the garments built in code (long sleeves, long beard, vest), bound to each person's skeleton
const lum = hex => (((hex >> 16) & 255) * 0.3 + ((hex >> 8) & 255) * 0.59 + (hex & 255) * 0.11) / 255;
const boneKey = s => s.replace(/\./g, ''); // (three's GLTFLoader drops the dots: Hand.R -> HandR)
const GEAR = new WeakMap(); // per loaded model (gltf): { key: BufferGeometry | null }, shared by every person
function dressExtras(src, root, body, look, mats) {
  if (!body || !body.skeleton || !body.parent) return;
  const topName = look.female && look.lowerType === 'salwar' ? 'Kameez' : 'Shirt';
  const want = [];
  if (look.sleeves === 'long') want.push('sleeveL', 'sleeveR');
  if (look.beard === 'long' && !look.female) want.push('beardLong');
  if (look.vest !== null && look.vest !== undefined) want.push('vest');
  if (look.top === 'jubba') want.push('slimLegs');
  if (!want.length) return;
  let cache = GEAR.get(src); if (!cache) GEAR.set(src, cache = {});
  let vestMat = null;
  for (const k of want) {
    const key = k === 'beardLong' || k === 'slimLegs' ? k : k + ':' + topName;
    if (!(key in cache)) {
      try { cache[key] = gearGeometry(src, k, topName); } catch (e) { console.warn('character gear ' + key + ' not built', e); cache[key] = null; }
    }
    const geo = cache[key]; if (!geo) continue;
    if (k === 'slimLegs') { body.userData.fullGeometry = body.geometry; body.geometry = geo; continue; } // (the legs drawn in under a robe: they no longer poke through it)
    let mat = mats.get('Top');
    if (k === 'beardLong') mat = mats.get('Beard') || mats.get('Hair');
    if (k === 'vest') { if (!vestMat) { vestMat = mats.get('Top').clone(); vestMat.name = 'Vest'; vestMat.color.setHex(look.vest); mats.set('Vest', vestMat); } mat = vestMat; }
    if (!mat) continue;
    const m = new THREE.SkinnedMesh(geo, mat);
    m.name = k === 'beardLong' ? 'BeardLong' : k === 'vest' ? 'Vest' : k === 'sleeveL' ? 'SleeveL' : 'SleeveR';
    m.castShadow = true; m.frustumCulled = false;
    m.position.copy(body.position); m.quaternion.copy(body.quaternion); m.scale.copy(body.scale);
    body.parent.add(m); m.bind(body.skeleton, body.bindMatrix);
  }
}
// data of a skinned mesh for the builders: { pos, si, sw, index } (plain arrays, in the body's space)
function meshData(mesh) {
  const g = mesh.geometry, P = g.attributes.position, I = g.attributes.skinIndex, W = g.attributes.skinWeight, n = P.count;
  const pos = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = P.getX(i); pos[i * 3 + 1] = P.getY(i); pos[i * 3 + 2] = P.getZ(i);
    if (I && W) { si[i * 4] = I.getX(i); si[i * 4 + 1] = I.getY(i); si[i * 4 + 2] = I.getZ(i); si[i * 4 + 3] = I.getW(i); sw[i * 4] = W.getX(i); sw[i * 4 + 1] = W.getY(i); sw[i * 4 + 2] = W.getZ(i); sw[i * 4 + 3] = W.getW(i); }
  }
  return { pos, si, sw, index: g.index ? Array.from(g.index.array) : null };
}
function gearGeometry(src, kind, topName) {
  let body = null; src.scene.traverse(o => { if (o.isSkinnedMesh && o.name === 'Body') body = o; });
  if (!body) return null;
  const sk = body.skeleton, bones = {}, m = new THREE.Matrix4();
  sk.bones.forEach((b, i) => { m.copy(sk.boneInverses[i]).invert().premultiply(body.bindMatrixInverse); bones[boneKey(b.name)] = { i, p: [m.elements[12], m.elements[13], m.elements[14]] }; });
  const named = n => { let r = null; src.scene.traverse(o => { if (!r && o.isMesh && o.name === n) r = o; }); return r; };
  const top = named(topName), bodyD = meshData(body);
  let d = null;
  if (kind === 'sleeveL' || kind === 'sleeveR') d = top && buildSleeve(bodyD, meshData(top), bones, kind.slice(-1));
  else if (kind === 'beardLong') { const b = named('Beard'); d = b && buildLongBeard(meshData(b), [bodyD, top && meshData(top)].filter(Boolean), bones); }
  else if (kind === 'vest') d = top && buildVest(meshData(top), bones);
  else if (kind === 'slimLegs') { const g = body.geometry.clone(); g.setAttribute('position', new THREE.Float32BufferAttribute(slimLegs(bodyD, bones), 3)); return g; }
  if (!d) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(d.si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(d.sw, 4));
  if (d.index) g.setIndex(d.index);
  g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}

// Pure builders (plain arrays in, plain arrays out; tested in node: game/dev/test/character_gear.test.mjs).
// mesh data: { pos: [x,y,z,…], si: [4 joint indices per vertex], sw: [4 weights], index: [..] | null };
// bones: { UpperArmL: { i: joint index, p: [x,y,z] bind position }, … }. +Y up, the person faces +Z.
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const wOn = (d, v, j) => { let w = 0; for (let k = 0; k < 4; k++) if (d.si[v * 4 + k] === j) w += d.sw[v * 4 + k]; return w; };
const vcount = d => d.pos.length / 3;
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len3 = a => Math.hypot(a[0], a[1], a[2]), nrm3 = a => { const l = len3(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// A sleeve from the top's own sleeve hem down to the wrist: a tube of `segs` sides around the forearm (the body's arm
// vertices give its girth, plus `margin`), skinned to the upper arm above the elbow and the forearm below it. Its top
// end starts a little inside the top's sleeve, so the two read as one. null when the top's sleeves are long already.
export function buildSleeve(body, top, bones, side, { margin = 0.014, segs = 8 } = {}) {
  const U = bones['UpperArm' + side], E = bones['LowerArm' + side], H = bones['Hand' + side];
  if (!U || !E || !H) return null;
  const A = U.p, B = E.p, C = H.p, u1 = nrm3(sub3(B, A)), u2 = nrm3(sub3(C, B)), l1 = len3(sub3(B, A)), l2 = len3(sub3(C, B));
  const along = p => { // { s: distance along shoulder->elbow->wrist, d: distance from that line }
    const t1 = Math.min(l1, Math.max(0, dot3(sub3(p, A), u1))), t2 = Math.min(l2, Math.max(0, dot3(sub3(p, B), u2)));
    const q1 = [A[0] + u1[0] * t1, A[1] + u1[1] * t1, A[2] + u1[2] * t1], q2 = [B[0] + u2[0] * t2, B[1] + u2[1] * t2, B[2] + u2[2] * t2];
    const d1 = len3(sub3(p, q1)), d2 = len3(sub3(p, q2));
    return d1 <= d2 ? { s: t1, d: d1 } : { s: l1 + t2, d: d2 };
  };
  const P = (d, v) => [d.pos[v * 3], d.pos[v * 3 + 1], d.pos[v * 3 + 2]];
  const armOf = d => { const out = []; for (let v = 0; v < vcount(d); v++) if (wOn(d, v, U.i) + wOn(d, v, E.i) > 0.5 && wOn(d, v, H.i) < 0.3) out.push(along(P(d, v))); return out; };
  const bodyArm = armOf(body), topArm = armOf(top);
  if (!bodyArm.length) return null;
  const hemS = topArm.length ? Math.max(...topArm.map(a => a.s)) : l1 * 0.5;
  if (hemS > l1 + 0.6 * l2) return null;
  const s0 = Math.max(0.02, hemS - 0.04), sEnd = l1 + 0.94 * l2;
  const S = [s0, l1 - 0.045, l1, l1 + 0.045, l1 + 0.4 * l2, l1 + 0.72 * l2, sEnd].filter((s, k, a) => k === 0 || s > s0 + 0.015).sort((a, b) => a - b);
  const girth = (list, s, w) => { let r = 0; for (const a of list) if (Math.abs(a.s - s) < w) r = Math.max(r, a.d); return r; };
  const pos = [], si = [], sw = [], index = [];
  S.forEach((s, k) => {
    let r = (girth(bodyArm, s, 0.035) || girth(bodyArm, s, 0.08) || 0.04) + margin + (Math.abs(s - l1) < 0.05 ? 0.006 : 0) + (k === S.length - 1 ? 0.008 : 0);
    if (s < hemS) { const rt = girth(topArm, s, 0.03); if (rt) r = Math.max(girth(bodyArm, s, 0.035) + 0.004, Math.min(r, rt - 0.003)); }
    const wl = sstep(l1 - 0.05, l1 + 0.05, s), ax = nrm3(s < l1 - 0.04 ? u1 : s > l1 + 0.04 ? u2 : [u1[0] + u2[0], u1[1] + u2[1], u1[2] + u2[2]]);
    const c = s <= l1 ? [A[0] + u1[0] * s, A[1] + u1[1] * s, A[2] + u1[2] * s] : [B[0] + u2[0] * (s - l1), B[1] + u2[1] * (s - l1), B[2] + u2[2] * (s - l1)];
    const b1 = nrm3(cross3(ax, [0, 0, 1])), b2 = cross3(b1, ax);
    for (let j = 0; j < segs; j++) {
      const a = j / segs * Math.PI * 2, cs = Math.cos(a) * r, sn = Math.sin(a) * r;
      pos.push(c[0] + b1[0] * cs + b2[0] * sn, c[1] + b1[1] * cs + b2[1] * sn, c[2] + b1[2] * cs + b2[2] * sn);
      si.push(U.i, E.i, 0, 0); sw.push(1 - wl, wl, 0, 0);
    }
  });
  for (let k = 0; k + 1 < S.length; k++) for (let j = 0; j < segs; j++) {
    const a = k * segs + j, b = k * segs + (j + 1) % segs, c = a + segs, d = b + segs;
    index.push(a, b, c, b, d, c);
  }
  orientOut(pos, index, A, B);
  return { pos, si, sw, index, hem: hemS, elbow: l1 };
}
// flips the winding when the first triangle faces in (so the normals point out of the tube)
function orientOut(pos, index, A, B) {
  const v = i => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], [a, b, c] = [v(index[0]), v(index[1]), v(index[2])];
  const n = cross3(sub3(b, a), sub3(c, a)), u = nrm3(sub3(B, A));
  const rel = sub3(a, A), radial = sub3(rel, u.map(x => x * dot3(rel, u)));
  if (dot3(n, radial) < 0) for (let k = 0; k < index.length; k += 3) { const t = index[k + 1]; index[k + 1] = index[k + 2]; index[k + 2] = t; }
}

// A long beard from the short one: below the mouth it is drawn down by `length` (m) to a rounded point, and brought
// forward wherever it would sink into the chest (the guides: the body and the top). The lower part follows the chest a
// little (`chest` share at the tip), so it rests on the chest when the head nods instead of cutting into it.
export function buildLongBeard(beard, guides, bones, { length = 0.11, gap = 0.01, chest = 0.6, taper = 0.35 } = {}) {
  const n = vcount(beard); if (!n) return null;
  const Hd = bones.Head, Ch = bones.Chest || bones.Neck || Hd; if (!Hd) return null;
  let yMin = Infinity, yMax = -Infinity;
  for (let v = 0; v < n; v++) { const y = beard.pos[v * 3 + 1]; yMin = Math.min(yMin, y); yMax = Math.max(yMax, y); }
  const yc = yMin + 0.45 * (yMax - yMin), k = (yc - yMin + length) / Math.max(1e-4, yc - yMin);
  const front = y => { let z = -Infinity; for (const g of guides) for (let v = 0; v < vcount(g); v++) { const gy = g.pos[v * 3 + 1]; if (Math.abs(gy - y) < 0.02 && Math.abs(g.pos[v * 3]) < 0.09) z = Math.max(z, g.pos[v * 3 + 2]); } return z; };
  // per row (5 mm of the original beard): its innermost z, and the surface it must stay in front of (the chest under
  // where the row ends up, plus `gap`; only growing towards the tip). A row that would sink in is moved out to it and
  // flattened towards the tip (a long beard lies thin over the chest instead of keeping the jaw's depth)
  const row = y => Math.round((yc - y) / 0.005), rows = new Map();
  for (let v = 0; v < n; v++) { const y = beard.pos[v * 3 + 1]; if (y >= yc) continue; const r = row(y); rows.set(r, Math.min(rows.has(r) ? rows.get(r) : Infinity, beard.pos[v * 3 + 2])); }
  const keys = [...rows.keys()].sort((a, b) => a - b), clear = new Map(); let run = -Infinity;
  for (const r of keys) { const f = front(yc - r * 0.005 * k); if (Number.isFinite(f)) run = Math.max(run, f + gap); clear.set(r, run); }
  const pos = Array.from(beard.pos), si = [], sw = [];
  for (let v = 0; v < n; v++) {
    const y = beard.pos[v * 3 + 1], t = y < yc ? (yc - y) / (yc - yMin) : 0;
    if (t > 0) {
      const r = row(y), inner = rows.get(r), base = clear.get(r), z = beard.pos[v * 3 + 2];
      pos[v * 3] = beard.pos[v * 3] * (1 - taper * Math.pow(t, 1.3));
      pos[v * 3 + 1] = yc - (yc - y) * k;
      if (base > inner) pos[v * 3 + 2] = base + (z - inner) * (1 - 0.6 * t);
    }
    const c = chest * t * t;
    si.push(Hd.i, Ch.i, 0, 0); sw.push(1 - c, c, 0, 0);
  }
  return { pos, si, sw, index: beard.index ? beard.index.slice() : null };
}

// The body's legs drawn in towards their bones (radius x `k`) between the ankles and the hips: worn under an
// ankle-length robe, so a striding or sitting leg stays inside the robe's tube. Returns the new positions.
export function slimLegs(body, bones, { k = 0.55 } = {}) {
  const pos = Float32Array.from(body.pos), n = vcount(body), hipY = bones.Hips ? bones.Hips.p[1] : 0.95;
  for (const S of ['L', 'R']) {
    const U = bones['UpperLeg' + S], L = bones['LowerLeg' + S], F = bones['Foot' + S]; if (!U || !L || !F) continue;
    const footY = F.p[1];
    for (let v = 0; v < n; v++) {
      const wu = wOn(body, v, U.i), wl = wOn(body, v, L.i); if (wu + wl < 0.5) continue;
      const p = [body.pos[v * 3], body.pos[v * 3 + 1], body.pos[v * 3 + 2]], a = wu >= wl ? U.p : L.p, b = wu >= wl ? L.p : F.p;
      const ab = sub3(b, a), t = Math.min(1, Math.max(0, dot3(sub3(p, a), ab) / dot3(ab, ab))), q = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
      const f = 1 - (1 - k) * Math.min(1, wu + wl) * sstep(footY + 0.06, footY + 0.16, p[1]) * (1 - sstep(hipY - 0.12, hipY - 0.02, p[1]));
      for (let c = 0; c < 3; c++) pos[v * 3 + c] = q[c] + (p[c] - q[c]) * f;
    }
  }
  return pos;
}

// A sleeveless waistcoat (koti) over the top: rings around the torso from the hips to the base of the neck, each
// `gap` (m) outside the top's own torso (its sleeves left out) in `segs` directions; armholes at the sides between the
// armpit and the shoulder, a V-neck in front. Each vertex takes the skin weights of the nearest torso vertex of the top.
export function buildVest(top, bones, { gap = 0.014, segs = 16, ringStep = 0.045 } = {}) {
  const n = vcount(top); if (!n || !bones.Hips) return null;
  const arm = ['UpperArmL', 'UpperArmR', 'LowerArmL', 'LowerArmR', 'HandL', 'HandR'].map(b => bones[b]?.i).filter(i => i !== undefined);
  const neckY = (bones.Neck || bones.Head).p[1], hipsY = bones.Hips.p[1], chestY = (bones.Chest || bones.Spine || bones.Hips).p[1];
  const shY = (bones.UpperArmL || bones.UpperArmR || bones.Neck).p[1], pitY = shY - 0.13;
  const torso = []; for (let v = 0; v < n; v++) if (arm.reduce((s, j) => s + wOn(top, v, j), 0) < 0.3) torso.push(v);
  if (!torso.length) return null;
  const y0 = hipsY - 0.1, y1 = neckY - 0.012, nr = Math.max(2, Math.round((y1 - y0) / ringStep) + 1), da = Math.PI * 2 / segs;
  const ang = j => (j + 0.5) * da; // (atan2(x, z): 0 is straight ahead)
  const reach = (y, a, dy) => { // the top's farthest torso point in direction a around height y
    let r = 0;
    for (const v of torso) {
      const x = top.pos[v * 3], vy = top.pos[v * 3 + 1], z = top.pos[v * 3 + 2]; if (Math.abs(vy - y) > dy) continue;
      let d = Math.atan2(x, z) - a; d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) > da * 1.5) continue;
      r = Math.max(r, Math.hypot(x, z) * Math.cos(d));
    }
    return r;
  };
  const pos = [], si = [], sw = [], index = [];
  for (let k = 0; k < nr; k++) {
    const y = y0 + (y1 - y0) * k / (nr - 1);
    for (let j = 0; j < segs; j++) {
      const a = ang(j), r = (reach(y, a, 0.025) || reach(y, a, 0.06) || 0.1) + gap, p = [Math.sin(a) * r, y, Math.cos(a) * r];
      pos.push(p[0], p[1], p[2]);
      let best = torso[0], bd = Infinity; // weights of the nearest torso vertex of the top
      for (const v of torso) { const d = (top.pos[v * 3] - p[0]) ** 2 + (top.pos[v * 3 + 1] - p[1]) ** 2 + (top.pos[v * 3 + 2] - p[2]) ** 2; if (d < bd) { bd = d; best = v; } }
      for (let c = 0; c < 4; c++) { si.push(top.si[best * 4 + c]); sw.push(top.sw[best * 4 + c]); }
    }
  }
  for (let k = 0; k + 1 < nr; k++) for (let j = 0; j < segs; j++) {
    const ym = y0 + (y1 - y0) * (k + 0.5) / (nr - 1), am = (j + 1) * da, sa = Math.sin(am), ca = Math.cos(am);
    if (Math.abs(sa) > 0.75 && ym > pitY && ym < shY + 0.01) continue; // the armholes
    if (ca > 0 && Math.abs(sa) < 0.6 * sstep(chestY - 0.06, y1, ym)) continue; // the V-neck
    const a = k * segs + j, b = k * segs + (j + 1) % segs, c = a + segs, d = b + segs;
    index.push(a, c, b, b, c, d);
  }
  return { pos, si, sw, index };
}

// Nishi variants: nishi (balanced), chaya (shadow: thin, fast, fragile), petni (pale wailing spirit), daanob (brute).
// Clips: Float, Attack, Death (+ Wail for petni). Daanob's Attack has a 0.8 s wind-up before the slam.
export const NISHI_VARIANTS = ['nishi', 'chaya', 'petni', 'daanob']; // the shrouded models (nishi_<variant>.glb)
// The owner's ghosts (assets/characters/ghosts/, 2026-12-26): walking figures on a Mixamo skeleton with their own clips
// (Idle Stalk Chase Grab, and Scream or, for the headless Skondhokata, Search). Chhaya is the Chaya, Shakchunni the
// Petni (her Scream is the wail), and the Skondhokata is a kind of his own. The game's Nishi clips map onto theirs:
// Float -> Stalk, Attack -> Grab, Wail -> Scream; main.js picks Idle / Stalk / Chase by speed (api.walker).
export const GHOSTS = { chaya: 'chhaya.glb', petni: 'shakchunni.glb', skondhokata: 'skondhokata.glb' };
const GHOST_ALIAS = { Float: 'Stalk', Attack: 'Grab', Wail: 'Scream' };
function makeGhost(variant, rnd) {
  const src = assets.ghosts[variant], model = SkeletonUtils.clone(src.scene), mats = new Map();
  const shadow = variant === 'chaya'; // a flickering, see-through shadow
  model.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = !shadow; o.frustumCulled = false;
    if (!mats.has(o.material.name)) mats.set(o.material.name, o.material.clone());
    o.material = mats.get(o.material.name);
  });
  for (const [, m] of mats) if (shadow) { m.transparent = true; m.opacity = 0.62; m.depthWrite = false; }
  const clips = [...src.animations];
  for (const [alias, name] of Object.entries(GHOST_ALIAS)) { const c = src.animations.find(a => a.name === name); if (c && !clips.some(a => a.name === alias)) { const k = c.clone(); k.name = alias; clips.push(k); } }
  for (const c of assets.clips?.[GHOSTS[variant].replace('.glb', '')]?.clips || []) if (!clips.some(a => a.name === c.name)) clips.push(c); // Hit and Death
  const size = 0.95 + rnd() * 0.1;
  model.scale.setScalar(size);
  const root = new THREE.Group(); root.add(model);
  const api = wrapAnimated(model, clips, { variant, size, mats, walker: true });
  api.root = root;
  api.hasClip = name => !!api.actions[name];
  api.setOpacity = o => { for (const [, m] of mats) if (m.transparent) m.opacity = o; };
  return api;
}
const EYES = {
  nishi: [0xff7a1a, 0xff4a10, 0xffb020, 0xff2a1a], chaya: [0x8fb8ff, 0xb090ff, 0xe8f0ff, 0x60e0ff],
  petni: [0xc8ffd8, 0xf0fff0, 0x9fffe0, 0xfff0c0], daanob: [0xff3a12, 0xff6a00, 0xffd030, 0xff1010],
};
const FALLBACK_TINT = { chaya: 0x050507, petni: 0xcfc9bb, daanob: 0x3a1d14 }; // when only nishi.glb loaded
// makeNishi(variant = 'nishi', { rnd }) -> animated { root, play, once, update, variant, size, hasClip(name), setOpacity(o) }.
// Every instance differs a little: size 0.9-1.1, shroud and skin tint, eye colour. makeNishi() still gives the plain
// Nishi (nishi_nishi.glb, which adds a Death clip, or the original nishi.glb).
export function makeNishi(variant = 'nishi', { rnd = Math.random } = {}) {
  if (assets.ghosts?.[variant]) return makeGhost(variant, rnd);
  if (!EYES[variant]) variant = 'nishi';
  const src = assets.nv?.[variant] || assets.nv?.nishi || assets.nishi, fallback = src !== assets.nv?.[variant];
  const model = SkeletonUtils.clone(src.scene), mats = new Map();
  const transparent = variant === 'chaya';
  model.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = !transparent; o.frustumCulled = false;
    if (!mats.has(o.material.name)) mats.set(o.material.name, o.material.clone());
    o.material = mats.get(o.material.name);
  });
  const dh = (rnd() - 0.5) * 0.06, dl = (rnd() - 0.5) * 0.06;
  for (const [name, m] of mats) {
    if (name === 'Glow') { const eye = EYES[variant][rnd() * 4 | 0]; m.emissive.setHex(eye); m.fog = false; continue; }
    if (fallback && FALLBACK_TINT[variant] && name === 'Shroud') m.color.setHex(FALLBACK_TINT[variant]);
    m.color.offsetHSL(dh, (rnd() - 0.5) * 0.08, variant === 'petni' ? -Math.abs(dl) : dl * 0.5);
    if (transparent) { m.transparent = true; m.opacity = 0.62; m.depthWrite = false; }
  }
  const size = 0.9 + rnd() * 0.2;
  model.scale.setScalar(size * (fallback && variant === 'daanob' ? 1.15 : 1));
  const root = new THREE.Group(); root.add(model); // the game scales root (fade); the model keeps its size
  const api = wrapAnimated(model, src.animations, { variant, size, mats });
  api.root = root;
  api.hasClip = name => !!api.actions[name];
  api.setOpacity = o => { for (const [name, m] of mats) if (name !== 'Glow' && m.transparent) m.opacity = o; };
  return api;
}

// A stray dog: coatHex recolours Coat (tan 0xb5793f, fawn 0xd9b27c, black 0x1c1a18, brown 0x5b3a26); patchHex the cream
// CoatPatch (white 0xf2efe8 with a tan coat gives the white-with-tan look). Faces +Z like the people.
export function makeDog(coatHex, patchHex) {
  const root = SkeletonUtils.clone(assets.dog.scene), mats = new Map();
  root.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.frustumCulled = false;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    const cloned = list.map(m => { if (!mats.has(m.name)) mats.set(m.name, m.clone()); return mats.get(m.name); });
    o.material = Array.isArray(o.material) ? cloned : cloned[0];
  });
  if (coatHex !== undefined && coatHex !== null) mats.get('Coat')?.color.setHex(coatHex);
  if (patchHex !== undefined && patchHex !== null) mats.get('CoatPatch')?.color.setHex(patchHex);
  return wrapAnimated(root, assets.dog.animations, { mats });
}

// The clip player. A clip fades in while whatever was playing fades out, from the weights they have at that moment (so a
// fade can be broken off without a jump); a one-shot clip (Swing, PickUp, ...) goes back to the looping clip it broke into.
//   play(name, fade, speed)            a looping clip
//   once(name, fade, { speed, then })  a one-shot; then: the clip that follows (null: hold the last pose). false: no such clip
//   act(name, { speed, fade })         the same with the upper body only, over whatever the legs do (walking and drinking);
//                                      a looping clip goes on until endAct(). It also takes over a once() of that name
//   current() the clip of the whole body · acting() the upper body's · doing() what one would say the person does
//   busy()    a one-shot has the whole body and is not over
const UPPER = /Spine|Neck|Head|Shoulder|Arm|Hand|Chest/;
function wrapAnimated(root, clips, extra) {
  const mixer = new THREE.AnimationMixer(root), actions = {}, info = extra.info, live = new Map(), uppers = {};
  const isOnce = n => info?.[n] ? !info[n].loop : ONE_SHOT.has(n);
  for (const c of clips) Object.defineProperty(actions, c.name, { enumerable: true, configurable: true, get() { // (made when first used: a person has 66 clips and plays a few)
    const a = mixer.clipAction(c); if (isOnce(c.name)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    Object.defineProperty(actions, c.name, { enumerable: true, value: a }); return a;
  } });
  const has = n => n in actions, nameOf = a => a && a.getClip().name;
  let current = null, base = null, k = 1, fadeT = 0, over = false, then, layer = null, shown = null, held = [];
  function go(a, fade, speed) { // a takes over within `fade` seconds
    let e = live.get(a); a.timeScale = speed;
    for (const x of live.values()) x.w0 = x.w;
    if (!e) { a.reset().play(); live.set(a, e = { w: 0, w0: 0 }); } else if (a.loop === THREE.LoopOnce) a.reset().play();
    current = a; over = false; fadeT = fade; k = fade > 0 && live.size > 1 ? 0 : 1; weigh();
  }
  function weigh() {
    for (const [a, x] of live) { x.w = a === current ? x.w0 + (1 - x.w0) * k : x.w0 * (1 - k); if (k >= 1 && a !== current) { a.stop(); live.delete(a); } else a.setEffectiveWeight(x.w); }
  }
  // the layer's weight against the 1 of the clips below it: the mixer shares each bone out by weight
  const lay = () => { const s = Math.min(0.985, layer.k * layer.k * (3 - 2 * layer.k)); layer.a.setEffectiveWeight(s / (1 - s)); };
  function dropLayer() { if (layer) { layer.a.stop(); layer = null; } }
  mixer.addEventListener('finished', e => {
    if (layer && e.action === layer.a) layer.out = true;
    if (e.action !== current) return; over = true;
    if (then !== null) { const n = then || base || 'Idle'; api.play(n, 0.22, n === base ? api.baseSpeed : 1); }
  });
  function props(name) { // what the clip holds (the bat is hung in the hand by main.js)
    if (name === shown) return; shown = name; for (const o of held) o.parent?.remove(o); held.length = 0;
    const H = info?.[name]?.hold; if (!H || !extra.sockets) return;
    for (const s of ['L', 'R']) { if (!H[s] || H[s] === 'bat') continue; const b = root.getObjectByName('mixamorig' + (s === 'L' ? 'Left' : 'Right') + 'Hand'), S = extra.sockets[s]; if (!b) continue; const o = handProp(THREE, H[s]); o.position.fromArray(S.p); o.quaternion.fromArray(S.q); b.add(o); held.push(o); }
  }
  const api = root.person = { // (root.person: from the model back to its driver, for the feet, main.js cullFolk)
    root, mixer, actions, ...extra, baseSpeed: 1, has,
    play(name, fade = 0.25, speed = 1) {
      const a = has(name) && actions[name]; if (!a) return;
      if (!isOnce(name)) { base = name; api.baseSpeed = speed; }
      if (current === a) { a.timeScale = speed; return; }
      then = undefined; go(a, current ? fade : 0, speed);
      // running in a lungi: it is hitched up to the knee (LungiShort), as people do to run; down again otherwise
      if (extra.lungi && extra.lungiShort && extra.lungi.visible !== extra.lungiShort.visible) {
        const up = HITCHED.has(name); extra.lungi.visible = !up; extra.lungiShort.visible = up;
        if (extra.legs) extra.legs.body.geometry = up ? extra.legs.full : extra.legs.slim;
      }
    },
    once(name, fade = 0.1, o = {}) {
      const a = has(name) && actions[name]; if (!a) return false;
      dropLayer(); then = o.then !== undefined ? o.then : name === 'Death' ? null : undefined; go(a, current ? fade : 0, o.speed || 1); return true;
    },
    act(name, { speed = 1, fade = 0.14 } = {}) {
      if (!has(name)) return false;
      let u = uppers[name]; if (!u) { const c = actions[name].getClip(); u = uppers[name] = mixer.clipAction(new THREE.AnimationClip(name + '|upper', c.duration, c.tracks.filter(t => UPPER.test(t.name)))); if (isOnce(name)) { u.setLoop(THREE.LoopOnce, 1); u.clampWhenFinished = true; } }
      if (layer?.name === name && !layer.out && !isOnce(name)) return true;
      const whole = nameOf(current) === name && !over ? current : null; if (layer && layer.a !== u) dropLayer(); // (the whole body is at it: the arms go on from there, the legs are free)
      u.reset().play(); u.timeScale = speed; layer = { a: u, name, k: whole ? 1 : layer ? layer.k : 0, fade, out: false }; if (whole) { u.time = whole.time; u.timeScale = whole.timeScale; } lay(); return true;
    },
    endAct(fade = 0.25) { if (layer) { layer.out = true; layer.fade = fade; } },
    current: () => nameOf(current), acting: () => layer && !layer.out ? layer.name : null, busy: () => !!current && !over && isOnce(nameOf(current)),
    doing: () => (layer && !layer.out ? layer.name : nameOf(current)), over: () => over, time: () => (layer ? layer.a : current)?.time || 0,
    twist: 0, // radians: the upper body turns back by this much over Spine and Chest (legs face the movement, the chest the view)
    update(dt) {
      if (k < 1) { k = Math.min(1, k + dt / fadeT); weigh(); }
      if (layer) { layer.k = Math.min(1, Math.max(0, layer.k + (layer.out ? -dt : dt) / layer.fade)); if (layer.out && !layer.k) dropLayer(); else lay(); }
      mixer.update(dt); if (info) props(api.doing());
      if (api.twist) for (const b of [api.spine, api.chest]) { // only on top of a pose the mixer just wrote (never piling up)
        if (!b || (b.userData.tw && b.quaternion.equals(b.userData.tw))) continue;
        b.rotateY(api.twist * 0.45); (b.userData.tw ||= b.quaternion.clone()).copy(b.quaternion);
      }
    },
  };
  return api;
}
