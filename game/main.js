// Dhaka Escape — open-world co-op survival on real Dhaka streets, Old Dhaka to Gulshan.
// Map data (c) OpenStreetMap contributors, ODbL.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { buildSedan, loadSedanGLB, loadVehicleGLB, sedanCabin, loadCabinGLB, buildCNG, buildRickshaw, buildBus, buildPerson, animatePerson, plateTexture, signTexture, drawLabel } from './models.js';
import { loadCharacterAssets, makeCharacter, makeNishi, makeDog, dogReady, MUFTI_LOOK, ELDER_LOOKS } from './characters.js';
import { buildRoadGraph, findRoute as navRoute, routeGuide, createNavHud, makeGpsStrip } from './nav.js';
import { createCinema, dismiss } from './cinema.js';
import { t, pick, lang, setLang, applyStatic, digits, fmtN } from './i18n.js';
import { createCityMap, buildSearchIndex, searchPlaces } from './citymap.js';
import { createGamepad } from './gamepad.js';
import { createTouch } from './touch.js';
import { createVoices } from './voices.js';
import { createSoundscape } from './soundscape.js';
import { buildTeaStall, buildBakery, makeKettle, makeRadio } from './stalls.js';
import { createTraffic } from './traffic.js';
import { createDrivers } from './drivers.js';
import { kerbside } from './parking.js';
import { lighter, createFleet, createBodies } from './fleet.js';
import { NEXT, batInHand, createActs, whole, fidget, pace, once as isOnce, DOWN, SOLO } from './acts.js';
import { createHeadTrack } from './headtrack.js';
import { LINES, VOICES } from './survivor_lines.js';
import { ROAD_BUMP, ROAD_MATS, createRoadsAsync } from './roads.js';
import { createBump } from './normals.js';
import { createPBR } from './pbr.js';
import { createVolumetric } from './volumetric.js';
import { createFinish } from './finish.js';
import { createTrails } from './trails.js';
import { barrelGeo as drumGeo, createFires, shimmerPass, woodGeo } from './fire.js';
import { createScatter } from './scatter.js';
import { createAO, envSH, softShadows, sunSoftness } from './shading.js';
import { bevelBox, lampHead, lampShell, makeBat, transformerGeo, trunkGeo } from './hardsurface.js';
import { createAuditOverlay } from './auditoverlay.js';
import { createRoadBuildingSkip, createSkipList } from './buildingskip.js';
import { createMetroAsync } from './metro.js';
import { windify, windTime, windPower, loadRig, makeRig, rigStatic } from './rigged.js';
import { createRigProps } from './rigprops.js';
import { createRoadsideBuildings } from './roadsidebuildings.js';
import { createStreetProps } from './streetprops.js';
import { createWorldStream } from './engine/worldstream.js';
import { createFuelStations } from './fuelstations.js';
import { createLandmarks, inLalbaghFort } from './landmarks.js';
import { clearAirportBridges, createMonuments } from './monuments.js';
import { applyFootbridges, onFootbridge } from './footbridges.js';
import { randomLook } from './people.js';
import { createSeatIK } from './seatik.js';
import { bikeCockpit } from './bikeview.js';
import { createWater, MIRROR } from './water.js';
import { createTunnel } from './tunnel.js';
import { ROLES, CAST, BACKGROUNDS, BIO, mayDrive, mapBg } from './story.js';
import { createDirector, BEAT, MUFTI_STEPS } from './story_director.js';
const STORY_TEXT = await import('./story_text.js').catch(() => ({})); // the story's words (EN/BN); empty until written
import { createPhysics, loadRapier, VEHICLES } from './physics.js';
import { createAI, loadRecast, insideSafe, NISHI_TYPES } from './ai.js';
import { createNet, createVoice, createInterp, GIVE_ITEMS } from './net.js';
import { createNetUI } from './netui.js';
import { createHudExtras } from './hudextras.js';
import { bgTimer } from './signal.js';
applyStatic();
loadRapier().catch(() => {}); // start the Rapier WASM download now; createPhysics (vehicles section) awaits the same promise
loadRecast().catch(() => {}); // same for recast-navigation (Nishi, survivors, dogs); createAI (physics section) awaits it

const $ = id => document.getElementById(id);
// co-op (net.js, the co-op section near the end): all of it is skipped while no room is joined (coop() false)
const net = createNet(); let netUI = null, vchat = null, coopUsed = false;
const coop = () => net.inRoom;
// View range: the 3D world is drawn only within about VIEW_R m of the player (fog hides the edge); things load a little
// further out so nothing pops in. VR is the range in use: graphics quality scales it (low 0.8x, medium 1x, high 1.3x).
const VIEW_R = 200, VIEW_SCALE = [0.8, 1, 1.3], VIEW_MAX = VIEW_R * VIEW_SCALE[2];
// Starting quality: the player's saved choice, else picked from the graphics chip. Integrated and mobile GPUs start at
// medium (low for software renderers), others at high. The frame loop then adapts the resolution to hold 60 fps.
const GPU = (() => { try { const gl = document.createElement('canvas').getContext('webgl2'); const x = gl?.getExtension('WEBGL_debug_renderer_info'); const s = x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : ''; gl?.getExtension('WEBGL_lose_context')?.loseContext(); return String(s || ''); } catch { return ''; } })();
const START_GFX = (() => {
  try { const q = localStorage.getItem('nishiGfx2'); if (q !== null) return Math.max(0, Math.min(2, +q | 0)); } catch { /* no storage */ }
  if (/SwiftShader|llvmpipe|Software|Basic Render/i.test(GPU)) return 0;
  if (/Intel|UHD|Iris|HD Graphics|Mali|Adreno|PowerVR|Apple GPU|Radeon\(TM\) Graphics|Vega \d+ Graphics/i.test(GPU)) return 1;
  return 2;
})();
let VR = VIEW_R * VIEW_SCALE[START_GFX];
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
let seed = 20140; // seeded world generation so saved games find the same vehicles
const wr = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const wrr = (a, b) => a + wr() * (b - a);
const tick = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const T0 = performance.now(); let TL = T0;
async function stage(txt, pct) { const now = performance.now(); console.log('[load]', Math.round(now - TL), 'ms before:', txt); TL = now; $('progt').textContent = t(txt); $('prog').firstChild.style.width = pct + '%'; await tick(); }
const fmtD = m => m >= 1000 ? digits((m / 1000).toFixed(1)) + ' ' + t('km') : digits(Math.round(m)) + ' ' + t('m');

// ================================================================ load
// The city comes in two parts (docs/ENGINE.md): world/base.json (roads, water, parks, rail, metro, labels, shops, story
// spots) loads once, and the buildings stream in as 500 m tiles around the player (engine/worldstream.js, set up in the
// buildings section). world/manifest.json lists the building tiles.
const WORLD = 'world/';
async function loadMap(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('map file missing (' + res.status + ')');
  const total = +res.headers.get('Content-Length') || 0, reader = res.body.getReader(), chunks = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    chunks.push(value); got += value.length;
    $('prog').firstChild.style.width = (total ? got / total * 35 : Math.min(35, got / 350000)) + '%';
    $('progt').textContent = t('Downloading the city… {n} MB', { n: digits((got / 1048576).toFixed(1) + (total ? ' / ' + (total / 1048576).toFixed(1) : '')) });
  }
  const buf = new Uint8Array(got); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
  return JSON.parse(new TextDecoder().decode(buf));
}
let M, MAN, SKIPLIST = null, FOOTB = null;
// Buildings (the owner's choice, 2026-12-26): rows of the owner's building models along the main and residential roads
// (world/rb, tools/roadside_buildings.mjs; drawn by roadsidebuildings.js). ?buildings=osm brings back the old OSM
// footprints (world/b), ?buildings=none leaves the map without buildings.
const BMODE = (q => q === 'osm' || q === '1' ? 'osm' : q === 'none' || q === '0' ? 'none' : 'roadside')(new URLSearchParams(location.search).get('buildings'));
let MANB = null; // the manifest of the streamed building tiles (world/b or world/rb)
try {
  // ?v: world/ is cached for an hour; a new build of the world (half-size city, then tools/trim_buildings.mjs) must not mix with an old cached one
  const WV = 'v=trim1', r = await fetch(WORLD + 'manifest.json?' + WV); if (!r.ok) throw new Error('world/manifest.json missing (' + r.status + ')');
  MAN = await r.json(); if (MAN.buildings && !MAN.buildings.includes('?')) MAN.buildings += '?' + WV;
  M = await loadMap(WORLD + (MAN.base || 'base.json') + '?' + WV);
  // the foot overbridges, rebuilt so that decks and stairs keep clear of the traffic (tools/foot_overbridges.mjs)
  try { const r4 = await fetch(WORLD + 'footbridges.json?v=2'); if (r4.ok) FOOTB = await r4.json(); } catch { /* the bridges as mapped */ }
  // the reviewed list of buildings left out (kiosks and sheds standing in a road: tools/make_skip_list.mjs); optional
  try { const r2 = await fetch(WORLD + 'skip_buildings.json?' + WV); if (r2.ok) SKIPLIST = await r2.json(); } catch { /* none */ }
  MANB = MAN;
  if (BMODE === 'roadside') {
    const r3 = await fetch(WORLD + 'rb/manifest.json?' + WV + '&t=' + Date.now()); if (!r3.ok) throw new Error('world/rb/manifest.json missing (' + r3.status + ')');
    MANB = await r3.json(); MANB.buildings += '?g=' + encodeURIComponent(MANB.generated || WV); // a new placement must not mix with cached tiles
  }
} catch (e) { $('progt').textContent = t('Could not load the map: {e}', { e: e.message }); throw e; }
const [HX, HZ] = M.half;
clearAirportBridges(M); // Terminal 3's boarding bridges come with its model (monuments.js)
applyFootbridges(M, FOOTB);
// Lalbagh Fort's garden paths are mapped as service roads: inside its walls (landmarks.js) they are footpaths, not asphalt
for (let i = 0; i < M.roads.length; i++) { const r = M.roads[i], info = M.roadInfo[i]; if (info[0] < 5 || info[0] > 6 || M.roadH[i]) continue; let all = true; for (let k = 1; k < r.length; k += 2) if (!inLalbaghFort(r[k], r[k + 1], 2)) { all = false; break; } if (all) { info[0] = 7; r[0] = 2.4; } }
// Dhanmondi Lake's bridges are raised decks: the map has them at water level (two-vertex ways, so the build gave them
// no deck). Each bridge over the lake (and the island paths between them, which lie in the water) gets a deck with
// stairs (footbridges: 2 m up, steep enough to be drawn as steps) or ramps (road bridges: 2.5 m, 11%) at each free
// end; where two raised ways meet the deck runs level. roads.js, physics, GPS and the walk/drive heights all follow.
(function raiseLakeBridges() {
  const LX0 = -1380, LX1 = -890, LZ0 = -260, LZ1 = 660, inLakeBox = (x, z) => x > LX0 && x < LX1 && z > LZ0 && z < LZ1;
  const lakes = M.water.filter(f => { for (let i = 0; i < f.length; i += 2) if (inLakeBox(f[i], f[i + 1])) return f.length > 40; return false; });
  const wet = (x, z) => lakes.some(f => inPoly(x, z, f));
  const R = M.roads, INFO = M.roadInfo || [], RH = M.roadH || (M.roadH = new Array(R.length).fill(0));
  const samples = r => { const out = []; for (let k = 1; k + 3 < r.length; k += 2) { const L = Math.hypot(r[k + 2] - r[k], r[k + 3] - r[k + 1]), n = Math.max(1, Math.ceil(L / 2)); for (let j = 0; j <= n; j++) out.push([r[k] + (r[k + 2] - r[k]) * j / n, r[k + 1] + (r[k + 3] - r[k + 1]) * j / n]); } return out; };
  const pick = [];
  for (let i = 0; i < R.length; i++) {
    const r = R[i], inf = INFO[i] || [5, 0]; if (RH[i] || !inLakeBox(r[1], r[2])) continue;
    const S = samples(r), nWet = S.filter(p => wet(p[0], p[1])).length;
    if ((inf[1] & 2) && nWet > 0) pick.push(i);                       // a bridge over the water
    else if (inf[0] === 7 && nWet === S.length && S.length > 1) pick.push(i); // an island path, all in the water
  }
  const key = (x, z) => Math.round(x * 10) + ',' + Math.round(z * 10), ends = new Map();
  for (const i of pick) { const r = R[i]; for (const k of [key(r[1], r[2]), key(r[r.length - 2], r[r.length - 1])]) ends.set(k, (ends.get(k) || 0) + 1); }
  let n = 0;
  for (const i of pick) {
    const r = R[i], foot = (INFO[i] || [5])[0] === 7, grade = foot ? 0.5 : 0.11;
    const P = []; for (let k = 1; k < r.length; k += 2) P.push([r[k], r[k + 1]]);
    const cum = [0]; for (let k = 1; k < P.length; k++) cum.push(cum[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]));
    const L = cum[cum.length - 1]; if (L < 4) continue;
    const freeA = ends.get(key(P[0][0], P[0][1])) < 2, freeB = ends.get(key(P[P.length - 1][0], P[P.length - 1][1])) < 2;
    let H = foot ? 2 : 2.5; const nr = (freeA ? 1 : 0) + (freeB ? 1 : 0);
    if (nr && H / grade * nr > L * 0.8) H = L * 0.8 / nr * grade; // a short span: a lower deck
    const d = H / grade, h = s => Math.min(H, freeA ? s / d * H : H, freeB ? (L - s) / d * H : H);
    const knees = [freeA ? d : null, freeB ? L - d : null].filter(v => v !== null && v > 0.05 && v < L - 0.05);
    const pts = []; // the vertices plus the knees where the ramps meet the deck
    for (let k = 0; k < P.length; k++) {
      pts.push([P[k][0], P[k][1], cum[k]]);
      if (k + 1 < P.length) for (const sk of knees) if (sk > cum[k] && sk < cum[k + 1]) { const t = (sk - cum[k]) / (cum[k + 1] - cum[k]); pts.push([P[k][0] + (P[k + 1][0] - P[k][0]) * t, P[k][1] + (P[k + 1][1] - P[k][1]) * t, sk]); }
    }
    pts.sort((u, v) => u[2] - v[2]);
    R[i] = [r[0], ...pts.flatMap(q => [+q[0].toFixed(2), +q[1].toFixed(2)])];
    RH[i] = pts.map(q => +h(q[2]).toFixed(2));
    if (INFO[i]) INFO[i][1] |= 2; // (an island path is now a bridge too)
    n++;
  }
  console.log('[load] Dhanmondi Lake: raised', n, 'bridges and island paths');
})();
const BUILDING_COUNT = BMODE === 'none' ? 0 : MANB.tiles.reduce((s, tl) => s + tl[2], 0); // for the ready text
// roads at ground level (no flyover decks, ramps or tunnels): where cars park, lamps stand and people spawn
const GROUND_ROADS = M.roads.filter((r, i) => !(M.roadH && M.roadH[i]) && !((M.roadInfo && M.roadInfo[i] ? M.roadInfo[i][1] : 0) & 10));
try { await Promise.all([document.fonts.load('700 30px "Hind Siliguri"'), document.fonts.load('800 30px "Baloo Da 2"')]); await document.fonts.ready; } catch { /* fonts optional */ }

// ================================================================ renderer, sky, lights
// (no antialias here: the city is drawn into the composer's pictures, which have their own on High)
softShadows(THREE); // before any material compiles
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0; // (with the stronger sun: pale pavements and dust no longer burn out)
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xb8c4c4, 60, 650);
const auditOv = createAuditOverlay({ THREE, scene });
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.25, VR + 250);
camera.rotation.order = 'YXZ'; scene.add(camera);

const skyU = { top: { value: new THREE.Color() }, bot: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color(0, 0, 0) },
  dayT: { value: null }, duskT: { value: null }, nightT: { value: null }, // the HDRI skies (tools/sky_hdri.mjs), once loaded
  mixW: { value: new THREE.Vector4(0, 0, 0, 0) }, // how much of the day, the sunset and the stars shows; w: all of it (rain clouds hide it)
  yaw: { value: new THREE.Vector2(0, 0) } }; // turns the day and the sunset sky so their sun stands where the game's sun is
// the sky's colour in direction d, for the dome and for the water that mirrors it (water.js; mirror: without the sun's disc)
const SKY_GLSL = `uniform vec3 top, bot, sunDir, sunCol; uniform sampler2D dayT, duskT, nightT; uniform vec4 mixW; uniform vec2 yaw;
    vec3 hdri(sampler2D t, vec3 d, float turn) { // stored as v / (1 + v), from the zenith down to 4.22 degrees under the horizon
      vec3 e = texture2D(t, vec2(atan(d.z, d.x) * 0.15915494 + 0.5 - turn, 1.0 - (90.0 - degrees(asin(clamp(d.y, -1.0, 1.0)))) / 94.22)).rgb;
      return e / (1.0 - min(e, vec3(0.9)));
    }
    vec3 skyColor(vec3 d, bool mirror) {
      float h = clamp(d.y * 2.4, 0.0, 1.0); vec3 c = mix(bot, top, pow(h, 0.8));
      float s = max(dot(d, sunDir), 0.0), pic = min(1.0, mixW.x + mixW.y) * mixW.w;
      vec3 p = c * (1.0 - min(1.0, mixW.x + mixW.y));
      if (mixW.x > 0.001) p += hdri(dayT, d, yaw.x) * mixW.x;
      if (mixW.y > 0.001) { vec3 k = hdri(duskT, d, yaw.y) * 0.5; p += k / (1.0 + k) * vec3(0.88, 0.7, 0.68) * mixW.y; } // (its bright end rolled off: bloom would burn it white)
      if (mixW.z > 0.001) p += hdri(nightT, d, 0.0) * vec3(0.10, 0.12, 0.17) * mixW.z;
      c = mix(c, p, smoothstep(0.0, 0.2 - 0.09 * mixW.y, d.y) * mixW.w); // the horizon stays the fog's colour, so the city still fades into it
      if (!mirror) c += sunCol * (pow(s, 1200.0) * 14.0 + pow(s, 40.0) * 0.5 + pow(s, 6.0) * 0.18) * (1.0 - pic); // the pictures have their own sun
      return c + vec3(1.0, 0.3, 0.06) * (pow(s, 5.0) * 0.22 + pow(s, 60.0) * 0.25) * mixW.y * mixW.w * step(0.0, sunDir.y); // a low sun reddens the sky around it
    }`;
const bump = createBump({ THREE, renderer }); bump.on = START_GFX > 0; // (not on Low) normal maps for the buildings, monuments and roads, from their own textures
const fires = createFires({ THREE, scene, time: windTime, wind: windPower }); fires.mesh.layers.enable(MIRROR); // fire.js: every flame, ember and wisp of smoke, one draw; mirrored in the water
const water = createWater({ THREE, skyU, skyGLSL: SKY_GLSL, time: windTime, wind: windPower });
const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), new THREE.ShaderMaterial({ // unit sphere scaled to VR + 200 (inside camera.far)
  uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `varying vec3 vP;
    ${SKY_GLSL}
    void main() {
      gl_FragColor = vec4(skyColor(normalize(vP), false), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}));
sky.frustumCulled = false; sky.renderOrder = 1000; /* last of the solid things: only where nothing covers it (it was 12 ms on an Intel card, drawn first) */ sky.scale.setScalar(VR + 200); scene.add(sky);

const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x6b5a45, 1.2); scene.add(hemi);
// bloom makes lit windows, fires, headlights and Nishi eyes glow at night
// (its targets keep the scene's depth for the ambient occlusion; samples: MSAA on High, set in setQuality)
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(4, 4), samples: START_GFX === 2 ? 4 : 0 }));
composer.renderTarget2.depthTexture = new THREE.DepthTexture(4, 4); // (its own: a cloned one shares the picture, and a pass may not read what it draws into)
composer.addPass(new RenderPass(scene, camera));
const aoPass = createAO({ THREE, camera }); composer.addPass(aoPass); // shading.js
const finish = createFinish({ THREE }), bloom = finish.bloom; composer.addPass(finish); finish.ao = aoPass; finish.camera = camera; // bloom, tone mapping and the colour grade (finish.js)
const trails = createTrails({ THREE, scene }); // streaks behind moving lights, the bat's arc (trails.js)
// smooth edges on Low and Medium, which have no MSAA (in finish.js's step to the screen)
const fxaa = finish.fxaa;
// a soft hazy sky as the reflection environment for glass and car paint
const envTex = (() => {
  const pm = new THREE.PMREMGenerator(renderer), es = new THREE.Scene();
  es.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 c = h > 0.0 ? mix(vec3(.86,.83,.74), vec3(.42,.58,.75), pow(h, .55)) : mix(vec3(.55,.5,.44), vec3(.22,.2,.18), -h); gl_FragColor = vec4(c, 1.0); }' })));
  const t = pm.fromScene(es, 0.03).texture; pm.dispose(); return t;
})();
scene.environment = envTex;
// the soft part of the same light, as nine numbers (shading.js)
const skyProbe = new THREE.LightProbe(); skyProbe.layers.enable(MIRROR); scene.add(skyProbe); const skySH = new Map();
{ const lp = (a, b, k, o) => o.setRGB(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k); skySH.set(envTex, envSH(THREE, (u, v, o) => { const h = Math.sin((v - 0.5) * Math.PI); if (h > 0) lp([0.86, 0.83, 0.74], [0.42, 0.58, 0.75], h ** 0.55, o); else lp([0.55, 0.5, 0.44], [0.22, 0.2, 0.18], -h, o); })); }
// the visible sky: three HDRIs (CC0 Poly Haven) made into pictures; each shows once it has loaded, the plain colours until then
for (const [key, f] of [['dayT', 'sky_day'], ['duskT', 'sky_dusk'], ['nightT', 'sky_night']]) new THREE.TextureLoader().loadAsync(`assets/sky/${f}.webp`).then(t => {
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
  renderer.initTexture(t); skyU[key].value = t;
}).catch(e => console.warn(f + '.webp unavailable, keeping the plain sky', e));
const SKY_SUN = [0.5951, 0.6046]; // where the sun is in the day and the sunset picture (0..1 across)
// reflections: a misty-morning sky by day, a city rooftop at night (both CC0 Poly Haven); swapped in the lighting update
const envSky = { day: envTex, night: null };
const loadEnv = (file, key) => new RGBELoader().loadAsync(`assets/sky/${file}`).then(hdr => {
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pm = new THREE.PMREMGenerator(renderer); envSky[key] = pm.fromEquirectangular(hdr).texture; const { data, width: w, height: h } = hdr.image, F = data instanceof Uint16Array ? THREE.DataUtils.fromHalfFloat : x => x, N = data.length / (w * h), cw = Math.floor(w / 128);
  skySH.set(envSky[key], envSH(THREE, (u, v, o) => { let r = 0, g = 0, b = 0, n = 0; const x = Math.floor(u * 128) * cw, y = Math.floor((1 - v) * 64) * cw; for (let j = 0; j < cw && y + j < h; j += 2) for (let i = 0; i < cw; i += 2) { const k = ((y + j) * w + x + i) * N; r += F(data[k]); g += F(data[k + 1]); b += F(data[k + 2]); n++; } o.setRGB(r / n, g / n, b / n); /* (all of it, lamps too: they are most of a night's light) */ }));
  hdr.dispose(); pm.dispose();
}).catch(e => console.warn(`HDRI ${file} unavailable, keeping the procedural sky reflections`, e));
const envReady = Promise.all([loadEnv('kloofendal_misty_morning_puresky_2k.hdr', 'day'), loadEnv('rooftop_night_2k.hdr', 'night')]);
// CC0 PBR texture sets (Poly Haven), tiling in world metres
const texLoader = new THREE.TextureLoader(), pbr = createPBR({ THREE, renderer, loader: texLoader }); // pbr.js: the sets as detail on roads, buildings and monuments
ROAD_BUMP.sky = { glsl: SKY_GLSL, uniforms: { ...skyU, ...water.mirrorUniforms } };
ROAD_BUMP.tar = pbr.pack('asphalt_worn'); ROAD_BUMP.stone = pbr.pack('concrete');
function pbrSet(name, repeat) {
  const load = (f, srgb) => { const t = texLoader.load(`assets/textures/${name}/${f}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (repeat) t.repeat.set(repeat, repeat); return t; };
  return { map: load('color', true), normalMap: load('normal'), roughnessMap: load('rough') };
}
const pbrMetal = (name, repeat) => ({ ...pbrSet(name, repeat), metalnessMap: (() => { const t = texLoader.load(`assets/textures/${name}/metal.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; })(), metalness: 1 });
const sunDir = new THREE.Vector3(), sunR = new THREE.Vector3(), sunU = new THREE.Vector3(), UPV = new THREE.Vector3(0, 1, 0);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 1, far: 500 });
sun.shadow.bias = -0.00012; sunSoftness(sun); scene.add(sun, sun.target);
const volPass = createVolumetric({ THREE, camera, sun }); composer.insertPass(volPass, 1); finish.air = volPass; // light in the air (volumetric.js): right after the scene
const shimmer = shimmerPass({ THREE, ShaderPass, camera, fires, time: windTime, blocked: f => { for (let k = 1; k < 6; k++) if (insideBuilding(lerp(camera.position.x, f.x, k / 6), lerp(camera.position.z, f.z, k / 6))) return true; return false; } }); composer.insertPass(shimmer, 3); // hot air over the fires (High)
const torch = new THREE.SpotLight(0xfff2d0, 0, 45, 0.45, 0.5, 1);
torch.target.position.set(0, -0.3, -5); camera.add(torch, torch.target); torch.position.set(0.3, -0.2, 0);
// One spotlight does for the torch and for the headlamps: in the hand on foot, on the front of the vehicle while its lamps are
// on, and off inside a vehicle otherwise (it lit the cabin from within). A lamp of its own for every vehicle changed the number of lights in
// the scene, and then three rebuilds every material's shader: getting in or out froze the game for up to 8 seconds.
let torchOn = false; const lampAt = { g: null };
function setLamp() {
  const D = drive || (ride && remotes.get(ride.id)?.veh?.m) || null, lit = drive ? drive.lightsOn : !!(D && remotes.get(ride.id).s.veh?.lights), g = D && lit && D.heads.length && lightsNight ? (D.dash ? D.dash.group : D.g) : null;
  if (g !== lampAt.g) {
    lampAt.g = g; (g || camera).add(torch, torch.target);
    if (g) { let x = 0, y = 0; for (const h of D.heads) { x += h.position.x / D.heads.length; y += h.position.y / D.heads.length; } torch.position.set(x, y, 0); torch.target.position.set(x + 16, 0, 0); torch.angle = 0.5; torch.distance = 90; torch.decay = 1.1; torch.color.setHex(0xfff1d6); }
    else { torch.position.set(0.3, -0.2, 0); torch.target.position.set(0, -0.3, -5); torch.angle = 0.45; torch.distance = 45; torch.decay = 1; torch.color.setHex(0xfff2d0); }
  }
  const t = drive ? drive.v.t : ride ? ride.t : seatIn ? seatIn.v.t : null;
  torch.intensity = g ? 55 * D.heads.length : torchOn && (!t || PEDAL.has(t) || (t === 'moto' && !drive)) ? 3.2 : 0;
}
function dropLamp() { if (lampAt.g) { lampAt.g = null; camera.add(torch, torch.target); torch.position.set(0.3, -0.2, 0); torch.target.position.set(0, -0.3, -5); torch.angle = 0.45; torch.distance = 45; torch.decay = 1; torch.color.setHex(0xfff2d0); torch.intensity = 0; } } // before its vehicle leaves the scene
const FIRE_LIGHT = 7, campLight = new THREE.PointLight(0xffa050, 0, 20, 1.7); scene.add(campLight);

// ================================================================ helpers
const col = new THREE.Color();
const rgbOf = hex => { col.setHex(hex); return [col.r, col.g, col.b]; };
const ringOf = f => { const r = []; for (let i = 0; i < f.length; i += 2) r.push([f[i], f[i + 1]]); return r; };
function pushTriUp(P, C, a, b, c, y, rgb) {
  if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) { const t = b; b = c; c = t; }
  P.push(a[0], y, a[1], b[0], y, b[1], c[0], y, c[1]);
  for (let i = 0; i < 3; i++) C.push(rgb[0], rgb[1], rgb[2]);
}
function flatMesh(P, C, mat, uvS = 0) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  if (uvS) { const uv = new Float32Array(P.length / 3 * 2); for (let i = 0, j = 0; i < P.length; i += 3, j += 2) { uv[j] = P[i] / uvS; uv[j + 1] = P[i + 2] / uvS; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; return m;
}
// procedural surface textures
function canvasTex(size, draw, rep = true) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
const speckle = (g, S, n, a, b, alpha) => { for (let i = 0; i < n; i++) { const v = a + Math.random() * (b - a) | 0; g.fillStyle = `rgba(${v},${v},${v},${alpha})`; g.fillRect(Math.random() * S, Math.random() * S, 1 + Math.random() * 2, 1 + Math.random() * 2); } };
const asphaltTex = canvasTex(256, (g, S) => {
  g.fillStyle = '#e4e4e4'; g.fillRect(0, 0, S, S); speckle(g, S, 9000, 150, 255, 0.55);
  g.strokeStyle = 'rgba(70,70,70,.35)'; g.lineWidth = 1;
  for (let k = 0; k < 4; k++) { g.beginPath(); let x = Math.random() * S, y = Math.random() * S; g.moveTo(x, y); for (let j = 0; j < 7; j++) { x += (Math.random() - .5) * 40; y += (Math.random() - .5) * 40; g.lineTo(x, y); } g.stroke(); }
  for (let k = 0; k < 5; k++) { g.fillStyle = 'rgba(90,90,90,.18)'; g.beginPath(); g.ellipse(Math.random() * S, Math.random() * S, 10 + Math.random() * 30, 6 + Math.random() * 18, Math.random() * 3, 0, 7); g.fill(); } // patches
});
const pavingTex = canvasTex(256, (g, S) => {
  const c = S / 4;
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const v = 218 + Math.random() * 30 | 0; g.fillStyle = `rgb(${v},${v - 4},${v - 10})`; g.fillRect(x * c, y * c, c, c); }
  speckle(g, S, 3000, 150, 240, 0.35);
  g.strokeStyle = '#8f8a80'; g.lineWidth = 3; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * c, 0); g.lineTo(i * c, S); g.moveTo(0, i * c); g.lineTo(S, i * c); g.stroke(); }
});
const groundTex = canvasTex(512, (g, S) => {
  g.fillStyle = '#b8a98a'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 160; i++) { const r = 6 + Math.random() * 40; g.fillStyle = Math.random() < 0.5 ? 'rgba(120,104,78,.18)' : 'rgba(214,202,176,.22)'; g.beginPath(); g.ellipse(Math.random() * S, Math.random() * S, r, r * (0.4 + Math.random() * 0.6), Math.random() * 3, 0, 7); g.fill(); }
  for (let i = 0; i < 90; i++) { const r = 4 + Math.random() * 16; g.fillStyle = 'rgba(104,126,62,.22)'; g.beginPath(); g.arc(Math.random() * S, Math.random() * S, r, 0, 7); g.fill(); } // weeds
  speckle(g, S, 14000, 90, 230, 0.35);
});
const layerMat = n => new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n });
function inPoly(x, z, pts) {
  let ins = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i], zi = pts[i + 1], xj = pts[j], zj = pts[j + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}
const k2 = (ix, iz) => (ix + 3000) * 8000 + (iz + 3000);
function makeGrid(cell) { return { cell, m: new Map() }; }
function gAdd(G, i, x, z) { const k = k2(Math.floor(x / G.cell), Math.floor(z / G.cell)); let a = G.m.get(k); if (!a) G.m.set(k, a = []); a.push(i); }
function gDel(G, i, x, z) { const a = G.m.get(k2(Math.floor(x / G.cell), Math.floor(z / G.cell))); if (a) { const j = a.indexOf(i); if (j >= 0) a.splice(j, 1); } }
function gQuery(G, x, z, R, cb) {
  const c = G.cell, r = Math.ceil(R / c), cx = Math.floor(x / c), cz = Math.floor(z / c);
  for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { const l = G.m.get(k2(cx + a, cz + b)); if (l) for (const i of l) cb(i); }
}
// Buildings live in the streaming engine, created in the buildings section. These wrappers keep today's names for
// freeSpot, collideAll, nearestRoadPoint, metro, streetprops and the rest. They only know about LOADED tiles (within
// about 900 m of the player): anywhere else insideBuilding is false and collide does nothing, so load-time placement
// that must avoid buildings goes through afterBuildings() (buildings section).
let world = null;
const insideBuilding = (x, z) => world !== null && world.insideBuilding(x, z);
const collide = (p, r) => { if (world) world.collide(p, r); };

// ---- large-scale colour variation for ground materials (no extra textures): two octaves of value noise over world
// x/z blend three tints (A, B, C) into the texture's colour, so a repeated tile no longer reads as one carpet; `s`
// metres is the size of the big patches. Works on Lambert and Standard materials.
function macroTint(mat, A, B, C, s, key) {
  const a = new THREE.Color(A), b = new THREE.Color(B), c = new THREE.Color(C);
  mat.onBeforeCompile = sh => {
    sh.uniforms.mtA = { value: a }; sh.uniforms.mtB = { value: b }; sh.uniforms.mtC = { value: c }; sh.uniforms.mtS = { value: 1 / s };
    sh.vertexShader = 'varying vec3 vMtW;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvMtW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec3 vMtW;\nuniform vec3 mtA; uniform vec3 mtB; uniform vec3 mtC; uniform float mtS;\n' +
      'float mtH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n' +
      'float mtN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mtH(i), mtH(i + vec2(1, 0)), f.x), mix(mtH(i + vec2(0, 1)), mtH(i + vec2(1, 1)), f.x), f.y); }\n' +
      sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n\t{ vec2 q = vMtW.xz * mtS; float n1 = mtN(q), n2 = mtN(q * 4.3 + 17.0), n = n1 * 0.7 + n2 * 0.3;\n\t  vec3 t = mix(mtA, mtB, smoothstep(0.25, 0.75, n)); t = mix(t, mtC, smoothstep(0.62, 0.9, mtN(q * 1.7 + 41.0)) * 0.85);\n\t  diffuseColor.rgb *= t; }');
  };
  mat.customProgramCacheKey = () => 'macroTint:' + key;
  return mat;
}

// ================================================================ ground and flat layers (tiled)
await stage('Laying roads and lakes…', 38);
{
  const W = HX * 2 + 1600, H = HZ * 2 + 1600, g = new THREE.PlaneGeometry(W, H); g.rotateX(-Math.PI / 2);
  groundTex.repeat.set(W / 30, H / 30);
  const dirt = pbrSet('dirt', W / 12); // bare packed earth between buildings and roads
  for (const t of [dirt.map, dirt.normalMap, dirt.roughnessMap]) t.repeat.set(W / 12, H / 12);
  const ground = new THREE.Mesh(g, macroTint(new THREE.MeshStandardMaterial({ color: 0xb4a991, ...dirt, roughness: 1, metalness: 0 }), 0xe2d8c6, 0x9a938a, 0x8e9466, 34, 'ground')); ground.receiveShadow = true; ground.userData.noMirror = true; ground.renderOrder = 4; /* after everything that stands on it: no pixel shaded twice */ scene.add(ground); // dusty earth, grey packed patches, olive weedy ones
}
const FT = 600, flatTiles = new Map();
function layerAt(x, z, name) {
  const ix = Math.floor(x / FT), iz = Math.floor(z / FT), k = k2(ix, iz);
  let t = flatTiles.get(k); if (!t) flatTiles.set(k, t = { cx: (ix + .5) * FT, cz: (iz + .5) * FT, L: {}, meshes: [] });
  return t.L[name] || (t.L[name] = { P: [], C: [] });
}
const texMat = (map, n) => new THREE.MeshLambertMaterial({ vertexColors: true, map, polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n });
const LMAT = {
  green: macroTint(new THREE.MeshStandardMaterial({ vertexColors: true, ...pbrSet('grass'), roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 0x9fc26a, 0x5f8a3a, 0xc9b878, 18, 'grass'), /* lush, darker, and dry yellowed patches */ side: texMat(pavingTex, 2), road: texMat(asphaltTex, 3), foot: texMat(pavingTex, 4), paint: layerMat(5), rail: layerMat(3),
  water: water.material('lake'),
};
const LUV = { green: 5, side: 2.4, road: 9, foot: 2.4 }; // metres per texture repeat
const LY = { green: 0.008, water: 0.012, side: 0.1, road: 0.12, rail: 0.14, foot: 0.16, paint: 0.18 }; // green and water under the roads (roads.js Y: 0.02 and up)
function fillPoly(f, name, hex) {
  const ring = ringOf(f), rgb = rgbOf(hex), L = layerAt(ring[0][0], ring[0][1], name);
  const tris = THREE.ShapeUtils.triangulateShape(ring.map(p => new THREE.Vector2(p[0], p[1])), []);
  for (const t of tris) pushTriUp(L.P, L.C, ring[t[0]], ring[t[1]], ring[t[2]], LY[name], rgb);
}
M.green.forEach(f => fillPoly(f, 'green', 0xd8e6c8));
M.water.forEach(f => fillPoly(f, 'water', 0x3d6f86));
for (const t of flatTiles.values()) for (const [name, L] of Object.entries(t.L)) if (L.P.length) { const m = flatMesh(L.P, L.C, LMAT[name], LUV[name] || 0); m.renderOrder = name === 'water' ? 5 : 3; t.meshes.push(m); scene.add(m); delete t.L[name]; }
for (const m of water.shores(M.water)) { const c = m.geometry.boundingSphere.center; m.userData.noMirror = true; layerAt(c.x, c.z, 'water').P; flatTiles.get(k2(Math.floor(c.x / FT), Math.floor(c.z / FT))).meshes.push(m); scene.add(m); } // the muddy edge and foam along the banks
// roads, pavements, medians, flyovers, the elevated expressway, footbridges and rail (roads.js)
const roads = await createRoadsAsync({ THREE, scene, M, lazy: true }); // tile meshes are built on demand: setVisibleAround() every frame
ROAD_BUMP.map.value = bump.from(ROAD_MATS[0].map, { strength: 1.1, size: 1536 }); ROAD_BUMP.k.value = 2.8;
// Dhaka Metro Rail MRT Line 6: viaduct, stations with walkable stairs, running trains you can ride (metro.js)
const metro = await createMetroAsync({ THREE, scene, M, roads, insideBuilding });
const groundAt = (x, z, y = 0) => Math.max(roads.heightAt (x, z, y), metro.heightAt(x, z, y));

// ================================================================ buildings: streamed tiles (engine/worldstream.js)
// Building geometry is built off the main thread from world/b/{ix}_{iz}.bin tiles (WASM kernel in Web Workers), uploaded a
// couple of meshes per frame, and dropped beyond ~1150 m together with its collision data. Look and colours match the
// old buildTile(); about 6% of 3+ storey buildings are unfinished concrete skeletons and 2.5% are collapsed ruins
// (b.variant 1 / 2 on the records). The materials below stay here because the day/night loop drives their glow.
await stage(pick('Raising the city around you…', 'আপনার চারপাশের শহর গড়ে উঠছে…'), 45);
const CELL = 25; // loot lookup grid cell (m)
function windowTextures(style) {
  // the wall atlas: 4 x 4 bays of weathered plaster; windows are glass that reflects the sky (a gradient with a sheen,
  // not a black hole), in frames, some with curtains; r is the roughness map drawn alongside (glass glossy, plaster matte)
  const S = 256, a = document.createElement('canvas'), e = document.createElement('canvas'), r = document.createElement('canvas');
  a.width = e.width = r.width = a.height = e.height = r.height = S;
  const g = a.getContext('2d'), h = e.getContext('2d'), rg = r.getContext('2d'), c = S / 4;
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, S); h.fillStyle = '#000'; h.fillRect(0, 0, S, S); rg.fillStyle = '#f0f0f0'; rg.fillRect(0, 0, S, S);
  speckle(g, S, 2500, 200, 255, 0.3); // weathered plaster
  for (let i = 0; i < 18; i++) { const x = Math.random() * S, y = Math.random() * S; const gr = g.createLinearGradient(x, y, x, y + 40 + Math.random() * 50); gr.addColorStop(0, 'rgba(110,100,85,.16)'); gr.addColorStop(1, 'rgba(110,100,85,0)'); g.fillStyle = gr; g.fillRect(x - 2, y, 4 + Math.random() * 6, 90); } // rain streaks
  const glass = (X, Y, w, hh) => {
    const gr = g.createLinearGradient(X, Y, X + w * 0.3, Y + hh); const top = Math.random() < 0.5;
    gr.addColorStop(0, top ? '#b9cfdc' : '#a7bfcf'); gr.addColorStop(0.45, '#7b97ab'); gr.addColorStop(1, '#4a6273');
    g.fillStyle = gr; g.fillRect(X, Y, w, hh);
    g.fillStyle = 'rgba(255,255,255,.28)'; g.beginPath(); g.moveTo(X + w * 0.15, Y); g.lineTo(X + w * 0.45, Y); g.lineTo(X + w * 0.05, Y + hh); g.lineTo(X - w * 0.25, Y + hh); g.closePath(); g.save(); g.beginPath(); g.rect(X, Y, w, hh); g.clip(); g.fill(); g.restore(); // a sheen
    if (Math.random() < 0.45) { g.fillStyle = ['#c9a27a', '#e3d6c0', '#9b4d4d', '#5e7f9c', '#d8c06a'][Math.random() * 5 | 0]; g.globalAlpha = 0.85; g.fillRect(X, Y, w * (0.25 + Math.random() * 0.2), hh); g.fillRect(X + w * (0.7 + Math.random() * 0.1), Y, w * 0.3, hh); g.globalAlpha = 1; } // curtains
    rg.fillStyle = '#262626'; rg.fillRect(X, Y, w, hh);
    g.strokeStyle = '#e7e2d8'; g.lineWidth = 2.5; g.strokeRect(X, Y, w, hh); g.fillStyle = '#e7e2d8'; g.fillRect(X + w / 2 - 1, Y, 2, hh); // the frame and mullion
  };
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const X = x * c, Y = y * c;
    g.fillStyle = '#d4cec4'; g.fillRect(X, Y + c - 6, c, 6); g.fillStyle = 'rgba(0,0,0,.08)'; g.fillRect(X, Y + c - 7, c, 1.5); // floor slab line
    if (style === 0) { // a grilled window with a sunshade over it
      glass(X + 14, Y + 15, c - 28, c - 31);
      for (let k = 0; k < 4; k++) { g.fillStyle = 'rgba(60,66,72,.85)'; g.fillRect(X + 16 + k * 9, Y + 15, 2, c - 31); }
      g.fillStyle = 'rgba(60,66,72,.85)'; g.fillRect(X + 14, Y + 15 + (c - 31) / 2, c - 28, 2);
      g.fillStyle = '#c8c1b5'; g.fillRect(X + 10, Y + 10, c - 20, 5); g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(X + 12, Y + 15, c - 24, 3); // sunshade and its shadow
      g.fillStyle = '#b9b2a6'; g.fillRect(X + 12, Y + c - 18, c - 24, 4);
      if (Math.random() < 0.38) { h.fillStyle = Math.random() < 0.7 ? '#ffcc77' : '#bfe0ff'; h.fillRect(X + 14, Y + 15, c - 28, c - 31); }
    } else { // a balcony with a railing and a sliding door
      glass(X + 8, Y + 10, c - 16, c - 22);
      g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(X + 8, Y + 10, c - 16, 5); // the balcony slab's shadow on the glass
      g.fillStyle = '#c9c3b8'; g.fillRect(X + 4, Y + c - 24, c - 8, 4);
      for (let k = 0; k < 7; k++) { g.fillStyle = '#5b6168'; g.fillRect(X + 6 + k * 8.5, Y + c - 22, 2, 14); }
      g.fillStyle = '#c9c3b8'; g.fillRect(X + 4, Y + c - 10, c - 8, 4);
      if (Math.random() < 0.3) { g.fillStyle = ['#e8317a', '#19a7a0', '#f6b93b', '#3b6ea5'][Math.random() * 4 | 0]; g.fillRect(X + 10, Y + c - 30, c - 24, 6); } // washing on the line
      if (Math.random() < 0.25) { g.fillStyle = '#3f7a2a'; g.beginPath(); g.ellipse(X + 14, Y + c - 26, 6, 5, 0, 0, 7); g.fill(); } // a potted plant
      if (Math.random() < 0.38) { h.fillStyle = Math.random() < 0.7 ? '#ffcc77' : '#bfe0ff'; h.fillRect(X + 8, Y + 10, c - 16, c - 34); }
    }
  }
  const t1 = new THREE.CanvasTexture(a), t2 = new THREE.CanvasTexture(e), t3 = new THREE.CanvasTexture(r);
  for (const t of [t1, t2, t3]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  t1.colorSpace = t2.colorSpace = THREE.SRGBColorSpace;
  return [t1, t2, t3];
}
const WTEX = [0, 1].map(st => windowTextures(st));
const wallStd = WTEX.map(([m, em, ro]) => new THREE.MeshStandardMaterial({ vertexColors: true, map: m, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: 0, roughnessMap: ro, roughness: 1, metalness: 0.05, envMapIntensity: 0.7 }));
const wallLam = WTEX.map(([m, em]) => new THREE.MeshLambertMaterial({ vertexColors: true, map: m, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: 0 }));
let wallMats = wallStd;
const wallMat = wallMats[0];
// ground-floor shopfronts: Bangla signboards over rolling shutters
const SHOPS = ['মায়ের দোয়া স্টোর', 'বিসমিল্লাহ হোটেল', 'ভাই ভাই টেলিকম', 'নিউ ঢাকা ফার্মেসি', 'আল্লাহর দান ভ্যারাইটিজ', 'ঢাকা টেইলার্স', 'সততা ইলেকট্রনিক্স', 'জননী মেডিসিন কর্নার'];
const shopTex = (() => {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 256; const g = c.getContext('2d');
  const boards = ['#1e7d3a', '#c0392b', '#f6b93b', '#2a5aa8', '#e8317a', '#19a7a0', '#6c3483', '#d35400'];
  SHOPS.forEach((name, i) => {
    const X = i * 256;
    g.fillStyle = '#e9e4da'; g.fillRect(X, 0, 256, 256);
    g.fillStyle = boards[i]; g.fillRect(X + 4, 6, 248, 66);
    g.fillStyle = i === 2 ? '#141634' : '#ffffff'; g.font = '700 30px "Hind Siliguri", sans-serif'; g.textAlign = 'center'; g.fillText(name, X + 128, 50, 236);
    if (i % 3 === 1) { // open shop: dark interior with shelves of goods
      g.fillStyle = '#2a2420'; g.fillRect(X + 10, 80, 236, 170);
      for (let r = 0; r < 4; r++) for (let k = 0; k < 9; k++) { g.fillStyle = ['#c0392b', '#f6b93b', '#2e7d32', '#3b6ea5', '#e9e4d8'][(r * 9 + k + i) % 5]; g.fillRect(X + 18 + k * 25, 92 + r * 40, 18, 26); }
    } else { // rolling shutter
      g.fillStyle = '#8f969c'; g.fillRect(X + 10, 80, 236, 170);
      for (let y = 84; y < 250; y += 7) { g.fillStyle = '#6f767c'; g.fillRect(X + 10, y, 236, 2); }
      g.fillStyle = '#4b5156'; g.fillRect(X + 118, 236, 20, 8);
    }
    g.fillStyle = '#7d766b'; g.fillRect(X, 248, 256, 8);
  });
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
})();
const shopMat = new THREE.MeshLambertMaterial({ map: shopTex, vertexColors: true });
// rooftop billboards (fictional brands) and mosque parts
const adTex = (() => {
  const c = document.createElement('canvas'); c.width = 512; c.height = 896; const g = c.getContext('2d');
  [['#c0392b', 'সোনালী সিমেন্ট', 'মজবুত বাড়ির ভরসা', '#fff', '#f6d365'], ['#19a7a0', 'রূপসী শাড়ি ঘর', 'নতুন ঈদ কালেকশন', '#fff', '#fff3c4'],
   ['#1d4f9c', 'নিউ ঢাকা হাউজিং', 'রেডি ফ্ল্যাট বিক্রি চলছে', '#fff', '#9fd3ff'], ['#f6b93b', 'মিষ্টিমুখ দই-মিষ্টি', 'বগুড়ার আসল স্বাদ', '#141634', '#7a1f2b']]
    .forEach(([bgc, a, b, c1, c2], k) => {
      const Y = k * 224; g.fillStyle = '#f4f1ea'; g.fillRect(0, Y, 512, 224); g.fillStyle = bgc; g.fillRect(8, Y + 8, 496, 208);
      g.textAlign = 'center'; g.fillStyle = c1; g.font = '800 62px "Baloo Da 2", "Hind Siliguri", sans-serif'; g.fillText(a, 256, Y + 112, 470);
      g.fillStyle = c2; g.font = '600 34px "Hind Siliguri", sans-serif'; g.fillText(b, 256, Y + 172, 470);
    });
  speckle(g, 512, 6000, 120, 255, 0.12);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
})();
const adMat = new THREE.MeshLambertMaterial({ map: adTex, vertexColors: true });
const roofMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const waterPolys = M.water.map(f => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < f.length; i += 2) { a = Math.min(a, f[i]); b = Math.max(b, f[i]); c = Math.min(c, f[i + 1]); d = Math.max(d, f[i + 1]); } return { pts: f, minx: a, maxx: b, minz: c, maxz: d }; });
const inWater = (x, z) => waterPolys.some(w => x > w.minx && x < w.maxx && z > w.minz && z < w.maxz && inPoly(x, z, w.pts));
// in the water here, unless standing on a deck above it (the raised lake bridges' low ramp ends)
const lakeAt = (x, z, y = 0) => inWater(x, z) && !(roads.heightAt(x, z, y) > 0.3);
// buildings in the way of a road: OSM outlines that sit in the middle of a main road, or rise through a flyover or the
// expressway (a deck passing a tall block), are left out (not drawn, no collision), like the metro's. Cells of 3 m along
// the core of each carriageway (ground roads up to cls 4, every deck) hold the lowest deck height there (0 = ground).
// Residential lanes (cls 5) are checked per building from a bucket index of their segments (a grid for all of them
// would cost ~100 MB): in the half-size city a lane with a building across it is a dead end.
const { roadInBuilding } = createRoadBuildingSkip(roads.debug.roads); // (buildingskip.js)
const skipListed = createSkipList(SKIPLIST); // (world/skip_buildings.json)
// fuel stations (fuelstations.js): canopy, pumps, shop and price board on a lot beside the road at each mapped station
const fuel = createFuelStations({ THREE, scene, M, roads, inWater });
const fuelSite = new Map(fuel.sites.map(st => [st.i, st])); // M.pois index -> site
// on foot, a pump fills a fuel can (the launch needs three; cars fill their tank at the pump with E): three cans per
// station, back a day later
const PUMP_CANS = 3, pumpLeft = new Map();
function nearestPump(r) { let best = null, bd = r; for (const st of fuel.sites) { const d = Math.hypot(st.pump.x - player.x, st.pump.z - player.z); if (d < bd) { bd = d; best = st; } } return best; }
const pumpStock = st => { const p = pumpLeft.get(st.i); if (p && p.back <= game.t + game.day * 24) pumpLeft.delete(st.i); return pumpLeft.get(st.i)?.left ?? PUMP_CANS; };
function fillCan(st) {
  const left = pumpStock(st); if (left <= 0) return say(pick('This pump is dry. Try another station, or come back tomorrow.', 'এই পাম্প শুকনো। অন্য পাম্পে চেষ্টা করুন, বা কাল আসুন।'));
  inv.fuel++; pumpLeft.set(st.i, { left: left - 1, back: game.t + game.day * 24 + 24 }); renderInv(); sfx('pick');
  say(tpl(pick('Filled a fuel can at the pump ({n} left here).', 'পাম্প থেকে এক ক্যান তেল ভরলেন (এখানে আর {n}টি)।'), { n: digits(left - 1) }));
}
// landmarks (landmarks.js): Baitul Mukarram (walk in; the Nishi keep out) and the dawn launch moored at Sadarghat. The
// launch lies along the Buriganga bank nearest the ghat (base.json water): heading = the bank's direction, +v = the river
// the tunnel under Lalbagh Fort (tunnel.js, WP7): a closed interior on empty land south of the river, reached by a fade
const tunnel = createTunnel({ THREE, scene, createCanvas: () => document.createElement('canvas') });
const marks = createLandmarks({ THREE, scene, inWater, water: water.material('pool'), launchAt: { x: 560.8, z: 2445.85, a: Math.atan2(-0.5121, 0.8589) } });
// monuments.js: Dhaka's monuments and roundabouts (the owner's GLB models, assets/monuments/; docs/integration/monuments.md)
const monuments = await createMonuments({ THREE, scene, loader: new GLTFLoader(), water: water.material('pool'), bump, pbr });
// a building on a monument's ground is left out: the OSM outline it replaces (by its middle), or a roadside building
// touching it (any corner, with a metre to spare)
const onMonument = ring => { if (monuments.skipRing(ring)) return true; for (let k = 0; k < ring.length; k += 2) if (monuments.blocks(ring[k], ring[k + 1], 1)) return true; return false; };
world = createWorldStream({
  THREE, scene, baseUrl: WORLD, manifest: MANB, meshes: BMODE === 'osm', variants: BMODE === 'osm', // roadside: roadsidebuildings.js draws them
  materials: { wall: wallMats, shop: shopMat, roof: roofMat, ad: adMat },
  skipBuilding: (ring, h, id) => BMODE === 'none' || (BMODE === 'osm' && skipListed.has(ring, id)) || metro.skipRing(ring, h) || roadInBuilding(ring, h) || fuel.skipRing(ring) || marks.skipRing(ring) || onMonument(ring), // metro stations, buildings the viaduct cuts through, buildings on a road: not drawn, no collision
  radius: VIEW_MAX + 60, dropRadius: VIEW_MAX + 180, readyRadius: VIEW_MAX + 40, // the radius is fixed here, so it covers the largest view (high quality)
});
const roadside = BMODE === 'roadside' ? await createRoadsideBuildings({ THREE, scene, world, bump, pbr }) : null; // the owner's building models along the roads
let streamBusy = true; // tiles still loading near the player (keeps the frame-rate auto-tuner from judging a loading spike)

// Lazy placement. Crates, trees, lamps, poles and parked vehicles are generated for the whole city at load, but buildings
// exist only near the player. afterBuildings(x, z, fn) runs fn once every building tile within ~150 m of (x, z) is
// loaded (buildings overhang their tile), right away if they already are. Pending items wait in per-tile buckets that
// onTileLoaded re-checks. Results are kept: buildings never move, so a crate placed or a tree hidden stays that way
// when the tiles unload again.
const BT = world.tileSize, lazyBuckets = new Map(); // tile key -> [{ x, z, fn }] still waiting
const tileDone = (ix, iz) => world.covered((ix + 0.5) * BT, (iz + 0.5) * BT, BT / 2); // 3x3 tiles around (ix, iz) built
function afterBuildings(x, z, fn) {
  if (world.covered(x, z)) { fn(); return; } // every tile within ~150 m of (x, z) is built (or has no buildings)
  const k = k2(Math.floor(x / BT), Math.floor(z / BT)); let list = lazyBuckets.get(k); if (!list) lazyBuckets.set(k, list = []); list.push({ x, z, fn });
}
world.onTileLoaded(tile => {
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const k = k2(tile.ix + a, tile.iz + b), list = lazyBuckets.get(k);
    if (!list) continue;
    if (tileDone(tile.ix + a, tile.iz + b)) { lazyBuckets.delete(k); for (const it of list) it.fn(); continue; } // whole 3x3: all at once
    let n = 0; for (const it of list) { if (world.covered(it.x, it.z)) it.fn(); else list[n++] = it; } // near the load edge: one by one
    list.length = n; if (!n) lazyBuckets.delete(k);
  }
});
/** Buildings and roads around (x, z) before the player appears there (new game, continue, respawn). */
async function prepareArea(x, z) {
  const t0 = performance.now();
  world.update(x, z);
  await world.ready(x, z);
  while (roads.setVisibleAround(x, z, VR + 100, 50) > 0) await tick();
  refreshVehicles(x, z); refreshFurniture(x, z); refreshTrees(x, z); refreshCrates(x, z);
  // physics: static colliders around (x, z) now (the first call also builds the road index), parked bodies, one step
  phys.setRoadArea(x, z); phys.flush(); syncParked(x, z); phys.step(1 / 60);
  if (!player.veh && !metro.riding()) pc.teleport(player.x, player.y, player.z);
  syncAiVehicles(x, z);
  const navMs = ai.prebuild(x, z, 150); // navmesh within 150 m now; the rest of the 300 m window streams in during play
  console.log('[load] navmesh around the player in', Math.round(navMs), 'ms,', ai.stats().tilesBuilt, 'tiles');
  console.log('[load] area ready in', Math.round(performance.now() - t0), 'ms', world.stats());
}

// ================================================================ collision helpers: water, free spots, road points
function freeSpot(x, z, r) { const p = { x, z }; for (let i = 0; i < 4; i++) collide(p, r); return insideBuilding(p.x, p.z) || monuments.solid(p.x, p.z, r) ? null : p; }
function nearestRoadPoint(x, z, minW = 4, maxD = 400) {
  let best = null, bd = maxD * maxD;
  for (const r of GROUND_ROADS) if (r[0] >= minW) for (let i = 1; i < r.length; i += 2) {
    const d = (r[i] - x) ** 2 + (r[i + 1] - z) ** 2;
    if (d < bd && !insideBuilding(r[i], r[i + 1]) && !inWater(r[i], r[i + 1])) { bd = d; best = { x: r[i], z: r[i + 1] }; }
  }
  return best || { x, z };
}

// ================================================================ trees
await stage('Planting trees…', 55);
const scatterTrees = []; // [x, z, size, seed]: also where leaves fall (scatter.js)
let refreshTrees = () => {}, cullTrees = null;
{
  const trees = scatterTrees;
  for (const f of M.green) {
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
    for (let i = 0; i < f.length; i += 2) { a = Math.min(a, f[i]); b = Math.max(b, f[i]); c = Math.min(c, f[i + 1]); d = Math.max(d, f[i + 1]); }
    const n = Math.min(300, Math.floor((b - a) * (d - c) / 230));
    for (let k = 0; k < n && trees.length < 22000; k++) {
      const x = wrr(a, b), z = wrr(c, d);
      if (inPoly(x, z, f) && !inWater(x, z)) trees.push([x, z, wrr(0.8, 1.4), wr()]); // buildings: checked lazily below
    }
  }
  // Trees are drawn from a pool: only trees within VR + 60 m of the player, refreshed every 0.3 s.
  // (Drawing every tree in the city each frame cost about 4 million triangles.)
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  // [model, share (the shares add up to 1), scale lo, hi]; the rigged-models set (docs/integration/rigged_models.md)
  const SPECIES = [['tree_rain', 0.22, 0.75, 1.05], ['tree_mango', 0.2, 0.8, 1.1], ['palm', 0.16, 0.85, 1.15], ['tree_banyan', 0.08, 0.7, 1.0],
    ['tree_neem', 0.12, 0.8, 1.1], ['tree_krishnachura', 0.08, 0.8, 1.1], ['palm_royal', 0.06, 0.8, 1.05], ['bush', 0.08, 0.8, 1.4]];
  let models = null;
  try {
    const gl = new GLTFLoader();
    models = await Promise.all(SPECIES.map(([n]) => gl.loadAsync(`assets/nature/${n}.glb`).then(g => { // merge trunk and leaves into one geometry with a material per group
      g.scene.updateMatrixWorld(true); const geos = [], mats = [];
      g.scene.traverse(o => { if (!o.isMesh) return; const list = Array.isArray(o.material) ? o.material : [o.material];
        const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
        if (list.length === 1) { geo.clearGroups(); geo.addGroup(0, geo.index ? geo.index.count : geo.attributes.position.count, mats.length); mats.push(list[0]); }
        else { for (const gr of geo.groups) gr.materialIndex += mats.length; mats.push(...list); }
        geos.push(geo); });
      const flat = geos.map(x => x.index ? x.toNonIndexed() : x), keep = ['position', 'normal', 'uv'];
      if (flat.every(x => x.attributes.color)) keep.push('color'); // flat-coloured models keep their vertex colours
      for (const x of flat) { for (const k of Object.keys(x.attributes)) if (!keep.includes(k)) x.deleteAttribute(k); if (!x.attributes.uv) x.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(x.attributes.position.count * 2), 2)); }
      const merged = mergeGeometries(flat, true);
      return merged ? { geometry: merged, material: mats } : null; })));
  } catch (e) { console.warn('tree models unavailable, using simple trees', e); }
  const useModels = !!(models && models.every(Boolean)), TREE_CAP = 900;
  if (useModels) for (const m of models) for (const mat of m.material) windify(mat); // crowns sway in the vertex shader (rigged.js)
  // per species: the instanced meshes that share one matrix per tree (a model, or trunk + crown for the fallback)
  const kinds = useModels ? models.map(m => [new THREE.InstancedMesh(m.geometry, m.material, TREE_CAP)]) : [[
    new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.28, 3, 6).translate(0, 1.5, 0), new THREE.MeshLambertMaterial({ color: 0x5b4030 }), TREE_CAP),
    new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.4, 0).translate(0, 4.4, 0), new THREE.MeshLambertMaterial({ color: 0x5f8a3c, flatShading: true }), TREE_CAP)]];
  for (const ims of kinds) for (const im of ims) { im.count = 0; im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true; scene.add(im); }
  // each tree: x, z, species, scale x/z, scale y, rotation, hidden
  const tY = new Float32Array(trees.length).fill(-1); // ground height under each tree, found when first drawn
  const tk = new Uint8Array(trees.length), ts = new Float32Array(trees.length), th = new Float32Array(trees.length), tr = new Float32Array(trees.length), tHidden = new Uint8Array(trees.length);
  const treeGrid = makeGrid(100);
  trees.forEach(([x, z, k0, r], i) => {
    if (useModels) { let rr = r, k = 0; while (k < SPECIES.length - 1 && rr > SPECIES[k][1]) { rr -= SPECIES[k][1]; k++; } const [, , lo, hi] = SPECIES[k]; tk[i] = k; ts[i] = lo + (hi - lo) * ((r * 7919) % 1); th[i] = ts[i] * (0.9 + ((r * 104729) % 1) * 0.2); tr[i] = r * 40; }
    else { tk[i] = 0; ts[i] = th[i] = k0; tr[i] = r * 6; }
    gAdd(treeGrid, i, x, z);
    afterBuildings(x, z, () => { if (insideBuilding(x, z) || monuments.blocks(x, z, 1.5) || onFootbridge(x, z, 1.2)) tHidden[i] = 1; }); // a tree standing inside a building is dropped once its tile loads
  });
  // Each frame the trees in view come first in each pool, then those that only throw a shadow into view, then the rest:
  // the main picture draws the first group, the sun's shadow map the first two, the water's mirror all of them.
  const near = [], Fr = new THREE.Frustum(), Pm = new THREE.Matrix4(), Sp = new THREE.Sphere(new THREE.Vector3(), 7), nV = new Int32Array(kinds.length), nS = new Int32Array(kinds.length), nA = new Int32Array(kinds.length), last = new THREE.Matrix4(); let stale = true, wait = 0;
  kinds.forEach((ims, k) => { for (const im of ims) { im.onBeforeRender = (r, sc, cam) => { im.count = cam === camera ? nV[k] : nA[k]; }; im.onBeforeShadow = () => { im.count = nS[k]; }; im.onAfterRender = im.onAfterShadow = () => { im.count = nA[k]; }; } });
  cullTrees = (cam, again) => {
    if (again) stale = true;
    cam.updateMatrixWorld(); Pm.multiplyMatrices(cam.projectionMatrix, Mi.copy(cam.matrixWorld).invert()); if (!Pm.equals(last)) wait = 3; else if (!stale && wait <= 0) return; wait--; last.copy(Pm); stale = false; Fr.setFromProjectionMatrix(Pm);
    const ex = cam.matrixWorld.elements[12], ez = cam.matrixWorld.elements[14], S2 = (sun.shadow.camera.right * 1.5 + 12) ** 2;
    for (const L of near) {
      const vis = [], sh = [], rest = []; for (const t of L.t) { Sp.center.set(t.x, t.y + t.h * 0.5, t.z); Sp.radius = t.h * 0.75; (Fr.intersectsSphere(Sp) && !roadside?.hidden(t.x, t.z, Sp.radius * 0.9, t.y + t.h) ? vis : (t.x - ex) ** 2 + (t.z - ez) ** 2 < S2 ? sh : rest).push(t); }
      nV[L.k] = vis.length; nS[L.k] = vis.length + sh.length; let i = 0; for (const g of [vis, sh, rest]) for (const t of g) { for (const im of kinds[L.k]) im.instanceMatrix.array.set(t.m, i * 16); i++; }
      for (const im of kinds[L.k]) { im.instanceMatrix.clearUpdateRanges(); if (i) { im.instanceMatrix.addUpdateRange(0, i * 16); im.instanceMatrix.needsUpdate = true; } }
    }
  };
  const Mi = new THREE.Matrix4(), tall = kinds.map(ims => Math.max(...ims.map(im => { im.geometry.computeBoundingBox(); return im.geometry.boundingBox.max.y; }))), cnt = new Int32Array(kinds.length);
  refreshTrees = (px, pz) => {
    cnt.fill(0); near.length = 0; for (let k = 0; k < kinds.length; k++) near.push({ k, t: [] }); const TREE_R = VR + 60;
    gQuery(treeGrid, px, pz, TREE_R, i => {
      const k = tk[i]; if (tHidden[i] || cnt[k] >= TREE_CAP) return;
      const x = trees[i][0], z = trees[i][1]; if ((x - px) ** 2 + (z - pz) ** 2 > TREE_R * TREE_R) return;
      if (tY[i] < 0) tY[i] = groundAt(x, z); // a street tree on a pavement stands on it
      q.setFromAxisAngle(up, tr[i]); mtx.compose(v.set(x, tY[i], z), q, s.set(ts[i], th[i], ts[i]));
      near[k].t.push({ x, y: tY[i], z, h: tall[k] * Math.max(ts[i], th[i]), m: mtx.toArray() }); cnt[k]++;
    });
    kinds.forEach((ims, k) => { nV[k] = nS[k] = nA[k] = cnt[k]; for (const im of ims) { im.count = cnt[k]; im.visible = cnt[k] > 0; } }); stale = true;
  };
}
// ================================================================ street furniture: lamps, power poles, tangled wires
const lamps = [], poles = [];
for (const r of GROUND_ROADS) {
  const w = r[0]; if (w < 4) continue;
  const pts = ringOf(r.slice(1)), main = w >= 8, step = main ? 42 : 32; let acc = wrr(0, step), side = 1, last = -1;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.1) continue;
    const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
    for (; acc < l; acc += step) {
      if (main) side = -side;
      const o = w / 2 + 0.6, x = a[0] + ux * acc + uz * o * side, z = a[1] + uz * acc - ux * o * side;
      if (Math.abs(x) > HX || Math.abs(z) > HZ || inWater(x, z)) { last = -1; continue; }
      const ang = Math.atan2(-uz, ux);
      // ok: undefined until the buildings around are loaded, then false if it stands inside one (not drawn, no wire to it)
      if (main) { const l = { x, z, a: ang + (side > 0 ? -Math.PI / 2 : Math.PI / 2), ok: undefined }; lamps.push(l); afterBuildings(x, z, () => { l.ok = !insideBuilding(x, z) && !monuments.blocks(x, z) && !onFootbridge(x, z, 0.4); }); }
      else { const o = { x, z, a: ang, prev: last, tr: wr() < 0.15, sag: wrr(0.6, 1.6), ok: undefined }; poles.push(o); last = poles.length - 1; afterBuildings(x, z, () => { o.ok = !insideBuilding(x, z) && !monuments.blocks(x, z) && !onFootbridge(x, z, 0.4); }); }
    }
    acc -= l;
  }
}
const lampGrid = makeGrid(60), poleGrid = makeGrid(60);
lamps.forEach((l, i) => gAdd(lampGrid, i, l.x, l.z)); poles.forEach((p, i) => gAdd(poleGrid, i, p.x, p.z));
const lampBodyGeo = (() => { const a = new THREE.CylinderGeometry(0.07, 0.1, 7, 6).translate(0, 3.5, 0), b = new THREE.BoxGeometry(0.08, 0.08, 1.6).translate(0, 6.9, 0.75); return mergeG([a, b, ...lampShell(THREE)]); })();
function mergeG(list) { // tiny merge for plain geometries (position+normal only)
  const P = [], N = [];
  for (let g of list) { g = g.index ? g.toNonIndexed() : g; P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); return out;
}
const lampHeadGeo = lampHead(THREE);
const glowTex = canvasTex(128, (g, S) => { const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); gr.addColorStop(0, 'rgba(255,214,150,1)'); gr.addColorStop(0.45, 'rgba(255,190,110,.45)'); gr.addColorStop(1, 'rgba(255,170,90,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); }, false);
const glowMat = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -9 });
const lampGlowIM = new THREE.InstancedMesh(new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2).translate(0, 0.27, 1.6), glowMat, 260);
const posterTex = (() => {
  const c = document.createElement('canvas'); c.width = 512; c.height = 192; const g = c.getContext('2d');
  [['#fff', '#c0392b', 'টু-লেট', 'বাসা ভাড়া দেওয়া হবে'], ['#f4f1ea', '#141414', 'নিখোঁজ', 'সন্ধান চাই'], ['#fff8e0', '#1d4f9c', 'টিউশনি', 'বাসায় গিয়ে পড়ানো হয়'], ['#e9f6ee', '#1e7d3a', 'জরুরি', 'রক্ত চাই: ও+']].forEach(([bgc, fg, a, b], k) => {
    const X = k * 128; g.fillStyle = bgc; g.fillRect(X + 2, 2, 124, 188); g.textAlign = 'center';
    if (k === 1) { g.fillStyle = '#9a9a9a'; g.beginPath(); g.arc(X + 64, 92, 26, 0, 7); g.fill(); g.fillRect(X + 34, 116, 60, 30); }
    g.fillStyle = fg; g.font = '800 34px "Baloo Da 2", "Hind Siliguri", sans-serif'; g.fillText(a, X + 64, 48, 118);
    g.font = '600 15px "Hind Siliguri", sans-serif'; g.fillText(b, X + 64, k === 1 ? 172 : 110, 118);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const posterMat = new THREE.MeshLambertMaterial({ map: posterTex, side: THREE.DoubleSide });
const posterIMs = [0, 1, 2, 3].map(k => { const g = new THREE.PlaneGeometry(0.5, 0.75); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, (k + uv.getX(i)) / 4); g.translate(0, 2.6, 0.13); return new THREE.InstancedMesh(g, posterMat, 120); });
const poleGeo = mergeG([new THREE.CylinderGeometry(0.1, 0.16, 9, 6).translate(0, 4.5, 0), new THREE.BoxGeometry(0.1, 0.1, 1.8).translate(0, 8.4, 0), new THREE.BoxGeometry(0.1, 0.1, 1.2).translate(0, 7.6, 0)]);
const trGeo = transformerGeo(THREE);
const headMat = new THREE.MeshLambertMaterial({ color: 0xfff3d0, emissive: 0xffd9a0, emissiveIntensity: 0 });
const LAMP_CAP = 260, POLE_CAP = 420;
const lampIM = new THREE.InstancedMesh(lampBodyGeo, new THREE.MeshLambertMaterial({ color: 0x8a8f94 }), LAMP_CAP);
const headIM = new THREE.InstancedMesh(lampHeadGeo, headMat, LAMP_CAP);
const poleIM = new THREE.InstancedMesh(poleGeo, new THREE.MeshLambertMaterial({ color: 0xa8a49a }), POLE_CAP);
const trIM = new THREE.InstancedMesh(trGeo, new THREE.MeshLambertMaterial({ color: 0x5d6166 }), POLE_CAP);
for (const im of [lampIM, headIM, poleIM, trIM, lampGlowIM, ...posterIMs]) { im.count = 0; im.frustumCulled = false; im.castShadow = im !== lampGlowIM; scene.add(im); }
const WIRE_SEG = 6, wireCap = POLE_CAP * 5 * WIRE_SEG * 2;
const wireGeo = new THREE.BufferGeometry(); wireGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(wireCap * 3), 3));
const wires = new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x151515 })); wires.frustumCulled = false; scene.add(wires);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
const props = createStreetProps({ THREE, scene, M, insideBuilding: (x, z) => insideBuilding(x, z) || monuments.blocks(x, z) || onFootbridge(x, z, 0.3, 5.5), heightAt: (x, z, y) => roads.heightAt(x, z, y) }), PS = { x: 0, z: 0, y: 0, day: 1, time: 8 };

// ================================================================ physics (physics.js: Rapier WASM)
// Static colliders (building walls, road decks, parapets, pillars, medians, pavements, speed breakers, metro columns,
// street furniture) stream in 125 m cells within 300 m of the player; building tiles join as the world stream loads
// them. The driven vehicle is a ray-cast vehicle, the player on foot a kinematic character controller, and parked
// vehicles near the player are fixed bodies that turn dynamic when hit hard. Cones and water barriers stay in
// streetprops.js (pushed via props.pushFrom from the vehicle pose; props.collide blocks the walker).
await stage(pick('Loading physics…', 'ফিজিক্স লোড হচ্ছে…'), 60);
const phys = await createPhysics({ THREE, roads, metro, streetProps: props, M, gravity: -14, buildBudgetMs: 1.5 })
  .catch(e => { $('progt').textContent = t('Could not load the map: {e}', { e: 'physics (Rapier WASM from jsDelivr): ' + e.message }); throw e; });
const physKey = tl => tl.ix + '_' + tl.iz;
world.onTileLoaded(tl => phys.addBuildingTile(physKey(tl), tl.buildings));
world.onTileUnloaded(tl => phys.removeBuildingTile(physKey(tl)));
for (const tl of world.loadedTiles()) phys.addBuildingTile(physKey(tl), tl.buildings); // tiles built before physics existed

// ================================================================ AI navigation (ai.js: recast-navigation WASM)
// A tiled navmesh (ground level, buildings, medians and pillars carved out) kept within 300 m of the player and rebuilt
// in small slices (buildBudgetMs per frame, nearest tiles first); a Detour crowd moves the Nishi, the survivors and the
// stray dogs. Fires and camps (safeList, Nishi section) are no-go circles for the Nishi.
await stage(pick('Teaching the Nishi the streets…', 'নিশিরা রাস্তা চিনে নিচ্ছে…'), 66);
const aiT0 = performance.now();
const ai = await createAI({ THREE, roads, metro, attackDy: 2.5, ground: (x, z) => monuments.heightAt(x, z, 99), talkRange: 7, buildBudgetMs: 2, isWater: (x, z) => inWater(x, z) })
  .catch(e => { $('progt').textContent = t('Could not load the map: {e}', { e: 'navigation (recast-navigation WASM from jsDelivr): ' + e.message }); throw e; });
world.onTileLoaded(tl => ai.addBuildingTile(physKey(tl), tl.buildings)); // the stream has already dropped metro.skipRing buildings
world.onTileUnloaded(tl => ai.removeBuildingTile(physKey(tl)));
for (const tl of world.loadedTiles()) ai.addBuildingTile(physKey(tl), tl.buildings);
fuel.addColliders(phys, ai); // station shops, pump islands, pillars and price boards
tunnel.addColliders(phys, ai); // the tunnel's vault walls, stairs, landings and grille
monuments.addColliders(phys, ai); // the monuments' boxes, and their walls and basins for the Nishi
marks.addColliders(phys, ai); // the mosque's walls, floors, galleries and stairs; the launch's decks, rails and stairs
console.log('[load] ai (recast-navigation', ai.stats().recast + ') ready in', Math.round(performance.now() - aiT0), 'ms,', ai.stats().statics);
function refreshFurniture(x, z) {
  let n = 0;
  const LR = VR + 40; // lamps, poles and their wires
  gQuery(lampGrid, x, z, LR, i => { if (n >= LAMP_CAP) return; const l = lamps[i]; if (!l.ok || (l.x - x) ** 2 + (l.z - z) ** 2 > LR * LR) return; _q.setFromAxisAngle(UP, l.a); _m.compose(_v.set(l.x, l.y ??= groundAt(l.x, l.z), l.z), _q, _s); lampIM.setMatrixAt(n, _m); headIM.setMatrixAt(n, _m); lampGlowIM.setMatrixAt(n, _m); n++; });
  lampIM.count = headIM.count = lampGlowIM.count = n; lampIM.instanceMatrix.needsUpdate = headIM.instanceMatrix.needsUpdate = lampGlowIM.instanceMatrix.needsUpdate = true;
  const pc = [0, 0, 0, 0];
  let p = 0, t = 0, wv = 0; const wa = wireGeo.attributes.position.array;
  gQuery(poleGrid, x, z, LR, i => {
    if (p >= POLE_CAP) return; const o = poles[i]; if (!o.ok || (o.x - x) ** 2 + (o.z - z) ** 2 > LR * LR) return;
    _q.setFromAxisAngle(UP, o.a); _m.compose(_v.set(o.x, o.y ??= groundAt(o.x, o.z), o.z), _q, _s); poleIM.setMatrixAt(p++, _m); // (y: on the pavement where there is one)
    if (i % 2 === 0) { const k = (i >> 1) % 4; if (pc[k] < 120) posterIMs[k].setMatrixAt(pc[k]++, _m); }
    if (o.tr) trIM.setMatrixAt(t++, _m);
    if (o.prev >= 0 && poles[o.prev].ok) {
      const q = poles[o.prev], sx = Math.sin(o.a), cz = Math.cos(o.a);
      for (let k = 0; k < 5; k++) {
        const off = [-0.8, -0.3, 0.3, 0.8, 0][k], hgt = k < 4 ? 8.45 : 7.6, sag = o.sag * (k === 4 ? 1.8 : 1 + k * 0.12);
        for (let s = 0; s < WIRE_SEG; s++) for (const ss of [s, s + 1]) {
          const f = ss / WIRE_SEG, px = lerp(o.x, q.x, f) + sx * off, pz = lerp(o.z, q.z, f) + cz * off, py = lerp(o.y, q.y ??= groundAt(q.x, q.z), f) + hgt - sag * 4 * f * (1 - f);
          wa[wv++] = px; wa[wv++] = py; wa[wv++] = pz;
        }
      }
    }
  });
  posterIMs.forEach((im, k) => { im.count = pc[k]; im.instanceMatrix.needsUpdate = true; });
  poleIM.count = p; trIM.count = t; poleIM.instanceMatrix.needsUpdate = trIM.instanceMatrix.needsUpdate = true;
  wireGeo.setDrawRange(0, wv / 3); wireGeo.attributes.position.needsUpdate = true;
}

// ================================================================ vehicles
await stage('Parking cars, CNGs and rickshaws…', 64);
const VT = {
  sedan: { hl: 2.2, hw: 0.86, max: 55.6, acc: 6, brake: 12, wb: 2.6, steer: 0.55, fuelUse: 0.22, flood: 0.42, protect: 0.3, cam: [7, 2.6], R: 320, cap: 260, name: 'Sedan', r: 0.31 },
  cng: { hl: 1.32, hw: 0.66, max: 27.8, acc: 4.5, brake: 9, wb: 1.9, steer: 0.6, fuelUse: 0.15, flood: 0.58, protect: 0.6, cam: [5.5, 2.4], R: 280, cap: 140, name: 'CNG auto-rickshaw', r: 0.25 },
  rick: { hl: 1.22, hw: 0.62, max: 13.9, acc: 2.2, brake: 6, wb: 1.6, steer: 0.6, fuelUse: 0, flood: 0.95, protect: 1, cam: [4.8, 2.2], R: 260, cap: 240, name: 'Rickshaw', r: 0.36 },
  bus: { hl: 5.3, hw: 1.27, max: 50, acc: 2.4, brake: 7, wb: 6.6, steer: 0.5, fuelUse: 0.3, flood: 0.85, protect: 0.15, cam: [14, 4.8], R: 360, cap: 50, name: 'Bus', r: 0.5 },
  // the owner's rigged vehicles (assets/rigged/vehicles): only when their model loads (dropped below otherwise)
  leguna: { hl: 2.05, hw: 0.8, max: 22, acc: 3.5, brake: 8, wb: 2.6, steer: 0.55, fuelUse: 0.18, flood: 0.5, protect: 0.4, cam: [7, 2.8], R: 320, cap: 60, name: 'Leguna', r: 0.27 },
  moto: { hl: 1.0, hw: 0.4, max: 33, acc: 5.5, brake: 10, wb: 1.4, steer: 0.55, fuelUse: 0.08, flood: 0.45, protect: 1, cam: [4.6, 2.0], R: 260, cap: 80, name: 'Motorcycle', r: 0.3 },
  van: { hl: 1.3, hw: 0.62, max: 11, acc: 1.8, brake: 6, wb: 1.7, steer: 0.6, fuelUse: 0, flood: 0.95, protect: 1, cam: [4.8, 2.2], R: 260, cap: 60, name: 'Van-gari', r: 0.36 },
};
const PEDAL = new Set(['rick', 'van']), OPEN = new Set(['rick', 'van', 'moto']); // pedalled (stamina, a bell, no fuel); open to rain and the night
// the sedan: the converted compact car (assets/vehicles/sedan.glb, tools/blender/convert_sedan.py), else the built-in one
// the CNG: "CNG" by asrafullislamsiam (Sketchfab, CC BY 4.0) converted by tools/blender/convert_cng.py, else the built-in one
const MOD = { sedan: (await loadSedanGLB('assets/vehicles/sedan.glb', new GLTFLoader())) || buildSedan(),
  cng: (await loadVehicleGLB('assets/vehicles/cng.glb', new GLTFLoader(), { steerWheels: 1, label: 'CNG' })) || buildCNG(), rick: (await loadVehicleGLB('assets/vehicles/rickshaw.glb', new GLTFLoader(), { steerWheels: 1, label: 'Rickshaw' })) || buildRickshaw(), bus: (await loadVehicleGLB('assets/vehicles/bus.glb', new GLTFLoader(), { steerWheels: 2, label: 'Bus' })) || buildBus() }; // rickshaw.glb: tools/blender/make_rickshaw.py (same wheels, saddle and bench as buildRickshaw)
if (MOD.cng.fromGLB) { // physics wheels, size and footprint from the model
  const W = MOD.cng.wheelPos, B = MOD.cng.bounds, P = VEHICLES.cng;
  P.wheels = W.map(p => [p[0], p[2]]); P.r = VT.cng.r = W[0][1];
  P.hl = VT.cng.hl = +((B[1][0] - B[0][0]) / 2).toFixed(2); P.hw = VT.cng.hw = +((B[1][2] - B[0][2]) / 2).toFixed(2); P.y1 = B[1][1] - 0.05;
}
if (MOD.bus.fromGLB) { // the Dhaka bus (tools/blender/make_bus.py): its cabin (seats, driver's cab), wheels from the model
  MOD.bus.cabin = await loadCabinGLB('assets/vehicles/bus_cabin.glb?v=2', new GLTFLoader());
  const W = MOD.bus.wheelPos; VEHICLES.bus.wheels = W.map(p => [p[0], p[2]]); VEHICLES.bus.r = W[0][1];
}
if (MOD.sedan.fromGLB) { // the physics wheels sit where the model's wheels are, at their size; the Blender-built cabin
  MOD.sedan.cabin = await loadCabinGLB('assets/vehicles/sedan_cabin.glb', new GLTFLoader());
  const W = MOD.sedan.wheelPos; VEHICLES.sedan.wheels = W.map(p => [p[0], p[2]]); VEHICLES.sedan.r = W[0][1];
}
// the driven vehicle's body, wheels and moving parts: the owner's rigged models (assets/rigged/vehicles, rigged.js), with
// the same wheel positions as the static models above; parked and passing vehicles stay on the instanced static ones
const RIG = Object.fromEntries((await Promise.all([['sedan', 'sedan_rig'], ['rick', 'rickshaw_rig'], ['cng', 'cng_rig'], ['bus', 'bus_rig'], ['leguna', 'leguna_rig'], ['moto', 'motorcycle_rig'], ['van', 'vangari_rig']].map(([t, f]) =>
  loadRig(`assets/rigged/vehicles/${f}.glb`).then(a => [t, a]).catch(e => { console.warn(f + '.glb unavailable, the driven ' + t + ' uses the static model', e); return [t, null]; })))).filter(x => x[1]));
// the leguna, motorcycle and van-gari exist only as rigs: their parked and passing look is the rig's rest pose, made
// static (rigged.js rigStatic); the physics wheels, size and footprint come from the model too
for (const t of ['leguna', 'moto', 'van']) {
  const a = RIG[t]; if (!a) { delete VT[t]; continue; }
  const S = rigStatic(a), G = S.geo, I = a.info, B = S.bounds, P = VEHICLES[t];
  MOD[t] = { paint: G.Paint, trim: G.Trim, glass: G.Glass || null, headLamp: G.Head || null, tailLamp: G.Tail || null,
    trimStatic: mergeGeometries([G.Trim, G.Glass, G.Head, G.Tail, G.Load].filter(Boolean)), wheelPos: S.wheelPos, steerWheels: 1,
    trimOpen: G.Glass ? mergeGeometries([G.Trim, G.Head, G.Tail, G.Load].filter(Boolean)) : null,
    plates: null, lights: { head: I.head || [], tail: I.tail || [] }, bounds: B, fromGLB: true, seats: I.seats || null, rigOnly: true };
  P.r = VT[t].r = S.wheelPos[0][1];
  P.hl = VT[t].hl = +((B[1][0] - B[0][0]) / 2).toFixed(2); P.hw = VT[t].hw = +((B[1][2] - B[0][2]) / 2).toFixed(2); P.y1 = B[1][1] - 0.05;
  if (t !== 'moto') P.wheels = S.wheelPos.map(p => [p[0], p[2]]); // (the motorcycle keeps its four balancing wheels)
  else { const xf = S.wheelPos[0][0], xr = S.wheelPos[1][0]; P.wheels = [[xf, 0.2], [xf, -0.2], [xr, 0.2], [xr, -0.2]]; }
}
const SEDAN_COLS = [[0xf2f2ef, 52], [0xe8e4da, 8], [0xb9bdc3, 14], [0x17191c, 9], [0x6b7076, 7], [0x5c1621, 4], [0x223f72, 3], [0x9e1d1d, 3]];
const pickW = L => { let r = wr() * L.reduce((s, x) => s + x[1], 0); for (const [c, w] of L) if ((r -= w) <= 0) return c; return L[0][0]; };
const pickW_ = (L, rnd) => { let r = rnd() * L.reduce((s, x) => s + x[1], 0); for (const [c, w] of L) if ((r -= w) <= 0) return c; return L[0][0]; };
const CNG_COLS = [0x2f8f3a, 0x3a9a44, 0x2b7d36, 0x2f8f3a, 0x7c8288];
const ART = [0xe8317a, 0x19a7a0, 0xf6b93b, 0x2f6fd6, 0xd93a2b, 0x46b04a, 0x8e44ad];
const BUS_COLS = [0xb8322a, 0x2a5aa8, 0x2f8a55, 0xd9a21b, 0x8c8f93, 0xe0e0d8, 0x7a2e8c];
const LEGUNA_COLS = [0x2f6fd6, 0xd93a2b, 0x2f8f3a, 0xe0e0d8, 0xf6b93b], MOTO_COLS = [0x17191c, 0xc0392b, 0x2a5aa8, 0xb9bdc3, 0x9e1d1d], VAN_COLS = [0x2f6fd6, 0x46b04a, 0xd93a2b, 0x8e6b3a];
const pickL = L => L[Math.floor(wr() * L.length)];
const colorFor = t => t === 'leguna' ? pickL(LEGUNA_COLS) : t === 'moto' ? pickL(MOTO_COLS) : t === 'van' ? pickL(VAN_COLS) : t === 'sedan' ? pickW(SEDAN_COLS) : t === 'cng' ? CNG_COLS[Math.floor(wr() * CNG_COLS.length)] : t === 'rick' ? ART[Math.floor(wr() * ART.length)] : BUS_COLS[Math.floor(wr() * BUS_COLS.length)];
const veh = [], vehGrid = makeGrid(20);
// does a vehicle of type t at (x, z), heading a, overlap a building? (loaded tiles only)
function vehInBuilding(x, z, a, t) {
  const T = VT[t], fx = Math.cos(a), fz = -Math.sin(a);
  for (const s of [-0.8, 0, 0.8]) if (insideBuilding(x + fx * T.hl * s, z + fz * T.hl * s)) return true;
  return false;
}
// withBuildings: also test buildings, for the hand-placed vehicles (starter car, peacock rickshaw) whose area is loaded.
// The city-wide parking pass leaves it off and checks buildings lazily (parkCheck), so the seeded generation does not
// depend on which tiles happen to be loaded.
function vehOK(x, z, a, t, withBuildings = false) {
  const T = VT[t], fx = Math.cos(a), fz = -Math.sin(a);
  if (Math.abs(x) > HX - 5 || Math.abs(z) > HZ - 5) return false;
  if (withBuildings && vehInBuilding(x, z, a, t)) return false;
  for (const s of [-0.8, 0, 0.8]) { const px = x + fx * T.hl * s, pz = z + fz * T.hl * s; if (inWater(px, pz)) return false; }
  let clash = false; gQuery(vehGrid, x, z, 12, i => { const v = veh[i]; if (Math.hypot(v.x - x, v.z - z) < (VT[v.t].hl + T.hl) * 0.55) clash = true; });
  return !clash;
}
function addVeh(t, x, z, a, extra = {}) {
  const v = { id: veh.length, t, x, z, a, color: colorFor(t), fuel: PEDAL.has(t) ? 0 : Math.round(wrr(5, 70)), driven: false, moved: false, ...extra };
  veh.push(v); gAdd(vehGrid, v.id, x, z); return v;
}
// a parked vehicle found inside a building once its tile loads is blocked: taken out of vehGrid, so it is neither drawn,
// nor solid, nor enterable (unless a save moved it there: loadGame puts moved vehicles back)
const parkCheck = v => { v.checked = false; afterBuildings(v.x, v.z, () => { v.checked = true; if (!v.moved && !v.driven && vehInBuilding(v.x, v.z, v.a, v.t)) { v.blocked = true; gDel(vehGrid, v.id, v.x, v.z); } }); };
for (const r of GROUND_ROADS) {
  const w = r[0]; if (w < 4) continue;
  const pts = ringOf(r.slice(1));
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 8) continue;
    const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
    if (w >= 8) {
      if (wr() > 0.16) continue; // an abandoned jam on this stretch
      for (const dir of [1, -1]) for (const lane of (w >= 12 ? [0.14, 0.36] : [0.25])) {
        if (wr() < 0.25) continue;
        const gx = ux * dir, gz = uz * dir, nx = gz, nz = -gx, off = w * lane, ang = Math.atan2(-gz, gx);
        let s = wrr(1, 5);
        while (s < l - 2) {
          const r2 = wr(), t0 = r2 < 0.46 ? 'sedan' : r2 < 0.66 ? 'cng' : r2 < 0.8 ? 'rick' : r2 < 0.86 ? 'leguna' : r2 < 0.92 ? 'moto' : 'bus', t = VT[t0] ? t0 : 'sedan', T = VT[t];
          const along = dir > 0 ? s + T.hl : l - s - T.hl;
          const x = a[0] + ux * along + nx * off, z = a[1] + uz * along + nz * off, an = ang + wrr(-0.08, 0.08);
          if (vehOK(x, z, an, t)) parkCheck(addVeh(t, x, z, an));
          s += T.hl * 2 + wrr(0.8, 2.6);
        }
      }
    } else if (wr() < 0.13) {
      const r2 = wr(), t0 = r2 < 0.42 ? 'sedan' : r2 < 0.64 ? 'rick' : r2 < 0.76 ? 'cng' : r2 < 0.9 ? 'moto' : 'van', t = VT[t0] ? t0 : 'sedan', dir = wr() < 0.5 ? 1 : -1;
      // kerbside only where a car still gets past (2.8 m free) and not in a junction mouth (6 m from the segment's ends)
      if (w - 2 * VT[t].hw - 0.15 < 2.8 || l < 14) continue;
      const gx = ux * dir, gz = uz * dir, nx = gz, nz = -gx, off = w / 2 - VT[t].hw - 0.15, f = wrr(6 / l, 1 - 6 / l);
      const x = a[0] + ux * l * f + nx * off, z = a[1] + uz * l * f + nz * off, an = Math.atan2(-gz, gx) + wrr(-0.1, 0.1);
      if (vehOK(x, z, an, t)) parkCheck(addVeh(t, x, z, an));
    }
  }
}
// Khilkhet's roads are clear: Asif and Shihab drive off from there (story_director STARTS.khilkhet). No abandoned cars
// within 1 km of it (the start cars are placed later, by the story)
{ const KX = 1225, KZ = -4440, KR = 500; for (const v of veh) if (Math.hypot(v.x - KX, v.z - KZ) < KR) { v.blocked = true; gDel(vehGrid, v.id, v.x, v.z); } }
// instanced pools: only vehicles near the player are drawn (fleet.js picks those in view)
const fleet = createFleet({ THREE, scene, camera, hidden: (x, z, r, top) => !!roadside?.hidden(x, z, r, top), shadowReach: () => gfx > 0 ? sun.shadow.camera.right * 1.45 + 6 : 0 }), vehItem = new Map();
const pools = {};
const paintMats = []; // glossy paint reflects the day sky, faded at night, never the night HDRI: its city lights, mirrored
// in white paint, reached 4x the bloom threshold and haloed every car on High
const paintMat = (k, color = 0xffffff) => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, color, roughness: k === 'sedan' ? 0.22 : k === 'bus' ? 0.7 : 0.5, metalness: k === 'sedan' ? 0.35 : 0.1, envMapIntensity: 1 }); paintMats.push(m); return m; };
const signMat = (() => { let m = null; return () => m || (m = new THREE.MeshLambertMaterial({ map: signTexture(), emissive: 0xffffff, emissiveMap: signTexture(), emissiveIntensity: 0.25 })); })(); // bus boards
const blobTex = canvasTex(128, (g, S) => { const gr = g.createRadialGradient(S / 2, S / 2, S * 0.1, S / 2, S / 2, S / 2); gr.addColorStop(0, 'rgba(0,0,0,.75)'); gr.addColorStop(0.6, 'rgba(0,0,0,.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); }, false);
const blobMat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 });
for (const k of Object.keys(VT)) {
  const m = MOD[k], T = VT[k];
  const lam = map => new THREE.MeshLambertMaterial({ map }), shade = new THREE.PlaneGeometry(T.hl * 2 + 0.6, T.hw * 2 + 0.7).rotateX(-Math.PI / 2).translate(0, 0.21, 0);
  pools[k] = fleet.pool({ paint: [m.paint, paintMat(k)], trim: [m.trimStatic, new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: 0x555555 })], cap: T.cap, r: Math.hypot(T.hl, T.hw) + 0.4, h: k === 'bus' ? 3.4 : 2.2,
    plate: m.plates ? [m.plates, lam(plateTexture())] : null, sign: m.signs ? [m.signs, signMat()] : null, shade: [shade, blobMat] }); // sign: a bus's route boards and name
}
// parked vehicles within PARK_IN m are fixed physics bodies (dynamic for a while when hit hard); id = index in veh
const PARK_IN = 120, PARK_OUT = 170, physParked = new Set(), _eu = new THREE.Euler();
let vehDirty = false; // a knocked parked vehicle moved this frame: redraw the pools
const parkedOK = v => !v.driven && !v.blocked && !(v.checked === false && !v.moved);
function syncParked(x, z) {
  gQuery(vehGrid, x, z, PARK_IN, i => {
    if (physParked.has(i)) return; const v = veh[i];
    if (!parkedOK(v) || (v.x - x) ** 2 + (v.z - z) ** 2 > PARK_IN * PARK_IN) return;
    phys.addParked(i, v.t, v.x, v.y || 0, v.z, v.a); physParked.add(i);
  });
  for (const i of physParked) { const v = veh[i]; if (!parkedOK(v) || (v.x - x) ** 2 + (v.z - z) ** 2 > PARK_OUT * PARK_OUT) { phys.removeParked(i); physParked.delete(i); } }
}
// parked vehicles near the player are carved into the AI navmesh (one obstacle key per vehicle, so only a car that moves
// or comes into range rebuilds the one or two navmesh tiles under it); the driven vehicle is not an obstacle
const AI_VEH_R = 320, aiVeh = new Map(); // veh id -> pose signature; just past the 300 m navmesh window, so tiles are built with their cars
function syncAiVehicles(x, z) {
  const seen = new Set();
  gQuery(vehGrid, x, z, AI_VEH_R, i => {
    const v = veh[i]; if (!parkedOK(v) || (v.y || 0) > 1 || (v.x - x) ** 2 + (v.z - z) ** 2 > AI_VEH_R * AI_VEH_R) return;
    seen.add(i);
    const sig = Math.round(v.x * 4) + ',' + Math.round(v.z * 4) + ',' + Math.round(v.a * 30);
    if (aiVeh.get(i) === sig) return;
    aiVeh.set(i, sig);
    const T = VT[v.t], c = Math.cos(v.a), s = Math.sin(v.a), fx = c * T.hl, fz = -s * T.hl, sx = s * T.hw, sz = c * T.hw;
    ai.addBuildingTile('veh' + i, [{ ring: new Float32Array([v.x + fx + sx, v.z + fz + sz, v.x + fx - sx, v.z + fz - sz, v.x - fx - sx, v.z - fz - sz, v.x - fx + sx, v.z - fz + sz]), h: 1.6 }]);
  });
  for (const i of aiVeh.keys()) if (!seen.has(i)) { aiVeh.delete(i); ai.removeBuildingTile('veh' + i); }
}
phys.onParkedMoved((id, q) => {
  if (id >= TID) { traffic.knock(id - TID, q); if (coop()) { shoves.delete(id); shoveOut.set(id, q.moving ? 1 : 0); } return; }
  const v = veh[id]; if (!v || v.driven) return;
  gDel(vehGrid, id, v.x, v.z); v.x = q.x; v.y = q.y; v.z = q.z; v.a = q.a; v.pitch = q.pitch; v.roll = q.roll; v.moved = true; gAdd(vehGrid, id, v.x, v.z);
  vehDirty = true; if (coop()) { shoves.delete(id); shoveOut.set(id, q.moving ? 1 : 0); }
});
// co-op: parked vehicles knocked by a teammate. Only the driver's own game works out the push; it reports the poses
// (net 'shove', about 12 a second) and the others show them with the same delay as the teammate's vehicle.
const TID = 500000, vehOf = id => id >= TID ? traffic.byN(id - TID) : veh[id]; // from TID on: the moving traffic (traffic.js)
const shoveOut = new Map(), shoves = new Map(); let shoveAt = 0; // to report: id -> still moving; shown: id -> { buf, end }
function shovePlace(v, s) {
  if (v.n) { traffic.knock(v.n, s, false); if (v.body) phys.moveParked(TID + v.n, v.x, v.y, v.z, _q.setFromEuler(_eu.set(v.roll, v.a, v.pitch, 'YZX'))); return; }
  gDel(vehGrid, v.id, v.x, v.z); v.x = s.x; v.y = s.y; v.z = s.z; v.a = s.a; v.pitch = s.pitch; v.roll = s.roll; v.moved = true; v.blocked = false; gAdd(vehGrid, v.id, v.x, v.z);
  phys.moveParked(v.id, v.x, v.y, v.z, _q.setFromEuler(_eu.set(v.roll, v.a, v.pitch, 'YZX')));
  if (Math.hypot(v.x - player.x, v.z - player.z) < VR + 80) vehDirty = true;
}
function shoveIn(r, live) {
  const v = Array.isArray(r) ? vehOf(r[0]) : null; if (!v || v.t !== r[1] || v.driven || phys.parkedAwake(r[0])) return; // (awake: I am pushing it myself, and my last report counts)
  const [x, y, z, a, pitch, roll] = r.slice(2, 8).map(Number), s = { x, y, z, a, pitch, roll }; if (!Object.values(s).every(Number.isFinite)) return;
  if (!live) { shoves.delete(r[0]); return shovePlace(v, s); }
  let q = shoves.get(r[0]); const now = performance.now();
  if (!q) { shoves.set(r[0], q = { buf: createInterp(), end: false }); q.buf.push({ x: v.x, y: v.y || 0, z: v.z, a: v.a, pitch: v.pitch || 0, roll: v.roll || 0 }, now - 80); }
  q.buf.push(s, now); q.end = !r[8];
}
function shoveFrame() {
  const now = performance.now();
  for (const [id, q] of shoves) {
    const v = vehOf(id); if (!v) { shoves.delete(id); continue; } const over = now - q.buf.lastT > (q.end ? q.buf.delay : 3000); // (3 s: the driver dropped out half-way)
    if (!v.driven) shovePlace(v, over ? q.buf.last : q.buf.sample(now));
    if (over || v.driven) shoves.delete(id);
  }
  if (!coop()) return shoveOut.clear();
  if (!shoveOut.size || now - shoveAt < 80) return;
  shoveAt = now; const rows = [];
  for (const [id, m] of shoveOut) { const v = vehOf(id); if (!v || v.driven) { shoveOut.delete(id); continue; } rows.push([id, v.t, v.x, v.y || 0, v.z, v.a, v.pitch || 0, v.roll || 0, m]); if (rows.length === 12) break; }
  if (rows.length && net.shove(rows)) for (const q of rows) shoveOut.delete(q[0]);
}
const shoveAll = () => { for (const v of veh) if (v.moved && !v.driven) shoveOut.set(v.id, 0); }; // a new room: where my moved vehicles stand
function refreshVehicles(x, z) {
  const lists = Object.fromEntries(Object.keys(pools).map(k => [k, []]));
  const VRv = VR + 80, VR2 = VRv * VRv;
  gQuery(vehGrid, x, z, VRv, i => {
    const v = veh[i], T = VT[v.t], L = lists[v.t];
    if (v.driven || (v.checked === false && !v.moved) || L.length >= T.cap || (v.x - x) ** 2 + (v.z - z) ** 2 > Math.min(T.R * T.R, VR2)) return; // checked === false: buildings around not loaded yet
    if (v.pitch || v.roll) _q.setFromEuler(_eu.set(v.roll || 0, v.a, v.pitch || 0, 'YZX')); else _q.setFromAxisAngle(UP, v.a); // knocked over: full pose
    let it = vehItem.get(i); if (!it) vehItem.set(i, it = { m: new Float32Array(16) }); it.x = v.x; it.y = v.y || 0; it.z = v.z; it.c = v.color; _m.compose(_v.set(v.x, it.y, v.z), _q, _s).toArray(it.m); L.push(it);
  });
  for (const k in pools) pools[k].set(lists[k]);
}
function obbPush(p, r, v) { // push circle p out of vehicle v's footprint
  const T = VT[v.t], c = Math.cos(v.a), s = Math.sin(v.a), dx = p.x - v.x, dz = p.z - v.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c, hl = T.hl, hw = T.hw;
  if (Math.abs(lx) > hl + r || Math.abs(lz) > hw + r) return false;
  let nx, nz;
  if (Math.abs(lx) <= hl && Math.abs(lz) <= hw) { // inside: exit through nearest face
    const ex = hl - Math.abs(lx), ez = hw - Math.abs(lz);
    if (ex < ez) { nx = Math.sign(lx || 1) * (hl + r); nz = lz; } else { nx = lx; nz = Math.sign(lz || 1) * (hw + r); }
  } else {
    const qx = clamp(lx, -hl, hl), qz = clamp(lz, -hw, hw), d = Math.hypot(lx - qx, lz - qz);
    if (d >= r) return false;
    nx = qx + (lx - qx) / d * r; nz = qz + (lz - qz) / d * r;
  }
  p.x = v.x + nx * c + nz * s; p.z = v.z - nx * s + nz * c; return true;
}
// collideAll / obbPush: only the exit spot still uses these 2D pushes (the Nishi walk on the ai.js navmesh); the player and the driven
// vehicle collide through physics.js
let trafficNear = () => []; // (set where the traffic is made)
function collideAll(p, r) {
  const y = p.y || 0;
  if (y < 4) collide(p, r);
  roads.collide(p, r, y); metro.collide(p, r, y); props.collide(p, r, y);
  if (y > 3) return false; // up on a deck: parked cars are below
  let hit = false; gQuery(vehGrid, p.x, p.z, 8, i => { if (obbPush(p, r, veh[i])) hit = true; });
  for (const c of trafficNear(p.x, p.z)) if (obbPush(p, r, c)) hit = true;
  return hit;
}

// ================================================================ loot from real shops
await stage('Stocking 13,000 shops…', 74);
const KIND = {
  f: { c: 0xf39c2b, name: 'food stall' }, w: { c: 0x3fa9e0, name: 'water point' }, m: { c: 0xe8317a, name: 'pharmacy' },
  s: { c: 0x8a8f96, name: 'hardware shop' }, g: { c: 0x46b04a, name: 'shop' }, p: { c: 0xffd400, name: 'fuel station' },
};
// Every shop on dry land gets a crate. It stays hidden (placed: false) until the buildings around it have loaded; then
// freeSpot() nudges it out of any footprint, or drops it (gone) if there is no room, as the old load-time pass did.
const loot = [];
M.pois.forEach(([px, pz, k, name, bn], pi) => {
  const st = k === 'p' ? fuelSite.get(pi) : null, x0 = st ? st.door.x : px, z0 = st ? st.door.z : pz; // a station's supplies by its shop
  if (!inWater(x0, z0)) loot.push({ x: x0, z: z0, x0, z0, k, name, bn, empty: 0, placed: false, gone: false });
});
const lootLive = l => l.placed && !l.gone;
const shopName = l => pick(l.name, l.bn) || t(KIND[l.k].name);
const vehName = v => t(v.t === 'sedan' ? (v.color === 0xf2f2ef ? 'White sedan' : 'Sedan') : VT[v.t].name);
const lootGrid = makeGrid(CELL); loot.forEach((l, i) => gAdd(lootGrid, i, l.x, l.z));
// painted tin trunks (CC0 ambientCG), drawn from a pool: only full crates within VR + 40 m (refreshCrates every 0.3 s, and
// at once when one empties or refills: setCrate marks the pool dirty)
const CRATE_CAP = 1500, crates = new THREE.InstancedMesh(trunkGeo(THREE, false), new THREE.MeshStandardMaterial({ ...pbrMetal('tin_rust'), metalness: 0.55, color: 0xffffff, emissive: 0x262626 }), CRATE_CAP);
const CRATE_NEAR = 40, cratesNear = new THREE.InstancedMesh(trunkGeo(THREE), crates.material, 160); // the modelled trunk (hardsurface.js) close by, plain boxes further off
cratesNear.count = 0; cratesNear.frustumCulled = false; cratesNear.castShadow = cratesNear.receiveShadow = true; cratesNear.setColorAt(0, col.setHex(0xffffff)); scene.add(cratesNear);
crates.count = 0; crates.frustumCulled = false;
let cratesDirty = true, crateAt = { x: 0, z: 0 };
function setCrate() { cratesDirty = true; }
function refreshCrates(x, z) {
  cratesDirty = false; crateAt = { x, z }; let n = 0, k = 0; const R = VR + 40;
  gQuery(lootGrid, x, z, R, i => {
    const l = loot[i]; if (n >= CRATE_CAP || !lootLive(l) || l.empty > 0 || (l.x - x) ** 2 + (l.z - z) ** 2 > R * R) return;
    _q.setFromAxisAngle(UP, i * 1.7); _m.compose(_v.set(l.x, groundAt(l.x, l.z), l.z), _q, _s); col.setHex(KIND[l.k].c);
    if (k < 160 && (l.x - x) ** 2 + (l.z - z) ** 2 < CRATE_NEAR * CRATE_NEAR) { cratesNear.setMatrixAt(k, _m); cratesNear.setColorAt(k++, col); } else { crates.setMatrixAt(n, _m); crates.setColorAt(n++, col); }
  });
  cratesNear.count = k; cratesNear.instanceMatrix.needsUpdate = cratesNear.instanceColor.needsUpdate = true;
  crates.count = n; crates.instanceMatrix.needsUpdate = true; if (crates.instanceColor) crates.instanceColor.needsUpdate = true;
}
function placeLoot(i) {
  const l = loot[i]; if (l.placed) return;
  let p = freeSpot(l.x0, l.z0, 1.0); for (let k = 0; k < 16 && p && onFootbridge(p.x, p.z, 0.6, 5.5); k++) p = freeSpot(l.x0 + Math.cos(k * 0.785) * (k < 8 ? 4 : 7), l.z0 + Math.sin(k * 0.785) * (k < 8 ? 4 : 7), 1.0); // (not in the stairs of a foot overbridge)
  l.placed = true;
  if (!p || inWater(p.x, p.z)) l.gone = true;
  else if (p.x !== l.x || p.z !== l.z) { gDel(lootGrid, i, l.x, l.z); l.x = p.x; l.z = p.z; gAdd(lootGrid, i, l.x, l.z); }
  setCrate(i); crates.instanceMatrix.needsUpdate = true;
}
crates.setColorAt(0, col.setHex(0xffffff)); // creates the colour buffer
crates.castShadow = true; scene.add(crates);
loot.forEach((l, i) => afterBuildings(l.x0, l.z0, () => placeLoot(i)));

// ================================================================ survivors & story
const NPCS = {
  rahim: { name: 'Rahim Chacha', role: 'tea stall, Dhanmondi Lake', nameBn: 'রহিম চাচা', roleBn: 'চায়ের দোকান, ধানমন্ডি লেক', look: { shirt: 0xe9e4d8, lower: 0x3f5b8c, cap: 0xf4f4f0, beard: 0xdedede } },
  nusrat: { name: 'Nusrat', role: 'medical student, Shahbag', nameBn: 'নুসরাত', roleBn: 'মেডিকেলের ছাত্রী, শাহবাগ', look: { female: true, shirt: 0xf0f0f4, lower: 0x19a7a0, skin: 0x9a6648 } },
  babul: { name: 'Babul', role: 'rickshaw-wala, Kawran Bazar', nameBn: 'বাবুল', roleBn: 'রিকশাওয়ালা, কারওয়ান বাজার', look: { shirt: 0xc0392b, lower: 0x2e5e3a } },
  sumon: { name: 'Sumon Mistri', role: 'mechanic, Tejgaon', nameBn: 'সুমন মিস্ত্রি', roleBn: 'মেকানিক, তেজগাঁও', look: { shirt: 0x34495e, lower: 0x34495e, cap: 0x1a1a1a } },
  imran: { name: 'Imran', role: 'radio operator, Gulshan 2', nameBn: 'ইমরান', roleBn: 'রেডিও অপারেটর, গুলশান ২', look: { shirt: 0x6c3483, lower: 0x2c2c2c, skin: 0x9c6b4e } },
  ayesha: { name: 'Ayesha Apa', role: 'baker, Lalbagh (Old Dhaka)', nameBn: 'আয়েশা আপা', roleBn: 'বেকারি, লালবাগ (পুরান ঢাকা)', look: { female: true, shirt: 0xb03a5b, lower: 0xf6b93b } },
};
for (const id of ['rahim', 'ayesha']) NPCS[id].look = { ...NPCS[id].look, ...ELDER_LOOKS[id], skin: NPCS[id].look.skin, model: id }; // the elders: the owner's own models (characters.js PEOPLE), else the dressed rig in their clothes (Rahim's tupi, koti and grey beard; Ayesha's saree)
const QUESTS = [
  { npc: 'rahim', need: { food: 2 }, reward: { med: 1 }, goal: 'Bring 2 food to Rahim Chacha', goalBn: 'রহিম চাচাকে ২টি খাবার এনে দিন',
    introBn: 'তুমি বেঁচে আছ! অভ্যাসে চায়ের দোকানটা খোলা রেখেছি। দুই দিন কিছু খাইনি। আমাকে ২টা খাবার এনে দাও (কমলা বাক্স), তাহলে বলব রেডিও বন্ধ হওয়ার আগে কী বলেছিল।',
    doneBn: 'আল্লাহ তোমার ভালো করুক। রেডিওতে বলেছিল, বেঁচে থাকা মানুষেরা শাহবাগে হাসপাতালের কাছে জড়ো হচ্ছে। নুসরাত নামে এক মেডিকেলের ছাত্রী সবার চিকিৎসা করছে। এই মেডকিটটা নাও, ওকে খুঁজে বের করো।',
    intro: "You're alive! I kept my tea stall open out of habit. I haven't eaten in two days. Bring me 2 food (orange crates) and I'll tell you what the radio said before it died.",
    done: 'Allah bless you. The radio said survivors gather at Shahbag, near the hospital. A medical student, Nusrat, is treating people. Take this medkit and find her.' },
  { npc: 'nusrat', need: { med: 2 }, reward: { scrap: 4 }, goal: 'Bring 2 medkits to Nusrat', goalBn: 'নুসরাতকে ২টি মেডকিট এনে দিন',
    introBn: 'তিনজন আহত, কোনো ওষুধ নেই। গোলাপি বাক্সগুলো ফার্মেসি। আমাকে ২টা মেডকিট এনে দিন। তাড়াতাড়ি, অন্ধকার হলে অবস্থা খারাপ হয়।',
    doneBn: 'ধন্যবাদ। এই স্ক্র্যাপগুলো নিন। কারওয়ান বাজারের রিকশাওয়ালা বাবুল এই শহরের প্রতিটা রাস্তা চেনে। ওর সাহায্য দরকার।',
    intro: 'Three wounded, no supplies. Pharmacies are the pink crates. Bring me 2 medkits. Hurry, it gets bad after dark.',
    done: 'Thank you. Take this scrap. Babul, a rickshaw-wala at Kawran Bazar, knows every road in this city. He needs help.' },
  { npc: 'babul', need: { bring: 'peacock' }, reward: { fuel: 1, food: 1 }, goal: "Ride Babul's peacock rickshaw back to him", goalBn: 'বাবুলের ময়ূর রিকশাটা চালিয়ে তার কাছে ফিরিয়ে দিন',
    introBn: 'ভাই, আমার রিকশাটা হারায় গেছে। নীল-সবুজটা, পেছনে ময়ূর আঁকা। কাছেই আছে, আপনার জন্য দাগ দিয়া রাখছি। F চাইপা উইঠা প্যাডেল মাইরা আমার কাছে নিয়া আসেন।',
    doneBn: 'আমার ময়ূর! আপনি তো আসল ঢাকাইয়া চালক। এই জ্বালানির ক্যানটা নেন: বেশির ভাগ গাড়িতে চাবি লাগানোই আছে। তেজগাঁওয়ের মেকানিক সুমন একটা রেডিও ঠিক করতেছে।',
    intro: "Bhai, my rickshaw is gone. The teal one, with the peacock on the back. It's near here, I marked it for you. Press F to climb on and pedal it back to me.",
    done: 'My peacock! You ride like a real Dhaka-wala. Take this fuel can: most cars still have keys in them. Sumon the mechanic in Tejgaon is fixing a radio.' },
  { npc: 'sumon', need: { scrap: 6 }, reward: { fuel: 1, water: 1 }, goal: 'Bring 6 scrap to Sumon Mistri', goalBn: 'সুমন মিস্ত্রিকে ৬টি স্ক্র্যাপ এনে দিন',
    introBn: 'পুরান এই পুলিশের রেডিওটা ঠিক করতে পারব, কিন্তু যন্ত্রাংশ লাগবে। হার্ডওয়্যারের দোকান থেকে ৬টা স্ক্র্যাপ আনেন (ধূসর বাক্স)। চাইলে একটা গাড়ি নিয়া যান; সাদা গাড়ি তো সবখানে। পেট্রোল পাম্প হলুদ।',
    doneBn: 'শোনেন... একটা গলা! গুলশান থেকে কেউ সম্প্রচার করতেছে। ইমরান। অনেক উত্তরে, গাড়ি চালায়ে যান। আর রাতে জানালা তুলে রাখবেন।',
    intro: 'I can fix this old police radio, but I need parts. Bring me 6 scrap from hardware shops (grey crates). Take a car if you like; the white ones are everywhere. Fuel stations are yellow.',
    done: "Listen... a voice! Someone in Gulshan is broadcasting. Imran. It's far north, so drive. And keep the windows up at night." },
  { npc: 'imran', need: { water: 3 }, reward: { med: 1 }, goal: 'Bring 3 water to Imran', goalBn: 'ইমরানকে ৩ বোতল পানি এনে দিন',
    introBn: 'আপনি আমার সম্প্রচার শুনেছেন! বুড়িগঙ্গার সদরঘাটে একটা লঞ্চ অপেক্ষা করছে। ভোরে ছাড়বে। যাত্রার জন্য ৩ বোতল পানি আনুন, তারপর পথ বলে দেব।',
    doneBn: 'এবার পুরো শহর পেরিয়ে দক্ষিণে সদরঘাট যান। পুরান ঢাকার গলি সরু; সেখানে গাড়ির চেয়ে রিকশা ভালো চলতে পারে। ভোর ৫টা থেকে ৭টার মধ্যে ঘাটে থাকবেন।',
    intro: 'You heard my broadcast! A launch is waiting at Sadarghat on the Buriganga. It leaves at dawn. Bring 3 water for the journey and I will tell you the way.',
    done: "Go south through the whole city to Sadarghat. Old Dhaka's lanes are narrow; a rickshaw may beat a car there. Be at the ghat between 5 and 7 in the morning." },
];
const npcObjs = {};
await stage('Finding survivors…', 80);
let charOK = false;
try { await loadCharacterAssets(THREE); charOK = true; } catch (e) { console.warn('character models unavailable, using simple people', e); }
const lookOf = l => ({ ...l, hat: l.hat || (l.cap ? 'tupi' : (l.female ? 'orna' : 'none')), lowerType: l.lowerType || (l.female ? 'salwar' : 'lungi') });
function makePerson(look, name, role) { // a rigged character with the floating name tag and quest marks
  const proc = buildPerson({ ...look, name, role });
  if (!charOK) return { root: proc, ch: null };
  const ch = makeCharacter(lookOf(look)), ud = proc.userData;
  ch.root.add(ud.tag, ud.bang, ud.ask); ch.root.userData = { tag: ud.tag, bang: ud.bang, ask: ud.ask };
  ch.play('Idle', 0); return { root: ch.root, ch };
}
// Story places need real buildings: survivors stand on a road clear of buildings, their fires and vehicles need free
// spots. Each area is loaded with world.ready() on the loading screen, one at a time (moving on drops the previous
// area's tiles, so memory stays low), and everything there is placed while its buildings are present.
let peacock = null, starter = null, spawnPt = null, GHAT = null;
function placePeacock(b) { // Babul's peacock rickshaw, about 200 m from him
  let best = null, bd = 1e18;
  for (const r of GROUND_ROADS) if (r[0] >= 4 && r[0] < 8) for (let i = 1; i < r.length; i += 2) {
    const d = Math.abs(Math.hypot(r[i] - b.x, r[i + 1] - b.z) - 200);
    if (d < bd && !insideBuilding(r[i], r[i + 1])) { bd = d; best = [r[i], r[i + 1]]; }
  }
  const p = freeSpot(best[0], best[1], 1.2) || { x: best[0], z: best[1] };
  return addVeh('rick', p.x, p.z, 0.4, { color: 0x19a7a0, quest: 'peacock' });
}
function placeStarter(r) { // the player's own white sedan, parked on a road near the spawn point
  let best = null, bd = 1e18;
  for (const rd of GROUND_ROADS) if (rd[0] >= 5 && rd[0] < 12) for (let i = 1; i < rd.length - 2; i += 2) {
    const x = rd[i], z = rd[i + 1], d = (x - r.x) ** 2 + (z - r.z) ** 2; if (d >= bd || d < 64) continue;
    const ax = rd[i + 2] - x, az = rd[i + 3] - z, l = Math.hypot(ax, az); if (l < 7) continue;
    const ux = ax / l, uz = az / l, off = rd[0] / 2 - 1.0, px = x + ux * 3.5 + uz * off, pz = z + uz * 3.5 - ux * off, an = Math.atan2(-uz, ux);
    if (vehOK(px, pz, an, 'sedan', true)) { bd = d; best = [px, pz, an]; }
  }
  return best ? addVeh('sedan', best[0], best[1], best[2], { color: 0xf2f2ef, fuel: 75, starter: true }) : null;
}
const storyT0 = performance.now();
// ---- Rahim's tea stall and Ayesha's bakery stand at the roadside (stalls.js), facing the road; the keeper works at a
// post (the stove, the dough board) until the story moves them
// what the stalls are made of, by the colours stalls.js names (null: that part stays plain)
const stallSkin = (() => {
  const wood = canvasTex(256, (g, S) => { g.fillStyle = '#c9a06e'; g.fillRect(0, 0, S, S); for (let i = 0; i < 90; i++) { const x = Math.random() * S; g.strokeStyle = `rgba(${Math.random() < 0.6 ? '86,52,24' : '236,206,160'},${0.10 + Math.random() * 0.22})`; g.lineWidth = 0.6 + Math.random() * 2; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 6, S * 0.33, x - 6, S * 0.66, x, S); g.stroke(); } for (let i = 0; i < 5; i++) { const x = Math.random() * S, y = Math.random() * S; for (let k = 5; k > 0; k--) { g.strokeStyle = 'rgba(70,40,18,.35)'; g.lineWidth = 1.2; g.beginPath(); g.ellipse(x, y, k * 1.8, k * 3.4, 0, 0, 7); g.stroke(); } } });
  const n = bump.from(wood, { strength: 1.4, size: 256 }), W = c => new THREE.MeshStandardMaterial({ map: wood, normalMap: n, color: c, roughness: 0.72, metalness: 0 });
  const tin = c => new THREE.MeshStandardMaterial({ ...pbrMetal('tin_green_rust'), metalness: 0.08, color: c }), rust = c => new THREE.MeshStandardMaterial({ ...pbrMetal('tin_rust'), metalness: 0.15, color: c }), stone = c => new THREE.MeshStandardMaterial({ ...pbrSet('concrete'), color: c }), brick = c => { const m = new THREE.MeshStandardMaterial({ ...pbrSet('brick_red'), color: c }); m.userData.upright = true; return m; };
  const M = { 0x7a5432: () => W(0x8f7458), 0x553a22: () => W(0x66503c), 0x8a6a48: () => W(0xa88f70), 0xb59a5a: () => W(0xd8b56a), 0x6f7a6c: () => tin(0xc4cdbd), 0x8a5a3c: () => rust(0xb8876a), 0x6d4630: () => rust(0x94674e), 0x8d8a83: () => stone(0xffffff), 0x8a8178: () => stone(0xf0e6da), 0x9c4a2e: () => brick(0xd98a72), 0x7d3a24: () => brick(0xb87460) }, made = {};
  return c => M[c] ? made[c] || (made[c] = M[c]()) : null;
})();
// the edge of the nearest road beside (x, z): a spot `back` metres off the kerb whose footprint is clear of buildings
function roadsideSpot(x, z, minW = 4, maxD = 250, back = 2.6, foot = [[-2.4, -3.1], [2.4, -3.1], [-2.4, 1.9], [2.4, 1.9], [0, -1]]) {
  const segs = [];
  for (const r of GROUND_ROADS) if (r[0] >= minW) for (let i = 1; i + 3 < r.length; i += 2) {
    const ax = r[i], az = r[i + 1], dx = r[i + 2] - ax, dz = r[i + 3] - az, L2 = dx * dx + dz * dz; if (L2 < 36) continue;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1), px = ax + dx * t, pz = az + dz * t, d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < maxD * maxD) segs.push({ d, ax, az, dx, dz, L: Math.sqrt(L2), w: r[0] });
  }
  segs.sort((u, v) => u.d - v.d);
  for (const sg of segs.slice(0, 12)) {
    const nx = -sg.dz / sg.L, nz = sg.dx / sg.L, off = sg.w / 2 + back;
    for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      const px = sg.ax + sg.dx * t, pz = sg.az + sg.dz * t, near = (x - px) * nx + (z - pz) * nz >= 0 ? 1 : -1;
      for (const sd of [near, -near]) {
        const cx = px + nx * off * sd, cz = pz + nz * off * sd, a = Math.atan2(-nx * sd, -nz * sd), c = Math.cos(a), si = Math.sin(a);
        if (foot.every(([u, v]) => { const wx = cx + u * c + v * si, wz = cz - u * si + v * c; return !insideBuilding(wx, wz) && !inWater(wx, wz) && !marks.inFort(wx, wz, 2); })) return { x: cx, z: cz, a }; // (not inside Lalbagh Fort's walls)
      }
    }
  }
  return null;
}
const stalls = {}; // id -> { B (the built place), a, W(lx, lz) world point, post }
// ---- the stall benches: two seats each; E sits you down facing the stall, E again (or walking) stands you up
let benchSit = null; // { x, z, face }
function benchSeat(maxD) {
  let best = null, bd = maxD;
  for (const st of Object.values(stalls)) for (const b of st.B.benches) for (const u of [-b.len / 4, b.len / 4]) {
    const lx = b.x + Math.cos(b.a) * u, lz = b.z - Math.sin(b.a) * u, w = st.W(lx, lz), d = Math.hypot(w.x - player.x, w.z - player.z);
    if (d < bd && ![...remotes.values()].some(Rm => Rm.has && Math.hypot(Rm.s.x - w.x, Rm.s.z - w.z) < 0.4)) {
      const c = st.W(0, -1); bd = d; best = { x: w.x, y: b.y, z: w.z, face: Math.atan2(c.x - w.x, c.z - w.z) };
    }
  }
  return best;
}
const BENCH_OUT = 0.42; // m: from the middle of the seat to where one stands before it (the clips BenchSitDown and BenchStandUp)
function benchSitDown(b) {
  benchSit = b; b.t = 0; b.up = 0; b.next = 5 + Math.random() * 5; b.tea = Object.values(stalls).some(st => st.B.kettle && Math.hypot(st.x - b.x, st.z - b.z) < 6); placePlayer(b.x, b.y, b.z); player.yaw = b.face + Math.PI; player.pitch = 0; // (the camera looks the way the model faces)
  playerChar?.once('BenchSitDown', 0.2, { speed: 1.25, then: 'BenchSit' });
  say(pick('You sit on the bench. E or walk to get up.', 'আপনি বেঞ্চে বসলেন। উঠতে E চাপুন বা হাঁটুন।'));
}
function benchStand(msgOn = true) { // E: gets up first (updateBench ends it); walking off: at once
  if (!benchSit) return; const b = benchSit;
  if (msgOn && !b.up && playerChar?.has('BenchStandUp')) { b.up = 0.001; playerChar.once('BenchStandUp', 0.2, { speed: 1.3, then: 'Idle' }); return; }
  benchSit = null; const x = b.x + Math.sin(b.face) * BENCH_OUT, z = b.z + Math.cos(b.face) * BENCH_OUT; placePlayer(x, groundAt(x, z, b.y + 0.1), z); if (msgOn && !b.up) say(pick('You get up.', 'আপনি উঠে দাঁড়ালেন।'));
}
function updateBench(dt) { // sits, now and then a sip of tea (at a tea stall) or a word to whoever is near; the eyes come down and go up with the body
  const b = benchSit, P = playerChar; b.t += dt;
  if (b.up) { b.up += dt; if (b.up > 1.08) return benchStand(); }
  else if (P && !P.busy()) {
    if ((b.next -= dt) < 0) { b.next = 9 + Math.random() * 9; if (b.tea) P.once('BenchTea', 0.25, { then: 'BenchSit' }); else b.word = 4; }
    b.word = (b.word || 0) - dt; if (!P.busy()) P.play(P.info?.BenchSit ? (speaks(myRole()) || (b.word > 0 && Object.values(npcObjs).some(n => Math.hypot(n.x - b.x, n.z - b.z) < 5)) ? 'BenchTalk' : 'BenchSit') : 'Sit', 0.3);
  }
  const k = b.up ? 1 - Math.min(1, b.up / 1) : Math.min(1, b.t / 1.2), e = k * k * (3 - 2 * k), o = BENCH_OUT * (1 - e);
  camera.position.set(b.x + Math.sin(b.face) * o, player.y + lerp(1.65, 1.18, e), b.z + Math.cos(b.face) * o); camera.rotation.set(player.pitch, player.yaw, 0);
}
const woodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }), campWood = woodGeo(THREE, 'camp');
function placeStall(id, s, build) {
  // Rahim's tea stall stands right beside the road (owner, 2026-12-26), on any road from 3 m wide: the half-size city holds
  // most lanes at 3.6 m, so the 4 m rule found no road near his spot by Dhanmondi Lake and he had no stall at all. Its
  // front edge (1.9 m from its centre) ends 0.3 m off the carriageway.
  const spot = id === 'rahim' ? (roadsideSpot(s[0], s[1], 3, 250, 2.2) || roadsideSpot(s[0], s[1])) : roadsideSpot(s[0], s[1]); if (!spot) return null;
  const B = build ? build() : id === 'rahim' ? buildTeaStall(THREE, { skin: stallSkin }) : buildBakery(THREE, { skin: stallSkin }), a = spot.a, c = Math.cos(a), si = Math.sin(a);
  const W = (lx, lz) => ({ x: spot.x + lx * c + lz * si, z: spot.z - lx * si + lz * c });
  B.group.position.set(spot.x, 0, spot.z); B.group.rotation.y = a; B.group.traverse(o => { if (o.isMesh && !o.material.transparent) o.castShadow = o.receiveShadow = true; }); scene.add(B.group);
  for (const b of B.benches) for (const dz of [0, 0.35, 0.7, 1.05, 1.45, -0.4, -0.8]) { // on level ground: not across a kerb, and on the pavement, not sunk into it
    const L = []; for (const u of [-0.5, -0.25, 0.25, 0.5]) for (const v of [-0.2, 0, BENCH_OUT]) for (const s of [1, -1]) { const w = W(b.x + Math.cos(b.a) * u * b.len + Math.sin(b.a) * v * s, b.z + dz - Math.sin(b.a) * u * b.len + Math.cos(b.a) * v * s); L.push(groundAt(w.x, w.z, 0.3)); }
    if (Math.max(...L) - Math.min(...L) > 0.03) continue; for (const q of B.boxes) if (q.cy < 0.3 && Math.abs(q.cx - b.x) < 0.3 && Math.abs(q.cz - b.z) < 0.3) { q.cz += dz; q.cy += L[0]; } /* (its collider with it) */
    b.z += dz; b.y = L[0]; b.g.position.set(b.x, b.y, b.z); break;
  }
  B.boxes.forEach((b, k) => { const w = W(b.cx, b.cz); phys.addBox('stall_' + id + k, w.x, b.cy, w.z, b.hx, b.hy, b.hz, a); });
  const pw = W(B.post.x, B.post.z), post = { x: pw.x, y: B.post.y || 0, z: pw.z, yaw: a + B.post.yaw, anim: B.post.anim };
  for (const f of B.flames || []) { const p = W(f.x, f.z); fires.add({ ...f, x: p.x, z: p.z, roof: 1, old: true }); } // the stove, the tandoor
  return stalls[id] = { id, B, a, W, post, fire: W(B.firePos.x, B.firePos.z), x: spot.x, z: spot.z };
}
for (const [id, d] of Object.entries(NPCS)) {
  const s = M.spots[id];
  await world.ready(s[0], s[1]);
  const st0 = id === 'rahim' || id === 'ayesha' ? placeStall(id, s) : null;
  const side = st0 ? null : roadsideSpot(s[0], s[1], 4, 250, 1.6, [[0, 0], [0, -2.2], [1.6, -2.2]]); // people stand off the road
  const p = st0 ? st0.post : side || nearestRoadPoint(s[0], s[1], 4, 250);
  const made = makePerson(d.look, pick(d.name, d.nameBn), pick(d.role, d.roleBn)), g = made.root;
  g.position.set(p.x, 0, p.z); scene.add(g);
  const fp = st0 ? st0.fire : side ? (freeSpot(p.x - Math.sin(side.a) * 2.2 + Math.cos(side.a) * 1.6, p.z - Math.cos(side.a) * 2.2 - Math.sin(side.a) * 1.6, 0.5) || p) : freeSpot(p.x + 1.6, p.z + 1.2, 0.5) || { x: p.x + 1.6, z: p.z }; // their fire behind them, off the road
  const fy = groundAt(fp.x, fp.z), wood = new THREE.Mesh(campWood, woodMat); wood.position.set(fp.x, fy, fp.z); wood.rotation.y = fp.x; wood.castShadow = wood.receiveShadow = true; scene.add(wood);
  const flame = fires.add({ x: fp.x, y: fy + 0.055, z: fp.z, h: 0.74, w: 0.3, coal: 0.34, old: true }); // (fire.js)
  npcObjs[id] = { id, ...d, x: p.x, z: p.z, hx: p.x, hz: p.z, g, ch: made.ch, flame, fx: fp.x, fz: fp.z, post: st0 ? st0.post : null, atPost: !!st0 };
  if (st0) g.rotation.y = st0.post.yaw;
  // an AI agent: wanders within ~8 m of the fire by day, stands at it by night, talks when the player is near. Until the
  // navmesh reaches it (300 m around the player) it waits at its spot (state 'wait'), as before.
  npcObjs[id].aid = ai.addAgent('survivor', { x: p.x, y: 0, z: p.z }, { camp: { x: fp.x, z: fp.z }, home: { x: p.x, z: p.z } });
  if (id === 'babul') peacock = placePeacock(npcObjs.babul);
  if (id === 'rahim') { // the new-game spawn is beside Rahim's tea stall, and the starter car on a road near it
    const r = npcObjs.rahim;
    spawnPt = stalls.rahim ? stalls.rahim.W(1.4, 3.4) : freeSpot(r.x + 6, r.z + 4, 0.5) || { x: r.x + 3, z: r.z };
    starter = placeStarter(r);
  }
}
// the tea stall at the airport's arrival gate: Saadad waits there for Asif's car (story_director pickupWait), with a cup
// of tea and a snack (E at the stall) and its benches
let airTea = null;
const atTeaCounter = () => { if (!airTea || player.veh) return false; const c = airTea.st.W(0.85, 0.15); return Math.hypot(player.x - c.x, player.z - c.z) < 1.4; }; // standing at the tea counter
{
  const A = [400, -5475]; await world.ready(A[0], A[1]);
  const st = placeStall('airport', A, () => buildTeaStall(THREE, { sign: 'চা-নাস্তা', skin: stallSkin }));
  if (st) {
    const look = { ...NPCS.sumon.look }, made = makePerson(look, pick('Tea seller', 'চা-ওয়ালা'), pick('Airport gate', 'এয়ারপোর্ট গেট'));
    made.root.position.set(st.post.x, st.post.y, st.post.z); if (made.ch) made.ch.ownFloor = true; made.root.rotation.y = st.post.yaw; scene.add(made.root);
    airTea = { st, g: made.root, ch: made.ch, lastSnack: -1e9 };
  }
}
// the car park in front of Terminals 1 and 2: its aisles are mapped (four lanes across, u 13..64 in the terminal's frame),
// the bays between them are not. White bay lines on the model's paving, and cars and motorcycles left in about three bays of four.
// Placed after the story's own vehicles and from its own seed (not wr()), so saved vehicle ids and the rest of the
// seeded city stay as they were.
{
  const T12 = monuments.list.find(m => m.id === 'airport_t12');
  if (T12) {
    let sd = 7121; const rnd = () => ((sd = (sd * 1103515245 + 12345) >>> 0) / 4294967296);
    const pickR = L => L[Math.floor(rnd() * L.length)];
    const tea = airTea ? airTea.st.W(0, 0) : { x: 400, z: -5475 };
    const STRIPS = [[61.4, 67.6], [71.6, 77.2], [80.8, 85.6]], U0 = 15, U1 = 62, BAY = 2.6;
    const headV = Math.atan2(-Math.cos(T12.a), Math.sin(T12.a)); // along the terminal's +v (local +v in world: (sin a, cos a))
    // the terminal's model paves the bays (LotPave): only their white lines are drawn here, over it
    const lines = canvasTex(64, (g, S) => { g.clearRect(0, 0, S, S); g.fillStyle = '#ecece6'; g.fillRect(0, 0, 3, S * 0.92); });
    const padMat = new THREE.MeshLambertMaterial({ map: lines, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    let nCar = 0, nMoto = 0;
    for (const [v0, v1] of STRIPS) {
      const vm = (v0 + v1) / 2, c = monuments.W(T12, (U0 + U1) / 2, vm), n = Math.round((U1 - U0) / BAY);
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(n * BAY, v1 - v0).rotateX(-Math.PI / 2), padMat);
      const uv = pad.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * n, uv.getY(i));
      pad.position.set(c.x, 0.03, c.z); pad.rotation.y = T12.a; pad.receiveShadow = true; pad.renderOrder = 2; scene.add(pad);
      const nose = rnd() < 0.5 ? 0 : Math.PI; // a row parks nose in, mostly the same way
      for (let k = 0; k < n; k++) {
        const u = U0 + (k + 0.5) * BAY * (U1 - U0) / (n * BAY), p = monuments.W(T12, u, vm);
        if (Math.hypot(p.x - tea.x, p.z - tea.z) < 5.5 || rnd() > 0.74) continue; // the tea stall; empty bays
        const r = rnd(), a0 = headV + (rnd() < 0.85 ? nose : Math.PI - nose);
        const put = (t, q, a, color) => {
          if (!VT[t] || !vehOK(q.x, q.z, a, t)) return;
          const v = { id: veh.length, t, x: q.x, z: q.z, a, color, fuel: Math.round(5 + rnd() * 60), driven: false, moved: false, lot: true };
          veh.push(v); gAdd(vehGrid, v.id, q.x, q.z); parkCheck(v); t === 'moto' ? nMoto++ : nCar++;
        };
        if (r < 0.22) { // two or three motorcycles side by side in one bay
          const m = rnd() < 0.5 ? 2 : 3;
          for (let j = 0; j < m; j++) put('moto', monuments.W(T12, u - BAY / 2 + BAY * (j + 0.5) / m, vm + (rnd() - 0.5) * 0.6), a0 + (rnd() - 0.5) * 0.25, pickR(MOTO_COLS));
        } else put('sedan', monuments.W(T12, u + (rnd() - 0.5) * 0.25, vm), a0 + (rnd() - 0.5) * 0.06, pickW_(SEDAN_COLS, rnd));
      }
    }
    console.log('[load] airport car park:', nCar, 'cars,', nMoto, 'motorcycles');
  }
}
{ const s = M.spots.ghat; await world.ready(s[0], s[1]); const p = nearestRoadPoint(s[0], s[1], 2, 300); GHAT = { x: p.x, z: p.z }; }
console.log('[load] story areas (6 survivors + Sadarghat) placed in', Math.round(performance.now() - storyT0), 'ms');
const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 260, 12, 1, true).translate(0, 130, 0), new THREE.MeshBasicMaterial({ color: 0xf6b93b, transparent: true, opacity: 0.28, depthWrite: false, fog: false, side: THREE.DoubleSide }));
const pinBeam = new THREE.Mesh(beam.geometry, new THREE.MeshBasicMaterial({ color: 0xe8317a, transparent: true, opacity: 0.3, depthWrite: false, fog: false, side: THREE.DoubleSide }));
scene.add(beam);
pinBeam.visible = false;
const NAVG = buildRoadGraph(M); // road graph for GPS routes (nav.js: snapped junctions, one-way streets, road classes)
// the moving traffic with people in it (traffic.js, drivers.js): in dev mode and the opening; it stops dead at the white light
const traffic = createTraffic({ THREE, scene, NG: NAVG, M, MOD, VT,
  createInterp, cabins: Object.fromEntries(['sedan', 'bus'].filter(t => MOD[t].cabin?.geos).map(t => [t, mergeGeometries(MOD[t].cabin.geos.map(g => lighter(THREE, g, 0.05)))])),
  body: { add: c => phys.addParked(TID + c.n, c.t, c.x, c.y || 0, c.z, c.a), move: c => phys.moveParked(TID + c.n, c.x, c.y || 0, c.z, _q.setFromAxisAngle(UP, c.a)), remove: c => phys.removeParked(TID + c.n), awake: c => phys.parkedAwake(TID + c.n) },
  fleet, mats: { cabin: MOD.sedan.cabin?.mat, glass: new THREE.MeshPhongMaterial({ color: 0x2c3c48, transparent: true, opacity: 0.38, shininess: 100, specular: 0x9aa4aa, depthWrite: false }), paint: k => paintMat(k), trim: new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: 0x555555 }), blob: blobMat },
  blocked(x, z, r) { // a parked (or abandoned) vehicle at this point of the lane
    let hit = false;
    gQuery(vehGrid, x, z, r + 6, i => { const v = veh[i]; if (hit || v.blocked || v.driven) return; const T = VT[v.t], fx = Math.cos(v.a), fz = -Math.sin(v.a), dx = x - v.x, dz = z - v.z;
      if (Math.abs(dx * fx + dz * fz) < T.hl + r * 0.5 && Math.abs(dx * fz - dz * fx) < T.hw + r * 0.5) hit = true; });
    return hit;
  },
  obstacles() { // the people and vehicles the traffic must not run into
    const out = [player.veh ? { x: player.x, z: player.z, r: VT[player.veh.t].hl, w: 1.6, player: true } : { x: player.x, z: player.z, r: 0.6, player: true }];
    for (const Rm of remotes.values()) if (Rm.has) out.push(Rm.s.veh ? { x: Rm.s.veh.x, z: Rm.s.veh.z, r: VT[Rm.s.veh.t] ? VT[Rm.s.veh.t].hl : 2, w: 1.6, player: true } : { x: Rm.s.x, z: Rm.s.z, r: 0.6 });
    return out;
  },
  honk(x, z, t) { const d = Math.hypot(x - player.x, z - player.z); if (d < 70) playSnd(t === 'bus' ? 'horn_bus' : t === 'cng' ? 'horn_beep' : 'horn_car', 0.28 * (1 - d / 70), 0.95 + Math.random() * 0.1, 0, 'amb'); },
});
trafficNear = (x, z) => traffic.near(x, z, 8);
const _tdir = new THREE.Vector3(); let trafficWant = 1, trafficHum = null, trafSend = 0, trafSent = 0; // trafficWant: the console's 'traffic' command, 0..1
let route = null, routeKey = '', routeFrom = { x: 1e9, z: 1e9 }, cityMap = null;
const gps = makeGpsStrip(THREE, { heightAt: roads.heightAt }); scene.add(gps.mesh); // the route on the road: moving chevrons, follows flyover decks
const navHud = createNavHud(document.body); // the turn-by-turn pill at the top
const _navV = new THREE.Vector3(); let navCache = { tg: null, label: '' };
const activePin = () => game.pins.find(p => p.n === game.pin) || game.pins[game.pins.length - 1] || null;
function navTarget() { const p = activePin(); if (p) return { x: p.x, z: p.z, pin: p }; const o = objective(); return o ? { x: o.x, z: o.z, pin: null } : null; }
function updateRoute(force) {
  const tg = navTarget(), mode = player.veh ? 'drive' : 'walk', key = tg ? Math.round(tg.x) + ',' + Math.round(tg.z) + ',' + mode : '';
  if (!tg) { if (route) { route = null; routeKey = ''; gps.setRoute(null); cityMap?.markDirty(); } return; }
  const off = route ? (routeGuide(route, player.x, player.z)?.off ?? 0) : 0;
  if (!force && key === routeKey && off < 30 && Math.hypot(player.x - routeFrom.x, player.z - routeFrom.z) < 35) return;
  const dir = player.veh ? { x: Math.cos(player.veh.a), z: -Math.sin(player.veh.a) } : null;
  route = navRoute(NAVG, player.x, player.z, tg.x, tg.z, { mode, y: player.y, dir: dir && Math.abs(drive?.speed || 0) > 2 ? dir : null })
    || { pts: [[player.x, player.z], [tg.x, tg.z]], len: Math.hypot(tg.x - player.x, tg.z - player.z) };
  route.pin = !!tg.pin; routeKey = key; routeFrom = { x: player.x, z: player.z }; gps.setRoute(route); cityMap?.markDirty();
}
// in-world pin markers: a pink light with the pin's number floating on top
const pinMarks = [];
for (let k = 0; k < 9; k++) {
  const g = new THREE.Group(), b = new THREE.Mesh(beam.geometry, new THREE.MeshBasicMaterial({ color: 0xe8317a, transparent: true, opacity: 0.3, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  const c = document.createElement('canvas'); c.width = c.height = 128; const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, fog: false })); sp.renderOrder = 12;
  g.add(b, sp); g.visible = false; scene.add(g); pinMarks.push({ g, b, sp, c, tex, n: -1, act: null });
}
function updatePins() {
  const act = activePin();
  pinMarks.forEach((m, k) => {
    const p = game.pins[k]; if (!p) { m.g.visible = false; return; }
    const d = Math.hypot(p.x - player.x, p.z - player.z), isAct = p === act;
    m.g.visible = d > 8; m.g.position.set(p.x, 0, p.z);
    m.b.material.opacity = isAct ? 0.42 : 0.16; m.b.scale.set(isAct ? 1 : 0.6, 1, isAct ? 1 : 0.6);
    const sc = clamp(d / 18, 1.2, 14); m.sp.scale.set(sc, sc, 1); m.sp.position.y = Math.min(40, 3 + d * 0.08);
    if (m.n !== p.n || m.act !== isAct) {
      const g = m.c.getContext('2d'); g.clearRect(0, 0, 128, 128);
      g.fillStyle = isAct ? '#e8317a' : '#c26a8f'; g.strokeStyle = '#fff'; g.lineWidth = 8; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#fff'; g.font = '800 70px "Baloo Da 2", sans-serif'; g.textAlign = 'center'; g.fillText(digits(p.n), 64, 88);
      m.tex.needsUpdate = true; m.n = p.n; m.act = isAct;
    }
  });
  if (act && !act.reached && Math.hypot(act.x - player.x, act.z - player.z) < 15) { act.reached = true; say(t('You reached pin {n}.', { n: act.n })); }
}

// ================================================================ player, stats, inventory
const S = {}, inv = {};
const player = { x: 0, z: 0, y: 0, vy: 0, yaw: 0, pitch: 0, r: 0.4, veh: null };
// the walker: a kinematic capsule (autostep 0.35 m, 40 deg slopes). Metro stations and street furniture (cones and
// barriers included) have no physics colliders for the walker, so their 2D lookups run after each physics move.
const pc = phys.createCharacter({ x: 0, y: 0, z: 0, r: player.r, h: 1.75, extra: {
  heightAt: (x, z, y) => metro.heightAt(x, z, y),
  collide: (p, r, y) => { const a = metro.collide(p, r, y), b = props.collide(p, r, y); return a || b; },
} });
/** Put the player somewhere directly (spawn, load, metro, getting out): keeps the physics character in step. */
function placePlayer(x, y, z) { player.x = x; player.y = y; player.z = z; player.vy = 0; pc.teleport(x, y, z); }
const spawn = spawnPt; // chosen beside Rahim while his area was loaded (story section)
const DAY_SECONDS = 600; // one in-game day = 10 real minutes
let game = { t: 8, day: 1, kills: 0, dead: false, paused: true, bat: 1, q: 0, qa: false, ayeshaT: 0, pins: [], won: false, char: null, tp: false };
const perk = k => !!game.char && mapBg(game.char.bg) === k; // (old saves: 'rickshaw' is now 'driver')
const weather = { rain: 0, target: 0, left: 0, flood: 0, did1: false, flash: 0 };

const batMesh = makeBat(THREE); // hardsurface.js: [handle, blade]
batMesh.position.set(0.34, -0.42, -0.8); batMesh.scale.setScalar(0.85); camera.add(batMesh);
let swingT = 0, batK = 0; // batK: 0 the bat is put away, 1 in the hand
const poseBat = (m, t) => { const s = t > 0 ? Math.sin((1 - t / 0.45) * Math.PI) : 0; m.rotation.set(-0.5 - s * 1.3, s * 0.9, -0.35 - s * 0.6); };
const poseHeavy = (m, u) => { const up = Math.sin(Math.min(1, u / 0.38) * Math.PI / 2), dn = u < 0.38 ? 0 : Math.min(1, (u - 0.38) / 0.12), back = u < 0.62 ? 1 : 1 - (u - 0.62) / 0.38, k = (up * 0.95 - dn * 2.6) * Math.max(0, back); m.rotation.set(-0.5 + k, 0, -0.35 + 0.35 * up * Math.max(0, back)); m.position.y = -0.42 + 0.3 * up * (1 - dn) + (u > 0.62 ? 0 : -0.06 * dn); m.position.x = 0.34 - 0.16 * up * Math.max(0, back); };
// ---- tracers (trails.js): called once a frame before drawing
const trV = new THREE.Vector3(), trGhost = new THREE.Object3D(); trGhost.rotation.order = batMesh.rotation.order;
const headOf = o => { if (o.userData.trHead === undefined) { let h = null, l = null; o.traverse(c => { if (/^(mixamorig:?)?Head$/.test(c.name)) h ||= c; if (c.name === 'Lantern') l = c; }); o.userData.trHead = h; o.userData.trLamp = l;
  // each eye's middle in the head bone's own space, from the model's Eyes mesh (null: guessed from the head)
  let E = null; if (h) o.traverse(c => { if (E || !c.isSkinnedMesh || !/eye|glow/i.test(c.name + ' ' + c.material.name)) return; const i = c.skeleton.bones.indexOf(h); if (i < 0) return; const P = c.geometry.attributes.position, S = [[0, 0, 0, 0], [0, 0, 0, 0]], v = new THREE.Vector3(); c.geometry.computeBoundingBox(); const mid = c.geometry.boundingBox.getCenter(v).x; for (let k = 0; k < P.count; k++) { const s = S[P.getX(k) > mid ? 1 : 0]; s[0] += P.getX(k); s[1] += P.getY(k); s[2] += P.getZ(k); s[3]++; } if (S[0][3] && S[1][3]) E = S.map(s => new THREE.Vector3(s[0] / s[3], s[1] / s[3], s[2] / s[3]).applyMatrix4(c.bindMatrix).applyMatrix4(c.skeleton.boneInverses[i])); });
  o.userData.trEyes = E; } return o.userData; };
const EYES = { nishi: [2.6, 0.42, 0.10], petni: [2.4, 0.16, 0.10], daanob: [2.8, 0.60, 0.08], chaya: [1.5, 0.12, 0.30] }, TAIL = [2.4, 0.10, 0.05];
function drawTrails() {
  const now = performance.now() / 1000, dark = 1 - dayNow;
  if (swingT > 0.02 && batMesh.visible && !game.tp) { // the bat in the hand: where it was in the last tenth of a second, from the swing itself
    const A = [], B = [], k = 14; trGhost.position.copy(batMesh.position); trGhost.scale.copy(batMesh.scale);
    for (let i = 0; i < k; i++) { const t = swingT + i * 0.0085; if (t > 0.45) break; poseBat(trGhost, t); trGhost.updateMatrix(); A.push(new THREE.Vector3(0, 0.41, 0).applyMatrix4(trGhost.matrix).applyMatrix4(camera.matrixWorld)); B.push(new THREE.Vector3(0, 0.16, 0).applyMatrix4(trGhost.matrix).applyMatrix4(camera.matrixWorld)); }
    const e = 0.45 + 0.75 * dayNow; trails.sheet('bat', A, B, { color: game.bat > 1 ? [e * 1.2, e * 1.05, e * 0.9] : [e, e * 1.05, e * 1.2] });
  } else if ((swingT > 0.02 || (heavyT > 0.35 && heavyT < 0.62)) && game.tp && playerChar?.bat) { playerChar.bat.localToWorld(trV.set(0, 0, 0.5)); const e = 0.45 + 0.75 * dayNow; trails.point('bat3', trV, { color: [e, e, e * 1.15], width: 0.07, life: 0.14 }); }
  if (dark > 0.35) {
    const tails = (key, g, t, speed, k) => { if (Math.abs(speed) < 5) return; (MOD[t]?.lights?.tail || []).slice(0, 2).forEach((p, i) => { trails.point(key + i, g.localToWorld(trV.set(p[0] - 0.05, p[1], p[2])), { color: TAIL.map(c => c * k * dark), width: 0.055, life: 0.34 }); }); };
    if (drive?.lightsOn) tails('me', drive.dash ? drive.rig.root : drive.g, drive.v.t, drive.speed, 1);
    for (const R of remotes.values()) if (R.has && R.veh && R.s.veh?.lights) tails('r' + R.id, R.veh.m.g, R.s.veh.t, R.s.veh.speed || 0, 1);
    const eye = (key, o, v, x, z) => {
      if (Math.hypot(x - player.x, z - player.z) > 45) return; const H = headOf(o);
      if (H.trLamp) return trails.point(key, H.trLamp.getWorldPosition(trV), { color: [1.5 * dark, 0.75 * dark, 0.22 * dark], width: 0.06, life: 0.5 });
      if (!H.trHead) return; const c = EYES[v] || EYES.nishi, s = Math.sin(o.rotation.y), k = Math.cos(o.rotation.y); H.trHead.getWorldPosition(trV); const hx = trV.x + s * 0.12, hy = trV.y + 0.07, hz = trV.z + k * 0.12;
      for (const e of [-1, 1]) trails.point(key + e, H.trEyes ? H.trHead.localToWorld(trV.copy(H.trEyes[e > 0 ? 1 : 0])).add(trGhost.position.set(s * 0.02, 0, k * 0.02)) : trV.set(hx + k * e * 0.035, hy, hz - s * e * 0.035), { color: c.map(q => q * dark), width: 0.014, life: 0.42, dot: 0.013 });
    };
    for (const e of enemies) if (e.hp > 0) eye('n' + e.aid, e.g, e.v, e.x, e.z);
    for (const r of rNishi.values()) eye('c' + r.id, r.g, r.v, r.g.position.x, r.g.position.z);
  }
  trails.update(camera, now);
}

const barrels = [], lightPool = [];
for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xffa050, 0, 22, 1.7); scene.add(l); lightPool.push(l); }
// Every light costs every lit pixel, even at intensity 0. The fire and torch lights only exist at night (and the torch
// whenever it is on), so daytime frames skip them. Each material keeps a compiled shader per light setup, and both
// setups are compiled while loading (warmShaders), so dusk and dawn do not stall.
let lightsNight = true;
function setNightLights(on) {
  if (on === lightsNight) return; lightsNight = on;
  campLight.visible = on; for (const l of lightPool) l.visible = on;
}
const barrelGeo = drumGeo(THREE), barrelWood = woodGeo(THREE, 'drum');
const barrelMat = new THREE.MeshStandardMaterial({ ...pbrSet('rust'), color: 0xc8b0a0, roughness: 1, side: THREE.DoubleSide }); // a rusted oil drum (CC0 ambientCG Rust009)
function placeBarrel(x, z) {
  const g = new THREE.Group();
  const y = groundAt(x, z), drum = new THREE.Mesh(barrelGeo, barrelMat), wood = new THREE.Mesh(barrelWood, woodMat); drum.castShadow = drum.receiveShadow = true; wood.rotation.y = x * 3; g.add(drum, wood);
  const fire = fires.add({ x, y: y + 0.80, z, h: 1.0, w: 0.28, coal: 0.32 }); g.position.set(x, y, z); scene.add(g); // (fire.js)
  const light = lightPool.find(l => !barrels.some(b => b.light === l)) || null;
  if (light) light.position.set(x, y + 1.7, z);
  barrels.push({ x, z, g, fire, light });
  refreshSafe();
}
// fires the Nishi will not enter: the player's barrels and the survivors' camp fires (no-go circles for ai.js). Rebuilt
// only when a barrel is lit, burns out or the world resets, so update() passes the same array every frame.
const SAFE_R = 12, safeList = [];
function refreshSafe() {
  safeList.length = 0;
  for (const b of barrels) safeList.push({ x: b.x, z: b.z, r: SAFE_R });
  for (const n of Object.values(npcObjs)) safeList.push({ x: n.fx, z: n.fz, r: SAFE_R });
  for (const z of marks.safe) safeList.push(z); // Baitul Mukarram: the Nishi do not come in
}
refreshSafe();
function buildBarrel() {
  if (player.veh) return say(t('Get out of the vehicle first.'));
  const cost = perk('mechanic') ? 3 : 4;
  if (inv.scrap < cost) return say(t('A fire barrel needs {c} scrap. You have {n}.', { c: cost, n: inv.scrap }));
  if (!coop() && barrels.length >= 4) { const old = barrels.shift(); fires.remove(old.fire); scene.remove(old.g); if (old.light) old.light.intensity = 0; refreshSafe(); say(t('Your oldest fire burned out.')); }
  const p = freeSpot(player.x - Math.sin(player.yaw) * 1.8, player.z - Math.cos(player.yaw) * 1.8, 0.6); if (!p) return say(t('No room here.'));
  inv.scrap -= cost; renderInv(); placeBarrel(p.x, p.z); if (coop()) { coopTrimBarrels(); net.barrel(p.x, p.z); }
  doAct('PickUp', { speed: 1.4 }); say(t('Fire barrel lit. Nishi will not come near it.')); sfx('pick');
}

// ================================================================ Nishi
const enemies = [];
const eGeo = new THREE.ConeGeometry(0.45, 2.1, 7).translate(0, 1.05, 0);
const eMat = new THREE.MeshLambertMaterial({ color: 0x0a0a14, transparent: true, opacity: 0.9 });
const eyeGeo = new THREE.SphereGeometry(0.06, 6, 6), eyeMat = new THREE.MeshBasicMaterial({ color: 0xff5530, fog: false });
// Four kinds (models: tools/blender/make_nishi_variants.py; behaviour: ai.js NISHI_TYPES):
//   nishi   the hooded night-caller: balanced                          hp 3, hit 11
//   chaya   a shadow: thin, fast, flanks wide, flickers; one bat hit   hp 1, hit 7
//   petni   pale, long-haired, wailing: hangs back while the others hunt, her wail rouses and enrages them   hp 3, hit 9
//   daanob  a hunched brute: slow, shrugs off the bat, a 0.8 s wind-up you can step away from, then a heavy blow   hp 7, hit 26
const NISHI_KIND = {
  nishi: { hp: 3, dmg: 11, killed: 'The Nishi breaks into smoke.', run: 'You run the Nishi down. It bursts into smoke.' },
  chaya: { hp: 1, dmg: 7, killed: 'The Chaya flickers out.', run: 'You run the Chaya down. It scatters like smoke.', hint: 'A Chaya: a fast shadow. Fragile, but it comes from the side.' },
  petni: { hp: 3, dmg: 9, killed: 'The Petni shrieks and dissolves.', run: 'You run the Petni down. Her wail cuts off.', hint: 'A Petni is wailing. Her cry calls the other Nishi. Find her first.' },
  skondhokata: { hp: 5, dmg: 18, killed: 'The Skondhokata drops his lantern and is gone.', run: 'You run the Skondhokata down. His lantern rolls away, still lit.', hint: 'A Skondhokata: a headless man with a lantern. He cannot see you; keep out of his lantern light.' },
  daanob: { hp: 7, dmg: 26, killed: 'The Daanob crumbles into ash.', run: 'You ram the Daanob. It bursts into ash.', hint: 'A Daanob. It is slow, but its blow is heavy. Step back when it raises its arms.' },
};
const nishiHinted = new Set(); // per session: each kind is introduced once (nothing about Nishi is saved)
// the mix by night and hour: day 1 is mostly plain Nishi; later nights and the dead of night bring more Chaya and Daanob;
// Petni are rare, at most 1 near the player (2 from night 3)
function pickNishiVariant() {
  const depth = Math.max(0, Math.sin(Math.PI * (((game.t - 19 + 24) % 24) / 10))), dd = game.day - 1; // 0 at dusk and dawn, 1 at midnight
  let petniNear = 0; for (const e of enemies) if (e.v === 'petni' && e.hp > 0 && Math.hypot(e.x - player.x, e.z - player.z) < 150) petniNear++;
  let skNear = 0; for (const e of enemies) if (e.v === 'skondhokata' && e.hp > 0 && Math.hypot(e.x - player.x, e.z - player.z) < 150) skNear++;
  const w = { nishi: 1, chaya: Math.min(0.9, 0.06 + 0.14 * dd + 0.2 * depth), daanob: dd ? Math.min(0.6, 0.08 * dd + 0.15 * depth) : 0.04 * depth,
    skondhokata: dd && !skNear ? 0.04 + 0.03 * Math.min(dd, 3) + 0.04 * depth : 0, // the headless lantern man: from night 2, one at a time
    petni: petniNear < (game.day >= 3 ? 2 : 1) ? 0.03 + 0.03 * Math.min(game.day, 4) + 0.05 * depth : 0 };
  let r = Math.random() * (w.nishi + w.chaya + w.daanob + w.petni + w.skondhokata);
  for (const k of ['chaya', 'daanob', 'petni', 'skondhokata']) { if ((r -= w[k]) < 0) return k; }
  return 'nishi';
}
// A Nishi appears 35-75 m away on walkable ground, out of sight behind buildings when possible, never within 16 m of a
// fire (or at x, z from the console: __game.spawnNishi('daanob', x, z)). ai.js then drives it: prowling in loose groups,
// flanking round blocks to the player, lurking at the edge of firelight, retreating and fading at dawn.
// enemies[i] = { aid, v, g, ch, x, y, z, hp, ph, hitT } (x/y/z copied from the agent).
function spawnNishi(variant, x, z) {
  const v = NISHI_KIND[variant] ? variant : pickNishiVariant();
  for (let k = 0; k < 6; k++) {
    const p = x !== undefined ? { x, z } : ai.randomPointNear(player.x, player.z, 75, { min: 35, kind: 'nishi', hidden: k < 4 });
    if (!p) continue;
    if (x === undefined && (Math.abs(p.x) > HX || Math.abs(p.z) > HZ || inWater(p.x, p.z) || insideSafe(p.x, p.z, safeList, 4) >= 0)) continue;
    const nc = charOK ? makeNishi(v) : null;
    const g = nc ? nc.root : new THREE.Group();
    if (nc) nc.play('Float', 0, rand(0.85, 1.15) * (v === 'chaya' ? 1.2 : 1));
    else { const e1 = new THREE.Mesh(eyeGeo, eyeMat), e2 = new THREE.Mesh(eyeGeo, eyeMat); e1.position.set(-0.1, 1.75, 0.3); e2.position.set(0.1, 1.75, 0.3); g.add(new THREE.Mesh(eGeo, eMat), e1, e2); }
    g.position.set(p.x, 0, p.z); scene.add(g);
    const aid = ai.addAgent('nishi', { x: p.x, y: 0, z: p.z }, { variant: v, speed: rand(...NISHI_TYPES[v].speed) + game.day * 0.15 });
    enemies.push({ aid, v, g, ch: nc, x: p.x, y: 0, z: p.z, hp: NISHI_KIND[v].hp, ph: Math.random() * 6, hitT: 0 });
    if (NISHI_KIND[v].hint && !nishiHinted.has(v) && v !== 'petni') { nishiHinted.add(v); say(t(NISHI_KIND[v].hint)); } // the Petni's comes with her first wail
    return aid;
  }
  return null;
}
function removeEnemy(i) { const e = enemies[i]; scene.remove(e.g); ai.removeAgent(e.aid); enemies.splice(i, 1); }
// a Nishi broken by the bat or a vehicle: kill message, Death clip, a soft dissolving hiss
function breakNishi(e, msg) {
  e.hp = 0; ai.kill(e.aid); game.kills++; if (e.v === 'petni') petniKilled++; e.ch?.once('Death'); nishiSound(e, 'death'); say(t(msg));
}
// subtle synthesised cues per kind, quieter with distance
function nishiSound(e, what) {
  if (!AC) return;
  const k = clamp(1 - Math.hypot(e.x - player.x, e.z - player.z) / 50, 0.1, 1), v = e.v;
  if (what === 'start') {
    if (v === 'daanob') { tone(70, 52, 0.75, 'sawtooth', 0.07 * k); noiseBurst(0.7, 180, 0.09 * k); } // a low growl: the wind-up
    else if (v === 'chaya') { tone(1200, 1900, 0.08, 'sine', 0.025 * k); noiseBurst(0.06, 3000, 0.03 * k); }
    else if (v === 'petni') tone(700, 420, 0.25, 'triangle', 0.035 * k);
    else if (v === 'skondhokata') { tone(330, 290, 0.3, 'square', 0.02 * k); noiseBurst(0.2, 600, 0.06 * k); } // the lantern rattles; a grunt from no mouth
    else noiseBurst(0.16, 1500, 0.05 * k); // a hiss
  } else if (what === 'slam') { noiseBurst(0.3, 260, 0.25 * k); tone(55, 32, 0.35, 'square', 0.12 * k); }
  else if (what === 'wail') { tone(480, 760, 0.7, 'sine', 0.045 * k); tone(760, 380, 1.1, 'triangle', 0.035 * k, 0.6); tone(500, 520, 1.6, 'sine', 0.02 * k, 0.2); }
  else if (what === 'death') { noiseBurst(0.6, 900, 0.05 * k); tone(220, 90, 0.5, 'sine', 0.03 * k); if (v === 'petni') tone(1200, 400, 0.4, 'sawtooth', 0.03 * k); }
}
const enemyOf = id => enemies.find(q => q.aid === id);
// an attack begins (Attack clip; the Daanob's wind-up starts here), then lands in reach (1.4 m on foot, more for the
// Daanob, beside the car when driving; similar height; per-kind cooldown; not while it shies from a fire): damage
ai.onAttackStart(id => { const e = enemyOf(id); if (!e || e.hp <= 0) return; e.ch?.once('Attack'); nishiSound(e, 'start'); if (Math.hypot(e.x - player.x, e.z - player.z) < 14) scape.stinger(); });
ai.onAttack(id => {
  const e = enemyOf(id); if (!e || e.hp <= 0) return;
  if (coop() && (coopAITgt !== null || game.downed)) return;
  const v = player.veh;
  if (e.v === 'daanob') nishiSound(e, 'slam');
  S.hp -= NISHI_KIND[e.v].dmg * (v ? VT[v.t].protect : 1); hurtT = e.v === 'daanob' ? 0.8 : 0.5; sfx('hurt');
});
ai.onAttackMiss(id => { const e = enemyOf(id); if (!e || e.hp <= 0) return; nishiSound(e, 'slam'); if (!nishiHinted.has('dodge')) { nishiHinted.add('dodge'); say(t("You dodged the Daanob's blow.")); } });
ai.onWail(id => {
  const e = enemyOf(id); if (!e) return;
  if (e.ch?.hasClip('Wail')) e.ch.play('Wail', 0.25); // back to Float when the wail ends (enemies loop)
  nishiSound(e, 'wail');
  if (!nishiHinted.has('petni')) { nishiHinted.add('petni'); say(t(NISHI_KIND.petni.hint)); }
});

// ================================================================ stray dogs (ai.js agents, dog.glb)
// 4-6 strays roam the streets within ~120 m by day; they bark at the player, run from Nishi and from vehicles coming at
// them, and slip away at night. Harmless. dogs[i] = { aid, g, ch, pose, poseT, d }
const dogs = [], DOG_COATS = [[0xb5793f], [0xd9b27c], [0x1c1a18], [0x5b3a26], [0xb5793f, 0xf2efe8], [0xd9b27c], [0xb5793f]];
const dogBox = new THREE.BoxGeometry(0.28, 0.42, 0.85).translate(0, 0.42, 0), dogHeadBox = new THREE.BoxGeometry(0.2, 0.2, 0.26).translate(0, 0.68, 0.45);
// the strays are not only dogs: cats, goats and the odd cow wander the streets too (the owner's rigged animals,
// assets/rigged/animals, rigged.js). They use the dogs' AI; their "bark" is a hiss, a bleat or a moo, their sniffing a
// sit or a graze. A stray's coat index says what it is (0-6 dogs, STRAY_KIND below for the others), so co-op peers
// draw the same animal.
const STRAY_KIND = { 100: 'cat', 101: 'goat', 102: 'cow' };
const STRAY_POSE = { cat: { Bark: 'Hiss', Sniff: 'Sit' }, goat: { Bark: 'Bleat', Sniff: 'Graze' }, cow: { Bark: 'Moo', Sniff: 'Graze' } };
const STRAY_SPEED = { cat: [1.3, 1.9], goat: [0.9, 1.3], cow: [0.6, 0.9] };
const ANIMALS = Object.fromEntries((await Promise.all(['cat', 'goat', 'cow', 'crow'].map(k => loadRig(`assets/rigged/animals/${k}.glb`).then(a => [k, a]).catch(e => { console.warn(k + '.glb unavailable', e); return [k, null]; })))).filter(x => x[1]));
function pickStray() { const r = Math.random(); return r < 0.55 ? (Math.random() * DOG_COATS.length | 0) : r < 0.75 ? 100 : r < 0.9 ? 101 : 102; }
function makeStray(ci) { // -> { g, ch, kind }: ch has play(name, fade, speed) and update(dt), or is null (a box placeholder)
  const kind = STRAY_KIND[ci] || 'dog';
  if (kind !== 'dog') {
    if (ANIMALS[kind]) { const ch = makeRig(ANIMALS[kind]); ch.play('Idle', 0); return { g: ch.root, ch, kind }; }
    ci = 0; // the model is missing: a dog instead
  }
  const [coat, patch] = DOG_COATS[ci] || DOG_COATS[0], ch = dogReady() ? makeDog(coat, patch) : null;
  if (ch) { ch.play('Idle', 0); return { g: ch.root, ch, kind: 'dog' }; }
  const m = new THREE.MeshLambertMaterial({ color: coat }), g = new THREE.Group(); g.add(new THREE.Mesh(dogBox, m), new THREE.Mesh(dogHeadBox, m)); return { g, ch: null, kind: 'dog' };
}
const strayPose = (kind, pose) => STRAY_POSE[kind]?.[pose] || pose;
let dogT = 0, dogWant = 7;
function spawnDog(at, coatIdx) { // at / coatIdx: a co-op host taking over the last host's dogs
  const p = at || ai.randomPointNear(player.x, player.z, 120, { min: 25 });
  if (!p || Math.abs(p.x) > HX || Math.abs(p.z) > HZ || inWater(p.x, p.z)) return;
  const ci = coatIdx ?? pickStray(), { g, ch, kind } = makeStray(ci), spd = STRAY_SPEED[kind] || [1.2, 1.7];
  g.position.set(p.x, 0, p.z); scene.add(g);
  dogs.push({ aid: ai.addAgent('dog', { x: p.x, y: 0, z: p.z }, { speed: rand(spd[0], spd[1]) }), g, ch, kind, pose: 'Idle', poseT: rand(3, 8), leaveT: rand(2, 12), d: 0, coat: ci });
}
function removeDog(i) { const dg = dogs[i]; scene.remove(dg.g); ai.removeAgent(dg.aid); dogs.splice(i, 1); }
function dogPose(dg, a, sp, dt) { // animation from the AI state
  if (a.state === 'flee') return 'Run';
  if (a.state === 'bark') return 'Bark';
  if (sp > 0.25) { dg.pose = 'Idle'; dg.poseT = rand(2, 6); return sp > 2.3 ? (sp > 4.5 ? 'Run' : 'Trot') : 'Walk'; }
  dg.poseT -= dt; // standing about: now and then lie down a while or sniff the ground
  if (dg.poseT <= 0) {
    dg.pose = dg.pose !== 'Idle' ? 'Idle' : Math.random() < 0.45 ? 'Lie' : 'Sniff';
    dg.poseT = dg.pose === 'Lie' ? rand(6, 14) : dg.pose === 'Sniff' ? rand(2, 4) : rand(3, 8);
  }
  return dg.pose;
}
// two quick low "wuf"s, quieter with distance
ai.onBark(id => {
  const dg = dogs.find(q => q.aid === id); if (!dg || !AC || dg.kind !== 'dog') return;
  const k = clamp(1 - dg.d / 45, 0.12, 1), lo = rand(0.9, 1.15);
  if (playSnd('dog_bark', 0.75 * k, lo)) return;
  for (const dl of [0, 0.17]) { tone(190 * lo, 105 * lo, 0.09, 'square', 0.1 * k, dl); noiseBurst(0.07, 800, 0.22 * k, dl); }
});
function updateDogs(dt, night) {
  dogT -= dt;
  if (dogT <= 0) { dogT = 1.2; if (!night && dogs.length < dogWant && !metro.riding() && (!coop() || net.isHost)) spawnDog(); }
  const v = player.veh, D = drive, fast = v && D && Math.abs(D.speed) > 5;
  for (let i = dogs.length - 1; i >= 0; i--) {
    const dg = dogs[i], a = ai.agent(dg.aid);
    if (!a) { removeDog(i); continue; }
    const d = dg.d = Math.hypot(a.x - player.x, a.z - player.z);
    if (d > 180) { removeDog(i); continue; }
    if (night && a.state !== 'flee' && d > 35 && (dg.leaveT -= dt) <= 0) { removeDog(i); continue; } // slipped away for the night
    if (fast && Math.hypot(a.x - v.x, a.z - v.z) < 6 && Math.abs((v.y || 0) - a.y) < 2) ai.scare(dg.aid, v.x, v.z, 3);
    dg.g.position.set(a.x, a.y, a.z); dg.g.rotation.y = a.yaw;
    if (dg.ch && d < 90) {
      const sp = Math.hypot(a.vx, a.vz), pose = dg.anim = strayPose(dg.kind, dogPose(dg, a, sp, dt));
      dg.ch.play(pose, 0.3, pose === 'Walk' ? clamp(sp / 1.4, 0.6, 1.4) : pose === 'Trot' ? clamp(sp / 3, 0.7, 1.4) : pose === 'Run' ? clamp(sp / 6, 0.7, 1.3) : 1);
      dg.ch.update(dt);
    }
  }
}

// ================================================================ driving
let drive = null; // { v, g, wheels, speed, steer, heads, tails, horn }
const camState = { yaw: 0, pitch: 0.18, pos: new THREE.Vector3() };
let beamTexC = null; const LAMP_COL = new THREE.Color(0xfff1d6);
function beamTex() { // two lamp lobes fading out ahead and to the sides (u = ahead, v = across)
  if (beamTexC) return beamTexC;
  const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d'), img = g.createImageData(128, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) {
    const u = x / 127, w = (y / 63) * 2 - 1, spread = 0.35 + 0.65 * u; // the beam widens as it goes
    const lobe = Math.max(Math.exp(-(((w - 0.33) / (0.38 * spread)) ** 2)), Math.exp(-(((w + 0.33) / (0.38 * spread)) ** 2)), 0.6 * Math.exp(-((w / (0.7 * spread)) ** 2)));
    const along = Math.min(1, u * 5) * (1 - u) ** 0.7 * (0.55 + 0.45 * Math.min(1, u * 2.5)), a = Math.round(255 * Math.min(1, lobe * along * 1.25)), i = (y * 128 + x) * 4; // long and even, not a hot spot at the bumper
    img.data[i] = img.data[i + 1] = img.data[i + 2] = a; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); beamTexC = new THREE.CanvasTexture(c); return beamTexC;
}
let bikeKit = null; const SEAT_FOV = { moto: 76, rick: 74, van: 74, cng: 72 }; // (wide enough to see your hands on the bars)
function makeDriven(v) {
  const m = MOD[v.t], g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.PlaneGeometry(VT[v.t].hl * 2 + 0.6, VT[v.t].hw * 2 + 0.7).rotateX(-Math.PI / 2).translate(0, 0.21, 0), blobMat));
  // the rigged body (paint, trim and wheels that roll and steer); its glass, lamps and cabin are left to the parts below,
  // which sit in the same places and light up
  const rig = RIG[v.t] ? makeRig(RIG[v.t], { paint: v.color, hide: ['Glass', ...(m.cabin ? ['Cabin'] : [])] }) : null, lamps = {};
  if (rig) rig.root.traverse(o => { if (o.isMesh && (o.material.name === 'Head' || o.material.name === 'Tail')) { lamps[o.material.name] = o; o.material = new THREE.MeshBasicMaterial({ color: o.material.name === 'Head' ? 0x8e969c : 0x400000 }); o.castShadow = false; } }); // the model's own lamps: they lean and steer with it
  if (rig) { g.add(rig.root); if (v.t === 'bus') rig.open('DoorF', 1).open('DoorR', 1); } // the bus rides with its doors open, as before
  else {
    const paint = new THREE.Mesh(m.paint, paintMat(v.t, v.color));
    const trim = new THREE.Mesh(m.trim, new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: 0x555555 }));
    paint.castShadow = trim.castShadow = true; g.add(paint, trim);
  }
  if (m.plates) g.add(new THREE.Mesh(m.plates, new THREE.MeshLambertMaterial({ map: plateTexture() })));
  if (m.signs) g.add(new THREE.Mesh(m.signs, signMat()));
  const wmat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 40 }), wheels = [];
  if (!rig) m.wheelPos.forEach(([x, y, z], i) => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, z);
    const w = new THREE.Mesh(m.wheel, wmat); w.castShadow = true; if (z < 0) w.rotation.y = Math.PI;
    const spin = new THREE.Group(); spin.add(w); pivot.add(spin); g.add(pivot);
    wheels.push({ pivot, spin, front: i < m.steerWheels, flip: z < 0 ? -1 : 1 });
  });
  // headlamps: bright enough to light the road and kerbs some 40 m ahead (at 6 they lit almost nothing), aimed down the road
  const heads = m.lights.head.map(([x, y, z]) => { const l = new THREE.Object3D(); l.position.set(x + 0.12, y, z); Object.assign(l, { color: LAMP_COL, intensity: 0, distance: 90, angle: 0.44, target: new THREE.Object3D() }); l.userData.air = 0.04; l.target.position.set(x + 16, 0, z * 1.4); g.add(l, l.target); return l; }); // (where the lamps are, for the beams in the air; the light itself: setLamp)
  // the headlamp beam on the road: a soft, warm pool reaching about 22 m ahead (light from a lamp just skims a flat road,
  // so the spotlights alone lit little asphalt); additive, shown with the lamps on, stronger at night
  let beam = null;
  if (heads.length && !PEDAL.has(v.t)) {
    const len = v.t === 'sedan' || v.t === 'bus' ? 22 : 15, wid = v.t === 'sedan' ? 6.5 : v.t === 'bus' ? 7.5 : 4.5, x0 = VT[v.t].hl - 0.1;
    beam = new THREE.Mesh(new THREE.PlaneGeometry(len, wid).rotateX(-Math.PI / 2).translate(x0 + len / 2, 0.16, 0), new THREE.MeshBasicMaterial({ map: beamTex(), color: 0xfff0d0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true }));
    beam.renderOrder = 1; beam.visible = false; g.add(beam);
  }
  let tails, headMesh = null;
  if (m.fromGLB) { // the converted sedan: lamps that light up, see-through glass
    tails = lamps.Tail ? [] : m.tailLamp ? [new THREE.Mesh(m.tailLamp, new THREE.MeshBasicMaterial({ color: 0x400000 }))] : [];
    if (lamps.Head) headMesh = lamps.Head; else if (m.headLamp) { headMesh = new THREE.Mesh(m.headLamp, new THREE.MeshBasicMaterial({ color: 0x8e969c })); g.add(headMesh); }
    for (const t of tails) g.add(t);
    if (lamps.Tail) tails = [lamps.Tail];
    if (m.glass) { const gl = new THREE.Mesh(m.glass, new THREE.MeshPhongMaterial({ color: 0x2c3c48, transparent: true, opacity: 0.38, shininess: 100, specular: 0x9aa4aa, depthWrite: false })); gl.renderOrder = 2; g.add(gl); }
  } else if (lamps.Tail) { tails = [lamps.Tail]; headMesh = lamps.Head || null; } else tails = m.lights.tail.map(([x, y, z]) => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.3), new THREE.MeshBasicMaterial({ color: 0x400000 })); b.position.set(x, y, z); g.add(b); return b; });
  g.position.set(v.x, 0, v.z); g.rotation.y = v.a; scene.add(g);
  const interior = new THREE.Group(); g.add(interior);
  let cabin = null;
  const im = hex => new THREE.MeshLambertMaterial({ color: hex }), part = (geo, hex, x, y, z, rx = 0, ry = 0, rz = 0) => { const p = new THREE.Mesh(geo, im(hex)); p.position.set(x, y, z); p.rotation.set(rx, ry, rz); interior.add(p); return p; };
  if (v.t === 'sedan' && m.fromGLB) { // a cabin for five, seen through the glass (models.js sedanCabin)
    cabin = m.cabin ? m.cabin() : sedanCabin(); interior.add(cabin);
  } else if (v.t === 'bus' && m.cabin) { // the bus: seats, rails and the driver's cab, seen through its windows and doorways
    cabin = m.cabin(); interior.add(cabin);
  } else if (v.t === 'sedan') { // the built-in sedan: dashboard, steering wheel, pillars and seats for the driver's-seat view
    part(new THREE.BoxGeometry(0.45, 0.22, 1.5), 0x2a2a2e, 0.74, 0.9, 0);
    part(new THREE.BoxGeometry(0.16, 0.09, 0.46), 0x1d1d20, 0.56, 1.04, 0.36);
    part(new THREE.TorusGeometry(0.17, 0.022, 8, 26), 0x141416, 0.5, 0.97, 0.36, 0, Math.PI / 2, 0);
    part(new THREE.CylinderGeometry(0.03, 0.03, 0.25, 8), 0x141416, 0.62, 0.94, 0.36, 0, 0, Math.PI / 2 - 0.4);
    part(new THREE.BoxGeometry(1.3, 0.03, 1.25), 0xcfc8b8, -0.35, 1.43, 0);
    for (const sd of [-1, 1]) {
      part(new THREE.BoxGeometry(0.944, 0.07, 0.07), 0xe8e8e4, 0.535, 1.205, sd * 0.66, 0, 0, Math.atan2(0.45, -0.83));
      part(new THREE.BoxGeometry(0.08, 0.5, 0.06), 0x1a1a1c, -0.28, 1.18, sd * 0.7);
      part(new THREE.BoxGeometry(0.5, 0.12, 0.5), 0x3b3b40, -0.35, 0.72, sd * 0.36);
      part(new THREE.BoxGeometry(0.1, 0.62, 0.5), 0x3b3b40, -0.62, 1.0, sd * 0.36, 0, 0, 0.15);
    }
    part(new THREE.BoxGeometry(0.04, 0.06, 0.22), 0x111111, 0.2, 1.36, 0);
  }
  const alwaysIn = (v.t === 'sedan' && !!m.fromGLB) || (v.t === 'bus' && !!m.cabin); // seen through the glass from outside too
  interior.visible = alwaysIn || !game.tp;
  const dash = rig && v.t === 'moto' ? (bikeKit ||= bikeCockpit(THREE, mergeGeometries)).fit(rig) : null; // dials, levers and mirrors (bikeview.js)
  if (dash) for (const h of heads) dash.group.add(h, h.target); // the headlamp turns with the bars
  return { v, g, dash, wheels, rig, speed: 0, steer: 0, heads, tails, headMesh, beam, lightsOn: false, stallMsg: 0, interior, alwaysIn, cabin };
}
function nearestVehicle(maxD) {
  let best = null, bd = maxD;
  gQuery(vehGrid, player.x, player.z, 10, i => {
    const v = veh[i]; if (VT[v.t].static) return;
    const p = { x: player.x, z: player.z }, T = VT[v.t], c = Math.cos(v.a), s = Math.sin(v.a), dx = p.x - v.x, dz = p.z - v.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c, d = Math.hypot(Math.max(0, Math.abs(lx) - T.hl), Math.max(0, Math.abs(lz) - T.hw));
    if (d < bd) { bd = d; best = v; }
  });
  return best;
}
function enterVehicle(v) {
  gDel(vehGrid, v.id, v.x, v.z); v.driven = true; v.moved = true; player.veh = v;
  if (physParked.delete(v.id)) phys.removeParked(v.id);
  drive = makeDriven(v); batMesh.visible = false; camState.yaw = 0;
  v.pitch = v.roll = 0; drive.pv = phys.createVehicle(v.t, { x: v.x, y: v.y || 0, z: v.z, a: v.a });
  drive.dry = { x: v.x, y: v.y || 0, z: v.z, a: v.a };
  camState.pos.set(v.x - Math.cos(v.a) * 6, 3, v.z + Math.sin(v.a) * 6);
  const T = VT[v.t];
  say(v.t === 'rick' ? t('You climb on the rickshaw. Pedalling uses stamina. H rings the bell.') : v.t === 'van' ? t('You climb on the van-gari. Pedalling uses stamina. H rings the bell.') : t('{name}: fuel {f}%. H for the horn, T for headlights, R uses a fuel can.', { name: vehName(v), f: Math.round(v.fuel) }));
  refreshVehicles(player.x, player.z);
}
function exitVehicle() {
  hornStop();
  const v = player.veh, T = VT[v.t];
  if (Math.abs(drive.speed) > 3) return say(t('Slow down before getting out.'));
  { const q = drive.pv.pose(); v.x = q.x; v.y = q.y; v.z = q.z; v.a = q.a; v.pitch = q.pitch; v.roll = q.roll; } // where physics left it (decks too)
  const c = Math.cos(v.a), s = Math.sin(v.a), sx = s, sz = c; // +side = right of travel: driver's side in a right-hand-drive car
  let spot = null;
  const vy = v.y || 0;
  const sides = v.t === 'moto' ? [[-sx, -sz], [sx, sz]] : [[sx, sz], [-sx, -sz]]; // (a motorcycle: to its left)
  for (const [ox, oz] of sides) { const p = { x: v.x + ox * (T.hw + 0.8), z: v.z + oz * (T.hw + 0.8) }; if ((vy > 3 || !insideBuilding(p.x, p.z)) && Math.abs(groundAt(p.x, p.z, vy) - vy) < 0.8) { spot = p; break; } }
  const first = spot && Math.hypot(spot.x - v.x - sides[0][0] * (T.hw + 0.8), spot.z - v.z - sides[0][1] * (T.hw + 0.8)) < 0.01;
  if (!spot) spot = { x: v.x - c * (T.hl + 1), z: v.z + s * (T.hl + 1) };
  exitAnim = null; const E = ENTER[v.t]; if (first && game.tp && E && playerChar?.has(E[1]) && playerModel.parent) { playerModel.updateWorldMatrix(true, false); const q = playerModel.matrixWorld.elements, moto = v.t === 'moto', D = playerChar.info[E[1]].duration, speed = 1.9; exitAnim = { clip: E[1], speed, dur: D / speed, x: q[12], y: q[13], z: q[14], side: moto ? -0.45 : 0.81, up: moto ? 0.33 : 0 }; }
  dropLamp(); scene.remove(drive.g); drive.g.traverse(o => { if (o.material && o.material.userData) o.material.userData.gone = true; }); drive.pv.destroy();
  v.driven = false; gAdd(vehGrid, v.id, v.x, v.z); player.veh = null; drive = null; if (coop()) shoveOut.set(v.id, 0);
  if (parkedOK(v)) { phys.addParked(v.id, v.t, v.x, v.y || 0, v.z, v.a); physParked.add(v.id); }
  const p = { x: spot.x, z: spot.z, y: groundAt(spot.x, spot.z, vy) }; collideAll(p, player.r); // nudged clear of the car, walls and kerbs
  placePlayer(p.x, groundAt(p.x, p.z, vy), p.z); player.yaw = v.a - Math.PI / 2; batMesh.visible = true; myLoco.lx = player.x; myLoco.lz = player.z; myLoco.spd = 0;
  refreshVehicles(player.x, player.z);
}
const NO_SPOTS = [], _p1 = { x: 0, z: 0 }, _p2 = { x: 0, z: 0 }, DIN = { throttle: 0, brake: 0, steer: 0, handbrake: false, speedScale: 1 };
// crashes and hard landings of the driven vehicle (dv = velocity change in m/s; same thresholds as the old model)
let crashCD = 0;
phys.onImpact(e => {
  if (!drive || e.veh !== drive.pv) return;
  const sedan = drive.v.t === 'sedan' || drive.v.t === 'bus' || drive.v.t === 'leguna'; // a closed body takes the knocks
  if (e.kind === 'land') { if (e.dv > 9) { sfx('crash'); S.hp -= (e.dv - 9) * (sedan ? 2 : 4); hurtT = 0.6; } return; }
  if (e.kind === 'prop') return;
  if (e.dv > 4 && crashCD <= 0) { sfx('crash'); crashCD = 0.3; }
  if (e.dv > 10) { S.hp -= (e.dv - 10) * (sedan ? 0.8 : 2); hurtT = 0.4; }
});
// before phys.step: fuel, flood, stall and stamina decide what reaches the physics vehicle
// each vehicle's own top speed: the type's (car 200, CNG 100, rickshaw 50, bus 180 km/h, physics.js) within ±5%, fixed per vehicle
const vehSpeedVar = v => { const f = Math.sin((v.id + 1) * 12.9898) * 43758.5453; return 0.95 + 0.1 * (f - Math.floor(f)); };
function driveInput(dt) {
  const v = player.veh, T = VT[v.t], D = drive;
  const thr = Math.max(keys.KeyW ? 1 : 0, GP.throttle, TC.thr), brk = Math.max(keys.KeyS ? 1 : 0, GP.brake, TC.brk), st = clamp((keys.KeyA ? 1 : 0) - (keys.KeyD ? 1 : 0) - GP.mx - TC.steer, -1, 1);
  let power = thr, scale = (PEDAL.has(v.t) && perk('driver') ? 1.25 : perk('driver') ? 1.08 : 1) * (1 - Math.min(0.7, weather.flood * 1.1)) * vehSpeedVar(v);
  const flooded = weather.flood > T.flood && (v.y || 0) < 1, noFuel = T.fuelUse > 0 && v.fuel <= 0;
  if (PEDAL.has(v.t)) { if (thr) S.stam = Math.max(0, S.stam - (perk('driver') ? 3.5 : 7) * dt); if (S.stam <= 0) { power *= 0.35; scale *= 0.5; } }
  if (flooded || noFuel) { power = 0; if (thr && D.stallMsg <= 0) { say(t(flooded ? 'The engine is flooded. Wait for the water to drop, or take a rickshaw.' : 'Out of fuel. Use a fuel can (R) or walk.')); D.stallMsg = 6; } }
  D.stallMsg -= dt; D.power = power; D.brk = brk; D.thr = thr;
  DIN.throttle = power; DIN.brake = brk && (D.speed > 0.3 || !(flooded || noFuel)) ? 1 : 0; // stalled: brakes, but no reverse
  DIN.steer = st; DIN.handbrake = !!keys.Space; DIN.speedScale = scale;
  D.pv.setInput(DIN);
}
// after phys.step: pose, lake check, fuel, visuals, camera
function updateDriving(dt, day) {
  const v = player.veh, T = VT[v.t], D = drive, q = D.pv.pose();
  v.x = q.x; v.y = q.y; v.z = q.z; v.a = q.a; D.speed = q.speed; D.steer = q.wheels[0].steer;
  const brk = D.brk, thr = D.thr, fx = Math.cos(v.a), fz = -Math.sin(v.a), off = T.hl - T.hw;
  _p1.x = v.x + fx * off; _p1.z = v.z + fz * off; _p2.x = v.x - fx * off; _p2.z = v.z - fz * off;
  if (v.y < 1 && (lakeAt(_p1.x, _p1.z, v.y) || lakeAt(_p2.x, _p2.z, v.y))) { // lakes: back to the last dry spot
    const w = D.dry; D.pv.teleport(w.x, w.y, w.z, w.a); v.x = w.x; v.y = w.y; v.z = w.z; v.a = w.a;
    if (Math.abs(D.speed) > 1) say(t('Too deep to drive into the lake.')); D.speed = 0;
  } else if (q.grounded) { const w = D.dry; w.x = v.x; w.y = v.y; w.z = v.z; w.a = v.a; }
  if (v.y < 1.5) { props.pushFrom(_p1.x, _p1.z, T.hw, fx * D.speed, fz * D.speed); props.pushFrom(_p2.x, _p2.z, T.hw, fx * D.speed, fz * D.speed); } // cones, barriers
  if (T.fuelUse) v.fuel = Math.max(0, v.fuel - Math.abs(D.speed) / T.max * T.fuelUse * (perk('mechanic') ? 0.6 : 1) * dt * (D.power ? 1 : 0.25));
  // visuals: the full physics pose (pitch and roll), wheels on their suspension
  D.g.position.set(q.x, q.y, q.z); D.g.quaternion.set(q.q.x, q.q.y, q.q.z, q.q.w);
  for (let i = 0; i < D.wheels.length; i++) { const w = D.wheels[i], W = q.wheels[i]; if (!W) continue; w.pivot.position.y = W.y; if (w.front) w.pivot.rotation.y = W.steer; w.spin.rotation.z = W.spin; }
  if (D.rig) { D.rig.steer(q.wheels[0]?.steer || 0).roll(D.speed * dt); D.rig.update(dt); }
  if (D.rig && v.t === 'moto') { const want = clamp(-(q.wheels[0]?.steer || 0) * Math.abs(D.speed) / 7, -0.45, 0.45); D.rig.root.rotation.x += (want - D.rig.root.rotation.x) * Math.min(1, dt * 6); // leaning into the turn
    { // the light turns half as far as the bars do (at full lock it lit the houses beside the road), and starts at the lamp
      const st = (q.wheels[0]?.steer || 0) * 0.5, c = Math.cos(st), s = Math.sin(st), h = D.heads[0], xl = h ? h.position.x : 0.8;
      for (const t of [h?.target, lampAt.g === D.dash?.group ? torch.target : null]) if (t) t.position.set(xl + 16 * c, 0, 16 * s);
      if (D.beam) { D.beam.rotation.y = st; D.beam.position.set(xl * (1 - c), 0, xl * s + Math.sin(D.rig.root.rotation.x) * 0.8); }
    }
    // both tyres on the road: the physics tips the nose up and down as it speeds up and brakes, which lifted a wheel off the
    // ground. The bike's slope comes from the ground under its two wheels instead, with only a hint of the tipping
    const R = D.rig.root, xf = MOD.moto.wheelPos[0][0], xr = MOD.moto.wheelPos[1][0], hf = groundAt(q.x + fx * xf, q.z + fz * xf, q.y + 0.3), hr = groundAt(q.x + fx * xr, q.z + fz * xr, q.y + 0.3), on = q.grounded && Math.abs(hf - q.y) < 0.5 && Math.abs(hr - q.y) < 0.5;
    const slope = Math.atan2(hf - hr, xf - xr), mid = hr + (hf - hr) * -xr / (xf - xr), G = D.ride2 ||= { on: 0, slope, mid }, k = on && Math.abs(mid - G.mid) < 0.6 ? Math.min(1, dt * 30) : 1; // (a kerb is climbed over a few frames)
    G.on += ((on ? 1 : 0) - G.on) * Math.min(1, dt * (on ? 25 : 8)); G.slope += (slope - G.slope) * k; G.mid += (mid - G.mid) * k; // in the air the physics' own pose comes back
    R.rotation.z = (G.slope - q.pitch) * G.on; R.position.y = clamp(G.mid - q.y, -0.4, 0.4) * G.on; } // the rigged body: wheels (and the rickshaw's pedals) roll, the front steers
  const night = 1 - day;
  for (const h of D.heads) h.intensity = D.lightsOn ? 55 : 0;
  if (D.beam) { D.beam.visible = D.lightsOn; D.beam.material.opacity = 0.14 + 0.5 * night; }
  for (const t of D.tails) t.material.color.setHex(brk && D.speed > 0.3 ? 0xff2020 : (D.lightsOn || night > 0.5) ? 0x9a0a0a : 0x400000);
  if (D.headMesh) D.headMesh.material.color.setHex(D.lightsOn ? 0xfff4d6 : 0x8e969c);
  if (D.cabin) { // the wheel follows the front wheels (about 3.2 turns of lock to lock), the dials the speed and a 5-speed's revs
    D.cabin.userData.steer?.(-D.steer * 3.2);
    const kmh = Math.abs(D.speed) * 3.6, gear = Math.min(4, Math.floor(kmh / 24)), rpm = kmh < 1 ? 850 : 1100 + (kmh - gear * 24) / 24 * 3300 + (D.thr ? 500 : 0);
    D.cabin.userData.setGauges?.(kmh, rpm);
  }
  if (D.dash) { const kmh = Math.abs(D.speed) * 3.6, gear = Math.min(4, Math.floor(kmh / 26)); D.dash.update(kmh, kmh < 1 ? 1100 : 1800 + (kmh - gear * 26) / 26 * 4200 + (D.thr ? 900 : 0), D.lightsOn ? Math.max(day, 0.55) : day); }
  player.x = v.x; player.z = v.z; player.y = v.y;
  // camera: driver's seat (first person) or chase (third person)
  camState.yaw *= 1 - Math.min(1, (thr ? 1.5 : 0.3) * dt);
  if (!game.tp) {
    const [lx, ly, lz] = { sedan: MOD.sedan.fromGLB ? [-0.1, 1.19, 0.37] : [-0.15, 1.2, 0.36], cng: MOD.cng.fromGLB ? [0.2, 1.45, 0] : [0.35, 1.5, 0], rick: [0.3, 1.74, 0], bus: MOD.bus.eye || [4.4, 2.2, 0.68], van: [0.3, 1.74, 0], moto: [-0.2, 1.5, 0], leguna: [0.99, 1.51, 0.34] }[v.t] || [0, 1.5, 0]; // the driver's eyes
    if (v.t === 'moto' && D.rig) { D.g.updateMatrixWorld(); camera.position.copy(_v.set(lx, ly, lz).applyMatrix4(D.rig.root.matrixWorld)); } // the rider leans with the motorcycle
    else camera.position.copy(_v.set(lx, ly, lz).applyQuaternion(D.g.quaternion).add(D.g.position)); // the seat, tilted with the body
    const down = { sedan: 0.145, bus: 0.5, moto: 0.56, rick: 0.6, van: 0.6, cng: 0.33, leguna: 0.24 }[v.t] ?? 0.18; // looking down to the wheel, the dials or the handlebar
    camera.rotation.set(clamp(camState.pitch - down, -0.7, 0.5) + q.pitch + (v.t === 'moto' && D.rig ? D.rig.root.rotation.z : 0), v.a - Math.PI / 2 + camState.yaw, v.t === 'moto' && D.rig ? -D.rig.root.rotation.x * 0.55 : 0); // (the head stays more upright than the bike)
    camState.pos.copy(camera.position);
    return;
  }
  const ca = v.a + Math.PI + camState.yaw, [dist, h] = T.cam;
  let want = null;
  for (let d = dist; d >= 2; d -= 1) { const cx = v.x + Math.cos(ca) * d, cz = v.z - Math.sin(ca) * d; if (!insideBuilding(cx, cz)) { want = _v.set(cx, h + camState.pitch * 4 + v.y, cz); break; } }
  if (!want) want = _v.set(v.x, h + 2 + v.y, v.z);
  camState.pos.lerp(want, 1 - Math.exp(-7 * dt));
  camera.position.copy(camState.pos); camera.lookAt(v.x, (v.t === 'bus' ? 2.0 : 1.1) + v.y, v.z);
}

// ================================================================ audio (synthesised)
let AC = null, drone = null, rainGain = null, rainBP = null, engine = null;
// the mixer: every sound goes to one of five buses (effects, vehicle, ambience, music, voice), the buses to a master
// volume and a limiter, then the speakers. The player's three sliders (pause menu) scale master, music and effects
// (effects = effects + vehicle + ambience); the bus trims below are the balance between them.
// balance (measured at the bus outputs, short-term RMS): survivors' voices about -21 dB, the horn -18, a crash -17, hits and
// hurts -21 to -23, the engine -33 idling to -25 on the throttle, music -31, a storm -28, thunder -18, city wind and crows
// -36 to -44, the night drone -42; teammates' microphones (chat) unchanged
const MIX_TRIM = { sfx: 1, veh: 1, amb: 1, music: 1, voice: 3, chat: 1 };
const VOL = (() => { const d = { master: 0.85, music: 0.6, sfx: 0.9 }; try { return Object.assign(d, JSON.parse(localStorage.getItem('nishiVol') || '{}')); } catch { return d; } })();
let BUS = null, masterGain = null;
function mixLevels() {
  if (!BUS) return;
  const t = AC.currentTime, set = (g, v) => g.gain.setTargetAtTime(v, t, 0.05);
  set(masterGain, VOL.master); set(BUS.music, scape.silenced ? 0 : MIX_TRIM.music * VOL.music); set(BUS.voice, MIX_TRIM.voice); set(BUS.chat, MIX_TRIM.chat);
  for (const k of ['sfx', 'veh', 'amb']) set(BUS[k], k === 'amb' && scape.silenced ? 0 : MIX_TRIM[k] * VOL.sfx); // (the story's silences hold through slider changes)
}
function makeMixer() {
  const lim = AC.createDynamicsCompressor(); // a gentle bus compressor that stops the loudest moments clipping
  lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 10; lim.attack.value = 0.004; lim.release.value = 0.2; lim.connect(AC.destination);
  masterGain = AC.createGain(); masterGain.connect(lim);
  BUS = {}; for (const k of ['sfx', 'veh', 'amb', 'music', 'voice', 'chat']) { BUS[k] = AC.createGain(); BUS[k].connect(masterGain); }
  BUS.lim = lim; mixLevels();
}
function audioInit() {
  try {
    AC = AC || new AudioContext(); if (muted) AC.suspend(); else AC.resume();
    if (drone) return;
    makeMixer();
    const o = AC.createOscillator(), o2 = AC.createOscillator(), g = AC.createGain(), f = AC.createBiquadFilter();
    o.frequency.value = 55; o2.frequency.value = 58.5; o.type = o2.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 180;
    g.gain.value = 0; o.connect(f); o2.connect(f); f.connect(g); g.connect(BUS.amb); o.start(); o2.start(); drone = g;
    const buf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseBuf = buf;
    const src = AC.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = rainBP = AC.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.4;
    rainGain = AC.createGain(); rainGain.gain.value = 0; src.connect(bp); bp.connect(rainGain); rainGain.connect(BUS.amb); src.start();
    // engine and exhaust: the firing note (sawtooth) and a sub-octave through a soft clipper and a throttle-opened low-pass,
    // plus exhaust rasp (noise band-passed around the firing note's harmonics) that grows with the throttle
    const eo = AC.createOscillator(), sub = AC.createOscillator(), shp = AC.createWaveShaper(), ef = AC.createBiquadFilter(), eg = AC.createGain();
    eo.type = 'sawtooth'; sub.type = 'square'; eo.frequency.value = 30; sub.frequency.value = 15;
    const curve = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 127.5 - 1; curve[i] = Math.tanh(x * 2.2); } shp.curve = curve;
    const subG = AC.createGain(); subG.gain.value = 0.55; eo.connect(shp); sub.connect(subG); subG.connect(shp);
    ef.type = 'lowpass'; ef.frequency.value = 400; ef.Q.value = 2.5; shp.connect(ef); ef.connect(eg); eg.gain.value = 0; eg.connect(BUS.veh);
    const ns = AC.createBufferSource(); ns.buffer = noiseBuf; ns.loop = true;
    const nb = AC.createBiquadFilter(); nb.type = 'bandpass'; nb.frequency.value = 180; nb.Q.value = 1.4;
    const ng = AC.createGain(); ng.gain.value = 0; ns.connect(nb); nb.connect(ng); ng.connect(BUS.veh); ns.start();
    eo.start(); sub.start(); engine = { o: eo, sub, f: ef, g: eg, nb, ng, rpm: 850 };
    loadSamples();
  } catch { AC = null; }
}
// recorded sounds (CC0 Freesound previews, assets/sounds/); the synthesised versions play until they have loaded
const SND = {}, SND_FILES = ['horn_car', 'horn_beep', 'horn_bus', 'bell_rickshaw', 'crows', 'rain_loop', 'dog_bark', 'traffic_ambience']; // traffic: only the story's day 0, before the white light
let trafficGain = null;
// per-recording loudness matching: the files were mastered up to 34 dB apart (measured short-term RMS at gain 1: car horn
// -21 dB, CNG horn -7, bus horn -23, rickshaw bell -27, crows -40, dog bark -11); these bring each to about -12 dB, so a
// call's gain alone says how loud it is
const SND_TRIM = { horn_car: 2.75, horn_beep: 0.54, horn_bus: 3.35, bell_rickshaw: 5.9, crows: 26, dog_bark: 0.4, rain_loop: 1 };
function loadSamples() {
  for (const n of SND_FILES) fetch(`assets/sounds/${n}.mp3`).then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(b => AC.decodeAudioData(b)).then(buf => {
    SND[n] = buf; buf.onset = onsetOf(buf);
    if (n === 'rain_loop') { rainBP.disconnect(); loopInto(buf, rainGain, 1); } // swap the filtered noise for real rain
    if (n === 'traffic_ambience') { trafficGain = AC.createGain(); trafficGain.gain.value = 0; trafficGain.connect(BUS.amb); loopInto(buf, trafficGain, 1); }
  }).catch(e => console.warn(`sound ${n} unavailable`, e));
}
// seconds of near-silence at the start of a recording (so a horn can start the instant it is pressed)
function onsetOf(buf) { const d = buf.getChannelData(0); let mx = 0; for (let i = 0; i < d.length; i++) mx = Math.max(mx, Math.abs(d[i])); const th = mx * 0.08; for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > th) return Math.max(0, i / buf.sampleRate - 0.003); return 0; }
function loopInto(buf, dest, rate) { const s = AC.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.connect(dest); s.start(0, Math.random() * buf.duration); }
function playSnd(n, gain, rate = 1, delay = 0, bus = 'sfx') {
  const buf = SND[n]; if (!AC || !buf) return false;
  const s = AC.createBufferSource(), g = AC.createGain(); s.buffer = buf; s.playbackRate.value = rate; g.gain.value = gain * (SND_TRIM[n] || 1);
  s.connect(g); g.connect(BUS[bus]); s.start(AC.currentTime + delay); return true;
}
// the emptied city (soundscape.js): wind, the few survivors far off by day; howls, whispers and the Nishi calling your
// name at night; the tanpura and bansuri tune (N toggles it)
const scape = createSoundscape({ getAC: () => AC, playSnd, SND, getOut: () => BUS, getLang: () => lang });
// azan recordings (assets/sounds/story, credits in assets/LICENSES.md); Fajr has none yet: the synthesised placeholder
scape.registerAzan('maghrib', 'assets/sounds/story/azan_maghrib.mp3'); scape.registerAzan('isha', 'assets/sounds/story/azan_isha.mp3');
for (const k of ['dhuhr', 'asr']) scape.registerAzan(k, 'assets/sounds/story/azan_day.mp3');
// a world point as metres to the right (x) and ahead (z) of where the player looks: for scape.nameCall
function relToMe(wx, wz) {
  const yaw = player.veh ? (player.veh.a - Math.PI / 2 + camState.yaw) : player.yaw, dx = wx - player.x, dz = wz - player.z;
  return { x: dx * Math.cos(yaw) - dz * Math.sin(yaw), z: -(dx * Math.sin(yaw) + dz * Math.cos(yaw)) };
}
const SCS = { day: 1, rain: 0, playerName: '', nishiDir: null }, _nd = { x: 0, z: 0 };
function updateAmbience(dt, dayRaw) {
  if (!AC) return;
  SCS.day = dayRaw; SCS.rain = weather.rain; SCS.playerName = game.char ? game.char.name : '';
  // the nearest Nishi still lurking out of reach, as a stereo position (-1 left .. 1 right of where you look)
  let best = null, bd = 120;
  for (const e of coopEnemies()) { const d = Math.hypot(e.x - player.x, e.z - player.z); if (d > 18 && d < bd) { bd = d; best = e; } }
  if (best) { const yaw = player.veh ? (player.veh.a - Math.PI / 2 + camState.yaw) : player.yaw, rx = Math.cos(yaw), rz = -Math.sin(yaw); _nd.x = ((best.x - player.x) * rx + (best.z - player.z) * rz) / bd; SCS.nishiDir = _nd; } else SCS.nishiDir = null;
  // the Nishi score (soundscape.js): its threat rises from 70 m to 12 m from the nearest living Nishi, panned to it
  let tn = null, td = 70;
  for (const e of coopEnemies()) { if ((e.hp ?? 1) <= 0) continue; const d = Math.hypot(e.x - player.x, e.z - player.z); if (d < td) { td = d; tn = e; } }
  SCS.threat = tn ? Math.min(1, (70 - td) / 58) : 0;
  if (tn) { const yaw = player.veh ? (player.veh.a - Math.PI / 2 + camState.yaw) : player.yaw; SCS.threatPan = Math.max(-1, Math.min(1, ((tn.x - player.x) * Math.cos(yaw) + (tn.z - player.z) * -Math.sin(yaw)) / Math.max(4, td))); }
  scape.setRadioPerk(perk('radio'));
  if (vchat && coop()) { const on = !!(game.story && game.story.flags && game.story.flags.relay); if (on !== vchatRadio) { vchatRadio = on; vchat.setRadio?.(on); } }
  scape.update(dt, SCS);
}
let noiseBuf = null;
function noiseBurst(dur, freq, gain, delay = 0, bus = 'sfx') {
  if (!AC || !noiseBuf) return;
  const t = AC.currentTime + delay, s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.value = freq; g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f); f.connect(g); g.connect(BUS[bus]); s.start(t); s.stop(t + dur + 0.05);
}
function tone(f0, f1, dur, type, gain, delay = 0, bus = 'sfx') {
  if (!AC) return;
  const t = AC.currentTime + delay, g = AC.createGain(), o = AC.createOscillator();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(BUS[bus]); o.start(t); o.stop(t + dur + 0.02);
}
// the car or CNG horn sounds while H (or the horn button) is held: the recorded horn looped through its steady middle,
// or two square tones if the recording has not loaded; the horn pad on the wheel presses in
// mute (U, the pause menu, the phone menu): the whole AudioContext is suspended (effects, music, horns, the Nishi, voice
// chat) and spoken lines are skipped; remembered between visits
let muted = (() => { try { return localStorage.getItem('nishiMute') === '1'; } catch { return false; } })();
if (typeof speechSynthesis !== 'undefined') { const sp = speechSynthesis.speak.bind(speechSynthesis); speechSynthesis.speak = u => { if (muted) return; u.volume = Math.min(1, u.volume * VOL.master * MIX_TRIM.voice); sp(u); }; } // (spoken lines skip WebAudio: scaled here)
function setMuted(on) {
  muted = !!on; try { localStorage.setItem('nishiMute', muted ? '1' : '0'); } catch { /* not saved */ }
  if (AC) { if (muted) AC.suspend(); else AC.resume(); }
  if (muted && typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  const b = document.getElementById('muteBtn'); if (b) b.textContent = muted ? pick('🔇 Sound off', '🔇 শব্দ বন্ধ') : pick('🔊 Sound on', '🔊 শব্দ চালু');
}
let horn = null;
function hornStart() {
  if (horn || !player.veh) return; drive?.cabin?.userData.horn?.(true);
  if (!AC) return;
  const hn = player.veh.t === 'cng' || player.veh.t === 'moto' ? 'horn_beep' : player.veh.t === 'bus' ? 'horn_bus' : 'horn_car', buf = SND[hn], srcs = [];
  const g = AC.createGain(), t0 = AC.currentTime; g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(buf ? 0.5 * SND_TRIM[hn] : 0.32, t0 + 0.004); g.connect(BUS.veh);
  if (buf) { // straight from the first audible sample (the recording opens with a little silence), looped through its steady part
    const on = buf.onset || 0, s = AC.createBufferSource(); s.buffer = buf; s.loop = true;
    s.loopStart = on + (buf.duration - on) * 0.2; s.loopEnd = on + (buf.duration - on) * 0.75; s.connect(g); s.start(t0, on); srcs.push(s);
  }
  else for (const f of [415, 523]) { const o = AC.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(g); o.start(); srcs.push(o); }
  horn = { g, srcs };
}
function hornStop() {
  drive?.cabin?.userData.horn?.(false);
  if (!horn) return; const { g, srcs } = horn, t = AC.currentTime; horn = null;
  g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + 0.06);
  for (const s of srcs) s.stop(t + 0.08);
}
function sfx(type) {
  try { if (type === 'hurt' || type === 'die') pad.rumble(0.8, 0.5, type === 'die' ? 600 : 220); else if (type === 'crash') pad.rumble(1, 0.7, 300); else if (type === 'hit') pad.rumble(0.3, 0.5, 90); } catch { /* controller not set up yet */ }
  if (!AC) return;
  if (type === 'swing') tone(320, 120, 0.12, 'triangle', 0.13);
  else if (type === 'hit') tone(140, 50, 0.2, 'square', 0.18);
  else if (type === 'pick') tone(600, 900, 0.12, 'sine', 0.12);
  else if (type === 'hurt') tone(200, 70, 0.3, 'sawtooth', 0.22);
  else if (type === 'die') tone(300, 40, 0.8, 'sawtooth', 0.2);
  else if (type === 'crash') { noiseBurst(0.4, 900, 0.5); tone(90, 40, 0.3, 'square', 0.25); }
  else if (type === 'thunder') noiseBurst(2.2, 160, 2.7, rand(0.3, 1.6), 'amb');
  else if (type === 'horn') { if (!playSnd(player.veh?.t === 'cng' || player.veh?.t === 'moto' ? 'horn_beep' : player.veh?.t === 'bus' ? 'horn_bus' : 'horn_car', 0.5, 1, 0, 'veh')) { tone(415, 405, 0.45, 'square', 0.07, 0, 'veh'); tone(523, 515, 0.45, 'square', 0.06, 0, 'veh'); } }
  else if (type === 'bell') { if (!playSnd('bell_rickshaw', 0.32, 1, 0, 'veh')) { tone(2100, 2000, 0.18, 'sine', 0.12, 0, 'veh'); tone(2100, 2000, 0.25, 'sine', 0.12, 0.2, 'veh'); } }
}

// ================================================================ HUD
function say(msg, kind) {
  const d = document.createElement('div'); d.textContent = msg; if (kind === 'stage') { d.style.fontStyle = 'italic'; d.style.opacity = '.9'; } $('log').append(d);
  setTimeout(() => d.remove(), 7000); while ($('log').children.length > 5) $('log').firstChild.remove();
}
let talkSeq = 0;
function talkDone(after) { const id = talkSeq; setTimeout(() => { if (talkSeq === id) { $('talk').style.display = 'none'; talkAt = null; } }, after * 1000); } // a spoken line's box goes when its voice is done
function talk(who, text, l) {
  if (l) who = (l.via === 'phone' ? '📱 ' : l.via === 'radio' || l.via === 'teamRadio' || l.crackle ? '📻 ' : l.via === 'morse' ? '· − · ' : '') + who + (l.whisper ? pick(' (whispers)', ' (ফিসফিস)') : '');
  $('talkN').textContent = who; $('talkT').textContent = text; $('talk').style.display = 'block'; talkAt = { x: player.x, z: player.z }; talkSeq++;
  const n = Object.values(npcObjs).find(q => npcName(q) === who); if (n) { if (!(l && l.voiced)) { voices.say(n.id, text); speaker.id = n.id; speaker.until = playT + 1 + text.length / 14; } barkState(n).next = Math.max(barkState(n).next, playT + 25); }
}
// survivors talk (voices.js) and speak up on their own (survivor_lines.js): a greeting when you walk up, then a line
// every 20-35 s while you stay close, picked by context: your health, your vehicle, rain, night, what you owe them
const voices = createVoices({ getAC: () => AC, getLang: () => lang, VOICES, getOut: () => BUS && BUS.voice });
// ---- the story's voice-over (ElevenLabs clips in assets/sounds/voice; manifest: key -> { f: [files], d: seconds }).
// A line is found by its speaker and its Bangla text (FNV-1a over UTF-16 units, as tools write the manifest); lines
// spoken by several voices at once (the friends' "Apa, no!!", the voices from the bank) have several files.
const speaker = { id: null, until: 0 }, speaks = id => !!id && speaker.id === id && playT < speaker.until; // who is heard speaking now: they talk with their hands (acts.js)
const VO = { manifest: null, buf: new Map(), playing: [], duck: 0, out: null };
const VO_VER = 3; // raise when clips are re-recorded: /assets is cached for a day, and the old takes would keep playing
fetch('assets/sounds/voice/manifest.json?v=' + VO_VER).then(r => r.ok ? r.json() : null).then(m => { VO.manifest = m; }).catch(() => {});
function voKey(who, bn) { let h = 0x811c9dc5; const s = who + '|' + bn; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); }
const voEntry = (who, bn) => (VO.manifest && who && bn && VO.manifest[voKey(who, bn)]) || null;
function voStop() { for (const s of VO.playing) { try { s.stop(); } catch {} } VO.playing.length = 0; }
const voLoading = new Map();
function voBuffer(f) { // one fetch per clip, however many lines ask for it
  const b = VO.buf.get(f); if (b) return Promise.resolve(b);
  let p = voLoading.get(f); if (p) return p;
  p = fetch('assets/sounds/voice/' + f + '.mp3?v=' + VO_VER).then(r => r.arrayBuffer()).then(a => AC.decodeAudioData(a)).then(b => { VO.buf.set(f, b); voLoading.delete(f); return b; }, e => { voLoading.delete(f); throw e; });
  voLoading.set(f, p); return p;
}
// a scene loads its clips before its first line, so each subtitle appears with its voice, not before it
function voPrefetch(who, bn) { const e = voEntry(who, bn); if (e && AC) for (const f of e.f) voBuffer(f).catch(() => {}); }
const voReady = (who, bn) => { const e = voEntry(who, bn); return !e || !AC || AC.state !== 'running' || e.f.every(f => VO.buf.has(f)); };
// play a line's clip(s); returns the clip's length in seconds (0: no clip, the subtitle timing stays as it was)
function voPlay(who, bn, l = {}) {
  const e = voEntry(who, bn); if (!e || !AC || AC.state !== 'running' || !masterGain) return 0;
  if (l.via !== 'phone') { speaker.id = who; speaker.until = playT + (e.d || 3) + 0.3; }
  voStop();
  if (!VO.out) { // the voices up front: a little warmth, presence where Bangla consonants carry, and a compressor so a whisper and a scream both land
    VO.out = AC.createGain(); VO.out.gain.value = 1;
    const warm = AC.createBiquadFilter(), pres = AC.createBiquadFilter(), comp = AC.createDynamicsCompressor(), make = AC.createGain();
    warm.type = 'lowshelf'; warm.frequency.value = 220; warm.gain.value = 2.5; pres.type = 'peaking'; pres.frequency.value = 3200; pres.Q.value = 0.9; pres.gain.value = 4;
    comp.threshold.value = -22; comp.knee.value = 8; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.22; make.gain.value = 1.35;
    VO.out.connect(warm); warm.connect(pres); pres.connect(comp); comp.connect(make); make.connect(masterGain);
  }
  // the story's big moments (manifest p: the betrayal, the sacrifice, the white light): a low hit under the first word, and the music drops away
  if (e.p && BUS) { tone(64, 28, 1.3, 'sine', 0.55, 0, 'sfx'); tone(128, 40, 0.5, 'triangle', 0.18, 0, 'sfx'); noiseBurst(0.35, 180, 0.12, 0, 'sfx'); }
  const radio = l.via === 'radio' || l.via === 'teamRadio' || l.via === 'phone' || l.crackle, eerie = who === 'nishi' || who === 'family';
  const at = AC.currentTime + 0.02;
  const start = (f, i, b) => {
    const src = AC.createBufferSource(); src.buffer = b; let node = src;
    if (radio) { const hp = AC.createBiquadFilter(), lp = AC.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 380; lp.type = 'lowpass'; lp.frequency.value = l.via === 'phone' ? 3400 : 2600; node.connect(hp); hp.connect(lp); node = lp; }
    if (eerie) { const lp = AC.createBiquadFilter(), dl = AC.createDelay(1), fb = AC.createGain(), mix = AC.createGain(); lp.type = 'lowpass'; lp.frequency.value = 2400; dl.delayTime.value = 0.23; fb.gain.value = 0.35; node.connect(lp); lp.connect(mix); lp.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(mix); node = mix; }
    const g = AC.createGain(); g.gain.value = (e.f.length > 1 ? 0.75 : 1) * (l.gain ?? 1); node.connect(g); g.connect(VO.out);
    src.start(Math.max(AC.currentTime, at + i * 0.04)); VO.playing.push(src); src.onended = () => { const k = VO.playing.indexOf(src); if (k >= 0) VO.playing.splice(k, 1); };
  };
  e.f.forEach((f, i) => { const b = VO.buf.get(f); if (b) start(f, i, b); else voBuffer(f).then(b => start(f, i, b)).catch(() => {}); });
  // the clip's real length when it is loaded (the manifest's is ElevenLabs' report, a little off at times)
  const len = e.f.reduce((m, f, i) => Math.max(m, (VO.buf.get(f)?.duration || e.d || 0) + i * 0.04), 0);
  // the music and the city step back while someone speaks
  if (BUS) { const t0 = AC.currentTime; if (!VO.ducked) for (const k of ['music', 'amb']) { BUS[k].gain.cancelScheduledValues(t0); BUS[k].gain.setTargetAtTime(BUS[k].gain.value * (e.p ? 0.1 : 0.25), t0, 0.12); } VO.ducked = true; clearTimeout(VO.duck); VO.duck = setTimeout(() => { VO.ducked = false; mixLevels(); }, (len + 0.6) * 1000); }
  return len;
}
// ---- the Nishi call your name at night: a recorded whisper (assets/sounds/voice/call_<key>.mp3, ElevenLabs, voice
// Shapla) from the dark, twice, a few seconds apart; then quiet for a minute or two. The name is the character's: the
// five friends by role, any other name matched to a list of common Bangladeshi names (Bangla or Latin spelling); a name
// with no recording gets the nameless call ("এই… শুনছো? এদিকে আসো…"). Answering is death: the line says not to.
const CALL_NAMES = {
  asif: ['আসিফ', 'asif', 'ashif'], saadad: ['সাদাদ', 'saadad', 'sadad'], shihab: ['শিহাব', 'shihab', 'sihab'], mueen: ['মুঈন', 'মুইন', 'mueen', 'muin', 'moin'],
  nowshad: ['নওশাদ', 'nowshad', 'noushad', 'naushad'], rakib: ['রাকিব', 'rakib', 'rakeeb'], sakib: ['সাকিব', 'shakib', 'sakib', 'shakeeb'], tanvir: ['তানভীর', 'তানভির', 'tanvir', 'tanveer'],
  fahim: ['ফাহিম', 'fahim', 'faheem'], naim: ['নাঈম', 'নাইম', 'নাইমুল', 'naim', 'nayeem', 'naeem'], hasan: ['হাসান', 'hasan', 'hassan'], riyad: ['রিয়াদ', 'riyad', 'riad', 'reyad'],
  sajib: ['সজীব', 'sajib', 'sajeeb', 'shajib'], mehedi: ['মেহেদী', 'মেহেদি', 'mehedi', 'mehdi'], arif: ['আরিফ', 'arif', 'arief'], emon: ['ইমন', 'emon', 'imon'],
  tamim: ['তামিম', 'tamim', 'tameem'], mim: ['মীম', 'মিম', 'mim', 'meem'], tania: ['তানিয়া', 'tania', 'tanya'], jannat: ['জান্নাত', 'jannat', 'jannatul'],
};
function callKey() {
  const r = game.char?.role; if (r && CALL_NAMES[r]) return r;
  const n = String(game.char?.name || '').trim().toLowerCase().split(/\s+/)[0];
  for (const [k, al] of Object.entries(CALL_NAMES)) if (al.includes(n)) return k;
  return 'any';
}
const nightCall = { t: 40, left: 0, dx: 0, dz: 1 };
function updateNightCall(dt) {
  if (!AC || AC.state !== 'running' || !BUS || game.dead || game.downed || typeof inTunnel !== 'undefined' && inTunnel) return;
  const night = dayNow < 0.12 && !(player.veh && !OPEN.has(player.veh.t)) && !marks.indoors(player.x, player.y, player.z);
  if (!night) { nightCall.left = 0; nightCall.t = Math.max(nightCall.t, 30); return; }
  if ((nightCall.t -= dt) > 0) return;
  if (VO.playing.length || $('talk').style.display === 'block' || voices.speaking()) { nightCall.t = 3; return; } // a story line or a survivor: wait
  if (!nightCall.left) { // a new series: from the nearest Nishi within 70 m, else from somewhere unseen
    let best = null, bd = 70; for (const e of enemies) if (e.hp > 0) { const d = Math.hypot(e.x - player.x, e.z - player.z); if (d < bd) { bd = d; best = e; } }
    const a = Math.random() * Math.PI * 2, dx = best ? best.x - player.x : Math.cos(a), dz = best ? best.z - player.z : Math.sin(a), l = Math.hypot(dx, dz) || 1;
    nightCall.dx = dx / l; nightCall.dz = dz / l; nightCall.left = 2;
  }
  const key = callKey(), f = 'call_' + key;
  voBuffer(f).then(b => {
    const src = AC.createBufferSource(); src.buffer = b;
    // where it comes from, relative to where the player faces (player.yaw: -z ahead at 0, -PI/2 faces +x)
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), side = nightCall.dx * -fz + nightCall.dz * fx, behind = nightCall.dx * fx + nightCall.dz * fz < 0;
    const lp = AC.createBiquadFilter(), dl = AC.createDelay(1), fb = AC.createGain(), mix = AC.createGain(), pan = AC.createStereoPanner(), g = AC.createGain();
    lp.type = 'lowpass'; lp.frequency.value = behind ? 1500 : 2400; dl.delayTime.value = 0.27; fb.gain.value = 0.38;
    src.connect(lp); lp.connect(mix); lp.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(mix);
    pan.pan.value = clamp(-side, -0.85, 0.85); g.gain.value = 0.55 * (VOL.voice ?? 1); mix.connect(pan); pan.connect(g); g.connect(BUS.voice);
    src.start();
  }).catch(() => {});
  if (nightCall.left === 2) {
    const nm = CALL_NAMES[key];
    say(key === 'any' ? pick('From the dark: "Hey… can you hear me? Come here…" Don\'t answer.', 'অন্ধকার থেকে: "এই… শুনছো? এদিকে আসো…" সাড়া দেবেন না।')
      : pick(`From the dark, someone whispers your name: "${game.char?.name || nm[1]}…" Don't answer.`, `অন্ধকার থেকে কেউ ফিসফিস করে আপনার নাম ডাকছে: "${nm[0]}…" সাড়া দেবেন না।`));
  }
  nightCall.left--; nightCall.t = nightCall.left ? 4 + Math.random() * 3 : 70 + Math.random() * 80;
}
const barks = new Map();
const barkState = n => { let b = barks.get(n.id); if (!b) barks.set(n.id, b = { near: false, greetAt: -1e9, next: 0, hurtAt: -1e9, last: '' }); return b; };
function updateBarks() {
  if (!AC || game.dead || metro.riding()) return;
  let n = null, d = 12;
  for (const q of Object.values(npcObjs)) { const dq = Math.hypot(q.x - player.x, q.z - player.z); if (dq < d) { d = dq; n = q; } }
  for (const q of Object.values(npcObjs)) if (q !== n && Math.hypot(q.x - player.x, q.z - player.z) > 22) barkState(q).near = false;
  if (!n || !LINES[n.id]) return;
  const b = barkState(n), L = LINES[n.id], night = dayNow < 0.15;
  const choose = cat => { const pool = L[cat].filter(x => x.en !== b.last); const x = pool[(Math.random() * pool.length) | 0] || L[cat][0]; b.last = x.en; return { x, key: cat + L[cat].indexOf(x) }; };
  let cat = null;
  if (!b.near && d < 9) { b.near = true; if (playT - b.greetAt > 90) { cat = night ? 'greetNight' : 'greet'; b.greetAt = playT; b.wave = true; } b.next = playT + 6; }
  else if (b.near && d < 10 && playT > b.next && !voices.speaking() && $('talk').style.display === 'none') {
    const owes = game.qa && QUESTS[game.q] && QUESTS[game.q].npc === n.id;
    if (S.hp < 35 && playT - b.hurtAt > 60) { cat = 'hurt'; b.hurtAt = playT; }
    else { const opts = ['idle', 'idle']; if (player.veh) opts.push('vehicle'); if (weather.rain > 0.4) opts.push('rain', 'rain'); if (night) opts.push('night'); if (owes) opts.push('quest', 'quest'); cat = opts[(Math.random() * opts.length) | 0]; }
    b.next = playT + 20 + Math.random() * 15;
  }
  if (!cat) return;
  if (VO.playing.length) return; // (a story line is being spoken: the bark waits)
  const { x, key } = choose(cat), line = pick(x.en, x.bn), gain = clamp(1 - d / 14, 0.3, 1);
  say(`${npcName(n)}: ${line}`);
  if (!voPlay(n.id, x.bn, { gain })) { voices.say(n.id, line, { key, gain }); speaker.id = n.id; speaker.until = playT + 1 + line.length / 14; } // a recorded voice (bark_*.mp3), else the synthesised one
}
let talkAt = null;
function renderInv() {
  $('inv').innerHTML = [['1', 'Food', inv.food], ['2', 'Water', inv.water], ['3', 'Medkit', inv.med], ['R', 'Fuel can', inv.fuel], ['', 'Scrap', inv.scrap], [document.body.classList.contains('touch') ? '' : 'B', game.bat > 1 ? 'Nail bat' : 'Cricket bat', '']]
    .map(([k, n, v]) => `<span class="slot">${k ? `<kbd>${k}</kbd>` : ''}${t(n)}${v !== '' ? ' ×' + digits(v) : ''}</span>`).join('');
}
const areaLabels = M.labels.filter(l => l[2] !== 'road');
function placeName() {
  if (typeof inTunnel !== 'undefined' && inTunnel) return pick('The tunnel under Lalbagh Fort', 'লালবাগ কেল্লার নিচের সুড়ঙ্গ'); // (it lies off the map: no street names down here)
  let best = null, bd = 1e18;
  for (const l of areaLabels) { const d = (l[0] - player.x) ** 2 + (l[1] - player.z) ** 2, w = l[2] === 'area' ? d : d * 2.2; if (w < bd) { bd = w; best = l; } }
  return best ? pick(best[3], best[4]) : pick('Dhaka', 'ঢাকা');
}
function objective() {
  if (game.dev) return null; // dev mode: no missions
  { const so = director.objective(); if (so !== undefined) return so; } // the story's beat owns the objective (null: none)
  if (game.won) return null;
  if (game.q >= QUESTS.length) { const g = marks.launchGate || GHAT; return { text: pick('Board the launch at Sadarghat between 5 and 7 AM', 'ভোর ৫টা থেকে ৭টার মধ্যে সদরঘাটে লঞ্চে উঠুন'), x: g.x, z: g.z }; }
  const Q = QUESTS[game.q], n = npcObjs[Q.npc];
  if (!game.qa) return { text: t('Find {name} ({role})', { name: npcName(n), role: pick(n.role, n.roleBn) }), x: n.x, z: n.z };
  if (Q.need.bring === 'peacock') {
    const near = Math.hypot(peacock.x - n.x, peacock.z - n.z) < 12;
    return near ? { text: t('Talk to Babul: his rickshaw is back'), x: n.x, z: n.z } : { text: pick(Q.goal, Q.goalBn), x: peacock.x, z: peacock.z };
  }
  const [it, k] = Object.entries(Q.need)[0];
  return { text: t('{goal} (have {have}/{need})', { goal: pick(Q.goal, Q.goalBn), have: inv[it], need: k }), x: n.x, z: n.z };
}

// city map (citymap.js): minimap, full-screen map with search, and the street-name chip; created in the start section
const miniCtx = $('mini').getContext('2d'); let miniZ = 1;
function hexCss(h) { return '#' + h.toString(16).padStart(6, '0'); }

// ================================================================ input
const keys = {}; let locked = false, lockWorked = false;
// controllers (gamepad.js): buttons arrive as the same key events, sticks and triggers as analogue values in pad.state
const pad = createGamepad({
  onConnect: () => say(t('Controller connected. Left stick walk, right stick look, RT attack or throttle, B use, X vehicle, Start pause.')),
  onDisconnect: () => say(t('Controller disconnected.')),
});
const GP = pad.state;
// webcam head tracking (headtrack.js): K on / off, J recentre, Shift+J reverse the direction
const HT_MSG = {
  loading: 'Head tracking: starting the camera and loading the face tracker...',
  on: 'Head tracking on. Sit normally and look at the screen for a moment to centre it. J recentres, K turns it off. The picture stays on this computer.',
  off: 'Head tracking off.', face: 'Head tracking: face found.', noface: 'Head tracking: face not found. Check the light and the camera.',
  denied: 'Head tracking needs camera permission. Allow the camera for this page, then press K again.',
  error: 'Head tracking could not start (no camera, or the face tracker failed to load).',
};
const head = createHeadTrack({ onStatus: k => { say(t(HT_MSG[k])); const b = $('headBtn'); if (b) b.textContent = t(k === 'off' || k === 'error' || k === 'denied' ? 'Head tracking (webcam): off' : 'Head tracking (webcam): on'); } });
const padScreen = () => game.dead ? 'dead' : $('create').style.display !== 'none' ? 'create' : $('start').style.display !== 'none' ? 'start' : game.paused ? 'pause' : cityMap.isOpen() ? 'map' : 'game';
const padCtx = {
  screen: 'game', inVehicle: false,
  swing: () => { if (!player.veh && !metro.riding()) swing(); },
  pause: () => pause(true),
  press: which => {
    const click = id => { const el = $(id); if (el && !el.disabled && el.offsetParent !== null) { el.click(); return true; } return false; };
    if (which === 'start') click('cont') || click('go');
    else if (which === 'create') click('cStart');
    else if (which === 'back') click('cBack');
    else if (which === 'pause') click('resume');
    else if (which === 'dead') click('again');
  },
};
// phones and tablets (touch.js): joystick and buttons; looking by dragging on the right half of the screen
const touch = createTouch({
  onLook: (dx, dy) => {
    if (game.paused || game.dead || cityMap.isOpen()) return;
    if (player.veh || ride || seatIn) { camState.yaw -= dx * 0.006; camState.pitch = clamp(camState.pitch - dy * 0.004, -0.3, 0.8); }
    else { player.yaw -= dx * 0.005; player.pitch = clamp(player.pitch - dy * 0.005, -1.4, 1.4); }
  },
  onSwing: () => padCtx.swing(), onPause: () => pause(true), lang: () => lang,
});
const TC = touch.state;
$('inv').addEventListener('click', e => { // touch: the item slots are buttons
  const s = TC.active && e.target.closest('.slot'); if (!s) return;
  const code = ['Digit1', 'Digit2', 'Digit3', 'KeyR', null, 'KeyV'][[...$('inv').children].indexOf(s)];
  if (code) { dispatchEvent(new KeyboardEvent('keydown', { code })); dispatchEvent(new KeyboardEvent('keyup', { code })); }
});
function pollPad(dt) {
  padCtx.screen = padScreen(); padCtx.inVehicle = !!player.veh;
  pad.poll(padCtx);
  touch.update({ screen: padCtx.screen, inVehicle: !!player.veh, riding: !!ride, coop: coop() });
  if (padCtx.screen === 'game' && (player.veh || ride || seatIn) && !conOpen) { // the arrow keys look around from a vehicle or a seat (on foot: the movement code)
    const ax = (keys.ArrowLeft ? 1 : 0) - (keys.ArrowRight ? 1 : 0), ay = (keys.ArrowUp ? 1 : 0) - (keys.ArrowDown ? 1 : 0);
    if (ax || ay) { camState.yaw += ax * 2 * dt; camState.pitch = clamp(camState.pitch + ay * 1.1 * dt, -0.3, 0.8); }
  }
  if (!GP.active || padCtx.screen !== 'game') return;
  if (player.veh || ride || seatIn) { camState.yaw -= GP.lookX * 2.4 * dt; camState.pitch = clamp(camState.pitch - GP.lookY * 1.2 * dt, -0.3, 0.8); }
  else { player.yaw -= GP.lookX * 2.8 * dt; player.pitch = clamp(player.pitch - GP.lookY * 2 * dt, -1.4, 1.4); }
}
addEventListener('keydown', e => {
  if (netUI?.chatOpen) return; // typing a chat message: no game keys
  if (conOpen) { if (e.code === 'Backquote' || e.code === 'Escape') { e.preventDefault(); closeConsole(); } else conIn.focus(); return; } // the console's input has its own keys
  if ((e.code === 'Backquote' || e.key === '`' || e.key === '~') && !game.won && (game.dead || !game.paused) && $('start').style.display === 'none' && !creatorOpen) { e.preventDefault(); openConsole(); return; }
  if (e.code === 'Tab') e.preventDefault(); // Tab switches the camera, never moves focus in game
  keys[e.code] = true;
  if (game.dead || $('start').style.display !== 'none') return;
  if (e.code === 'KeyM') { cityMap.toggle(); return; }
  if (cityMap.isOpen()) return;
  if (coop() && !game.paused && coopKey(e)) return; // Enter: chat, B: push to talk
  if (game.paused || e.repeat || game.downed) return;
  if (giveR && giveKey(e)) return; // the give panel takes 1-5 and Y
  if (vchoiceKey(e)) return; // the drive / get on card takes F, G, 1, 2 and Esc
  if (e.code === 'KeyY' && coop()) { giveOpen(); return; }
  if (e.code === 'KeyE') interact();
  if (e.code === 'KeyB') batToggle(); // (single player: at once; in co-op on letting go, see bKeyUp)
  if (e.code === 'KeyS' && !player.veh && !ride && !seatIn && !benchSit && !metro.riding()) { const n = performance.now(); if (n - dodgeTap < 280) { dodgeTap = 0; dodge(); } else dodgeTap = n; }
  if (e.code === 'KeyX' && !player.veh) { sneaking = !sneaking; say(sneaking ? pick('Crouching: slow and quiet. X to stand up.', 'নিচু হয়ে হাঁটছেন: ধীরে, চুপচাপ। সোজা হতে X।') : pick('Standing up.', 'সোজা হয়ে দাঁড়ালেন।')); }
  if (e.code === 'KeyF' && (metro.riding() || metro.stalled.inCab)) return;
  if (e.code === 'KeyF') {
    if (seatIn) leaveSeat();
    else if (ride) leaveRide();
    else if (player.veh) exitVehicle();
    else { const rr = coop() ? nearestRideable(2.2) : null, v = rr ? null : nearestVehicle(1.8); if (rr) boardRide(rr); else if (v) vchoiceOpen(v); else say(t('No vehicle close enough. Walk right up to one.')); }
  }
  if (e.code === 'Digit1') use('food'); if (e.code === 'Digit2') use('water'); if (e.code === 'Digit3') use('med');
  if (e.code === 'KeyR') useFuel();
  if (e.code === 'KeyC') buildBarrel();
  if (e.code === 'KeyQ' || e.code === 'Tab') { game.tp = !game.tp; say(t(game.tp ? 'Third-person view.' : 'First-person view.')); if (drive) drive.interior.visible = drive.alwaysIn || !game.tp; }
  if (e.code === 'KeyG') { setQuality((gfx + 2) % 3); fpsT = 0; frameMs.length = 0; slowWins = fastWins = upWait = 0; upPause = 15; tryAge = 99; tuned = true; say(t('Graphics: {q}.', { q: t(['low', 'medium', 'high'][gfx]) })); }
  if (e.code === 'KeyK') head.toggle();
  if (e.code === 'KeyJ') { if (e.shiftKey) { head.flip(); say(t('Head tracking direction reversed.')); } else { head.recenter(); say(t('Head tracking recentred.')); } }
  if (e.code === 'KeyN') { scape.setMusic(!scape.music); say(t(scape.music ? 'Music on.' : 'Music off.')); }
  if (e.code === 'KeyU') { setMuted(!muted); say(muted ? pick('Sound off (U to turn it back on).', 'শব্দ বন্ধ (আবার চালু করতে U)।') : pick('Sound on.', 'শব্দ চালু।')); }
  if (e.code === 'KeyZ') { miniZ = (miniZ + 1) % 3; say(t('Minimap zoom: {z}.', { z: t(['far', 'normal', 'close'][miniZ]) })); }
  if (e.code === 'KeyH' && player.veh) { if (PEDAL.has(player.veh.t)) sfx('bell'); else hornStart(); }
  if (e.code === 'KeyT') {
    if (drive && drive.heads.length) { drive.lightsOn = !drive.lightsOn; say(t(drive.lightsOn ? 'Headlights on.' : 'Headlights off.')); }
    else { torchOn = !torchOn; say(t(torchOn ? 'Torch on.' : 'Torch off.')); }
  }
  if (e.code === 'KeyV') { if (game.bat > 1) say(t('Your bat is already studded with nails.')); else if (inv.scrap < (perk('mechanic') ? 3 : 5)) say(t('Upgrading the bat needs {c} scrap.', { c: perk('mechanic') ? 3 : 5 })); else { inv.scrap -= perk('mechanic') ? 3 : 5; game.bat = 2; batMesh.studs(true); renderInv(); say(t('Nail bat ready: hits twice as hard.')); sfx('pick'); } }
});
addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'KeyH') hornStop(); if (e.code === 'KeyB' || e.code === 'Talk') bKeyUp(e.code); });
// B: a tap takes the bat out or puts it on your back; in co-op, held, it is push to talk (Talk: the touch button, only that)
let bTimer = 0, bTalk = false;
const talkOn = () => { bTimer = 0; bTalk = true; if (!vchat.enabled) coopVoiceToggle(); else vchat.setPTT(true); };
function bKeyUp(code) { const tap = code === 'KeyB' && bTimer; clearTimeout(bTimer); bTimer = 0; if (bTalk) { bTalk = false; vchat?.setPTT(false); } else if (tap) batToggle(); }
function batToggle() { if (game.paused || game.dead || game.downed || player.veh || ride || seatIn || benchSit || metro.riding() || swingT > 0 || heavyT > 0) return; batOut(!game.armed); doAct('Interact', { speed: 1.9, fade: 0.08 }); sfx('pick'); say(game.armed ? pick('Bat in hand. Click to swing, B to put it away.', 'ব্যাট হাতে। ক্লিকে চালান, রাখতে B।') : pick('Bat on your back. B to take it out.', 'ব্যাট পিঠে। বের করতে B।')); }
function batOut(on) { game.armed = on; if (!on) alertT = 0; }
// no mouse or trackpad look (the owner's choice): the arrow keys look around, on foot and in a vehicle. A click still
// swings the bat and locks the pointer (hidden, so it does not wander over the HUD); Esc frees it and pauses.
$('c').addEventListener('mousedown', e => {
  if (game.paused || game.dead || conOpen) return;
  if (e.button === 0) { if (!locked) tryLock(); if (!player.veh && !ride && !seatIn) { batHeld = true; swing(); } }
});
addEventListener('mouseup', () => { batHeld = false; }); addEventListener('blur', () => { batHeld = false; });
addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === $('c');
  if (!locked && !game.dead && !game.paused && !cityMap.isOpen() && lockWorked && !netUI?.chatOpen && !conOpen) pause(true);
});
function tryLock() { if (TC.active) return; /* touch screens have nothing to lock */ try { const p = $('c').requestPointerLock(); lockWorked = true; if (p && p.catch) p.catch(() => { lockWorked = false; }); } catch { lockWorked = false; } }
function pause(on) {
  game.paused = on; $('pause').style.display = on ? 'grid' : 'none'; if (on) { saveGame(); hornStop(); }
  if (BUS) BUS.veh.gain.setTargetAtTime(on ? 0 : MIX_TRIM.veh * VOL.sfx, AC.currentTime, 0.08); // the engine falls silent while paused
}
addEventListener('resize', () => { applyRes(); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

// ================================================================ actions
function nearestLoot(maxD, kind) {
  let best = -1, bd = maxD * maxD;
  gQuery(lootGrid, player.x, player.z, maxD, i => { const l = loot[i]; if (!lootLive(l) || (l.empty > 0 && !kind) || (kind && l.k !== kind)) return; const d = (l.x - player.x) ** 2 + (l.z - player.z) ** 2; if (d < bd) { bd = d; best = i; } });
  return best;
}
function nearestNpc(maxD) { let best = null, bd = maxD; for (const n of Object.values(npcObjs)) { const d = Math.hypot(n.x - player.x, n.z - player.z); if (d < bd) { bd = d; best = n; } } return best; }
const TABLE = { f: ['food', 'food', 'water', 'food', null], w: ['water', 'water', 'water', 'food'], m: ['med', 'med', 'water', null], s: ['scrap', 'scrap', 'scrap', 'scrap', null], g: ['scrap', 'food', 'water', 'scrap', null, null], p: ['fuel', 'fuel', 'water', null] };
const NICE = { food: 'food (muri, bread, bananas)', water: 'a water bottle', med: 'a medkit', scrap: 'scrap', fuel: 'a fuel can' };
const listItems = o => Object.entries(o).map(([k, v]) => t('{n} ' + ({ food: 'food', water: 'water', med: 'medkit', scrap: 'scrap', fuel: 'fuel can' }[k] + (v > 1 && (k === 'med' || k === 'fuel') ? 's' : '')), { n: v })).join(', ');
const npcName = n => pick(n.name, n.nameBn);
function interact() {
  if (metro.stalled.inCab) { const r = metro.stalled.exitCab(); if (r) { if (r.msg) say(r.msg); placePlayer(r.x, r.y, r.z); player.yaw = r.yaw; } return; }
  if (benchSit) { benchStand(); return; }
  if (coop()) { const m = downMate(2.2); if (m) { player.yaw = Math.atan2(player.x - m.s.x, player.z - m.s.z); hold('Revive', 3.2); return; } }
  if (director.interact()) { doAct('Interact'); return; } // the story's own E actions (Rahim's jobs, the mosque, the train)
  if (atTeaCounter()) { // tea and biscuits at the gate
    if (playT - airTea.lastSnack < 45) { say(pick('Tea seller: You just had some, bhai. Come back in a little while.', 'চা-ওয়ালা: এই তো খাইলেন, ভাই। একটু পরে আবার আসেন।')); voPlay('teaseller', 'এই তো খাইলেন, ভাই। একটু পরে আবার আসেন।'); return; }
    airTea.lastSnack = playT; S.food = Math.min(100, S.food + 20); S.water = Math.min(100, S.water + 25); S.stam = 100; sfx('pick');
    doAct('Drink', { speed: 1.1 }); say(pick('Tea seller: Hot tea and biscuits, bhai.', 'চা-ওয়ালা: গরম চা আর বিস্কুট নেন, ভাই।')); voPlay('teaseller', 'গরম চা আর বিস্কুট নেন, ভাই।'); say(pick('You have tea and a snack. Hunger and thirst ease.', 'চা আর বিস্কুট খেলেন। ক্ষুধা আর তৃষ্ণা কমলো।'));
    return;
  }
  if (!player.veh && !ride && !seatIn) { const b = benchSeat(1.3); if (b) { benchSitDown(b); return; } }

  const mp = !player.veh && metro.prompt(player.x, player.z, player.y);
  if (mp) { const r = metro.interact(mp.id); if (r) { doAct('Interact'); if (r.msg) say(r.msg); if (r.ride === false) placePlayer(r.x, r.y, r.z); if (r.ride === true) { const rp = metro.riderPose(); if (rp) { player.yaw = rp.yaw; player.pitch = 0; } } } return; }
  const n = nearestNpc(player.veh ? 6 : 3.2);
  if (n) return talkTo(n);
  if (player.veh) {
    const T = VT[player.veh.t];
    if (T.fuelUse && nearestLoot(14, 'p') >= 0) { player.veh.fuel = 100; say(t('Filled the tank at the fuel station. 100%.')); sfx('pick'); return; }
    return say(t('Get out (F) to search shops.'));
  }
  const i = nearestLoot(2.6); let sp;
  if (i >= 0) {
    const l = loot[i], tb = TABLE[l.k], got = {};
    for (let k = 0; k < (l.k === 's' ? 3 : 2); k++) { const it = tb[Math.floor(Math.random() * tb.length)]; if (it) { inv[it]++; got[it] = (got[it] || 0) + 1; } }
    const where = shopName(l);
    say(Object.keys(got).length ? t('{where}: found {items}.', { where, items: Object.entries(got).map(([k, v]) => (v > 1 ? digits(v) + '× ' : '') + t(NICE[k])).join(', ') }) : t('{where}: already picked clean.', { where }));
    l.empty = DAY_SECONDS * 1.5; setCrate(i); crates.instanceMatrix.needsUpdate = true; renderInv(); sfx('pick'); if (coop()) net.loot(i); rigProps.rattle(i); if (l.k === 'p') doAct('PickUp', { speed: 1.4 }); else hold('Search', 1.5);
  } else if (nearestPump(4.5) && player.y < 1.5) { doAct('Interact'); fillCan(nearestPump(4.5));
  } else if ((sp = props.prompt(player.x, player.z))) {
    const r = props.interact(sp.id); doAct(r.stamina || r.water ? 'Drink' : 'Interact', { speed: 1.15 });
    if (r.stamina) { S.stam = Math.min(100, S.stam + r.stamina); game.teaT = 90; }
    if (r.water) S.water = Math.min(100, S.water + r.water);
    if (r.hp) S.hp = Math.min(100, S.hp + r.hp);
    if (r.msg) say(r.msg); if (r.stamina) sfx('pick');
  } else if (player.y < 1 && (lakeAt(player.x, player.z, player.y) || weather.flood > 0.3)) {
    doAct('PickUp', { speed: 1.2 }); S.water = Math.min(100, S.water + 25); S.hp -= 8; say(t(weather.flood > 0.3 ? 'You drink the flood water. It tastes of the drains.' : 'You drink lake water. Thirst eases, but your stomach turns.')); sfx('hurt');
  }
}
function talkTo(n) {
  if (n.id === 'ayesha') {
    if (game.ayeshaT > 0) return talk(npcName(n), t('The oven is still cooling. Come back later, and stay off the main roads at night.'));
    if (inv.water >= 2) { inv.water -= 2; inv.food += 2; game.ayeshaT = DAY_SECONDS / 2; renderInv(); sfx('pick'); return talk(npcName(n), t('Bless you. Here, two bakarkhani from my oven, the best in Lalbagh. Come back after a while and I will bake more.')); }
    return talk(npcName(n), t('Old Dhaka never sleeps, and now it never wakes. Bring me 2 water and I will bake you bakarkhani.'));
  }
  const qi = QUESTS.findIndex(q => q.npc === n.id);
  if (qi < game.q) return talk(npcName(n), t(qi === 0 ? 'Chai is cold, but you are always welcome here.' : 'Stay safe out there. The Nishi hate fire.'));
  if (qi > game.q) return talk(npcName(n), t('I do not know you. Stay near the fire, the Nishi come at dusk.'));
  const Q = QUESTS[qi];
  if (!game.qa) { game.qa = true; if (coop()) net.quest(game.q, true); talk(npcName(n), pick(Q.intro, Q.introBn)); return; }
  let ok;
  if (Q.need.bring === 'peacock') ok = Math.hypot(peacock.x - n.x, peacock.z - n.z) < 12;
  else ok = Object.entries(Q.need).every(([k, v]) => inv[k] >= v);
  if (!ok) return talk(npcName(n), Q.need.bring ? t('My peacock rickshaw is still out there. Follow the gold light.') : t('I still need {need}. You have {have}.', { need: listItems(Q.need), have: Object.keys(Q.need).map(k => digits(inv[k])).join(', ') }));
  if (!Q.need.bring) for (const [k, v] of Object.entries(Q.need)) inv[k] -= v;
  for (const [k, v] of Object.entries(Q.reward)) inv[k] += v;
  game.q++; game.qa = false; renderInv(); sfx('pick'); saveGame(); if (coop()) net.quest(game.q, false);
  talk(npcName(n), t('{done}  (Reward: {r}.)', { done: pick(Q.done, Q.doneBn), r: listItems(Q.reward) }));
  say(game.q < QUESTS.length ? t('New lead: {name}.', { name: npcName(NPCS[QUESTS[game.q].npc]) }) : t('Final goal: Sadarghat, at dawn.'));
}
function use(it) {
  if (!inv[it]) return say(t({ food: 'No food left. Search food stalls (orange).', water: 'No water left. Check water points (blue), or stand in the rain.', med: 'No medkits. Pharmacies are pink.' }[it]));
  inv[it]--;
  if (it === 'food') S.food = Math.min(100, S.food + 35);
  if (it === 'water') S.water = Math.min(100, S.water + 45);
  if (it === 'med') S.hp = Math.min(100, S.hp + (perk('doctor') ? 80 : 50));
  renderInv(); sfx('pick'); doAct({ food: 'Eat', water: 'Drink', med: 'Bandage' }[it], { speed: 1.15 });
}
function useFuel() {
  let v = player.veh || nearestVehicle(2.5);
  if (!v || !VT[v.t].fuelUse) return say(t('Stand next to a car or CNG to use a fuel can.'));
  if (!inv.fuel) return say(t('No fuel cans. Fuel stations (yellow) have them.'));
  inv.fuel--; v.fuel = Math.min(100, v.fuel + 45); renderInv(); sfx('pick'); doAct('Interact'); say(t('Poured in a fuel can: {f}%.', { f: Math.round(v.fuel) }));
}
function swing() {
  if (swingT > 0 || heavyT > 0 || game.downed || game.dead || benchSit) return; batOut(true); /* (striking takes it out) */ swingT = perk('cricketer') ? 0.32 : 0.45; sfx('swing'); alertT = 6;
  swingN = playT - swingAt < 1.3 ? 1 - swingN : 0; swingAt = playT; doAct(swingN && playerChar?.info ? 'Swing2' : 'Swing', { speed: 0.47 / swingT, fade: 0.07 }); // forehand and back again
  batHit(1);
}
// the click held: the bat goes up over the head and comes down (BatHeavy): twice the damage, for 15 stamina
const HEAVY = 0.95, HEAVY_HIT = 0.45; let heavyT = 0, batHeld = false, heldT = 0, swingN = 0, swingAt = -9, alertT = 0;
function heavySwing() {
  if (heavyT > 0 || swingT > 0 || S.stam < 15 || player.veh || ride || seatIn || benchSit || metro.riding() || game.downed || game.dead) return;
  batOut(true); heavyT = HEAVY; S.stam -= 15; alertT = 6; sfx('swing'); doAct('BatHeavy', { speed: 1.33 / HEAVY, fade: 0.1 });
}
function updateBat(dt) {
  alertT = Math.max(0, alertT - dt);
  const held = batHeld || GP.swingHeld || TC.swingHeld; heldT = held ? heldT + dt : 0; if (heldT > 0.42) heavySwing();
  if (heavyT > 0) { const was = heavyT; heavyT = Math.max(0, heavyT - dt); if (was > HEAVY - HEAVY_HIT && heavyT <= HEAVY - HEAVY_HIT && !game.downed) { sfx('swing'); batHit(2, 1.7); } }
}
// S twice, quickly: a step back out of a blow's reach, for 12 stamina
let dodgeT = 0, dodgeTap = 0;
function dodge() { if (dodgeT > 0 || S.stam < 12 || !pc.position().grounded || lakeAt(player.x, player.z, player.y)) return; dodgeT = 0.36; S.stam -= 12; if (playerChar?.has('Dodge')) { playerChar.endAct(0.05); playerChar.once('Dodge', 0.05, { speed: 1.5 }); } noiseBurst(0.12, 700, 0.05); }
const struck = ch => { if (ch?.has('Hit') && ch.current() !== 'Attack') ch.once('Hit', 0.06); };
function batHit(mult = 1, push = 1) {
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  for (const e of enemies) {
    const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz);
    if (d < 2.7 && (dx * fx + dz * fz) / (d || 1) > 0.45 && e.hp > 0) {
      e.hp -= (game.bat + (perk('cricketer') ? 1 : 0)) * mult; sfx('hit');
      if (e.hp <= 0) { breakNishi(e, NISHI_KIND[e.v].killed); if (Math.random() < (e.v === 'daanob' ? 1 : .5)) { inv.scrap++; renderInv(); } }
      else ai.nudge(e.aid, dx / (d || 1) * 2.2 * push, dz / (d || 1) * 2.2 * push), struck(e.ch); // knocked back along the navmesh, not through walls (a Daanob barely moves)
    }
  }
  hitDeckFoes(fx, fz, mult);
  if (coop() && !net.isHost) coopSwing(fx, fz, mult);
}

// ================================================================ rain
const DROPS = 2600, dropOff = new Float32Array(DROPS * 3);
for (let i = 0; i < DROPS; i++) { dropOff[i * 3] = rand(-28, 28); dropOff[i * 3 + 1] = rand(0, 22); dropOff[i * 3 + 2] = rand(-28, 28); }
const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DROPS * 6), 3));
const rainMat = new THREE.LineBasicMaterial({ color: 0xb8c8d8, transparent: true, opacity: 0 });
const rainLines = new THREE.LineSegments(rainGeo, rainMat); rainLines.frustumCulled = false; scene.add(rainLines);
const floodMesh = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2), water.material('flood'));
floodMesh.visible = false; scene.add(floodMesh);
function updateWeather(dt, hours) {
  const W = weather;
  if (!coop() && game.day === 1 && game.t >= 14 && !W.did1) { W.did1 = true; W.target = 0.95; W.left = 2.6; say(t('The sky turns black over Dhaka. Monsoon rain is coming.')); }
  if (!coop() && W.target === 0 && Math.random() < 0.07 * hours) { W.target = rand(0.45, 1); W.left = rand(1, 4); say(t(W.target > 0.7 ? 'Heavy monsoon rain. The streets will flood.' : 'It starts to rain.')); }
  if (W.target > 0 && !coop()) { W.left -= hours; if (W.left <= 0) { W.target = 0; say(t('The rain stops. The water will drain slowly.')); } }
  W.rain = lerp(W.rain, W.target, 1 - Math.exp(-0.4 * dt));
  W.flood = clamp(W.flood + (W.rain > 0.45 ? 0.16 * W.rain : -0.09) * hours, 0, 0.85);
  // drops
  rainLines.visible = W.rain > 0.02 && !marks.indoors(camera.position.x, camera.position.y - 1.6, camera.position.z) && !tunnel.indoors(camera.position.x, camera.position.y - 1.6, camera.position.z) && !monuments.indoors(camera.position.x, camera.position.y - 1.6, camera.position.z); rainMat.opacity = W.rain * 0.45;
  if (rainLines.visible) {
    const a = rainGeo.attributes.position.array, cx = camera.position.x, cy = camera.position.y - 6, cz = camera.position.z;
    for (let i = 0; i < DROPS; i++) {
      let y = dropOff[i * 3 + 1] - 24 * dt; if (y < 0) y += 22; dropOff[i * 3 + 1] = y;
      const x = cx + dropOff[i * 3], z = cz + dropOff[i * 3 + 2], yy = cy + y;
      const o = i * 6; a[o] = x; a[o + 1] = yy; a[o + 2] = z; a[o + 3] = x + 0.08; a[o + 4] = yy + 0.7; a[o + 5] = z + 0.03;
    }
    rainGeo.attributes.position.needsUpdate = true;
  }
  floodMesh.visible = W.flood > 0.13;
  floodMesh.position.set(Math.round(camera.position.x / 50) * 50, W.flood, Math.round(camera.position.z / 50) * 50);
  if (W.rain > 0.7 && Math.random() < dt / 15) { W.flash = 0.25; sfx('thunder'); }
  W.flash = Math.max(0, W.flash - dt);
  if (rainGain) rainGain.gain.value = W.rain * (SND.rain_loop ? 0.25 : 0.06);
}

// ================================================================ save / load
const SAVE_KEY = 'nishiDhakaSave1';
// v2: the streamed world (world/) generates vehicles and crates differently, so their saved indices from v1 (dhaka.json)
// would point at the wrong things. v3: the city is half size on the ground (tools/scale_world.py); a v2 save is moved
// onto it (positions x 0.5; moved cars and emptied crates are dropped: their indices no longer match). v4: the leguna,
// motorcycle and van-gari join the parked vehicles, so vehicle indices shift: a v3 save keeps everything but its moved
// vehicles and the one being driven. Older saves are ignored.
const SAVE_VERSION = 4;
function migrateSave(d) {
  if (d && d.v === 3) { d.v = 4; d.veh = []; d.driving = -1; try { localStorage.setItem(SAVE_KEY, JSON.stringify(d)); } catch { /* read-only */ } return d; }
  if (!d || d.v !== 2) return d;
  const h = v => Math.round(v * 5) / 10;
  d.v = 3; d.player.x = h(d.player.x); d.player.z = h(d.player.z);
  if (d.game && Array.isArray(d.game.pins)) d.game.pins = d.game.pins.map(p => ({ ...p, x: h(p.x), z: h(p.z) }));
  d.barrels = (d.barrels || []).map(([x, z]) => [h(x), h(z)]);
  d.veh = []; d.loot = []; d.driving = -1;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(d)); } catch { /* read-only: migrate again next time */ }
  return migrateSave(d); // on to v4
}
function saveGame() {
  if (coop() || coopUsed || game.dev) return; // (dev mode never touches the saved game)
  if (game.dead || game.won || $('start').style.display !== 'none') return;
  try {
    const data = {
      v: SAVE_VERSION, player: { x: player.x, z: player.z, y: Math.round(player.y * 10) / 10, yaw: player.yaw }, S, inv,
      game: { story: game.story || null, t: game.t, day: game.day, kills: game.kills, bat: game.bat, armed: !!game.armed, q: game.q, qa: game.qa, ayeshaT: game.ayeshaT, pins: game.pins, pin: game.pin, char: game.char, tp: game.tp },
      weather: { rain: weather.rain, target: weather.target, left: weather.left, flood: weather.flood, did1: weather.did1 },
      barrels: barrels.map(b => [Math.round(b.x * 10) / 10, Math.round(b.z * 10) / 10]),
      veh: veh.filter(v => v.moved).map(v => [v.id, Math.round(v.x * 10) / 10, Math.round(v.z * 10) / 10, Math.round(v.a * 1000) / 1000, Math.round(v.fuel), Math.round((v.y || 0) * 10) / 10]),
      loot: loot.map((l, i) => l.empty > 0 ? [i, Math.round(l.empty)] : null).filter(Boolean),
      driving: player.veh ? player.veh.id : -1, saved: Date.now(),
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch { /* storage unavailable: play without saving */ }
}
function readSave() { try { const d = migrateSave(JSON.parse(localStorage.getItem(SAVE_KEY))); return d && d.v === SAVE_VERSION ? d : null; } catch { return null; } }
function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch {} }
function resetWorld() {
  if (player.veh) { dropLamp(); scene.remove(drive.g); drive.g.traverse(o => { if (o.material && o.material.userData) o.material.userData.gone = true; }); drive.pv.destroy(); player.veh.driven = false; gAdd(vehGrid, player.veh.id, player.veh.x, player.veh.z); player.veh = null; drive = null; }
  enemies.splice(0).forEach(e => { scene.remove(e.g); ai.removeAgent(e.aid); });
  dogs.splice(0).forEach(dg => { scene.remove(dg.g); ai.removeAgent(dg.aid); });
  barrels.splice(0).forEach(b => { fires.remove(b.fire); scene.remove(b.g); if (b.light) b.light.intensity = 0; });
  refreshSafe();
  for (const n of Object.values(npcObjs)) { // survivors back at their stalls
    ai.removeAgent(n.aid); n.x = n.hx; n.z = n.hz; n.g.position.set(n.hx, 0, n.hz); n.atPost = !!n.post; n.holding = false;
    n.aid = ai.addAgent('survivor', { x: n.hx, y: 0, z: n.hz }, { camp: { x: n.fx, z: n.fz }, home: { x: n.hx, z: n.hz } });
  }
  addaStage.reset(false); // the old kettle back on the stove
  spawnT = 0; dogT = 0; traffic.clear();
  loot.forEach((l, i) => { l.empty = 0; setCrate(i); }); crates.instanceMatrix.needsUpdate = true;
  batMesh.visible = true; batMesh.studs(false);
}
function newGame(char, opts = {}) { // opts.story: false starts no story (dev mode)
  const wasStory = !!(game && game.story); // (the start screen's background game is not a story run)
  metro.cancelRide();
  resetWorld();
  Object.assign(S, { hp: 100, food: 85, water: 80, stam: 100 });
  Object.assign(inv, { food: 3, water: 3, med: 2, scrap: 2, fuel: 0 }); // every friend sets out with 3 food, 3 water, 2 medkits
  Object.assign(player, { yaw: Math.atan2(-(npcObjs.rahim.x - spawn.x), -(npcObjs.rahim.z - spawn.z)), pitch: 0 }); placePlayer(spawn.x, 0, spawn.z);
  game = { t: 8, day: 1, kills: 0, dead: false, paused: game.paused, bat: 1, q: 0, qa: false, ayeshaT: 0, pins: [], won: false, char: char || game.char || randomChar(), tp: game.tp, armed: false };
  if (game.char && game.char.role && (char || wasStory) && opts.story !== false) director.start(game.char.role); // the five-friends story: day 0, the prologue start
  rebuildPlayerModel();
  Object.assign(weather, { rain: 0, target: 0, left: 0, flood: 0, did1: false, flash: 0 });
  renderInv();
}
function loadGame(d) {
  newGame(d.game.char);
  Object.assign(S, d.S); Object.assign(inv, { fuel: 0, ...d.inv });
  player.yaw = d.player.yaw; placePlayer(d.player.x, d.player.y || 0, d.player.z);
  Object.assign(game, d.game, { dead: false, won: false, pins: d.game.pins || [] });
  Object.assign(weather, d.weather);
  for (const [id, x, z, a, fuel, y = 0] of d.veh || []) { const v = veh[id]; if (!v) continue; gDel(vehGrid, id, v.x, v.z); Object.assign(v, { x, y, z, a, fuel, pitch: 0, roll: 0, moved: true, blocked: false }); gAdd(vehGrid, id, x, z); if (physParked.delete(id)) phys.removeParked(id); } // re-added at their saved spots by syncParked
  for (const [i, t] of d.loot || []) if (loot[i]) { loot[i].empty = t; setCrate(i); }
  crates.instanceMatrix.needsUpdate = true;
  for (const [x, z] of d.barrels || []) placeBarrel(x, z);
  if (game.bat > 1) batMesh.studs(true);
  rebuildPlayerModel();
  { const esc = metro.escapeTrack(player.x, player.z, player.y); if (esc) placePlayer(esc.x, esc.y, esc.z); }
  if (d.driving >= 0 && veh[d.driving]) enterVehicle(veh[d.driving]);
  renderInv();
}

// ================================================================ graphics quality: 2 high, 1 medium, 0 low
let gfx = START_GFX, roadWet = 0, roadWetShown = 0, dayNow = 1;
// Adaptive resolution: the frame loop scales the pixel ratio (resScale x the quality's basePR) to hold about 60 fps.
let scatter = null, scatterStale = false;
let basePR = 1, resScale = 1;
// The canvas keeps its size: the city is drawn smaller and finish.js enlarges it with sharpening.
const RES_MIN = 0.6;
function applyRes() {
  renderer.setPixelRatio(basePR); renderer.setSize(innerWidth, innerHeight); composer._pixelRatio = 1; composer.setSize(Math.round(innerWidth * basePR * resScale), Math.round(innerHeight * basePR * resScale)); // (whole pixels)
}
// ---- the city mirrored in the water (water.js mirror): what is worth mirroring goes on its layer as it joins the scene;
// flat ground, small street props, lines and glows stay out. Drawn small, and not at all while no water is in view.
const MIRROR_Q = [{ scale: 0.35, every: 2 }, { scale: 0.5, every: 2 }, { scale: 0.75, every: 2 }]; // Low, Medium, High
const mirSeen = new WeakSet(), lakeBox = waterPolys.map(w => new THREE.Box3(new THREE.Vector3(w.minx, 0, w.minz), new THREE.Vector3(w.maxx, 0.1, w.maxz))), mirFr = new THREE.Frustum(), mirM4 = new THREE.Matrix4(); let mirT = 0, lakesNear = [], wetNear = [];
hemi.layers.enable(MIRROR); sun.layers.enable(MIRROR);
for (const t of flatTiles.values()) for (const m of t.meshes) m.userData.noMirror = true;
const mirFolk = [];
// a road tile is nearly all flat ground: only what stands up from it (bridges, flyovers, railings) is mirrored, as a
// child with the same vertices and a shorter index
function raisedOnly(m) {
  const g = m.geometry, I = g.index?.array, P = g.attributes.position; if (!I) return; const keep = [];
  for (let i = 0; i < I.length; i += 3) if (Math.max(P.getY(I[i]), P.getY(I[i + 1]), P.getY(I[i + 2])) > 0.7) keep.push(I[i], I[i + 1], I[i + 2]);
  if (!keep.length) return;
  const h = new THREE.BufferGeometry(); for (const k in g.attributes) h.setAttribute(k, g.attributes[k]); h.setIndex(new THREE.BufferAttribute(I.constructor.from(keep), 1)); h.boundingSphere = g.boundingSphere;
  const c = new THREE.Mesh(h, m.material); c.layers.set(MIRROR); c.matrixAutoUpdate = false; m.add(c); c.updateMatrixWorld(true); g.addEventListener('dispose', () => h.dispose());
}
// ---- people, animals and rigged vehicles: each is several draws and a set of bones sent to the graphics card, also when
// it stands behind the player or a building. Those out of sight leave layer 0 (so they are neither drawn nor posed) but
// keep a few metres' margin for the shadow they may throw into view.
const folk = [], folkSeen = new WeakSet(), folkS = new THREE.Sphere(), folkF = new THREE.Frustum(), folkM = new THREE.Matrix4(), bodies = createBodies({ THREE }); let folkT = 0;
function cullFolk(dt = 0) {
  if (performance.now() > folkT) {
    folkT = performance.now() + 400;
    for (const o of scene.children) { if (folkSeen.has(o) || o.isLight || o.isInstancedMesh || o.isBatchedMesh || o.isCamera) continue; folkSeen.add(o); const m = []; let skin = false; o.traverse(c => { if (c.isSkinnedMesh) skin = true; if (c.isMesh) m.push(c); }); if (skin) { const b = new THREE.Box3().setFromObject(o), s = b.getSize(_v); folk.push({ o, n: 0, r: Math.min(9, Math.max(1.3, Math.hypot(s.x, s.y, s.z) / 2)), on: true, lvl: 0 }); bodies.add(o); } }
    for (let i = folk.length - 1; i >= 0; i--) { const f = folk[i]; if (!f.o.parent) { showFolk(f, true); folk.splice(i, 1); folkSeen.delete(f.o); } }
  }
  bodies.make(); camera.updateMatrixWorld(); folkF.setFromProjectionMatrix(folkM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const shade = gfx > 0 && dayNow > 0.05 ? 3.5 : 0.3;
  for (const f of folk) {
    if (!f.o.visible) continue; const e = f.o.matrixWorld.elements, d = Math.hypot(e[12] - camera.position.x, e[14] - camera.position.z); folkS.center.set(e[12], e[13] + Math.min(1, f.r * 0.6), e[14]); folkS.radius = f.r + (d < 60 ? shade : 0);
    const on = d < f.r + 3 || (d < VR * 0.9 && folkF.intersectsSphere(folkS) && !roadside?.hidden(e[12], e[14], folkS.radius, e[13] + f.r * 2)); if (on !== f.on) showFolk(f, on);
    if (on && !bodies.waiting) f.lvl = bodies.level(f.o, d, f.lvl);
    if (f.ch === undefined) { f.ch = null; f.o.traverse(o => { if (o.person && !f.ch) f.ch = o.person; }); }
    if (on && d < 16 && f.ch && !f.ch.ownFloor) { f.ch.root.updateWorldMatrix(true, false); seatIK.plant(f.ch, dt, f.ch.root.matrixWorld.elements[13], groundAt); } // both feet on the kerb, ramp or stair they stand on
  }
}
function showFolk(f, on) { f.on = on; f.o.traverse(c => { if (c.isMesh) on ? c.layers.enable(0) : c.layers.disable(0); }); }
// the columns of the screen that show water (0..1), from points on the ground along 32 headings; null: none
// (worked out again only once the view has moved or turned a little: the margin at both sides covers that)
const mirDir = new THREE.Vector3(), mirSaw = { x: 1e9, z: 0, dx: 0, dz: 0, near: null, cols: null };
function waterColumns() {
  camera.getWorldDirection(mirDir); if (Math.abs(mirDir.y) > 0.5) return [0, 1]; const P = camera.position, W = mirSaw;
  if (Math.hypot(P.x - W.x, P.z - W.z) < 0.6 && Math.hypot(mirDir.x - W.dx, mirDir.z - W.dz) < 0.04 && W.near === lakesNear) return W.cols;
  W.x = P.x; W.z = P.z; W.dx = mirDir.x; W.dz = mirDir.z; W.near = lakesNear; return W.cols = findColumns();
}
function findColumns() {
  const N = 32, L = Math.hypot(mirDir.x, mirDir.z), fx = mirDir.x / L, fz = mirDir.z / L, t = Math.tan(camera.fov * Math.PI / 360) * camera.aspect, ex = camera.position.x, ez = camera.position.z; let a = N, b = -1;
  for (let i = 0; i < N; i++) { const k = ((i + 0.5) / N * 2 - 1) * t, dx = fx - fz * k, dz = fz + fx * k; for (let d = 2.5; d < 210; d *= 1.32) { const x = ex + dx * d, z = ez + dz * d; if (wetNear.some(w => x > w.minx && x < w.maxx && z > w.minz && z < w.maxz && inPoly(x, z, w.pts)) && !roadside?.hidden(x, z, 0.3, 0)) { a = Math.min(a, i); b = i; break; } } }
  return b < 0 ? null : [Math.max(0, (a - 2.5) / N), Math.min(1, (b + 3.5) / N)];
}
function mirrorCity() {
  if (performance.now() > mirT) {
    mirT = performance.now() + 500; lakesNear = lakeBox.filter(b => b.distanceToPoint(camera.position) < 200); wetNear = waterPolys.filter((w, i) => lakesNear.includes(lakeBox[i]));
    for (const o of scene.children) {
      if (mirSeen.has(o)) continue; mirSeen.add(o); o.traverse(c => { if (c.isLight) c.layers.enable(MIRROR); }); // every lamp, also unlit ones: with another number of lamps each material switches to another shader and back, every frame
      if (o === sky || o === floodMesh || o === camera || o.isLight || o.isLine || o.userData.noMirror || (o.isMesh && o.material.transparent)) continue;
      if (o.isMesh && o.geometry.attributes.aSurf) { raisedOnly(o); continue; } // roads.js
      let skin = false; o.traverse(c => { if (c.isSkinnedMesh) skin = true; if (!c.isLight && !c.isSprite && !c.isLine) c.layers.enable(MIRROR); });
      if (skin) mirFolk.push([o, true]);
    }
    for (let i = mirFolk.length - 1; i >= 0; i--) { // people, dogs and Nishi: only those close by
      const F = mirFolk[i], o = F[0]; if (!o.parent) { mirFolk.splice(i, 1); mirSeen.delete(o); continue; }
      const on = o.getWorldPosition(_v).distanceTo(camera.position) < 30; if (on !== F[1]) { F[1] = on; o.traverse(c => { if (c.isMesh) on ? c.layers.enable(MIRROR) : c.layers.disable(MIRROR); }); }
    }
  }
  const flood = floodMesh.visible; let near = flood;
  if (!flood && lakesNear.length) { // a lake or river within 200 m and in view
    mirFr.setFromProjectionMatrix(mirM4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld).invert()));
    near = lakesNear.some(b => mirFr.intersectsBox(b));
  }
  let cols = [0, 1]; if (!flood && gfx > 0 && roadWet > 0.25) near = true; // wet streets: the puddles use the picture too
  else if (near && !flood) { cols = waterColumns(); near = !!cols; }
  water.mirror({ renderer, scene, camera, y: flood ? floodMesh.position.y : 0.012, kind: flood ? 'flood' : 'lake', near, cols, ...(eased.mirror ? MIRROR_LESS : MIRROR_Q[gfx]) });
}
// ---- turned down one at a time when the game runs slowly, what shows least first, and back up in the opposite order when
// there is room; only after the last one does the whole game drop a quality. The first GENTLE steps are taken to hold 60
// fps, the others only to hold 30 (a steady 35 with everything on looks better than 45 without shadows).
const EASE = [ // [what (for the log), setting, value, only on these qualities]
  ['resolution 92%', 'res', 0.92], ['resolution 85%', 'res', 0.85],
  ['edges smoothed the cheap way', 'msaa', 0, [2]], ['mirror in the water smaller', 'mirror', 1], ['light in the air off', 'air', 0, [1, 2]], ['litter and grass thinner', 'litter', 1, [1, 2]],
  ['resolution 77%', 'res', 0.77], ['corner shading off', 'ao', 0, [1, 2]], ['resolution 68%', 'res', 0.68], ['shadows only close by', 'shadow', 1, [1, 2]], ['resolution 60%', 'res', RES_MIN]], GENTLE = 2;
const MIRROR_LESS = { scale: 0.3, every: 3 }, easeFull = () => ({ res: 1, msaa: 1, mirror: 0, air: 1, litter: 0, ao: 1, shadow: 0 }); let eased = easeFull(), easeAt = 0;
const easeSteps = () => EASE.filter(e => !e[3] || e[3].includes(gfx));
function easeTo(n) { // the first n steps on, the rest off; only what changes is touched
  const want = easeFull(), was = eased, L = easeSteps(); easeAt = Math.max(0, Math.min(L.length, n)); for (const [, k, v] of L.slice(0, easeAt)) want[k] = v; eased = want;
  if (want.res !== was.res) { resScale = want.res; applyRes(); }
  if (want.msaa !== was.msaa) { setSamples(gfx === 2 && want.msaa ? 4 : 0); fxaa.enabled = gfx < 2 || !want.msaa; }
  if (want.air !== was.air) volPass.taps(want.air && gfx ? [0, 12, 20][gfx] : 0);
  if (want.ao !== was.ao) aoPass.set(want.ao ? [0, 7, 12][gfx] : 0);
  if (want.litter !== was.litter) scatter?.set(want.litter ? gfx - 1 : gfx);
  if (want.shadow !== was.shadow) shadowReach(want.shadow ? 32 : gfx === 2 ? 90 : 55, want.shadow ? 512 : gfx === 2 ? 2048 : 1024);
}
function setSamples(n) { for (const t of [composer.renderTarget1, composer.renderTarget2]) if (t.samples !== n) { t.samples = n; t.dispose(); } }
function shadowReach(ext, size) {
  Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext }); sun.shadow.camera.updateProjectionMatrix(); sunSoftness(sun);
  sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; renderer.shadowMap.needsUpdate = true;
}
function setQuality(q, remember = true) {
  gfx = q; bump.set(q > 0); // walls: relief on Medium and High; the roads keep theirs
  VR = VIEW_R * VIEW_SCALE[q]; camera.far = VR + 250; camera.updateProjectionMatrix(); sky.scale.setScalar(VR + 200); // pools pick VR up on their next refresh
  wallMats = q === 2 ? wallStd : wallLam;
  world.setMaterials({ wall: wallMats }); // loaded tiles now, new tiles from here on
  basePR = q === 2 ? Math.min(devicePixelRatio, 1.5) : q === 1 ? Math.min(devicePixelRatio, 1) : 0.85; resScale = 1; fxaa.enabled = q < 2; applyRes();
  // Shadows: high has soft 2048 shadows over 180 m; medium has plain PCF at 1024 over 110 m (most of the shadow cost is
  // per pixel, so the cheaper filter matters more than the map size); low has none.
  const st = q === 2 ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap; eased = easeFull(); easeAt = 0;
  if (renderer.shadowMap.type !== st) { renderer.shadowMap.type = st; scene.traverse(o => { const m = o.material; if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true; }); }
  aoPass.set([0, 7, 12][q]); scatter?.set(q); volPass.set([0, 12, 20][q], [0.34, 0.4, 0.5][q]); finish.set([3, 4, 5][q], [0.25, 0.25, 0.5][q]); setSamples(q === 2 ? 4 : 0);
  sun.castShadow = q > 0; shadowReach(q === 2 ? 90 : 55, q === 2 ? 2048 : 1024);
  fxaa.enabled = q < 2;
  if (remember) try { localStorage.setItem('nishiGfx2', q); } catch { /* not saved */ } // (v2: an automatic drop used to be saved as the player's choice)
}

// ================================================================ crows and city ambience
const crows = [];
{
  const mat = new THREE.MeshLambertMaterial({ color: 0x18181a, side: THREE.DoubleSide });
  const wing = new THREE.BufferGeometry(); wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.1, 0, 0, 0.14, 0.6, 0, 0.02], 3)); wing.computeVertexNormals();
  const body = new THREE.BoxGeometry(0.34, 0.1, 0.12);
  for (let i = 0; i < 16; i++) {
    // the owner's rigged crow (assets/rigged/animals/crow.glb) flapping and gliding, else two flat wings on a box
    const rig = ANIMALS.crow ? makeRig(ANIMALS.crow, { shadows: false }) : null;
    let g, l = null, r = null;
    if (rig) { g = rig.root; g.scale.setScalar(1.6); rig.play(i % 3 ? 'Fly' : 'Glide', 0, rand(0.85, 1.15)); }
    else { g = new THREE.Group(); l = new THREE.Mesh(wing, mat); r = new THREE.Mesh(wing, mat); r.scale.x = -1; g.add(new THREE.Mesh(body, mat), l, r); g.scale.setScalar(1.5); }
    g.visible = false; scene.add(g);
    crows.push({ g, l, r, rig, cx: 0, cz: 0, rad: rand(8, 30), y: rand(14, 40), a: rand(0, 7), sp: rand(0.25, 0.5) * (Math.random() < .5 ? 1 : -1), ph: rand(0, 7), home: false });
  }
}
// the owner's rigged street props near the player: shop shutters and gates, rooftop laundry and flags, booth barriers
const rigProps = await createRigProps({ THREE, scene, world, loot, lootLive, groundAt, onBuildings: BMODE === 'osm', booths: (() => { const P = props.data.P, b = []; for (let i = 0; i < P.n; i++) if (P.type[i] === 1) b.push({ i, x: P.x[i], z: P.z[i], th: P.th[i] }); return b; })() });
function updateCrows(dt, dayRaw) {
  for (const c of crows) {
    if (!c.home || Math.hypot(c.cx - player.x, c.cz - player.z) > 160) { c.cx = player.x + rand(-90, 90); c.cz = player.z + rand(-90, 90); c.home = true; }
    c.g.visible = dayRaw > 0.3 && weather.rain < 0.5; if (!c.g.visible) continue;
    c.a += c.sp * dt; c.ph += dt * 11;
    c.g.position.set(c.cx + Math.cos(c.a) * c.rad, c.y + Math.sin(c.a * 2) * 2, c.cz + Math.sin(c.a) * c.rad);
    c.g.rotation.y = -c.a + (c.sp > 0 ? 0 : Math.PI);
    if (c.rig) { // 4000 triangles a bird: only those in view and near enough to be more than a dot
      const p = c.g.position, dx = p.x - camera.position.x, dy = p.y - camera.position.y, dz = p.z - camera.position.z, d = Math.hypot(dx, dy, dz); camera.getWorldDirection(_tdir);
      c.g.visible = d < 90 && (dx * _tdir.x + dy * _tdir.y + dz * _tdir.z) > d * 0.35 - 3; if (c.g.visible) c.rig.update(dt); continue;
    }
    const f = Math.sin(c.ph) * 0.7; c.l.rotation.x = f; c.r.rotation.x = f;
  }
}
let crowT = 5, crickT = 2;
function ambience(dt, dayRaw) {
  if (!AC) return;
  crowT -= dt; crickT -= dt;
  if (crowT <= 0) { crowT = SND.crows ? rand(25, 60) : rand(7, 18); if (dayRaw > 0.4 && weather.rain < 0.5 && !playSnd('crows', rand(0.045, 0.09), rand(0.95, 1.05), 0, 'amb')) { const n = 1 + (Math.random() * 3 | 0); for (let i = 0; i < n; i++) tone(820, 560, 0.22, 'sawtooth', 0.025, i * 0.32, 'amb'); } }
  if (crickT <= 0) { crickT = rand(0.4, 1.4); if (dayRaw < 0.25 && weather.rain < 0.3) for (let i = 0; i < 3; i++) tone(4300, 4200, 0.04, 'sine', 0.016, i * 0.07, 'amb'); }
}

// ================================================================ frame update
const skyDay = new THREE.Color(0x8fb2cc), hazeDay = new THREE.Color(0xd3cbb4), skyDusk = new THREE.Color(0xe39a66), skyNight = new THREE.Color(0x060a1c), hazeNight = new THREE.Color(0x141a33), storm = new THREE.Color(0x59636b), tA = new THREE.Color(), tB = new THREE.Color();
let hurtT = 0, nightWarned = false, spawnT = 0, slowT = 0, ghatMsg = 0, rodeTrain = false;
const AIP = { x: 0, y: 0, z: 0, reach: 1.4 }, AIS = { player: AIP, safeSpots: safeList, night: false }; // ai.update input, reused
let aiMs = 0; // smoothed ms per frame of ai.update + dogs (window.__game.aiMs)
function update(dt) {
  const hours = dt * 24 / DAY_SECONDS;
  const prologue = !!game.story && game.story.beat < BEAT.DAY1; // the story's day 0: its own slow clock (story_director.js)
  const rc = coop() && !prologue ? net.clockNow() : null; // co-op: the room's clock
  if (rc) { const nd = rc.day > game.day; game.t = rc.t; game.day = rc.day; if (nd) { dogWant = 4 + (Math.random() * 3 | 0); say(t('Day {d}. You made it through the night.', { d: game.day })); } }
  else if (!prologue) game.t += hours * (storyDead && storyDead.revive && !coop() ? 8 : 1); // dead, waiting for the azan: time runs faster
  { const hold = director.clockHold(); if (hold != null && game.t > hold && game.t < hold + 1) { game.t = hold; if (coop() && net.isHost && (holdSync -= dt) <= 0) { holdSync = 5; net.transport?.room?.setClock?.(net.code, hold, game.day); } } } // the day waits for the team
  director.update(dt); updateMufti(dt);
  // the launch (landmarks.js): steer, sail (meshes, colliders, posts), and carry the walker standing on her decks
  { const Lc = marks.launch;
    if (Lc && Lc.update) {
      const onDeck = !player.veh && !ride && !travelling && !metro.riding() && marks.aboard(player.x, player.y, player.z);
      if (director.atWheel()) { const sv = Math.round(clamp((keys.KeyA ? 1 : 0) - (keys.KeyD ? 1 : 0) - GP.mx - (TC.mx || 0), -1, 1) * 10) / 10; Lc.steer(sv); if (coop() && !net.isHost && sv !== lastSteer) { lastSteer = sv; net.story(game.story ? game.story.beat : 0, { steer: sv }); } } // (the host sails her: Asif's wheel goes to the host)
      else if (!coop() || net.isHost) Lc.steer(0);
      Lc.update(dt);
      if (onDeck) { const c = Lc.carry(player.x, player.y, player.z); pc.shift(c.dx, c.dy, c.dz); player.x += c.dx; player.z += c.dz; player.yaw += c.dyaw; }
      if (coop() && net.isHost && Lc.voyage && Lc.voyage.departed && (launchSync -= dt) <= 0) { launchSync = 0.5; net.story(game.story ? game.story.beat : 0, { snap: Lc.snapshot() }); }
      const st2 = Lc.voyage && Lc.voyage.departed ? Lc.state() : null; // someone went over the side: hands pull them back
      if (st2 && !player.veh && player.y < 1 && lakeAt(player.x, player.z, player.y) && Math.hypot(player.x - st2.x, player.z - st2.z) < 150) {
        overboardT += dt; if (overboardT > 2) { overboardT = 0; const p = Lc.deckSpot((Math.random() * Lc.deckSpots) | 0); placePlayer(p.x, p.y + 0.05, p.z); pc.teleport(p.x, p.y + 0.1, p.z); say(pick('Hands pull you back over the rail.', 'কারা যেন রেলিং টপকে আপনাকে টেনে তুলল।')); }
      } else overboardT = 0;
    } }
  updateDeckFoes(dt); updateLaunchNpcs(dt);
  if (inTunnel && !tunnelBusy && tunnel.update(dt, player)) leaveTunnel();
  if (inTunnel) updateTunnelGuide(dt);
  storyDeadUpdate(hours * (storyDead && storyDead.revive && !coop() ? 8 : 1));
  if (game.t >= 24) { game.t -= 24; game.day++; dogWant = 4 + (Math.random() * 3 | 0); say(t('Day {d}. You made it through the night.', { d: game.day })); }
  game.ayeshaT = Math.max(0, game.ayeshaT - dt);
  updateWeather(dt, hours);
  const W = weather, el = Math.sin((game.t - 6) / 12 * Math.PI), dayRaw = smooth(-0.12, 0.25, el), dusk = Math.max(0, 1 - Math.abs(el) * 5) * (el > -0.2 ? 1 : 0); dayNow = dayRaw; setNightLights(!blackout && (lightsNight ? dayRaw < 0.6 : dayRaw < 0.45)); setLamp(); torch.visible = lightsNight || torch.intensity > 0;
  const day = dayRaw * (1 - W.rain * 0.45);
  tA.copy(skyNight).lerp(skyDay, dayRaw).lerp(storm, W.rain * 0.7 * dayRaw); tB.copy(hazeNight).lerp(hazeDay, dayRaw).lerp(skyDusk, dusk * 0.6).lerp(storm, W.rain * 0.6 * dayRaw);
  if (W.flash > 0) { tA.lerp(new THREE.Color(0xdde6ff), W.flash * 3); tB.lerp(new THREE.Color(0xdde6ff), W.flash * 3); }
  skyU.top.value.copy(tA); skyU.bot.value.copy(tB); scene.fog.color.copy(tB); sky.position.copy(camera.position);
  { // the view range ends in fog; driving, the haze starts further out (a clear view down the road, flyovers and the
    // expressway), up on a deck further still: the far edge stays where the drawn city ends
    const ff = (VR + 30) * (1 - W.rain * 0.5), up = drive ? (drive.v.y > 4 ? 0.7 : 0.62) : 0.55; // (clearer: the haze starts further out)
    scene.fog.far = ff; scene.fog.near = ff * lerp(0.1, up, day);
  }
  hemi.intensity = lerp(0.35, 1.0, day) + W.flash * 6; /* (less flat fill: the sun does more of the work) */ hemi.color.setHex(dayRaw > 0.5 ? 0xdfe8ff : 0x8090c0);
  sun.intensity = 3.5 * day * (1 - W.rain * 0.6); sun.color.setRGB(1, 0.86 + 0.12 * dayRaw * dayRaw, 0.7 + 0.25 * dayRaw * dayRaw);
  const az = (game.t - 6) / 12 * Math.PI;
  { // the shadow box follows the player in whole shadow-map texels (light space), so shadow edges don't crawl and shimmer as you move
    sunDir.set(Math.cos(az) * 200, Math.max(20, el * 220), 90); const dist = sunDir.length(); sunDir.divideScalar(dist);
    sunR.crossVectors(UPV, sunDir).normalize(); sunU.crossVectors(sunDir, sunR);
    const tx = (sun.shadow.camera.right - sun.shadow.camera.left) / sun.shadow.mapSize.x;
    const pr = Math.round((player.x * sunR.x + player.z * sunR.z) / tx) * tx, pu = Math.round((player.x * sunU.x + player.z * sunU.z) / tx) * tx, pd = player.x * sunDir.x + player.z * sunDir.z;
    sun.target.position.set(0, 0, 0).addScaledVector(sunR, pr).addScaledVector(sunU, pu).addScaledVector(sunDir, pd);
    sun.position.copy(sun.target.position).addScaledVector(sunDir, dist);
  }
  for (const m of [...wallStd, ...wallLam]) m.emissiveIntensity = (1 - dayRaw) * 1.1;
  roadside?.setNight((1 - dayRaw) * 1.1, day); // the roadside buildings' lit windows, shops and signs, and their sky light
  for (const m of wallStd) m.envMapIntensity = 0.08 + 0.62 * day;
  for (let i = paintMats.length - 1; i >= 0; i--) { const m = paintMats[i]; if (m.userData.gone) { paintMats.splice(i, 1); continue; } if (m.envMap !== envSky.day) { m.envMap = envSky.day; m.needsUpdate = true; } m.envMapIntensity = 0.05 + 0.95 * day; }
  headMat.emissiveIntensity = (1 - dayRaw) * 2.2; glowMat.opacity = (1 - dayRaw) * 0.55;
  skyU.sunDir.value.copy(sun.position).sub(sun.target.position).normalize();
  skyU.sunCol.value.setRGB(1.0, 0.82 + 0.15 * dayRaw, 0.55 + 0.35 * dayRaw).multiplyScalar(dayRaw * (1 - W.rain * 0.85));
  { // which sky shows: by the sun's height; the sunset picture at dawn and dusk
    const d = smooth(0.12, 0.42, el), n = 1 - smooth(-0.2, 0.02, el), w = skyU.mixW.value;
    w.set(skyU.dayT.value ? d : 0, skyU.duskT.value ? (1 - d) * (1 - n) : 0, skyU.nightT.value ? n : 0, (1 - W.rain * 0.9) * (1 - Math.min(1, W.flash * 3)));
    const u = Math.atan2(skyU.sunDir.value.z, skyU.sunDir.value.x) / (2 * Math.PI) + 0.5; skyU.yaw.value.set(u - SKY_SUN[0], u - SKY_SUN[1]);
  }
  { const env = dayRaw < 0.2 && envSky.night ? envSky.night : envSky.day; for (const m of ROAD_MATS) { if (m.envMap !== env) { m.envMap = env; m.needsUpdate = true; } m.envMapIntensity = 0.2 * (0.12 + 0.88 * day); } } // the sky's light on the road
  { // the air: strong shafts from a low sun and in the wet air after rain, a faint haze at noon, none under ground
    const low = 1 - smooth(0.2, 0.8, el), k = inTunnel ? 0 : smooth(0.0, 0.12, el) * (0.14 + 0.95 * low) * (1 + 0.6 * roadWet) * (1 - W.rain * 0.8);
    volPass.light({ sun: k, warm: low, color: sun.color, spots: drive && !torch.intensity ? NO_SPOTS : lampAt.g && drive ? drive.heads : [torch], points: [campLight, ...lightPool], time: windTime.value });
  }
  fires.update({ camera, dt, rain: W.rain, flood: W.flood > 0.13 ? W.flood : -9, day, height: composer.renderTarget1.height });
  shimmer.place(gfx === 2);
  water.update({ day, rain: W.rain, flood: floodMesh.visible });
  bloom.enabled = gfx > 0; bloom.strength = 0.30 + (1 - dayRaw) * 0.55; bloom.threshold = lerp(0.85, 3.2, dayRaw); /* (by day only glints and fire: sunlit walls are far brighter than white) */ gps.setOpacity(0.8 + 0.2 * dayRaw);
  finish.grade({ day: dayRaw, dusk, rain: W.rain });
  updateCrows(dt, dayRaw); auditOv.update(player.x, player.z);
  windTime.value += dt; windPower.value = 1 + 2 * weather.rain; // tree sway: a breeze, up to a storm in heavy rain
  rigProps.update(dt, player.x, player.z, weather.rain);
  roadside?.update(player.x, player.z, VR + 60, dt);
  ambience(dt, dayRaw);
  PS.x = player.x; PS.z = player.z; PS.y = player.y; PS.day = dayRaw; PS.time = game.t; props.update(dt, PS);
  { // the stalled train exists while the Mufti is being found (beat 5), until it has reached Motijheel
    const S5 = game.story, i = S5 ? MUFTI_STEPS.indexOf(S5.mufti || 'to_mosque') : -1;
    const want = !!S5 && S5.beat === BEAT.MUFTI && i <= MUFTI_STEPS.indexOf('drive_train');
    if (want && !metro.stalled.active) { metro.stalled.reset(); if (i > MUFTI_STEPS.indexOf('doors')) metro.stalled.forceDoors(); } // a load mid-rescue
    else if (!want && metro.stalled.active && !metro.stalled.inCab) metro.stalled.setActive(false);
    if (metro.stalled.inCab && coop() && (trainSync -= dt) <= 0) { trainSync = 0.25; net.story(game.story.beat, { train: metro.stalled.snapshot() }); } // passengers ride the same train
    if (metro.stalled.inCab) metro.stalled.setInput((keys.KeyW ? 1 : 0) + Math.max(0, -(GP.mz + (TC.mz || 0))), (keys.KeyS ? 1 : 0) + Math.max(0, GP.mz + (TC.mz || 0)));
  }
  { const esc = metro.update(dt, PS); if (esc && !player.veh && !metro.riding()) { placePlayer(esc.x, esc.y, esc.z); if (esc.msg) say(esc.msg); } } // a train coming at someone on the track: out of its way
  // physics: stream colliders around the player, drive inputs, fixed 60 Hz substeps (vehicle, knocked cars, props)
  phys.setRoadArea(player.x, player.z);
  if (player.veh) driveInput(dt);
  { // the traffic: drives in the opening (to the adda), stops dead at the white light, gone by morning
    const tb = game.story ? game.story.beat : 99, free = !game.story, on = trafficWant > 0 && (free || (tb <= 2 && trafficLevel > 0)), follow = coop() && !net.isHost;
    if (follow) { /* the host's word */ } else if (tb === 3) traffic.freeze(); else if ((tb >= 4 && !on || on && traffic.frozen) && (traffic.count || traffic.frozen)) traffic.clear(); // (free play counts as beat 99)
    camera.getWorldDirection(_tdir);
    const foci = [player]; if (coop() && !follow) for (const Rm of remotes.values()) if (Rm.has) foci.push(Rm.s);
    traffic.update(dt, { foci, camYaw: Math.atan2(-_tdir.x, -_tdir.z), active: on, night: 1 - day, level: trafficWant * (free && day < 0.15 ? 0.4 : 1) * [0.5, 0.8, 1][gfx], follow });
    if (coop() && !follow && foci.length > 1 && performance.now() - trafSend > 160) { trafSend = performance.now(); const rows = traffic.rows(foci.slice(1)); if (rows.length || trafSent) net.traf(rows, traffic.frozen); trafSent = rows.length; }
    if (free && trafficGain && AC && trafficHum !== on) { trafficHum = on; trafficGain.gain.setTargetAtTime(on ? 0.3 : 0, AC.currentTime, 0.8); } else if (!free) trafficHum = null; // the hum of the street
  }
  phys.step(dt); crashCD -= dt; shoveFrame();
  if (vehDirty) { vehDirty = false; refreshVehicles(player.x, player.z); }
  const night = dayRaw < 0.15;
  if (drone) drone.gain.value = (1 - dayRaw) * 0.085;
  updateAmbience(dt, dayRaw);
  { const env = dayRaw < 0.2 && envSky.night ? envSky.night : envSky.day; if (scene.environment !== env) scene.environment = env; const sh = skySH.get(env); if (sh && skyProbe.userData.of !== env) { skyProbe.userData.of = env; skyProbe.sh.copy(sh); if (env === envSky.night) skyProbe.sh.coefficients.forEach((v, k) => v.multiplyScalar(k ? k < 4 ? 1.1 : 1.2 : 1.08)); /* (measured against three's own look-up: nine numbers are a little dim for a sky of small lamps) */ } scene.environmentIntensity = 0.38 + 0.62 * dayRaw; } // (dimmer at night: the picture is of a lit city, this one is dark)
  roadWet = clamp(roadWet + (weather.rain > 0.15 ? 0.25 * weather.rain : -0.012) * dt, 0, 1); // soaks fast, dries slowly
  if (Math.abs(roadWet - roadWetShown) > 0.01) { roadWetShown = roadWet; ROAD_BUMP.wet.value = roadWet; } // (roads.js: darker, shining, with puddles)

  if (night) {
    if (!nightWarned) { nightWarned = true; say(t('Night falls. The Nishi are walking. Stay near fire, or keep moving.')); }
    spawnT -= dt;
    if (spawnT <= 0 && !game.dev && (!coop() || net.isHost) && director.nishiAllowed() && !inTunnel && enemies.filter(e => e.hp > 0).length < Math.min(14, 3 + game.day * 2)) { spawnNishi(); spawnT = rand(3, 8) / Math.min(3, game.day); }
    if (game.story && game.day >= 2 && game.day <= 4 && (trainHaltT -= dt) <= 0) { // WP5: a train stops between stations at night
      trainHaltT = rand(300, 700); const tr = metro.haltTrain(rand(25, 50), player.x, player.z);
      if (tr && metro.riding() && metro.riderPose()?.halted) say(pick('The train shudders to a stop between stations. The lights hum. Something taps on the roof.', 'ট্রেনটা দুই স্টেশনের মাঝে ঝাঁকুনি দিয়ে থেমে গেল। বাতি গুনগুন করছে। ছাদে কিছু একটা টোকা দিচ্ছে।'));
    }
  } else nightWarned = false;

  // movement
  let sprint = false, wet = false;
  if (player.veh) updateDriving(dt, dayRaw);
  else if (ride) { /* a passenger: coopFrame() seats the player and the camera once the driver's vehicle has moved */ }
  else if (seatIn) updateSeat(dt); // a passenger in a parked vehicle
  else if (benchSit && !(keys.KeyW || keys.KeyS || keys.KeyA || keys.KeyD || GP.mx || GP.mz || TC.mx || TC.mz)) { // sitting on a bench at the stall
    player.x = benchSit.x; player.y = benchSit.y; player.z = benchSit.z; player.vy = 0;
    if (keys.ArrowLeft) player.yaw += dt * 2.2; if (keys.ArrowRight) player.yaw -= dt * 2.2;
    updateBench(dt);
    if (game.tp && benchSit) { const cp = Math.cos(player.pitch), fx = -Math.sin(player.yaw) * cp, fz = -Math.cos(player.yaw) * cp; let d = 2.6; while (d > 0.8 && insideBuilding(player.x - fx * d, player.z - fz * d)) d -= 0.3; camera.position.set(player.x - fx * d, Math.max(0.4, 1.5 + player.y - Math.sin(player.pitch) * d), player.z - fz * d); } // third person: from behind, or wherever the arrows turn it
    updatePlayerModel(dt, false, false);
  }
  else if (benchSit) benchStand(false);
  else if (travelling) { camera.position.set(player.x, player.y + 1.65, player.z); camera.rotation.set(player.pitch, player.yaw, 0); } // goto: held still while the area loads
  else if (metro.stalled.inCab) { // driving the stalled train from its front cab
    const cp = metro.stalled.cabPose();
    player.x = cp.x; player.y = cp.floorY; player.z = cp.z; player.vy = 0; player.yaw += cp.dYaw; rodeTrain = true;
    camera.position.set(cp.x, cp.y, cp.z); camera.rotation.set(player.pitch, player.yaw, 0);
    updatePlayerModel(dt, false, false);
  }
  else if (metro.riding()) { // riding the metro: the train carries you
    const rp = metro.riderPose();
    player.x = rp.x; player.y = rp.y; player.z = rp.z; player.vy = 0; player.yaw += rp.dHeading; rodeTrain = true; // no physics move: the train carries you
    camera.position.set(rp.x, rp.y + 1.65, rp.z); camera.rotation.set(player.pitch, player.yaw, 0);
    updatePlayerModel(dt, false, false);
  } else {
    let mx = 0, mz = 0;
    if (keys.KeyW) mz -= 1; if (keys.KeyS) mz += 1; if (keys.KeyA) mx -= 1; if (keys.KeyD) mx += 1;
    mx += GP.mx + TC.mx; mz += GP.mz + TC.mz; // gamepad left stick, touch joystick (0 when none)
    if (keys.ArrowLeft) player.yaw += dt * 2.2; if (keys.ArrowRight) player.yaw -= dt * 2.2;
    if (keys.ArrowUp) player.pitch = Math.min(1.4, player.pitch + dt * 1.5); if (keys.ArrowDown) player.pitch = Math.max(-1.4, player.pitch - dt * 1.5);
    const moving = mx || mz; wet = player.y < 1 && lakeAt(player.x, player.z, player.y);
    sprint = (keys.ShiftLeft || GP.sprint || TC.sprint) && moving && S.stam > 1 && !wet;
    if (sneaking && (sprint || wet)) sneaking = false;
    const speed = (sprint ? (perk('cricketer') ? 8.4 : 7.5) : sneaking ? 1.1 : 4.4) * (wet ? 0.45 : 1) * (S.hp < 25 ? 0.75 : 1) * (W.flood > 0.2 ? 1 - W.flood * 0.6 : 1);
    if (rodeTrain) { rodeTrain = false; pc.teleport(player.x, player.y, player.z); } // off the train (any way): the walker starts here
    let dx = 0, dz = 0;
    if (moving) {
      const l = Math.hypot(mx, mz), sn = Math.sin(player.yaw), cs = Math.cos(player.yaw), mag = Math.min(1, l); mx /= l; mz /= l; // a half-tilted stick walks slower
      dx = (mx * cs + mz * sn) * speed * mag * dt; dz = (-mx * sn + mz * cs) * speed * mag * dt;
    }
    if (dodgeT > 0) { const v = 9.5 * Math.min(1, dodgeT / 0.2); dodgeT -= dt; dx = Math.sin(player.yaw) * v * dt; dz = Math.cos(player.yaw) * v * dt; }
    const jump = keys.Space && S.stam > 8 && !wet && pc.position().grounded;
    { const cr = metro.stalled.carry(player.x, player.y, player.z); if (cr) { dx += cr.dx; dz += cr.dz; player.yaw += cr.dYaw; } } // standing in the moving stalled train
    const s = pc.move(dx, dz, jump, dt); // physics: walls, kerbs (autostep), stairs, ramps, parked cars; gravity and jumps
    if (jump) { S.stam -= 8; sneaking = false; airT = 0.001; if (playerChar?.has('JumpStart')) { playerChar.endAct(0.1); playerChar.once('JumpStart', 0.06, { speed: 1.2, then: 'Fall' }); } }
    if (!s.grounded) airT += dt; else if (airT) { if (airT > 0.28 && !moving) playerChar?.once(s.fall > 8 ? 'LandHard' : 'Land', 0.07, { speed: 1.25 }); else if (playerChar?.current() === 'JumpStart') playerChar.play('Idle', 0.12); airT = 0; }
    player.x = s.x; player.y = s.y; player.z = s.z; player.vy = s.vy;
    if (!inTunnel && !tunnelBusy && (Math.abs(player.x) > HX || Math.abs(player.z) > HZ)) placePlayer(clamp(player.x, -HX, HX), player.y, clamp(player.z, -HZ, HZ)); // the tunnel lies beyond the map's edge (tunnel.js ORIGIN)
    if (s.fall > 11) { S.hp -= (s.fall - 11) * 6; hurtT = 0.6; sfx('hurt'); }
    game.teaT = Math.max(0, (game.teaT || 0) - dt);
    S.stam = clamp(S.stam + (sprint ? -22 * (game.teaT > 0 ? 0.5 : 1) : 14 * (perk('driver') ? 1.4 : 1)) * dt, 0, 100);
    const onGround = s.grounded;
    const bob = moving && onGround ? Math.sin(performance.now() / (sprint ? 85 : 120)) * 0.05 : 0;
    crouchK += ((sneaking ? 1 : 0) - crouchK) * Math.min(1, dt * 8);
    camera.position.set(player.x, 1.65 + player.y + bob - (wet ? 0.55 : 0) - crouchK * 0.5, player.z);
    camera.rotation.set(player.pitch, player.yaw, 0);
    if (game.tp) { // third person: pull the camera back along the view, stopping before walls
      const cp = Math.cos(player.pitch), fx = -Math.sin(player.yaw) * cp, fy = Math.sin(player.pitch), fz = -Math.cos(player.yaw) * cp;
      let d = 3.4; while (d > 0.8 && insideBuilding(player.x - fx * d, player.z - fz * d)) d -= 0.4;
      camera.position.set(player.x - fx * d + Math.cos(player.yaw) * 0.45, Math.max(0.4, 1.95 + player.y - fy * d), player.z - fz * d - Math.sin(player.yaw) * 0.45);
    }
    updatePlayerModel(dt, moving, sprint);
  }
  if (player.veh && PEDAL.has(player.veh.t)) S.stam = clamp(S.stam + (keys.KeyW ? 0 : 10) * dt, 0, 100);
  if (engine) { // engine and exhaust: revs from the speed and gear (as the dials), louder and brighter on the throttle
    const D = drive, motor = D && VT[D.v.t].fuelUse && D.v.fuel > 0 && W.flood <= VT[D.v.t].flood, t = AC.currentTime;
    if (BUS && BUS.veh.gain.value < MIX_TRIM.veh * VOL.sfx * 0.5) BUS.veh.gain.setTargetAtTime(MIX_TRIM.veh * VOL.sfx, t, 0.08); // back up after a pause
    if (!motor) { engine.g.gain.setTargetAtTime(0, t, 0.08); engine.ng.gain.setTargetAtTime(0, t, 0.08); }
    else {
      const cng = D.v.t === 'cng' || D.v.t === 'moto', bus = D.v.t === 'bus' || D.v.t === 'leguna', kmh = Math.abs(D.speed) * 3.6, step = cng ? 14 : bus ? 13 : 24, gear = Math.min(cng ? 3 : 4, Math.floor(kmh / step));
      const want = kmh < 1 ? (cng ? 1500 : bus ? 650 : 850) : (cng ? 2200 : bus ? 900 : 1100) + (kmh - gear * step) / step * (cng ? 3800 : bus ? 1500 : 3300) + (D.thr ? (bus ? 250 : 500) : 0);
      engine.rpm += (want - engine.rpm) * Math.min(1, dt * (bus ? 3 : 6)); // a heavy diesel spins up slowly
      const fire = engine.rpm / (cng ? 60 : bus ? 20 : 30), thr = D.thr ? 1 : 0; // firing note: a 4-cylinder fires twice a turn, a 2-stroke single once, the bus's diesel six three times
      engine.o.frequency.setTargetAtTime(fire, t, 0.03); engine.sub.frequency.setTargetAtTime(fire / 2, t, 0.03);
      engine.f.frequency.setTargetAtTime((cng ? 900 : bus ? 220 : 380) + thr * (cng ? 1500 : bus ? 600 : 1100) + engine.rpm * 0.08, t, 0.05);
      engine.g.gain.setTargetAtTime((cng ? 0.022 : bus ? 0.042 : 0.03) + thr * 0.035, t, 0.06);
      engine.nb.frequency.setTargetAtTime(fire * (cng ? 3 : 2.5), t, 0.05); engine.ng.gain.setTargetAtTime((bus ? 0.02 : 0.012) + thr * (cng ? 0.05 : 0.07), t, 0.08);
    }
  }

  // AI (ai.js): navmesh slices, Nishi / survivor / dog behaviour, the Detour crowd; attacks arrive through ai.onAttack
  const aiT = performance.now();
  { const v = player.veh; AIP.x = player.x; AIP.z = player.z; AIP.y = v ? (v.y || 0) : player.y; AIP.reach = v ? VT[v.t].hw + 1.1 : 1.4; AIS.night = night; }
  if (coop()) coopAITarget(AIP);
  ai.update(dt, AIS);
  updateDogs(dt, night);
  aiMs += (performance.now() - aiT - aiMs) * 0.05;

  // survival
  const sheltered = (player.veh && !OPEN.has(player.veh.t)) || (!player.veh && (marks.indoors(player.x, player.y, player.z) || tunnel.indoors(player.x, player.y, player.z) || monuments.indoors(player.x, player.y, player.z)));
  if (game.dev) Object.assign(S, { hp: 100, food: 100, water: 100 }); // dev mode: nothing wears you down
  S.food = Math.max(0, S.food - dt * 0.1 * (sprint ? 1.6 : 1));
  S.water = Math.max(0, S.water - dt * 0.15 * (sprint ? 1.8 : 1));
  if (W.rain > 0.3 && !sheltered) S.water = Math.min(100, S.water + W.rain * 0.35 * dt);
  if (S.food <= 0) S.hp -= dt * 0.8; if (S.water <= 0) S.hp -= dt * 1.2;
  let nearFire = false;
  for (const b of barrels) {
    if (Math.hypot(b.x - player.x, b.z - player.z) < 6) nearFire = true;
    if (b.light) b.light.intensity = FIRE_LIGHT * fires.light(b.fire) * lerp(1, 0.25, day); // beats with the flame
  }
  // survivor camps: one shared light follows the nearest camp
  let nc = null, ncd = 70;
  for (const n of Object.values(npcObjs)) {
    const d = Math.hypot(n.fx - player.x, n.fz - player.z); if (d < 6) nearFire = true; if (d < ncd) { ncd = d; nc = n; }
    if (n.onLaunch || n.gone || n.guide) continue; // on the launch (updateLaunchNpcs), gone into the river, or leading the way in the tunnel (updateTunnelGuide)
    if (n.cellar) { // Ayesha by the open cellar door, beckoning (until the tunnel)
      n.x = n.cellar.x; n.z = n.cellar.z; n.g.position.set(n.x, 0.1, n.z); n.g.rotation.y = Math.atan2(player.x - n.x, player.z - n.z);
      if (n.ch) { const dp = Math.hypot(player.x - n.x, player.z - n.z); acts.survivor(n, dt, { v: 0, dp, talking: speaks(n.id), beckon: true, works: false }); n.ch.ownFloor = true; n.ch.update(dt); } continue;
    }
    if (n.seated) { if (!n.g.parent || !n.g.parent.parent) storyUnseat(n, player); else if (n.ch) { n.ch.play(RIDER(n.ch), 0.3); n.ch.update(dt); } continue; } // riding the pickup bus
    // position, facing and clip from the AI agent (quests use n.x / n.z); before the navmesh reaches it, as before
    const a = ai.agent(n.aid), live = !n.atPost && a && a.state !== 'wait';
    if (n.atPost) { n.x = n.post.x; n.z = n.post.z; n.g.position.set(n.x, n.post.y, n.z); }
    else if (live) { n.x = a.x; n.z = a.z; n.g.position.set(a.x, a.y, a.z); }
    if (n.ch) n.ch.ownFloor = n.atPost; // (the stall's own floor: no feet pulled down to the ground)
    if (d < 120) {
      const dp = Math.hypot(player.x - n.x, player.z - n.z);
      const turn = n.atPost && !n.holding && dp < 2.6; // at the stove: works, and looks up to talk to whoever is right there
      n.g.rotation.y = n.atPost ? (turn ? Math.atan2(player.x - n.x, player.z - n.z) : n.post.yaw) : live ? a.yaw : Math.atan2(player.x - n.x, player.z - n.z);
      if (n.ch) {
        const greet = barkState(n).wave; barkState(n).wave = false;
        acts.survivor(n, dt, { v: live && !n.atPost ? Math.hypot(a.vx, a.vz) : 0, dp, turn, talking: speaks(n.id) || n.holding || (live && !n.atPost && a.state === 'talk' && !n.ch.info), night: dayNow < 0.2, atFire: weather.flood < 0.1 && Math.hypot(n.fx - n.x, n.fz - n.z) < 3.2, works: weather.flood < 0.1 && (!game.story || game.story.beat > 2), kettle: stalls[n.id]?.B.kettle,
          danger: enemies.some(e => e.hp > 0 && Math.abs(e.x - n.x) < 9 && Math.abs(e.z - n.z) < 9), greet });
        n.ch.update(dt);
      }
      const cur = game.q < QUESTS.length && QUESTS[game.q].npc === n.id, ready = cur && game.qa && (QUESTS[game.q].need.bring ? Math.hypot(peacock.x - n.x, peacock.z - n.z) < 12 : Object.entries(QUESTS[game.q].need).every(([k, v]) => inv[k] >= v));
      n.g.userData.bang.visible = (cur && !ready) || (n.id === 'ayesha' && game.ayeshaT <= 0);
      n.g.userData.ask.visible = ready;
      n.g.userData.tag.visible = dp > 3.5;
      n.g.userData.bang.position.y = n.g.userData.ask.position.y = 2.95 + Math.sin(performance.now() / 300) * 0.08;
    }
  }
  addaStage.update(dt);
  if (airTea) { // the airport tea seller: stirs, looks up to talk to whoever comes to the counter
    const P0 = airTea.st.post, dv = Math.hypot(player.x - P0.x, player.z - P0.z);
    if (dv < 100) {
      airTea.st.B.steam.update(dt);
      if (airTea.ch) { const talk = dv < 2.8; airTea.g.rotation.y = talk ? Math.atan2(player.x - P0.x, player.z - P0.z) : P0.yaw; acts.survivor(airTea.n ||= { id: 'tea', g: airTea.g, ch: airTea.ch, atPost: true, post: P0 }, dt, { kettle: airTea.st.B.kettle, v: 0, dp: dv, turn: talk, talking: talk && speaks('teaseller') }); airTea.ch.update(dt); }
    }
  }
  if (nc) { campLight.position.set(nc.fx, nc.flame.y + 0.75, nc.fz); campLight.intensity = FIRE_LIGHT * 0.85 * fires.light(nc.flame) * lerp(1, 0.2, day); } else campLight.intensity = 0;
  if (S.food > 50 && S.water > 50) S.hp += dt * (nearFire ? 1.5 : 0.25) * (perk('doctor') ? 1.5 : 1);
  if (player.veh) updatePlayerModel(dt, false, false);
  batK += clamp((game.armed ? 1 : 0) - batK, -dt * 5, dt * (swingT > 0 ? 20 : 5)); // (first person: comes up from below, goes down again)
  batMesh.visible = !player.veh && !game.tp && !metro.riding() && batK > 0.01;
  S.hp = Math.min(100, S.hp);

  // Nishi: ai.js moves them (navmesh paths round buildings, flanking, fire avoidance, dawn retreat) and lands their
  // attacks (ai.onAttack, Nishi section); here: visuals, running them down, and clean-up ('gone' = faded out)
  const v = player.veh, D = drive;
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i], a = ai.agent(e.aid);
    if (!a || a.state === 'gone') { removeEnemy(i); continue; }
    if (e.hp <= 0 && a.state !== 'dead') ai.kill(e.aid);
    e.x = a.x; e.y = a.y; e.z = a.z;
    const d = Math.hypot(player.x - e.x, player.z - e.z);
    if (d > 150) { removeEnemy(i); continue; }
    e.g.scale.setScalar(Math.max(0.01, a.fade));
    if (e.ch) {
      if (a.anim === 'Float' && e.ch.current() === 'Wail') e.ch.play('Float', 0.4); // the wail is over
      if (e.ch.walker) { // the owner's ghosts walk: stand, stalk or run by their speed (between blows and wails)
        const cur = e.ch.current(), busy = cur === 'Attack' || (cur === 'Hit' && e.ch.busy()) || (cur === 'Wail' && a.anim === 'Wail') || a.anim === 'Attack';
        if (!busy && e.hp > 0) { const sp = Math.hypot(a.vx || 0, a.vz || 0), run = sp > 2.6;
          e.ch.play(sp < 0.3 ? (e.v === 'skondhokata' ? 'Search' : 'Idle') : run ? 'Chase' : 'Stalk', 0.3, sp < 0.3 ? 1 : clamp(sp / (run ? 3.6 : 1.4), 0.6, 1.5)); }
      }
      if (e.v === 'chaya') e.ch.setOpacity((0.45 + 0.2 * Math.sin(e.ph * 3.1) * Math.sin(e.ph * 7.3) + (Math.random() < 0.04 ? -0.3 : 0)) * a.fade); // a flickering shadow
      if (d < 120) e.ch.update(dt);
    }
    e.ph += dt * (e.v === 'daanob' ? 1.6 : 3); e.g.position.set(e.x, e.y + (e.ch?.walker ? 0 : Math.sin(e.ph) * (e.v === 'daanob' ? 0.04 : 0.12) + 0.1) + (e.y < 1 ? W.flood * 0.5 : 0), e.z); // (the walking ghosts keep their feet down)
    e.g.rotation.y = a.yaw;
    // vehicles: one hit breaks a Nishi; a Daanob takes damage by speed (1 s between hits) and needs a fast ram
    e.hitT -= dt;
    if (e.hp > 0 && e.hitT <= 0 && v && D && Math.abs(D.speed) > 4 && d < VT[v.t].hl + 0.6 && Math.abs(e.y - (v.y || 0)) < 2) {
      sfx('crash'); e.hitT = 1;
      e.hp -= e.v === 'daanob' ? Math.floor(Math.abs(D.speed) / 2) : e.hp;
      if (e.hp <= 0) breakNishi(e, NISHI_KIND[e.v].run); else ai.nudge(e.aid, (e.x - v.x) / (d || 1) * 3, (e.z - v.z) / (d || 1) * 3);
    }
  }
  hurtT = Math.max(0, hurtT - dt); $('hurt').style.opacity = Math.max(hurtT * 1.6, S.hp < 25 ? 0.35 : 0);

  for (let i = 0; i < loot.length; i++) if (loot[i].empty > 0) { loot[i].empty -= dt; if (loot[i].empty <= 0) { setCrate(i); crates.instanceMatrix.needsUpdate = true; } }

  swingT = Math.max(0, swingT - dt);
  updateBat(dt); if (heavyT > 0) poseHeavy(batMesh, 1 - heavyT / HEAVY); else { batMesh.position.set(0.34, -0.42 - (1 - batK) * (1 - batK) * 0.75, -0.8); poseBat(batMesh, swingT); }

  if (airTea && director.pickupWait() && !player.veh && !ride && !seatIn) { // Saadad waits at the gate until Asif's car comes
    const c = airTea.st.W(0, 3), dx = player.x - c.x, dz = player.z - c.z, d = Math.hypot(dx, dz), R = 32;
    if (d > R) {
      placePlayer(c.x + dx / d * R, player.y, c.z + dz / d * R);
      if (playT - (airTea.warnT || -99) > 6) { airTea.warnT = playT; say(pick('Asif and Shihab are on their way by car. Wait here: have a cup of tea at the stall.', 'আসিফ আর শিহাব গাড়ি নিয়ে আসছে। এখানেই অপেক্ষা করুন: দোকানে বসে এক কাপ চা খান।')); }
    }
  }
  // objective & waypoint beams
  const o = objective(); beam.visible = !!o; if (o) beam.position.set(o.x, 0, o.z);
  updatePins();
  if (talkAt && Math.hypot(talkAt.x - player.x, talkAt.z - player.z) > 6) { $('talk').style.display = 'none'; talkAt = null; }

  // final goal: Sadarghat at dawn
  // (the launch, MV Bhorer Alo, is moored beside the pontoon: be aboard between 5 and 7 AM)
  if (game.q >= QUESTS.length) {
    const g = marks.launchGate || GHAT, onBoard = marks.launchGate ? marks.aboard(player.x, player.y, player.z) : Math.hypot(GHAT.x - player.x, GHAT.z - player.z) < 30;
    const Lc = marks.launch;
    if (Lc && Lc.voyage && Lc.voyage.departed) { if (!game.story && !game.dev && Lc.state().s > 600) return win(); } // classic mode: the ending once she is well out on the river
    else if (onBoard && game.t >= 5 && game.t < 7 && !game.story && !game.dev) { if (!Lc || !Lc.depart) return win(); Lc.depart(); say(pick('MV Bhorer Alo casts off. Hold on.', 'এমভি ভোরের আলো ঘাট ছাড়ল। শক্ত করে ধরুন।')); }
    if (onBoard || Math.hypot(g.x - player.x, g.z - player.z) < 40) {
      ghatMsg -= dt;
      if (ghatMsg <= 0) { ghatMsg = 20; say(onBoard ? tpl(pick('You are aboard. The launch leaves at dawn, 5 to 7 AM. It is {t}. Hold on until then.', 'আপনি লঞ্চে উঠেছেন। লঞ্চ ছাড়বে ভোর ৫টা থেকে ৭টার মধ্যে। এখন {t}। ততক্ষণ টিকে থাকুন।'), { t: clockText() }) : tpl(pick('The launch leaves at dawn, 5 to 7 AM. It is {t}. Walk up the gangway and wait aboard.', 'লঞ্চ ছাড়বে ভোর ৫টা থেকে ৭টার মধ্যে। এখন {t}। সিঁড়ি দিয়ে লঞ্চে উঠে অপেক্ষা করুন।'), { t: clockText() })); }
    }
  }
  // streaming & pools: road tiles every frame (roads.js lazy mode, ~4 ms budget); building tiles every 0.3 s (the stream
  // uploads at most 2 meshes a frame on its own)
  roads.setVisibleAround(player.x, player.z, VR + 100);
  if (cratesDirty) refreshCrates(crateAt.x, crateAt.z); // a crate emptied or refilled
  monuments.tick(dt, !!game.story && game.story.beat < BEAT.DAY1 && !blackout); // the fountains run on the normal day, until the white light
  slowT -= dt;
  if (slowT <= 0) { slowT = 0.3; updateRoute(false); world.update(player.x, player.z); streamBusy = world.stats().pending > 0; if (scatterStale && !streamBusy) { scatterStale = false; scatter.refresh(); } refreshVehicles(player.x, player.z); syncParked(player.x, player.z); syncAiVehicles(player.x, player.z); refreshFurniture(player.x, player.z); fuel.update(player.x, player.z, VR + 60, blackout ? 0 : 1 - dayNow); marks.update(player.x, player.z, VR + 60, blackout ? 0 : 1 - dayNow); monuments.update(player.x, player.z, VR + 60, blackout ? 0 : 1 - dayNow, dayNow); /* the white light: every lamp and sign dies */ refreshTrees(player.x, player.z); refreshCrates(player.x, player.z); for (const t of flatTiles.values()) for (const m of t.meshes) { const g = m.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); const bs = g.boundingSphere; m.visible = Math.hypot(bs.center.x - player.x, bs.center.z - player.z) - bs.radius < VR + 100; } metro.setVisibleAround(player.x, player.z, VR + 150); updateBarks(); updateNightCall(0.3); }

  if (S.hp <= 0 && !game.dead) die();
}
function clockText() { const h = Math.floor(game.t), m = Math.floor((game.t % 1) * 60); return digits(String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0')); }
function die() {
  if (!coop() && storyDeath()) return; // the story: revival at the next azan (after the Mufti's first)
  if (coop()) return coopDown(); // co-op: down for 10 s, back up beside a teammate
  metro.cancelRide(); playerChar?.once('Death'); game.dead = true; sfx('die'); document.exitPointerLock?.(); clearSave();
  let best = 0; try { best = +localStorage.getItem('nishiBest') || 0; if (game.day > best) localStorage.setItem('nishiBest', game.day); } catch {}
  $('deadT').textContent = t(S.food <= 0 || S.water <= 0 ? 'Dhaka outlasted you' : 'The Nishi took you');
  $('deadS').textContent = t('You survived until day {d}, broke {k} Nishi and helped {q} of 5 survivors.', { d: game.day, k: game.kills, q: game.q }) + ' ' + (game.day > best ? t('Your best run yet.') : t('Best run: day {b}.', { b: best }));
  $('dead').classList.remove('ending'); againLabel(false);
  $('dead').style.display = 'grid';
}
function win() {
  game.won = true; game.dead = true; clearSave(); document.exitPointerLock?.(); sfx('horn');
  $('deadT').textContent = t('You made it out of Dhaka');
  $('deadS').textContent = t('The launch pulls away from Sadarghat at {t} on day {d}, carrying you, Rahim, Nusrat, Babul, Sumon and Imran down the Buriganga. You broke {k} Nishi on the way.', { t: clockText(), d: game.day, k: game.kills });
  $('dead').classList.remove('ending'); againLabel(false);
  $('dead').style.display = 'grid';
}

// ================================================================ HUD update
let hudT = 0;
function hud() {
  $('bH').style.width = S.hp + '%'; $('bF').style.width = S.food + '%'; $('bW').style.width = S.water + '%'; $('bS').style.width = S.stam + '%';
  const phase = game.t >= 5 && game.t < 7 ? 'Dawn' : game.t >= 7 && game.t < 17.5 ? 'Daylight' : game.t >= 17.5 && game.t < 19 ? 'Dusk' : 'Night';
  const wx = weather.rain > 0.7 ? t('heavy rain') : weather.rain > 0.15 ? t('rain') : '', fl = weather.flood > 0.13 ? t('flood {n} cm', { n: Math.round(weather.flood * 100) }) : '';
  $('clock').innerHTML = `${clockText()}<small>${[t(phase), wx, fl].filter(Boolean).join(' · ')}</small>`;
  $('locN').textContent = placeName(); $('locS').textContent = (game.char ? game.char.name + ' · ' : '') + t('Day {d} · Nishi broken: {k}', { d: game.day, k: game.kills });
  const o = objective(), wp = activePin();
  $('obj').innerHTML = (o ? `<b>★</b> ${esc(o.text)} · ${fmtD(Math.hypot(o.x - player.x, o.z - player.z))}` : '') + (wp ? `<br><b style="color:#e8317a">◆</b> ${t('Waypoint {n}', { n: wp.n })} · ${fmtD(route && route.pin ? route.len : Math.hypot(wp.x - player.x, wp.z - player.z))}` : '');
  const pr = $('prompt'); let msg = '';
  if (player.veh) {
    const v = player.veh, T = VT[v.t], kmh = Math.round(Math.abs(drive.speed) * 3.6);
    $('veh').style.display = 'block';
    $('veh').innerHTML = `<b>${esc(vehName(v))}</b> · ${t('{kmh} km/h', { kmh })} · ${T.fuelUse ? t('fuel {f}%', { f: Math.round(v.fuel) }) : t('pedal power')}${weather.flood > T.flood ? ' · <span style="color:#ff8a8a">' + t('engine flooded') + '</span>' : ''}<br><small>${t('F get out')} · ${t(v.t === 'rick' ? 'H bell' : 'H horn')}${drive.heads.length ? ' · ' + t('T headlights') : ''} · ${t('Space handbrake')}</small>`;
    const n = nearestNpc(6); if (n) msg = t('E  Talk to {name}', { name: npcName(n) }); else if (T.fuelUse && nearestLoot(14, 'p') >= 0) msg = t('E  Fill the tank');
  } else {
    $('veh').style.display = 'none';
    const n = nearestNpc(3.2), i = nearestLoot(2.6), vv = nearestVehicle(1.8), sp = props.prompt(player.x, player.z), mp = metro.prompt(player.x, player.z, player.y);
    const stp = metro.stalled.prompt(player.x, player.z, player.y);
    const cellarNear = game.story && game.story.beat === BEAT.LALBAGH && game.story.cellarOpen && stalls.ayesha && stalls.ayesha.B.cellar && (() => { const st = stalls.ayesha, c = st.W(st.B.cellar.x, st.B.cellar.z); return Math.hypot(player.x - c.x, player.z - c.z) < 2.6; })();
    if (cellarNear) msg = pick('Step onto the cellar stairs to go down', 'নিচে নামতে মেঝের সিঁড়িতে পা রাখুন');
    else if (stp) msg = stp.text;
    else if (coop() && downMate(2.2)) msg = tpl(pick('E  Help {n} up', 'E  {n}-কে তুলুন'), { n: downMate(2.2).name });
    else if (benchSit) msg = pick('E or move  Stand up', 'E বা হাঁটলে  উঠে দাঁড়ান');
    else if (atTeaCounter()) msg = pick('E  Have tea and a snack', 'E  চা-নাস্তা খান');
    else if (!player.veh && benchSeat(1.3)) msg = pick('E  Sit on the bench', 'E  বেঞ্চে বসুন');
    else if (mp) msg = mp.text;
    else if (n) msg = t('E  Talk to {name}', { name: npcName(n) });
    else if (i >= 0) msg = t('E  Search {where}', { where: shopName(loot[i]) });
    else if (nearestPump(4.5) && player.y < 1.5) { const st = nearestPump(4.5), left = pumpStock(st); msg = left > 0 ? tpl(pick('E  Fill a fuel can ({n} left)', 'E  এক ক্যান তেল ভরুন (আর {n}টি)'), { n: digits(left) }) : pick('The pump is dry', 'পাম্প শুকনো'); }
    else if (sp) msg = sp.text;
    else if (ride) msg = tpl(pick('F  Get out · riding with {n}', 'F  নেমে যান · {n}-এর সাথে যাচ্ছেন'), { n: remotes.get(ride.id)?.name || '…' });
    else if (seatIn) msg = pick('F  Get out', 'F  নেমে যান');
    else if (coop() && nearestRideable(2.2)) { const rr = nearestRideable(2.2), free = SEATS[rr.s.veh.t].length - seatsTaken(rr.id).size; msg = free > 0 ? tpl(pick('F  Ride with {n} ({f} seats free)', 'F  {n}-এর সাথে উঠুন ({f}টি সিট খালি)'), { n: rr.name, f: digits(free) }) : tpl(pick('{n}\'s vehicle is full', '{n}-এর গাড়িতে জায়গা নেই'), { n: rr.name }); }
    else if (coop() && nearestTeammate(3)) msg = tpl(pick('Y  Give items to {n}', 'Y  {n}-কে জিনিস দিন'), { n: nearestTeammate(3).name });
    else if (vv) { const nm = vv.quest ? t('peacock rickshaw') : vehName(vv); msg = tpl(pick('F  {v}: drive or get on', 'F  {v}: চালাবেন, না যাত্রী হবেন'), { v: nm }) + (VT[vv.t].fuelUse ? t(' (fuel {f}%)', { f: Math.round(vv.fuel) }) : ''); }
    else if (player.y < 1 && (lakeAt(player.x, player.z, player.y) || weather.flood > 0.3)) msg = t('E  Drink the water (risky)');
  }
  if (vchoice && (player.veh || Math.hypot(vchoice.v.x - player.x, vchoice.v.z - player.z) > VT[vchoice.v.t].hl + 3)) vchoiceClose(); // walked away
  pr.textContent = msg; pr.style.display = msg ? 'block' : 'none';
  if (typeof inTunnel !== 'undefined' && inTunnel) drawTunnelMini(); else { cityMap.drawMini(miniCtx, 200, miniZ); cityMap.updateHUD(hudMapState()); }
}
// the minimap underground: no streets, the passage as a dim line with you on it and the river end ahead
function drawTunnelMini() {
  const g = miniCtx, R = 100; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 200, 200);
  g.beginPath(); g.arc(R, R, R, 0, Math.PI * 2); g.clip();
  const gr = g.createRadialGradient(R, R, 10, R, R, R); gr.addColorStop(0, '#3b2a1c'); gr.addColorStop(1, '#120c08'); g.fillStyle = gr; g.fillRect(0, 0, 200, 200);
  const P = tunnel.debug && tunnel.debug.ORIGIN, path = [[3.4, 0], [67.8, 0], [67.8, 47.6], [112.8, 47.6], [130.5, 47.6]], k = 0.9; // tunnel.js PATH (local x, z)
  if (P) { const px = player.x - P.x, pz = player.z - P.z, X = x => R + (x - px) * k, Z = z => R + (z - pz) * k;
    g.strokeStyle = '#8a5a36'; g.lineWidth = 7; g.lineCap = g.lineJoin = 'round'; g.beginPath(); path.forEach(([x, z], i) => i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))); g.stroke();
    g.fillStyle = '#6fb2d8'; g.beginPath(); g.arc(X(130.5), Z(47.6), 6, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#f6b93b'; g.save(); g.translate(R, R); g.rotate(-player.yaw - Math.PI / 2 + Math.PI / 2); g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 6); g.lineTo(0, 3); g.lineTo(-6, 6); g.closePath(); g.fill(); g.restore();
  g.fillStyle = 'rgba(255,230,200,.8)'; g.font = '600 13px "Hind Siliguri", sans-serif'; g.textAlign = 'center'; g.fillText(pick('Underground', 'মাটির নিচে'), R, 182);
  g.restore();
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ================================================================ character creator & player body
const CH = {
  body: [['m', 'Male', 'পুরুষ'], ['f', 'Female', 'নারী']],
  skin: [0xf1c9a5, 0xd9a47c, 0xb57a52, 0x8d5a3b, 0x5e3a24],
  shirt: [0xe9e4d8, 0x3b6ea5, 0xc0392b, 0x19a7a0, 0xf6b93b, 0x6c3483, 0x2e7d32, 0x222222, 0xe8317a],
  lowerM: [['lungi', 'Lungi', 'লুঙ্গি'], ['pants', 'Pants', 'প্যান্ট']],
  lowerF: [['salwar', 'Salwar kameez', 'সালোয়ার কামিজ'], ['saree', 'Saree', 'শাড়ি'], ['pants', 'Pants', 'প্যান্ট']],
  lowerC: [0x2f5d3a, 0x3f5b8c, 0x7a1f2b, 0x19a7a0, 0xf6b93b, 0xe8317a, 0x2c2c2c, 0xd8cbb0],
  hatM: [['none', 'None', 'কিছু না'], ['tupi', 'Tupi', 'টুপি'], ['gamchha', 'Gamchha', 'গামছা'], ['cap', 'Cricket cap', 'ক্রিকেট ক্যাপ']],
  hatF: [['orna', 'Orna', 'ওড়না'], ['hijab', 'Hijab', 'হিজাব'], ['none', 'None', 'কিছু না'], ['cap', 'Cricket cap', 'ক্রিকেট ক্যাপ']],
  bg: Object.entries(BACKGROUNDS).map(([k, v]) => [k, ...v]), // story.js: driver, radio, doctor, mechanic, cricketer
  namesM: [['Rafi', 'রাফি'], ['Shuvo', 'শুভ'], ['Arif', 'আরিফ'], ['Sakib', 'সাকিব']],
  namesF: [['Tania', 'তানিয়া'], ['Mitu', 'মিতু'], ['Nadia', 'নাদিয়া'], ['Ruma', 'রুমা']],
};
const any = a => a[Math.floor(Math.random() * a.length)];
// a story character (story.js CAST): name, background and default looks from the preset; the looks stay editable
function presetChar(role, base) {
  const P = CAST[role] || CAST.asif;
  return { ...(base || {}), ...P.look, role, name: pick(P.name[0], P.name[1]), bg: P.bg };
}
function randomChar() { // the creator's "random": random looks for the chosen (or a random) character
  const f = Math.random() < 0.5;
  const look = { body: f ? 'f' : 'm', skin: any(CH.skin), shirt: any(CH.shirt), lowerT: any(f ? CH.lowerF : CH.lowerM)[0], lowerC: any(CH.lowerC), hat: any(f ? CH.hatF : CH.hatM)[0] };
  const role = (typeof cur !== 'undefined' && cur && cur.role) || 'asif', P = CAST[role];
  return { ...look, role, name: pick(P.name[0], P.name[1]), bg: P.bg };
}
const personOpts = c => ({ female: c.body === 'f', skin: c.skin, shirt: c.shirt, lower: c.lowerC, lowerType: c.lowerT, hat: c.hat });
let playerModel = null, walkPh = 0;
let playerChar = null;
function rebuildPlayerModel() {
  if (playerModel) playerModel.parent?.remove(playerModel);
  playerChar = charOK ? makeCharacter({ ...personOpts(game.char), model: 'player' }) : null; // the owner's player model (characters.js PEOPLE), else the dressed rig
  playerModel = playerChar ? playerChar.root : buildPerson(personOpts(game.char)); playerModel.visible = false; scene.add(playerModel);
  if (playerChar) { armsOnly(playerChar, true); armsOnly(playerChar, false); } // (made now, not on the first ride)
  giveBat(playerChar, game.bat > 1);
}
function giveBat(ch, studs = false) { // the cricket bat in the right fist (yours in third person, teammates', bot friends')
  if (!ch || !ch.handR || ch.bat) return;
  const bat = new THREE.Group(), B = makeBat(THREE); B.studs(studs); B.rotation.x = Math.PI / 2; B.position.z = 0.13; bat.add(B);
  if (ch.info) bat.position.set(-0.024, 0.076, 0.003); else bat.position.y = 0.08; /* (inside the fingers of the owner's clips) */ ch.handR.add(bat); ch.bat = bat;
  if (ch.chest) { // where it hangs when put away: across the back, the handle over the right shoulder (measured on the body as it is made, before any clip)
    ch.root.updateMatrixWorld(true); const M = new THREE.Matrix4().copy(ch.root.matrixWorld).invert().multiply(ch.chest.matrixWorld), p = new THREE.Vector3().setFromMatrixPosition(M);
    const at = new THREE.Matrix4().compose(new THREE.Vector3(p.x + 0.02, p.y - 0.02, p.z - 0.125), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.06, Math.PI, Math.PI - 0.6)), new THREE.Vector3(1, 1, 1));
    const b = ch.batBack = new THREE.Object3D(); M.invert().multiply(at).decompose(b.position, b.quaternion, b.scale); ch.chest.add(b); ch.batHand = { p: bat.position.clone(), q: B.quaternion.clone(), z: B.position.z };
  }
}
function wearBat(ch, armed) { // in the fist, or on the back
  if (!ch.batBack || ch.armed === armed) return; ch.armed = armed; const g = ch.bat, B = g.children[0];
  if (armed) { ch.handR.add(g); g.position.copy(ch.batHand.p); B.quaternion.copy(ch.batHand.q); B.position.z = ch.batHand.z; } else { ch.batBack.add(g); g.position.set(0, 0, 0); B.quaternion.identity(); B.position.set(0, -0.06, 0); }
}
// ---- directional locomotion for the rigged characters: forward (Walk, Jog, Run, Sprint), backward (WalkBack, RunBack)
// and sideways (StrafeL, StrafeR) clips, chosen from how the body really moves relative to where it looks, and played at
// that speed (the export records each clip's own speed) so the feet don't slide. The legs turn toward the movement, at
// most about 60 degrees off their clip's direction, and the chest turns back toward the view (characters.js: twist).
// Fast sideways movement runs with the legs turned (a side-step clip only goes about 1 m/s). L: { spd, lx, lz, a, sec, off }.
const CLIP_V = { Walk: 1.4, Jog: 3, Run: 5, Sprint: 7.5, WalkBack: 1.3, RunBack: 3, StrafeL: 0.8, StrafeR: 0.8, Wade: 1.6 }; // when the export has no speed
const clipV = (ch, k) => { const sp = ch.speeds && ch.speeds[k]; return (sp && Math.hypot(sp[0], sp[1])) || CLIP_V[k] || 1; };
const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
function locomote(ch, L, x, z, yaw, dt, wade, still, still2) { // still2: crouching
  let dx = x - L.lx, dz = z - L.lz; L.lx = x; L.lz = z;
  if (still || Math.hypot(dx, dz) > 4) dx = dz = 0; // carried (train) or teleported: not a step
  const v = Math.hypot(dx, dz) / Math.max(dt, 1e-3);
  L.spd += (Math.min(v, 9) - L.spd) * Math.min(1, dt * 8);
  let clip = 'Idle', ts = 1, off = 0;
  if (L.spd > 0.45) {
    if (v > 0.3) { const f = -(dx * Math.sin(yaw) + dz * Math.cos(yaw)), r = dx * Math.cos(yaw) - dz * Math.sin(yaw); L.a = Math.atan2(r, f); } // 0 ahead, + right
    const a = L.a || 0, A = Math.abs(a), sg = a < 0 ? -1 : 1, sp = L.spd, F = 1.18, B = 1.96, h = 0.15; // 67.5 / 112.5 degrees
    let sec = A < F ? 0 : A > B ? 2 : 1; // 0 forward, 1 sideways, 2 backward (a little hysteresis at the borders)
    if (L.sec !== undefined && sec !== L.sec && ((L.sec === 0 && A < F + h) || (L.sec === 2 && A > B - h) || (L.sec === 1 && A > F - h && A < B + h))) sec = L.sec;
    L.sec = sec;
    if (wade) { clip = ch.actions.Wade ? 'Wade' : 'Walk'; off = sec === 2 ? wrapA(a - Math.PI * sg) : a; }
    else if (sec === 0 || (sec === 1 && sp > 1.8)) { clip = sp < 2.4 ? 'Walk' : sp < 3.8 ? 'Jog' : sp < 6 ? 'Run' : 'Sprint'; off = a; }
    else if (sec === 2) { clip = sp < 1.5 ? 'WalkBack' : 'RunBack'; off = wrapA(a - Math.PI * sg); }
    else { clip = sg > 0 ? 'StrafeR' : 'StrafeL'; off = a - sg * Math.PI / 2; }
    if (!ch.actions[clip]) { clip = 'Run'; off = a; } // an older export without the directional clips
    if (still2 && ch.has?.('Sneak')) { clip = 'Sneak'; off = sec === 2 ? wrapA(a - Math.PI * sg) : a; }
    ts = clamp(sp / clipV(ch, clip), 0.55, clip === 'Sneak' || clip === 'Wade' ? 2.4 : 1.9) * (clip === 'Sneak' && sec === 2 ? -1 : 1);
  }
  L.off = (L.off || 0) + wrapA(off - (L.off || 0)) * Math.min(1, dt * 10);
  return { clip, ts, off: L.off };
}
const myLoco = { spd: 0, lx: 0, lz: 0 };
// ---- what the player's body does besides walking (the owner's clips; acts.js). myAct: a looping clip for a few seconds
// (searching a crate, helping a teammate up); walking off ends it.
const acts = createActs({ THREE }), RIDER = ch => ch.has?.('PassengerSit') ? 'PassengerSit' : 'Sit';
let sneaking = false, airT = 0, crouchK = 0, myAct = null, exitAnim = null, lastHurt = 0; const mySt = {};
const ENTER = { sedan: ['EnterCar', 'ExitCar', 'DoorFR'], cng: ['EnterCar', 'ExitCar', 'DoorR'], leguna: ['EnterCar', 'ExitCar', 'DoorR'], moto: ['MountBike', 'DismountBike'] };
function doAct(name, o = {}) { // a one-shot: the whole body when standing, the arms alone when walking or sitting on a bench
  const P = playerChar; if (!P || !name || player.veh || ride || seatIn || game.downed || game.dead || !P.has(name)) return; myAct = null;
  if (P.info && (benchSit || myLoco.spd > 0.45 || airT > 0.1)) P.act(name, o); else P.once(name, o.fade ?? 0.14, o);
}
function hold(name, secs) { if (playerChar?.has(name) && !benchSit) myAct = { name, t: secs }; }
function footClip(P, lo, dt) { // -> true: the clip has the whole body (no turning of the legs)
  const moving = myLoco.spd > 0.45;
  if (hurtT > lastHurt + 0.05 && !game.downed && !game.dead && P.info && P.current() !== 'BatHeavy') { myAct = null; if (moving || P.busy()) { if (!P.acting()) P.act('HitReact', { fade: 0.06 }); } else P.once('HitReact', 0.06); } lastHurt = hurtT;
  if (game.downed || game.dead) return true; // (Death or Downed: put on by coopDown, storyDeath and die)
  if (benchSit) return true;
  if (myAct) { if (moving || (myAct.t -= dt) <= 0) myAct = null; else { P.play(myAct.name, 0.2); return true; } }
  if (whole(P, moving)) return true;
  if (airT > 0.16 && P.has('Fall')) { P.play('Fall', 0.18); return false; }
  let clip = lo.clip, ts = lo.ts;
  if (clip === 'Idle' && P.info) {
    if (sneaking) { clip = 'Sneak'; ts = 0; } // (still, crouched)
    else if (S.stam < 14 || (P.current() === 'Tired' && S.stam < 45)) clip = 'Tired';
    else if (game.armed && (alertT > 0 || enemies.some(e => e.hp > 0 && Math.abs(e.x - player.x) < 11 && Math.abs(e.z - player.z) < 11))) clip = 'BatIdle';
    else if (speaks(myRole())) clip = 'Talk'; else if (talkAt) clip = 'Listen';
    else if (fidget(P, mySt, dt, { hot: dayNow > 0.4, first: 12 })) return true;
  } else mySt.fid = undefined;
  P.play(clip, 0.2, ts); return false;
}
function exitStep(P, m, dt) { // getting out: the clip starts on the seat and ends beside the vehicle, where the player already stands (and may walk off)
  const X = exitAnim; if (!X) return; const moving = myLoco.spd > 0.45;
  if (!X.on) { X.on = true; X.t = 0; P.once(X.clip, 0, { speed: X.speed }); }
  X.t += dt; const u = Math.min(1, X.t / X.dur), k = u * u * (3 - 2 * u), s = Math.sin(m.rotation.y), c = Math.cos(m.rotation.y), side = X.side, ex = player.x - (-c * side), ez = player.z - s * side; // (the model faces +z: its right is -x)
  if (moving && !X.cut) X.cut = 0.2; if (X.cut) X.cut = Math.max(0.0001, X.cut - dt); const w = X.cut ? X.cut / 0.2 : 1;
  m.position.set(lerp(player.x, lerp(X.x, ex, k), w), lerp(player.y, lerp(X.y, player.y + X.up, k), w), lerp(player.z, lerp(X.z, ez, k), w));
  if (u >= 1 || (X.cut && X.cut < 0.001)) exitAnim = null;
}
const seatIK = createSeatIK(THREE);
// seen from your own eyes at the wheel or the bars: only the arms are drawn (the triangles that hang on the arm and hand
// bones), and the whole body goes on casting its shadow
const ghosts = new WeakMap(), ghost = m => { let g = ghosts.get(m); if (!g) { g = m.clone(); g.colorWrite = g.depthWrite = false; ghosts.set(m, g); } return g; };
function armsOnly(ch, on) {
  if (!on && !ch.ownArms) return;
  if (!ch.ownArms) {
    ch.ownArms = { on: false, parts: [] }; const skins = []; ch.root.traverse(o => { if (o.isSkinnedMesh) skins.push(o); });
    for (const o of skins) {
      const g = o.userData.full || o.geometry, I = g.attributes.skinIndex, W = g.attributes.skinWeight, arm = o.skeleton.bones.map(b => /(Left|Right)(Arm|ForeArm|Hand)|^(Upper|Lower)Arm|^Hand/.test(b.name)), n = g.index ? g.index.count : g.attributes.position.count, out = [];
      const own = v => { let w = 0; for (let k = 0; k < 4; k++) if (arm[I.getComponent(v, k)]) w += W.getComponent(v, k); return w > 0.5; }, at = k => g.index ? g.index.getX(k) : k;
      if (!Array.isArray(o.material)) for (let k = 0; k < n; k += 3) { const a = at(k), b = at(k + 1), c = at(k + 2); if (own(a) && own(b) && own(c)) out.push(a, b, c); }
      let arms = null;
      if (out.length) { const h = new THREE.BufferGeometry(); for (const k in g.attributes) h.setAttribute(k, g.attributes[k]); h.setIndex(out); arms = new THREE.SkinnedMesh(h, o.material); arms.bind(o.skeleton, o.bindMatrix); arms.position.copy(o.position); arms.quaternion.copy(o.quaternion); arms.scale.copy(o.scale); arms.frustumCulled = false; arms.receiveShadow = true; arms.visible = false; arms.userData.fullGeometry = true; o.parent.add(arms); }
      ch.ownArms.parts.push({ o, arms, mat: o.material });
    }
  }
  if (ch.ownArms.on === on) return; ch.ownArms.on = on;
  for (const p of ch.ownArms.parts) { p.o.material = on ? (Array.isArray(p.mat) ? p.mat.map(ghost) : ghost(p.mat)) : p.mat; if (p.arms) p.arms.visible = on; }
}
let ikK = 1;
function updatePlayerModel(dt, moving, sprint) {
  myMove.moving = !!moving; myMove.sprint = !!sprint; // for the co-op pose
  const m = playerModel, v = player.veh; if (!m) return;
  if (v && drive && (v.t === 'rick' || v.t === 'cng' || MOD[v.t].rigOnly || (v.t === 'sedan' && MOD.sedan.fromGLB) || (v.t === 'bus' && MOD.bus.fromGLB))) { // on the saddle, behind the CNG handlebar, at the wheel
    const seatOn = v.t === 'moto' && drive.rig ? drive.rig.root : drive.g; // the rider leans with the motorcycle
    if (m.parent !== seatOn) seatOn.add(m);
    const own = !game.tp && !!playerChar; m.visible = game.tp || own; // on the motorcycle you see your own arms and hands on the grips
    if (playerChar) { // pedal the rickshaw or sit at the CNG's handlebar
      const o = SEATS[v.t][0]; m.position.set(o[0], o[1], o[2]); m.rotation.set(0, Math.PI / 2, 0);
      const E = ENTER[v.t], fresh = playerChar.seatFor !== drive; exitAnim = myAct = null;
      if (fresh && game.tp && E && playerChar.has(E[0])) { playerChar.once(E[0], 0, { speed: 2.1, then: 'Sit' }); drive.getIn = E[2] || ' '; } // seen from outside: gets in, in under a second; the vehicle drives from the first moment
      const entering = !!drive.getIn && playerChar.busy() && game.tp && Math.abs(drive.speed) < 2.5; if (drive.getIn) { const u = playerChar.time() / 1.7; drive.rig?.open?.(drive.getIn, entering ? Math.min(1, u * 5, Math.max(0, (0.95 - u) * 5)) : 0); if (!entering) drive.getIn = null; }
      if (!entering) { if (PEDAL.has(v.t)) playerChar.play('Pedal', fresh ? 0 : 0.25, clamp(Math.abs(drive.speed) / 4, 0.05, 1.6)); else playerChar.play('Sit', fresh ? 0 : 0.2); } // (else seated at once)
      ikK = entering ? 0 : fresh ? 1 : Math.min(1, ikK + dt * 5);
      if (playerChar.bat) playerChar.bat.visible = false; playerChar.update(dt);
      if (playerChar.seatFor !== drive) { seatIK.attach(playerChar, drive, v.t); playerChar.seatFor = drive; }
      armsOnly(playerChar, own); if (ikK > 0) seatIK.apply(playerChar, ikK); // hands on the wheel or the handlebar, a car driver's feet on the pedals (seatik.js)
    } else {
      m.position.set(v.t === 'rick' ? 0.12 : 0.4, v.t === 'rick' ? 0.12 : 0.02, 0); m.rotation.set(0, Math.PI / 2, 0);
      walkPh += Math.abs(drive.speed) * dt * 1.6; animatePerson(m, walkPh, v.t === 'rick' ? Math.min(1, Math.abs(drive.speed)) : 0);
    }
  } else {
    if (playerChar?.seatFor) { seatIK.detach(playerChar); playerChar.seatFor = null; } if (playerChar) armsOnly(playerChar, false);
    if (m.parent !== scene) scene.add(m);
    m.visible = game.tp && !v;
    m.position.set(player.x, player.y, player.z); m.rotation.set(0, player.yaw + Math.PI, 0);
    if (playerChar) { // walk, run or sprint forward, backpedal, side-step, wade: from the real movement (locomote)
      const slow = player.y < 1 && (lakeAt(player.x, player.z, player.y) || weather.flood > 0.3);
      const lo = locomote(playerChar, myLoco, player.x, player.z, player.yaw, dt, slow, metro.riding(), sneaking);
      const busy = footClip(playerChar, lo, dt); playerChar.twist = busy ? 0 : clamp(lo.off, -1.1, 1.1);
      m.rotation.y = player.yaw + Math.PI - lo.off; if (benchSit) m.rotation.y = benchSit.face; // (the head turns with the view, the body stays on the bench)
      if (exitAnim) exitStep(playerChar, m, dt);
      if (playerChar.bat) { wearBat(playerChar, !!game.armed); playerChar.bat.visible = !game.armed || (!metro.riding() && !benchSit && batInHand(playerChar)); }
      playerChar.update(dt);
    } else { walkPh += dt * (sprint ? 11 : 7) * (moving ? 1 : 0); animatePerson(m, walkPh, moving ? (sprint ? 1.2 : 0.8) : 0); }
  }
}
// creator screen with a live 3D preview
let prevChar = null, creatorOpen = false, cur = presetChar('asif'), prevR = null, prevScene = null, prevCam = null, prevModel = null;
function openCreator() {
  creatorOpen = true; $('start').style.display = 'none'; $('create').style.display = 'grid';
  if (!prevR) {
    prevR = new THREE.WebGLRenderer({ canvas: $('cprev'), antialias: true, alpha: true });
    prevR.setPixelRatio(Math.min(devicePixelRatio, 2));
    prevScene = new THREE.Scene();
    prevScene.add(new THREE.HemisphereLight(0xfff4e0, 0x403060, 1.6));
    const d = new THREE.DirectionalLight(0xffffff, 2.2); d.position.set(2, 4, 3); prevScene.add(d);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.8, 0.06, 32), new THREE.MeshLambertMaterial({ color: 0xf6b93b })); disc.position.y = -0.03; prevScene.add(disc);
    prevCam = new THREE.PerspectiveCamera(32, 1, 0.1, 20); prevCam.position.set(0, 1.25, 4.2); prevCam.lookAt(0, 0.95, 0);
  }
  $('cName').value = cur.name; renderCreator();
}
function renderCreator() {
  const chips = (id, list, key) => { $(id).innerHTML = list.map(([v, en, bn]) => `<button type="button" data-v="${v}" aria-pressed="${cur[key] === v}">${esc(pick(en, bn))}</button>`).join(''); $(id).onclick = e => { const b = e.target.closest('button'); if (!b) return; setCh(key, b.dataset.v); }; };
  const sw = (id, list, key) => { $(id).innerHTML = list.map(c => `<button type="button" data-v="${c}" aria-pressed="${cur[key] === c}" style="background:${hexCss(c)}" aria-label="${hexCss(c)}"></button>`).join(''); $(id).onclick = e => { const b = e.target.closest('button'); if (!b) return; setCh(key, +b.dataset.v); }; };
  const f = cur.body === 'f';
  chips('cBody', CH.body, 'body'); sw('cSkin', CH.skin, 'skin'); sw('cShirt', CH.shirt, 'shirt');
  chips('cLowerT', f ? CH.lowerF : CH.lowerM, 'lowerT'); sw('cLower', CH.lowerC, 'lowerC'); chips('cHat', f ? CH.hatF : CH.hatM, 'hat');
  // the five friends (story.js CAST): who you play decides your name, perk, start and district; looks stay yours
  $('cBg').innerHTML = ROLES.map(r => { const P = CAST[r], B = BACKGROUNDS[P.bg], taken = roleTaken(r); return `<button type="button" data-v="${r}" aria-pressed="${cur.role === r}"${taken ? ' disabled' : ''}>${esc(pick(P.name[0], P.name[1]))} · ${esc(pick(B[0], B[1]))}<small>${esc(taken ? pick('Taken in this room', 'এই রুমে নেওয়া হয়ে গেছে') : pick(B[2], B[3]))}</small></button>`; }).join('');
  $('cBg').onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; cur = presetChar(b.dataset.v, cur); $('cName').value = cur.name; renderCreator(); };
  { const P = CAST[cur.role] || CAST.asif, B = BACKGROUNDS[mapBg(cur.bg)]; $('cperk').textContent = pick(P.name[0], P.name[1]) + ' · ' + pick(B[0], B[1]) + ': ' + pick(B[2], B[3]); }
  $('cName').readOnly = true; // the preset's name (STORY_HANDOFF.md: one character per player)
  if (prevModel) prevScene.remove(prevModel);
  prevChar = charOK ? makeCharacter({ ...personOpts(cur), model: 'player' }) : null; if (prevChar) prevChar.play('Idle', 0);
  prevModel = prevChar ? prevChar.root : buildPerson(personOpts(cur)); prevScene.add(prevModel);
}
function setCh(key, v) {
  cur[key] = v;
  if (key === 'body') { // keep clothing valid for the chosen body
    const f = v === 'f';
    if (!(f ? CH.lowerF : CH.lowerM).some(o => o[0] === cur.lowerT)) cur.lowerT = (f ? CH.lowerF : CH.lowerM)[0][0];
    if (!(f ? CH.hatF : CH.hatM).some(o => o[0] === cur.hat)) cur.hat = (f ? CH.hatF : CH.hatM)[0][0];
  }
  renderCreator();
}
$('cName').addEventListener('input', () => { cur.name = $('cName').value; });
$('cRand').onclick = () => { cur = randomChar(); $('cName').value = cur.name; renderCreator(); };
let takenRoles = []; // roles already in the room being joined (from the lobby's room check)
const roleTaken = r => takenRoles.includes(r);
$('cBack').onclick = () => { creatorOpen = false; $('create').style.display = 'none'; $('start').style.display = 'grid'; };
function renderPreview() {
  const c = $('cprev'), w = c.clientWidth, h = c.clientHeight; if (!w || !h) return;
  if (c.width !== Math.round(w * prevR.getPixelRatio())) { prevR.setSize(w, h, false); prevCam.aspect = w / h; prevCam.updateProjectionMatrix(); }
  if (prevModel) {
    prevModel.rotation.y += 0.012;
    const now = performance.now(), dt = Math.min(0.05, (now - (renderPreview.t || now)) / 1000); renderPreview.t = now;
    if (prevChar) { { const k = Math.floor(now / 4000) % 5, w = ['Idle', 'Walk', 'Talk', 'BatIdle', 'Wave'][k]; if (prevChar.info && isOnce(prevChar, w)) { if (prevChar.waved !== Math.floor(now / 4000)) { prevChar.waved = Math.floor(now / 4000); prevChar.once(w, 0.3, { then: 'Idle' }); } } else prevChar.play(prevChar.has(w) ? w : 'Idle', 0.4); } prevChar.update(dt); }
    else animatePerson(prevModel, now / 260, 0.5);
  }
  prevR.render(prevScene, prevCam);
}

// ================================================================ the story (story_director.js, story.js, story_text.js)
// The director runs the five-friends storyline; here are the game services it uses.
const cine = createCinema(document.body); // cinema.js: fades, the white light, part titles, eyelids
// hudextras.js: the new-task popup, the controls card, the floating objective marker, teammates' distances, x / z
const hx = createHudExtras({ THREE, scene, pick, digits, fmtD });
addEventListener('keydown', e => { if (e.code === 'F1' && $('start').style.display === 'none' && !conOpen) { e.preventDefault(); hx.showControls(); } });
let coordsOn = (() => { try { return localStorage.getItem('nishiCoords') === '1'; } catch { return false; } })();
function hxFrame(dt) {
  const live = $('start').style.display === 'none' && $('create').style.display === 'none' && !game.dead && !game.paused && !cityMap.isOpen() && !document.body.classList.contains('cine-lb') && !castRollOn;
  hx.update(dt, { player, objective: objective(), live, coords: coordsOn, groundY: (x, z) => groundAt(x, z, 0),
    mates: coop() ? [...coopMapPlayers().map(m => ({ name: m.name, color: m.color, x: m.x, z: m.z, down: m.down })),
      ...[...(net.isHost ? bots : rBots)].filter(([, v]) => v.root && v.root.visible).map(([r, v]) => ({ name: botName(r), color: '#9aa4b8', x: v.root.position.x, z: v.root.position.z }))] : [] });
}
let blackout = false, trafficLevel = 0;
let petniKilled = 0, vchatRadio = false;
function storyChoice(title, body, options) { // a decision card (index.html .ui-choice): buttons, or 1, 2 …; the director gets the choice
  const el = document.createElement('div'); el.className = 'ui-card ui-choice'; el.setAttribute('role', 'dialog');
  const h = document.createElement('h3'); h.textContent = title;
  const b = document.createElement('p'); b.textContent = body;
  const row = document.createElement('div'); row.className = 'ui-opts';
  let done = false;
  const choose = (i, btn) => { if (done) return; done = true; removeEventListener('keydown', onKey, true); btn?.classList.add('is-picked'); dismiss(el); options[i].fn(); };
  options.forEach((o, i) => { const x = document.createElement('button'); x.type = 'button'; const k = document.createElement('kbd'); k.textContent = digits(i + 1); x.append(k, o.label); x.onclick = () => choose(i, x); row.append(x); });
  const onKey = e => { const k = +e.key; if (k >= 1 && k <= options.length) { e.stopPropagation(); e.preventDefault(); choose(k - 1, row.children[k - 1]); } };
  addEventListener('keydown', onKey, true); el.append(h, b, row); document.body.append(el); document.exitPointerLock?.(); sfx('pick');
}
function storyCard(title, body, sub) { // the phone message / the Mufti's note (index.html .ui-phone): closes on a click, a key, or by itself
  const el = document.createElement('div'); el.className = 'ui-card ui-phone'; el.setAttribute('role', 'status');
  const h = document.createElement('h3'); h.textContent = title;
  const b = document.createElement('p'); b.textContent = body;
  const s2 = document.createElement('small'); s2.textContent = (sub ? sub + ' · ' : '') + pick('click to close', 'বন্ধ করতে ক্লিক করুন');
  el.append(h, b, s2); document.body.append(el); sfx('pick');
  const close = () => { dismiss(el); removeEventListener('keydown', close); }; el.onclick = close; setTimeout(() => addEventListener('keydown', close, { once: true }), 600); setTimeout(close, 14000);
}
// ---- the story's deaths (WP3): after the Mufti's first azan the dead come back in the prayer hall at the next azan, with
// 50 health and only the bat; before it (and on the final night) death is final: game over alone, watching in co-op
let storyDead = null, holdSync = 0; // { revive, left: game hours until the azan }
const STT = metro.stalled; // the stalled train (metro.js, WP3), in the director's terms
let storyTrain = STT && STT.available ? {
  pos: () => STT.pos(), door: () => STT.door(player.x, player.z), cab: () => STT.cab(), arrived: () => STT.arrived,
  forceDoors() { const r = STT.forceDoors(); if (r && r.msg) say(r.msg); if (coop() && game.story) net.story(game.story.beat, { train: STT.snapshot() }); return r; },
  enterCab() { const r = STT.enterCab(); if (r) { if (r.msg) say(r.msg); player.yaw = r.yaw; player.pitch = 0; } return r; },
} : null, muftiNpc = null;
function storyDeath() {
  if (!game.story || game.story.beat < BEAT.DAY1) return false;
  if (storyDead) return true;
  const revive = director.revivalOn();
  if (!revive && !coop()) return false; // alone and before the Mufti: the run ends (the death screen)
  metro.cancelRide(); leaveVehicles(); giveClose?.(); benchSit = null; exitAnim = null; playerChar?.once('Death'); sfx('die'); document.exitPointerLock?.();
  game.downed = true; coopNoInput();
  const at = revive ? director.nextAzan(game.t) : 0;
  storyDead = { revive, left: revive ? (at - game.t + 24) % 24 || 24 : Infinity, at };
  const hh = h => digits(String(Math.floor(h % 24)).padStart(2, '0') + ':' + String(Math.round((h % 1) * 60)).padStart(2, '0'));
  netUI.downed(revive ? pick('You fell', 'আপনি পড়ে গেছেন') : pick('You are gone', 'আপনি চলে গেছেন'), revive ? tpl(pick('You will wake in Baitul Mukarram at the next azan ({t}).', 'পরের আজানে ({t}) বায়তুল মোকাররমে জেগে উঠবেন।'), { t: hh(at) }) : pick('Before the Mufti\'s azan, the dark keeps whoever it takes. Watch over your friends.', 'মুফতি সাহেবের আজানের আগে অন্ধকার যাকে নেয়, রেখে দেয়। বন্ধুদের দেখে রাখুন।'));
  return true;
}
function storyDeadUpdate(hours) {
  if (!storyDead) return;
  if (!storyDead.revive) { coopNoInput(); return; } // final (co-op): stays down, watching
  storyDead.left -= hours;
  if (storyDead.left > 0) return;
  storyDead = null; game.downed = false; netUI.downed(null);
  Object.assign(inv, { food: 0, water: 0, med: 0, scrap: 0, fuel: 0 }); renderInv(); S.hp = 50; S.stam = 100;
  const p = { x: 750 + (Math.random() - 0.5) * 6, z: 1134.2 + (Math.random() - 0.5) * 10 };
  placePlayer(p.x, 1.2, p.z); pc.teleport(p.x, 1.25, p.z); player.yaw = Math.PI / 2; standUp();
  scape.azan?.(game.t < 6 ? 'fajr' : game.t < 15 ? 'dhuhr' : game.t < 17.5 ? 'asr' : game.t < 19 ? 'maghrib' : 'isha');
  cine.blink({ open: true, ms: 2600 }); // the eyes open on the carpet
  say(pick('The azan. You wake on the carpet of the prayer hall, weak but alive.', 'আজান। নামাজের ঘরের কার্পেটে জেগে ওঠেন: দুর্বল, কিন্তু বেঁচে আছেন।'));
}
// NPCs riding the pickup bus (WP7): their model sits in a free seat of the driven bus (rows behind the players' 8),
// their AI agent is put away until they get off
const NPC_SEATS = [2.11, 1.39, 0.67, -0.05, -2.21, -2.93, -3.65, -4.37].flatMap(x => [-0.93, -0.47, 0.47, 0.93].map(z => [x, 0.89, z]));
function busGroup() {
  if (player.veh && player.veh.t === 'bus' && drive) return drive.g;
  for (const R of remotes.values()) if (R.has && R.veh && R.s.veh && R.s.veh.t === 'bus') return R.veh.m.g;
  return null;
}
function storySeat(n) {
  n.atPost = false; n.holding = false; // (the story takes them from the stove: the bus)
  const g = busGroup(); if (!g || n.seated) return false;
  const used = new Set(g.children.filter(c => c.userData.npcSeat != null).map(c => c.userData.npcSeat)), k = NPC_SEATS.findIndex((_, i) => !used.has(i)); if (k < 0) return false;
  const root = n.g || n.root; if (n.aid != null) { ai.removeAgent(n.aid); n.aid = null; }
  g.add(root); root.userData.npcSeat = k; const o = NPC_SEATS[k]; root.position.set(o[0], o[1], o[2]); root.rotation.set(0, Math.PI / 2, 0);
  if (root.userData.tag) root.userData.tag.visible = false; n.seated = true; acts.gear(n, null); n.ch?.play(RIDER(n.ch), 0.2); return true;
}
function storyUnseat(n, at) {
  const root = n.g || n.root; root.userData.npcSeat = null; n.seated = false;
  const a = Math.random() * 6.28, p = freeSpot(at.x + Math.cos(a) * 3, at.z + Math.sin(a) * 3, 0.5) || { x: at.x, z: at.z };
  scene.add(root); root.position.set(p.x, 0, p.z); root.rotation.set(0, 0, 0); n.x = p.x; n.z = p.z;
  n.aid = ai.addAgent('survivor', { x: p.x, y: 0, z: p.z }, { camp: p, home: p });
}
// the Mufti (WP3): white panjabi and tupi, a white beard; an NPC with a survivor agent, drawn like the story's people
function makeMufti(x, y, z) {
  const made = makePerson({ ...MUFTI_LOOK, skin: 0xb57a52, model: 'mufti' }, pick('Mufti Abdul Hakim', 'মুফতি আব্দুল হাকিম'), pick('Baitul Mukarram', 'বায়তুল মোকাররম'));
  const g = made.root; g.userData.bang.visible = g.userData.ask.visible = false; scene.add(g); g.position.set(x, y, z);
  const aid = y < 1 ? ai.addAgent('survivor', { x, y: 0, z }, { camp: { x, z }, home: { x, z } }) : null;
  return { id: 'mufti', g, ch: made.ch, aid, x, y, z, seated: false };
}
function updateMufti(dt) {
  if (!muftiNpc && game.story && game.story.beat === BEAT.MUFTI && metro.stalled.shown) { const mp = metro.stalled.muftiPose(); muftiNpc = makeMufti(mp.x, mp.y, mp.z); }
  if (!muftiNpc && game.story && game.story.flags && game.story.flags.mufti) muftiNpc = makeMufti(750, 1.2, 1134.2); // (a loaded game: he is at the mosque; the half-size city)
  if (muftiNpc && !muftiNpc.seated && !muftiNpc.onLaunch && metro.stalled.shown && !metro.stalled.arrived) { // standing in the stalled train, riding along
    const n = muftiNpc, mp = metro.stalled.muftiPose();
    if (n.aid != null) { ai.removeAgent(n.aid); n.aid = null; } n.onTrain = true;
    n.x = mp.x; n.y = mp.y; n.z = mp.z; n.g.position.set(mp.x, mp.y, mp.z); n.g.rotation.y = mp.modelYaw;
    if (n.ch) { n.ch.play(speaks('mufti') ? 'Talk3' : 'Idle', 0.4); n.ch.update(dt); } return;
  }
  if (muftiNpc?.onTrain && metro.stalled.arrived) { // Motijheel: down to the street, so he can walk to the mosque
    const n = muftiNpc; n.onTrain = false; const m = metro.stations.find(q => /motijheel/i.test(q.nameEn || q.name || ''));
    const p = freeSpot((m ? m.x : 1072.5) + 18, m ? m.z : 1212.5, 0.5) || { x: 1081.5, z: 1212.5 }; n.aid = ai.addAgent('survivor', { x: p.x, y: 0, z: p.z }, { camp: p, home: p }); n.x = p.x; n.y = 0; n.z = p.z; n.g.position.set(p.x, 0, p.z);
  }
  if (muftiNpc && muftiNpc.onLaunch) return; // on the launch (updateLaunchNpcs)
  const n = muftiNpc; if (!n || n.seated) { if (n && n.seated && (!n.g.parent || !n.g.parent.parent)) storyUnseat(n, player); else if (n && n.ch) { n.ch.play(RIDER(n.ch), 0.3); n.ch.update(dt); } return; }
  const a = n.aid != null ? ai.agent(n.aid) : null;
  if (a && a.state !== 'wait') { n.x = a.x; n.y = a.y; n.z = a.z; n.g.position.set(a.x, a.y, a.z); n.g.rotation.y = a.yaw; }
  if (n.ch) { // in the prayer hall he prays, and gives the azan while it is heard; elsewhere he listens and talks
    const v = a ? Math.hypot(a.vx, a.vz) : 0, dp = Math.hypot(n.x - player.x, n.z - player.z), hall = Math.hypot(n.x - 750, n.z - 1134.2) < 26, talking = speaks('mufti');
    if (hall && v < 0.25 && !talking && n.ch.info && (dp > 4 || scape.azanPlaying)) n.ch.play(scape.azanPlaying ? 'Azan' : 'Pray', 0.6); else acts.survivor(n, dt, { v, dp, talking, night: dayNow < 0.2 });
    n.ch.update(dt);
  }
  n.g.userData.tag.visible = Math.hypot(n.x - player.x, n.z - player.z) > 3.5;
}
// ---- on the river (WP8): attackers that climb over the launch's rails (no navmesh on a moving deck: they live in the
// launch's own frame, chase the nearest player on deck and break under the bat like any Nishi)
const deckFoes = [];
const LOWER_DECK_Y = 1.8; // the launch's main deck; the cabin deck (4.9) and the roof (7.8) are out of their reach
const onLowerDeck = () => player.y < LOWER_DECK_Y + 1.4;
function spawnDeckFoes(n) {
  const Lc = marks.launch; if (!Lc) return;
  for (let i = 0; i < n; i++) {
    const v = Math.random() < 0.5 ? 'chaya' : 'nishi', nc = charOK ? makeNishi(v) : null, g = nc ? nc.root : new THREE.Group();
    if (nc) nc.play('Float', 0, rand(0.9, 1.2)); scene.add(g);
    const side = Math.random() < 0.5 ? 11.3 : 22.7, u = rand(-26, 24), y = LOWER_DECK_Y; // they climb over the rails onto the main (lower) deck and stay there
    deckFoes.push({ g, ch: nc, u, v: side, y, hp: 2, hitT: 0, fade: 1 });
  }
}
function updateDeckFoes(dt) {
  const Lc = marks.launch; if (!Lc || !deckFoes.length) return;
  const me = Lc.L(player.x, player.z);
  for (let i = deckFoes.length - 1; i >= 0; i--) {
    const f = deckFoes[i];
    if (f.hp <= 0) { f.ch?.update(dt); f.fade -= dt; f.g.scale.setScalar(Math.max(0.01, f.fade)); if (f.fade <= 0) { scene.remove(f.g); deckFoes.splice(i, 1); } continue; }
    const du = me.u - f.u, dv = me.v - f.v, d = Math.hypot(du, dv), sameDeck = onLowerDeck() && Math.abs(player.y - f.y) < 1.6 && !game.downed && !game.dead; // only who is on the lower deck
    if (sameDeck && d > 1.0) { const sp = 2.4 * dt / (d || 1); f.u += du * sp; f.v += dv * sp; }
    f.u = clamp(f.u, -29, 35); f.v = clamp(f.v, 11.3, 22.7);
    const w = Lc.W(f.u, f.v); f.x = w.x; f.z = w.z; f.g.position.set(w.x, f.y, w.z); f.g.rotation.y = Math.atan2(player.x - w.x, player.z - w.z);
    if (f.ch) { if (!f.ch.busy()) f.ch.play('Float', 0.3); f.ch.update(dt); }
    if (sameDeck && d < 1.3 && (f.hitT -= dt) <= 0) { f.hitT = 1.3; f.ch?.once('Attack'); S.hp -= 8; hurtT = 0.4; sfx('hurt'); }
  }
}
function clearDeckFoes() { for (const f of deckFoes) scene.remove(f.g); deckFoes.length = 0; }
function hitDeckFoes(fx, fz, mult = 1) { // from swing()
  for (const f of deckFoes) { if (f.hp <= 0) continue; const dx = f.x - player.x, dz = f.z - player.z, d = Math.hypot(dx, dz); if (d < 2.7 && Math.abs(f.y - player.y) < 1.6 && (dx * fx + dz * fz) / (d || 1) > 0.4) { f.hp -= (game.bat + (perk('cricketer') ? 1 : 0)) * mult; sfx('hit'); if (f.hp > 0) struck(f.ch); else { f.ch?.once('Death'); game.kills++; say(t(NISHI_KIND.chaya.killed)); } } }
}
let subtitleEl = null;
function storySubtitle(bn, en) { // the betrayal line (index.html .ui-subtitle): always Bangla, with the English below in English mode
  if (subtitleEl) dismiss(subtitleEl); const el = document.createElement('div'); el.className = 'ui-subtitle';
  el.textContent = bn; if (lang !== 'bn' && en) { const s2 = document.createElement('span'); s2.className = 'ui-en'; s2.textContent = en; el.append(s2); }
  document.body.append(el); subtitleEl = el; setTimeout(() => { if (subtitleEl === el) { dismiss(el); subtitleEl = null; } }, 9000);
}
function againLabel(end) { const b = $('again'); b.dataset.en = end ? 'Play again' : 'Try again'; b.dataset.bn = end ? 'আবার খেলুন' : 'আবার চেষ্টা করুন'; b.innerHTML = pick(b.dataset.en, b.dataset.bn); } // the story's ending is not a death
function storyEnding(title, text, names, tplFirst) { // the ending: the story's last card, and the names read at first light
  $('deadT').textContent = title;
  const reads = names.map(n => tplFirst && tplFirst.name ? tplFirst.name.en && pick(tplFirst.name.en, tplFirst.name.bn).replace('{name}', n) : n).filter(r => r && !String(text).includes(r)); // (an ending whose own line is the reading: not twice)
  $('deadS').textContent = text + (reads.length ? (text ? '\n\n' : '') + reads.join('\n') : ''); $('deadS').style.whiteSpace = 'pre-line';
  againLabel(true); $('dead').classList.add('ending'); $('dead').style.display = 'grid'; document.exitPointerLock?.(); game.won = true; clearSave();
}
let rahimOnLaunch = false, launchSync = 0, overboardT = 0, trainHaltT = 300, trainSync = 0, lastSteer = 0;
// ---- the tunnel under Lalbagh (WP7): in from Ayesha's bakery, out on the bank beside the launch (then beat 11, the ghat)
let inTunnel = false, tunnelBusy = false;
const fadeTo = o => cine.fade(o, 900);
async function enterTunnel() {
  if (inTunnel || tunnelBusy) return; tunnelBusy = true;
  await fadeTo(1);
  leaveVehicles(); if (metro.riding()) metro.cancelRide();
  for (const n of [...Object.values(npcObjs), muftiNpc].filter(Boolean)) if (n.seated) storyUnseat(n, { x: -519.5, z: 1713.5 });
  tunnel.reset(); tunnel.setVisible(true);
  { const ay = npcObjs.ayesha; if (ay && !ay.gone) { if (ay.aid != null) { ai.removeAgent(ay.aid); ay.aid = null; } ay.seated = false; ay.cellar = null; ay.guide = { s: 6 }; const q = tunnel.guideAt(6); ay.x = q.x; ay.z = q.z; scene.add(ay.g); ay.g.position.set(q.x, q.y, q.z); ay.g.rotation.set(0, q.yaw, 0); } } // Ayesha goes first
  const e = tunnel.entry;
  placePlayer(e.x, e.y, e.z); await prepareArea(e.x, e.z); placePlayer(e.x, e.y, e.z); pc.teleport(e.x, e.y + 0.05, e.z);
  player.yaw = e.yaw; player.pitch = 0;
  inTunnel = true; tunnelBusy = false;
  await fadeTo(0);
}
// Ayesha leads the way through the tunnel: a few metres ahead of the friend in front, waiting for the one at the back
const _gq = {};
function updateTunnelGuide(dt) {
  const ay = npcObjs.ayesha, G = ay && ay.guide; if (!G) return;
  const inside = (x, z) => x > 700 && z > 9900; // the tunnel's interior is far from the city (tunnel.js ORIGIN)
  let lead = tunnel.guideProject(player.x, player.z), trail = lead;
  if (coop()) for (const R of remotes.values()) if (R.has && inside(R.s.x, R.s.z)) { const s2 = tunnel.guideProject(R.s.x, R.s.z); lead = Math.max(lead, s2); trail = Math.min(trail, s2); }
  const end = tunnel.pathLen - 3, want = Math.min(end, lead + 4.5), waiting = G.s - trail > 12 || G.s >= want - 0.05;
  if (!waiting) G.s = Math.min(want, G.s + 1.45 * dt);
  const q = tunnel.guideAt(G.s, _gq); ay.x = q.x; ay.z = q.z; ay.g.position.set(q.x, q.y, q.z);
  ay.g.rotation.y = waiting ? Math.atan2(player.x - q.x, player.z - q.z) : q.yaw;
  if (ay.ch) { const dp = Math.hypot(player.x - q.x, player.z - q.z); acts.survivor(ay, dt, { v: waiting ? 0 : 1.45, dp, talking: speaks('ayesha'), beckon: dp > 5, works: false }); ay.ch.update(dt); }
  if (G.s > 3) director.tunnelCue?.('enter');
  if (G.s > 14) director.tunnelCue?.('answered');
  if (G.s > tunnel.pathLen * 0.5) director.tunnelCue?.('middle');
  if (G.s > end - 30) director.tunnelCue?.('near');
  if (!G.saidEnd && G.s > end - 8) { G.saidEnd = true; director.tunnelEnd?.(); } // "There, that light. The ghat."
}
async function leaveTunnel() {
  if (!inTunnel || tunnelBusy) return; tunnelBusy = true;
  await fadeTo(1);
  inTunnel = false; tunnel.setVisible(false);
  for (const e of enemies) if (tunnel.indoors(e.x, 1, e.z)) e.hp = 0, ai.kill(e.aid); // the Nishi left behind
  const L = marks.launch, g = marks.launchGate || GHAT;
  let p = L ? L.W(-14, -9) : { x: g.x, z: g.z }; p = freeSpot(p.x, p.z, 0.5) || { x: g.x, z: g.z };
  placePlayer(p.x, groundAt(p.x, p.z, 0), p.z); await prepareArea(p.x, p.z); placePlayer(p.x, groundAt(p.x, p.z, 0), p.z);
  if (L) { const a = L.W(0, 0), b = L.W(0, 1); player.yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z)); }
  player.pitch = 0; tunnelBusy = false;
  { let k = 0; for (const n of [...Object.values(npcObjs), muftiNpc].filter(Boolean)) if (Math.hypot(n.x + 519.5, n.z - 1713.5) < 80 && !n.onLaunch) { // everyone who came through walks out with you
    const q = freeSpot(p.x + Math.cos(k) * 3, p.z + Math.sin(k) * 3, 0.5) || p; k++; if (n.aid != null) ai.removeAgent(n.aid); n.aid = ai.addAgent('survivor', { x: q.x, y: 0, z: q.z }, { camp: q, home: q }); n.x = q.x; n.z = q.z; n.g.position.set(q.x, 0, q.z); } }
  { const ay = npcObjs.ayesha; if (ay && ay.guide) { ay.guide = null; const q = freeSpot(p.x + 2, p.z - 2, 0.5) || p; ay.x = q.x; ay.z = q.z; ay.g.position.set(q.x, 0, q.z); ay.aid = ai.addAgent('survivor', { x: q.x, y: 0, z: q.z }, { camp: q, home: q }); } } // she came out with you
  if (game.story && (!coop() || net.isHost)) director.setBeat(BEAT.GHAT); else if (game.story) director.setTask('tunnel_out'); // (the host moves the beat)
  await fadeTo(0);
}
tunnel.onTouch = i => {
  say(pick('It was cold. Its head turns towards you. Behind you, something wakes.', 'ঠান্ডা ছিল। ওটার মাথা আপনার দিকে ঘোরে। পেছনে কী যেন জেগে ওঠে।')); sfx('hurt');
  if (!coop() || net.isHost) for (const p of tunnel.spawnPoints(player.x, player.z, 3)) spawnNishi(Math.random() < 0.6 ? 'chaya' : 'nishi', p.x, p.z);
};
// NPCs standing on the launch (mentors, the Mufti, Rahim): kept in the launch's frame so they sail with it
function updateLaunchNpcs(dt) {
  const Lc = marks.launch; if (!Lc) return;
  for (const n of [...Object.values(npcObjs), muftiNpc].filter(Boolean)) {
    const o = n.onLaunch; if (!o) continue;
    if (o.target) { const du = o.target.u - o.u, dv = o.target.v - o.v, d = Math.hypot(du, dv); if (d > 0.3) { o.u += du / d * 1.1 * dt; o.v += dv / d * 1.1 * dt; } }
    const w = Lc.W(o.u, o.v); n.x = w.x; n.z = w.z; n.g.position.set(w.x, 1.8, w.z); n.g.rotation.y = (Lc.a || 0) + Math.PI / 2;
    if (n.ch) { acts.survivor(n, dt, { v: o.target ? 1.1 : 0, dp: Math.hypot(n.x - player.x, n.z - player.z), talking: speaks(n.id), works: false }); n.ch.update(dt); }
  }
}
const storySnd = {};
async function loadStorySnd(k, url) { if (storySnd[k] !== undefined) return storySnd[k]; try { const r = await fetch(url); storySnd[k] = await AC.decodeAudioData(await r.arrayBuffer()); } catch { storySnd[k] = null; } return storySnd[k]; }
const director = createDirector({
  pick, digits, CAST, get text() { return STORY_TEXT; }, get game() { return game; }, player, ai,
  placePlayer, nearestRoadPoint, say, talk, coop: () => coop(), net,
  whoName: id => CAST[id] ? pick(CAST[id].name[0], CAST[id].name[1]) : NPCS[id] ? npcName(NPCS[id]) : id === 'mufti' ? pick('Mufti Abdul Hakim', 'মুফতি আব্দুল হাকিম') : '',
  myName: () => game.char?.name || '',
  stall: () => ({ x: npcObjs.rahim.fx, z: npcObjs.rahim.fz }),
  teammates: () => [...remotes.values()].filter(R => R.has).map(R => ({ x: R.s.x, z: R.s.z })),
  card: storyCard,
  parkCarNear(x, z, color, t = 'sedan') { // a vehicle on the nearest road a few metres away (Asif's car, Nowshad's, a CNG at the airport)
    const p = nearestRoadPoint(x + 6, z + 6, 4, 120); if (!p) return null;
    const v = addVeh(t, p.x, p.z, Math.atan2(-(p.z - z), p.x - x) || 0, { color, fuel: 80, checked: true }); refreshVehicles(player.x, player.z); return v;
  },
  addPerson(x, z) { // a passer-by (day 0): a random look, a survivor agent that strolls
    const f = Math.random() < 0.45, look = { female: f, skin: any(CH.skin), shirt: any(CH.shirt), lower: any(CH.lowerC), lowerType: any(f ? CH.lowerF : CH.lowerM)[0], hat: any(f ? CH.hatF : CH.hatM)[0], custom: randomLook(f ? 'woman' : 'man') }; // the owner's townspeople (people.js); the rest is the fallback rig's
    const made = makePerson(look, '', ''), root = made.root; root.userData.tag && (root.userData.tag.visible = false); if (root.userData.bang) root.userData.bang.visible = root.userData.ask.visible = false;
    scene.add(root); const aid = ai.addAgent('survivor', { x, y: 0, z }, { camp: { x, z }, home: { x, z } });
    return { aid, root, ch: made.ch, leaving: false, t: 0 };
  },
  dropPerson(c) { ai.removeAgent(c.aid); scene.remove(c.root); },
  async placeAtFire() { // day 1: everyone wakes around Rahim's fire (a step apart by character)
    const f = { x: npcObjs.rahim.fx, z: npcObjs.rahim.fz }, k = ROLES.indexOf(game.char?.role), a = (k < 0 ? 0 : k) * 1.25;
    const p = freeSpot(f.x + Math.cos(a) * 2.6, f.z + Math.sin(a) * 2.6, 0.5) || f;
    leaveVehicles(); placePlayer(p.x, 0, p.z); player.yaw = Math.atan2(-(f.x - p.x), -(f.z - p.z)); await prepareArea(p.x, p.z); standUp();
  },
  setRoomClock: (t, day) => net.transport?.room?.setClock?.(net.code, t, day),
  roomRoles: () => roomRoles(), botRoles: () => coop() ? botRoles() : [], mayDrive: kind => mayDrive(kind, myRole(), roomRoles()),
  rahim: () => npcObjs.rahim, sfx, listItems,
  barrelsNear: (x, z, r) => barrels.filter(b => Math.hypot(b.x - x, b.z - z) < r).length,
  vehNear(t, x, z, r) { let hit = false; gQuery(vehGrid, x, z, r, i => { const v = veh[i]; if (v.t === t && !v.driven && Math.hypot(v.x - x, v.z - z) < r) hit = true; }); return hit; },
  consume(need) { if (!Object.entries(need).every(([k, n]) => (inv[k] || 0) >= n)) return false; for (const [k, n] of Object.entries(need)) inv[k] -= n; renderInv(); return true; },
  mosque: { door: { x: 775, z: 1134.2 }, mihrab: { x: 738.25, y: 1.2, z: 1134.2 }, generator: { x: 765, y: 1.2, z: 1116.5 }, pool: { x: 766, y: 1.2, z: 1134.2 } },
  get train() { return storyTrain; }, trainSnapshot: snap => metro.stalled.applySnapshot?.(snap),
  setTime(h) { game.t = h; if (coop() && net.isHost) net.transport?.room?.setClock?.(net.code, h, game.day); },
  spawnWave(at, n) { if (coop() && !net.isHost) return; for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, r = 18 + Math.random() * 14; spawnNishi(undefined, at.x + Math.cos(a) * r, at.z + Math.sin(a) * r); } },
  mufti: () => muftiNpc ? { x: muftiNpc.x, y: muftiNpc.y, z: muftiNpc.z } : null,
  muftiWalkTo(p) { if (muftiNpc && muftiNpc.aid != null) ai.setGoal(muftiNpc.aid, p.x, p.z); },
  inVehicle: () => !!(player.veh || ride || seatIn), get inv() { return inv; }, renderInv, QUESTS,
  npc: id => npcObjs[id], nearNpc: r => nearestNpc(r),
  peacockBack: n => !!peacock && Math.hypot(peacock.x - n.x, peacock.z - n.z) < 12, peacockPos: () => peacock,
  petniKills: () => petniKilled,
  npcFollow(d, P) { const a = ai.agent(d.aid); if (!a) return; d.x = a.x; d.z = a.z; d.y = a.y; if (Math.hypot(a.x - P.x, a.z - P.z) > 3 && (d.fT = (d.fT || 0) - 1) < 0) { d.fT = 20; ai.setGoal(d.aid, P.x + 1.2, P.z + 1.2); } d.root.position.set(a.x, a.y, a.z); d.root.rotation.y = a.yaw; if (d.ch) { acts.passer(d, 0.016, { v: Math.hypot(a.vx, a.vz) }); d.ch.update(0.016); } },
  passer(c, dt, v) { // a passer-by's clips; a vehicle bearing down on them sends them running
    const D = drive, car = D && Math.abs(D.speed) > 5 && Math.hypot(player.x - c.root.position.x, player.z - c.root.position.z) < 9;
    if (acts.passer(c, dt, { v, car })) { const x = c.root.position.x - player.x, z = c.root.position.z - player.z, d = Math.hypot(x, z) || 1; ai.hurry(c.aid, 3.4, c.root.position.x + x / d * 16, c.root.position.z + z / d * 16); c.next = 8; c.hurried = true; } else if (c.hurried && c.act.run < 0) { c.hurried = false; ai.hurry(c.aid, 1.15); }
  },
  choice: storyChoice,
  enterTunnel: () => enterTunnel(),
  // the cellar under Ayesha's bakery: the way into the tunnel (stalls.js buildBakery)
  cellarPos: () => { const st = stalls.ayesha; return st && st.B.cellar ? st.W(st.B.cellar.x, st.B.cellar.z) : null; },
  nearCellar: () => { const st = stalls.ayesha; if (!st || !st.B.cellar || player.veh) return false; const c = st.W(st.B.cellar.x, st.B.cellar.z); return Math.hypot(player.x - c.x, player.z - c.z) < 0.75 && player.y < 1; },
  ayeshaToCellar: () => { const st = stalls.ayesha, ay = npcObjs.ayesha; if (!st || !ay || ay.gone || !st.B.cellarStand) return; const p = st.W(st.B.cellarStand.x, st.B.cellarStand.z); if (ay.aid != null) { ai.removeAgent(ay.aid); ay.aid = null; } ay.atPost = false; ay.seated = false; ay.cellar = { x: p.x, z: p.z }; ay.x = p.x; ay.z = p.z; ay.g.position.set(p.x, 0.1, p.z); },
  tunnelExit: () => inTunnel ? tunnel.exit : null,
  busPose() {
    if (player.veh && player.veh.t === 'bus' && drive) return { x: player.veh.x, z: player.veh.z, speed: drive.speed };
    for (const R of remotes.values()) if (R.has && R.s.veh && R.s.veh.t === 'bus') return { x: R.s.veh.x, z: R.s.veh.z, speed: R.s.veh.speed || 0 };
    return null;
  },
  moveNpc(id, x, z) { const n = id === 'mufti' ? muftiNpc : npcObjs[id]; if (!n) return; n.atPost = false; n.holding = false; const p = freeSpot(x, z, 0.5) || { x, z }; if (n.aid != null) ai.removeAgent(n.aid); n.aid = ai.addAgent('survivor', { x: p.x, y: 0, z: p.z }, { camp: p, home: p }); n.x = p.x; n.z = p.z; n.g.position.set(p.x, 0, p.z); },
  seatNpc(id) { const n = id === 'mufti' ? muftiNpc : npcObjs[id]; if (n) storySeat(n); },
  seatPerson(d) { storySeat(d); },
  unseatAll(at) { for (const n of [...Object.values(npcObjs), muftiNpc, ...director.dazedList()].filter(Boolean)) if (n.seated) storyUnseat(n, at); },
  get launch() { return marks.launch && marks.launch.depart ? marks.launch : null; }, // landmarks.js: the launch's voyage API
  launchGate: () => marks.launchGate || GHAT,
  allAboard() { if (!marks.aboard(player.x, player.y, player.z)) return false; for (const R of remotes.values()) if (R.has && !DOWN.has(R.s.anim) && !marks.aboard(R.s.x, R.s.y, R.s.z)) return false; return true; },
  boardNpcs() { const Lc = marks.launch; if (!Lc) return; let k = 0; for (const n of [...Object.values(npcObjs), muftiNpc].filter(Boolean)) { if (n.id === 'rahim' && game.story.flags.rahimLeft) continue; if (n.id !== 'rahim' && n.id !== 'mufti' && n.id !== 'ayesha' && !game.story.flags['mentor' + n.id[0].toUpperCase() + n.id.slice(1)]) continue; if (Math.hypot(n.x - player.x, n.z - player.z) > 120) continue; if (n.aid != null) { ai.removeAgent(n.aid); n.aid = null; } n.seated = false; n.onLaunch = { u: -10 + (k % 5) * 3.2, v: 13 + Math.floor(k / 5) * 2 }; k++; if (n.id === 'rahim') rahimOnLaunch = true; } },
  aboardNames: () => [game.char?.name, ...[...remotes.values()].filter(R => R.has && marks.aboard(R.s.x, R.s.y, R.s.z)).map(R => R.name)].filter(Boolean),
  voice: (who, bn, l) => voPlay(who, bn, l), hasVoice: (who, bn) => !!voEntry(who, bn), stopVoice: voStop, prefetchVoice: voPrefetch, voiceReady: voReady, talkDone: talkDone,
  rahimToStern() { const n = npcObjs.rahim; if (n && n.onLaunch) n.onLaunch.target = { u: -29, v: 17 }; },
  // story moments on screen (cinema.js): a part's title on black, waking (the eyelids open), falling asleep
  pov: { part: ({ title, sub }) => cine.titleCard({ title, sub, hold: 2.6 }), wake: () => cine.blink({ open: true, ms: 2400 }), sleep: () => cine.sleep({ ms: 2600 }) },
  spawnNishiAt: (v, x, z) => { if (coop() && !net.isHost) return; spawnNishi(v, x, z); },
  deckFoeCount: () => deckFoes.filter(f => f.hp > 0).length,
  npcAboard: id => !!(npcObjs[id] && npcObjs[id].onLaunch),
  npcToStern(id) { const n = npcObjs[id]; if (n && n.onLaunch) n.onLaunch.target = { u: -29, v: 17 }; },
  npcGone(id) { const n = npcObjs[id]; if (n) { n.g.visible = false; n.onLaunch = null; n.gone = true; } },
  rahimGone() { const n = npcObjs.rahim; if (n) { n.g.visible = false; n.onLaunch = null; n.gone = true; } rahimOnLaunch = false; },
  subtitle: storySubtitle,
  deckFoes: n => spawnDeckFoes(n), clearDeckFoes,
  allDown: () => (game.dead || game.downed) && ![...remotes.values()].some(R => R.has && !DOWN.has(R.s.anim)),
  anyAlive: () => !(game.dead || game.downed) || [...remotes.values()].some(R => R.has && !DOWN.has(R.s.anim)),
  lostNames: () => [...(storyDead && !storyDead.revive ? [game.char?.name] : []), ...[...remotes.values()].filter(R => R.has && DOWN.has(R.s.anim)).map(R => R.name)].filter(Boolean),
  ending: storyEnding,
  onStadium() { safeList.push({ x: -1775, z: -3075, r: 45 }); },
  fx: {
    fade(on, s = 1) { cine.fade(on ? 1 : 0, s * 1000); },
    whiteLight(s = 3) { cine.flash({ color: '#fffdf6', ms: s * 1000 }); sfx('crash'); },
    lightsOut(on) { blackout = on; },
    traffic(level) { trafficLevel = level; if (trafficGain && AC) trafficGain.gain.setTargetAtTime(level * 0.5, AC.currentTime, 0.6); },
    silence(on) { if (!AC || !BUS) return; if (scape.silence) scape.silence(on, 0.3); else if (BUS) for (const b of [BUS.amb, BUS.music]) b.gain.setTargetAtTime(on ? 0 : 1, AC.currentTime, 0.3); },
    nameCall(name, voice, o = {}) { // o: { x, z } relative to the player (relToMe), fake
      if (!AC || AC.state !== 'running' || AC.currentTime < 1) return;
      try { scape.nameCall(name, { voice, x: o.x ?? -10, z: o.z ?? -28, fake: o.fake ?? true }); } catch (e) { console.warn('[story] nameCall', e); }
    },
    azan(kind, cutAt) { if (AC && AC.state === 'running') return scape.azan(kind, cutAt == null ? {} : { cutAt }); },
    stopAzan(fade) { scape.stopAzan(fade); },
    preloadAzan(kind) { scape.preloadAzan?.(kind); },
    stage(f) { addaStage.cue(f); }, // the adda's props: kettleGive, kettleSet, radioGive, radioSet
    horn() { if (AC) loadStorySnd('ship_horn', 'assets/sounds/story/ship_horn.ogg').then(b => { if (b) { const src = AC.createBufferSource(); src.buffer = b; const g = AC.createGain(); g.gain.value = 0.9; src.connect(g); g.connect(BUS.sfx); src.start(); } }); },
    familyCall() { const Lc = marks.launch, bank = Lc ? Lc.W(0, -20) : { x: player.x, z: player.z + 40 }, sh = relToMe(bank.x, bank.z); try { scape.nameCall('রহিম', { voice: 'family_woman', ...sh, fake: true, reps: 2 }); setTimeout(() => scape.nameCall('রহিম', { voice: 'family_child', x: sh.x + 4, z: sh.z, fake: true, reps: 1 }), 1800); } catch (e) { console.warn(e); } },
    radioCrackle() { scape.radioCrackle?.({ dur: 0.6 }); },
  },
  onBeat: b => { if (b >= BEAT.DAY1) refreshSafe(); },
});
for (const k of ['story', 'task', 'flags']) net.on(k, m => director.onNet(k, m));

// ================================================================ co-op (net.js, netui.js; docs/MULTIPLAYER.md)
// Up to 8 players share this Dhaka. Each client owns its player and the vehicle it drives (poses at 15 Hz); the room
// (server/server.mjs over /ws, or the host's browser over WebRTC) owns the clock, weather, emptied crates, fire barrels,
// the quest stage and chat; the room's host runs the Nishi and dogs (ai.js) and sends them at 10 Hz. Everything here
// runs only while coop() is true, so single player is untouched.
const myMove = { moving: false, sprint: false }, coopPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, anim: 'Idle', veh: null, ride: null };
const remotes = new Map();                      // player id -> { root, ch, tag, spk, s (sampled pose), veh, ... }
const rNishi = new Map(), rDogs = new Map();    // not the host: the host's Nishi and dogs, drawn here
let coopAITgt = null, coopAITgtT = 0, coopAIIdx = 0, coopAISend = 0, coopDownT = 0, coopUIT = 0, coopSpkT = 0;
let coopRoomPending = null, coopReady = false, coopLastChat = 0;
const PCOL = ['#19a7a0', '#f6b93b', '#e8317a', '#7c5cff', '#46b04a', '#ff7a00', '#3fa9e0', '#d93a2b'];
const tpl = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k] ?? ''); // values never read as replacement patterns
const spkMat = (() => { // the "speaking" badge over a name tag
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#7CFC9A'; g.beginPath(); g.arc(32, 32, 29, 0, 7); g.fill(); g.fillStyle = '#141634';
  for (const [x, h] of [[17, 12], [27, 26], [37, 34], [47, 16]]) g.fillRect(x - 3, 32 - h / 2, 6, h);
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: tx, depthTest: false, fog: false });
})();

netUI = createNetUI({
  onMode: m => { if (m !== 'single' && !netUI.name) netUI.name = cur.name; },
  onNext: () => coopNext(),
  onCopy: () => coopCopy(),
  onVoice: () => coopVoiceToggle(),
  onOpenMic: () => { if (vchat.enabled) vchat.setOpenMic(!vchat.openMic); coopRoomUI(); },
  onMute: id => { vchat.mute(id, !vchat.isMuted(id)); coopRoomUI(); },
  onLeave: () => { net.leave(); },
  onRehost: () => coopRehost(),
  onSolo: () => location.reload(),
  onChat: text => coopChat(text),
  onChatOpen: (open, sent) => { if (open) { coopNoInput(); vchat?.setPTT(false); document.exitPointerLock?.(); } else if (sent && !game.paused && !game.dead) tryLock(); },
});
if (netUI.code) netUI.setMode('join'); // an invite link: index.html?room=ABCDE
vchat = createVoice({ net, getAC: () => AC, getOut: () => BUS && BUS.chat, getPos: id => { const R = remotes.get(id); return R && R.has ? R.s : null; }, onStatus: (k, x) => coopVoiceStatus(k, x), onChange: () => coopRoomUI() });

const urlQ = new URLSearchParams(location.search);
function coopNext() {
  if (netUI.mode === 'join' && !/^[A-HJ-NP-Z2-9]{5}$/.test(netUI.code)) { netUI.status(pick('Type the 5-letter room code your friend sent you.', 'বন্ধুর পাঠানো ৫ অক্ষরের রুম কোডটি লিখুন।'), 'err'); netUI.focusCode(); return; }
  if (netUI.name) cur.name = cleanName(netUI.name);
  netUI.status(''); openCreator(); netUI.refreshLang();
}
const cleanName = s => String(s).trim().slice(0, 18);
function coopErrText(e) {
  const m = String(e && e.message || e);
  if (e && e.status === 503) return pick('Online co-op is not set up on this site yet (the deployment needs Upstash Redis). To try it on one computer, open two tabs with ?signal=local in the address.', 'এই সাইটে অনলাইন কো-অপ এখনো চালু হয়নি (ডিপ্লয়মেন্টে Upstash Redis লাগবে)। এক কম্পিউটারে চেষ্টা করতে ঠিকানায় ?signal=local দিয়ে দুটি ট্যাব খুলুন।');
  if (e && e.status === 429) return pick('Too many tries just now. Wait a few seconds and try again.', 'এইমাত্র অনেকবার চেষ্টা হয়েছে। কয়েক সেকেন্ড পরে আবার চেষ্টা করুন।');
  if ((e && e.noRoom) || /no such room/.test(m)) return pick('No room with that code. Check the letters, or ask your friend to host again.', 'এই কোডে কোনো রুম নেই। অক্ষরগুলো দেখুন, বা বন্ধুকে আবার হোস্ট করতে বলুন।');
  if (/room full/.test(m)) return pick('That room is full.', 'রুমটি ভরা।');
  if (/role taken/.test(m)) return pick('Someone in that room already plays this character. Pick another of the five friends.', 'এই রুমে কেউ এই চরিত্রটি নিয়ে খেলছে। পাঁচ বন্ধুর আরেকজনকে বেছে নিন।');
  if (/WebRTC|peer-to-peer|reach the host/.test(m)) return pick('Could not reach the host. Some networks block peer-to-peer connections; try another network, or the host can run the game server.', 'হোস্টের সাথে সংযোগ হলো না। কিছু নেটওয়ার্ক সরাসরি সংযোগ আটকায়; অন্য নেটওয়ার্কে চেষ্টা করুন, বা হোস্ট গেম সার্ভার চালাতে পারেন।');
  if (/netroom|import|module/i.test(m)) return pick('This copy of the game cannot host online rooms (netroom.js is missing).', 'গেমের এই কপি অনলাইন রুম হোস্ট করতে পারে না (netroom.js নেই)।');
  return tpl(pick('Could not connect: {m}', 'সংযোগ হলো না: {m}'), { m });
}
// ---- the adda's props (story_text.js ADDA `fx`): Nowshad's mended kettle goes to Rahim's hand, then onto the stove;
// Saadad's radio likewise, then onto the table. The stove steams. After the adda (a rejoin) they are where they ended.
const addaStage = (() => {
  let newK = null, radio = null, held = null, done = false; const fly = [], V = new THREE.Vector3(), V2 = new THREE.Vector3();
  const st = () => stalls.rahim, R = () => npcObjs.rahim;
  function ensure() { if (!st()) return false; if (!newK) { newK = makeKettle(THREE, true); radio = makeRadio(THREE); newK.visible = radio.visible = false; scene.add(newK, radio); } return true; }

  function fromFriend(role) { // where the friend handing it over stands: me, a teammate, or the bench in front
    if (game.char?.role === role) return new THREE.Vector3(player.x, (player.y || 0) + 1.1, player.z);
    for (const [id, Rm] of remotes) { const p = net.players.get(id); if (Rm.has && p && p.role === role && Math.hypot(Rm.s.x - R().x, Rm.s.z - R().z) < 25) return new THREE.Vector3(Rm.s.x, Rm.s.y + 1.1, Rm.s.z); }
    const w = st().W(-0.6, 1.6); return new THREE.Vector3(w.x, 1.0, w.z);
  }
  const toWorld = local => st().B.group.localToWorld(V2.copy(local));
  function onStove(obj) { const p = toWorld(st().B.stoveTop); obj.position.copy(p); obj.rotation.set(0, st().a - Math.PI / 2, 0); }
  function toss(obj, from) { obj.visible = true; obj.position.copy(from); fly.push({ obj, from: from.clone(), t: 0 }); if (held === obj) held = null; }
  function set(final) { // the starting props, or (final) where the adda leaves them
    if (!ensure()) return;
    fly.length = 0; held = null; done = final; if (R()) R().holding = false;
    st().B.kettle.visible = !final; newK.visible = final; if (final) onStove(newK);
    radio.visible = final; if (final) { radio.position.copy(toWorld(st().B.radioSpot)); radio.rotation.set(0, st().a, 0); }
    st().B.steam.set(true);
  }
  return {
    reset: final => set(final),
    cue(f) {
      if (!ensure()) return;
      if (f === 'kettleGive') toss(newK, fromFriend('nowshad'));
      else if (f === 'kettleSet') { const i = fly.findIndex(q => q.obj === newK); if (i >= 0) fly.splice(i, 1); if (held === newK) held = null; newK.visible = true; onStove(newK); st().B.kettle.visible = false; st().B.steam.set(true); sfx('pick'); }
      else if (f === 'radioGive') toss(radio, fromFriend('saadad'));
      else if (f === 'radioSet') { const i = fly.findIndex(q => q.obj === radio); if (i >= 0) fly.splice(i, 1); if (held === radio) held = null; radio.visible = true; radio.position.copy(toWorld(st().B.radioSpot)); radio.rotation.set(0, st().a, 0); }
    },
    update(dt) {
      const S0 = st(), n = R(); if (!S0 || !n) return;
      if (game.story && game.story.beat > 2 && !done) set(true); // past the adda (a rejoin, a load): the props where it left them
      const near = Math.hypot(player.x - S0.x, player.z - S0.z) < 90;
      if (near) { S0.B.steam.update(dt); }
      for (let i = fly.length - 1; i >= 0; i--) { // an arc into Rahim's hand
        const q = fly[i]; q.t = Math.min(1, q.t + dt / 0.9); { const y = n.g.rotation.y; V.set(n.x + Math.sin(y) * 0.42, 1.28, n.z + Math.cos(y) * 0.42); }
        q.obj.position.lerpVectors(q.from, V, q.t); q.obj.position.y += Math.sin(Math.PI * q.t) * 0.6; q.obj.rotation.y += dt * 4;
        if (q.t >= 1) { fly.splice(i, 1); held = q.obj; sfx('pick'); }
      }
      n.holding = !!held && n.atPost;
      if (held) { const y = n.g.rotation.y, t = performance.now() / 1000; held.position.set(n.x + Math.sin(y) * 0.42, 1.28 + Math.sin(t * 1.3) * 0.03, n.z + Math.cos(y) * 0.42); held.rotation.set(0, y + Math.sin(t * 0.8) * 0.9, 0); } // held up before him, turned to look at
    },
  };
})();
// ---- co-op: the lobby. Everyone connects and picks a friend first; the host's Start sends the whole room into the
// world together. A room already under way skips the lobby, and a player coming back gets their progress (coopResume).
const ROLE_LABEL = { asif: ['Asif', 'আসিফ'], saadad: ['Saadad', 'সাদাদ'], shihab: ['Shihab', 'শিহাব'], mueen: ['Mueen', 'মুঈন'], nowshad: ['Nowshad', 'নওশাদ'] };
const coopTok = (() => { // this browser's mark: a rejoin with it takes the character back from a dropped connection
  try {
    let tk = localStorage.getItem('nishiCoopTok');
    if (!tk || !/^[A-Za-z0-9]{8,32}$/.test(tk)) { const A = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'; tk = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => A[b % 62]).join(''); localStorage.setItem('nishiCoopTok', tk); }
    return tk;
  } catch { return null; }
})();
let lobbyEl = null, lobbyChar = null;
function lobbyOpen() {
  if (!lobbyEl) {
    lobbyEl = document.createElement('div'); lobbyEl.className = 'screen'; lobbyEl.id = 'lobby';
    lobbyEl.innerHTML = '<div class="panel lobby"><h2></h2><p class="lb-hint"></p><ul class="mp-players lb-list"></ul><p class="lb-status"></p><p class="row lb-row"><button class="lb-start"></button><button class="lb-copy ghost"></button><button class="lb-leave ghost"></button></p></div>';
    document.body.append(lobbyEl);
    lobbyEl.querySelector('.lb-start').onclick = () => { if (net.isHost) { net.start(); lobbyStatus(pick('Starting…', 'শুরু হচ্ছে…')); } };
    lobbyEl.querySelector('.lb-copy').onclick = () => { try { navigator.clipboard.writeText(net.code || ''); lobbyStatus(pick('Code copied.', 'কোড কপি হয়েছে।')); } catch { /* no clipboard */ } };
    lobbyEl.querySelector('.lb-leave').onclick = () => { try { net.leave(); } catch { /* */ } lobbyClose(); coopUsed = false; $('start').style.display = ''; };
  }
  $('start').style.display = 'none'; $('create').style.display = 'none'; lobbyEl.style.display = 'grid'; lobbyStatus(''); lobbyRender();
}
function lobbyClose() { if (lobbyEl) lobbyEl.style.display = 'none'; }
const lobbyShown = () => !!lobbyEl && lobbyEl.style.display !== 'none';
function lobbyStatus(txt) { if (lobbyEl) lobbyEl.querySelector('.lb-status').textContent = txt; }
function lobbyRender() {
  if (!lobbyShown()) return;
  const host = net.isHost, q = sel => lobbyEl.querySelector(sel);
  q('h2').textContent = tpl(pick('Lobby · room {c}', 'লবি · রুম {c}'), { c: net.code || '·····' });
  q('.lb-hint').textContent = host ? pick('Share the code with your friends. Start when everyone is here.', 'কোডটি বন্ধুদের পাঠান। সবাই এলে খেলা শুরু করুন।')
    : pick('Waiting for the host to start the game…', 'হোস্ট খেলা শুরু করার অপেক্ষায়…');
  const players = [{ id: net.id, name: lobbyChar?.name || netUI.name, role: lobbyChar?.role, me: true }, ...[...net.players.values()].map(p => ({ id: p.id, name: p.name, role: p.role }))];
  const rows = Object.keys(ROLE_LABEL).map(r => {
    const p = players.find(x => x.role === r), li = document.createElement('li');
    li.innerHTML = '<span class="dot' + (p ? ' on' : '') + '"></span><span class="nm"></span>';
    li.querySelector('.nm').textContent = pick(ROLE_LABEL[r][0], ROLE_LABEL[r][1]) + ' · ' + (p ? p.name : pick('(free)', '(খালি)'));
    if (p && p.id === net.hostId) { const tg = document.createElement('span'); tg.className = 'tag h'; tg.textContent = pick('host', 'হোস্ট'); li.append(tg); }
    if (p && p.me) { const tg = document.createElement('span'); tg.className = 'tag'; tg.textContent = pick('you', 'আপনি'); li.append(tg); }
    const isBot = !p && (roomBotMask & BOT_BIT[r]);
    if (isBot) { li.querySelector('.dot').classList.add('on'); li.querySelector('.nm').textContent = pick(ROLE_LABEL[r][0], ROLE_LABEL[r][1]) + ' · ' + pick('bot', 'বট'); }
    if (!p && host) { // the host fills an empty character with a bot, or takes it out again
      const bt = document.createElement('button'); bt.className = 'lb-bot ghost'; bt.type = 'button'; bt.style.cssText = 'margin-left:auto;padding:2px 10px;font-size:12px;min-height:0';
      bt.textContent = isBot ? pick('Remove bot', 'বট সরান') : pick('Add bot', 'বট যোগ করুন');
      bt.onclick = () => setRoomBots(isBot ? roomBotMask & ~BOT_BIT[r] : roomBotMask | BOT_BIT[r]); li.append(bt);
    }
    return li;
  });
  q('.lb-list').replaceChildren(...rows);
  const st = q('.lb-start'); st.textContent = pick('Start the game', 'খেলা শুরু করুন'); st.style.display = host ? '' : 'none';
  q('.lb-copy').textContent = pick('Copy code', 'কোড কপি'); q('.lb-leave').textContent = pick('Leave', 'বের হন');
}
function coopEnter() {
  audioInit(); // (this click unlocks the sound now: the world may start later, from the host's click)
  return enterArea(async () => {
    cur.name = cleanName($('cName').value || '') || cur.name;
    const char = { ...cur }, mode = netUI.mode;
    $('cStart').disabled = true;
    netUI.status(mode === 'host' ? pick('Creating a room…', 'রুম তৈরি হচ্ছে…') : tpl(pick('Joining room {c}…', '{c} রুমে যোগ দিচ্ছেন…'), { c: netUI.code }));
    coopReady = false; coopRoomPending = null;
    try {
      await net.connect({ mode, code: netUI.code, name: char.name, look: personOpts(char), role: char.role, tok: coopTok, transport: urlQ.get('transport') || 'auto', signalMode: urlQ.get('signal') || 'auto' });
    } catch (e) { console.warn('[coop] connect', e); netUI.status(coopErrText(e), 'err'); $('cStart').disabled = false; return; }
    coopUsed = true; creatorOpen = false; lobbyChar = char;
    $('cStart').disabled = false; netUI.status('');
    if (net.room && net.room.started) return coopEnterWorld(); // the game is under way: straight in (a rejoin resumes)
    lobbyOpen();
  });
}
async function coopEnterWorld() {
  const char = lobbyChar || { ...cur };
  if (lobbyShown()) lobbyStatus(pick('Loading the area…', 'এলাকাটি লোড হচ্ছে…'));
  newGame(char); // fresh stats and an empty world; the room's state follows
  coopReady = true; if (!game.story) coopSpawnOffset(); // (the story starts each friend at their own prologue spot)
  const room = coopRoomPending || net.room;
  if (coopRoomPending) coopApplyRoom(coopRoomPending);
  if (net.isHost) shoveAll();
  const resumed = coopResume(room);
  camera.position.set(player.x, 1.65, player.z);
  netUI.status(pick('Loading the area…', 'এলাকাটি লোড হচ্ছে…'));
  await prepareArea(player.x, player.z);
  netUI.status(''); lobbyClose();
  if (!resumed && game.story && game.story.beat <= 1) await castRoll(castRollList());
  await hx.controlsOnce();
  begin(); if (!resumed) director.arrive();
  if (resumed) say(pick('Welcome back: you are where you left off.', 'আবার স্বাগতম: যেখানে ছিলেন সেখান থেকেই শুরু।'));
  say(tpl(pick('Room {c}: share this code with your friends (pause menu: Copy).', 'রুম {c}: কোডটি বন্ধুদের পাঠান (বিরতি মেনুতে কপি)।'), { c: net.code }));
  say(pick('Enter: chat · hold B: talk · the room keeps running while you are in a menu.', 'Enter: চ্যাট · B: চেপে কথা বলুন · মেনু খোলা থাকলেও রুম চলতে থাকে।'));
  if (!net.isHost && !resumed) say(pick('Find Rahim Chacha with your team: follow the gold light.', 'দলের সাথে রহিম চাচাকে খুঁজুন: সোনালি আলো ধরে এগোন।'));
  coopRoomUI();
}
// a player coming back to the room (same character): their place, health and bag, from the room or this browser
function coopResume(room) {
  let s = room && room.resume;
  if (!s) { try { const b = JSON.parse(localStorage.getItem('nishiCoopResume') || 'null'); if (b && b.ws === 0.5 && b.code === net.code && b.role === game.char?.role && Date.now() - b.at < 6 * 3600e3) s = b.s; } catch { /* none */ } }
  if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.z) || !(room && room.started)) return false;
  placePlayer(s.x, Number.isFinite(s.y) ? s.y : 0, s.z); if (Number.isFinite(s.yaw)) player.yaw = s.yaw;
  for (const k of ['hp', 'food', 'water', 'stam']) if (Number.isFinite(s[k])) S[k] = Math.max(k === 'hp' ? 30 : 0, Math.min(100, s[k]));
  if (s.inv && typeof s.inv === 'object') for (const k of ['food', 'water', 'med', 'scrap', 'fuel']) if (Number.isFinite(s.inv[k])) inv[k] = Math.max(0, Math.min(99, s.inv[k] | 0));
  if (Number.isFinite(s.kills)) game.kills = s.kills;
  renderInv(); return true;
}
// every 2 s in a room: my progress to the room (and to this browser), so a dropped connection costs nothing
setInterval(() => {
  if (!coop() || !coopReady || !game.char?.role || $('start').style.display !== 'none' || game.dead) return;
  const r = v => Math.round(v * 100) / 100;
  const s = { x: r(player.x), y: r(player.y || 0), z: r(player.z), yaw: r(player.yaw || 0), hp: Math.round(S.hp), food: Math.round(S.food), water: Math.round(S.water), stam: Math.round(S.stam),
    inv: { food: inv.food | 0, water: inv.water | 0, med: inv.med | 0, scrap: inv.scrap | 0, fuel: inv.fuel | 0 }, kills: game.kills | 0 };
  try { net.progress(s); } catch { /* not connected */ }
  try { localStorage.setItem('nishiCoopResume', JSON.stringify({ ws: 0.5, code: net.code, role: game.char.role, at: Date.now(), s })); } catch { /* full */ }
}, 2000);
function coopSpawnOffset() { // everyone starts beside Rahim's stall, a step apart
  const k = net.players.size, a = k * 1.3, p = freeSpot(spawn.x + Math.cos(a) * 1.6 * Math.min(k, 3), spawn.z + Math.sin(a) * 1.6 * Math.min(k, 3), 0.5) || spawn;
  placePlayer(p.x, 0, p.z);
}
function coopApplyRoom(m) {
  director.onNet('room', m);
  coopWeather(m.weather, true);
  const left = new Map((m.loot || []).map(r => [r[0], +r[1] || 0]));
  loot.forEach((l, i) => { const e = left.get(i) || 0, was = l.empty > 0; l.empty = e; if (was !== e > 0) setCrate(i); });
  crates.instanceMatrix.needsUpdate = true;
  barrels.splice(0).forEach(b => { fires.remove(b.fire); scene.remove(b.g); if (b.light) b.light.intensity = 0; });
  for (const b of m.barrels || []) placeBarrel(+b[0], +b[1]);
  for (const r of m.veh || []) shoveIn(r, false);
  refreshSafe();
  coopQuest(m.quest, false);
  for (const c of (m.chat || []).slice(-5)) netUI.addChat(c.name, c.text);
  for (const id of [...remotes.keys()]) if (!net.players.has(id)) remoteDrop(id);
  coopAuthority();
  if (net.transport) net.transport.onremotetrack = (id, st) => vchat.remoteTrack(id, st);
  for (const id of net.players.keys()) vchat.playerJoined(id);
  coopRoomUI();
}
function coopWeather(w, snap) {
  if (!w) return;
  const was = weather.target, tg = +w.target || 0;
  weather.target = tg; weather.left = +w.left || 0; weather.did1 = !!w.did1;
  if (snap) { weather.rain = +w.rain || 0; weather.flood = +w.flood || 0; return; }
  if (was === 0 && tg > 0) say(t(tg > 0.7 ? 'Heavy monsoon rain. The streets will flood.' : 'It starts to rain.'));
  else if (was > 0 && tg === 0) say(t('The rain stops. The water will drain slowly.'));
}
function coopQuest(q, announce) {
  if (!q) return;
  const prev = game.q; game.q = clamp(q.stage | 0, 0, QUESTS.length); game.qa = !!q.accepted;
  if (announce && game.q > prev) say(game.q < QUESTS.length ? t('New lead: {name}.', { name: npcName(NPCS[QUESTS[game.q].npc]) }) : t('Final goal: Sadarghat, at dawn.'));
  updateRoute(true);
}
// who runs the Nishi and dogs: the host's are real ai.js agents; everyone else drops theirs and draws the host's
function coopAuthority() {
  if (!coop()) return;
  if (net.isHost) { for (const r of rNishi.values()) scene.remove(r.g); rNishi.clear(); for (const r of rDogs.values()) scene.remove(r.g); rDogs.clear(); }
  else { enemies.splice(0).forEach(e => { scene.remove(e.g); ai.removeAgent(e.aid); }); dogs.splice(0).forEach(dg => { scene.remove(dg.g); ai.removeAgent(dg.aid); }); }
}
// host migration: the new host takes over from the last snapshot it drew
function coopAdoptAI() {
  const now = performance.now();
  for (const e of net.ai.nishi.values()) {
    const s = e.buf.sample(now); if (!s || e.anim === 'Death' || e.hp <= 0) continue;
    const aid = spawnNishi(NISHI_KIND[e.v] ? e.v : 'nishi', s.x, s.z), en = aid != null ? enemyOf(aid) : null;
    if (en) en.hp = Math.min(en.hp, e.hp);
  }
  for (const e of net.ai.dogs.values()) { const s = e.buf.sample(now); if (s) spawnDog({ x: s.x, z: s.z }, e.coat); }
  net.ai.nishi.clear(); net.ai.dogs.clear();
  for (const r of rNishi.values()) scene.remove(r.g); rNishi.clear(); for (const r of rDogs.values()) scene.remove(r.g); rDogs.clear();
}

net.on('start', () => { if (!coopReady && lobbyShown()) enterArea(coopEnterWorld); });
net.on('room', m => { if (!coopReady) { coopRoomPending = m; return; } if (net.rehosting) { coopPushState(coopKeep()); coopRoomUI(); return; } coopApplyRoom(m); });
net.on('joined', p => { lobbyRender(); netUI.addChat('', tpl(pick('{n} joined the room.', '{n} রুমে যোগ দিয়েছেন।'), { n: p.name }), true); vchat.playerJoined(p.id); coopRoomUI(); });
net.on('left', p => { lobbyRender(); if (p.id === net.id) return; remoteDrop(p.id); vchat.playerLeft(p.id); netUI.addChat('', tpl(pick('{n} left the room.', '{n} রুম ছেড়ে গেছেন।'), { n: p.name }), true); coopRoomUI(); });
net.on('host', h => {
  lobbyRender();
  coopAuthority();
  if (h.me) { coopAdoptAI(); say(pick('You are the host now: the Nishi and the dogs run on your computer.', 'এখন আপনি হোস্ট: নিশি আর কুকুরগুলো আপনার কম্পিউটারে চলছে।')); }
  else netUI.addChat('', tpl(pick('{n} is the host now.', '{n} এখন হোস্ট।'), { n: net.players.get(h.id)?.name || '?' }), true);
  coopRoomUI();
});
net.on('loot', m => { const l = loot[m.i]; if (!l) return; const was = l.empty > 0; l.empty = +m.left || DAY_SECONDS * 1.5; if (!was) { setCrate(m.i); crates.instanceMatrix.needsUpdate = true; } });
net.on('barrel', m => {
  const near = (x, z) => barrels.findIndex(b => Math.abs(b.x - x) < 0.35 && Math.abs(b.z - z) < 0.35);
  for (const [x, z] of m.drop || []) { const i = near(x, z); if (i >= 0) { const b = barrels.splice(i, 1)[0]; fires.remove(b.fire); scene.remove(b.g); if (b.light) b.light.intensity = 0; } }
  if (near(m.x, m.z) < 0) placeBarrel(m.x, m.z); else refreshSafe();
  if (m.by !== net.id && Math.hypot(m.x - player.x, m.z - player.z) < 60) say(tpl(pick('{n} lit a fire barrel.', '{n} আগুনের ড্রাম জ্বালিয়েছেন।'), { n: net.players.get(m.by)?.name || '?' }));
});
net.on('traf', m => traffic.show(m));
net.on('shove', m => { if (coopReady) for (const r of m.v || []) shoveIn(r, true); });
net.on('quest', m => coopQuest(m, m.by != null && m.by !== net.id));
net.on('chat', m => netUI.addChat(m.name, m.text));
net.on('hit', m => coopHit(m));
net.on('rtc', m => vchat.onRtc(m));
net.on('weather', m => coopWeather(m, false));
net.on('error', m => coopError(String(m.msg || '')));
net.on('status', s => {
  if (s.state === 'reconnecting' && !s.attempt) say(pick('Connection to the room lost. Reconnecting…', 'রুমের সাথে সংযোগ কেটে গেছে। আবার যুক্ত হচ্ছে…'));
  else if (s.state === 'reconnected') say(pick('Back in the room.', 'আবার রুমে ফিরেছেন।'));
  else if (s.state === 'rehosted') say(tpl(pick('The old room had closed, so you host a new one: {c}.', 'পুরোনো রুম বন্ধ হয়ে গিয়েছিল, তাই নতুন রুম হোস্ট করছেন: {c}।'), { c: net.code }));
  else if (s.state === 'notConfigured') netUI.status(coopErrText({ status: 503 }), 'err');
});
net.on('close', c => { coopEndLocal(); if (c.reason !== 'left') say(pick('Lost the connection to the room. You are playing alone now.', 'রুমের সংযোগ হারিয়েছে। এখন আপনি একা খেলছেন।')); else say(pick('You left the room. You are playing alone now; saving stays off until you reload.', 'রুম ছেড়েছেন। এখন একা খেলছেন; রিলোড না করা পর্যন্ত সেভ বন্ধ থাকবে।')); });
net.on('hostleft', () => { if (lobbyShown()) { lobbyClose(); coopUsed = false; $('start').style.display = ''; netUI.status(pick('The host left before the game started. Host a new room or join another.', 'খেলা শুরুর আগেই হোস্ট চলে গেছেন। নতুন রুম হোস্ট করুন বা অন্য রুমে যোগ দিন।'), 'err'); return; } coopEndLocal(); game.paused = true; $('pause').style.display = 'none'; document.exitPointerLock?.(); netUI.hostLeft(true); });

function coopEndLocal() {
  if (ride) leaveRide(false); giveClose();
  for (const id of [...remotes.keys()]) remoteDrop(id);
  for (const r of rNishi.values()) scene.remove(r.g); rNishi.clear(); for (const r of rDogs.values()) scene.remove(r.g); rDogs.clear();
  vchat.closeAll(); coopAITgt = null; botsClear(); for (const v of rBots.values()) scene.remove(v.root); rBots.clear();
  if (game.downed) { game.downed = false; S.hp = Math.max(S.hp, 30); standUp(); }
  netUI.downed(null); netUI.chip('', false); coopRoomUI();
}
// p2p: the host's browser closed the room; host a new one from what this player last saw
// what this player knows of the world, to carry into a new room: the clock, the quest, nearby emptied shops, fires
const coopKeep = () => ({ t: game.t, day: game.day, q: game.q, qa: game.qa,
  loot: loot.map((l, i) => [i, l.empty, Math.hypot(l.x - player.x, l.z - player.z)]).filter(r => r[1] > 60).sort((a, b) => a[2] - b[2]).slice(0, 40).map(r => r[0]),
  barrels: barrels.slice(-4).map(b => [b.x, b.z]) });
function coopPushState(keep) { // into a room we just opened (it starts empty); the clock only where the room runs here
  net.transport?.room?.setClock?.(net.code, keep.t, keep.day);
  for (let s = 1; s <= keep.q; s++) net.quest(s, false);
  if (keep.qa) net.quest(keep.q, true);
  shoveAll();
  game.q = keep.q; game.qa = keep.qa;
  let k = 0; const lt = setInterval(() => { if (!coop() || k >= keep.loot.length) { clearInterval(lt); return; } net.loot(keep.loot[k++]); }, 1100); // the room allows about 1 a second
  keep.barrels.forEach(([x, z], i) => setTimeout(() => { if (coop()) net.barrel(x, z); }, 300 + i * 650));
}
async function coopRehost() {
  const keep = coopKeep();
  coopReady = false; coopRoomPending = null; // the fresh room's empty state is not applied: ours is pushed into it below
  try { await net.connect({ mode: 'host', transport: 'p2p', tok: coopTok, role: game.char?.role, name: game.char?.name || netUI.name, look: personOpts(game.char || cur), signalMode: urlQ.get('signal') || 'auto' }); }
  catch (e) { coopReady = true; netUI.status(coopErrText(e), 'err'); say(coopErrText(e)); return; }
  coopReady = true; coopUsed = true; coopRoomPending = null;
  if (net.transport) net.transport.onremotetrack = (id, st) => vchat.remoteTrack(id, st);
  net.start(); // (the game is under way: friends who join go straight in)
  coopPushState(keep);
  netUI.hostLeft(false); game.paused = false; tryLock();
  say(tpl(pick('New room {c}: share the code with your friends (pause menu: Copy).', 'নতুন রুম {c}: কোডটি বন্ধুদের পাঠান (বিরতি মেনুতে কপি)।'), { c: net.code }));
  coopRoomUI();
}
function coopError(msg) {
  const M = { 'chat too fast': ['Slow down: about one message a second.', 'একটু ধীরে: সেকেন্ডে একটি বার্তা।'], 'looting too fast': ['Searching too fast; wait a moment.', 'খুব দ্রুত খুঁজছেন; একটু থামুন।'],
    'barrels too fast': ['One fire barrel at a time.', 'একবারে একটি আগুনের ড্রাম।'], 'room full': ['The room is full.', 'রুমটি ভরা।'], 'rate limit': ['Your connection is sending too much; slowing down.', 'আপনার সংযোগ খুব বেশি পাঠাচ্ছে; ধীর করা হচ্ছে।'] };
  if (M[msg]) netUI.addChat('', pick(M[msg][0], M[msg][1]), true); else if (msg !== 'quest out of sync') console.warn('[coop] room says:', msg);
}

// ---- input, chat, voice
function coopKey(e) {
  if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); keys[e.code] = false; netUI.openChat(); return true; }
  if (e.code === 'Talk') { if (!e.repeat) talkOn(); return true; }
  if (e.code === 'KeyB') { keys.KeyB = false; if (!e.repeat && !bTimer) bTimer = setTimeout(talkOn, 220); return true; }
  return false;
}
function coopNoInput() { touch.releaseAll(); for (const k in keys) keys[k] = false; if (GP) { GP.mx = GP.mz = GP.throttle = GP.brake = GP.lookX = GP.lookY = 0; GP.sprint = false; } }
function coopChat(text) { const n = performance.now(); if (n - coopLastChat < 350) return; coopLastChat = n; net.chat(text); }
function coopVoiceToggle() {
  if (vchat.enabled) { vchat.disable(); return; }
  if (!AC) audioInit();
  netUI.status(pick('Asking for the microphone…', 'মাইক্রোফোনের অনুমতি চাওয়া হচ্ছে…'));
  vchat.enable().then(() => coopRoomUI());
}
function coopVoiceStatus(k, x) {
  const M = {
    on: ['Voice chat on. Hold B to talk, or switch on open mic in the pause menu.', 'ভয়েস চ্যাট চালু। কথা বলতে B চেপে ধরুন, বা বিরতি মেনুতে খোলা মাইক চালু করুন।', 'ok'],
    off: ['Voice chat off.', 'ভয়েস চ্যাট বন্ধ।', ''],
    denied: ['The microphone was blocked. Allow it for this page to talk; text chat (Enter) still works.', 'মাইক্রোফোন আটকানো। কথা বলতে এই পেজে অনুমতি দিন; লেখা চ্যাট (Enter) চলবে।', 'err'],
    nomic: ['No microphone found. Text chat (Enter) still works.', 'কোনো মাইক্রোফোন পাওয়া যায়নি। লেখা চ্যাট (Enter) চলবে।', 'err'],
    error: ['Voice chat could not start. Text chat (Enter) still works.', 'ভয়েস চ্যাট চালু হলো না। লেখা চ্যাট (Enter) চলবে।', 'err'],
    peerFailed: ['Voice to {n} could not connect: a strict network needs a TURN relay. Text chat still works.', '{n}-এর সাথে ভয়েস যুক্ত হলো না: কড়া নেটওয়ার্কে TURN রিলে লাগে। লেখা চ্যাট চলবে।', 'err'],
  }[k];
  if (!M) return;
  const text = tpl(pick(M[0], M[1]), { n: net.players.get(x)?.name || '?' });
  netUI.status(text, M[2]); say(text); coopRoomUI();
}
function coopCopy() {
  const q = new URLSearchParams(); q.set('room', net.code); for (const k of ['signal', 'transport']) if (urlQ.get(k)) q.set(k, urlQ.get(k));
  const text = net.code + '  ' + location.origin + location.pathname + '?' + q;
  const ok = () => netUI.status(tpl(pick('Copied: {c}', 'কপি হয়েছে: {c}'), { c: text }), 'ok'), bad = () => netUI.status(tpl(pick('Copy failed. The code is {c}.', 'কপি হলো না। কোডটি {c}।'), { c: net.code }), 'err');
  try { navigator.clipboard.writeText(text).then(ok, bad); } catch { bad(); }
}
function coopRoomUI() {
  if (!netUI) return;
  if (!coop()) { netUI.setRoom(null); return; }
  const players = [{ id: net.id, name: game.char?.name || netUI.name || '?', me: true, host: net.isHost }];
  for (const [id, p] of net.players) players.push({ id, name: p.name, host: id === net.hostId, muted: vchat.isMuted(id) });
  netUI.setRoom({ code: net.code, players, voice: { enabled: vchat.enabled, openMic: vchat.openMic } });
}
function coopRefreshTags() { for (const R of remotes.values()) { R.sub = null; } }

// ---- the AI: host side
function coopAITarget(P) { // the host's Nishi take turns hunting each player near the host (ai.js hunts one target)
  if (!net.isHost) { coopAITgt = null; return; }
  const n = performance.now();
  if (n > coopAITgtT) {
    coopAITgtT = n + 4000;
    const c = game.downed || game.dead ? [] : [null];
    for (const [id, R] of remotes) if (R.has && !DOWN.has(R.s.anim) && Math.hypot(R.s.x - player.x, R.s.z - player.z) < 140) c.push(id);
    coopAITgt = c.length ? c[coopAIIdx++ % c.length] : null;
  }
  if (coopAITgt === null) return;
  const R = remotes.get(coopAITgt);
  if (!R || !R.has || DOWN.has(R.s.anim)) { coopAITgt = null; coopAITgtT = 0; return; }
  const v = R.s.veh; P.x = R.s.x; P.z = R.s.z; P.y = v ? v.y : R.s.y; P.reach = v && VT[v.t] ? VT[v.t].hw + 1.1 : 1.4;
}
function coopAISnapshot() {
  const nishi = [], dg = [];
  for (const e of enemies) { const a = ai.agent(e.aid); if (a) nishi.push([e.aid, e.x, e.y, e.z, a.yaw, a.anim, Math.max(0, e.hp), e.v, a.fade]); }
  for (const d of dogs) { const a = ai.agent(d.aid); if (a) dg.push([d.aid, a.x, a.y, a.z, a.yaw, d.anim || a.anim || 'Idle', d.coat || 0]); }
  return { nishi, dogs: dg, bots: botsSnapshot(), tgt: coopAITgt };
}
function coopHit(m) { // a teammate's bat or bumper on one of our Nishi
  if (!net.isHost) return;
  const e = enemyOf(m.nishi); if (!e || e.hp <= 0) return;
  e.hp -= Math.max(0, +m.dmg || 0);
  if (e.hp <= 0) { e.hp = 0; ai.kill(e.aid); e.ch?.once('Death'); nishiSound(e, 'death'); return; }
  struck(e.ch);
  const R = remotes.get(m.from);
  if (R && R.has) { const dx = e.x - R.s.x, dz = e.z - R.s.z, d = Math.hypot(dx, dz) || 1; ai.nudge(e.aid, dx / d * 2.2, dz / d * 2.2); }
}
// ---- the AI: everyone else draws the host's Nishi, hits them (the host applies it) and takes their blows
function coopEnemies() { return coop() && !net.isHost ? [...rNishi.values()] : enemies; }
function coopSwing(fx, fz, mult = 1) {
  const n = performance.now();
  for (const r of rNishi.values()) {
    if (r.hpPred <= 0) continue;
    const dx = r.x - player.x, dz = r.z - player.z, d = Math.hypot(dx, dz);
    if (d < 2.7 && (dx * fx + dz * fz) / (d || 1) > 0.45) {
      const dmg = (game.bat + (perk('cricketer') ? 1 : 0)) * mult; net.hit(r.id, dmg); sfx('hit'); r.hpPred -= dmg; r.predT = n; if (r.hpPred > 0) struck(r.ch);
      if (r.hpPred <= 0) { game.kills++; if (r.v === 'petni') petniKilled++; r.ch?.once('Death'); say(t((NISHI_KIND[r.v] || NISHI_KIND.nishi).killed)); if (Math.random() < (r.v === 'daanob' ? 1 : .5)) { inv.scrap++; renderInv(); } }
    }
  }
}
function coopNishiBlow(r, yaw) { // the host's Nishi lands a blow: does it reach me?
  if (game.downed || game.dead) return;
  const v = player.veh, T = NISHI_TYPES[r.v] || NISHI_TYPES.nishi, K = NISHI_KIND[r.v] || NISHI_KIND.nishi;
  const dx = player.x - r.x, dz = player.z - r.z, d = Math.hypot(dx, dz), reach = T.reach + (v ? VT[v.t].hw + 1.1 - 1.4 : 0) + 0.45;
  const facing = d < 0.3 || (Math.sin(yaw) * dx + Math.cos(yaw) * dz) / d > 0.5;
  if (r.v === 'daanob') nishiSound(r, 'slam');
  if (d < reach && facing && Math.abs((v ? v.y || 0 : player.y) - r.y) < 2.5) { S.hp -= K.dmg * (v ? VT[v.t].protect : 1); hurtT = r.v === 'daanob' ? 0.8 : 0.5; sfx('hurt'); }
}
function coopRenderNishi(now, dt) {
  const v = player.veh, D = drive;
  for (const [id, e] of net.ai.nishi) {
    let r = rNishi.get(id);
    if (!r) {
      const kind = NISHI_KIND[e.v] ? e.v : 'nishi', nc = charOK ? makeNishi(kind) : null, g = nc ? nc.root : new THREE.Group();
      if (nc) nc.play('Float', 0, rand(0.85, 1.15) * (kind === 'chaya' ? 1.2 : 1));
      else { const e1 = new THREE.Mesh(eyeGeo, eyeMat), e2 = new THREE.Mesh(eyeGeo, eyeMat); e1.position.set(-0.1, 1.75, 0.3); e2.position.set(0.1, 1.75, 0.3); g.add(new THREE.Mesh(eGeo, eMat), e1, e2); }
      scene.add(g); r = { id, g, ch: nc, v: kind, x: 0, y: 0, z: 0, s: {}, ph: Math.random() * 6, anim: 'Float', hpPred: e.hp, predT: 0, hitT: 0, dmgAt: 0 }; rNishi.set(id, r);
    }
    const s = e.buf.sample(now, r.s); if (!s) continue;
    r.x = s.x; r.y = s.y; r.z = s.z;
    const dist = Math.hypot(player.x - r.x, player.z - r.z);
    if (NISHI_KIND[r.v].hint && !nishiHinted.has(r.v) && r.v !== 'petni' && dist < 80) { nishiHinted.add(r.v); say(t(NISHI_KIND[r.v].hint)); }
    if (e.hp < r.hpPred && e.hp > 0) struck(r.ch); if (now - r.predT > 1500 || e.hp < r.hpPred) r.hpPred = e.hp;
    if (e.anim !== r.anim) {
      if (e.anim === 'Attack') { r.ch?.once('Attack'); nishiSound(r, 'start'); r.dmgAt = now + (NISHI_TYPES[r.v]?.windup || 0) * 1000 + 60; if (Math.hypot(r.x - player.x, r.z - player.z) < 14) scape.stinger(); }
      else if (e.anim === 'Wail') { if (r.ch?.hasClip('Wail')) r.ch.play('Wail', 0.25); nishiSound(r, 'wail'); if (!nishiHinted.has('petni')) { nishiHinted.add('petni'); say(t(NISHI_KIND.petni.hint)); } }
      else if (e.anim === 'Death') { r.ch?.once('Death'); nishiSound(r, 'death'); }
      else if (e.anim === 'Float' && r.ch?.current() === 'Wail') r.ch.play('Float', 0.4);
      r.anim = e.anim;
    }
    if (r.dmgAt && now >= r.dmgAt) { r.dmgAt = 0; coopNishiBlow(r, s.yaw); }
    r.g.scale.setScalar(Math.max(0.01, e.fade));
    if (r.ch) { if (r.v === 'chaya') r.ch.setOpacity((0.45 + 0.2 * Math.sin(r.ph * 3.1) * Math.sin(r.ph * 7.3) + (Math.random() < 0.04 ? -0.3 : 0)) * e.fade); if (dist < 120) r.ch.update(dt); }
    r.ph += dt * (r.v === 'daanob' ? 1.6 : 3);
    r.g.position.set(r.x, r.y + (r.ch?.walker ? 0 : Math.sin(r.ph) * (r.v === 'daanob' ? 0.04 : 0.12) + 0.1) + (r.y < 1 ? weather.flood * 0.5 : 0), r.z); r.g.rotation.y = s.yaw;
    r.hitT -= dt; // running one down
    if (r.hpPred > 0 && r.hitT <= 0 && v && D && Math.abs(D.speed) > 4 && dist < VT[v.t].hl + 0.6 && Math.abs(r.y - (v.y || 0)) < 2) {
      sfx('crash'); r.hitT = 1; const dmg = r.v === 'daanob' ? Math.floor(Math.abs(D.speed) / 2) : r.hpPred;
      net.hit(r.id, dmg); r.hpPred -= dmg; r.predT = now;
      if (r.hpPred <= 0) { game.kills++; if (r.v === 'petni') petniKilled++; r.ch?.once('Death'); say(t(NISHI_KIND[r.v].run)); }
    }
  }
  for (const [id, r] of rNishi) if (!net.ai.nishi.has(id)) { scene.remove(r.g); rNishi.delete(id); }
}
function coopRenderDogs(now, dt) {
  for (const [id, e] of net.ai.dogs) {
    let r = rDogs.get(id);
    if (!r) {
      const { g, ch } = makeStray(e.coat);
      scene.add(g); r = { id, g, ch, s: {}, anim: 'Idle', px: 0, pz: 0, sp: 0 }; rDogs.set(id, r);
    }
    const s = e.buf.sample(now, r.s); if (!s) continue;
    const d = Math.hypot(s.x - player.x, s.z - player.z);
    r.sp += (Math.min(10, Math.hypot(s.x - r.px, s.z - r.pz) / Math.max(dt, 1e-3)) - r.sp) * Math.min(1, dt * 5); r.px = s.x; r.pz = s.z;
    r.g.position.set(s.x, s.y, s.z); r.g.rotation.y = s.yaw;
    if (e.anim === 'Bark' && r.anim !== 'Bark' && AC) { const k = clamp(1 - d / 45, 0.12, 1), lo = rand(0.9, 1.15); if (!playSnd('dog_bark', 0.75 * k, lo)) for (const dl of [0, 0.17]) { tone(190 * lo, 105 * lo, 0.09, 'square', 0.1 * k, dl); noiseBurst(0.07, 800, 0.22 * k, dl); } }
    r.anim = e.anim;
    if (r.ch && d < 90) { const p = e.anim; r.ch.play(p, 0.3, p === 'Walk' ? clamp(r.sp / 1.4, 0.6, 1.4) : p === 'Trot' ? clamp(r.sp / 3, 0.7, 1.4) : p === 'Run' ? clamp(r.sp / 6, 0.7, 1.3) : 1); r.ch.update(dt); }
  }
  for (const [id, r] of rDogs) if (!net.ai.dogs.has(id)) { scene.remove(r.g); rDogs.delete(id); }
}

// ---- remote players and the vehicles they drive
function remoteAdd(p) {
  const made = makePerson(p.look, p.name, pick('teammate', 'সঙ্গী')), root = made.root, ud = root.userData;
  ud.bang.visible = ud.ask.visible = false;
  const spk = new THREE.Sprite(spkMat); spk.scale.set(0.42, 0.42, 1); spk.position.y = 2.9; spk.renderOrder = 11; spk.visible = false; root.add(spk);
  root.visible = false; scene.add(root);
  const ids = [...net.players.keys()].sort((a, b) => a - b);
  giveBat(made.ch); const R = { id: p.id, name: p.name, root, ch: made.ch, tag: ud.tag, spk, s: {}, has: false, anim: '', veh: null, px: 0, pz: 0, spd: 0, sub: null, bodyOn: true, ph: 0, col: PCOL[Math.max(0, ids.indexOf(p.id)) % PCOL.length] };
  remotes.set(p.id, R); return R;
}
function remoteDrop(id) {
  const R = remotes.get(id); if (!R) return;
  if (R.veh) remoteVehRelease(R);
  R.root.parent?.remove(R.root); remotes.delete(id);
}
function remoteBody(R, on) {
  if (R.bodyOn === on) return; R.bodyOn = on;
  const ud = R.root.userData;
  for (const c of R.root.children) if (c !== R.tag && c !== R.spk && c !== ud.bang && c !== ud.ask) c.visible = on;
}
// Vehicle ids match across clients because the parking pass is seeded and reads only base.json (wr() never sees
// which building tiles happen to be loaded). Still, a vehicle is linked only if the id, the type and the position
// agree; otherwise the nearest parked one of that type is used, and failing that a free-standing copy is drawn.
function remoteVeh(R, sv, dt) {
  const key = sv.id + ':' + sv.t;
  if (R.veh && R.veh.key !== key) remoteVehRelease(R);
  if (!R.veh) {
    let v = veh[sv.id];
    const ok = w => w && w.t === sv.t && w !== player.veh && !(w.driven && w.remoteBy !== R.id) && !VT[w.t].static;
    if (!(ok(v) && Math.hypot(v.x - sv.x, v.z - sv.z) < 40)) {
      v = null; let bd = 12;
      gQuery(vehGrid, sv.x, sv.z, 12, i => { const w = veh[i]; if (!ok(w)) return; const d = Math.hypot(w.x - sv.x, w.z - sv.z); if (d < bd) { bd = d; v = w; } });
    }
    if (v) { gDel(vehGrid, v.id, v.x, v.z); v.driven = true; v.remoteBy = R.id; v.moved = true; if (physParked.delete(v.id)) phys.removeParked(v.id); vehDirty = true; }
    const m = makeDriven(v || { id: -1, t: sv.t, x: sv.x, z: sv.z, a: sv.a, color: sv.t === 'sedan' ? 0xf2f2ef : sv.t === 'cng' ? 0x2f8f3a : sv.t === 'bus' ? 0xb8322a : 0x19a7a0 });
    m.interior.visible = true;
    R.veh = { key, v, m };
  }
  const { v, m } = R.veh;
  m.g.position.set(sv.x, sv.y || 0, sv.z); m.g.quaternion.setFromEuler(_eu.set(sv.roll || 0, sv.a, sv.pitch || 0, 'YZX'));
  for (const w of m.wheels) { w.spin.rotation.z -= (sv.speed || 0) * dt / 0.32 * w.flip; }
  if (m.rig) { m.rig.roll((sv.speed || 0) * dt); m.rig.update(dt); }
  for (const tl of m.tails) tl.material.color.setHex(sv.lights ? 0x9a0a0a : 0x400000);
  if (m.headMesh) m.headMesh.material.color.setHex(sv.lights ? 0xfff4d6 : 0x8e969c);
  if (v) { v.x = sv.x; v.y = sv.y || 0; v.z = sv.z; v.a = sv.a; }
}
function remoteVehRelease(R) {
  const { v, m } = R.veh; R.veh = null; if (lampAt.g && (lampAt.g === m.g || lampAt.g === m.dash?.group)) dropLamp();
  if (R.root.parent === m.g) scene.add(R.root);
  scene.remove(m.g); m.g.traverse(o => { if (o.material && o.material.userData && o !== R.root) o.material.userData.gone = true; });
  if (v) { v.driven = false; v.remoteBy = null; v.pitch = v.roll = 0; v.checked = true; v.blocked = false; gAdd(vehGrid, v.id, v.x, v.z); vehDirty = true; } // parked where they left it
}
function remoteUpdate(R, now, dt) {
  const s = net.sample(R.id, now, R.s);
  if (!s) { R.root.visible = false; R.has = false; return; }
  R.has = true;
  const sv = s.veh && VT[s.veh.t] && !VT[s.veh.t].static ? s.veh : null;
  if (sv) remoteVeh(R, sv, dt); else if (R.veh) remoteVehRelease(R);
  // a passenger: in a seat of my vehicle or of another teammate's
  const rr = !sv && s.ride ? parseRide(s.ride) : null; let seatG = null, seatO = null, seatT = '';
  if (rr) {
    if (rr.d === net.id) { if (player.veh && drive) { seatG = drive.g; seatT = player.veh.t; } }
    else { const D = remotes.get(rr.d); if (D && D.veh && D.has && D.s.veh) { seatG = D.veh.m.g; seatT = D.s.veh.t; } }
    seatO = seatG && SEATS[seatT] ? SEATS[seatT][rr.seat] : null;
  }
  if (R.veh) {
    const g = R.veh.m.g; if (R.root.parent !== g) g.add(R.root);
    const o = SEATS[sv.t][0]; R.root.position.set(o[0], o[1], o[2]);
    R.root.rotation.set(0, Math.PI / 2, 0); remoteBody(R, sv.t !== 'sedan' || !!MOD.sedan.fromGLB); // the built-in sedan's glass is opaque
  } else if (seatO) {
    if (R.root.parent !== seatG) seatG.add(R.root);
    R.root.position.set(seatO[0], seatO[1], seatO[2]); R.root.rotation.set(0, Math.PI / 2, 0); remoteBody(R, seatT !== 'sedan' || !!MOD.sedan.fromGLB);
  } else {
    if (R.root.parent !== scene) scene.add(R.root);
    R.root.position.set(s.x, s.y, s.z); R.root.rotation.set(0, s.yaw + Math.PI, 0); remoteBody(R, true);
  }
  const d = Math.hypot(s.x - player.x, s.z - player.z);
  R.root.visible = d < 700;
  const sp = Math.hypot(s.x - R.px, s.z - R.pz) / Math.max(dt, 1e-3); R.px = s.x; R.pz = s.z; R.spd += (Math.min(sp, 25) - R.spd) * Math.min(1, dt * 6);
  const anim = s.anim;
  if (R.ch) {
    const L = R.L || (R.L = { spd: 0, lx: s.x, lz: s.z }), C = R.ch, one = C.info ? isOnce(C, anim) : anim === 'Swing' || anim === 'Death';
    if (anim !== R.anim) {
      if (!C.has(anim) && isOnce({ info: playerChar?.info }, anim)) { /* (a body without the owner's clips) */ }
      else if (one) { if (L.spd > 0.6 && C.info && !DOWN.has(anim) && anim !== 'JumpStart') C.act(anim); else C.once(anim, 0.1, anim in NEXT ? { then: NEXT[anim] } : {}); }
      else C.endAct?.(); R.anim = anim;
    }
    if (!R.veh && !seatO && (one ? !DOWN.has(anim) && !anim.startsWith('Bench') : ['Idle', 'Run', 'Walk', 'Sneak', 'Fall'].includes(anim))) { // on foot: the same directional clips as the local player
      const lo = locomote(C, L, s.x, s.z, s.yaw, dt, anim === 'Walk' && R.spd < 2.5, false, anim === 'Sneak');
      const all = whole(C, L.spd > 0.45); if (!all) { if (anim === 'Fall') C.play('Fall', 0.18); else if (anim === 'Sneak' && lo.clip === 'Idle') C.play('Sneak', 0.2, 0); else C.play(lo.clip, 0.2, lo.ts); }
      C.twist = all ? 0 : clamp(lo.off, -1.1, 1.1); R.root.rotation.y = s.yaw + Math.PI - lo.off;
    } else {
      C.twist = 0; L.lx = s.x; L.lz = s.z; L.spd = 0;
      if (!one && !C.busy()) C.play(anim, 0.2, anim === 'Pedal' ? clamp(Math.abs(sv ? sv.speed : 0) / 4, 0.05, 1.6) : 1);
    }
    if (d < 150) {
      R.ch.update(dt); if (R.ch.bat) { const armed = R.s.bat !== 0; wearBat(R.ch, armed); R.ch.bat.visible = !R.veh && !seatO && (!armed || batInHand(R.ch)); }
      if (R.veh) { if (R.ch.seatFor !== R.veh.m) { seatIK.attach(R.ch, R.veh.m, sv.t); R.ch.seatFor = R.veh.m; } seatIK.apply(R.ch); } // a teammate at the wheel: hands and feet as the local driver's (seatik.js)
      else if (R.ch.seatFor) { seatIK.detach(R.ch); R.ch.seatFor = null; }
    }
  } else { R.ph += dt * 7; animatePerson(R.root, R.ph, anim === 'Run' || anim === 'Walk' ? 0.8 : 0); }
  const sub = DOWN.has(anim) ? pick('down: help!', 'পড়ে গেছে: সাহায্য!') : pick('teammate', 'সঙ্গী');
  if (sub !== R.sub) { R.sub = sub; drawLabel(R.tag, R.name, sub); }
  R.tag.visible = d > 2.5;
  R.spk.visible = vchat.speaking(R.id);
  // a far tag stays readable: grow with distance like the pin markers
  const sc = clamp(d / 25, 1, 4); R.tag.scale.set(2.6 * sc, 0.65 * sc, 1); R.tag.position.y = 2.35 + (sc - 1) * 0.4; R.spk.position.y = R.tag.position.y + 0.55 * sc;
}
function coopMapPlayers() {
  const out = [];
  for (const R of remotes.values()) if (R.has) { const s = R.s, v = s.veh; out.push({ x: s.x, z: s.z, name: R.name, color: R.col, down: DOWN.has(s.anim), dir: v ? { x: Math.cos(v.a), z: -Math.sin(v.a) } : { x: -Math.sin(s.yaw), z: -Math.cos(s.yaw) } }); }
  return out;
}

// ---- downed, back up, all down
function coopDown() {
  if (game.downed || game.dead) return;
  if (storyDeath()) return;
  game.downed = true; coopDownT = 10; metro.cancelRide();
  if (player.veh && drive) { drive.speed = 0; exitVehicle(); }
  if (ride) leaveRide(false); giveClose();
  benchSit = null; exitAnim = null; reviveT = 0; playerChar?.once('Death', 0.1, playerChar.has('Downed') ? { then: 'Downed' } : {}); sfx('die');
  say(pick('You are down! A teammate has 10 seconds… you will get back up beside them.', 'আপনি পড়ে গেছেন! ১০ সেকেন্ড পরে কোনো সঙ্গীর পাশে আবার উঠে দাঁড়াবেন।'));
}
const standUp = () => { if (!playerChar) return; if (!playerChar.has('GetUp') || !playerChar.once('GetUp', 0.05, { speed: 1.35, then: 'Idle' })) playerChar.play('Idle', 0.1); };
let reviveT = 0; // s a teammate has been kneeling by me (their clip Revive): at 2 s I am up again, where I fell
const downMate = r => { let m = null, bd = r; for (const R of remotes.values()) if (R.has && !R.s.veh && DOWN.has(R.s.anim)) { const d = Math.hypot(R.s.x - player.x, R.s.z - player.z); if (d < bd && Math.abs(R.s.y - player.y) < 1.5) { bd = d; m = R; } } return m; };
function coopRevived() { game.downed = false; netUI.downed(null); Object.assign(S, { hp: 50, food: Math.max(S.food, 40), water: Math.max(S.water, 40), stam: 100 }); standUp(); hurtT = 0; reviveT = 0; say(pick('Your teammate helps you up.', 'সঙ্গী আপনাকে টেনে তুললেন।')); }
function coopAlive() { const a = []; for (const R of remotes.values()) if (R.has && !DOWN.has(R.s.anim)) a.push(R); return a; }
function coopRespawn(fresh) {
  let at = null;
  if (!fresh) { let bd = Infinity; for (const R of coopAlive()) { const d = Math.hypot(R.s.x - player.x, R.s.z - player.z); if (d < bd) { bd = d; at = { x: R.s.x + 1.4, z: R.s.z + 1.2, y: R.s.veh ? R.s.veh.y || 0 : R.s.y }; } } }
  if (!at) at = { x: spawn.x, z: spawn.z, y: 0 };
  const fp = at.y > 3 ? at : (freeSpot(at.x, at.z, 0.5) || at);
  placePlayer(fp.x, groundAt(fp.x, fp.z, at.y), fp.z);
  game.downed = false; game.dead = false; $('dead').style.display = 'none'; netUI.downed(null);
  Object.assign(S, { hp: fresh ? 100 : 50, food: Math.max(S.food, fresh ? 85 : 40), water: Math.max(S.water, fresh ? 80 : 40), stam: 100 });
  standUp(); hurtT = 0;
  if (fresh) { game.paused = false; tryLock(); }
  say(fresh ? pick('Back on your feet at Rahim Chacha\'s tea stall.', 'রহিম চাচার চায়ের দোকানে আবার উঠে দাঁড়ালেন।') : pick('Back on your feet. Stay close to your team.', 'আবার উঠে দাঁড়ালেন। দলের কাছাকাছি থাকুন।'));
}
function coopAllDown() {
  game.downed = false; game.dead = true; netUI.downed(null); document.exitPointerLock?.();
  $('deadT').textContent = pick('Everyone is down', 'সবাই পড়ে গেছে');
  $('deadS').textContent = t('You survived until day {d}, broke {k} Nishi and helped {q} of 5 survivors.', { d: game.day, k: game.kills, q: game.q }) + ' ' + pick('The room keeps going: try again to get back up at Rahim Chacha\'s tea stall.', 'রুম চলতেই থাকবে: আবার চেষ্টা করলে রহিম চাচার চায়ের দোকানে উঠে দাঁড়াবেন।');
  $('dead').classList.remove('ending'); againLabel(false);
  $('dead').style.display = 'grid';
}

// ---- every frame while in a room (also while paused: the room does not wait)
// ---- bot friends (co-op lobby: the host fills an empty character with a bot). The room keeps which ones as the story
// flag `bots` (a bitmask, like `cast`). The host runs them: each follows the nearest player, rides along (out of sight)
// while that player is in a vehicle or a train, comes back beside them on foot, and hits the Nishi close by. They
// cannot be hurt. Their story lines play (their character is in the game); their story jobs are the players'.
const BOT_BIT = { asif: 1, saadad: 2, shihab: 4, mueen: 8, nowshad: 16 };
let roomBotMask = 0;
const botRoles = () => ROLES.filter(r => roomBotMask & BOT_BIT[r]);
const botName = r => pick(CAST[r].name[0], CAST[r].name[1]) + pick(' (bot)', ' (বট)');
function setRoomBots(mask) { roomBotMask = mask; if (coop() && net.isHost) net.flags({ bots: mask }); lobbyRender(); }
net.on('room', m => { const b = m.story && m.story.flags && m.story.flags.bots; roomBotMask = b | 0; lobbyRender(); });
net.on('flags', m => { if (m.flags && 'bots' in m.flags) { roomBotMask = m.flags.bots | 0; lobbyRender(); } });
net.on('joined', p => { if (net.isHost && p && BOT_BIT[p.role] && roomBotMask & BOT_BIT[p.role]) setRoomBots(roomBotMask & ~BOT_BIT[p.role]); }); // a friend takes the bot's place
const bots = new Map(); // role -> { role, root, ch, aid, x, y, z, yaw, anim, shown, atk, gT, waitT }
function botModel(role) {
  const made = makePerson(personOpts(presetChar(role)), botName(role), ''); if (made.root.userData.bang) made.root.userData.bang.visible = made.root.userData.ask.visible = false;
  giveBat(made.ch); scene.add(made.root); return made;
}
function botDrop(b) { if (b.aid != null) ai.removeAgent(b.aid); b.aid = null; if (b.root) scene.remove(b.root); }
function botsClear() { for (const b of bots.values()) botDrop(b); bots.clear(); }
function botPlace(b, L) { // beside the player it follows, on free ground
  if (b.aid != null) ai.removeAgent(b.aid);
  const k = ROLES.indexOf(b.role), a = L.yaw + Math.PI + (k - 2) * 0.5, p = freeSpot(L.x + Math.sin(a) * 2.2, L.z + Math.cos(a) * 2.2, 0.45) || { x: L.x, z: L.z };
  b.aid = ai.addAgent('ally', { x: p.x, y: L.y || 0, z: p.z }); b.x = p.x; b.z = p.z; b.y = L.y || 0; b.waitT = 0;
}
function botLeaders() { // the players a bot may follow: me and my teammates, where they are and whether they are riding
  const out = [{ x: player.x, y: player.y, z: player.z, yaw: player.yaw, riding: !!(player.veh || ride || seatIn || metro.riding()) || game.dead }];
  for (const R of remotes.values()) if (R.has) out.push({ x: R.s.x, y: R.s.y, z: R.s.z, yaw: R.s.yaw || 0, riding: !!(R.s.veh || R.s.ride) || R.s.anim === 'Sit' });
  return out;
}
function botsHost(dt) { // the host: bots in and out, following, fighting
  const want = coopReady && game.story ? botRoles() : [];
  for (const [r, b] of bots) if (!want.includes(r)) { botDrop(b); bots.delete(r); }
  const Ls = botLeaders();
  for (const r of want) {
    let b = bots.get(r);
    if (!b) { const m = botModel(r); bots.set(r, b = { role: r, root: m.root, ch: m.ch, aid: null, x: player.x, y: player.y, z: player.z, yaw: 0, anim: 'Idle', shown: 0, atk: 0, gT: 0, waitT: 0 }); }
    let L = Ls[0], dl = 1e9; for (const q of Ls) { const d = Math.hypot(q.x - b.x, q.z - b.z); if (d < dl) { dl = d; L = q; } }
    if (L.riding) { if (b.aid != null) { ai.removeAgent(b.aid); b.aid = null; } b.x = L.x; b.y = L.y; b.z = L.z; b.shown = 0; b.anim = 'Sit'; continue; } // aboard with them
    if (b.aid == null || dl > 70) botPlace(b, L);
    const a = ai.agent(b.aid); if (!a) { b.aid = null; continue; }
    b.waitT = a.state === 'wait' ? b.waitT + dt : 0; // no walkable ground here (the tunnel, a deck): out of sight until there is
    b.x = a.x; b.y = a.y; b.z = a.z; b.yaw = a.yaw; b.shown = b.waitT < 1.5 ? 1 : 0;
    b.atk -= dt; b.gT -= dt;
    let foe = null, fd = 9; // the nearest Nishi near the bot (and not far from its player)
    for (const e of enemies) { if (e.hp <= 0) continue; const d = Math.hypot(e.x - b.x, e.z - b.z); if (d < fd && Math.hypot(e.x - L.x, e.z - L.z) < 30) { fd = d; foe = e; } }
    if (foe) {
      if (fd > 1.8) { if (b.gT <= 0) { b.gT = 0.25; ai.setGoal(b.aid, foe.x, foe.z); } }
      else { ai.setGoal(b.aid, null); b.yaw = Math.atan2(foe.x - b.x, foe.z - b.z);
        if (b.atk <= 0) { b.atk = 1.0; b.n = !b.n; b.ch?.once(b.n && b.ch.has('Swing2') ? 'Swing2' : 'Swing'); foe.hp -= 1; if (Math.hypot(b.x - player.x, b.z - player.z) < 25) sfx('hit');
          if (foe.hp <= 0) { foe.hp = 0; ai.kill(foe.aid); foe.ch?.once('Death'); nishiSound(foe, 'death'); }
          else { struck(foe.ch); const dx = foe.x - b.x, dz = foe.z - b.z, d = Math.hypot(dx, dz) || 1; ai.nudge(foe.aid, dx / d * 2.2, dz / d * 2.2); } } }
    } else if (b.gT <= 0) { b.gT = 0.35; // a step behind its player
      if (dl > 4.5) { const k = ROLES.indexOf(r), an = L.yaw + Math.PI + (k - 2) * 0.45; ai.setGoal(b.aid, L.x + Math.sin(an) * 2.4, L.z + Math.cos(an) * 2.4); } else if (dl < 2.8) ai.setGoal(b.aid, null); // (a little slack: no jogging on the spot)
    }
    { const c = b.ch?.current(); b.anim = b.ch?.busy() && (c === 'Swing' || c === 'Swing2') ? c : a.anim === 'Idle' && foe && b.ch?.has('BatIdle') ? 'BatIdle' : a.anim === 'Idle' && speaks(b.role) ? 'Talk' : a.anim; }
  }
}
const rBots = new Map(); // a teammate's view of the host's bots: role -> { root, ch }
function botsRender(dt) {
  const now = performance.now(), seen = new Set();
  const show = (r, s, anim, shown) => {
    let v = net.isHost ? bots.get(r) : rBots.get(r);
    if (!v) { const m = botModel(r); rBots.set(r, v = { root: m.root, ch: m.ch }); }
    v.root.visible = !!shown; if (!shown) return;
    v.root.position.set(s.x, s.y, s.z); v.root.rotation.y = s.yaw;
    if (v.root.userData.tag) v.root.userData.tag.visible = Math.hypot(s.x - player.x, s.z - player.z) > 4; // (up close the name would fill the screen)
    if (v.ch) { const lo = locomote(v.ch, v.L ||= { spd: 0, lx: s.x, lz: s.z }, s.x, s.z, s.yaw - Math.PI, dt), all = whole(v.ch, v.L.spd > 0.45); if (v.ch.bat) v.ch.bat.visible = batInHand(v.ch); if (anim === 'Sit') v.ch.play('Sit', 0.2); else if (!all) v.ch.play(lo.clip === 'Idle' && anim !== 'Run' && anim !== 'Walk' && !anim.startsWith('Swing') ? anim : lo.clip, 0.25, lo.ts); v.ch.twist = 0; if (Math.hypot(s.x - player.x, s.z - player.z) < 90) v.ch.update(dt); }
  };
  if (net.isHost) { for (const b of bots.values()) show(b.role, b, b.anim, b.shown); return; }
  for (const [r, e] of net.ai.bots) { const s = e.buf.sample(now); if (!s) continue; seen.add(r); { const B = rBots.get(r); if (B?.ch && e.anim !== B.seen && (e.anim === 'Swing' || e.anim === 'Swing2')) B.ch.once(B.ch.has(e.anim) ? e.anim : 'Swing'); if (B) B.seen = e.anim; } show(r, s, e.anim, e.shown); }
  for (const [r, v] of rBots) if (!seen.has(r)) { scene.remove(v.root); rBots.delete(r); }
}
function botsFrame(dt) { if (net.isHost) { for (const v of rBots.values()) scene.remove(v.root); rBots.clear(); botsHost(dt); } botsRender(dt); }
const botsSnapshot = () => [...bots.values()].map(b => [b.role, b.x, b.y, b.z, b.yaw, b.anim, b.shown]);
function coopFrame(dt) {
  const now = performance.now();
  { // my pose (net.sendPose keeps it to 15 Hz)
    const v = player.veh, P = coopPose;
    const now1 = playerChar?.info && !v ? playerChar.doing() : '';
    P.anim = game.downed || game.dead ? (now1 === 'Downed' ? 'Downed' : 'Death') : SOLO.has(now1) ? now1 : v ? (PEDAL.has(v.t) ? 'Pedal' : 'Sit') : swingT > 0.15 ? 'Swing' : myMove.moving ? (player.y < 1 && (lakeAt(player.x, player.z, player.y) || weather.flood > 0.3) ? 'Walk' : 'Run') : 'Idle';
    P.x = player.x; P.y = player.y; P.z = player.z; P.yaw = player.yaw; P.pitch = player.pitch; P.veh = null; P.ride = null; P.bat = game.armed ? 1 : 0;
    if (ride && !game.downed && !game.dead) { P.anim = RIDER(playerChar || {}); P.ride = ride.id + ':' + ride.seat; }
    else if (benchSit && !game.downed && !game.dead) { if (!SOLO.has(P.anim)) P.anim = 'Sit'; P.yaw = benchSit.face - Math.PI; }
    else if (seatIn && !game.downed && !game.dead) { P.anim = RIDER(playerChar || {}); P.ride = 'v' + seatIn.v.id + ':' + seatIn.seat; P.yaw = seatIn.v.a - Math.PI / 2; }
    if (v && drive) { const q = drive.pv.pose(); P.veh = { id: v.id, t: v.t, x: q.x, y: q.y, z: q.z, a: q.a, pitch: q.pitch, roll: q.roll, speed: drive.speed, lights: drive.lightsOn }; }
    net.sendPose(P);
  }
  if (net.isHost && now - coopAISend > 95) { coopAISend = now; net.sendAI(coopAISnapshot()); }
  for (const [id, p] of net.players) remoteUpdate(remotes.get(id) || remoteAdd(p), now, dt);
  for (const id of [...remotes.keys()]) if (!net.players.has(id)) remoteDrop(id);
  if (ride) updateRide(dt);
  if (seatIn) seatToRide(); // a teammate started driving the vehicle I sit in: ride with them
  if (giveR && (!remotes.has(giveR.id) || !giveR.has || Math.hypot(giveR.s.x - player.x, giveR.s.z - player.z) > 6)) giveClose();
  if (!net.isHost) { coopRenderNishi(now, dt); coopRenderDogs(now, dt); }
  botsFrame(dt);
  if (game.downed && !game.dead && !storyDead) { // (a story death waits for the azan instead: storyDeadUpdate)
    const by = [...remotes.values()].some(R => R.has && R.s.anim === 'Revive' && Math.hypot(R.s.x - player.x, R.s.z - player.z) < 2.6);
    reviveT = by ? reviveT + dt : 0; if (!by) coopDownT -= dt;
    const alive = coopAlive();
    if (reviveT > 2) coopRevived();
    else if (!alive.length && coopDownT < 9.4) coopAllDown();
    else if (coopDownT <= 0) coopRespawn(false);
    else {
      let nm = '', bd = Infinity; for (const R of alive) { const d = Math.hypot(R.s.x - player.x, R.s.z - player.z); if (d < bd) { bd = d; nm = R.name; } }
      netUI.downed(pick('You are down', 'আপনি পড়ে গেছেন'), tpl(pick('Back up beside {n} in {s} s', '{s} সেকেন্ডে {n}-এর পাশে উঠে দাঁড়াবেন'), { n: nm || '…', s: digits(Math.max(1, Math.ceil(coopDownT))) }));
    }
  }
  vchat.update(camera);
  if ((coopUIT -= dt) <= 0) {
    coopUIT = 0.25; const ms = net.rttMs;
    netUI.chip(tpl(pick('Room {c} · {n} players{ms}{h}', 'রুম {c} · {n} জন{ms}{h}'), { c: net.code || '', n: digits(net.players.size + 1), ms: ms ? ' · ' + digits(ms) + ' ms' : '', h: net.isHost ? pick(' · host', ' · হোস্ট') : '' }), vchat.talking);
  }
  if ((coopSpkT -= dt) <= 0) { coopSpkT = 0.15; const m = new Map([[net.id, vchat.talking && vchat.localLevel > 0.02]]); for (const id of net.players.keys()) m.set(id, vchat.speaking(id)); netUI.speaking(m); }
}
// ---- passenger seats: a car seats the driver and 4 (one beside, three behind), a CNG the driver and 3, a rickshaw its
// rider and 2 (co-op teammates)
// Seat 0 is the driver's (drawn as above). A passenger sends 'driverId:seat' in its pose and every client draws it in
// that seat of the driver's vehicle. Seats go first come; two players taking the same seat in the same instant both sit
// there until one gets out (rare and harmless). Offsets: vehicle space, +x forward, +z the driver's side, feet height.
const SEATS = {
  sedan: MOD.sedan.fromGLB ? [[-0.12, -0.04, 0.37], [-0.2, -0.04, -0.37], [-1.02, -0.04, 0.45], [-1.02, -0.04, 0], [-1.02, -0.04, -0.45]] // driver, front passenger, three on the back seat
    : [[-0.15, 0.35, 0.36], [-0.15, 0.35, -0.36], [-1.05, 0.35, 0.36], [-1.05, 0.35, -0.36]],
  cng: MOD.cng.fromGLB ? [[0.23, 0.22, 0], [-0.52, 0.24, 0.38], [-0.52, 0.24, 0], [-0.52, 0.24, -0.38]] // the model's driver seat and rear bench (cushions at 0.73 and 0.75 m)
    : [[0.4, 0.4, 0], [-0.72, 0.4, 0.38], [-0.72, 0.4, 0], [-0.72, 0.4, -0.38]],
  rick: [[0.15, 0.03, 0], [-0.8, 0.47, 0.27], [-0.8, 0.47, -0.27]],
  ...Object.fromEntries(['leguna', 'moto', 'van'].filter(t => MOD[t]?.seats).map(t => [t, MOD[t].seats])), // the rigs' own seats (driver first)
  bus: MOD.bus.seats || [[4.45, 0.94, 0.68], [3.55, 0.89, -0.93], [3.55, 0.89, -0.47], [3.55, 0.89, 0.47], [3.55, 0.89, 0.93], [2.83, 0.89, -0.93], [2.83, 0.89, -0.47], [2.83, 0.89, 0.47], [2.83, 0.89, 0.93]], // the driver and 8 teammates in the front rows (make_bus.py)
};
let ride = null; // a passenger: { id: the driver's player id, seat, t: vehicle type, lost: seconds without their vehicle }
const parseRide = s => { const i = s.indexOf(':'), seat = +s.slice(i + 1); return s[0] === 'v' ? { v: +s.slice(1, i), d: null, seat } : { d: +s.slice(0, i), seat }; }; // 'driverId:seat', or 'v<vehicle id>:seat' in a parked vehicle
function seatsTaken(driverId) { const u = new Set([0]); for (const R of remotes.values()) if (R.has && R.s.ride) { const r = parseRide(R.s.ride); if (r.d === driverId) u.add(r.seat); } return u; }
// ---- drive or get on (STORY_HANDOFF.md: friends get into Asif's car or bus, then he drives)
// F beside a parked vehicle opens a small card: F / 1 drive, G / 2 get on as a passenger, Esc closes. A passenger sits in
// a free seat (SEATS) of the parked vehicle; in co-op a teammate who then drives it carries them (seatToRide). Only Asif
// drives the bus (and later the train and the launch) while he is in the room (story.js mayDrive).
let seatIn = null, vchoice = null;        // seatIn: { v, seat }; vchoice: { v, el }
const myRole = () => game.char?.role || null;
const roomRoles = () => [myRole(), ...(coop() ? [...net.players.values()].map(p => p.role) : [])].filter(Boolean);
const canDrive = v => mayDrive(v.t, myRole(), roomRoles());
function vchoiceOpen(v) {
  vchoiceClose();
  const drivable = canDrive(v), el = document.createElement('div');
  el.className = 'ui-card ui-vchoice'; el.id = 'vchoice';
  const nm = v.quest ? t('peacock rickshaw') : vehName(v);
  const b = (txt, key, fn, ok = true) => { const x = document.createElement('button'); x.type = 'button'; const k = document.createElement('kbd'); k.textContent = key; x.append(k, txt); x.disabled = !ok; x.onclick = () => { fn(); }; return x; };
  el.append(b(PEDAL.has(v.t) ? pick('Ride it (pedal)', 'চালান (প্যাডেল)') : tpl(pick('Drive the {v}', '{v} চালান'), { v: lang === 'bn' ? nm : nm.toLowerCase() }), 'F', () => { vchoiceClose(); enterVehicle(v); }, drivable),
    b(pick('Get on as a passenger', 'যাত্রী হয়ে উঠুন'), 'G', () => { vchoiceClose(); getOn(v); }, (SEATS[v.t] || []).length > 1));
  if (!drivable) { const n = document.createElement('small'); n.textContent = pick('Only Asif drives this while he is here.', 'আসিফ থাকলে এটা শুধু সে-ই চালায়।'); el.append(n); }
  document.body.append(el); vchoice = { v, el };
}
function vchoiceClose() { if (vchoice) { dismiss(vchoice.el); vchoice = null; } }
function vchoiceKey(e) {
  if (!vchoice) return false;
  const v = vchoice.v;
  if (e.code === 'Escape') { vchoiceClose(); return true; }
  if ((e.code === 'KeyF' || e.code === 'Digit1') && canDrive(v)) { vchoiceClose(); enterVehicle(v); return true; }
  if (e.code === 'KeyG' || e.code === 'Digit2') { vchoiceClose(); getOn(v); return true; }
  return e.code === 'KeyF' || e.code === 'Digit1'; // drive not allowed: swallow it
}
// seats used in a parked vehicle by teammates sitting in it (their pose ride 'v<id>:<seat>')
function parkedTaken(id) { const u = new Set([0]); if (coop()) for (const R of remotes.values()) if (R.has && R.s.ride) { const r = parseRide(R.s.ride); if (r.v === id) u.add(r.seat); } return u; }
function getOn(v) {
  const L = SEATS[v.t]; if (!L) return;
  const taken = parkedTaken(v.id); let seat = -1;
  for (let i = 1; i < L.length; i++) if (!taken.has(i)) { seat = i; break; }
  if (seat < 0) return say(pick('No free seat.', 'কোনো সিট খালি নেই।'));
  seatIn = { v, seat }; camState.yaw = 0; batMesh.visible = false; sfx('pick');
  say(tpl(pick('You sit in the {v} (seat {s}). F gets you out. If a teammate drives it, you go along.', 'আপনি {v}-তে বসলেন (সিট {s})। F চাপলে নামবেন। কোনো সঙ্গী চালালে আপনিও সাথে যাবেন।'), { v: vehWord(v.t), s: digits(seat + 1) }));
}
function leaveSeat(msgOn = true) {
  const { v, seat } = seatIn; seatIn = null; batMesh.visible = true;
  const o = SEATS[v.t][seat], side = o[2] < 0 ? -1 : 1, hw = VT[v.t].hw + 0.8, c = Math.cos(v.a), s = Math.sin(v.a), vy = v.y || 0;
  let spot = null;
  for (const sd of [side, -side]) { const p = { x: v.x + c * o[0] + s * sd * hw, z: v.z - s * o[0] + c * sd * hw }; if ((vy > 3 || !insideBuilding(p.x, p.z)) && Math.abs(groundAt(p.x, p.z, vy) - vy) < 0.8) { spot = p; break; } }
  if (!spot) spot = { x: v.x - c * (VT[v.t].hl + 1), z: v.z + s * (VT[v.t].hl + 1) };
  const p = { x: spot.x, z: spot.z, y: groundAt(spot.x, spot.z, vy) }; collideAll(p, player.r);
  if (playerModel && playerModel.parent !== scene) scene.add(playerModel);
  placePlayer(p.x, groundAt(p.x, p.z, vy), p.z); player.yaw = v.a - Math.PI / 2;
  if (msgOn) say(pick('You get out.', 'আপনি নেমে গেলেন।'));
}
const seatAnchor = new THREE.Group(); scene.add(seatAnchor); // where the parked vehicle I sit in stands
function updateSeat(dt) {
  const { v, seat } = seatIn, o = SEATS[v.t][seat];
  if (v.driven && v.remoteBy == null) { leaveSeat(false); return; } // (someone took it some other way)
  seatAnchor.position.set(v.x, v.y || 0, v.z); seatAnchor.rotation.set(0, v.a, 0); seatAnchor.updateMatrixWorld();
  _v.set(o[0], o[1], o[2]).applyMatrix4(seatAnchor.matrixWorld); player.x = _v.x; player.y = _v.y; player.z = _v.z; player.vy = 0;
  const m = playerModel;
  if (m) {
    if (m.parent !== seatAnchor) seatAnchor.add(m);
    m.visible = game.tp; m.position.set(o[0], o[1], o[2]); m.rotation.set(0, Math.PI / 2, 0);
    if (playerChar) { playerChar.play(RIDER(playerChar), 0.25); if (playerChar.bat) playerChar.bat.visible = false; playerChar.update(dt); }
  }
  if (!game.tp) {
    camera.position.copy(_v.set(o[0] - 0.05, o[1] + 1.12, o[2]).applyMatrix4(seatAnchor.matrixWorld));
    camera.rotation.set(clamp(camState.pitch - 0.18, -0.6, 0.5), v.a - Math.PI / 2 + camState.yaw, 0);
  } else {
    const ca = v.a + Math.PI + camState.yaw, [dist, h] = VT[v.t].cam;
    camera.position.set(v.x + Math.cos(ca) * dist * 0.7, (v.y || 0) + h + camState.pitch * 4, v.z - Math.sin(ca) * dist * 0.7); camera.lookAt(v.x, (v.y || 0) + 1.2, v.z);
  }
  camState.pos.copy(camera.position);
}
// co-op: a teammate got in to drive the vehicle I sit in: from now on I ride with them (same seat when free)
function seatToRide() {
  const v = seatIn.v;
  for (const R of remotes.values()) {
    if (!R.has || !R.veh || R.veh.v !== v) continue;
    const taken = seatsTaken(R.id); let seat = seatIn.seat;
    if (taken.has(seat)) { seat = -1; for (let i = 1; i < SEATS[v.t].length; i++) if (!taken.has(i)) { seat = i; break; } }
    if (seat < 0) { leaveSeat(false); say(pick('The vehicle is full: you got out.', 'গাড়ি ভর্তি: আপনি নেমে গেলেন।')); return; }
    seatIn = null; ride = { id: R.id, seat, t: v.t, lost: 0 };
    say(tpl(pick('{n} is driving. Hold on.', '{n} চালাচ্ছেন। শক্ত করে ধরুন।'), { n: R.name })); return;
  }
}
function nearestRideable(maxD) { // the teammate-driven vehicle the player stands beside
  let best = null, bd = maxD;
  for (const R of remotes.values()) {
    const sv = R.has && R.veh ? R.s.veh : null; if (!sv || !SEATS[sv.t]) continue;
    const T = VT[sv.t], c = Math.cos(sv.a), s = Math.sin(sv.a), dx = player.x - sv.x, dz = player.z - sv.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c, d = Math.hypot(Math.max(0, Math.abs(lx) - T.hl), Math.max(0, Math.abs(lz) - T.hw));
    if (d < bd && Math.abs((sv.y || 0) - player.y) < 2) { bd = d; best = R; }
  }
  return best;
}
const vehWord = k => pick({ sedan: 'car', cng: 'CNG', rick: 'rickshaw', bus: 'bus', leguna: 'leguna', moto: 'motorcycle', van: 'van-gari' }[k], { sedan: 'গাড়ি', cng: 'সিএনজি', rick: 'রিকশা', bus: 'বাস', leguna: 'লেগুনা', moto: 'মোটরসাইকেল', van: 'ভ্যানগাড়ি' }[k]);
function boardRide(R) {
  const sv = R.s.veh, L = SEATS[sv.t];
  if (Math.abs(sv.speed || 0) > 2.5) return say(tpl(pick('Wait for {n} to stop.', '{n} থামা পর্যন্ত অপেক্ষা করুন।'), { n: R.name }));
  const taken = seatsTaken(R.id); let seat = -1;
  for (let i = 1; i < L.length; i++) if (!taken.has(i)) { seat = i; break; }
  if (seat < 0) return say(tpl(pick('No free seat: {n}\'s {v} is full.', 'সিট খালি নেই: {n}-এর {v} ভর্তি।'), { n: R.name, v: vehWord(sv.t) }));
  giveClose(); ride = { id: R.id, seat, t: sv.t, lost: 0 }; camState.yaw = 0; batMesh.visible = false; sfx('pick');
  say(tpl(pick('You get in {n}\'s {v} (seat {s} of {m}). F gets you out.', 'আপনি {n}-এর {v}-তে উঠলেন (সিট {s}/{m})। F চাপলে নামবেন।'), { n: R.name, v: vehWord(sv.t), s: digits(seat + 1), m: digits(L.length) }));
}
function leaveRide(msgOn = true) {
  const r = ride; ride = null; batMesh.visible = true;
  const R = remotes.get(r.id), sv = R && R.has ? R.s.veh : null;
  const vx = sv ? sv.x : player.x, vz = sv ? sv.z : player.z, vy = sv ? sv.y || 0 : player.y, a = sv ? sv.a : player.yaw + Math.PI / 2;
  const o = SEATS[r.t][r.seat], side = o[2] < 0 ? -1 : 1, hw = VT[r.t].hw + 0.8, c = Math.cos(a), s = Math.sin(a);
  let spot = null;
  for (const sd of [side, -side]) { // step out on the seat's side, else the other
    const p = { x: vx + c * o[0] + s * sd * hw, z: vz - s * o[0] + c * sd * hw };
    if ((vy > 3 || !insideBuilding(p.x, p.z)) && Math.abs(groundAt(p.x, p.z, vy) - vy) < 0.8) { spot = p; break; }
  }
  if (!spot) spot = { x: vx - c * (VT[r.t].hl + 1), z: vz + s * (VT[r.t].hl + 1) };
  const p = { x: spot.x, z: spot.z, y: groundAt(spot.x, spot.z, vy) }; collideAll(p, player.r);
  placePlayer(p.x, groundAt(p.x, p.z, vy), p.z); player.yaw = a - Math.PI / 2;
  if (msgOn) say(pick('You get out.', 'আপনি নেমে গেলেন।'));
}
// after the remote players moved this frame: sit in the seat, camera from the seat or behind the vehicle
function updateRide(dt) {
  const R = remotes.get(ride.id), sv = R && R.has && R.veh ? R.s.veh : null;
  if (!sv || sv.t !== ride.t) {
    if (!R || (ride.lost += dt) > 0.6) { const nm = R ? R.name : '…'; leaveRide(false); say(tpl(pick('{n} got out: so did you.', '{n} নেমে গেছেন, আপনিও নামলেন।'), { n: nm })); }
    return;
  }
  ride.lost = 0;
  const g = R.veh.m.g, o = SEATS[ride.t][ride.seat], T = VT[ride.t];
  g.updateMatrixWorld();
  _v.set(o[0], o[1], o[2]).applyMatrix4(g.matrixWorld); player.x = _v.x; player.y = _v.y; player.z = _v.z; player.vy = 0;
  const m = playerModel;
  if (m) {
    if (m.parent !== g) g.add(m);
    m.visible = game.tp && (ride.t !== 'sedan' || !!MOD.sedan.fromGLB); m.position.set(o[0], o[1], o[2]); m.rotation.set(0, Math.PI / 2, 0);
    if (playerChar) { playerChar.play(RIDER(playerChar), 0.25); if (playerChar.bat) playerChar.bat.visible = false; playerChar.update(dt); }
  }
  camState.yaw *= 1 - Math.min(1, 0.3 * dt);
  if (!game.tp) {
    camera.position.copy(_v.set(o[0] - 0.05, o[1] + 1.12, o[2]).applyMatrix4(g.matrixWorld));
    camera.rotation.set(clamp(camState.pitch - 0.18, -0.6, 0.5) + (sv.pitch || 0), sv.a - Math.PI / 2 + camState.yaw, 0);
    camState.pos.copy(camera.position); return;
  }
  const ca = sv.a + Math.PI + camState.yaw, [dist, h] = T.cam, vy = sv.y || 0;
  let want = null;
  for (let d = dist; d >= 2; d -= 1) { const cx = sv.x + Math.cos(ca) * d, cz = sv.z - Math.sin(ca) * d; if (!insideBuilding(cx, cz)) { want = _v.set(cx, h + camState.pitch * 4 + vy, cz); break; } }
  if (!want) want = _v.set(sv.x, h + 2 + vy, sv.z);
  camState.pos.lerp(want, 1 - Math.exp(-7 * dt));
  camera.position.copy(camState.pos); camera.lookAt(sv.x, 1.1 + vy, sv.z);
}

// ---- giving items to a teammate: Y beside them opens a panel (1-5 hand over one), or the console's give command
const GIVE_NAMES = { food: ['Food', 'খাবার'], water: ['Water', 'পানি'], med: ['Medkit', 'মেডকিট'], fuel: ['Fuel can', 'জ্বালানির ক্যান'], scrap: ['Scrap', 'স্ক্র্যাপ'] };
const itemName = k => pick(...GIVE_NAMES[k]);
let giveR = null;
function nearestTeammate(maxD) { let best = null, bd = maxD; for (const R of remotes.values()) { if (!R.has) continue; const d = Math.hypot(R.s.x - player.x, R.s.z - player.z); if (d < bd) { bd = d; best = R; } } return best; }
function giveTo(R, item, n = 1) {
  const have = inv[item] | 0;
  if (!have) return say(tpl(pick('You have no {i} to give.', 'দেওয়ার মতো {i} নেই।'), { i: itemName(item) })), false;
  n = Math.min(Math.max(1, n | 0), have, 50);
  if (!net.players.has(R.id) || net.give(R.id, item, n) === false) return say(pick('Could not reach them. Try again.', 'পৌঁছানো গেল না। আবার চেষ্টা করুন।')), false;
  inv[item] -= n; renderInv(); sfx('pick');
  say(tpl(pick('You gave {n} {c} × {i}.', 'আপনি {n}-কে {c}টি {i} দিলেন।'), { n: R.name, c: digits(n), i: itemName(item) }));
  if (giveR) giveDraw(); return true;
}
let givePanel = null;
function giveDraw() {
  if (!givePanel) {
    givePanel = document.createElement('div'); givePanel.className = 'ui-card ui-give';
    givePanel.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); const k = e.target.closest('[data-k]'); if (k && giveR) { if (k.dataset.k === 'x') giveClose(); else giveTo(giveR, k.dataset.k, 1); } }); // taps on phones
    document.body.appendChild(givePanel);
  }
  givePanel.innerHTML = `<b>${esc(tpl(pick('Give to {n}', '{n}-কে দিন'), { n: giveR.name }))}</b>` + GIVE_ITEMS.map((k, i) => `<span data-k="${k}"${inv[k] ? '' : ' class="off"'}><kbd>${i + 1}</kbd>${esc(itemName(k))} ×${digits(inv[k] | 0)}</span>`).join('') + `<small>${esc(TC.active ? pick('Tap an item to give one', 'একটি দিতে জিনিসে চাপুন') : pick('Shift + number gives 5 · Y closes', 'Shift + নম্বর: ৫টি দিন · Y: বন্ধ'))}</small> <span data-k="x" style="cursor:pointer;margin-left:8px">✕</span>`;
  givePanel.style.display = 'block';
}
function giveOpen() {
  if (giveR) return giveClose();
  const R = nearestTeammate(3); if (!R) return say(pick('Walk up to a teammate to give them items.', 'জিনিস দিতে কোনো সঙ্গীর কাছে যান।'));
  giveR = R; giveDraw();
}
function giveClose() { giveR = null; if (givePanel) givePanel.style.display = 'none'; }
function giveKey(e) {
  if (e.code === 'KeyY' || e.code === 'Escape') { giveClose(); return true; }
  const i = /^Digit([1-5])$/.exec(e.code); if (!i) return false;
  giveTo(giveR, GIVE_ITEMS[+i[1] - 1], e.shiftKey ? 5 : 1); return true;
}
net.on('give', m => {
  if (!GIVE_ITEMS.includes(m.item)) return;
  const n = Math.max(1, Math.min(50, m.n | 0)); inv[m.item] = (inv[m.item] | 0) + n; renderInv(); sfx('pick');
  say(tpl(pick('{n} gave you {c} × {i}.', '{n} আপনাকে {c}টি {i} দিলেন।'), { n: m.name || '?', c: digits(n), i: itemName(m.item) }));
  if (giveR) giveDraw();
});

// ---- console: ` or ~ opens it. goto <place>, find, give, heal, add, time, weather and more (help lists them)
let conOpen = false, conEl = null, conLog = null, conIn = null, searchIdx = null, lastFind = [], travelling = false;
const conHist = []; let conHi = 0;
function conBuild() {
  conEl = document.createElement('div');
  conEl.style.cssText = 'position:fixed;left:0;right:0;top:0;max-height:46vh;background:rgba(10,12,30,.92);color:#e8e8f0;font:14px/1.45 Consolas,"Noto Sans Bengali",monospace;z-index:40;display:none;flex-direction:column;border-bottom:2px solid #f6b93b';
  conLog = document.createElement('div'); conLog.style.cssText = 'overflow-y:auto;padding:8px 12px;white-space:pre-wrap;flex:1';
  conIn = document.createElement('input'); conIn.type = 'text'; conIn.spellcheck = false; conIn.autocomplete = 'off';
  conIn.style.cssText = 'background:#141634;color:#fff;border:0;border-top:1px solid #333a66;padding:8px 12px;font:inherit;outline:none';
  conIn.placeholder = pick('Type a command: help, goto <place>, find <name>…', 'কমান্ড লিখুন: help, goto <জায়গা>, find <নাম>…');
  const conX = document.createElement('button'); conX.textContent = '✕'; conX.title = pick('Close', 'বন্ধ');
  conX.style.cssText = 'position:absolute;right:8px;top:6px;width:36px;height:36px;border-radius:50%;border:1px solid #f6b93b;background:#141634;color:#fff;font-size:18px;z-index:1';
  conX.onclick = () => closeConsole();
  conEl.append(conX, conLog, conIn); document.body.appendChild(conEl);
  conIn.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.code === 'Backquote' || e.key === '`' || e.key === '~' || e.key === 'Escape') { e.preventDefault(); closeConsole(); return; }
    if (e.key === 'Enter') { // e.key: phone keyboards often send no code
      e.preventDefault(); const line = conIn.value.trim(); conIn.value = ''; if (line) { conHist.push(line); conHi = conHist.length; conRun(line); } return; }
    if (e.code === 'ArrowUp' && conHist.length) { e.preventDefault(); conHi = Math.max(0, conHi - 1); conIn.value = conHist[conHi]; }
    if (e.code === 'ArrowDown') { e.preventDefault(); conHi = Math.min(conHist.length, conHi + 1); conIn.value = conHist[conHi] || ''; }
  });
  conPrint(pick('Dhaka Escape console. Type help for the commands. ` or Esc closes it.', 'ঢাকা এস্কেপ কনসোল। কমান্ডের তালিকা: help। বন্ধ করতে ` বা Esc।'), '#f6b93b');
}
function conPrint(s, color) { const d = document.createElement('div'); d.textContent = s; if (color) d.style.color = color; conLog.appendChild(d); while (conLog.childNodes.length > 200) conLog.firstChild.remove(); conLog.scrollTop = conLog.scrollHeight; }
function openConsole() {
  if (!conEl) conBuild();
  conOpen = true; coopNoInput(); giveClose(); conEl.style.display = 'flex'; document.exitPointerLock?.();
  setTimeout(() => conIn.focus(), 0);
}
function closeConsole() { conOpen = false; conEl.style.display = 'none'; conIn.blur(); if (!game.paused && !game.dead) tryLock(); }
const fmtKm = d => d >= 1000 ? digits((d / 1000).toFixed(1)) + ' km' : digits(Math.round(d)) + ' m';
const normName = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
// map labels, roads and named shops (the map's search), plus the metro stations
const placeIndex = () => searchIdx || (searchIdx = buildSearchIndex({ ...M, labels: [...(M.labels || []), ...(M.metroStations || []).map(s => [s[0], s[1], 'place', s[2] + ' Metro Station', (s[3] || s[2]) + ' মেট্রো স্টেশন'])] }));
const STORY = { rahim: 'Rahim Chacha', nusrat: 'Nusrat', babul: 'Babul', sumon: 'Sumon', imran: 'Imran', ayesha: 'Ayesha', ghat: 'Sadarghat' };
// where "goto <q>" leads: coordinates, a teammate, a story person, the car, the waypoint, or a place by name
function resolvePlace(q) {
  const w = q.split(/\s+/), num = w.map(Number);
  if (w.length === 2 && num.every(Number.isFinite)) return { x: num[0], z: num[1], name: `${num[0]}, ${num[1]}` };
  const k = normName(q);
  if (/^\d+$/.test(k) && lastFind[+k - 1]) return lastFind[+k - 1];
  if (['home', 'spawn', 'tea', 'start', 'বাড়ি'].includes(k)) return { x: spawn.x, z: spawn.z, name: pick('Rahim Chacha\'s tea stall', 'রহিম চাচার চায়ের দোকান') };
  if (['car', 'my car', 'sedan', 'গাড়ি'].includes(k) && starter) return { x: starter.x, z: starter.z, name: pick('your white sedan', 'আপনার সাদা সেডান') };
  if (['obj', 'objective', 'task'].includes(k)) { const o = objective(); return o && Number.isFinite(o.x) ? { x: o.x, z: o.z, name: pick('the objective', 'লক্ষ্য') } : { err: pick('The current objective has no place.', 'এখনকার লক্ষ্যের কোনো জায়গা নেই।') }; }
  if (['waypoint', 'pin', 'wp'].includes(k)) { const p = activePin(); return p ? { x: p.x, z: p.z, name: pick('waypoint', 'ওয়েপয়েন্ট') + ' ' + p.n } : { err: pick('No waypoint set. Mark one on the map (M).', 'কোনো ওয়েপয়েন্ট নেই। ম্যাপে (M) একটি চিহ্ন দিন।') }; }
  for (const [id, nm] of Object.entries(STORY)) if (k === id || k === normName(nm)) { const s = M.spots[id]; if (s) return { x: s[0], z: s[1], name: nm }; }
  for (const L of [...marks.places, ...monuments.places]) if (L.keys.some(c => normName(c) === k)) return { x: L.x, z: L.z, name: pick(L.name[0], L.name[1]) };
  for (const R of remotes.values()) if (R.has && normName(R.name).startsWith(k)) return { x: R.s.x + 1.5, z: R.s.z + 1.5, name: R.name, mate: true };
  const hit = searchPlaces(placeIndex(), q, player.x, player.z, 1)[0];
  return hit ? { x: hit.e.x, z: hit.e.z, name: pick(hit.e.en || hit.e.bn, hit.e.bn || hit.e.en) } : { err: tpl(pick('No place called "{q}". Try find {q}.', '"{q}" নামে কোনো জায়গা নেই। find {q} লিখে দেখুন।'), { q }) };
}
async function travelTo(x, z, name) {
  if (travelling) return conPrint(pick('Already travelling…', 'ইতিমধ্যে যাচ্ছেন…'));
  travelling = true;
  try {
    if (ride) leaveRide(false);
    if (metro.riding()) metro.cancelRide();
    x = clamp(x, -HX + 5, HX - 5); z = clamp(z, -HZ + 5, HZ - 5);
    const from = Math.hypot(x - player.x, z - player.z);
    conPrint(tpl(pick('Travelling to {n} ({d})…', '{n}-এ যাচ্ছেন ({d})…'), { n: name, d: fmtKm(from) }));
    const put = (px, pz) => { // the streaming follows the player, so the player moves first and the area loads around them
      const y = groundAt(px, pz, 0);
      if (player.veh && drive) {
        const v = player.veh, a = v.a; Object.assign(v, { x: px, z: pz, y, pitch: 0, roll: 0 });
        drive.pv.teleport(px, y, pz, a); drive.dry = { x: px, y, z: pz, a }; drive.speed = 0; player.x = px; player.z = pz; player.y = y;
        camState.pos.set(px - Math.cos(a) * 6, y + 3, pz + Math.sin(a) * 6);
      } else placePlayer(px, y, pz);
    };
    put(x, z); await world.ready(x, z);
    const p = nearestRoadPoint(x, z, player.veh ? 4 : 2, 300) || freeSpot(x, z, 0.5) || { x, z };
    put(p.x, p.z); await prepareArea(p.x, p.z); put(p.x, p.z);
    conPrint(tpl(pick('Arrived: {n}.', 'পৌঁছেছেন: {n}।'), { n: name }), '#7CFC9A'); say(tpl(pick('You are at {n}.', 'আপনি এখন {n}-এ।'), { n: name }));
  } catch (e) { conPrint(String(e && e.message || e), '#ff8a8a'); } finally { travelling = false; }
}
const ITEM_ALIAS = { food: 'food', khabar: 'food', 'খাবার': 'food', water: 'water', pani: 'water', 'পানি': 'water', med: 'med', medkit: 'med', medkits: 'med', 'মেডকিট': 'med', fuel: 'fuel', can: 'fuel', 'জ্বালানি': 'fuel', scrap: 'scrap', 'স্ক্র্যাপ': 'scrap' };
const HELP = [
  ['traffic <0-100 | on | off>', 'dev mode: how much moving traffic', 'ডেভ মোড: রাস্তায় কতটা চলন্ত গাড়ি'],
  ['spawn <vehicle> [drive]', 'dev mode: put a vehicle in front of you (sedan, cng, rickshaw, bus, leguna, motorcycle, van); drive: get in at once', 'ডেভ মোড: সামনে একটা গাড়ি আনুন (sedan, cng, rickshaw, bus, leguna, motorcycle, van); drive: সাথে সাথে উঠে পড়ুন'],
  ['goto <place>', 'travel to a place, road, shop or metro station: goto gulshan 1, goto farmgate, goto sadarghat', 'কোনো জায়গা, রাস্তা, দোকান বা মেট্রো স্টেশনে যান: goto gulshan 1, goto farmgate'],
  ['goto <x> <z> | home | car | waypoint | <teammate>', 'coordinates, the tea stall, your car, the map waypoint, a teammate', 'স্থানাঙ্ক, চায়ের দোকান, আপনার গাড়ি, ম্যাপের ওয়েপয়েন্ট, কোনো সঙ্গী'],
  ['find <name>', 'list matching places; then goto <number>', 'মিলে যাওয়া জায়গার তালিকা; তারপর goto <নম্বর>'],
  ['places', 'the story places and metro stations', 'গল্পের জায়গা আর মেট্রো স্টেশন'],
  ['pos', 'where you are now', 'আপনি এখন কোথায়'],
  ['give <teammate> <item> [n]', 'co-op: hand over food, water, med, fuel or scrap (Y beside them does it too)', 'কো-অপ: সঙ্গীকে খাবার, পানি, মেডকিট, জ্বালানি বা স্ক্র্যাপ দিন (পাশে গিয়ে Y)'],
  ['players', 'co-op: who is in the room and how far', 'কো-অপ: রুমে কারা আছে, কত দূরে'],
  ['rebirth', 'dev: get back up where you fell (after death, or when down in co-op)', 'ডেভ: যেখানে পড়েছেন সেখানেই আবার উঠে দাঁড়ান (মৃত্যু বা কো-অপে পড়ে গেলে)'],
  ['step', 'dev: finish the current story step (the Mufti\'s next step, else the next part)', 'ডেভ: গল্পের এখনকার ধাপ শেষ করুন (মুফতির পরের ধাপ, নয়তো পরের পর্ব)'],
  ['goto obj', 'travel to the current objective', 'এখনকার লক্ষ্যে যান'],
  ['controls', 'the controls card (also F1)', 'নিয়ন্ত্রণের কার্ড (F1-ও)'],
  ['audit [CAT|P0..] | next | off', 'dev: world audit markers (red building, orange railing/prop, yellow cut-off, blue dead end, purple overlap); next jumps to one', 'ডেভ: ম্যাপ অডিটের চিহ্ন; next দিলে পরেরটায় যান'],
  ['coords', 'show or hide your x / z on screen', 'স্ক্রিনে আপনার x / z দেখান বা লুকান'],
  ['heal', 'full health, food, water and stamina', 'স্বাস্থ্য, খাবার, পানি আর দম পূর্ণ'],
  ['add <item> [n]', 'add items to your bag', 'ব্যাগে জিনিস যোগ করুন'],
  ['fuel', 'fill the tank of the car or CNG you are in or beside', 'যে গাড়ি বা সিএনজিতে/পাশে আছেন তার ট্যাংক ভরুন'],
  ['time <0-24>', 'set the hour (single player)', 'সময় বদলান (একক খেলা)'],
  ['weather rain | storm | clear', 'change the weather (single player)', 'আবহাওয়া বদলান (একক খেলা)'],
  ['clear', 'clear this console', 'কনসোল পরিষ্কার'],
];
function conRun(line) {
  conPrint('> ' + line, '#9fb3ff');
  const [cmd0, ...args] = line.split(/\s+/), cmd = cmd0.toLowerCase(), rest = args.join(' ');
  const solo = () => { if (coop()) { conPrint(pick('In co-op the room keeps the clock and weather.', 'কো-অপে সময় আর আবহাওয়া রুম ঠিক করে।'), '#ff8a8a'); return false; } return true; };
  switch (cmd) {
    case 'help': case '?': case 'h': for (const [c, en, bn] of HELP) conPrint(`${c.padEnd(48)} ${pick(en, bn)}`); break;
    case 'goto': case 'go': case 'tp': case 'travel': {
      if (!rest) return conPrint(pick('goto where? e.g. goto dhanmondi', 'কোথায়? যেমন: goto dhanmondi'), '#ff8a8a');
      const r = resolvePlace(rest); if (r.err) return conPrint(r.err, '#ff8a8a');
      travelTo(r.x, r.z, r.name); break;
    }
    case 'find': case 'search': {
      if (!rest) return conPrint(pick('find what?', 'কী খুঁজবেন?'), '#ff8a8a');
      lastFind = searchPlaces(placeIndex(), rest, player.x, player.z, 10).map(h => ({ x: h.e.x, z: h.e.z, name: pick(h.e.en || h.e.bn, h.e.bn || h.e.en), d: h.d, type: h.e.type }));
      if (!lastFind.length) return conPrint(pick('Nothing found.', 'কিছু পাওয়া যায়নি।'));
      lastFind.forEach((f, i) => conPrint(`${String(i + 1).padStart(2)}. ${f.name}  · ${f.type} · ${fmtKm(f.d)}`));
      conPrint(pick('goto <number> takes you there.', 'goto <নম্বর> লিখলে সেখানে যাবেন।'), '#f6b93b'); break;
    }
    case 'places': {
      for (const [id, nm] of Object.entries(STORY)) if (M.spots[id]) conPrint(`goto ${id.padEnd(8)} ${nm} · ${fmtKm(Math.hypot(M.spots[id][0] - player.x, M.spots[id][1] - player.z))}`);
      conPrint(pick('Metro stations: ', 'মেট্রো স্টেশন: ') + (M.metroStations || []).map(s => pick(s[2], s[3] || s[2])).join(', '));
      break;
    }
    case 'pos': case 'where': conPrint(`${placeName() || ''}  x ${player.x.toFixed(1)}  z ${player.z.toFixed(1)}  y ${player.y.toFixed(1)}`); break;
    case 'players': {
      if (!coop()) return conPrint(pick('Not in a co-op room.', 'কো-অপ রুমে নেই।'));
      for (const R of remotes.values()) conPrint(`${R.name}${R.has ? ' · ' + fmtKm(Math.hypot(R.s.x - player.x, R.s.z - player.z)) : ''}${R.veh ? ' · ' + vehWord(R.s.veh.t) : ''}`);
      if (!remotes.size) conPrint(pick('Nobody else is here yet.', 'এখনো আর কেউ নেই।'));
      break;
    }
    case 'traffic': { // dev mode: how much moving traffic, 0 to 100
      if (!game.dev) return conPrint(pick('traffic works in dev mode.', 'traffic শুধু ডেভ মোডে চলে।'), '#ff8a8a');
      const n = rest === 'off' ? 0 : rest === 'on' || !rest ? 100 : clamp(+rest || 0, 0, 100); trafficWant = n / 100; return conPrint(pick('Traffic: ', 'ট্রাফিক: ') + digits(n) + '%');
    }
    case 'spawn': case 'vehicle': case 'veh': case 'car': { // dev mode: any vehicle, a few metres ahead, facing where you look
      if (!game.dev) return conPrint(pick('spawn works in dev mode (the start screen: Dev mode).', 'spawn শুধু ডেভ মোডে চলে (শুরুর পর্দা: ডেভ মোড)।'), '#ff8a8a');
      const KIND = { sedan: 'sedan', car: 'sedan', cng: 'cng', auto: 'cng', rick: 'rick', rickshaw: 'rick', bus: 'bus', leguna: 'leguna', moto: 'moto', motorcycle: 'moto', bike: 'moto',
        van: 'van', vangari: 'van', 'van-gari': 'van', 'রিকশা': 'rick', 'বাস': 'bus', 'সিএনজি': 'cng', 'লেগুনা': 'leguna', 'মোটরসাইকেল': 'moto', 'ভ্যানগাড়ি': 'van', 'গাড়ি': 'sedan' };
      const want = args.filter(a => a.toLowerCase() !== 'drive'), go = args.some(a => a.toLowerCase() === 'drive');
      const t = KIND[(want[0] || 'sedan').toLowerCase()];
      if (!t || !VT[t]) return conPrint(pick('Vehicles: ', 'গাড়ি: ') + Object.keys(KIND).filter(k => /^[a-z-]+$/.test(k) && VT[KIND[k]]).join(', '), '#ff8a8a');
      if (player.veh) return conPrint(pick('Get out of your vehicle first (F).', 'আগে গাড়ি থেকে নামুন (F)।'), '#ff8a8a');
      const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), d = VT[t].hl + 2.5; // ahead of the camera
      const p = freeSpot(player.x + fx * d, player.z + fz * d, VT[t].hw + 0.3) || { x: player.x + fx * d, z: player.z + fz * d };
      const v = addVeh(t, p.x, p.z, Math.atan2(-fz, fx), { moved: true, fuel: PEDAL.has(t) ? 0 : 100 }); v.y = groundAt(p.x, p.z);
      vehDirty = true; refreshVehicles(player.x, player.z);
      if (go) { closeConsole(); enterVehicle(v); }
      conPrint(tpl(pick('{v} is here{d}.', '{v} চলে এসেছে{d}।'), { v: vehName(v), d: go ? pick(', you are at the wheel', ', আপনি চালকের আসনে') : pick(' (F to get in)', ' (উঠতে F)') }), '#7CFC9A');
      break;
    }
    case 'give': {
      if (!coop()) return conPrint(pick('give needs a co-op room. To add items to your own bag: add <item> [n].', 'give শুধু কো-অপে। নিজের ব্যাগে: add <item> [n]।'), '#ff8a8a');
      if (args.length < 2) return conPrint('give <teammate> <item> [n]', '#ff8a8a');
      let n = 1, a = args.slice(); if (/^\d+$/.test(a[a.length - 1])) n = +a.pop();
      const item = ITEM_ALIAS[a.pop().toLowerCase()], who = normName(a.join(' '));
      if (!item) return conPrint(pick('Items: food, water, med, fuel, scrap.', 'জিনিস: food, water, med, fuel, scrap।'), '#ff8a8a');
      const R = [...remotes.values()].find(r => normName(r.name) === who) || [...remotes.values()].find(r => normName(r.name).startsWith(who));
      if (!R) return conPrint(tpl(pick('No teammate called "{w}". Type players.', '"{w}" নামে কোনো সঙ্গী নেই। players লিখে দেখুন।'), { w: who }), '#ff8a8a');
      if (giveTo(R, item, n)) conPrint(tpl(pick('Gave {n}: {c} × {i}.', '{n}-কে দিলেন: {c}টি {i}।'), { n: R.name, c: digits(Math.min(n, 50)), i: itemName(item) }), '#7CFC9A');
      break;
    }
    case 'rebirth': case 'revive': case 'respawn': {
      if (!game.dead && !game.downed && S.hp > 0) return conPrint(pick('You are alive.', 'আপনি বেঁচে আছেন।'));
      if (game.won) return conPrint(pick('The story is over.', 'গল্প শেষ।'), '#ff8a8a');
      storyDead = null; game.downed = false; game.dead = false; $('dead').style.display = 'none'; netUI.downed(null);
      Object.assign(S, { hp: 100, food: Math.max(S.food, 60), water: Math.max(S.water, 60), stam: 100 }); hurtT = 0;
      { const fp = freeSpot(player.x, player.z, 0.5) || player; placePlayer(fp.x, groundAt(fp.x, fp.z, player.y || 0), fp.z); }
      playerChar?.play('Idle', 0.1); game.paused = false; closeConsole(); tryLock();
      say(pick('Reborn where you fell.', 'যেখানে পড়েছিলেন সেখানেই আবার উঠে দাঁড়ালেন।')); break;
    }
    case 'step': case 'next': {
      if (!director.isStory()) return conPrint(pick('No story running.', 'কোনো গল্প চলছে না।'), '#ff8a8a');
      if (coop() && !net.isHost) return conPrint(pick('Only the host can skip story steps.', 'শুধু হোস্ট গল্পের ধাপ বাদ দিতে পারেন।'), '#ff8a8a');
      const r = director.devStep();
      if (!r) return conPrint(pick('Nothing left to skip.', 'বাদ দেওয়ার মতো আর কিছু নেই।'));
      conPrint(r.mufti ? pick('Mufti step done → ', 'মুফতির ধাপ শেষ → ') + r.mufti : pick('Next part: ', 'পরের পর্ব: ') + r.name, '#7CFC9A');
      { const o = objective(); if (o && o.text) conPrint(pick('Now: ', 'এখন: ') + o.text, '#f6b93b'); }
      break;
    }
    case 'controls': case 'keys': closeConsole(); hx.showControls(); break;
    case 'coords': case 'xyz': coordsOn = !coordsOn; try { localStorage.setItem('nishiCoords', coordsOn ? '1' : '0'); } catch {} conPrint(coordsOn ? pick('Coordinates on.', 'স্থানাঙ্ক দেখানো হচ্ছে।') : pick('Coordinates off.', 'স্থানাঙ্ক লুকানো।')); break;
    case 'heal': Object.assign(S, { hp: 100, food: 100, water: 100, stam: 100 }); hurtT = 0; conPrint(pick('Healed.', 'সুস্থ।'), '#7CFC9A'); break;
    case 'add': {
      const item = ITEM_ALIAS[(args[0] || '').toLowerCase()], n = Math.max(1, Math.min(99, +args[1] || 1));
      if (!item) return conPrint(pick('add <food|water|med|fuel|scrap> [n]', 'add <food|water|med|fuel|scrap> [n]'), '#ff8a8a');
      inv[item] = (inv[item] | 0) + n; renderInv(); conPrint(`+${digits(n)} ${itemName(item)}`, '#7CFC9A'); break;
    }
    case 'fuel': { const v = player.veh || nearestVehicle(2.5); if (!v || !VT[v.t].fuelUse) return conPrint(pick('Get in or next to a car or CNG.', 'গাড়ি বা সিএনজিতে উঠুন বা পাশে দাঁড়ান।'), '#ff8a8a'); v.fuel = 100; conPrint(pick('Tank full.', 'ট্যাংক ভর্তি।'), '#7CFC9A'); break; }
    case 'time': {
      const h = parseFloat(args[0]); if (!(h >= 0 && h <= 24)) return conPrint('time <0-24>', '#ff8a8a');
      if (solo()) { game.t = h % 24; conPrint(tpl(pick('Time is now {h}:00.', 'সময় এখন {h}:০০।'), { h: digits(Math.floor(game.t)) }), '#7CFC9A'); }
      break;
    }
    case 'weather': {
      const k = (args[0] || '').toLowerCase(), lv = { clear: 0, dry: 0, rain: 0.55, storm: 1, monsoon: 1 }[k];
      if (lv === undefined) return conPrint('weather rain | storm | clear', '#ff8a8a');
      if (solo()) { weather.target = lv; weather.left = lv ? 3 : 0; if (!lv) { weather.rain = 0; weather.flood = 0; } conPrint(pick('Weather: ', 'আবহাওয়া: ') + k, '#7CFC9A'); }
      break;
    }
    case 'audit': { // dev: game/dev/audit_world.mjs findings as pillars (auditoverlay.js)
      const a0 = (args[0] || '').toLowerCase();
      if (a0 === 'off') { auditOv.hide(); conPrint('Audit markers off.'); break; }
      if (a0 === 'next') {
        auditOv.next(player.x, player.z).then(d => {
          if (!d) return conPrint('No more audit defects of that kind.');
          conPrint(`${d.id} · ${d.sev} · ${d.why}`, '#f6b93b'); travelTo(d.x, d.z, d.id);
        }).catch(e => conPrint(String(e.message || e), '#ff8a8a'));
        break;
      }
      auditOv.show(args, player.x, player.z).then(s => {
        conPrint(`Audit (${s.generated.slice(0, 10)}) within 600 m: ${JSON.stringify(s.near)} · whole map: ${JSON.stringify(s.all)}`);
        conPrint('red BLD · orange BAR/PRP · yellow ISL · blue DED · purple OVL/KRB · cyan WID · tall P0, short P2 · audit next · audit off', '#9fb3ff');
      }).catch(e => conPrint(String(e.message || e), '#ff8a8a'));
      break;
    }
    case 'clear': case 'cls': conLog.textContent = ''; break;
    case 'exit': case 'close': closeConsole(); break;
    default: conPrint(tpl(pick('Unknown command "{c}". Type help.', '"{c}" নামে কোনো কমান্ড নেই। help লিখুন।'), { c: cmd0 }), '#ff8a8a');
  }
}

function coopTrimBarrels() { while (barrels.length > 32) { const b = barrels.shift(); fires.remove(b.fire); scene.remove(b.g); if (b.light) b.light.intensity = 0; } refreshSafe(); }

// ================================================================ start
await stage('Drawing the city map…', 90);
const fuelSt = loot.filter(l => l.k === 'p').map(l => ({ x: l.x, z: l.z, en: l.name, bn: l.bn }));
const playerDir = () => player.veh ? { x: Math.cos(player.veh.a), z: -Math.sin(player.veh.a) } : { x: -Math.sin(player.yaw), z: -Math.cos(player.yaw) };
const hudMapState = () => ({ player: { x: player.x, z: player.z, y: player.y, dir: playerDir() }, inVehicle: !!player.veh });
function mapState() {
  const v = player.veh, curNpc = game.q < QUESTS.length ? QUESTS[game.q].npc : null, vs = [], lt = [];
  gQuery(vehGrid, player.x, player.z, 400, i => { const w = veh[i]; if (!w.driven) vs.push({ x: w.x, z: w.z, a: w.a, t: w.t, color: w.color, starter: !!w.starter }); });
  gQuery(lootGrid, player.x, player.z, 220, i => { const l = loot[i]; if (lootLive(l) && !(l.empty > 0)) lt.push({ x: l.x, z: l.z, k: l.k }); });
  return {
    player: { x: player.x, z: player.z, y: player.y, dir: playerDir() },
    inVehicle: !!v, pins: game.pins, activePin: activePin()?.n ?? null, route, objective: objective(),
    npcs: Object.values(npcObjs).map(n => ({ x: n.x, z: n.z, name: npcName(n), role: pick(n.role, n.roleBn), current: n.id === curNpc })),
    vehicles: vs, fuel: fuelSt, barrels, loot: lt, enemies: coopEnemies().filter(e => Math.hypot(e.x - player.x, e.z - player.z) < 45), players: coop() ? coopMapPlayers() : [],
    ghat: { x: GHAT.x, z: GHAT.z, name: t('Sadarghat launch') }, starter: starter && !starter.driven ? { x: starter.x, z: starter.z } : null,
  };
}
const pinChanged = () => { updateRoute(true); cityMap.markDirty(); };
cityMap = createCityMap({ M, world, getState: mapState, actions: { // buildings come from the stream (loaded tiles, decoded tiles further out)
  addPin(x, z) { if (game.pins.length >= 9) game.pins.shift(); const used = new Set(game.pins.map(p => p.n)); let n = 1; while (used.has(n)) n++; game.pins.push({ x: Math.round(x), z: Math.round(z), n }); pinChanged(); return n; },
  selectPin(n) { game.pin = n; pinChanged(); },
  removePin(n) { const i = game.pins.findIndex(p => p.n === n); if (i >= 0) game.pins.splice(i, 1); if (game.pin === n) game.pin = null; pinChanged(); },
  clearPins() { game.pins.length = 0; game.pin = null; pinChanged(); },
  onOpenChange(open) { if (open) { document.exitPointerLock?.(); $('talk').style.display = 'none'; } else tryLock(); },
} });
await stage('Waking the city…', 94);
{ // vehicles parked along the streets of the whole city (parking.js). Last in the list, so that the ids in saved games stay
  const spots = Object.values(stalls).filter(Boolean).map(s => s.W(0, 0)), n0 = veh.length, t0 = performance.now();
  const inV = (v, x, z, m) => { const T = VT[v.t], c = Math.cos(v.a), s = Math.sin(v.a), dx = x - v.x, dz = z - v.z; return Math.abs(dx * c - dz * s) < T.hl + m && Math.abs(dx * s + dz * c) < T.hw + m; };
  const free = v => { // looked at once the buildings round it are there
    if (Math.abs(v.x) > HX - 5 || Math.abs(v.z) > HZ - 5) return false; let near = false; gQuery(vehGrid, v.x, v.z, 12, i => { const q = veh[i]; if (i < v.id && !q.moved && Math.hypot(q.x - v.x, q.z - v.z) < (VT[q.t].hl + VT[v.t].hl) * 0.55) near = true; }); if (near) return false;
    const T = VT[v.t], c = Math.cos(v.a), s = Math.sin(v.a); let ok = true;
    for (const u of [-1, 0, 1]) for (const w of [-1, 1]) { const x = v.x + c * u * T.hl + s * w * (T.hw - 0.05), z = v.z - s * u * T.hl + c * w * (T.hw - 0.05); if (insideBuilding(x, z) || inWater(x, z) || monuments.blocks(x, z, 0.6) || onFootbridge(x, z, 0.6) || Math.abs(groundAt(x, z) - v.y) > 0.03) return false; }
    for (const [g, L] of [[lampGrid, lamps], [poleGrid, poles]]) gQuery(g, v.x, v.z, 8, i => { if (inV(v, L[i].x, L[i].z, 0.3)) ok = false; });
    gQuery(lootGrid, v.x, v.z, 8, i => { const l = loot[i]; if (l.placed && inV(v, l.x, l.z, 0.7)) ok = false; });
    for (const u of [-0.7, 0, 0.7]) { const p = { x: v.x + c * u * T.hl, z: v.z - s * u * T.hl }, x = p.x, z = p.z; props.collide(p, T.hw, 0); if (Math.hypot(p.x - x, p.z - z) > 0.01) return false; }
    return ok;
  };
  for (const k of kerbside({ NG: NAVG, VT, known: t => !!VT[t] && !!MOD[t] })) {
    if (Math.hypot(k.x - 1225, k.z + 4440) < 120 || spots.some(p => Math.hypot(p.x - k.x, p.z - k.z) < 9)) continue; // (Khilkhet: the story's cars start there)
    const v = addVeh(k.t, k.x, k.z, k.a); v.y = k.foot ? 0.2 : 0; v.checked = false;
    afterBuildings(v.x, v.z, () => { v.checked = true; if (!v.moved && !v.driven && !free(v)) { v.blocked = true; gDel(vehGrid, v.id, v.x, v.z); } });
  }
  console.log('[load] parked along the streets:', veh.length - n0, 'in', Math.round(performance.now() - t0), 'ms');
}
newGame();
camera.position.set(player.x, 1.65, player.z);
await prepareArea(player.x, player.z); // buildings within 400 m and roads within 1.5 km, before the start screen
streamBusy = world.stats().pending > 0;
const clock = new THREE.Clock();
const frameMs = [];
let fpsT = 0, tuned = false, slowWins = 0, fastWins = 0, upWait = 0, upPause = 15, tryAge = 99, saveT = 20, shadowTick = 0, playT = 0;
renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
// grass, weeds, leaves, stones and litter round the player (scatter.js)
const stallSpots = Object.values(stalls).filter(Boolean).map(s => s.W(0, -0.5));
scatter = createScatter({ THREE, scene, M, roads: GROUND_ROADS, trees: scatterTrees, inWater, groundAt, time: windTime, wind: windPower, solid: (x, z) => insideBuilding(x, z) || monuments.blocks(x, z, 0.2) || onFootbridge(x, z, 0, 5.5) || stallSpots.some(p => Math.hypot(p.x - x, p.z - z) < 2.7) });
world.onTileLoaded(() => { scatterStale = true; });
setQuality(gfx, false);
// three's own compileAsync never ends if a material is thrown away while it waits (the loading screen then stayed for ever):
// this waits for the programs themselves, leaves out those that are gone, and gives up after 20 s (the rest build on first use)
async function built(mats) {
  let left = [...mats].map(m => renderer.properties.get(m).currentProgram).filter(Boolean); const end = performance.now() + 20000;
  while ((left = left.filter(p => p.program && !p.isReady())).length && performance.now() < end) await new Promise(r => setTimeout(r, 15));
}
async function warmShaders() { // compile the night and day light setups up front (see setNightLights)
  // one of each vehicle as it is when driven, so the first ride needs no new shader either
  const shown = Object.keys(VT).filter(t => !VT[t].static && MOD[t]).map(t => { try { return makeDriven({ id: -1, t, x: 0, z: 0, a: 0, color: 0xffffff }).g; } catch { return null; } }).filter(Boolean);
  await Promise.race([envReady, new Promise(r => setTimeout(r, 6000))]); scene.environment = envSky.day; // (shaders differ by the size of the reflection picture: the real ones, not the plain first one)
  const target = renderer.getRenderTarget(); renderer.setRenderTarget(composer.renderTarget1); // for the picture the scene is really drawn into: drawing straight to the screen takes other shaders
  for (const on of [true, false]) { setNightLights(on); torch.visible = on; try { await built(renderer.compile(scene, camera)); } catch { /* compiled on first use */ } }
  renderer.setRenderTarget(target);
  for (const g of shown) { g.traverse(o => { for (const m of [o.material].flat()) if (m) for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) if (m[k]?.image) renderer.initTexture(m[k]); }); scene.remove(g); }
}
if (charOK) try { // the people in the traffic
  const t0 = performance.now(); traffic.people = createDrivers({ THREE, merge: mergeGeometries, scene, makeCharacter, makeDriven, seatIK, seats: SEATS, pedal: PEDAL, rider: RIDER, types: ['sedan', 'cng', 'rick', 'bus', 'leguna', 'moto', 'van'].filter(t => VT[t] && MOD[t] && SEATS[t]) });
  console.log('[load] drivers', Math.round(performance.now() - t0), 'ms,', Math.round(traffic.people.tris), 'triangles in all');
} catch (e) { console.warn('the traffic drives without people', e); }
await warmShaders();
// head tracking layers on top of whatever view this frame set (every camera path sets its rotation each frame)
function applyHead() {
  const h = head.update(performance.now()); if (!h.active) return;
  camera.rotation.y += h.yaw; camera.rotation.x = clamp(camera.rotation.x + h.pitch, -1.5, 1.5); camera.rotation.z += h.roll * 0.35;
  if (!game.tp) { camera.translateX(h.x); camera.translateY(h.y); } // lean around corners in first person
}
let frameAt = 0;
let castRollOn = false; // the cast roll is up: the city behind it is not drawn (its own small renderer is)
function frame() {
  if (castRollOn) { clock.getDelta(); requestAnimationFrame(frame); return; }
  frameAt = performance.now();
  const raw = clock.getDelta(), dt = Math.min(0.05, raw);
  if (!game.paused && !game.dead) playT += raw;
  // Every second, by the middle frame time (one-off stalls, a street loading, don't count as a slow graphics card): slower
  // than 55 fps takes the next gentle step of EASE, slower than 29 any step; with room to spare for a few seconds one
  // step comes back. A step that turned out too much is not tried again for a while, longer each time. Only after the
  // last step, and still slow, does the quality drop (once, and never after the player picked one with G). Skipped while
  // paused, on the map or while tiles load.
  if (playT > 3 && !window.__hold && !game.paused && !cityMap.isOpen() && !streamBusy && raw < 0.2) {
    fpsT += raw; if (frameMs.length < 240) frameMs.push(raw * 1000);
    if (fpsT >= 1) {
      frameMs.sort((a, b) => a - b); const fps = 1000 / frameMs[frameMs.length >> 1], n = easeSteps().length; fpsT = 0; frameMs.length = 0; upWait--; tryAge++;
      if (fps < (easeAt < GENTLE ? 55 : 29)) {
        fastWins = 0; if (tryAge < 12) { upPause = Math.min(300, upPause * 2); upWait = upPause; tryAge = 99; } // it had just been turned up
        if (++slowWins >= 2) { // (two seconds in a row)
          if (easeAt < n) { slowWins = 0; upWait = Math.max(upWait, 10); easeTo(easeAt + 1); }
          else if (slowWins >= 8 && !tuned && gfx > 0 && fps < 26) { tuned = true; slowWins = 0; setQuality(gfx - 1, false); say(t('Graphics lowered to {q} for smoother play (G to change).', { q: t(['low', 'medium', 'high'][gfx]) })); }
        }
      } else { slowWins = 0; if (easeAt > 0 && fps > (easeAt <= GENTLE ? 58 : 38) && upWait <= 0) { if (++fastWins >= 4) { fastWins = 0; tryAge = 0; easeTo(easeAt - 1); } } else fastWins = 0; }
    }
  }
  pollPad(dt);
  const running = coop() ? true : !game.paused && !game.dead && !cityMap.isOpen();
  if (coop() && (game.paused || game.dead || game.downed || cityMap.isOpen())) coopNoInput();
  if (running) { update(dt); applyHead(); saveT -= dt; if (saveT <= 0) { saveT = 20; saveGame(); } }
  if (coop()) coopFrame(dt, raw);
  hxFrame(dt);
  hudT -= dt; if (hudT <= 0) { hudT = 0.1; hud(); const tg = navTarget(); navCache = { tg, label: tg ? (tg.pin ? t('Waypoint {n}', { n: tg.pin.n }) : objective()?.text || '') : '' }; }
  { // the turn-by-turn pill and the road strip, every frame (smooth chevrons)
    const cd = camera.getWorldDirection(_navV), inTun = typeof inTunnel !== 'undefined' && inTunnel;
    const gd = inTun ? null : navHud.update({ px: player.x, pz: player.z, dir: { x: cd.x, z: cd.z }, route, target: navCache.tg, label: navCache.label, dt });
    gps.update(dt, gd ? gd.s : 0);
    navHud.setVisible(!inTun && !game.paused && !game.dead && !cityMap.isOpen() && $('start').style.display === 'none' && !!navCache.tg);
  }
  if (creatorOpen) renderPreview();
  if (++shadowTick % 4 === 0 && sun.intensity > 0) renderer.shadowMap.needsUpdate = true; // the sun barely moves: refresh shadows every 4th frame
  document.body.classList.toggle('incarfp', !game.tp && !!(drive || ride || seatIn));
  { // inside a vehicle in first person the cabin is within arm's reach: clip at 5 cm, not 25 (pillars, seats and the door
    // beside the head were cut away)
    const inCab = !game.tp && !!(drive || ride || seatIn), nn = inCab ? 0.05 : 0.25, fov = inCab ? (SEAT_FOV[drive?.v.t] || 62) : 70; // and a slightly narrower view: the windscreen fills more of it
    if (camera.near !== nn || camera.fov !== fov) { camera.near = nn; camera.fov = fov; camera.updateProjectionMatrix(); } }
  scatter?.update(camera, gfx ? 1.5 : 0.8); cullTrees?.(camera); fleet.cull(); cullFolk(dt);
  mirrorCity();
  drawTrails(); composer.render(); // (always: the colour grade is part of its last pass)
  requestAnimationFrame(frame);
}
frame();
// Co-op with this tab hidden (another tab, minimised, a phone's app switcher): the browser stops drawing frames, but
// the room must not stop. The host runs the Nishi and dogs for everyone, and every player's pose keeps their teammates
// from freezing. A worker timer (signal.js bgTimer, not slowed in a hidden tab) steps the game ten times a second
// without drawing; the player stands still (no input) as while paused in co-op.
let bgAt = 0;
bgTimer.setInterval(() => {
  const n = performance.now();
  if (!coop() || n - frameAt < 300) { bgAt = 0; return; } // frames are running
  if (!bgAt) { bgAt = n; return; }
  let left = Math.min(0.3, (n - bgAt) / 1000); bgAt = n;
  try {
    coopNoInput();
    while (left > 0.001) { const dt = Math.min(0.05, left); left -= dt; update(dt); }
    clock.getDelta(); // the next drawn frame starts from now, not from when the tab was hidden
    coopFrame(0.1);
  } catch (e) { console.warn('[coop] background step', e); }
}, 100);
addEventListener('pagehide', () => { saveGame(); if (coop()) net.leave(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });

// ---- the cast roll: before a new story game, each friend in the game in turn (their 3D model turning on the gold
// disc, name, what they do, where they are when it starts, their perk); yours is marked, and bots. About 4 s each;
// Skip (or Esc, Enter, Space) ends it. Its own small renderer, thrown away afterwards (memory is tight).
function castRoll(list) { // list: [{ role, look (personOpts), you, bot }]
  if (!list.length) return Promise.resolve();
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;inset:0;z-index:60;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:center;background:radial-gradient(ellipse at 30% 55%,#1d2330 0%,#07080b 70%);color:#f3efe6;font-family:inherit';
  el.innerHTML = '<canvas style="width:100%;height:min(70vh,560px);display:block"></canvas><div class="cr-t" style="padding:0 6vw 0 1vw;transition:opacity .45s;max-width:560px"><p class="cr-k" style="margin:0 0 .4em;color:#f6b93b;letter-spacing:.12em;font-size:14px;text-transform:uppercase"></p><h1 class="cr-n" style="margin:0;font-size:clamp(40px,7vw,88px);line-height:1;color:#f6b93b"></h1><p class="cr-r" style="margin:.35em 0 .9em;font-size:clamp(18px,2.2vw,26px)"></p><p class="cr-b" style="margin:0 0 1em;font-size:clamp(15px,1.6vw,19px);line-height:1.5;opacity:.92"></p><p class="cr-p" style="margin:0;font-size:14px;opacity:.65;line-height:1.5"></p></div><p class="cr-dots" style="position:absolute;left:0;right:0;bottom:28px;margin:0;text-align:center;letter-spacing:8px;font-size:12px;opacity:.7"></p><button class="ghost cr-skip" type="button" style="position:absolute;right:24px;bottom:20px"></button>';
  document.body.append(el);
  if (innerWidth < 760) { el.style.gridTemplateColumns = '1fr'; el.style.alignContent = 'center'; el.querySelector('canvas').style.height = '42vh'; }
  const q = c => el.querySelector(c), cv = q('canvas');
  q('.cr-skip').textContent = pick('Skip ▸', 'বাদ দিন ▸');
  let R = null, sc = null, cam = null, model = null, ch = null;
  try {
    R = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true }); R.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight(0xfff4e0, 0x403060, 1.6));
    const d = new THREE.DirectionalLight(0xffffff, 2.2); d.position.set(2, 4, 3); sc.add(d);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.8, 0.06, 32), new THREE.MeshLambertMaterial({ color: 0xf6b93b })); disc.position.y = -0.03; sc.add(disc);
    cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20); cam.position.set(0, 1.2, 4.4); cam.lookAt(0, 0.92, 0);
  } catch (e) { console.warn('[castRoll] no 3D', e); R = null; }
  return new Promise(done => {
    let i = -1, t = 0, last = performance.now(), raf = 0, over = false; castRollOn = true;
    const PER = 4.2;
    const show = k => {
      const c = list[k], P = CAST[c.role], B = BACKGROUNDS[P.bg], tx = q('.cr-t');
      tx.style.opacity = 0;
      setTimeout(() => {
        q('.cr-k').textContent = (k === 0 ? pick('The five friends', 'পাঁচ বন্ধু') + ' · ' : '') + (c.you ? pick('You', 'আপনি') : c.bot ? pick('Bot', 'বট') : pick('Friend', 'বন্ধু'));
        q('.cr-n').textContent = pick(P.name[0], P.name[1]); q('.cr-r').textContent = pick(B[0], B[1]);
        q('.cr-b').textContent = pick(BIO[c.role][0], BIO[c.role][1]); q('.cr-p').textContent = pick(B[2], B[3]);
        q('.cr-dots').textContent = list.map((_, j) => j === k ? '●' : '○').join('');
        tx.style.opacity = 1;
      }, k ? 250 : 0);
      if (R) { if (model) sc.remove(model); ch = charOK ? makeCharacter(c.look) : null; if (ch) ch.play('Idle', 0); model = ch ? ch.root : buildPerson(c.look); model.rotation.y = -0.5; sc.add(model); }
    };
    const end = () => { if (over) return; over = true; cancelAnimationFrame(raf); removeEventListener('keydown', key, true);
      if (R) { if (model) sc.remove(model); R.dispose(); R.forceContextLoss?.(); } el.remove(); castRollOn = false; clock.getDelta(); done(); };
    const key = e => { if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); e.stopPropagation(); end(); } };
    addEventListener('keydown', key, true); q('.cr-skip').onclick = end;
    const frame = () => {
      if (over) return; raf = requestAnimationFrame(frame);
      const n = performance.now(), real = Math.min(0.5, (n - last) / 1000), dt = Math.min(0.05, real); last = n; t -= real;
      if (t <= 0) { if (++i >= list.length) return end(); t = PER; show(i); }
      if (R && model) {
        const w = cv.clientWidth, h = cv.clientHeight; if (w && h && (cv.width !== Math.round(w * R.getPixelRatio()) || cv.height !== Math.round(h * R.getPixelRatio()))) { R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
        model.rotation.y += dt * 0.55; if (ch) ch.update(dt); R.render(sc, cam);
      }
    };
    frame();
  });
}
// who is in a new game's cast roll: solo, all five (you are one of them); co-op, the players and the bots
function castRollList() {
  const me = game.char?.role; if (!me || !game.story) return [];
  const peers = coop() ? [...net.players.values()].filter(p => p.role) : [];
  const roles = coop() ? ROLES.filter(r => r === me || peers.some(p => p.role === r) || (roomBotMask & BOT_BIT[r])) : ROLES;
  return roles.map(r => { const p = peers.find(x => x.role === r); return { role: r, you: r === me, bot: !p && r !== me, look: r === me ? personOpts(game.char) : p && p.look ? p.look : personOpts(presetChar(r)) }; })
    .map(c => ({ ...c, bot: coop() && c.bot }));
}
function begin() { $('start').style.display = 'none'; $('create').style.display = 'none'; audioInit(); game.paused = false; tryLock(); }
let saved = readSave(); // re-read when the player quits to the menu
const contText = () => { if (saved) $('cont').textContent = t('Continue · day {d}, {h}:00', { d: saved.game.day, h: digits(String(Math.floor(saved.game.t)).padStart(2, '0')) }); };
if (saved) { $('cont').style.display = 'inline-block'; contText(); }
let preparing = false; // one area load at a time (double clicks, quick restarts)
async function enterArea(fn) { if (preparing) return; preparing = true; try { await fn(); } finally { preparing = false; } }
$('cont').onclick = () => enterArea(async () => {
  $('cont').textContent = pick('Loading the area…', 'এলাকাটি লোড হচ্ছে…');
  loadGame(saved); camera.position.set(player.x, 1.65, player.z);
  await prepareArea(player.x, player.z); contText();
  begin(); say(t('Welcome back. Your progress was restored.'));
});
$('go').onclick = () => openCreator();
// Dev mode: the whole city to explore with no story and no missions, no Nishi, no hunger, thirst or harm; never saved
// (the saved game stays as it was). The console (` key) has goto, time, weather, give and the rest.
async function startDev() {
  leaveVehicles();
  newGame({ ...cur }, { story: false });
  Object.assign(game, { dev: true, q: QUESTS.length, t: 10 });
  Object.assign(inv, { food: 9, water: 9, med: 9, scrap: 20, fuel: 5 });
  await prepareArea(player.x, player.z); refreshLang();
  $('pause').style.display = 'none'; $('dead').style.display = 'none';
  begin(); say(pick('Dev mode: no missions, no Nishi, nothing hurts you. Press ` for the console (goto, time, weather).', 'ডেভ মোড: কোনো মিশন নেই, নিশি নেই, কিছুতেই আঘাত লাগবে না। কনসোলের জন্য ` চাপুন (goto, time, weather)।'));
}
$('dev').onclick = () => enterArea(async () => { $('dev').textContent = pick('Loading the area…', 'এলাকাটি লোড হচ্ছে…'); await startDev(); });
$('cStart').onclick = () => netUI.mode !== 'single' ? coopEnter() : enterArea(async () => { creatorOpen = false; cur.name = ($('cName').value || '').trim().slice(0, 18) || cur.name; clearSave(); newGame({ ...cur }); await prepareArea(player.x, player.z); $('create').style.display = 'none'; await castRoll(castRollList()); await hx.controlsOnce(); begin(); director.arrive(); say(t('Dhaka is silent. Find Rahim Chacha: follow the gold light.')); say(t('Crates mark real shops. Press E beside one. F gets into vehicles.')); if (starter) say(t('Your white sedan is parked nearby (75% fuel). Cars show as white boxes on the minimap. Walk up to one and press F.')); });
$('resume').onclick = () => { pause(false); audioInit(); tryLock(); };
$('muteBtn').onclick = () => setMuted(!muted); setMuted(muted);
// volume sliders (pause menu): master, music, effects; saved with the mute setting
for (const [id, k] of [['volMaster', 'master'], ['volMusic', 'music'], ['volSfx', 'sfx']]) {
  const el = $(id); el.value = Math.round(VOL[k] * 100);
  el.oninput = () => { VOL[k] = el.value / 100; mixLevels(); if (k === 'music' && VOL.music > 0 && !scape.music) scape.setMusic(true); try { localStorage.setItem('nishiVol', JSON.stringify(VOL)); } catch { /* not saved */ } };
  el.onchange = () => { if (k === 'sfx' && AC) sfx('pick'); }; // a blip to judge the level by
}
$('headBtn').onclick = () => head.toggle(); // the camera permission prompt needs a click like this one
$('again').addEventListener('click', () => cine.reset());
$('again').onclick = () => coop() ? coopRespawn(true) : enterArea(async () => { newGame(); await prepareArea(player.x, player.z); director.arrive(); $('dead').style.display = 'none'; game.paused = false; tryLock(); });
// ---- restart and quit (pause screen; quit also on the death screen)
function leaveVehicles() { if (metro.stalled?.inCab) metro.stalled.exitCab(); if (seatIn) leaveSeat(false); vchoiceClose(); if (ride) leaveRide(false); if (player.veh && drive) { drive.speed = 0; exitVehicle(); } }
// a button that wipes progress asks once more: the first press shows "Sure? Press again" for 3 s
function confirmTap(btn, en, bn, fn) {
  const back = () => { btn.dataset.sure = ''; btn.innerHTML = lang === 'bn' ? btn.dataset.bn : (btn.dataset.en ?? btn.innerHTML); };
  if (btn.dataset.sure === '1') { clearTimeout(btn._t); back(); return fn(); }
  btn.dataset.sure = '1'; btn.textContent = pick(en, bn);
  clearTimeout(btn._t); btn._t = setTimeout(back, 3000);
}
function restartGame() {
  if (game.dev) { enterArea(startDev); return; } // dev mode starts over as dev mode, and the saved game stays
  if (coop()) { leaveVehicles(); $('pause').style.display = 'none'; coopRespawn(true); return; } // co-op: only you start over, at the tea stall
  enterArea(async () => {
    leaveVehicles(); clearSave(); newGame(); await prepareArea(player.x, player.z); director.arrive();
    $('pause').style.display = 'none'; $('dead').style.display = 'none'; game.paused = false; tryLock();
    say(t('Dhaka is silent. Find Rahim Chacha: follow the gold light.'));
  });
}
function quitToMenu() {
  if (coop() || coopUsed) { net.leave(); location.reload(); return; } // co-op: leave the room and start clean
  if (!game.dead) saveGame();
  leaveVehicles(); game.paused = true; document.exitPointerLock?.();
  $('pause').style.display = 'none'; $('dead').style.display = 'none'; $('create').style.display = 'none'; $('start').style.display = '';
  saved = readSave();
  if (saved) { $('cont').style.display = 'inline-block'; contText(); } else $('cont').style.display = 'none';
}
$('restartBtn').onclick = e => confirmTap(e.currentTarget, 'Sure? Your progress is lost. Press again', 'নিশ্চিত? অগ্রগতি মুছে যাবে। আবার চাপুন', restartGame);
$('quitBtn').onclick = e => (coop() ? confirmTap(e.currentTarget, 'Leave the room? Press again', 'রুম ছাড়বেন? আবার চাপুন', quitToMenu) : quitToMenu());
$('deadQuit').onclick = () => quitToMenu();
console.log('[load] total', Math.round(performance.now() - T0), 'ms');
const readyText = () => { $('progt').textContent = t('Dhaka is ready: {b} buildings, {v} vehicles, {s} shops.', { b: fmtN(BUILDING_COUNT), v: fmtN(veh.length), s: fmtN(loot.length) }); };
readyText();
function refreshLang() {
  setMuted(muted); // the mute button's label
  touch.refreshLabels();
  for (const n of Object.values(npcObjs)) drawLabel(n.g.userData.tag, npcName(n), pick(n.role, n.roleBn));
  for (const b of document.querySelectorAll('.langBtn')) b.textContent = lang === 'bn' ? 'English' : 'বাংলা';
  readyText(); contText(); renderInv(); cityMap.refreshLang(); hx.refreshLang(); props.refreshText(); hud(); if (creatorOpen) { renderCreator(); }
  netUI?.refreshLang(); coopRefreshTags();
}
for (const b of document.querySelectorAll('.langBtn')) b.onclick = () => { setLang(lang === 'bn' ? 'en' : 'bn'); refreshLang(); };
refreshLang();
$('prog').firstChild.style.width = '100%';
$('go').disabled = false; $('dev').disabled = false;
window.__game = { batToggle, doAct, get muftiNpc() { return muftiNpc; }, S, holdAct: hold, heavySwing, dodge, benchSitDown, benchSeat, benchStand, acts, get benchSit() { return benchSit; }, get exitAnim() { return exitAnim; }, speaker, sneak: on => { sneaking = on; }, npcObjs, get airTea() { return airTea; }, roadside, navRoute, NAVG, placePlayer, groundAt, insideBuilding, vo: VO, voPlay, traffic, stalls, addaStage, director, marks, monuments, tunnel, get storyTrain() { return storyTrain; }, head, voices, scape, barks, botsMap: bots, get AC() { return AC; }, mix: { get BUS() { return BUS; }, get engine() { return engine; }, get drive() { return drive; }, pause, VOL, MIX_TRIM, SND_TRIM, SND, mixLevels, sfx, playSnd, tone, noiseBurst, hornStart: () => hornStart(), hornStop: () => hornStop() }, get dayNow() { return dayNow; }, player, S, inv, get game() { return game; }, get gfx() { return gfx; }, setQuality, get resScale() { return resScale; }, camera, renderer, scene, composer, bloom, sun, planTiles: (x, z) => world.update(x, z), world, prepareArea, weather, veh, enemies, dogs, ai, get aiMs() { return aiMs; }, spawnNishi: (variant, x = player.x + 30, z = player.z) => spawnNishi(variant || 'nishi', x, z), loot, npcObjs, setTime: t => { game.t = t; }, recull() { for (const p of fleet.pools) p.stale = true; cullTrees?.(camera, true); fleet.cull(); cullFolk(); }, setRes: k => { resScale = k; applyRes(); }, fxaa, fleet, easeTo, easeSteps, get easeAt() { return easeAt; }, get cityMap() { return cityMap; }, water, MIRROR_Q, scatter, fires, folk, bodies, skyProbe, shimmer, barrels, finish, trails, swing: () => swing(), get roadWet() { return roadWet; }, set roadWet(v) { roadWet = v; }, aoPass, volPass, torch, lightPool, bump, ROAD_BUMP, roads, props, rigProps, metro, moveVehicle(v, x, z, y, a) {
  if (v.driven && drive && drive.v === v) { Object.assign(v, { x, z, y: y || 0, a }); drive.pv.teleport(x, y || 0, z, a); drive.dry = { x, y: y || 0, z, a }; player.x = x; player.z = z; player.y = y || 0; return; }
  gDel(vehGrid, v.id, v.x, v.z); Object.assign(v, { x, z, y, a, pitch: 0, roll: 0 }); gAdd(vehGrid, v.id, x, z);
  if (physParked.has(v.id)) phys.addParked(v.id, v.t, x, y || 0, z, a); // addParked replaces the old body
  refreshVehicles(player.x, player.z);
}, enterVehicle, exitVehicle, phys, pc, placePlayer, get playerChar() { return playerChar; }, get drive() { return drive; }, seatIK, torchTo: on => { torchOn = !!on; }, getOn, makeDriven, myLoco, net, get vchat() { return vchat; }, coopRemotes: () => remotes };
