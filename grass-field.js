// Dense, player-following grass for Explorer.
//
// A fixed set of tufts lives in a square tile. In the vertex shader each tuft
// wraps to the copy of the tile nearest the camera, so the field always
// surrounds the player without any CPU work per frame. Height and colour come
// from textures baked from the terrain, so blades stand on the rendered ground
// and take on the colour of the land beneath them; a density channel keeps
// grass out of rivers, beaches, scree and deep forest.

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// One tuft: several tapered, two-segment blades. Local y runs 0 (root) → 1 (tip).
function tuftGeometry(THREE, blades, random) {
  const pos = [], idx = [];
  for (let b = 0; b < blades; b++) {
    const a = random() * Math.PI * 2;
    const ox = (random() - 0.5) * 0.22, oz = (random() - 0.5) * 0.22;
    const w = 0.028 + random() * 0.02;
    const lean = 0.08 + random() * 0.16;
    const h = 0.65 + random() * 0.35;
    const dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx;
    const n = pos.length / 3;
    const ring = (t, width) => {
      const bend = lean * t * t;
      pos.push(ox + dx * bend + sx * width, t * h, oz + dz * bend + sz * width);
      pos.push(ox + dx * bend - sx * width, t * h, oz + dz * bend - sz * width);
    };
    ring(0, w);
    ring(0.55, w * 0.72);
    pos.push(ox + dx * lean, h, oz + dz * lean);
    idx.push(n, n + 1, n + 2, n + 1, n + 3, n + 2, n + 2, n + 3, n + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

const NOISE_GLSL = /* glsl */`
float gfHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float gfNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gfHash(i), gfHash(i + vec2(1, 0)), u.x), mix(gfHash(i + vec2(0, 1)), gfHash(i + vec2(1, 1)), u.x), u.y);
}`;

/**
 * @param heightTexture R32F texture of terrain vertex heights, (seg+1)² texels
 * @param groundTexture RGBA8: rgb = sqrt(ground colour), a = grass density
 */
// detail: optional { glsl, uniforms } providing tdDetailHeight(vec2) — the
// fine terrain around the player — used instead of the coarse height texture.
export function createGrassField(THREE, { scene, heightTexture, groundTexture, terrainSize, terrainSegments, isMobile, detail = null, trail = null, seed = 0x6a55 }) {
  const random = rng(seed);
  const layers = [
    // Near: dense, fine blades right around the player.
    { tile: 44, count: isMobile ? 9000 : 24000, fade: [15, 21], scale: 0.62, blades: 5 },
    // Mid: sparser and a touch taller, fading into the ground colour.
    { tile: 150, count: isMobile ? 12000 : 36000, fade: isMobile ? [38, 52] : [55, 72], scale: 0.78, blades: 4 }
  ];
  const shared = {
    uGrassTime: { value: 0 },
    uGrassCenter: { value: new THREE.Vector2() },
    uHeightTex: { value: heightTexture },
    uGroundTex: { value: groundTexture },
    uTerrainSize: { value: terrainSize },
    uTerrainSeg: { value: terrainSegments }
  };
  const meshes = [];

  for (const layer of layers) {
    const base = tuftGeometry(THREE, layer.blades, random);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('normal', base.attributes.normal);
    const data = new Float32Array(layer.count * 4);
    for (let i = 0; i < layer.count; i++) {
      data[i * 4] = random() * layer.tile;
      data[i * 4 + 1] = random() * layer.tile;
      data[i * 4 + 2] = random() * Math.PI * 2;
      data[i * 4 + 3] = random();
    }
    geo.setAttribute('aTuft', new THREE.InstancedBufferAttribute(data, 4));
    geo.instanceCount = layer.count;

    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
    const params = { uTile: { value: layer.tile }, uFade: { value: new THREE.Vector2(...layer.fade) }, uTuftScale: { value: layer.scale } };
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, shared, params, detail ? detail.uniforms : {}, trail ? trail.uniforms : {});
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec4 aTuft;
uniform float uGrassTime;
uniform vec2 uGrassCenter;
uniform sampler2D uHeightTex;
uniform sampler2D uGroundTex;
uniform float uTerrainSize;
uniform float uTerrainSeg;
uniform float uTile;
uniform vec2 uFade;
uniform float uTuftScale;
${trail ? 'uniform sampler2D uTrailTex;\nuniform vec2 uTrailOrigin;\nuniform float uTrailSize;' : ''}
varying vec3 vGrassCol;
varying float vGrassH;
${NOISE_GLSL}
${detail ? detail.glsl : ''}
float gfTerrainHeight(vec2 p) {
${detail ? '  return tdDetailHeight(p);' : ''}
  float stepSize = uTerrainSize / uTerrainSeg;
  vec2 f = (p + uTerrainSize * 0.5) / stepSize;
  ivec2 i = clamp(ivec2(floor(f)), ivec2(0), ivec2(int(uTerrainSeg) - 1));
  vec2 t = f - vec2(i);
  float ha = texelFetch(uHeightTex, i, 0).r;
  float hd = texelFetch(uHeightTex, i + ivec2(1, 0), 0).r;
  float hb = texelFetch(uHeightTex, i + ivec2(0, 1), 0).r;
  float hc = texelFetch(uHeightTex, i + ivec2(1, 1), 0).r;
  if (t.x + t.y < 1.0) return ha + (hd - ha) * t.x + (hb - ha) * t.y;
  return hc + (hb - hc) * (1.0 - t.x) + (hd - hc) * (1.0 - t.y);
}`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', `
vec2 gfWorld = aTuft.xy + floor((uGrassCenter - aTuft.xy) / uTile + 0.5) * uTile;
float gfDist = length(gfWorld - uGrassCenter);
vec4 gfGround = texture2D(uGroundTex, (gfWorld + uTerrainSize * 0.5) / uTerrainSize);
float gfClump = gfNoise(gfWorld * 0.07) * 0.65 + gfNoise(gfWorld * 0.31) * 0.35;
float gfKeep = step(aTuft.w, gfGround.a * (0.25 + 0.75 * smoothstep(0.2, 0.68, gfClump)));
float gfFade = 1.0 - smoothstep(uFade.x, uFade.y, gfDist);
float gfRand = fract(aTuft.w * 91.7);
float gfS = uTuftScale * (0.65 + 0.7 * gfRand) * gfKeep * gfFade;
${trail ? `// Game trails, deer beds and earths: the grass is worn away or flattened.
vec2 gfTrUv = (gfWorld - uTrailOrigin) / uTrailSize + 0.5;
if (gfTrUv.x > 0.0 && gfTrUv.x < 1.0 && gfTrUv.y > 0.0 && gfTrUv.y < 1.0) gfS *= 1.0 - 0.92 * texture2D(uTrailTex, gfTrUv).r;` : ''}
float gfH = gfS * (0.6 + 0.9 * gfClump);
float gfC = cos(aTuft.z), gfSn = sin(aTuft.z);
vec3 gfLocal = vec3(gfC * position.x - gfSn * position.z, position.y, gfSn * position.x + gfC * position.z) * vec3(gfS, gfH, gfS);
// Wind: a slow travelling gust front plus fast flutter, stronger toward the tip.
float gfGust = 0.5 + 0.5 * sin(uGrassTime * 0.6 - dot(gfWorld, vec2(0.024, 0.014)));
float gfFlutter = sin(uGrassTime * 2.3 + gfWorld.x * 0.11 + gfWorld.y * 0.08 + aTuft.w * 6.28);
// Gust waves: bands of stronger wind running downwind across the field, the
// grass bowing and showing its paler side as each one passes.
float gfWavePhase = dot(gfWorld, vec2(0.86, 0.5)) * 0.05 - uGrassTime * 0.4 + gfNoise(gfWorld * 0.011) * 4.0;
float gfWave = pow(0.5 + 0.5 * sin(gfWavePhase), 6.0) * smoothstep(0.25, 0.65, gfNoise(gfWorld * 0.004 + vec2(uGrassTime * 0.004, 0.0)));
float gfBend = position.y * position.y * gfH * (0.12 + gfGust * 0.38 + gfWave * 0.8 + gfFlutter * 0.08) * (0.4 + 1.8 * uWind);
gfLocal.xz += vec2(0.86, 0.5) * gfBend;
gfLocal.y -= gfBend * gfBend * 0.35;
vec3 transformed = vec3(gfWorld.x, gfTerrainHeight(gfWorld) - 0.02, gfWorld.y) + gfLocal;
// Colour: the land's own colour, darker at the root, sun-bleached at the tip,
// following the same lush/dry noise the terrain shader uses.
vec3 gfBase = gfGround.rgb * gfGround.rgb;
float gfMacro = gfNoise(gfWorld * 0.0045) * 0.6 + gfNoise(gfWorld * 0.019) * 0.3 + gfNoise(gfWorld * 0.09) * 0.1;
gfBase = mix(gfBase * vec3(0.86, 1.07, 0.8), gfBase * vec3(1.2, 1.1, 0.78), smoothstep(0.32, 0.74, gfMacro));
float gfDry = smoothstep(0.55, 0.95, gfRand) * 0.5;
vec3 gfTip = mix(vec3(1.08, 1.14, 0.86), vec3(1.4, 1.22, 0.74), gfDry);
vGrassCol = gfBase * mix(vec3(0.42), gfTip, position.y) * (0.9 + 0.2 * gfClump);
vGrassCol *= 1.0 + gfWave * position.y * (0.12 + 0.4 * uWind) * vec3(1.05, 1.0, 0.85);
vGrassH = position.y;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGrassCol;\nvarying float vGrassH;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vGrassCol;')
        // Both faces of a blade share an upward normal (like the ground), so
        // back faces are not lit as if they faced the soil.
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
nonPerturbedNormal = normal;`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#ifdef USE_FOG
{
  // Backlit blades glow when looking toward a low sun.
  vec3 gfView = normalize(vFogRay);
  float gfBack = pow(max(dot(gfView, uSunDir), 0.0), 4.0) * smoothstep(-0.02, 0.15, uSunDir.y);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * gfBack * vGrassH * vec3(1.6, 1.4, 0.9);
}
#endif`);
    };
    material.customProgramCacheKey = () => 'grassField' + (trail ? 'T' : '');
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.userData.noChunk = true;
    scene.add(mesh);
    meshes.push(mesh);
  }

  return {
    meshes,
    update(time, cameraPosition) {
      shared.uGrassTime.value = time;
      shared.uGrassCenter.value.set(cameraPosition.x, cameraPosition.z);
    }
  };
}
