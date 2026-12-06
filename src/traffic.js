import * as THREE from 'three';
import * as CANNON from 'cannon-es';

const COLORS = [0x4895ef, 0x90be6d, 0xf9c74f, 0xf94144, 0x9b5de5, 0x00bbf9];

class TrafficCar {
  constructor(scene, world, path, speed, offset, color) {
    this.path = path;
    this.speed = speed;
    this.i = offset % path.length;

    const w = 0.9, h = 0.6, l = 2.0;
    const shape = new CANNON.Box(new CANNON.Vec3(w, h, l));
    this.body = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC });
    this.body.addShape(shape);
    const p = path[this.i];
    this.body.position.set(p.x, 0.7, p.z);
    world.addBody(this.body);

    this.mesh = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(w * 2, h * 1.2, l * 2),
      new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.4 })
    );
    body.position.y = 0.1;
    body.castShadow = true;
    this.mesh.add(body);
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(w * 1.7, h, l * 1.0),
      new THREE.MeshStandardMaterial({ color: 0x11151c, metalness: 0.8, roughness: 0.2 })
    );
    cabin.position.set(0, h * 0.7, -0.1);
    this.mesh.add(cabin);
    scene.add(this.mesh);
  }

  update(dt) {
    const target = this.path[this.i];
    const pos = this.body.position;
    const dx = target.x - pos.x;
    const dz = target.z - pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.2) {
      this.i = (this.i + 1) % this.path.length;
    }
    const dirx = dx / (dist || 1);
    const dirz = dz / (dist || 1);
    this.body.velocity.set(dirx * this.speed, 0, dirz * this.speed);

    const yaw = Math.atan2(dirx, dirz);
    const q = new CANNON.Quaternion();
    q.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
    this.body.quaternion.copy(q);

    this.mesh.position.copy(this.body.position);
    this.mesh.quaternion.copy(this.body.quaternion);
  }
}

export class Traffic {
  constructor(scene, world, roundabout) {
    this.cars = [];

    // Loop 1: circulate the roundabout. World +x is the driver's LEFT (the
    // camera looks down +z), so increasing angle here reads as CLOCKWISE on
    // screen — correct for left-hand traffic, like the rest of the course.
    const rbPath = [];
    const R = 14;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      rbPath.push({ x: roundabout.x + Math.cos(a) * R, z: roundabout.z + Math.sin(a) * R });
    }
    const n = rbPath.length;
    for (let k = 0; k < 4; k++) {
      this.cars.push(new TrafficCar(scene, world, rbPath, 7, Math.floor((k * n) / 4), COLORS[k % COLORS.length]));
    }

    // Loop 2: two cars shuttling the north exit road (oncoming practice).
    // Keep left: northbound traffic uses +x (driver's left), southbound uses -x.
    const straight = [
      { x: -2.5, z: 175 },
      { x: -2.5, z: 128 },
      { x: 2.5, z: 128 },
      { x: 2.5, z: 175 },
    ];
    this.cars.push(new TrafficCar(scene, world, straight, 6, 0, COLORS[4]));
    this.cars.push(new TrafficCar(scene, world, straight, 6, 2, COLORS[5]));
  }

  update(dt) {
    this.cars.forEach((c) => c.update(dt));
  }
}
