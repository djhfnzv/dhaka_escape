// driver_bot.mjs: a co-op test bot that sits in a vehicle beside the first player it sees, for testing passenger seats
// and item giving. It logs passengers in its seats and the items handed to it.
//   node game/dev/driver_bot.mjs --room ABCDE [--type cng|sedan|rick] [--url ws://localhost:8766/ws] [--duration 120]
//   It parks again beside the first player whenever they are over 25 m away and nobody rides. --drive: 3 s after someone
//   gets in, drive slowly straight ahead for 12 s, then stop (passengers ride along)
import { createNet } from '../net.js';
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const code = String(opt('room', '')).toUpperCase(), type = opt('type', 'cng'), url = opt('url', 'ws://localhost:8766/ws'), dur = +opt('duration', 120), DRIVE = !!opt('drive', false);
const net = createNet({ log: () => {} });
await net.connect({ mode: 'join', code, transport: 'ws', url, name: 'Driver', look: { shirt: '#c0392b' } });
console.log('joined', code, 'as', net.id);
net.on('give', m => console.log('GIVE from', m.name, m.n, m.item));
net.on('chat', m => console.log('chat', m.name, m.text));
let at = null, a = 0, speed = 0, boardT = -1; const t0 = Date.now(), seen = new Map();
const iv = setInterval(() => {
  const el = (Date.now() - t0) / 1000;
  const riders = [...net.players.values()].filter(p => p.raw?.ride?.startsWith(net.id + ':'));
  if (riders.length && boardT < 0) boardT = el; if (!riders.length && speed === 0) boardT = -1;
  const first = [...net.players.entries()].find(([id, p]) => id !== net.id && p.raw);
  if (first && !riders.length) { const s = first[1].raw; if (!at || Math.hypot(s.x - at.x, s.z - at.z) > 25) { at = { x: s.x + 3, z: s.z, y: s.y }; a = s.yaw + Math.PI / 2; console.log('parking beside', first[1].name, at.x.toFixed(1), at.z.toFixed(1)); } }
  if (!at) return;
  speed = DRIVE && boardT >= 0 && el - boardT > 3 && el - boardT < 15 ? 3 : 0; at.x += Math.cos(a) * speed / 15; at.z -= Math.sin(a) * speed / 15;
  net.sendPose({ x: at.x, y: at.y, z: at.z, yaw: a - Math.PI / 2, pitch: 0, anim: 'Sit', veh: { id: 999999, t: type, x: at.x, y: at.y, z: at.z, a, pitch: 0, roll: 0, speed, lights: false } });
  for (const [id, p] of net.players) { const r = p.raw?.ride || null; if (seen.get(id) !== r) { seen.set(id, r); console.log('player', p.name, 'ride', r); } }
  if (dur && el > dur) { clearInterval(iv); net.leave(); process.exit(0); }
}, 1000 / 15);
