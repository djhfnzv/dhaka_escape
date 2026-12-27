// people.js: the owner's customisable townspeople (models/customize.js, 2026-12-26), adapted to the game.
// man_low.glb / woman_low.glb (assets/characters/) share one Mixamo skeleton with the owner's other people; meshes are
// switched on by name (outfit, hair, beard, head, orna, jewellery, glasses) and materials recoloured by name. The blue
// channel of each cloth's metalness/roughness map marks embroidery and borders (a second colour); on the skin it marks
// eyebrows and scalp (the hair colour) and its red channel the beard shadow (or the cap under a hijab).
//
//   randomLook(sex, rnd)       a random person (pass a seeded rnd for the same person on every client)
//   lookFromOld(look)          the game's older looks ({ female, skin, shirt, lower, lowerType, hat, hair, beard, .. },
//                              characters.js resolveLook) as one of these, keeping its colours; the details it lacks
//                              (hair cut, trim, shoes, height) come from a hash of the look, so it is the same everywhere
//   dressPerson(THREE, st, look)  st: { root, mats (name -> material, already this person's own), parts }: applies a look
// The shape sliders (build, age, round, nose, jaw) need the detailed models' morph targets; the low ones ignore them.
export const COLORS = {
  dress: ['#2f6f73', '#a3273f', '#2d5aa0', '#d8902a', '#4f7a3a', '#6b4c7a', '#e8dcc0', '#c4557a', '#26262c', '#f4f1ea'],
  trim: ['#f3e3bd', '#d9a441', '#ffffff', '#a3273f', '#1c1c22', '#8fc7c0'],
  second: ['#3a4a68', '#e8dcc0', '#26262c', '#7a6248', '#8a8f98', '#a3273f', '#1f7a6c', '#f4f1ea'],
  scarf: ['#e9c46a', '#f4f1ea', '#a3273f', '#1f7a6c', '#c4557a', '#6b4c7a', '#26262c'],
  headColor: ['#ffffff', '#26262c', '#6b4c7a', '#2f6f73', '#c9a58a', '#8c2f45', '#5b6b8c'],
  shoes: ['#3b3734', '#7a4a2b', '#f0ece2', '#8c2f2a', '#2d4a78'],
  skin: ['#e2b48f', '#cf9b73', '#b9825b', '#9c6846', '#7d4f34', '#5f3b27'],
  hairColor: ['#1d1613', '#33211a', '#5a3a26', '#8d8a86', '#e4e1da', '#a8481c'],
  beardColor: ['#1d1613', '#33211a', '#8d8a86', '#e4e1da', '#b5501c'],
};
// option name -> meshes switched on
export const OPTIONS = {
  man: {
    outfit: { Panjabi: ['Top_Panjabi', 'Bottom_Trousers'], 'T-shirt': ['Top_Tee', 'Bottom_Trousers', 'Skin_Arms'] },
    hair: { Swept: ['Hair_Swept', 'Hair_Base'], Short: ['Hair_Crop', 'Hair_Base'], Buzz: [] },
    beard: { None: [], Stubble: [], Moustache: ['Beard_Moustache'], Short: ['Beard_Short', 'Beard_Moustache'], Long: ['Beard_Long', 'Beard_Moustache'] },
    head: { None: [], Tupi: ['Head_Tupi'] },
    glasses: { No: [], Yes: ['Glasses'] },
  },
  woman: {
    outfit: { 'Salwar kameez': ['Top_Kameez', 'Bottom_Salwar'], Sari: ['Top_Blouse', 'Bottom_Sari', 'Scarf_Pallu', 'Skin_Arms'] },
    hair: { Bun: ['Hair_Bun', 'Hair_Base'], Loose: ['Hair_Long', 'Hair_Base'] },
    head: { None: [], Hijab: ['Head_Hijab'] },
    orna: { Yes: ['Scarf_Orna'], No: [] },
    jewellery: { Yes: ['Jewellery'], No: [] },
    glasses: { No: [], Yes: ['Glasses'] },
  },
};
export const SHAPES = { build: ['Heavy', -0.5, 1.2], age: ['Older', 0, 1.2], round: ['Round', -0.6, 1], nose: ['Nose', -0.8, 1.2], jaw: ['Jaw', -0.8, 1.2], height: [null, 0.92, 1.08] };
const BASE = {
  man: { sex: 'man', outfit: 'Panjabi', hair: 'Swept', beard: 'Short', head: 'None', glasses: 'No', dress: '#2f6f73', trim: '#f3e3bd', second: '#3a4a68', scarf: '#e9c46a', headColor: '#ffffff', shoes: '#3b3734', skin: '#b9825b', hairColor: '#1d1613', beardColor: '#1d1613', build: 0, age: 0, round: 0, nose: 0, jaw: 0, height: 1 },
  woman: { sex: 'woman', outfit: 'Salwar kameez', hair: 'Loose', head: 'None', orna: 'Yes', jewellery: 'Yes', glasses: 'No', dress: '#a3273f', trim: '#d9a441', second: '#e8dcc0', scarf: '#e9c46a', headColor: '#6b4c7a', shoes: '#7a4a2b', skin: '#b9825b', hairColor: '#1d1613', build: 0, age: 0, round: 0, nose: 0, jaw: 0, height: 1 },
};
export const defaultLook = sex => ({ ...BASE[sex] });
const PART = /^(Top|Bottom|Scarf|Head|Hair|Beard|Skin)_|^(Shoes|Jewellery|Glasses)$/;
export const isPart = name => PART.test(name);

function patch(THREE, m) {
  if (m.userData.trim) return;
  const flat = m.name === 'Skin';
  m.metalness = 0;
  m.userData = { ...m.userData, trim: { value: new THREE.Color('#ffffff') }, beard: { value: new THREE.Vector4(0, 0, 0, 0) } };
  m.onBeforeCompile = s => {
    s.uniforms.trim = m.userData.trim; s.uniforms.beard = m.userData.beard;
    s.fragmentShader = 'uniform vec3 trim; uniform vec4 beard;\n' + s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n{ vec4 mk = texture2D(metalnessMap, vMetalnessMapUv); float k = mk.b;\n' + (flat
      ? 'diffuseColor.rgb = mix(mix(diffuseColor.rgb, trim, smoothstep(.25, .75, k) * .92), beard.rgb, mk.r * beard.a); }'
      : 'diffuseColor.rgb = mix(diffuseColor.rgb, sampledDiffuseColor.rgb * trim, smoothstep(.25, .75, k)); }'));
  };
  m.customProgramCacheKey = () => flat ? 'person-skin' : 'person-cloth';
  m.needsUpdate = true;
}
let SKIN_BASE = null;
export function dressPerson(THREE, st, change) {
  const { root, mats, parts } = st;
  SKIN_BASE ||= new THREE.Color().setRGB(0.8, 0.625, 0.5, THREE.SRGBColorSpace);
  for (const m of mats.values()) if (m.metalnessMap) patch(THREE, m);
  const look = st.look = { ...(st.look || BASE[change.sex || 'man']), ...change };
  const opt = OPTIONS[look.sex], on = new Set(['Shoes']);
  for (const k in opt) for (const p of opt[k][look[k]] || []) on.add(p);
  if (look.head === 'Hijab') for (const p of [...on]) if (/^Hair_|^Scarf_Orna|^Jewellery/.test(p)) on.delete(p);
  if (look.head === 'Tupi' && on.delete('Hair_Swept')) on.add('Hair_Crop');
  if (look.outfit === 'Sari') on.delete('Scarf_Orna');
  for (const p in parts) parts[p].visible = on.has(p);
  const paint = (names, c, trim) => { for (const n of names) { const m = mats.get(n); if (m) { m.color.set(c); if (trim) m.userData.trim?.value.set(trim); } } };
  paint(['Panjabi', 'Tee', 'Kameez', 'Sari', 'Pallu'], look.dress, look.trim);
  paint(['Trousers', 'Salwar', 'Blouse'], look.second, look.trim);
  paint(['Orna'], look.scarf, look.trim);
  paint(['Tupi', 'Hijab'], look.headColor, look.headColor === '#ffffff' ? '#cfc6ae' : look.trim);
  paint(['Shoes'], look.shoes, look.sex === 'man' ? '#efe9da' : look.trim);
  paint(['Hair'], look.hairColor);
  paint(['Beard'], look.beardColor || look.hairColor);
  const sk = mats.get('Skin');
  if (sk?.userData.trim) {
    const c = new THREE.Color(look.skin); sk.color.setRGB(c.r / SKIN_BASE.r, c.g / SKIN_BASE.g, c.b / SKIN_BASE.b); sk.userData.trim.value.set(look.hairColor);
    c.set(look.beardColor || look.hairColor); sk.userData.beard.value.set(c.r, c.g, c.b, { Stubble: 0.6, Short: 0.85, Long: 0.8 }[look.beard] || 0);
    if (look.head === 'Hijab') { c.set(look.headColor).multiplyScalar(0.55); sk.userData.beard.value.set(c.r, c.g, c.b, 1); }
  }
  root.traverse(o => { const d = o.morphTargetDictionary; if (d) for (const k in SHAPES) { const n = SHAPES[k][0]; if (n in d) o.morphTargetInfluences[d[n]] = look[k]; } });
  root.scale.setScalar(look.height || 1);
  return look;
}
export function randomLook(sex, rnd = Math.random) {
  sex = sex || (rnd() < 0.5 ? 'man' : 'woman');
  const pick = a => a[Math.floor(rnd() * a.length)], look = defaultLook(sex), opt = OPTIONS[sex], bell = s => (rnd() + rnd() + rnd() - 1.5) / 1.5 * s;
  for (const k in opt) look[k] = pick(Object.keys(opt[k]));
  for (const k in COLORS) if (k in look) look[k] = pick(COLORS[k]);
  if (look.trim === look.dress) look.trim = '#f3e3bd';
  look.age = rnd() < 0.3 ? 0.5 + rnd() * 0.7 : rnd() * 0.3;
  const old = look.age > 0.7;
  look.hairColor = pick(old ? ['#8d8a86', '#e4e1da', '#8d8a86', '#33211a'] : ['#1d1613', '#1d1613', '#33211a']);
  if (sex === 'man') { look.beardColor = old ? pick(['#e4e1da', '#8d8a86', '#b5501c']) : look.hairColor; if (!old && look.beard === 'Long') look.beard = 'Short'; }
  if (rnd() < 0.65) look.glasses = 'No';
  look.build = +Math.max(-0.5, Math.min(1.2, 0.25 + bell(0.9))).toFixed(2);
  for (const k of ['round', 'nose', 'jaw']) look[k] = +bell(0.8).toFixed(2);
  look.height = +(1 + bell(0.06)).toFixed(3); look.age = +look.age.toFixed(2);
  return look;
}
const hex = (v, d) => typeof v === 'number' ? '#' + v.toString(16).padStart(6, '0') : (v || d);
export function lookFromOld(o) { // o: resolveLook'ed (characters.js)
  let h = 2166136261; const s = JSON.stringify(o); for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) / 4294967296), pick = a => a[Math.floor(rnd() * a.length)];
  const f = !!o.female, L = defaultLook(f ? 'woman' : 'man');
  L.skin = hex(o.skin, L.skin); L.hairColor = hex(o.hair, L.hairColor); L.trim = pick(COLORS.trim); L.shoes = pick(COLORS.shoes);
  L.height = +(1 + (rnd() + rnd() - 1) * 0.04).toFixed(3); L.glasses = rnd() < 0.12 ? 'Yes' : 'No';
  const shirt = hex(o.robe ?? o.shirt, '#e8dcc0'), lower = hex(o.lower, '#3a4a68');
  if (f) {
    const sari = o.lowerType === 'saree';
    L.outfit = sari ? 'Sari' : 'Salwar kameez'; L.dress = sari ? lower : shirt; L.second = sari ? shirt : lower;
    L.head = o.hat === 'hijab' ? 'Hijab' : 'None'; L.headColor = hex(o.cap, sari ? lower : shirt);
    L.orna = o.hat === 'orna' ? 'Yes' : 'No'; L.scarf = lower; L.hair = pick(['Bun', 'Loose']); L.jewellery = rnd() < 0.6 ? 'Yes' : 'No';
  } else {
    L.outfit = o.top === 'jubba' || o.lowerType !== 'pants' ? 'Panjabi' : 'T-shirt'; L.dress = shirt; L.second = o.top === 'jubba' ? '#f4f1ea' : lower;
    L.head = o.hat === 'tupi' ? 'Tupi' : 'None'; L.headColor = hex(o.cap, '#ffffff');
    L.beard = { short: 'Short', long: 'Long' }[o.beard] || pick(['None', 'None', 'Stubble', 'Moustache']); L.beardColor = hex(o.beardColor, L.hairColor);
    L.hair = pick(['Swept', 'Short', 'Short']);
  }
  if (L.trim === L.dress) L.trim = '#f3e3bd';
  return L;
}
