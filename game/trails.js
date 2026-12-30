// trails.js: tracers: moving lights leave a fading streak (tail lamps, the Nishi's eyes, Skondhokata's lantern) and the bat a
// pale arc. All ribbons are one small mesh, rebuilt each frame; bright enough for the bloom (finish.js) to spread.
//   const trails = createTrails({ THREE, scene });
//   trails.point(key, pos, { color, width, life, dot })  each frame while the light is on; when the calls stop, the streak fades
//   trails.sheet(key, A, B, { color })                  a surface between two paths of points, newest first (the bat)
//   trails.update(camera, now)                          once a frame, after the calls
const PTS = 24, CAP = 2400;
export function createTrails({ THREE, scene }) {
  const P = new Float32Array(CAP * 3), C = new Float32Array(CAP * 4), I = [], g = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(P, 3).setUsage(THREE.DynamicDrawUsage), col = new THREE.BufferAttribute(C, 4).setUsage(THREE.DynamicDrawUsage), idx = new THREE.BufferAttribute(new Uint16Array(CAP * 3), 1).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', pos); g.setAttribute('color', col); g.setIndex(idx);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'trails', transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute vec4 color; varying vec4 vC; void main() { vC = color; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec4 vC; void main() { float e = 1.0 - vC.a * vC.a; gl_FragColor = vec4(vC.rgb * e * e, 1.0); }' })); // a: -1..1 across the ribbon
  mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.name = 'trails'; mesh.visible = false; scene.add(mesh);
  const T = new Map(), S = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), side = new THREE.Vector3(), eye = new THREE.Vector3(); let n = 0, m = 0;
  const vert = (x, y, z, r, gg, bb, e) => { P[n * 3] = x; P[n * 3 + 1] = y; P[n * 3 + 2] = z; C[n * 4] = r; C[n * 4 + 1] = gg; C[n * 4 + 2] = bb; C[n * 4 + 3] = e; n++; };
  const strip = k => { for (let i = 0; i < k - 1; i++) { const o = n - k * 2 + i * 2; idx.array.set([o, o + 1, o + 3, o, o + 3, o + 2], m); m += 6; } };
  return {
    mesh, point(key, p, { color, width = 0.05, life = 0.35, dot = 0 }) { let t = T.get(key); if (!t) T.set(key, t = { p: [] }); Object.assign(t, { color, width, life, dot }); t.next = [p.x, p.y, p.z]; },
    sheet(key, A, B, o) { S.set(key, { A, B, ...o }); },
    update(camera, now) {
      n = m = 0; camera.getWorldPosition(eye);
      for (const [key, t] of T) {
        if (t.next) { const l = t.p[0]; if (l && Math.hypot(l[0] - t.next[0], l[1] - t.next[1], l[2] - t.next[2]) > 6) t.p.length = 0; t.p.unshift([...t.next, now]); t.next = null; } // (a jump: teleported)
        while (t.p.length > PTS || (t.p.length && now - t.p[t.p.length - 1][3] > t.life)) t.p.pop(); if (!t.p.length) { T.delete(key); continue; }
        if (t.dot && now - t.p[0][3] < 0.12 && n + 8 < CAP) { // the light itself: seen head-on a streak has no length
          const p = t.p[0], r = t.dot, c = t.color; a.set(p[0] - eye.x, p[1] - eye.y, p[2] - eye.z).normalize(); side.set(-a.z, 0, a.x).normalize().multiplyScalar(r); b.crossVectors(side, a).normalize().multiplyScalar(r); // (a flat strip, soft across; two of them crossed make a glint)
          for (const [u, v] of [[side, b], [b, side]]) { for (const q of [-1, 1]) for (const e of [-1, 1]) vert(p[0] + u.x * q * 1.5 + v.x * e * 0.8, p[1] + u.y * q * 1.5 + v.y * e * 0.8, p[2] + u.z * q * 1.5 + v.z * e * 0.8, c[0] * 0.8, c[1] * 0.8, c[2] * 0.8, e); strip(2); }
        }
        const k = t.p.length; if (k < 2 || n + k * 2 > CAP) continue; const len = Math.hypot(t.p[0][0] - t.p[k - 1][0], t.p[0][1] - t.p[k - 1][1], t.p[0][2] - t.p[k - 1][2]); if (len < 0.12) continue;
        for (let i = 0; i < k; i++) { const p = t.p[i], q = t.p[Math.min(k - 1, i + 1)], r = t.p[Math.max(0, i - 1)], f = Math.max(0, 1 - (now - p[3]) / t.life), w = t.width * (0.35 + 0.65 * f); a.set(r[0] - q[0], r[1] - q[1], r[2] - q[2]); b.set(p[0] - eye.x, p[1] - eye.y, p[2] - eye.z); side.crossVectors(a, b).normalize().multiplyScalar(w); const F = f * f, c = t.color; vert(p[0] - side.x, p[1] - side.y, p[2] - side.z, c[0] * F, c[1] * F, c[2] * F, -1); vert(p[0] + side.x, p[1] + side.y, p[2] + side.z, c[0] * F, c[1] * F, c[2] * F, 1); }
        strip(k);
      }
      for (const { A, B, color: c } of S.values()) { const k = A.length; if (k < 2 || n + k * 2 > CAP) continue; for (let i = 0; i < k; i++) { const f = (1 - i / (k - 1)) ** 1.6; vert(A[i].x, A[i].y, A[i].z, c[0] * f, c[1] * f, c[2] * f, 0.98); vert(B[i].x, B[i].y, B[i].z, c[0] * f, c[1] * f, c[2] * f, 0.25); } strip(k); }
      S.clear(); mesh.visible = m > 0; g.setDrawRange(0, m); if (m) { for (const [x, z] of [[pos, n * 3], [col, n * 4], [idx, m]]) { x.clearUpdateRanges(); x.addUpdateRange(0, z); x.needsUpdate = true; } }
    }, count: () => T.size,
  };
}
