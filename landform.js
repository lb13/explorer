// The shape of the land: mountains, hills, plains, lakes and the regions
// (biomes) that sit on them.
//
// The first world was a sum of sine waves with a few mountain bumps near the
// centre, so most of its 11 km was gentle, evenly rolling grassland. This
// module builds the land from gradient noise instead:
//
//   • mountain massifs (ridged noise) in the west, along the north and in the
//     south-east, with snow on the highest peaks; the river cuts a valley
//     through them rather than climbing over them
//   • rolling hills whose roughness itself varies, so there are flat plains,
//     downs and hill country
//   • a dozen lakes, from mountain tarns to a lake district in the south-west
//   • organic regions: pinewoods on the mountain flanks and in patches,
//     heath on dry ground, wetlands on wet ground and lake shores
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
 * @param {(x:number,z:number)=>number} [o.valleyDistanceAt]  how far outside its valley (mountains part for it)
 */
export function createLandform({ riverDistanceAt, valleyDistanceAt = riverDistanceAt }) {
  const nWarpA = makeNoise(0x1a2b), nWarpB = makeNoise(0x2b3c);
  const nRidge = makeNoise(0x3c4d), nHill = makeNoise(0x4d5e), nRough = makeNoise(0x5e6f);
  const nDetail = makeNoise(0x6f70), nRegion = makeNoise(0x7081), nWet = makeNoise(0x8192), nPine = makeNoise(0x92a3);

  const fbm = (n, x, z, oct) => {
    let s = 0, a = 0.5, f = 1;
    for (let i = 0; i < oct; i++) { s += a * n(x * f, z * f); f *= 2.03; a *= 0.5; }
    return s;
  };
  // Ridged multifractal: sharp crests, smooth valleys; each octave is
  // weighted by the one before, so detail gathers on the ridges.
  const ridged = (x, z) => {
    let s = 0, a = 0.5, f = 1, w = 1;
    for (let i = 0; i < 6; i++) {
      let r = 1 - Math.abs(nRidge(x * f, z * f));
      r *= r;
      s += r * a * w;
      w = Math.min(1, r * 1.6);
      f *= 2.07; a *= 0.5;
    }
    return s;   // ~0…1, mean ~0.35
  };

  // ── Regions ──────────────────────────────────────────────────────
  // Where mountains rise. Elliptical massifs with noisy edges, plus scattered
  // lone hills, faded out by the coast and in the river valley.
  const massifs = [
    { x: -4300, z: -400, rx: 1500, rz: 2900, k: 1.0 },    // western mountains
    { x: -1400, z: -4550, rx: 3700, rz: 950, k: 0.9 },    // northern range
    { x: 2950, z: 3450, rx: 1150, rz: 1500, k: 0.7 },     // south-east highlands
    { x: 1250, z: -1450, rx: 700, rz: 650, k: 0.55 },     // central fells
    { x: -2500, z: 1150, rx: 650, rz: 480, k: 0.5 },      // western fells
    { x: 3100, z: -3600, rx: 900, rz: 700, k: 0.6 }       // north-east crags
  ];
  function mountainMaskRaw(x, z) {
    const wx = x + 900 * nWarpA(x / 3000, z / 3000) + 300 * nWarpA(x / 800 + 3, z / 800);
    const wz = z + 900 * nWarpB(x / 3000, z / 3000) + 300 * nWarpB(x / 800, z / 800 + 3);
    let m = 0;
    for (const r of massifs) {
      const dx = (wx - r.x) / r.rx, dz = (wz - r.z) / r.rz;
      const e = 1 - (dx * dx + dz * dz);
      if (e > 0) m = Math.max(m, r.k * smooth(0, 1, e));
    }
    // Lone hills anywhere.
    m = Math.max(m, 0.42 * smooth(0.25, 0.65, nRegion(x / 1700 + 5.2, z / 1700 - 3.1)));
    m *= 1 - smooth(3300, 4300, x);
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
  const mountainMask = bake(mountainMaskRaw);
  // How hilly the non-mountain land is: some plains, some downs, some hill country.
  const roughness = bake((x, z) => 0.12 + 0.88 * smooth(-0.35, 0.45, fbm(nRough, x / 3200, z / 3200, 2)));
  const wetness = bake((x, z) => 0.5 + 0.75 * fbm(nWet, x / 2400 + 11.3, z / 2400 - 4.7, 3));
  const pineField = bake((x, z) => 0.5 + 0.8 * fbm(nPine, x / 1900 - 2.2, z / 1900 + 7.9, 3));

  // ── Height before lakes ───────────────────────────────────────────
  function baseHeight(x, z) {
    // Broad swells and valleys (tens of metres over kilometres).
    const broad = 22 * fbm(nHill, x / 4200 + 3.3, z / 4200 - 1.7, 3);
    // Hills, scaled by the local roughness.
    const hills = 52 * roughness(x, z) * fbm(nHill, x / 1150, z / 1150, 4);
    // Mountains.
    const m = mountainMask(x, z);
    let mountains = 0;
    if (m > 0.001) {
      const wx = x + 380 * nWarpA(x / 900 + 7, z / 900), wz = z + 380 * nWarpB(x / 900, z / 900 + 7);
      const r = ridged(wx / 1650, wz / 1650);
      mountains = Math.pow(m, 1.6) * (25 + 400 * Math.pow(r, 1.5));
    }
    // Small-scale ground shape (a few metres).
    const detail = 1.6 * nDetail(x / 85, z / 85) + 0.7 * nDetail(x / 31 + 9.1, z / 31 - 3.3);
    const base = 16 + broad + hills + mountains + detail;
    const coast = smooth(4550, 5650, x);
    return base + (-5.5 - base) * coast;
  }

  // ── Lakes ─────────────────────────────────────────────────────────
  // Each lake gets a water level from the land around it; the basin is
  // carved below it and the shore raised just above it, so the water never
  // spills. Outlines are wobbled so they are not circles.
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
    if (x > 4450) return 'coast';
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

  return { analyticHeight, baseHeight, biomeAt, mountainMask, wetness, pineField, lakes, lakeAt, nearLake, lakeRadius, smooth };
}
