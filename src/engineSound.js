// Lightweight synthesized engine note whose pitch tracks rpm.
export class EngineSound {
  constructor() {
    this.ctx = null;
    this.enabled = false;
  }

  start() {
    if (this.ctx) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.0;
      this.master.connect(this.ctx.destination);

      this.osc1 = this.ctx.createOscillator();
      this.osc1.type = 'sawtooth';
      this.osc2 = this.ctx.createOscillator();
      this.osc2.type = 'square';

      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 900;

      this.osc1.connect(this.filter);
      this.osc2.connect(this.filter);
      this.filter.connect(this.master);
      this.osc1.start();
      this.osc2.start();
      this.enabled = true;
    } catch (e) {
      this.enabled = false;
    }
  }

  update(rpm, throttle, on) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    if (!on || rpm < 1) {
      this.master.gain.setTargetAtTime(0, t, 0.1);
      return;
    }
    // Base frequency from engine order
    const base = 22 + (rpm / 60) * 2.0;
    this.osc1.frequency.setTargetAtTime(base, t, 0.03);
    this.osc2.frequency.setTargetAtTime(base * 0.5, t, 0.03);
    this.filter.frequency.setTargetAtTime(500 + rpm * 0.35, t, 0.05);
    const vol = 0.04 + throttle * 0.11 + Math.min(0.05, rpm / 90000);
    this.master.gain.setTargetAtTime(vol, t, 0.05);
  }

  horn(on) {
    if (!this.enabled) return;
    if (on && !this._horn) {
      this._horn = this.ctx.createOscillator();
      this._hornG = this.ctx.createGain();
      this._horn.type = 'square';
      this._horn.frequency.value = 400;
      this._hornG.gain.value = 0.12;
      this._horn.connect(this._hornG);
      this._hornG.connect(this.ctx.destination);
      this._horn.start();
    } else if (!on && this._horn) {
      this._horn.stop();
      this._horn.disconnect();
      this._horn = null;
    }
  }
}
