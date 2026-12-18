// The Shoggoth.
//
// One colossal four-legged thing, about 200 m tall, that roves the western
// mountains by night. A face like a strange dog, a creeping stance somewhere
// between a wolf and a crab, and a long, dripping coat of dark hair. It has
// no interest in you at all.
//
// Where it is follows from the wall clock alone, the way the sun does: each
// night (dusk to dawn, local time) it gets up from one of a handful of lairs,
// walks a route of its own between the peaks, stopping for long spells, and
// lies down again before first light, sometimes in a different lair. So the
// game always knows where it is, whether or not anyone is playing, and every
// device puts it in the same place at the same local time.
//
// Its feet are stepped procedurally on the real ground. Each footfall shakes
// the ground for a kilometre or two (it reaches you before the sound does),
// and while it walks the birds and insects nearby fall silent.

const DEG = Math.PI / 180;
const MIN = 60000;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));

function hash(n) {
  n = Math.imul((n | 0) ^ 0x2c1b3c6d, 0x297a2d39);
  n = Math.imul(n ^ (n >>> 15), 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return (n ^ (n >>> 16)) >>> 0;
}
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

// ── Body plan (metres, body frame: +x left/right, +y up, +z forward) ──
const HIP_STAND = 165, HIP_LIE = 36;
const UPPER = 134, LOWER = 146;
const STRIDE = 150;
const LEGS = [
  // hip, standing foot, lying foot, outward sign
  { hip: [36, -12, 58], stand: [140, 172], lie: [150, 140], side: 1 },    // front left
  { hip: [-36, -12, 58], stand: [-140, 172], lie: [-150, 140], side: -1 }, // front right
  { hip: [32, -8, -62], stand: [130, -150], lie: [140, -110], side: 1 },   // hind left
  { hip: [-32, -8, -62], stand: [-130, -150], lie: [-140, -110], side: -1 } // hind right
];
const STEP_ORDER = [2, 0, 3, 1];   // lateral-sequence walk: LH, LF, RH, RF

/**
 * @param {typeof import('three')} THREE
 * @param {object} o
 * @param {THREE.Scene} o.scene
 * @param {(x:number,z:number)=>number} o.heightAt   rendered ground (for feet)
 * @param {(x:number,z:number)=>number} o.analyticHeight  for planning and sight lines
 * @param {boolean} [o.isMobile]
 * @param {number} [o.latitude]
 */
export function createShoggoth(THREE, o) {
  const { scene, heightAt, analyticHeight, isMobile = false, latitude = 47 } = o;

  // ── The sun, as atmosphere.js places it ─────────────────────────
  const lat = latitude * DEG;
  const yearNow = new Date().getFullYear();
  const standardOffset = Math.max(new Date(yearNow, 0, 1).getTimezoneOffset(), new Date(yearNow, 6, 1).getTimezoneOffset());
  function sunElevation(ms) {
    const date = new Date(ms);
    const doy = (date - new Date(date.getFullYear(), 0, 0)) / 86400000;
    const decl = 23.44 * DEG * Math.sin(2 * Math.PI * (284 + doy) / 365);
    const dst = (standardOffset - date.getTimezoneOffset()) / 60;
    const hours = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600 - dst;
    const H = (hours - 12) * 15 * DEG;
    return Math.sin(decl) * Math.sin(lat) + Math.cos(decl) * Math.cos(H) * Math.cos(lat);
  }
  // It is about from a little after sunset until a little before sunrise.
  const DARK = -0.045;
  const dayNumberOf = ms => { const d = new Date(ms); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); };
  const midnightOf = day => { const d = new Date(day * 86400000); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).getTime(); };
  function crossing(day, h0, h1, falling) {
    const base = midnightOf(day);
    const below = h => sunElevation(base + h * 3600000) < DARK;
    let prev = h0;
    for (let h = h0 + 1 / 12; h <= h1; h += 1 / 12) {
      if (below(h) === falling) {
        let a = prev, b = h;
        for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (below(m) === falling) b = m; else a = m; }
        return base + b * 3600000;
      }
      prev = h;
    }
    return base + (falling ? 21 : 5) * 3600000;
  }

  // ── Lairs: sheltered high hollows in the western mountains ──────
  const REGION = { x: -4050, z: -350, rx: 1750, rz: 2750 };
  const lairs = (() => {
    const cands = [];
    for (let z = REGION.z - REGION.rz; z <= REGION.z + REGION.rz; z += 110) {
      for (let x = REGION.x - REGION.rx; x <= REGION.x + REGION.rx; x += 110) {
        const ex = (x - REGION.x) / REGION.rx, ez = (z - REGION.z) / REGION.rz;
        if (ex * ex + ez * ez > 0.8 || x < -5650) continue;
        const h = analyticHeight(x, z);
        let lo = Infinity, hi = -Infinity;
        for (const [dx, dz] of [[90, 0], [-90, 0], [0, 90], [0, -90]]) {
          const v = analyticHeight(x + dx, z + dz); lo = Math.min(lo, v); hi = Math.max(hi, v);
        }
        if (h < 120) continue;
        // High, but in a hollow: flat-ish floor with ground rising round it.
        cands.push({ x, z, h, score: h * 0.35 - (hi - lo) * 1.4 + ((hi + lo) / 2 - h) * 1.2 });
      }
    }
    cands.sort((a, b) => b.score - a.score);
    const out = [];
    for (const c of cands) {
      if (out.every(l => Math.hypot(l.x - c.x, l.z - c.z) > 1300)) out.push(c);
      if (out.length >= 6) break;
    }
    for (const l of out) {
      // Lie facing out of the hollow, downhill.
      const gx = analyticHeight(l.x + 250, l.z) - analyticHeight(l.x - 250, l.z);
      const gz = analyticHeight(l.x, l.z + 250) - analyticHeight(l.x, l.z - 250);
      l.heading = Math.atan2(-gx, -gz);
    }
    if (!out.length) out.push({ x: REGION.x, z: REGION.z, h: 0, heading: 0 });
    return out;
  })();
  const lairOfNight = day => lairs[hash(day * 7919 + 101) % lairs.length];

  // ── A night's walk ──────────────────────────────────────────────
  // A route through waypoints (a centripetal Catmull-Rom curve sampled into
  // a polyline with arc lengths) and a timeline of walking and standing.
  const plans = new Map();
  function planNight(day) {
    if (plans.has(day)) return plans.get(day);
    const random = rng(hash(day * 31337 + 7));
    const range = (a, b) => a + (b - a) * random();
    const start = lairOfNight(day - 1), end = lairOfNight(day);
    const t0 = crossing(day, 13, 23.95, true), t1 = crossing(day + 1, 0.05, 11.5, false);

    const pts = [[start.x, start.z], [start.x + Math.sin(start.heading) * 380, start.z + Math.cos(start.heading) * 380]];
    const stops = [0];
    const nWay = 6 + Math.floor(random() * 7);
    for (let i = 0; i < nWay; i++) {
      const [px, pz] = pts[pts.length - 1];
      let best = null;
      for (let k = 0; k < 24 && !best; k++) {
        // Mostly the mountains; now and then down to their eastern foot.
        const wide = random() < 0.22;
        const x = REGION.x + (wide ? 300 : 0) + range(-1, 1) * (REGION.rx + (wide ? 900 : 0));
        const z = REGION.z + range(-1, 1) * REGION.rz;
        const d = Math.hypot(x - px, z - pz);
        if (x < -5650 || x > -1700 || Math.abs(z) > 5600 || d < 700 || d > 3200) continue;
        if (analyticHeight(x, z) < 4) continue;
        best = [x, z];
      }
      if (!best) continue;
      stops.push(pts.length);
      pts.push(best);
    }
    pts.push([end.x - Math.sin(end.heading) * 380, end.z - Math.cos(end.heading) * 380]);
    pts.push([end.x, end.z]);
    stops.push(pts.length - 1);

    // Sample the curve.
    const xs = [pts[0][0]], zs = [pts[0][1]], ss = [0], knot = [0];
    const P = i => pts[Math.max(0, Math.min(pts.length - 1, i))];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
      const tj = (a, b, t) => t + Math.max(1e-3, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
      const k0 = 0, k1 = tj(p0, p1, k0), k2 = tj(p1, p2, k1), k3 = tj(p2, p3, k2);
      const n = Math.max(4, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 18));
      for (let j = 1; j <= n; j++) {
        const t = lerp(k1, k2, j / n);
        const r = [0, 1].map(c => {
          const a1 = (k1 - t) / (k1 - k0) * p0[c] + (t - k0) / (k1 - k0) * p1[c];
          const a2 = (k2 - t) / (k2 - k1) * p1[c] + (t - k1) / (k2 - k1) * p2[c];
          const a3 = (k3 - t) / (k3 - k2) * p2[c] + (t - k2) / (k3 - k2) * p3[c];
          const b1 = (k2 - t) / (k2 - k0) * a1 + (t - k0) / (k2 - k0) * a2;
          const b2 = (k3 - t) / (k3 - k1) * a2 + (t - k1) / (k3 - k1) * a3;
          return (k2 - t) / (k2 - k1) * b1 + (t - k1) / (k2 - k1) * b2;
        });
        ss.push(ss[ss.length - 1] + Math.hypot(r[0] - xs[xs.length - 1], r[1] - zs[zs.length - 1]));
        xs.push(r[0]); zs.push(r[1]);
      }
      knot.push(ss.length - 1);
    }
    const stopS = stops.map(i => ss[knot[i]]);

    // Timeline: get up, walk leg by leg with long halts, lie down by dawn.
    const RISE = 5 * MIN;
    const avail = Math.max(10 * MIN, t1 - t0 - 2 * RISE);
    const legs = [];
    let walkTotal = 0;
    for (let i = 0; i < stopS.length - 1; i++) {
      const L = stopS[i + 1] - stopS[i];
      const v = random() < 0.35 ? range(5, 8) : range(17, 28);   // creeping, or loping (a running man does 7)
      const dur = L / (v * (1 - RAMP)) * 1000;
      legs.push({ s0: stopS[i], s1: stopS[i + 1], dur, v });
      walkTotal += dur;
    }
    if (walkTotal > avail * 0.6) { const k = avail * 0.6 / walkTotal; for (const l of legs) l.dur *= k; walkTotal *= k; }
    const w = legs.map((_, i) => (i === 0 ? 0.25 : 1) * (0.25 + -Math.log(1 - random() * 0.999)));
    w.push(0.3 + random() * 0.5);
    const wsum = w.reduce((a, b) => a + b, 0);
    const spare = avail - walkTotal;
    const segs = [{ type: 'rise', t0, t1: t0 + RISE, s: 0 }];
    let t = t0 + RISE;
    legs.forEach((l, i) => {
      const halt = spare * w[i] / wsum;
      segs.push({ type: 'halt', t0: t, t1: t + halt, s: l.s0 });
      t += halt;
      segs.push({ type: 'walk', t0: t, t1: t + l.dur, s0: l.s0, s1: l.s1 });
      t += l.dur;
    });
    segs.push({ type: 'halt', t0: t, t1: t1 - RISE, s: ss[ss.length - 1] });
    segs.push({ type: 'settle', t0: t1 - RISE, t1, s: ss[ss.length - 1] });

    const plan = { day, t0, t1, start, end, xs, zs, ss, segs, length: ss[ss.length - 1] };
    plans.set(day, plan);
    if (plans.size > 6) plans.delete(plans.keys().next().value);
    return plan;
  }
  // Trapezoidal speed: ramp up over the first RAMP of a leg, down over the last.
  const RAMP = 0.12;
  function easeLeg(u) {
    const vm = 1 / (1 - RAMP);
    if (u < RAMP) return vm * u * u / (2 * RAMP);
    if (u < 1 - RAMP) return vm * (u - RAMP / 2);
    return 1 - vm * (1 - u) * (1 - u) / (2 * RAMP);
  }
  function pathAt(plan, s, out) {
    const { xs, zs, ss } = plan;
    s = Math.max(0, Math.min(plan.length, s));
    let lo = 0, hi = ss.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ss[m] <= s) lo = m; else hi = m; }
    const f = ss[hi] > ss[lo] ? (s - ss[lo]) / (ss[hi] - ss[lo]) : 0;
    out.x = lerp(xs[lo], xs[hi], f); out.z = lerp(zs[lo], zs[hi], f);
    // Heading from a chord either side, so it turns smoothly.
    const a = Math.max(0, lo - 3), b = Math.min(xs.length - 1, hi + 3);
    out.heading = Math.atan2(xs[b] - xs[a], zs[b] - zs[a]);
    return out;
  }

  /** Where it is and what it is doing at time ms. */
  function poseAt(ms, out = {}) {
    const today = dayNumberOf(ms);
    let plan = planNight(today);
    if (ms < plan.t0) {
      const prev = planNight(today - 1);
      if (ms < prev.t1) plan = prev;
      else {
        // By day: lying in the lair it reached at dawn.
        const l = prev.end;
        Object.assign(out, { mode: 'lying', x: l.x, z: l.z, heading: l.heading, rise: 0, moving: false, speed: 0, s: prev.length, plan: prev, segEnd: prev.length });
        return out;
      }
    }
    const seg = plan.segs.find(g => ms < g.t1) || plan.segs[plan.segs.length - 1];
    const u = Math.min(1, Math.max(0, (ms - seg.t0) / (seg.t1 - seg.t0)));
    let s = seg.s, rise = 1, speed = 0, segEnd = seg.s;
    if (seg.type === 'rise') rise = smooth(0, 1, u);
    else if (seg.type === 'settle') rise = 1 - smooth(0, 1, u);
    else if (seg.type === 'walk') {
      s = lerp(seg.s0, seg.s1, easeLeg(u)); segEnd = seg.s1;
      const vm = 1 / (1 - RAMP);
      speed = (seg.s1 - seg.s0) / ((seg.t1 - seg.t0) / 1000) * (u < RAMP ? vm * u / RAMP : u > 1 - RAMP ? vm * (1 - u) / RAMP : vm);
    }
    pathAt(plan, s, out);
    if (seg.type === 'rise' || (seg.type === 'halt' && s === 0)) out.heading = plan.start.heading;
    if (seg.type === 'settle' || (seg.type === 'halt' && s >= plan.length)) out.heading = plan.end.heading;
    Object.assign(out, { mode: seg.type, s, rise, moving: speed > 0.05, speed, plan, segEnd });
    return out;
  }

  // ── The body ────────────────────────────────────────────────────
  const hairDensity = isMobile ? 0.5 : 1;
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1b1815, roughness: 1, metalness: 0 });
  const hairMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  const toothMat = new THREE.MeshStandardMaterial({ color: 0x9d9584, roughness: 0.7 });
  const hairUniforms = { uShogTime: { value: 0 }, uShogWind: { value: new THREE.Vector2(0.8, 0.3) }, uShogSwing: { value: 0 } };
  hairMat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, hairUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aHang; attribute float aLen; attribute float aPhase; attribute float aStiff;
        uniform float uShogTime; uniform vec2 uShogWind; uniform float uShogSwing;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          // Hair hangs under gravity whatever the limb is doing, and sways.
          mat3 toLocal = transpose(mat3(modelMatrix));
          float h2 = aHang * aHang;
          vec3 down = toLocal * vec3(0.0, -1.0, 0.0);
          float sway = sin(uShogTime * 0.7 + aPhase) + 0.5 * sin(uShogTime * 1.9 + aPhase * 2.3);
          vec3 side = toLocal * vec3(uShogWind.x, 0.0, uShogWind.y);
          transformed += down * aLen * 0.9 * h2 * aStiff;
          transformed += side * aLen * h2 * (0.05 * sway + uShogSwing * 0.12 * sin(uShogTime * 2.4 + aPhase));
        }`);
  };
  hairMat.customProgramCacheKey = () => 'shoggoth-hair';

  // Lumpy ellipsoid.
  function blob(r, c, rot = 0, seed = 1, wS = 28, hS = 18) {
    const g = new THREE.SphereGeometry(1, wS, hS);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = 1 + 0.07 * Math.sin(x * 5.1 + seed) * Math.cos(z * 4.3 + y * 2.1) + 0.05 * Math.sin(y * 9.3 + z * 7.1 + seed * 2);
      p.setXYZ(i, x * r[0] * n, y * r[1] * n, z * r[2] * n);
    }
    if (rot) g.rotateX(rot);
    g.translate(c[0], c[1], c[2]);
    g.computeVertexNormals();
    return g;
  }
  function merge(geos) {
    let nv = 0, ni = 0;
    for (const g of geos) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint32Array(ni);
    let v = 0, k = 0;
    for (const g of geos) {
      pos.set(g.attributes.position.array, v * 3); nor.set(g.attributes.normal.array, v * 3);
      const n = g.attributes.position.count;
      if (g.index) for (let i = 0; i < g.index.count; i++) idx[k++] = g.index.array[i] + v;
      else for (let i = 0; i < n; i++) idx[k++] = i + v;
      v += n;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    return out;
  }

  // Hair: ribbons rooted on a surface, sticking out a little and then
  // hanging (the hanging is done in the vertex shader).
  const hairRand = rng(0x5b0991);
  const hr = (a, b) => a + (b - a) * hairRand();
  const _side = new THREE.Vector3(), _ref = new THREE.Vector3(), _n = new THREE.Vector3();
  function hair(strands) {
    const SEG = 3, ROWS = SEG + 1;
    const n = strands.length;
    const pos = new Float32Array(n * ROWS * 2 * 3), nor = new Float32Array(n * ROWS * 2 * 3), col = new Float32Array(n * ROWS * 2 * 3);
    const hang = new Float32Array(n * ROWS * 2), len = new Float32Array(n * ROWS * 2), phase = new Float32Array(n * ROWS * 2), stiff = new Float32Array(n * ROWS * 2);
    const idx = new Uint32Array(n * SEG * 6);
    let v = 0, k = 0;
    for (const st of strands) {
      _n.fromArray(st.n).normalize();
      _ref.set(hairRand() - 0.5, hairRand() - 0.5, hairRand() - 0.5);
      _side.crossVectors(_n, _ref).normalize();
      const ph = hairRand() * 6.283;
      const shade = hr(0.55, 1.15);
      const base = v;
      for (let r = 0; r < ROWS; r++) {
        const t = r / SEG;
        const w = st.w * (1 - 0.85 * t) / 2;
        const out = st.len * st.out * t;
        for (const sgn of [-1, 1]) {
          pos[v * 3] = st.p[0] + _n.x * out + _side.x * w * sgn;
          pos[v * 3 + 1] = st.p[1] + _n.y * out + _side.y * w * sgn;
          pos[v * 3 + 2] = st.p[2] + _n.z * out + _side.z * w * sgn;
          nor[v * 3] = _n.x; nor[v * 3 + 1] = _n.y; nor[v * 3 + 2] = _n.z;
          // Dark at the root, a little greyer and browner at the tips (linear).
          const c = shade * (0.012 + 0.03 * t);
          col[v * 3] = c * 1.08; col[v * 3 + 1] = c; col[v * 3 + 2] = c * 0.88;
          hang[v] = t; len[v] = st.len; phase[v] = ph; stiff[v] = st.stiff ?? 1;
          v++;
        }
      }
      for (let r = 0; r < SEG; r++) {
        const a = base + r * 2;
        idx[k++] = a; idx[k++] = a + 1; idx[k++] = a + 2;
        idx[k++] = a + 1; idx[k++] = a + 3; idx[k++] = a + 2;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aHang', new THREE.BufferAttribute(hang, 1));
    g.setAttribute('aLen', new THREE.BufferAttribute(len, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    g.setAttribute('aStiff', new THREE.BufferAttribute(stiff, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    g.boundingSphere.radius += 70;
    return g;
  }
  // Strands scattered over an ellipsoid (centre c, radii r), skipping where skip() says.
  function ellipsoidStrands(list, count, c, r, lenA, lenB, opts = {}) {
    count = Math.round(count * hairDensity);
    for (let i = 0; i < count; i++) {
      const u = hr(-1, 1), a = hr(0, Math.PI * 2), q = Math.sqrt(1 - u * u);
      const d = [q * Math.cos(a), u, q * Math.sin(a)];
      if (opts.skip && opts.skip(d)) continue;
      const p = [c[0] + d[0] * r[0] * 1.02, c[1] + d[1] * r[1] * 1.02, c[2] + d[2] * r[2] * 1.02];
      const nrm = [d[0] / r[0], d[1] / r[1], d[2] / r[2]];
      // Shaggy: hair grows in clumps of like length, longest underneath.
      const clump = 0.5 + 0.5 * Math.sin(d[0] * 7.3 + d[1] * 3.1) * Math.sin(d[2] * 6.1 - d[1] * 4.7 + 1.3);
      const under = opts.under ? lerp(1 + opts.under, 1 - opts.under * 0.6, (d[1] + 1) / 2) : 1;
      list.push({ p, n: nrm, len: hr(lenA, lenB) * (0.55 + 0.9 * clump) * under, w: hr(3.5, 7.5) * (opts.wide || 1), out: opts.out ?? 0.32, stiff: opts.stiff ? opts.stiff(d) : 1 });
    }
  }

  const root = new THREE.Group();
  root.name = 'shoggoth';
  root.rotation.order = 'YXZ';
  const body = new THREE.Group();
  root.add(body);

  // Torso: a hump of shoulders, a long sagging middle and haunches.
  const torsoParts = [
    { c: [0, 10, 46], r: [44, 46, 58] },     // shoulders and hump
    { c: [0, 0, -10], r: [36, 38, 50] },     // middle
    { c: [0, -2, -60], r: [36, 38, 42] },    // haunches
    { c: [0, -16, 98], r: [24, 26, 46], rot: 0.55 } // neck
  ];
  body.add(new THREE.Mesh(merge(torsoParts.map((t, i) => blob(t.r, t.c, t.rot || 0, i + 1))), bodyMat));
  const torsoHair = [];
  for (const t of torsoParts) {
    ellipsoidStrands(torsoHair, t === torsoParts[3] ? 520 : 1300, t.c, t.r, 16, 44, {
      under: 0.55,
      // A ragged crest of stiffer, spikier hair along the hump.
      stiff: d => (d[1] > 0.8 && t.c[2] > 0 ? 0.25 : 1)
    });
  }
  body.add(new THREE.Mesh(hair(torsoHair), hairMat));

  // Head: a long, strange dog's skull, half lost in hair, the jaw hanging open.
  const head = new THREE.Group();
  head.position.set(0, -40, 136);
  head.scale.setScalar(1.3);
  head.rotation.order = 'YXZ';
  body.add(head);
  const skull = [
    { c: [0, 0, 0], r: [26, 23, 30] },
    { c: [0, -5, 36], r: [15, 12, 40] },   // muzzle
    { c: [0, 6, 18], r: [20, 10, 22] }     // brow
  ];
  head.add(new THREE.Mesh(merge(skull.map((t, i) => blob(t.r, t.c, 0, i + 7, 22, 14))), bodyMat));
  const jaw = new THREE.Group();
  jaw.position.set(0, -12, 6);
  head.add(jaw);
  jaw.add(new THREE.Mesh(blob([12, 6, 38], [0, -4, 30], 0, 11, 18, 10), bodyMat));
  const teeth = [];
  const toothGeo = new THREE.ConeGeometry(1.8, 9, 5);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const z = 14 + i * 6.5, x = side * (11.5 - i * 0.55);
      const up = toothGeo.clone().rotateX(Math.PI).translate(x, -16, z + 3); // from the upper jaw, down
      const dn = toothGeo.clone().scale(1, 0.8 + 0.4 * ((i * 7) % 3) / 2, 1).translate(x * 0.92, 2, z);
      teeth.push({ g: up, jaw: false }, { g: dn, jaw: true });
    }
  }
  head.add(new THREE.Mesh(merge(teeth.filter(t => !t.jaw).map(t => t.g)), toothMat));
  jaw.add(new THREE.Mesh(merge(teeth.filter(t => t.jaw).map(t => t.g)), toothMat));
  const headHair = [];
  ellipsoidStrands(headHair, 520, [0, 2, 2], [27, 24, 32], 12, 30, { under: 0.4, skip: d => d[2] > 0.75 && d[1] < 0.2 });
  ellipsoidStrands(headHair, 200, [0, -2, 30], [15, 12, 34], 8, 18, { skip: d => d[1] < -0.2 });
  head.add(new THREE.Mesh(hair(headHair), hairMat));
  const jawHair = [];
  ellipsoidStrands(jawHair, 260, [0, -4, 26], [12, 6, 34], 24, 52, { skip: d => d[1] > 0.1 });   // the beard
  jaw.add(new THREE.Mesh(hair(jawHair), hairMat));

  // Legs: two long segments each, shaggy, with a heavy paw.
  function limb(length, r0, r1, nHair, lenA, lenB) {
    const g = new THREE.CylinderGeometry(r1, r0, length, 12, 6).translate(0, length / 2, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), w = 1 + 0.1 * Math.sin(y * 0.11) + 0.08 * Math.sin(y * 0.37 + p.getX(i) * 0.2);
      p.setX(i, p.getX(i) * w); p.setZ(i, p.getZ(i) * w);
    }
    g.computeVertexNormals();
    const st = [];
    const count = Math.round(nHair * hairDensity);
    for (let i = 0; i < count; i++) {
      const y = hr(0.02, 0.98) * length, a = hr(0, Math.PI * 2), r = lerp(r0, r1, y / length) * 1.05;
      st.push({ p: [Math.cos(a) * r, y, Math.sin(a) * r], n: [Math.cos(a), 0.15, Math.sin(a)], len: hr(lenA, lenB), w: hr(2.5, 5), out: 0.25 });
    }
    return { g, hair: hair(st) };
  }
  const upperParts = limb(UPPER, 19, 12, 900, 10, 24);
  const lowerParts = limb(LOWER, 12, 6.5, 760, 6, 16);
  const pawGeo = merge([blob([15, 9, 20], [0, 4, 6], 0, 21, 14, 8), ...[-1, 0, 1].map(k => new THREE.ConeGeometry(2.6, 16, 5).rotateX(Math.PI / 2).translate(k * 8, 0, 26))]);
  const legs = LEGS.map(L => {
    const upper = new THREE.Group(), lower = new THREE.Group(), paw = new THREE.Mesh(pawGeo, bodyMat);
    upper.add(new THREE.Mesh(upperParts.g, bodyMat), new THREE.Mesh(upperParts.hair, hairMat));
    lower.add(new THREE.Mesh(lowerParts.g, bodyMat), new THREE.Mesh(lowerParts.hair, hairMat));
    return {
      ...L, upper, lower, paw,
      foot: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(),
      stepping: false, stepT: 0, stepDur: 2.5, placed: false
    };
  });
  const world = new THREE.Group();
  world.name = 'shoggoth-legs';
  for (const l of legs) world.add(l.upper, l.lower, l.paw);
  scene.add(root, world);
  for (const obj of [root, world]) obj.traverse(m => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false; } });

  // ── Live state ──────────────────────────────────────────────────
  const pose = {};
  const _p = {}, _fwdPose = {};
  const _hip = new THREE.Vector3(), _knee = new THREE.Vector3(), _dir = new THREE.Vector3(), _pole = new THREE.Vector3();
  const _perp = new THREE.Vector3(), _tmp = new THREE.Vector3(), _q = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0);
  const _bodyTop = new THREE.Vector3();
  let gaitPhase = 0, lastStepSlot = 0, lastS = null, lastPlanDay = null, lastMs = null;
  let stepTurn = 0;
  const shake = { pitch: 0, yaw: 0, y: 0 };
  let tremor = 0, hush = 0, seenTime = 0, felt = 0;
  const pending = [];   // footfalls on their way to the player: { at, shake, sound, pan }
  let swingAmt = 0;

  // Neutral foot spot for leg i at a body pose (world x, z).
  function neutral(i, x, z, heading, rise, out) {
    const L = legs[i];
    const fx = lerp(L.lie[0], L.stand[0], rise), fz = lerp(L.lie[1], L.stand[1], rise);
    const c = Math.cos(heading), s = Math.sin(heading);
    out.x = x + fx * c + fz * s;
    out.z = z - fx * s + fz * c;
    out.y = heightAt(out.x, out.z);
    return out;
  }
  const _nt = new THREE.Vector3();

  function startStep(L, i, target, dur) {
    L.from.copy(L.foot); L.to.copy(target);
    L.stepping = true; L.stepT = 0; L.stepDur = dur;
  }

  function solveLeg(L) {
    // Hip in world space.
    _hip.fromArray(L.hip);
    root.localToWorld(_hip);
    const a = UPPER, b = LOWER;
    _dir.subVectors(L.foot, _hip);
    let d = _dir.length();
    _dir.divideScalar(Math.max(d, 1e-3));
    d = Math.min(a + b - 0.5, Math.max(Math.abs(a - b) + 2, d));
    // Knees go up and outward, like a crab's.
    _pole.set(L.side * lerp(1.8, 1.0, L.rise), lerp(0.3, 1.35, L.rise), 0.1).applyQuaternion(root.quaternion);
    _perp.copy(_pole).addScaledVector(_dir, -_pole.dot(_dir)).normalize();
    const x = (a * a - b * b + d * d) / (2 * d), y = Math.sqrt(Math.max(0, a * a - x * x));
    _knee.copy(_hip).addScaledVector(_dir, x).addScaledVector(_perp, y);
    const end = _tmp.copy(_hip).addScaledVector(_dir, d);
    L.upper.position.copy(_hip);
    L.upper.quaternion.setFromUnitVectors(_Y, _perp.subVectors(_knee, _hip).normalize());
    L.lower.position.copy(_knee);
    L.lower.quaternion.setFromUnitVectors(_Y, _perp.subVectors(end, _knee).normalize());
    L.paw.position.copy(L.foot);
    L.paw.rotation.set(0, root.rotation.y, 0);
  }

  function lineOfSight(cx, cy, cz, tx, ty, tz) {
    for (let k = 1; k < 28; k++) {
      const f = k / 28;
      const x = lerp(cx, tx, f), y = lerp(cy, ty, f), z = lerp(cz, tz, f);
      if (analyticHeight(x, z) > y + 2) return false;
    }
    return true;
  }

  const NOTES = {
    first: 'Something walked across the mountains in the dark, and it was bigger than they are. Four legs, bent out at the knee like a crab’s, a long hanging coat of hair, and a head like a dog’s that is not a dog. The ground shook with every step. It did not look my way. I don’t think it knows I am here at all. A word came to me and I have written it down: Shoggoth.',
    again: [
      'The Shoggoth again, out over the peaks. It stood a long time with its head down, as if listening to the ground. Then it went on, faster than a horse.',
      'I saw the Shoggoth cross a whole valley in the time it took me to find my pencil.',
      'The Shoggoth, a long way off, against the sky. Its hair hangs off it like weed off a drowned thing.',
      'The Shoggoth went by. Everything stopped singing until it was gone.'
    ],
    tremor: 'The ground shook. Once, and then again, slow as footsteps, and every bird and insect stopped at once. I could not see anything. I stood very still until it passed.',
    lair: 'It is lying in a hollow high in the mountains, like a hill of wet black hair. It breathes. Close to, it smells of peat and old rain. Nothing sings anywhere near it.'
  };

  /**
   * @param {number} dt
   * @param {object} env
   * @param {THREE.Camera} env.camera
   * @param {Date} env.now
   * @param {number} env.elapsed
   * @param {number} env.daylight  0–1
   * @param {number} env.night     0–1
   * @param {number} env.moon      0–1 moonlight
   * @param {{x:number,z:number}} env.player
   * @param {object} [env.audio]
   * @param {object} [env.journal]
   * @param {boolean} [env.inCave]
   */
  function update(dt, env) {
    const ms = env.now.getTime() + (api.debugOffset || 0);
    // Its steps keep the clock's time (as its body does), not the frame's.
    const dtw = lastMs === null ? 0 : Math.min(0.5, Math.max(0, (ms - lastMs) / 1000));
    lastMs = ms;
    poseAt(ms, pose);
    const { x, z, heading, rise } = pose;
    if (lastPlanDay !== pose.plan.day || lastS === null || Math.abs(pose.s - lastS) > 600) {
      // First frame, a new night, or the tab slept: stand where it should be.
      for (let i = 0; i < 4; i++) { neutral(i, x, z, heading, rise, legs[i].foot); legs[i].stepping = false; legs[i].placed = true; }
      lastS = pose.s; lastPlanDay = pose.plan.day;
    }
    const ds = Math.max(0, pose.s - lastS);
    lastS = pose.s;
    const stride = STRIDE + 3 * Math.max(0, pose.speed - 8);
    gaitPhase += ds / stride;

    // ── Feet ──
    const speed = pose.speed;
    const stepDur = speed > 0.3 ? Math.min(4, Math.max(1.2, 0.25 * stride / speed)) : 3.2;
    const slot = Math.floor(gaitPhase * 4);
    if (slot !== lastStepSlot && pose.moving) {
      lastStepSlot = slot;
      const i = STEP_ORDER[((slot % 4) + 4) % 4];
      const L = legs[i];
      if (!L.stepping) {
        // Land where the foot will sit mid-stance: ahead along the path.
        const sAhead = Math.min(pose.segEnd, pose.s + speed * stepDur + 0.375 * stride);
        pathAt(pose.plan, sAhead, _fwdPose);
        neutral(i, _fwdPose.x, _fwdPose.z, _fwdPose.heading, rise, _nt);
        startStep(L, i, _nt, stepDur);
      }
    } else if (!pose.moving && !legs.some(l => l.stepping)) {
      // Standing or getting up or down: shuffle the worst-placed foot home.
      let worst = -1, err = 14;
      for (let k = 0; k < 4; k++) {
        const i = STEP_ORDER[(stepTurn + k) % 4];
        neutral(i, x, z, heading, rise, _nt);
        const e = Math.hypot(_nt.x - legs[i].foot.x, _nt.z - legs[i].foot.z);
        if (e > err) { err = e; worst = i; }
      }
      if (worst >= 0) { neutral(worst, x, z, heading, rise, _nt); startStep(legs[worst], worst, _nt, 3.4); stepTurn++; }
    }
    const px = env.player.x, pz = env.player.z;
    for (const L of legs) {
      if (L.stepping) {
        L.stepT += dtw / L.stepDur;
        const u = Math.min(1, L.stepT), e = u * u * (3 - 2 * u);
        const lift = (18 + 0.18 * L.from.distanceTo(L.to)) * Math.sin(Math.PI * u);
        L.foot.lerpVectors(L.from, L.to, e);
        L.foot.y = heightAt(L.foot.x, L.foot.z) + lift;
        if (u >= 1) {
          L.stepping = false;
          L.foot.copy(L.to);
          L.landed = true;
          // A footfall: felt through the ground first, then heard.
          const d = Math.hypot(L.foot.x - px, L.foot.z - pz);
          const fall = 1 / (1 + (d / 380) * (d / 380));
          if (fall > 0.004) {
            const t = env.elapsed;
            pending.push({ at: t + d / 1400, shake: fall * (0.6 + 0.4 * rise), sound: 0, pan: 0 });
            pending.push({ at: t + d / 340, shake: 0, sound: Math.min(1, 1.6 / (1 + (d / 700) * (d / 700))) * (0.6 + 0.4 * rise), pan: Math.sin((env.yaw || 0) + Math.PI - Math.atan2(L.foot.x - px, L.foot.z - pz)) });
          }
        }
      } else {
        L.foot.y = heightAt(L.foot.x, L.foot.z);
      }
    }

    // A foot that missed its turn (still in the air) and is left far behind goes again.
    if (pose.moving) {
      for (let i = 0; i < 4; i++) {
        const L = legs[i];
        if (!L.landed) continue;
        L.landed = false;
        neutral(i, x, z, heading, rise, _nt);
        if (Math.hypot(_nt.x - L.foot.x, _nt.z - L.foot.z) > 0.55 * stride) {
          const sAhead = Math.min(pose.segEnd, pose.s + speed * stepDur + 0.375 * stride);
          pathAt(pose.plan, sAhead, _fwdPose);
          startStep(L, i, neutral(i, _fwdPose.x, _fwdPose.z, _fwdPose.heading, rise, _nt), stepDur);
        }
      }
    }

    // ── Body: over the feet, leaning with the ground, breathing ──
    let fy = 0, front = 0, back = 0, left = 0, right = 0;
    for (let i = 0; i < 4; i++) {
      const n = neutral(i, x, z, heading, rise, _nt);
      fy += n.y;
      if (i < 2) front += n.y; else back += n.y;
      if (i % 2 === 0) left += n.y; else right += n.y;
    }
    fy /= 4;
    const t = env.elapsed;
    const breathe = Math.sin(t * 0.55) * (pose.mode === 'lying' ? 2.2 : 1.2);
    const creep = pose.moving ? smooth(9, 4, speed) * 10 : 0;   // lower when creeping
    const bob = pose.moving ? Math.sin(gaitPhase * Math.PI * 4) * 2.5 : 0;
    const groundUnder = heightAt(x, z);
    root.position.set(x, Math.max(fy, groundUnder - 10) + lerp(HIP_LIE, HIP_STAND, rise) - creep + bob + breathe * 0.4, z);
    root.rotation.set(Math.atan2((back - front) / 2, 290) * 0.8, heading, Math.atan2((right - left) / 2, 230) * 0.8);
    body.scale.set(1 + breathe * 0.004, 1 + breathe * 0.006, 1);
    root.updateMatrixWorld(true);

    // Head: low and searching; jaw hanging, working slowly.
    const idle = pose.moving ? 0 : 1;
    head.rotation.set(0.12 + 0.22 * idle + 0.15 * idle * (0.5 + 0.5 * Math.sin(t * 0.09)) + (1 - rise) * 0.35,
      (0.22 * Math.sin(t * 0.05) + 0.12 * Math.sin(t * 0.13)) * (0.4 + 0.6 * idle), 0.05 * Math.sin(t * 0.07));
    jaw.rotation.x = 0.22 + 0.1 * Math.sin(t * 0.21) + 0.06 * Math.sin(t * 0.57);
    for (let i = 0; i < 4; i++) { legs[i].rise = rise; solveLeg(legs[i]); }
    world.updateMatrixWorld(true);

    swingAmt += ((pose.moving ? Math.min(1, speed / 12) : 0) - swingAmt) * Math.min(1, dt * 0.5);
    hairUniforms.uShogTime.value = t;
    hairUniforms.uShogSwing.value = swingAmt;

    // Far beyond the view distance there is nothing to draw.
    const cam = env.camera.position;
    const dist = Math.hypot(x - cam.x, z - cam.z);
    root.visible = world.visible = dist < 7600 && !env.inCave;

    // ── Tremor and hush ──
    for (let k = pending.length - 1; k >= 0; k--) {
      const p = pending[k];
      if (env.elapsed < p.at) continue;
      if (p.shake) { tremor = Math.min(1.5, tremor + p.shake); if (p.shake > 0.02) felt = Math.max(felt, p.shake); }
      if (p.sound && env.audio && env.audio.thud) env.audio.thud(p.sound, p.pan);
      pending.splice(k, 1);
    }
    tremor *= Math.exp(-dt * 2.2);
    const q = tremor * (env.inCave ? 0.4 : 1);
    shake.pitch = q * 0.006 * (Math.sin(t * 41) * 0.6 + Math.sin(t * 23.3) * 0.4);
    shake.yaw = q * 0.004 * Math.sin(t * 33.7 + 1);
    shake.y = q * 0.07 * Math.sin(t * 29.1 + 2);
    const playerD = Math.hypot(x - px, z - pz);
    const hushTarget = pose.moving ? smooth(3200, 1300, playerD)
      : pose.mode === 'lying' ? smooth(800, 380, playerD) : smooth(2200, 900, playerD) * 0.85;
    hush += (hushTarget - hush) * Math.min(1, dt * (hushTarget > hush ? 0.6 : 0.012));

    // ── Seen? ──
    if (env.journal && !env.inCave) {
      _bodyTop.set(x, root.position.y + 40, z);
      // Seen only if you are looking its way, it is big enough on screen to
      // make out, and there is light (and clear enough air) to see it by.
      const light = Math.max(env.daylight, 0.2 + 0.5 * (env.moon || 0) * env.night, 1 - env.night * 0.85);
      let reach = 450 + 2750 * Math.min(1, light);
      if (env.fog) reach = Math.min(reach, 1.6 / env.fog);
      const size = (200 / Math.max(1, dist)) / (2 * Math.tan(env.camera.fov * Math.PI / 360)) * (env.viewHeight || 800);
      let seen = false;
      if (dist < reach && size > 45) {
        _tmp.set(x, root.position.y, z).project(env.camera);
        if (_tmp.z < 1 && Math.abs(_tmp.x) < 0.6 && Math.abs(_tmp.y) < 0.75) {
          seen = lineOfSight(cam.x, cam.y, cam.z, _bodyTop.x, _bodyTop.y, _bodyTop.z)
            && lineOfSight(cam.x, cam.y, cam.z, x, root.position.y, z);
        }
      }
      seenTime = seen ? seenTime + dt : Math.max(0, seenTime - dt * 0.2);
      if (seenTime > 2.5) {
        const J = env.journal;
        if (pose.mode === 'lying' || pose.rise < 0.5) {
          // Asleep it is only a dark hill, unless you are close enough to see it breathe.
          if (dist < 900) J.record('shoggoth:lair', 'strange', 'Where the Shoggoth sleeps', NOTES.lair, x, z, J.has('shoggoth:lair') ? null : ['SOMETHING VAST', 'Asleep in the hollow', 'It does not know you are here']);
        } else if (!J.has('shoggoth:first')) {
          J.record('shoggoth:first', 'strange', 'The Shoggoth', NOTES.first, x, z, ['SOMETHING VAST', 'The Shoggoth', 'It does not know you are here']);
          if (J.mark) J.mark('shoggoth:night:' + pose.plan.day);
        } else {
          const n = pose.plan.day;
          if (!J.has('shoggoth:night:' + n)) {
            J.record('shoggoth:night:' + n, 'strange', 'The Shoggoth', NOTES.again[hash(n) % NOTES.again.length], x, z);
          }
        }
      }
      if (felt > 0.05 && !env.journal.has('shoggoth:first') && !env.journal.has('shoggoth:tremor') && seenTime < 0.5) {
        env.journal.record('shoggoth:tremor', 'strange', 'Footsteps under the ground', NOTES.tremor, px, pz);
      }
    }
    felt *= Math.exp(-dt);
  }

  const api = {
    update,
    shake,
    /** ?debug: shift its clock (ms) to see it at another time. */
    debugOffset: 0,
    /** 0–1: how silent the wild things around you have gone. */
    get hush() { return hush; },
    /** Where it is (and what it is doing) now, or at any time ms. */
    where: (ms = Date.now()) => { const p = poseAt(ms, {}); return { x: p.x, z: p.z, heading: p.heading, mode: p.mode, rise: p.rise, speed: p.speed }; },
    lairs,
    planNight,
    root, legs, world
  };
  return api;
}
