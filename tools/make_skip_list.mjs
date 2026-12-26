// node tools/make_skip_list.mjs
// Writes game/world/skip_buildings.json: the reviewed list of OSM buildings the game leaves out. Run after
// tools/trim_buildings.mjs and node game/dev/audit_world.mjs (it reads docs/audit/world_audit.json and
// docs/audit/trim_report.json). It lists every building still standing over a carriageway (audit BLD, P0 / P1) that the
// trim would not cut (it lies across the road, or would lose more than half its area, or a guard stopped the cut).
// Owner decision 2026-12-25: leave all of them out; 2026-12-26: also every untrimmable building still on a carriageway. They are tiny (median about 5 m2): kiosks and sheds in the road.
// The game (main.js), the audit and the trim all read this file (buildingskip.js createSkipList). Entries already in the
// file are kept, so re-running after another trim only adds; delete an entry to bring its building back.
import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), OUT = join(ROOT, 'game', 'world', 'skip_buildings.json');
const A = JSON.parse(fs.readFileSync(join(ROOT, 'docs', 'audit', 'world_audit.json'), 'utf8')).defects.filter(d => d.cat === 'BLD' && d.sev !== 'P2');
const T = JSON.parse(fs.readFileSync(join(ROOT, 'docs', 'audit', 'trim_report.json'), 'utf8'));
const old = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')).buildings : [];
const fl = new Map(); for (const f of T.flagged) if (!f.applied) fl.set(f.sid, f);
// and the buildings the trim did cut (wholly or partly) that still stand over a carriageway: they block the road all the
// same (owner, 2026-12-26: "there are still blockages on road"). Their position: the corner mean the trim report recorded.
for (const t of T.trimmed) if (!fl.has(t.sid)) fl.set(t.sid, { x: t.nx ?? t.x, z: t.nz ?? t.z, area: t.area, flags: [{ why: 'trimmed, still on the road' }] });
for (const f of T.flagged) if (f.applied && !fl.has(f.sid)) fl.set(f.sid, { ...f, x: f.nx ?? f.x, z: f.nz ?? f.z, flags: [...f.flags, { why: 'partly trimmed, still on the road' }] });
const out = [...old], have = new Set(old.map(b => b.sid + '@' + b.x + ',' + b.z));
// every building the trim could not clear off the road that still has more than 0.3 m2 on a carriageway itself (its
// report's cw), whether the audit's 2 m samples caught it or not (owner, 2026-12-26: "there are still blockages on road")
for (const f of T.flagged) {
  if (!(f.cw > 0.3)) continue;
  const x = f.applied ? (f.nx ?? f.x) : f.x, z = f.applied ? (f.nz ?? f.z) : f.z, key = f.sid + '@' + x + ',' + z; if (have.has(key)) continue; have.add(key);
  out.push({ sid: f.sid, x, z, area: f.area ? f.area[0] : null, onRoadM2: f.cw, why: [...new Set(f.flags.map(q => q.why))].join('+') + (f.applied ? ' (partly trimmed)' : '') });
}
for (const d of A) for (const sid of d.buildings || []) {
  const f = fl.get(sid); if (!f) continue;
  const key = sid + '@' + f.x + ',' + f.z; if (have.has(key)) continue; have.add(key);
  out.push({ sid, x: f.x, z: f.z, area: f.area ? f.area[0] : null, why: [...new Set(f.flags.map(x => x.why))].join('+'), defect: d.id, road: d.name || d.cls, freeWidth: d.freeWidth });
}
fs.writeFileSync(OUT, JSON.stringify({ note: 'OSM buildings the game leaves out: still over a carriageway after tools/trim_buildings.mjs and not trimmable (owner decision 2026-12-25). Delete an entry to bring a building back. Written by tools/make_skip_list.mjs.', generated: new Date().toISOString(), count: out.length, buildings: out }));
console.log(`${out.length} buildings on the skip list (${out.length - old.length} new) -> ${OUT}`);
