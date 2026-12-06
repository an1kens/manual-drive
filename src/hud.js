import { ENGINE_CONST } from './drivetrain.js';

export class HUD {
  constructor() {
    this.tacho = document.getElementById('tacho').getContext('2d');
    this.speedo = document.getElementById('speedo').getContext('2d');
    this.wheel = document.getElementById('wheel').getContext('2d');

    this.gearValue = document.getElementById('gearValue');
    this.pGas = document.getElementById('pGas');
    this.pBrake = document.getElementById('pBrake');
    this.pClutch = document.getElementById('pClutch');

    this.stallWarn = document.getElementById('stallWarn');
    this.assistWarn = document.getElementById('assistWarn');
    this.hbWarn = document.getElementById('hbWarn');
    this.lightWarn = document.getElementById('lightWarn');
    this.indL = document.getElementById('indL');
    this.indR = document.getElementById('indR');

    this.objective = document.getElementById('objective');
    this.coach = document.getElementById('coach');
    this._coachTimer = 0;
    this._lastCoach = '';
  }

  _drawGauge(ctx, opts) {
    const { value, max, redline, label, unit, ticks } = opts;
    const W = ctx.canvas.width, cx = W / 2, cy = W / 2, r = W / 2 - 16;
    ctx.clearRect(0, 0, W, W);

    const start = Math.PI * 0.75;
    const end = Math.PI * 2.25;
    const span = end - start;

    // Base arc
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#1b2230';
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, end);
    ctx.stroke();

    // Redline zone
    if (redline != null) {
      const rl = start + (redline / max) * span;
      ctx.strokeStyle = '#ff3b30';
      ctx.beginPath();
      ctx.arc(cx, cy, r, rl, end);
      ctx.stroke();
    }

    // Value arc
    const frac = Math.max(0, Math.min(1, value / max));
    ctx.strokeStyle = redline != null && value >= redline ? '#ff3b30' : '#ffb703';
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, start + frac * span);
    ctx.stroke();

    // Ticks + numbers
    ctx.fillStyle = '#8493a8';
    ctx.font = '11px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= ticks; i++) {
      const a = start + (i / ticks) * span;
      const n = Math.round((i / ticks) * max);
      const tx = cx + Math.cos(a) * (r - 26);
      const ty = cy + Math.sin(a) * (r - 26);
      ctx.fillText(String(n), tx, ty);
    }

    // Needle
    const a = start + frac * span;
    ctx.strokeStyle = '#f4f6fb';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * (r - 8), cy + Math.sin(a) * (r - 8));
    ctx.stroke();
    ctx.fillStyle = '#f4f6fb';
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();

    // Center readout
    ctx.fillStyle = '#e8edf5';
    ctx.font = 'bold 26px system-ui';
    ctx.fillText(label, cx, cy + r * 0.45);
    ctx.fillStyle = '#7f8ea6';
    ctx.font = '10px system-ui';
    ctx.fillText(unit, cx, cy + r * 0.45 + 18);
  }

  _drawWheel(ctx, steer) {
    const W = ctx.canvas.width, cx = W / 2, cy = W / 2, r = W / 2 - 12;
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(steer * 2.2); // visual lock ~2.2 rad each way

    ctx.strokeStyle = '#0b0e14';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#2a3140';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    // Spokes
    ctx.strokeStyle = '#2a3140';
    ctx.lineWidth = 8;
    for (const ang of [Math.PI / 2, Math.PI * (7 / 6), Math.PI * (11 / 6)]) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(ang) * (r - 4), Math.sin(ang) * (r - 4));
      ctx.stroke();
    }
    ctx.fillStyle = '#ffb703';
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  showCoach(msg, ms = 3000) {
    if (msg === this._lastCoach && this.coach.classList.contains('show')) {
      this._coachTimer = ms;
      return;
    }
    this._lastCoach = msg;
    this.coach.textContent = msg;
    this.coach.classList.add('show');
    this._coachTimer = ms;
  }

  setObjective(html) {
    this.objective.innerHTML = html;
  }

  update(dt, s) {
    this._drawGauge(this.tacho, {
      value: s.rpm / 1000, max: 8, redline: ENGINE_CONST.REDLINE_RPM / 1000,
      label: String(Math.round(s.rpm)), unit: 'rpm', ticks: 8,
    });
    this._drawGauge(this.speedo, {
      value: Math.abs(s.speed), max: 180, redline: null,
      label: String(Math.round(Math.abs(s.speed))), unit: 'km/h', ticks: 9,
    });
    this._drawWheel(this.wheel, s.steer);

    this.gearValue.textContent = s.gear;
    this.gearValue.style.color = s.gear === 'R' ? '#ff3b30' : s.gear === 'N' ? '#8493a8' : '#ffb703';

    this.pGas.style.height = (s.throttle * 100) + '%';
    this.pBrake.style.height = (s.brake * 100) + '%';
    this.pClutch.style.height = (s.clutch * 100) + '%';

    this.stallWarn.classList.toggle('on', s.stalled);
    this.assistWarn.classList.toggle('on', s.assist);
    this.hbWarn.classList.toggle('on', s.handbrake);
    this.lightWarn.classList.toggle('on', s.lights);
    this.indL.classList.toggle('on', s.indL);
    this.indR.classList.toggle('on', s.indR);

    if (this._coachTimer > 0) {
      this._coachTimer -= dt * 1000;
      if (this._coachTimer <= 0) this.coach.classList.remove('show');
    }
  }
}
