// Fairy rings and will-o'-the-wisps.
//
// A dozen rings of pale mushrooms stand in glades and at wood edges across
// the land. By day they are only mushrooms. At night they glow, wisps dance
// round them, and from far off you see a faint green light among the trees.
//
// Wisps: pale lights that drift low over wet ground on still nights and
// slip away if you come near. Sometimes one waits ahead of you, and if you
// follow it, it keeps ahead, blinking out and showing again further on,
// until it brings you to a ring.
//
// Step into a ring at night and the wisps close round you; when the light
// clears you are standing by another ring somewhere else. The rings are
// joined in one loop (the fairy road), always in the same order, so in
// time you learn where each one takes you.
//
// The sites come from a seeded search over the land, so they are the same
// on every device. The wisps themselves are only for show and use their
// own random numbers.

export const RING_NAMES = [
  'The Pale Ring', "Puck's Round", 'The Dancing Ring', 'Lantern Ring', 'The Moon Ring', "Hob's Circle",
  'The Whispering Ring', 'Thimble Ring', 'The Elder Round', 'Gossamer Ring', 'The Hollow Ring', 'Starwort Ring'
];
const RING_NOTES = [
  'A ring of pale mushrooms in the grass, near enough perfect, the grass inside greener than the grass outside. Old people would not step into one.',
  'Mushrooms in a circle a few strides across. The ground in the ring is darker, as if something walked round and round here.',
  'A fairy ring: a wide circle of little cream mushrooms with nothing growing in the middle but short, very green grass.',
  'Pale mushrooms standing in a ring among the trees. Somebody has been here: there is not a single footprint inside it.'
];

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/**
 * Choose the ring sites. Deterministic: a seeded jittered search, scored
 * for small level glades with trees around them.
 * @returns {{id:string,kind:string,name:string,note:string,x:number,z:number,reach:number,next:number,index:number}[]}
 */
export function siteFairyRings(o) {
  const { heightAt, slopeAt, isWet, riverDistanceAt, woodAt, findColliders, avoid = [], seaLevel = 0 } = o;
  const COUNT = o.count || 12, SPACING = o.spacing || 1500, CELL = 700, TRIES = 20;
  const rand = rng(0xfa1e7);
  const ring8 = (x, z, r, f) => { let s = 0; for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; s += f(x + Math.cos(a) * r, z + Math.sin(a) * r); } return s / 8; };

  function score(x, z) {
    if (Math.abs(x) > 5300 || Math.abs(z) > 5300) return 0;
    const h = heightAt(x, z);
    if (h < seaLevel + 4) return 0;
    const slope = slopeAt(x, z);
    if (slope > 0.13) return 0;
    if (riverDistanceAt(x, z) < 45) return 0;
    for (const p of avoid) if (Math.abs(p.x - x) < 160 && Math.abs(p.z - z) < 160) return 0;
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, px = x + Math.cos(a) * 6, pz = z + Math.sin(a) * 6;
      if (isWet(px, pz) || Math.abs(heightAt(px, pz) - h) > 0.7) return 0;
    }
    if (isWet(x, z)) return 0;
    for (const c of findColliders(x, z, 8)) if (Math.hypot(c.x - x, c.z - z) < 6.5 + c.r) return 0;
    const centre = woodAt(x, z), around = ring8(x, z, 40, woodAt);
    return 0.25 + around + 1.5 * Math.max(0, around - centre) - 3 * slope;
  }

  const cands = [];
  for (let gz = -5250; gz < 5250; gz += CELL) for (let gx = -5250; gx < 5250; gx += CELL) {
    let best = null;
    for (let k = 0; k < TRIES; k++) {
      const x = gx + rand() * CELL, z = gz + rand() * CELL;
      const s = score(x, z);
      if (s > 0 && (!best || s > best.s)) best = { x, z, s };
    }
    if (best) cands.push(best);
  }
  cands.sort((a, b) => b.s - a.s || a.x - b.x);
  const picked = [];
  for (const c of cands) {
    if (picked.length >= COUNT) break;
    if (picked.every(p => Math.hypot(p.x - c.x, p.z - c.z) > SPACING)) picked.push(c);
  }
  // The fairy road: a loop through every ring, nearest first, from the best.
  const order = [0], left = new Set(picked.map((_, i) => i)); left.delete(0);
  while (left.size) {
    const last = picked[order[order.length - 1]];
    let bi = -1, bd = Infinity;
    for (const i of left) { const d = Math.hypot(picked[i].x - last.x, picked[i].z - last.z); if (d < bd) { bd = d; bi = i; } }
    order.push(bi); left.delete(bi);
  }
  return picked.map((p, i) => ({
    id: 'ring' + i, kind: 'ring', index: i, name: RING_NAMES[i % RING_NAMES.length], note: RING_NOTES[i % RING_NOTES.length],
    x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10, reach: 16,
    next: order[(order.indexOf(i) + 1) % order.length]
  }));
}

// Glowing points: a soft core and halo, at least a couple of pixels across
// so a far light still shows.
const POINT_VERT = /* glsl */`
attribute float size;
attribute vec3 color;
varying vec3 vColor;
uniform float uScale;
void main() {
  vColor = color;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float px = size * uScale / max(0.1, -mv.z);
  vColor *= min(1.0, px / 2.5);
  gl_PointSize = max(2.5, px);
}`;
const POINT_FRAG = /* glsl */`
varying vec3 vColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float a = exp(-r * r * 9.0) * 1.6 + exp(-r * r * 2.6) * 0.35 * (1.0 - r);
  gl_FragColor = vec4(vColor * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * @param {typeof import('three')} THREE
 * @param {object} o
 * @param {THREE.Scene} o.scene
 * @param {ReturnType<typeof siteFairyRings>} o.rings
 * @param {(x:number,z:number)=>number} o.heightAt ground
 * @param {(x:number,z:number)=>number} o.surfaceAt ground or water, whichever is higher
 * @param {(x:number,z:number)=>number} o.bogAt 0–1 how wisp-haunted the ground is
 * @param {{call:Function}} [o.audio]
 * @param {(to:object, yaw:number, from:object)=>void} o.onTravel
 * @param {(what:string, ring:object)=>void} [o.onEvent]
 */
export function createFairyRings(THREE, o) {
  const { scene, rings, heightAt, surfaceAt, bogAt } = o;
  const rand = rng((Date.now() ^ 0x51ab) >>> 0);
  const GLOW = new THREE.Color(0.32, 1.0, 0.72);

  // ── Mushrooms ────────────────────────────────────────────────────
  // One small mushroom (stem, cap, glowing gills), instanced round every ring.
  function mushroomGeometry() {
    const parts = [];
    const stem = new THREE.CylinderGeometry(0.022, 0.03, 0.2, 7, 1, true).translate(0, 0.1, 0);
    const cap = new THREE.SphereGeometry(0.085, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.62, 1).translate(0, 0.195, 0);
    const gills = new THREE.CircleGeometry(0.083, 12).rotateX(Math.PI / 2).translate(0, 0.196, 0);
    parts.push([stem, [0.86, 0.82, 0.72], 0.25], [cap, [0.9, 0.83, 0.66], 0.55], [gills, [0.95, 0.92, 0.8], 1.0]);
    const pos = [], nor = [], col = [], glow = [];
    for (const [g0, c, gl] of parts) {
      const g = g0.index ? g0.toNonIndexed() : g0;
      const p = g.attributes.position.array, n = g.attributes.normal.array;
      for (let i = 0; i < p.length; i += 3) {
        pos.push(p[i], p[i + 1], p[i + 2]); nor.push(n[i], n[i + 1], n[i + 2]);
        // Caps darken towards the crown, like a real fairy-ring champignon.
        const crown = g0 === cap ? smooth(0.2, 0.25, p[i + 1]) * 0.25 : 0;
        col.push(c[0] - crown, c[1] - crown * 1.1, c[2] - crown * 1.4); glow.push(gl);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('glow', new THREE.Float32BufferAttribute(glow, 1));
    return geo;
  }
  const glowU = { value: 0 };
  const mushMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, emissive: GLOW, emissiveIntensity: 1, side: THREE.DoubleSide });
  mushMat.onBeforeCompile = sh => {
    sh.uniforms.uRingGlow = glowU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlowK;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlowK = glow;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlowK;\nuniform float uRingGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vGlowK * uRingGlow;');
  };
  const PER_RING = 44;
  const mush = new THREE.InstancedMesh(mushroomGeometry(), mushMat, rings.length * PER_RING);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();
  const siteRand = rng(0x5ee7);
  let n = 0;
  for (const R of rings) {
    R.radius = 4.2 + siteRand() * 1.4;
    R.y = heightAt(R.x, R.z);
    R.armed = true;
    for (let k = 0; k < PER_RING; k++) {
      // Mostly on the ring, in little clumps, with a few strays.
      const a = (k + siteRand() * 0.7) / PER_RING * Math.PI * 2;
      const r = R.radius + (siteRand() - 0.5) * (siteRand() < 0.15 ? 1.6 : 0.45);
      const mx = R.x + Math.cos(a) * r, mz = R.z + Math.sin(a) * r;
      const sc = 1.0 + siteRand() * 1.6;
      e.set((siteRand() - 0.5) * 0.25, siteRand() * 6.28, (siteRand() - 0.5) * 0.25);
      m4.compose(v3.set(mx, heightAt(mx, mz) - 0.02, mz), q.setFromEuler(e), s3.set(sc, sc * (0.8 + siteRand() * 0.5), sc));
      mush.setMatrixAt(n++, m4);
    }
  }
  mush.instanceMatrix.needsUpdate = true;
  mush.computeBoundingSphere();
  mush.frustumCulled = false;
  scene.add(mush);

  // A faint ring of light on the ground at night, draped over the land.
  function groundRing(R) {
    const SEG = 72, inner = R.radius - 1.1, outer = R.radius + 1.1;
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= SEG; i++) {
      const a = i / SEG * Math.PI * 2;
      for (let j = 0; j < 3; j++) {
        const r = inner + (outer - inner) * j / 2, gx = R.x + Math.cos(a) * r, gz = R.z + Math.sin(a) * r;
        pos.push(gx, heightAt(gx, gz) + 0.08, gz); uv.push(i / SEG, j / 2);
      }
      if (i < SEG) for (let j = 0; j < 2; j++) { const b = i * 3 + j; idx.push(b, b + 3, b + 1, b + 1, b + 3, b + 4); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }
  const ringMat = new THREE.ShaderMaterial({
    uniforms: { uGlow: glowU, uColor: { value: GLOW }, uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform float uGlow, uTime; uniform vec3 uColor;
      void main(){ float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
        float pulse = 0.75 + 0.25 * sin(vUv.x * 37.7 - uTime * 0.9) * sin(vUv.x * 12.6 + uTime * 0.4);
        gl_FragColor = vec4(uColor * across * across * pulse * uGlow * 0.22, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  });
  const groundRings = rings.map(R => { const m = new THREE.Mesh(groundRing(R), ringMat); m.visible = false; scene.add(m); return m; });

  // One soft green light, lent to whichever ring is nearest.
  const light = new THREE.PointLight(GLOW, 0, 18, 2);
  scene.add(light);

  // ── Wisps, beacons and spores: all glowing points ────────────────
  const GUIDE = 0, HALO = 1, DANCERS = 2, N_DANCE = 9, BOG = DANCERS + N_DANCE, N_BOG = 7;
  const N_POINTS = BOG + N_BOG;
  function pointCloud(count, depthTest = true) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('size', new THREE.BufferAttribute(new Float32Array(count), 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } }, vertexShader: POINT_VERT, fragmentShader: POINT_FRAG,
      transparent: true, depthWrite: false, depthTest, blending: THREE.AdditiveBlending
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 3;
    scene.add(pts);
    return { pts, pos: geo.attributes.position, col: geo.attributes.color, size: geo.attributes.size, mat };
  }
  const lights = pointCloud(N_POINTS);
  // Beacons glow through the trees round a glade, but hills hide them.
  const beacons = pointCloud(rings.length, false);
  const seen = rings.map(() => 0), seenTarget = rings.map(() => 0);
  let losTimer = 0;
  function lineOfSight(cx, cy, cz, R) {
    const ty = R.y + 4;
    for (let k = 1; k < 28; k++) {
      const f = k / 28, sx = cx + (R.x - cx) * f, sz = cz + (R.z - cz) * f;
      if (heightAt(sx, sz) > cy + (ty - cy) * f + 1) return 0;
    }
    return 1;
  }
  const N_SPORE = o.isMobile ? 40 : 70;
  const spores = pointCloud(N_SPORE);
  function setPoint(c, i, x, y, z, r, g, b, size) {
    c.pos.setXYZ(i, x, y, z); c.col.setXYZ(i, r, g, b); c.size.setX(i, size);
  }

  const dancers = Array.from({ length: N_DANCE }, (_, i) => ({ a: i / N_DANCE * Math.PI * 2, sp: 0.18 + rand() * 0.22, h: 0.7 + rand() * 1.4, ph: rand() * 10, r: 0.8 + rand() * 0.45 }));
  const bogs = Array.from({ length: N_BOG }, () => ({ life: 0, age: 0, x: 0, z: 0, y: 0, vx: 0, vz: 0, flee: 0, ph: rand() * 10 }));
  const sporeState = Array.from({ length: N_SPORE }, () => ({ a: rand() * 6.28, r: rand(), y: rand() * 3, sp: 0.15 + rand() * 0.3, ph: rand() * 10 }));
  let guide = null, guideWait = 25 + rand() * 40, wispSoundTimer = 4;
  let first = true;
  let travel = null, level = 0, nearest = null, nearestD = Infinity;

  const veil = document.createElement('div');
  veil.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:4;opacity:0;background:radial-gradient(circle at 50% 55%,rgba(236,255,246,.97),rgba(150,236,206,.93) 55%,rgba(40,110,100,.9));';
  document.body.appendChild(veil);

  const _r = new THREE.Vector3();
  function panOf(camera, x, z) {
    _r.set(1, 0, 0).applyQuaternion(camera.quaternion);
    const dx = x - camera.position.x, dz = z - camera.position.z, d = Math.hypot(dx, dz) || 1;
    return (dx * _r.x + dz * _r.z) / d;
  }

  function spawnGuide(px, pz, R) {
    const dx = R.x - px, dz = R.z - pz, d = Math.hypot(dx, dz);
    const ux = dx / d, uz = dz / d, side = (rand() - 0.5) * 24;
    const gx = px + ux * 42 - uz * side, gz = pz + uz * 42 + ux * side;
    guide = { ring: R, x: gx, z: gz, y: surfaceAt(gx, gz) + 1.9, alpha: 0, fade: 1, hop: null, lost: 0, ph: rand() * 10 };
  }
  // The next place the guide shows itself: further on towards its ring.
  function nextHop(g, px, pz) {
    const R = g.ring;
    const dx = R.x - g.x, dz = R.z - g.z, d = Math.hypot(dx, dz);
    if (d < 45) return { x: R.x + (rand() - 0.5) * 3, z: R.z + (rand() - 0.5) * 3, home: true };
    const step = Math.min(d - 8, 30 + rand() * 16), ux = dx / d, uz = dz / d, side = (rand() - 0.5) * 22;
    const hx = g.x + ux * step - uz * side, hz = g.z + uz * step + ux * side;
    return { x: hx, z: hz, home: false };
  }

  function update(dt, env) {
    const { camera, elapsed: t, player } = env;
    const px = player.x, pz = player.z;
    const still = (1 - smooth(0.3, 0.7, env.rain)) * (1 - 0.6 * smooth(0.5, 0.95, env.wind));
    const target = smooth(0.3, 0.7, env.night) * (env.inCave ? 0 : 1);
    level += (target - level) * (first ? 1 : Math.min(1, dt * 0.4));
    first = false;
    glowU.value = level;
    ringMat.uniforms.uTime.value = t;
    lights.mat.uniforms.uScale.value = spores.mat.uniforms.uScale.value = innerHeight / (2 * Math.tan(camera.fov * Math.PI / 360));

    // Nearest ring.
    nearest = null; nearestD = Infinity;
    for (const R of rings) { const d = Math.hypot(R.x - px, R.z - pz); if (d < nearestD) { nearestD = d; nearest = R; } }
    for (let i = 0; i < rings.length; i++) groundRings[i].visible = level > 0.02 && Math.abs(rings[i].x - px) < 600 && Math.abs(rings[i].z - pz) < 600;
    if (nearest && level > 0.02 && nearestD < 120) {
      light.position.set(nearest.x, nearest.y + 0.8, nearest.z);
      light.intensity = 5 * level * (1 - smooth(60, 120, nearestD));
    } else light.intensity = 0;

    // Beacons: from far off, a faint green glow over each ring.
    if ((losTimer -= dt) <= 0) {
      losTimer = 0.4;
      const c = camera.position;
      for (let i = 0; i < rings.length; i++) {
        const R = rings[i], d = Math.hypot(R.x - c.x, R.z - c.z);
        seenTarget[i] = level > 0.02 && d < 2400 ? lineOfSight(c.x, c.y, c.z, R) : 0;
      }
    }
    for (let i = 0; i < rings.length; i++) {
      seen[i] += (seenTarget[i] - seen[i]) * Math.min(1, dt * 2);
      const R = rings[i], d = Math.hypot(R.x - px, R.z - pz);
      const b = seen[i] * level * 0.3 * smooth(30, 140, d) * (1 - smooth(1000, 2400, d));
      setPoint(beacons, i, R.x, R.y + 3, R.z, GLOW.r * b, GLOW.g * b, GLOW.b * b, 22);
    }

    // Dancers round the nearest ring (closing in while it takes you).
    const tk = travel ? smooth(0, 2.2, travel.t) : 0;
    for (let i = 0; i < N_DANCE; i++) {
      const w = dancers[i], R = nearest;
      if (!R || nearestD > 300 || level < 0.02) { setPoint(lights, DANCERS + i, 0, -999, 0, 0, 0, 0, 0); continue; }
      w.a += dt * w.sp * (1 + 4 * tk);
      const rad = R.radius * (w.r * (1 - tk) + 0.25 * tk) + Math.sin(t * 0.7 + w.ph) * 0.4;
      const wy = R.y + w.h * (1 - tk) + tk * (1.2 + 0.8 * Math.sin(w.ph)) + Math.sin(t * 1.3 + w.ph) * 0.3;
      const flick = 0.7 + 0.3 * Math.sin(t * 5.3 + w.ph * 3) * Math.sin(t * 3.1 + w.ph);
      const b = level * flick * (1.6 + 2 * tk);
      setPoint(lights, DANCERS + i, R.x + Math.cos(w.a) * rad, wy, R.z + Math.sin(w.a) * rad, 0.75 * b, 1.0 * b, 0.95 * b, 0.32);
    }

    // Spores rising from the nearest ring's mushrooms.
    for (let i = 0; i < N_SPORE; i++) {
      const s = sporeState[i], R = nearest;
      if (!R || nearestD > 120 || level < 0.02) { setPoint(spores, i, 0, -999, 0, 0, 0, 0, 0); continue; }
      s.y += dt * s.sp;
      if (s.y > 3.5) { s.y = 0; s.a = rand() * 6.28; s.r = rand(); }
      const rad = R.radius + (s.r - 0.5) * 1.2 + Math.sin(t * 0.5 + s.ph) * 0.3 * s.y;
      const b = level * 0.9 * Math.sin(Math.PI * s.y / 3.5) * (0.6 + 0.4 * Math.sin(t * 4 + s.ph));
      setPoint(spores, i, R.x + Math.cos(s.a) * rad, R.y + 0.15 + s.y, R.z + Math.sin(s.a) * rad, GLOW.r * b, GLOW.g * b, GLOW.b * b, 0.05);
    }

    // Bog wisps: wandering lights over wet ground that slip away from you.
    const bogLevel = level * still * (0.6 + 0.4 * (env.mist || 0));
    for (let i = 0; i < N_BOG; i++) {
      const w = bogs[i];
      if (w.age >= w.life) {
        // Try somewhere new, out at the edge of sight.
        w.age = 0; w.life = 0;
        if (bogLevel > 0.1 && rand() < dt * 0.5) {
          const a = rand() * Math.PI * 2, r = 70 + rand() * 230;
          const bx = px + Math.cos(a) * r, bz = pz + Math.sin(a) * r;
          if (rand() < bogAt(bx, bz)) Object.assign(w, { x: bx, z: bz, y: surfaceAt(bx, bz) + 0.6 + rand() * 1.2, life: 25 + rand() * 50, vx: 0, vz: 0, flee: 0 });
        }
      }
      if (w.life <= 0) { setPoint(lights, BOG + i, 0, -999, 0, 0, 0, 0, 0); continue; }
      w.age += dt;
      const dx = w.x - px, dz = w.z - pz, d = Math.hypot(dx, dz);
      if (d < 32) w.flee = Math.min(1, w.flee + dt * 0.8);
      w.vx += ((Math.sin(t * 0.31 + w.ph) * 0.6) + (w.flee * dx / d) * 2.5 - w.vx) * dt * 0.8;
      w.vz += ((Math.cos(t * 0.27 + w.ph * 1.7) * 0.6) + (w.flee * dz / d) * 2.5 - w.vz) * dt * 0.8;
      w.x += w.vx * dt; w.z += w.vz * dt;
      w.y += (surfaceAt(w.x, w.z) + 1.3 + 0.5 * Math.sin(t * 0.6 + w.ph) - w.y) * dt * 0.8;
      const life = smooth(0, 4, w.age) * (1 - smooth(w.life - 4, w.life, w.age)) * (1 - w.flee * smooth(0.4, 1, w.flee)) * (1 - smooth(380, 450, d));
      if (w.flee >= 1) w.age = Math.max(w.age, w.life - 0.01);
      const flick = 0.6 + 0.4 * Math.sin(t * 2.3 + w.ph * 5) * Math.sin(t * 3.7 + w.ph);
      const b = bogLevel * life * flick * 2.2;
      setPoint(lights, BOG + i, w.x, w.y, w.z, 0.65 * b, 0.95 * b, 1.0 * b, 0.7);
    }

    // The guide.
    if (!guide) {
      guideWait -= dt;
      if (guideWait <= 0) {
        guideWait = 10;
        if (level > 0.7 && still > 0.5 && !travel && nearest && nearestD > 70 && nearestD < 1300) {
          spawnGuide(px, pz, nearest);
          if (o.onEvent) o.onEvent('guide', nearest);
        }
      }
    }
    if (guide) {
      const g = guide, d = Math.hypot(g.x - px, g.z - pz);
      if (g.hop) {
        // Blinking out; showing again further on.
        g.alpha = Math.max(0, g.alpha - dt * 1.8);
        if (g.alpha === 0) {
          Object.assign(g, { x: g.hop.x, z: g.hop.z, y: surfaceAt(g.hop.x, g.hop.z) + 1.6 + rand() * 0.8, home: g.hop.home });
          g.hop = null;
          if (o.audio) o.audio.call('wisp', Math.min(1, Math.hypot(g.x - px, g.z - pz) / 120), panOf(camera, g.x, g.z));
        }
      } else {
        g.alpha = Math.min(1, g.alpha + dt * 0.7);
        if (g.home) { g.done = (g.done || 0) + dt; }
        else if (d < 21 && g.alpha > 0.5) g.hop = nextHop(g, px, pz);
      }
      g.lost = d > 140 ? g.lost + dt : 0;
      const end = (g.home && g.done > 6) || g.lost > 12 || level < 0.4;
      if (end) { g.alpha = Math.max(0, g.alpha - dt); if (g.alpha === 0) { guide = null; guideWait = 90 + rand() * 120; } }
      if (guide) {
        const bob = Math.sin(t * 1.1 + g.ph) * 0.25, sway = Math.sin(t * 0.7 + g.ph) * 0.5;
        const flick = 0.8 + 0.2 * Math.sin(t * 6.1 + g.ph) * Math.sin(t * 2.9);
        const b = level * g.alpha * flick * 4.5;
        setPoint(lights, GUIDE, g.x + sway, g.y + bob, g.z, 0.7 * b, 1.0 * b, 1.0 * b, 0.9);
        setPoint(lights, HALO, g.x + sway, g.y + bob, g.z, 0.05 * b, 0.1 * b, 0.09 * b, 5);
      }
    }
    if (!guide) { setPoint(lights, GUIDE, 0, -999, 0, 0, 0, 0, 0); setPoint(lights, HALO, 0, -999, 0, 0, 0, 0, 0); }

    // A soft note now and then from the ring when you are near one at night.
    if (nearest && level > 0.5 && nearestD < 80 && (wispSoundTimer -= dt) <= 0) {
      wispSoundTimer = 5 + rand() * 9;
      if (o.audio) o.audio.call('wisp', nearestD / 100, panOf(camera, nearest.x, nearest.z));
    }

    // Stepping into a ring at night.
    if (nearest && !travel) {
      if (nearestD > nearest.radius + 2) nearest.armed = true;
      if (nearest.armed && nearestD < nearest.radius - 1.2 && level > 0.6 && rings.length > 1) {
        travel = { t: 0, from: nearest, to: rings[nearest.next], moved: false };
        if (o.audio) o.audio.call('chime', 0, 0);
        if (o.onEvent) o.onEvent('enter', nearest);
      }
    }
    if (travel) {
      travel.t += dt;
      const tt = travel.t;
      veil.style.opacity = (tt < 2.6 ? smooth(0.6, 2.6, tt) : 1 - smooth(3.0, 5.2, tt)).toFixed(3);
      if (!travel.moved && tt >= 2.7) {
        travel.moved = true;
        const to = travel.to, from = travel.from;
        // Stand just outside the far ring, facing into it.
        const a = Math.atan2(from.z - to.z, from.x - to.x);
        to.armed = false;
        const sx = to.x + Math.cos(a) * (to.radius + 2.2), sz = to.z + Math.sin(a) * (to.radius + 2.2);
        o.onTravel({ x: sx, z: sz }, Math.atan2(sx - to.x, sz - to.z), to, from);
        if (guide) guide = null;
      }
      if (tt > 5.3) { travel = null; veil.style.opacity = '0'; if (o.onEvent) o.onEvent('arrived', null); }
    }

    for (const c of [lights, spores, beacons]) { c.pos.needsUpdate = c.col.needsUpdate = c.size.needsUpdate = true; }
    lights.pts.visible = spores.pts.visible = beacons.pts.visible = level > 0.01;
    mush.visible = true;
  }

  return {
    update, rings,
    get level() { return level; },
    get travelling() { return !!travel; },
    get guide() { return guide; },
    get nearest() { return nearest ? { ring: nearest, d: nearestD } : null; },
    // ?debug: send a wisp to lead you to the nearest ring now.
    summonGuide(px, pz) { const R = rings.reduce((b, R) => Math.hypot(R.x - px, R.z - pz) < Math.hypot(b.x - px, b.z - pz) ? R : b); spawnGuide(px, pz, R); }
  };
}
