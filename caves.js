// Caves you can walk into.
//
// Each cave is a winding passage generated from a fixed seed: a straight
// mouth section that runs into a steep hillside, then a passage that turns
// towards higher ground, swells into chambers and ends in a deep chamber.
// The passage is a tube mesh (rings of an arched, flat-floored section with
// rocky noise), kept at least a couple of metres under the surface, so from
// outside you only ever see the mouth. Where the mouth cuts into the hill
// the terrain shaders discard the ground inside the tube (see TERRAIN_GLSL).
//
// Walking: outside, the hood over the mouth is solid; inside, you walk on
// the cave floor and the walls hold you in (see step()). Daylight reaches
// only the first metres: sun and sky light on cave surfaces fade with depth,
// while torch and fire light are untouched.
import * as THREE from 'three';

const MOUTH_STEP = 6;           // mouth nodes 0..3 are straight, 6 m apart
export const CAVE_CUT_LENGTH = 12;
const MOUTH_W = 2.6, MOUTH_H = 3.6, MOUTH_SLOPE = -0.12;
const BOWL = 0.35;              // floor dips this much at the middle
const DS = 1;                   // sample spacing along the passage (m)

function makeRng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
function hash3(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(ix + dx, iy + dy, iz + dz);
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w) * 2 - 1;
}
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const cr = (p0, p1, p2, p3, t) => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};

// GLSL for terrain shaders: is a world point inside a cave mouth (where the
// hillside must be cut away)? Uniforms: see terrainUniforms.
export const TERRAIN_GLSL = /* glsl */`
uniform vec4 uCaveA[6];
uniform vec4 uCaveB[6];
uniform int uCaveCount;
bool caveMouthCut(vec3 p) {
  for (int i = 0; i < 6; i++) {
    if (i >= uCaveCount) break;
    vec2 d = p.xz - uCaveA[i].xy;
    if (dot(d, d) > 900.0) continue;
    float s = dot(d, uCaveA[i].zw);
    if (s < -1.4 || s > ${CAVE_CUT_LENGTH.toFixed(1)}) continue;
    float u = dot(d, vec2(-uCaveA[i].w, uCaveA[i].z)) / (uCaveB[i].z * 0.95);
    if (abs(u) >= 1.0) continue;
    float v = p.y - (uCaveB[i].x + uCaveB[i].y * s);
    if (v > -0.55 && v < uCaveB[i].w * 0.95 * sqrt(1.0 - u * u)) return true;
  }
  return false;
}`;

// Light inside the cave: sun, moon and sky light scale with cvLight (1 at
// the mouth, 0 deep inside); torch and fire (point and spot lights) don't.
function caveLights(chunk) {
  return chunk
    .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= cvLight;')
    .replace('\n#endif\n#if defined( RE_IndirectSpecular )', '\n\tirradiance *= cvLight;\n#endif\n#if defined( RE_IndirectSpecular )');
}

/**
 * @param {object} o
 * @param {(x:number,z:number)=>number} o.height    the walked/rendered ground height
 * @param {(x:number,z:number)=>boolean} o.isWet
 * @param {(x:number,z:number)=>number} o.riverDistanceAt
 * @param {{x:number,z:number}[]} o.nominal        rough places to look for a mouth
 * @param {boolean} o.isMobile
 */
export function createCaves(o) {
  const { height } = o;
  const caves = [];

  // ── Where the mouths go: a steep, even slope near each nominal site ──
  function findMouth(n, ci) {
    for (const [R, stepXZ] of [[600, 30], [1400, 50], [2600, 80]]) {
      const m = searchMouth(n, ci, R, stepXZ);
      if (m) return m;
    }
    const h = height(n.x, n.z);
    const gx = height(n.x + 4, n.z) - height(n.x - 4, n.z), gz = height(n.x, n.z + 4) - height(n.x, n.z - 4);
    const gl = Math.hypot(gx, gz) || 1;
    return { x: n.x, z: n.z, h, ux: gx / gl, uz: gz / gl };
  }
  function searchMouth(n, ci, R, stepXZ) {
    let best = null;
    for (let dz = -R; dz <= R; dz += stepXZ) for (let dx = -R; dx <= R; dx += stepXZ) {
      const x = n.x + dx, z = n.z + dz;
      if (Math.abs(x) > 5200 || Math.abs(z) > 5200) continue;
      const h = height(x, z);
      const gx = height(x + 4, z) - height(x - 4, z), gz = height(x, z + 4) - height(x, z - 4);
      const gl = Math.hypot(gx, gz);
      if (gl < 2.4) continue;                      // under ~17° average: too gentle
      const ux = gx / gl, uz = gz / gl;
      const rise12 = height(x + ux * 12, z + uz * 12) - h;
      if (rise12 < 4.5) continue;
      const rise40 = height(x + ux * 40, z + uz * 40) - h;
      if (rise40 < 15) continue;
      if (o.isWet(x, z) || o.riverDistanceAt(x, z) < 60 || x > 4300) continue;
      const rise90 = height(x + ux * 90, z + uz * 90) - h;
      const side = Math.abs(height(x - uz * 6, z + ux * 6) - height(x + uz * 6, z - ux * 6));
      const apron = h - height(x - ux * 8, z - uz * 8);
      const score = rise12 * 0.7 + Math.min(rise40, 32) * 0.5 + Math.min(rise90, 60) * 0.25
        - side * 1.2 - Math.max(0, apron - 3) * 0.6 - Math.hypot(dx, dz) * 0.006 + hash3(ci, dx, dz) * 0.5;
      if (!best || score > best.score) best = { x, z, h, ux, uz, score };
    }
    return best;
  }

  // ── The passage: nodes, then dense samples ─────────────────────────
  function buildPath(ci, m) {
    const rnd = makeRng(0xCA7E + ci * 7919);
    const heading0 = Math.atan2(m.uz, m.ux);
    const fM = m.h - 0.1;
    const nodes = [];
    for (let k = 0; k <= 3; k++) {
      nodes.push({ x: m.x + m.ux * MOUTH_STEP * k, z: m.z + m.uz * MOUTH_STEP * k, f: fM + MOUTH_SLOPE * MOUTH_STEP * k, w: MOUTH_W, H: MOUTH_H });
    }
    const count = 11 + Math.floor(rnd() * 7);
    const midChamber = 5 + Math.floor(rnd() * Math.max(1, count * 0.4));
    const end = 4 + count - 1;
    let heading = heading0;
    for (let k = 4; k <= end; k++) {
      const prev = nodes[k - 1];
      const step = 7;
      // Turn a little, preferring higher ground (deeper under the hill).
      let bestH = heading, bestScore = -Infinity;
      for (const d of [-0.55, -0.28, 0, 0.28, 0.55]) {
        const hh = heading + d + (rnd() - 0.5) * 0.12;
        if (Math.abs(hh - heading0) > 1.25) continue;
        const sc = height(prev.x + Math.cos(hh) * 14, prev.z + Math.sin(hh) * 14) + rnd() * 5 - Math.abs(hh - heading0) * 4;
        if (sc > bestScore) { bestScore = sc; bestH = hh; }
      }
      heading = bestH;
      const x = prev.x + Math.cos(heading) * step, z = prev.z + Math.sin(heading) * step;
      // Chambers: a middle one and the deep end.
      let w = 1.9 + rnd() * 0.8, H = 3.0 + rnd() * 0.7;
      const dm = Math.abs(k - midChamber), de = end - k;
      if (dm === 0) { w = 6 + rnd() * 2.5; H = 5.5 + rnd() * 2; }
      else if (dm === 1) { w = Math.max(w, 3.4); H = Math.max(H, 4.2); }
      if (de === 0 || de === 1) { w = 7 + rnd() * 2.5; H = 6.5 + rnd() * 2; }
      else if (de === 2) { w = Math.max(w, 3.6); H = Math.max(H, 4.4); }
      // Floor: wander gently, mostly down; stay well under the surface.
      let f = prev.f + (rnd() * 0.2 - 0.14) * step;
      const nx = -Math.sin(heading), nz = Math.cos(heading);
      let tMin = Infinity;
      for (const l of [-1.15, -0.6, 0, 0.6, 1.15]) tMin = Math.min(tMin, height(x + nx * w * l, z + nz * w * l));
      f = Math.min(f, tMin - H - 3);
      f = Math.max(f, prev.f - 0.5 * step);
      f = Math.min(f, prev.f + 0.3 * step);
      nodes.push({ x, z, f, w, H });
    }
    // Dense samples.
    const S = { x: [], z: [], f: [], w: [], H: [], s: [], tx: [], tz: [] };
    let sAcc = 0;
    for (let k = 0; k < nodes.length - 1; k++) {
      const p0 = nodes[Math.max(0, k - 1)], p1 = nodes[k], p2 = nodes[k + 1], p3 = nodes[Math.min(nodes.length - 1, k + 2)];
      const segLen = Math.hypot(p2.x - p1.x, p2.z - p1.z);
      const n = Math.max(1, Math.round(segLen / DS));
      for (let j = 0; j < n; j++) {
        const t = j / n;
        const x = cr(p0.x, p1.x, p2.x, p3.x, t), z = cr(p0.z, p1.z, p2.z, p3.z, t);
        const e = 0.5 - 0.5 * Math.cos(Math.PI * t);
        let f = cr(p0.f, p1.f, p2.f, p3.f, t);
        f = Math.max(Math.min(p1.f, p2.f), Math.min(Math.max(p1.f, p2.f), f));
        if (S.x.length) sAcc += Math.hypot(x - S.x[S.x.length - 1], z - S.z[S.z.length - 1]);
        S.x.push(x); S.z.push(z); S.f.push(f); S.s.push(sAcc);
        S.w.push(p1.w + (p2.w - p1.w) * e); S.H.push(p1.H + (p2.H - p1.H) * e);
      }
    }
    const last = nodes[nodes.length - 1];
    sAcc += Math.hypot(last.x - S.x[S.x.length - 1], last.z - S.z[S.z.length - 1]);
    S.x.push(last.x); S.z.push(last.z); S.f.push(last.f); S.s.push(sAcc); S.w.push(last.w); S.H.push(last.H);
    const N = S.x.length;
    for (let i = 0; i < N; i++) {
      const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1);
      const dx = S.x[b] - S.x[a], dz = S.z[b] - S.z[a], l = Math.hypot(dx, dz) || 1;
      S.tx.push(dx / l); S.tz.push(dz / l);
    }
    // The deep end closes in a rounded dead end over its last metres.
    const L = S.s[N - 1];
    S.k = S.s.map(s => s > L - 6 ? Math.sqrt(Math.max(0, 1 - ((s - (L - 6)) / 6) ** 2)) : 1);
    return { nodes, S, N, length: L, fM, heading0, midChamber };
  }

  // Wall roughness at sample i, around the section at angle th (0..2π).
  function amplitude(c, i, th) {
    const s = c.S.s[i];
    let a = s < 20 ? 0.035 : (c.S.w[i] > 4.5 ? 0.13 : 0.16);
    // Smooth floor, rough walls, blended so the wall foot never folds over the floor.
    a *= 0.08 + 0.92 * smooth(0, 0.5, Math.sin(th));
    return a;
  }
  function roughness(c, i, th) {
    const s = c.S.s[i], cx = Math.cos(th), sy = Math.sin(th);
    return vnoise(s * 0.32 + c.id * 50, cx * 1.7 + 7, sy * 1.7) * 0.75 + vnoise(s * 0.95, cx * 4.2, sy * 4.2 + c.id * 9) * 0.25;
  }
  // A point on the inner surface: lateral u and height v above the floor line.
  function surfacePoint(c, i, th, out) {
    const S = c.S, k = S.k[i];
    const r = 1 + amplitude(c, i, th) * roughness(c, i, th);
    const u = S.w[i] * Math.cos(th) * r * k;
    const v = Math.sin(th) >= 0 ? S.H[i] * Math.sin(th) * r * k : BOWL * Math.sin(th) * k;
    out.u = u; out.v = v;
    out.x = S.x[i] - S.tz[i] * u;
    out.z = S.z[i] + S.tx[i] * u;
    out.y = S.f[i] + v;
    return out;
  }

  o.nominal.forEach((n, ci) => {
    const mouth = findMouth(n, ci);
    const path = buildPath(ci, mouth);
    caves.push({ id: ci, x: mouth.x, z: mouth.z, ux: mouth.ux, uz: mouth.uz, heading: path.heading0, ...path, colliders: [], features: [] });
  });

  // ── Walking ─────────────────────────────────────────────────────────
  function locate(c, x, z, i0, win) {
    const S = c.S;
    let best = 0, bd = Infinity;
    const lo = Math.max(0, i0 - win), hi = Math.min(c.N - 1, i0 + win);
    for (let i = lo; i <= hi; i++) {
      const dx = x - S.x[i], dz = z - S.z[i], d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = i; }
    }
    const dx = x - S.x[best], dz = z - S.z[best];
    return { i: best, along: dx * S.tx[best] + dz * S.tz[best], lat: -dx * S.tz[best] + dz * S.tx[best] };
  }
  function interp(c, L) {
    const S = c.S, i = L.i;
    const j = L.along >= 0 ? Math.min(c.N - 1, i + 1) : Math.max(0, i - 1);
    const t = j === i ? 0 : Math.min(1, Math.abs(L.along) / DS);
    return {
      f: S.f[i] + (S.f[j] - S.f[i]) * t,
      w: (S.w[i] + (S.w[j] - S.w[i]) * t) * S.k[i],
      H: (S.H[i] + (S.H[j] - S.H[i]) * t) * S.k[i],
      s: S.s[i] + (S.s[j] - S.s[i]) * t
    };
  }
  const walkFloor = (p, lat) => p.f - BOWL * Math.sqrt(Math.max(0, 1 - (lat / Math.max(0.3, p.w)) ** 2));
  // How far from the centre line you can stand (head clear of the walls).
  const allowedLat = (p, amp = 0.16) => Math.max(0.3, p.w * (1 - amp) * Math.sqrt(Math.max(0, 1 - (2.05 / Math.max(2.1, p.H * (1 - amp))) ** 2)) - 0.35);
  const ceilingAt = (p, lat, amp = 0.16) => p.f + p.H * (1 - amp) * Math.sqrt(Math.max(0, 1 - (lat / Math.max(0.3, p.w)) ** 2));

  const state = { cave: null, i: 0, s: 0, enclosure: 0, light: 1, depth: 0 };

  // How far into each cave you have been (metres along it), for the map.
  const EXPLORED_KEY = 'explorer.caves.v1';
  let explored = {};
  try { const e = JSON.parse(localStorage.getItem(EXPLORED_KEY) || '{}'); if (e && typeof e === 'object') explored = e; } catch (e) { /* none */ }
  function markExplored(c, s) {
    // You can see a few metres beyond where you stand.
    const reach = Math.min(c.S.s[c.N - 1], s + 6);
    const prev = explored[c.id] || 0;
    if (reach < prev + 2) return;
    explored[c.id] = Math.round(reach);
    try { localStorage.setItem(EXPLORED_KEY, JSON.stringify(explored)); } catch (e) { /* ignore */ }
  }
  /** Explored passages as polylines of [x, z], for the map. */
  function exploredPaths() {
    const out = [];
    for (const c of caves) {
      const far = explored[c.id];
      if (!far) continue;
      const pts = [];
      for (let i = 0; i < c.N && c.S.s[i] <= far; i += 2) pts.push([c.S.x[i], c.S.z[i]]);
      const end = c.S.s[c.N - 1] <= far;
      if (pts.length > 1) out.push({ id: c.id, points: pts, complete: end });
    }
    return out;
  }
  const mouthSamples = Math.ceil(CAVE_CUT_LENGTH + 8);

  /**
   * Movement for one frame. Given where the player wants to be and where
   * their feet were, returns the corrected position and the floor to stand
   * on (null: use the terrain), and whether they are inside a cave.
   */
  function step(x, z, feetY, terrainY) {
    if (state.cave) {
      const c = state.cave;
      let L = locate(c, x, z, state.i, 8);
      if (L.i === 0 && L.along < -0.05) {
        state.cave = null;                        // back out through the mouth
      } else {
        if (L.i === c.N - 1 && L.along > 0) L.along = 0;
        let p = interp(c, L);
        const amp = p.s < 20 ? 0.04 : 0.16;
        const lim = allowedLat(p, amp);
        if (Math.abs(L.lat) > lim) L.lat = Math.sign(L.lat) * lim;
        let px = c.S.x[L.i] + c.S.tx[L.i] * L.along - c.S.tz[L.i] * L.lat;
        let pz = c.S.z[L.i] + c.S.tz[L.i] * L.along + c.S.tx[L.i] * L.lat;
        // Stalagmites and other things on the floor.
        for (const col of c.colliders) {
          if (Math.abs(col.i - L.i) > 10) continue;
          const dx = px - col.x, dz = pz - col.z, d = Math.hypot(dx, dz), min = col.r + 0.45;
          if (d < min && d > 1e-4) { px = col.x + dx / d * min; pz = col.z + dz / d * min; }
        }
        L = locate(c, px, pz, L.i, 3);
        p = interp(c, L);
        state.i = L.i; state.s = p.s;
        markExplored(c, p.s);
        state.enclosure = smooth(1, 10, p.s);
        state.light = Math.exp(-p.s / 6);
        state.depth = c.fM - p.f;
        return { x: px, z: pz, floor: walkFloor(p, L.lat), ceiling: ceilingAt(p, L.lat, amp) - 0.25, inCave: true, cave: c, s: p.s };
      }
    }
    state.enclosure = 0; state.light = 1; state.s = 0; state.depth = 0;
    // Outside: near a mouth, walk in, or treat the hood as solid rock.
    for (const c of caves) {
      const dmx = x - c.x, dmz = z - c.z;
      if (dmx * dmx + dmz * dmz > 900) continue;
      const L = locate(c, x, z, 8, mouthSamples);
      if (L.i > CAVE_CUT_LENGTH + 4 || (L.i === 0 && L.along < -0.05)) continue;
      const p = interp(c, L);
      const fl = walkFloor(p, L.lat);
      const amp = 0.04;
      if (Math.abs(L.lat) < allowedLat(p, amp) + 0.2 && feetY < fl + 1.4) {
        state.cave = c; state.i = L.i;
        return step(x, z, feetY, terrainY);
      }
      const W = p.w * (1 + amp);
      if (Math.abs(L.lat) < W + 0.45) {
        const top = Math.abs(L.lat) < W ? p.f + p.H * (1 + amp) * Math.sqrt(1 - (L.lat / W) ** 2) + 0.1 : -Infinity;
        if (top > terrainY && feetY < top - 0.6) {
          // Beside the hood: step back out to its side.
          const lat = Math.sign(L.lat || 1) * (W + 0.45);
          const nx = c.S.x[L.i] + c.S.tx[L.i] * L.along - c.S.tz[L.i] * lat;
          const nz = c.S.z[L.i] + c.S.tz[L.i] * L.along + c.S.tx[L.i] * lat;
          return { x: nx, z: nz, floor: null, inCave: false };
        }
        if (top > terrainY) return { x, z, floor: top, inCave: false };
      }
    }
    return { x, z, floor: null, inCave: false };
  }

  // Ground inside the cave the player is in, for placing a fire (or null).
  function floorAt(x, z) { const sp = spotAt(x, z); return sp ? sp.floor : null; }
  // The same, with the roof height over it and how much daylight reaches it.
  function spotAt(x, z) {
    if (!state.cave) return null;
    const c = state.cave;
    const L = locate(c, x, z, state.i, 10);
    if ((L.i === 0 && L.along < 0) || L.i >= c.N - 2) return null;
    const p = interp(c, L);
    if (Math.abs(L.lat) > allowedLat(p, p.s < 20 ? 0.04 : 0.16)) return null;
    for (const col of c.colliders) if (Math.hypot(x - col.x, z - col.z) < col.r + 0.9) return null;
    return { floor: walkFloor(p, L.lat), roof: ceilingAt(p, L.lat), light: Math.exp(-Math.max(0, p.s) / 6), s: p.s };
  }

  // ── Around the mouths ───────────────────────────────────────────────
  // Local frame of the straight mouth section.
  function mouthFrame(c, x, z) {
    const dx = x - c.x, dz = z - c.z;
    return { s: dx * c.ux + dz * c.uz, u: -dx * c.uz + dz * c.ux };
  }
  /** Keep trees, rocks and plants out of the mouth and off its hood. */
  function clearZone(x, z) {
    for (const c of caves) {
      if (Math.abs(x - c.x) > 24 || Math.abs(z - c.z) > 24) continue;
      const m = mouthFrame(c, x, z);
      if (m.s > -12 && m.s < CAVE_CUT_LENGTH + 6 && Math.abs(m.u) < c.S.w[0] + 6) return true;
    }
    return false;
  }
  /**
   * The ground around a mouth: a level apron in front, and a rocky mound
   * over the first metres of the passage so the opening sits in a small
   * rock face instead of the arch standing proud of the slope.
   */
  function carve(x, z, h) {
    for (let k = 0; k < caves.length; k++) {
      const c = caves[k];
      if (x < c.x - 26 || x > c.x + 26 || z < c.z - 26 || z > c.z + 26) continue;
      const m = mouthFrame(c, x, z);
      if (m.s < -16 || m.s > 20 || Math.abs(m.u) > 18) continue;
      const au = Math.abs(m.u), W = MOUTH_W;
      if (m.s < 0) {
        const wA = (1 - smooth(W + 1.5, W + 7, au)) * smooth(-15, -6, m.s);
        h += (Math.min(h, c.fM + 0.1 + m.s * 0.03) - h) * wA;
      }
      const opening = au < W + 0.6;
      const wM = smooth(opening ? 0 : -0.8, opening ? 0.7 : 0.3, m.s) * (1 - smooth(9, 17, m.s));
      const top = c.fM + MOUTH_SLOPE * Math.max(0, m.s) + MOUTH_H * 1.05 + 1.1 - Math.max(0, au - W - 0.8) * 0.75;
      if (top > h) h += (top - h) * wM;
    }
    return h;
  }

  /** 0–1: bare rock around a mouth (terrain colour, no grass). */
  function rockiness(x, z) {
    let r = 0;
    for (const c of caves) {
      if (Math.abs(x - c.x) > 45 || Math.abs(z - c.z) > 45) continue;
      const m = mouthFrame(c, x, z);
      const d = Math.hypot(Math.max(0, Math.abs(m.u) - 2), m.s < 0 ? m.s : Math.max(0, m.s - CAVE_CUT_LENGTH));
      r = Math.max(r, 1 - smooth(4, 18, d));
    }
    return r;
  }

  const terrainUniforms = {
    uCaveA: { value: caves.map(c => new THREE.Vector4(c.x, c.z, c.ux, c.uz)).concat(Array.from({ length: 6 - caves.length }, () => new THREE.Vector4())).slice(0, 6) },
    uCaveB: { value: caves.map(c => new THREE.Vector4(c.fM, MOUTH_SLOPE, MOUTH_W, MOUTH_H)).concat(Array.from({ length: 6 - caves.length }, () => new THREE.Vector4())).slice(0, 6) },
    uCaveCount: { value: Math.min(6, caves.length) }
  };

  // ── Meshes ──────────────────────────────────────────────────────────
  function caveMaterial(opts, mode, instanced = false) {
    const m = new THREE.MeshStandardMaterial({ fog: false, ...opts });
    m.userData.caveLight = { value: 0 };
    m.onBeforeCompile = shader => {
      shader.uniforms.uCaveFlatLight = m.userData.caveLight;
      if (m.userData.paint) Object.assign(shader.uniforms, m.userData.paint);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
${mode === 'vertex' ? 'attribute float aCaveLight;' : ''}
uniform float uCaveFlatLight;
varying float vCaveLight;
varying vec3 vCaveWorld;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
vCaveLight = ${mode === 'vertex' ? 'aCaveLight' : 'uCaveFlatLight'};
vCaveWorld = (modelMatrix * ${instanced ? 'instanceMatrix * ' : ''}vec4(transformed, 1.0)).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying float vCaveLight;
varying vec3 vCaveWorld;
${m.userData.paint ? 'uniform sampler2D uPaintTex;\nuniform vec3 uPaintC;\nuniform vec3 uPaintR;\nuniform vec3 uPaintN;\nuniform vec2 uPaintSize;' : ''}
float cvHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float cvNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(cvHash(i), cvHash(i + vec3(1,0,0)), f.x), mix(cvHash(i + vec3(0,1,0)), cvHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(cvHash(i + vec3(0,0,1)), cvHash(i + vec3(1,0,1)), f.x), mix(cvHash(i + vec3(0,1,1)), cvHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
  {
    // Rock grain and strata.
    float g = cvNoise(vCaveWorld * 1.9) * 0.55 + cvNoise(vCaveWorld * 6.3) * 0.3 + cvNoise(vCaveWorld * 0.45) * 0.45;
    float strata = 0.92 + 0.1 * sin(vCaveWorld.y * 4.2 + cvNoise(vCaveWorld * 0.8) * 4.0);
    diffuseColor.rgb *= (0.62 + 0.55 * g) * strata;
${m.userData.paint ? `    vec3 pd = vCaveWorld - uPaintC;
    if (gl_FrontFacing && abs(dot(pd, uPaintN)) < 1.4) {
      vec2 puv = vec2(dot(pd, uPaintR), pd.y) / uPaintSize + 0.5;
      if (puv.x > 0.0 && puv.x < 1.0 && puv.y > 0.0 && puv.y < 1.0) {
        vec4 pc = texture2D(uPaintTex, puv);
        diffuseColor.rgb = mix(diffuseColor.rgb, pc.rgb * (0.8 + 0.4 * g), pc.a * 0.88);
      }
    }` : ''}
  }`)
        .replace('#include <lights_fragment_begin>', `float cvLight = gl_FrontFacing ? vCaveLight : (vCaveLight > 0.02 ? 1.0 : 0.0);
${caveLights(THREE.ShaderChunk.lights_fragment_begin)}`);
    };
    m.customProgramCacheKey = () => 'cave-' + mode + (instanced ? '-i' : '') + (m.userData.paint ? '-p' : '');
    return m;
  }


  // ── What's inside ───────────────────────────────────────────────────
  // Ochre paintings on the wall of each deep chamber: hands, animals, tall
  // thin figures with long arms, and sometimes a long shape in the sky.
  function paintingTexture(id) {
    const W = 512, Hc = 256;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = Hc;
    const g = cv.getContext('2d');
    const r = makeRng(0x9A1 + id * 131);
    const ochre = 'rgba(150,58,34,0.92)', dark = 'rgba(28,22,20,0.9)', pale = 'rgba(214,200,176,0.85)';
    const hand = (x, y, s, rot, negative) => {
      const h = document.createElement('canvas'); h.width = h.height = 96;
      const hg = h.getContext('2d');
      if (negative) {
        const gr = hg.createRadialGradient(48, 48, 6, 48, 48, 46);
        gr.addColorStop(0, 'rgba(150,58,34,0.95)'); gr.addColorStop(1, 'rgba(150,58,34,0)');
        hg.fillStyle = gr; hg.fillRect(0, 0, 96, 96);
        hg.globalCompositeOperation = 'destination-out';
      }
      hg.fillStyle = negative ? '#000' : ochre;
      hg.beginPath(); hg.ellipse(48, 60, 15, 18, 0, 0, Math.PI * 2); hg.fill();
      const fingers = [[-13, 0.5, 20], [-5, 0.15, 27], [3, 0, 29], [11, -0.12, 26], [19, -0.45, 20]];
      for (const [fx, fa, fl] of fingers) {
        hg.save(); hg.translate(48 + fx * 0.9, 50); hg.rotate(fa);
        hg.beginPath(); hg.ellipse(0, -fl / 2, 3.6, fl / 2 + 2, 0, 0, Math.PI * 2); hg.fill(); hg.restore();
      }
      g.save(); g.translate(x, y); g.rotate(rot); g.drawImage(h, -48 * s, -48 * s, 96 * s, 96 * s); g.restore();
    };
    const deer = (x, y, s, colour) => {
      g.strokeStyle = g.fillStyle = colour; g.lineWidth = 3 * s; g.lineCap = 'round';
      g.beginPath(); g.ellipse(x, y, 26 * s, 10 * s, -0.05, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(x + 20 * s, y - 4 * s); g.lineTo(x + 32 * s, y - 22 * s); g.stroke();
      g.beginPath(); g.ellipse(x + 35 * s, y - 24 * s, 7 * s, 4 * s, 0.3, 0, Math.PI * 2); g.fill();
      for (const lx of [-18, -10, 12, 20]) { g.beginPath(); g.moveTo(x + lx * s, y + 6 * s); g.lineTo(x + (lx + (r() - 0.5) * 8) * s, y + 30 * s); g.stroke(); }
      g.lineWidth = 2 * s;
      g.beginPath(); g.moveTo(x + 32 * s, y - 28 * s); g.lineTo(x + 26 * s, y - 46 * s); g.moveTo(x + 29 * s, y - 37 * s); g.lineTo(x + 20 * s, y - 42 * s);
      g.moveTo(x + 36 * s, y - 28 * s); g.lineTo(x + 40 * s, y - 46 * s); g.moveTo(x + 38 * s, y - 37 * s); g.lineTo(x + 47 * s, y - 41 * s); g.stroke();
    };
    const figure = (x, y, s, colour) => {
      // Too tall, too thin, arms down past the knees, no face.
      g.strokeStyle = g.fillStyle = colour; g.lineCap = 'round';
      g.beginPath(); g.ellipse(x, y - 92 * s, 5 * s, 7.5 * s, 0, 0, Math.PI * 2); g.fill();
      g.lineWidth = 4 * s;
      g.beginPath(); g.moveTo(x, y - 84 * s); g.lineTo(x, y - 40 * s); g.stroke();
      g.lineWidth = 2.4 * s;
      g.beginPath(); g.moveTo(x, y - 78 * s); g.quadraticCurveTo(x - 10 * s, y - 50 * s, x - 9 * s, y - 14 * s);
      g.moveTo(x, y - 78 * s); g.quadraticCurveTo(x + 10 * s, y - 50 * s, x + 9 * s, y - 14 * s);
      g.moveTo(x, y - 40 * s); g.lineTo(x - 6 * s, y); g.moveTo(x, y - 40 * s); g.lineTo(x + 6 * s, y); g.stroke();
    };
    const craft = (x, y, s) => {
      g.fillStyle = pale; g.strokeStyle = pale; g.lineWidth = 2;
      g.beginPath(); g.ellipse(x, y, 34 * s, 9 * s, 0, 0, Math.PI * 2); g.fill();
      for (let k = 0; k < 12; k++) {
        const a = k / 12 * Math.PI * 2;
        g.beginPath(); g.moveTo(x + Math.cos(a) * 44 * s, y + Math.sin(a) * 17 * s); g.lineTo(x + Math.cos(a) * 58 * s, y + Math.sin(a) * 24 * s); g.stroke();
      }
    };
    const dots = (x, y, n, colour) => { g.fillStyle = colour; for (let k = 0; k < n; k++) { g.beginPath(); g.arc(x + k * 13, y + Math.sin(k) * 3, 3.5, 0, Math.PI * 2); g.fill(); } };
    const plans = [
      () => { for (let k = 0; k < 5; k++) hand(60 + k * 34 + r() * 10, 70 + r() * 40, 0.75, (r() - 0.5) * 0.6, true); deer(300, 150, 1.1, ochre); deer(420, 175, 0.8, ochre); dots(250, 225, 14, dark); },
      () => { figure(140, 220, 1.5, dark); figure(200, 222, 1.45, dark); figure(258, 219, 1.55, dark); craft(330, 60, 1.1); hand(440, 120, 0.8, 0.3, true); hand(470, 170, 0.7, -0.2, true); },
      () => { hand(70, 120, 0.9, -0.2, true); hand(110, 90, 0.8, 0.1, false); deer(230, 160, 0.9, ochre); figure(370, 232, 1.9, pale); figure(420, 230, 1.85, pale); dots(60, 225, 10, ochre); },
      () => { for (let k = 0; k < 4; k++) deer(70 + k * 110, 120 + (k % 2) * 40, 0.7 + r() * 0.3, k % 2 ? ochre : dark); dots(80, 30, 26, ochre); hand(470, 200, 0.7, 0.4, true); },
      () => { figure(256, 248, 2.6, dark); craft(256, 40, 1.4); for (let k = 0; k < 6; k++) hand(40 + k * 28 + (k > 2 ? 300 : 0), 120 + r() * 60, 0.65, (r() - 0.5), true); }
    ];
    plans[id % plans.length]();
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  const coneGeo = new THREE.ConeGeometry(0.2, 1, 6, 1).translate(0, 0.5, 0);
  const crystalGeo = new THREE.OctahedronGeometry(0.16, 0);
  const rubbleGeo = new THREE.DodecahedronGeometry(0.22, 0);
  function furnish(scene, c) {
    const S = c.S, N = c.N, r = makeRng(0x5EED + c.id * 977);
    const pt = {};
    const stalactites = [], stalagmites = [], crystals = [], rubble = [], glow = [];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
    const down = new THREE.Euler(Math.PI, 0, 0);
    for (let i = 4; i < N - 3; i++) {
      const s = S.s[i], wide = S.w[i] > 4.5;
      if (s < 16) continue;
      // Stalactites hang from the roof, more in the chambers.
      const nTites = wide ? 3 : (r() < 0.35 ? 1 : 0);
      for (let k = 0; k < nTites; k++) {
        surfacePoint(c, i, Math.PI * (0.3 + r() * 0.4), pt);
        const len = 0.3 + r() * r() * (wide ? 2.4 : 1.1);
        stalactites.push([pt.x, pt.y + 0.15, pt.z, len, 0.6 + r() * 0.9]);
      }
      // Stalagmites rise in the chambers, off the walking line.
      if (wide && r() < 0.55) {
        const lat = (r() < 0.5 ? -1 : 1) * (1.8 + r() * (S.w[i] * 0.6 - 1.8));
        const p = interp(c, { i, along: 0, lat });
        const x = S.x[i] - S.tz[i] * lat, z = S.z[i] + S.tx[i] * lat;
        const h = 0.4 + r() * r() * 2.6, rad = 0.6 + r() * 0.8;
        stalagmites.push([x, walkFloor(p, lat) - 0.1, z, h, rad]);
        if (h > 0.6) c.colliders.push({ i, x, z, r: 0.2 * rad + 0.15 });
      }
      // Loose stones on the floor.
      if (r() < 0.45) {
        const lat = (r() - 0.5) * 2 * S.w[i] * 0.7;
        const p = interp(c, { i, along: 0, lat });
        rubble.push([S.x[i] - S.tz[i] * lat, walkFloor(p, lat) + 0.05, S.z[i] + S.tx[i] * lat, 0.6 + r() * 1.4]);
      }
      // Crystals in the chambers' walls.
      if (wide && r() < 0.35) {
        surfacePoint(c, i, (r() < 0.5 ? 0.12 : 0.88) * Math.PI + (r() - 0.5) * 0.2, pt);
        for (let k = 0; k < 5; k++) crystals.push([pt.x + (r() - 0.5) * 0.6, pt.y + (r() - 0.5) * 0.6, pt.z + (r() - 0.5) * 0.6, 0.6 + r() * 1.4]);
      }
      // Glow-worms on the roof, deep in.
      if (s > 28) {
        const n = wide ? 14 : 4;
        for (let k = 0; k < n; k++) {
          surfacePoint(c, i + r() - 0.5 | 0, Math.PI * (0.2 + r() * 0.6), pt);
          glow.push(pt.x, pt.y - 0.05, pt.z);
        }
      }
    }
    const makeInst = (geo, mat, list, orient) => {
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
      mesh.count = list.length;
      list.forEach((d, k) => {
        if (orient === 'down') { q.setFromEuler(down); sc.set(d[4], d[3], d[4]); }
        else if (orient === 'up') { q.identity(); sc.set(d[4], d[3], d[4]); }
        else { q.setFromEuler(new THREE.Euler(r() * 3, r() * 3, r() * 3)); sc.set(d[3], d[3] * (0.6 + r()), d[3]); }
        m4.compose(ps.set(d[0], d[1], d[2]), q, sc);
        mesh.setMatrixAt(k, m4);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = false; mesh.receiveShadow = false;
      mesh.userData.noChunk = true;
      c.group.add(mesh);
      return mesh;
    };
    makeInst(coneGeo, dripMat, stalactites, 'down');
    makeInst(coneGeo, dripMat, stalagmites, 'up');
    makeInst(rubbleGeo, rubbleMat, rubble, 'rand');
    makeInst(crystalGeo, crystalMat, crystals, 'rand');
    if (glow.length) {
      const gg = new THREE.BufferGeometry();
      gg.setAttribute('position', new THREE.Float32BufferAttribute(glow, 3));
      const pts = new THREE.Points(gg, glowMat);
      pts.userData.noChunk = true;
      c.group.add(pts);
    }
    // A still pool in the middle chamber.
    const mid = S.w.reduce((b, w, i) => (S.s[i] > 20 && S.s[i] < c.length - 20 && w > S.w[b] ? i : b), Math.min(N - 1, 20));
    if (S.w[mid] > 4.5) {
      const poolR = S.w[mid] * 0.75;
      const pool = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), poolMat);
      pool.scale.set(poolR * 1.2, 1, poolR * 0.9);
      pool.rotation.y = -Math.atan2(S.tz[mid], S.tx[mid]);
      pool.position.set(S.x[mid], S.f[mid] - BOWL * 0.78, S.z[mid]);
      pool.userData.noChunk = true;
      c.group.add(pool);
      c.pool = { x: S.x[mid], z: S.z[mid], y: pool.position.y };
    }
    // The painting, on a wall of the deep chamber.
    const pi = Math.max(0, N - 9);
    const side = c.id % 2 ? 1 : -1;
    const th = side > 0 ? Math.asin(Math.min(0.9, 1.7 / S.H[pi])) : Math.PI - Math.asin(Math.min(0.9, 1.7 / S.H[pi]));
    surfacePoint(c, pi, th, pt);
    const nx = S.tz[pi] * side, nz = -S.tx[pi] * side;   // into the wall
    c.material.userData.paint = {
      uPaintTex: { value: paintingTexture(c.id) },
      uPaintC: { value: new THREE.Vector3(pt.x, S.f[pi] + 2.0, pt.z) },
      uPaintR: { value: new THREE.Vector3(S.tx[pi] * -side, 0, S.tz[pi] * -side) },
      uPaintN: { value: new THREE.Vector3(nx, 0, nz) },
      uPaintSize: { value: new THREE.Vector2(5.2, 2.6) }
    };
    c.painting = { x: pt.x, z: pt.z, i: pi };
    c.material.needsUpdate = true;
  }

  const SEGS = o.isMobile ? 12 : 16;
  const groups = [];
  let dripMat, rubbleMat, crystalMat, poolMat, glowMat;
  function makeMaterials() {
    dripMat = caveMaterial({ color: 0x8c8474, roughness: 0.55, metalness: 0 }, 'flat', true);
    rubbleMat = caveMaterial({ color: 0x625d54, roughness: 0.95, metalness: 0 }, 'flat', true);
    crystalMat = caveMaterial({ color: 0xd8e8f4, roughness: 0.08, metalness: 0.2, flatShading: true }, 'flat', true);
    poolMat = caveMaterial({ color: 0x0b1316, roughness: 0.03, metalness: 0.1, transparent: true, opacity: 0.88, depthWrite: false }, 'flat');
    glowMat = new THREE.PointsMaterial({ color: 0x7fe6ff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  }
  function build(scene) {
    makeMaterials();
    for (const c of caves) {
      const group = new THREE.Group();
      const S = c.S, N = c.N;
      const verts = N * (SEGS + 1);
      const pos = new Float32Array(verts * 3), col = new Float32Array(verts * 3), light = new Float32Array(verts);
      const pt = {};
      const base = new THREE.Color(0x5d5850), wet = new THREE.Color(0x3d3a35), pale = new THREE.Color(0x857d6e), tmp = new THREE.Color();
      for (let i = 0; i < N; i++) {
        for (let j = 0; j <= SEGS; j++) {
          const th = (j / SEGS) * Math.PI * 2;
          surfacePoint(c, i, th, pt);
          const v = i * (SEGS + 1) + j;
          pos[v * 3] = pt.x; pos[v * 3 + 1] = pt.y; pos[v * 3 + 2] = pt.z;
          const n = vnoise(pt.x * 0.21, pt.y * 0.35, pt.z * 0.21);
          tmp.copy(base).lerp(pale, Math.max(0, n) * 0.6);
          if (Math.sin(th) < 0.15) tmp.lerp(wet, 0.55);          // damp floor
          col[v * 3] = tmp.r; col[v * 3 + 1] = tmp.g; col[v * 3 + 2] = tmp.b;
          light[v] = Math.exp(-S.s[i] / 6);
        }
      }
      const idx = [];
      for (let i = 0; i < N - 1; i++) for (let j = 0; j < SEGS; j++) {
        const a = i * (SEGS + 1) + j, b = a + 1, cI = a + SEGS + 1, d = cI + 1;
        idx.push(a, cI, b, b, cI, d);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setAttribute('aCaveLight', new THREE.BufferAttribute(light, 1));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      // Make the inside the front face.
      {
        const nrm = geo.attributes.normal;
        const i = Math.min(N - 1, 25), v = i * (SEGS + 1) + Math.floor(SEGS / 4);
        const cx = S.x[i], cy = S.f[i] + S.H[i] * 0.4, cz = S.z[i];
        const inward = (cx - pos[v * 3]) * nrm.getX(v) + (cy - pos[v * 3 + 1]) * nrm.getY(v) + (cz - pos[v * 3 + 2]) * nrm.getZ(v);
        if (inward < 0) {
          for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
          geo.setIndex(idx);
          geo.computeVertexNormals();
        }
      }
      geo.computeBoundingSphere();
      const mat = caveMaterial({ vertexColors: true, roughness: 0.93, metalness: 0, side: THREE.DoubleSide }, 'vertex');
      c.material = mat;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.userData.noChunk = true;
      group.add(mesh);
      c.mesh = mesh;
      scene.add(group);
      groups.push(group);
      c.group = group;
      furnish(scene, c);
    }
    return groups;
  }

  /** Put the player in cave id at (x, z) (a reload or a teleport); returns the floor height. */
  function enter(id, x, z) {
    const c = caves[id];
    if (!c) return null;
    const L = locate(c, x, z, 0, c.N);
    state.cave = c; state.i = L.i;
    return walkFloor(interp(c, L), L.lat);
  }
  /** A point s metres into cave id, on the centre line: [x, z, floor, heading]. */
  function pointAt(id, s) {
    const c = caves[id];
    const i = Math.max(0, Math.min(c.N - 1, c.S.s.findIndex(v => v >= s)));
    return [c.S.x[i], c.S.z[i], c.S.f[i] - BOWL, Math.atan2(c.S.tz[i], c.S.tx[i])];
  }

  return {
    list: caves, state, step, floorAt, spotAt, enter, pointAt, clearZone, rockiness, carve, build, terrainUniforms,
    surfacePoint, caveMaterial, locate, interp, walkFloor, allowedLat, exploredPaths,
    get inCave() { return !!state.cave; },
    exit() { state.cave = null; }
  };
}
