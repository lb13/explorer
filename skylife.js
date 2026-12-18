// Life over the open country, the kind you notice while crossing it:
//   • buzzards circling high over the tors and hilltops by day, mewing;
//   • small birds (pipits, larks, finches) sitting tight in the grass until
//     you are nearly on them, then bursting up in a flock, bouncing away low
//     and dropping back in further off;
//   • from October to February, at dusk, a starling murmuration over the
//     wetlands and lakes: thousands of birds pouring and folding together,
//     then dropping into the reeds for the night.
//
// Which hilltops have buzzards, which patches of grass hold a flock and where
// the starlings roost follow from hashes of place and day, not Math.random.
// It is all made after the world is generated (see the end of main.js).

import { hash2, rng } from './trees.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const PI2 = Math.PI * 2;

// A bird as three triangles: body, and two wings flapped in the vertex shader.
// aWing is the signed distance along the wing (0 at the body).
function birdGeometry(THREE, span, body) {
  const pos = [
    // body (a thin diamond, pointing -z = forward)
    0, 0, -body * 0.6, -body * 0.12, 0, 0, 0, 0, body * 0.55,
    0, 0, -body * 0.6, 0, 0, body * 0.55, body * 0.12, 0, 0,
    // a deeper body seen side-on, and the tail
    0, body * 0.1, -body * 0.55, 0, -body * 0.14, -body * 0.1, 0, 0.0, body * 0.6,
    -body * 0.16, 0, body * 0.75, 0, 0, body * 0.3, body * 0.16, 0, body * 0.75,
    // wings
    0, 0, -body * 0.25, -span * 0.5, 0, body * 0.05, 0, 0, body * 0.2,
    0, 0, -body * 0.25, 0, 0, body * 0.2, span * 0.5, 0, body * 0.05
  ];
  const wing = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, 0, 0, 0, 1];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((v, i) => i % 3 === 1 ? 1 : 0), 3));
  return g;
}

function flapMaterial(THREE, colour, uniforms, key) {
  const m = new THREE.MeshLambertMaterial({ color: colour, side: THREE.DoubleSide });
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aWing;\nuniform float uSkyTime;\nuniform float uFlapRate;\nuniform float uGlide;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  {
    float ph = float(gl_InstanceID) * 1.731;
    // Bursts of flapping between short glides, each bird in its own rhythm.
    float burst = mix(1.0, step(0.0, sin(uSkyTime * 1.3 + ph * 2.1)), uGlide);
    float flap = sin(uSkyTime * uFlapRate + ph) * burst + (1.0 - burst) * -0.15;
    transformed.y += abs(aWing) * position.x * position.x / max(abs(position.x), 1e-3) * flap * 0.9;
  }`);
  };
  m.customProgramCacheKey = () => 'skylife:' + key;
  return m;
}

/**
 * @param {typeof import('three')} THREE
 * @param {object} o
 */
export function createSkylife(THREE, o) {
  const { scene, heightAt, biomeAt, standsAt, isWater, tors, roosts, isMobile } = o;
  const group = new THREE.Group();
  group.name = 'skylife';
  scene.add(group);
  const dummy = new THREE.Object3D();
  const uniforms = { uSkyTime: { value: 0 }, uFlapRate: { value: 11 }, uGlide: { value: 0 } };

  // ── Buzzards ────────────────────────────────────────────────────
  const buzzUniforms = { uSkyTime: uniforms.uSkyTime, uFlapRate: { value: 6 }, uGlide: { value: 1 } };
  const buzzMat = flapMaterial(THREE, 0x3a2e24, buzzUniforms, 'buzzard');
  const BUZZ = 3;
  const buzzMesh = new THREE.InstancedMesh(birdGeometry(THREE, 1.25, 0.55), buzzMat, BUZZ);
  buzzMesh.frustumCulled = false;
  buzzMesh.userData.noChunk = true;
  buzzMesh.count = 0;
  group.add(buzzMesh);
  // A soaring buzzard flaps only now and then: most of the time it glides.
  buzzMat.onBeforeCompile = (prev => shader => {
    prev(shader);
    shader.vertexShader = shader.vertexShader.replace('float flap = ', 'burst *= step(0.82, sin(uSkyTime * 0.21 + ph * 3.0));\n    float flap = ');
  })(buzzMat.onBeforeCompile);
  const buzz = { site: null, birds: [], callTimer: 8 };
  // Hills worth soaring over: the tors, plus high open ground near the player.
  function pickBuzzardSite(px, pz, day) {
    let best = null, bd = 1e9;
    for (const t of tors) {
      const d = Math.hypot(t.x - px, t.z - pz);
      if (d < 1500 && d < bd && hash2(Math.round(t.x), Math.round(t.z) + day) < 0.7) { bd = d; best = { x: t.x, z: t.z, h: t.h }; }
    }
    if (!best) {
      // Any open rise within a kilometre: sample a few spots, take the highest.
      const R = rng(day * 7919 + Math.floor(px / 1000) * 31 + Math.floor(pz / 1000));
      let bh = -1e9;
      for (let k = 0; k < 10; k++) {
        const a = R() * PI2, d = 300 + R() * 700, x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d;
        const h = heightAt(x, z), st = standsAt(x, z);
        if (h > bh && !isWater(x, z) && Math.max(st.conifer, st.broadleaf) < 0.5) { bh = h; best = { x, z, h }; }
      }
    }
    return best;
  }

  // ── Flushing flocks ─────────────────────────────────────────────
  const FLOCK = 22, POOL = 3, CELL = 50;
  const flockMat = flapMaterial(THREE, 0x4a4036, uniforms, 'flock');
  const flocks = [];
  for (let i = 0; i < POOL; i++) {
    const m = new THREE.InstancedMesh(birdGeometry(THREE, 0.32, 0.18), flockMat, FLOCK);
    m.frustumCulled = false;
    m.userData.noChunk = true;
    m.visible = false;
    group.add(m);
    flocks.push({ mesh: m, active: false, t: 0, birds: [] });
  }
  const flushed = new Map();   // cell key -> game time it was flushed
  function cellFlock(ci, cj, day) {
    const h = hash2(ci * 7 + 3, cj * 13 + day * 101);
    if (h > 0.16) return null;
    const x = (ci + 0.2 + 0.6 * hash2(ci, cj + 5)) * CELL, z = (cj + 0.2 + 0.6 * hash2(ci + 9, cj)) * CELL;
    const b = biomeAt(x, z);
    if (b !== 'temperate' && b !== 'highlands' && b !== 'heath' && b !== 'wetlands') return null;
    const st = standsAt(x, z);
    if (Math.max(st.conifer, st.broadleaf) > 0.12 || isWater(x, z)) return null;
    const gh = heightAt(x, z);
    if (gh > 170 || gh < 0) return null;
    return { x, z, n: 8 + Math.floor(hash2(ci + 1, cj + 2) * (FLOCK - 8)) };
  }
  function flush(site, px, pz, audio) {
    const f = flocks.find(k => !k.active);
    if (!f) return;
    f.active = true; f.t = 0; f.mesh.visible = true; f.mesh.count = site.n;
    // Away from the player, swinging a little to one side.
    const away = Math.atan2(site.z - pz, site.x - px) + (hash2(Math.round(site.x), Math.round(site.z)) - 0.5) * 1.2;
    f.dir = away; f.x = site.x; f.z = site.z; f.speed = 11 + hash2(Math.round(site.z), 3) * 5;
    f.duration = 7 + hash2(Math.round(site.x), 4) * 5;
    const R = rng(Math.round(site.x * 13 + site.z * 7));
    f.birds = [];
    for (let i = 0; i < site.n; i++) {
      f.birds.push({ ox: (R() - 0.5) * 7, oz: (R() - 0.5) * 7, delay: R() * 0.5, ph: R() * PI2, lag: 0.3 + R() * 0.9, side: (R() - 0.5) * 10, up: R() * 3 });
    }
    if (audio) audio.call('flush', 0.15, 0);
  }

  // ── Starling murmuration ────────────────────────────────────────
  const STARLINGS = isMobile ? 1400 : 3200;
  const murUniforms = {
    uSkyTime: uniforms.uSkyTime, uCentre: { value: new THREE.Vector3() }, uSpread: { value: 1 }, uDrop: { value: 0 },
    uScale: { value: 400 }, uAlpha: { value: 0 }
  };
  const murGeo = new THREE.BufferGeometry();
  {
    const R = rng(0x57a71);
    const seed = new Float32Array(STARLINGS * 4);
    for (let i = 0; i < STARLINGS; i++) { seed[i * 4] = R(); seed[i * 4 + 1] = R(); seed[i * 4 + 2] = R(); seed[i * 4 + 3] = R(); }
    murGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STARLINGS * 3), 3));
    murGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    murGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  }
  // Every bird follows the same slowly changing flow, offset by its place in
  // the flock: the whole cloud stretches, folds, thins and darkens as it turns.
  const murMat = new THREE.ShaderMaterial({
    uniforms: murUniforms,
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      attribute vec4 aSeed;
      uniform float uSkyTime, uSpread, uDrop, uScale;
      uniform vec3 uCentre;
      varying float vDark;
      vec3 flow(float t) {
        return vec3(sin(t * 0.21) * 120.0 + sin(t * 0.53 + 1.3) * 50.0,
                    sin(t * 0.37 + 0.4) * 28.0 + sin(t * 0.71) * 12.0,
                    cos(t * 0.17) * 110.0 + sin(t * 0.47 + 2.1) * 45.0);
      }
      void main() {
        float t = uSkyTime;
        // Place along the flock's own body (lag behind the leaders), and a
        // cross-section that breathes in and out.
        float lag = aSeed.x * 6.0;
        vec3 p = flow(t - lag);
        float a = aSeed.y * 6.2832, r = sqrt(aSeed.z);
        float breathe = 0.6 + 0.4 * sin(t * 0.33 + aSeed.x * 3.0);
        float w = (22.0 + 26.0 * sin(t * 0.27 + lag * 0.7)) * uSpread * breathe;
        vec3 tang = normalize(flow(t - lag + 0.05) - flow(t - lag) + vec3(1e-4));
        vec3 side = normalize(cross(tang, vec3(0.0, 1.0, 0.0)) + vec3(1e-4));
        vec3 up = cross(side, tang);
        p += (side * cos(a) * 1.3 + up * sin(a) * 0.7) * r * w;
        p += vec3(sin(t * 3.1 + aSeed.w * 40.0), sin(t * 2.7 + aSeed.y * 30.0), cos(t * 2.9 + aSeed.z * 35.0)) * 1.2;
        // At the end they pour down into the reeds.
        p.y -= uDrop * (40.0 + aSeed.x * 60.0);
        p.xz *= 1.0 - uDrop * 0.8;
        vec3 world = uCentre + p;
        vec4 mv = modelViewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uScale * 0.35 / -mv.z, 1.0, 4.0);
        // Denser where the flock is thin edge-on: darker birds.
        vDark = 0.7 + 0.3 * r;
      }`,
    fragmentShader: /* glsl */`
      uniform float uAlpha;
      varying float vDark;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        if (dot(c, c) > 0.25) discard;
        gl_FragColor = vec4(vec3(0.03, 0.03, 0.035), uAlpha * vDark);
      }`
  });
  const murmuration = new THREE.Points(murGeo, murMat);
  murmuration.frustumCulled = false;
  murmuration.visible = false;
  murmuration.renderOrder = 2;
  group.add(murmuration);
  const mur = { roost: null, nextSound: 0 };

  let lastDay = -1, callCooldown = 0;
  function update(dt, s) {
    const { elapsed, player, camera, date, sunElevation, weather, audio, journal, hush = 0, inCave } = s;
    uniforms.uSkyTime.value = elapsed;
    const day = Math.floor(date.getTime() / 86400000 - date.getTimezoneOffset() / 1440);
    const px = player.x, pz = player.z;
    const foul = Math.max(weather.rain || 0, weather.snow || 0);
    const daylight = smooth(0.02, 0.15, sunElevation);
    murUniforms.uScale.value = camera.projectionMatrix.elements[5] * innerHeight * 0.5;
    callCooldown -= dt;

    // Buzzards: by day in fair weather, over a hill within reach.
    const buzzOn = daylight > 0.5 && foul < 0.3 && !inCave && (weather.cover || 0) < 0.9;
    if (day !== lastDay || !buzz.site || Math.hypot(buzz.site.x - px, buzz.site.z - pz) > 1900) {
      buzz.site = buzzOn ? pickBuzzardSite(px, pz, day) : null;
      lastDay = day;
      if (buzz.site) {
        const R = rng(Math.round(buzz.site.x) * 31 + Math.round(buzz.site.z) + day);
        const n = 1 + Math.floor(R() * BUZZ);
        buzz.birds = [];
        for (let i = 0; i < n; i++) buzz.birds.push({ r: 60 + R() * 110, h: 70 + R() * 90, w: (R() < 0.5 ? -1 : 1) * (0.1 + R() * 0.06), ph: R() * PI2, drift: R() * PI2 });
      }
    }
    if (buzzOn && buzz.site) {
      buzzMesh.count = buzz.birds.length;
      buzz.birds.forEach((b, i) => {
        const t = elapsed * b.w + b.ph;
        // Circling in a thermal that wanders slowly downwind, rising and sinking.
        const cx = buzz.site.x + Math.cos(elapsed * 0.01 + b.drift) * 120, cz = buzz.site.z + Math.sin(elapsed * 0.013 + b.drift) * 120;
        const x = cx + Math.cos(t) * b.r, z = cz + Math.sin(t) * b.r;
        const y = buzz.site.h + b.h + Math.sin(elapsed * 0.05 + b.ph) * 25;
        dummy.position.set(x, y, z);
        // Heading along the circle, banked into the turn.
        const hx = -Math.sin(t) * Math.sign(b.w), hz = Math.cos(t) * Math.sign(b.w);
        dummy.rotation.set(0, Math.atan2(-hx, -hz), 0);
        dummy.rotateZ(-0.35 * Math.sign(b.w));
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        buzzMesh.setMatrixAt(i, dummy.matrix);
      });
      buzzMesh.instanceMatrix.needsUpdate = true;
      const d = Math.hypot(buzz.site.x - px, buzz.site.z - pz);
      buzz.callTimer -= dt;
      if (buzz.callTimer <= 0) {
        buzz.callTimer = 25 + hash2(Math.floor(elapsed), 7) * 50;
        if (audio && d < 900 && hush < 0.5) audio.call('buzzard', Math.min(1, (d + 150) / 1000), Math.max(-1, Math.min(1, (buzz.site.x - px) / 400)));
      }
      if (journal && d < 500) journal.record('buzzard', 'wildlife', 'Buzzards', 'Buzzards circling high over the hill on stiff, broad wings, hardly flapping, mewing to each other: a thin, falling "pee-yaa" that carries a long way.', buzz.site.x, buzz.site.z);
    } else buzzMesh.count = 0;

    // Flocks in the grass: check the cells around the player.
    if (daylight > 0.2 && foul < 0.5 && !inCave && s.grounded) {
      const ci0 = Math.floor(px / CELL), cj0 = Math.floor(pz / CELL);
      for (let ci = ci0 - 1; ci <= ci0 + 1; ci++) for (let cj = cj0 - 1; cj <= cj0 + 1; cj++) {
        const key = ci * 100003 + cj;
        const when = flushed.get(key);
        if (when !== undefined && elapsed - when < 900) continue;
        const site = cellFlock(ci, cj, day);
        if (!site) continue;
        const reach = s.speed > 4 ? 24 : 16;
        if (Math.hypot(site.x - px, site.z - pz) < reach) {
          flushed.set(key, elapsed);
          flush(site, px, pz, audio);
          if (journal) journal.record('flock-flush', 'wildlife', 'Up from the grass', 'A flock of small brown birds sitting tight in the grass until I was nearly on them, then all up at once with a whirr of wings and thin "tsip" calls, bouncing away low over the field and dropping back in a hundred yards on.', site.x, site.z);
        }
      }
    }
    for (const f of flocks) {
      if (!f.active) continue;
      f.t += dt;
      const T = f.t, done = T > f.duration + 2.5;
      if (done) { f.active = false; f.mesh.visible = false; continue; }
      f.birds.forEach((b, i) => {
        const t = Math.max(0, T - b.delay);
        // Distance travelled: quick take-off, cruise, slow to land.
        const dist = f.speed * (t - Math.max(0, t - f.duration) * 0.85);
        const along = dist - b.lag * 4;
        const cx = f.x + Math.cos(f.dir) * along + Math.cos(f.dir + Math.PI / 2) * b.side * Math.min(1, t * 0.6);
        const cz = f.z + Math.sin(f.dir) * along + Math.sin(f.dir + Math.PI / 2) * b.side * Math.min(1, t * 0.6);
        const x = cx + b.ox * Math.max(0, 1 - t), z = cz + b.oz * Math.max(0, 1 - t);
        const rise = smooth(0, 0.8, t) * (1 - smooth(f.duration, f.duration + 2.2, t));
        const y = heightAt(x, z) + 0.3 + rise * (3 + b.up + Math.sin(t * 5 + b.ph) * 0.8);
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, -f.dir - Math.PI / 2, 0);
        dummy.scale.setScalar(t > 0 && rise > 0.02 ? 1 : 0.0001);
        dummy.updateMatrix();
        f.mesh.setMatrixAt(i, dummy.matrix);
      });
      f.mesh.instanceMatrix.needsUpdate = true;
    }

    // The murmuration: October to February, around sunset.
    const m = date.getMonth();
    const season = m >= 9 || m <= 1;
    const dusk = sunElevation < 0.1 && sunElevation > -0.09 && date.getHours() >= 12;
    if (season && dusk && foul < 0.4 && !inCave) {
      if (!mur.roost || Math.hypot(mur.roost.x - px, mur.roost.z - pz) > 4000) {
        let best = null, bd = 1e9;
        for (const r of roosts) { const d = Math.hypot(r.x - px, r.z - pz); if (d < bd) { bd = d; best = r; } }
        mur.roost = bd < 4000 ? best : null;
      }
      if (mur.roost) {
        // Gathering as the sun sets, densest just after, then down at last light.
        const gather = smooth(0.1, 0.04, sunElevation);
        const drop = smooth(-0.04, -0.085, sunElevation);
        murmuration.visible = gather > 0.01 && drop < 0.99;
        murUniforms.uCentre.value.set(mur.roost.x, heightAt(mur.roost.x, mur.roost.z) + 70, mur.roost.z);
        murUniforms.uSpread.value = 0.5 + 0.5 * gather;
        murUniforms.uDrop.value = drop;
        murUniforms.uAlpha.value = gather * (1 - drop * 0.7);
        const d = Math.hypot(mur.roost.x - px, mur.roost.z - pz);
        if (audio && d < 450 && elapsed > mur.nextSound) { mur.nextSound = elapsed + 6 + hash2(Math.floor(elapsed), 9) * 8; audio.call('murmur', d / 450, Math.max(-1, Math.min(1, (mur.roost.x - px) / 300))); }
        if (journal && d < 2500 && gather > 0.5) journal.record('murmuration:' + (m <= 1 ? date.getFullYear() - 1 : date.getFullYear()), 'wildlife', 'Starlings at dusk', 'Starlings coming in to roost over the reeds at sunset: thousands of them in one cloud, pouring and folding over itself, going dark and then thin as it turns. Then all at once they poured down into the reeds and the sky was empty.', mur.roost.x, mur.roost.z);
      } else murmuration.visible = false;
    } else murmuration.visible = false;
  }

  return {
    group, update,
    sitesNear(x, z, day) { const out = []; for (let ci = Math.floor(x / CELL) - 3; ci <= Math.floor(x / CELL) + 3; ci++) for (let cj = Math.floor(z / CELL) - 3; cj <= Math.floor(z / CELL) + 3; cj++) { const f = cellFlock(ci, cj, day); if (f) out.push(f); } return out; },
    // For testing: what is up there right now.
    get state() { return { buzzards: buzzMesh.count, buzzSite: buzz.site, flocks: flocks.filter(f => f.active).map(f => [f.x, f.z, f.t]), murmuration: murmuration.visible, roost: mur.roost }; }
  };
}
