// character_gear.test.mjs: the outfit options of characters.js (beard / tupi / jubba / long sleeves / vest), in node.
//   node --test game/dev/test/character_gear.test.mjs
// 1. resolveLook: defaults, the old look form (beard: <colour>), MUFTI_LOOK and the elder looks
// 2. the pure garment builders on the real human_m.glb / human_f.glb (read here without three.js): long sleeves around
//    the forearm down to the wrist, the long beard clear of the chest, the vest outside the shirt with armholes and a
//    V-neck, the legs drawn in under a robe (feet and hips untouched)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// characters.js imports three's addons (GLTFLoader, SkeletonUtils) from the import map; node gets a stub for them
const STUB = 'data:text/javascript,' + encodeURIComponent('export class GLTFLoader {} export function clone(o) { return o; }');
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) {
  if (s.startsWith('three/addons/')) return { url: ${JSON.stringify(STUB)}, shortCircuit: true };
  return next(s, c);
}`));
const HERE = dirname(fileURLToPath(import.meta.url)), GAME = join(HERE, '..', '..');
const C = await import('../../characters.js');

// ---- a tiny glb reader: skinned mesh data { pos, si, sw, index } by node name, bones { name: { i, p } }
function readGlb(file) {
  const b = readFileSync(file), len = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + len).toString()), bin = 20 + len + 8;
  const N = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 };
  const acc = i => {
    const a = j.accessors[i], bv = j.bufferViews[a.bufferView], n = N[a.type];
    const sz = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[a.componentType], stride = bv.byteStride || n * sz, out = new Array(a.count * n);
    const rd = { 5126: o => b.readFloatLE(o), 5125: o => b.readUInt32LE(o), 5123: o => b.readUInt16LE(o), 5121: o => b.readUInt8(o) }[a.componentType];
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) {
      let v = rd(bin + (bv.byteOffset || 0) + (a.byteOffset || 0) + k * stride + c * sz);
      if (a.normalized) v /= a.componentType === 5121 ? 255 : 65535;
      out[k * n + c] = v;
    }
    return out;
  };
  const meshes = {};
  for (const nd of j.nodes) if (nd.mesh !== undefined) {
    const p = j.meshes[nd.mesh].primitives[0];
    meshes[nd.name] = { pos: acc(p.attributes.POSITION), si: acc(p.attributes.JOINTS_0), sw: acc(p.attributes.WEIGHTS_0), index: p.indices !== undefined ? acc(p.indices) : null };
  }
  const sk = j.skins[0], ibm = acc(sk.inverseBindMatrices), bones = {};
  sk.joints.forEach((ni, i) => { // bind position = -R^T t of the inverse bind matrix (column-major)
    const m = ibm.slice(i * 16, i * 16 + 16), t = [m[12], m[13], m[14]];
    bones[j.nodes[ni].name.replace(/\./g, '')] = { i, p: [0, 1, 2].map(c => -(m[c * 4] * t[0] + m[c * 4 + 1] * t[1] + m[c * 4 + 2] * t[2])) };
  });
  return { meshes, bones };
}
const M = readGlb(join(GAME, 'assets/characters/human_m.glb')), F = readGlb(join(GAME, 'assets/characters/human_f.glb'));
const nv = d => d.pos.length / 3, P = (d, v) => [d.pos[v * 3], d.pos[v * 3 + 1], d.pos[v * 3 + 2]];
const wOn = (d, v, j) => { let w = 0; for (let k = 0; k < 4; k++) if (d.si[v * 4 + k] === j) w += d.sw[v * 4 + k]; return w; };
function wellFormed(d, boneCount, what) {
  assert.ok(d && nv(d) > 0, what + ': built');
  assert.equal(d.si.length, nv(d) * 4, what + ': 4 joints per vertex'); assert.equal(d.sw.length, nv(d) * 4, what + ': 4 weights per vertex');
  for (let v = 0; v < nv(d); v++) {
    const s = d.sw[v * 4] + d.sw[v * 4 + 1] + d.sw[v * 4 + 2] + d.sw[v * 4 + 3];
    assert.ok(Math.abs(s - 1) < 1e-3, `${what}: weights of vertex ${v} sum to 1 (${s})`);
    for (let k = 0; k < 4; k++) assert.ok(d.si[v * 4 + k] >= 0 && d.si[v * 4 + k] < boneCount, what + ': joint index in range');
    for (let c = 0; c < 3; c++) assert.ok(Number.isFinite(d.pos[v * 3 + c]), what + ': finite position');
  }
  if (d.index) { assert.equal(d.index.length % 3, 0, what + ': triangles'); for (const i of d.index) assert.ok(i >= 0 && i < nv(d), what + ': index in range'); }
}

test('resolveLook: defaults and the old forms keep their meaning', () => {
  const plain = C.resolveLook({ shirt: 0x123456 });
  assert.equal(plain.beard, 'none'); assert.equal(plain.top, 'shirt'); assert.equal(plain.sleeves, 'short');
  assert.equal(plain.lowerType, 'lungi'); assert.equal(plain.hat, 'none'); assert.equal(plain.vest, null); assert.equal(plain.robe, null);
  const old = C.resolveLook({ beard: 0xdedede, cap: 0xf4f4f0, hat: 'tupi' }); // (main.js NPCS: a beard colour)
  assert.equal(old.beard, 'short'); assert.equal(old.beardColor, 0xdedede); assert.equal(old.hat, 'tupi');
  assert.equal(C.resolveLook({ beard: true, hair: 0x333333 }).beardColor, 0x333333, 'the beard takes the hair colour by default');
  assert.equal(C.resolveLook({ beard: 'bushy' }).beard, 'none', 'unknown beard: none');
  const f = C.resolveLook({ female: true, beard: 'long', top: 'jubba', lowerType: 'saree' });
  assert.equal(f.beard, 'none'); assert.equal(f.hat, 'orna'); assert.equal(f.lowerType, 'salwar', 'a jubba on a woman: kameez over salwar');
  assert.equal(C.resolveLook({ lowerType: 'pants', top: 'jubba' }).lowerType, 'lungi', 'under a jubba: the full-length tube');
  assert.equal(C.resolveLook({ sleeves: 'long' }).sleeves, 'long');
});

test('MUFTI_LOOK: an elder in a jubba with long sleeves, a tupi and a long white beard', () => {
  const m = C.resolveLook(C.MUFTI_LOOK);
  assert.equal(m.female, false); assert.equal(m.top, 'jubba'); assert.equal(m.sleeves, 'long'); assert.equal(m.hat, 'tupi');
  assert.equal(m.beard, 'long'); assert.equal(m.lowerType, 'lungi'); assert.equal(m.robe, C.MUFTI_LOOK.shirt);
  const light = h => (((h >> 16) & 255) + ((h >> 8) & 255) + (h & 255)) / 765;
  assert.ok(light(m.beardColor) > 0.9, 'white beard'); assert.ok(light(m.robe) > 0.85, 'white / off-white robe'); assert.ok(light(m.cap) > 0.9, 'white tupi');
  assert.ok(Object.isFrozen(C.MUFTI_LOOK), 'shared preset is frozen');
  const r = C.resolveLook(C.ELDER_LOOKS.rahim), a = C.resolveLook(C.ELDER_LOOKS.ayesha);
  assert.equal(r.beard, 'short'); assert.equal(r.lowerType, 'lungi'); assert.equal(a.female, true); assert.equal(a.lowerType, 'saree');
});

test('long sleeves: a tube from inside the shirt sleeve to the wrist, around the forearm', () => {
  for (const [G, top] of [[M, 'Shirt'], [F, 'Shirt'], [F, 'Kameez']]) for (const S of ['L', 'R']) {
    const d = C.buildSleeve(G.meshes.Body, G.meshes[top], G.bones, S), what = top + ' sleeve ' + S;
    if (!d) { assert.equal(top, 'Kameez', what + ': only a top with long sleeves already gets none'); continue; }
    wellFormed(d, Object.keys(G.bones).length, what);
    const E = G.bones['LowerArm' + S], H = G.bones['Hand' + S], U = G.bones['UpperArm' + S];
    let minY = Infinity, maxY = -Infinity; for (let v = 0; v < nv(d); v++) { minY = Math.min(minY, d.pos[v * 3 + 1]); maxY = Math.max(maxY, d.pos[v * 3 + 1]); }
    assert.ok(minY < H.p[1] + 0.06, `${what}: reaches the wrist (${minY.toFixed(3)} vs hand ${H.p[1].toFixed(3)})`);
    if (d.hem < d.elbow) assert.ok(maxY > E.p[1] + 0.03, `${what}: starts above the elbow (a short sleeve)`); // (a 3/4 sleeve: below it)
    // every forearm vertex of the body is inside the tube (closer to the forearm axis than the sleeve there)
    const ax = [H.p[0] - E.p[0], H.p[1] - E.p[1], H.p[2] - E.p[2]], L = Math.hypot(...ax), u = ax.map(x => x / L);
    const off = p => { const r = [p[0] - E.p[0], p[1] - E.p[1], p[2] - E.p[2]], t = r[0] * u[0] + r[1] * u[1] + r[2] * u[2]; return { t, d: Math.hypot(r[0] - u[0] * t, r[1] - u[1] * t, r[2] - u[2] * t) }; };
    const sleeveR = t => { let r = 0, best = Infinity; for (let v = 0; v < nv(d); v++) { const o = off(P(d, v)); if (Math.abs(o.t - t) < best - 1e-6) { best = Math.abs(o.t - t); r = o.d; } else if (Math.abs(Math.abs(o.t - t) - best) < 0.01) r = Math.min(r, o.d); } return r; };
    const B = G.meshes.Body;
    for (let v = 0; v < nv(B); v++) {
      if (wOn(B, v, E.i) < 0.8) continue; const o = off(P(B, v)); if (o.t < 0.08 * L || o.t > 0.85 * L) continue;
      assert.ok(o.d < sleeveR(o.t) + 0.004, `${what}: forearm vertex ${v} inside the sleeve (${o.d.toFixed(3)} vs ${sleeveR(o.t).toFixed(3)})`);
    }
    // above the elbow it follows the upper arm, below it the forearm
    const top0 = (d.pos.findIndex((x, i) => i % 3 === 1 && x === maxY) - 1) / 3, bot0 = (d.pos.findIndex((x, i) => i % 3 === 1 && x === minY) - 1) / 3;
    if (d.hem < d.elbow - 0.1) assert.ok(wOn(d, top0, U.i) > 0.9, what + ': top ring on the upper arm'); assert.ok(wOn(d, bot0, E.i) > 0.9, what + ': cuff on the forearm');
  }
});

test('long beard: drawn down to the chest, in front of it, tapering, following head and chest', () => {
  const b = M.meshes.Beard, d = C.buildLongBeard(b, [M.meshes.Body, M.meshes.Shirt], M.bones, { length: 0.11 });
  wellFormed(d, Object.keys(M.bones).length, 'beard');
  const ys = v => v.pos.filter((_, i) => i % 3 === 1), y0 = Math.min(...ys(b)), y1 = Math.min(...ys(d));
  assert.ok(Math.abs((y0 - y1) - 0.11) < 0.005, `the tip ${((y0 - y1) * 100).toFixed(1)} cm lower`);
  assert.deepEqual(d.index, b.index, 'same triangles');
  const front = y => { let z = -Infinity; for (const g of [M.meshes.Body, M.meshes.Shirt]) for (let v = 0; v < nv(g); v++) if (Math.abs(g.pos[v * 3 + 1] - y) < 0.02 && Math.abs(g.pos[v * 3]) < 0.09) z = Math.max(z, g.pos[v * 3 + 2]); return z; };
  let maxX = 0, tipX = 0;
  for (let v = 0; v < nv(d); v++) {
    const p = P(d, v); maxX = Math.max(maxX, Math.abs(p[0]));
    if (p[1] < y0 - 0.01) { assert.ok(p[2] > front(p[1]), `beard vertex ${v} in front of the chest at y ${p[1].toFixed(3)}`); tipX = Math.max(tipX, p[1] < y1 + 0.02 ? Math.abs(p[0]) : 0); }
    const upper = P(b, v)[1] > y0 + 0.5 * (Math.max(...ys(b)) - y0);
    if (upper) assert.deepEqual(p, P(b, v), 'the upper beard (cheeks, jaw) is the short one');
    assert.ok(wOn(d, v, M.bones.Head.i) >= 0.39, 'mostly on the head');
  }
  assert.ok(tipX < maxX * 0.8, 'narrower at the tip');
});

test('vest: outside the shirt, armholes, V-neck, from the hips to the neck', () => {
  for (const [G, top] of [[M, 'Shirt'], [F, 'Kameez']]) {
    const d = C.buildVest(G.meshes[top], G.bones), T = G.meshes[top], what = top + ' vest';
    wellFormed(d, Object.keys(G.bones).length, what);
    const hipsY = G.bones.Hips.p[1], neckY = G.bones.Neck.p[1], shY = G.bones.UpperArmL.p[1];
    for (let v = 0; v < nv(d); v++) { const y = d.pos[v * 3 + 1]; assert.ok(y > hipsY - 0.11 && y < neckY, what + ': between hips and neck'); }
    // outside the top: every vest vertex is at least as far out as the torso of the top in its direction and height
    const arm = ['UpperArmL', 'UpperArmR', 'LowerArmL', 'LowerArmR'].map(n => G.bones[n].i);
    for (let v = 0; v < nv(d); v++) {
      const [x, y, z] = P(d, v), a = Math.atan2(x, z), r = Math.hypot(x, z);
      for (let t = 0; t < nv(T); t++) {
        if (arm.reduce((s, j) => s + wOn(T, t, j), 0) > 0.3) continue;
        const [tx, ty, tz] = P(T, t); if (Math.abs(ty - y) > 0.01) continue;
        let da = Math.atan2(tx, tz) - a; da = Math.atan2(Math.sin(da), Math.cos(da)); if (Math.abs(da) > 0.05) continue;
        assert.ok(r >= Math.hypot(tx, tz) * Math.cos(da) - 1e-6, `${what}: vertex ${v} outside the top`);
      }
    }
    // no cloth at the sides between armpit and shoulder; none in front at the throat
    for (let k = 0; k < d.index.length; k += 3) {
      const c = [0, 1, 2].map(q => [0, 1, 2].reduce((s, i) => s + d.pos[d.index[k + i] * 3 + q], 0) / 3);
      const sideways = Math.abs(c[0]) / Math.hypot(c[0], c[2]);
      assert.ok(!(sideways > 0.85 && c[1] > shY - 0.11 && c[1] < shY - 0.01), what + ': armholes open');
      assert.ok(!(c[2] > 0 && Math.abs(c[0]) < 0.02 && c[1] > neckY - 0.06), what + ': V-neck open');
    }
  }
});

test('slimLegs: legs drawn in towards their bones between ankle and hips, the rest untouched', () => {
  const B = M.meshes.Body, p = C.slimLegs(B, M.bones, { k: 0.55 }), b = M.bones;
  assert.equal(p.length, B.pos.length);
  let moved = 0;
  for (let v = 0; v < nv(B); v++) {
    const o = P(B, v), n = [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]], legW = ['UpperLegL', 'UpperLegR', 'LowerLegL', 'LowerLegR'].reduce((s, k) => s + wOn(B, v, b[k].i), 0);
    if (o[1] < b.FootL.p[1] + 0.06 || o[1] > b.Hips.p[1] - 0.02 || legW < 0.5) { assert.deepEqual(n, o, `vertex ${v} untouched (feet, hips, body)`); continue; }
    if (o[1] > 0.3 && o[1] < 0.7 && legW > 0.99) { // the calf and the knee: much closer to the leg's bone
      const S = o[0] > 0 ? 'L' : 'R', bx = b['LowerLeg' + S].p[0], bz = b['LowerLeg' + S].p[2];
      assert.ok(Math.hypot(n[0] - bx, n[2] - bz) < Math.hypot(o[0] - bx, o[2] - bz) * 0.8 + 0.003, `vertex ${v} drawn in`); moved++;
    }
  }
  assert.ok(moved > 50, 'many leg vertices moved (' + moved + ')');
});
