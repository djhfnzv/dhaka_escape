// The owner's rigged street props (assets/rigged/props, rigged.js), placed around the player only:
//   shop shutters (half up) and iron gates on the shop fronts (a shop's wall nearest its crate),
//   laundry lines and Bangladesh flags on some low roofs, and boom barriers (raised) beside the police booths.
// Skinned meshes cannot be instanced, so each is a rig of its own: a few dozen within PROP_R, made as the player comes
// near and dropped behind. Placement is deterministic (from the shop, the building id and the booth), so a prop is
// always found in the same place.
import { loadRig, makeRig } from './rigged.js';

const PROP_R = 75, DROP_R = 95, CAP = { shutter: 18, gate: 6, laundry: 10, flag: 6, barrier: 4 };
const FILES = { shutter: 'shop_shutter_rig', gate: 'iron_gate_rig', laundry: 'laundry_line_rig', flag: 'flag_bd_rig', barrier: 'boom_barrier_rig' };
// shutter colours (Paint): the shop kind's own colour, a little dulled, as painted tin
const SHUTTER = { f: 0xc9782a, m: 0xb0335f, s: 0x6f757c, g: 0x3f8a43 };
const hash = n => { let h = (n | 0) ^ 0x9e3779b9; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// onBuildings: shop fronts and rooftop props on the buildings (the old OSM ones); the roadside models carry their own
export async function createRigProps({ THREE, scene, world, loot, lootLive, booths, groundAt = () => 0, onBuildings = true }) {
  const A = {};
  await Promise.all(Object.entries(FILES).map(([k, f]) => loadRig(`assets/rigged/props/${f}.glb`).then(a => { A[k] = a; }).catch(e => console.warn(f + '.glb unavailable', e))));
  const live = new Map(); // key -> { r, kind, x, z }
  const none = new Set(); // shops whose wall had no room for a front (not tried again)
  let t = 0, storm = false;

  // the wall of the building nearest (x, z) within 4 m: the point on it, its outward normal and the edge's length
  function wallNear(x, z) {
    let best = null, bd = 16;
    world.buildingsInRect(x - 4, z - 4, x + 4, z + 4, (ring) => {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const ax = ring[j], az = ring[j + 1], ex = ring[i] - ax, ez = ring[i + 1] - az, L2 = ex * ex + ez * ez; if (L2 < 1) continue;
        const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)), qx = ax + ex * u, qz = az + ez * u, d = (x - qx) ** 2 + (z - qz) ** 2;
        if (d < bd) { const L = Math.sqrt(L2); bd = d; best = { x: qx, z: qz, nx: ez / L, nz: -ex / L, len: L, u, ax, az, ex: ex / L, ez: ez / L }; }
      }
    });
    if (!best) return null;
    if ((x - best.x) * best.nx + (z - best.z) * best.nz < 0) { best.nx = -best.nx; best.nz = -best.nz; } // outward: toward the crate
    return best;
  }
  function add(key, kind, x, y, z, yaw, opts = {}) {
    if (!A[kind] || live.has(key)) return;
    let n = 0; for (const o of live.values()) if (o.kind === kind) n++; if (n >= CAP[kind]) return;
    const r = makeRig(A[kind], opts); r.root.position.set(x, y, z); r.root.rotation.y = yaw; scene.add(r.root);
    live.set(key, { r, kind, x, z, clip: null });
  }
  function want(o, clip, once) { if (o.clip === clip) return; o.clip = clip; if (once) o.r.once(clip); else o.r.play(clip, 0.4); }

  function plan(px, pz) {
    // shop fronts: a shutter (or a gate for the 'g' places: clubs, offices) on the wall behind the crate
    if (onBuildings) for (let i = 0; i < loot.length; i++) {
      const l = loot[i]; if (!lootLive(l) || !(l.k in SHUTTER)) continue;
      if (Math.abs(l.x - px) > PROP_R || Math.abs(l.z - pz) > PROP_R) continue;
      const key = 's' + i; if (live.has(key) || none.has(i)) continue;
      const w = wallNear(l.x, l.z), kind = l.k === 'g' ? 'gate' : 'shutter', need = kind === 'gate' ? 4.4 : 3.5;
      if (!w || w.len < need) { if (w) none.add(i); continue; } // no wall yet: its tile may still be loading
      const half = need / 2, along = Math.max(half, Math.min(w.len - half, w.u * w.len)); // keep the whole front on the wall
      const x = w.ax + w.ex * along + w.nx * 0.14, z = w.az + w.ez * along + w.nz * 0.14;
      add(key, kind, x, groundAt(x, z), z, Math.atan2(w.nx, w.nz), kind === 'shutter' ? { paint: SHUTTER[l.k] } : {});
    }
    // roofs: a laundry line on about one low roof in seven, a flag on about one in fourteen (not the same roof)
    if (onBuildings) world.buildingsInRect(px - PROP_R, pz - PROP_R, px + PROP_R, pz + PROP_R, (ring, h, flags, id) => {
      if (h < 5 || h > 24 || ring.length < 8) return;
      const r = hash(id), kind = r < 0.14 ? 'laundry' : r > 0.93 ? 'flag' : null; if (!kind) return;
      const key = 'b' + id; if (live.has(key)) return;
      // the longest edge sets the line's direction; it stands 2.5 m in from that edge's middle, on the roof
      let bi = 0, bl = 0; for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) { const l = Math.hypot(ring[i] - ring[j], ring[i + 1] - ring[j + 1]); if (l > bl) { bl = l; bi = i; } }
      if (bl < 6) return;
      const j = (bi - 2 + ring.length) % ring.length, ax = ring[j], az = ring[j + 1], ex = (ring[bi] - ax) / bl, ez = (ring[bi + 1] - az) / bl;
      let nx = -ez, nz = ex; const mx = ax + ex * bl / 2, mz = az + ez * bl / 2;
      if (!world.insideBuilding(mx + nx * 2.5, mz + nz * 2.5)) { nx = -nx; nz = -nz; } // inward
      const k = kind === 'flag' ? 1.0 : 2.5, x = (kind === 'flag' ? ax + ex * 1.0 : mx) + nx * k, z = (kind === 'flag' ? az + ez * 1.0 : mz) + nz * k;
      if (!world.insideBuilding(x, z)) return;
      add(key, kind, x, h, z, Math.atan2(-ez, ex) + (kind === 'flag' ? r * 6.28 : 0), { shadows: kind === 'laundry' });
    });
    // police booths: a raised boom barrier beside each
    if (booths) for (const b of booths) {
      if (Math.abs(b.x - px) > PROP_R || Math.abs(b.z - pz) > PROP_R) continue;
      const c = Math.cos(b.th), s = Math.sin(b.th);
      const bx = b.x + c * 1.6, bz = b.z - s * 1.6; add('p' + b.i, 'barrier', bx, groundAt(bx, bz), bz, b.th);
    }
  }

  return {
    update(dt, px, pz, rain = 0) {
      t -= dt;
      if (t <= 0) {
        t = 0.6;
        for (const [k, o] of live) if (Math.abs(o.x - px) > DROP_R || Math.abs(o.z - pz) > DROP_R) { scene.remove(o.r.root); live.delete(k); }
        plan(px, pz);
      }
      storm = rain > 0.6;
      for (const o of live.values()) {
        if (o.kind === 'shutter') want(o, 'HalfOpen', true);
        else if (o.kind === 'gate') want(o, 'Close', true);
        else if (o.kind === 'barrier') want(o, 'Raise', true);
        else if (o.kind === 'laundry') want(o, storm ? 'WindStorm' : 'WindIdle');
        else if (o.kind === 'flag') want(o, storm ? 'Storm' : rain > 0.2 ? 'Limp' : 'Wave');
        o.r.update(dt);
      }
    },
    // a shop's shutter rattles when its crate is searched
    rattle(i) { const o = live.get('s' + i); if (o) { o.clip = null; o.r.once('Rattle'); } },
    count: () => live.size,
    stats: () => { const n = {}; for (const o of live.values()) n[o.kind] = (n[o.kind] || 0) + 1; return n; },
  };
}
