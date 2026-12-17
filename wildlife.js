// Biome-aware wildlife for Explorer.
//
// A small number of herds (deer), solitary foxes and hares live in a ring
// around the player rather than being scattered once over the whole 11 km map,
// so animals are actually met. Herds that fall far behind are quietly moved to
// a fresh, suitable spot out of view. Animals graze, look up when you come
// near and bolt (the whole herd) if you get too close or run at them.
//
// Each animal is a handful of merged, vertex-coloured meshes (body, neck/head,
// four legs, tail), so a whole herd costs few draw calls.

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ── Model building ─────────────────────────────────────────────────
// Parts are described as ellipsoids/cylinders with a colour and merged per
// animated node, so the only separate objects are the ones that move.

function partGeometry(THREE, geo, colour, matrix) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(matrix);
  const count = g.attributes.position.count;
  const c = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) { c[i * 3] = colour.r; c[i * 3 + 1] = colour.g; c[i * 3 + 2] = colour.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}

function mergeGeometries(THREE, list) {
  let total = 0;
  for (const g of list) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

class PartBuilder {
  constructor(THREE, geos) { this.THREE = THREE; this.geos = geos; this.parts = []; }
  add(geo, colour, position, scale, rotation = [0, 0, 0]) {
    const T = this.THREE;
    const m = new T.Matrix4().compose(
      new T.Vector3(...position),
      new T.Quaternion().setFromEuler(new T.Euler(...rotation)),
      new T.Vector3(...scale)
    );
    this.parts.push(partGeometry(T, geo, colour, m));
    return this;
  }
  ellipsoid(colour, position, scale, rotation) { return this.add(this.geos.sphere, colour, position, scale, rotation); }
  build(material) {
    const mesh = new this.THREE.Mesh(mergeGeometries(this.THREE, this.parts), material);
    mesh.castShadow = true;
    return mesh;
  }
}

const SPECIES = {
  deer: {
    scale: 1, colours: { body: 0x8a6445, light: 0xd0b994, leg: 0x5e4431, dark: 0x2c241d },
    walk: 1.5, run: 7.5, alert: 85, flee: 42, gait: 5.2, runGait: 11
  },
  fox: {
    scale: 0.52, colours: { body: 0xa85e32, light: 0xe4d7bd, leg: 0x3e2a20, dark: 0x2a1d17 },
    walk: 1.2, run: 6.5, alert: 50, flee: 26, gait: 7, runGait: 14
  },
  hare: {
    scale: 0.36, colours: { body: 0x8b8068, light: 0xd0c6ac, leg: 0x6c604d, dark: 0x2c2620 },
    walk: 0.8, run: 8, alert: 32, flee: 17, gait: 6, runGait: 12
  }
};

function makeQuadruped(THREE, kind, material, geos, random) {
  const sp = SPECIES[kind];
  const C = {};
  for (const k in sp.colours) {
    // A little per-animal colour variation.
    const c = new THREE.Color(sp.colours[k]);
    const v = 0.9 + random() * 0.2;
    C[k] = new THREE.Color(c.r * v, c.g * v, c.b * v);
  }
  const eye = new THREE.Color(0x121110);
  const inner = new THREE.Color(0xb66e65);
  const antler = new THREE.Color(0x7a6448);
  const deer = kind === 'deer', fox = kind === 'fox', hare = kind === 'hare';

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Torso (static relative to body).
  const torso = new PartBuilder(THREE, geos)
    .ellipsoid(C.body, [0, 0.98, -0.02], deer ? [0.46, 0.42, 0.88] : fox ? [0.38, 0.34, 0.72] : [0.4, 0.38, 0.5])
    .ellipsoid(C.light, [0, 0.86, 0.1], deer ? [0.36, 0.3, 0.66] : [0.3, 0.26, 0.42])
    .ellipsoid(C.body, [0, 1.02, 0.5], deer ? [0.36, 0.38, 0.36] : [0.3, 0.3, 0.3]);
  if (deer) torso.ellipsoid(C.light, [0, 1.06, -0.78], [0.26, 0.26, 0.14]);   // rump patch
  body.add(torso.build(material));

  // Neck pivot at the shoulders carries neck and head, so the animal can
  // lower its head to graze or raise it when alert.
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, deer ? 1.14 : 1.02, 0.5);
  body.add(neckPivot);
  const neck = new PartBuilder(THREE, geos)
    .ellipsoid(C.body, deer ? [0, 0.26, 0.1] : [0, 0.12, 0.1], deer ? [0.2, 0.42, 0.22] : [0.19, 0.24, 0.22], [deer ? 0.42 : 0.5, 0, 0]);
  neckPivot.add(neck.build(material));

  const head = new THREE.Group();
  head.position.set(0, deer ? 0.56 : 0.3, deer ? 0.3 : 0.3);
  neckPivot.add(head);
  const hb = new PartBuilder(THREE, geos)
    .ellipsoid(C.body, [0, 0, 0], deer ? [0.19, 0.22, 0.27] : [0.21, 0.19, 0.24])
    .ellipsoid(C.light, [0, -0.07, 0.2], deer ? [0.12, 0.11, 0.2] : fox ? [0.12, 0.09, 0.26] : [0.15, 0.12, 0.2])
    .ellipsoid(C.dark, [0, -0.06, deer ? 0.38 : fox ? 0.44 : 0.33], [0.07, 0.06, 0.07]);
  for (const side of [-1, 1]) {
    hb.ellipsoid(eye, [side * (deer ? 0.16 : 0.17), 0.05, 0.11], [0.035, 0.04, 0.035]);
    if (deer) hb.ellipsoid(C.light, [side * 0.24, 0.12, -0.05], [0.07, 0.045, 0.2], [0, 0, side * -0.38]);
    else {
      hb.ellipsoid(C.body, [side * 0.12, 0.2, -0.03], fox ? [0.09, 0.2, 0.06] : [0.07, 0.34, 0.06], [0, 0, side * -0.18]);
      if (fox) hb.ellipsoid(C.dark, [side * 0.135, 0.34, -0.03], [0.05, 0.07, 0.04], [0, 0, side * -0.18]);
      if (hare) hb.ellipsoid(inner, [side * 0.12, 0.22, 0.0], [0.04, 0.26, 0.02], [0, 0, side * -0.18]);
    }
  }
  if (deer && random() > 0.4) {
    for (const side of [-1, 1]) {
      hb.add(geos.antler, antler, [side * 0.17, 0.42, -0.08], [1, 1, 1], [0.15, 0, side * -0.3]);
      for (let k = 0; k < 3; k++) {
        hb.add(geos.tine, antler, [side * (0.2 + k * 0.03), 0.3 + k * 0.12, 0.0 + k * 0.02], [1, 1, 1], [0.6, 0, side * -0.45]);
      }
    }
  }
  head.add(hb.build(material));

  // Legs: the foot reaches the ground at the root's origin.
  const legs = [];
  const hipY = deer ? 0.86 : fox ? 0.8 : 0.78;
  const legPositions = hare
    ? [[-0.17, hipY, 0.3], [0.17, hipY, 0.3], [-0.22, hipY, -0.26], [0.22, hipY, -0.26]]
    : [[-0.22, hipY, 0.45], [0.22, hipY, 0.45], [-0.22, hipY, -0.5], [0.22, hipY, -0.5]];
  for (let i = 0; i < 4; i++) {
    const pivot = new THREE.Group();
    pivot.position.set(...legPositions[i]);
    body.add(pivot);
    const len = hipY - 0.04;
    const thick = deer ? 0.06 : hare && i >= 2 ? 0.11 : 0.075;
    const lb = new PartBuilder(THREE, geos)
      .ellipsoid(i >= 2 ? C.body : C.leg, [0, -len * 0.28, -0.02], [thick * 1.9, len * 0.32, thick * 2.1])   // thigh / upper leg
      .ellipsoid(C.leg, [0, -len * 0.66, 0], [thick, len * 0.36, thick * 1.1])
      .ellipsoid(C.dark, [0, -len + 0.035, 0.04], [thick * 1.05, 0.04, thick * 1.5]);
    pivot.add(lb.build(material));
    legs.push(pivot);
  }

  const tail = new THREE.Group();
  tail.position.set(0, deer ? 1.12 : 1.0, deer ? -0.84 : fox ? -0.7 : -0.48);
  body.add(tail);
  const tb = new PartBuilder(THREE, geos);
  if (deer) tb.ellipsoid(C.light, [0, -0.02, -0.08], [0.1, 0.15, 0.07]);
  else if (fox) tb.ellipsoid(C.body, [0, -0.06, -0.36], [0.17, 0.17, 0.44], [-0.3, 0, 0]).ellipsoid(C.light, [0, -0.17, -0.74], [0.11, 0.11, 0.14]);
  else tb.ellipsoid(C.light, [0, 0.02, -0.06], [0.13, 0.12, 0.12]);
  tail.add(tb.build(material));

  root.scale.setScalar(sp.scale * (0.92 + random() * 0.16));
  root.userData = { kind, body, neckPivot, head, legs, tail };
  return root;
}

function makeBird(THREE, geos, material) {
  const group = new THREE.Group();
  const dark = new THREE.Color(0x30352f), beak = new THREE.Color(0xc19a52);
  group.add(new PartBuilder(THREE, geos)
    .ellipsoid(dark, [0, 0, 0], [0.13, 0.12, 0.28])
    .ellipsoid(dark, [0, 0.045, 0.22], [0.09, 0.09, 0.1])
    .add(geos.beak, beak, [0, 0.025, 0.34], [1, 1, 1], [Math.PI / 2, 0, 0])
    .build(material));
  const wings = [];
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(side * 0.07, 0.035, -0.015);
    wing.add(new PartBuilder(THREE, geos).ellipsoid(dark, [side * 0.22, 0, 0], [0.28, 0.03, 0.12], [0, side * -0.12, 0]).build(material));
    group.add(wing);
    wings.push({ wing, side });
  }
  group.userData.wings = wings;
  return group;
}

// ── Population ─────────────────────────────────────────────────────

const HABITAT = {
  deer: { biomes: ['temperate', 'pinewood', 'highlands', 'heath', 'wetlands'], minY: 0.5, maxY: 170 },
  fox: { biomes: ['temperate', 'heath', 'pinewood', 'highlands', 'wetlands'], minY: 0.5, maxY: 150 },
  hare: { biomes: ['heath', 'wetlands', 'temperate', 'highlands'], minY: 0.5, maxY: 120 }
};

export function buildWildlife(THREE, { scene, heightAt, riverDistance, biomeAt, isMobile, isWater = () => false }) {
  const random = rng(0x71d11fe);
  const sphere = new THREE.SphereGeometry(1, isMobile ? 8 : 12, isMobile ? 6 : 8);
  const geos = {
    sphere,
    antler: new THREE.CylinderGeometry(0.02, 0.045, 0.62, 5),
    tine: new THREE.CylinderGeometry(0.015, 0.03, 0.3, 5),
    beak: new THREE.ConeGeometry(0.045, 0.15, 5)
  };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });

  const herds = [];
  const makeHerd = (kind, size) => {
    const herd = { kind, members: [], cx: 0, cz: 0, placed: false, retry: 0, alarm: 0, driftAngle: random() * Math.PI * 2 };
    for (let i = 0; i < size; i++) {
      const mesh = makeQuadruped(THREE, kind, material, geos, random);
      mesh.visible = false;
      scene.add(mesh);
      herd.members.push({
        mesh, kind, herd,
        offX: 0, offZ: 0,
        phase: random() * Math.PI * 2,
        state: 'graze', stateTime: random() * 6,
        heading: random() * Math.PI * 2,
        speed: 0, graze: random(),
        parts: (() => { const list = []; mesh.traverse(o => { if (o.isMesh) list.push(o); }); return list; })(),
        shadows: true
      });
    }
    herds.push(herd);
  };
  const deerHerds = isMobile ? 3 : 5;
  for (let i = 0; i < deerHerds; i++) makeHerd('deer', 2 + Math.floor(random() * 4));
  for (let i = 0; i < (isMobile ? 2 : 4); i++) makeHerd('fox', 1);
  for (let i = 0; i < (isMobile ? 4 : 7); i++) makeHerd('hare', random() < 0.3 ? 2 : 1);

  const birds = [];
  const birdCount = isMobile ? 10 : 18;
  for (let i = 0; i < birdCount; i++) {
    const bird = makeBird(THREE, geos, material);
    bird.visible = false;
    scene.add(bird);
    birds.push({ mesh: bird, cx: 0, cz: 0, placed: false, radius: 35 + random() * 110, height: 22 + random() * 40, speed: 0.16 + random() * 0.18, phase: random() * Math.PI * 2 });
  }

  const creatures = herds.flatMap(h => h.members);
  return { herds, creatures, birds, random, heightAt, riverDistance, biomeAt, isWater };
}

function suitable(state, kind, x, z) {
  const hab = HABITAT[kind];
  if (Math.abs(x) > 5500 || Math.abs(z) > 5500) return false;
  if (!hab.biomes.includes(state.biomeAt(x, z))) return false;
  if (state.riverDistance(x, z) < 40 || state.isWater(x, z)) return false;
  const y = state.heightAt(x, z);
  if (y < hab.minY || y > hab.maxY) return false;
  const slope = Math.max(Math.abs(state.heightAt(x + 4, z) - state.heightAt(x - 4, z)), Math.abs(state.heightAt(x, z + 4) - state.heightAt(x, z - 4))) / 8;
  return slope < 0.45;
}

// Places a herd somewhere in a ring around the player. After the first
// placement, spots in front of the camera are avoided so animals never pop in.
function placeHerd(state, herd, px, pz, viewYaw, first) {
  const r = state.random;
  for (let attempt = 0; attempt < 24; attempt++) {
    const dist = first ? 70 + r() * 330 : 230 + r() * 200;
    let angle = r() * Math.PI * 2;
    if (!first && viewYaw !== undefined) {
      // Camera looks along (-sin yaw, -cos yaw); keep out of a ±65° cone.
      const viewAngle = Math.atan2(-Math.cos(viewYaw), -Math.sin(viewYaw));
      let d = Math.atan2(Math.sin(angle - viewAngle), Math.cos(angle - viewAngle));
      if (Math.abs(d) < 1.15) angle += Math.sign(d || 1) * 1.15;
    }
    const x = px + Math.cos(angle) * dist, z = pz + Math.sin(angle) * dist;
    if (!suitable(state, herd.kind, x, z)) continue;
    herd.cx = x; herd.cz = z; herd.placed = true; herd.alarm = 0;
    for (const a of herd.members) {
      const spread = herd.kind === 'deer' ? 4 + r() * 10 : 1.5 + r() * 3;
      const ang = r() * Math.PI * 2;
      a.offX = Math.cos(ang) * spread; a.offZ = Math.sin(ang) * spread;
      a.mesh.position.set(x + a.offX, state.heightAt(x + a.offX, z + a.offZ), z + a.offZ);
      a.heading = r() * Math.PI * 2;
      a.state = 'graze'; a.stateTime = r() * 6; a.speed = 0;
      a.mesh.visible = true;
    }
    return true;
  }
  for (const a of herd.members) a.mesh.visible = false;
  return false;
}

const angleTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * @param state from buildWildlife
 * @param time elapsed seconds; dt frame seconds
 * @param playerX, playerZ player position
 * @param heightAt ground height function
 * @param [opts] { viewYaw: camera yaw, playerSpeed: m/s over ground }
 */
export function updateWildlife(state, time, dt, playerX, playerZ, heightAt, opts = {}) {
  const r = state.random;
  const viewYaw = opts.viewYaw;
  const playerSpeed = opts.playerSpeed || 0;
  const running = playerSpeed > 6;

  for (const herd of state.herds) {
    const sp = SPECIES[herd.kind];
    const dxh = herd.cx - playerX, dzh = herd.cz - playerZ;
    const herdDist = Math.hypot(dxh, dzh);

    if (!herd.placed || herdDist > 620) {
      herd.retry -= dt;
      if (herd.retry <= 0) {
        if (!placeHerd(state, herd, playerX, playerZ, viewYaw, !herd.placed && time < 5)) herd.retry = 1.5;
      }
      if (!herd.placed) continue;
    }

    // The herd's centre drifts slowly while calm, so grazing animals wander.
    if (herd.alarm <= 0) {
      herd.driftAngle += (r() - 0.5) * dt * 0.3;
      const nx = herd.cx + Math.cos(herd.driftAngle) * dt * 0.25;
      const nz = herd.cz + Math.sin(herd.driftAngle) * dt * 0.25;
      if (suitable(state, herd.kind, nx, nz)) { herd.cx = nx; herd.cz = nz; } else herd.driftAngle += Math.PI * 0.5;
    }
    herd.alarm = Math.max(0, herd.alarm - dt);

    for (const a of herd.members) {
      const mesh = a.mesh;
      const ud = mesh.userData;
      const dxp = mesh.position.x - playerX, dzp = mesh.position.z - playerZ;
      const dist = Math.hypot(dxp, dzp) || 0.01;
      // Small animals far away are a pixel or two: skip drawing them, and
      // only nearby animals cast shadows.
      mesh.visible = dist < (a.kind === 'deer' ? 650 : 260);
      const wantShadows = dist < 70;
      if (wantShadows !== a.shadows) { a.shadows = wantShadows; for (const part of a.parts) part.castShadow = wantShadows; }
      const fleeDist = sp.flee * (running ? 1.7 : 1);
      const alertDist = sp.alert * (running ? 1.4 : 1);

      // Senses: flee when close (the whole herd goes), alert when nearer.
      if (dist < fleeDist) herd.alarm = 9;
      if (herd.alarm > 0 && a.state !== 'flee') { a.state = 'flee'; a.stateTime = herd.alarm; }
      else if (herd.alarm <= 0 && a.state === 'flee') { a.state = 'graze'; a.stateTime = 3 + r() * 5; }
      else if (a.state !== 'flee' && dist < alertDist && a.state !== 'alert') { a.state = 'alert'; a.stateTime = 4 + r() * 4; }

      a.stateTime -= dt;
      let targetSpeed = 0, desired = a.heading;
      if (a.state === 'flee') {
        desired = Math.atan2(dxp, dzp) + Math.sin(time * 0.7 + a.phase) * 0.35;
        targetSpeed = sp.run * (0.85 + 0.15 * Math.sin(a.phase));
        if (dist > fleeDist * 4.5) herd.alarm = Math.min(herd.alarm, 1);
      } else if (a.state === 'alert') {
        desired = Math.atan2(-dxp, -dzp);            // turn to watch the player
        if (a.stateTime <= 0) { a.state = dist < alertDist ? 'alert' : 'graze'; a.stateTime = 3 + r() * 4; }
      } else if (a.state === 'walk') {
        const tx = herd.cx + a.offX - mesh.position.x, tz = herd.cz + a.offZ - mesh.position.z;
        if (Math.hypot(tx, tz) > 1.5) desired = Math.atan2(tx, tz);
        targetSpeed = sp.walk;
        if (a.stateTime <= 0 || Math.hypot(tx, tz) < 1.5) { a.state = 'graze'; a.stateTime = 4 + r() * 8; }
      } else {
        // graze: stand, head down; occasionally pick a new spot nearby.
        if (a.stateTime <= 0) {
          const spread = herd.kind === 'deer' ? 4 + r() * 12 : 1.5 + r() * 4;
          const ang = r() * Math.PI * 2;
          a.offX = Math.cos(ang) * spread; a.offZ = Math.sin(ang) * spread;
          a.state = 'walk'; a.stateTime = 6 + r() * 4;
        }
      }

      // Turn and accelerate smoothly.
      const turnRate = a.state === 'flee' ? 4 : 1.8;
      a.heading += THREE_clamp(angleTo(a.heading, desired), -turnRate * dt, turnRate * dt);
      a.speed += (targetSpeed - a.speed) * Math.min(1, dt * (a.state === 'flee' ? 3 : 1.5));
      if (a.speed > 0.02) {
        const nx = mesh.position.x + Math.sin(a.heading) * a.speed * dt;
        const nz = mesh.position.z + Math.cos(a.heading) * a.speed * dt;
        if (state.riverDistance(nx, nz) > 14 && !state.isWater(nx, nz) && Math.abs(nx) < 5600 && Math.abs(nz) < 5600) {
          mesh.position.x = nx; mesh.position.z = nz;
        } else a.heading += Math.PI * 0.6 * dt * 4;
      }
      mesh.position.y = heightAt(mesh.position.x, mesh.position.z);
      mesh.rotation.y = a.heading;

      // Pose: head down to graze, up when alert or running.
      const grazeTarget = a.state === 'graze' ? (0.5 + 0.5 * Math.sin(time * 0.35 + a.phase * 3) > 0.25 ? 1 : 0.15) : 0;
      a.graze += (grazeTarget - a.graze) * Math.min(1, dt * 2.2);
      const alertLift = a.state === 'alert' ? 1 : 0;
      ud.neckPivot.rotation.x = a.graze * (a.kind === 'deer' ? 1.75 : 1.1) - alertLift * 0.18 - (a.state === 'flee' ? 0.25 : 0);
      ud.head.rotation.x = -a.graze * (a.kind === 'deer' ? 0.5 : 0.25) + Math.sin(time * 0.9 + a.phase) * 0.04 * (1 - alertLift);
      ud.head.rotation.y = a.state === 'alert' ? Math.sin(time * 0.6 + a.phase) * 0.25 : 0;
      ud.body.rotation.x = a.graze * 0.06;

      const moving = a.speed > 0.15;
      const gaitRate = a.state === 'flee' ? sp.runGait : sp.gait;
      a.phase += dt * gaitRate * Math.min(1, a.speed / sp.walk + 0.2) * (moving ? 1 : 0);
      const stride = moving ? Math.min(1, a.speed / sp.walk) * (a.state === 'flee' ? 0.55 : 0.32) : 0;
      ud.legs.forEach((leg, i) => {
        const pair = a.kind === 'hare' || a.state === 'flee' ? (i < 2 ? 0 : Math.PI) : (i === 0 || i === 3 ? 0 : Math.PI);
        leg.rotation.x = Math.sin(a.phase + pair) * stride * (a.kind === 'hare' ? 1.6 : 1);
      });
      const bound = a.state === 'flee' ? Math.abs(Math.sin(a.phase)) * (a.kind === 'deer' ? 0.22 : 0.12) : 0;
      ud.body.position.y = moving ? bound + Math.abs(Math.sin(a.phase)) * 0.03 : Math.sin(time * 1.3 + a.phase) * 0.008;
      ud.tail.rotation.x = (a.state === 'flee' && a.kind === 'deer' ? -0.9 : 0) + Math.sin(time * 2 + a.phase) * 0.12;
      ud.tail.rotation.z = Math.sin(time * 1.4 + a.phase) * 0.1;
    }
  }

  for (const bird of state.birds) {
    if (!bird.placed || Math.hypot(bird.cx - playerX, bird.cz - playerZ) > 750) {
      const ang = r() * Math.PI * 2, d = 120 + r() * 480;
      bird.cx = playerX + Math.cos(ang) * d; bird.cz = playerZ + Math.sin(ang) * d;
      bird.ground = heightAt(bird.cx, bird.cz);
      bird.placed = true;
      bird.mesh.visible = true;
    }
    const t = time * bird.speed + bird.phase;
    bird.mesh.position.set(
      bird.cx + Math.cos(t) * bird.radius,
      bird.ground + bird.height + Math.sin(t * 1.7) * 3.5,
      bird.cz + Math.sin(t) * bird.radius
    );
    bird.mesh.lookAt(bird.mesh.position.x - Math.sin(t), bird.mesh.position.y, bird.mesh.position.z + Math.cos(t));
    // Flap in bursts, then glide.
    const flapping = Math.sin(time * 0.5 + bird.phase * 5) > -0.2;
    const flap = flapping ? Math.sin(time * 9 + bird.phase) * 0.62 : 0.08;
    for (const wing of bird.mesh.userData.wings) wing.wing.rotation.z = wing.side * flap;
  }
}

function THREE_clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
