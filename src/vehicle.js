import * as THREE from 'three';
import * as CANNON from 'cannon-es';

// Chassis half-extents (metres)
const HX = 0.9, HY = 0.35, HZ = 2.05;
const WHEEL_R = 0.34;
const MASS = 1250;

export class Vehicle {
  constructor(scene, world, material) {
    this.scene = scene;
    this.world = world;

    // ---------- Physics chassis ----------
    const chassisShape = new CANNON.Box(new CANNON.Vec3(HX, HY, HZ));
    this.chassisBody = new CANNON.Body({ mass: MASS, material });
    this.chassisBody.addShape(chassisShape, new CANNON.Vec3(0, 0, 0));
    this.chassisBody.position.set(0, 1.2, 0);
    this.chassisBody.angularDamping = 0.4;

    this.vehicle = new CANNON.RaycastVehicle({
      chassisBody: this.chassisBody,
      indexRightAxis: 0,
      indexUpAxis: 1,
      indexForwardAxis: 2,
    });

    const wheelOptions = {
      radius: WHEEL_R,
      directionLocal: new CANNON.Vec3(0, -1, 0),
      suspensionStiffness: 34,
      suspensionRestLength: 0.32,
      frictionSlip: 2.6,
      dampingRelaxation: 2.6,
      dampingCompression: 4.2,
      maxSuspensionForce: 100000,
      rollInfluence: 0.04,
      axleLocal: new CANNON.Vec3(-1, 0, 0),
      chassisConnectionPointLocal: new CANNON.Vec3(),
      maxSuspensionTravel: 0.32,
      customSlidingRotationalSpeed: -30,
      useCustomSlidingRotationalSpeed: true,
    };

    const x = 0.82, y = -0.05, zF = 1.35, zR = -1.35;
    const conns = [
      new CANNON.Vec3(x, y, zF),   // 0 front-right
      new CANNON.Vec3(-x, y, zF),  // 1 front-left
      new CANNON.Vec3(x, y, zR),   // 2 rear-right
      new CANNON.Vec3(-x, y, zR),  // 3 rear-left
    ];
    conns.forEach((c) => {
      wheelOptions.chassisConnectionPointLocal.copy(c);
      this.vehicle.addWheel({ ...wheelOptions });
    });

    this.vehicle.addToWorld(world);

    // ---------- Visual meshes ----------
    this.group = new THREE.Group();
    scene.add(this.group);
    this.chassisMesh = this._buildBody();
    this.group.add(this.chassisMesh);

    this.wheelMeshes = this.vehicle.wheelInfos.map(() => this._buildWheel());
    this.wheelMeshes.forEach((m) => scene.add(m));

    // Headlights (real spotlights)
    this.headlights = [];
    for (const dx of [-0.55, 0.55]) {
      const l = new THREE.SpotLight(0xfff2cc, 0, 60, Math.PI / 5, 0.4, 1.2);
      l.position.set(dx, 0.2, HZ);
      const t = new THREE.Object3D();
      t.position.set(dx, -0.3, HZ + 12);
      this.chassisMesh.add(l);
      this.chassisMesh.add(t);
      l.target = t;
      this.headlights.push(l);
    }
    this.lightsOn = false;

    // Brake light meshes
    this.brakeLights = [];
    for (const dx of [-0.55, 0.55]) {
      const geo = new THREE.BoxGeometry(0.28, 0.14, 0.06);
      const mat = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0x330000 });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(dx, 0.15, -HZ - 0.02);
      this.chassisMesh.add(m);
      this.brakeLights.push(m);
    }
  }

  _buildBody() {
    const g = new THREE.Group();

    const paint = new THREE.MeshStandardMaterial({ color: 0xe63946, metalness: 0.55, roughness: 0.35 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x11151c, metalness: 0.9, roughness: 0.1, transparent: true, opacity: 0.85 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x14181f, metalness: 0.5, roughness: 0.6 });

    // Lower body
    const lower = new THREE.Mesh(new THREE.BoxGeometry(HX * 2, HY * 1.4, HZ * 2), paint);
    lower.position.y = 0.05;
    lower.castShadow = true;
    g.add(lower);

    // Cabin
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(HX * 1.7, 0.5, HZ * 1.05), paint);
    cabin.position.set(0, 0.5, -0.1);
    cabin.castShadow = true;
    g.add(cabin);

    // Greenhouse (glass)
    const greenhouse = new THREE.Mesh(new THREE.BoxGeometry(HX * 1.55, 0.42, HZ * 0.95), glass);
    greenhouse.position.set(0, 0.52, -0.1);
    g.add(greenhouse);

    // Bumpers
    for (const z of [HZ + 0.02, -HZ - 0.02]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(HX * 2.02, 0.2, 0.14), trim);
      b.position.set(0, -0.12, z);
      g.add(b);
    }

    // Headlight lenses
    for (const dx of [-0.55, 0.55]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.05), new THREE.MeshStandardMaterial({ color: 0xfff4d6, emissive: 0x222018 }));
      hl.position.set(dx, 0.05, HZ + 0.02);
      g.add(hl);
    }

    return g;
  }

  _buildWheel() {
    const g = new THREE.Group();
    const tyre = new THREE.Mesh(
      new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.24, 22),
      new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.9 })
    );
    tyre.rotation.z = Math.PI / 2;
    tyre.castShadow = true;
    g.add(tyre);
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(WHEEL_R * 0.55, WHEEL_R * 0.55, 0.26, 8),
      new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.9, roughness: 0.25 })
    );
    rim.rotation.z = Math.PI / 2;
    g.add(rim);
    return g;
  }

  // Forward ground speed (m/s, signed)
  get forwardSpeed() {
    const v = this.chassisBody.velocity;
    const fwd = new CANNON.Vec3(0, 0, 1);
    this.chassisBody.quaternion.vmult(fwd, fwd);
    return v.dot(fwd);
  }

  get speedKmh() {
    return this.chassisBody.velocity.length() * 3.6;
  }

  applyEngineForce(force) {
    // Rear-wheel drive — split the total tractive force across both drive wheels.
    // Negated because, with this axle/forward-axis setup, cannon's positive
    // engine force pushes along -Z; we want +driveForce to drive the car toward
    // its visual front (+Z), where the course lies.
    const perWheel = -force / 2;
    this.vehicle.applyEngineForce(perWheel, 2);
    this.vehicle.applyEngineForce(perWheel, 3);
  }

  setSteer(angle) {
    this.vehicle.setSteeringValue(angle, 0);
    this.vehicle.setSteeringValue(angle, 1);
  }

  setBrake(front, rear) {
    this.vehicle.setBrake(front, 0);
    this.vehicle.setBrake(front, 1);
    this.vehicle.setBrake(rear, 2);
    this.vehicle.setBrake(rear, 3);
  }

  setLights(on) {
    this.lightsOn = on;
    this.headlights.forEach((l) => (l.intensity = on ? 6 : 0));
  }

  setBrakeLights(on) {
    const c = on ? 0xff2200 : 0x330000;
    this.brakeLights.forEach((m) => {
      m.material.color.setHex(c);
      m.material.emissive.setHex(c);
    });
  }

  sync() {
    const p = this.chassisBody.position;
    const q = this.chassisBody.quaternion;
    this.chassisMesh.position.copy(p);
    this.chassisMesh.quaternion.copy(q);

    for (let i = 0; i < this.wheelMeshes.length; i++) {
      this.vehicle.updateWheelTransform(i);
      const t = this.vehicle.wheelInfos[i].worldTransform;
      this.wheelMeshes[i].position.copy(t.position);
      this.wheelMeshes[i].quaternion.copy(t.quaternion);
    }
  }

  resetTo(pos, yaw = 0) {
    this.chassisBody.position.set(pos.x, pos.y, pos.z);
    this.chassisBody.velocity.setZero();
    this.chassisBody.angularVelocity.setZero();
    const q = new CANNON.Quaternion();
    q.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
    this.chassisBody.quaternion.copy(q);
  }
}
