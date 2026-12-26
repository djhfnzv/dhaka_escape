// Dev overlay for the world audit (game/dev/audit_world.mjs writes game/dev/audit/world_audit.json).
// Console: audit [CAT ...] shows coloured pillars at defects within 600 m; audit next jumps to the nearest one not yet
// visited; audit off hides them. Height says severity (P0 tall, P1 medium, P2 short).
//   red BLD building over a road · orange BAR railing / PRP prop on a road · yellow ISL cut-off network ·
//   blue DED way end short of a road (navigation) · purple OVL overlapping decks / KRB pavement over a road · cyan WID width jump
export const AUDIT_COLORS = { BLD: 0xff2a2a, BAR: 0xff8c1a, PRP: 0xff8c1a, ISL: 0xffe11a, DED: 0x2a7bff, OVL: 0xb04bff, KRB: 0xb04bff, WID: 0x35e0e0 };
const SEV_H = { P0: 16, P1: 9, P2: 4 }, CAP = 3000, RANGE = 600;

export function createAuditOverlay({ THREE, scene, url = 'dev/audit/world_audit.json' }) {
  let data = null, filter = null, shown = false, lastX = 1e9, lastZ = 1e9;
  const visited = new Set();
  const geo = new THREE.BoxGeometry(1.4, 1, 1.4).translate(0, 0.5, 0);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, depthTest: false }); // seen through buildings
  const im = new THREE.InstancedMesh(geo, mat, CAP); im.count = 0; im.frustumCulled = false; im.renderOrder = 5; im.visible = false;
  im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
  scene.add(im);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  const pass = d => !filter || filter.has(d.cat) || filter.has(d.sev);

  async function load() { if (!data) { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error(`${url}: ${r.status} (run node game/dev/audit_world.mjs)`); data = await r.json(); } return data; }
  function refill(px, pz) {
    let n = 0;
    for (const d of data.defects) {
      if (!pass(d) || Math.abs(d.x - px) > RANGE || Math.abs(d.z - pz) > RANGE || n >= CAP) continue;
      m4.makeScale(1, SEV_H[d.sev] || 4, 1).setPosition(d.x, 0, d.z); im.setMatrixAt(n, m4);
      col.setHex(AUDIT_COLORS[d.cat] || 0xffffff); if (visited.has(d.id)) col.multiplyScalar(0.35); im.setColorAt(n, col); n++;
    }
    im.count = n; im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; lastX = px; lastZ = pz;
  }
  return {
    async show(cats, px, pz) { await load(); filter = cats && cats.length ? new Set(cats.map(c => c.toUpperCase())) : null; shown = true; im.visible = true; refill(px, pz); return this.summary(px, pz); },
    hide() { shown = false; im.visible = false; },
    get on() { return shown; },
    summary(px, pz) {
      const near = {}, all = {};
      for (const d of data.defects) { if (!pass(d)) continue; all[d.cat] = (all[d.cat] || 0) + 1; if (Math.hypot(d.x - px, d.z - pz) < RANGE) near[d.cat] = (near[d.cat] || 0) + 1; }
      return { near, all, generated: data.meta.generated };
    },
    async next(px, pz) { // the nearest matching defect not visited yet
      await load(); let best = null, bd = Infinity;
      for (const d of data.defects) { if (!pass(d) || visited.has(d.id)) continue; const dd = (d.x - px) ** 2 + (d.z - pz) ** 2; if (dd < bd) { bd = dd; best = d; } }
      if (best) { visited.add(best.id); if (shown) refill(best.x, best.z); }
      return best;
    },
    update(px, pz) { if (shown && data && Math.hypot(px - lastX, pz - lastZ) > 120) refill(px, pz); },
  };
}
