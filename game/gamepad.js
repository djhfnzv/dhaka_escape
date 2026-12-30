// gamepad.js: Xbox / PlayStation style controllers through the browser Gamepad API ("standard" mapping).
//
// Buttons become the same keyboard events the game already handles (so every guard in main.js applies unchanged);
// the sticks and triggers are read as analogue values for walking, looking, steering, throttle and brake.
//
//   Left stick   walk / steer              Right stick  look around
//   RT           attack on foot, throttle  LT           brake / reverse
//   A            jump, handbrake           B            talk / loot / use (E)
//   X            get in / out (F)          Y            torch / headlights (T)
//   LB           1st / 3rd person (Tab)    RB           attack on foot, horn or bell in a vehicle
//   L3 (click)   sprint until you stop     R3 (click)   build a fire barrel (C)
//   D-pad        up food, right water, down medkit, left fuel can (in a vehicle) or upgrade bat (on foot)
//   View / Back  city map (M)              Menu / Start pause; on menus: the main button (A works too)
//
// API: const pad = createGamepad();
//      pad.poll(ctx) once per frame, ctx = { screen: 'game'|'start'|'create'|'pause'|'dead'|'map', inVehicle, swing(),
//                                            press(id) (click a menu button), pause() }
//      pad.state  { active, mx, mz, lookX, lookY, throttle, brake, sprint, name }
//      pad.rumble(strong, weak, ms)

const STD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const dead = (v, d = 0.16) => { const a = Math.abs(v); return a < d ? 0 : Math.sign(v) * Math.min(1, (a - d) / (1 - d)); };
const curve = v => Math.sign(v) * v * v; // finer control near the centre for looking

export function createGamepad({ onConnect, onDisconnect } = {}) {
  const state = { active: false, mx: 0, mz: 0, lookX: 0, lookY: 0, throttle: 0, brake: 0, sprint: false, name: '' };
  let index = -1, prev = [], sprintLatch = false, rtWas = false;
  const held = new Set(); // keyboard codes we are holding down for the game

  addEventListener('gamepadconnected', e => { if (index < 0) { index = e.gamepad.index; state.name = e.gamepad.id; onConnect?.(e.gamepad); } });
  addEventListener('gamepaddisconnected', e => {
    if (e.gamepad.index !== index) return;
    index = -1; state.active = false; releaseAll(); onDisconnect?.(e.gamepad);
  });

  const send = (code, down) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
  function hold(code, on) { if (on && !held.has(code)) { held.add(code); send(code, true); } else if (!on && held.has(code)) { held.delete(code); send(code, false); } }
  function releaseAll() { for (const c of [...held]) hold(c, false); Object.assign(state, { mx: 0, mz: 0, lookX: 0, lookY: 0, throttle: 0, brake: 0, sprint: false, swingHeld: false }); }

  function pad() {
    const list = navigator.getGamepads ? navigator.getGamepads() : [];
    if (index >= 0 && list[index]) return list[index];
    for (const g of list) if (g && g.connected) { index = g.index; state.name = g.id; return g; } // connected before the page loaded
    return null;
  }

  function poll(ctx) {
    const g = pad();
    if (!g) { if (state.active) { state.active = false; releaseAll(); } return; }
    const b = i => !!(g.buttons[i] && (g.buttons[i].pressed || g.buttons[i].value > 0.5));
    const val = i => (g.buttons[i] ? g.buttons[i].value : 0);
    const down = i => b(i) && !prev[i]; // pressed this frame
    const anyInput = g.buttons.some((x, i) => x && x.pressed && !prev[i]) || g.axes.some(a => Math.abs(a) > 0.4);
    if (anyInput) state.active = true;
    if (!state.active) { prev = g.buttons.map(x => !!(x && x.pressed)); return; }

    // menus: A or Start presses the screen's main button, B goes back where there is a back
    if (ctx.screen !== 'game' && ctx.screen !== 'map') {
      releaseAll();
      if (down(STD.A) || down(STD.START)) ctx.press(ctx.screen);
      if (down(STD.B) && ctx.screen === 'create') ctx.press('back');
      prev = g.buttons.map((x, i) => b(i)); return;
    }
    if (ctx.screen === 'map') { // the city map: View or B closes it
      releaseAll();
      if (down(STD.BACK) || down(STD.B)) { send('KeyM', true); send('KeyM', false); }
      prev = g.buttons.map((x, i) => b(i)); return;
    }

    // analogue
    const lx = dead(g.axes[0] || 0), ly = dead(g.axes[1] || 0);
    state.mx = lx; state.mz = ly;
    state.lookX = curve(dead(g.axes[2] || 0, 0.12)); state.lookY = curve(dead(g.axes[3] || 0, 0.12));
    state.throttle = ctx.inVehicle ? val(STD.RT) : 0; state.brake = ctx.inVehicle ? val(STD.LT) : 0;
    if (down(STD.L3)) sprintLatch = !sprintLatch;
    if (Math.hypot(lx, ly) < 0.2 || ctx.inVehicle) sprintLatch = false; // stopping ends the sprint
    state.sprint = sprintLatch;

    // held buttons
    hold('Space', b(STD.A)); // jump on foot, handbrake in a vehicle
    // one-shot buttons: a key press the game already understands
    const tap = code => { send(code, true); send(code, false); };
    if (down(STD.B)) tap('KeyE');
    if (down(STD.X)) tap('KeyF');
    if (down(STD.Y)) tap('KeyT');
    if (down(STD.LB)) tap('Tab');
    if (down(STD.R3)) tap('KeyC');
    if (down(STD.BACK)) tap('KeyM');
    if (down(STD.UP)) tap('Digit1');
    if (down(STD.RIGHT)) tap('Digit2');
    if (down(STD.DOWN)) tap('Digit3');
    if (down(STD.LEFT)) tap(ctx.inVehicle ? 'KeyR' : 'KeyV');
    if (down(STD.START)) ctx.pause();
    hold('KeyH', ctx.inVehicle && b(STD.RB)); // the horn sounds while RB is held
    if (!ctx.inVehicle) {
      const rt = val(STD.RT) > 0.5;
      if (down(STD.RB) || (rt && !rtWas)) ctx.swing();
      rtWas = rt; state.swingHeld = rt || b(STD.RB); // (held: the overhead blow)
    }
    prev = g.buttons.map((x, i) => b(i));
  }

  function rumble(strong = 0.6, weak = 0.4, ms = 160) {
    const g = state.active && pad(); const a = g && g.vibrationActuator;
    if (a && a.playEffect) a.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
  }

  return { poll, state, rumble };
}
