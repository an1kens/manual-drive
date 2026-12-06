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
    this.speedbreakerZ = [];
    this.roadRects = [];   // axis-aligned road footprints, for keeping scenery off the road
    this.roadCircles = []; // roundabout / U-turn footprints
    this.rand = mulberry32(20240611); // seeded so the world looks the same every run

    this._ground();
    this._buildCourse();
    this._scenery();
  }

  _ground() {
    // Physics ground
    const body = new CANNON.Body({ mass: 0, material: this.groundMaterial });
    body.addShape(new CANNON.Plane());
    body.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(body);

    // Grass — a speckled canvas texture breaks up the flat green
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#3f5f33';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 6000; i++) {
      const v = this.rand();
      g.fillStyle = `hsl(${88 + v * 30}, ${32 + v * 18}%, ${20 + this.rand() * 16}%)`;
      g.fillRect(this.rand() * 256, this.rand() * 256, 2, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(600, 600);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;

    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(4000, 4000),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 1 })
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
    const [hx, hz] = rot ? [l / 2, w / 2] : [w / 2, l / 2];
    this.roadRects.push({ x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz });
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
    m.receiveShadow = true;
    this.scene.add(m);
    this.roadCircles.push({ x: cx, z: cz, r: rOuter });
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
    this.speedbreakerZ.push(z);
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

    // Solid edge lines
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, emissive: 0x1a1a1a });
    for (const ex of [-4.0, 4.0]) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 128), edgeMat);
      line.position.set(ex, 0.035, 60);
      this.scene.add(line);
    }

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
    // (w runs along x, l along z — these exits run out sideways from the ring)
    this._roadStrip(35, RB.z, 40, 9);    // +x exit: the driver's LEFT, to the U-turn
    this._roadStrip(-35, RB.z, 40, 9);   // -x exit: driver's right, dead end
    this._roadStrip(RB.x, RB.z + 40, 9, 40);         // north exit

    // ===== Section 3: U-turn loop to the east =====
    // East exit road leads to a U-turn that brings you back.
    // Outbound lane at z=150 heading east, return lane at z=162 heading west.
    this._roadStrip(63, 156, 22, 21); // paved bay joining both lanes to the U-turn loop
    // Semi-circle U-turn using ring road
    this._ringRoad(70, 156, 3, 9, 32);
    this._curbCylinder(70, 156, 3, 0.4);
    this._roadStrip(35, 162, 40, 9); // return lane
    for (let x = 24; x < 52; x += 6) { this._cone(x, 156); } // cones between the lanes

    // Start position / facing — in the left lane (world +x is the driver's left)
    this.startPos = new THREE.Vector3(2.2, 1.2, 2);
    this.startYaw = 0;

    // Checkpoints for the lesson route, completed IN ORDER (x, z, radius).
    // The last one is back at the start, so finishing means driving the loop.
    // `marker` is where the floating guide marker sits for that step.
    this.checkpoints = [
      { name: 'speedbreakers', x: 0, z: 70, r: 6, marker: { x: 2, z: 70 } },
      { name: 'roundabout', x: 0, z: 150, r: 22, marker: { x: 2, z: 131 } },
      { name: 'uturn', x: 70, z: 156, r: 10, marker: { x: 70, z: 156 } },
      { name: 'return', x: 0, z: 8, r: 7, marker: { x: 2, z: 8 } },
    ];

    // ===== Road signs =====
    // Remember: world +x is the driver's LEFT. Signs facing an approaching
    // northbound driver are rotated by PI so they read correctly.
    this._sign(6.5, 118, Math.PI, ['ROUNDABOUT', '\u2190  U-TURN', '1st exit left'], '#1f5fbf');
    this._sign(21, 141, -Math.PI * 0.75, ['\u2190  U-TURN'], '#1f5fbf');
    this._sign(-6.5, 128, Math.PI, ['\u2191  \u2192', 'DEAD END'], '#b3261e');
    this._sign(48, 143, -Math.PI / 2, ['U-TURN AHEAD', 'go round the island'], '#1f5fbf');
    this._sign(24, 168.5, Math.PI / 2, ['START', 'take the exit', 'back down the road'], '#2e7d32');
  }

  // A post-mounted sign with text drawn to a canvas texture
  _sign(x, z, yaw, lines, bg) {
    const W = 512, H = 128 + lines.length * 72;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 12;
    g.strokeRect(14, 14, W - 28, H - 28);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    lines.forEach((line, i) => {
      g.font = i === 0 ? 'bold 74px system-ui, sans-serif' : '600 52px system-ui, sans-serif';
      g.fillText(line, W / 2, 64 + 36 + i * 72 + (i === 0 ? 0 : 6));
    });
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;

    const sw = 3.2, sh = (sw * H) / W;
    const group = new THREE.Group();
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(sw, sh),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 })
    );
    panel.position.y = 2.2 + sh / 2;
    group.add(panel);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), new THREE.MeshStandardMaterial({ color: 0x8a8f98 }));
    back.position.set(0, panel.position.y, -0.01);
    back.rotation.y = Math.PI;
    group.add(back);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.2 + sh, 8), new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.6, roughness: 0.4 }));
    post.position.set(0, (2.2 + sh) / 2, -0.06);
    post.castShadow = true;
    group.add(post);
    group.position.set(x, 0, z);
    group.rotation.y = yaw;
    this.scene.add(group);
  }

  // ---------------- Scenery ----------------
  _isClear(x, z, margin, blocked) {
    for (const r of this.roadRects) {
      if (x > r.x0 - margin && x < r.x1 + margin && z > r.z0 - margin && z < r.z1 + margin) return false;
    }
    for (const c of this.roadCircles) {
      if (Math.hypot(x - c.x, z - c.z) < c.r + margin) return false;
    }
    for (const b of blocked) {
      if (Math.hypot(x - b.x, z - b.z) < b.r + margin * 0.5) return false;
    }
    return true;
  }

  _scenery() {
    const rand = this.rand;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const blocked = [];

    // ---- Houses & low buildings, set back from the road ----
    const WALLS = [0xe9d8a6, 0xd9b48f, 0xcdb4db, 0xa8dadc, 0xf1e9da, 0xe5a39b, 0xb7c7a8];
    const ROOFS = [0x8d4b3b, 0x6b3a2e, 0x4a4e69, 0x5c5552];
    const houses = [];
    let tries = 0;
    while (houses.length < 60 && tries < 6000) {
      tries++;
      const x = -130 + rand() * 260;
      const z = -70 + rand() * 330;
      const w = 6 + rand() * 7, d = 6 + rand() * 7;
      const r = Math.max(w, d) * 0.75;
      if (!this._isClear(x, z, 14 + r, blocked)) continue;
      const h = rand() < 0.75 ? 3.5 + rand() * 3 : 8 + rand() * 9;
      houses.push({ x, z, w, d, h, yaw: rand() < 0.5 ? 0 : Math.PI / 2 });
      blocked.push({ x, z, r: r + 2 });
    }
    const wallGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const walls = new THREE.InstancedMesh(wallGeo, new THREE.MeshStandardMaterial({ roughness: 0.85 }), houses.length);
    const pitched = houses.filter((b) => b.h < 8);
    const roofGeo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0);
    const roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true }), pitched.length);
    houses.forEach((b, i) => {
      dummy.position.set(b.x, 0, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      walls.setMatrixAt(i, dummy.matrix);
      walls.setColorAt(i, color.setHex(WALLS[Math.floor(rand() * WALLS.length)]));
    });
    pitched.forEach((b, i) => {
      dummy.position.set(b.x, b.h, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w * 1.08, 2.2 + rand() * 1.2, b.d * 1.08);
      dummy.updateMatrix();
      roofs.setMatrixAt(i, dummy.matrix);
      roofs.setColorAt(i, color.setHex(ROOFS[Math.floor(rand() * ROOFS.length)]));
    });
    for (const m of [walls, roofs]) { m.castShadow = true; m.receiveShadow = true; this.scene.add(m); }

    // ---- Trees: a mix of pines and round broadleaf trees ----
    const trees = [];
    tries = 0;
    while (trees.length < 520 && tries < 30000) {
      tries++;
      const x = -180 + rand() * 360;
      const z = -100 + rand() * 420;
      if (!this._isClear(x, z, 5.5, blocked)) continue;
      trees.push({ x, z, s: 0.75 + rand() * 0.8, pine: rand() < 0.4, yaw: rand() * Math.PI * 2 });
      blocked.push({ x, z, r: 1.5 });
    }
    const pines = trees.filter((t) => t.pine);
    const rounds = trees.filter((t) => !t.pine);

    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1, 6).translate(0, 0.5, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x5a3d26, roughness: 1 }), trees.length);
    const pineGeo = new THREE.ConeGeometry(1.6, 4.6, 7).translate(0, 2.3, 0);
    const pineMesh = new THREE.InstancedMesh(pineGeo, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), pines.length);
    const roundGeo = new THREE.IcosahedronGeometry(1.9, 0);
    const roundMesh = new THREE.InstancedMesh(roundGeo, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), rounds.length);

    trees.forEach((t, i) => {
      const th = (t.pine ? 1.2 : 2.2) * t.s;
      dummy.position.set(t.x, 0, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.set(t.s, th, t.s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
    });
    pines.forEach((t, i) => {
      dummy.position.set(t.x, 1.0 * t.s, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      pineMesh.setMatrixAt(i, dummy.matrix);
      pineMesh.setColorAt(i, color.setHSL(0.36 + rand() * 0.05, 0.42, 0.2 + rand() * 0.08));
    });
    rounds.forEach((t, i) => {
      dummy.position.set(t.x, 2.2 * t.s + 1.3 * t.s, t.z);
      dummy.rotation.set(rand(), t.yaw, rand());
      dummy.scale.set(t.s, t.s * (0.85 + rand() * 0.3), t.s);
      dummy.updateMatrix();
      roundMesh.setMatrixAt(i, dummy.matrix);
      // Mostly green, with a few warm autumn trees for colour
      if (rand() < 0.16) color.setHSL(0.07 + rand() * 0.05, 0.62, 0.45);
      else color.setHSL(0.22 + rand() * 0.1, 0.48, 0.28 + rand() * 0.1);
      roundMesh.setColorAt(i, color);
    });
    for (const m of [trunks, pineMesh, roundMesh]) { m.castShadow = true; this.scene.add(m); }

    // ---- Distant hills, softened by the fog ----
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x55704a, roughness: 1, flatShading: true });
    const hillGeo = new THREE.SphereGeometry(1, 18, 10);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rand() * 0.3;
      const dist = 360 + rand() * 90;
      const hill = new THREE.Mesh(hillGeo, hillMat);
      hill.position.set(Math.cos(a) * dist, -8, 100 + Math.sin(a) * dist);
      hill.scale.set(110 + rand() * 90, 30 + rand() * 35, 110 + rand() * 90);
      this.scene.add(hill);
    }
  }
}

// Small seeded PRNG so scenery is deterministic
function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
