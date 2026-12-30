// acts.js: which of their clips people play, and when (characters.js wrapAnimated plays them). No game rules in here.
//   whole(ch, lo, moving)     for anyone who walks by locomote() (you, teammates, the bot friends): false while a one-shot
//                             has the whole body. Setting off in the middle of one hands it to the arms (drinking while
//                             walking) or breaks it off (stretching)
//   fidget(ch, st, dt, o)     standing about for a while: looks round, stretches, wipes the sweat off
//   survivor(n, dt, o)        the people of the story: at work, listening, talking, warming their hands at night
//   passer(c, dt, o)          the passers-by of day 0
//   SOLO: clips worth telling teammates about (net.js ANIMS)
import { makeRadio } from './stalls.js';
const rnd = (a, b) => a + Math.random() * (b - a);
export const ARMS = new Set(['Swing', 'Swing2', 'BatHeavy', 'HitReact', 'Eat', 'Drink', 'Bandage', 'Interact', 'Beckon', 'Wave', 'WipeSweat', 'LookAround']); // can be done walking
const LEGS = new Set(['JumpStart', 'Dodge']); // go on while moving
export const DOWN = new Set(['Death', 'Downed']); // lying down: who can no longer act (co-op)
export const SOLO = new Set([...ARMS, ...DOWN, 'JumpStart', 'Fall', 'Land', 'LandHard', 'Dodge', 'GetUp', 'Revive', 'PickUp', 'Search', 'BatIdle', 'Tired', 'Stretch', 'Sneak', 'Listen', 'Talk', 'Talk2', 'Talk3',
  'BenchSitDown', 'BenchSit', 'BenchTea', 'BenchTalk', 'BenchStandUp']);
export const NEXT = { BenchSitDown: 'BenchSit', BenchTea: 'BenchSit', BenchStandUp: 'Idle', GetUp: 'Idle', JumpStart: 'Fall', Land: 'Idle', LandHard: 'Idle', Death: 'Downed' }; // what a teammate's one-shot leads into
const NO_BAT = /^(Sit|Passenger|Pedal|Bench|Search|Revive|PickUp|Death|Downed|Enter|Exit|Mount|Dismount)/;
export const batInHand = ch => { const n = ch.doing(), H = ch.info?.[n]?.hold?.R; return !(H && H !== 'bat') && !NO_BAT.test(n || ''); };
export const once = (ch, n) => !!ch.info?.[n] && !ch.info[n].loop;
export function whole(ch, moving) {
  if (!ch.busy()) return false; const c = ch.current(); if (c === 'Death' || LEGS.has(c)) return true;
  if (!moving) return true; if (ARMS.has(c)) ch.act(c); return false;
}
const IDLE = ['LookAround', 'LookAround', 'Stretch', 'WipeSweat'];
export function fidget(ch, st, dt, { hot = true, first = 9 } = {}) {
  st.fid = (st.fid ?? rnd(first, first * 2)) - dt; if (st.fid > 0) return false;
  st.fid = rnd(9, 22); let c = IDLE[Math.random() * IDLE.length | 0]; if (c === 'WipeSweat' && !hot) c = 'LookAround'; return ch.once(c, 0.3);
}
export const pace = (ch, clip, v, lo = 0.6, hi = 2) => { const s = ch.speeds?.[clip]; return Math.min(hi, Math.max(lo, v / ((s && Math.hypot(s[0], s[1])) || (clip === 'Run' ? 4 : 1.3)))); }; // so that the feet do not slide
const TALK = ['Talk', 'Talk2', 'Talk3'];
const talk = st => { if (!st.talk || (st.talkT -= 1) < 0) { st.talk = TALK[Math.random() * 3 | 0]; st.talkT = 260; } return st.talk; };

export function createActs({ THREE }) {
  const lam = c => new THREE.MeshLambertMaterial({ color: c }), box = (w, h, d, c, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lam(c)); m.position.set(x, y, z); m.castShadow = true; return m; };
  const JOB = { nusrat: 'Tend', babul: 'Squat', sumon: 'Hammer', imran: 'Radio' };
  const GEAR = { // what the work needs, before the one who does it
    Hammer() { const g = new THREE.Group(); g.add(box(0.5, 0.05, 0.2, 0x8a6238, 0, 0.2, 0.42), box(0.06, 0.18, 0.18, 0x5d4126, -0.18, 0.09, 0.42), box(0.06, 0.18, 0.18, 0x5d4126, 0.18, 0.09, 0.42)); return g; },
    Radio() { const g = makeRadio(THREE); g.position.set(-0.03, 0.2, 0.27); g.rotation.set(-0.35, Math.PI, 0); return g; },
    Tend() { const g = new THREE.Group(); g.add(box(0.44, 0.24, 0.26, 0xf1efe8, 0, 0.12, 0.6), box(0.16, 0.012, 0.05, 0xc62828, 0, 0.246, 0.6), box(0.05, 0.012, 0.16, 0xc62828, 0, 0.246, 0.6)); return g; }, // her medical box
  };
  function gear(n, clip) { const G = n.gear ||= {}; for (const k in G) G[k].visible = k === clip; if (GEAR[clip] && !G[clip] && n.g) n.g.add(G[clip] = GEAR[clip]()); }

  // o: { v: m/s, dp: metres to the player, talking, night, atFire, danger: a Nishi close by, greet }
  function survivor(n, dt, o) {
    const ch = n.ch, st = n.act ||= {}; if (!ch) return; let clip = 'Idle', ts = 1, fade = 0.4;
    const moving = o.v > 0.25;
    if (st.pouring && ch.doing() !== 'PourTea') { st.pouring.visible = true; st.pouring = null; } // (back on the stove)
    if (moving) { clip = o.v > 2.2 ? 'Run' : 'Walk'; ts = pace(ch, clip, o.v); st.fid = undefined; }
    else {
      if (o.danger && !((st.scareT -= dt) > 0) && ch.has('Scared')) { st.scareT = 7; ch.once('Scared', 0.12); }
      if (o.greet && ch.once('Wave', 0.2)) st.fid = 8;
      if (ch.busy()) return void gear(n, null);
      const post = n.atPost && n.post && !o.turn;
      if (o.talking) clip = talk(st);
      else if (post) {
        clip = n.post.anim;
        if (clip === 'StirTea' && o.kettle?.visible && ch.has('PourTea') && (st.pour = (st.pour ?? rnd(6, 12)) - dt) < 0) { st.pour = rnd(12, 24); ch.once('PourTea', 0.35); o.kettle.visible = false; st.pouring = o.kettle; return; }
      } else if (o.dp < 4.5) {
        clip = ch.has('Listen') ? 'Listen' : 'Talk';
      } else if (o.beckon && !((st.beckT -= dt) > 0) && ch.has('Beckon')) { st.beckT = rnd(3, 5); ch.once('Beckon', 0.25); return; }
      else if (o.night && o.atFire && ch.has('SitFire')) { clip = 'SitFire'; fade = 0.6; }
      else if (!o.night && o.works !== false && JOB[n.id] && ch.info) { clip = JOB[n.id]; fade = 0.6; }
      else if (ch.info && fidget(ch, st, dt, { hot: !o.night })) return void gear(n, null);
    }
    gear(n, clip); ch.play(clip, fade, ts);
  }
  // o: { v, dp, car: a vehicle coming fast, close by }. Returns true when they take fright (main.js sends them running)
  function passer(c, dt, o) {
    const ch = c.ch, st = c.act ||= { way: Math.random() }; let fright = false;
    st.run = (st.run || 0) - dt;
    if (o.car && st.run <= 0 && ch.has('Scared')) { st.run = 6; fright = true; ch.endAct(0.1); if (o.v < 0.6) ch.once('Scared', 0.1, { speed: 1.5 }); }
    if (whole(ch, o.v > 0.6)) return fright;
    if (o.v > 0.25) { const n = st.run > 0 && ch.has('RunScared') ? 'RunScared' : o.v > 2.2 ? 'Run' : 'Walk'; ch.play(n, 0.3, pace(ch, n, o.v)); if (n === 'Walk' && st.way < 0.12 && ch.info) ch.act('PhoneTalk', { fade: 0.4 }); return fright; }
    if (st.way < 0.24 && ch.info) { ch.endAct(0); ch.play('PhoneTalk', 0.4); }
    else if (!(ch.info && fidget(ch, st, dt, { first: 3 }))) ch.play('Idle', 0.3);
    return fright;
  }
  return { survivor, passer, gear };
}
