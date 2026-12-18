// Procedural ground textures for Explorer's terrain shader.
//
// Everything here is generated at load from tileable (periodic) noise, so
// nothing is downloaded and every device makes the same pixels.
//
//  • makeRockTexture: bare rock, RGBA = (albedo, normal x, normal y, height).
//    Jointed blocks with cracks between, a knobbly surface, lichen-pale crusts
//    (the strata come from height, in the shader). The terrain
//    shader projects it onto steep ground from three sides (triplanar), so
//    cliffs and crags are not smeared, and uses it small for scree.
//  • addSoilNormals: turns the existing grey soil grain (in a canvas) into a
//    bump map too, writing normals into its green and blue channels while
//    the red channel keeps the grain the shader already uses.

function periodicNoise(period, seed) {
  // Value noise on a lattice that wraps every `period` cells.
  const g = new Float32Array(period * period);
  let s = seed >>> 0;
  for (let i = 0; i < g.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; g[i] = s / 4294967296; }
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const x0 = ((xi % period) + period) % period, y0 = ((yi % period) + period) % period;
    const x1 = (x0 + 1) % period, y1 = (y0 + 1) % period;
    const a = g[y0 * period + x0], b = g[y0 * period + x1], c = g[y1 * period + x0], d = g[y1 * period + x1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

/** Bare rock: RGBA bytes = albedo, normal.x, normal.y, height. */
export function makeRockTexture(THREE, size = 512) {
  const H = new Float32Array(size * size), A = new Float32Array(size * size);
  const P = [4, 8, 16, 32, 64], oct = P.map((p, i) => periodicNoise(p, 0x5eed + i * 977));
  const crust = periodicNoise(16, 0xc0de), warp = periodicNoise(8, 0xa11ce);
  const grainA = periodicNoise(128, 0x6a1), grainB = periodicNoise(256, 0x6a2);
  // Jointed blocks: a wrapping grid of jittered cell centres (Voronoi). The
  // gap between nearest and second-nearest centre marks the joints; each
  // block stands a little proud or sunk, and has its own shade.
  const C = 7, cx = new Float32Array(C * C), cy = new Float32Array(C * C), ch = new Float32Array(C * C);
  let sd = 0x9e3779b9;
  const rnd = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < C * C; i++) { cx[i] = rnd(); cy[i] = rnd(); ch[i] = rnd(); }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      let f = 0, amp = 0.5;
      for (let k = 0; k < P.length; k++) { f += amp * oct[k](u * P[k], v * P[k]); amp *= 0.5; }
      // Warp the lookup so joints wander rather than run ruler-straight.
      const wu = u + (warp(u * 8, v * 8) - 0.5) * 0.035, wv = v + (warp(u * 8 + 3.3, v * 8) - 0.5) * 0.035;
      const gx = wu * C, gy = wv * C, ix = Math.floor(gx), iy = Math.floor(gy);
      let d1 = 9, d2 = 9, id = 0, rx = 0, ry = 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const qx = ix + ox, qy = iy + oy, k = (((qy % C) + C) % C) * C + (((qx % C) + C) % C);
        const dx = gx - (qx + cx[k]), dy = gy - (qy + cy[k]), d = Math.hypot(dx, dy);
        if (d < d1) { d2 = d1; d1 = d; id = k; rx = dx; ry = dy; } else if (d < d2) d2 = d;
      }
      const edge = d2 - d1;                                  // 0 on a joint
      const joint = 1 - Math.min(1, edge / 0.06);
      const round = Math.sqrt(Math.min(1, edge / 0.35));
      // Each block is a slab tilted its own way (faces catch the light
      // differently), rounded off at its edges, knobbly all over.
      const tx = cx[(id * 7) % (C * C)] - 0.5, ty = cy[(id * 13) % (C * C)] - 0.5;
      // Crystal grain: the fine roughness of weathered stone.
      const grain = grainA(u * 128, v * 128) * 0.6 + grainB(u * 256, v * 256) * 0.4 - 0.5;
      const h = 0.3 + 0.06 * grain + 0.16 * round + 0.22 * (ch[id] - 0.5) + 0.35 * (tx * rx + ty * ry) + 0.5 * (f - 0.5) - 0.22 * joint * joint;
      H[y * size + x] = h;
      const c = crust(u * 16, v * 16);
      A[y * size + x] = 0.5 + 0.35 * grain + 0.2 * (ch[id] - 0.5) + 0.55 * (f - 0.5) - 0.3 * joint * joint + Math.max(0, c - 0.64) * 1.2;
    }
  }
  return pack(THREE, H, A, size, 7);
}

function pack(THREE, H, A, size, strength) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const l = H[y * size + (x + size - 1) % size], r = H[y * size + (x + 1) % size];
      const d = H[((y + size - 1) % size) * size + x], t = H[((y + 1) % size) * size + x];
      let nx = (l - r) * strength, ny = (d - t) * strength;
      const len = Math.hypot(nx, ny, 1);
      nx /= len; ny /= len;
      data[i * 4] = Math.max(0, Math.min(255, A[i] * 255));
      data[i * 4 + 1] = Math.round(nx * 127 + 128);
      data[i * 4 + 2] = Math.round(ny * 127 + 128);
      data[i * 4 + 3] = Math.max(0, Math.min(255, H[i] * 255));
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/**
 * Write a bump map into a grey canvas: green/blue = normal x/y of its
 * (slightly blurred) brightness; red, the grain itself, is kept.
 */
export function addSoilNormals(canvas, strength = 3) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, Hh = canvas.height;
  const img = ctx.getImageData(0, 0, W, Hh), px = img.data;
  const h = new Float32Array(W * Hh);
  for (let i = 0; i < W * Hh; i++) h[i] = px[i * 4] / 255;
  // One box blur, wrapping, so the bumps are clods rather than speckle.
  const b = new Float32Array(W * Hh);
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += h[((y + dy + Hh) % Hh) * W + (x + dx + W) % W];
    b[y * W + x] = s / 9;
  }
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    let nx = (b[y * W + (x + W - 1) % W] - b[y * W + (x + 1) % W]) * strength;
    let ny = (b[((y + Hh - 1) % Hh) * W + x] - b[((y + 1) % Hh) * W + x]) * strength;
    const len = Math.hypot(nx, ny, 1);
    px[i * 4 + 1] = Math.round(nx / len * 127 + 128);
    px[i * 4 + 2] = Math.round(ny / len * 127 + 128);
    px[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * The land's own shading, baked from a square height grid (N×N, `step`
 * metres apart, row-major from −x/−z): for every point, the elevation of the
 * skyline in eight compass directions out to about 1.5 km (for shadows the
 * hills cast across each other at low sun) and the open sky above it (for
 * ambient light in valleys and gullies).
 * Returns bytes: horizonA (directions 0–3, RGBA), horizonB (4–7), ao (R).
 * Direction k points along angle k·45° from +x towards +z; each byte holds
 * elevation / 90°.
 */
export function bakeHorizons(heights, N, step) {
  const A = new Uint8Array(N * N * 4), B = new Uint8Array(N * N * 4), AO = new Uint8Array(N * N);
  // Sample distances in cells, nearer ones closer together.
  const D = [1, 2, 3, 4, 6, 8, 11, 15, 20, 27, 37, 50, 68, 92, 115];
  const NEAR = 20, S = D.length;
  // Per direction and sample: grid offsets, index offset, 1 / distance.
  const OX = new Int32Array(8 * S), OZ = new Int32Array(8 * S), OI = new Int32Array(8 * S), INV = new Float32Array(8 * S);
  let nNear = 0;
  while (nNear < S && D[nNear] <= NEAR) nNear++;
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4, dx = Math.cos(a), dz = Math.sin(a);
    for (let s = 0; s < S; s++) {
      const ox = Math.round(dx * D[s]), oz = Math.round(dz * D[s]), q = k * S + s;
      OX[q] = ox; OZ[q] = oz; OI[q] = oz * N + ox; INV[q] = 1 / (Math.hypot(ox, oz) * step);
    }
  }
  const scale = 255 / (Math.PI / 2), MAXD = D[S - 1];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const at = j * N + i, h0 = heights[at] + 1.5;   // eye a little above the ground
      const inner = i >= MAXD && j >= MAXD && i < N - MAXD && j < N - MAXD;
      let open = 0;
      for (let k = 0; k < 8; k++) {
        let tFar = 0, tNear = 0;
        const base = k * S;
        for (let s = 0; s < S; s++) {
          const q = base + s;
          if (!inner) { const x = i + OX[q], z = j + OZ[q]; if (x < 0 || z < 0 || x >= N || z >= N) break; }
          const t = (heights[at + OI[q]] - h0) * INV[q];
          if (t > tFar) tFar = t;
          if (s === nNear - 1) tNear = tFar;
        }
        const e = Math.atan(tFar) * scale + 0.5;
        if (k < 4) A[at * 4 + k] = e > 255 ? 255 : e; else B[at * 4 + k - 4] = e > 255 ? 255 : e;
        // Open sky this way: 1 for a flat horizon.
        open += 1 - tNear / Math.sqrt(1 + tNear * tNear);
      }
      AO[at] = 255 * Math.pow(open / 8, 1.5) + 0.5;
    }
  }
  return { horizonA: A, horizonB: B, ao: AO };
}
