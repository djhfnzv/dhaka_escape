#!/usr/bin/env node
// mp_bot.mjs: co-op test bots for Nishi. Each bot joins a room with the real client (../net.js, ws transport), walks
// in a circle sending 15 Hz poses, says something in chat now and then, and logs what the room sends. One browser
// plus a couple of bots is enough to test remote players, name tags, chat, the player list and host migration.
//
//   node game/dev/mp_bot.mjs --room ABCDE                      join a room on ws://localhost:8766/ws
//   node game/dev/mp_bot.mjs --host                            host a new room (prints the code)
//   node game/dev/mp_bot.mjs --room ABCDE --bots 3 --radius 6  three bots, 6 m circles
//   options: --url ws://host:port/ws  --name Bot  --at x,z (circle centre; default: beside the first player seen,
//            else 0,0)  --follow (keep circling the first player seen)  --chat 12 (seconds between chat lines, 0 = off)
//            --duration 60 (seconds, 0 = until Ctrl+C)  --quiet  --inproc (no server: an in-process room from
//            ../netroom.js, for a self-test of the protocol)
// Exit code: 0 if every bot got its room and (with 2+ bots) saw the others' poses and chat; 1 otherwise.
import { createNet, createInprocTransport } from '../net.js';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const URL_ = opt('url', 'ws://localhost:8766/ws'), N = Math.max(1, +opt('bots', 1) || 1), R = +opt('radius', 5) || 5;
const CHAT = +opt('chat', 12), DURATION = +opt('duration', 0), QUIET = !!opt('quiet', false), INPROC = !!opt('inproc', false), FOLLOW = !!opt('follow', false);
let ROOM = opt('room', null), HOST = !!opt('host', false) || (!ROOM && INPROC) || !ROOM;
const at = String(opt('at', '')).split(',').map(Number);
const LINES = [['Over here!', 'এদিকে এসো!'], ['Nishi!', 'নিশি!'], ['Grab a car', 'গাড়ি নাও'], ['I am a bot, walking in circles.', 'আমি বট, গোল হয়ে হাঁটছি।']];
const LOOK = [{ female: false, skin: 0xd9a47c, shirt: 0xc0392b, lower: 0x2f5d3a, lowerType: 'lungi', hat: 'gamchha' }, { female: true, skin: 0xb57a52, shirt: 0x19a7a0, lower: 0xf6b93b, lowerType: 'salwar', hat: 'orna' }];
const log = (...a) => { if (!QUIET) console.log(new Date().toISOString().slice(11, 23), ...a); };

let room = null;
if (INPROC) { const { createRoomServer } = await import('../netroom.js'); room = createRoomServer({}); setInterval(() => room.tick(), 50); }

const bots = [];
async function startBot(k) {
  const name = (opt('name', 'Bot') + (N > 1 || k ? ' ' + (k + 1) : '')).slice(0, 18);
  const net = createNet({ log: (...a) => log(name, ...a) });
  const b = { k, name, net, gotRoom: false, posesFrom: new Set(), chatsFrom: new Set(), centre: Number.isFinite(at[0]) && Number.isFinite(at[1]) ? { x: at[0], z: at[1] } : null, ph: k * 2.1, alive: true };
  net.on('room', m => { b.gotRoom = true; log(name, `room ${m.code}: you #${m.you}, host #${m.host}, ${m.players.length} player(s), clock ${m.clock.t.toFixed(2)} h day ${m.clock.day}, quest ${m.quest.stage}${m.quest.accepted ? ' (accepted)' : ''}, ${m.loot.length} empty crate(s), ${m.barrels.length} barrel(s)`); });
  net.on('joined', p => log(name, `+ ${p.name} (#${p.id}) joined`));
  net.on('left', p => log(name, `- ${p.name} (#${p.id}) left`));
  net.on('host', h => log(name, `host is now #${h.id}${h.me ? ' (me)' : ''}`));
  net.on('chat', m => { if (m.from !== net.id) b.chatsFrom.add(m.from); log(name, `chat ${m.name}: ${m.text}`); });
  net.on('quest', m => log(name, `quest stage ${m.stage}${m.accepted ? ' accepted' : ''}`));
  net.on('loot', m => log(name, `loot ${m.i} emptied by #${m.by} (${m.left} s)`));
  net.on('barrel', m => log(name, `barrel at ${m.x}, ${m.z} by #${m.by}`));
  net.on('weather', m => log(name, `weather target ${m.target}`));
  net.on('error', m => log(name, `error: ${m.msg}`));
  net.on('status', s => log(name, `status ${s.state}${s.attempt ? ' #' + s.attempt : ''}`));
  net.on('close', c => { log(name, `closed: ${c.reason}`); b.alive = false; });
  const host = HOST && k === 0;
  const o = { mode: host ? 'host' : 'join', code: ROOM, name, look: LOOK[k % 2] };
  if (INPROC) Object.assign(o, { transport: 'inproc', room, peerId: 'bot' + k }); else Object.assign(o, { transport: 'ws', url: URL_ });
  const m = await net.connect(o);
  if (host) { ROOM = m.code; console.log(`[bot] hosting room ${m.code}`); }
  // walk: a circle around the centre, 15 Hz poses (net.sendPose throttles), chat every CHAT s
  let lastChat = Date.now() - (CHAT * 1000) * (1 - (k + 1) / (N + 1));
  b.timer = setInterval(() => {
    if (!net.inRoom) return;
    for (const [id, p] of net.players) if (p.raw) { b.posesFrom.add(id); if (!String(p.name).startsWith('Bot') && (!b.centre || FOLLOW)) b.centre = { x: p.raw.x + 3, z: p.raw.z + 3 }; } // circle beside a human
    const c = b.centre || { x: 0, z: 0 }; b.ph += 0.066 * 4.4 / R;
    const x = c.x + Math.cos(b.ph) * R, z = c.z + Math.sin(b.ph) * R, yaw = Math.atan2(Math.sin(b.ph), -Math.cos(b.ph)) + Math.PI; // facing along the circle
    net.sendPose({ x, y: 0, z, yaw, pitch: 0, anim: 'Run', veh: null });
    if (CHAT > 0 && Date.now() - lastChat > CHAT * 1000) { lastChat = Date.now(); const l = LINES[(Math.random() * LINES.length) | 0]; net.chat(Math.random() < 0.5 ? l[0] : l[1]); }
  }, 1000 / 30);
  bots.push(b); return b;
}

try {
  await startBot(0);
  for (let k = 1; k < N; k++) await startBot(k);
} catch (e) { console.error('[bot] could not connect:', e.message); process.exit(1); }

const stop = () => {
  for (const b of bots) { clearInterval(b.timer); b.net.leave(); }
  const ok = bots.every(b => b.gotRoom) && (N < 2 || bots.every(b => b.posesFrom.size >= N - 1 && (CHAT <= 0 || b.chatsFrom.size >= 1)));
  for (const b of bots) console.log(`[bot] ${b.name}: room ${b.gotRoom ? 'ok' : 'MISSING'}, poses from ${b.posesFrom.size} player(s), chat from ${b.chatsFrom.size}, rtt ${b.net.rttMs} ms`);
  console.log(ok ? '[bot] OK' : '[bot] FAILED');
  setTimeout(() => process.exit(ok ? 0 : 1), 150);
};
process.on('SIGINT', stop);
if (DURATION > 0) setTimeout(stop, DURATION * 1000);
