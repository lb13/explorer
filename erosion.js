// Erosion: the land worn by water and gravity, run once on a height grid
// before anything is placed on it.
//
// Rain: many droplets, each landing at a random spot and running downhill,
// picking up soil where it speeds up and laying it down where it slows, until
// it evaporates. Together they cut gullies down the slopes, sharpen the
// ridges between them, and spread fans and flats at the foot. Gravity: loose
// material on slopes steeper than the angle of repose slides down until it
// rests, so screes and talus aprons form below the crags.
//
// The simulation is heavy (a million droplets), so it is run once, offline,
// by tools/bake-erosion.mjs, and the game loads what it changed from
// terrain-erosion.bin: the same land on every device, at no cost at load.
// The file carries sample heights of the land it was baked from; if the
// landform has since changed, the game leaves erosion out rather than apply
// it to the wrong shape (re-run the bake after changing landform.js or
// rivers.js).

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Erode a square height grid in place.
 * @param {Float32Array} h      heights in metres, row-major, N×N
 * @param {number} N
 * @param {number} cell         grid spacing in metres
 * @param {object} [o]
 * @param {Float32Array} [o.hardness]  0–1 per cell: 1 resists erosion entirely
 */
export function erode(h, N, cell, o = {}) {
  const {
    seed = 0x5eed, droplets = Math.round(N * N * 0.4), maxSteps = 90,
    inertia = 0.12, capacity = 3.2, minSlope = 0.012, erodeRate = 0.28, depositRate = 0.22,
    evaporate = 0.018, gravity = 4, radius = 2, maxErode = 1.6,
    talusDeg = 36, talusPasses = 24, hardness = null
  } = o;
  const rnd = mulberry32(seed);

  // Erosion brush: cells within `radius`, weighted toward the middle.
  const bi = [], bw = [];
  let wsum = 0;
  for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d > radius) continue;
    const w = radius + 0.5 - d;
    bi.push(dz * N + dx); bw.push(w); wsum += w;
  }
  const brushI = Int32Array.from(bi), brushW = Float64Array.from(bw.map(w => w / wsum)), B = brushI.length;

  const lo = radius + 1, hi = N - radius - 2;
  for (let d = 0; d < droplets; d++) {
    let px = lo + rnd() * (hi - lo), pz = lo + rnd() * (hi - lo);
    let dx = 0, dz = 0, speed = 1, water = 1, sed = 0;
    for (let s = 0; s < maxSteps; s++) {
      const ix = px | 0, iz = pz | 0, fx = px - ix, fz = pz - iz, k = iz * N + ix;
      const h00 = h[k], h10 = h[k + 1], h01 = h[k + N], h11 = h[k + N + 1];
      const gx = (h10 - h00) * (1 - fz) + (h11 - h01) * fz;
      const gz = (h01 - h00) * (1 - fx) + (h11 - h10) * fx;
      const hOld = h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz;
      dx = dx * inertia - gx * (1 - inertia);
      dz = dz * inertia - gz * (1 - inertia);
      const len = Math.sqrt(dx * dx + dz * dz);
      if (len < 1e-9) break;            // a pit or a perfect flat: it soaks in
      dx /= len; dz /= len;
      const nx = px + dx, nz = pz + dz;
      if (nx < lo || nx >= hi || nz < lo || nz >= hi) break;
      const jx = nx | 0, jz = nz | 0, ux = nx - jx, uz = nz - jz, m = jz * N + jx;
      const hNew = h[m] * (1 - ux) * (1 - uz) + h[m + 1] * ux * (1 - uz) + h[m + N] * (1 - ux) * uz + h[m + N + 1] * ux * uz;
      const dh = hNew - hOld;
      const cap = Math.max(-dh / cell, minSlope) * speed * water * capacity;
      if (sed > cap || dh > 0) {
        // Slowing, or climbing out of a hollow: lay sediment down (filling
        // the hollow at most up to the rim).
        const dep = dh > 0 ? Math.min(dh, sed) : (sed - cap) * depositRate;
        sed -= dep;
        h[k] += dep * (1 - fx) * (1 - fz);
        h[k + 1] += dep * fx * (1 - fz);
        h[k + N] += dep * (1 - fx) * fz;
        h[k + N + 1] += dep * fx * fz;
      } else {
        // Speeding downhill: take soil, never more than the fall itself.
        let ero = Math.min((cap - sed) * erodeRate, -dh, maxErode);
        if (hardness) ero *= 1 - hardness[k];
        for (let b = 0; b < B; b++) h[k + brushI[b]] -= ero * brushW[b];
        sed += ero;
      }
      const v2 = speed * speed - dh / cell * gravity;
      speed = v2 > 0 ? Math.min(Math.sqrt(v2), 8) : 0;
      water *= 1 - evaporate;
      px = nx; pz = nz;
    }
  }

  // Gravity: anything steeper than the angle of repose slides down. Each
  // pass moves half the excess toward the lower neighbours, in a fixed order.
  const T = Math.tan(talusDeg * Math.PI / 180) * cell, TD = T * Math.SQRT2;
  const nb = [1, -1, N, -N, N + 1, N - 1, -N + 1, -N - 1];
  const lim = [T, T, T, T, TD, TD, TD, TD];
  const move = new Float32Array(N * N);
  for (let p = 0; p < talusPasses; p++) {
    move.fill(0);
    let moved = 0;
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
      const k = j * N + i, hk = h[k];
      let total = 0, maxEx = 0;
      for (let q = 0; q < 8; q++) {
        const ex = hk - h[k + nb[q]] - lim[q];
        if (ex > 0) { total += ex; if (ex > maxEx) maxEx = ex; }
      }
      if (total <= 0) continue;
      const amt = maxEx * 0.5 * (hardness ? 1 - 0.7 * hardness[k] : 1);
      move[k] -= amt;
      for (let q = 0; q < 8; q++) {
        const ex = hk - h[k + nb[q]] - lim[q];
        if (ex > 0) move[k + nb[q]] += amt * ex / total;
      }
      moved += amt;
    }
    for (let k = 0; k < N * N; k++) h[k] += move[k];
    if (moved < 1e-3) break;
  }
  return h;
}


// ── The baked file ─────────────────────────────────────────────────
// Header (little-endian): 'ERO1', N, x0, step, maxDepth, nCheck, then nCheck
// (x, z, height) samples of the land it was baked from; then N×N signed bytes,
// row-major from (x0, x0): the change in height, stored on a square-root
// scale so small changes keep fine steps.
const MAGIC = 0x314f5245;   // 'ERO1'

export function encodeErosion(delta, N, x0, step, maxDepth, checks) {
  const head = 24 + checks.length * 12, buf = new ArrayBuffer(head + N * N), dv = new DataView(buf);
  dv.setUint32(0, MAGIC, true); dv.setUint32(4, N, true);
  dv.setFloat32(8, x0, true); dv.setFloat32(12, step, true); dv.setFloat32(16, maxDepth, true);
  dv.setUint32(20, checks.length, true);
  checks.forEach(([x, z, h], i) => { dv.setFloat32(24 + i * 12, x, true); dv.setFloat32(28 + i * 12, z, true); dv.setFloat32(32 + i * 12, h, true); });
  const q = new Int8Array(buf, head);
  for (let k = 0; k < N * N; k++) {
    const d = Math.max(-maxDepth, Math.min(maxDepth, delta[k]));
    q[k] = Math.round(Math.sign(d) * Math.sqrt(Math.abs(d) / maxDepth) * 127);
  }
  return buf;
}

export function decodeErosion(buf) {
  const dv = new DataView(buf);
  if (buf.byteLength < 24 || dv.getUint32(0, true) !== MAGIC) return null;
  const N = dv.getUint32(4, true), x0 = dv.getFloat32(8, true), step = dv.getFloat32(12, true);
  const maxDepth = dv.getFloat32(16, true), nc = dv.getUint32(20, true), head = 24 + nc * 12;
  if (buf.byteLength !== head + N * N) return null;
  const checks = [];
  for (let i = 0; i < nc; i++) checks.push([dv.getFloat32(24 + i * 12, true), dv.getFloat32(28 + i * 12, true), dv.getFloat32(32 + i * 12, true)]);
  const q = new Int8Array(buf, head), delta = new Float32Array(N * N);
  for (let k = 0; k < N * N; k++) { const t = q[k] / 127; delta[k] = (q[k] < 0 ? -t * t : t * t) * maxDepth; }
  return { N, x0, step, delta, checks };
}

// Fetch the baked file (null if it is missing or unreadable).
export async function loadErosion(url) {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    return decodeErosion(await r.arrayBuffer());
  } catch (e) {
    return null;
  }
}
