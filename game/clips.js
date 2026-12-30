// The owner's animation clips, packed by tools/pack_anims.mjs (its header describes the file) -> three.js AnimationClips.
//   const { clips, info, sockets } = readClips(THREE, arrayBuffer)
//   info[name]: { loop, duration (s), speed: [forward, left] m/s, events: { hit: s, ... }, hold, ... }
//   sockets: { L, R: { p, q } }: where a held thing sits in each hand (its +y toward the index finger, +z out of the palm)
export function readClips(THREE, buf) {
  const dv = new DataView(buf); if (dv.getUint32(0) !== 0x444B434C) throw new Error('not a clips file');
  const hl = dv.getUint32(4, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl))), base = 8 + hl, clips = [], info = {};
  let at = base;
  for (const c of H.clips) {
    const tracks = [];
    for (let i = 0; i < c.n; i++) {
      const b = dv.getUint16(at, true), n = dv.getUint16(at + 2, true); at += 4;
      const t = Float32Array.from(new Uint16Array(buf, at, n), x => x / 600), bone = H.bones[b >> 1]; at += n * 2;
      if (b & 1) { at += (at - base) % 4; tracks.push(new THREE.VectorKeyframeTrack(bone + '.position', t, new Float32Array(buf, at, n * 3))); at += n * 12; continue; }
      const s = new Int16Array(buf, at, n * 3), v = new Float32Array(n * 4); at += n * 6;
      for (let k = 0; k < n; k++) {
        let x = s[k * 3] / 32767, y = s[k * 3 + 1] / 32767, z = s[k * 3 + 2] / 32767, w = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z)); const o = k * 4;
        v[o] = x; v[o + 1] = y; v[o + 2] = z; v[o + 3] = w;
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(bone + '.quaternion', t, v));
    }
    clips.push(new THREE.AnimationClip(c.name, c.duration, tracks)); info[c.name] = c;
  }
  return { clips, info, sockets: H.sockets };
}
export const loadClips = (THREE, url) => fetch(url).then(r => { if (!r.ok) throw new Error(r.status + ' ' + url); return r.arrayBuffer(); }).then(b => readClips(THREE, b));
