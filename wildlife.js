// Wildlife for Explorer: deer, foxes, hares, birds and geese.
//
// Every herd and animal has a fixed home range and a daily round (see
// territories.js), so the same deer are in the same wood on every device and
// at the same time of day: bedded among the trees by day, out on the meadows
// at night, down to the water at first light. A small pool of animal models is
// lent to whichever home ranges are near the player. Animals graze, look up
// when you come near and bolt (the whole herd) if you get too close or run at
// them; afterwards they drift back to what they were doing.
//
// The year turns too: stags roar in the autumn rut, cast their antlers in
// spring and grow new ones in velvet; fawns follow the hinds through the
// summer; fox cubs play at the earth in early summer evenings and vixens
// scream on winter nights; hares box in March; geese pass over in spring and
// autumn.
//
// Each animal is a handful of merged, vertex-coloured meshes (body, neck/head,
// four legs, tail), so a whole herd costs few draw calls.

import { buildTerritories, pathAt, antlerState, SEASON, hash } from './territories.js';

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
    walk: 1.2, trot: 3.2, run: 7.5, alert: 85, flee: 42, gait: 5.2, runGait: 11, spread: [4, 13], vis: 650
  },
  fox: {
    scale: 0.52, colours: { body: 0xa85e32, light: 0xe4d7bd, leg: 0x3e2a20, dark: 0x2a1d17 },
    walk: 1.4, trot: 3, run: 6.5, alert: 50, flee: 26, gait: 7, runGait: 14, spread: [1.5, 4], vis: 280
  },
  hare: {
    scale: 0.36, colours: { body: 0x8b8068, light: 0xd0c6ac, leg: 0x6c604d, dark: 0x2c2620 },
    walk: 1.1, trot: 2.5, run: 8, alert: 32, flee: 17, gait: 6, runGait: 12, spread: [1.5, 6], vis: 260
  }
};
const HIP = { deer: 0.86, fox: 0.8, hare: 0.78 };

function makeQuadruped(THREE, kind, material, geos, random, opt = {}) {
  const sp = SPECIES[kind];
  const C = {};
  for (const k in sp.colours) {
    // A little per-animal colour variation; fawns and cubs are paler.
    const c = new THREE.Color(sp.colours[k]);
    const v = (0.9 + random() * 0.2) * (opt.young && k === 'body' ? 1.12 : 1);
    C[k] = new THREE.Color(c.r * v, c.g * v, c.b * v);
  }
  const eye = new THREE.Color(0x121110);
  const inner = new THREE.Color(0xb66e65);
  const deer = kind === 'deer', fox = kind === 'fox', hare = kind === 'hare';

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const torso = new PartBuilder(THREE, geos)
    .ellipsoid(C.body, [0, 0.98, -0.02], deer ? [0.46, 0.42, 0.88] : fox ? [0.38, 0.34, 0.72] : [0.4, 0.38, 0.5])
    .ellipsoid(C.light, [0, 0.86, 0.1], deer ? [0.36, 0.3, 0.66] : [0.3, 0.26, 0.42])
    .ellipsoid(C.body, [0, 1.02, 0.5], deer ? [0.36, 0.38, 0.36] : [0.3, 0.3, 0.3]);
  if (deer) torso.ellipsoid(C.light, [0, 1.06, -0.78], [0.26, 0.26, 0.14]);   // rump patch
  if (deer && opt.young) {
    // A fawn's dappled back.
    const spot = new THREE.Color(0xe8dcc0);
    for (let i = 0; i < 14; i++) {
      const side = i % 2 ? 1 : -1, along = -0.6 + (i >> 1) * 0.17;
      torso.ellipsoid(spot, [side * (0.25 + random() * 0.1), 1.2 + random() * 0.08, along], [0.05, 0.035, 0.05]);
    }
  }
  body.add(torso.build(material));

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
  head.add(hb.build(material));

  // Antlers are their own mesh so they can be cast, regrown and in velvet.
  let antlers = null;
  if (opt.antlers) {
    const ab = new PartBuilder(THREE, geos), white = new THREE.Color(0xffffff);
    for (const side of [-1, 1]) {
      ab.add(geos.antler, white, [side * 0.17, 0.42, -0.08], [1, 1, 1], [0.15, 0, side * -0.3]);
      for (let k = 0; k < 3; k++) ab.add(geos.tine, white, [side * (0.2 + k * 0.03), 0.3 + k * 0.12, 0.0 + k * 0.02], [1, 1, 1], [0.6, 0, side * -0.45]);
    }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, color: 0x7a6448 });
    antlers = ab.build(mat);
    antlers.geometry.translate(0, -0.18, 0);
    antlers.position.y = 0.18;
    head.add(antlers);
  }

  const legs = [];
  const hipY = HIP[kind];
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
      .ellipsoid(i >= 2 ? C.body : C.leg, [0, -len * 0.28, -0.02], [thick * 1.9, len * 0.32, thick * 2.1])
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

  const base = sp.scale * (0.92 + random() * 0.16) * (opt.young ? (deer ? 0.55 : 0.55) : 1);
  root.scale.setScalar(base);
  root.userData = { kind, body, neckPivot, head, legs, tail, antlers, base };
  return root;
}

function makeBird(THREE, geos, material, colour = 0x30352f, scale = 1) {
  const group = new THREE.Group();
  const dark = new THREE.Color(colour), beak = new THREE.Color(0xc19a52);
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
  group.scale.setScalar(scale);
  return group;
}

// ── Building the population ────────────────────────────────────────

export function buildWildlife(THREE, { scene, heightAt, riverDistance, biomeAt, isMobile, isWater = () => false, woodAt = () => 0 }) {
  const random = rng(0x71d11fe);
  const sphere = new THREE.SphereGeometry(1, isMobile ? 8 : 12, isMobile ? 6 : 8);
  const geos = {
    sphere,
    antler: new THREE.CylinderGeometry(0.02, 0.045, 0.62, 5),
    tine: new THREE.CylinderGeometry(0.015, 0.03, 0.3, 5),
    beak: new THREE.ConeGeometry(0.045, 0.15, 5)
  };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  const t0 = performance.now();
  const territories = buildTerritories({ heightAt, riverDistance, biomeAt, isWater, woodAt, isMobile });
  console.info("Territories in", Math.round(performance.now() - t0), "ms");

  // A pool of animals, lent to whichever home ranges are near the player.
  const slots = [];
  const member = (slot, kind, role, opt) => {
    const mesh = makeQuadruped(THREE, kind, material, geos, random, opt);
    mesh.visible = false;
    scene.add(mesh);
    const m = {
      mesh, ud: mesh.userData, kind, role, herd: slot, active: false,
      offX: 0, offZ: 0, offT: 0, phase: random() * Math.PI * 2,
      state: 'calm', stateTime: 0, heading: 0, speed: 0, graze: 0, lie: 0, crouch: 0, rear: 0, jump: 0, roar: 0, nextPounce: 0,
      parts: (() => { const list = []; mesh.traverse(o => { if (o.isMesh) list.push(o); }); return list; })(),
      shadows: true
    };
    slot.members.push(m);
    return m;
  };
  const makeSlot = kind => {
    const slot = { kind, terr: null, members: [], alarm: 0, dispX: 0, dispZ: 0, count: 0, plan: {}, flushed: false };
    if (kind === 'deer') {
      for (let i = 0; i < 5; i++) member(slot, 'deer', 'hind');
      member(slot, 'deer', 'stag', { antlers: true });
      for (let i = 0; i < 2; i++) member(slot, 'deer', 'fawn', { young: true });
    } else if (kind === 'fox') {
      member(slot, 'fox', 'adult');
      for (let i = 0; i < 3; i++) member(slot, 'fox', 'cub', { young: true });
    } else for (let i = 0; i < 2; i++) member(slot, 'hare', 'adult');
    slots.push(slot);
  };
  for (let i = 0; i < (isMobile ? 3 : 4); i++) makeSlot('deer');
  for (let i = 0; i < (isMobile ? 2 : 3); i++) makeSlot('fox');
  for (let i = 0; i < (isMobile ? 5 : 7); i++) makeSlot('hare');

  const birds = [];
  const birdCount = isMobile ? 10 : 18;
  for (let i = 0; i < birdCount; i++) {
    const bird = makeBird(THREE, geos, material);
    bird.visible = false;
    scene.add(bird);
    birds.push({ mesh: bird, cx: 0, cz: 0, placed: false, radius: 35 + random() * 110, height: 22 + random() * 40, speed: 0.16 + random() * 0.18, phase: random() * Math.PI * 2 });
  }
  // A skein of geese on passage in spring and autumn.
  const geese = { active: false, slotKey: null, birds: [], x: 0, z: 0, y: 0, dir: 0, honk: 0, seen: 0 };
  for (let i = 0; i < 17; i++) {
    const g = makeBird(THREE, geos, material, 0x5d574c, 2.4);
    g.visible = false;
    scene.add(g);
    geese.birds.push(g);
  }
  // A cast antler lying near a deer bed in spring.
  const castAntler = new PartBuilder(THREE, geos);
  {
    const col = new THREE.Color(0x8c7656);
    castAntler.add(geos.antler, col, [0, 0.03, 0], [1.1, 1.1, 1.1], [Math.PI / 2 - 0.06, 0, 0.1]);
    for (let k = 0; k < 3; k++) castAntler.add(geos.tine, col, [0.05 + k * 0.01, 0.07, -0.15 + k * 0.14], [1, 1, 1], [0.3, 0, -1.2]);
  }
  const antlerMesh = castAntler.build(material);
  antlerMesh.visible = false;
  scene.add(antlerMesh);

  const creatures = slots.flatMap(s => s.members);
  return {
    slots, creatures, birds, geese, antlerMesh, random, heightAt, riverDistance, biomeAt, isWater, territories,
    timers: { assign: 0, roar: 20, vixen: 40, sightings: 0 }, antler: null, watch: {}
  };
}

// ── Behaviour ──────────────────────────────────────────────────────

const angleTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const TAU = Math.PI * 2;
const P = { x: 0, z: 0, dir: 0 };
const _f = { x: 0, z: 0 };

function assign(state, slot, t, T, seasonDay, heightAt) {
  slot.terr = t; slot.alarm = 0; slot.dispX = slot.dispZ = 0; slot.flushed = false;
  const r = state.random;
  let count = 0;
  for (const m of slot.members) {
    let on = false;
    if (t.kind === 'deer') {
      const hinds = slot.members.filter(q => q.role === 'hind');
      const fawns = slot.members.filter(q => q.role === 'fawn');
      if (m.role === 'hind') on = hinds.indexOf(m) < t.hinds;
      else if (m.role === 'stag') on = t.keepsStag || SEASON.stagsWithHinds(seasonDay);
      else on = SEASON.fawns(seasonDay) && fawns.indexOf(m) < t.fawnCount;
      if (m.role === 'fawn') m.mesh.scale.setScalar(m.ud.base * (1 + Math.max(0, (seasonDay - 156) / 144) * 0.45));
      if (m.role === 'stag') {
        const a = antlerState(t.stagSeed, seasonDay);
        m.ud.antlers.visible = a.scale > 0;
        m.ud.antlers.scale.set(a.scale, 0.4 + 0.6 * a.scale, a.scale);
        m.ud.antlers.material.color.setHex(a.velvet ? 0x5e4a3a : 0x9a8366);
        m.ud.antlers.material.roughness = a.velvet ? 1 : 0.7;
      }
    } else if (t.kind === 'fox') on = m.role === 'adult' || slot.members.indexOf(m) <= t.cubs;
    else on = m === slot.members[0] || t.pair;
    m.active = on;
    m.mesh.visible = false;
    if (!on) continue;
    m.index = count++;
    m.offX = (r() - 0.5) * 8; m.offZ = (r() - 0.5) * 8; m.offT = r() * 10;
    m.state = 'calm'; m.speed = 0; m.lie = 0; m.crouch = 0; m.rear = 0; m.jump = 0; m.roar = 0;
  }
  slot.count = count;
  // Start everyone where they should be.
  const plan = state.territories.plan(t, T, slot.plan, seasonDay);
  for (const m of slot.members) {
    if (!m.active) continue;
    const tg = target(state, slot, m, plan, 0);
    m.mesh.position.set(tg.x, heightAt(tg.x, tg.z), tg.z);
    m.heading = tg.dir ?? r() * TAU;
    if (plan.mode === 'bed') m.lie = 1;
    if (plan.mode === 'form') m.crouch = 1;
  }
}

// Where a member wants to be, given its home range's plan.
const TG = { x: 0, z: 0, dir: null };
function target(state, slot, m, plan, time) {
  const t = slot.terr, i = m.index;
  TG.dir = null;
  const cx = plan.x + slot.dispX, cz = plan.z + slot.dispZ;
  switch (plan.mode) {
    case 'travel': case 'hunt': {
      const back = t.kind === 'deer' ? (m.role === 'fawn' ? (i - 0.5) * 3.4 : i * 3.4) : 0;
      pathAt(plan.path, plan.s - back, P);
      TG.x = P.x + slot.dispX; TG.z = P.z + slot.dispZ; TG.dir = P.dir;
      return TG;
    }
    case 'drink': {
      const lat = (i - slot.count / 2) * 1.7, c = Math.cos(plan.dir), s = Math.sin(plan.dir);
      const back = (i % 2) * 1.2 + (m.role === 'fawn' ? 1.5 : 0);
      TG.x = cx + c * lat - s * back; TG.z = cz - s * lat - c * back; TG.dir = plan.dir;
      return TG;
    }
    case 'bed': {
      const b = t.beds[i];
      TG.x = b[0] + slot.dispX; TG.z = b[1] + slot.dispZ; TG.dir = b[2];
      return TG;
    }
    case 'den': case 'cubs': {
      const [dx, dz, dir] = t.den;
      if (m.role === 'adult') { TG.x = dx + Math.sin(dir) * 2; TG.z = dz + Math.cos(dir) * 2; TG.dir = dir; return TG; }
      TG.x = dx + Math.sin(dir) * 3.5 + m.offX * 0.6; TG.z = dz + Math.cos(dir) * 3.5 + m.offZ * 0.6;
      return TG;
    }
    case 'form': TG.x = cx; TG.z = cz; TG.dir = plan.dir; return TG;
    case 'box': {
      const side = i ? 1 : -1, a = plan.dir;
      TG.x = cx + Math.sin(a) * side * 0.55; TG.z = cz + Math.cos(a) * side * 0.55; TG.dir = a + (i ? Math.PI : 0);
      return TG;
    }
    default: {
      // feed / browse / graze: spread out about the centre. Fawns stay by a hind.
      if (m.role === 'fawn') {
        const mum = slot.members.find(q => q.active && q.role === 'hind');
        TG.x = (mum ? mum.mesh.position.x : cx) + m.offX * 0.25 + 1.2; TG.z = (mum ? mum.mesh.position.z : cz) + m.offZ * 0.25;
        return TG;
      }
      const spread = plan.mode === 'browse' ? 0.5 : 1;
      TG.x = cx + m.offX * spread; TG.z = cz + m.offZ * spread;
      return TG;
    }
  }
}

function yearOf(date) { return date.getFullYear(); }

/**
 * @param state from buildWildlife
 * @param time elapsed seconds; dt frame seconds
 * @param opts { viewYaw, playerSpeed, date, seasonDay, sunElevation, audio, journal, camera }
 */
export function updateWildlife(state, time, dt, playerX, playerZ, heightAt, opts = {}) {
  const r = state.random;
  const viewYaw = opts.viewYaw ?? 0;
  const playerSpeed = opts.playerSpeed || 0;
  const running = playerSpeed > 6;
  const date = opts.date || new Date();
  const T = state.territories.clock.hours(date);
  const seasonDay = opts.seasonDay ?? 180;
  const sunE = opts.sunElevation ?? 0.5;
  const journal = opts.journal;
  const year = yearOf(date);
  const fwdX = -Math.sin(viewYaw), fwdZ = -Math.cos(viewYaw);
  const panOf = (x, z) => { const dx = x - playerX, dz = z - playerZ, d = Math.hypot(dx, dz) || 1; return (dx * Math.cos(viewYaw) - dz * Math.sin(viewYaw)) / d; };
  const looking = (x, z, d) => { const dx = x - playerX, dz = z - playerZ, L = Math.hypot(dx, dz) || 1; return L < d && (dx * fwdX + dz * fwdZ) / L > 0.88; };
  const note = (key, title, text, x, z, banner) => { if (journal && !journal.has(key)) journal.record(key, 'wildlife', title, text, x, z, banner); };
  state.T = T; state.seasonDay = seasonDay;

  // ── Lend the pool to the nearest home ranges ─────────────────────
  state.timers.assign -= dt;
  if (Math.hypot(playerX - (state.lastX ?? playerX), playerZ - (state.lastZ ?? playerZ)) > 40) state.timers.assign = 0;   // a jump (teleport)
  state.lastX = playerX; state.lastZ = playerZ;
  if (state.timers.assign <= 0) {
    state.timers.assign = 0.5;
    const tmp = {};
    for (const kind of ['deer', 'fox', 'hare']) {
      const R = kind === 'deer' ? 560 : kind === 'fox' ? 270 : 240;
      const list = kind === 'deer' ? state.territories.deer : kind === 'fox' ? state.territories.foxes : state.territories.hares;
      const near = [];
      for (const t of list) {
        if (Math.abs(t.ax - playerX) > 1400 || Math.abs(t.az - playerZ) > 1400) { t.dist = Infinity; continue; }
        const p = state.territories.plan(t, T, tmp, seasonDay);
        t.dist = Math.hypot(p.x - playerX, p.z - playerZ);
        t.hidden = p.mode === 'den';
        if (t.dist < R && !t.hidden) near.push(t);
      }
      near.sort((a, b) => a.dist - b.dist);
      const pool = state.slots.filter(s => s.kind === kind);
      for (const s of pool) {
        if (s.terr && (s.terr.dist > R + 90 || s.terr.hidden)) { s.terr = null; for (const m of s.members) { m.active = false; m.mesh.visible = false; } }
      }
      for (const t of near) {
        if (pool.some(s => s.terr === t)) continue;
        const free = pool.find(s => !s.terr);
        if (!free) break;
        assign(state, free, t, T, seasonDay, heightAt);
      }
    }
  }

  // ── Calls in the night ───────────────────────────────────────────
  const nearestOf = (list, maxD, filter) => {
    let best = null, bd = maxD;
    const tmp = {};
    for (const t of list) {
      if (Math.abs(t.ax - playerX) > maxD + 800 || Math.abs(t.az - playerZ) > maxD + 800) continue;
      const p = state.territories.plan(t, T, tmp, seasonDay);
      const d = Math.hypot(p.x - playerX, p.z - playerZ);
      if (d < bd && (!filter || filter(p))) { bd = d; best = { t, x: p.x, z: p.z, d }; }
    }
    return best;
  };
  if (SEASON.rut(seasonDay) && sunE < 0.25) {
    state.timers.roar -= dt;
    if (state.timers.roar <= 0) {
      state.timers.roar = 18 + r() * 40;
      const n = nearestOf(state.territories.deer, 1700);
      if (n) {
        if (opts.audio) opts.audio.call('roar', n.d / 1700, panOf(n.x, n.z));
        const slot = state.slots.find(s => s.terr === n.t);
        const stag = slot && slot.members.find(m => m.role === 'stag' && m.active);
        if (stag) stag.roar = 5;
        note('rut:' + year, 'The rut', 'A stag roaring somewhere out there: a deep, rasping bellow, again and again. Another answered from further off. The rut has started.', n.x, n.z, ['THE RUT', 'Stags roaring', 'Autumn']);
      }
    }
  }
  if (SEASON.vixens(seasonDay) && sunE < -0.08) {
    state.timers.vixen -= dt;
    if (state.timers.vixen <= 0) {
      state.timers.vixen = 50 + r() * 110;
      const n = nearestOf(state.territories.foxes, 1400, p => p.mode === 'hunt');
      if (n) {
        if (opts.audio) opts.audio.call('vixen', n.d / 1400, panOf(n.x, n.z));
        note('vixen:' + year, 'A scream in the dark', 'A terrible scream from the edge of the wood, like someone being hurt. Then again. It was a vixen calling: it is their season. It still made my skin crawl.', n.x, n.z);
      }
    }
  }

  // ── The animals ──────────────────────────────────────────────────
  for (const slot of state.slots) {
    const t = slot.terr;
    if (!t) continue;
    const sp = SPECIES[slot.kind];
    const plan = state.territories.plan(t, T, slot.plan, seasonDay);
    const lying = plan.mode === 'bed', inForm = plan.mode === 'form';

    // When calm again, drift back towards the routine at a walk.
    if (slot.alarm <= 0) {
      const dl = Math.hypot(slot.dispX, slot.dispZ);
      if (dl > 0.01) { const k = Math.max(0, dl - 0.6 * dt) / dl; slot.dispX *= k; slot.dispZ *= k; }
    }
    slot.alarm = Math.max(0, slot.alarm - dt);

    let sumX = 0, sumZ = 0, n = 0, tgX = 0, tgZ = 0;
    for (const a of slot.members) {
      if (!a.active) continue;
      const mesh = a.mesh, ud = a.ud;
      const dxp = mesh.position.x - playerX, dzp = mesh.position.z - playerZ;
      const dist = Math.hypot(dxp, dzp) || 0.01;
      const hiddenInDen = plan.mode === 'den';
      mesh.visible = !hiddenInDen && dist < (inForm ? 70 : sp.vis);
      const wantShadows = dist < 70;
      if (wantShadows !== a.shadows) { a.shadows = wantShadows; for (const part of a.parts) part.castShadow = wantShadows; }

      // Senses. Bedded deer and hares in their forms sit tight until you are close.
      const fleeDist = (inForm ? 8 : lying ? sp.flee * 0.7 : sp.flee) * (running ? 1.6 : 1);
      const alertDist = inForm ? 0 : (lying ? sp.alert * 0.7 : sp.alert) * (running ? 1.4 : 1);
      if (dist < fleeDist && slot.alarm <= 0) {
        slot.alarm = 9;
        if (inForm && !slot.flushed) {
          slot.flushed = true;
          note('obs:hare-flush', 'Flushed a hare', 'A hare burst out of the grass almost under my feet and was gone in a zig-zag. It had been lying flat in its form the whole time, ears down. I would have walked past it.', mesh.position.x, mesh.position.z);
        }
      }
      if (slot.alarm > 0 && a.state !== 'flee') { a.state = 'flee'; }
      else if (slot.alarm <= 0 && a.state === 'flee') { a.state = 'calm'; }
      if (a.state !== 'flee') a.state = dist < alertDist ? 'alert' : 'calm';

      // Fresh spots to graze now and then.
      a.offT -= dt;
      if (a.offT <= 0) {
        const [s0, s1] = sp.spread, ang = r() * TAU, d = s0 + r() * (s1 - s0);
        a.offX = Math.cos(ang) * d; a.offZ = Math.sin(ang) * d;
        a.offT = plan.mode === 'cubs' ? 1.5 + r() * 2.5 : 8 + r() * 16;
      }

      const tg = target(state, slot, a, plan, time);
      tgX += tg.x - slot.dispX; tgZ += tg.z - slot.dispZ;
      let targetSpeed = 0, desired = a.heading;
      const tdx = tg.x - mesh.position.x, tdz = tg.z - mesh.position.z, td = Math.hypot(tdx, tdz);
      if (a.state === 'flee') {
        desired = Math.atan2(dxp, dzp) + Math.sin(time * 0.7 + a.phase) * 0.35;
        targetSpeed = a.lie > 0.3 ? 0 : sp.run * (0.85 + 0.15 * Math.sin(a.phase)) * (a.role === 'cub' ? 0.6 : 1);
        if (dist > fleeDist * 4.5) slot.alarm = Math.min(slot.alarm, 1);
      } else {
        if (td > 0.35) {
          desired = Math.atan2(tdx, tdz);
          const max = td > 25 ? sp.trot : plan.mode === 'cubs' ? sp.trot * 0.8 : sp.walk * (slot.kind === 'fox' && plan.mode === 'hunt' ? 1.1 : 1);
          targetSpeed = Math.min(max, td * 1.2);
        } else if (tg.dir !== null) desired = tg.dir;
        if (a.state === 'alert') { desired = Math.atan2(-dxp, -dzp); targetSpeed = 0; }
      }
      // Lying down and getting up.
      const wantLie = a.state !== 'flee' && lying && td < 0.8 ? 1 : 0;
      a.lie += (wantLie - a.lie) * Math.min(1, dt * (wantLie ? 0.5 : 2.5));
      const wantCrouch = a.state !== 'flee' && inForm && td < 0.8 ? 1 : 0;
      a.crouch += (wantCrouch - a.crouch) * Math.min(1, dt * (wantCrouch ? 0.6 : 6));
      if (a.lie > 0.15 || a.crouch > 0.5 && a.state !== 'flee') targetSpeed = 0;

      const turnRate = a.state === 'flee' ? 4 : td > 0.35 ? 2.2 : 1.2;
      a.heading += THREE_clamp(angleTo(a.heading, desired), -turnRate * dt, turnRate * dt);
      a.speed += (targetSpeed - a.speed) * Math.min(1, dt * (a.state === 'flee' ? 3 : 1.8));
      if (a.speed > 0.02) {
        const nx = mesh.position.x + Math.sin(a.heading) * a.speed * dt;
        const nz = mesh.position.z + Math.cos(a.heading) * a.speed * dt;
        const nearWaterOk = plan.mode === 'drink' && a.state !== 'flee' ? 15.5 : 16.5;   // 0.5–1.5 m from the water's edge
        if (state.riverDistance(nx, nz) > nearWaterOk && !state.isWater(nx, nz) && Math.abs(nx) < 5600 && Math.abs(nz) < 5600) {
          mesh.position.x = nx; mesh.position.z = nz;
        } else if (a.state === 'flee') a.heading += Math.PI * 0.6 * dt * 4;
        else { mesh.position.x = nx; mesh.position.z = nz; }
      }
      mesh.position.y = heightAt(mesh.position.x, mesh.position.z);
      mesh.rotation.y = a.heading;
      sumX += mesh.position.x; sumZ += mesh.position.z; n++;

      // Fox: stop, listen, pounce.
      if (slot.kind === 'fox' && a.role === 'adult' && plan.mode === 'hunt' && !plan.moving && a.state === 'calm' && td < 1.5) {
        if (time > a.nextPounce) { a.jump = 0.001; a.nextPounce = time + 3 + r() * 5; }
      }
      if (a.jump > 0) { a.jump += dt / 0.85; if (a.jump >= 1) a.jump = 0; }
      // Boxing hares rear up at each other in bouts.
      const wantRear = plan.mode === 'box' && a.state === 'calm' && td < 1 && Math.sin(time * 0.9 + (a.index ? 0.4 : 0)) > 0.2 ? 1 : 0;
      a.rear += (wantRear - a.rear) * Math.min(1, dt * 5);
      a.roar = Math.max(0, a.roar - dt);

      // ── Pose ──
      const roaring = a.roar > 0 ? Math.min(1, a.roar, (5 - a.roar) * 3) : 0;
      const head = plan.mode === 'drink' && td < 1 ? 1 : 0;
      const feeding = a.state === 'calm' && a.speed < 0.2 && a.lie < 0.3 && (plan.mode === 'feed' || plan.mode === 'browse' || plan.mode === 'graze' || plan.mode === 'drink');
      const grazeTarget = head ? 1 : feeding ? (0.5 + 0.5 * Math.sin(time * 0.35 + a.phase * 3) > 0.25 ? 1 : 0.15) : 0;
      a.graze += (grazeTarget - a.graze) * Math.min(1, dt * 2.2);
      const alertLift = a.state === 'alert' ? 1 : 0;
      const isDeer = a.kind === 'deer';
      const listen = slot.kind === 'fox' && plan.mode === 'hunt' && !plan.moving ? 1 : 0;
      ud.neckPivot.rotation.x = a.graze * (isDeer ? 1.75 : 1.1) - alertLift * 0.18 - (a.state === 'flee' ? 0.25 : 0) - roaring * 0.75 + listen * 0.5 - a.rear * 0.4;
      ud.head.rotation.x = -a.graze * (isDeer ? 0.5 : 0.25) + Math.sin(time * 0.9 + a.phase) * 0.04 * (1 - alertLift) - roaring * 0.5;
      ud.head.rotation.y = a.state === 'alert' ? Math.sin(time * 0.6 + a.phase) * 0.25 : 0;
      ud.head.rotation.z = listen * Math.sin(time * 1.3 + a.phase) * 0.3;

      const hip = HIP[a.kind];
      const u = a.jump;
      const leap = u > 0 ? Math.sin(Math.PI * u) : 0;
      ud.body.rotation.x = a.graze * 0.06 - a.rear * 0.95 + (u > 0 ? (u < 0.5 ? -0.5 : 0.8) * leap : 0);
      const moving = a.speed > 0.15;
      const gaitRate = a.state === 'flee' ? sp.runGait : sp.gait;
      a.phase += dt * gaitRate * Math.min(1.6, a.speed / sp.walk + 0.2) * (moving ? 1 : 0);
      const stride = moving ? Math.min(1, a.speed / sp.walk) * (a.state === 'flee' || a.speed > sp.walk * 1.5 ? 0.55 : 0.32) : 0;
      const fold = Math.max(a.lie, a.crouch * 0.8);
      ud.legs.forEach((leg, i) => {
        const pair = a.kind === 'hare' || a.state === 'flee' ? (i < 2 ? 0 : Math.PI) : (i === 0 || i === 3 ? 0 : Math.PI);
        let rx = Math.sin(a.phase + pair) * stride * (a.kind === 'hare' ? 1.6 : 1);
        if (i < 2 && a.rear > 0.05) rx = -0.9 * a.rear + Math.sin(time * 13 + i * 2) * 0.6 * a.rear;
        leg.rotation.x = rx * (1 - fold) + (i < 2 ? -1.45 : 1.5) * fold;
        leg.scale.y = 1 - 0.5 * fold;
      });
      const bound = a.state === 'flee' ? Math.abs(Math.sin(a.phase)) * (isDeer ? 0.22 : 0.12) : 0;
      ud.body.position.y = (moving ? bound + Math.abs(Math.sin(a.phase)) * 0.03 : Math.sin(time * 1.3 + a.phase) * 0.008)
        - a.lie * hip * 0.62 - a.crouch * hip * 0.42 + a.rear * 0.45 + leap * 1.1;
      ud.body.position.z = leap * 0.5;
      ud.tail.rotation.x = (a.state === 'flee' && isDeer ? -0.9 : 0) + Math.sin(time * 2 + a.phase) * 0.12;
      ud.tail.rotation.z = Math.sin(time * 1.4 + a.phase) * 0.1;
    }
    // After a fright the herd settles where it ran to, then walks back.
    if (slot.alarm > 0 && n) { slot.dispX = sumX / n - tgX / n; slot.dispZ = sumZ / n - tgZ / n; }
    const lim = Math.hypot(slot.dispX, slot.dispZ);
    if (lim > 400) { slot.dispX *= 400 / lim; slot.dispZ *= 400 / lim; }
  }

  // ── What you notice (for the journal) ────────────────────────────
  state.timers.sightings -= dt;
  if (journal && state.timers.sightings <= 0) {
    state.timers.sightings = 0.5;
    for (const slot of state.slots) {
      const t = slot.terr;
      if (!t) continue;
      const m = slot.members.find(q => q.active && q.mesh.visible);
      if (!m || slot.alarm > 0) continue;
      const p = m.mesh.position;
      const mode = slot.plan.mode;
      const key = slot.kind + ':' + mode + (slot.members.some(q => q.active && q.role === 'fawn') ? '+f' : '') + (slot.kind === 'fox' && !slot.plan.moving ? '!' : '');
      const seen = looking(p.x, p.z, slot.kind === 'deer' ? 260 : 90);
      state.watch[key] = seen ? (state.watch[key] || 0) + 0.5 : 0;
      if (state.watch[key] < 1.5) continue;
      if (slot.kind === 'deer') {
        if (mode === 'drink') note('obs:deer-drink', 'Deer drinking', 'At first light the deer came down to the water to drink, one after another, heads down, ears turning. Then back up into the trees for the day.', p.x, p.z);
        if (mode === 'bed') note('obs:deer-bed', 'Lying up', 'Deer lying down in among the trees in the middle of the day, chewing, only their heads up. They come out to graze in the evening and spend the night in the open.', p.x, p.z);
        if (mode === 'travel') note('obs:deer-file', 'In single file', 'Deer walking in single file along a narrow path, stopping, going on. The paths are theirs: worn by them going the same way every day.', p.x, p.z);
        if (slot.members.some(q => q.active && q.role === 'fawn')) note('obs:fawns:' + year, 'Fawns', 'A fawn with the herd, spotted all over, keeping close to its mother.', p.x, p.z);
        const stag = slot.members.find(q => q.active && q.role === 'stag');
        if (stag && stag.ud.antlers && stag.ud.antlers.material.roughness === 1 && stag.ud.antlers.visible) note('obs:velvet:' + year, 'Antlers in velvet', 'The stag is growing new antlers, still covered in soft brown velvet. He threw off last year’s in the spring.', p.x, p.z);
      } else if (slot.kind === 'fox') {
        if (mode === 'hunt' && !slot.plan.moving) note('obs:fox-mouse', 'Mousing', 'A fox in the long grass, quite still, head on one side, listening. Then it sprang straight up and came down nose-first. I don’t think it caught anything.', p.x, p.z);
        if (mode === 'cubs') note('obs:cubs:' + year, 'Fox cubs', 'Cubs tumbling about at the mouth of an earth in the evening, chasing each other, while their mother lay watching.', p.x, p.z);
      } else if (mode === 'box') note('obs:boxing:' + year, 'Boxing hares', 'Two hares in the open, standing up on their hind legs and boxing each other. Spring madness.', p.x, p.z);
    }
  }

  // ── Birds ────────────────────────────────────────────────────────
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
    const flapping = Math.sin(time * 0.5 + bird.phase * 5) > -0.2;
    const flap = flapping ? Math.sin(time * 9 + bird.phase) * 0.62 : 0.08;
    for (const wing of bird.mesh.userData.wings) wing.wing.rotation.z = wing.side * flap;
  }

  // ── Geese on passage ─────────────────────────────────────────────
  const G = state.geese;
  const spring = seasonDay >= 50 && seasonDay <= 110, autumn = seasonDay >= 268 && seasonDay <= 325;
  const k3 = Math.floor(T / 2.5), startT = k3 * 2.5 + hash(k3, 78) * 1.5;
  if ((spring || autumn) && hash(k3, 77) < 0.55 && T > startT && T < startT + 0.14 && G.slotKey !== k3 && !G.active) {
    G.active = true; G.slotKey = k3;
    G.dir = (spring ? Math.PI * 0.85 : -Math.PI * 0.12) + (hash(k3, 79) - 0.5) * 0.5;   // north-east in spring, south-west in autumn
    const lat = (hash(k3, 80) - 0.5) * 900;
    G.x = playerX - Math.sin(G.dir) * 2600 + Math.cos(G.dir) * lat;
    G.z = playerZ - Math.cos(G.dir) * 2600 - Math.sin(G.dir) * lat;
    G.y = heightAt(playerX, playerZ) + 120 + hash(k3, 81) * 90;
    G.count = 9 + Math.floor(hash(k3, 82) * 8);
    G.honk = 0; G.seen = 0;
  }
  if (G.active) {
    G.x += Math.sin(G.dir) * 15 * dt; G.z += Math.cos(G.dir) * 15 * dt;
    const d = Math.hypot(G.x - playerX, G.z - playerZ);
    const along = (G.x - playerX) * Math.sin(G.dir) + (G.z - playerZ) * Math.cos(G.dir);
    if (along > 2800) { G.active = false; for (const b of G.birds) b.visible = false; }
    else {
      const c = Math.cos(G.dir), s = Math.sin(G.dir);
      G.birds.forEach((b, i) => {
        if (i >= G.count) { b.visible = false; return; }
        const rank = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
        const back = rank * 5.5, lat = side * rank * 4.2;
        b.visible = d < 2200;
        b.position.set(G.x - s * back + c * lat, G.y + Math.sin(time * 0.7 + i) * 0.6, G.z - c * back - s * lat);
        b.rotation.set(0, G.dir, 0);
        const flap = Math.sin(time * 4.2 + i * 0.6) * 0.5;
        for (const w of b.userData.wings) w.wing.rotation.z = w.side * flap;
      });
      G.honk -= dt;
      if (G.honk <= 0 && d < 1600) {
        G.honk = 5 + r() * 6;
        if (opts.audio) opts.audio.call('geese', d / 1600, panOf(G.x, G.z));
      }
      if (d < 900) note('geese:' + year + (spring ? 'a' : 'b'), spring ? 'Geese going north' : 'Geese going south', spring
        ? 'A long ragged V of geese, high up, calling to each other, heading north-east. The winter is over, then.'
        : 'Geese overhead in a long V, honking, heading south-west. They know something about the weather that I don’t.', playerX, playerZ);
    }
  }

  // ── A cast antler near a deer bed in spring ──────────────────────
  if (SEASON.castAntlers(seasonDay)) {
    state.antlerTimer = (state.antlerTimer || 0) - dt;
    if (state.antlerTimer <= 0) {
      state.antlerTimer = 1;
      state.antler = null;
      for (const t of state.territories.deer) {
        if (hash(t.id, year) > 0.3) continue;
        const b = t.beds[8];
        if (Math.hypot(b[0] - playerX, b[1] - playerZ) < 140 && !(journal && journal.has('antler:' + year + ':' + t.id))) { state.antler = { t, x: b[0], z: b[1], rot: b[2] }; break; }
      }
      const m = state.antlerMesh;
      m.visible = !!state.antler;
      if (state.antler) { m.position.set(state.antler.x, heightAt(state.antler.x, state.antler.z) + 0.02, state.antler.z); m.rotation.y = state.antler.rot; }
    }
    if (state.antler && Math.hypot(state.antler.x - playerX, state.antler.z - playerZ) < 2.2 && journal) {
      const first = !Object.keys(state.watch).some(k => k === 'antlerFound');
      journal.record('antler:' + year + ':' + state.antler.t.id, 'wildlife', 'A cast antler', 'An antler lying in the leaves where the deer lie up, dropped this spring. Heavy, with three points, the base still rough where it came away. He will already be growing the next one.', state.antler.x, state.antler.z, first ? ['FOUND', 'A cast antler', 'Dropped this spring'] : null);
      state.watch.antlerFound = 1;
      state.antler = null; state.antlerMesh.visible = false;
    }
  } else state.antlerMesh.visible = false;
}

function THREE_clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
