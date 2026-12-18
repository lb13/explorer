import * as THREE from 'three';
import { buildEnvironmentAssets } from './environment-assets.js';
import { buildTreeSpecies } from './tree-assets.js';
import { createWoodFloor } from './woodfloor.js';
import { SPECIES, VARIANTS, growArchetype, makeBarkTexture, makeNeedleTuftTexture, addGrownWind, updateGrownWind, instanceTrees, blockStands, hash2, valueNoise } from './trees.js';
import { buildWildlife, updateWildlife } from './wildlife.js';
import { createTracks, createTrailMask } from './tracks.js';
import { buildBiomeAssets, updateBiomeWind } from './biome-assets.js';
import { createAudioSystem } from './audio.js';
import { createNightlife } from './nightlife.js';
import { createRuins } from './ruins.js';
import { planCountryside, createCountryside } from './countryside.js';
import { createSkylife } from './skylife.js';
import { createJournal, findPeaks } from './journal.js';
import { createCaves, TERRAIN_GLSL as CAVE_TERRAIN_GLSL } from './caves.js';
import { createWeather } from './weather.js';
import { createRain, createSnow } from './rain.js';
import { createAtmosphere, ATMOSPHERE_GLSL } from './atmosphere.js';
import { createGrassField } from './grass-field.js';
import { createSeasons } from './seasons.js';
import { createDetailTerrain, DETAIL_HEIGHT_GLSL } from './terrain-detail.js';
import { makeLeafTexture, makeLeafCardMaterial } from './leaf-cards.js';
import { makeStandMap, makeNeedleTexture, addInstanceLod, plantForests } from './forests.js';
import { chunkInstancedMeshes, updateChunkVisibility, addFoliageShading } from './render-utils.js';
import { createMap } from './map.js';
import { createLandform } from './landform.js';
import { createRivers } from './rivers.js';
import { makeWaterNormalTexture, createRiverWater, createStillWater } from './water.js';
import { createAnomalies } from './anomalies.js';
import { siteFairyRings, createFairyRings } from './fairy.js';
import { createShoggoth } from './shoggoth.js';
import { createSurvival } from './survival.js';
import { createFalls } from './falls.js';
import { createPost } from './post.js';
import { loadErosion } from './erosion.js';
import { makeRockTexture, addSoilNormals, bakeHorizons } from './ground-textures.js';

const hasTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
const isMobile = matchMedia('(pointer: coarse)').matches || (hasTouch && !matchMedia('(pointer: fine)').matches);
const audioSystem = createAudioSystem();
let audioEnabled = true;
const audioToggle = document.getElementById('audioToggle');
function setAudioEnabled(enabled) {
  audioEnabled = !!enabled;
  audioToggle.setAttribute('aria-pressed', String(audioEnabled));
  audioToggle.textContent = audioEnabled ? 'SOUND · ON' : 'SOUND · OFF';
  audioSystem.setMuted(!audioEnabled);
}
const WORLD_SEED = 0x51a7c0de;
let randomState = WORLD_SEED >>> 0;
Math.random = () => { randomState = (randomState * 1664525 + 1013904223) >>> 0; return randomState / 4294967296; };

// ── Scene & renderer ──────────────────────────────────────────────
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1220);
// Fog colour and density come from the atmosphere module; FogExp2 just enables the fog chunks.
scene.fog = new THREE.FogExp2(0x6a8a82, 0.0004);

const BASE_FOV = 68;
const camera = new THREE.PerspectiveCamera(BASE_FOV, innerWidth / innerHeight, 0.08, 6800);
// Post-processing (post.js) draws the scene multisampled itself; ?post=0 turns it off.
const postOn = new URLSearchParams(location.search).get('post') !== '0';
const renderer = new THREE.WebGLRenderer({ antialias: !isMobile && !postOn, powerPreference: 'high-performance' });
const pixelRatioCap = isMobile ? 1.5 : 2;
renderer.setPixelRatio(Math.min(devicePixelRatio, pixelRatioCap));
renderer.shadowMap.enabled = !isMobile;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.appendChild(renderer.domElement);
if (new URLSearchParams(location.search).has('debug')) window.__explorer = { THREE, scene, camera, renderer };

// ── Sky, sun, moon & aerial perspective ───────────────────────────
// The sun and moon are placed from the device clock and date, so day length
// and moon phase follow the real seasons.
const atmosphere = createAtmosphere(THREE, { scene, isMobile, latitude: 47 });
const weather = createWeather({ override: new URLSearchParams(location.search).get('weather'), snowLine: () => seasons.state.baseSnowLine });
const rain = createRain(THREE, { scene, isMobile });
// The time of year in the land: leaf colour, bare woods, dry grass, the snowline.
const seasons = createSeasons(THREE, { override: new URLSearchParams(location.search).get('season') });

// ── Lighting ──────────────────────────────────────────────────────
const hemi = new THREE.HemisphereLight(0xc8dce8, 0x3e4a30, 0.9);
scene.add(hemi);

// Single shadow-casting key light: the sun by day, the moon by night.
// It is re-centred on the player every frame.
const sun = new THREE.DirectionalLight(0xffe8c8, 2.0);
scene.add(sun);
scene.add(sun.target);
const SHADOW_EXTENT = 170;
const SHADOW_MAP_SIZE = 2048;

// High-altitude cloudscape: a shared soft texture keeps this inexpensive.
const cloudCanvas = document.createElement('canvas');
cloudCanvas.width = cloudCanvas.height = 512;
const cloudCtx = cloudCanvas.getContext('2d');
for (let i = 0; i < 95; i++) {
  const cx = 90 + Math.random() * 332, cy = 115 + Math.random() * 280;
  const rx = 22 + Math.random() * 68, ry = 12 + Math.random() * 34;
  const grad = cloudCtx.createRadialGradient(cx, cy, 1, cx, cy, Math.max(rx, ry));
  grad.addColorStop(0, 'rgba(255,255,255,0.16)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.095)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  cloudCtx.fillStyle = grad;
  cloudCtx.beginPath();
  cloudCtx.ellipse(cx, cy, rx, ry, Math.random() * 0.35, 0, Math.PI * 2);
  cloudCtx.fill();
}
const cloudTexture = new THREE.CanvasTexture(cloudCanvas);
cloudTexture.colorSpace = THREE.SRGBColorSpace;
const cloudMaterial = new THREE.SpriteMaterial({ map: cloudTexture, color: 0xffffff, transparent: true, opacity: 0.58, depthWrite: false, fog: true });
const clouds = [];
// World content never depends on the device: every count below feeds the
// seeded random sequence, so a different count would move everything after it.
// Phones save effort through draw distance, LOD and shadows instead.
const cloudCount = 72;
for (let i = 0; i < cloudCount; i++) {
  const cloud = new THREE.Sprite(cloudMaterial);
  const cx = (Math.random() - 0.5) * 10800;
  const cz = (Math.random() - 0.5) * 10800;
  const size = 260 + Math.random() * 440;
  cloud.position.set(cx, 470 + Math.random() * 310, cz);
  cloud.scale.set(size * (1.4 + Math.random() * 0.8), size * (0.38 + Math.random() * 0.28), 1);
  cloud.userData.drift = 1.2 + Math.random() * 2.8;
  // No longer drawn: the sky dome's world-fixed deck and cirrus (atmosphere.js)
  // took their place. Still made, as they draw on the seeded sequence.
  clouds.push(cloud);
}

if (!isMobile) {
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  sun.shadow.camera.left = -SHADOW_EXTENT;
  sun.shadow.camera.right = SHADOW_EXTENT;
  sun.shadow.camera.top = SHADOW_EXTENT;
  sun.shadow.camera.bottom = -SHADOW_EXTENT;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 1100;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 2.5;
  sun.shadow.camera.updateProjectionMatrix();
}

// ── Materials ─────────────────────────────────────────────────────
const mat = (c, r = 0.92) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
const groundMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, vertexColors: true });
const barkMats = [0x4e3f32, 0x5c4a3a, 0x463a30, 0x3a3228].map(c => mat(c, 0.98));
// three.js draws four values from Math.random (the world's seeded generator)
// for the id of every geometry, material, texture and object it makes. The
// old leaf, crown and pine materials and meshes are gone (trees.js grows the
// trees now), so their draws are replayed where they were made: everything
// placed from the generator keeps its position.
const replayIds = n => { for (let i = 0; i < n * 4; i++) Math.random(); };
replayIds(6 + 3); // leaf and pine materials

// Subtle vertex-level wind animation shared by foliage materials (including instanced trees).
const windMaterials = [];
for (const foliageMat of windMaterials) {
  foliageMat.onBeforeCompile = shader => {
    shader.uniforms.uWindTime = { value: 0 };
    foliageMat.userData.windShader = shader;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWindTime;');
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\nvec4 windWorldPos = instanceMatrix * vec4(transformed, 1.0);\nfloat windWeight = max(0.0, position.y + 0.25) * (0.45 + 1.65 * uWind);\ntransformed.x += sin(windWorldPos.x * 0.035 + windWorldPos.z * 0.021 + uWindTime) * 0.12 * windWeight;\ntransformed.z += cos(windWorldPos.z * 0.028 + uWindTime * 0.72) * 0.07 * windWeight;\n#endif');
  };
}
function updateFoliageWind(t) { for (const m of windMaterials) if (m.userData.windShader) m.userData.windShader.uniforms.uWindTime.value = t; }

// Procedural ground detail. This is a neutral luminance map (not a colour):
// vertex colours carry the hue, the map only adds grain, clods and pebbles.
// It previously held dark green, which multiplied with the dark vertex
// colours and left the land almost black.
const soilCanvas = document.createElement('canvas');
soilCanvas.width = soilCanvas.height = 1024;
const sctx = soilCanvas.getContext('2d');
// The texture uses its own generator; the world generator is then advanced by
// exactly as many draws as the original soil texture consumed (260000 × 5), so
// every tree, rock and plant keeps its established position in the world.
let soilSeed = 0x5011d;
const soilRandom = () => ((soilSeed = (soilSeed * 1664525 + 1013904223) >>> 0) / 4294967296);
for (let i = 0; i < 260000 * 5; i++) Math.random();
sctx.fillStyle = 'rgb(220,220,220)';
sctx.fillRect(0, 0, 1024, 1024);
for (let i = 0; i < 160000; i++) {
  const v = 110 + soilRandom() * 145;
  sctx.fillStyle = `rgba(${v | 0},${v | 0},${v | 0},${0.12 + soilRandom() * 0.38})`;
  const r = 0.4 + soilRandom() * 2.4;
  const px = soilRandom() * 1024, py = soilRandom() * 1024;
  sctx.beginPath();
  sctx.arc(px, py, r, 0, Math.PI * 2);
  sctx.fill();
}
// Broad soft mottling so the tile does not read as uniform static.
for (let i = 0; i < 140; i++) {
  const v = 165 + soilRandom() * 80;
  const px = soilRandom() * 1024, py = soilRandom() * 1024, r = 20 + soilRandom() * 90;
  const g = sctx.createRadialGradient(px, py, 0, px, py, r);
  g.addColorStop(0, `rgba(${v | 0},${v | 0},${v | 0},0.18)`);
  g.addColorStop(1, `rgba(${v | 0},${v | 0},${v | 0},0)`);
  sctx.fillStyle = g;
  sctx.fillRect(px - r, py - r, r * 2, r * 2);
}
// The grain doubles as a bump map: clods and pebbles catch the light.
addSoilNormals(soilCanvas);
const soilTex = new THREE.CanvasTexture(soilCanvas);
soilTex.wrapS = soilTex.wrapT = THREE.RepeatWrapping;
soilTex.repeat.set(1400, 1400);
soilTex.anisotropy = 8;
soilTex.colorSpace = THREE.NoColorSpace;
groundMat.map = soilTex;
groundMat.roughness = 1;
groundMat.color.set(0xffffff);
// World-space terrain shading: two detail scales (to hide tiling), macro
// lush/dry/soil variation from value noise, and a darker grain in hollows.
// Bare rock (ground-textures.js), set at the end of the file: textures made
// here would disturb the seeded layout of everything placed after them.
const groundRock = { value: null };
groundMat.onBeforeCompile = shader => {
  // Cave mouths cut through the hillside (caves.js).
  Object.assign(shader.uniforms, caves.terrainUniforms);
  shader.uniforms.uRockTex = groundRock;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWorld;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec3 vGroundWorld;
${CAVE_TERRAIN_GLSL}
uniform sampler2D uRockTex;
float gHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1, 0)), u.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), u.x), u.y);
}`)
    .replace('void main() {', 'void main() {\n  if (caveMouthCut(vGroundWorld)) discard;')
    .replace('#include <map_fragment>', `
  vec2 gw = vGroundWorld.xz;
  vec4 gSoilA = texture2D(map, gw / 8.5), gSoilB = texture2D(map, gw / 47.0 + vec2(0.31, 0.17));
  float gDetail = gSoilA.r * 0.55 + gSoilB.r * 0.45;
  vec2 gSoilN = (gSoilA.gb * 2.0 - 1.0) * 0.6 + (gSoilB.gb * 2.0 - 1.0) * 0.4;
  // The smooth surface normal in world space (sharp on the fine terrain
  // near the player), for rock on steep faces.
  vec3 gN = normalize((vec4(vNormal, 0.0) * viewMatrix).xyz);
  float gSteep = 1.0 - abs(gN.y);
  float gPatch = gNoise(gw * 0.06 + 13.7);
  float gRock = smoothstep(0.22, 0.42, gSteep + (gPatch - 0.5) * 0.1);
  // Rock, projected from all three sides so a cliff is not smeared, at two
  // scales: ledges and joints, and the knobbly surface on them.
  float gRockLum = 0.5;
  vec3 gRockBump = vec3(0.0);
  if (gRock > 0.01) {
    vec3 tw = pow(abs(gN), vec3(4.0)); tw /= tw.x + tw.y + tw.z;
    vec3 p = vGroundWorld;
    vec4 rx = texture2D(uRockTex, p.zy / 7.0) * 0.65 + texture2D(uRockTex, p.zy / 2.3 + 0.37) * 0.35;
    vec4 ry = texture2D(uRockTex, p.xz / 7.0) * 0.65 + texture2D(uRockTex, p.xz / 2.3 + 0.37) * 0.35;
    vec4 rz = texture2D(uRockTex, p.xy / 7.0) * 0.65 + texture2D(uRockTex, p.xy / 2.3 + 0.37) * 0.35;
    gRockLum = rx.r * tw.x + ry.r * tw.y + rz.r * tw.z;
    vec2 nx = rx.gb * 2.0 - 1.0, ny = ry.gb * 2.0 - 1.0, nz = rz.gb * 2.0 - 1.0;
    gRockBump = tw.x * vec3(0.0, nx.y, nx.x) + tw.y * vec3(ny.x, 0.0, ny.y) + tw.z * vec3(nz.x, nz.y, 0.0);
  }
  // Scree: loose stone on the steep-ish slopes of the high ground, below the
  // crags, in tongues and fans.
  float gScree = smoothstep(0.1, 0.2, gSteep) * (1.0 - gRock) * smoothstep(130.0, 200.0, vGroundWorld.y)
    * smoothstep(0.42, 0.62, gNoise(gw * 0.012 + vec2(gNoise(gw * 0.05) * 1.5, 0.0)));
  vec4 gStone = vec4(0.5, 0.5, 0.5, 0.5);
  // (Stones of a hand to a stride across, the two scales turned to each
  // other so they never line up into a tile.)
  if (gScree > 0.01) gStone = texture2D(uRockTex, gw / 2.6 + 0.71) * 0.6 + texture2D(uRockTex, mat2(0.8, -0.6, 0.6, 0.8) * gw / 1.1) * 0.4;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
  float gMacro = gNoise(gw * 0.0045) * 0.6 + gNoise(gw * 0.019) * 0.3 + gNoise(gw * 0.09) * 0.1;
  vec3 gBase = diffuseColor.rgb;
  vec3 gLush = gBase * vec3(0.86, 1.07, 0.8);
  vec3 gDry = gBase * vec3(1.2, 1.1, 0.78);
  diffuseColor.rgb = mix(gLush, gDry, smoothstep(0.32, 0.74, gMacro));
  // Occasional bare-earth patches.
  diffuseColor.rgb = mix(diffuseColor.rgb, gBase * vec3(1.05, 0.88, 0.72) * 0.85, smoothstep(0.72, 0.86, gPatch) * 0.55);
  // Snow keeps its own colour: no grassy tint or bare-earth patches.
  diffuseColor.rgb = mix(diffuseColor.rgb, gBase * vec3(0.98, 1.0, 1.03), smoothstep(0.42, 0.66, min(gBase.r, min(gBase.g, gBase.b))));
  // Bare rock on steep faces (canyon walls, crags, cut banks), in rough
  // horizontal strata; from the smooth surface normal (in world space), which
  // is sharp on the fine terrain near the player.
  float gStrata = gNoise(vec2(vGroundWorld.y * 0.32 + gNoise(gw * 0.04) * 2.2 + gNoise(gw * 0.011) * 3.0, gw.x * 0.004 + gw.y * 0.003));
  vec3 gRockCol = vec3(0.13, 0.13, 0.125) * (0.8 + 0.4 * gStrata) * mix(vec3(1.0), vec3(1.14, 0.98, 0.84), gNoise(gw * 0.03));
  gRockCol *= 0.3 + 1.4 * gRockLum;
  // Scree: grey stones, a little darker between them.
  gScree *= 1.0 - smoothstep(0.42, 0.62, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)));
  vec3 gScreeCol = vec3(0.15, 0.15, 0.145) * (0.35 + 1.3 * gStone.r) * (0.7 + 0.6 * gStone.a);
  diffuseColor.rgb = mix(diffuseColor.rgb, gScreeCol, gScree * 0.8);
  diffuseColor.rgb *= mix(0.2 + gDetail * 0.95, 1.0, gScree * 0.8);
  diffuseColor.rgb = mix(diffuseColor.rgb, gRockCol, gRock * 0.92);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    // Relief from the textures: clods in the soil, stones in the scree, the
    // ledges and joints of rock.
    vec3 gBumpW = gRockBump * 1.1 * gRock + vec3(gSoilN.x, 0.0, gSoilN.y) * 0.5 * (1.0 - gRock) * (1.0 - gScree) * (1.0 - smoothstep(40.0, 260.0, length(vViewPosition)))
      + vec3(gStone.g * 2.0 - 1.0, 0.0, gStone.b * 2.0 - 1.0) * 0.8 * gScree;
    normal = normalize(normal + (viewMatrix * vec4(gBumpW, 0.0)).xyz);
  }`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
#ifdef USE_FOG
  // After rain, hollows in the soil hold water: dark, glossy patches.
  float gPuddle = smoothstep(0.64, 0.74, gNoise(gw * 0.13 + 4.1)) * smoothstep(0.45, 0.9, uWetness);
  diffuseColor.rgb *= 1.0 - 0.35 * gPuddle;
  roughnessFactor = mix(roughnessFactor, 0.12, gPuddle);
#endif`);
};
seasons.apply(groundMat, 'ground');
// Kept so the near-player detail terrain can reuse exactly the same shading.
groundMat.userData.terrainShader = groundMat.onBeforeCompile;
groundMat.needsUpdate = true;

// ── Terrain — more dramatic mountains, valleys, rolling hills ─────
const SIZE = 12000;
const SEG = isMobile ? 540 : 900;

// The land's shape (mountains, hills, lakes, regions) comes from landform.js.
// Gameplay and placement use heightAt() below, which follows the rendered
// ground so feet, plants and rocks sit on the visible surface.
// Rivers (rivers.js): the main river's course is fixed first, so the land can
// open a valley for it; the rest (meanders, levels, banks) once the land exists.
// The land as rain has worn it (erosion.js): baked offline, fetched with
// this deploy's stamp. (tools/bake-erosion.mjs builds the land the same way.)
const erosionData = await loadErosion(new URL('./terrain-erosion.bin' + new URL(import.meta.url).search, import.meta.url));
const riverCourses = createRivers();
const mainBase = riverCourses.base[0];
const landform = createLandform({
  riverDistanceAt: (x, z) => { let m = 1e9; for (const p of mainBase) m = Math.min(m, Math.hypot(x - p[0], z - p[1])); return m; },
  valleyDistanceAt: riverCourses.valleyDistance, allValleysDistanceAt: riverCourses.valleyDistanceAll,
  erosion: erosionData
});
if (!landform.eroded) console.warn('Terrain erosion not applied');
const rivers = riverCourses.finish({
  height: (x, z) => landform.analyticHeight(x, z), biomeAt: (x, z) => landform.biomeAt(x, z),
  lakeAt: (x, z) => landform.lakeAt(x, z), lakes: landform.lakes, seaLevel: -5.34
});
function analyticHeight(x, z) { return landform.analyticHeight(x, z); }
// Lake water over a point, or null (the sea and river are handled separately).
function lakeWaterAt(x, z) {
  const L = landform.lakeAt(x, z);
  return L && renderedHeight(x, z) < L.level ? L : null;
}
// Height of any water surface over a point (sea, lake or river), or -Infinity.
function waterSurfaceAt(x, z) {
  const ground = renderedHeight(x, z);
  if (ground < SEA_LEVEL && landform.coastU(x, z) > -60) return SEA_LEVEL;
  const L = landform.lakeAt(x, z);
  if (L && ground < L.level) return L.level;
  const rw = rivers.waterAt(x, z, 2.5);
  if (rw && ground < rw.level) return rw.level;
  if (pondsLive) {
    const pn = countryside.pondNear(x, z, 4);
    if (pn && ground < pn.pond.level) return pn.pond.level;
  }
  return -Infinity;
}

// ── Rivers ────────────────────────────────────────────────────────
// Distance from the water's edge of the nearest river, plus 15: the old single
// river was 30 m wide, and placement rules (keep trees 40 m back, and so on)
// were written as distances from its centre line.
function riverDistanceAt(x, z) {
  return Math.min(1e9, rivers.edgeDistance(x, z) + 15);
}

// The rendered land: the analytic shape, with the eastern coast shelving into a
// real beach that runs down below sea level (it used to be a flat plane
// floating ~1.5 m above the ground).
const SEA_LEVEL = -5.34;
// Cave mouths reshape the ground around them (caves.carve): see below.
let caves = null;
function renderedHeight(x, z) {
  const h = baseRenderedHeight(x, z);
  return caves ? caves.carve(x, z, h) : h;
}
function baseRenderedHeight(x, z) {
  const h = rivers.carve(x, z, analyticHeight(x, z));
  if (x < 3900) return h;
  // The coast: u is metres seaward of the waterline. Coves have gentle sand
  // shelving into the sea; headlands stand up in low rocky cliffs over a
  // steeper, rockier shore.
  const u = landform.coastU(x, z);
  if (u < -900) return h;
  const hd = landform.headland(x, z);
  let beach, cliff = -Infinity;
  if (u <= 0) {
    const sand = SEA_LEVEL + 0.12 - u * 0.024;
    cliff = SEA_LEVEL + 0.3 + Math.min(-u, 7) * 1.15 + Math.max(0, -u - 7) * 0.025;
    beach = sand + (cliff - sand) * hd;
  } else {
    const shelf = u * (0.022 + 0.09 * hd);
    const bar = 0.4 * Math.sin(u * 0.045 + z * 0.0017) * THREE.MathUtils.smoothstep(u, 40, 140);
    beach = SEA_LEVEL - 0.12 - Math.min(shelf, 2.5) - 6.5 * THREE.MathUtils.smoothstep(u, 25 + 40 * (1 - hd), 420) + bar;
  }
  // Inland the land comes down to the beach, but never below the sea.
  let c = Math.min(h, beach);
  if (u < 0) c = Math.max(c, SEA_LEVEL + 0.1 - u * 0.004);
  // A headland is a low plateau of harder rock, ending in the cliff.
  if (u < 0 && hd > 0) c += (Math.max(c, cliff) - c) * hd;
  return THREE.MathUtils.lerp(h, c, THREE.MathUtils.smoothstep(u, -900, -600));
}
// Metres seaward of the waterline (negative inland): the coast wanders in
// bays, coves and headlands, with islands offshore and an estuary where the
// main river reaches the sea (landform.js).
const coastU = (x, z) => landform.coastU(x, z);

function biomeAt(x, z) { return landform.biomeAt(x, z); }

// Caves: each mouth is sited on a steep slope near one of these places, and
// its passage winds into the hill (caves.js).
caves = createCaves({
  height: baseRenderedHeight, isMobile, riverDistanceAt,
  isWet: (cx, cz) => !!landform.nearLake(cx, cz, 1.15),
  nominal: [{ x: -4020, z: -1850 }, { x: -1850, z: -4320 }, { x: 2750, z: -2860 }, { x: 3380, z: 2380 }, { x: -2850, z: 3850 }]
});

// Forest density field: high in mid-elevations, lower on peaks and open meadows
function forestDensity(x, z) {
  const h = heightAt(x, z);
  const n = Math.sin(x * 0.0041 + 2.3) * Math.cos(z * 0.0037 - 1.1) +
            0.6 * Math.sin((x - z) * 0.006);
  // Prefer mid heights, strong clusters
  let d = 0.35 + 0.45 * n;
  const biome = biomeAt(x, z);
  if (biome === "alpine") d *= 0.35;
  if (biome === "pinewood") d *= 1.25;
  if (biome === "wetlands") d *= 0.72;
  if (biome === "heath") d *= 0.28;
  if (biome === "coast") d *= 0.08;
  if (biome === "highlands") d *= 0.58;
  if (h < 2) d *= 0.3;           // sparse in deep valleys near water
  else if (h < 8) d *= 0.7;
  else if (h > 175) d *= 0.1;    // above the treeline
  else if (h > 125) d *= 0.5;    // thinner on upper slopes
  return Math.max(0, Math.min(1, d));
}

const terrainGeo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
terrainGeo.rotateX(-Math.PI / 2);
const pos = terrainGeo.attributes.position;
const terrainHeights = new Float32Array(pos.count);
for (let i = 0; i < pos.count; i++) {
  let h = renderedHeight(pos.getX(i), pos.getZ(i));
  // The coarse grid is wider than a stream: dip the vertices beside each
  // river below its water so it still shows from afar (the detail terrain
  // near the player has the true banks).
  // (Narrow streams only where the vertex is nearly in them, or the dips
  // would notch every other row of a ravine.)
  const rw = rivers.waterAt(pos.getX(i), pos.getZ(i), 6.5);
  if (rw && Math.abs(rw.lat) - rw.width / 2 < Math.min(6.5, rw.width * 0.4)) h = Math.min(h, rw.level - 0.4);
  pos.setY(i, h);
  terrainHeights[i] = h;
}
terrainGeo.computeVertexNormals();
const TERRAIN_STEP = SIZE / SEG;
// Height used by the game. During world generation it is the original
// analytic shape, so every placement decision (and therefore every seeded
// random draw) is unchanged and the persistent world keeps its layout.
// Once generation is done, objects are snapped onto the true rendered ground
// (renderedHeight: what the near-player detail terrain shows) and heightAt
// switches to it.
let useRenderedHeight = false;
function heightAt(x, z) {
  return useRenderedHeight ? renderedHeight(x, z) : analyticHeight(x, z);
}
// Interpolates the same two triangles per grid quad that PlaneGeometry emits.
function meshHeight(x, z) {
  const fx = (x + SIZE / 2) / TERRAIN_STEP, fz = (z + SIZE / 2) / TERRAIN_STEP;
  if (fx < 0 || fz < 0 || fx >= SEG || fz >= SEG) return renderedHeight(x, z);
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz;
  const row = SEG + 1, a = iz * row + ix;
  const ha = terrainHeights[a], hb = terrainHeights[a + row], hc = terrainHeights[a + row + 1], hd = terrainHeights[a + 1];
  if (u + v < 1) return ha + (hd - ha) * u + (hb - ha) * v;
  return hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
}
// Elevation- and slope-aware colour variation gives the land a more natural material read.
const terrainNormals = terrainGeo.attributes.normal;
const terrainColours = new Float32Array(pos.count * 3);
const riverBankColour = new THREE.Color(0x5a4c3a), gravelColour = new THREE.Color(0x8c8676);
const marshBankColour = new THREE.Color(0x4f5a36), riverBedColour = new THREE.Color(0x4a4736), _bankTmp = new THREE.Color();
// Forest stands (forests.js): a deterministic map shared by the floor colours,
// the grass bake and the forest planting, so they all agree.
const standsAt = makeStandMap({ biomeAt, riverDistanceAt });
const needleLitter = new THREE.Color(0x413a2b), leafLitter = new THREE.Color(0x4f4832);
const biomeTints = {
  alpine: { colour: new THREE.Color(0x837f70), amount: 0.45 }, pinewood: { colour: new THREE.Color(0x425b48), amount: 0.48 },
  wetlands: { colour: new THREE.Color(0x68775a), amount: 0.52 }, heath: { colour: new THREE.Color(0x897d59), amount: 0.5 },
  coast: { colour: new THREE.Color(0x8e9163), amount: 0.5 }, highlands: { colour: new THREE.Color(0x73745d), amount: 0.38 },
  temperate: { colour: new THREE.Color(0x596b45), amount: 0 }
};
// The open country (countryside.js): a patchwork of ground, and ponds in the
// hollows. Planned now (noise only) so the terrain colours can show it.
const countryside = planCountryside({
  height: analyticHeight, biomeAt, riverDistanceAt, standsAt, coastU,
  nearLake: (x, z) => !!landform.nearLake(x, z, 1.3)
});
// Ponds join waterSurfaceAt once the world is built (see the end of the file).
let pondsLive = false;
const TINT_TAPS = [[0, 0], [70, 0], [-70, 0], [0, 70], [0, -70]];
const _tintSum = new THREE.Color(), _tintTmp = new THREE.Color();
const beachSand = new THREE.Color(0xb6a67c), snowColour = new THREE.Color(0xe9eef4), lakeBedColour = new THREE.Color(0x4a4636), lakeShoreColour = new THREE.Color(0x8d8468);
const lowLand = new THREE.Color(0x596b45), meadow = new THREE.Color(0x71805a), highLand = new THREE.Color(0x77796b), rockLand = new THREE.Color(0x625f55);
for (let i = 0; i < pos.count; i++) {
  const h = pos.getY(i), slope = 1 - Math.max(0, terrainNormals.getY(i));
  const gx = pos.getX(i), gz = pos.getZ(i);
  const biome = biomeAt(gx, gz);
  const c = lowLand.clone().lerp(meadow, THREE.MathUtils.smoothstep(h, 0, 30)).lerp(highLand, THREE.MathUtils.smoothstep(h, 70, 170));
  // Region tints, averaged over five nearby points so regions shade into
  // each other instead of meeting at a hard edge.
  _tintSum.setRGB(0, 0, 0);
  for (const [ox, oz] of TINT_TAPS) {
    const t = biomeTints[biomeAt(gx + ox, gz + oz)];
    _tintTmp.copy(c).lerp(t.colour, t.amount);
    _tintSum.r += _tintTmp.r * 0.2; _tintSum.g += _tintTmp.g * 0.2; _tintSum.b += _tintTmp.b * 0.2;
  }
  c.copy(_tintSum);
  countryside.tint(c, gx, gz, h, slope, biome);
  const stand = standsAt(gx, gz);
  if (stand.conifer > 0) c.lerp(needleLitter, stand.conifer * 0.62);
  if (stand.broadleaf > 0) c.lerp(leafLitter, stand.broadleaf * 0.5);
  c.lerp(rockLand, Math.max(THREE.MathUtils.smoothstep(slope, 0.28, 0.82) * 0.62, THREE.MathUtils.smoothstep(h, 140, 230) * 0.6));
  // Snow on the high peaks, except where it is too steep to lie.
  const snowLine = 400 + 22 * Math.sin(gx * 0.0041) * Math.cos(gz * 0.0053) + 10 * Math.sin(gx * 0.023 + gz * 0.019);
  const snow = THREE.MathUtils.smoothstep(h, snowLine, snowLine + 28) * (1 - THREE.MathUtils.smoothstep(slope, 0.42, 0.72));
  if (snow > 0) c.lerp(snowColour, snow * 0.92);
  // Lake beds and their sandy margins.
  const lake = landform.nearLake(gx, gz, 1.2);
  if (lake) {
    if (h < lake.level) c.lerp(lakeBedColour, 0.45 + 0.4 * THREE.MathUtils.smoothstep(h, lake.level - 0.5, lake.level - 4));
    else c.lerp(lakeShoreColour, 0.5 * (1 - THREE.MathUtils.smoothstep(h, lake.level + 0.3, lake.level + 1.6)));
  }
  const caveRock = caves.rockiness(gx, gz);
  if (caveRock > 0) c.lerp(rockLand, caveRock * 0.7);
  // River beds and banks: dark wet gravel underwater, pale gravel bars on
  // inside bends, earth on cut banks, reedy green-brown in the marsh, bare
  // rock on canyon walls.
  const bank = rivers.bankAt(gx, gz);
  if (bank && bank.e < 45) {
    const e = bank.e;
    if (e < 0) c.lerp(riverBedColour, 0.85);
    else {
      const near = 1 - THREE.MathUtils.smoothstep(e, 1, 9);
      _bankTmp.copy(riverBankColour).lerp(gravelColour, Math.max(0, -bank.outer)).lerp(marshBankColour, bank.marsh);
      c.lerp(_bankTmp, near * 0.8);
      c.lerp(rockLand, Math.min(1, bank.canyon * 1.6) * (1 - THREE.MathUtils.smoothstep(e, 28, 45)) * 0.9);
    }
  }
  // Headlands: rock in the cliff and along the foreshore below it.
  if (gx > 3900) {
    const cu = coastU(gx, gz), hdl = cu > -40 && cu < 40 ? landform.headland(gx, gz) : 0;
    // The beach itself: sand from the waterline up to the dunes, narrow
    // under cliffs, with a dark wet strand where the tide has been.
    if (cu > -90 && h < SEA_LEVEL + 6) {
      const beachW = 22 + 40 * (0.5 + 0.5 * Math.sin(gz * 0.0031 + Math.sin(gx * 0.002) * 2));
      c.lerp(beachSand, (1 - THREE.MathUtils.smoothstep(-cu, beachW * 0.6, beachW)) * (1 - THREE.MathUtils.smoothstep(h, SEA_LEVEL + 3, SEA_LEVEL + 6)) * 0.9);
    }
    if (hdl > 0 && cu > -16 && cu < 30) c.lerp(rockLand, hdl * 0.85 * (1 - THREE.MathUtils.smoothstep(Math.abs(cu - 5), 12, 25)));
  }
  if (biome === "coast") c.multiplyScalar(1 - 0.32 * (1 - THREE.MathUtils.smoothstep(h, SEA_LEVEL - 0.2, SEA_LEVEL + 0.9)));
  const variation = 0.94 + 0.06 * Math.sin(pos.getX(i)*0.018 + pos.getZ(i)*0.013);
  terrainColours[i*3] = c.r * variation; terrainColours[i*3+1] = c.g * variation; terrainColours[i*3+2] = c.b * variation;
}
terrainGeo.setAttribute('color', new THREE.BufferAttribute(terrainColours, 3));
const terrain = new THREE.Mesh(terrainGeo, groundMat);
terrain.receiveShadow = true;
scene.add(terrain);

// Bake the terrain into textures for GPU-side placement (dense grass field):
// exact vertex heights, plus ground colour (sqrt-encoded) and grass density.
const terrainHeightTexture = new THREE.DataTexture(terrainHeights, SEG + 1, SEG + 1, THREE.RedFormat, THREE.FloatType);
terrainHeightTexture.needsUpdate = true;
const groundData = new Uint8Array(pos.count * 4);
const grassBiomeDensity = { temperate: 1, highlands: 0.85, wetlands: 0.9, heath: 0.55, pinewood: 0.42, alpine: 0.3, coast: 0.6 };
for (let i = 0; i < pos.count; i++) {
  const gx = pos.getX(i), gz = pos.getZ(i), gh = terrainHeights[i];
  const slope = 1 - Math.max(0, terrainNormals.getY(i));
  const biome = biomeAt(gx, gz);
  let d = grassBiomeDensity[biome];
  if (biome === 'coast' && coastU(gx, gz) > -70 * (1 - landform.headland(gx, gz))) d = 0;
  d *= 1 - THREE.MathUtils.smoothstep(slope, 0.22, 0.42);
  d *= 1 - THREE.MathUtils.smoothstep(gh, 115, 165);
  if (gh < -1.5 && coastU(gx, gz) > -60) d = 0;
  const gLake = landform.nearLake(gx, gz, 1.2);
  if (gLake) d *= THREE.MathUtils.smoothstep(gh, gLake.level + 0.2, gLake.level + 1.2);
  d *= THREE.MathUtils.smoothstep(riverDistanceAt(gx, gz), 16, 25);
  d *= 1 - 0.55 * THREE.MathUtils.smoothstep(forestDensity(gx, gz), 0.55, 0.9);
  const gStand = standsAt(gx, gz);
  // Little grass under a closed canopy: litter, bracken and moss instead.
  d *= 1 - 0.93 * THREE.MathUtils.smoothstep(Math.max(gStand.conifer, gStand.broadleaf), 0.1, 0.75);
  d *= 1 - caves.rockiness(gx, gz);
  d *= countryside.grassFactor(gx, gz);
  for (let k = 0; k < 3; k++) groundData[i * 4 + k] = Math.round(Math.sqrt(Math.min(1, terrainColours[i * 3 + k])) * 255);
  groundData[i * 4 + 3] = Math.round(THREE.MathUtils.clamp(d, 0, 1) * 255);
}
const groundTexture = new THREE.DataTexture(groundData, SEG + 1, SEG + 1, THREE.RGBAFormat);
groundTexture.magFilter = groundTexture.minFilter = THREE.LinearFilter;
groundTexture.needsUpdate = true;
// ~2 m terrain around the player; the coarse terrain hides itself under it.
const detailTerrain = createDetailTerrain(THREE, {
  scene, baseMaterial: groundMat, heightFn: renderedHeight,
  coarseHeightTexture: terrainHeightTexture, groundTexture,
  terrainSize: SIZE, terrainSegments: SEG, isMobile
});
detailTerrain.clipCoarse(groundMat);
// Game trails and animal beds wear the grass away (tracks.js draws the mask).
const trailMask = createTrailMask(THREE);
const grassField = createGrassField(THREE, {
  scene, heightTexture: terrainHeightTexture, groundTexture,
  terrainSize: SIZE, terrainSegments: SEG, isMobile, trail: trailMask,
  detail: { glsl: DETAIL_HEIGHT_GLSL, uniforms: detailTerrain.uniforms }
});
grassField.meshes.forEach(m => seasons.apply(m.material, 'grassField'));


// Rivers (water.js): ribbons along each river, trimmed where a lake or the
// sea takes over.
const waterNormalMap = makeWaterNormalTexture(THREE);
const riverWater = createRiverWater(THREE, {
  rivers, ground: renderedHeight, uniforms: atmosphere.uniforms, normalMap: waterNormalMap, groundUniforms: detailTerrain.uniforms,
  skip: (wx, wz) => coastU(wx, wz) > 4 || landform.lakes.some(L => {
    const dx = wx - L.x, dz = wz - L.z;
    return Math.hypot(dx, dz) < landform.lakeRadius(L, Math.atan2(dz, dx)) + 7;
  })
});
const waterMat = riverWater.material;
scene.add(riverWater.mesh);

// ── Coastline & sea ────────────────────────────────────────────────
// Lakes and the sea share one surface shader (water.js): depth from the
// ground beneath colours them and clears the shallows.
const oceanMat = createStillWater(THREE, {
  uniforms: atmosphere.uniforms, groundUniforms: detailTerrain.uniforms, normalMap: waterNormalMap, seaFromX: 4300
});
const oceanGeo = new THREE.PlaneGeometry(4700, 12500, 180, 260);
const ocean = new THREE.Mesh(oceanGeo, oceanMat);
ocean.rotation.x = -Math.PI / 2;
ocean.position.set(6550, SEA_LEVEL, 0);
ocean.renderOrder = 1;
scene.add(ocean);

// Lakes: a flat surface following each lake's wobbly outline, a few metres
// past the shoreline (the shore is built up so it hides the edge). They share
// the sea's shader; away from the coast its swell is only a gentle ripple.
for (const L of landform.lakes) {
  // Concentric rings (not one fan) so the vertex ripple stays smooth.
  const segs = 120, rings = 10, lv = [0, 0, 0], li = [];
  for (let r = 1; r <= rings; r++) for (let k = 0; k < segs; k++) {
    const a = k / segs * Math.PI * 2, R = (landform.lakeRadius(L, a) + 6) * r / rings;
    // Built in the plane's XY space (like the ocean), then laid flat.
    lv.push(Math.cos(a) * R, -Math.sin(a) * R, 0);
  }
  const at = (r, k) => r === 0 ? 0 : 1 + (r - 1) * segs + (k % segs);
  for (let r = 0; r < rings; r++) for (let k = 0; k < segs; k++) {
    // Wound to face up once laid flat.
    if (r === 0) li.push(0, at(1, k + 1), at(1, k));
    else li.push(at(r, k), at(r, k + 1), at(r + 1, k + 1), at(r, k), at(r + 1, k + 1), at(r + 1, k));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(lv, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(lv.length / 3 * 2).fill(0.5), 2));
  g.setIndex(li);
  const lake = new THREE.Mesh(g, oceanMat);
  lake.rotation.x = -Math.PI / 2;
  lake.position.set(L.x, L.level, L.z);
  lake.renderOrder = 1;
  scene.add(lake);
}



// Cave mouths and their passages (caves.js). Boulders frame each mouth.
const caveSites = caves.list.map(c => ({ x: c.x, z: c.z, a: c.heading }));
caves.build(scene);
const caveBoulders = [];
{
  const boulderMat = mat(0x5b5a50, 0.97);
  for (const c of caves.list) {
    const r = (k => () => { k = (k * 1664525 + 1013904223) >>> 0; return k / 4294967296; })(0xB0 + c.id * 31);
    for (let k = 0; k < 7; k++) {
      const side = k % 2 ? 1 : -1, size = 1.1 + r() * 1.5;
      const sAlong = -3 + r() * 9, lat = side * (c.S.w[0] + 1.2 + size * 0.6 + r() * 2.5);
      const bx = c.x + c.ux * sAlong - c.uz * lat, bz = c.z + c.uz * sAlong + c.ux * lat;
      const b = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), boulderMat);
      b.scale.set(1, 0.65 + r() * 0.4, 0.8 + r() * 0.4);
      b.rotation.set(r() * 3, r() * 3, r() * 3);
      b.position.set(bx, renderedHeight(bx, bz) + size * 0.15, bz);
      b.castShadow = b.receiveShadow = true;
      scene.add(b);
      caveBoulders.push({ x: bx, z: bz, r: size * 0.85 });
    }
  }
}
// ── Distinctive geological landmarks ──────────────────────────────
// Fixed stone formations create recognisable destinations across the wilderness.
const landmarkRock = mat(0x55584f, 0.98);
const landmarkDark = mat(0x353c38, 0.96);
const landmarkPale = mat(0x77766a, 0.98);
const landmarkSites = [
  { name: 'Crown of Stones', x: -3200, z: -520, type: 'crown' },
  { name: 'The Three Sisters', x: 1780, z: -2820, type: 'sisters' },
  { name: 'The Broken Ring', x: 4140, z: 1180, type: 'ring' },
  { name: 'The Long Cairn', x: -4020, z: 2700, type: 'cairn' },
  { name: 'The Watchers', x: 2920, z: 3520, type: 'watchers' }
];
const landmarkColliders = [];
for (const site of landmarkSites) {
  const group = new THREE.Group();
  const groundY = heightAt(site.x, site.z);
  if (site.type === 'crown' || site.type === 'watchers') {
    const count = site.type === 'crown' ? 8 : 5;
    for (let i = 0; i < count; i++) {
      const a = i / count * Math.PI * 2;
      const radius = site.type === 'crown' ? 15 : 9 + i * 1.8;
      const h = 8 + ((i * 7) % 6);
      const stone = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.7, h, 5, 1), i % 3 ? landmarkRock : landmarkDark);
      stone.position.set(Math.cos(a) * radius, h / 2, Math.sin(a) * radius);
      stone.rotation.set((i % 2 ? 0.08 : -0.06), a, (i % 2 ? 0.12 : -0.1));
      stone.castShadow = !isMobile; stone.receiveShadow = true; group.add(stone);
      landmarkColliders.push({x:site.x + stone.position.x,z:site.z + stone.position.z,r:1.8});
    }
  } else if (site.type === 'sisters') {
    for (let i = 0; i < 3; i++) {
      const h = [17, 23, 14][i], a = i * 2.1;
      const stone = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 2.1, h, 6, 2), i === 1 ? landmarkDark : landmarkRock);
      stone.position.set(Math.cos(a) * 5, h / 2, Math.sin(a) * 5);
      stone.rotation.set(0.08 + i * 0.08, a, (i - 1) * 0.13);
      stone.castShadow = !isMobile; group.add(stone);
      landmarkColliders.push({x:site.x + stone.position.x,z:site.z + stone.position.z,r:2.0});
    }
  } else if (site.type === 'ring') {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(7.2, 1.65, 9, 28), landmarkPale);
    arch.position.y = 8.5; arch.scale.set(1.05, 1.18, 0.78); arch.rotation.z = -0.08;
    arch.castShadow = !isMobile; arch.receiveShadow = true; group.add(arch);
    for (const side of [-1, 1]) landmarkColliders.push({x:site.x + side * 7.1,z:site.z,r:2.0});
    const fallen = new THREE.Mesh(new THREE.DodecahedronGeometry(3.2, 1), landmarkRock);
    fallen.position.set(-10, 1.2, 5); fallen.scale.set(1.5, 0.55, 0.9); fallen.rotation.z = 0.2; group.add(fallen);
  } else {
    for (let i = 0; i < 7; i++) {
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(2.2 + (i % 3) * 0.8, 1), i % 2 ? landmarkPale : landmarkRock);
      stone.position.set((i - 3) * 3.4, 1.3 + (i % 2) * 0.8, Math.sin(i * 0.8) * 2.5);
      stone.scale.set(1.3, 0.72 + (i % 3) * 0.18, 0.9);
      stone.rotation.set(0.1 * i, i * 0.7, 0.12 * i);
      stone.castShadow = !isMobile; group.add(stone);
      landmarkColliders.push({x:site.x + stone.position.x,z:site.z + stone.position.z,r:2.1});
    }
  }
  group.position.set(site.x, groundY, site.z);
  scene.add(group);
  site.group = group;
}

// ── Collision system ──────────────────────────────────────────────
const collisionGrid = new Map();
const CELL = 38;
// kind ('tree' | 'rock' | undefined) lets the survival system find things to gather.
function addCollider(cx, cz, r, kind) {
  const item = kind ? { x: cx, z: cz, r, kind } : { x: cx, z: cz, r };
  const key = Math.floor(cx / CELL) + ',' + Math.floor(cz / CELL);
  if (!collisionGrid.has(key)) collisionGrid.set(key, []);
  collisionGrid.get(key).push(item);
  return item;
}
function removeCollider(item) {
  const list = collisionGrid.get(Math.floor(item.x / CELL) + ',' + Math.floor(item.z / CELL));
  const i = list ? list.indexOf(item) : -1;
  if (i >= 0) list.splice(i, 1);
}
// Colliders within about `radius` metres of a point (grid cells overlapping it).
function findColliders(cx, cz, radius) {
  const out = [];
  const x0 = Math.floor((cx - radius) / CELL), x1 = Math.floor((cx + radius) / CELL);
  const z0 = Math.floor((cz - radius) / CELL), z1 = Math.floor((cz + radius) / CELL);
  for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
    const list = collisionGrid.get(gx + ',' + gz);
    if (list) for (const c of list) if (Math.abs(c.x - cx) < radius + c.r && Math.abs(c.z - cz) < radius + c.r) out.push(c);
  }
  return out;
}
for (const obstacle of landmarkColliders) addCollider(obstacle.x, obstacle.z, obstacle.r);

const dummy = new THREE.Object3D();

// ── Trees (broadleaf) — density driven by forestDensity ───────────
// The trees are recorded here and grown later (trees.js). The draws from the
// seeded generator are exactly those of the original layout, so everything
// placed after keeps its position; a clumping field then thins the even
// scatter into copses, lines and lone trees with open ground between.
const treeCount = 23000;
replayIds(2 + 4 + 6); // trunk and crown geometries and meshes
const parkTrees = [];
const copseAt = (cx, cz) => valueNoise(cx / 95 + 17.3, cz / 95 - 4.1) * 0.65 + valueNoise(cx / 31 - 2.7, cz / 31 + 9.9) * 0.35;
let placed = 0, attempts = 0;
const maxAttempts = treeCount * 4;
while (placed < treeCount && attempts < maxAttempts) {
  attempts++;
  let x = (Math.random() - 0.5) * 11200;
  let z = (Math.random() - 0.5) * 11200;
  if (riverDistanceAt(x, z) < 22) continue;
  const dens = forestDensity(x, z);
  if (Math.random() > dens * 0.95) continue;
  let h = heightAt(x, z);
  if (h > 150) continue;
  let s = 0.65 + Math.random() * 0.95;
  let th = 6 + Math.random() * 9 + dens * 2;
  Math.random(); // (bark choice)
  const keep = hash2(Math.round(x * 3), Math.round(z * 3)) < 0.1 + 0.9 * THREE.MathUtils.smoothstep(copseAt(x, z), 0.42, 0.62);
  if (keep) {
    addCollider(x, z, 0.75 + s * 0.3, 'tree');
    parkTrees.push({ x, z, th, s, dens });
  }
  Math.random();
  const n = 2 + Math.floor(Math.random() * 3);
  for (let j = 0; j < n; j++) for (let k = 0; k < 9; k++) Math.random();
  placed++;
}

// ── Pines — prefer higher / cooler slopes ─────────────────────────
// Recorded and grown later (trees.js), with the original draws.
const pineCount = 4800;
replayIds(1 + 3); // cone geometry and tier meshes
const parkConifers = [];
let pc = 0, pa = 0;
while (pc < pineCount && pa < pineCount * 5) {
  pa++;
  let px = (Math.random() - 0.5) * 11200;
  let pz = (Math.random() - 0.5) * 11200;
  if (riverDistanceAt(px, pz) < 28) continue;
  const base = heightAt(px, pz);
  // Prefer mid-to-high elevations
  if (base < 4 || base > 185) continue;
  if (base < 10 && Math.random() < 0.55) continue;
  const dens = forestDensity(px, pz);
  if (Math.random() > dens * 0.85 + 0.15) continue;
  const h = 9 + Math.random() * 14;
  Math.random();
  addCollider(px, pz, 0.68, 'tree');
  for (let tier = 0; tier < 3; tier++) Math.random();
  parkConifers.push({ x: px, z: pz, h });
  pc++;
}

// ── Shrubs ────────────────────────────────────────────────────────
// Recorded (original draws kept) and grown later as bushes (trees.js).
const shrubCount = 18000;
replayIds(3); // shrub geometry, material and mesh
const shrubSites = [];
for (let i = 0; i < shrubCount; i++) {
  let x = (Math.random() - 0.5) * 10800;
  let z = (Math.random() - 0.5) * 10800;
  if (riverDistanceAt(x, z) < 26) continue;
  const dens = forestDensity(x, z);
  if (Math.random() > dens * 0.7 + 0.2) continue;
  let s = 0.26 + Math.random() * 1.0;
  Math.random();
  shrubSites.push({ x, z, s });
}

// ── Grass & flowers — denser in open / meadow areas ───────────────
// A small multi-blade tuft reads as grass at close range without multiplying draw calls.
function makeGrassTuftGeometry() {
  const positions = [], indices = [];
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * Math.PI * 2 + (i % 2) * 0.19;
    const dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx;
    const h = 0.48 + (i % 3) * 0.11;
    const w = 0.035 + (i % 2) * 0.012;
    const lean = 0.08 + (i % 3) * 0.035;
    const n = positions.length / 3;
    positions.push(
      sx * w, 0, sz * w,
      -sx * w, 0, -sz * w,
      dx * lean + sx * w * 0.12, h, dz * lean + sz * w * 0.12,
      dx * lean - sx * w * 0.12, h, dz * lean - sz * w * 0.12
    );
    indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}
// Meadow grass is placed in deterministic patches rather than uniformly across
// the entire map. Each patch contains many small tufts with a soft density edge.
const grassCapacity = 200000;
const grassGeo = makeGrassTuftGeometry();
const grassMats = [0x6a7850, 0x7a8860, 0x5a7048].map(color => new THREE.MeshStandardMaterial({ color, roughness: 1, side: THREE.DoubleSide }));
for (const m of grassMats) {
  m.onBeforeCompile = shader => {
    shader.uniforms.uGrassTime = { value: 0 };
    m.userData.grassShader = shader;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uGrassTime;');
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
vec4 grassWorld = instanceMatrix * vec4(transformed, 1.0);
float grassFlex = (max(0.0, position.y)) * (0.45 + 1.65 * uWind);
float grassBreeze = sin(grassWorld.x * 0.035 + grassWorld.z * 0.027 + uGrassTime * 1.15);
transformed.x += grassBreeze * 0.13 * grassFlex;
transformed.z += cos(grassWorld.z * 0.031 + uGrassTime * 0.86) * 0.09 * grassFlex;
// Gust waves running downwind (as in grass-field.js).
float grassWave = pow(0.5 + 0.5 * sin(dot(grassWorld.xz, vec2(0.86, 0.5)) * 0.05 - uGrassTime * 0.4 + sin(grassWorld.x * 0.011) * sin(grassWorld.z * 0.013) * 4.0), 6.0);
transformed.xz += vec2(0.86, 0.5) * grassWave * 0.3 * grassFlex;
#endif`);
  };
}
const grassMeshes = grassMats.map(m => new THREE.InstancedMesh(grassGeo, m, grassCapacity));
const grassCounts = [0, 0, 0];
const grassPatchCount = 11000;
for (let patch = 0; patch < grassPatchCount; patch++) {
  const cx = (Math.random() - 0.5) * 11000;
  const cz = (Math.random() - 0.5) * 11000;
  const centreHeight = heightAt(cx, cz);
  if (centreHeight > 130 || centreHeight < -1) continue;
  const centreBiome = biomeAt(cx, cz);
  if (centreBiome === 'coast' || centreBiome === 'alpine') continue;
  const centreDensity = forestDensity(cx, cz);
  // Open meadows favour larger patches; woodland clearings still get smaller ones.
  if (centreDensity > 0.82 && Math.random() < 0.78) continue;
  const patchRadius = 12 + Math.random() * 13;
  const tuftsInPatch = 13 + Math.floor(Math.random() * 9);
  for (let j = 0; j < tuftsInPatch; j++) {
    if (grassCounts[0] + grassCounts[1] + grassCounts[2] >= grassCapacity) break;
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.sqrt(Math.random()) * patchRadius;
    const gx = cx + Math.cos(angle) * distance;
    const gz = cz + Math.sin(angle) * distance;
    if (riverDistanceAt(gx, gz) < 25) continue;
    const groundHeight = heightAt(gx, gz);
    if (groundHeight > 135 || groundHeight < -1) continue;
    const localBiome = biomeAt(gx, gz);
    if (localBiome === 'coast' || localBiome === 'alpine') continue;
    const localDensity = forestDensity(gx, gz);
    if (localDensity > 0.88 && Math.random() < 0.72) continue;
    const scale = 0.72 + Math.random() * 1.55;
    dummy.position.set(gx, groundHeight + scale * 0.2, gz);
    dummy.scale.set(scale, scale * (0.9 + Math.random() * 0.38), scale);
    dummy.rotation.set((Math.random() - 0.5) * 0.32, Math.random() * 6.28, (Math.random() - 0.5) * 0.32);
    dummy.updateMatrix();
    const materialIndex = Math.floor(Math.random() * grassMeshes.length);
    grassMeshes[materialIndex].setMatrixAt(grassCounts[materialIndex]++, dummy.matrix);
  }
}
grassMeshes.forEach((mesh, i) => {
  mesh.count = grassCounts[i];
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  scene.add(mesh);
});
const flowerCount = 1800;
const flowerGeo = new THREE.SphereGeometry(0.085, 5, 4);
const flowerMats = [mat(0xe0d498), mat(0xd4c4b0), mat(0xa8b898), mat(0xc8a0a8)];
const flowerMeshes = flowerMats.map(m => new THREE.InstancedMesh(flowerGeo, m, flowerCount));
const flowerCounts = [0, 0, 0, 0];
for (let i = 0; i < flowerCount; i++) {
  let fx = (Math.random() - 0.5) * 10800;
  let fz = (Math.random() - 0.5) * 10800;
  if (riverDistanceAt(fx, fz) < 26) continue;
  let h = heightAt(fx, fz);
  if (h > 95) continue;
  dummy.position.set(fx, h + 0.15, fz);
  let q = 0.38 + Math.random() * 0.65;
  dummy.scale.set(q, q, q);
  dummy.rotation.y = Math.random() * 6.28;
  dummy.updateMatrix();
  const fi = Math.floor(Math.random() * flowerMeshes.length);
  flowerMeshes[fi].setMatrixAt(flowerCounts[fi]++, dummy.matrix);
}
flowerMeshes.forEach((o, i) => { o.count = flowerCounts[i]; o.instanceMatrix.needsUpdate = true; scene.add(o); });

// ── Boulders in white water and under canyon walls ───────────────────
{
  const h01 = (a, b) => { const v = Math.sin(a * 91.7 + b * 47.3) * 43758.5453; return v - Math.floor(v); };
  const spots = [];
  for (const r of rivers.list) {
    const S = r.S;
    for (let i = 0; i < r.N; i += 2) {
      const rapid = S.rapid[i], canyon = Math.max(S.canyon[i * 2], S.canyon[i * 2 + 1]);
      if (rapid > 0.25 && h01(r.id, i) < 0.22 + 0.4 * rapid) {
        // In the stream: tops breaking the surface.
        const lat = (h01(i, r.id + 7) - 0.5) * S.w[i] * 0.9, size = 0.35 + h01(i, 3) * (0.25 + S.w[i] * 0.07);
        spots.push([S.x[i] - S.tz[i] * lat, S.z[i] + S.tx[i] * lat, size, S.level[i]]);
      }
      if (canyon > 0.4 && h01(r.id + 3, i) < 0.12 * canyon) {
        // Fallen from the walls.
        const side = h01(i, 5) < 0.5 ? -1 : 1, lat = side * (S.w[i] / 2 + 0.5 + h01(i, 9) * 4), size = 0.6 + h01(i, 11) * 1.6;
        spots.push([S.x[i] - S.tz[i] * lat, S.z[i] + S.tx[i] * lat, size, -Infinity]);
      }
    }
  }
  const riverRocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 1), mat(0x5e5c53, 0.9), spots.length);
  spots.forEach(([bx, bz, size, level], k) => {
    const ground = renderedHeight(bx, bz);
    // Sit low in the bed, but always show above the water.
    const y = Math.max(ground + size * 0.25, level + size * 0.25 - size * 0.55);
    dummy.position.set(bx, y, bz);
    dummy.scale.set(size * (1 + h01(k, 1) * 0.5), size * (0.55 + h01(k, 2) * 0.35), size * (0.9 + h01(k, 4) * 0.4));
    dummy.rotation.set(h01(k, 5) * 3, h01(k, 6) * 6.28, h01(k, 7) * 3);
    dummy.updateMatrix();
    riverRocks.setMatrixAt(k, dummy.matrix);
    if (size > 0.45) addCollider(bx, bz, size * 0.9, 'rock');
  });
  riverRocks.instanceMatrix.needsUpdate = true;
  riverRocks.castShadow = riverRocks.receiveShadow = true;
  riverRocks.userData.drawDistance = 900;
  riverRocks.userData.settled = true;   // already placed on the true ground
  scene.add(riverRocks);
}

// ── Rocks — more on slopes and near river ─────────────────────────
const rockGeo = new THREE.IcosahedronGeometry(1, 1);
const rockCount = 3600;
const rock = new THREE.InstancedMesh(rockGeo, mat(0x6a6c60, 0.95), rockCount);
for (let i = 0; i < rockCount; i++) {
  let x, z, s;
  if (Math.random() < 0.45) {
    // Along a river (longer rivers get more), on the banks or in the stream.
    const r = rivers.list[Math.random() < 0.62 ? 0 : 1 + Math.floor(Math.random() * (rivers.list.length - 1))];
    const k = Math.floor(Math.random() * r.N), lat = (Math.random() - 0.5) * (r.S.w[k] + 36);
    x = r.S.x[k] - r.S.tz[k] * lat;
    z = r.S.z[k] + r.S.tx[k] * lat;
  } else {
    x = (Math.random() - 0.5) * 10800;
    z = (Math.random() - 0.5) * 10800;
  }
  s = 0.2 + Math.random() * 1.4;
  // Prefer steeper / higher places for larger rocks
  const h = heightAt(x, z);
  if (h > 90) s *= 1.3;
  addCollider(x, z, s * 1.1, 'rock');
  dummy.position.set(x, h + s * 0.26, z);
  dummy.scale.set(s * 1.55, s * 0.6, s * 1.15);
  dummy.rotation.set(Math.random(), Math.random() * 6.28, Math.random());
  dummy.updateMatrix();
  rock.setMatrixAt(i, dummy.matrix);
}
rock.instanceMatrix.needsUpdate = true;
rock.castShadow = !isMobile;
scene.add(rock);

// ── Reusable woodland asset kit: fallen timber, ferns, moss and textured stone ──
const environmentAssets = buildEnvironmentAssets(THREE, { scene, heightAt, riverDistance: riverDistanceAt, addCollider, isMobile });
console.info('Environment asset kit ready', environmentAssets);
const treeAssets = buildTreeSpecies(THREE, { scene, heightAt, riverDistance: riverDistanceAt, forestDensity, addCollider, isMobile });
console.info('Tree species ready', { oak: treeAssets.oakTrees, birch: treeAssets.birchTrees });
// Where reedmace can stand: the edges of still and slow fresh water, as
// [x, z, water level] (biome-assets.js grows stands about them).
const reedmaceShallows = [];
for (const L of landform.lakes) {
  const steps = Math.ceil(2 * Math.PI * L.r / 8);
  for (let k = 0; k < steps; k++) {
    const a = k / steps * 2 * Math.PI, r = landform.lakeRadius(L, a);
    reedmaceShallows.push([L.x + Math.cos(a) * r, L.z + Math.sin(a) * r, L.level]);
  }
}
for (const r of rivers.list) {
  const S = r.S;
  for (let i = 0; i < r.N; i += 6) {
    if (S.rapid[i] > 0.05 || S.speed[i] > 1.4 || Math.max(S.canyon[i * 2], S.canyon[i * 2 + 1]) > 0.2) continue;
    if (coastU(S.x[i], S.z[i]) > -400) continue;   // brackish near the sea
    const hw = S.w[i] / 2;
    for (const sd of [-1, 1]) reedmaceShallows.push([S.x[i] - S.tz[i] * sd * (hw + 0.5), S.z[i] + S.tx[i] * sd * (hw + 0.5), S.level[i]]);
  }
}
for (const p of countryside.ponds) {
  if (p.bog) continue;
  for (let k = 0; k < p.r.length; k++) {
    const a = k / p.r.length * 2 * Math.PI;
    reedmaceShallows.push([p.x + Math.cos(a) * p.r[k], p.z + Math.sin(a) * p.r[k], p.level]);
  }
}
const biomeAssets = buildBiomeAssets(THREE, { scene, heightAt, riverDistance: riverDistanceAt, biomeAt, isMobile, shallows: reedmaceShallows, groundAt: renderedHeight });
console.info('Biome vegetation ready', biomeAssets);

// ── Biome-aware wildlife ──────────────────────────────────────────
// How wooded a spot is: the dense forest stands (deer lie up in them, foxes dig at their edges).
const woodAt = (wx, wz) => { const st = standsAt(wx, wz); return Math.max(st.conifer, st.broadleaf); };
const wildlife = buildWildlife(THREE, { scene, heightAt, riverDistance: riverDistanceAt, biomeAt, isMobile, isWater: (wx, wz) => waterSurfaceAt(wx, wz) > -Infinity, woodAt });
console.info('Wildlife ready', { creatures: wildlife.creatures.length, birds: wildlife.birds.length, deer: wildlife.territories.deer.length, foxes: wildlife.territories.foxes.length, hares: wildlife.territories.hares.length });

// ── Settle the generated world onto the rendered ground ───────────
// Generation used the analytic height (to keep the seeded layout); now move
// every placed object by the difference to the visible terrain surface.
useRenderedHeight = true;
if (window.__explorer) Object.assign(window.__explorer, { heightAt, meshHeight, renderedHeight, analyticHeight, rivers, standsAt, forestDensity, biomeAt });
const groundOffset = (gx, gz) => renderedHeight(gx, gz) - analyticHeight(gx, gz);
scene.traverse(o => {
  if (!o.isInstancedMesh || o.userData.settled) return;
  const a = o.instanceMatrix.array;
  for (let i = 0; i < o.count; i++) {
    const gx = a[i * 16 + 12], gz = a[i * 16 + 14];
    a[i * 16 + 13] += groundOffset(gx, gz);
    // Anything left standing in the sea off the new beach is removed.
    if (gx > 3900 && renderedHeight(gx, gz) < SEA_LEVEL + 0.1 && coastU(gx, gz) > -60) for (let k = 0; k < 15; k++) a[i * 16 + k] = 0;
    // ...and anything that ended up under a lake, or in a cave mouth.
    else if ((landform.lakeAt(gx, gz) && lakeWaterAt(gx, gz)) || caves.clearZone(gx, gz)) for (let k = 0; k < 15; k++) a[i * 16 + k] = 0;
  }
  o.instanceMatrix.needsUpdate = true;
});
for (const site of landmarkSites) site.group.position.y += groundOffset(site.x, site.z);
// Gathering spots: every boulder, scree stone and pebble is a source of
// stones, and every fallen log a source of firewood. Indexed by position
// (with each object's footprint) so the satchel can find what is in reach.
const gatherGrid = new Map();
function indexGatherSpots(mesh, kind, minRadius = 0) {
  if (!mesh) return;
  const a = mesh.instanceMatrix.array;
  for (let i = 0; i < mesh.count; i++) {
    const k = i * 16;
    const sx = Math.hypot(a[k], a[k + 1], a[k + 2]), sz = Math.hypot(a[k + 8], a[k + 9], a[k + 10]);
    const r = Math.max(sx, sz);
    if (r < 0.02) continue;   // removed
    const x = a[k + 12], z = a[k + 14];
    const key = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
    if (!gatherGrid.has(key)) gatherGrid.set(key, []);
    gatherGrid.get(key).push({ x, z, r: Math.max(minRadius, r), kind });
  }
}
indexGatherSpots(rock, 'rock');
indexGatherSpots(biomeAssets.screeMesh, 'rock');
indexGatherSpots(environmentAssets.pebbles, 'rock', 0.3);
indexGatherSpots(environmentAssets.logs, 'tree', 0.6);
function findGatherSpots(cx, cz, radius) {
  const out = [];
  const x0 = Math.floor((cx - radius) / CELL), x1 = Math.floor((cx + radius) / CELL);
  const z0 = Math.floor((cz - radius) / CELL), z1 = Math.floor((cz + radius) / CELL);
  for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
    const list = gatherGrid.get(gx + ',' + gz);
    if (list) for (const c of list) if (Math.abs(c.x - cx) < radius + c.r && Math.abs(c.z - cz) < radius + c.r) out.push(c);
  }
  return out;
}
// Colliders of removed (drowned) objects go too.
for (const list of collisionGrid.values()) for (let i = list.length - 1; i >= 0; i--) if (lakeWaterAt(list[i].x, list[i].z) || caves.clearZone(list[i].x, list[i].z)) list.splice(i, 1);
for (const b of caveBoulders) addCollider(b.x, b.z, b.r, 'rock');

// ── Forest stands ─────────────────────────────────────────────────
// Planted after the seeded world (own random generator), so nothing above
// moves. Each tree has a near version (needle/leaf cards) and a far version
// (plain cones/blobs); the shader shows exactly one, switching at TREE_LOD.
const TREE_LOD = isMobile ? 300 : 450;
const slopeAt = (sx, sz) => Math.max(Math.abs(heightAt(sx + 3, sz) - heightAt(sx - 3, sz)), Math.abs(heightAt(sx, sz + 3) - heightAt(sx, sz - 3))) / 6;
const nearObstacle = (ox, oz, r) => {
  if (caves.clearZone(ox, oz)) return true;
  if (landform.nearLake(ox, oz, 1.35) && renderedHeight(ox, oz) < (landform.nearLake(ox, oz, 1.35).level + 0.6)) return true;
  const gx = Math.floor(ox / CELL), gz = Math.floor(oz / CELL);
  for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
    const list = collisionGrid.get((gx + ix) + ',' + (gz + iz));
    if (list) for (const ob of list) if ((ob.x - ox) ** 2 + (ob.z - oz) ** 2 < (ob.r + r) ** 2) return true;
  }
  return false;
};
const forest = plantForests(THREE, { standsAt, heightAt, slopeAt, nearObstacle, addCollider, isMobile });
console.info('Forests planted', { conifers: forest.conifers.trees.length, broadleaf: forest.broadleaf.trees.length });

// ── Render preparation: shading, spatial chunks, atmosphere ───────
const sunDirUniform = atmosphere.uniforms.uSunDir;
// ── Grown broadleaf trees (trees.js) ─────────────────────────────
// Every broadleaf site recorded above — the scattered parkland trees, the
// specimen oaks and birches, the woodland stands — plus an understory of
// hazel and saplings under the woods and thorn scrub along their edges,
// grown from a few archetypes per species. Near: wood with every branch
// (within WOOD_NEAR), else trunk and limbs; leaf cards to TREE_LOD; beyond,
// soft lobes on a plain trunk taken from the same tree.
const grown = (() => {
  const WOOD_NEAR = isMobile ? 90 : 150;
  const archetypes = {};
  for (const sp of Object.keys(SPECIES)) archetypes[sp] = Array.from({ length: VARIANTS }, (_, v) => growArchetype(THREE, sp, v));
  const sea = (gx, gz) => gx > 3900 && renderedHeight(gx, gz) < SEA_LEVEL + 0.1 && coastU(gx, gz) > -60;
  const gone = (gx, gz) => sea(gx, gz) || (landform.lakeAt(gx, gz) && lakeWaterAt(gx, gz)) || caves.clearZone(gx, gz);
  const trees = [], veterans = [];
  // A little below the ground: the root flare reaches 0.3 m further down,
  // so no foot floats on a slope.
  const footAt = (fx, fz) => heightAt(fx, fz) - 0.12;
  const add = (t) => { if (!gone(t.x, t.z)) { t.y = footAt(t.x, t.z); trees.push(t); } };
  const pick = (u, table) => { for (const [name, w] of table) { if (u < w) return name; u -= w; } return table[table.length - 1][0]; };
  const heightRange = { bush: [0.9, 2.6], oak: [9, 18], ash: [13, 25], birch: [10, 20], thorn: [4, 8], hazel: [3, 5.5], pine: [11, 27], spruce: [9, 30] };
  const grow = (x, z, species, u, extra = {}) => {
    const [lo, hi] = heightRange[species];
    const h = lo + (hi - lo) * Math.min(1, Math.max(0, u));
    const k = hash2(Math.round(x * 7.1), Math.round(z * 5.3));
    add({ x, z, species, variant: Math.floor(k * VARIANTS) % VARIANTS, scale: h / SPECIES[species].H, yaw: k * 97 % 6.283, tint: hash2(Math.round(z * 3.7), Math.round(x * 2.9)), ...extra });
  };
  // Parkland: by biome, with now and then a great spreading veteran.
  for (const t of parkTrees) {
    const b = biomeAt(t.x, t.z), u = hash2(Math.round(t.x * 13), Math.round(t.z * 11));
    const table = b === 'heath' || b === 'highlands' ? [['birch', 0.5], ['thorn', 0.3], ['oak', 0.2]]
      : b === 'wetlands' ? [['birch', 0.4], ['ash', 0.25], ['thorn', 0.2], ['oak', 0.15]]
      : b === 'pinewood' ? [['birch', 0.55], ['oak', 0.25], ['thorn', 0.2]]
      : [['oak', 0.45], ['ash', 0.22], ['thorn', 0.22], ['birch', 0.11]];
    const species = pick(u, table);
    const size = (t.th - 6) / 11;
    const veteran = species === 'oak' && hash2(Math.round(t.x), Math.round(t.z)) < 0.07;
    grow(t.x, t.z, species, veteran ? 1.25 : size, { wide: veteran ? 1.2 : 0.95 + size * 0.1 });
    if (veteran) veterans.push([t.x, t.z]);
  }
  for (const r of treeAssets.records) grow(r.x, r.z, r.species, (r.height - (r.species === 'oak' ? 10 : 12)) / 8);
  // Woodland stands: taller, narrower, forest-grown; birch and thorn at the margins.
  for (const t of forest.broadleaf.trees) {
    const u = hash2(Math.round(t.x * 5), Math.round(t.z * 7));
    const species = t.p < 0.5 ? pick(u, [['birch', 0.45], ['thorn', 0.25], ['oak', 0.3]]) : pick(u, [['ash', 0.42], ['oak', 0.36], ['birch', 0.22]]);
    grow(t.x, t.z, species, (t.th - 9) / 8 * 0.8 + 0.2, { wide: species === 'thorn' ? 1 : 0.85 });
  }
  // Scattered bushes in the open: low domes of blackthorn and bramble.
  for (const b of shrubSites) grow(b.x, b.z, 'bush', (b.s - 0.26), { wide: 1.15 + (b.s % 0.3) });
  // Conifers: Scots pine on the lower and drier ground, spruce up high.
  const conifer = (t, u0) => {
    const b = biomeAt(t.x, t.z), u = hash2(Math.round(t.x * 9), Math.round(t.z * 3));
    const spruce = b === 'highlands' || b === 'alpine' ? u < 0.7 : b === 'pinewood' ? u < 0.42 : u < 0.3;
    grow(t.x, t.z, spruce ? 'spruce' : 'pine', u0, { wide: 0.9 + u * 0.2 });
  };
  for (const t of parkConifers) conifer(t, (t.h - 9) / 14 * 0.8);
  for (const t of forest.conifers.trees) conifer(t, (t.h - 13) / 17 * 0.7 + 0.3);
  // Understory and edges: their own generator, so nothing else moves.
  {
    let seed = 0x0dd5ee;
    const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const STEP = 7;
    for (let bx = -5600; bx < 5600; bx += 64) for (let bz = -5600; bz < 5600; bz += 64) {
      let any = 0;
      for (const [ox, oz] of [[32, 32], [0, 0], [64, 0], [0, 64], [64, 64]]) any = Math.max(any, standsAt(bx + ox, bz + oz).broadleaf);
      if (any < 0.05) continue;
      const local = blockStands(standsAt, bx, bz, 64);
      for (let gx = bx; gx < bx + 64; gx += STEP) for (let gz = bz; gz < bz + 64; gz += STEP) {
        const x = gx + random() * STEP, z = gz + random() * STEP, r1 = random(), r2 = random();
        const p = local(x, z).broadleaf;
        if (p < 0.05) continue;
        // Inside: hazel thickets in patches, saplings in the gaps. Edge: thorn and hazel scrub.
        const edge = 1 - Math.abs(p - 0.3) / 0.3;
        const thicket = valueNoise(x / 40 + 3.1, z / 40 - 8.7);
        let species = null, u = r2;
        if (edge > 0 && r1 < 0.22 * edge) species = r2 < 0.6 ? 'thorn' : 'hazel';
        else if (p > 0.6 && r1 < 0.3 * THREE.MathUtils.smoothstep(thicket, 0.4, 0.65)) species = 'hazel';
        else if (p > 0.5 && r1 > 0.965) { species = r2 < 0.5 ? 'ash' : r2 < 0.8 ? 'oak' : 'birch'; u = -0.6 - r2 * 0.3; }
        if (!species) continue;
        if (slopeAt(x, z) > 0.6 || nearObstacle(x, z, 1.6)) continue;
        if (u < 0) {
          // A sapling: a young tree a few metres tall.
          const h = 2.5 + (u + 0.9) * 10;
          const k = hash2(Math.round(x * 7.1), Math.round(z * 5.3));
          add({ x, z, species, variant: Math.floor(k * VARIANTS) % VARIANTS, scale: h / SPECIES[species].H, wide: 0.8, yaw: k * 97 % 6.283, tint: r2 });
        } else grow(x, z, species, u);
        if (species === 'thorn') addCollider(x, z, 0.4, 'tree');
      }
    }
  }
  // Materials. Wind first, then cards, LOD, shading and season, in that order.
  const LEAF_NEAR = isMobile ? 100 : 170;
  const needleTex = makeNeedleTexture(THREE, { seed: 3 });
  const leafTex = {
    oak: makeLeafTexture(THREE, { seed: 5 }), ash: makeLeafTexture(THREE, { seed: 13, narrow: true, leaves: 80 }),
    birch: makeLeafTexture(THREE, { seed: 9, narrow: true, leaves: 85 }), thorn: makeLeafTexture(THREE, { seed: 21, leaves: 95 }),
    hazel: makeLeafTexture(THREE, { seed: 31, leaves: 55 }), bush: makeLeafTexture(THREE, { seed: 41, leaves: 110 }), pine: makeNeedleTuftTexture(THREE, { seed: 17 }), spruce: needleTex
  };
  const leafCol = { oak: 0x4a6340, ash: 0x5a7548, birch: 0x6a8450, thorn: 0x40593a, hazel: 0x55703f, bush: 0x46603a, pine: 0x56704a, spruce: 0x3c5c40 };
  const barkCol = { oak: 0x6e6052, ash: 0x8e8a80, birch: 0xf2f0ea, hazel: 0x7d6452, pine: 0x9c7a64, spruce: 0x6a5a4e };
  const CONIFER = { pine: true, spruce: true };
  const leafMats = {}, leafLiteMats = {}, woodMats = {}, liteMats = {};
  const smallLod = isMobile ? 160 : 240;
  for (const sp of Object.keys(SPECIES)) {
    const H = SPECIES[sp].H, small = sp === 'hazel' || sp === 'bush', end = small ? smallLod : TREE_LOD;
    for (const [list, lo, hi] of [[leafMats, 0, LEAF_NEAR], [leafLiteMats, LEAF_NEAR, end]]) {
      const m = addGrownWind(mat(leafCol[sp], 0.86), H, { flutter: !CONIFER[sp] });
      makeLeafCardMaterial(m, leafTex[sp], { antialias: !isMobile });
      addInstanceLod(m, lo, hi);
      if (CONIFER[sp]) addFoliageShading(m, sunDirUniform, { aoLow: H * 0.05, aoHigh: H * 0.9, aoStrength: 0.5, translucency: 0.18 });
      else addFoliageShading(m, sunDirUniform, { aoLow: H * 0.3, aoHigh: H * 1.0, aoStrength: 0.6, translucency: 0.4 });
      seasons.apply(m, CONIFER[sp] ? 'conifer' : 'leafCards');
      list[sp] = m;
    }
  }
  for (const k of Object.keys(barkCol)) {
    const H = SPECIES[k] ? SPECIES[k].H : 16, tex = makeBarkTexture(THREE, k);
    const full = addGrownWind(new THREE.MeshStandardMaterial({ color: barkCol[k], map: tex, roughness: 0.97, vertexColors: true }), H);
    addInstanceLod(full, 0, WOOD_NEAR);
    const lite = addGrownWind(new THREE.MeshStandardMaterial({ color: barkCol[k], map: tex, roughness: 0.97, vertexColors: true }), H);
    addInstanceLod(lite, WOOD_NEAR, k === 'hazel' ? smallLod : TREE_LOD);
    woodMats[k] = full; liteMats[k] = lite;
  }
  const farLeafMat = mat(0x506a42, 0.9);
  addInstanceLod(farLeafMat, TREE_LOD, 1e6);
  addFoliageShading(farLeafMat, sunDirUniform, { aoLow: -1, aoHigh: 0.9, aoStrength: 0.5, translucency: 0.2 });
  seasons.apply(farLeafMat, 'leafFar');
  const farConeMat = mat(0x3e5c42, 0.9);
  addInstanceLod(farConeMat, TREE_LOD, 1e6);
  addFoliageShading(farConeMat, sunDirUniform, { aoLow: -0.5, aoHigh: 0.45, aoStrength: 0.45, translucency: 0.1 });
  seasons.apply(farConeMat, 'conifer');
  const farTrunkMat = mat(0x4e4236, 0.98);
  addInstanceLod(farTrunkMat, TREE_LOD, 1e6);
  // Hazel is understory: it has no far version.
  const built = instanceTrees(THREE, trees, archetypes, {
    woodMats, liteMats, leafMats, leafLiteMats, farLeafMat, farConeMat, farTrunkMat,
    lobeGeo: new THREE.IcosahedronGeometry(1, 0), coneGeo: new THREE.ConeGeometry(1, 1, 7, 1, true),
    trunkGeo: new THREE.CylinderGeometry(0.55, 1, 1, 5, 1, true),
    farFilter: t => t.species !== 'hazel' && t.species !== 'bush' && t.scale > 0.3
  });
  const far = built.far;
  for (const m of built.wood) { m.castShadow = false; m.receiveShadow = true; m.userData.drawDistance = WOOD_NEAR + 40; m.userData.cellSize = 200; }
  for (const m of built.lite) { m.castShadow = !isMobile; m.receiveShadow = true; m.userData.drawDistance = TREE_LOD + 40; m.userData.cellSize = 400; }
  // (The shadow pass ignores the LOD, so only one version of each casts.)
  for (const m of built.leaves) { m.castShadow = false; m.receiveShadow = false; m.userData.drawDistance = LEAF_NEAR + 40; m.userData.cellSize = 200; }
  for (const m of built.leavesLite) { m.castShadow = !isMobile; m.receiveShadow = false; m.userData.drawDistance = TREE_LOD + 40; m.userData.cellSize = 400; }
  for (const m of far) { m.castShadow = false; m.userData.drawDistance = m.material === farTrunkMat ? 1100 : (isMobile ? 2000 : 3000); m.userData.cellSize = 1200; }
  scene.add(...built.wood, ...built.lite, ...built.leaves, ...built.leavesLite, ...far);
  const count = {};
  for (const t of trees) count[t.species] = (count[t.species] || 0) + 1;
  console.info('Trees grown', count);
  return { trees, veterans, gone, leafMats: Object.keys(SPECIES).filter(k => !CONIFER[k]).flatMap(k => [leafMats[k], leafLiteMats[k]]), count };
})();

// Under the trees: bracken, bluebells, dead wood (woodfloor.js).
const woodFloor = createWoodFloor(THREE, { scene, standsAt, heightAt, slopeAt, nearObstacle, addCollider, isMobile, barkTexture: makeBarkTexture(THREE, 'oak'), gone: grown.gone });
console.info('Woodland floor', woodFloor.counts);
addFoliageShading(woodFloor.frondMat, sunDirUniform, { aoLow: 0, aoHigh: 0.9, aoStrength: 0.55, translucency: 0.35 });
seasons.apply(woodFloor.frondMat, 'plant');
grassMats.forEach(m => addFoliageShading(m, sunDirUniform, { aoLow: 0, aoHigh: 0.6, aoStrength: 0.62, tipTint: [1.18, 1.12, 0.84], translucency: 0.45, jitter: 0.2 }));
biomeAssets.windMaterials.forEach(m => addFoliageShading(m, sunDirUniform, { aoLow: 0, aoHigh: 1.2, aoStrength: 0.5, tipTint: [1.12, 1.08, 0.88], translucency: 0.35 }));
// Seasons on top of the foliage shading. Bare winter woods stop casting
// canopy shadows (the shadow pass does not see dropped leaf cards).
let seasonTimer = 0, deciduousMeshes = null, canopyShadows = true;
// The journal notices the trees and the woodland floor, once each (some
// once a year), only when you are standing among them.
let natureTimer = 0;
function natureNotes(dt, px, pz) {
  if ((natureTimer -= dt) > 0 || !journal) return;
  natureTimer = 1.5;
  const year = new Date().getFullYear(), st = standsAt(px, pz), sz = seasons.state;
  for (const [vx, vz] of grown.veterans) {
    if (Math.abs(vx - px) < 14 && Math.abs(vz - pz) < 14) {
      journal.record('tree:veteran', 'wildlife', 'An old oak', 'An oak far older than the trees around it, standing alone in the grass: a short, hollowing trunk wider than I could reach around, and limbs that have spread out sideways rather than up. Hundreds of years old, from a time when this was open ground.', vx, vz);
      break;
    }
  }
  if (woodFloor.bloom.value > 0.4 && woodFloor.bellAt(px, pz)) journal.record('bluebells:' + year, 'wildlife', 'Bluebells', 'The floor of the wood has gone blue: bluebells, thousands of them, before the canopy closes over and shades them out. The scent is faint and sweet and everywhere at once.', px, pz);
  if (st.conifer > 0.8 && biomeAt(px, pz) === 'pinewood') journal.record('tree:pinewood', 'wildlife', 'The pinewood', 'Scots pines: tall straight stems, grey and plated low down and turning flaky orange higher up, with their crowns all held at the top. Underfoot, needles and bracken, and the air smells of resin.', px, pz);
  if (st.broadleaf > 0.6 && sz.leafFall > 0.25 && sz.leafFall < 0.9) journal.record('leaffall:' + year, 'wildlife', 'Leaf fall', 'Leaves coming down all through the wood, turning as they fall. The oaks hold theirs longest; the birches are already thin and gold.', px, pz);
}
function updateSeasons(dt) {
  if ((seasonTimer -= dt) > 0) return;
  seasonTimer = 30;
  seasons.update(new Date());
  woodFloor.update(seasons.state);
  if (!deciduousMeshes) { deciduousMeshes = []; scene.traverse(o => { if (o.isInstancedMesh && deciduousLeafMats.includes(o.material) && o.castShadow) deciduousMeshes.push(o); }); }
  const want = seasons.state.leafFall < 0.6;
  if (want !== canopyShadows) { canopyShadows = want; deciduousMeshes.forEach(m => { m.castShadow = want; }); }
}
// Seasons on top of the foliage shading.
const deciduousLeafMats = grown.leafMats;
grassMats.forEach(m => seasons.apply(m, 'grass'));
biomeAssets.windMaterials.forEach(m => seasons.apply(m, 'plant'));

// The people who were here before: ruins, waystones, an orchard gone wild,
// and twelve things they left behind (ruins.js).
const summits = findPeaks(analyticHeight, SIZE / 2 - 200);
const ruins = createRuins(THREE, {
  scene, heightAt, isWet: (wx, wz) => waterSurfaceAt(wx, wz) > -Infinity, addCollider, rivers,
  lakes: landform.lakes, lakeRadius: landform.lakeRadius, landmarks: landmarkSites, caves: caveSites, peaks: summits, isMobile
});

// Small props only need drawing nearby; grass uses small cells so its cut-off is tight.
grassMeshes.forEach(m => { m.userData.drawDistance = isMobile ? 220 : 340; m.userData.cellSize = 260; });
flowerMeshes.forEach(m => { m.userData.drawDistance = isMobile ? 180 : 280; m.userData.cellSize = 400; });
rock.userData.drawDistance = isMobile ? 1200 : 2200;
const distanceChunks = chunkInstancedMeshes(THREE, scene, { cellSize: 1400 });
// Soft ground that takes footprints: mud by rivers and lakes, and wetlands.
const mudAt = (mx, mz) => {
  let m = 1 - THREE.MathUtils.smoothstep(riverDistanceAt(mx, mz), 24, 42);
  if (m < 1 && landform.nearLake(mx, mz, 1.5)) {
    for (const [ox, oz] of [[9, 0], [-9, 0], [0, 9], [0, -9]]) if (landform.lakeAt(mx + ox, mz + oz)) { m = 1; break; }
  }
  if (biomeAt(mx, mz) === 'wetlands') m = Math.max(m, 0.55);
  return m;
};
const tracks = createTracks(THREE, { scene, heightAt, territories: wildlife.territories, mudAt, mask: trailMask, isMobile, snowLine: () => seasons.state.snowLine, attach: m => atmosphere.attach(m) });
atmosphere.attachScene(scene);

// ── Player state & local persistence ──────────────────────────────
const PLAYER_SAVE_KEY = 'explorer.player.v1';
let savedPlayer = null;
try {
  const raw = localStorage.getItem(PLAYER_SAVE_KEY);
  if (raw) {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.version === 1 && Number.isFinite(parsed.x) && Number.isFinite(parsed.z)) {
      savedPlayer = parsed;
    }
  }
} catch (error) {
  console.warn('Could not read saved player position', error);
}
let x = savedPlayer ? THREE.MathUtils.clamp(savedPlayer.x, -5800, 5800) : -180;
let z = savedPlayer ? THREE.MathUtils.clamp(savedPlayer.z, -5800, 5800) : 180;
let yaw = savedPlayer && Number.isFinite(savedPlayer.yaw) ? savedPlayer.yaw : 0;
let pitch = savedPlayer && Number.isFinite(savedPlayer.pitch) ? THREE.MathUtils.clamp(savedPlayer.pitch, -1.35, 1.35) : 0;
let vy = 0, onGround = true, locked = false;
let audioTreeTimer = 0, audioTrees = 0.3;
const _rainLight = new THREE.Color(), _rainTmp = new THREE.Color();
if (window.__explorer) Object.assign(window.__explorer, {
  wildlife, weather, audioSystem, woodFloor, grown, seasons,
  teleport(nx, nz, nyaw = yaw, npitch = pitch) { caves.exit(); x = nx; z = nz; yaw = nyaw; pitch = npitch; bodyY = heightAt(x, z) + 1.72; vy = 0; },
  // Put yourself s metres inside cave id (0–4), facing in.
  enterCave(id, s = 20, look = null) { const [cx, cz, , h] = caves.pointAt(id, s); x = cx; z = cz; yaw = look ?? -h - Math.PI / 2; pitch = 0; bodyY = caves.enter(id, x, z) + 1.72; vy = 0; },
  caves
});
let riverPull = 0;
let moveVX = 0, moveVZ = 0, stridePhase = 0, bobWeight = 0, landingDip = 0;
const keys = {};
let stamina = 1, sprinting = false;
let bodyY = heightAt(x, z) + 1.72;
if (window.__explorer) Object.defineProperty(window.__explorer, 'player', { get: () => ({ x, z, y: bodyY, pull: riverPull }) });
// Saved inside a cave: stay inside it.
if (savedPlayer && savedPlayer.cave >= 0) { const f = caves.enter(savedPlayer.cave, x, z); if (f !== null) bodyY = f + 1.72; }
camera.position.set(x, bodyY, z);
camera.rotation.order = 'YXZ';
camera.rotation.set(pitch, yaw, 0);

// Camera-mounted spotlight: a real dynamic light that follows the player's gaze.
// Shadow casting is intentionally disabled to keep the extra light inexpensive on mobile.
const torch = new THREE.SpotLight(0xffe7b2, 145, 58, Math.PI / 7.2, 0.62, 1.55);
torch.position.copy(camera.position);
torch.castShadow = false;
torch.visible = false;
scene.add(torch);
const torchTarget = new THREE.Object3D();
scene.add(torchTarget);
torch.target = torchTarget;
const _torchDirection = new THREE.Vector3();
let torchOn = false;
const torchButton = document.getElementById('torchToggle');
const torchTouchButton = document.getElementById('torchTouch');
function setTorch(on) {
  torchOn = !!on;
  torch.visible = torchOn;
  torchButton.setAttribute('aria-pressed', String(torchOn));
  torchButton.textContent = torchOn ? 'TORCH · ON' : 'TORCH · OFF';
  torchTouchButton.setAttribute('aria-pressed', String(torchOn));
  torchTouchButton.textContent = torchOn ? 'TORCH ON' : 'TORCH';
}
function toggleTorch() { setTorch(!torchOn); }
torchButton.addEventListener('click', toggleTorch);
torchTouchButton.addEventListener('click', e => { e.preventDefault(); toggleTorch(); });

// ── Map, satchel and campfires ────────────────────────────────────
// Opening either panel frees the mouse without showing the pause screen;
// closing it with its key or button takes you straight back in.
let resumeAfterUi = false;
function uiOpen() { return fieldMap.isOpen || survival.bagOpen || (journal && journal.isOpen); }
let journal = null;
function onUiChange(open) {
  for (const k in keys) keys[k] = false;
  jx = jy = 0;
  if (open) {
    if (locked && !isMobile && document.pointerLockElement) { resumeAfterUi = true; document.exitPointerLock(); }
    overlay.style.display = 'none';
  } else if (!uiOpen()) {
    if (resumeAfterUi || isMobile) requestLock();
    resumeAfterUi = false;
  }
}
const _mapColour = [0, 0, 0];
const fieldMap = createMap({
  isMobile, seaLevel: SEA_LEVEL, isSea: (mx, mz) => coastU(mx, mz) > -60, lakeLevel: (mx, mz) => { const L = landform.lakeAt(mx, mz); return L ? L.level : null; },
  // The smooth rendered height, not the triangulated mesh: hill shading of
  // the mesh's flat triangles shows up as diagonal stripes.
  height: renderedHeight, riverDistance: (mx, mz) => rivers.edgeDistance(mx, mz) + 7, stands: standsAt,
  places: () => journal ? journal.foundPlaces() : [],
  caves: () => caves ? caves.exploredPaths() : [],
  groundColour(mx, mz, out) {
    // Bilinear sample of the terrain's vertex colours.
    const fx = Math.max(0, Math.min(SEG - 0.001, (mx + SIZE / 2) / TERRAIN_STEP));
    const fz = Math.max(0, Math.min(SEG - 0.001, (mz + SIZE / 2) / TERRAIN_STEP));
    const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz;
    const a = (iz * (SEG + 1) + ix) * 3, b = a + 3, c = a + (SEG + 1) * 3, d = c + 3;
    for (let k = 0; k < 3; k++) {
      out[k] = (terrainColours[a + k] * (1 - u) + terrainColours[b + k] * u) * (1 - v) + (terrainColours[c + k] * (1 - u) + terrainColours[d + k] * u) * v;
    }
  },
  getPlayer: () => ({ x, z, yaw }),
  onOpenChange: onUiChange
});
const survival = createSurvival(THREE, {
  scene, isMobile, heightAt, slopeAt, riverDistanceAt, seaLevel: SEA_LEVEL,
  waterAt: waterSurfaceAt, isShore: (sx, sz) => !!landform.nearLake(sx, sz, 1.25),
  findColliders, addCollider, removeCollider, findGatherSpots,
  inCave: () => caves.inCave, caveSpotAt: (fx, fz) => caves.spotAt(fx, fz),
  getPlayer: () => ({ x, z, yaw }),
  onOpenChange: onUiChange,
  onAction(short) {
    actTouch.textContent = short || '';
    actTouch.classList.toggle('show', !!short);
  }
});
const actTouch = document.getElementById('actTouch');
// UFOs and Emloids (anomalies.js).
const anomalies = createAnomalies(THREE, {
  scene, heightAt,
  isWet: (ax, az) => waterSurfaceAt(ax, az) > renderedHeight(ax, az) - 0.3,
  pointsOfInterest: () => [...landform.lakes, ...landmarkSites, ...caveSites, ...ruins.places, ...survival.fires],
  cavePoint: (id, s) => caves.pointAt(id, s),
  onCaveFigure(id, fx, fz, how) {
    if (!journal) return;
    const name = journal.placeName('cave' + id) || 'the cave';
    const note = how === 'close'
      ? 'Far down the passage, at the end of the torchlight, something was standing. I walked towards it. The torch guttered, and when it steadied there was nothing there. I did not go further.'
      : 'Something tall in the torch beam, far down the passage, facing me. Then it turned and walked away into the dark, unhurried. There is no other way out of ' + name + '. I think.';
    journal.record('cave-figure-' + Date.now(), 'strange', 'In ' + name + '?', note, fx, fz);
  }
});
// Fireflies like wet, sheltered lowland: marsh, lake margins, riverbanks, wood edges.
const nightlife = createNightlife({
  scene, heightAt, isMobile,
  isWet: (ax, az) => waterSurfaceAt(ax, az) > renderedHeight(ax, az) - 0.3,
  habitat: (ax, az) => {
    const b = biomeAt(ax, az);
    let v = { wetlands: 1, temperate: 0.45, heath: 0.2, pinewood: 0.3, highlands: 0.15, alpine: 0, coast: 0.1 }[b] ?? 0.2;
    if (riverDistanceAt(ax, az) < 90) v = Math.max(v, 0.8);
    return v * (0.35 + 0.65 * Math.abs(Math.sin(ax * 0.021 + Math.cos(az * 0.017) * 2)));
  }
});
// Lake-shore closeness (0–1) and marshiness for the soundscape.
function lakeShoreCloseness(px, pz) {
  let best = 0;
  for (const L of landform.lakes) {
    const dx = px - L.x, dz = pz - L.z;
    if (Math.abs(dx) > L.r * 1.3 + 200 || Math.abs(dz) > L.r * 1.3 + 200) continue;
    const edge = Math.hypot(dx, dz) - landform.lakeRadius(L, Math.atan2(dz, dx));
    best = Math.max(best, 1 - THREE.MathUtils.smoothstep(Math.abs(edge), 8, 160));
  }
  return best;
}
let audioLake = 0, audioWetland = 0;
let caveTorchHinted = false;
const CAVE_PAINTING_NOTES = [
  'Hands stencilled in red ochre on the wall, and deer. Someone came all this way into the dark to make them.',
  'Three tall, thin figures in charcoal, arms hanging past their knees. Above them a long pale shape, with lines all round it.',
  'Handprints, a deer, and two pale figures. Too tall. Too thin.',
  'A herd of deer in ochre and charcoal, and rows of dots I cannot read.',
  'One huge figure, thin as a reed, under a long pale shape. Handprints all around it, as if to hold it there.'
];
if (hasTouch && isMobile) document.getElementById('hint').textContent = 'Stick to move · drag to look · MAP, BAG and JOURNAL top right';
actTouch.addEventListener('click', e => { e.preventDefault(); survival.interact(); });
document.getElementById('mapToggle').addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (survival.bagOpen) survival.closeBag(); journal.close(); fieldMap.toggle(); });
document.getElementById('bagToggle').addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (fieldMap.isOpen) fieldMap.close(); journal.close(); survival.toggleBag(); });
// Waterfalls (rivers.js): each run of falls with 20 m or more of drop in all
// is a named place, found at its biggest single fall.
const fallSites = [];
for (const f of rivers.falls) {
  if (f.reach.drop < 20) continue;
  const site = fallSites.find(s => s.river === f.river && s.a === f.reach.a);
  if (!site) fallSites.push({ river: f.river, a: f.reach.a, x: f.x, z: f.z, drop: f.reach.drop, big: f.drop });
  else if (f.drop > site.big) Object.assign(site, { x: f.x, z: f.z, big: f.drop });
}
// Fairy rings (fairy.js): sited now so the journal can name them; the
// mushrooms and wisps are made at the end with the other late additions.
const fairySites = siteFairyRings({
  heightAt: analyticHeight, slopeAt, riverDistanceAt, woodAt, findColliders, seaLevel: SEA_LEVEL,
  isWet: (ax, az) => waterSurfaceAt(ax, az) > analyticHeight(ax, az) - 0.3,
  avoid: [...caveSites, ...landmarkSites, ...ruins.places, ...fallSites]
});
// Field journal: named places, wildlife, the sky and the unexplained.
journal = createJournal(THREE, {
  rings: fairySites,
  falls: fallSites,
  height: analyticHeight, lakes: landform.lakes, lakeRadius: landform.lakeRadius,
  landmarks: landmarkSites, caves: caveSites, worldHalf: SIZE / 2 - 200,
  peaks: summits, ruins: ruins.places, findCount: ruins.findCount,
  onOpenChange: open => { if (open) { fieldMap.close(); survival.closeBag(); } onUiChange(open); }
});
if (window.__explorer) Object.assign(window.__explorer, { seasons, setSeason(mmdd) { seasons.setOverride(mmdd); seasonTimer = 0; }, fieldMap, survival, findColliders, findGatherSpots, get anomalies() { return anomalies; }, nightlife, journal, audioSystem, landform, ruins, tracks });
let lastPlayerSave = 0;
function savePlayerPosition() {
  try {
    localStorage.setItem(PLAYER_SAVE_KEY, JSON.stringify({
      version: 1, x, z, yaw, pitch, savedAt: Date.now(),
      cave: caves.state.cave ? caves.state.cave.id : -1
    }));
  } catch (error) {
    console.warn('Could not save player position', error);
  }
}
addEventListener('pagehide', savePlayerPosition);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') savePlayerPosition();
});

// ── UI / pointer lock ─────────────────────────────────────────────
const overlay = document.getElementById('overlay');
const loading = document.getElementById('loading');
loading.textContent = 'WORLD READY';

function requestLock() {
  // Pointer lock is not consistently available on mobile Safari; touch controls need no lock.
  if (isMobile) { locked = true; overlay.style.display = 'none'; return; }
  if (renderer.domElement.requestPointerLock) {
    renderer.domElement.requestPointerLock();
  } else {
    locked = true;
    overlay.style.display = 'none';
  }
}

function releaseLock() {
  if (document.exitPointerLock) document.exitPointerLock();
  locked = false;
  overlay.style.display = 'grid';
}

document.getElementById('start').onclick = () => {
  // Resume inside the explicit user gesture; required by iOS Safari and other autoplay policies.
  audioSystem.resume();
  audioSystem.setMuted(!audioEnabled);
  requestLock();
};
for (const type of ['pointerdown', 'keydown', 'touchend']) {
  addEventListener(type, () => { if (audioEnabled && audioSystem.state !== 'running') audioSystem.resume(); }, { passive: true });
}
audioToggle.addEventListener('click', e => {
  e.preventDefault();
  setAudioEnabled(!audioEnabled);
  if (audioEnabled) audioSystem.resume();
});

renderer.domElement.addEventListener('click', () => {
  if (!locked) requestLock();
});

document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  overlay.style.display = locked || uiOpen() ? 'none' : 'grid';
});

// Explicit Escape handling (some browsers need this for reliability)
document.addEventListener('keydown', e => {
  if (e.target && e.target.tagName === 'INPUT') return;
  const started = locked || uiOpen();
  if (e.code === 'KeyM' && !e.repeat && started) { e.preventDefault(); if (survival.bagOpen) survival.closeBag(); journal.close(); fieldMap.toggle(); return; }
  if (e.code === 'KeyI' && !e.repeat && started) { e.preventDefault(); if (fieldMap.isOpen) fieldMap.close(); journal.close(); survival.toggleBag(); return; }
  if (e.code === 'KeyJ' && !e.repeat && started) { e.preventDefault(); journal.toggle(); return; }
  if (e.code === 'Escape' && uiOpen()) {
    // Escape can't re-capture the mouse, so it closes the panel to the pause screen.
    e.preventDefault();
    resumeAfterUi = false;
    fieldMap.close(); survival.closeBag(); journal.close();
    releaseLock();
    return;
  }
  if (uiOpen()) return;
  if (e.code === 'KeyF' && !e.repeat) { e.preventDefault(); toggleTorch(); }
  if (e.code === 'KeyE' && !e.repeat && locked) { e.preventDefault(); survival.interact(); }
  if (e.code === 'KeyC' && !e.repeat && locked) { e.preventDefault(); survival.buildCampfire(); }
  if (e.code === 'Escape') {
    if (locked) {
      e.preventDefault();
      releaseLock();
    }
  }
  keys[e.code] = true;
  if (e.code === 'Space') e.preventDefault();
});
document.addEventListener('keyup', e => keys[e.code] = false);

document.addEventListener('mousemove', e => {
  if (locked) {
    yaw -= e.movementX * 0.002;
    pitch = Math.max(-1.35, Math.min(1.35, pitch - e.movementY * 0.0017));
  }
});

// Touch controls: Pointer Events handle multi-touch consistently on iOS Safari.
let jx = 0, jy = 0, stickId = null, lookId = null, lx = 0, ly = 0;
if (hasTouch) {
  const touchUI = document.getElementById('touchui');
  touchUI.style.display = 'block';
  const stick = document.getElementById('stick');
  const nub = document.getElementById('nub');
  const updateStick = e => {
    const r = stick.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    const d = Math.min(40, Math.hypot(dx, dy));
    const a = Math.atan2(dy, dx);
    jx = Math.cos(a) * d / 40; jy = Math.sin(a) * d / 40;
    nub.style.transform = `translate(${jx * 40}px,${jy * 40}px)`;
  };
  const releaseStick = e => {
    if (e.pointerId !== stickId) return;
    jx = jy = 0; stickId = null; nub.style.transform = '';
  };
  stick.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (stickId !== null) return;
    stickId = e.pointerId; stick.setPointerCapture(e.pointerId); updateStick(e);
  });
  stick.addEventListener('pointermove', e => {
    if (e.pointerId === stickId) { e.preventDefault(); updateStick(e); }
  });
  stick.addEventListener('pointerup', releaseStick);
  stick.addEventListener('pointercancel', releaseStick);
  stick.addEventListener('lostpointercapture', releaseStick);

  const look = document.getElementById('lookzone');
  look.addEventListener('pointerdown', e => {
    if (lookId !== null) return;
    e.preventDefault(); lookId = e.pointerId; lx = e.clientX; ly = e.clientY;
    look.setPointerCapture(e.pointerId);
  });
  look.addEventListener('pointermove', e => {
    if (e.pointerId !== lookId) return;
    e.preventDefault();
    yaw -= (e.clientX - lx) * 0.0048;
    pitch = Math.max(-1.35, Math.min(1.35, pitch - (e.clientY - ly) * 0.0038));
    lx = e.clientX; ly = e.clientY;
  });
  const releaseLook = e => { if (e.pointerId === lookId) lookId = null; };
  look.addEventListener('pointerup', releaseLook);
  look.addEventListener('pointercancel', releaseLook);
  look.addEventListener('lostpointercapture', releaseLook);

  const hold = (id, key) => {
    const el = document.getElementById(id);
    el.addEventListener('pointerdown', e => {
      e.preventDefault(); keys[key] = true; el.setPointerCapture(e.pointerId);
    });
    const release = () => { keys[key] = false; };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', release);
  };
  hold('jump', 'Space'); hold('run', 'ShiftLeft');
}

// Build a repeating 360° compass tape so the heading can scroll continuously.
const compassTrack = document.getElementById('compass-track');
const compassDirections = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
for (let bearing = -360; bearing <= 720; bearing += 5) {
  const tick = document.createElement('div');
  const major = bearing % 45 === 0;
  tick.className = 'compass-tick' + (major ? ' major' : bearing % 15 === 0 ? ' mid' : '');
  tick.style.left = (bearing * 2.4) + 'px';
  compassTrack.appendChild(tick);
  if (major) {
    const label = document.createElement('div');
    label.className = 'compass-label';
    label.style.left = (bearing * 2.4) + 'px';
    label.textContent = compassDirections[((bearing / 45) % 8 + 8) % 8];
    compassTrack.appendChild(label);
  }
}

// Keep the shadow frustum centred on the player, snapped to whole shadow-map
// texels in light space so shadow edges do not crawl as you walk.
const _lightBasis = new THREE.Matrix4();
const _lx = new THREE.Vector3(), _ly = new THREE.Vector3(), _lz = new THREE.Vector3();
const _focus = new THREE.Vector3();
const _zero = new THREE.Vector3();
const _upY = new THREE.Vector3(0, 1, 0);
function updateKeyLight(dir) {
  _focus.set(x, camera.position.y - 1.6, z);
  _lightBasis.lookAt(dir, _zero, _upY);
  _lightBasis.extractBasis(_lx, _ly, _lz);
  const texel = (SHADOW_EXTENT * 2) / SHADOW_MAP_SIZE;
  const px = Math.round(_focus.dot(_lx) / texel) * texel;
  const py = Math.round(_focus.dot(_ly) / texel) * texel;
  const pz = _focus.dot(_lz);
  _focus.copy(_lx).multiplyScalar(px).addScaledVector(_ly, py).addScaledVector(_lz, pz);
  sun.target.position.copy(_focus);
  sun.position.copy(_focus).addScaledVector(dir, 500);
  sun.target.updateMatrixWorld();
}

const hud = {
  coords: document.getElementById('coords'), clock: document.getElementById('clock'),
  weather: document.getElementById('weather'), compass: document.getElementById('compass-track'),
  stamina: document.getElementById('stamina'), stamFill: document.getElementById('stamFill'),
  hint: document.getElementById('hint')
};
function setHudText(el, text) { if (el.textContent !== text) el.textContent = text; }

// ── Animation loop ────────────────────────────────────────────────
const clock = new THREE.Clock();
let elapsed = 0;
let hintTimer = 14;
let survivalState = { staminaRegen: 1, shiver: 0, fireSound: 0, cold: 0 };
const compassBox = document.getElementById('compass');

// What the land around the viewer is like, for the weather (weather.js):
// how high and hilly, whether high ground stands upwind (west) of you, and
// the floor of the valley you are in or above, where mist would pool.
const weatherPlace = { ground: 0, upland: 0, lee: 0, floor: 0, coast: 0, hour: 12 };
let placeTimer = 0;
const _ringH = new Float32Array(16);
function surveyPlace(x, z, date) {
  const P = weatherPlace, g = heightAt(x, z);
  P.ground = g;
  let ring = 0;
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4;
    _ringH[k] = heightAt(x + Math.cos(a) * 300, z + Math.sin(a) * 300);
    _ringH[k + 8] = heightAt(x + Math.cos(a) * 700, z + Math.sin(a) * 700);
    ring += _ringH[k + 8] / 8;
  }
  // The valley floor: the low quarter of the ground about you (or where you
  // stand, if lower).
  _ringH.sort();
  P.floor = Math.max(SEA_LEVEL, Math.min(g, (_ringH[0] + _ringH[1] + _ringH[2] + _ringH[3]) / 4));
  // Upland: height and the hills about you.
  P.upland = THREE.MathUtils.smoothstep(Math.max(g, ring), 90, 330);
  // Lee: ground upwind standing well above you.
  let upwind = -Infinity;
  for (const d of [700, 1400, 2200, 3000]) upwind = Math.max(upwind, heightAt(x - d, z + d * 0.15));
  P.lee = THREE.MathUtils.smoothstep(upwind - g, 60, 220) * (1 - P.upland * 0.6);
  P.coast = THREE.MathUtils.smoothstep(coastU(x, z), -1200, -100);
  P.hour = date.getHours() + date.getMinutes() / 60;
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.045);
  elapsed += dt;

  // Day / night follows the device's actual local wall clock and date at 1:1 speed.
  // Reading Date each frame also handles background tabs, timezone changes and DST.
  const localNow = new Date();
  const mins = localNow.getHours() * 60 + localNow.getMinutes();
  if ((placeTimer -= dt) <= 0) { placeTimer = 0.5; surveyPlace(camera.position.x, camera.position.z, localNow); }
  else weatherPlace.hour = localNow.getHours() + localNow.getMinutes() / 60;
  const wx = weather.update(localNow, dt, camera.position.y, weatherPlace);
  seasons.setFreshSnow(wx.freshSnowLine);
  const atmo = atmosphere.update(localNow, camera.position, wx);
  const daylight = atmo.daylight;

  sun.color.copy(atmo.keyColour);
  sun.intensity = atmo.keyIntensity;
  hemi.color.copy(atmo.ambientSky);
  hemi.groundColor.copy(atmo.ambientGround);
  hemi.intensity = atmo.ambientIntensity;
  // Gentle eye adaptation: the eye opens up at night so moonlit land stays readable.
  // In a cave the eye opens up a little (the mouth then glares by day).
  const exposureTarget = atmo.exposure * (1 + 1.4 * caves.state.enclosure * daylight);
  renderer.toneMappingExposure = elapsed < 0.5 ? exposureTarget
    : renderer.toneMappingExposure + (exposureTarget - renderer.toneMappingExposure) * Math.min(1, dt * 0.8);
  scene.background.copy(atmosphere.uniforms.uHorizon.value);
  scene.fog.color.copy(atmosphere.uniforms.uHorizon.value);

  // Clouds pick up the sun's colour at dawn and dusk and sink into blue-grey at night.
  cloudMaterial.color.copy(atmosphere.uniforms.uHorizon.value).lerp(atmo.sunColour, (0.35 + 0.25 * daylight) * (1 - atmo.night))
    .multiplyScalar(0.55 + 0.75 * daylight + 0.6 * atmo.night * atmo.moonIllumination);
  // These sprite clouds are fair-weather cumulus; the sky dome draws the deck
  // that thickens into overcast, so the sprites fade out as it closes.
  cloudMaterial.opacity = (0.35 + daylight * 0.3) * THREE.MathUtils.smoothstep(wx.cover, 0.05, 0.25) * (1 - THREE.MathUtils.smoothstep(wx.cover, 0.6, 0.9)) * (1 - wx.mist);
  _rainLight.copy(hemi.color).multiplyScalar(0.35 * hemi.intensity * (0.12 + 0.88 * daylight)).add(_rainTmp.copy(sun.color).multiplyScalar(0.12 * sun.intensity));
  const underCover = caves.inCave ? 1 - THREE.MathUtils.smoothstep(caves.state.s, 0.5, 3) : 1;
  rain.update(elapsed, camera, wx.liquid * underCover, wx.wind, _rainLight);
  snowfall.update(elapsed, camera, wx.snow * underCover, wx.wind, _rainLight, innerHeight);
  if (fallSpray) fallSpray.update(elapsed, camera, wx.wind, _rainLight, innerHeight);

  // Movement
  const panelOpen = uiOpen();
  let mx = panelOpen ? 0 : (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + jx;
  let mz = panelOpen ? 0 : (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - jy;
  let len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }

  const wantsSprint = (keys.ShiftLeft || keys.ShiftRight) && len > 0.1 && stamina > 0.05;
  if (wantsSprint) {
    stamina = Math.max(0, stamina - dt * 0.18);
    sprinting = true;
  } else {
    stamina = Math.min(1, stamina + dt * 0.12 * survivalState.staminaRegen);
    sprinting = false;
  }

  // Smoothed walking: velocity eases toward the input rather than snapping, the
  // body slows climbing steep ground and wading, and is a little lighter downhill.
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const wishX = fx * mz + rx * mx, wishZ = fz * mz + rz * mx;
  const wishLen = Math.hypot(wishX, wishZ);
  let terrainFactor = 1;
  if (wishLen > 0.01) {
    const ahead = heightAt(x + wishX / wishLen * 1.5, z + wishZ / wishLen * 1.5);
    const grade = (ahead - heightAt(x, z)) / 1.5;
    terrainFactor = grade > 0 ? 1 - THREE.MathUtils.clamp(grade * 1.2, 0, 0.55) : 1 + THREE.MathUtils.clamp(-grade * 0.3, 0, 0.1);
  }
  // Water: wade through the shallows; out of your depth you swim, slowly,
  // with your head above the surface.
  const inCave = caves.inCave;
  if (inCave) terrainFactor = 1;
  const waterSurface = inCave ? -Infinity : waterSurfaceAt(x, z);
  const waterDepth = waterSurface - heightAt(x, z);
  const wading = waterDepth > 0.05;
  const swimming = waterDepth > 1.35;
  if (swimming) terrainFactor = 0.42;
  else if (wading) terrainFactor *= 0.55;
  const topSpeed = (sprinting ? 11.5 : 5.8) * (0.85 + stamina * 0.15) * terrainFactor;
  const accel = onGround ? (wishLen > 0.01 ? 9 : 12) : 1.5;
  const blend = 1 - Math.exp(-accel * dt);
  moveVX += (wishX * topSpeed - moveVX) * blend;
  moveVZ += (wishZ * topSpeed - moveVZ) * blend;
  const groundSpeed = Math.hypot(moveVX, moveVZ);

  // River current: it tugs at your legs when wading and carries you when
  // swimming (strongest mid-stream and over rapids).
  let flowX = 0, flowZ = 0;
  if (wading) {
    const rw = rivers.waterAt(x, z);
    if (rw) {
      const k = swimming ? 1.0 : 0.6 * THREE.MathUtils.smoothstep(waterDepth, 0.15, 1.2);
      flowX = rw.vx * k; flowZ = rw.vz * k;
    }
  }
  riverPull += (Math.hypot(flowX, flowZ) - riverPull) * Math.min(1, dt * 2);
  let nx = THREE.MathUtils.clamp(x + (moveVX + flowX) * dt, -5800, 5800);
  let nz = THREE.MathUtils.clamp(z + (moveVZ + flowZ) * dt, -5800, 5800);

  let tx = nx, tz = nz;
  for (let pass = 0; pass < (inCave ? 0 : 3); pass++) {
    const gx = Math.floor(tx / CELL), gz = Math.floor(tz / CELL);
    for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
      const near = collisionGrid.get((gx + ix) + ',' + (gz + iz));
      if (!near) continue;
      for (const ob of near) {
        const dx = tx - ob.x, dz = tz - ob.z;
        const min = ob.r + 0.65;
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min) {
          const d = Math.sqrt(d2) || 0.001;
          const push = (min - d) / d;
          tx += dx * push;
          tz += dz * push;
        }
      }
    }
  }
  x = THREE.MathUtils.clamp(tx, -5800, 5800);
  z = THREE.MathUtils.clamp(tz, -5800, 5800);
  // Caves: walk in through a mouth, stay between the walls (caves.js).
  const terrainY = heightAt(x, z);
  const caveStep = caves.step(x, z, bodyY - 1.72, terrainY);
  x = caveStep.x; z = caveStep.z;
  const groundY = caveStep.floor ?? terrainY;

  const floor = swimming ? waterSurface + 0.38 + Math.sin(elapsed * 1.6) * 0.04 : groundY + 1.72;
  if (keys.Space && onGround && !wading) { vy = 6.8; onGround = false; }
  vy -= 18.5 * dt;
  bodyY += vy * dt;
  // Walking off a small rise keeps you grounded instead of launching you.
  if (onGround && bodyY > floor && bodyY - floor < 0.35 && vy <= 0) bodyY = floor;
  // ?debug: window.__explorer.flyHeight = metres holds the camera above the ground.
  if (window.__explorer && window.__explorer.flyHeight) { bodyY = floor + window.__explorer.flyHeight; vy = 0; }
  if (caveStep.ceiling !== undefined && bodyY > caveStep.ceiling) { bodyY = Math.max(floor, caveStep.ceiling); vy = Math.min(vy, 0); }
  if (bodyY < floor) {
    if (!onGround && vy < -4) landingDip = Math.min(0.22, -vy * 0.022);
    bodyY = floor; vy = 0; onGround = true;
  } else if (bodyY > floor + 0.35) {
    onGround = false;
  }

  const moving = groundSpeed > 0.4 && onGround;
  // Inside a cave: out of the rain and wind; firelight carries as at night.
  const caveEnclosure = caves.state.enclosure;
  survivalState = survival.update(dt, {
    camera, elapsed, daylight, night: Math.max(atmo.night, caveEnclosure), rain: wx.rain * (1 - caveEnclosure), wind: wx.wind * (1 - caveEnclosure), mist: wx.mist, wading,
    altitude: THREE.MathUtils.clamp((groundY - 40) / 220, 0, 1) * (1 - caveEnclosure), blocked: panelOpen || !locked,
    winter: Math.min(1, seasons.state.winter + 0.4 * wx.snowShare) * (1 - 0.6 * caveEnclosure)
  });
  anomalies.update(dt, {
    camera, elapsed, daylight, night: atmo.night, cover: wx.cover, torchOn, torchAngle: torch.angle,
    cave: caves.inCave ? { id: caves.state.cave.id, s: caves.state.s, length: caves.state.cave.length } : null,
    player: { x, z, vx: moveVX, vz: moveVZ, speed: groundSpeed }
  });
  shoggoth.update(dt, {
    camera, now: localNow, elapsed, daylight, night: atmo.night, moon: atmo.moonIllumination,
    player: { x, z }, yaw, audio: audioSystem, journal, inCave: caves.inCave,
    fog: atmosphere.uniforms.uFogDensity.value, viewHeight: innerHeight
  });
  // The river is heard further off where it is wide, and white water carries.
  const nearBank = rivers.bankAt(x, z);
  const riverLoud = nearBank ? Math.min(1, 0.5 + 0.5 * nearBank.width / 26 + 0.6 * nearBank.rapid) : 0;
  const riverProximity = nearBank ? (1 - THREE.MathUtils.smoothstep(nearBank.e, 2, 165)) * riverLoud : 0;
  const rapidsNear = nearBank ? nearBank.rapid * (1 - THREE.MathUtils.smoothstep(nearBank.e, 1, 70)) : 0;
  const coastProximity = THREE.MathUtils.smoothstep(coastU(x, z), -750, 150);
  const currentHeight = groundY;
  audioTreeTimer -= dt;
  if (audioTreeTimer <= 0) {
    audioTreeTimer = 0.5;
    audioTrees = THREE.MathUtils.clamp(forestDensity(x, z) * 1.3, 0, 1);
    audioLake = lakeShoreCloseness(x, z);
    let marsh = 0;
    for (const [ox, oz] of [[0, 0], [60, 0], [-60, 0], [0, 60], [0, -60]]) if (biomeAt(x + ox, z + oz) === 'wetlands') marsh += 0.2;
    audioWetland = marsh;
  }
  fairy.update(dt, {
    camera, elapsed, player: { x, z }, night: atmo.night, rain: wx.rain, wind: wx.wind, mist: wx.mist, inCave: caveEnclosure > 0.3
  });
  nightlife.update(dt, {
    camera, elapsed, date: localNow, night: atmo.night, cover: wx.cover, rain: wx.rain, wind: wx.wind,
    altitude: THREE.MathUtils.clamp((currentHeight - 60) / 160, 0, 1)
  });
  audioSystem.update({
    dt, daylight,
    dawn: atmo.phaseName === 'DAWN' || atmo.phaseName === 'FIRST LIGHT' ? 1
      : atmo.phaseName === 'MORNING' ? THREE.MathUtils.clamp(1 - (atmo.sunElevation - 0.14) / 0.25, 0, 1) : 0,
    river: riverProximity, rapids: Math.max(rapidsNear, fallSpray ? fallSpray.roarAt(x, z) : 0), coast: coastProximity, trees: audioTrees,
    altitude: THREE.MathUtils.clamp((currentHeight + 5) / 220, 0, 1),
    rain: wx.liquid, wind: wx.wind, fire: survivalState.fireSound,
    lake: audioLake, wetland: audioWetland, cave: caveEnclosure, hush: Math.max(shoggoth.hush, wx.snow * 0.8),
    season: [0.05, 0.1, 0.35, 0.7, 1, 1, 1, 0.9, 0.6, 0.3, 0.1, 0.05][Math.min(11, Math.floor(seasons.state.day / 30.5))]
  });
  // Head-bob follows distance walked (one cycle per two steps), with a gentle
  // sway, a dip on landing, and a slightly wider view while running.
  // Step cadence: about two steps a second walking and three running,
  // whatever the (game-scaled) speed. Each half cycle of the bob is a step.
  const stepsPerSecond = groundSpeed > 0.4 ? 1.55 + Math.min(1, groundSpeed / 11.5) * 1.35 : 0;
  stridePhase += stepsPerSecond * Math.PI * dt;
  const bobAmount = moving ? THREE.MathUtils.clamp(groundSpeed / 11.5, 0, 1) : 0;
  bobWeight += (bobAmount - bobWeight) * Math.min(1, dt * 6);
  const bob = Math.abs(Math.sin(stridePhase)) * 0.055 * bobWeight - 0.02 * bobWeight;
  const sway = Math.sin(stridePhase) * 0.02 * bobWeight;
  landingDip *= Math.exp(-dt * 7);
  camera.position.set(x + Math.cos(yaw) * sway, bodyY + bob - landingDip + shoggoth.shake.y, z - Math.sin(yaw) * sway);

  camera.rotation.order = 'YXZ';
  // Shivering when very cold: a small, fast tremor.
  const shiver = survivalState.shiver * 0.0035;
  camera.rotation.set(pitch + Math.sin(elapsed * 31) * shiver + shoggoth.shake.pitch, yaw + Math.sin(elapsed * 27 + 1) * shiver + shoggoth.shake.yaw, Math.sin(stridePhase) * 0.004 * bobWeight);
  const targetFov = BASE_FOV + (sprinting && moving ? 5 : 0);
  if (Math.abs(camera.fov - targetFov) > 0.01) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 4);
    camera.updateProjectionMatrix();
  }

  if (torchOn) {
    camera.getWorldDirection(_torchDirection);
    torch.position.copy(camera.position);
    torch.intensity = 145 * anomalies.torchDim;
    torchTarget.position.copy(camera.position).addScaledVector(_torchDirection, 32);
  }

  updateKeyLight(atmo.keyDir);

  updateChunkVisibility(distanceChunks, camera.position);
  updateChunkVisibility(fieldsAndFells.chunks, camera.position);
  fieldsAndFells.update(localNow, camera);
  skylife.update(dt, {
    elapsed, player: { x, z }, camera, date: localNow, sunElevation: atmo.sunElevation, weather: wx, audio: audioSystem, journal,
    hush: shoggoth.hush, inCave: caves.inCave, speed: groundSpeed, grounded: onGround && !(window.__explorer && window.__explorer.flyHeight)
  });
  updateWildlife(wildlife, elapsed, dt, x, z, heightAt, { viewYaw: yaw, playerSpeed: groundSpeed, date: localNow, seasonDay: seasons.state.day, sunElevation: atmo.sunElevation, audio: audioSystem, journal });
  tracks.update(dt, { player: { x, z }, camera, date: localNow, journal, snowLine: seasons.state.snowLine, wetness: wx.wetness, snowing: wx.snow, grounded: onGround && !caves.inCave && !(window.__explorer && window.__explorer.flyHeight) });
  journal.update(dt, { camera, player: { x, z }, wildlife, anomalies, nightlife, torchOn });
  natureNotes(dt, x, z);
  if (wx.snow > 0.25 && !caves.inCave) {
    const winterYear = localNow.getMonth() < 6 ? localNow.getFullYear() - 1 : localNow.getFullYear();
    journal.record('snowfall:' + winterYear, 'sky', 'Snow', 'Snow coming down, big soft flakes drifting sideways in the wind. Everything has gone quiet: no birds, no wind in the grass, only the hiss of it settling.', x, z);
  }
  ruins.update(dt, { camera, player: { x, z }, date: localNow, atmo, journal, anomalies, torchOn, debugEvent: window.__explorer && window.__explorer.ruinsEvent });
  if (atmosphere.state.aurora > 0.25 && !caves.inCave) {
    const nk = localNow.getFullYear() + '-' + (localNow.getMonth() + 1) + '-' + (localNow.getDate() - (localNow.getHours() < 12 ? 1 : 0));
    if (!journal.has('aurora-first')) {
      journal.mark('aurora-first');
      journal.record('aurora:' + nk, 'sky', 'The northern lights', 'Green light in the north, low over the hills at first, then hanging in folds like curtains, with rays running up them into red. It brightened and faded and brightened again for an hour. Utterly silent.', x, z, ['TONIGHT', 'The northern lights', 'Look north']);
    } else journal.record('aurora:' + nk, 'sky', 'Northern lights again', 'The aurora again tonight, green curtains in the north.', x, z);
  }
  // Caves: a word about the dark, and the deep chamber in the journal.
  if (caves.inCave) {
    const cave = caves.state.cave;
    if (caves.state.s > 9 && !torchOn && !caveTorchHinted) { caveTorchHinted = true; survival.say('It is dark in here. F for your torch.', 3.5); }
    if (caves.state.s > cave.length - 16) {
      const name = journal.placeName('cave' + cave.id) || 'The cave';
      journal.record('cave-end-' + cave.id, 'place', name + ' · the deep chamber', CAVE_PAINTING_NOTES[cave.id % CAVE_PAINTING_NOTES.length], x, z, ['THE DEEP CHAMBER', name, 'Paintings on the wall']);
    }
  } else caveTorchHinted = false;

  waterMat.uniforms.uTime.value = elapsed;
  waterMat.uniforms.uDaylight.value = daylight;
  oceanMat.uniforms.uTime.value = elapsed;
  oceanMat.uniforms.uDaylight.value = daylight;
  // Sea sparkle on warm nights, commonest in late summer; foxfire in the
  // woods on dark nights, most in damp autumn.
  {
    const month = localNow.getMonth();
    const warm = [0, 0, 0, 0, 0.1, 0.25, 0.45, 0.55, 0.4, 0.15, 0, 0][month];
    const tonight = seaGlowParam !== null ? +seaGlowParam : (nightDraw(localNow, 7) < warm ? 0.6 + 0.4 * nightDraw(localNow, 8) : 0);
    seaGlow += (tonight * THREE.MathUtils.smoothstep(atmo.night, 0.5, 0.9) - seaGlow) * Math.min(1, dt * 0.3);
    oceanMat.uniforms.uSeaGlow.value = seaGlow;
    if (seaGlow > 0.3 && Math.abs(x) < 6000 && coastU(x, z) > -250) journal.record('seaglow:' + localNow.getFullYear(), 'sky', 'The sea on fire', 'Every wave that breaks on the shore lights up blue, a cold electric blue that runs along the line of surf and dies away, and the wet sand sparkles where the water draws back. Something alive in the water, millions of them.', x, z, ['TONIGHT', 'The sea is glowing']);
    const autumn = [0.2, 0.15, 0.15, 0.2, 0.25, 0.3, 0.35, 0.45, 0.8, 1, 0.9, 0.4][month];
    woodFloor.foxfire.value = THREE.MathUtils.smoothstep(atmo.night, 0.5, 0.9) * autumn * (0.6 + 0.4 * (wx.wetness || 0)) * 2.2;
    if (woodFloor.foxfire.value > 0.6 && woodAt(x, z) > 0.5 && woodFloor.logs.some(l => Math.abs(l.x - x) < 25 && Math.abs(l.z - z) < 25)) journal.record('foxfire:' + localNow.getFullYear(), 'wildlife', 'Foxfire', 'An old fallen trunk in the wood is glowing: a cold, faint green light in the rotten wood along its underside, too dim to read by. The fungus in it does that, I think. It does not look like anything alive.', x, z);
  }

  for (const cloud of clouds) {
    cloud.position.x += cloud.userData.drift * dt;
    if (cloud.position.x > 5700) cloud.position.x = -5700;
  }

  detailTerrain.update(camera.position);
  grassField.update(elapsed, camera.position);
  updateFoliageWind(elapsed);
  updateSeasons(dt);
  updateGrownWind(elapsed);
  updateBiomeWind(elapsed, biomeAssets.swayMaterials);
  for (const m of grassMats) if (m.userData.grassShader) m.userData.grassShader.uniforms.uGrassTime.value = elapsed;

  if (elapsed - lastPlayerSave > 0.75) {
    savePlayerPosition();
    lastPlayerSave = elapsed;
  }

  // HUD text only touches the DOM when it actually changes.
  setHudText(hud.coords, 'X ' + Math.round(x) + ' · Y ' + Math.round(currentHeight) + ' · Z ' + Math.round(z));
  setHudText(hud.clock, String(localNow.getHours()).padStart(2, '0') + ':' + String(localNow.getMinutes()).padStart(2, '0'));
  setHudText(hud.weather, atmo.phaseName + ' · ' + wx.label);

  // yaw increases when turning left (anticlockwise from above), bearings increase clockwise.
  const heading = (((-yaw) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) * 180 / Math.PI;
  hud.compass.style.transform = 'translate3d(' + (-heading * 2.4).toFixed(1) + 'px,0,0)';
  fieldMap.updateCompass(compassBox, x, z, heading, 2.4);

  if (sprinting || stamina < 0.98) {
    hud.stamina.style.opacity = '1';
    hud.stamFill.style.width = (stamina * 100).toFixed(1) + '%';
  } else if (hud.stamina.style.opacity !== '0') {
    hud.stamina.style.opacity = '0';
  }

  if (hintTimer > 0) {
    hintTimer -= dt;
    if (hintTimer <= 0) hud.hint.style.opacity = '0';
  }

  // The map covers the whole screen, so there is nothing to draw behind it.
  if (!fieldMap.isOpen) {
    if (post && !(window.__explorer && window.__explorer.postOff)) {
      postLight.shafts = THREE.MathUtils.smoothstep(atmo.sunElevation, -0.02, 0.06) * (1 - THREE.MathUtils.smoothstep(atmo.sunElevation, 0.35, 0.7))
        * (1 - wx.cover * 0.85) * (1 - wx.mist) * (1 - caveEnclosure);
      postLight.warm = THREE.MathUtils.smoothstep(atmo.sunElevation, -0.05, 0.03) * (1 - THREE.MathUtils.smoothstep(atmo.sunElevation, 0.1, 0.3)) * (1 - wx.cover * 0.7);
      post.render(scene, camera, postLight);
    } else renderer.render(scene, camera);
  }
}

// The Shoggoth (shoggoth.js). Made last, so it takes nothing from the world's
// seeded random sequence; where it is follows from the clock alone.
const shoggoth = createShoggoth(THREE, { scene, heightAt, analyticHeight, isMobile, latitude: 47 });
// Falling snow (rain.js), made here for the same reason.
const snowfall = createSnow(THREE, { scene, isMobile });
// Both get the same aerial perspective as everything else.
atmosphere.attachScene(shoggoth.root);
atmosphere.attachScene(shoggoth.world);
if (window.__explorer) window.__explorer.shoggoth = shoggoth;
// Tors, field walls and hedges, gorse and rushes, ponds (countryside.js): also
// made last, with their own seeded randomness.
const fieldsAndFells = createCountryside(THREE, {
  scene, plan: countryside, heightAt, biomeAt, riverDistanceAt, standsAt, coastU, addCollider, isMobile, seasons,
  nearLake: (x, z) => !!landform.nearLake(x, z, 1.3),
  avoid: [...landmarkSites.map(s => ({ x: s.x, z: s.z, r: 40 })), ...caveSites.map(s => ({ x: s.x, z: s.z, r: 35 })), ...ruins.places.map(s => ({ x: s.x, z: s.z, r: 45 }))],
  waterMaterial: oceanMat,
  frond: (() => { const m = woodFloor.meshes.find(k => k.material === woodFloor.frondMat); return m && { geometry: m.geometry, material: woodFloor.frondMat }; })(),
  chunk: group => chunkInstancedMeshes(THREE, group, { cellSize: 700 })
});
atmosphere.attachScene(fieldsAndFells.group);
pondsLive = true;
if (window.__explorer) window.__explorer.countryside = fieldsAndFells;
// Buzzards, flocks flushed from the grass, and starlings at dusk (skylife.js).
const starlingRoosts = landform.lakes.map(L => ({ x: L.x, z: L.z }));
for (let rz = -5600; rz <= 5600; rz += 400) for (let rx = -5600; rx <= 4400; rx += 400) {
  if (biomeAt(rx, rz) === 'wetlands' && !starlingRoosts.some(r => Math.hypot(r.x - rx, r.z - rz) < 1500)) starlingRoosts.push({ x: rx, z: rz });
}
const skylife = createSkylife(THREE, {
  scene, heightAt, biomeAt, standsAt, isMobile, tors: fieldsAndFells.tors, roosts: starlingRoosts,
  isWater: (wx, wz) => waterSurfaceAt(wx, wz) > -Infinity
});
atmosphere.attachScene(skylife.group);
if (window.__explorer) Object.assign(window.__explorer, { skylife, atmosphere });
// Bare rock for the terrain shader (made here, last, to keep the seeded layout).
groundRock.value = makeRockTexture(THREE, isMobile ? 256 : 512);
// The land's own shading (ground-textures.js): skylines in eight directions
// for the long shadows hills cast at low sun, and open sky for the ambient
// light in valleys. Shared by every lit material (atmosphere.js).
{
  const N = SEG + 1, t0 = performance.now();
  const baked = bakeHorizons(terrainHeights, N, TERRAIN_STEP);
  const tex = (data, format) => {
    const t = new THREE.DataTexture(data, N, N, format);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.colorSpace = THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const U = atmosphere.uniforms;
  U.uHorizonA.value = tex(baked.horizonA, THREE.RGBAFormat);
  U.uHorizonB.value = tex(baked.horizonB, THREE.RGBAFormat);
  U.uHorizonAO.value = tex(baked.ao, THREE.RedFormat);
  // Texel centres sit on the grid's vertices.
  U.uHorizonMap.value.set(SEG / (SIZE * N), SEG / (SIZE * N), (SEG / 2 + 0.5) / N, (SEG / 2 + 0.5) / N);
  U.uHorizonOn.value = 1;
  console.info('Terrain lighting baked in', Math.round(performance.now() - t0), 'ms');
}
// Spray at the foot of every waterfall (falls.js).
const fallSpray = createFalls(THREE, { scene, falls: rivers.falls });
if (window.__explorer) Object.assign(window.__explorer, { fallSpray, fallSites });
// Bloom, light shafts, tone curve and grade (post.js); made last like the rest.
const post = postOn ? createPost(THREE, renderer, { isMobile }) : null;
// Fairy rings and wisps (fairy.js).
const fairy = createFairyRings(THREE, {
  scene, rings: fairySites, heightAt, isMobile, audio: audioSystem,
  surfaceAt: (ax, az) => Math.max(heightAt(ax, az), waterSurfaceAt(ax, az)),
  bogAt: (ax, az) => {
    const b = biomeAt(ax, az);
    const wet = waterSurfaceAt(ax, az) > renderedHeight(ax, az) - 0.3 ? 1 : 0;
    return Math.max(wet * 0.9, b === 'wetlands' ? 0.8 : 0, riverDistanceAt(ax, az) < 60 ? 0.35 : 0, b === 'heath' ? 0.15 : 0);
  },
  onTravel(at, nyaw, to, from) {
    x = at.x; z = at.z; yaw = nyaw; pitch = -0.12; bodyY = heightAt(x, z) + 1.72; vy = 0;
    moveVX = moveVZ = 0;
    const first = journal.record('ring-travel', 'strange', 'The fairy road', 'I stepped into ' + from.name + '. The little lights came round me, close, faster and faster, and everything went white and green and humming. When it cleared I was standing beside another ring, somewhere else entirely. Same night. My boots are dry.', at.x, at.z);
    journal.record('ring-arrive-' + to.id, 'strange', 'Carried to ' + to.name, 'The ring at ' + from.name + ' brought me here, to ' + to.name + '.', at.x, at.z);
    if (!first) journal.banner('CARRIED TO', to.name, 'By the fairy road');
    else journal.banner('THE FAIRY ROAD', to.name, 'Carried by the wisps');
    savePlayerPosition();
  },
  onEvent(what, ring) {
    if (what === 'guide') journal.record('wisp-guide', 'strange', 'A light ahead', 'A pale light hanging low over the ground ahead of me, steady, not a torch. When I walked towards it, it went out, and came on again further off. It wants me to follow.', x, z);
  }
});
if (window.__explorer) Object.assign(window.__explorer, { fairy, woodFloorLogs: woodFloor.logs, foxfire: woodFloor.foxfire });
// ?aurora=1 (or 1.5 for a storm overhead) shows the northern lights tonight.
{ const a = new URLSearchParams(location.search).get('aurora'); if (a !== null) atmosphere.setAurora(parseFloat(a)); }
// A draw (0–1) for each night, noon to noon, the same for everyone.
function nightDraw(date, salt) {
  const day = Math.floor((date.getTime() / 3600000 - date.getTimezoneOffset() / 60 - 12) / 24);
  let h = Math.imul(day ^ 0x2545f491, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}
const seaGlowParam = new URLSearchParams(location.search).get('seaglow');
let seaGlow = 0;
const postLight = { sunDir: atmosphere.state.sunDir, sunColour: atmosphere.state.sunColour, shafts: 0, warm: 0 };
if (window.__explorer) window.__explorer.post = post;

animate();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio, pixelRatioCap));
  renderer.setSize(innerWidth, innerHeight);
  if (post) post.setSize();
});
