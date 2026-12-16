// Biome-aware wildlife for Explorer. Shared geometry/materials keep draw calls modest.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function material(THREE, color, roughness = 0.94) {
  return new THREE.MeshStandardMaterial({ color, roughness });
}

function ellipsoid(THREE, parent, geo, mat, position, scale) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  parent.add(mesh);
  return mesh;
}

function makeQuadruped(THREE, kind, mats, geos, random) {
  const root = new THREE.Group();
  const scale = kind === 'deer' ? 1 : kind === 'fox' ? 0.56 : 0.34;
  const body = new THREE.Group();
  root.add(body);

  ellipsoid(THREE, body, geos.sphere, mats.body, [0, 0.98, -0.02], kind === 'deer' ? [0.48, 0.43, 0.88] : kind === 'fox' ? [0.43, 0.36, 0.7] : [0.36, 0.32, 0.48]);
  ellipsoid(THREE, body, geos.sphere, mats.light, [0, 0.91, 0.47], kind === 'deer' ? [0.34, 0.37, 0.42] : [0.31, 0.3, 0.34]);

  const neck = ellipsoid(THREE, body, geos.sphere, mats.body,
    [0, kind === 'deer' ? 1.35 : 1.13, 0.58],
    kind === 'deer' ? [0.23, 0.43, 0.25] : [0.19, 0.24, 0.22]);
  neck.rotation.x = -0.42;

  const headY = kind === 'deer' ? 1.7 : kind === 'fox' ? 1.28 : 1.12;
  const headZ = kind === 'deer' ? 0.78 : 0.77;
  const head = new THREE.Group();
  head.position.set(0, headY, headZ);
  body.add(head);
  ellipsoid(THREE, head, geos.sphere, mats.body, [0, 0, 0], kind === 'deer' ? [0.2, 0.24, 0.27] : [0.22, 0.2, 0.25]);
  ellipsoid(THREE, head, geos.sphere, mats.light, [0, -0.075, 0.19], kind === 'deer' ? [0.13, 0.12, 0.2] : [0.16, 0.12, 0.22]);
  ellipsoid(THREE, head, geos.sphere, mats.dark, [0, -0.065, 0.37], [0.075, 0.065, 0.075]);

  const eyeX = kind === 'deer' ? 0.17 : 0.18;
  for (const side of [-1, 1]) {
    ellipsoid(THREE, head, geos.sphere, mats.eye, [side * eyeX, 0.045, 0.12], [0.035, 0.04, 0.035]);
    if (kind === 'deer') {
      const ear = ellipsoid(THREE, head, geos.sphere, mats.light, [side * 0.25, 0.11, -0.04], [0.07, 0.045, 0.2]);
      ear.rotation.z = side * -0.38;
    } else {
      const ear = ellipsoid(THREE, head, geos.sphere, mats.body, [side * 0.13, 0.2, -0.02], kind === 'fox' ? [0.09, 0.2, 0.07] : [0.075, 0.32, 0.065]);
      ear.rotation.z = side * -0.18;
      if (kind === 'fox') ellipsoid(THREE, head, geos.sphere, mats.inner, [side * 0.13, 0.205, 0.015], [0.045, 0.12, 0.025]);
    }
  }

  const legs = [];
  const legPositions = kind === 'hare'
    ? [[-0.2, 0.78, 0.27], [0.2, 0.78, 0.27], [-0.2, 0.78, -0.3], [0.2, 0.78, -0.3]]
    : [[-0.27, 0.82, 0.45], [0.27, 0.82, 0.45], [-0.27, 0.82, -0.48], [0.27, 0.82, -0.48]];
  for (let i = 0; i < 4; i++) {
    const pivot = new THREE.Group();
    pivot.position.set(...legPositions[i]);
    body.add(pivot);
    const length = kind === 'deer' ? 0.52 : kind === 'fox' ? 0.43 : 0.34;
    ellipsoid(THREE, pivot, geos.sphere, mats.leg, [0, -length * 0.48, 0], [kind === 'deer' ? 0.065 : 0.085, length * 0.62, 0.075]);
    ellipsoid(THREE, pivot, geos.sphere, mats.dark, [0, -length * 0.91, 0.055], [0.075, 0.055, 0.12]);
    legs.push(pivot);
  }

  const tail = new THREE.Group();
  tail.position.set(0, 1.12, -0.78);
  body.add(tail);
  if (kind === 'deer') {
    ellipsoid(THREE, tail, geos.sphere, mats.light, [0, 0.03, -0.13], [0.12, 0.16, 0.23]);
  } else if (kind === 'fox') {
    const t = ellipsoid(THREE, tail, geos.sphere, mats.body, [0, 0.02, -0.34], [0.2, 0.2, 0.42]);
    t.rotation.x = -0.18;
    ellipsoid(THREE, tail, geos.sphere, mats.light, [0, 0.02, -0.67], [0.13, 0.13, 0.16]);
  } else {
    ellipsoid(THREE, tail, geos.sphere, mats.light, [0, 0.02, -0.13], [0.13, 0.12, 0.19]);
  }

  if (kind === 'deer' && random() > 0.35) {
    const antlerMat = mats.antler;
    for (const side of [-1, 1]) {
      const beam = new THREE.Group();
      beam.position.set(side * 0.12, 0.18, -0.08);
      head.add(beam);
      const main = new THREE.Mesh(geos.antler, antlerMat);
      main.position.set(side * 0.12, 0.28, -0.02);
      main.rotation.z = side * -0.22;
      beam.add(main);
      for (let k = 0; k < 3; k++) {
        const tine = new THREE.Mesh(geos.tine, antlerMat);
        tine.position.set(side * (0.17 + k * 0.025), 0.2 + k * 0.11, 0);
        tine.rotation.z = side * -0.5;
        beam.add(tine);
      }
    }
  }

  root.scale.setScalar(scale);
  root.userData = { kind, body, head, legs, tail, scale };
  return root;
}

function makeBird(THREE, geos, mats) {
  const group = new THREE.Group();
  ellipsoid(THREE, group, geos.sphere, mats.body, [0, 0, 0], [0.13, 0.12, 0.28]);
  ellipsoid(THREE, group, geos.sphere, mats.body, [0, 0.045, 0.22], [0.09, 0.09, 0.1]);
  const beak = new THREE.Mesh(geos.beak, mats.beak);
  beak.position.set(0, 0.025, 0.34);
  beak.rotation.x = Math.PI / 2;
  group.add(beak);
  const wings = [];
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(side * 0.07, 0.035, -0.015);
    const mesh = ellipsoid(THREE, wing, geos.wing, mats.wing, [side * 0.2, 0, 0], [0.27, 0.035, 0.12]);
    mesh.rotation.y = side * -0.12;
    group.add(wing);
    wings.push({ wing, side });
  }
  group.userData.wings = wings;
  return group;
}

export function buildWildlife(THREE, { scene, heightAt, riverX, biomeAt, isMobile }) {
  const random = rng(0x71d11fe);
  const sphere = new THREE.SphereGeometry(1, isMobile ? 8 : 12, isMobile ? 6 : 9);
  const mats = {
    body: material(THREE, 0x8a6445),
    light: material(THREE, 0xd0b994),
    leg: material(THREE, 0x604632),
    dark: material(THREE, 0x302820),
    eye: material(THREE, 0x171612, 0.45),
    inner: material(THREE, 0xb66e65),
    antler: material(THREE, 0x796044),
    wing: material(THREE, 0x383a35),
    beak: material(THREE, 0xc19a52)
  };
  const foxMats = { ...mats, body: material(THREE, 0xa85e32), light: material(THREE, 0xe4d7bd), leg: material(THREE, 0x4a3025) };
  const hareMats = { ...mats, body: material(THREE, 0x8b8068), light: material(THREE, 0xd0c6ac), leg: material(THREE, 0x6c604d) };
  const geos = {
    sphere,
    antler: new THREE.CylinderGeometry(0.025, 0.055, 0.62, 5),
    tine: new THREE.CylinderGeometry(0.018, 0.035, 0.34, 5),
    beak: new THREE.ConeGeometry(0.045, 0.15, 5),
    wing: sphere
  };

  const creatures = [];
  const addGroup = (kind, count, allowedBiomes, materials, radiusMin, radiusMax) => {
    let made = 0, attempts = 0;
    while (made < count && attempts < count * 80) {
      attempts++;
      const x = (random() - 0.5) * 10800;
      const z = (random() - 0.5) * 10800;
      const biome = biomeAt(x, z);
      if (!allowedBiomes.includes(biome)) continue;
      if (Math.abs(x - riverX(z)) < 55) continue;
      const y = heightAt(x, z);
      if (y < 1 || y > (kind === 'deer' ? 32 : 26)) continue;
      const animal = makeQuadruped(THREE, kind, materials, geos, random);
      animal.position.set(x, y, z);
      animal.rotation.y = random() * Math.PI * 2;
      scene.add(animal);
      creatures.push({
        mesh: animal, kind, homeX: x, homeZ: z,
        phase: random() * Math.PI * 2,
        speed: kind === 'deer' ? 0.5 + random() * 0.45 : kind === 'fox' ? 0.35 + random() * 0.35 : 0.25 + random() * 0.25,
        radius: radiusMin + random() * (radiusMax - radiusMin),
        pause: random() * 8,
        flee: 0,
        direction: random() * Math.PI * 2
      });
      made++;
    }
  };

  addGroup('deer', isMobile ? 9 : 18, ['temperate', 'pinewood', 'highlands', 'heath'], mats, 45, 105);
  addGroup('fox', isMobile ? 4 : 8, ['temperate', 'heath', 'pinewood', 'highlands'], foxMats, 35, 75);
  addGroup('hare', isMobile ? 7 : 12, ['heath', 'wetlands', 'temperate'], hareMats, 22, 48);

  const birds = [];
  const birdCount = isMobile ? 14 : 26;
  const birdMats = { body: material(THREE, 0x343a36, 0.82), wing: material(THREE, 0x252b28, 0.9), beak: mats.beak };
  for (let i = 0; i < birdCount; i++) {
    const bird = makeBird(THREE, geos, birdMats);
    const angle = random() * Math.PI * 2;
    const distance = 80 + random() * 650;
    const cx = Math.cos(angle) * distance;
    const cz = Math.sin(angle) * distance;
    const item = { mesh: bird, cx, cz, radius: 45 + random() * 130, height: 24 + random() * 42, speed: 0.16 + random() * 0.18, phase: random() * Math.PI * 2 };
    bird.position.set(cx, heightAt(cx, cz) + item.height, cz);
    scene.add(bird);
    birds.push(item);
  }

  return { creatures, birds };
}

export function updateWildlife(state, time, dt, playerX, playerZ, heightAt) {
  for (const animal of state.creatures) {
    const mesh = animal.mesh;
    const dxp = mesh.position.x - playerX;
    const dzp = mesh.position.z - playerZ;
    const distance = Math.hypot(dxp, dzp);
    if (distance < (animal.kind === 'deer' ? 48 : 24)) animal.flee = Math.max(animal.flee, 4.5);
    animal.flee = Math.max(0, animal.flee - dt);
    animal.pause -= dt;

    let targetX, targetZ, speedFactor = 1;
    if (animal.flee > 0 && distance > 0.01) {
      targetX = mesh.position.x + dxp / distance * animal.radius * 0.8;
      targetZ = mesh.position.z + dzp / distance * animal.radius * 0.8;
      speedFactor = animal.kind === 'deer' ? 4.2 : 2.8;
    } else {
      const phase = time * animal.speed * 0.12 + animal.phase;
      targetX = animal.homeX + Math.cos(phase) * animal.radius;
      targetZ = animal.homeZ + Math.sin(phase * 0.83) * animal.radius;
      if (animal.pause <= 0 && Math.sin(phase * 0.37) > 0.94) animal.pause = 3 + Math.abs(Math.sin(phase)) * 5;
      if (animal.pause > 0) { targetX = mesh.position.x; targetZ = mesh.position.z; speedFactor = 0; }
    }

    const vx = targetX - mesh.position.x;
    const vz = targetZ - mesh.position.z;
    const length = Math.hypot(vx, vz);
    const maxStep = (animal.kind === 'deer' ? 1.65 : animal.kind === 'fox' ? 1.15 : 0.75) * speedFactor * dt;
    if (length > 0.05) {
      const step = Math.min(length, maxStep);
      mesh.position.x += vx / length * step;
      mesh.position.z += vz / length * step;
      mesh.rotation.y = Math.atan2(vx, vz);
    }
    mesh.position.y = heightAt(mesh.position.x, mesh.position.z);
    const moving = length > 0.05 && speedFactor > 0;
    const gait = moving ? Math.sin(time * (animal.flee > 0 ? 13 : 5.5) + animal.phase) : Math.sin(time * 1.5 + animal.phase) * 0.05;
    animal.mesh.userData.legs.forEach((leg, i) => {
      const phase = i < 2 ? 0 : Math.PI;
      leg.rotation.x = gait * (i % 2 ? -1 : 1) * (animal.kind === 'hare' ? 0.55 : 0.34) + Math.sin(phase) * 0.02;
    });
    animal.mesh.userData.head.rotation.x = Math.sin(time * 0.8 + animal.phase) * 0.055 + (animal.flee > 0 ? -0.16 : 0);
    animal.mesh.userData.tail.rotation.x = Math.sin(time * 2 + animal.phase) * 0.12;
    animal.mesh.userData.tail.rotation.z = Math.sin(time * 1.4 + animal.phase) * 0.08;
    animal.mesh.userData.body.position.y = 0.98 + (moving ? Math.abs(gait) * 0.035 : Math.sin(time * 1.3 + animal.phase) * 0.012);
  }

  for (const bird of state.birds) {
    const t = time * bird.speed + bird.phase;
    bird.mesh.position.set(
      bird.cx + Math.cos(t) * bird.radius,
      heightAt(bird.cx, bird.cz) + bird.height + Math.sin(t * 1.7) * 3.5,
      bird.cz + Math.sin(t) * bird.radius
    );
    bird.mesh.lookAt(bird.mesh.position.x + Math.cos(t + 0.1), bird.mesh.position.y, bird.mesh.position.z + Math.sin(t + 0.1));
    const flap = Math.sin(time * 9 + bird.phase) * 0.62;
    for (const wing of bird.mesh.userData.wings) wing.wing.rotation.z = wing.side * flap;
  }
}
