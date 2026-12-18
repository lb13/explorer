// The open country: rock, old field boundaries, a patchwork of ground, and ponds.
//
// The rolling grass between the woods used to be one even carpet. This fills it:
//   • granite tors on hilltops, boulders strewn down their slopes, scree under
//     the crags and lone erratic boulders left out in the grass;
//   • the field systems of the people who lived here before: tumbled drystone
//     walls on the higher ground, overgrown hawthorn hedges in the low
//     country (white with blossom in May), with gateways and gaps;
//   • a patchwork of ground: grazed and lush grass, tussocks, gorse (yellow in
//     spring), heather, rushes in the damp, bracken spreading out of the
//     woods, thistles in the pasture and foxgloves at the wood edges;
//   • ponds and bog pools in the land's own hollows, with rushes and cotton grass.
//
// Everything is placed from noise and hashes of position (never Math.random),
// so it is the same on every device. planCountryside() is cheap and runs
// before the terrain is coloured (the ground tints and ponds feed into that);
// createCountryside() builds the meshes once the rest of the world exists.

import { hash2, valueNoise, rng } from './trees.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const PI2 = Math.PI * 2;

/**
 * @param {object} o
 * @param {(x:number,z:number)=>number} o.height        analytic ground height
 * @param {(x:number,z:number)=>string} o.biomeAt
 * @param {(x:number,z:number)=>number} o.riverDistanceAt
 * @param {(x:number,z:number)=>{conifer:number,broadleaf:number}} o.standsAt
 * @param {(x:number,z:number)=>any} o.nearLake
 * @param {(x:number,z:number)=>number} o.coastU  metres seaward of the waterline
 */
export function planCountryside(o) {
  const { height, biomeAt, riverDistanceAt, standsAt, nearLake, coastU } = o;

  // ── Ground masks (0–1) ──────────────────────────────────────────
  // slope is 1 − normal.y.
  function masks(x, z, h, slope, biome, out = {}) {
    const st = standsAt(x, z), wood = Math.max(st.conifer, st.broadleaf);
    const open = 1 - smooth(0.05, 0.4, wood);
    const low = biome === 'temperate' || biome === 'heath' || biome === 'coast' || biome === 'highlands';
    // Grazed lawn ↔ lush grass, and tussocky rough.
    out.meadow = valueNoise(x / 260 + 3.1, z / 260 - 7.7) * 0.7 + valueNoise(x / 90, z / 90) * 0.3;
    out.tussock = smooth(0.58, 0.75, valueNoise(x / 60 - 11, z / 60 + 4)) * open;
    out.gorse = low && h > 6 && h < 150 && biome !== 'coast'
      ? smooth(0.56, 0.68, valueNoise(x / 70 + 40, z / 70 + 11) * 0.8 + valueNoise(x / 18, z / 18) * 0.2) * smooth(0.01, 0.06, slope) * (1 - smooth(0.45, 0.6, slope)) * open
      : 0;
    out.heather = (biome === 'heath' || biome === 'highlands' || (biome === 'alpine' && h < 200)) && h > 40
      ? smooth(0.42, 0.58, valueNoise(x / 110 - 5, z / 110 + 23)) * open * (1 - smooth(0.5, 0.7, slope))
      : 0;
    out.rush = 0;
    if (h < 90 && slope < 0.15 && open > 0) {
      const rn = smooth(0.5, 0.66, valueNoise(x / 45 + 70, z / 45 - 30));
      if (rn > 0) {
        const damp = biome === 'wetlands' ? 1 : Math.max(1 - smooth(25, 140, riverDistanceAt(x, z)), nearLake(x, z) ? 0.8 : 0);
        out.rush = rn * Math.max(damp, 0.35 * (1 - smooth(0.01, 0.04, slope))) * (1 - smooth(0.06, 0.15, slope)) * open;
      }
    }
    // Bracken creeps out from the wood edges and up the hillsides.
    const edge = smooth(0.0, 0.08, wood) * (1 - smooth(0.25, 0.5, wood));
    out.bracken = low && h > 10 ? Math.max(edge * 0.9, smooth(0.62, 0.74, valueNoise(x / 85 - 60, z / 85 + 2)) * smooth(0.06, 0.16, slope)) * smooth(0.55, 0.75, valueNoise(x / 30 + 9, z / 30 + 9) + 0.4) : 0;
    out.edge = edge;
    out.open = open;
    return out;
  }

  // ── Ponds and bog pools in the land's own hollows ───────────────
  const ponds = [];
  const D8 = [[30, 0], [-30, 0], [0, 30], [0, -30], [21, 21], [-21, 21], [21, -21], [-21, -21]];
  const ANG = 24;
  for (let z = -5600; z < 5600; z += 45) {
    for (let x = -5600; x < 4300; x += 45) {
      const h = height(x, z);
      if (h < 2 || h > 150) continue;
      let lower = true;
      for (const [dx, dz] of D8) if (height(x + dx, z + dz) < h + 0.15) { lower = false; break; }
      if (!lower) continue;
      // Walk down into the bottom of the hollow.
      let bx = x, bz = z, bh = h;
      for (let k = 0; k < 12; k++) {
        let best = null;
        for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) { const v = height(bx + dx, bz + dz); if (v < bh - 0.005) { bh = v; best = [bx + dx, bz + dz]; } }
        if (!best) break;
        [bx, bz] = best;
      }
      if (coastU(x, z) > -150 || riverDistanceAt(bx, bz) < 70 || nearLake(bx, bz)) continue;
      const biome = biomeAt(bx, bz);
      if (biome === 'coast') continue;
      const st = standsAt(bx, bz);
      if (Math.max(st.conifer, st.broadleaf) > 0.35) continue;
      // The lowest point of the rim sets how full it can be.
      let rim = Infinity;
      for (let k = 0; k < 16; k++) {
        const a = k / 16 * PI2;
        let m = -1e9;
        for (let r = 4; r <= 52; r += 4) m = Math.max(m, height(bx + Math.cos(a) * r, bz + Math.sin(a) * r));
        rim = Math.min(rim, m);
      }
      const depth = Math.min(rim - bh - 0.2, 1.6);
      if (depth < 0.35) continue;
      const level = bh + depth;
      const r = new Float32Array(ANG);
      let rMax = 0, rMin = 1e9;
      for (let k = 0; k < ANG; k++) {
        const a = k / ANG * PI2;
        let d = 1.5;
        while (d < 55 && height(bx + Math.cos(a) * d, bz + Math.sin(a) * d) < level) d += 1.5;
        r[k] = d; rMax = Math.max(rMax, d); rMin = Math.min(rMin, d);
      }
      if (rMax >= 55 || rMin < 4) continue;
      if (ponds.some(p => Math.hypot(p.x - bx, p.z - bz) < p.rMax + rMax + 20)) continue;
      ponds.push({ x: bx, z: bz, level, depth, r, rMax, bog: biome === 'heath' || biome === 'highlands' || biome === 'wetlands' || h > 70 });
    }
  }
  const pondGrid = new Map();
  const PC = 200;
  for (const p of ponds) {
    for (let gx = Math.floor((p.x - p.rMax - 12) / PC); gx <= Math.floor((p.x + p.rMax + 12) / PC); gx++) {
      for (let gz = Math.floor((p.z - p.rMax - 12) / PC); gz <= Math.floor((p.z + p.rMax + 12) / PC); gz++) {
        const key = gx * 4096 + gz;
        if (!pondGrid.has(key)) pondGrid.set(key, []);
        pondGrid.get(key).push(p);
      }
    }
  }
  /** The pond near a point (within `pad` metres of its edge): { pond, e } with e the distance past the edge (negative inside). */
  function pondNear(x, z, pad = 0) {
    const list = pondGrid.get(Math.floor(x / PC) * 4096 + Math.floor(z / PC));
    if (!list) return null;
    for (const p of list) {
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
      if (d > p.rMax + pad) continue;
      const f = ((Math.atan2(dz, dx) / PI2) % 1 + 1) % 1 * ANG, i = Math.floor(f) % ANG, t = f - Math.floor(f);
      const edge = lerp(p.r[i], p.r[(i + 1) % ANG], t);
      if (d < edge + pad) return { pond: p, e: d - edge };
    }
    return null;
  }

  // ── Ground colours (linear RGB) ─────────────────────────────────
  const lin = hex => [16, 8, 0].map(sh => { const v = ((hex >> sh) & 255) / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  const C = {
    lush: lin(0x4f6a36), grazed: lin(0x7d8a58), tussock: lin(0x7a7448),
    gorse: lin(0x34422a), heather: lin(0x5e4a48), rush: lin(0x4a5634),
    bracken: lin(0x7a6a3c), bog: lin(0x4a4a30), bed: lin(0x4a4636)
  };
  const mk = {};
  const mix = (c, col, t) => { if (t <= 0) return; c.r += (col[0] - c.r) * t; c.g += (col[1] - c.g) * t; c.b += (col[2] - c.b) * t; };
  /** Tint a terrain vertex colour (THREE.Color, linear) in place. */
  function tint(c, x, z, h, slope, biome) {
    if (coastU(x, z) > -40 || biome === 'alpine' && h > 200) return;
    masks(x, z, h, slope, biome, mk);
    const grassy = (biome === 'temperate' || biome === 'highlands' || biome === 'heath') ? mk.open : 0.4 * mk.open;
    // Grazed lawn and lush grass in broad swathes, tussocks in between.
    const m = mk.meadow;
    if (m > 0.5) mix(c, C.grazed, (m - 0.5) * 0.9 * grassy); else mix(c, C.lush, (0.5 - m) * 0.9 * grassy);
    mix(c, C.tussock, mk.tussock * 0.35 * grassy);
    mix(c, C.bracken, mk.bracken * 0.55);
    mix(c, C.heather, mk.heather * 0.55);
    mix(c, C.rush, mk.rush * 0.6);
    mix(c, C.gorse, mk.gorse * 0.75);
    const pn = pondNear(x, z, 14);
    if (pn) {
      if (pn.e < 0) mix(c, C.bed, 0.85);
      else mix(c, C.bog, 0.7 * (1 - smooth(1, 14, pn.e)));
    }
  }
  /** Grass density multiplier for the dense grass field. */
  function grassFactor(x, z) {
    const pn = pondNear(x, z, 3);
    if (pn && pn.e < 1.5) return 0;
    return 1;
  }

  return { masks, ponds, pondNear, tint, grassFactor };
}

// ── Building ─────────────────────────────────────────────────────

function mergeGeos(THREE, geos) {
  let nv = 0, ni = 0;
  for (const g of geos) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let v = 0, k = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, v * 3);
    nor.set(g.attributes.normal.array, v * 3);
    if (g.attributes.color) col.set(g.attributes.color.array, v * 3); else col.fill(1, v * 3, (v + g.attributes.position.count) * 3);
    for (let i = 0; i < g.index.count; i++) idx[k++] = g.index.array[i] + v;
    v += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

// Icosphere with shared vertices (three's polyhedra are unindexed, which
// would shade every face flat).
function icoSphere(THREE, detail) {
  const src = new THREE.IcosahedronGeometry(1, detail).attributes.position;
  const map = new Map(), pos = [], idx = [];
  for (let i = 0; i < src.count; i++) {
    const x = src.getX(i), y = src.getY(i), z = src.getZ(i);
    const key = Math.round(x * 1e4) + ',' + Math.round(y * 1e4) + ',' + Math.round(z * 1e4);
    let k = map.get(key);
    if (k === undefined) { k = pos.length / 3; map.set(key, k); pos.push(x, y, z); }
    idx.push(k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

// A rounded, weathered block: granite "pillow" or a boulder.
// `boxy` (0..1) squares it off towards a jointed granite block.
function rockGeometry(THREE, seed, detail = 2, boxy = 0) {
  const g = icoSphere(THREE, detail);
  const p = g.attributes.position;
  const r = rng(seed);
  const o1 = [r() * 10, r() * 10, r() * 10], o2 = [r() * 10, r() * 10, r() * 10];
  const flat = 0.55 + r() * 0.3;
  const ex = 1 - 0.6 * boxy;
  const sq = v => Math.sign(v) * Math.pow(Math.abs(v), ex);
  for (let i = 0; i < p.count; i++) {
    let x = sq(p.getX(i)), y = sq(p.getY(i)), z = sq(p.getZ(i));
    const n = 1 + 0.16 * Math.sin(x * 2.3 + o1[0]) * Math.sin(y * 2.9 + o1[1]) * Math.sin(z * 2.1 + o1[2])
      + 0.06 * Math.sin(x * 7.1 + o2[0]) * Math.sin(y * 6.3 + o2[1]) * Math.sin(z * 7.7 + o2[2]);
    x *= n; y *= n; z *= n;
    // Flattened top and bottom, as weathered granite splits.
    y = Math.sign(y) * Math.min(Math.abs(y), flat + 0.15 * Math.abs(y));
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  const nrm = g.attributes.normal;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), up = nrm.getY(i);
    let c = 0.3 + 0.06 * Math.sin(x * 5 + z * 3 + seed);
    let rr = c, gg = c, bb = c * 0.96;
    // Lichen: pale grey-green and yellow on the upper faces, in patches.
    const lich = Math.max(0, Math.sin(x * 4.1 + seed) * Math.sin(z * 3.7 - seed) * Math.sin(y * 3.3 + 1)) * Math.max(0, up);
    if (lich > 0.15) { const t = Math.min(1, (lich - 0.15) * 3); rr = lerp(rr, 0.42, t); gg = lerp(gg, 0.43, t); bb = lerp(bb, 0.3, t); }
    // Darker and greener near the ground (moss, damp).
    const base = smooth(-0.2, -0.8, y);
    rr *= 1 - 0.4 * base; gg *= 1 - 0.25 * base; bb *= 1 - 0.45 * base;
    col[i * 3] = rr; col[i * 3 + 1] = gg; col[i * 3 + 2] = bb;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function stoneTexture(THREE) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#2a2925'; g.fillRect(0, 0, 256, 128);
  const r = rng(0x5707e);
  for (let row = 0; row < 6; row++) {
    let x = -r() * 30;
    const y = row * 22 + 2;
    while (x < 256) {
      const w = 18 + r() * 34, h = 14 + r() * 8;
      const v = 95 + r() * 70, warm = r() * 14;
      g.fillStyle = `rgb(${v + warm},${v + warm * 0.6},${v - 4})`;
      g.beginPath();
      g.ellipse(x + w / 2, y + h / 2 + (r() - 0.5) * 3, w / 2, h / 2, (r() - 0.5) * 0.25, 0, PI2);
      g.fill();
      // Lichen spots.
      if (r() < 0.5) { g.fillStyle = r() < 0.5 ? 'rgba(190,190,140,0.7)' : 'rgba(210,215,200,0.6)'; g.beginPath(); g.arc(x + r() * w, y + r() * h, 2 + r() * 4, 0, PI2); g.fill(); }
      x += w + 2 + r() * 3;
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Snow lying on the upper faces of rock and walls above the snowline.
function addSnowCap(material, snowLine, key) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev.call(material, shader, renderer);
    shader.uniforms.uCsSnowLine = snowLine;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCsWorld;\nvarying float vCsUp;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
  {
    mat4 csM = modelMatrix;
    #ifdef USE_INSTANCING
      csM = modelMatrix * instanceMatrix;
    #endif
    vCsWorld = (csM * vec4(transformed, 1.0)).xyz;
    vCsUp = normalize(mat3(csM) * objectNormal).y;
  }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uCsSnowLine;\nvarying vec3 vCsWorld;\nvarying float vCsUp;')
      .replace('#include <map_fragment>', `#include <map_fragment>
  {
    float line = uCsSnowLine + 22.0 * sin(vCsWorld.x * 0.0041) * cos(vCsWorld.z * 0.0053) + 10.0 * sin(vCsWorld.x * 0.023 + vCsWorld.z * 0.019);
    float s = smoothstep(line, line + 16.0, vCsWorld.y) * smoothstep(0.45, 0.8, vCsUp);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.9), s * 0.9);
  }`);
  };
  material.customProgramCacheKey = () => 'snowcap:' + key;
}

/**
 * @param {typeof import('three')} THREE
 * @param {object} o
 */
export function createCountryside(THREE, o) {
  const { scene, plan, heightAt, biomeAt, riverDistanceAt, standsAt, nearLake, coastU, addCollider, isMobile, seasons } = o;
  const avoid = o.avoid || [];
  const nearAvoid = (x, z, pad = 0) => avoid.some(a => Math.hypot(a.x - x, a.z - z) < a.r + pad);
  const slopeAt = (x, z) => {
    const gx = (heightAt(x + 2, z) - heightAt(x - 2, z)) / 4, gz = (heightAt(x, z + 2) - heightAt(x, z - 2)) / 4;
    return 1 - 1 / Math.sqrt(1 + gx * gx + gz * gz);
  };
  const dry = (x, z, pad = 0) => coastU(x, z) < -60 && riverDistanceAt(x, z) > 18 + pad && !nearLake(x, z) && !plan.pondNear(x, z, 3 + pad);
  const wooded = (x, z) => { const s = standsAt(x, z); return Math.max(s.conifer, s.broadleaf); };
  const group = new THREE.Group();
  group.name = 'countryside';
  const dummy = new THREE.Object3D();
  const counts = {};
  const snowLine = seasons.uniforms.uSnowLine;

  // ── Rock ────────────────────────────────────────────────────────
  const ROCK_VARIANTS = 4;
  const rockGeos = [];
  // Two squared-off granite blocks (for tors) and two rounded boulders.
  for (let v = 0; v < ROCK_VARIANTS; v++) rockGeos.push(rockGeometry(THREE, 0x70c + v * 977, 2, v < 2 ? 0.85 : 0.25));
  const smallRockGeo = rockGeometry(THREE, 0x51a7e, 1);
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 });
  addSnowCap(rockMat, snowLine, 'rock');
  const rocks = Array.from({ length: ROCK_VARIANTS }, () => []);   // [x, y, z, sx, sy, sz, ry, rx, rz, tint]
  const stones = [];
  // Granite, gritstone and darker schist in broad regions.
  const rockTint = (x, z) => {
    const n = valueNoise(x / 1800 + 4, z / 1800 - 2);
    return n < 0.4 ? [1.05, 1.0, 0.92] : n < 0.65 ? [1.15, 1.02, 0.84] : [0.85, 0.88, 0.9];
  };
  function addRock(x, y, z, sx, sy, sz, ry, k, tilt = 0.15, block = false) {
    const v = (block ? 0 : 2) + (hash2(Math.round(x * 3), Math.round(z * 3)) < 0.5 ? 0 : 1);
    const t = rockTint(x, z), s = 0.85 + 0.3 * hash2(Math.round(x), Math.round(z * 7));
    rocks[v].push([x, y, z, sx, sy, sz, ry, (hash2(k, 3) - 0.5) * tilt, (hash2(k, 4) - 0.5) * tilt, t[0] * s, t[1] * s, t[2] * s]);
  }

  // Tors: on the tops of hills that stand clear of their surroundings.
  const tors = [];
  {
    const STEP = 120, cand = [];
    for (let z = -5500; z <= 5500; z += STEP) {
      for (let x = -5500; x <= 4300; x += STEP) {
        const jx = x + (hash2(x, z) - 0.5) * 60, jz = z + (hash2(z, x) - 0.5) * 60;
        const h = heightAt(jx, jz);
        if (h < 12) continue;
        let top = true, ring = 0;
        for (let k = 0; k < 8; k++) {
          const a = k / 8 * PI2;
          if (heightAt(jx + Math.cos(a) * 45, jz + Math.sin(a) * 45) > h + 0.5) { top = false; break; }
          ring += heightAt(jx + Math.cos(a) * 220, jz + Math.sin(a) * 220);
        }
        if (!top) continue;
        const prom = h - ring / 8;
        if (prom < 5) continue;
        const b = biomeAt(jx, jz);
        if (b === 'coast' || b === 'wetlands' || wooded(jx, jz) > 0.3 || !dry(jx, jz, 20) || nearAvoid(jx, jz, 40)) continue;
        cand.push({ x: jx, z: jz, h, prom });
      }
    }
    cand.sort((a, b) => b.prom - a.prom);
    for (const c of cand) {
      if (tors.length >= (isMobile ? 70 : 110)) break;
      if (tors.some(t => Math.hypot(t.x - c.x, t.z - c.z) < 300)) continue;
      tors.push(c);
    }
    tors.forEach((t, ti) => {
      const R = rng(0x7042 + ti * 131);
      const stacks = 2 + Math.floor(R() * 4);
      const spread = 8 + R() * 10, axis = R() * PI2;
      for (let s = 0; s < stacks; s++) {
        // Stacks strung out along the ridge, like a tor's grain.
        const along = (s - (stacks - 1) / 2) * spread * (0.8 + R() * 0.4);
        const sx = t.x + Math.cos(axis) * along + (R() - 0.5) * 5, sz = t.z + Math.sin(axis) * along + (R() - 0.5) * 5;
        let y = heightAt(sx, sz) - 0.8;
        const layers = 2 + Math.floor(R() * (t.prom > 25 ? 4 : 3));
        let w = 5 + R() * 5;
        const ry = axis + (R() - 0.5) * 0.4;
        for (let l = 0; l < layers; l++) {
          const hgt = 0.9 + R() * 1.1;
          addRock(sx + (R() - 0.5) * w * 0.25, y + hgt * 0.8, sz + (R() - 0.5) * w * 0.25, w * (0.55 + R() * 0.2), hgt, w * (0.4 + R() * 0.2), ry + (R() - 0.5) * 0.25, ti * 50 + s * 7 + l, 0.08, true);
          y += hgt * 1.55;
          w *= 0.74 + R() * 0.14;
        }
        addCollider(sx, sz, 4.2, 'rock');
      }
      // Clitter: boulders strewn down the slopes below.
      const nb = 18 + Math.floor(R() * 30);
      for (let k = 0; k < nb; k++) {
        const a = R() * PI2, d = 18 + Math.pow(R(), 0.7) * 110;
        const bx = t.x + Math.cos(a) * d, bz = t.z + Math.sin(a) * d;
        if (!dry(bx, bz) || wooded(bx, bz) > 0.5) continue;
        const s = (0.5 + Math.pow(R(), 2) * 2.2) * (1 - d / 200);
        addRock(bx, heightAt(bx, bz) + s * 0.2, bz, s * (1 + R() * 0.5), s * (0.55 + R() * 0.3), s * (0.8 + R() * 0.4), R() * PI2, ti * 50 + 30 + k, 0.5);
        if (s > 0.8) addCollider(bx, bz, s * 0.9, 'rock');
      }
    });
  }

  // Erratics: lone boulders out in the grass, sometimes two or three together.
  {
    const R = rng(0xe5a71c);
    let placed = 0;
    for (let k = 0; k < 2600 && placed < (isMobile ? 380 : 620); k++) {
      const x = -5500 + R() * 9800, z = -5500 + R() * 11000;
      const b = biomeAt(x, z);
      if (b === 'coast' || b === 'alpine' || b === 'wetlands') continue;
      if (!dry(x, z, 6) || wooded(x, z) > 0.15 || nearAvoid(x, z, 15) || slopeAt(x, z) > 0.25) continue;
      const n = R() < 0.25 ? 2 + Math.floor(R() * 2) : 1;
      for (let j = 0; j < n; j++) {
        const bx = x + (j ? (R() - 0.5) * 9 : 0), bz = z + (j ? (R() - 0.5) * 9 : 0);
        const s = (j ? 0.6 : 1.2) + R() * (j ? 1 : 2.4);
        addRock(bx, heightAt(bx, bz) + s * 0.15, bz, s * (1.1 + R() * 0.4), s * (0.7 + R() * 0.3), s * (0.8 + R() * 0.3), R() * PI2, 9000 + k * 4 + j, 0.4);
        addCollider(bx, bz, s * 1.0, 'rock');
      }
      placed++;
    }
    counts.erratics = placed;
  }

  // Scree: fans of broken stone below steep ground in the hills.
  {
    const R = rng(0x5c4ee);
    const MAX = isMobile ? 4000 : 9000;
    for (let z = -5600; z <= 5600 && stones.length < MAX; z += 36) {
      for (let x = -5600; x <= 4200 && stones.length < MAX; x += 36) {
        const h = heightAt(x, z);
        if (h < 60) continue;
        const sl = slopeAt(x, z);
        if (sl < 0.32 || hash2(x * 3, z) > 0.5) continue;
        // Downhill.
        const gx = heightAt(x + 3, z) - heightAt(x - 3, z), gz = heightAt(x, z + 3) - heightAt(x, z - 3);
        const gl = Math.hypot(gx, gz) || 1, dx = -gx / gl, dz = -gz / gl;
        const n = 6 + Math.floor(R() * 10);
        for (let k = 0; k < n; k++) {
          const d = 4 + R() * 26, lat = (R() - 0.5) * (6 + d * 0.8);
          const sx = x + dx * d - dz * lat, sz = z + dz * d + dx * lat;
          if (!dry(sx, sz) || wooded(sx, sz) > 0.4) continue;
          const s = 0.25 + Math.pow(R(), 2) * (0.6 + d * 0.03);
          stones.push([sx, heightAt(sx, sz) + s * 0.15, sz, s * (1 + R() * 0.6), s * (0.5 + R() * 0.3), s * (0.8 + R() * 0.4), R() * PI2, R() - 0.5, R() - 0.5]);
        }
      }
    }
  }

  // ── Old field systems: drystone walls and hawthorn hedges ───────
  const wallGeoParts = [];
  const hedgeBlobs = [];   // [x, y, z, sx, sy, sz, ry]
  const fallen = [];
  const fields = [];
  {
    const cand = [];
    for (let z = -5400; z <= 5400; z += 300) {
      for (let x = -5400; x <= 4000; x += 300) {
        const h = heightAt(x, z);
        if (h < 3 || h > 120 || coastU(x, z) > -500) continue;
        const b = biomeAt(x, z);
        if (b !== 'temperate' && b !== 'highlands' && b !== 'heath') continue;
        if (wooded(x, z) > 0.25 || riverDistanceAt(x, z) < 90 || nearLake(x, z) || nearAvoid(x, z, 250)) continue;
        let rough = 0;
        for (const [dx, dz] of [[200, 0], [-200, 0], [0, 200], [0, -200]]) rough += Math.abs(heightAt(x + dx, z + dz) - h);
        if (rough > 90) continue;
        cand.push({ x, z, h, score: hash2(x, z) - rough / 200 });
      }
    }
    cand.sort((a, b) => b.score - a.score);
    for (const c of cand) {
      if (fields.length >= 9) break;
      if (fields.some(f => Math.hypot(f.x - c.x, f.z - c.z) < 1700)) continue;
      fields.push({ ...c, R: 420 + hash2(c.z, c.x) * 300, walls: c.h > 25 || biomeAt(c.x, c.z) !== 'temperate' || hash2(c.x + 7, c.z) < 0.35, angle: hash2(c.x + 1, c.z) * Math.PI });
    }
    const stoneTex = stoneTexture(THREE);
    fields.forEach((f, fi) => {
      const R = rng(0xf1e1d + fi * 7919);
      const cell = 120 + R() * 55;
      const ca = Math.cos(f.angle), sa = Math.sin(f.angle);
      const n = Math.ceil(f.R / cell) + 1;
      const node = (i, j) => {
        const u = i * cell + (hash2(i * 7 + fi, j * 13) - 0.5) * cell * 0.4, v = j * cell + (hash2(j * 11 + fi, i * 5) - 0.5) * cell * 0.4;
        return [f.x + u * ca - v * sa, f.z + u * sa + v * ca];
      };
      for (let i = -n; i <= n; i++) {
        for (let j = -n; j <= n; j++) {
          for (const [di, dj] of [[1, 0], [0, 1]]) {
            const A = node(i, j), B = node(i + di, j + dj);
            const mx = (A[0] + B[0]) / 2, mz = (A[1] + B[1]) / 2;
            const dc = Math.hypot(mx - f.x, mz - f.z);
            if (dc > f.R * (0.7 + 0.4 * hash2(i * 3 + di, j * 5 + dj + fi))) continue;
            if (hash2(i * 31 + di + fi, j * 17 + dj) < 0.14) continue;   // fields thrown together
            const wall = f.walls ? hash2(i + 99, j + fi) > 0.15 : hash2(i + 99, j + fi) < 0.22;
            buildBoundary(A, B, wall, fi * 10000 + (i + 50) * 100 + (j + 50) + di * 7, R);
          }
        }
      }
    });

    function buildBoundary(A, B, wall, key, R) {
      const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
      const tx = (B[0] - A[0]) / len, tz = (B[1] - A[1]) / len, nx = -tz, nz = tx;
      const step = wall ? 2 : 1.7;
      const N = Math.max(2, Math.ceil(len / step));
      const gate = R() < 0.45 ? 0.08 + R() * 0.84 : -1;
      let run = [];
      const flush = () => {
        if (run.length >= 2 && wall) wallGeoParts.push(wallStrip(run, key));
        run = [];
      };
      for (let k = 0; k <= N; k++) {
        const s = k / N;
        const wig = (valueNoise(key * 0.37 + s * len / 40, 1.3) - 0.5) * 3;
        const x = A[0] + tx * s * len + nx * wig, z = A[1] + tz * s * len + nz * wig;
        const ok = dry(x, z, wall ? 2 : 4) && wooded(x, z) < 0.5 && slopeAt(x, z) < 0.35 && !nearAvoid(x, z, 6);
        const inGate = gate >= 0 && Math.abs(s - gate) * len < 2.2;
        if (!ok || inGate) { flush(); continue; }
        const cond = valueNoise(key * 0.71 + s * len / 26, 7.7);
        if (wall) {
          const tumbled = cond < 0.38;
          if (cond < 0.14) { flush(); if (R() < 0.6) fallenStones(x, z, nx, nz, R); continue; }
          const hgt = tumbled ? 0.3 + cond * 0.8 : 0.95 + (cond - 0.38) * 0.6;
          run.push({ x, z, h: hgt, nx, nz, s: s * len });
          if (tumbled && R() < 0.3) fallenStones(x, z, nx, nz, R);
          if (hgt > 0.6 && k % 1 === 0) addCollider(x, z, 0.6);
        } else {
          if (cond < 0.16) continue;   // a gap in the hedge
          const tall = cond > 0.82 && R() < 0.35;   // a thorn grown into a tree
          const sy = tall ? 4 + R() * 2.5 : 1.4 + cond * 1.3 + R() * 0.4;
          hedgeBlobs.push([x + nx * (R() - 0.5) * 0.6, heightAt(x, z) - 0.2, z + nz * (R() - 0.5) * 0.6, (1.1 + R() * 0.5) * (tall ? 1.8 : 1), sy, 1.3 + R() * 0.5, Math.atan2(tx, tz) + (R() - 0.5) * 0.5]);
          addCollider(x, z, tall ? 1.2 : 0.9);
        }
      }
      flush();
    }
    function fallenStones(x, z, nx, nz, R) {
      const n = 2 + Math.floor(R() * 4);
      for (let k = 0; k < n; k++) {
        const side = R() < 0.5 ? -1 : 1, d = 0.6 + R() * 1.8;
        const sx = x + nx * side * d + (R() - 0.5), sz = z + nz * side * d + (R() - 0.5);
        const s = 0.18 + R() * 0.22;
        fallen.push([sx, heightAt(sx, sz) + s * 0.2, sz, s * 1.4, s * 0.7, s, R() * PI2, R() - 0.5, R() - 0.5]);
      }
    }
    // A wall as one extruded strip: battered sides, a rough coped top.
    function wallStrip(run, key) {
      const pos = [], uv = [], col = [], idx = [];
      const PROFILE = [[-0.5, -0.15], [-0.42, 0.5], [-0.24, 1], [0, 1.08], [0.24, 1], [0.42, 0.5], [0.5, -0.15]];
      const P = PROFILE.length;
      const n = run.length;
      const heightOf = i => run[i].h * (n >= 4 && (i === 0 || i === n - 1) ? 0.35 : n >= 4 && (i === 1 || i === n - 2) ? 0.75 : 1);
      run.forEach((p0, i) => {
        // Each length of wall slumps down at its ends, as tumbled walls do.
        const p = { ...p0, h: heightOf(i) };
        const y0 = heightAt(p.x, p.z);
        const w = 0.75 + 0.35 * p.h;
        const bump = (valueNoise(p.s * 0.9 + key, 3.3) - 0.5) * 0.18;
        for (let k = 0; k < P; k++) {
          const [px, py] = PROFILE[k];
          const top = py > 0.9;
          // The foot goes well into the ground, so it never shows a gap on a slope.
          const hh = py < 0 ? -0.5 : py * p.h + (top ? bump : 0);
          pos.push(p.x + p.nx * px * w, y0 + hh, p.z + p.nz * px * w);
          uv.push(p.s / 1.5, (py < 0 ? 0 : hh + Math.abs(px) * 0.4) / 0.55);
          const shade = 0.85 + 0.15 * hash2(i + key, k) - (py < 0.3 ? 0.18 : 0);
          // Moss on the north-facing side and along the foot.
          const north = px * p.nz < 0 ? 0.15 : 0;
          col.push(shade * (1 - north * 0.5), shade * (1 - north * 0.1), shade * (1 - north * 0.6));
        }
        if (i > 0) {
          const a = (i - 1) * P, b = i * P;
          for (let k = 0; k < P - 1; k++) idx.push(a + k, b + k, a + k + 1, a + k + 1, b + k, b + k + 1);
        }
      });
      // Close both ends, so the wall is never seen as a hollow shell.
      for (const i of [0, n - 1]) {
        const p = run[i], c = pos.length / 3;
        pos.push(p.x, heightAt(p.x, p.z) + 0.3 * heightOf(i), p.z);
        uv.push(p.s / 1.5 + 0.3, 0.6);
        col.push(0.8, 0.8, 0.8);
        for (let k = 0; k < P - 1; k++) idx.push(c, i * P + k, i * P + k + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      return g;
    }
    // Merge the walls into a few region meshes.
    if (wallGeoParts.length) {
      const wallMat = new THREE.MeshStandardMaterial({ map: stoneTex, vertexColors: true, roughness: 0.97, side: THREE.DoubleSide });
      addSnowCap(wallMat, snowLine, 'wall');
      const byCell = new Map();
      for (const g of wallGeoParts) {
        const p = g.attributes.position;
        const key = Math.floor(p.getX(0) / 900) + ',' + Math.floor(p.getZ(0) / 900);
        if (!byCell.has(key)) byCell.set(key, []);
        byCell.get(key).push(g);
      }
      for (const list of byCell.values()) {
        let nv = 0, ni = 0;
        for (const g of list) { nv += g.attributes.position.count; ni += g.index.count; }
        const pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3), idx = new Uint32Array(ni);
        let v = 0, k = 0;
        for (const g of list) {
          pos.set(g.attributes.position.array, v * 3); uv.set(g.attributes.uv.array, v * 2); col.set(g.attributes.color.array, v * 3);
          for (let i = 0; i < g.index.count; i++) idx[k++] = g.index.array[i] + v;
          v += g.attributes.position.count;
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        g.setIndex(new THREE.BufferAttribute(idx, 1));
        g.computeVertexNormals();
        g.computeBoundingSphere();
        const m = new THREE.Mesh(g, wallMat);
        m.castShadow = !isMobile; m.receiveShadow = true;
        m.userData.drawDistance = isMobile ? 900 : 1600;
        m.userData.centre = [g.boundingSphere.center.x, g.boundingSphere.center.z, g.boundingSphere.radius];
        m.userData.settled = true;
        group.add(m);
      }
      counts.wallMetres = Math.round(wallGeoParts.reduce((s, g) => s + g.attributes.position.count / 7 * 2, 0));
    }
  }

  // ── Instanced rock ──────────────────────────────────────────────
  const instanced = [];   // meshes to chunk
  function instancedFrom(geo, material, list, opts = {}) {
    if (!list.length) return null;
    const m = new THREE.InstancedMesh(geo, material, list.length);
    const colour = list[0].length >= 12;
    if (colour) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
    list.forEach((r, i) => {
      dummy.position.set(r[0], r[1], r[2]);
      dummy.scale.set(r[3], r[4], r[5]);
      dummy.rotation.set(r[7] || 0, r[6], r[8] || 0);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      if (colour) m.instanceColor.setXYZ(i, r[9], r[10], r[11]);
    });
    m.instanceMatrix.needsUpdate = true;
    m.castShadow = opts.shadow ?? !isMobile;
    m.receiveShadow = true;
    m.userData.drawDistance = opts.draw;
    m.userData.cellSize = opts.cell || 700;
    m.userData.settled = true;
    group.add(m);
    instanced.push(m);
    return m;
  }
  rocks.forEach((list, v) => instancedFrom(rockGeos[v], rockMat, list, { draw: isMobile ? 1800 : 3200, cell: 900 }));
  instancedFrom(smallRockGeo, rockMat, stones, { draw: isMobile ? 350 : 600, shadow: false });
  instancedFrom(smallRockGeo, rockMat, fallen, { draw: isMobile ? 250 : 450, shadow: false });
  counts.tors = tors.length;
  counts.rocks = rocks.reduce((s, l) => s + l.length, 0);
  counts.scree = stones.length;
  counts.fields = fields.length;

  // ── Hedges ──────────────────────────────────────────────────────
  const hedgeUniforms = { uBlossom: { value: 0 }, uHaws: { value: 0 } };
  if (hedgeBlobs.length) {
    const g = icoSphere(THREE, 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = 1 + 0.18 * Math.sin(x * 6.1 + y * 3.3) * Math.sin(z * 5.7 - y * 2.1) + 0.12 * Math.sin(x * 13 + z * 11 + y * 9);
      p.setXYZ(i, x * n, (y * n + 1) * 0.5 + 0.0, z * n);   // base at y = 0
    }
    g.computeVertexNormals();
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), x = p.getX(i), z = p.getZ(i);
      // Darker in the hollows and underneath.
      const ao = 0.55 + 0.45 * smooth(0, 0.9, y) * (0.75 + 0.25 * Math.sin(x * 9 + z * 7));
      col[i * 3] = 0.07 * ao; col[i * 3 + 1] = 0.12 * ao; col[i * 3 + 2] = 0.035 * ao;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const hedgeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    hedgeMat.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, hedgeUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHedgeLocal;\nvarying float vHedgeUp;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHedgeLocal = position;\nvHedgeUp = normal.y;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uBlossom;\nuniform float uHaws;\nvarying vec3 vHedgeLocal;\nvarying float vHedgeUp;')
        .replace('#include <color_fragment>', `#include <color_fragment>
  {
    // May blossom on the outside of the hedge; red haws in autumn.
    vec3 q = floor(vHedgeLocal * 14.0);
    float h = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float out1 = smoothstep(-0.2, 0.6, vHedgeUp);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.48, 0.44), step(1.0 - uBlossom * 0.22, h) * out1);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.35, 0.03, 0.02), step(1.0 - uHaws * 0.18, fract(h * 7.31)) * out1);
  }`);
    };
    hedgeMat.customProgramCacheKey = () => 'hedge';
    seasons.apply(hedgeMat, 'plant');
    const hedges = instancedFrom(g, hedgeMat, hedgeBlobs, { draw: isMobile ? 900 : 1700, cell: 700 });
    counts.hedgeBlobs = hedgeBlobs.length;
  }

  // ── Plants: gorse, rushes, bracken, thistles, foxgloves, cotton grass ──
  const plantUniforms = { uGorseBloom: { value: 0 }, uFoxglove: { value: 0 }, uThistle: { value: 0 }, uCotton: { value: 0 } };
  function bloomMaterial(base, flowerColour, uniform, density, key) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
    m.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, plantUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aFlower;\nvarying float vFlower;\nvarying vec3 vPlantLocal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlower = aFlower;\nvPlantLocal = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float ${uniform};\nvarying float vFlower;\nvarying vec3 vPlantLocal;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 q = floor(vPlantLocal * ${density.toFixed(1)});
    float h = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float f = vFlower * step(1.0 - ${uniform}, h);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${flowerColour.join(',')}), f);
  }`);
    };
    m.customProgramCacheKey = () => 'bloom:' + key;
    return m;
  }
  // Gorse: a dense, spiky dark-green mound.
  const gorseGeo = (() => {
    const parts = [];
    for (let k = 0; k < 3; k++) {
      const g = icoSphere(THREE, 2);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const n = 1 + 0.22 * Math.sin(x * 17 + k) * Math.sin(y * 19) * Math.sin(z * 15 - k) + 0.1 * Math.sin(x * 5 + z * 4 + k);
        p.setXYZ(i, x * n * 0.55 + (k - 1) * 0.45, Math.max(0, y * n * 0.5 + 0.42) * (0.9 + 0.2 * k % 2), z * n * 0.5 + (k === 1 ? 0.3 : -0.1));
      }
      g.computeVertexNormals();
      const col = new Float32Array(p.count * 3), fl = new Float32Array(p.count);
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i), ao = 0.5 + 0.5 * smooth(0, 0.8, y);
        col[i * 3] = 0.045 * ao; col[i * 3 + 1] = 0.08 * ao; col[i * 3 + 2] = 0.028 * ao;
        fl[i] = smooth(0.25, 0.7, y);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('aFlower', new THREE.BufferAttribute(fl, 1));
      parts.push(g);
    }
    const out = mergeGeos(THREE, parts);
    let n = 0; const fl = new Float32Array(out.attributes.position.count);
    for (const g of parts) { fl.set(g.attributes.aFlower.array, n); n += g.attributes.position.count; }
    out.setAttribute('aFlower', new THREE.BufferAttribute(fl, 1));
    return out;
  })();
  // A tuft of thin upright blades (rushes, cotton grass).
  function tuft(blades, height, colourA, colourB, headSize = 0) {
    const pos = [], col = [], fl = [], idx = [];
    for (let i = 0; i < blades; i++) {
      const a = i / blades * PI2 + i * 0.7, lean = 0.08 + (i % 3) * 0.05;
      const h = height * (0.65 + ((i * 7) % 5) * 0.09);
      const bx = Math.cos(a) * 0.06, bz = Math.sin(a) * 0.06, tx = Math.cos(a) * h * lean, tz = Math.sin(a) * h * lean;
      const w = 0.018, sx = -Math.sin(a) * w, sz = Math.cos(a) * w;
      const v = pos.length / 3;
      pos.push(bx - sx, 0, bz - sz, bx + sx, 0, bz + sz, bx + tx, h, bz + tz);
      const c = i % 2 ? colourA : colourB;
      col.push(c[0] * 0.6, c[1] * 0.6, c[2] * 0.6, c[0] * 0.6, c[1] * 0.6, c[2] * 0.6, c[0], c[1], c[2]);
      fl.push(0, 0, 0);
      idx.push(v, v + 1, v + 2);
      if (headSize && i % 2 === 0) {
        // A fluffy white head (cotton grass): a small diamond at the tip.
        const hv = pos.length / 3, hx = bx + tx, hz = bz + tz, s = headSize;
        pos.push(hx - s, h, hz, hx + s, h, hz, hx, h + s * 2.2, hz, hx, h - s * 0.6, hz);
        for (let k = 0; k < 4; k++) { col.push(colourB[0], colourB[1], colourB[2]); fl.push(1); }
        idx.push(hv, hv + 1, hv + 2, hv, hv + 3, hv + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aFlower', new THREE.Float32BufferAttribute(fl, 1));
    g.setIndex(idx);
    g.computeVertexNormals();
    // Grass-like lighting: normals up.
    const nn = g.attributes.normal;
    for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0);
    return g;
  }
  // A tall spike (foxglove) or a stem with a head (thistle).
  function spike(height, bells, colour) {
    const pos = [], col = [], fl = [], idx = [];
    const quad = (x0, y0, x1, y1, z, c, f) => {
      const v = pos.length / 3;
      for (const rot of [0, Math.PI / 2]) {
        const cs = Math.cos(rot), sn = Math.sin(rot), w = pos.length / 3;
        pos.push(x0 * cs, y0, x0 * sn, x1 * cs, y0, x1 * sn, x1 * cs, y1, x1 * sn, x0 * cs, y1, x0 * sn);
        for (let k = 0; k < 4; k++) { col.push(...c); fl.push(f); }
        idx.push(w, w + 1, w + 2, w, w + 2, w + 3);
      }
      return v;
    };
    // Leaves at the base, then the stem, then the flowers.
    quad(-0.22, 0, 0.22, 0.18, 0, [0.04, 0.08, 0.025], 0);
    quad(-0.012, 0, 0.012, height, 0, [0.05, 0.08, 0.03], 0);
    for (let b = 0; b < bells; b++) {
      // Green in bud: the flower colour is laid on in the shader, in season.
      if (bells > 1) {
        // Foxglove bells hang off alternate sides of the spike, smaller upwards.
        const y = height * (0.45 + 0.52 * b / bells), sz = 0.05 * (1 - 0.45 * b / bells), side = b % 2 ? 1 : -1;
        quad(side * 0.01, y - sz * 1.5, side * (0.01 + sz * 1.5), y, 0, colour, 1);
      } else quad(-0.05, height * 0.92 - 0.05, 0.05, height * 0.92 + 0.05, 0, colour, 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aFlower', new THREE.Float32BufferAttribute(fl, 1));
    g.setIndex(idx);
    g.computeVertexNormals();
    const nn = g.attributes.normal;
    for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0);
    return g;
  }

  const gorse = [], rushes = [], bracken = [], thistles = [], foxgloves = [], cotton = [];
  const LIM = isMobile
    ? { gorse: 6000, rush: 7000, bracken: 9000, thistle: 3000, foxglove: 1500, cotton: 2500 }
    : { gorse: 15000, rush: 16000, bracken: 22000, thistle: 7000, foxglove: 3500, cotton: 6000 };
  const mk = {};
  {
    const CELL = 22;
    for (let z = -5600; z <= 5600; z += CELL) {
      for (let x = -5600; x <= 4400; x += CELL) {
        const h0 = heightAt(x, z);
        if (h0 < -1) continue;
        const b = biomeAt(x, z);
        const sl = slopeAt(x, z);
        plan.masks(x, z, h0, sl, b, mk);
        const ci = Math.round(x / CELL), cj = Math.round(z / CELL);
        const jitter = (k, a) => (hash2(ci * 31 + k, cj * 17 + a) - 0.5) * CELL;
        const put = (list, lim, n, make) => {
          for (let k = 0; k < n; k++) {
            const px = x + jitter(k, 1), pz = z + jitter(k, 2);
            if (!dry(px, pz) || nearAvoid(px, pz, 4)) continue;
            make(px, pz, hash2(ci * 7 + k, cj * 3 + 11));
          }
        };
        if (mk.gorse > 0.3) put(gorse, LIM.gorse, Math.round(mk.gorse * 5), (px, pz, r) => {
          const s = 0.9 + r * 1.0;
          gorse.push([px, heightAt(px, pz) - 0.1, pz, s * (1 + r * 0.4), s * (0.8 + r * 0.5), s, r * 40]);
        });
        if (mk.rush > 0.35) put(rushes, LIM.rush, Math.round(mk.rush * 7), (px, pz, r) => {
          const s = 0.8 + r * 0.6;
          rushes.push([px, heightAt(px, pz) - 0.05, pz, s, s * (0.8 + r * 0.5), s, r * 40]);
        });
        if (mk.bracken > 0.35) put(bracken, LIM.bracken, Math.round(mk.bracken * 7), (px, pz, r) => {
          const s = 0.75 + r * 0.6;
          bracken.push([px, heightAt(px, pz) - 0.05, pz, s, s, s, r * 40]);
        });
        // Thistles where it is grazed short; foxgloves at the wood edges.
        if (mk.meadow > 0.55 && mk.open > 0.9 && (b === 'temperate' || b === 'highlands') && hash2(ci, cj + 5) < 0.3) put(thistles, LIM.thistle, 2, (px, pz, r) => {
          const s = 0.7 + r * 0.5;
          thistles.push([px, heightAt(px, pz) - 0.02, pz, s, s, s, r * 40]);
        });
        if (mk.edge > 0.4 && hash2(ci + 3, cj) < 0.35) put(foxgloves, LIM.foxglove, 2, (px, pz, r) => {
          const s = 0.85 + r * 0.5;
          foxgloves.push([px, heightAt(px, pz) - 0.02, pz, s, s, s, r * 40]);
        });
      }
    }
    // Around the ponds: rushes, and cotton grass round the bog pools.
    plan.ponds.forEach((p, pi) => {
      const R = rng(0x90d + pi * 37);
      const n = Math.round(p.rMax * (p.bog ? 3 : 2));
      for (let k = 0; k < n; k++) {
        const a = R() * PI2, f = ((a / PI2) * 24) % 24, i = Math.floor(f);
        const edge = lerp(p.r[i], p.r[(i + 1) % 24], f - i);
        const d = edge + (R() - 0.3) * 6;
        const px = p.x + Math.cos(a) * d, pz = p.z + Math.sin(a) * d;
        const y = heightAt(px, pz);
        if (y < p.level - 0.25) continue;
        const s = 0.8 + R() * 0.6;
        if (p.bog && R() < 0.55) cotton.push([px, y - 0.03, pz, s, s, s, R() * 40]);
        else rushes.push([px, y - 0.05, pz, s, s * 1.2, s, R() * 40, 1]);
      }
    });
  }
  // Where there are more than the budget allows, keep an even, fixed share
  // (pond-side rushes, marked with a trailing 1, are always kept).
  const thin = (list, lim) => {
    if (list.length <= lim) return list;
    const keep = lim / list.length;
    return list.filter(r => r[7] === 1 || hash2(Math.round(r[0] * 7), Math.round(r[2] * 7)) < keep);
  };
  const plantsKept = {
    gorse: thin(gorse, LIM.gorse), rushes: thin(rushes, LIM.rush), bracken: thin(bracken, LIM.bracken),
    thistles: thin(thistles, LIM.thistle), foxgloves: thin(foxgloves, LIM.foxglove), cotton: thin(cotton, LIM.cotton)
  };
  const gorseMat = bloomMaterial(null, [0.8, 0.6, 0.02], 'uGorseBloom', 24, 'gorse');
  const rushMat = bloomMaterial(null, [0.8, 0.8, 0.76], 'uCotton', 1, 'rush');
  const thistleMat = bloomMaterial(null, [0.38, 0.1, 0.4], 'uThistle', 1, 'thistle');
  const foxMat = bloomMaterial(null, [0.42, 0.07, 0.26], 'uFoxglove', 1, 'foxglove');
  for (const m of [gorseMat, rushMat, thistleMat, foxMat]) seasons.apply(m, 'plant');
  instancedFrom(gorseGeo, gorseMat, plantsKept.gorse, { draw: isMobile ? 450 : 800, cell: 500 });
  const rushGeo = tuft(16, 0.85, [0.05, 0.09, 0.02], [0.07, 0.1, 0.03]);
  const cottonGeo = tuft(12, 0.45, [0.06, 0.08, 0.03], [0.09, 0.09, 0.04], 0.035);
  instancedFrom(rushGeo, rushMat, plantsKept.rushes, { draw: isMobile ? 160 : 260, cell: 300, shadow: false });
  instancedFrom(cottonGeo, rushMat, plantsKept.cotton, { draw: isMobile ? 140 : 220, cell: 300, shadow: false });
  instancedFrom(spike(0.7, 1, [0.08, 0.1, 0.05]), thistleMat, plantsKept.thistles, { draw: isMobile ? 90 : 140, cell: 300, shadow: false });
  instancedFrom(spike(1.35, 9, [0.06, 0.09, 0.035]), foxMat, plantsKept.foxgloves, { draw: isMobile ? 120 : 200, cell: 300, shadow: false });
  if (o.frond && bracken.length) {
    instancedFrom(o.frond.geometry, o.frond.material, plantsKept.bracken, { draw: isMobile ? 160 : 260, cell: 300, shadow: false });
  }
  for (const k in plantsKept) counts[k] = plantsKept[k].length;

  // ── Ponds ───────────────────────────────────────────────────────
  if (o.waterMaterial) {
    plan.ponds.forEach(p => {
      const segs = 48, rings = 4, lv = [0, 0, 0], li = [];
      for (let r = 1; r <= rings; r++) for (let k = 0; k < segs; k++) {
        const a = k / segs * PI2, f = a / PI2 * 24, i = Math.floor(f) % 24;
        const R = (lerp(p.r[i], p.r[(i + 1) % 24], f - Math.floor(f)) + 4) * r / rings;
        lv.push(Math.cos(a) * R, -Math.sin(a) * R, 0);
      }
      const at = (r, k) => r === 0 ? 0 : 1 + (r - 1) * segs + (k % segs);
      for (let r = 0; r < rings; r++) for (let k = 0; k < segs; k++) {
        if (r === 0) li.push(0, at(1, k + 1), at(1, k));
        else li.push(at(r, k), at(r, k + 1), at(r + 1, k + 1), at(r, k), at(r + 1, k + 1), at(r + 1, k));
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(lv, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(lv.length / 3 * 2).fill(0.5), 2));
      g.setIndex(li);
      const mesh = new THREE.Mesh(g, o.waterMaterial);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(p.x, p.level, p.z);
      mesh.renderOrder = 1;
      mesh.userData.drawDistance = 1800;
      mesh.userData.centre = [p.x, p.z, p.rMax + 4];
      group.add(mesh);
    });
    counts.ponds = plan.ponds.length;
  }

  // Walls and ponds are single meshes: hide them by distance ourselves.
  const loose = group.children.filter(c => !c.isInstancedMesh && c.userData.centre);
  const chunks = o.chunk ? o.chunk(group) : [];
  scene.add(group);

  function update(date, camera) {
    // Seasons for the flowers: gorse mostly Feb–June (a few all year), hawthorn
    // blossom in May, haws Sept–Dec, foxgloves June–July, thistles July–Aug,
    // cotton grass May–July.
    const d = (date - new Date(date.getFullYear(), 0, 0)) / 86400000;
    const band = (a, b, ramp) => smooth(a - ramp, a, d) * (1 - smooth(b, b + ramp, d));
    plantUniforms.uGorseBloom.value = 0.06 + 0.34 * band(45, 165, 20);
    plantUniforms.uFoxglove.value = band(160, 205, 10);
    plantUniforms.uThistle.value = band(185, 235, 10);
    plantUniforms.uCotton.value = band(130, 200, 12);
    hedgeUniforms.uBlossom.value = band(125, 152, 8);
    hedgeUniforms.uHaws.value = band(250, 350, 15);
    const cp = camera.position;
    for (const m of loose) { const [mx, mz, mr] = m.userData.centre; m.visible = Math.hypot(mx - cp.x, mz - cp.z) < m.userData.drawDistance + mr; }
  }

  return { group, chunks, update, counts, tors, fields, ponds: plan.ponds };
}
