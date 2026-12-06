import * as THREE from 'three';
import * as CANNON from 'cannon-es';

const ROAD_COLOR = 0x2a2d34;
const CURB = 0xbfc4cc;

export class Environment {
  constructor(scene, world, groundMaterial) {
    this.scene = scene;
    this.world = world;
    this.groundMaterial = groundMaterial;
    this.speedbreakers = [];

    this._ground();
    this._buildCourse();
  }

  _ground() {
    // Physics ground
    const body = new CANNON.Body({ mass: 0, material: this.groundMaterial });
    body.addShape(new CANNON.Plane());
    body.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(body);

    // Grass
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(4000, 4000),
      new THREE.MeshStandardMaterial({ color: 0x25402a, roughness: 1 })
    );
    grass.rotation.x = -Math.PI / 2;
    grass.receiveShadow = true;
    this.scene.add(grass);
  }

  _roadStrip(x, z, w, l, rot = 0, color = ROAD_COLOR) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, l),
      new THREE.MeshStandardMaterial({ color, roughness: 0.95 })
    );
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rot;
    m.position.set(x, 0.02, z);
    m.receiveShadow = true;
    this.scene.add(m);
    return m;
  }

  _dashes(x1, z1, x2, z2, count = 12) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, emissive: 0x222222 });
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const px = x1 + (x2 - x1) * t;
      const pz = z1 + (z2 - z1) * t;
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.02, 1.6), mat);
      const ang = Math.atan2(x2 - x1, z2 - z1);
      dash.rotation.y = ang;
      dash.position.set(px, 0.04, pz);
      this.scene.add(dash);
    }
  }

  _ringRoad(cx, cz, rInner, rOuter, segments = 48) {
    const geo = new THREE.RingGeometry(rInner, rOuter, segments);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: ROAD_COLOR, roughness: 0.95, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(cx, 0.02, cz);
    this.scene.add(m);
  }

  _speedbreaker(x, z, width = 9) {
    const radius = 0.3;
    const shape = new CANNON.Cylinder(radius, radius, width, 16);
    const body = new CANNON.Body({ mass: 0, material: this.groundMaterial });
    // Orient the cylinder to lie across the road (along X), mostly buried.
    const q = new CANNON.Quaternion();
    q.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), Math.PI / 2);
    body.addShape(shape, new CANNON.Vec3(0, 0, 0), q);
    body.position.set(x, -0.16, z);
    this.world.addBody(body);

    // Visual: striped hump
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, width, 16),
      new THREE.MeshStandardMaterial({ color: 0xf2c14e, roughness: 0.8 })
    );
    mesh.rotation.z = Math.PI / 2;
    mesh.position.set(x, -0.16, z);
    mesh.castShadow = true;
    this.scene.add(mesh);

    // Warning stripes on the road before it
    for (let i = -1; i <= 1; i++) {
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.02, 0.5),
        new THREE.MeshStandardMaterial({ color: i % 2 ? 0x111111 : 0xffffff })
      );
      stripe.position.set(x + i * 2, 0.03, z - 2.5);
      this.scene.add(stripe);
    }
    this.speedbreakers.push(body);
  }

  _curbCylinder(cx, cz, radius, height = 0.4) {
    // Roundabout center island (bump-able)
    const shape = new CANNON.Cylinder(radius, radius, height, 24);
    const body = new CANNON.Body({ mass: 0, material: this.groundMaterial });
    body.position.set(cx, height / 2, cz);
    body.addShape(shape);
    this.world.addBody(body);

    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, height, 24),
      new THREE.MeshStandardMaterial({ color: CURB, roughness: 0.8 })
    );
    mesh.position.set(cx, height / 2, cz);
    mesh.receiveShadow = true;
    this.scene.add(mesh);

    // Grass/greenery on top of the island
    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(radius - 0.4, radius - 0.4, 0.1, 24),
      new THREE.MeshStandardMaterial({ color: 0x2f6b39 })
    );
    top.position.set(cx, height + 0.05, cz);
    this.scene.add(top);

    // A little tree
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 2, 8), new THREE.MeshStandardMaterial({ color: 0x5a3b1e }));
    trunk.position.set(cx, height + 1, cz);
    this.scene.add(trunk);
    const leaves = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 12), new THREE.MeshStandardMaterial({ color: 0x2e7d32 }));
    leaves.position.set(cx, height + 2.6, cz);
    this.scene.add(leaves);
  }

  _cone(x, z) {
    const c = new THREE.Mesh(
      new THREE.ConeGeometry(0.25, 0.7, 12),
      new THREE.MeshStandardMaterial({ color: 0xff6600 })
    );
    c.position.set(x, 0.35, z);
    this.scene.add(c);
  }

  _buildCourse() {
    // ===== Section 1: practice straight with speedbreakers =====
    // Runs north along +z from z=0 to z=120, centered on x=0.
    this._roadStrip(0, 60, 9, 130);
    this._dashes(0, 0, 0, 120, 20);
    this._speedbreaker(0, 34);
    this._speedbreaker(0, 50);
    this._speedbreaker(0, 66);

    // Roadside cones to mark the lane
    for (let z = 5; z < 120; z += 10) {
      this._cone(4.2, z); this._cone(-4.2, z);
    }

    // ===== Section 2: roundabout at (0, 150) =====
    const RB = { x: 0, z: 150, rInner: 8, rOuter: 20 };
    this._ringRoad(RB.x, RB.z, RB.rInner, RB.rOuter);
    this._curbCylinder(RB.x, RB.z, RB.rInner, 0.5);
    this.roundabout = RB;

    // Exits from the roundabout (E, W, N)
    this._roadStrip(35, RB.z, 40, 9, Math.PI / 2);   // east exit
    this._roadStrip(-35, RB.z, 40, 9, Math.PI / 2);  // west exit
    this._roadStrip(RB.x, RB.z + 40, 9, 40);         // north exit

    // ===== Section 3: U-turn loop to the east =====
    // East exit road leads to a U-turn that brings you back.
    // Outbound lane at z=150 heading east, return lane at z=162 heading west.
    this._roadStrip(70, 156, 9, 24, Math.PI / 2); // connector
    // Semi-circle U-turn using ring road
    this._ringRoad(70, 156, 3, 9, 32);
    this._curbCylinder(70, 156, 3, 0.4);
    this._roadStrip(35, 162, 40, 9, Math.PI / 2); // return lane
    for (let x = 30; x < 66; x += 6) { this._cone(x, 158.5); }

    // Start position / facing
    this.startPos = new THREE.Vector3(0, 1.2, 2);
    this.startYaw = 0;

    // Checkpoints for objectives (x,z, radius)
    this.checkpoints = [
      { name: 'speedbreakers', x: 0, z: 66, r: 6 },
      { name: 'roundabout', x: 0, z: 150, r: 22 },
      { name: 'uturn', x: 70, z: 156, r: 10 },
      { name: 'return', x: 0, z: 162, r: 8 },
    ];
  }
}
