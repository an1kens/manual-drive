// Keyboard + mouse input with smooth analog ramping, so a digital keyboard
// still gives you progressive pedals (essential for feeling the clutch bite).
//
// Clutch has TWO ways to control it, because "slowly" is the whole point:
//   1. Shift  -> spring-loaded clutch: press = fully in, release = eases out
//                gently by itself (so "release slowly" = just let go of Shift).
//   2. [ and ] -> a clutch you can park anywhere: hold ] to press it in a bit,
//                hold [ to let it out a bit. It STAYS where you stop, so you can
//                sit right on the bite point.
//   3. Drag the on-screen CLU / BRK / GAS bars with the mouse for exact control.

export class Input {
  constructor() {
    this.keys = new Set();
    this.throttle = 0;
    this.brake = 0;
    this.clutch = 0; // 0 released (engaged), 1 fully pressed (disengaged)
    this.steer = 0;
    this.handbrake = 0;

    this._clutchMode = 'idle'; // 'idle' | 'spring' | 'hold'
    this._override = { throttle: null, brake: null, clutch: null };

    this.pending = [];

    window.addEventListener('keydown', (e) => this._onKey(e, true));
    window.addEventListener('keyup', (e) => this._onKey(e, false));
    window.addEventListener('blur', () => this.keys.clear());
  }

  _onKey(e, down) {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.preventDefault();

    if (down && !e.repeat) {
      switch (k) {
        case 'e': this.pending.push({ type: 'shiftUp' }); break;
        case 'q': this.pending.push({ type: 'shiftDown' }); break;
        case 'r': this.pending.push({ type: 'gear', gear: -1 }); break;
        case '0': this.pending.push({ type: 'gear', gear: 0 }); break;
        case '1': case '2': case '3': case '4': case '5': case '6':
          this.pending.push({ type: 'gear', gear: Number(k) }); break;
        case 'Enter': this.pending.push({ type: 'ignition' }); break;
        case 'z': this.pending.push({ type: 'indicator', side: 'L' }); break;
        case 'x': this.pending.push({ type: 'indicator', side: 'R' }); break;
        case 'l': this.pending.push({ type: 'lights' }); break;
        case 'h': this.pending.push({ type: 'horn', down: true }); break;
        case 'v': this.pending.push({ type: 'camera' }); break;
        case 'g': this.pending.push({ type: 'assist' }); break;
        case 'p': this.pending.push({ type: 'reset' }); break;
      }
    }
    if (!down && k === 'h') this.pending.push({ type: 'horn', down: false });

    if (down) this.keys.add(k); else this.keys.delete(k);
  }

  has(...ks) { return ks.some((k) => this.keys.has(k)); }

  static approach(cur, target, up, down, dt) {
    const rate = target > cur ? up : down;
    const step = rate * dt;
    if (Math.abs(target - cur) <= step) return target;
    return cur + Math.sign(target - cur) * step;
  }

  // Called by the draggable HUD pedals. value 0..1, or null to release control.
  setDrag(name, value) { this._override[name] = value; }
  clearDrag(name) { this._override[name] = null; }

  update(dt) {
    const gasT = this.has('w', 'ArrowUp') ? 1 : 0;
    const brakeT = this.has('s', 'ArrowDown') ? 1 : 0;
    const hbT = this.has(' ') ? 1 : 0;

    let steerT = 0;
    if (this.has('a', 'ArrowLeft')) steerT -= 1;
    if (this.has('d', 'ArrowRight')) steerT += 1;

    this.throttle = Input.approach(this.throttle, gasT, 3.2, 4.5, dt);
    this.brake = Input.approach(this.brake, brakeT, 4.0, 5.0, dt);
    this.handbrake = Input.approach(this.handbrake, hbT, 8, 8, dt);

    // ---- Clutch: fine control that can be parked at the bite point ----
    const FINE = 0.7;      // fine adjust speed (full travel ~1.4s)
    const PRESS = 6.0;     // Shift press-in speed (quick)
    const RELEASE = 0.5;   // Shift auto-release speed (gentle, feather-able)
    if (this.has(']')) {
      this.clutch = Math.min(1, this.clutch + FINE * dt);
      this._clutchMode = 'hold';
    } else if (this.has('[')) {
      this.clutch = Math.max(0, this.clutch - FINE * dt);
      this._clutchMode = 'hold';
    } else if (this.has('Shift')) {
      this.clutch = Input.approach(this.clutch, 1, PRESS, PRESS, dt);
      this._clutchMode = 'spring';
    } else if (this._clutchMode === 'spring') {
      this.clutch = Input.approach(this.clutch, 0, RELEASE, RELEASE, dt);
      if (this.clutch <= 0) this._clutchMode = 'idle';
    }
    // In 'hold' mode with no key pressed, the clutch simply stays put.

    // Mouse-drag overrides win over keys
    if (this._override.throttle !== null) this.throttle = this._override.throttle;
    if (this._override.brake !== null) this.brake = this._override.brake;
    if (this._override.clutch !== null) { this.clutch = this._override.clutch; this._clutchMode = 'hold'; }

    const steerRate = steerT === 0 ? 3.0 : 2.2;
    this.steer = Input.approach(this.steer, steerT, steerRate, steerRate, dt);
  }

  drainEvents() {
    const ev = this.pending;
    this.pending = [];
    return ev;
  }
}
