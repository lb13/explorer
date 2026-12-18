// Signs of the animals: game trails, footprints, deer beds and fox earths.
//
// The animals' daily rounds (territories.js) are known for any moment, so the
// prints near you are the real ones: the hoofprints on the path down to the
// water were made by that herd at first light this morning, and they lead to
// where the herd is now. Prints show where the ground takes them (mud by
// water, snow, ground softened by rain) and fade with age; old ones are gone.
// Look down at a print to read it: who made it, how old it is and which way
// it was going.
//
// The paths the deer walk every day wear into narrow game trails: a ribbon of
// trodden earth, with the grass worn away along it (via a small mask texture
// the grass shader reads).

import { pathAt, nearBox, createClock } from './territories.js';

const TYPES = { deer: 0, fox: 1, hare: 2, bed: 3 };
const SIZE = [0.27, 0.2, 0.55, 1.7];   // a little larger than life, so they read
const BASE = [0.85, 0.75, 0.8, 0.5];
const MASK_PX = 256;                 // 1 m per pixel

/** The grass-trail mask, made before the grass so the grass shader can read it. */
export function createTrailMask(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = MASK_PX;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, MASK_PX, MASK_PX);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return {
    canvas, ctx, texture,
    uniforms: { uTrailTex: { value: texture }, uTrailOrigin: { value: new THREE.Vector2(1e6, 1e6) }, uTrailSize: { value: MASK_PX } }
  };
}

function printAtlas(THREE) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  const blob = (x, y, rx, ry, rot = 0, a = 1) => { g.save(); g.globalAlpha = a; g.translate(x, y); g.rotate(rot); g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); g.fill(); g.restore(); };
  g.filter = 'blur(1.5px)';
  // Deer: a cloven slot, two halves pointed at the front.
  for (const s of [-1, 1]) {
    g.save(); g.translate(64 + s * 4, 64);
    g.beginPath(); g.moveTo(s * 2, -40); g.quadraticCurveTo(s * 24, -14, s * 20, 24); g.quadraticCurveTo(s * 12, 36, s * 2, 30); g.quadraticCurveTo(-s * 1, -4, s * 2, -40); g.fill();
    g.restore();
  }
  // Fox: a neat oval of four toes and a pad, claws showing.
  blob(192, 84, 17, 13);
  for (const [x, y, rx, ry] of [[175, 52, 9, 12], [209, 52, 9, 12], [184, 30, 8, 11], [200, 30, 8, 11]]) blob(x, y, rx, ry);
  blob(184, 15, 2.5, 4); blob(200, 15, 2.5, 4);
  // Hare: the long hind feet land side by side in front of the fore feet.
  blob(306, 34, 11, 26, -0.08); blob(338, 34, 11, 26, 0.08);
  blob(320, 80, 9, 12); blob(322, 108, 9, 11);
  // A deer bed: a soft oval of flattened grass.
  g.filter = 'blur(10px)';
  blob(448, 64, 34, 54, 0, 0.9);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

function trailTexture(THREE) {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 256;
  const g = c.getContext('2d');
  const img = g.createImageData(32, 256);
  let s = 12345;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const streak = new Float32Array(32);
  for (let x = 0; x < 32; x++) streak[x] = 0.75 + rnd() * 0.25;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 32; x++) {
    const u = (x + 0.5) / 32, edge = Math.min(1, Math.max(0, (0.5 - Math.abs(u - 0.5)) / 0.32));
    const n = 0.8 + rnd() * 0.2;
    const a = edge * edge * (3 - 2 * edge) * streak[x] * (0.7 + 0.3 * Math.sin(y * 0.11 + x * 0.3) * Math.sin(y * 0.037));
    const i = (y * 32 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(255 * n);
    img.data[i + 3] = Math.round(255 * Math.max(0, Math.min(1, a * 0.9)));
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createTracks(THREE, o) {
  const { scene, heightAt, territories, mudAt, mask, isMobile } = o;
  const clock = territories.clock || createClock();
  const R = isMobile ? 30 : 42;
  const MAX = isMobile ? 1200 : 2600;

  // ── Footprints ───────────────────────────────────────────────────
  const plane = new THREE.PlaneGeometry(1, 1);
  plane.rotateX(-Math.PI / 2);
  const printAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  plane.setAttribute('aPrint', printAttr);
  const printMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, map: printAtlas(THREE), transparent: true, depthWrite: false, roughness: 1,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4
  });
  printMat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aPrint;\nvarying vec3 vPrint;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvPrint = aPrint;\nvMapUv = vec2((uv.x + aPrint.x) * 0.25, uv.y);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPrint;')
      .replace('#include <map_fragment>', `
  float prA = texture2D(map, vMapUv).a;
  // Mud: dark wet earth. Snow: blue-grey shadowed hollows. Beds: pale flattened grass.
  vec3 prC = vPrint.z < 0.5 ? vec3(0.07, 0.05, 0.035) : vPrint.z < 1.5 ? vec3(0.55, 0.62, 0.74) : vec3(0.62, 0.58, 0.4);
  diffuseColor.rgb = prC;
  diffuseColor.a *= prA * vPrint.y;`);
  };
  printMat.customProgramCacheKey = () => 'prints';
  const prints = new THREE.InstancedMesh(plane, printMat, MAX);
  prints.count = 0;
  prints.frustumCulled = false;
  prints.userData.noChunk = true; prints.userData.settled = true;
  prints.renderOrder = 1;
  scene.add(prints);

  // ── Game trails and earths: built when you come near ─────────────
  const trailMat = new THREE.MeshStandardMaterial({
    color: 0x6e5a45, map: trailTexture(THREE), vertexColors: true, transparent: true, depthWrite: false, roughness: 1,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2
  });
  const earthMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  // Placeholders so the atmosphere patches these materials with everything else.
  const holder = new THREE.Group();
  holder.add(new THREE.Mesh(new THREE.BufferGeometry(), trailMat), new THREE.Mesh(new THREE.BufferGeometry(), earthMat));
  holder.children.forEach(m => { m.visible = false; });
  scene.add(holder);

  const trailPaths = [];
  for (const t of territories.deer) for (const p of [t.FW, t.WB, t.BF, t.FB]) if (p) trailPaths.push({ p, t, width: 0.75, mesh: null });
  for (const t of territories.foxes) trailPaths.push({ p: t.out, t, width: 0.32, mesh: null, fox: true });
  const P = { x: 0, z: 0, dir: 0 };

  function buildTrail(tr) {
    const p = tr.p, step = 2, n = Math.max(2, Math.ceil(p.len / step) + 1);
    const pos = new Float32Array(n * 2 * 3), col = new Float32Array(n * 2 * 4), uv = new Float32Array(n * 2 * 2);
    const idx = [];
    const snowLine = o.snowLine ? o.snowLine() : 1e9;
    const len = tr.fox ? Math.min(p.len, 70) : p.len;
    for (let i = 0; i < n; i++) {
      const s = Math.min(len, i * step);
      pathAt(p, s, P);
      const c = Math.cos(P.dir), sn = Math.sin(P.dir), w = tr.width / 2;
      const ends = Math.min(1, s / 8, (len - s) / 8);
      const fade = tr.fox ? Math.min(1, (len - s) / 50) * 0.7 : 1;
      for (let k = 0; k < 2; k++) {
        const side = k ? w : -w, x = P.x + c * side, z = P.z - sn * side, y = heightAt(x, z);
        const v = (i * 2 + k);
        pos[v * 3] = x; pos[v * 3 + 1] = y + 0.06; pos[v * 3 + 2] = z;
        const snow = y > snowLine ? 0.25 : 1;
        col[v * 4] = col[v * 4 + 1] = col[v * 4 + 2] = 1; col[v * 4 + 3] = Math.max(0, ends) * fade * snow;
        uv[v * 2] = k; uv[v * 2 + 1] = s / 6;
      }
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      if (s >= len) break;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, trailMat);
    m.receiveShadow = true;
    m.userData.noChunk = true; m.userData.settled = true;
    m.renderOrder = 1;
    scene.add(m);
    return m;
  }

  // A fox's earth: a mound of spoil, a dark hole in the bank, worn ground.
  function earthGeometry(t) {
    const [x, z, dir] = t.den;
    const geo = [];
    const s = Math.sin(dir), c = Math.cos(dir);
    const add = (lx, lz, sx, sy, sz, colour, dy = 0) => {
      const g = new THREE.SphereGeometry(1, 10, 6);
      g.scale(sx, sy, sz);
      g.rotateY(dir);
      const wx = x + s * lz + c * lx, wz = z + c * lz - s * lx;
      g.translate(wx, heightAt(wx, wz) + dy, wz);
      const col = new Float32Array(g.attributes.position.count * 3);
      const cc = new THREE.Color(colour);
      for (let i = 0; i < col.length; i += 3) { const v = 0.85 + ((i * 7919) % 100) / 400; col[i] = cc.r * v; col[i + 1] = cc.g * v; col[i + 2] = cc.b * v; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.push(g);
    };
    add(0, -0.6, 1.5, 0.75, 1.3, 0x5d4a35, -0.15);         // the bank over the hole
    add(0, 0.35, 0.42, 0.34, 0.3, 0x0c0907, 0.12);          // the hole
    add(0, 1.6, 1.3, 0.28, 1.0, 0x9a7a52, -0.05);           // fan of fresh spoil
    add(-0.9, 2.5, 0.5, 0.14, 0.4, 0x8f7250, -0.03);
    add(1.2, 2.2, 0.35, 0.1, 0.3, 0x8f7250, -0.03);
    const merged = new THREE.BufferGeometry();
    const all = geo.map(g => g.toNonIndexed());
    const count = all.reduce((a, g) => a + g.attributes.position.count, 0);
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3);
    let off = 0;
    for (const g of all) {
      pos.set(g.attributes.position.array, off * 3); nor.set(g.attributes.normal.array, off * 3); col.set(g.attributes.color.array, off * 3);
      off += g.attributes.position.count; g.dispose();
    }
    geo.forEach(g => g.dispose());
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
    merged.computeBoundingSphere();
    return merged;
  }
  const earths = territories.foxes.map(t => ({ t, mesh: null }));

  // ── Reading the tracks ───────────────────────────────────────────
  const hintEl = document.createElement('div');
  hintEl.id = 'trackhint';
  hintEl.style.cssText = 'position:absolute;left:50%;bottom:70px;transform:translateX(-50%);font:12px/1.3 Georgia,serif;font-style:italic;color:#efe6d2;background:#0e1612b0;border:1px solid #ffffff18;border-radius:28px;padding:8px 16px;white-space:nowrap;opacity:0;transition:opacity .5s;pointer-events:none;z-index:5';
  document.body.appendChild(hintEl);

  const list = [];                           // the prints currently shown
  let lastX = 1e9, lastZ = 1e9, builtX = 1e9, builtZ = 1e9, builtAt = -1e9, maskX = 1e9, maskZ = 1e9, readTimer = 0, featureTimer = 0;
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qy = new THREE.Quaternion(), _n = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _s = new THREE.Vector3(), _p = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

  function rebuild(px, pz, T, env) {
    list.length = 0;
    const snowLine = env.snowLine ?? 1e9, wet = env.wetness || 0;
    const emit = (x, z, dir, made, type) => {
      if (list.length >= MAX) return;
      const age = T - made;
      if (age < 0) return;
      const k = TYPES[type];
      const y = heightAt(x, z);
      const snow = Math.min(1, Math.max(0, (y - snowLine) / 15));
      let alpha;
      if (k === 3) alpha = Math.max(0, 1 - age / 20) * BASE[3] * (1 - snow);
      else {
        const mud = mudAt(x, z);
        const soft = Math.max(mud, snow, wet * 0.7, 0.18);
        const life = snow > 0.5 ? 40 : mud > 0.5 ? 30 : 10;
        alpha = BASE[k] * soft * Math.pow(Math.max(0, 1 - age / life), 0.7);
      }
      if (alpha < 0.05) return;
      list.push({ x, y, z, dir, made, type, k, alpha, snow: k === 3 ? 2 : snow > 0.5 ? 1 : 0 });
    };
    for (const t of territories.all) {
      if (Math.abs(t.ax - px) > 1500 || Math.abs(t.az - pz) > 1500) continue;
      territories.prints(t, T, px, pz, R, 40, emit);
    }
    let i = 0;
    for (const p of list) {
      const e = 0.6;
      _n.set(heightAt(p.x - e, p.z) - heightAt(p.x + e, p.z), 2 * e, heightAt(p.x, p.z - e) - heightAt(p.x, p.z + e)).normalize();
      _q.setFromUnitVectors(_up, _n).multiply(_qy.setFromAxisAngle(_up, p.dir + Math.PI));
      const sz = SIZE[p.k];
      _s.set(p.k === 3 ? sz * 0.6 : sz, 1, sz);
      _m.compose(_p.set(p.x, p.y + 0.03, p.z), _q, _s);
      prints.setMatrixAt(i, _m);
      printAttr.setXYZ(i, p.k, p.alpha, p.snow);
      i++;
    }
    prints.count = i;
    prints.instanceMatrix.needsUpdate = true;
    printAttr.needsUpdate = true;
  }

  function redrawMask(px, pz) {
    const ox = Math.round(px / 8) * 8, oz = Math.round(pz / 8) * 8;
    maskX = ox; maskZ = oz;
    const g = mask.ctx, half = MASK_PX / 2;
    g.fillStyle = '#000'; g.fillRect(0, 0, MASK_PX, MASK_PX);
    g.strokeStyle = '#f00'; g.fillStyle = '#f00'; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const tr of trailPaths) {
      const p = tr.p;
      if (!nearBox(p, ox, oz, half + 8)) continue;
      g.lineWidth = tr.fox ? 0.8 : 1.8;
      g.beginPath();
      const end = tr.fox ? Math.min(p.n, 18) : p.n;
      for (let i = 0; i < end; i++) {
        const u = p.xs[i] - ox + half, v = p.zs[i] - oz + half;
        if (i) g.lineTo(u, v); else g.moveTo(u, v);
      }
      g.stroke();
    }
    for (const t of territories.deer) {
      if (Math.abs(t.B[0] - ox) > half + 10 || Math.abs(t.B[1] - oz) > half + 10) continue;
      for (const b of t.beds) { g.beginPath(); g.ellipse(b[0] - ox + half, b[1] - oz + half, 0.8, 1.2, b[2], 0, Math.PI * 2); g.fill(); }
    }
    for (const t of territories.foxes) {
      const [x, z] = t.den;
      if (Math.abs(x - ox) > half + 5 || Math.abs(z - oz) > half + 5) continue;
      g.beginPath(); g.arc(x - ox + half + Math.sin(t.den[2]) * 1.5, z - oz + half + Math.cos(t.den[2]) * 1.5, 2.6, 0, Math.PI * 2); g.fill();
    }
    for (const t of territories.hares) {
      const [x, z] = t.H;
      if (Math.abs(x - ox) > half || Math.abs(z - oz) > half) continue;
      g.beginPath(); g.ellipse(x - ox + half, z - oz + half, 0.4, 0.6, t.ph, 0, Math.PI * 2); g.fill();
    }
    mask.texture.needsUpdate = true;
    mask.uniforms.uTrailOrigin.value.set(ox, oz);
  }

  function describe(p, T) {
    const age = T - p.made;
    const day = Math.floor(p.made / 24), h = p.made - day * 24, { S, E } = clock.sun(day);
    const when = age < 1 ? 'very fresh, minutes old' : age < 3 ? 'fresh, an hour or two old'
      : h > S - 2 && h < S + 2.5 ? (age < 20 ? 'made around dawn' : 'made at dawn yesterday')
      : h > E - 2 && h < E + 2 ? (age < 20 ? 'made around dusk' : 'made yesterday evening')
      : (h < S || h > E) ? (age < 20 ? 'made in the night' : 'old, a night or two ago')
      : age < 12 ? 'a few hours old' : 'old, a day or more';
    const bearing = Math.atan2(Math.sin(p.dir), -Math.cos(p.dir));
    const dirName = COMPASS[((Math.round(bearing / (Math.PI / 4)) % 8) + 8) % 8];
    if (p.type === 'bed') return `Where deer lay · ${age < 3 ? 'still warm-looking' : when}`;
    const who = { deer: 'Deer', fox: 'Fox', hare: 'Hare' }[p.type];
    return `${who} tracks · ${when} · heading ${dirName}`;
  }
  const NOTES = {
    deer: ['Deer tracks', 'Neat split hoofprints, pointed at the front, in the soft ground: deer. Forward along the trail they go to where the deer graze or drink; back the other way, to where they lie up.'],
    fox: ['Fox tracks', 'Small neat prints, four toes and a pad, set down one in front of the other in a dead straight line: a fox, trotting somewhere it meant to go.'],
    hare: ['Hare tracks', 'Prints in little groups of four, the two long hind feet landing side by side in front of the fore feet: a hare, bounding.'],
    bed: ['Deer beds', 'Ovals of flattened grass and leaves under the trees, a few of them close together: where the deer lie up by day.']
  };

  // ── Your own prints, in snow and mud ────────────────────────────
  // Made when first needed (at run time, so it takes nothing from the
  // world's seeded sequence). A ring of the last few hundred steps.
  const BOOTS = isMobile ? 260 : 600;
  let boots = null, bootAttr = null, bootN = 0, bootNext = 0, walked = 0, side = 1, bx = null, bz = null;
  const bootLife = [];
  function makeBoots() {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    const g = c.getContext('2d');
    g.filter = 'blur(1.5px)'; g.fillStyle = '#fff';
    g.beginPath(); g.ellipse(32, 42, 24, 36, 0, 0, Math.PI * 2); g.fill();   // sole
    g.beginPath(); g.ellipse(32, 102, 19, 20, 0, 0, Math.PI * 2); g.fill();   // heel
    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(0.17, 0.36).rotateX(-Math.PI / 2);
    bootAttr = new THREE.InstancedBufferAttribute(new Float32Array(BOOTS * 2), 2);
    geo.setAttribute('aBoot', bootAttr);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, map: tex, transparent: true, depthWrite: false, roughness: 1,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4
    });
    mat.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aBoot;\nvarying vec2 vBoot;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvBoot = aBoot;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vBoot;')
        .replace('#include <map_fragment>', `
  float bA = texture2D(map, vMapUv).a;
  diffuseColor.rgb = vBoot.y > 0.5 ? vec3(0.3, 0.37, 0.5) : vec3(0.07, 0.05, 0.035);
  diffuseColor.a *= bA * vBoot.x;`);
    };
    mat.customProgramCacheKey = () => 'boots';
    if (o.attach) o.attach(mat);
    boots = new THREE.InstancedMesh(geo, mat, BOOTS);
    boots.count = 0;
    boots.frustumCulled = false;
    boots.userData.noChunk = true; boots.userData.settled = true;
    boots.renderOrder = 1;
    scene.add(boots);
  }
  // Lying snow here? (The ground shader's line, less its fine noise.)
  function snowyAt(x, y, z, line) {
    const l = line + 22 * Math.sin(x * 0.0041) * Math.cos(z * 0.0053) + 10 * Math.sin(x * 0.023 + z * 0.019);
    return y > l + 10;
  }
  function stepBoots(dt, env) {
    const { player } = env;
    if (bx === null || !env.grounded) { bx = player.x; bz = player.z; }
    const d = Math.hypot(player.x - bx, player.z - bz);
    const dir = Math.atan2(player.x - bx, player.z - bz);
    if (d > 0 && d < 5) walked += d;
    bx = player.x; bz = player.z;
    if (walked > 0.78 && env.grounded) {
      walked = 0;
      side = -side;
      const x = player.x + Math.cos(dir) * 0.13 * side, z = player.z - Math.sin(dir) * 0.13 * side;
      const y = heightAt(x, z);
      const snow = snowyAt(x, y, z, env.snowLine ?? 1e9);
      const mud = mudAt(x, z) > 0.5;
      if (snow || mud) {
        if (!boots) makeBoots();
        const i = bootNext;
        bootNext = (bootNext + 1) % BOOTS;
        bootN = Math.min(BOOTS, bootN + 1);
        const e = 0.5;
        _n.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
        _q.setFromUnitVectors(_up, _n).multiply(_qy.setFromAxisAngle(_up, dir + Math.PI));
        _m.compose(_p.set(x, y + 0.03, z), _q, _s.set(1, 1, 1));
        boots.setMatrixAt(i, _m);
        bootLife[i] = { a: snow ? 0.95 : 0.65, snow };
        bootAttr.setXY(i, bootLife[i].a, snow ? 1 : 0);
        boots.count = bootN;
        boots.instanceMatrix.needsUpdate = true;
        bootAttr.needsUpdate = true;
      }
    }
    // Prints fade: fresh snowfall fills them, mud slowly dries.
    if (boots && bootN) {
      const fade = dt * (1 / 2400 + (env.snowing || 0) / 150);
      for (let i = 0; i < bootN; i++) {
        const b = bootLife[i];
        if (!b || b.a <= 0) continue;
        b.a = Math.max(0, b.a - fade);
        bootAttr.setX(i, b.a);
      }
      bootAttr.needsUpdate = true;
    }
  }

  function update(dt, env) {
    const { player, camera, date, journal } = env;
    stepBoots(dt, env);
    const T = clock.hours(date);
    const px = player.x, pz = player.z;

    featureTimer -= dt;
    if (Math.hypot(px - lastX, pz - lastZ) > 40) featureTimer = 0;   // a jump (teleport)
    lastX = px; lastZ = pz;
    if (featureTimer <= 0) {
      featureTimer = 1;
      for (const tr of trailPaths) {
        const near = nearBox(tr.p, px, pz, 260);
        if (near && !tr.mesh) tr.mesh = buildTrail(tr);
        else if (!nearBox(tr.p, px, pz, 420) && tr.mesh) { scene.remove(tr.mesh); tr.mesh.geometry.dispose(); tr.mesh = null; }
      }
      for (const e of earths) {
        const d = Math.hypot(e.t.den[0] - px, e.t.den[1] - pz);
        if (d < 300 && !e.mesh) { e.mesh = new THREE.Mesh(earthGeometry(e.t), earthMat); e.mesh.receiveShadow = true; e.mesh.userData.settled = true; scene.add(e.mesh); }
        else if (d > 420 && e.mesh) { scene.remove(e.mesh); e.mesh.geometry.dispose(); e.mesh = null; }
        if (d < 9 && journal) journal.record('obs:earth', 'wildlife', 'A fox’s earth', 'A hole in a bank at the edge of the wood, a fan of fresh sandy earth in front of it and a sharp musky smell. A fox lies up in there by day.', e.t.den[0], e.t.den[1]);
      }
    }
    if (Math.hypot(px - maskX, pz - maskZ) > 24) redrawMask(px, pz);
    if (Math.hypot(px - builtX, pz - builtZ) > 5 || Math.abs(T - builtAt) > 0.05) {
      builtX = px; builtZ = pz; builtAt = T;
      rebuild(px, pz, T, env);
    }

    // Look down at a print to read it.
    readTimer -= dt;
    if (readTimer <= 0) {
      readTimer = 0.25;
      camera.getWorldDirection(_dir);
      let best = null, bd = 2.6;
      if (_dir.y < -0.3) {
        // Where the eye meets the ground, roughly.
        const gy = heightAt(px, pz), lookT = Math.min(6, Math.max(0.5, (camera.position.y - gy) / -_dir.y));
        const lx = camera.position.x + _dir.x * lookT, lz = camera.position.z + _dir.z * lookT;
        for (const p of list) {
          if (p.alpha < 0.2) continue;
          const d = Math.hypot(p.x - lx, p.z - lz) + (p.type === 'bed' ? 0.5 : 0);
          if (d < bd) { bd = d; best = p; }
        }
      }
      if (best) {
        hintEl.textContent = describe(best, T);
        hintEl.style.opacity = '1';
        if (journal) journal.record('tracks:' + best.type, 'wildlife', NOTES[best.type][0], NOTES[best.type][1], best.x, best.z);
      } else hintEl.style.opacity = '0';
    }
  }

  return { update, prints, get list() { return list; }, trails: trailPaths, get boots() { return boots; } };
}
