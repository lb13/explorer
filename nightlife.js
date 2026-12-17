// Small night-time life: fireflies over wet ground on warm summer nights,
// and the odd shooting star (more around the big annual meteor showers).
// Nothing here is part of the world layout: it is cosmetic and ephemeral.
import * as THREE from 'three';

const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Days from the peak of a shower (by day of year), wrapping round the year.
function showerBoost(date) {
  const start = new Date(date.getFullYear(), 0, 0);
  const day = (date - start) / 86400000;
  const peaks = [[3, 2.5], [224, 4], [348, 4.5], [295, 1.8], [122, 1.6]]; // Quadrantids, Perseids, Geminids, Orionids, Eta Aquariids
  let boost = 1;
  for (const [peak, strength] of peaks) {
    let d = Math.abs(day - peak); d = Math.min(d, 365 - d);
    boost += strength * Math.exp(-(d * d) / 8);
  }
  return boost;
}

/**
 * @param {object} o
 * @param {THREE.Scene} o.scene
 * @param {(x:number,z:number)=>number} o.heightAt
 * @param {(x:number,z:number)=>number} o.habitat 0–1 how firefly-friendly the ground is
 * @param {(x:number,z:number)=>boolean} o.isWet
 * @param {boolean} o.isMobile
 */
export function createNightlife(o) {
  const { scene, heightAt, habitat, isWet } = o;
  const rand = Math.random.bind(Math);
  const tex = glowTexture();

  // ── Fireflies ────────────────────────────────────────────────────
  // A fixed pool spread over a box that follows the player; each one keeps a
  // world-space home until the box wraps past it, so they don't slide along
  // with the camera.
  const COUNT = o.isMobile ? 90 : 160, BOX = 90;
  const flies = [];
  const fPos = new Float32Array(COUNT * 3), fCol = new Float32Array(COUNT * 3);
  const fGeo = new THREE.BufferGeometry();
  fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
  fGeo.setAttribute('color', new THREE.BufferAttribute(fCol, 3));
  const fMat = new THREE.PointsMaterial({
    size: 0.55, map: tex, vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false
  });
  const fireflies = new THREE.Points(fGeo, fMat);
  fireflies.frustumCulled = false;
  fireflies.visible = false;
  scene.add(fireflies);
  for (let i = 0; i < COUNT; i++) {
    flies.push({ hx: (rand() - 0.5) * BOX, hz: (rand() - 0.5) * BOX, ok: 0, ground: 0, lift: 0.4 + rand() * 2.4,
      phase: rand() * 20, period: 2.2 + rand() * 4.5, flash: 0.25 + rand() * 0.35, wob: 0.6 + rand() * 1.2, checked: false });
  }
  let flyLevel = 0, lastNight = 0;

  function placeFly(f, px, pz) {
    f.ground = heightAt(f.hx, f.hz);
    f.ok = isWet(f.hx, f.hz) ? 0 : habitat(f.hx, f.hz);
    f.checked = true;
  }

  function updateFireflies(dt, env) {
    // Warm, still, dry summer nights; best in June and July.
    const month = env.date.getMonth();
    const season = [0, 0, 0, 0, 0.35, 1, 1, 0.75, 0.3, 0, 0, 0][month];
    const target = season * smooth(0.35, 0.75, env.night) * (1 - smooth(0.05, 0.3, env.rain)) * (1 - 0.8 * smooth(0.55, 0.95, env.wind)) * (1 - env.altitude);
    flyLevel += (target - flyLevel) * Math.min(1, dt * 0.5);
    lastNight = env.night;
    fireflies.visible = flyLevel > 0.01;
    if (!fireflies.visible) return;
    const px = env.camera.position.x, pz = env.camera.position.z, t = env.elapsed;
    const half = BOX / 2;
    for (let i = 0; i < COUNT; i++) {
      const f = flies[i];
      let moved = false;
      while (f.hx - px > half) { f.hx -= BOX; moved = true; }
      while (f.hx - px < -half) { f.hx += BOX; moved = true; }
      while (f.hz - pz > half) { f.hz -= BOX; moved = true; }
      while (f.hz - pz < -half) { f.hz += BOX; moved = true; }
      if (moved || !f.checked) placeFly(f, px, pz);
      const w = t * 0.35 * f.wob + f.phase;
      const x = f.hx + Math.sin(w) * 1.6 + Math.sin(w * 2.3) * 0.5;
      const z = f.hz + Math.cos(w * 0.8) * 1.6;
      const y = f.ground + f.lift + Math.sin(w * 1.7) * 0.35;
      fPos[i * 3] = x; fPos[i * 3 + 1] = y; fPos[i * 3 + 2] = z;
      // A slow glow-up and fade, then darkness until the next flash.
      const c = ((t + f.phase) % f.period) / f.period;
      const blink = c < f.flash ? Math.sin(Math.PI * c / f.flash) : 0;
      const d = Math.hypot(x - px, z - pz);
      const b = blink * f.ok * flyLevel * (1 - smooth(half * 0.7, half, d));
      fCol[i * 3] = 1.3 * b; fCol[i * 3 + 1] = 1.6 * b; fCol[i * 3 + 2] = 0.45 * b;
    }
    fGeo.attributes.position.needsUpdate = true;
    fGeo.attributes.color.needsUpdate = true;
  }

  // ── Shooting stars ───────────────────────────────────────────────
  const SKY = 5200, TRAIL = 14;
  const mPos = new Float32Array(TRAIL * 3), mCol = new Float32Array(TRAIL * 3);
  const mGeo = new THREE.BufferGeometry();
  mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  mGeo.setAttribute('color', new THREE.BufferAttribute(mCol, 3));
  const mMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const meteorLine = new THREE.Line(mGeo, mMat);
  meteorLine.frustumCulled = false;
  meteorLine.visible = false;
  meteorLine.renderOrder = 2;
  scene.add(meteorLine);
  const headMat = new THREE.SpriteMaterial({ map: tex, color: 0xf2f6ff, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true });
  const head = new THREE.Sprite(headMat);
  head.visible = false;
  head.renderOrder = 2;
  scene.add(head);
  let meteor = null, nextMeteor = 8 + rand() * 40;
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _p = new THREE.Vector3();

  function launchMeteor(azimuth) {
    // Start somewhere 25–70° up, heading roughly downwards across the sky.
    const az = azimuth ?? rand() * Math.PI * 2, el = (25 + rand() * 45) * Math.PI / 180;
    _a.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const turn = (rand() - 0.5) * 1.6, len = (8 + rand() * 22) * Math.PI / 180;
    const az2 = az + turn * len * 2, el2 = el - len * (0.6 + rand() * 0.4);
    _b.set(Math.cos(az2) * Math.cos(el2), Math.sin(el2), Math.sin(az2) * Math.cos(el2));
    const bright = rand() < 0.12 ? 1.8 : 0.6 + rand() * 0.6;
    meteor = { from: _a.clone(), to: _b.clone(), t: 0, dur: 0.35 + rand() * 0.7 * (len / 0.3), bright, tint: rand() < 0.2 ? [0.8, 1, 0.85] : [1, 0.97, 0.9] };
  }

  function dirAt(m, t, out) { return out.copy(m.from).lerp(m.to, t).normalize(); }

  function updateMeteors(dt, env) {
    const sky = smooth(0.6, 0.9, env.night) * (1 - smooth(0.35, 0.7, env.cover));
    if (!meteor) {
      nextMeteor -= dt;
      if (nextMeteor <= 0) {
        // About one a minute on a dark night, many more near a shower's peak.
        nextMeteor = (20 + rand() * 80) / showerBoost(env.date);
        if (sky > 0.2) launchMeteor();
      }
    }
    meteorLine.visible = head.visible = !!meteor;
    if (!meteor) return;
    const m = meteor;
    m.t += dt / m.dur;
    const cam = env.camera.position;
    const fade = sky * m.bright * Math.sin(Math.PI * Math.min(1, m.t)) ;
    for (let i = 0; i < TRAIL; i++) {
      const k = i / (TRAIL - 1); // 0 head … 1 tail end
      const tt = Math.max(0, m.t - k * 0.32);
      dirAt(m, Math.min(1, tt), _p).multiplyScalar(SKY).add(cam);
      mPos.set([_p.x, _p.y, _p.z], i * 3);
      const b = fade * Math.pow(1 - k, 1.6) * (tt > 0 ? 1 : 0);
      mCol.set([b * m.tint[0], b * m.tint[1], b * m.tint[2]], i * 3);
    }
    mGeo.attributes.position.needsUpdate = true;
    mGeo.attributes.color.needsUpdate = true;
    dirAt(m, Math.min(1, m.t), _p).multiplyScalar(SKY).add(cam);
    head.position.copy(_p);
    head.scale.setScalar(SKY * 0.0045 * (0.7 + m.bright * 0.4));
    headMat.opacity = clamp01(fade);
    if (m.t >= 1.15) meteor = null;
  }

  return {
    update(dt, env) {
      updateFireflies(dt, env);
      updateMeteors(dt, env);
    },
    // ?debug helpers
    launchMeteor(azimuth) { launchMeteor(azimuth); },
    get fireflyLevel() { return flyLevel; },
    // Direction of a shooting star's head while one is crossing a visible sky.
    get meteorDir() { return meteor && meteor.t < 1 && headMat.opacity > 0.15 ? dirAt(meteor, meteor.t, new THREE.Vector3()) : null; },
    get night() { return lastNight; }
  };
}
