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

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fbce8);
scene.fog = new THREE.Fog(0x8fbce8, 120, 400);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(0, 6, -10);

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// Lights
const sun = new THREE.DirectionalLight(0xfff4e0, 2.2);
sun.position.set(60, 120, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -80; sun.shadow.camera.right = 80;
sun.shadow.camera.top = 80; sun.shadow.camera.bottom = -80;
sun.shadow.camera.far = 400;
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xbfd7ff, 0x2a3a2a, 0.7));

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
};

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
function updateObjectives() {
  const p = vehicle.chassisBody.position;
  for (const cp of env.checkpoints) {
    if (!state.checkpointsDone.has(cp.name)) {
      if (Math.hypot(p.x - cp.x, p.z - cp.z) < cp.r) {
        state.checkpointsDone.add(cp.name);
        hud.showCoach('Nice — ' + labelFor(cp.name) + ' reached!', 2200);
      }
    }
  }
  const steps = [
    ['speedbreakers', 'Cross the speedbreakers (slow down!)'],
    ['roundabout', 'Enter the roundabout — give way to traffic'],
    ['uturn', 'Take the U-turn'],
    ['return', 'Return down the road'],
  ];
  let html = '<h4>Lesson route</h4>';
  let activeSet = false;
  for (const [key, text] of steps) {
    const done = state.checkpointsDone.has(key);
    let cls = done ? 'step done' : 'step';
    if (!done && !activeSet) { cls = 'step active'; activeSet = true; }
    html += `<div class="${cls}">${done ? '✓ ' : '• '}${text}</div>`;
  }
  hud.setObjective(html);
}

function labelFor(name) {
  return { speedbreakers: 'Speedbreakers', roundabout: 'Roundabout', uturn: 'U-turn', return: 'Return road' }[name] || name;
}

// ---------------- Camera ----------------
const camTarget = new THREE.Vector3();
const camPos = new THREE.Vector3();
function updateCamera(dt) {
  const carPos = vehicle.chassisMesh.position;
  const q = vehicle.chassisMesh.quaternion;

  if (state.cameraMode === 2) {
    // Top-down
    camPos.set(carPos.x, carPos.y + 45, carPos.z - 0.01);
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

    traffic.update(dt);
    vehicle.sync();
    vehicle.setBrakeLights(input.brake > 0.05 || input.handbrake > 0.5);

    coaching(dt);
    updateObjectives();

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
  renderer.render(scene, camera);
}
requestAnimationFrame(loop);
