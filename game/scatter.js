// scatter.js: small things on the ground, grown by rule around the player and drawn instanced (one draw call a kind):
// grass on the lawns, dry weeds on bare earth and along walls, taro (kochu) by the water, fallen leaves under trees,
// stones and brick bits, and litter by the roadside. Nothing is stored: every 8 m patch comes from its own seed, so it is
// the same on every visit and for every co-op player. Patches are made a few at a time (a time budget per frame), and
// only those in view are drawn. They carry no collision and are left out of the shadows and the water's mirror.
//
//   const scatter = createScatter({ THREE, scene, M, roads, trees, inWater, solid, groundAt, time, wind });
//   scatter.update(camera, budgetMs)   each frame        scatter.set(level)  0 Low, 1 Medium, 2 High
//   scatter.refresh()                  buildings have streamed in: patches are checked again
const CH = 8, LEVEL = [{ R: 26, k: 0.45 }, { R: 40, k: 0.8 }, { R: 58, k: 1 }];
const KINDS = ['grass', 'weed', 'taro', 'leaf', 'stone', 'paper', 'bottle', 'cup'], CAP = { grass: 14000, weed: 2500, taro: 500, leaf: 3000, stone: 2500, paper: 400, bottle: 250, cup: 250 };
const FAR = { grass: 0.68, weed: 1, taro: 1.2, leaf: 0.6, stone: 0.7, paper: 0.9, bottle: 0.8, cup: 0.7 }; // of R

function models(THREE) {
  const mk = () => ({ p: [], n: [], c: [], i: [] }), out = {};
  const done = g => { const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3)); G.setAttribute('color', new THREE.Float32BufferAttribute(g.c, 3)); G.setIndex(g.i); return G; };
  const C = new THREE.Color(), rgb = h => { C.set(h); return [C.r, C.g, C.b]; }, lerp = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
  // a tuft of blades, height about 1 (scaled per tuft); normals mostly up, so a lawn is lit as one surface
  const tuft = (blades, width, lean, base, tip, seed, spread = 0.1) => {
    const g = mk(); let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, A = rgb(base), B = rgb(tip);
    for (let b = 0; b < blades; b++) {
      const a = b / blades * 6.283 + r() * 0.8, h = 0.6 + r() * 0.45, l = lean * (0.4 + r() * 0.8), dx = Math.cos(a), dz = Math.sin(a), q = Math.sqrt(r()) * spread, qa = r() * 6.283, x0 = Math.cos(qa) * q, z0 = Math.sin(qa) * q, o = g.p.length / 3;
      for (const [t, w] of [[0, 1], [0.55, 0.75], [1, 0]]) { const y = h * t * (1 - 0.18 * l * t), f = l * t * t * h, X = x0 + dx * f, Z = z0 + dz * f, col = lerp(A, B, t); for (const e of w ? [-1, 1] : [0]) { g.p.push(X - dz * width * w * e, y, Z + dx * width * w * e); g.n.push(dx * 0.35, 0.94, dz * 0.35); g.c.push(...col); } }
      g.i.push(o, o + 1, o + 3, o, o + 3, o + 2, o + 2, o + 3, o + 4);
    }
    return done(g);
  };
  out.grass = tuft(11, 0.075, 0.6, '#54802c', '#c9e37c', 11, 0.95); out.weed = tuft(7, 0.03, 0.8, '#5a5a2c', '#b9a865', 23);
  { // taro: arrow leaves on stalks
    const g = mk(), S = rgb('#4c6b33'), D = rgb('#2f6b2c'), L = rgb('#5b9a42'); let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let b = 0; b < 6; b++) {
      const a = b * 1.047 + r() * 0.6, h = 0.55 + r() * 0.4, dx = Math.cos(a), dz = Math.sin(a), X = dx * 0.28 * h, Z = dz * 0.28 * h, w = 0.2 + r() * 0.08; let o = g.p.length / 3;
      for (const [x, y, z] of [[-dz * 0.012, 0, dx * 0.012], [dz * 0.012, 0, -dx * 0.012], [X, h, Z]]) { g.p.push(x, y, z); g.n.push(dx, 0.3, dz); g.c.push(...S); } g.i.push(o, o + 1, o + 2); o += 3;
      const P = (f, sd, y, c) => { g.p.push(X + dx * f - dz * sd, h + y, Z + dz * f + dx * sd); g.n.push(dx * 0.3 - dz * sd, 0.92, dz * 0.3 + dx * sd); g.c.push(...c); };
      P(0, 0, 0.01, D); P(-w * 0.7, w * 0.55, -0.01, L); P(-w * 0.25, w * 0.95, -0.03, L); P(w * 0.7, w * 0.6, -0.05, L); P(w * 1.7, 0, -0.13, L); P(w * 0.7, -w * 0.6, -0.05, L); P(-w * 0.25, -w * 0.95, -0.03, L); P(-w * 0.7, -w * 0.55, -0.01, L);
      for (let k = 1; k < 7; k++) g.i.push(o, o + k, o + k + 1);
    }
    out.taro = done(g);
  }
  { const g = mk(), A = rgb('#ffffff'), B = rgb('#b09070'); for (const [x, y, z, c] of [[-0.5, 0.06, 0, B], [0, 0, -0.24, A], [0.05, 0.05, 0, B], [0, 0.01, 0.24, A], [0.55, 0.12, 0, A]]) { g.p.push(x, y, z); g.n.push(0, 1, z * 0.6); g.c.push(...c); } g.i.push(0, 2, 1, 0, 3, 2, 1, 2, 4, 2, 3, 4); out.leaf = done(g); }
  const lump = (rough, flat, seed) => { // a stone or a ball of paper: an icosahedron pushed about, flat-shaded
    const I = new THREE.IcosahedronGeometry(0.5, 0), P = I.attributes.position, K = new Map(); let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < P.count; i++) { const k = [P.getX(i), P.getY(i), P.getZ(i)].map(v => v.toFixed(3)).join(); if (!K.has(k)) K.set(k, 1 - rough * r()); const f = K.get(k); P.setXYZ(i, P.getX(i) * f, (P.getY(i) * f + 0.38) * flat, P.getZ(i) * f * 0.85); }
    I.computeVertexNormals(); I.deleteAttribute('uv'); I.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(P.count * 3).fill(1), 3)); return I;
  };
  out.stone = lump(0.35, 0.7, 7); out.paper = lump(0.55, 0.75, 31);
  const turned = (pts, seg, lying, cols) => { const G = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg); G.deleteAttribute('uv'); const P = G.attributes.position, c = []; for (let i = 0; i < P.count; i++) c.push(...rgb(cols(P.getY(i)))); G.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); if (lying) G.rotateZ(Math.PI / 2).translate(0, pts.reduce((m, p) => Math.max(m, p[0]), 0), 0); return G; };
  out.bottle = turned([[0, -0.5], [0.15, -0.5], [0.16, -0.46], [0.15, -0.1], [0.16, -0.06], [0.16, 0.2], [0.06, 0.38], [0.06, 0.42], [0.07, 0.42], [0.07, 0.5], [0, 0.5]], 8, true, y => y > 0.4 ? '#2a6fc0' : y > -0.1 && y < 0.12 ? '#d8e6f0' : '#ffffff');
  out.cup = turned([[0, 0], [0.24, 0], [0.34, 0.7], [0.3, 0.7], [0.22, 0.08]], 9, false, () => '#ffffff').rotateZ(1.35).translate(0, 0.32, 0);
  return out;
}

export function createScatter({ THREE, scene, M, roads, trees, inWater, solid, groundAt, time, wind }) {
  // ---- what the ground is: lawns, water, roads and trees in lookup grids (inWater alone walks every lake of the city)
  const grid = C => { const m = new Map(); return { C, m, add(a, b, c, d, v) { for (let i = Math.floor(a / C); i <= Math.floor(b / C); i++) for (let j = Math.floor(c / C); j <= Math.floor(d / C); j++) { const k = i * 100003 + j; const l = m.get(k); l ? l.push(v) : m.set(k, [v]); } }, at(x, z) { return m.get(Math.floor(x / C) * 100003 + Math.floor(z / C)); } }; };
  const inside = (f, x, z) => { let s = false; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) if ((f[i + 1] > z) !== (f[j + 1] > z) && x < (f[j] - f[i]) * (z - f[i + 1]) / (f[j + 1] - f[i + 1]) + f[i]) s = !s; return s; };
  const area = polys => { const G = grid(40); for (const f of polys) { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < f.length; i += 2) { a = Math.min(a, f[i]); b = Math.max(b, f[i]); c = Math.min(c, f[i + 1]); d = Math.max(d, f[i + 1]); } G.add(a, b, c, d, f); } return (x, z) => { const l = G.at(x, z); if (l) for (const f of l) if (inside(f, x, z)) return true; return false; }; };
  const green = area(M.green), wet = area(M.water), RG = grid(16), TG = grid(8);
  for (const r of roads) for (let i = 1; i < r.length - 2; i += 2) { const w = r[0] / 2 + 5; RG.add(Math.min(r[i], r[i + 2]) - w, Math.max(r[i], r[i + 2]) + w, Math.min(r[i + 1], r[i + 3]) - w, Math.max(r[i + 1], r[i + 3]) + w, [r[i], r[i + 1], r[i + 2] - r[i], r[i + 3] - r[i + 1], r[0] / 2]); }
  for (const t of trees) TG.add(t[0] - 4, t[0] + 4, t[1] - 4, t[1] + 4, t);
  const kerb = (x, z) => { let m = 9; for (const [a, b, u, v, h] of RG.at(x, z) || []) { const t = Math.max(0, Math.min(1, ((x - a) * u + (z - b) * v) / (u * u + v * v || 1))); m = Math.min(m, Math.hypot(x - a - u * t, z - b - v * t) - h); } return m; }; // metres outside the nearest road's edge (below 0: on it)
  const hash = (a, b) => { let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return (h ^ (h >>> 16)) >>> 0; };
  const noise = (x, z) => { const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), H = (a, b) => hash(a, b) / 4294967296; return (H(i, j) * (1 - u) + H(i + 1, j) * u) * (1 - v) + (H(i, j + 1) * (1 - u) + H(i + 1, j + 1) * u) * v; };

  // ---- one patch: { kind: [x, y, z, turn, size, r, g, b, ..] }
  const col = new THREE.Color(), tint = (h, s, l) => { col.setHSL(h, s, l); return [col.r, col.g, col.b]; };
  function grow(cx, cz) {
    let s = hash(cx * 2 + 1, cz * 2 + 7) || 1; const r = () => { s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0; return ((s ^ (s >>> 14)) >>> 0) / 4294967296; };
    const P = Object.fromEntries(KINDS.map(k => [k, []])), put = (k, x, z, size, c, y = 0) => P[k].push(x, y, z, r() * 6.283, size, ...c), N = 430;
    for (let n = 0; n < N; n++) {
      const x = (cx + r()) * CH, z = (cz + r()) * CH, a = r(), b = r();
      if (wet(x, z)) continue; const e = kerb(x, z);
      if (e < 0.1) { // on a road: a little litter and leaves in the gutter
        if (e > -0.9 && a < 0.016 && !solid(x, z)) { const y = groundAt(x, z); if (a < 0.010) put('leaf', x, z, 0.09 + b * 0.05, tint(0.09 + b * 0.05, 0.5, 0.34), y + 0.065); else litter(put, x, z, b, y + 0.06); }
        continue;
      }
      const lawn = green(x, z);
      if (lawn) {
        const thick = noise(x * 0.22, z * 0.22); if (a > 0.62 + thick * 0.5) continue; if (solid(x, z) || groundAt(x, z) > 0.05) continue; // (a deck or steps over the lawn)
        if (TG.at(x, z) && b < 0.07) put('leaf', x, z, 0.08 + a * 0.06, tint(0.07 + a * 0.08, 0.55, 0.32));
        else if (b > 0.997 || (b > 0.955 && (wet(x + 1.6, z) || wet(x - 1.6, z) || wet(x, z + 1.6) || wet(x, z - 1.6)))) put('taro', x, z, 0.55 + a * 0.5, tint(0.28, 0.12, 0.62 + a * 0.2));
        else put('grass', x, z, 0.12 + thick * 0.17 + b * 0.08, tint(0.19 + noise(x * 0.07, z * 0.07) * 0.10, 0.35, 0.62 + a * 0.3));
        continue;
      }
      if (e < 2.4) { if (a < 0.0028 && !solid(x, z)) litter(put, x, z, b, groundAt(x, z)); continue; } // a footpath: swept, but for a bit of rubbish
      const patchy = noise(x * 0.16 + 40, z * 0.16); // bare earth
      if (a < 0.05 * patchy * patchy * 3) { if (!solid(x, z)) put('weed', x, z, 0.14 + b * 0.22, tint(0.13 + b * 0.08, 0.3, 0.65 + a)); }
      else if (a > 0.95) { if (!solid(x, z)) { const brick = b < 0.4; put('stone', x, z, 0.03 + (b * 7 % 1) ** 2 * 0.1, brick ? tint(0.035, 0.5, 0.33) : tint(0.09, 0.08, 0.38 + b * 0.2)); } }
      else if (a > 0.944 && !solid(x, z)) litter(put, x, z, b, 0);
    }
    return P;
  }
  function litter(put, x, z, b, y) { const t = b * 10 % 1; if (b < 0.5) put('paper', x, z, 0.05 + t * 0.09, b < 0.3 ? tint(0.12, 0.1, 0.82) : tint([0.6, 0.02, 0.33, 0.12][(t * 4) | 0], 0.45, 0.6), y); else if (b < 0.75) put('bottle', x, z, 0.2 + t * 0.06, tint(0.5, 0.15, 0.78), y); else put('cup', x, z, 0.09 + t * 0.03, b < 0.88 ? tint(0.04, 0.45, 0.45) : tint(0.1, 0.05, 0.9), y); } // (clay and paper tea cups)

  // ---- drawing
  const G = models(THREE), D = {}, sway = 'uniform float uT, uW;';
  for (const k of KINDS) {
    const plant = k === 'grass' || k === 'weed' || k === 'taro', mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: plant || k === 'leaf' || k === 'cup' ? THREE.DoubleSide : THREE.FrontSide });
    if (plant) { // bend with the wind; both sides of a blade take the light from above
      mat.onBeforeCompile = sh => { sh.uniforms.uT = time; sh.uniforms.uW = wind;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + sway).replace('#include <begin_vertex>', '#include <begin_vertex>\n{ vec3 o = instanceMatrix[3].xyz; float h = position.y * position.y * uW; transformed.x += h * (0.10 * sin(uT * 1.7 + o.x * 0.35 + o.z * 0.2) + 0.05 * sin(uT * 4.9 + o.x * 2.1)); transformed.z += h * 0.07 * sin(uT * 1.3 + o.z * 0.4 + o.x * 0.1); }');
        sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;').replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 0.5; // tells the ambient occlusion (shading.js) that this is a plant: thin blades are not crevices'); };
      mat.customProgramCacheKey = () => 'scatter-plant';
    }
    const m = new THREE.InstancedMesh(G[k], mat, CAP[k]); m.count = 0; m.frustumCulled = false; m.receiveShadow = true; m.castShadow = false; m.userData.noMirror = true; m.name = 'scatter ' + k; m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP[k] * 3), 3);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor.setUsage(THREE.DynamicDrawUsage); scene.add(m); D[k] = m;
  }
  const patches = new Map(), at = new THREE.Vector3(), dir = new THREE.Vector3(); let lv = LEVEL[1], gen = 0, dirty = true, px = 1e9, pz = 0, dx = 0, dz = 0, queue = [];
  function draw() {
    const n = Object.fromEntries(KINDS.map(k => [k, 0])), R = lv.R, half = Math.cos(1.05); dirty = false; px = at.x; pz = at.z; dx = dir.x; dz = dir.z; const dl = Math.hypot(dx, dz), down = dl < 0.55;
    for (const p of patches.values()) {
      const vx = (p.x + 0.5) * CH - px, vz = (p.z + 0.5) * CH - pz, d = Math.hypot(vx, vz); if (d > R + 6 || !p.P) continue;
      if (!down && d > 12 && (vx * dx + vz * dz) / (d * dl) < half - 6 / d) continue; // behind the camera
      for (const k of KINDS) {
        const L = p.P[k], im = D[k], A = im.instanceMatrix.array, C = im.instanceColor.array, F = R * FAR[k], keep = k === 'grass' ? Math.ceil(L.length / 8 * lv.k) * 8 : L.length; let c = n[k];
        for (let i = 0; i < keep && c < CAP[k]; i += 8) {
          const X = L[i], Z = L[i + 2], q = Math.hypot(X - px, Z - pz); if (q > F) continue;
          const S = L[i + 4] * Math.min(1, (F - q) / (F * 0.3)), a = L[i + 3], co = Math.cos(a) * S, si = Math.sin(a) * S, o = c * 16; // (they shrink away at the edge)
          A[o] = co; A[o + 1] = 0; A[o + 2] = -si; A[o + 3] = 0; A[o + 4] = 0; A[o + 5] = S; A[o + 6] = 0; A[o + 7] = 0; A[o + 8] = si; A[o + 9] = 0; A[o + 10] = co; A[o + 11] = 0; A[o + 12] = X; A[o + 13] = L[i + 1]; A[o + 14] = Z; A[o + 15] = 1;
          C[c * 3] = L[i + 5]; C[c * 3 + 1] = L[i + 6]; C[c * 3 + 2] = L[i + 7]; c++;
        }
        n[k] = c;
      }
    }
    for (const k of KINDS) { const im = D[k]; im.count = n[k]; im.visible = n[k] > 0; for (const [b, z] of [[im.instanceMatrix, 16], [im.instanceColor, 3]]) { b.clearUpdateRanges(); if (n[k]) { b.addUpdateRange(0, n[k] * z); b.needsUpdate = true; } } }
  }
  let sx = 1e9, sz = 1e9;
  function update(camera, budget = 1.5) {
    camera.getWorldPosition(at); camera.getWorldDirection(dir); if (at.y > 60) { for (const k of KINDS) D[k].visible = false; dirty = true; return; }
    const cx = Math.floor(at.x / CH), cz = Math.floor(at.z / CH), n = Math.ceil(lv.R / CH) + 1;
    if (cx !== sx || cz !== sz) { sx = cx; sz = cz; queue = []; for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { const k = (cx + i) * 100003 + cz + j, p = patches.get(k); if (Math.hypot(i, j) <= n && (!p || p.gen !== gen)) queue.push([Math.hypot(i, j), cx + i, cz + j, k]); } queue.sort((a, b) => b[0] - a[0]); if (patches.size > 900) for (const [k, p] of patches) if (Math.hypot(p.x - cx, p.z - cz) > n + 4) patches.delete(k); }
    const t0 = performance.now(); let made = false; while (queue.length && performance.now() - t0 < budget) { const [, x, z, k] = queue.pop(); patches.set(k, { x, z, gen, P: grow(x, z) }); made = true; } if (made) dirty = true;
    if (Math.hypot(at.x - px, at.z - pz) > 1.5 || dir.x * dx + dir.z * dz < 0.97 * Math.hypot(dir.x, dir.z) * Math.hypot(dx, dz) || (dirty && (!queue.length || (++tick & 7) === 0))) draw();
  }
  let tick = 0;
  return { update, refresh() { gen++; sx = 1e9; }, set(q) { lv = LEVEL[q]; sx = 1e9; dirty = true; }, meshes: D, stats: () => Object.fromEntries(KINDS.map(k => [k, D[k].count])) };
}
