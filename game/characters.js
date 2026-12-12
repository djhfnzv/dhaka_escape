// Rigged characters made in Blender (tools/blender/make_characters.py): load, clone, dress, recolour, animate.
// Contract: human_m.glb / human_f.glb with clothing meshes toggled by name, materials recoloured by name,
// clips Idle Walk Run Swing Talk Sit Pedal Death; nishi.glb with clips Float Attack; dog.glb (optional: a stray dog, node Dog,
// materials Coat CoatPatch Nose Eye, in-place clips Idle Walk Trot Run Bark Lie Sniff, facing +Z).
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

let THREE = null, assets = null;
const ONE_SHOT = new Set(['Swing', 'Death', 'Attack']);
const HITCHED = new Set(['Run', 'Sprint', 'Jog', 'RunBack']); // clips that hitch a lungi up to the knee

export async function loadCharacterAssets(three, base = 'assets/characters/') {
  THREE = three;
  const loader = new GLTFLoader();
  const dogP = loader.loadAsync(base + 'dog.glb').catch(e => { console.warn('dog.glb unavailable, strays use placeholder boxes', e); return null; });
  // Nishi variants (tools/blender/make_nishi_variants.py): each optional; a missing one falls back to nishi.glb, tinted
  const nvP = Promise.all(NISHI_VARIANTS.map(v => loader.loadAsync(base + 'nishi_' + v + '.glb').catch(e => { console.warn('nishi_' + v + '.glb unavailable, using nishi.glb', e); return null; })));
  const [m, f, nishi, dog, nv] = await Promise.all([...['human_m.glb', 'human_f.glb', 'nishi.glb'].map(n => loader.loadAsync(base + n)), dogP, nvP]);
  assets = { m, f, nishi, dog, nv: Object.fromEntries(NISHI_VARIANTS.map((v, i) => [v, nv[i]])) };
  return assets;
}
export const charactersReady = () => !!assets;
export const dogReady = () => !!assets?.dog;

// Which meshes to show for a look ({ female, lowerType, hat, beard })
function visibleSet(o) {
  const f = !!o.female, show = new Set(['Body', 'Head', 'Head_1', 'Sandals']);
  const lower = o.lowerType || (f ? 'salwar' : 'lungi'), hat = o.hat || (f ? 'orna' : 'none');
  const hairName = f ? 'HairLong' : 'HairShort', hatName = { tupi: 'Tupi', cap: 'Cap', gamchha: 'Gamchha' }[hat];
  if (hat !== 'hijab') show.add(hatName ? hairName + '_' + hatName : hairName); // (a hijab covers the hair; under a hat, the hair cut to it)
  if (!f && o.beard) show.add('Beard');
  show.add(f && lower === 'salwar' ? 'Kameez' : 'Shirt');
  show.add({ lungi: 'Lungi', pants: 'Pants', salwar: 'Salwar', saree: 'Saree' }[lower] || (f ? 'Salwar' : 'Lungi'));
  const h = { tupi: 'Tupi', cap: 'Cap', gamchha: 'Gamchha', hijab: 'Hijab', orna: 'Orna' }[hat];
  if (h) show.add(h);
  return show;
}
const MESH_NAMES = new Set(['LungiShort', 'Body', 'Head', 'Head_1', 'HairShort', 'HairLong', 'HairShort_Tupi', 'HairShort_Cap', 'HairShort_Gamchha', 'HairLong_Tupi', 'HairLong_Cap', 'HairLong_Gamchha', 'Beard', 'Shirt', 'Kameez', 'Lungi', 'Pants', 'Salwar', 'Saree', 'Tupi', 'Cap', 'Gamchha', 'Hijab', 'Orna', 'Sandals']);

// A dressed, animated person. look: { female, skin, shirt, lower, lowerType, hat, hair, beard, cap }
export function makeCharacter(look) {
  const src = look.female ? assets.f : assets.m;
  const root = SkeletonUtils.clone(src.scene);
  const show = visibleSet(look), mats = new Map();
  for (const n of [...show]) if (n.includes('_') && n.startsWith('Hair') && !src.scene.getObjectByName(n)) { show.delete(n); show.add(n.split('_')[0]); } // (older models: plain hair)
  let handR = null, spine = null, chest = null;
  root.traverse(o => {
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
  const toneOver = (m, avg, hex) => { // tint m so its texture averages to hex
    if (!m || !m.map || !Array.isArray(avg)) return;
    const a = new THREE.Color().setRGB(avg[0], avg[1], avg[2], THREE.SRGBColorSpace), c = new THREE.Color().setHex(hex);
    m.color.setRGB(Math.min(2.5, c.r / a.r), Math.min(2.5, c.g / a.g), Math.min(2.5, c.b / a.b));
  };
  toneOver(mats.get('Skin'), src.scene.userData?.skinAvg, look.skin ?? 0x8d5a3b);
  toneOver(mats.get('HairTex'), src.scene.userData?.hairAvg, look.hair ?? 0x1a1512); // MPFB hair, at the chosen colour
  col('Hair', look.hair ?? 0x1a1512); col('Top', look.shirt ?? 0x3b6ea5);
  col('Bottom', look.lower ?? 0x2f5d3a); col('Accent', look.lower ?? 0x2f5d3a); col('Shoe', 0x6b4a32);
  col('Hat', look.hat === 'tupi' ? (look.cap ?? 0xf4f4f0) : look.hat === 'cap' ? 0x1d4f9c : look.hat === 'gamchha' ? 0xc0392b : 0xffffff);
  // each locomotion clip's own speed (m/s forward, left) from the export, to play it at the speed the player moves
  const speeds = {}; for (const [k, v] of Object.entries(src.scene.userData?.clips || {})) if (Array.isArray(v.speed)) speeds[k] = v.speed;
  // a lungi wearer gets both lengths: the full one shows, the hitched one (LungiShort, if the model has it) while running
  let lungi = null, lungiShort = null;
  root.traverse(o => { if (o.name === 'Lungi' && !o.isBone) lungi = o; if (o.name === 'LungiShort' && !o.isBone) lungiShort = o; });
  if (lungiShort) lungiShort.visible = false;
  if (!lungi || !lungi.visible) lungi = lungiShort = null;
  return wrapAnimated(root, src.animations, { handR, mats, spine, chest, speeds, lungi, lungiShort });
}

// Nishi variants: nishi (balanced), chaya (shadow: thin, fast, fragile), petni (pale wailing spirit), daanob (brute).
// Clips: Float, Attack, Death (+ Wail for petni). Daanob's Attack has a 0.8 s wind-up before the slam.
export const NISHI_VARIANTS = ['nishi', 'chaya', 'petni', 'daanob'];
const EYES = {
  nishi: [0xff7a1a, 0xff4a10, 0xffb020, 0xff2a1a], chaya: [0x8fb8ff, 0xb090ff, 0xe8f0ff, 0x60e0ff],
  petni: [0xc8ffd8, 0xf0fff0, 0x9fffe0, 0xfff0c0], daanob: [0xff3a12, 0xff6a00, 0xffd030, 0xff1010],
};
const FALLBACK_TINT = { chaya: 0x050507, petni: 0xcfc9bb, daanob: 0x3a1d14 }; // when only nishi.glb loaded
// makeNishi(variant = 'nishi', { rnd }) -> animated { root, play, once, update, variant, size, hasClip(name), setOpacity(o) }.
// Every instance differs a little: size 0.9-1.1, shroud and skin tint, eye colour. makeNishi() still gives the plain
// Nishi (nishi_nishi.glb, which adds a Death clip, or the original nishi.glb).
export function makeNishi(variant = 'nishi', { rnd = Math.random } = {}) {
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

function wrapAnimated(root, clips, extra) {
  const mixer = new THREE.AnimationMixer(root), actions = {};
  for (const c of clips) {
    const a = mixer.clipAction(c);
    if (ONE_SHOT.has(c.name)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    actions[c.name] = a;
  }
  let current = null, base = null;
  const api = {
    root, mixer, actions, ...extra,
    // play a looping clip, cross-fading from the current one
    play(name, fade = 0.25, speed = 1) {
      const a = actions[name]; if (!a) return;
      a.timeScale = speed;
      if (current === a) return;
      a.reset().setEffectiveWeight(1).fadeIn(fade).play();
      if (current) current.fadeOut(fade);
      current = a; if (!ONE_SHOT.has(name)) base = name;
      // running in a lungi: it is hitched up to the knee (LungiShort), as people do to run; down again otherwise
      if (extra.lungi && extra.lungiShort && extra.lungi.visible !== extra.lungiShort.visible) {
        const up = HITCHED.has(name); extra.lungi.visible = !up; extra.lungiShort.visible = up;
      }
    },
    // play a one-shot clip, then return to the last looping clip
    once(name, fade = 0.08) {
      const a = actions[name]; if (!a) return;
      a.reset().setEffectiveWeight(1).fadeIn(fade).play();
      if (current && current !== a) current.fadeOut(fade);
      current = a;
      if (name !== 'Death') {
        const back = base || 'Idle';
        const onDone = e => { if (e.action === a) { mixer.removeEventListener('finished', onDone); current = null; api.play(back, 0.15); } };
        mixer.addEventListener('finished', onDone);
      }
    },
    current: () => current && current.getClip().name,
    twist: 0, // radians: the upper body turns back by this much over Spine and Chest (legs face the movement, the chest the view)
    update(dt) {
      mixer.update(dt);
      if (api.twist) for (const b of [api.spine, api.chest]) { // only on top of a pose the mixer just wrote (never piling up)
        if (!b || (b.userData.tw && b.quaternion.equals(b.userData.tw))) continue;
        b.rotateY(api.twist * 0.45); (b.userData.tw ||= b.quaternion.clone()).copy(b.quaternion);
      }
    },
  };
  return api;
}
