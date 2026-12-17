// Leaf-card canopies for Explorer.
//
// A crown is a cluster of small textured quads ("cards") scattered through a
// unit sphere. The cut-out leaf texture breaks up the silhouette and the
// shadows, while the vertex normals point away from the crown centre so the
// whole cluster lights like a soft volume rather than a set of flat cards.
// 40 cards = 80 triangles: the same budget as the old icosahedron blobs.

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// Greyscale leaf spray with alpha; the material colour supplies the hue.
export function makeLeafTexture(THREE, { seed = 7, size = 256, leaves = 70, narrow = false } = {}) {
  const random = rng(seed);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const c = size / 2;
  // A few twigs first so leaves overlap them.
  ctx.strokeStyle = 'rgba(70,62,50,1)';
  for (let i = 0; i < 5; i++) {
    const a = random() * Math.PI * 2;
    ctx.lineWidth = 1.5 + random() * 1.5;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * size * 0.05, c + Math.sin(a) * size * 0.05);
    ctx.lineTo(c + Math.cos(a) * size * 0.42, c + Math.sin(a) * size * 0.42);
    ctx.stroke();
  }
  for (let i = 0; i < leaves; i++) {
    const r = Math.sqrt(random()) * size * 0.43;
    const a = random() * Math.PI * 2;
    const x = c + Math.cos(a) * r, y = c + Math.sin(a) * r;
    const len = size * (narrow ? 0.05 : 0.045) * (0.75 + random() * 0.6);
    const wid = len * (narrow ? 0.42 : 0.6);
    const rot = a + (random() - 0.5) * 1.6;
    const v = 150 + random() * 105 - (r / size) * 60;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = `rgb(${v | 0},${(v * 1.02) | 0},${(v * 0.92) | 0})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, len, wid, 0, 0, Math.PI * 2);
    ctx.fill();
    // Midrib and a lit edge give each leaf a little form.
    ctx.strokeStyle = `rgba(${(v * 0.7) | 0},${(v * 0.72) | 0},${(v * 0.6) | 0},0.9)`;
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(-len * 0.9, 0); ctx.lineTo(len * 0.9, 0); ctx.stroke();
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function makeLeafCardGeometry(THREE, { cards = 40, seed = 1, stretchY = 1, cardSize = 0.62 } = {}) {
  const random = rng(seed);
  const pos = [], nor = [], uv = [], idx = [], card = [];
  const d = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3();
  const u = new THREE.Vector3(), v = new THREE.Vector3(), p = new THREE.Vector3(), sn = new THREE.Vector3();
  for (let i = 0; i < cards; i++) {
    // Uniform direction, biased toward the outer shell.
    const z = random() * 2 - 1, a = random() * Math.PI * 2, rr = Math.sqrt(1 - z * z);
    d.set(Math.cos(a) * rr, z, Math.sin(a) * rr);
    const radius = 0.45 + 0.5 * Math.sqrt(random());
    const centre = d.clone().multiplyScalar(radius);
    centre.y *= stretchY;
    // Card faces partly outward, partly random, so clusters look fluffy from any side.
    t.set(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1).normalize();
    n.copy(d).multiplyScalar(0.55).addScaledVector(t, 0.45).normalize();
    u.set(0, 1, 0).cross(n);
    if (u.lengthSq() < 1e-4) u.set(1, 0, 0);
    u.normalize();
    v.crossVectors(n, u).normalize();
    const spin = random() * Math.PI * 2, cs = Math.cos(spin), ss = Math.sin(spin);
    const uu = u.clone().multiplyScalar(cs).addScaledVector(v, ss);
    const vv = v.clone().multiplyScalar(cs).addScaledVector(u, -ss);
    const s = cardSize * (0.8 + random() * 0.45);
    const base = pos.length / 3;
    for (const [a1, b1, tu, tv] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) {
      p.copy(centre).addScaledVector(uu, a1 * s).addScaledVector(vv, b1 * s);
      pos.push(p.x, p.y, p.z);
      // Spherical normal, nudged slightly toward the card's own facing.
      sn.copy(p).normalize().multiplyScalar(0.85).addScaledVector(n, 0.15).normalize();
      nor.push(sn.x, sn.y, sn.z);
      uv.push(tu, tv);
      // A per-card random (not from the layout generator), so seasons can drop cards.
      const h = Math.abs(Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453);
      card.push(h - Math.floor(h));
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aCard', new THREE.Float32BufferAttribute(card, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

// Turn a foliage material into a leaf-card material. Call before
// addFoliageShading / atmosphere attachment so all patches chain.
export function makeLeafCardMaterial(material, texture, { antialias = true } = {}) {
  material.map = texture;
  material.alphaTest = 0.42;
  material.alphaToCoverage = antialias;
  material.side = 2; // THREE.DoubleSide
  material.color.multiplyScalar(1.55); // the texture averages ~0.65 grey
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      // Keep coverage as the texture shrinks into its mips, so distant crowns
      // do not thin out into see-through lace.
      .replace('#include <map_fragment>', `#include <map_fragment>
#ifdef USE_MAP
{
  vec2 lc = vMapUv * 256.0;
  float lod = 0.5 * log2(max(max(dot(dFdx(lc), dFdx(lc)), dot(dFdy(lc), dFdy(lc))), 1.0));
  diffuseColor.a = clamp(diffuseColor.a * (1.0 + lod * 0.45), 0.0, 1.0);
}
#endif`)
      // Both faces use the crown's outward normal (no back-face flip).
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
normal = normalize(vNormal);
nonPerturbedNormal = normal;`);
  };
  material.customProgramCacheKey = () => previousKey + '|leafCards';
  material.needsUpdate = true;
  return material;
}
