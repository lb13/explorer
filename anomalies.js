// Things that are hard to explain.
//
// UFOs: bus-sized, self-luminous "tic tac" craft. They spend most of their
// time far away and only rarely pass over the land, at night as moving
// lights: dashing, stopping dead, zig-zagging, now and then dropping low.
// They ignore you.
//
// Emloids: tall, thin, faceless figures that live here. They wander between
// places that interest them (lakes, old stones, caves, your campfires), and
// they are curious about you: one may come to stand and watch from a
// distance. Get close and it turns and runs, and it is not where it should
// be when you look again. By night they cannot be seen at all unless your
// torch happens to catch one.
//
// Both keep living when unseen, and their state is saved to localStorage
// (like the player's position), so a reload does not move them.

const SAVE_KEY = 'explorer.anomalies.v1';
const MIN = 60 * 1000;
const UFO_COUNT = 3;
const EMLOID_COUNT = 6;
const WORLD = 5600;

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * @param {typeof import('three')} THREE
 * @param {object} o
 * @param {THREE.Scene} o.scene
 * @param {(x:number,z:number)=>number} o.heightAt
 * @param {(x:number,z:number)=>boolean} o.isWet  water at a point
 * @param {()=>{x:number,z:number}[]} o.pointsOfInterest
 */
export function createAnomalies(THREE, o) {
  const { scene, heightAt, isWet } = o;
  const random = rng((Date.now() ^ 0x5eed) >>> 0);
  const range = (a, b) => a + (b - a) * random();

  // ── Saved state ─────────────────────────────────────────────────
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) { saved = null; }
  if (!saved || saved.version !== 1) saved = null;

  // ── UFOs ────────────────────────────────────────────────────────
  const glowTexture = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.18, 'rgba(230,240,255,0.75)');
    grad.addColorStop(0.45, 'rgba(170,200,255,0.18)');
    grad.addColorStop(1, 'rgba(150,180,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  // 12 m long, 2.6 m across: a bus-sized tic tac.
  const hullGeo = new THREE.CapsuleGeometry(1.3, 9.4, 8, 16).rotateZ(Math.PI / 2);
  const hullMat = new THREE.MeshBasicMaterial({ color: 0xf4f8ff, fog: false, transparent: true, opacity: 1 });
  const glowMat = new THREE.SpriteMaterial({ map: glowTexture, color: 0xdfe8ff, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true });

  const ufos = [];
  for (let i = 0; i < UFO_COUNT; i++) {
    const s = saved && saved.ufos && saved.ufos[i];
    const u = {
      mode: 'away', pos: new THREE.Vector3(30000, 3000, 30000), target: new THREE.Vector3(), speed: 0,
      move: 'drift', moveUntil: 0, legs: 0, low: false, yaw: 0,
      nextVisit: Date.now() + range(4, 70) * MIN,
      ...(s ? { mode: s.mode, nextVisit: s.nextVisit, move: s.move, legs: s.legs, low: s.low, yaw: s.yaw || 0, speed: s.speed || 0 } : {})
    };
    if (s) { u.pos.fromArray(s.pos); u.target.fromArray(s.target); }
    u.hull = new THREE.Mesh(hullGeo, hullMat.clone());
    u.glow = new THREE.Sprite(glowMat.clone());
    u.hull.renderOrder = u.glow.renderOrder = 6;
    u.hull.visible = u.glow.visible = false;
    u.hull.frustumCulled = false; u.glow.frustumCulled = false;
    scene.add(u.hull, u.glow);
    ufos.push(u);
  }

  function ufoPickTarget(u, player) {
    u.legs--;
    if (u.legs <= 0) {
      // Leave: off over the horizon and up.
      const a = random() * Math.PI * 2;
      u.target.set(player.x + Math.cos(a) * 16000, range(2500, 5000), player.z + Math.sin(a) * 16000);
      u.move = 'dash'; u.speed = range(500, 1100); u.mode = 'leaving';
      return;
    }
    const r = random();
    if (u.low || r < 0.08) {
      // Rarely: drop low, somewhere within a kilometre or two of you.
      u.low = !u.low;
      const a = random() * Math.PI * 2, d = range(250, 1600);
      const x = player.x + Math.cos(a) * d, z = player.z + Math.sin(a) * d;
      u.target.set(x, u.low ? heightAt(x, z) + range(45, 140) : range(700, 1800), z);
      u.move = 'dash'; u.speed = range(150, 400);
    } else if (r < 0.3) {
      u.move = 'hover'; u.moveUntil = performance.now() + range(3, 30) * 1000;
      u.target.copy(u.pos);
    } else if (r < 0.48) {
      u.move = 'zigzag'; u.moveUntil = performance.now() + range(2, 7) * 1000; u.speed = range(120, 320);
      u.target.copy(u.pos);
    } else {
      const a = random() * Math.PI * 2, d = range(800, 5000);
      u.target.set(player.x + Math.cos(a) * d, range(500, 2600), player.z + Math.sin(a) * d);
      u.move = r < 0.75 ? 'dash' : 'drift';
      u.speed = u.move === 'dash' ? range(250, 900) : range(25, 80);
    }
  }

  function startVisit(u, player) {
    const a = random() * Math.PI * 2;
    u.pos.set(player.x + Math.cos(a) * 12000, range(1500, 3000), player.z + Math.sin(a) * 12000);
    u.mode = 'visit'; u.legs = 4 + Math.floor(random() * 8); u.low = false;
    const b = a + Math.PI + range(-0.7, 0.7), d = range(1000, 4000);
    u.target.set(player.x + Math.cos(b) * d, range(600, 2000), player.z + Math.sin(b) * d);
    u.move = 'dash'; u.speed = range(400, 900);
  }

  const _dir = new THREE.Vector3(), _cam = new THREE.Vector3();
  function updateUfos(dt, env) {
    const now = Date.now(), player = env.player;
    env.camera.getWorldPosition(_cam);
    for (const u of ufos) {
      if (u.mode === 'away') {
        if (now >= u.nextVisit) startVisit(u, player);
        else { u.hull.visible = u.glow.visible = false; continue; }
      }
      // Motion: no inertia to speak of. They change speed and direction instantly.
      if (u.move === 'hover') {
        u.pos.x += Math.sin(env.elapsed * 7.3 + u.yaw) * 0.04;
        u.pos.y += Math.sin(env.elapsed * 5.1) * 0.03;
        if (performance.now() > u.moveUntil) ufoPickTarget(u, player);
      } else if (u.move === 'zigzag') {
        if (u.target.distanceTo(u.pos) < 5 || random() < dt * 2.5) {
          u.target.set(u.pos.x + range(-1, 1) * 400, Math.max(heightAt(u.pos.x, u.pos.z) + 60, u.pos.y + range(-1, 1) * 150), u.pos.z + range(-1, 1) * 400);
        }
        _dir.subVectors(u.target, u.pos);
        const d = _dir.length();
        u.pos.addScaledVector(_dir, Math.min(1, u.speed * dt / Math.max(d, 1e-3)));
        if (performance.now() > u.moveUntil) ufoPickTarget(u, player);
      } else {
        _dir.subVectors(u.target, u.pos);
        const d = _dir.length();
        const step = u.speed * dt;
        if (d <= step) {
          u.pos.copy(u.target);
          if (u.mode === 'leaving') {
            u.mode = 'away';
            u.nextVisit = now + range(25, 110) * MIN;
            u.pos.set(30000, 3000, 30000);
            continue;
          }
          ufoPickTarget(u, player);
        } else u.pos.addScaledVector(_dir, step / d);
        if (d > 1) u.yaw = Math.atan2(-_dir.z, _dir.x);
      }

      // Seen only as lights at night, and not through thick cloud (unless below it).
      const vis = env.night * (u.pos.y < 450 ? 1 : 1 - smooth(0.65, 0.9, env.cover));
      const show = vis > 0.02;
      u.hull.visible = u.glow.visible = show;
      if (!show) continue;
      // Beyond the far plane, draw it nearer and smaller: same size on screen.
      _dir.subVectors(u.pos, _cam);
      const dist = _dir.length();
      const k = Math.min(1, 5800 / dist);
      u.hull.position.copy(_cam).addScaledVector(_dir, k);
      u.glow.position.copy(u.hull.position);
      u.hull.scale.setScalar(k);
      u.hull.rotation.set(0, u.yaw, Math.sin(env.elapsed * 0.7 + u.yaw) * 0.08);
      // A halo that never shrinks below a few pixels, so a distant craft reads as a light.
      const glowSize = Math.max(34, dist * 0.006) * k;
      u.glow.scale.setScalar(glowSize);
      u.glow.material.opacity = vis * (0.75 + 0.25 * Math.sin(env.elapsed * 9 + u.yaw * 3));
      u.hull.material.opacity = vis;
    }
  }

  // ── Emloids ─────────────────────────────────────────────────────
  const skin = new THREE.MeshStandardMaterial({ color: 0x5f5a52, roughness: 1, metalness: 0 });
  function makeEmloid() {
    const root = new THREE.Group();
    const body = new THREE.Group(); root.add(body);
    const part = (geo, x, y, z, parent = body) => { const m = new THREE.Mesh(geo, skin); m.position.set(x, y, z); parent.add(m); return m; };
    // Slightly too tall, too thin, arms slightly too long. No face.
    part(new THREE.CylinderGeometry(0.16, 0.12, 0.78, 8), 0, 1.38, 0);
    part(new THREE.CylinderGeometry(0.13, 0.15, 0.2, 8), 0, 0.98, 0);
    part(new THREE.CylinderGeometry(0.035, 0.04, 0.2, 6), 0, 1.84, 0);
    const head = new THREE.Group(); head.position.set(0, 1.95, 0); body.add(head);
    const skull = part(new THREE.SphereGeometry(0.12, 10, 8), 0, 0.09, 0, head); skull.scale.set(0.85, 1.35, 1);
    const limb = (len, r0, r1) => new THREE.CylinderGeometry(r0, r1, len, 6).translate(0, -len / 2, 0);
    const mkPivot = (x, y, geo) => { const p = new THREE.Group(); p.position.set(x, y, 0); body.add(p); p.add(new THREE.Mesh(geo, skin)); return p; };
    const armGeo = limb(0.98, 0.04, 0.028), legGeo = limb(0.98, 0.065, 0.035);
    const armL = mkPivot(-0.21, 1.72, armGeo), armR = mkPivot(0.21, 1.72, armGeo);
    const legL = mkPivot(-0.08, 0.98, legGeo), legR = mkPivot(0.08, 0.98, legGeo);
    root.traverse(m => { m.castShadow = false; m.frustumCulled = false; });
    root.visible = false;
    scene.add(root);
    return { root, body, head, armL, armR, legL, legR };
  }

  const emloids = [];
  const pois = () => o.pointsOfInterest ? o.pointsOfInterest() : [];
  function randomLand(nearX, nearZ, rMin, rMax) {
    for (let k = 0; k < 30; k++) {
      const a = random() * Math.PI * 2, d = range(rMin, rMax);
      const x = Math.max(-WORLD, Math.min(WORLD, nearX + Math.cos(a) * d)), z = Math.max(-WORLD, Math.min(WORLD, nearZ + Math.sin(a) * d));
      if (!isWet(x, z) && x < 4700) return [x, z];
    }
    return [nearX, nearZ];
  }
  for (let i = 0; i < EMLOID_COUNT; i++) {
    const s = saved && saved.emloids && saved.emloids[i];
    const e = {
      x: 0, z: 0, yaw: 0, state: 'wander', tx: 0, tz: 0, until: 0, phase: random() * 10,
      ...(s ? { x: s.x, z: s.z, yaw: s.yaw, state: s.state === 'flee' ? 'wander' : s.state, tx: s.tx, tz: s.tz } : {}),
      model: makeEmloid(), seenFor: 0, unseenFor: 0, poseClock: 0, startle: 0
    };
    if (!s) { [e.x, e.z] = randomLand(0, 0, 0, WORLD); [e.tx, e.tz] = randomLand(e.x, e.z, 300, 1500); }
    emloids.push(e);
  }

  function chooseWanderTarget(e, player) {
    const list = pois();
    const r = random();
    if (r < 0.35) {
      // Drawn towards wherever you are lately, keeping a distance.
      [e.tx, e.tz] = randomLand(player.x, player.z, 500, 1600);
    } else if (r < 0.75 && list.length) {
      // Somewhere that interests them: water, stones, caves, your fires.
      const near = list.filter(p => Math.hypot(p.x - e.x, p.z - e.z) < 3500);
      const p = (near.length ? near : list)[Math.floor(random() * (near.length || list.length))];
      [e.tx, e.tz] = randomLand(p.x, p.z, 15, 70);
    } else [e.tx, e.tz] = randomLand(e.x, e.z, 300, 1400);
    e.state = 'wander';
  }

  const _toE = new THREE.Vector3(), _fwd = new THREE.Vector3();
  function inView(e, camera, dist) {
    _toE.set(e.x - _cam.x, heightAt(e.x, e.z) + 1.2 - _cam.y, e.z - _cam.z).normalize();
    camera.getWorldDirection(_fwd);
    return _fwd.dot(_toE) > Math.cos(Math.min(1.2, (camera.fov * Math.PI / 180) * 0.75)) && dist < 900;
  }

  function updateEmloids(dt, env) {
    const now = performance.now(), player = env.player, camera = env.camera;
    for (const e of emloids) {
      const dx = e.x - player.x, dz = e.z - player.z;
      const dist = Math.hypot(dx, dz);
      const seen = inView(e, camera, dist);
      if (seen) { e.seenFor += dt; e.unseenFor = 0; } else { e.unseenFor += dt; e.seenFor = 0; }
      // Torchlight: within the beam's reach and cone.
      let inTorch = false;
      if (env.torchOn && dist < 60) {
        camera.getWorldDirection(_fwd);
        _toE.set(e.x - _cam.x, heightAt(e.x, e.z) + 1.3 - _cam.y, e.z - _cam.z).normalize();
        inTorch = _fwd.dot(_toE) > Math.cos(env.torchAngle * 1.15);
      }
      const approaching = player.speed > 2.5 && (dx * player.vx + dz * player.vz) > 0;

      let speed = 0;
      switch (e.state) {
        case 'wander':
        case 'approach': {
          const tx = e.state === 'approach' ? player.x + dx / Math.max(dist, 1) * e.keep : e.tx;
          const tz = e.state === 'approach' ? player.z + dz / Math.max(dist, 1) * e.keep : e.tz;
          const d = Math.hypot(tx - e.x, tz - e.z);
          speed = e.state === 'approach' ? 1.7 : 1.3;
          if (d < 3) {
            if (e.state === 'approach') { e.state = 'watch'; e.until = now + range(12, 70) * 1000; }
            else { e.state = 'linger'; e.until = now + range(20, 150) * 1000; }
            speed = 0;
          } else {
            const want = Math.atan2(tx - e.x, tz - e.z);
            e.yaw += wrapAngle(want - e.yaw) * Math.min(1, dt * 3);
            const nx = e.x + Math.sin(e.yaw) * speed * dt, nz = e.z + Math.cos(e.yaw) * speed * dt;
            if (isWet(nx, nz)) { chooseWanderTarget(e, player); speed = 0; } else { e.x = nx; e.z = nz; }
          }
          // Curiosity: now and then, one that is not too far off comes to look at you.
          if (e.state === 'wander' && dist < 2400 && dist > 260 && random() < dt / 240) {
            e.state = 'approach'; e.keep = range(110, 220);
          }
          break;
        }
        case 'linger':
          if (now > e.until) chooseWanderTarget(e, player);
          if (dist < 2000 && dist > 260 && random() < dt / 180) { e.state = 'approach'; e.keep = range(110, 220); }
          break;
        case 'watch': {
          // Utterly still, facing you. Only the head moves, slowly.
          e.yaw += wrapAngle(Math.atan2(-dx, -dz) - e.yaw) * Math.min(1, dt * 0.8);
          if (now > e.until) chooseWanderTarget(e, player);
          // Look away for a moment and it may not be there any more.
          if (e.unseenFor > 2.5 && random() < dt * 0.15) relocate(e, player, 400, 900);
          break;
        }
        case 'startled':
          // A beat of stillness, the head snapping round, then it runs.
          e.yaw += wrapAngle(Math.atan2(dx, dz) - e.yaw) * Math.min(1, dt * 6);
          if (now > e.until) { e.state = 'flee'; e.until = now + range(5, 9) * 1000; }
          break;
        case 'flee': {
          speed = 9.5;
          const want = Math.atan2(dx, dz) + Math.sin(now * 0.0013 + e.phase) * 0.5;
          e.yaw += wrapAngle(want - e.yaw) * Math.min(1, dt * 5);
          const nx = e.x + Math.sin(e.yaw) * speed * dt, nz = e.z + Math.cos(e.yaw) * speed * dt;
          if (!isWet(nx, nz)) { e.x = nx; e.z = nz; }
          // Out of sight (or far enough), it is simply gone.
          if ((e.unseenFor > 0.6 && dist > 70) || dist > 260 || now > e.until) relocate(e, player, 700, 1600);
          break;
        }
      }
      if (e.state !== 'flee' && e.state !== 'startled') {
        const close = dist < 55 || (dist < 95 && approaching) || (inTorch && dist < 45);
        if (close) { e.state = 'startled'; e.until = now + range(250, 700); }
      }
      e.x = Math.max(-WORLD, Math.min(WORLD, e.x)); e.z = Math.max(-WORLD, Math.min(WORLD, e.z));

      // ── Seen or not ───────────────────────────────────────────
      const daylit = env.daylight > 0.22;
      const show = dist < 1400 && (daylit || inTorch);
      const m = e.model;
      m.root.visible = show;
      if (!show) continue;
      m.root.position.set(e.x, heightAt(e.x, e.z), e.z);
      m.root.rotation.y = e.yaw;
      // Pose updates come in steps (a stop-motion stutter), never quite smooth.
      e.poseClock += dt;
      if (e.poseClock < (e.state === 'flee' ? 1 / 9 : 1 / 5)) continue;
      const step = e.poseClock; e.poseClock = 0;
      e.phase += step * speed * 1.25;
      const swing = speed > 0 ? Math.sin(e.phase) : 0;
      const amp = speed > 5 ? 1.0 : 0.38;
      m.legL.rotation.x = swing * amp; m.legR.rotation.x = -swing * amp;
      m.armL.rotation.x = -swing * amp * 0.8; m.armR.rotation.x = swing * amp * 0.8;
      m.body.rotation.x = speed > 5 ? 0.28 : 0;
      if (e.state === 'watch' || e.state === 'linger') {
        m.head.rotation.z = Math.sin(now * 0.00035 + e.phase) * 0.22;   // a slow, considering tilt
      } else m.head.rotation.z = 0;
    }
  }

  function relocate(e, player, rMin, rMax) {
    [e.x, e.z] = randomLand(player.x, player.z, rMin, rMax);
    chooseWanderTarget(e, player);
  }

  // ── Save / update ───────────────────────────────────────────────
  function save() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        version: 1, savedAt: Date.now(),
        ufos: ufos.map(u => ({ mode: u.mode, nextVisit: u.nextVisit, move: u.move === 'hover' || u.move === 'zigzag' ? 'drift' : u.move, legs: u.legs, low: u.low, yaw: u.yaw, speed: u.speed || 40, pos: u.pos.toArray().map(v => Math.round(v * 10) / 10), target: u.target.toArray().map(v => Math.round(v * 10) / 10) })),
        emloids: emloids.map(e => ({ x: Math.round(e.x * 10) / 10, z: Math.round(e.z * 10) / 10, yaw: Math.round(e.yaw * 100) / 100, state: e.state === 'watch' || e.state === 'approach' || e.state === 'startled' ? 'wander' : e.state, tx: Math.round(e.tx), tz: Math.round(e.tz) }))
      }));
    } catch (err) { /* storage blocked */ }
  }
  let saveTimer = 2;
  addEventListener('pagehide', save);

  return {
    ufos, emloids,
    update(dt, env) {
      _cam.copy(env.camera.position);
      updateUfos(dt, env);
      updateEmloids(dt, env);
      saveTimer -= dt;
      if (saveTimer <= 0) { saveTimer = 2; save(); }
    },
    save,
    // Debug helpers (?debug): bring one into view to check it.
    summonUfo(player, low = false) {
      const u = ufos[0];
      startVisit(u, player);
      if (low) { u.low = false; u.legs = 6; u.pos.set(player.x + 900, 140, player.z - 600); u.target.set(player.x - 900, 120, player.z - 500); u.move = 'drift'; u.speed = 60; }
      return u;
    },
    summonEmloid(player, dist = 150, yaw = 0) {
      const e = emloids[0];
      e.x = player.x - Math.sin(yaw) * dist; e.z = player.z - Math.cos(yaw) * dist;
      e.state = 'watch'; e.until = performance.now() + 60000;
      return e;
    }
  };
}
