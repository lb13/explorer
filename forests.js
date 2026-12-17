// Forests for Explorer.
//
// The original woodland was placed for a 3 km world and then stretched over
// 11 km, so most of the land read as parkland with scattered trees, and the
// pinewood biome had no pines at all. This module adds real forest stands —
// conifer forest in the pinewoods and uplands, broadleaf woods in the
// temperate lowlands — without moving anything that already exists: it uses
// its own random generator and runs after the seeded world is built.
//
// standsAt() is a deterministic map (no randomness) used both here and by the
// terrain colour/grass bake, so forest floors turn to needle and leaf litter
// exactly where trees stand.
//
// The trees themselves are grown by trees.js from the sites recorded here.
// addInstanceLod (per-instance level of detail in the vertex shader) is
// shared with it.

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ── Deterministic stand map ───────────────────────────────────────

function hash2(ix, iz) {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function valueNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
function standNoise(x, z) {
  return valueNoise(x / 640, z / 640) * 0.55 + valueNoise(x / 210 + 31.7, z / 210 - 12.3) * 0.3 + valueNoise(x / 70 - 7.1, z / 70 + 3.3) * 0.15;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Returns { conifer, broadleaf } densities in 0..1 for a point.
export function makeStandMap({ biomeAt, riverDistanceAt }) {
  const out = { conifer: 0, broadleaf: 0 };
  return function standsAt(x, z) {
    out.conifer = 0; out.broadleaf = 0;
    if (Math.abs(x) > 5650 || Math.abs(z) > 5650) return out;
    const biome = biomeAt(x, z);
    if (biome === 'coast' || biome === 'heath' || biome === 'wetlands') return out;
    const n = standNoise(x, z);
    const river = smooth(30, 70, riverDistanceAt(x, z));
    if (biome === 'pinewood') out.conifer = smooth(0.45, 0.55, n);
    else if (biome === 'alpine') out.conifer = smooth(0.58, 0.67, n) * 0.8;
    else if (biome === 'highlands') out.conifer = smooth(0.62, 0.7, n) * 0.8;
    else if (biome === 'temperate') out.broadleaf = smooth(0.58, 0.67, n);
    out.conifer *= river;
    out.broadleaf *= river;
    return out;
  };
}

// ── Textures and geometry ─────────────────────────────────────────

// A flat spray of conifer needles along a twig, on transparency.
export function makeNeedleTexture(THREE, { seed = 3, size = 256 } = {}) {
  const random = rng(seed);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.clearRect(0, 0, size, size);
  g.lineCap = 'round';
  // Main twig runs along u (left → right), with side shoots.
  const shoots = [];
  for (let k = 0; k < 7; k++) {
    const u0 = 0.08 + k * 0.12 + random() * 0.04;
    const side = k % 2 ? 1 : -1;
    shoots.push({ u0, side, len: 0.22 + random() * 0.16 * (1 - k / 9) });
  }
  const twig = (x0, y0, x1, y1, w) => {
    g.strokeStyle = 'rgb(70,58,40)'; g.lineWidth = w;
    g.beginPath(); g.moveTo(x0 * size, y0 * size); g.lineTo(x1 * size, y1 * size); g.stroke();
  };
  const needles = (x0, y0, x1, y1, density, spread) => {
    const len = Math.hypot(x1 - x0, y1 - y0), n = Math.floor(len * density);
    const dx = (x1 - x0) / len, dy = (y1 - y0) / len;
    for (let i = 0; i < n; i++) {
      const t = i / n, px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t;
      for (const s of [-1, 1]) {
        const ang = Math.atan2(dy, dx) + s * (0.85 + random() * 0.35);
        const l = spread * (0.75 + random() * 0.5) * (1 - t * 0.35);
        const shade = 60 + Math.floor(random() * 40);
        g.strokeStyle = `rgb(${shade - 25},${shade + 30},${shade - 10})`;
        g.lineWidth = size * 0.009;
        g.beginPath();
        g.moveTo(px * size, py * size);
        g.lineTo((px + Math.cos(ang) * l) * size, (py + Math.sin(ang) * l) * size);
        g.stroke();
      }
    }
  };
  twig(0.02, 0.5, 0.97, 0.5, size * 0.018);
  for (const s of shoots) {
    const x1 = s.u0 + s.len * 0.75, y1 = 0.5 + s.side * s.len * 0.62;
    twig(s.u0, 0.5, x1, y1, size * 0.01);
    needles(s.u0, 0.5, x1, y1, 120, 0.065);
  }
  needles(0.02, 0.5, 0.97, 0.5, 140, 0.075);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// One conifer tier, in the same unit space as a ConeGeometry(1, 1): apex at
// y = +0.5, base radius 1 at y = -0.5, so existing cone matrices fit it.
// Built from drooping branch cards in whorls, each rolled a little so the
// tier reads from the side as well as from above.
// Per-instance distance LOD: instances outside [near, far) metres from the
// camera are moved outside the clip volume (no fragments). Chains with other
// onBeforeCompile patches. Not applied in the shadow pass, so only meshes
// whose range covers the shadow area should cast shadows.
export function addInstanceLod(material, near, far) {
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    // After projection, so wind or other vertex patches cannot undo it.
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
#ifdef USE_INSTANCING
{
  vec3 lodCentre = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  float lodDist = distance(lodCentre.xz, cameraPosition.xz);
  if (lodDist < ${near.toFixed(1)} || lodDist >= ${far.toFixed(1)}) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
#endif`);
  };
  material.customProgramCacheKey = () => previousKey + `|lod:${near}:${far}`;
  material.needsUpdate = true;
  return material;
}

// ── Placement ─────────────────────────────────────────────────────

/**
 * Plant forest stands. Returns the sites of conifers { x, z, h, p } and
 * broadleaf trees { x, z, s, th, p } (p: stand density there); the draws
 * of the original layout are kept, so the sites have not moved.
 */
export function plantForests(THREE, { standsAt, heightAt, slopeAt, nearObstacle, addCollider, isMobile }) {
  const random = rng(0xf0e57);
  const conifers = { trees: [] };
  const broadleaf = { trees: [] };
  // Same forest on every device: placement must not depend on it.
  const spacingC = 12.5;
  const spacingB = 15;
  const BLOCK = 64;
  for (let bx = -5632; bx < 5632; bx += BLOCK) {
    for (let bz = -5632; bz < 5632; bz += BLOCK) {
      // Skip whole blocks with no forest (check centre and corners).
      let any = 0;
      for (const [ox, oz] of [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]]) {
        const s = standsAt(bx + ox * BLOCK, bz + oz * BLOCK);
        any = Math.max(any, s.conifer, s.broadleaf);
      }
      if (any < 0.02) continue;
      for (const [kind, spacing] of [['conifer', spacingC], ['broadleaf', spacingB]]) {
        for (let gx = bx; gx < bx + BLOCK; gx += spacing) {
          for (let gz = bz; gz < bz + BLOCK; gz += spacing) {
            const x = gx + random() * spacing, z = gz + random() * spacing;
            const keep = random(), p = standsAt(x, z)[kind];
            if (keep > p * 0.92) continue;
            const y = heightAt(x, z);
            // Treeline: thinning from ~160 m, none above ~200 m.
            if (y > 160 + random() * 40) continue;
            if (slopeAt(x, z) > 0.55 || nearObstacle(x, z, 3.5)) continue;
            if (kind === 'conifer') {
              // Recorded and grown later (trees.js); the draws are kept.
              const h = 13 + random() * 13 + p * 4;
              random(); random();
              conifers.trees.push({ x, z, h, p });
              addCollider(x, z, 0.55, 'tree');
            } else {
              // Recorded and grown later (trees.js); the draws are kept.
              const s = 0.75 + random() * 0.8;
              const th = 9 + random() * 8;
              random();
              const n = 2 + Math.floor(random() * 3);
              for (let j = 0; j < n; j++) for (let k = 0; k < 8; k++) random();
              broadleaf.trees.push({ x, z, s, th, p });
              addCollider(x, z, 0.7 + s * 0.3, 'tree');
            }
          }
        }
      }
    }
  }
  return { conifers, broadleaf };
}
