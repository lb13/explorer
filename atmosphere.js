// Atmosphere for Explorer: a physically-placed sun and moon, a gradient sky dome,
// and an aerial-perspective fog shared by every material in the scene.
//
// The sky and the fog use the same scattering function, so distant ridges melt
// into the horizon colour instead of sitting against it as flat silhouettes.

const DEG = Math.PI / 180;

// GLSL shared by the sky dome, the patched fog chunks and the water shaders.
export const ATMOSPHERE_GLSL = /* glsl */`
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform vec3 uMoonGlow;
uniform float uFogDensity;
uniform float uFogFalloff;
uniform float uFogBase;
uniform float uPoolDensity;
uniform float uPoolBase;
uniform float uPoolFalloff;
uniform float uWetness;

// Colour of the air looking along dir: horizon haze plus forward scattering
// around the sun (broad warm lobe + tight halo) and a faint moon halo.
vec3 atmoScatter(vec3 dir) {
  float mu = max(dot(dir, uSunDir), 0.0);
  float mm = max(dot(dir, uMoonDir), 0.0);
  return uHorizon
    + uGlow * (pow(mu, 4.0) * 0.5 + pow(mu, 32.0) * 0.55)
    + uMoonGlow * pow(mm, 28.0);
}

// Exponential height fog integrated along the view ray (after Inigo Quilez):
// valleys collect haze while ridgelines stay comparatively clear.
// Mean density along the ray of a layer thinning by exp(-k·height) above base.
float atmoLayer(float h0, float dy, float k) {
  float camTerm = exp(clamp(-h0 * k, -60.0, 30.0));
  float x = clamp(-dy * k, -60.0, 30.0);
  float slope = abs(x) > 1e-4 ? (exp(x) - 1.0) / x : 1.0;
  return camTerm * slope;
}
float atmoFogAmount(vec3 rayOffset) {
  float dist = length(rayOffset);
  float dy = rayOffset.y;
  float optical = uFogDensity * dist * (atmoLayer(cameraPosition.y - uFogBase, dy, uFogFalloff) * 0.75 + 0.25);
  // Mist pooled in the valleys (and cloud lying on the hills): a dense layer
  // with a sharp top, so you can stand above it and look down on it.
  if (uPoolDensity > 0.0) optical += uPoolDensity * dist * min(atmoLayer(cameraPosition.y - uPoolBase, dy, uPoolFalloff), 40.0);
  return 1.0 - exp(-optical);
}
`;

// Cloud-deck noise shared by the sky dome and the stars (so stars hide
// behind the same clouds). Needs uCloudCover / uCloudOffset declared first.
const CLOUD_GLSL = /* glsl */`
float cHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float cNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(cHash(i), cHash(i + vec2(1.0, 0.0)), u.x), mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float cFbmN(vec2 p, const int octaves) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { if (i >= octaves) break; s += a * cNoise(p); p = p * 2.07 + vec2(17.1, 9.3); a *= 0.5; }
  return s;
}
float cFbm(vec2 p) { return cFbmN(p, CLOUD_OCTAVES); }
// The deck is a layer 1500 m up, fixed to the world (so the clouds overhead
// are the ones whose shadows cross the land), on a shell curved down toward
// the horizon so it ends some 13 km away rather than at infinity.
const float CLOUD_BASE = 1500.0;
const float CLOUD_CURVE = 60000.0;
float cloudRayDist(float h, float alt) {
  float r0 = CLOUD_CURVE + clamp(cameraPosition.y, 0.0, alt - 50.0), r1 = CLOUD_CURVE + alt;
  return -r0 * h + sqrt(r0 * r0 * h * h + r1 * r1 - r0 * r0);
}
// Coverage (0..1) of the cloud deck looking along dir (h = dir.y > 0).
float cloudDensity(vec3 dir, float h, out vec2 cp, out float n, out float thr) {
  float t = cloudRayDist(h, CLOUD_BASE);
  cp = (cameraPosition.xz + dir.xz * t) / CLOUD_BASE * 1.1 + uCloudOffset;
  // Fewer octaves far off, where they would only shimmer.
  n = cFbmN(cp, CLOUD_OCTAVES - int(clamp(t / 4500.0, 0.0, 2.0)));
  thr = mix(0.74, 0.2, uCloudCover);
  float dens = smoothstep(thr, thr + 0.12, n);
  return max(dens, smoothstep(0.82, 1.0, uCloudCover) * 0.96);
}
`;

// Shadows of the cloud deck on the land: the deck is taken as a layer 1500 m
// up, fixed to the world and drifting with the wind (the same noise and
// offset as the clouds in the sky). Sunlit gaps and shadows sweep the hills.
const CLOUD_SHADOW_GLSL = /* glsl */`
uniform float uCloudShadow;
uniform float uCloudCover;
uniform vec2 uCloudOffset;
float shHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float shNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(shHash(i), shHash(i + vec2(1.0, 0.0)), u.x), mix(shHash(i + vec2(0.0, 1.0)), shHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// The land's own shading (baked in main.js from the terrain): for each
// point, the elevation of the skyline in eight compass directions (two
// textures), and how much of the sky its surroundings leave open (AO).
uniform sampler2D uHorizonA;
uniform sampler2D uHorizonB;
uniform sampler2D uHorizonAO;
uniform float uHorizonOn;
uniform vec4 uHorizonMap;   // uv = xz * map.xy + map.zw
float atmoHorizonShade(vec3 p, vec3 dirW) {
  if (uHorizonOn < 0.5) return 1.0;
  vec2 uv = p.xz * uHorizonMap.xy + uHorizonMap.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 1.0;
  vec4 a = texture2D(uHorizonA, uv), b = texture2D(uHorizonB, uv);
  float h[8] = float[8](a.r, a.g, a.b, a.a, b.r, b.g, b.b, b.a);
  float f = mod(atan(dirW.z, dirW.x) / 6.2831853 * 8.0 + 8.0, 8.0);
  int i0 = int(floor(f)) % 8;
  float hz = mix(h[i0], h[(i0 + 1) % 8], fract(f)) * 1.5707963;
  float el = asin(clamp(dirW.y, -1.0, 1.0));
  // A soft edge: the sun is half a degree across, and the skyline is
  // only known to a few metres.
  return smoothstep(hz - 0.02, hz + 0.035, el);
}
float atmoTerrainAO(vec3 p) {
  if (uHorizonOn < 0.5) return 1.0;
  vec2 uv = p.xz * uHorizonMap.xy + uHorizonMap.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 1.0;
  return texture2D(uHorizonAO, uv).r;
}
float atmoCloudShade(vec3 p) {
  if (uCloudShadow < 0.001) return 1.0;
  vec2 q = p.xz + uSunDir.xz / max(uSunDir.y, 0.2) * (1500.0 - p.y);
  vec2 cp = q / 1500.0 * 1.1 + uCloudOffset;
  float n = 0.5 * shNoise(cp);
  cp = cp * 2.07 + vec2(17.1, 9.3); n += 0.25 * shNoise(cp);
  cp = cp * 2.07 + vec2(17.1, 9.3); n += 0.125 * shNoise(cp);
  cp = cp * 2.07 + vec2(17.1, 9.3); n += 0.0625 * shNoise(cp);
  float thr = mix(0.74, 0.2, uCloudCover);
  return 1.0 - uCloudShadow * smoothstep(thr - 0.02, thr + 0.12, n);
}
`;

function patchFogChunks(THREE) {
  const C = THREE.ShaderChunk;
  if (C.fog_fragment.includes('atmoScatter')) return;
  // uWind (0 calm … 1 gale) is declared for every vertex shader so wind code
  // in grass, trees and plants can scale its sway with the weather.
  C.fog_pars_vertex = `uniform float uWind;\n#ifdef USE_FOG\n  varying vec3 vFogRay;\n#endif`;
  // World-space offset from camera: transpose(mat3(viewMatrix)) * viewPos.
  C.fog_vertex = `#ifdef USE_FOG\n  vFogRay = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;\n#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG\n  varying vec3 vFogRay;\n${ATMOSPHERE_GLSL}\n${CLOUD_SHADOW_GLSL}\n#endif`;
  // Cloud shadows: dim the sun (the key light) under the clouds. Materials
  // without the atmosphere attached have uCloudShadow = 0 and are untouched.
  C.lights_fragment_begin = C.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );',
    'getDirectionalLightInfo( directionalLight, directLight );\n\t\t#ifdef USE_FOG\n\t\tdirectLight.color *= atmoCloudShade(cameraPosition + vFogRay) * atmoHorizonShade(cameraPosition + vFogRay, normalize((vec4(directLight.direction, 0.0) * viewMatrix).xyz));\n\t\t#endif');
  // Sky light is shut out where the land closes in (valley floors, gullies).
  C.lights_fragment_end = '#if defined( RE_IndirectDiffuse ) && defined( USE_FOG )\n\tirradiance *= atmoTerrainAO(cameraPosition + vFogRay);\n#endif\n' + C.lights_fragment_end;
  C.fog_fragment = `#ifdef USE_FOG
  float atmoFog = atmoFogAmount(vFogRay);
  vec3 atmoCol = atmoScatter(normalize(vFogRay));
  // three.js fogs after tone mapping. Drawn into post.js's buffer the colour
  // is still linear; drawn straight to the screen, take the haze to display
  // values too so it meets the sky.
  #ifdef TONE_MAPPING
  atmoCol = toneMapping(atmoCol);
  #endif
  atmoCol = linearToOutputTexel(vec4(atmoCol, 1.0)).rgb;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, atmoCol, atmoFog);
#endif`;
}

// Direction (world space: +x east, +y up, -z north) of a body at hour angle H
// and declination dec for an observer at latitude lat.
function celestialDir(out, H, dec, lat) {
  const cd = Math.cos(dec), sd = Math.sin(dec);
  const east = -cd * Math.sin(H);
  const north = sd * Math.cos(lat) - cd * Math.cos(H) * Math.sin(lat);
  const up = sd * Math.sin(lat) + cd * Math.cos(H) * Math.cos(lat);
  return out.set(east, up, -north);
}

// Piecewise-linear keyframes over the sine of solar elevation.
function makeTrack(THREE, frames) {
  const keys = frames.map(([e, hex]) => ({ e, c: new THREE.Color(hex) }));
  return (out, e) => {
    if (e <= keys[0].e) return out.copy(keys[0].c);
    for (let i = 1; i < keys.length; i++) {
      if (e <= keys[i].e) {
        const t = (e - keys[i - 1].e) / (keys[i].e - keys[i - 1].e);
        return out.copy(keys[i - 1].c).lerp(keys[i].c, t);
      }
    }
    return out.copy(keys[keys.length - 1].c);
  };
}
function makeScalarTrack(frames) {
  return e => {
    if (e <= frames[0][0]) return frames[0][1];
    for (let i = 1; i < frames.length; i++) {
      if (e <= frames[i][0]) {
        const t = (e - frames[i - 1][0]) / (frames[i][0] - frames[i - 1][0]);
        return frames[i - 1][1] + (frames[i][1] - frames[i - 1][1]) * t;
      }
    }
    return frames[frames.length - 1][1];
  };
}

export function createAtmosphere(THREE, { scene, isMobile, latitude = 47 }) {
  patchFogChunks(THREE);
  const lat = latitude * DEG;

  const uniforms = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uGlow: { value: new THREE.Color() },
    uMoonGlow: { value: new THREE.Color() },
    uFogDensity: { value: 0.0004 },
    uFogFalloff: { value: 0.022 },
    uFogBase: { value: 0 },
    uHorizonA: { value: null }, uHorizonB: { value: null }, uHorizonAO: { value: null },
    uHorizonOn: { value: 0 }, uHorizonMap: { value: new THREE.Vector4() },
    uPoolDensity: { value: 0 },
    uPoolBase: { value: 0 },
    uPoolFalloff: { value: 0.12 },
    uSunDisk: { value: new THREE.Color() },
    uMoonLight: { value: 0 },
    uStarVis: { value: 0 },
    // Weather
    uWind: { value: 0.33 },
    uWetness: { value: 0 },
    uCloudCover: { value: 0.3 },
    uCloudOffset: { value: new THREE.Vector2() },
    uCloudLit: { value: new THREE.Color() },
    uCloudShade: { value: new THREE.Color() },
    uCirrus: { value: 0 },
    uCirrusCol: { value: new THREE.Color() },
    uSkyHaze: { value: 0 },
    uCloudShadow: { value: 0 },
    // Northern lights: strength, how far south the arc has come (0 low in
    // the north, 1 overhead) and a slow clock for the curtains.
    uAurora: { value: 0 },
    uAuroraSouth: { value: 0 },
    uAuroraTime: { value: 0 }
  };

  // ── Colour script, keyed on sin(solar elevation) ──
  const zenithTrack = makeTrack(THREE, [
    [-0.30, 0x02040a], [-0.14, 0x070e1e], [-0.05, 0x172544], [0.0, 0x2c4774],
    [0.08, 0x41679e], [0.22, 0x4a78b2], [0.55, 0x3f70b0], [1.0, 0x3869ab]
  ]);
  const horizonTrack = makeTrack(THREE, [
    [-0.30, 0x070b14], [-0.14, 0x101828], [-0.05, 0x3a3a4c], [0.0, 0x9c7266],
    [0.06, 0xc79a7c], [0.16, 0xb9b8b0], [0.35, 0xaebfcc], [1.0, 0xa7bcd0]
  ]);
  const glowTrack = makeTrack(THREE, [
    [-0.20, 0x000000], [-0.08, 0x2a1408], [-0.02, 0x8a3c14], [0.03, 0xd8642a],
    [0.10, 0xc98446], [0.25, 0x7a6448], [0.6, 0x4a4438], [1.0, 0x403c34]
  ]);
  const sunColourTrack = makeTrack(THREE, [
    [-0.02, 0xff6a2a], [0.04, 0xff9450], [0.12, 0xffbf80], [0.3, 0xffe2bc], [0.6, 0xfff2e0], [1.0, 0xfff6ea]
  ]);
  const sunIntensity = makeScalarTrack([[-0.04, 0], [0.02, 0.35], [0.1, 1.6], [0.3, 2.7], [1.0, 3.1]]);
  const ambSkyTrack = makeTrack(THREE, [
    [-0.25, 0x4a5e86], [-0.06, 0x4c5a80], [0.02, 0x8a7a88], [0.15, 0x9cb2c8], [0.5, 0xb2c8dc], [1.0, 0xb8cce0]
  ]);
  const ambGroundTrack = makeTrack(THREE, [
    [-0.25, 0x181c22], [0.0, 0x3a3026], [0.2, 0x4e4a36], [1.0, 0x56553c]
  ]);
  const ambIntensity = makeScalarTrack([[-0.25, 0.8], [-0.06, 0.65], [0.02, 0.8], [0.2, 1.35], [1.0, 1.5]]);
  const fogTrack = makeScalarTrack([[-0.25, 0.00055], [-0.05, 0.0005], [0.03, 0.00052], [0.15, 0.00036], [1.0, 0.00028]]);
  const exposureTrack = makeScalarTrack([[-0.25, 1.9], [-0.08, 1.6], [0.02, 1.12], [0.2, 1.0], [1.0, 0.95]]);

  // ── Sky dome ──
  const skyMat = new THREE.ShaderMaterial({
    defines: { CLOUD_OCTAVES: isMobile ? 4 : 5, LIGHT_STEPS: isMobile ? 2 : 3, LIGHT_OCTAVES: isMobile ? 2 : 3, CIRRUS_OCTAVES: isMobile ? 3 : 4, AURORA_STEPS: isMobile ? 12 : 22 },
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = (modelMatrix * vec4(position, 0.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      ${ATMOSPHERE_GLSL}
      uniform vec3 uSunDisk;
      uniform float uMoonLight;
      uniform float uCloudCover;
      uniform vec2 uCloudOffset;
      uniform vec3 uCloudLit;
      uniform vec3 uCloudShade;
      uniform float uCirrus;
      uniform vec3 uCirrusCol;
      uniform float uSkyHaze;
      uniform float uAurora;
      uniform float uAuroraSouth;
      uniform float uAuroraTime;
      varying vec3 vDir;
      ${CLOUD_GLSL}
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      // A cloud deck projected onto a plane overhead. Returns colour in rgb and
      // coverage in a. Cover 0 is a clear sky, 1 a closed grey deck.
      vec4 cloudLayer(vec3 dir, float h) {
        if (h <= 0.0 || uCloudCover < 0.01) return vec4(0.0);
        vec2 cp; float n, thr;
        float dens = cloudDensity(dir, h, cp, n, thr);
        if (dens < 0.003) return vec4(0.0);
        // Read the noise as a height field: the further it rises above the
        // threshold the thicker the cloud. Light reaches a point through the
        // cloud between it and the sun, so march a few steps sunward.
        float thick = clamp((n - thr) / max(1.0 - thr, 0.2), 0.0, 1.0);
        vec2 toSun = normalize(uSunDir.xz + 1e-4) * 0.06;
        float depth = 0.0;
        for (int i = 1; i <= LIGHT_STEPS; i++) {
          float ni = cFbmN(cp + toSun * float(i), LIGHT_OCTAVES);
          depth += max(ni - thr, 0.0);
        }
        depth = depth / float(LIGHT_STEPS) + thick * 0.35;
        // A low sun shines in under the deck and lights its edges and bases:
        // evening cumulus glow rather than go dark.
        float sunUp = smoothstep(0.02, 0.35, uSunDir.y);
        float trans = exp(-depth * mix(2.5, 7.0, sunUp));
        float powder = 1.0 - exp(-thick * 6.0 - 0.3);
        // Forward scattering lights thin edges against the sun.
        float mu = dot(dir, uSunDir);
        float g = 0.6, fwd = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5) * 0.08;
        float sunLight = trans * powder * (0.85 + 0.6 * max(mu, 0.0)) * (1.0 - uCloudCover * 0.45);
        // Thick bases sit in their own shade; thin wisps let the sky through.
        vec3 ambient = uCloudShade * (1.05 - 0.4 * thick * sunUp);
        vec3 col = mix(ambient, uCloudLit, clamp(sunLight, 0.0, 1.0));
        col += uCloudLit * fwd * (1.0 - thick) * (1.0 - uCloudCover * 0.6);
        // Distant cloud melts into the horizon haze.
        float far = smoothstep(0.32, 0.0, h);
        col = mix(col, atmoScatter(dir), far * 0.75);
        dens *= smoothstep(0.0, 0.07, h);
        return vec4(col, dens);
      }
      // High cirrus, 8 km up: thin streaks drawn out along the wind. They
      // keep the sun for a while after it has left the land.
      vec4 cirrusLayer(vec3 dir, float h) {
        if (h <= 0.0 || uCirrus < 0.01) return vec4(0.0);
        float t = cloudRayDist(h, 8000.0);
        vec2 q = (cameraPosition.xz + dir.xz * t) / 5000.0 + uCloudOffset * 0.6;
        vec2 warp = vec2(cNoise(q * 0.6 + 3.1), cNoise(q * 0.6 + 7.7)) - 0.5;
        vec2 sq = vec2(q.x * 0.55, q.y * 1.7) + warp * vec2(0.9, 1.2);
        float n = cFbmN(sq, CIRRUS_OCTAVES);
        // Patches of streaks, not an even sheet.
        float patchy = smoothstep(0.35, 0.65, cNoise(q * 0.35 + 11.0));
        float a = smoothstep(0.78 - 0.3 * uCirrus, 1.0, n) * patchy * uCirrus * 0.7;
        a *= smoothstep(0.03, 0.25, h);
        float mu = max(dot(dir, uSunDir), 0.0);
        vec3 col = uCirrusCol * (1.0 + 0.8 * pow(mu, 6.0));
        col = mix(col, atmoScatter(dir), smoothstep(0.25, 0.0, h) * 0.6);
        return vec4(col, a);
      }
      // Northern lights: curtains hanging between about 100 and 300 km up,
      // along a wavy east-west arc some hundreds of km to the north (-z).
      // Each step samples one height: green low down, fading up into red
      // and violet, with fine vertical rays that drift along the arc.
      vec3 auroraLayer(vec3 dir, float h) {
        if (uAurora < 0.01 || h < 0.005) return vec3(0.0);
        float zc0 = -mix(400.0, 40.0, uAuroraSouth);
        // Bail out early where the arc cannot be: the southern sky.
        if (dir.z > 0.0 && uAuroraSouth < 0.5) return vec3(0.0);
        vec3 acc = vec3(0.0);
        float T = uAuroraTime;
        float jit = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        for (int i = 0; i < AURORA_STEPS; i++) {
          float f = (float(i) + jit) / float(AURORA_STEPS);
          float alt = 95.0 + 230.0 * f * f;
          vec2 p = dir.xz * (alt / max(h, 0.015));
          if (abs(p.x) > 3000.0 || abs(p.y) > 3000.0) continue;
          // The arc: folds that slide slowly along it.
          float fold = (cNoise(vec2(p.x / 520.0 + T * 0.012, 3.7)) - 0.5) * 260.0 + (cNoise(vec2(p.x / 140.0 - T * 0.03, 9.1)) - 0.5) * 70.0;
          float zc = zc0 + fold;
          float w = 26.0 + 30.0 * f;
          float band = exp(-pow((p.y - zc) / w, 2.0));
          // A second, fainter arc further north.
          band += 0.45 * exp(-pow((p.y - zc + 190.0 + 60.0 * cNoise(vec2(p.x / 380.0, 1.3))) / (w * 1.4), 2.0));
          // Rays.
          float rays = 0.3 + 0.45 * pow(cNoise(vec2(p.x / 9.0 + T * 0.25, 4.2 + T * 0.02)), 2.0) + 0.5 * pow(cNoise(vec2(p.x / 2.6 - T * 0.4, 7.9)), 3.0);
          // Brighter and dimmer stretches along the arc, which pulse.
          float patchy = 0.25 + 0.75 * smoothstep(0.2, 0.7, cNoise(vec2(p.x / 700.0 - T * 0.02, 5.5)) * (0.75 + 0.25 * sin(T * 0.6 + p.x / 90.0)));
          float lower = smoothstep(0.0, 0.08, f);
          float fade = lower * pow(1.0 - f, 1.3);
          vec3 c = mix(vec3(0.15, 1.0, 0.42), vec3(0.95, 0.16, 0.5), smoothstep(0.28, 0.8, f));
          acc += c * band * rays * patchy * fade;
        }
        return acc * (3.0 / float(AURORA_STEPS)) * uAurora * 0.55 * smoothstep(0.0, 0.06, h);
      }
      void main() {
        vec3 dir = normalize(vDir);
        float h = dir.y;
        vec3 col = atmoScatter(dir);
        float up = clamp(h, 0.0, 1.0);
        col = mix(col, uZenith + uGlow * pow(max(dot(dir, uSunDir), 0.0), 6.0) * 0.18, pow(up, 0.5));
        // Ground-side of the horizon darkens toward the land colour.
        col *= mix(1.0, 0.55, smoothstep(0.0, -0.25, h));

        // Sun disk with a soft limb and a bloom-like corona.
        float mu = dot(dir, uSunDir);
        float disk = smoothstep(0.999935, 0.99997, mu);
        float corona = pow(max(mu, 0.0), 900.0) * 0.6 + pow(max(mu, 0.0), 180.0) * 0.12;
        float horizonMask = smoothstep(-0.02, 0.01, h);
        col += uSunDisk * (disk * 18.0 + corona) * horizonMask;

        // Moon disk: lit hemisphere follows the real sun direction, so phases are correct.
        float mm = dot(dir, uMoonDir);
        const float moonR = 0.0105;
        vec3 off = dir - uMoonDir * mm;
        float r = length(off) / moonR;
        if (mm > 0.0 && r < 1.0) {
          vec3 n = normalize(off / moonR - uMoonDir * sqrt(max(0.0, 1.0 - r * r)));
          float lit = smoothstep(-0.05, 0.12, dot(n, uSunDir));
          float maria = 0.82 + 0.18 * sin(n.x * 9.0 + n.y * 5.0) * sin(n.y * 7.0 - n.z * 4.0);
          float edge = smoothstep(1.0, 0.9, r);
          vec3 moonCol = vec3(0.92, 0.94, 1.0) * (lit * maria * 1.6 + 0.035) * uMoonLight;
          col = mix(col, moonCol + col * 0.25, edge * horizonMask);
        }
        col += auroraLayer(dir, h);
        vec4 ci = cirrusLayer(dir, h);
        col = mix(col, ci.rgb, ci.a);
        vec4 cl = cloudLayer(dir, h);
        col = mix(col, cl.rgb, cl.a);
        // Mist and rain veil the sky itself, most strongly near the horizon.
        col = mix(col, atmoScatter(dir), uSkyHaze * exp(-max(h, 0.0) * 2.5));
        // Break up 8-bit banding in the smooth gradient.
        col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), skyMat);
  sky.scale.setScalar(6000);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  // ── Stars on the true celestial sphere ──
  const starRand = (() => { let s = 0x7e57a11; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  const starCount = isMobile ? 1400 : 3000;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const z = starRand() * 2 - 1, a = starRand() * Math.PI * 2, rr = Math.sqrt(1 - z * z);
    starPos.set([Math.cos(a) * rr * 5600, Math.sin(a) * rr * 5600, z * 5600], i * 3);
    // Magnitude distribution: many faint, few bright; slight colour temperature spread.
    const b = 0.18 + Math.pow(starRand(), 5) * 1.6;
    const temp = starRand();
    starCol.set([b * (0.85 + temp * 0.25), b * 0.95, b * (1.12 - temp * 0.3)], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  // Per-star size from brightness, so the bright stars stand out on any screen.
  const starSize = new Float32Array(starCount);
  for (let i = 0; i < starCount; i++) {
    const b = starCol[i * 3 + 1] / 0.95;
    starSize[i] = 1.4 + Math.min(1, b / 1.2) * 2.2;
  }
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
  const starMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    defines: { CLOUD_OCTAVES: isMobile ? 4 : 5 },
    uniforms: { ...uniforms, uStarOpacity: { value: 0 }, uPixelRatio: { value: 1 }, uTime: { value: 0 } },
    vertexShader: /* glsl */`
      uniform float uCloudCover;
      uniform vec2 uCloudOffset;
      uniform float uSkyHaze;
      uniform float uStarOpacity;
      uniform float uPixelRatio;
      uniform float uTime;
      attribute float aSize;
      varying vec3 vStarCol;
      ${CLOUD_GLSL}
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vec3 dir = normalize(world.xyz - cameraPosition);
        float h = dir.y;
        float vis = uStarOpacity * smoothstep(-0.01, 0.08, h);
        // Hidden behind the same cloud deck the sky draws.
        if (uCloudCover > 0.01 && h > 0.0) { vec2 cp; float n, thr; vis *= 1.0 - cloudDensity(dir, h, cp, n, thr); }
        vis *= 1.0 - uSkyHaze * exp(-max(h, 0.0) * 2.5);
        // Twinkle: stronger near the horizon, where the air is thicker.
        float tw = 1.0 + (0.25 + 0.35 * (1.0 - h)) * sin(uTime * (2.0 + fract(aSize * 37.1) * 5.0) + position.x * 0.13);
        // Extinction low in the sky.
        vis *= mix(0.35, 1.0, smoothstep(0.0, 0.35, h));
        vStarCol = color * vis * tw;
        gl_PointSize = aSize * uPixelRatio;
        gl_Position = projectionMatrix * viewMatrix * world;
        if (vis < 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vStarCol;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.1, length(d));
        gl_FragColor = vec4(vStarCol * a, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    vertexColors: true
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  stars.matrixAutoUpdate = false;
  stars.renderOrder = -9;
  scene.add(stars);
  // Equatorial → local horizon frame (constant for a fixed latitude).
  const cl = Math.cos(lat), sl = Math.sin(lat);
  const equatorialToLocal = new THREE.Matrix4().set(
    0, -1, 0, 0,
    cl, 0, sl, 0,
    sl, 0, -cl, 0,
    0, 0, 0, 1
  );
  const _rot = new THREE.Matrix4(), _tr = new THREE.Matrix4();

  const state = {
    uniforms, sky, stars,
    sunDir: uniforms.uSunDir.value, moonDir: uniforms.uMoonDir.value,
    sunElevation: 1, daylight: 1, night: 0, moonIllumination: 0.5,
    sunColour: new THREE.Color(), sunIntensity: 0,
    keyDir: new THREE.Vector3(0, 1, 0), keyColour: new THREE.Color(), keyIntensity: 0,
    ambientSky: new THREE.Color(), ambientGround: new THREE.Color(), ambientIntensity: 1,
    exposure: 1, phaseName: 'DAY'
  };

  // Standard/daylight offset: solar noon is ~13:00 on the clock during summer time.
  const now = new Date();
  const janOffset = new Date(now.getFullYear(), 0, 1).getTimezoneOffset();
  const julOffset = new Date(now.getFullYear(), 6, 1).getTimezoneOffset();
  const standardOffset = Math.max(janOffset, julOffset);
  const NEW_MOON_EPOCH = Date.UTC(2000, 0, 6, 18, 14);
  const SYNODIC = 29.530588853;

  const _grey = new THREE.Color(), _tmp = new THREE.Color();
  let lastCloudTime = null;
  const greyOut = (c, amount, brightness) => {
    const l = c.r * 0.3 + c.g * 0.55 + c.b * 0.15;
    _grey.setRGB(l * brightness, l * brightness * 1.02, l * brightness * 1.07);
    return c.lerp(_grey, amount);
  };

  function update(date, cameraPosition, weather) {
    const startOfYear = new Date(date.getFullYear(), 0, 0);
    const dayOfYear = (date - startOfYear) / 86400000;
    const decl = 23.44 * DEG * Math.sin(2 * Math.PI * (284 + dayOfYear) / 365);
    const dst = (standardOffset - date.getTimezoneOffset()) / 60;
    const hours = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600 + date.getMilliseconds() / 3600000 - dst;
    const H = (hours - 12) * 15 * DEG;
    celestialDir(state.sunDir, H, decl, lat);

    const age = (((date.getTime() - NEW_MOON_EPOCH) / 86400000) % SYNODIC + SYNODIC) % SYNODIC;
    const phaseAngle = age / SYNODIC * Math.PI * 2;
    celestialDir(state.moonDir, H - phaseAngle, decl * Math.cos(phaseAngle), lat);
    state.moonIllumination = 0.5 * (1 - Math.cos(phaseAngle));

    const e = state.sunElevation = state.sunDir.y;
    const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    state.daylight = smooth(-0.05, 0.45, e);
    state.night = 1 - smooth(-0.16, 0.02, e);

    zenithTrack(uniforms.uZenith.value, e);
    horizonTrack(uniforms.uHorizon.value, e);
    glowTrack(uniforms.uGlow.value, e);
    sunColourTrack(state.sunColour, e);
    state.sunIntensity = sunIntensity(e);
    uniforms.uSunDisk.value.copy(state.sunColour).multiplyScalar(smooth(-0.03, 0.05, e) * 2.2);

    const moonUp = smooth(-0.02, 0.08, state.moonDir.y);
    const moonLight = (0.25 + 0.75 * state.moonIllumination) * state.night;
    uniforms.uMoonLight.value = 0.35 + 0.65 * state.night;
    uniforms.uMoonGlow.value.setRGB(0.05, 0.06, 0.085).multiplyScalar(moonLight * moonUp);

    // One shadow-casting key light: the sun by day, the moon by night.
    if (e > -0.035 || moonUp < 0.01) {
      state.keyDir.copy(state.sunDir);
      if (state.keyDir.y < 0.06) state.keyDir.y = 0.06;
      state.keyDir.normalize();
      state.keyColour.copy(state.sunColour);
      state.keyIntensity = state.sunIntensity;
    } else {
      state.keyDir.copy(state.moonDir);
      if (state.keyDir.y < 0.08) state.keyDir.y = 0.08;
      state.keyDir.normalize();
      state.keyColour.setHex(0x9fb4dc);
      state.keyIntensity = 0.42 * moonLight * moonUp;
    }

    ambSkyTrack(state.ambientSky, e);
    ambGroundTrack(state.ambientGround, e);
    state.ambientIntensity = ambIntensity(e);
    uniforms.uFogDensity.value = fogTrack(e);
    uniforms.uFogFalloff.value = 0.022;
    state.exposure = exposureTrack(e);

    // ── Weather: cloud blocks the sun, greys the sky and thickens the air ──
    const w = weather || { cover: 0.3, rain: 0, mist: 0, wind: 0.33, wetness: 0 };
    const cover = w.cover;
    const heavy = smooth(0.45, 1.0, cover);
    uniforms.uCloudCover.value = cover;
    // Broken cloud casts shadows; a clear sky has none to cast, and under full
    // overcast everything is already in shade.
    uniforms.uCloudShadow.value = 0.72 * smooth(0.06, 0.28, cover) * (1 - smooth(0.72, 0.95, cover)) * smooth(0.02, 0.15, e);
    uniforms.uWind.value = w.wind;
    uniforms.uWetness.value = w.wetness;
    // Clouds drift downwind (from the west) faster in strong wind.
    const tSec = date.getTime() / 1000;
    const dtc = lastCloudTime === null ? 0 : Math.min(1, Math.max(0, tSec - lastCloudTime));
    lastCloudTime = tSec;
    uniforms.uCloudOffset.value.x -= dtc * (0.0015 + 0.006 * w.wind);
    uniforms.uCloudOffset.value.y += dtc * (0.0006 + 0.002 * w.wind);
    if (uniforms.uCloudOffset.value.x === 0 && uniforms.uCloudOffset.value.y === 0) uniforms.uCloudOffset.value.set(tSec % 1000 * 0.002, 3.7);

    greyOut(uniforms.uZenith.value, heavy * 0.85, 0.95 - 0.35 * w.rain);
    greyOut(uniforms.uHorizon.value, heavy * 0.8, 0.88 - 0.3 * w.rain);
    greyOut(uniforms.uHorizon.value, w.mist * 0.45, 1.08);
    uniforms.uGlow.value.multiplyScalar(1 - heavy * 0.85);
    uniforms.uSunDisk.value.multiplyScalar(1 - heavy * 0.92);
    uniforms.uMoonGlow.value.multiplyScalar(1 - heavy * 0.9);
    uniforms.uMoonLight.value *= 1 - heavy * 0.85;

    // Cloud colours: sunlit tops pick up the sun's colour; shaded bases are
    // the sky's grey. Both darken at night and under rain.
    const light = 0.12 + 0.88 * state.daylight;
    // 1500 m up, the deck keeps the sun a little after the land loses it,
    // and takes on its colour when it is low.
    const cloudSun = Math.max(light, 0.12 + 0.88 * smooth(-0.06, 0.1, e));
    uniforms.uCloudLit.value.copy(uniforms.uHorizon.value).lerp(state.sunColour, (0.45 + 0.3 * (1 - smooth(0.04, 0.3, e))) * (1 - state.night))
      .multiplyScalar((1.12 - 0.5 * heavy - 0.25 * w.rain) * cloudSun + 0.04);
    uniforms.uCloudShade.value.copy(uniforms.uHorizon.value).multiplyScalar((0.62 - 0.2 * heavy - 0.22 * w.rain) * light + 0.02);
    greyOut(uniforms.uCloudShade.value, 0.6, 1.0);
    // Cirrus comes and goes over a few hours (from the clock, so everyone
    // sees the same sky), is commonest in fair and broken weather, and is
    // hidden above a closed deck. Up there the sun sets later.
    const cirrusSwing = 0.5 + 0.5 * Math.sin(tSec / 16920 + 1.3) * Math.sin(tSec / 61300 + 0.4);
    uniforms.uCirrus.value = (0.15 + 0.85 * cirrusSwing) * (0.45 + 0.55 * smooth(0.05, 0.35, cover)) * (1 - heavy) * (1 - w.mist * 0.6);
    const highSun = smooth(-0.08, 0.05, e);
    sunColourTrack(uniforms.uCirrusCol.value, Math.max(e, -0.02));
    uniforms.uCirrusCol.value.lerp(uniforms.uHorizon.value, 0.35)
      .multiplyScalar(0.05 + 1.25 * highSun);

    const sunBlock = 1 - 0.82 * heavy;
    state.sunIntensity *= sunBlock;
    state.keyIntensity *= sunBlock;
    // Overcast light is flat: more of it comes from the whole sky.
    state.ambientIntensity *= 1 + 0.45 * heavy;
    greyOut(state.ambientSky, heavy * 0.6, 1.0);
    state.exposure *= 1 + 0.08 * heavy;
    // Visibility: a few km in rain, a few hundred metres in mist.
    uniforms.uFogDensity.value = uniforms.uFogDensity.value * (1 + 0.6 * cover) + 0.0011 * w.rain + 0.0026 * (w.snow || 0) + 0.0065 * w.mist * w.mist;
    // Mist hugs the ground: denser low down, thinning faster with height.
    uniforms.uFogFalloff.value = 0.022 + 0.03 * w.mist;
    // Inside the cloud on a hilltop: grey within a hundred metres.
    uniforms.uFogDensity.value += 0.022 * (w.inCloud || 0) * (w.inCloud || 0);
    // Valley mist: dense on the valley floor, thinning to nothing at its top.
    const pool = w.pool || 0;
    uniforms.uPoolDensity.value = 0.07 * smooth(0, 0.6, pool);
    const floor = (w.poolTop || 0) - 25 - 50 * pool;
    uniforms.uPoolBase.value = floor;
    uniforms.uPoolFalloff.value = 2.6 / Math.max(15, (w.poolTop || 0) - floor);
    uniforms.uSkyHaze.value = Math.min(0.92, 0.85 * w.mist + 0.45 * w.rain);
    state.cloudCover = cover;

    // Clouds hide stars where they are (in the shader); only a closed deck
    // hides them all.
    starMat.uniforms.uStarOpacity.value = smooth(0.25, 0.9, state.night) * 1.15 * (1 - smooth(0.85, 1.0, cover));
    starMat.uniforms.uTime.value = (tSec % 3600);
    starMat.uniforms.uPixelRatio.value = Math.min(isMobile ? 1.5 : 2, window.devicePixelRatio || 1);
    stars.visible = starMat.uniforms.uStarOpacity.value > 0.002;
    // Northern lights, from the clock so everyone sees the same display.
    // Each night (noon to noon) has its own draw: most have none, about one
    // in six a show low in the north (likelier near the equinoxes), and now
    // and then a storm brings it overhead. Through the night it surges and
    // fades in bursts, strongest around midnight.
    {
      const noonDay = Math.floor((tSec / 3600 - date.getTimezoneOffset() / 60 - 12) / 24);
      const hash = k => { let x = Math.imul(noonDay ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(k, 0xc2b2ae35); x ^= x >>> 13; x = Math.imul(x, 0x27d4eb2d); x ^= x >>> 15; return (x >>> 0) / 4294967296; };
      const equinox = 0.5 + 0.5 * Math.cos(4 * Math.PI * (dayOfYear - 80) / 365.25);
      const chance = 0.11 + 0.1 * equinox;
      let strength = 0, south = 0;
      const r = hash(1);
      if (r < chance) {
        strength = 0.45 + 0.55 * hash(2);
        south = 0.25 * hash(3);
        if (r < chance * 0.18) { strength = 1.3; south = 0.55 + 0.45 * hash(4); }
      }
      if (auroraOverride !== null) { strength = auroraOverride; south = auroraOverride > 1 ? 0.8 : 0.15; }
      const hh = (hours + 12) % 24 - 12; // hours from midnight
      const burst = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(tSec / 1500 + noonDay) * Math.sin(tSec / 3700 + 2.1), 2);
      const show = strength * burst * (0.55 + 0.45 * Math.exp(-hh * hh / 18));
      uniforms.uAurora.value = show * smooth(0.55, 0.95, state.night) * (1 - smooth(0.85, 1.0, cover));
      uniforms.uAuroraSouth.value = south;
      uniforms.uAuroraTime.value = tSec % 20000;
      state.aurora = uniforms.uAurora.value;
    }
    // Local sidereal time: sun hour angle plus the sun's right ascension.
    const lst = H + (dayOfYear - 80) / 365.25 * Math.PI * 2;
    _rot.makeRotationZ(-lst);
    _tr.makeTranslation(cameraPosition.x, cameraPosition.y, cameraPosition.z);
    stars.matrix.copy(_tr).multiply(equatorialToLocal).multiply(_rot);
    stars.matrixWorldNeedsUpdate = true;
    sky.position.copy(cameraPosition);

    const hour = date.getHours() + date.getMinutes() / 60;
    if (e < -0.1) state.phaseName = 'NIGHT';
    else if (e < 0.0) state.phaseName = hour < 12 ? 'FIRST LIGHT' : 'TWILIGHT';
    else if (e < 0.14) state.phaseName = hour < 12 ? 'DAWN' : 'GOLDEN HOUR';
    else if (hour < 11) state.phaseName = 'MORNING';
    else if (hour < 14.5) state.phaseName = 'MIDDAY';
    else state.phaseName = 'AFTERNOON';
    return state;
  }

  // Give a material the shared atmosphere uniforms without disturbing any
  // onBeforeCompile it already has. Program cache keys stay distinct.
  function attach(material) {
    if (!material || material.userData.atmosphereAttached) return;
    material.userData.atmosphereAttached = true;
    if (material.isShaderMaterial || material.isRawShaderMaterial) return;
    const previous = material.onBeforeCompile;
    const previousKey = material.customProgramCacheKey();
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      // Rain darkens and slicks every surface a little.
      shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
#ifdef USE_FOG
  diffuseColor.rgb *= 1.0 - 0.3 * uWetness;
  roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.6, uWetness);
#endif`);
    };
    material.customProgramCacheKey = () => previousKey + '|atmo';
  }
  function attachScene(root) {
    root.traverse(o => {
      if (!o.material) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(attach);
    });
  }

  let auroraOverride = null;
  return { state, uniforms, update, attach, attachScene, setAurora(v) { auroraOverride = v === null || v === undefined || Number.isNaN(v) ? null : v; } };
}
