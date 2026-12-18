// Bakes terrain-erosion.bin: runs the rain over the land once (erosion.js)
// and stores what it changed. Run from the repository root after changing
// landform.js or rivers.js (the game leaves erosion out if the file no longer
// matches the land):
//
//   node tools/bake-erosion.mjs
//
// The land is built exactly as main.js builds it.
import { writeFileSync } from 'fs';
import { createRivers } from '../rivers.js';
import { createLandform } from '../landform.js';
import { erode, encodeErosion } from '../erosion.js';

const t0 = Date.now();
const courses = createRivers();
const mainBase = courses.base[0];
const land = createLandform({
  riverDistanceAt: (x, z) => { let m = 1e9; for (const p of mainBase) m = Math.min(m, Math.hypot(x - p[0], z - p[1])); return m; },
  valleyDistanceAt: courses.valleyDistance, allValleysDistanceAt: courses.valleyDistanceAll
});
const smooth = land.smooth;

// 12.5 m grid over the whole map.
const N = 961, X0 = -6000, STEP = 12.5;
const h = new Float32Array(N * N);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) h[j * N + i] = land.rawHeight(X0 + i * STEP, X0 + j * STEP);
const before = h.slice();

// Steep ground is steep because it is hard rock: crags, cliffs and the steps
// of the waterfalls wear far more slowly than soil.
const hardness = new Float32Array(N * N);
for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
  const k = j * N + i;
  const sx = (h[k + 1] - h[k - 1]) / (2 * STEP), sz = (h[k + N] - h[k - N]) / (2 * STEP);
  hardness[k] = 0.9 * smooth(0.2, 0.55, Math.sqrt(sx * sx + sz * sz));
}

erode(h, N, STEP, {
  seed: 0x7a1e, droplets: Math.round(N * N * (+process.env.RAIN || 3.6)), maxSteps: 80, radius: 2,
  capacity: 4, erodeRate: 0.3, depositRate: 0.05, maxErode: 1.5, evaporate: 0.02, talusPasses: 0, hardness
});

// Distance to the nearest river or beck course (as laid out before the land
// exists), out to 130 m.
const riverDist = new Float32Array(N * N).fill(1e9);
for (const line of courses.base) for (const [px, pz] of line) {
  const ci = Math.round((px - X0) / STEP), cj = Math.round((pz - X0) / STEP), r = Math.ceil(130 / STEP) + 1;
  for (let j = Math.max(0, cj - r); j <= Math.min(N - 1, cj + r); j++) for (let i = Math.max(0, ci - r); i <= Math.min(N - 1, ci + r); i++) {
    const d = Math.hypot(X0 + i * STEP - px, X0 + j * STEP - pz);
    if (d < riverDist[j * N + i]) riverDist[j * N + i] = d;
  }
}

// Ease the deepest cuts and fills off, and change nothing along the coast
// (the beaches and cliffs are shaped in main.js), at the map's edge, or along
// the rivers, whose courses (levels, falls, banks) rivers.js shapes.
const CUT = 40, FILL = 8;
const delta = new Float32Array(N * N);
let lo = 0, hi = 0, sum = 0;
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const k = j * N + i, x = X0 + i * STEP, z = X0 + j * STEP;
  let d = h[k] - before[k];
  d = d > 0 ? d * FILL / (FILL + d) : d * CUT / (CUT - d);
  d *= (1 - smooth(-800, -250, land.coastU(x, z))) * (1 - smooth(5500, 5900, Math.max(Math.abs(x), Math.abs(z))))
    * smooth(50, 130, riverDist[k]);
  delta[k] = d; lo = Math.min(lo, d); hi = Math.max(hi, d); sum += Math.abs(d);
}

// Sample heights of this land, so the game can tell if the file is stale.
const checks = [];
for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) {
  const x = -5350 + i * 1190 + 37 * j, z = -5350 + j * 1190 + 23 * i;
  checks.push([x, z, land.rawHeight(x, z)]);
}
const buf = encodeErosion(delta, N, X0, STEP, CUT, checks);
writeFileSync(new URL('../terrain-erosion.bin', import.meta.url), Buffer.from(buf));
console.log(`terrain-erosion.bin: ${N}×${N} at ${STEP} m, cut to ${lo.toFixed(1)} m, fill to ${hi.toFixed(1)} m, mean change ${(sum / N / N).toFixed(2)} m, ${(buf.byteLength / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
