// sky_hdri.mjs: Poly Haven .hdr skies -> the small pictures the game's sky dome shows (game/assets/sky/sky_*.webp).
//   node tools/sky_hdri.mjs <folder with the 4k .hdr files> [path to blender]
// Keeps the sky down to 4 degrees below the horizon and stores each value v as v / (1 + v), sRGB coded, so 8 bits still
// hold the bright clouds and the sun's glow; main.js undoes it in the sky shader. The night sky keeps only its stars and
// Milky Way: the town's glow around them is subtracted, and the game's own night colours go underneath.
// Node writes PNGs, Blender (already used for the models) turns them into WebP.
import fs from 'fs'; import os from 'os'; import zlib from 'zlib'; import { join, dirname } from 'path'; import { fileURLToPath } from 'url'; import { execFileSync } from 'child_process';
const SRC = process.argv[2], BLENDER = process.argv[3] || 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'game', 'assets', 'sky');
const SKIES = [['sky_day', 'kloofendal_48d_partly_cloudy_puresky_4k.hdr'], ['sky_dusk', 'belfast_sunset_puresky_4k.hdr'], ['sky_night', 'qwantani_night_puresky_4k.hdr', true]];
export const ROWS = 1072; // of 2048: elevation 90 to -4.22 degrees

function readHDR(file) {
  const b = fs.readFileSync(file); let o = 0; const line = () => { let s = ''; while (b[o] !== 10) s += String.fromCharCode(b[o++]); o++; return s; };
  while (line() !== ''); const [, H, , W] = line().split(' '), w = +W, h = +H, px = new Float32Array(w * h * 3), row = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    if (b[o] !== 2 || b[o + 1] !== 2) throw new Error('unsupported .hdr coding'); o += 4;
    for (let c = 0; c < 4; c++) for (let x = 0; x < w;) { const k = b[o++]; if (k > 128) { const v = b[o++]; for (let i = 0; i < k - 128; i++) row[c * w + x++] = v; } else for (let i = 0; i < k; i++) row[c * w + x++] = b[o++]; }
    for (let x = 0; x < w; x++) { const e = row[3 * w + x], f = e ? 2 ** (e - 136) : 0; for (let c = 0; c < 3; c++) px[(y * w + x) * 3 + c] = row[c * w + x] * f; }
  }
  return { w, h, px };
}
function starsOnly({ w, h, px }) { // subtract the smooth glow: the 30th percentile of each 128 px cell, interpolated
  const C = 128, gw = w / C, gh = h / C, bg = new Float32Array(gw * gh * 3);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) for (let c = 0; c < 3; c++) {
    const v = []; for (let y = 0; y < C; y += 4) for (let x = 0; x < C; x += 4) v.push(px[((j * C + y) * w + i * C + x) * 3 + c]);
    bg[(j * gw + i) * 3 + c] = v.sort((a, b) => a - b)[Math.floor(v.length * 0.3)];
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = (x + 0.5) / C - 0.5, fy = Math.min(gh - 1, Math.max(0, (y + 0.5) / C - 0.5)), i0 = Math.floor(fx), j0 = Math.floor(fy), j1 = Math.min(gh - 1, j0 + 1), tx = fx - i0, ty = fy - j0, a = (i0 + gw) % gw, b = (i0 + 1) % gw;
    for (let c = 0; c < 3; c++) {
      const g = (j, i) => bg[(j * gw + i) * 3 + c], k = (y * w + x) * 3 + c;
      px[k] = Math.max(0, px[k] - ((g(j0, a) * (1 - tx) + g(j0, b) * tx) * (1 - ty) + (g(j1, a) * (1 - tx) + g(j1, b) * tx) * ty));
    }
  }
}
const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = x => { let c = 0xffffffff; for (const v of x) c = T[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, x) => { const o = Buffer.alloc(12 + x.length); o.writeUInt32BE(x.length, 0); o.write(t, 4); x.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + x.length)), 8 + x.length); return o; };
function writePNG(file, w, h, rgb) {
  const I = Buffer.alloc(13); I.writeUInt32BE(w, 0); I.writeUInt32BE(h, 4); I[8] = 8; I[9] = 2;
  const raw = Buffer.alloc(h * (w * 3 + 1)); for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', I), chunk('IDAT', zlib.deflateSync(raw, { level: 3 })), chunk('IEND', Buffer.alloc(0))]));
}
const srgb = x => x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
const tmp = fs.mkdtempSync(join(os.tmpdir(), 'sky-')), jobs = [];
for (const [name, file, stars] of SKIES) {
  const H = readHDR(join(SRC, file)); if (stars) starsOnly(H);
  const out = Buffer.alloc(H.w * ROWS * 3); for (let i = 0; i < out.length; i++) { const v = H.px[i]; out[i] = Math.round(srgb(v / (1 + v)) * 255); }
  const png = join(tmp, name + '.png'), webp = join(OUT, name + '.webp'); writePNG(png, H.w, ROWS, out);
  jobs.push([png, webp, stars ? 72 : 86]);
}
// saved through the render settings with the plain Standard view, so the pixel values stay as they are
execFileSync(BLENDER, ['-b', '--factory-startup', '--python-exit-code', '1', '--python-expr', `import bpy, json
S = bpy.context.scene; S.view_settings.view_transform = 'Standard'; S.render.image_settings.file_format = 'WEBP'; S.render.image_settings.color_mode = 'RGB'
for png, webp, q in json.loads(r'''${JSON.stringify(jobs)}'''):
    S.render.image_settings.quality = q; bpy.data.images.load(png).save_render(webp, scene=S)`], { stdio: 'pipe' });
for (const [, webp] of jobs) {
  if (fs.readFileSync(webp).toString('latin1', 8, 12) !== 'WEBP') throw new Error(webp + ' is not a WebP');
  console.log(webp.split(/[\\/]/).pop(), (fs.statSync(webp).size / 1e6).toFixed(2), 'MB');
}
fs.rmSync(tmp, { recursive: true });
