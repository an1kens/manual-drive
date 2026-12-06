import * as THREE from 'three';
import * as CANNON from 'cannon-es';

import { Drivetrain, ENGINE_CONST } from './drivetrain.js';
import { Input } from './input.js';
import { Vehicle } from './vehicle.js';
import { Environment } from './environment.js';
import { Traffic } from './traffic.js';
import { HUD } from './hud.js';
import { EngineSound } from './engineSound.js';

// ---------------- Renderer / Scene ----------------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

// Late-afternoon palette: deep blue overhead fading to a warm, hazy horizon
const SKY_TOP = new THREE.Color(0x3f6fb0);
const SKY_HORIZON = new THREE.Color(0xf0c9a2);

const scene = new THREE.Scene();
scene.background = SKY_HORIZON.clone();
scene.fog = new THREE.Fog(SKY_HORIZON.clone(), 140, 520);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(0, 6, -10);

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// Sky dome (gradient shader). Follows the camera so it never clips.
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(900, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { top: { value: SKY_TOP }, horizon: { value: SKY_HORIZON } },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; varying vec3 vDir;
      void main() { float h = clamp(vDir.y, 0.0, 1.0); gl_FragColor = vec4(mix(horizon, top, pow(h, 0.55)), 1.0); }`,
  })
);
sky.renderOrder = -1;
scene.add(sky);

// Lights — a low, warm sun for long shadows. The sun and its shadow camera
// follow the car so shadows work anywhere on the course.
const SUN_OFFSET = new THREE.Vector3(-70, 55, -45);
const sun = new THREE.DirectionalLight(0xffd9a8, 3.0);
sun.position.copy(SUN_OFFSET);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -60; sun.shadow.camera.right = 60;
sun.shadow.camera.top = 60; sun.shadow.camera.bottom = -60;
sun.shadow.camera.far = 250;
sun.shadow.bias = -0.0004;
scene.add(sun);
scene.add(sun.target);
scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x4d4030, 0.9));

// ---------------- Physics ----------------
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
world.broadphase = new CANNON.SAPBroadphase(world);
world.defaultContactMaterial.friction = 0.3;

const groundMaterial = new CANNON.Material('ground');
const wheelMaterial = new CANNON.Material('wheel');
world.addContactMaterial(new CANNON.ContactMaterial(groundMaterial, wheelMaterial, {
  friction: 0.9, restitution: 0,
}));

// ---------------- World objects ----------------
const env = new Environment(scene, world, groundMaterial);
const vehicle = new Vehicle(scene, world, groundMaterial);
vehicle.chassisBody.linearDamping = 0.04;
vehicle.resetTo(env.startPos, env.startYaw);
const traffic = new Traffic(scene, world, env.roundabout);

// ---------------- Guide marker (next checkpoint) ----------------
// A glowing ground ring, a tall light beam visible from far away, and a
// bobbing chevron — so it's always obvious where the lesson wants you to go.
const GUIDE = 0xffb703;
const guide = new THREE.Group();
const guideRing = new THREE.Mesh(
  new THREE.RingGeometry(2.4, 3.0, 48),
  new THREE.MeshBasicMaterial({ color: GUIDE, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
);
guideRing.rotation.x = -Math.PI / 2;
guideRing.position.y = 0.06;
guide.add(guideRing);
const guideBeam = new THREE.Mesh(
  new THREE.CylinderGeometry(0.7, 1.1, 40, 24, 1, true),
  new THREE.MeshBasicMaterial({ color: GUIDE, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide })
);
guideBeam.position.y = 20;
guide.add(guideBeam);
const guideChevron = new THREE.Mesh(
  new THREE.ConeGeometry(0.9, 1.6, 4),
  new THREE.MeshBasicMaterial({ color: GUIDE })
);
guideChevron.rotation.x = Math.PI; // point down
guide.add(guideChevron);
scene.add(guide);

function nextCheckpoint() {
  if (state.finished) return null;
  return env.checkpoints.find((cp) => !state.checkpointsDone.has(cp.name)) || null;
}

const navEl = document.getElementById('nav');
const navArrow = document.getElementById('navArrow');
const navDist = document.getElementById('navDist');
const _fwd = new THREE.Vector3();

function updateGuide(now) {
  const cp = nextCheckpoint();
  guide.visible = !!cp;
  navEl.classList.toggle('hidden', !cp);
  if (!cp) return;

  const m = cp.marker;
  const t = now / 1000;
  guide.position.set(m.x, 0, m.z);
  guideChevron.position.y = 4.2 + Math.sin(t * 3) * 0.4;
  guideChevron.rotation.y = t * 1.5;
  const pulse = 1 + Math.sin(t * 4) * 0.08;
  guideRing.scale.set(pulse, pulse, 1);

  // Direction arrow relative to where the car is pointing.
  // World +x is the driver's left, so the car's right vector is (-fz, fx).
  const p = vehicle.chassisBody.position;
  _fwd.set(0, 0, 1).applyQuaternion(vehicle.chassisMesh.quaternion);
  const dx = m.x - p.x, dz = m.z - p.z;
  const ahead = dx * _fwd.x + dz * _fwd.z;
  const right = dx * -_fwd.z + dz * _fwd.x;
  const ang = Math.atan2(right, ahead);
  navArrow.style.transform = `rotate(${ang}rad)`;
  const dist = Math.hypot(dx, dz);
  navDist.textContent = dist < 10 ? 'here' : `${Math.round(dist)} m`;
}

// ---------------- Systems ----------------
const input = new Input();
const drivetrain = new Drivetrain();
const hud = new HUD();
const sound = new EngineSound();

// ---- Draggable HUD pedals (drag up/down for exact analog control) ----
function makeDraggablePedal(selector, name) {
  const bar = document.querySelector(selector);
  if (!bar) return;
  let dragging = false;
  const setFromEvent = (e) => {
    const rect = bar.getBoundingClientRect();
    let v = 1 - (e.clientY - rect.top) / rect.height;
    v = Math.max(0, Math.min(1, v));
    input.setDrag(name, v);
  };
  bar.addEventListener('pointerdown', (e) => {
    dragging = true;
    bar.setPointerCapture(e.pointerId);
    setFromEvent(e);
    e.preventDefault();
  });
  bar.addEventListener('pointermove', (e) => { if (dragging) setFromEvent(e); });
  const end = () => { if (dragging) { dragging = false; input.clearDrag(name); } };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);
}
makeDraggablePedal('.bar.clutch', 'clutch');
makeDraggablePedal('.bar.brake', 'brake');
makeDraggablePedal('.bar.gas', 'throttle');

// Debug handle (also handy for testing/automation)
window.__sim = { drivetrain, input, get speed() { return vehicle.speedKmh; }, get fwd() { return vehicle.forwardSpeed; }, vehicle };

const MAX_STEER = 0.55; // rad
const MAX_BRAKE = 2600;   // per-wheel brake force
const HANDBRAKE = 5000;   // extra rear brake force (locks the rears)

const state = {
  started: false,
  cameraMode: 0, // 0 chase, 1 cockpit, 2 top
  lights: false,
  indL: false,
  indR: false,
  checkpointsDone: new Set(),
  // Lesson stats for the end screen
  lessonStart: null,   // set when the car first moves
  stalls: 0,
  harshBumps: 0,
  assistUsed: true,    // anti-stall is on by default
  finished: false,
  wasStalled: false,
  bumpCooldown: new Map(),
};

function resetLesson() {
  state.checkpointsDone.clear();
  state.lessonStart = null;
  state.stalls = 0;
  state.harshBumps = 0;
  state.assistUsed = drivetrain.antiStall;
  state.finished = false;
  state.bumpCooldown.clear();
}

// ---------------- Start overlay ----------------
const overlay = document.getElementById('overlay');
document.getElementById('startBtn').addEventListener('click', () => {
  overlay.classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  state.started = true;
  sound.start();
  drivetrain.start();
  hud.showCoach('Clutch in (Shift), shift to 1, a little gas, then hold [ to let the clutch out slowly.', 7000);
});

// ---------------- Gear / event handling ----------------
function handleEvents() {
  for (const ev of input.drainEvents()) {
    switch (ev.type) {
      case 'ignition':
        if (!drivetrain.engineOn) {
          drivetrain.start();
          hud.showCoach('Engine started. Clutch in before selecting a gear.', 2500);
        }
        break;
      case 'shiftUp': changeGear(nextGear(drivetrain.gear, 1)); break;
      case 'shiftDown': changeGear(nextGear(drivetrain.gear, -1)); break;
      case 'gear': changeGear(ev.gear); break;
      case 'indicator':
        if (ev.side === 'L') { state.indL = !state.indL; state.indR = false; }
        else { state.indR = !state.indR; state.indL = false; }
        break;
      case 'lights':
        state.lights = !state.lights; vehicle.setLights(state.lights); break;
      case 'horn': sound.horn(ev.down); break;
      case 'camera': state.cameraMode = (state.cameraMode + 1) % 3; break;
      case 'assist':
        drivetrain.antiStall = !drivetrain.antiStall;
        if (drivetrain.antiStall && state.lessonStart !== null) state.assistUsed = true;
        if (!drivetrain.antiStall && state.lessonStart === null) state.assistUsed = false;
        hud.showCoach(drivetrain.antiStall
          ? 'Anti-stall assist ON — the car protects the engine (easier).'
          : 'Anti-stall assist OFF — full realism, you can stall it now.', 2600);
        break;
      case 'reset':
        vehicle.resetTo(env.startPos, env.startYaw);
        drivetrain.gear = 0; drivetrain.start();
        hud.showCoach('Reset to start.', 1500);
        break;
    }
  }
}

function nextGear(g, dir) {
  // Sequence: R(-1) N(0) 1 2 3 4 5 6
  let n = g + dir;
  if (n < -1) n = -1;
  if (n > 6) n = 6;
  return n;
}

function changeGear(target) {
  if (target === drivetrain.gear) return;
  // Must have clutch pressed to change gear (real manual!)
  if (input.clutch < 0.75) {
    hud.showCoach('Press the CLUTCH (Shift) before changing gear!', 2200);
    return;
  }
  // Can't slam into reverse at speed
  if (target === -1 && vehicle.forwardSpeed > 2) {
    hud.showCoach('Come to a stop before selecting Reverse.', 2200);
    return;
  }
  drivetrain.gear = target;
}

// ---------------- Coaching ----------------
let coachClock = 0;
function coaching(dt) {
  coachClock += dt;
  if (coachClock < 0.5) return;
  coachClock = 0;

  const spd = Math.abs(vehicle.speedKmh);
  const rpm = drivetrain.rpm;

  if (drivetrain.stalled) {
    hud.showCoach('Stalled! Enter to restart. Clutch in, then feather it out with [ (slower this time).', 2800);
    return;
  }
  if (drivetrain.gear >= 1 && rpm > 5800) {
    hud.showCoach('Revs high — shift up (E).', 1800);
  } else if (drivetrain.gear >= 2 && spd > 5 && rpm < 1200 && input.throttle > 0.3) {
    hud.showCoach('Engine lugging — shift down (Q).', 1800);
  } else if (drivetrain.slipping && drivetrain.gear >= 1 && spd < 8) {
    hud.showCoach('Bite point — hold the clutch here and feed a little gas.', 1500);
  }
}

// ---------------- Objectives ----------------
const BUMP_LIMIT_KMH = 20;

function trackLesson(now) {
  const p = vehicle.chassisBody.position;
  const spd = Math.abs(vehicle.speedKmh);

  // Timer starts the first time the car actually moves
  // (needs a gear + real speed, so the spawn drop doesn't start the clock)
  if (state.lessonStart === null && drivetrain.gear !== 0 && spd > 3) state.lessonStart = now;

  // Count each new stall
  if (drivetrain.stalled && !state.wasStalled && !state.finished) state.stalls++;
  state.wasStalled = drivetrain.stalled;

  // Hitting a speedbreaker too fast
  if (!state.finished && Math.abs(p.x) < 4.5) {
    for (const z of env.speedbreakerZ) {
      if (Math.abs(p.z - z) < 1.2 && spd > BUMP_LIMIT_KMH) {
        const last = state.bumpCooldown.get(z) || 0;
        if (now - last > 3000) {
          state.bumpCooldown.set(z, now);
          state.harshBumps++;
          hud.showCoach(`Ouch — ${Math.round(spd)} km/h over a speedbreaker! Keep it under ${BUMP_LIMIT_KMH}.`, 2400);
        }
      }
    }
  }
}

function updateObjectives(now) {
  const p = vehicle.chassisBody.position;
  // Checkpoints must be reached in order
  const next = env.checkpoints.find((cp) => !state.checkpointsDone.has(cp.name));
  if (next && Math.hypot(p.x - next.x, p.z - next.z) < next.r) {
    state.checkpointsDone.add(next.name);
    if (state.checkpointsDone.size === env.checkpoints.length) finishLesson(now);
    else hud.showCoach('Nice — ' + labelFor(next.name) + ' done!', 2200);
  }
  const steps = [
    ['speedbreakers', 'Cross the speedbreakers (slow down!)'],
    ['roundabout', 'Enter the roundabout — give way to traffic'],
    ['uturn', 'Take the U-turn'],
    ['return', 'Drive back to the start'],
  ];
  let html = '<h4>Lesson route</h4>';
  let activeSet = false;
  for (const [key, text] of steps) {
    const done = state.checkpointsDone.has(key);
    let cls = done ? 'step done' : 'step';
    if (!done && !activeSet) { cls = 'step active'; activeSet = true; }
    html += `<div class="${cls}">${done ? '✓ ' : '• '}${text}</div>`;
  }
  const elapsed = state.lessonStart === null ? 0 : (state.finished ? state.finalTime : now - state.lessonStart);
  html += `<div class="stats"><span>${fmtTime(elapsed)}</span><span>Stalls ${state.stalls}</span><span>Bumps ${state.harshBumps}</span></div>`;
  hud.setObjective(html);
}

function labelFor(name) {
  return { speedbreakers: 'Speedbreakers', roundabout: 'Roundabout', uturn: 'U-turn', return: 'Return road' }[name] || name;
}

function fmtTime(ms) {
  const t = ms / 1000;
  const m = Math.floor(t / 60);
  const s = (t % 60).toFixed(1).padStart(4, '0');
  return `${m}:${s}`;
}

function gradeFor({ stalls, harshBumps, assistUsed }) {
  const mistakes = stalls + harshBumps;
  if (mistakes === 0 && !assistUsed) return { grade: 'S', note: 'Flawless, with no assist. You can drive stick.' };
  if (mistakes === 0) return { grade: 'A', note: 'Clean drive! Turn the assist off (G) to go for an S.' };
  if (mistakes <= 2) return { grade: 'B', note: 'Solid — just a couple of slips.' };
  if (mistakes <= 5) return { grade: 'C', note: 'Getting there. Ease the clutch out slower.' };
  return { grade: 'D', note: 'Rough ride — but every driver starts here.' };
}

// ---------------- Finish screen ----------------
const finishEl = document.getElementById('finish');

function readBest() {
  try { return Number(localStorage.getItem('manualDrive.bestMs')) || null; } catch { return null; }
}
function writeBest(ms) {
  try { localStorage.setItem('manualDrive.bestMs', String(ms)); } catch { /* storage unavailable */ }
}

function finishLesson(now) {
  state.finished = true;
  state.finalTime = state.lessonStart === null ? 0 : now - state.lessonStart;
  const { grade, note } = gradeFor(state);
  const best = readBest();
  const isBest = best === null || state.finalTime < best;
  if (isBest) writeBest(state.finalTime);

  document.getElementById('fGrade').textContent = grade;
  document.getElementById('fGrade').dataset.grade = grade;
  document.getElementById('fNote').textContent = note;
  document.getElementById('fTime').textContent = fmtTime(state.finalTime);
  document.getElementById('fStalls').textContent = state.stalls;
  document.getElementById('fBumps').textContent = state.harshBumps;
  document.getElementById('fAssist').textContent = state.assistUsed ? 'On' : 'Off';
  document.getElementById('fBest').textContent = isBest ? 'New best!' : 'Best ' + fmtTime(best);
  finishEl.classList.remove('hidden');
  hud.showCoach('Lesson complete!', 2500);
}

document.getElementById('againBtn').addEventListener('click', (e) => {
  e.currentTarget.blur(); // so Space (handbrake) doesn't re-trigger the button
  finishEl.classList.add('hidden');
  vehicle.resetTo(env.startPos, env.startYaw);
  drivetrain.gear = 0;
  drivetrain.start();
  resetLesson();
  hud.showCoach('Clutch in (Shift), shift to 1, a little gas, then ease the clutch out.', 4000);
});
document.getElementById('freeBtn').addEventListener('click', (e) => {
  e.currentTarget.blur();
  finishEl.classList.add('hidden');
});

// ---------------- Flip recovery ----------------
// If the car ends up on its side or roof (or falls out of the world), put it
// back on its wheels where it is, facing the way it was heading.
const FLIP_TILT = 0.45;   // car's up-vector Y below this = tipped past ~63 degrees
const FLIP_DELAY = 1.2;   // seconds it must stay tipped before we step in
let flippedFor = 0;

function rightCar(msg) {
  const p = vehicle.chassisBody.position;
  const q = vehicle.chassisBody.quaternion;
  // Heading = forward vector flattened onto the ground
  const fx = 2 * (q.x * q.z + q.w * q.y);
  const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
  const yaw = Math.hypot(fx, fz) > 0.1 ? Math.atan2(fx, fz) : 0;
  vehicle.resetTo(new THREE.Vector3(p.x, 1.4, p.z), yaw);
  flippedFor = 0;
  hud.showCoach(msg, 2500);
}

function checkFlip(dt) {
  const p = vehicle.chassisBody.position;
  if (p.y < -10) {
    // Fell out of the world — back to the start
    vehicle.resetTo(env.startPos, env.startYaw);
    flippedFor = 0;
    hud.showCoach('Lost the car! Back to the start.', 2500);
    return;
  }
  const q = vehicle.chassisBody.quaternion;
  const upY = 1 - 2 * (q.x * q.x + q.z * q.z);
  const settled = vehicle.chassisBody.velocity.length() < 4; // don't snap it mid-tumble
  if (upY < FLIP_TILT && settled) flippedFor += dt;
  else flippedFor = 0;
  if (flippedFor > FLIP_DELAY) rightCar('Flipped! Back on your wheels.');
}

// ---------------- Camera ----------------
const camTarget = new THREE.Vector3();
const camPos = new THREE.Vector3();
function updateCamera(dt) {
  const carPos = vehicle.chassisMesh.position;
  const q = vehicle.chassisMesh.quaternion;

  // Top-down uses +z (north) as screen-up so the view doesn't spin
  camera.up.set(0, state.cameraMode === 2 ? 0 : 1, state.cameraMode === 2 ? 1 : 0);

  if (state.cameraMode === 2) {
    // Top-down
    camPos.set(carPos.x, carPos.y + 45, carPos.z);
    camera.position.lerp(camPos, 1 - Math.pow(0.001, dt));
    camera.lookAt(carPos.x, 0, carPos.z);
    return;
  }

  let offset, lookAhead;
  if (state.cameraMode === 1) {
    offset = new THREE.Vector3(0, 1.25, 0.1); // cockpit
    lookAhead = new THREE.Vector3(0, 1.1, 12);
  } else {
    offset = new THREE.Vector3(0, 3.2, -8.5); // chase
    lookAhead = new THREE.Vector3(0, 1.2, 8);
  }
  const worldOffset = offset.clone().applyQuaternion(q).add(carPos);
  const worldLook = lookAhead.clone().applyQuaternion(q).add(carPos);

  const smooth = state.cameraMode === 1 ? 1 : 1 - Math.pow(0.0001, dt);
  camera.position.lerp(worldOffset, smooth);
  camTarget.lerp(worldLook, smooth);
  camera.lookAt(camTarget);
}

// ---------------- Main loop ----------------
const FIXED = 1 / 60;
let acc = 0;
let last = performance.now();
let indicatorBlink = 0;

function loop(now) {
  requestAnimationFrame(loop);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;

  input.update(dt);

  if (state.started) {
    handleEvents();

    // Feed inputs to the drivetrain
    drivetrain.throttle = input.throttle;
    drivetrain.clutchPedal = input.clutch;

    acc += dt;
    let steps = 0;
    while (acc >= FIXED && steps < 5) {
      const wheelSpeed = vehicle.forwardSpeed;
      const force = drivetrain.update(FIXED, wheelSpeed);
      vehicle.applyEngineForce(force);

      // Brakes
      let front = input.brake * MAX_BRAKE;
      let rear = input.brake * MAX_BRAKE;
      rear += input.handbrake * HANDBRAKE;
      // Rolling resistance when coasting so the car naturally slows
      if (input.throttle < 0.02 && input.brake < 0.02 && Math.abs(vehicle.forwardSpeed) > 0.1) {
        front += 60; rear += 60;
      }
      // Hold still when essentially stopped with no drive (stops flat-ground creep)
      if (Math.abs(force) < 20 && Math.abs(vehicle.forwardSpeed) < 0.4 && input.throttle < 0.05) {
        front += 500; rear += 500;
      }
      vehicle.setBrake(front, rear);

      // Steering (less at speed for stability)
      const speedFactor = 1 - Math.min(0.6, vehicle.speedKmh / 160);
      vehicle.setSteer(-input.steer * MAX_STEER * speedFactor);

      world.step(FIXED);
      acc -= FIXED;
      steps++;
    }
    if (acc > FIXED) acc = 0;

    checkFlip(dt);
    traffic.update(dt);
    vehicle.sync();
    vehicle.setBrakeLights(input.brake > 0.05 || input.handbrake > 0.5);

    coaching(dt);
    trackLesson(now);
    updateObjectives(now);
    updateGuide(now);

    // Indicator blink
    indicatorBlink += dt;
    const blinkOn = indicatorBlink % 0.9 < 0.45;

    sound.update(drivetrain.rpm, input.throttle, drivetrain.engineOn);

    hud.update(dt, {
      rpm: drivetrain.rpm,
      speed: vehicle.speedKmh * Math.sign(vehicle.forwardSpeed || 1),
      steer: input.steer,
      gear: drivetrain.gearLabel(),
      throttle: input.throttle,
      brake: input.brake,
      clutch: input.clutch,
      stalled: drivetrain.stalled,
      assist: drivetrain.antiStall,
      handbrake: input.handbrake > 0.5,
      lights: state.lights,
      indL: state.indL && blinkOn,
      indR: state.indR && blinkOn,
    });
  }

  updateCamera(dt);

  // Keep the sun + shadow frustum centred on the car, and the sky on the camera
  const cp = vehicle.chassisMesh.position;
  sun.target.position.set(cp.x, 0, cp.z);
  sun.position.set(cp.x + SUN_OFFSET.x, SUN_OFFSET.y, cp.z + SUN_OFFSET.z);
  sky.position.copy(camera.position);

  renderer.render(scene, camera);
}
requestAnimationFrame(loop);
