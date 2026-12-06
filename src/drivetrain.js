// Realistic manual-transmission drivetrain model.
//
// Models a real engine + clutch + gearbox so that:
//  - the clutch must be pressed to change gear and to pull away from rest
//  - releasing the clutch too fast at low rpm STALLS the engine
//  - the clutch slips (bites) during engagement, transmitting partial torque
//  - engine braking slows the car when you lift off in gear
//  - there is a real torque curve, idle governor and a redline limiter
//
// Sign convention: everything engine-side is a positive angular speed.
// Reverse gear has a negative ratio, so a positive engine rotation drives
// the wheels backwards.

const RPM_TO_RAD = (2 * Math.PI) / 60; // rpm -> rad/s
const RAD_TO_RPM = 60 / (2 * Math.PI);

// Gear ratios (typical hatchback). Index 0 = neutral, -1 handled separately.
export const GEARS = {
  reverse: -3.6,
  neutral: 0,
  forward: [3.55, 2.05, 1.38, 1.03, 0.82, 0.68], // gears 1..6
};

const FINAL_DRIVE = 3.9;
const WHEEL_RADIUS = 0.34; // metres

// Engine characteristics
const IDLE_RPM = 900;
const STALL_RPM = 380;
const REDLINE_RPM = 6800;
const MAX_RPM = 7200;
const ENGINE_INERTIA = 0.42; // kg m^2 (flywheel + rotating mass) — resists dying
const MAX_TORQUE = 230; // Nm peak combustion torque

// Torque curve: normalised combustion torque vs rpm (0..1)
const TORQUE_CURVE = [
  [0, 0.35],
  [850, 0.55],
  [1500, 0.72],
  [2200, 0.86],
  [3000, 0.97],
  [3800, 1.0],
  [4600, 0.98],
  [5400, 0.9],
  [6200, 0.78],
  [6800, 0.6],
  [7200, 0.35],
];

// Clutch maximum transmittable torque at full engagement
const CLUTCH_MAX_TORQUE = 250; // Nm

function lerpCurve(curve, x) {
  if (x <= curve[0][0]) return curve[0][1];
  const last = curve[curve.length - 1];
  if (x >= last[0]) return last[1];
  for (let i = 0; i < curve.length - 1; i++) {
    const [x0, y0] = curve[i];
    const [x1, y1] = curve[i + 1];
    if (x >= x0 && x <= x1) {
      const t = (x - x0) / (x1 - x0);
      return y0 + (y1 - y0) * t;
    }
  }
  return last[1];
}

export class Drivetrain {
  constructor() {
    this.gear = 0; // -1 reverse, 0 neutral, 1..6 forward
    this.engineOn = false;
    this.rpm = 0;
    this.omega = 0; // engine angular velocity (rad/s)

    // Inputs (0..1)
    this.throttle = 0;
    this.clutchPedal = 1; // 1 = fully pressed (disengaged), 0 = released (engaged)

    // Learner aid: like a driving-school / modern car, protect against stalling.
    // ON by default so the car genuinely drives; press G to turn it off for
    // true, unforgiving stall behaviour.
    this.antiStall = true;

    // Outputs for the rest of the sim
    this.driveForce = 0; // N at the contact patch (signed)
    this.wheelTorque = 0;
    this.slipping = false;
    this.stalled = false;
  }

  start() {
    this.engineOn = true;
    this.stalled = false;
    this.rpm = IDLE_RPM;
    this.omega = IDLE_RPM * RPM_TO_RAD;
  }

  stall() {
    this.engineOn = false;
    this.stalled = true;
    this.rpm = 0;
    this.omega = 0;
  }

  get ratio() {
    if (this.gear === 0) return 0;
    if (this.gear === -1) return GEARS.reverse * FINAL_DRIVE;
    return GEARS.forward[this.gear - 1] * FINAL_DRIVE;
  }

  gearLabel() {
    if (this.gear === -1) return 'R';
    if (this.gear === 0) return 'N';
    return String(this.gear);
  }

  // Net combustion torque at a given rpm & throttle, minus internal friction.
  engineTorque(rpm, throttle) {
    if (!this.engineOn) return 0;
    const combustion = throttle * MAX_TORQUE * lerpCurve(TORQUE_CURVE, rpm);
    // Internal friction / pumping losses (engine braking source)
    const friction = 14 + rpm * 0.0065;
    // Redline soft limiter: cut fuel above redline
    let limiter = 1;
    if (rpm > REDLINE_RPM) limiter = Math.max(0, 1 - (rpm - REDLINE_RPM) / 200);
    return combustion * limiter - friction;
  }

  /**
   * Advance the drivetrain one step.
   * @param {number} dt   timestep (s)
   * @param {number} wheelSpeed  signed forward ground speed of drive wheels (m/s)
   * @returns {number} drive force to apply at the wheels (N, signed)
   */
  update(dt, wheelSpeed) {
    const ratio = this.ratio;

    // Idle governor: a real ECU feeds fuel to hold idle, even under a light
    // clutch load. This lets you idle-crawl away in 1st with a gentle clutch —
    // but if you dump the clutch, the load torque swamps the governor and the
    // engine still dies. Governor is capped so it can't out-muscle a real dump.
    let throttle = this.throttle;
    if (this.engineOn && this.rpm < IDLE_RPM + 200) {
      const governor = Math.min(0.55, Math.max(0, (IDLE_RPM + 150 - this.rpm) / 700));
      throttle = Math.max(throttle, governor);
    }

    // Wheel-side engine-equivalent angular speed (what the gearbox output asks of the engine)
    const wheelOmega = wheelSpeed / WHEEL_RADIUS; // rad/s of wheel
    const transOmega = wheelOmega * ratio; // engine-side rad/s implied by wheels

    const engagement = 1 - this.clutchPedal; // 0..1 (1 = fully engaged)

    this.driveForce = 0;
    this.slipping = false;

    if (!this.engineOn) {
      // Engine off: it just spins down / stays dead.
      this.omega = Math.max(0, this.omega - 6 * dt * this.omega);
      this.rpm = this.omega * RAD_TO_RPM;
      // No drive, but engine braking is gone too. Freewheel.
      return 0;
    }

    if (this.gear === 0 || engagement < 0.03) {
      // ---- Free-revving: clutch disengaged or in neutral ----
      const T = this.engineTorque(this.rpm, throttle);
      this.omega += (T / ENGINE_INERTIA) * dt;
      this.omega = Math.max(0, this.omega);
      this.rpm = this.omega * RAD_TO_RPM;
      if (this.rpm > MAX_RPM) { this.rpm = MAX_RPM; this.omega = MAX_RPM * RPM_TO_RAD; }
      // A free engine won't stall (throttle-blip / idle governor keeps it alive)
      if (this.rpm < STALL_RPM && this.engineOn && !this.antiStall) this.stall();
      return 0;
    }

    // ---- In gear with the clutch (at least partly) engaged ----
    const slip = this.omega - transOmega; // >0 engine faster than wheels
    const clutchCapacity = engagement * CLUTCH_MAX_TORQUE;
    const engineT = this.engineTorque(this.rpm, throttle);

    // When the clutch is basically out it's a rigid, locked connection: the
    // engine rpm is dictated by wheel speed through the gearing. This is what
    // makes each gear have a real top speed (the rev limiter cuts power at the
    // redline instead of the clutch feeding unlimited torque).
    const locked = engagement > 0.85;
    if (locked) {
      let lockRpm = Math.abs(transOmega) * RAD_TO_RPM;
      if (lockRpm < STALL_RPM) {
        if (!this.antiStall) { this.stall(); return 0; }
        // Anti-stall: hold the engine near idle and let the clutch slip so the
        // car creeps instead of dying.
        lockRpm = IDLE_RPM * 0.75;
      }
      lockRpm = Math.min(lockRpm, MAX_RPM); // rev limiter ceiling
      this.rpm = lockRpm;
      this.omega = lockRpm * RPM_TO_RAD;
      const eT = this.engineTorque(this.rpm, throttle);
      this.wheelTorque = eT * ratio;
      this.driveForce = this.wheelTorque / WHEEL_RADIUS;
      return this.driveForce;
    }

    // Slipping clutch: kinetic friction transmits up to the clutch capacity,
    // acting to reduce the slip.
    this.slipping = true;
    const dir = Math.sign(slip) || 1;
    const clutchTorque = dir * clutchCapacity;

    // Engine side: combustion torque minus what the clutch drags off it.
    this.omega += ((engineT - clutchTorque) / ENGINE_INERTIA) * dt;
    this.omega = Math.max(0, this.omega);
    this.rpm = this.omega * RAD_TO_RPM;
    if (this.rpm > MAX_RPM) { this.rpm = MAX_RPM; this.omega = MAX_RPM * RPM_TO_RAD; }

    // Stall if the engine is dragged below stall speed (classic clutch dump).
    if (this.rpm < STALL_RPM) {
      if (!this.antiStall) { this.stall(); return 0; }
      // Anti-stall: floor the engine at a low idle; the clutch keeps slipping
      // and still transmits torque, so the car crawls off instead of dying.
      this.omega = Math.max(this.omega, IDLE_RPM * 0.65 * RPM_TO_RAD);
      this.rpm = this.omega * RAD_TO_RPM;
    }

    // Wheel side gets the clutch torque through the gears.
    this.wheelTorque = clutchTorque * ratio;
    this.driveForce = this.wheelTorque / WHEEL_RADIUS;

    return this.driveForce;
  }
}

export const ENGINE_CONST = { IDLE_RPM, STALL_RPM, REDLINE_RPM, MAX_RPM, WHEEL_RADIUS };
