// The woodland floor for Explorer.
//
// Under the trees: bracken in drifts (green in summer, russet in autumn,
// dead and brown through the winter), bluebells carpeting the broadleaf woods
// for a few weeks in spring, and the woods' dead wood — fallen trunks gone
// grey and mossy, and the stumps of trees that snapped. Placement follows the
// stand map with its own generator, so it is the same on every device and
// moves nothing else.

import { blockStands } from './trees.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// A bracken frond: a stalk with pairs of pinnae tapering to the tip, drawn
// along v (base at v = 0).
function frondTexture(THREE) {
  const W = 128, Hh = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const g = c.getContext('2d');
  const random = rng(4242);
  g.lineCap = 'round';
  g.strokeStyle = 'rgb(150,150,110)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(W / 2, Hh); g.lineTo(W / 2, 4); g.stroke();
  for (let k = 0; k < 15; k++) {
    const t = k / 15, y = Hh * (0.92 - t * 0.88);
    const len = W * 0.46 * Math.sin(Math.PI * (0.12 + t * 0.85)) ** 0.8;
    for (const sgn of [-1, 1]) {
      // Each pinna: a row of little lobes.
      for (let j = 0; j < 7; j++) {
        const u = (j + 0.5) / 7, x = W / 2 + sgn * len * u, yy = y - len * u * 0.32;
        const r = (1 - u * 0.6) * 4.5;
        const v = 165 + random() * 70;
        g.fillStyle = `rgb(${v | 0},${(v * 1.03) | 0},${(v * 0.85) | 0})`;
        g.beginPath(); g.ellipse(x, yy, r * 1.1, r * 1.6, sgn * 0.5, 0, Math.PI * 2); g.fill();
      }
      g.strokeStyle = 'rgb(140,140,100)'; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(W / 2, y); g.lineTo(W / 2 + sgn * len, y - len * 0.32); g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// A clump of arching fronds, each a bent strip of four quads.
function brackenGeometry(THREE, fronds = 7) {
  const random = rng(77);
  const pos = [], nor = [], uv = [], idx = [];
  for (let f = 0; f < fronds; f++) {
    const a = f / fronds * Math.PI * 2 + random() * 0.6, L = 0.9 + random() * 0.5, W = 0.36 + random() * 0.1;
    const dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx;
    const rise = 0.75 + random() * 0.3;
    const base = pos.length / 3;
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const r = L * t * 0.85, y = L * (rise * t - 0.55 * t * t) + 0.02;
      const w = W * Math.max(0.15, Math.sin(Math.PI * (0.1 + t * 0.85))) * 0.5;
      // The blade tilts with the arch: normals mostly up.
      for (const sgn of [-1, 1]) {
        pos.push(dx * r + sx * w * sgn, y, dz * r + sz * w * sgn);
        nor.push(dx * 0.25, 1, dz * 0.25);
        uv.push(sgn < 0 ? 0 : 1, t);
      }
    }
    for (let k = 0; k < 4; k++) {
      const i = base + k * 2;
      idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

// Bluebells: a drift about 2.5 m across of arching stems, each with a few
// nodding bells (vertex colours: stems green, bells blue; linear values).
function bluebellGeometry(THREE) {
  const random = rng(311);
  const pos = [], col = [], idx = [], flag = [];
  const quad = (pts, c, isFlower) => {
    const b = pos.length / 3;
    for (const p of pts) { pos.push(...p); col.push(...c); flag.push(isFlower ? 1 : 0); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  for (let k = 0; k < 40; k++) {
    const r = 1.3 * Math.sqrt(random()), ra = random() * 6.28;
    const ox = Math.cos(ra) * r, oz = Math.sin(ra) * r;
    const a = random() * 6.28, h = 0.2 + random() * 0.14, dx = Math.cos(a) * 0.05, dz = Math.sin(a) * 0.05;
    quad([[ox - 0.005, 0, oz], [ox + 0.005, 0, oz], [ox + dx + 0.005, h, oz + dz], [ox + dx - 0.005, h, oz + dz]], [0.05, 0.12, 0.03], false);
    for (let j = 0; j < 3; j++) {
      const t = 0.6 + j * 0.16, x = ox + dx * t * 1.6, y = h * t - 0.01, z = oz + dz * t * 1.6, s = 0.027;
      const ca = a + j * 1.1, cx = Math.cos(ca) * s, cz = Math.sin(ca) * s;
      const shade = 0.8 + random() * 0.35;
      quad([[x - cx, y - s * 1.6, z - cz], [x + cx, y - s * 1.6, z + cz], [x + cx, y + s, z + cz], [x - cx, y + s, z - cz]], [0.09 * shade, 0.07 * shade, 0.5 * shade], true);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aFlower', new THREE.Float32BufferAttribute(flag, 1));
  g.setIndex(idx);
  const n = new Float32Array(pos.length);
  for (let i = 0; i < n.length; i += 3) n[i + 1] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  g.computeBoundingSphere();
  return g;
}

/**
 * Lay the woodland floor. Returns { meshes, logs, update(seasonsState) }.
 * opts: standsAt, heightAt, slopeAt, nearObstacle, addCollider, isMobile,
 *       barkTexture, gone(x, z) (water, caves, sea).
 */
export function createWoodFloor(THREE, { scene, standsAt, heightAt, slopeAt, nearObstacle, addCollider, isMobile, barkTexture, gone }) {
  const random = rng(0xf1007);
  const dummy = new THREE.Object3D();
  const bracken = [], bells = [], logs = [], stumps = [];
  const patch = (x, z, f, o) => {
    // A two-octave value-ish noise from sines: drifts tens of metres across.
    return 0.5 + 0.3 * Math.sin(x / f + o) * Math.cos(z / (f * 1.3) - o * 0.7) + 0.2 * Math.sin((x + z) / (f * 0.45) + o * 2.1);
  };
  const BLOCK = 64;
  for (let bx = -5632; bx < 5632; bx += BLOCK) for (let bz = -5632; bz < 5632; bz += BLOCK) {
    let any = 0;
    for (const [ox, oz] of [[32, 32], [0, 0], [64, 0], [0, 64], [64, 64]]) { const s = standsAt(bx + ox, bz + oz); any = Math.max(any, s.conifer, s.broadleaf); }
    if (any < 0.1) continue;
    const local = blockStands(standsAt, bx, bz, BLOCK);
    for (let gx = bx; gx < bx + BLOCK; gx += 5.33) for (let gz = bz; gz < bz + BLOCK; gz += 5.33) {
      const x = gx + random() * 5.33, z = gz + random() * 5.33, r1 = random(), r2 = random(), r3 = random();
      const st = local(x, z), wood = Math.max(st.conifer, st.broadleaf);
      if (wood < 0.25) continue;
      // Bracken in drifts, thickest in open broadleaf and at pinewood edges.
      const drift = patch(x, z, 38, 1.3);
      if (r1 < Math.min(0.8, Math.max(0, drift - 0.52) * 4) * (st.broadleaf > st.conifer ? 1 : 0.45)) {
        if (!gone(x, z)) bracken.push([x, z, 1.1 + r2 * 0.8, r3 * 6.28]);
        continue;
      }
      // Bluebells: carpets under broadleaf only.
      if (st.broadleaf > 0.45 && r1 > 0.55 && patch(x, z, 22, 4.1) > 0.62) {
        bells.push([x, z, 0.9 + r2 * 0.5, r3 * 6.28]);
        continue;
      }
      // Dead wood: a fallen trunk or a stump, now and then.
      if (r1 > 0.989 && wood > 0.5) {
        if (r2 < 0.6) {
          const len = 5 + r3 * 9, yaw = random() * 6.28, rad = 0.22 + random() * 0.2;
          const ex = Math.cos(yaw) * len / 2, ez = Math.sin(yaw) * len / 2;
          let ok = !gone(x, z) && !gone(x + ex, z + ez) && !gone(x - ex, z - ez);
          for (const t of [-0.5, 0, 0.5]) if (ok && nearObstacle(x + ex * 2 * t, z + ez * 2 * t, rad + 0.6)) ok = false;
          if (ok) logs.push({ x, z, len, yaw, rad, conifer: st.conifer > st.broadleaf });
        } else if (!gone(x, z) && !nearObstacle(x, z, 1)) stumps.push([x, z, 0.3 + r3 * 0.25, random() * 6.28]);
      }
    }
  }
  const meshes = [];
  // Bracken.
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x86a456, roughness: 0.9, side: THREE.DoubleSide, alphaTest: 0.4, map: frondTexture(THREE) });
  const brackenMesh = new THREE.InstancedMesh(brackenGeometry(THREE), frondMat, Math.max(1, bracken.length));
  bracken.forEach(([x, z, s, yaw], i) => {
    dummy.position.set(x, heightAt(x, z) - 0.03, z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(s, s * (0.85 + (yaw % 0.3)), s);
    dummy.updateMatrix(); brackenMesh.setMatrixAt(i, dummy.matrix);
  });
  brackenMesh.count = bracken.length;
  brackenMesh.userData.drawDistance = isMobile ? 80 : 130; brackenMesh.userData.cellSize = 120;
  brackenMesh.receiveShadow = true;
  meshes.push(brackenMesh);
  // Bluebells: hidden except in their weeks.
  const bloom = { value: 0 };
  const bellMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  bellMat.onBeforeCompile = shader => {
    shader.uniforms.uBloom = bloom;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uBloom;\nattribute float aFlower;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed *= mix(smoothstep(0.0, 0.35, uBloom), smoothstep(0.3, 1.0, uBloom), aFlower);');
  };
  bellMat.customProgramCacheKey = () => 'bluebell';
  const bellMesh = new THREE.InstancedMesh(bluebellGeometry(THREE), bellMat, Math.max(1, bells.length));
  bells.forEach(([x, z, s, yaw], i) => {
    dummy.position.set(x, heightAt(x, z), z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(s, s, s);
    dummy.updateMatrix(); bellMesh.setMatrixAt(i, dummy.matrix);
  });
  bellMesh.count = bells.length;
  const BELL_DIST = isMobile ? 50 : 75;
  bellMesh.userData.drawDistance = BELL_DIST; bellMesh.userData.cellSize = 100;
  meshes.push(bellMesh);
  // Fallen trunks: bark, greyed and greened with moss on top; and stumps.
  const logMat = new THREE.MeshStandardMaterial({ color: 0x9a9284, map: barkTexture, roughness: 0.98 });
  // Foxfire: on dark nights some of the rotting wood glows faintly green,
  // in patches along the underside and the broken ends.
  const foxfire = { value: 0 };
  logMat.onBeforeCompile = shader => {
    shader.uniforms.uFoxfire = foxfire;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vFoxSeed;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFoxSeed = fract(sin(float(gl_InstanceID) * 12.9898 + 4.1) * 43758.5453);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFoxSeed;\nuniform float uFoxfire;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  if (uFoxfire > 0.001 && vFoxSeed < 0.75) {
    float up = normalize((vec4(vNormal, 0.0) * viewMatrix).xyz).y;
    float fa = sin(vMapUv.x * 12.566 + vFoxSeed * 20.0 + sin(vMapUv.y * 11.0) * 2.0);
    float fb = sin(vMapUv.y * 31.0 + sin(vMapUv.x * 18.85) * 1.5 + vFoxSeed * 50.0);
    float fc = sin(vMapUv.y * 9.0 - vMapUv.x * 6.283 + vFoxSeed * 9.0);
    float fx = 0.5 + 0.5 * fa * fb * (0.6 + 0.4 * fc);
    float spots = smoothstep(0.6, 0.95, fx) * (1.0 - 0.7 * smoothstep(0.0, 0.8, up));
    totalEmissiveRadiance += vec3(0.32, 1.0, 0.5) * spots * uFoxfire * (0.35 + 0.6 * vFoxSeed);
  }
}`).replace('#include <color_fragment>', `#include <color_fragment>
{
  // Moss along the upper side of the dead wood.
  float up = normalize((vec4(vNormal, 0.0) * viewMatrix).xyz).y;
  float patchy = 0.5 + 0.5 * sin(vMapUv.y * 5.3 + vMapUv.x * 2.1) * sin(vMapUv.y * 1.7 - 0.8);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.26, 0.11), smoothstep(0.35, 0.9, up) * smoothstep(0.25, 0.75, patchy) * 0.7);
}`);
  };
  logMat.customProgramCacheKey = () => 'deadwood';
  const logGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 3);
  logGeo.rotateZ(Math.PI / 2);
  const logMesh = new THREE.InstancedMesh(logGeo, logMat, Math.max(1, logs.length + stumps.length));
  const stumpGeo = new THREE.CylinderGeometry(0.85, 1.15, 1, 8, 1);
  const stumpMesh = new THREE.InstancedMesh(stumpGeo, logMat, Math.max(1, stumps.length));
  const tmp = new THREE.Vector3();
  logs.forEach((l, i) => {
    // Lie along the ground: rest on the higher end's ground, tilted to the slope.
    const ex = Math.cos(l.yaw) * l.len / 2, ez = Math.sin(l.yaw) * l.len / 2;
    const ha = heightAt(l.x + ex, l.z + ez), hb = heightAt(l.x - ex, l.z - ez), hm = heightAt(l.x, l.z);
    const y = Math.max((ha + hb) / 2, hm) + l.rad * 0.7;
    dummy.position.set(l.x, y, l.z);
    dummy.rotation.set(0, -l.yaw, Math.atan2(ha - hb, l.len));
    dummy.scale.set(l.len, l.rad, l.rad);
    dummy.updateMatrix(); logMesh.setMatrixAt(i, dummy.matrix);
    for (const t of [-0.35, 0, 0.35]) { tmp.set(l.x + ex * 2 * t, 0, l.z + ez * 2 * t); addCollider(tmp.x, tmp.z, l.rad + 0.15, 'log'); }
  });
  logMesh.count = logs.length;
  stumps.forEach(([x, z, r, yaw], i) => {
    const h = 0.4 + (yaw % 1) * 0.7;
    dummy.position.set(x, heightAt(x, z) + h / 2 - 0.1, z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(r, h, r);
    dummy.updateMatrix(); stumpMesh.setMatrixAt(i, dummy.matrix);
    addCollider(x, z, r + 0.1, 'tree');
  });
  stumpMesh.count = stumps.length;
  for (const m of [logMesh, stumpMesh]) { m.castShadow = !isMobile; m.receiveShadow = true; m.userData.drawDistance = isMobile ? 220 : 340; m.userData.cellSize = 400; meshes.push(m); }
  for (const m of meshes) { m.instanceMatrix.needsUpdate = true; m.userData.settled = true; scene.add(m); }

  // Out of season the bluebells are not drawn at all (their chunks' draw
  // chunks are switched off).
  let bellChunks = null;
  function update(state) {
    const d = state.day;
    bloom.value = Math.min(1, Math.max(0, (d - 100) / 18)) * Math.min(1, Math.max(0, (152 - d) / 14));
    if (!bellChunks) { bellChunks = []; scene.traverse(o => { if (o.isInstancedMesh && o.material === bellMat) bellChunks.push(o); }); }
    for (const c of bellChunks) { c.userData.off = bloom.value <= 0; if (c.userData.off) c.visible = false; }
  }
  // Whether a bluebell drift grows here (for the journal).
  const bellAt = (x, z) => standsAt(x, z).broadleaf > 0.45 && patch(x, z, 22, 4.1) > 0.62;
  return { meshes, frondMat, bellMesh, bloom, bellAt, logs, stumps, foxfire, counts: { bracken: bracken.length, bluebells: bells.length, logs: logs.length, stumps: stumps.length }, update };
}
