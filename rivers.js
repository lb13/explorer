// Rivers: one main river and its tributaries.
//
// The main river rises in a high valley on the south flank of the northern
// range, tumbles down to the lowland as a rocky mountain stream, then winds
// south through the middle of the land and east past the south-east highlands,
// cutting a short gorge there, to reach the sea. Three tributaries join it:
// the beck that drains the western mountain tarn, the slow outflow of the lake
// district, and a stream from the north-east lake. Smaller becks follow the
// land's own drainage lines into it, and one runs from the south-east hills
// straight to the sea.
//
// Courses were found offline as least-cost routes over the land (cheap through
// low ground, dear to climb) and are fixed here as control points, so the
// world is identical on every device. At run time each course is smoothed and
// given meanders, which swing widest on flat ground and straighten where it is
// steep. The water level falls monotonically from source to mouth (and to the
// level of the river it joins); where it falls fast there are rapids.
//
// The banks depend on the place: outside bends are steep cut banks, inside
// bends gravel bars, wet lowland gets low marshy banks, and where the river has
// had to cut deep through high ground it runs between rocky canyon walls.
//
// No three.js in here: plain numbers, so it can be tested outside the page.

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const DS = 4;            // metres between samples
const CELL = 16;         // spatial grid for nearest-sample lookups
const HALF = 6200;       // grid covers ±HALF
const REACH = 170;       // how far from a river its carving can reach

// [x, z] control points. Widths are metres at the source and mouth.
const COURSES = [
  {
    name: 'main', w0: 5, w1: 21, depth: 2.0, mouthStraight: 120,
    ctrl: [[-1280, -4280], [-1080, -3800], [-1080, -3680], [-1200, -3360], [-1240, -3040], [-1640, -2080], [-1600, -1960],
      [-1720, -1440], [-1280, -400], [-1160, 120], [-1200, 200], [-1160, 400], [-840, 1160], [-800, 1440], [-720, 1600],
      [-720, 1800], [-560, 2200], [-320, 2200], [120, 2360], [720, 2400], [1080, 2520], [1400, 2520], [1560, 2440],
      [1800, 2480], [2200, 2320], [2480, 2320], [2840, 2160], [2960, 2160], [3440, 1920], [4080, 1720], [4440, 1680], [5480, 1760]],
    // Where the land closes in: the mountain stream below the source, and the
    // gorge past the south-east highlands. {s: metres along, r: reach, k: tightness}
    tight: [{ s: 250, r: 750, k: 3, off: 700 }, { s: 11300, r: 650, k: 2.2, off: 250 }]
  },
  // The tarn in the western mountains spills over its rim and falls steeply.
  { name: 'tarn', fromLake: [-3950, -1150], w0: 3, w1: 7, depth: 0.9, phase: 1.3,
    ctrl: [[-3858, -1152], [-3840, -1160], [-3600, -1400], [-3120, -1640], [-2200, -1320], [-1720, -1440]] },
  // The lake district drains east, slow and winding.
  { name: 'lakes', fromLake: [-2650, 3300], w0: 6, w1: 10, depth: 1.2, phase: 0.4,
    ctrl: [[-2300, 3212], [-2280, 3200], [-2120, 3120], [-2040, 3160], [-1680, 3000], [-1480, 3000], [-1040, 2800], [-960, 2640], [-640, 2480], [-520, 2240]] },
  // From the north-east lake round the central fells.
  { name: 'fells', fromLake: [2350, -2150], w0: 5, w1: 11, depth: 1.1, phase: 2.2,
    ctrl: [[2326, -1745], [2320, -1720], [1800, -1880], [1400, -1800], [1000, -1600], [840, -1360], [600, -1120], [400, -800], [-520, -280], [-760, -80], [-1160, -80]] },
  // Becks: where the land itself drains. Found offline by routing water over
  // the landform (pits filled, each cell draining to its lowest neighbour,
  // flow accumulated downhill) and keeping the biggest catchments that no
  // river above already drains; fixed here like the rest.
  // Off the western massif, the largest of them (about 10 km² of hill),
  // through the lake in the foothills.
  { name: 'westbeck', beck: true, fromLake: [-3700, 2050], w0: 3, w1: 6, depth: 0.8, phase: 0.9,
    ctrl: [[-3765, 2190], [-3790, 2210], [-3850, 2250], [-3750, 2300], [-3650, 2300], [-3550, 2350], [-3450, 2300], [-3400, 2400], [-3400, 2500], [-3500, 2600],
      [-3450, 2700], [-3350, 2750], [-3250, 2750], [-3150, 2850], [-3050, 2900], [-2950, 2900], [-2850, 2800], [-2750, 2800], [-2650, 2750], [-2550, 2650],
      [-2500, 2550], [-2400, 2450], [-2300, 2350], [-2200, 2250], [-2100, 2150], [-2000, 2050], [-1900, 1950], [-1800, 1850], [-1700, 1750], [-1600, 1650],
      [-1500, 1550], [-1400, 1450], [-1300, 1350], [-1200, 1250], [-1100, 1150], [-1000, 1050]] },
  // A slow lowland stream east across the middle country to the estuary.
  { name: 'midbeck', beck: true, w0: 2, w1: 6, depth: 0.8, phase: 2.7,
    ctrl: [[150, -400], [250, -450], [350, -500], [450, -500], [550, -600], [650, -650], [750, -750], [850, -650], [950, -550], [1050, -500],
      [1100, -400], [1200, -300], [1300, -300], [1400, -350], [1500, -450], [1600, -350], [1700, -250], [1800, -300], [1900, -300], [2000, -250],
      [2100, -150], [2200, -50], [2300, 50], [2400, 150], [2500, 250], [2600, 350], [2700, 450], [2800, 550], [2900, 650], [3000, 750],
      [2950, 850], [3000, 950], [3100, 1050], [3200, 1150], [3300, 1250], [3400, 1300], [3500, 1400], [3600, 1500], [3700, 1550], [3800, 1650],
      [3900, 1700]] },
  // Down the hollow north of the main river's middle reach.
  { name: 'hollowbeck', beck: true, w0: 1.6, w1: 4.5, depth: 0.7, phase: 1.9,
    ctrl: [[-200, 1100], [-300, 1200], [-350, 1300], [-350, 1400], [-250, 1500], [-150, 1550], [-50, 1600], [50, 1650], [150, 1600], [250, 1600],
      [350, 1550], [450, 1600], [550, 1600], [650, 1500], [750, 1550], [850, 1550], [950, 1550], [1050, 1550], [1150, 1550], [1250, 1650],
      [1350, 1750], [1450, 1800], [1550, 1900], [1650, 2000], [1650, 2100], [1700, 2200], [1800, 2300], [1850, 2350]] },
  // Two short burns off the southern hills.
  { name: 'southburn', beck: true, w0: 1.4, w1: 3.5, depth: 0.6, phase: 0.2,
    ctrl: [[1950, 3600], [1950, 3500], [1950, 3400], [1900, 3300], [1850, 3200], [1800, 3100], [1900, 3000], [1950, 2900], [1850, 2800], [1850, 2700],
      [1850, 2600], [1900, 2550]] },
  { name: 'shoreburn', beck: true, w0: 1.4, w1: 3.5, depth: 0.6, phase: 3.1,
    ctrl: [[4000, 2950], [4000, 2850], [4000, 2750], [4000, 2650], [4050, 2550], [4150, 2450],
      [4200, 2350], [4200, 2250], [4250, 2150], [4250, 2050], [4200, 1950], [4300, 1850], [4300, 1750]] },
  // The south-east hills drain straight to the sea, not to the river.
  { name: 'seabeck', beck: true, toSea: true, w0: 2, w1: 7, depth: 0.9, phase: 1.1, mouthStraight: 40,
    ctrl: [[1300, -4450], [1400, -4500], [1500, -4500], [1600, -4450], [1700, -4450], [1800, -4400], [1900, -4350], [2000, -4350], [2100, -4350], [2200, -4350],
      [2300, -4450], [2400, -4550], [2500, -4650], [2600, -4750], [2700, -4800], [2800, -4800], [2900, -4850], [3000, -4850], [3100, -4800], [3200, -4900],
      [3300, -5000], [3400, -5100], [3500, -5150], [3600, -5150], [3700, -5200], [3800, -5250], [3900, -5350], [4000, -5300], [4100, -5200], [4200, -5100],
      [4300, -5000], [4300, -4900], [4400, -4800], [4400, -4700], [4350, -4600], [4250, -4500], [4300, -4400], [4400, -4300], [4500, -4200], [4600, -4100],
      [4700, -4000]] },
];

// ── Geometry helpers ───────────────────────────────────────────────
function catmull(points, step) {
  // Centripetal Catmull–Rom through the points, sampled about every `step` m.
  const out = [];
  const P = [points[0], ...points, points[points.length - 1]];
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
    const d = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.max(1, Math.ceil(d / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, e) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - e) * t2 + (-a + 3 * b - 3 * c + e) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(points[points.length - 1].slice(0, 2));
  return out;
}
function resample(pts, step) {
  const out = [pts[0].slice()];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let t = step - carry;
    while (t <= seg) {
      const u = t / seg;
      out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
      t += step;
    }
    carry = seg - (t - step);
  }
  const last = pts[pts.length - 1];
  if (Math.hypot(last[0] - out[out.length - 1][0], last[1] - out[out.length - 1][1]) > step * 0.3) out.push(last.slice());
  return out;
}
function boxSmooth(pts, radius) {
  // Moving average along the line (keeps the ends fixed).
  const n = pts.length, out = pts.map(p => p.slice());
  for (let i = 1; i < n - 1; i++) {
    const r = Math.min(radius, i, n - 1 - i);
    let sx = 0, sz = 0;
    for (let k = -r; k <= r; k++) { sx += pts[i + k][0]; sz += pts[i + k][1]; }
    out[i][0] = sx / (2 * r + 1); out[i][1] = sz / (2 * r + 1);
  }
  return out;
}
function smoothArray(a, radius) {
  const n = a.length, out = new Float32Array(n);
  let sum = 0, cnt = 0;
  // Running window average.
  for (let i = 0; i < Math.min(n, radius); i++) { sum += a[i]; cnt++; }
  for (let i = 0; i < n; i++) {
    if (i + radius < n) { sum += a[i + radius]; cnt++; }
    if (i - radius - 1 >= 0) { sum -= a[i - radius - 1]; cnt--; }
    out[i] = sum / cnt;
  }
  return out;
}
// A cheap deterministic hash in [0, 1).
const hash = (a, b) => { const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return h - Math.floor(h); };

/**
 * Stage one: the main river's unmeandered course, enough for the land to be
 * shaped around it (mountains part for its valley).
 */
export function createRivers(courses = COURSES) {
  const base = courses.map(c => boxSmooth(resample(catmull(c.ctrl, 6), 25), 2));

  // Valley distance field around the rivers, on a 50 m grid. 'Tight'
  // upland and gorge stretches report a larger distance, so the mountains
  // close in around them instead of parting for a broad valley.
  const VG = 50, VN = Math.round(2 * HALF / VG) + 1;
  // valley: the main river's (the mountains part for it); valleyAll adds
  // the tributaries' narrower valleys (the hills are worn down along them).
  const valley = new Float32Array(VN * VN).fill(1e9), valleyAll = new Float32Array(VN * VN).fill(1e9);
  for (const [cIdx, main] of base.entries()) {
    const spec = courses[cIdx];
    // Becks follow the land's drainage; they do not shape it.
    if (spec.beck) continue;
    let s = 0;
    for (let i = 0; i < main.length; i++) {
      if (i) s += Math.hypot(main[i][0] - main[i - 1][0], main[i][1] - main[i - 1][1]);
      const [k0, off] = valleyTightness(spec, s);
      const k = k0 * (cIdx === 0 ? 1 : 1.7);
      const [px, pz] = main[i];
      const R = Math.max(0, 1100 - off) / k;
      const ci = Math.round((px + HALF) / VG), cj = Math.round((pz + HALF) / VG), cr = Math.ceil(R / VG) + 1;
      for (let j = Math.max(0, cj - cr); j <= Math.min(VN - 1, cj + cr); j++) {
        for (let q = Math.max(0, ci - cr); q <= Math.min(VN - 1, ci + cr); q++) {
          const d = Math.hypot(-HALF + q * VG - px, -HALF + j * VG - pz) * k + off;
          const at = j * VN + q;
          if (cIdx === 0 && d < valley[at]) valley[at] = d;
          if (d < valleyAll[at]) valleyAll[at] = d;
        }
      }
    }
  }
  const field = a => (x, z) => {
    const fx = clamp((x + HALF) / VG, 0, VN - 1.001), fz = clamp((z + HALF) / VG, 0, VN - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * VN + i;
    return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + VN] * (1 - u) + a[k + VN + 1] * u) * v;
  };
  const valleyDistance = field(valley), valleyDistanceAll = field(valleyAll);

  return { courses, base, valleyDistance, valleyDistanceAll, finish: o => finishRivers(courses, base, o) };
}

// How tightly the land hugs the main river at distance s along it.
// Returns [k, off]: distances are scaled by k and raised by off, so the
// mountains part less (or hardly at all) for the river there.
function valleyTightness(spec, s) {
  let k = 1, off = 0;
  for (const t of spec.tight || []) {
    const w = 1 - smooth(t.r * 0.6, t.r, Math.abs(s - t.s));
    k = Math.max(k, 1 + (t.k - 1) * w); off = Math.max(off, (t.off || 0) * w);
  }
  return [k, off];
}

/**
 * Stage two, once the land exists: meanders, widths, water levels, banks, and
 * fast lookups.
 * @param {object} o
 * @param {(x:number,z:number)=>number} o.height     land before the rivers are cut
 * @param {(x:number,z:number)=>string} o.biomeAt
 * @param {(x:number,z:number)=>{level:number}|null} o.lakeAt
 * @param {number} o.seaLevel
 */
function finishRivers(courses, base, o) {
  const rivers = [];
  for (const [id, spec] of courses.entries()) {
    // Ground slope along the unmeandered course decides how much it meanders.
    let line = resample(base[id], DS);
    // A tributary ends in the main river's actual (meandering) channel.
    if (id > 0 && !spec.toSea) {
      const end = line[line.length - 1], h = nearestOn(rivers[0], end[0], end[1]);
      if (h.d > 2) line = resample([...line, [rivers[0].S.x[h.i], rivers[0].S.z[h.i]]], DS);
    }
    const n0 = line.length;
    const g = new Float32Array(n0);
    for (let i = 0; i < n0; i++) g[i] = o.height(line[i][0], line[i][1]);
    const grade = new Float32Array(n0);
    for (let i = 0; i < n0; i++) { const a = Math.max(0, i - 20), b = Math.min(n0 - 1, i + 20); grade[i] = Math.abs(g[a] - g[b]) / ((b - a) * DS); }
    const gradeS = smoothArray(grade, 60);
    // Normals of the base line.
    const nx = new Float32Array(n0), nz = new Float32Array(n0);
    for (let i = 0; i < n0; i++) {
      const a = line[Math.max(0, i - 3)], b = line[Math.min(n0 - 1, i + 3)];
      const tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz) || 1;
      nx[i] = -tz / l; nz[i] = tx / l;
    }
    const width = s => spec.w0 + (spec.w1 - spec.w0) * Math.pow(smooth(0, 1, s), 0.7);
    // Meanders: a sine-generated curve, the shape real meanders take. The
    // channel's heading swings to and fro across the valley's line (most on
    // the flat, hardly at all where it is steep), with a little skew and
    // fullness (Kinoshita's terms), so bends are round, lean downstream and
    // differ one from the next. X runs along the valley line, Y across it.
    let ph = spec.phase || 0, ph2 = (spec.phase || 0) * 1.7 + 0.5;
    const total = (n0 - 1) * DS, Xs = [], Ys = [], lams = [];
    let X = 0, Y = 0;
    while (X < total) {
      const fi = Math.min(n0 - 1, Math.floor(X / DS)), w = width(fi / (n0 - 1));
      const bend = Math.floor(ph / Math.PI);
      const lam = 16 * w * (0.65 + 0.7 * hash(id + 1, bend));
      const flat = 1 - smooth(0.006, 0.035, gradeS[fi]);
      const ends = smooth(0, 120, X) * smooth(0, (spec.mouthStraight || 30) * DS, total - X);
      // Reaches of tight loops and straighter runs.
      const slow = 0.5 + 0.3 * Math.sin(X / 1300 + id * 2.1) + 0.2 * Math.sin(X / 530 + id);
      const om = 1.45 * flat * ends * (0.3 + 0.7 * slow) * (0.8 + 0.3 * hash(id + 5, bend));
      const js = 0.32 * (hash(id + 7, bend) - 0.3), jf = 0.04 + 0.08 * hash(id + 13, bend);
      // A longer, gentler wander underneath.
      const om2 = 0.38 * flat * ends;
      const theta = clamp(om * Math.sin(ph) + om * om * om * (js * Math.cos(3 * ph) - jf * Math.sin(3 * ph)) + om2 * Math.sin(ph2), -1.45, 1.45);
      Xs.push(X); Ys.push(Y); lams.push(lam * 3.4);
      X += DS * Math.cos(theta); Y += DS * Math.sin(theta);
      ph += 2 * Math.PI * DS / lam;
      ph2 += 2 * Math.PI * DS / (lam * 3.4);
    }
    // Keep the channel centred on the valley line: take away the running
    // mean of Y over about one meander (as measured along the valley).
    const n1 = Xs.length, cum = new Float64Array(n1 + 1);
    for (let i = 0; i < n1; i++) cum[i + 1] = cum[i] + Ys[i];
    const disp = [];
    for (let i = 0; i < n1; i++) {
      const r = Math.max(1, Math.round(lams[i] * 0.5 / DS));
      const lo = Math.max(0, i - r), hi = Math.min(n1, i + r + 1);
      const y = Ys[i] - (cum[hi] - cum[lo]) / (hi - lo);
      const fx = Xs[i] / DS, k = Math.min(n0 - 2, Math.floor(fx)), t = fx - k;
      const px = line[k][0] + (line[k + 1][0] - line[k][0]) * t, pz = line[k][1] + (line[k + 1][1] - line[k][1]) * t;
      const qx = nx[k] + (nx[k + 1] - nx[k]) * t, qz = nz[k] + (nz[k + 1] - nz[k]) * t;
      disp.push([px + qx * y, pz + qz * y]);
    }
    disp.push(line[n0 - 1].slice());
    line = resample(boxSmooth(disp, 2), DS);

    const N = line.length;
    const S = {
      x: new Float32Array(N), z: new Float32Array(N), tx: new Float32Array(N), tz: new Float32Array(N),
      s: new Float32Array(N), w: new Float32Array(N), level: new Float32Array(N), depth: new Float32Array(N),
      curv: new Float32Array(N), rapid: new Float32Array(N), speed: new Float32Array(N),
      canyon: new Float32Array(N * 2), marsh: new Float32Array(N), bankH: new Float32Array(N * 2), plain: new Float32Array(N)
    };
    for (let i = 0; i < N; i++) {
      S.x[i] = line[i][0]; S.z[i] = line[i][1]; S.s[i] = i * DS;
      S.w[i] = width(i / (N - 1));
    }
    for (let i = 0; i < N; i++) {
      const a = Math.max(0, i - 2), b = Math.min(N - 1, i + 2);
      const tx = S.x[b] - S.x[a], tz = S.z[b] - S.z[a], l = Math.hypot(tx, tz) || 1;
      S.tx[i] = tx / l; S.tz[i] = tz / l;
    }
    // Signed curvature (+: bending to the left of the flow).
    const curvRaw = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = Math.max(0, i - 4), b = Math.min(N - 1, i + 4);
      const cross = S.tx[a] * S.tz[b] - S.tz[a] * S.tx[b];
      curvRaw[i] = cross / Math.max(DS, (b - a) * DS);
    }
    S.curv.set(smoothArray(curvRaw, 6));
    rivers.push({ id, name: spec.name, spec, N, S, length: (N - 1) * DS });
  }

  // Where each tributary joins, the main river carries more water: wider.
  const main0 = rivers[0];
  for (const r of rivers.slice(1)) {
    if (r.spec.toSea) { r.join = -1; continue; }
    const j = nearestOn(main0, r.S.x[r.N - 1], r.S.z[r.N - 1]).i;
    r.join = j;
    const add = r.spec.w1 * (r.spec.beck ? 0.2 : 0.45);
    for (let i = j; i < main0.N; i++) main0.S.w[i] += add * smooth(j, j + 25, i);
  }

  // ── Water levels ───────────────────────────────────────────────────
  // Lowest ground across the channel, less the depth; then never rising.
  const levelOf = r => {
    const { S, N, spec } = r;
    const target = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const hw = S.w[i] / 2, px = -S.tz[i], pz = S.tx[i];
      let m = Infinity;
      for (const u of [-1, -0.5, 0, 0.5, 1]) m = Math.min(m, o.height(S.x[i] + px * hw * u, S.z[i] + pz * hw * u));
      // ...and the land just beyond both banks: a stream along a spur or a
      // hillside cuts down into it rather than running on built-up banks.
      for (const sd of [-1, 1]) for (const e of [5, 10, 18, 28]) m = Math.min(m, o.height(S.x[i] + px * sd * (hw + e), S.z[i] + pz * sd * (hw + e)) + 0.3);
      target[i] = m - (spec.depth > 1.5 ? 1.0 : 0.6);
    }
    let outlet = null;
    if (spec.fromLake && o.lakes) {
      // Outflow: the stream leaves the lake at the lake's own level.
      const lake = o.lakes.find(l => Math.hypot(l.x - spec.fromLake[0], l.z - spec.fromLake[1]) < 5);
      if (lake) { outlet = lake.level; target[0] = lake.level; for (let i = 1; i < Math.min(N, 6); i++) target[i] = Math.min(target[i], lake.level); }
    }
    const L = new Float32Array(N);
    L[0] = target[0];
    for (let i = 1; i < N; i++) L[i] = Math.min(L[i - 1] - 0.0004 * DS, target[i]);
    // Smooth while keeping below the ground and falling: averaging spreads a
    // sudden drop over a stretch of rapids instead of a step.
    for (let pass = 0; pass < 3; pass++) {
      const sm = smoothArray(L, 10);
      for (let i = 0; i < N; i++) L[i] = Math.min(sm[i], target[i]);
      // (The lip of a lake's outlet holds at the lake's level, however
      // steeply the stream falls away below it.)
      if (outlet !== null) for (let i = 0; i < Math.min(N, 4); i++) L[i] = Math.max(L[i], Math.min(target[i], outlet - 0.1 * i));
      for (let i = 1; i < N; i++) L[i] = Math.min(L[i], L[i - 1] - 0.0002 * DS);
    }
    return L;
  };
  // The main river first; each tributary then ends at the level of the point
  // it joins. Where its own course runs lower than that, it still falls
  // gently all the way to the junction (never flat, never uphill); the low
  // ground around it is filled into a valley floor below (see plain).
  const main = rivers[0];
  main.S.level.set(levelOf(main));
  // It meets the sea at sea level.
  for (let i = 0; i < main.N; i++) main.S.level[i] = Math.max(main.S.level[i], o.seaLevel);
  for (const r of rivers.slice(1)) {
    const L = levelOf(r);
    const joinLevel = r.join < 0 ? o.seaLevel : main.S.level[r.join];
    for (let i = 0; i < r.N; i++) L[i] = Math.max(L[i], joinLevel + (r.N - 1 - i) * 0.0003 * DS);
    r.S.level.set(L);
  }

  // ── Waterfalls ─────────────────────────────────────────────────────
  // Where a stream falls steeply (more than about 1 in 5) it does not slide
  // down an even ramp: it drops over ledges of harder rock into plunge pools
  // it has scoured out below them. Each steep reach becomes a staircase:
  // a short fall, then a pool to the next lip. The pools sit on or below
  // the even slope, so the water is cut into the land, never raised on it.
  for (const r of rivers) {
    const { S, N } = r;
    r.falls = [];
    const grade = i => (S.level[Math.max(0, i - 6)] - S.level[Math.min(N - 1, i + 6)]) / ((Math.min(N - 1, i + 6) - Math.max(0, i - 6)) * DS);
    let i = 0;
    while (i < N - 1) {
      if (grade(i) < 0.2) { i++; continue; }
      let a = i, b = i;
      while (b < N - 1 && grade(b) >= 0.14) b++;
      // Start at the lip: back up to where it steepens.
      a = Math.max(0, a - 3);
      const D = S.level[a] - S.level[b], len = (b - a) * DS;
      i = b + 1;
      if (D < 6 || len < 16) continue;
      // Steps of 3–8 m, depending on how steep it is; pools between.
      const k = Math.max(2, Math.round(D / clamp(D / len * 22, 3, 8)));
      const La = S.level[a];
      for (let q = a; q <= b; q++) {
        const t = (q - a) / (b - a), j = Math.min(k - 1, Math.floor(t * k)), u = t * k - j;
        // Each step: the drop over its first sample or two, then a pool
        // falling very gently to the next lip.
        const drop = smooth(0, Math.min(0.35, 1.6 * DS / (len / k)), u);
        const stepped = La - D * (j + drop) / k - 0.01 * u * len / k;
        S.level[q] = Math.min(S.level[q], Math.max(stepped, S.level[b]));
      }
      for (let q = a + 1; q < N; q++) S.level[q] = Math.min(S.level[q], S.level[q - 1] - 0.0002 * DS);
      // Record each fall: where it plunges (the foot), and how far.
      for (let j = 0; j < k; j++) {
        const q0 = a + Math.round(j / k * (b - a));
        let q1 = q0;
        while (q1 < b && S.level[q0] - S.level[q1 + 1] < D / k * 0.92) q1++;
        q1 = Math.min(b, q1 + 1);
        const h = S.level[q0] - S.level[q1];
        if (h > 2) r.falls.push({ i: q1, top: q0, x: S.x[q1], z: S.z[q1], y: S.level[q1], drop: h, reach: { a, b, drop: D } });
      }
    }
  }

  // ── Speed, rapids, banks ─────────────────────────────────────────────
  for (const r of rivers) {
    const { S, N, spec } = r;
    const grade = new Float32Array(N);
    for (let i = 0; i < N; i++) { const a = Math.max(0, i - 3), b = Math.min(N - 1, i + 3); grade[i] = (S.level[a] - S.level[b]) / Math.max(DS, (b - a) * DS); }
    const gS = smoothArray(grade, 3);
    const relief = [new Float32Array(N), new Float32Array(N)];
    for (let i = 0; i < N; i++) {
      // Rapids from 1.5% fall; white water by 4%.
      S.rapid[i] = smooth(0.015, 0.045, gS[i]);
      const narrow = 14 / (S.w[i] + 6);
      S.speed[i] = clamp(0.7 + 22 * gS[i] * narrow + 0.35 * narrow, 0.55, 3.6);
      S.depth[i] = spec.depth * (0.45 + 0.55 * S.w[i] / spec.w1) * (1 - 0.55 * S.rapid[i]);
      const px = -S.tz[i], pz = S.tx[i], hw = S.w[i] / 2;
      for (const [k, sd] of [[0, -1], [1, 1]]) {
        let m = -Infinity;
        for (const e of [20, 34, 50]) m = Math.max(m, o.height(S.x[i] + px * sd * (hw + e), S.z[i] + pz * sd * (hw + e)) - S.level[i]);
        relief[k][i] = m;
      }
      S.marsh[i] = o.biomeAt(S.x[i], S.z[i]) === 'wetlands' ? 1 : 0;
    }
    for (const k of [0, 1]) {
      const rs = smoothArray(relief[k], 12);
      for (let i = 0; i < N; i++) {
        // Deep cuts through high ground become rocky canyon walls; the rest
        // have earth banks whose height follows the land.
        // (A beck through a sill cuts a grassy V-shaped dell first; only
        // the deepest cuts are rock.)
        S.canyon[i * 2 + k] = spec.beck ? smooth(20, 34, rs[i]) : smooth(11, 22, rs[i]);
        S.bankH[i * 2 + k] = clamp(0.35 + 0.22 * rs[i], 0.45, 2.4);
      }
    }
    // Valley floor: where the land on *both* sides lies below the water (a
    // basin the river crosses), the river would long since have filled it
    // with silt. Record how wide a flat floor to lay down, wider the deeper
    // the basin. (A stream along a hillside, low on one side only, keeps its
    // notch in the slope.)
    {
      const def = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const px = -S.tz[i], pz = S.tx[i], hw = S.w[i] / 2;
        let d = Infinity;
        for (const sd of [-1, 1]) {
          let side = -Infinity;
          for (const e of [8, 20, 40, 70]) side = Math.max(side, S.level[i] + 0.5 - o.height(S.x[i] + px * sd * (hw + e), S.z[i] + pz * sd * (hw + e)));
          d = Math.min(d, side);
        }
        def[i] = Math.max(0, d);
      }
      // Spread along the river so the floor is continuous.
      const grown = new Float32Array(N);
      for (let i = 0; i < N; i++) { let m = 0; for (let k = Math.max(0, i - 25); k <= Math.min(N - 1, i + 25); k++) m = Math.max(m, def[k]); grown[i] = m; }
      const sm = smoothArray(grown, 20);
      for (let i = 0; i < N; i++) S.plain[i] = sm[i] > 0.3 ? clamp(25 + sm[i] * 16, 0, 160) : sm[i] / 0.3 * 25;
    }
    S.marsh.set(smoothArray(S.marsh, 25));
    S.rapid.set(smoothArray(S.rapid, 3));
  }

  // ── Spatial grid: nearest samples per 16 m cell (two rivers per cell) ─
  const GN = Math.round(2 * HALF / CELL);
  const cellA = new Int32Array(GN * GN).fill(-1), cellB = new Int32Array(GN * GN).fill(-1);
  const distA = new Float32Array(GN * GN).fill(1e9), distB = new Float32Array(GN * GN).fill(1e9);
  for (const r of rivers) {
    const { S, N } = r;
    for (let i = 0; i < N; i += 2) {
      const ci = Math.floor((S.x[i] + HALF) / CELL), cj = Math.floor((S.z[i] + HALF) / CELL);
      const cr = Math.ceil((REACH + S.w[i]) / CELL);
      for (let j = Math.max(0, cj - cr); j <= Math.min(GN - 1, cj + cr); j++) {
        for (let q = Math.max(0, ci - cr); q <= Math.min(GN - 1, ci + cr); q++) {
          const cx = -HALF + (q + 0.5) * CELL, cz = -HALF + (j + 0.5) * CELL;
          const d = Math.hypot(cx - S.x[i], cz - S.z[i]);
          if (d > REACH + S.w[i] + CELL) continue;
          const at = j * GN + q, code = (r.id << 20) | i;
          if ((cellA[at] >> 20) === r.id && cellA[at] >= 0) { if (d < distA[at]) { distA[at] = d; cellA[at] = code; } continue; }
          if ((cellB[at] >> 20) === r.id && cellB[at] >= 0) {
            if (d < distB[at]) { distB[at] = d; cellB[at] = code; }
            if (distB[at] < distA[at]) { [distA[at], distB[at]] = [distB[at], distA[at]]; [cellA[at], cellB[at]] = [cellB[at], cellA[at]]; }
            continue;
          }
          if (d < distA[at]) { distB[at] = distA[at]; cellB[at] = cellA[at]; distA[at] = d; cellA[at] = code; }
          else if (d < distB[at]) { distB[at] = d; cellB[at] = code; }
        }
      }
    }
  }

  // ── Queries ─────────────────────────────────────────────────────────
  // Nearest point on river r to (x, z), searching along it from sample i.
  function refine(r, x, z, i) {
    const S = r.S;
    const d2 = k => (x - S.x[k]) ** 2 + (z - S.z[k]) ** 2;
    let best = i, bd = d2(i);
    for (let step = 8; step >= 1; step >>= 1) {
      for (;;) {
        let moved = false;
        for (const k of [best - step, best + step]) {
          if (k < 0 || k >= r.N) continue;
          const dk = d2(k);
          if (dk < bd) { bd = dk; best = k; moved = true; }
        }
        if (!moved) break;
      }
    }
    // Project onto the segment towards the neighbour on the near side.
    const dx = x - S.x[best], dz = z - S.z[best];
    let along = dx * S.tx[best] + dz * S.tz[best];
    if ((best === 0 && along < 0) || (best === r.N - 1 && along > 0)) along = clamp(along, -DS, DS);
    const lat = -dx * S.tz[best] + dz * S.tx[best];   // + to the left of the flow
    const j = along >= 0 ? Math.min(r.N - 1, best + 1) : Math.max(0, best - 1);
    const t = j === best ? 0 : Math.min(1, Math.abs(along) / DS);
    return { r, i: best, j, t, along, lat, d: Math.abs(lat) };
  }
  function nearestOn(r, x, z) {
    let best = 0, bd = Infinity;
    for (let i = 0; i < r.N; i += 8) { const d = (x - r.S.x[i]) ** 2 + (z - r.S.z[i]) ** 2; if (d < bd) { bd = d; best = i; } }
    return refine(r, x, z, best);
  }
  const _hits = [];
  /** Rivers near (x, z): up to two hits {r, i, j, t, lat, d}, nearest first. */
  function near(x, z) {
    _hits.length = 0;
    const ci = Math.floor((x + HALF) / CELL), cj = Math.floor((z + HALF) / CELL);
    if (ci < 0 || cj < 0 || ci >= GN || cj >= GN) return _hits;
    const at = cj * GN + ci;
    for (const code of [cellA[at], cellB[at]]) {
      if (code < 0) continue;
      const h = refine(rivers[code >> 20], x, z, code & 0xfffff);
      // The river's end caps: beyond the last sample there is no river.
      if (h.i === h.r.N - 1 && h.along > 1) continue;
      _hits.push(h);
    }
    if (_hits.length === 2 && _hits[1].d - _hits[1].r.S.w[_hits[1].i] / 2 < _hits[0].d - _hits[0].r.S.w[_hits[0].i] / 2) _hits.reverse();
    return _hits;
  }
  const lerpS = (arr, h) => arr[h.i] + (arr[h.j] - arr[h.i]) * h.t;

  /** Distance from the nearest water's edge (negative in the water), or 1e9. */
  function edgeDistance(x, z) {
    const hs = near(x, z);
    let best = 1e9;
    for (const h of hs) best = Math.min(best, h.d - lerpS(h.r.S.w, h) / 2);
    return best;
  }
  /** Distance from the nearest river's centre line, or 1e9. */
  function centreDistance(x, z) {
    const hs = near(x, z);
    return hs.length ? hs[0].d : 1e9;
  }
  /** The river water over (x, z): {level, vx, vz, speed, rapid, width, depth} or null. */
  function waterAt(x, z, margin = 0) {
    for (const h of near(x, z)) {
      const S = h.r.S, hw = lerpS(S.w, h) / 2;
      if (h.d > hw + margin) continue;
      const speed = lerpS(S.speed, h);
      // Slack water at the edges, fastest mid-stream.
      const prof = 1 - 0.65 * Math.pow(Math.min(1, h.d / Math.max(1, hw)), 2);
      return {
        river: h.r, i: h.i, level: lerpS(S.level, h), speed: speed * prof, rapid: lerpS(S.rapid, h),
        vx: S.tx[h.i] * speed * prof, vz: S.tz[h.i] * speed * prof, width: hw * 2, lat: h.lat
      };
    }
    return null;
  }

  /** The nearest bank: {e (m beyond the water's edge), canyon, marsh, outer, rapid} or null. */
  function bankAt(x, z) {
    const hs = near(x, z);
    if (!hs.length) return null;
    const h = hs[0], S = h.r.S, side = h.lat >= 0 ? 1 : 0;
    const curv = lerpS(S.curv, h);
    return {
      e: h.d - lerpS(S.w, h) / 2, canyon: S.canyon[h.i * 2 + side], marsh: lerpS(S.marsh, h),
      outer: clamp((side ? -curv : curv) * 900, -1, 1), rapid: lerpS(S.rapid, h), level: lerpS(S.level, h), width: lerpS(S.w, h)
    };
  }

  // ── Cutting the land ─────────────────────────────────────────────────
  // The channel, its banks and the valley sides, for one river near (x, z).
  function carveOne(h, x, z, ground) {
    const S = h.r.S, i = h.i;
    const hw = lerpS(S.w, h) / 2, level = lerpS(S.level, h), depth = lerpS(S.depth, h);
    const side = h.lat >= 0 ? 1 : 0;                 // left / right bank
    const e = h.d - hw;                               // metres beyond the water's edge
    if (e > REACH) return ground;
    // Outside of a bend: curvature bends towards the left (+) means the
    // right bank is the outer one.
    const curv = lerpS(S.curv, h);
    const outer = clamp((side ? -curv : curv) * 900, -1, 1);  // +1 cut bank, −1 gravel bar
    const canyon = S.canyon[i * 2 + side] + (S.canyon[h.j * 2 + side] - S.canyon[i * 2 + side]) * h.t, marsh = lerpS(S.marsh, h) * (1 - canyon);
    const bankH = S.bankH[i * 2 + side] + (S.bankH[h.j * 2 + side] - S.bankH[i * 2 + side]) * h.t;
    const rapid = lerpS(S.rapid, h);
    if (e < 0) {
      // The bed: deepest off-centre towards the outer bank of a bend, with
      // boulders breaking up the bed in rapids.
      const u = h.d / hw;
      const skew = 1 + 0.35 * outer * u;
      let bed = level - depth * skew * Math.pow(Math.max(0, 1 - u * u), 0.55) - 0.12;
      if (rapid > 0) bed += rapid * 0.5 * Math.max(0, hash(Math.floor(x / 2.3), Math.floor(z / 2.3)) - 0.45);
      return bed;
    }
    // Bank profiles beyond the water's edge (heights above the water).
    const valley = (top, x0, slope) => top + Math.max(0, e - x0) * slope;
    const cut = e < 1.3 ? -0.12 + (bankH + 0.12) * smooth(0, 1.3, e) : valley(bankH, 1.3, 0.38);
    const bar = e < 7 ? -0.12 + e * 0.09 : valley(0.51, 7, 0.32);
    const plain = e < 2.5 ? -0.12 + (bankH * 0.6 + 0.12) * smooth(0, 2.5, e) : valley(bankH * 0.6, 2.5, 0.34);
    const wet = e < 4 ? -0.1 + e * 0.07 : valley(0.18, 4, 0.2);
    // Wall steepness varies smoothly along the river (every ~20 m a new value).
    const wk = (h.i + (h.j - h.i) * h.t) / 5, wi = Math.floor(wk), wt = smooth(0, 1, wk - wi);
    // (50–60°: steeper walls only alias into saw-teeth on a 2 m terrain grid.)
    const wall = -0.1 + e * (1.25 + 0.5 * (hash(wi, side) + (hash(wi + 1, side) - hash(wi, side)) * wt));
    let prof = outer > 0 ? plain + (cut - plain) * outer : plain + (bar - plain) * -outer;
    prof = prof + (wet - prof) * marsh;
    // Even a half-canyon stands as a steep wall: hollows between crags.
    prof = prof + (wall - prof) * Math.min(1, canyon * 1.6);
    const P = level + prof;
    // Cut down to the profile (softly), and fill up to it near the water so
    // the river never spills over a low side.
    let out = ground;
    // (A polynomial smooth minimum: continuous where the land meets the cut.)
    { const k = 1.2 + 3 * canyon, diff = Math.abs(out - P); out = Math.min(out, P) - (diff < k ? (k - diff) * (k - diff) / (4 * k) : 0); }
    if (e < 6) out = Math.max(out, P - (e > 3 ? (e - 3) * 0.8 : 0));
    // A valley floor of silt across a basin, just above the water, rising to
    // the bank near the edge and easing down to the old land at its margin.
    const fp = lerpS(S.plain, h);
    if (fp > 1 && e < fp) {
      const floor = Math.min(level + 0.5 + e * 0.004, P);
      const w = 1 - smooth(fp * 0.45, fp, e);
      if (floor > out) out += (floor - out) * w;
    }
    return out;
  }
  function carve(x, z, ground) {
    const hs = near(x, z);
    if (!hs.length) return ground;
    // Not inside a lake: the lake keeps its own bed and shore.
    if (o.lakeAt && hs[0].d > 0 && o.lakeAt(x, z)) return ground;
    let out = ground;
    for (let k = hs.length - 1; k >= 0; k--) out = carveOne(hs[k], x, z, out);
    // Where two meet, the water of either wins.
    if (hs.length === 2) {
      for (const h of hs) {
        const hw = lerpS(h.r.S.w, h) / 2;
        if (h.d < hw) out = Math.min(out, carveOne(h, x, z, Infinity));
      }
    }
    return out;
  }

  /** Every waterfall step: {river, i, x, z, y (foot), drop, reach}. */
  const falls = rivers.flatMap(r => r.falls.map(f => ({ river: r, ...f })));
  return { list: rivers, near, refine, bankAt, edgeDistance, centreDistance, waterAt, carve, nearestOn, falls, DS };
}

export const RIVER_DS = DS;
