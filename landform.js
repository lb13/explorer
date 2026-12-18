// The shape of the land: the coast, mountains, uplands, hills and valleys,
// lakes and the regions (biomes) that sit on them.
//
// Built from gradient noise, in layers the way real country is:
//
//   • the land rises from the sea towards the interior, with broad swells
//   • uplands: tablelands and moors standing above the lowland behind
//     escarpments, and foothills that climb towards the mountains
//   • mountain massifs (ridged noise) in the west, along the north and in the
//     south-east, with snow on the highest peaks
//   • hills whose roughness varies, so there are plains, downs and hill country
//   • a branching network of valleys cut into it all, deepest in the uplands
//   • broad valleys along the rivers (narrower along the tributaries), where
//     the river has worn the hills away, and basins round the lakes
//   • a ragged coast of bays, headlands, coves and a few islands, with an
//     estuary where the main river meets the sea
//   • regions that follow the ground: wet valley bottoms, heath on the uplands,
//     pinewoods on the mountain flanks
//   • then rain wears it (erosion.js, baked offline): gullies down the
//     slopes, sediment spread in the hollows and along the valley floors
//
// Everything is deterministic (no Math.random), so the world is the same on
// every visit and every device.

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 2D gradient (Perlin) noise, roughly in −1…1.
function makeNoise(seed) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const gx = new Float32Array(256), gz = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const a = rnd() * Math.PI * 2; gx[i] = Math.cos(a); gz[i] = Math.sin(a); }
  return function noise(x, z) {
    const xi = Math.floor(x), zi = Math.floor(z);
    const fx = x - xi, fz = z - zi;
    const X = xi & 255, Z = zi & 255;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const h00 = perm[X + perm[Z]], h10 = perm[X + 1 + perm[Z]], h01 = perm[X + perm[Z + 1]], h11 = perm[X + 1 + perm[Z + 1]];
    const d00 = gx[h00] * fx + gz[h00] * fz;
    const d10 = gx[h10] * (fx - 1) + gz[h10] * fz;
    const d01 = gx[h01] * fx + gz[h01] * (fz - 1);
    const d11 = gx[h11] * (fx - 1) + gz[h11] * (fz - 1);
    const a = d00 + (d10 - d00) * u, b = d01 + (d11 - d01) * u;
    return (a + (b - a) * v) * 1.414;
  };
}

/**
 * @param {object} o
 * @param {(x:number,z:number)=>number} o.riverDistanceAt  distance from the main river
 * @param {(x:number,z:number)=>number} [o.valleyDistanceAt]  how far outside the main river's valley (mountains part for it)
 * @param {(x:number,z:number)=>number} [o.allValleysDistanceAt]  the same for every river (the hills are worn down along them)
 */
export function createLandform({ riverDistanceAt, valleyDistanceAt = riverDistanceAt, allValleysDistanceAt = valleyDistanceAt, erosion = null }) {
  const nWarpA = makeNoise(0x1a2b), nWarpB = makeNoise(0x2b3c);
  const nRidge = makeNoise(0x3c4d), nHill = makeNoise(0x4d5e), nRough = makeNoise(0x5e6f);
  const nDetail = makeNoise(0x6f70), nRegion = makeNoise(0x7081), nWet = makeNoise(0x8192), nPine = makeNoise(0x92a3);
  const nBroad = makeNoise(0xa3b4), nUp = makeNoise(0xb4c5), nVal = makeNoise(0xc5d6), nVal2 = makeNoise(0xd6e7);
  const nCoastA = makeNoise(0xe7f8), nCoastB = makeNoise(0xf809), nCoastC = makeNoise(0x091a), nHead = makeNoise(0x1a2c), nIsle = makeNoise(0x2b3d);

  const fbm = (n, x, z, oct) => {
    let s = 0, a = 0.5, f = 1;
    for (let i = 0; i < oct; i++) { s += a * n(x * f, z * f); f *= 2.03; a *= 0.5; }
    return s;
  };
  // Ridged multifractal: sharp crests, smooth valleys; each octave is
  // weighted by the one before, so detail gathers on the ridges.
  const ridged = (x, z, oct = 6) => {
    let s = 0, a = 0.5, f = 1, w = 1;
    for (let i = 0; i < oct; i++) {
      let r = 1 - Math.abs(nRidge(x * f, z * f));
      r *= r;
      s += r * a * w;
      w = Math.min(1, r * 1.6);
      f *= 2.07; a *= 0.5;
    }
    return s;   // ~0…1, mean ~0.35
  };

  // ── The coast ────────────────────────────────────────────────────
  // u: metres seaward of the waterline (negative inland). The line wanders at
  // every scale, from great bays kilometres across down to rocky inlets, and
  // the noise is warped so bays curl and headlands hook; offshore highs stand
  // up as islands. The main river's mouth opens into an estuary.
  const SEA = -5.34, COAST_BASE = 5050, MOUTH_Z = 1760;
  function coastOffset(x, z) {
    const wx = x + 520 * nCoastA(x / 2100 + 4.1, z / 2100), wz = z + 520 * nCoastA(x / 2100, z / 2100 - 6.3);
    const wx2 = wx + 300 * nCoastC(x / 700, z / 700 + 1.3), wz2 = wz + 300 * nCoastC(x / 700 - 8.2, z / 700);
    const big = 1500 * nCoastB(wx / 3600, wz / 3600) + 520 * nCoastC(wx2 / 1300 + 2.2, wz2 / 1300);
    // Kept within the map: bays reach about 4.3 km east, points about 5.8 km.
    return 760 * Math.tanh(big / 760)
      + 330 * nCoastB(wx2 / 520 + 7.7, wz2 / 520 - 1.9)
      + 110 * nCoastC(wx2 / 170, wz2 / 170 + 5.5)
      + 16 * nCoastA(x / 48, z / 48);
  }
  function coastUExact(x, z) {
    let u = x - COAST_BASE + coastOffset(x, z);
    // The estuary: a funnel opening seaward around the river mouth.
    const e = Math.exp(-(((z - MOUTH_Z) / (110 + 0.45 * Math.max(0, x - 4750))) ** 2)) * smooth(4300, 4600, x);
    u = u + (x - 4880 + 0.15 * coastOffset(x, z) - u) * e;
    // A few islands and skerries offshore.
    if (u > 60 && u < 1300) {
      const isle = smooth(0.4, 0.62, nIsle(x / 420, z / 420) + 0.25 * nIsle(x / 130 + 5, z / 130));
      u -= isle * 300 * smooth(60, 320, u) * (1 - smooth(900, 1300, u));
    }
    // Nothing reaches the edge of the map.
    if (x > 5400) u += (x - 5400) * (x - 5400) / 160;
    return u;
  }
  // Far from the sea a coarse baked copy is plenty (see bake, below).
  let coastFar = null;
  function coastU(x, z) {
    if (coastFar) { const b = coastFar(x, z); if (b < -1700 || b > 2600) return b; }
    return coastUExact(x, z);
  }
  // Hard rock: where the coast stands up in cliffs (more often on the points
  // of land that stick out to sea).
  function headland(x, z) {
    return smooth(0.08, 0.42, 0.75 * nHead(x / 900, z / 900) + 0.35 * nHead(x / 260 + 3, z / 260) - coastOffset(x, z) / 900)
      * (1 - Math.exp(-(((z - MOUTH_Z) / 500) ** 2)));
  }
  // An approximate waterline x for a given z (for rough tests only).
  function coastX(z) {
    let x = 6000;
    while (x > 4000 && coastU(x, z) > 0) x -= 20;
    return x;
  }

  // ── Mountains ────────────────────────────────────────────────────
  // Elliptical massifs with noisy edges, plus scattered lone hills, faded out
  // by the coast and parting for the river valleys. `wide` reaches further:
  // the foothills that climb towards them.
  const massifs = [
    { x: -4300, z: -400, rx: 1500, rz: 2900, k: 1.0 },    // western mountains
    { x: -1400, z: -4550, rx: 3700, rz: 950, k: 0.9 },    // northern range
    { x: 2950, z: 3450, rx: 1150, rz: 1500, k: 0.7 },     // south-east highlands
    { x: 1250, z: -1450, rx: 700, rz: 650, k: 0.55 },     // central fells
    { x: -2500, z: 1150, rx: 650, rz: 480, k: 0.5 },      // western fells
    { x: 3100, z: -3600, rx: 900, rz: 700, k: 0.6 }       // north-east crags
  ];
  function massifMask(x, z, grow) {
    const wx = x + 900 * nWarpA(x / 3000, z / 3000) + 300 * nWarpA(x / 800 + 3, z / 800);
    const wz = z + 900 * nWarpB(x / 3000, z / 3000) + 300 * nWarpB(x / 800, z / 800 + 3);
    let m = 0;
    for (const r of massifs) {
      const dx = (wx - r.x) / (r.rx * grow), dz = (wz - r.z) / (r.rz * grow);
      const e = 1 - (dx * dx + dz * dz);
      if (e > 0) m = Math.max(m, r.k * smooth(0, 1, e));
    }
    return m;
  }
  function mountainMaskRaw(x, z) {
    let m = massifMask(x, z, 1);
    // Lone hills anywhere.
    m = Math.max(m, 0.42 * smooth(0.25, 0.65, nRegion(x / 1700 + 5.2, z / 1700 - 3.1)));
    m *= 1 - smooth(-1800, -700, coastU(x, z));
    m *= smooth(160, 950, valleyDistanceAt(x, z));
    return m;
  }

  // Low-frequency fields are precomputed on a 50 m grid and interpolated.
  const GRID = 50, HALF = 6400, GN = Math.round(2 * HALF / GRID) + 1;
  function bake(fn) {
    const a = new Float32Array(GN * GN);
    for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) a[j * GN + i] = fn(-HALF + i * GRID, -HALF + j * GRID);
    return (x, z) => {
      const fx = Math.min(GN - 1.001, Math.max(0, (x + HALF) / GRID)), fz = Math.min(GN - 1.001, Math.max(0, (z + HALF) / GRID));
      const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * GN + i;
      return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + GN] * (1 - u) + a[k + GN + 1] * u) * v;
    };
  }
  coastFar = bake(coastUExact);
  const mountainMask = bake(mountainMaskRaw);
  const foothills = bake((x, z) => smooth(0, 0.45, massifMask(x, z, 1.75)) * (1 - smooth(-1500, -400, coastU(x, z))));
  // How hilly the land is: some plains, some downs, some hill country.
  const roughness = bake((x, z) => 0.12 + 0.88 * smooth(-0.35, 0.45, fbm(nRough, x / 3200, z / 3200, 2)));
  const wetnessRaw = bake((x, z) => 0.5 + 0.75 * fbm(nWet, x / 2400 + 11.3, z / 2400 - 4.7, 3));
  const pineField = bake((x, z) => 0.5 + 0.8 * fbm(nPine, x / 1900 - 2.2, z / 1900 + 7.9, 3));

  // Lakes sit in basins: the land's relief is smoothed out around them.
  const lakeSpecs = [
    { x: -2650, z: 3300, r: 360, depth: 7 },  // the lake district
    { x: -3450, z: 4250, r: 250, depth: 6 },
    { x: -1950, z: 4450, r: 190, depth: 5 },
    { x: -3700, z: 2050, r: 150, depth: 4 },
    { x: 2350, z: -2150, r: 400, depth: 8 },  // north-east lake in the pinewoods
    { x: 1800, z: 1350, r: 230, depth: 5 },
    { x: 3350, z: 650, r: 170, depth: 4 },
    { x: -3950, z: -1150, r: 105, depth: 4 }, // a tarn in the western mountains
    { x: -2950, z: -2900, r: 230, depth: 5 },
    { x: 1450, z: 3850, r: 250, depth: 5 },
    { x: 650, z: 4700, r: 160, depth: 4 },
    { x: 3900, z: -1500, r: 200, depth: 5 }
  ];
  function basinCalm(x, z) {
    let k = 1;
    for (const L of lakeSpecs) {
      const dx = x - L.x, dz = z - L.z, R = L.r * 1.1 + 480;
      if (Math.abs(dx) > R || Math.abs(dz) > R) continue;
      k = Math.min(k, smooth(L.r * 1.1, R, Math.hypot(dx, dz)));
    }
    return k;
  }

  // The structure of the land, baked: the regional rise and swells, the
  // uplands, and the valley network, and how far the rivers have smoothed
  // them away. (Each is broad enough for a 50 m grid.)
  const regional = bake((x, z) => {
    const inland = Math.max(0, -coastU(x, z));
    return 4 + 58 * smooth(0, 7500, inland) + 30 * fbm(nBroad, x / 4600, z / 4600, 3) * smooth(0, 1500, inland);
  });
  // Tablelands and moors: steps of higher ground behind escarpments.
  const upland = bake((x, z) => {
    const u = fbm(nUp, x / 3300 + 1.7, z / 3300 - 4.1, 3) + 0.25 * foothills(x, z);
    return 48 * smooth(0.06, 0.2, u) + 32 * smooth(0.26, 0.38, u);
  });
  // The valley network: creases along the zero lines of warped noise, so
  // valleys branch and wind; side valleys finer. 0 on the ridges, 1 at the
  // valley bottom.
  const valleys = bake((x, z) => {
    const wx = x + 600 * nWarpB(x / 2600 + 9, z / 2600), wz = z + 600 * nWarpA(x / 2600, z / 2600 + 9);
    const v1 = 1 - smooth(0, 0.3, Math.abs(nVal(wx / 2300, wz / 2300)));
    const v2 = 1 - smooth(0, 0.22, Math.abs(nVal2(wx / 820 + 3, wz / 820 - 2)));
    return Math.min(1, v1 * v1 * (3 - 2 * v1) + 0.45 * v2 * v2 * (1 - 0.5 * v1));
  });
  // Water gathers in the valley bottoms and drains off the uplands.
  const wetness = (x, z) => wetnessRaw(x, z) + 0.28 * valleys(x, z) * calm(x, z) - 0.006 * upland(x, z);
  const calm = bake((x, z) => smooth(60, 560, allValleysDistanceAt(x, z)) * basinCalm(x, z));

  // The fields baseHeight needs, interleaved so one lookup reads them all.
  const FIELDS = [roughness, foothills, calm, upland, valleys, mountainMask, regional], NF = FIELDS.length;
  const packed = new Float32Array(GN * GN * NF);
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
    const x = -HALF + i * GRID, z = -HALF + j * GRID;
    for (let f = 0; f < NF; f++) packed[(j * GN + i) * NF + f] = FIELDS[f](x, z);
  }
  const F = new Float32Array(NF);
  function readFields(x, z) {
    const fx = Math.min(GN - 1.001, Math.max(0, (x + HALF) / GRID)), fz = Math.min(GN - 1.001, Math.max(0, (z + HALF) / GRID));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const w00 = (1 - u) * (1 - v), w10 = u * (1 - v), w01 = (1 - u) * v, w11 = u * v;
    const k00 = (j * GN + i) * NF, k10 = k00 + NF, k01 = k00 + GN * NF, k11 = k01 + NF;
    for (let f = 0; f < NF; f++) F[f] = packed[k00 + f] * w00 + packed[k10 + f] * w10 + packed[k01 + f] * w01 + packed[k11 + f] * w11;
  }

  // ── Height before erosion and lakes ───────────────────────────────
  function rawHeight(x, z) {
    const u = coastU(x, z);
    readFields(x, z);
    const rough = F[0], foot = F[1], k = F[2], up = F[3], vall = F[4], m = F[5], reg = F[6];
    // Hills, scaled by the local roughness and climbing into the foothills;
    // in hill country their crests sharpen.
    const hw = x + 250 * nWarpA(x / 1400 + 5, z / 1400), hz = z + 250 * nWarpB(x / 1400, z / 1400 + 5);
    const amp = 30 + 80 * rough + 70 * foot;
    const rolling = fbm(nHill, hw / 1250, hz / 1250, 4);
    const crests = rough > 0.45 ? (ridged(hw / 1900 + 3.3, hz / 1900 - 7.1, 3) - 0.35) * smooth(0.45, 0.9, rough) : 0;
    const hills = amp * (rolling + 0.55 * crests);
    // Valleys, deepest in the uplands and hill country.
    const vdepth = 20 + 45 * rough + 0.5 * up + 40 * foot;
    // Knolls and hummocks a few hundred metres across, everywhere.
    const knolls = (6 + 9 * rough) * (nRegion(hw / 420 + 11, hz / 420) + 0.5 * nRegion(hw / 190, hz / 190 - 7));
    const relief = up + 26 * foot + hills + knolls - vdepth * vall;
    // Mountains.
    let mountains = 0;
    if (m > 0.001) {
      const wx = x + 380 * nWarpA(x / 900 + 7, z / 900), wz = z + 380 * nWarpB(x / 900, z / 900 + 7);
      const r = ridged(wx / 1650, wz / 1650);
      mountains = Math.pow(m, 1.6) * (25 + 400 * Math.pow(r, 1.5));
    }
    // Small-scale ground shape (a few metres).
    const detail = 1.6 * nDetail(x / 85, z / 85) + 0.7 * nDetail(x / 31 + 9.1, z / 31 - 3.3);
    let h = reg + relief * k + mountains + detail;
    // Low ground inland never sinks below the sea: it flattens into levels.
    if (h < 3) h = 3 + (h - 3) * 0.2;
    // Towards the sea the land comes down to the shore: low by the beaches,
    // high where hard rock stands in cliffs.
    if (u > -900) {
      const hd = headland(x, z);
      const shore = 1.5 + 26 * hd + 6 * nDetail(x / 140, z / 140) * hd;
      const t = smooth(-900, -30, u);
      h += (shore - h) * t * t * (1 - 0.35 * hd * smooth(-900, -200, u)) * (h > shore ? 1 : 0.85);
      // The sea floor: shelving out from the waterline.
      if (u > 0) {
        const floor = SEA - 0.4 - Math.min(u * (0.025 + 0.06 * hd), 14) + 1.2 * nDetail(x / 60, z / 60);
        h = Math.min(h, floor) + (floor - Math.min(h, floor)) * smooth(0, 40, u);
      }
    }
    return h;
  }

  // ── Erosion ───────────────────────────────────────────────────────
  // What rain has done to the land (erosion.js, baked offline by
  // tools/bake-erosion.mjs): gullies cut down the slopes, sediment laid in
  // the hollows and along the valley floors, as a change in height on a
  // 12.5 m grid added to the full-detail shape. Used only if the file was
  // baked from this same land.
  let ero = null;
  if (erosion) {
    const bad = erosion.checks.filter(([x, z, h]) => !(Math.abs(rawHeight(x, z) - h) < 0.05)).length;
    if (bad === 0) ero = erosion;
    else console.warn('terrain-erosion.bin was baked from a different landform (' + bad + ' of ' + erosion.checks.length + ' samples differ): erosion left out. Run tools/bake-erosion.mjs.');
  }
  function erosionAt(x, z) {
    if (!ero) return 0;
    const fx = (x - ero.x0) / ero.step, fz = (z - ero.x0) / ero.step, EN = ero.N, d = ero.delta;
    if (!(fx >= 0 && fz >= 0 && fx < EN - 1 && fz < EN - 1)) return 0;
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * EN + i;
    return (d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + EN] * (1 - u) + d[k + EN + 1] * u) * v;
  }
  function baseHeight(x, z) { return rawHeight(x, z) + erosionAt(x, z); }

  // ── Lakes ─────────────────────────────────────────────────────────
  // Each lake gets a water level from the land around it; the basin is
  // carved below it and the shore raised just above it, so the water never
  // spills. Outlines are wobbled so they are not circles.

  const lakes = [];
  for (const [i, L] of lakeSpecs.entries()) {
    if (riverDistanceAt(L.x, L.z) < L.r + 300) continue;
    let sum = 0;
    for (let k = 0; k < 32; k++) { const a = k / 32 * Math.PI * 2; sum += baseHeight(L.x + Math.cos(a) * L.r * 1.15, L.z + Math.sin(a) * L.r * 1.15); }
    lakes.push({ ...L, level: sum / 32 - 1.2, p1: i * 1.7, p2: i * 2.9 + 1, reach: L.r * 1.3 + 260 });
  }
  const lakeRadius = (L, a) => L.r * (1 + 0.16 * Math.sin(3 * a + L.p1) + 0.09 * Math.sin(5 * a + L.p2));

  function analyticHeight(x, z) {
    let h = baseHeight(x, z);
    for (const L of lakes) {
      const dx = x - L.x, dz = z - L.z;
      if (Math.abs(dx) > L.reach || Math.abs(dz) > L.reach) continue;
      const d = Math.sqrt(dx * dx + dz * dz);
      const R = lakeRadius(L, Math.atan2(dz, dx));
      if (d < R) {
        // Basin: shelving to the full depth in the middle.
        h = L.level + 0.25 - (0.75 + L.depth) * smooth(1, 0.35, d / R);
      } else if (d < R + 260) {
        // Shore: pulled down to a gentle beach where the land is higher,
        // built up into a low bank where it is lower (so water can't spill).
        const t = d - R;
        const beach = L.level + 0.25 + t * 0.05;
        const w = smooth(0, 200, t);
        h = beach + (h - beach) * w;
        // The bank is a lip ~25 m wide, then falls away steeply (a moraine
        // below a mountain tarn) to meet the land well inside the shore band.
        h = Math.max(h, L.level + 0.4 - t * 0.025 - Math.max(0, t - 25) * 0.55);
      }
    }
    return h;
  }

  // Water surface over a point (lakes only), or null.
  function lakeAt(x, z) {
    for (const L of lakes) {
      const dx = x - L.x, dz = z - L.z;
      if (Math.abs(dx) > L.r * 1.3 || Math.abs(dz) > L.r * 1.3) continue;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < lakeRadius(L, Math.atan2(dz, dx)) * 1.02) return L;
    }
    return null;
  }
  // Close to a lake (within its shore band), for wetland plants and colours.
  function nearLake(x, z, extra = 1.45) {
    for (const L of lakes) {
      const dx = x - L.x, dz = z - L.z, lim = L.r * extra;
      if (dx * dx + dz * dz < lim * lim) return L;
    }
    return null;
  }

  function biomeAt(x, z) {
    const cu = coastU(x, z);
    if (cu > -430 && cu > -230 - 200 * (1 - headland(x, z)) * smooth(-0.2, 0.3, nHead(x / 500 + 9, z / 500))) return 'coast';
    const m = mountainMask(x, z);
    if (m > 0.5) return 'alpine';
    if (nearLake(x, z, 1.4)) return 'wetlands';
    const w = wetness(x, z);
    if (m > 0.24) return w > 0.5 ? 'pinewood' : 'highlands';
    if (w > 0.74) return 'wetlands';
    if (w < 0.33) return 'heath';
    if (pineField(x, z) > 0.68) return 'pinewood';
    return 'temperate';
  }

  return { analyticHeight, baseHeight, rawHeight, erosionAt, eroded: !!ero, biomeAt, mountainMask, wetness, pineField, lakes, lakeAt, nearLake, lakeRadius, smooth, coastU, coastX, headland, valleys, upland, seaLevel: SEA };
}
