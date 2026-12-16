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
float atmoFogAmount(vec3 rayOffset) {
  float dist = length(rayOffset);
  float dy = rayOffset.y;
  float k = uFogFalloff;
  float camTerm = exp(-(cameraPosition.y - uFogBase) * k);
  float slope = abs(dy * k) > 1e-4 ? (1.0 - exp(-dy * k)) / (dy * k) : 1.0;
  float optical = uFogDensity * dist * (camTerm * slope * 0.75 + 0.25);
  return 1.0 - exp(-optical);
}
`;

function patchFogChunks(THREE) {
  const C = THREE.ShaderChunk;
  if (C.fog_fragment.includes('atmoScatter')) return;
  C.fog_pars_vertex = `#ifdef USE_FOG\n  varying vec3 vFogRay;\n#endif`;
  // World-space offset from camera: transpose(mat3(viewMatrix)) * viewPos.
  C.fog_vertex = `#ifdef USE_FOG\n  vFogRay = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;\n#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG\n  varying vec3 vFogRay;\n${ATMOSPHERE_GLSL}\n#endif`;
  C.fog_fragment = `#ifdef USE_FOG
  float atmoFog = atmoFogAmount(vFogRay);
  vec3 atmoCol = atmoScatter(normalize(vFogRay));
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
    uSunDisk: { value: new THREE.Color() },
    uMoonLight: { value: 0 },
    uStarVis: { value: 0 }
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
      varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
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
  const starMat = new THREE.PointsMaterial({
    size: isMobile ? 2.2 : 1.8, sizeAttenuation: false, vertexColors: true,
    transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending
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

  function update(date, cameraPosition) {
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
    state.exposure = exposureTrack(e);

    starMat.opacity = smooth(0.25, 0.9, state.night) * 0.95;
    stars.visible = starMat.opacity > 0.002;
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
    };
    material.customProgramCacheKey = () => previousKey + '|atmo';
  }
  function attachScene(root) {
    root.traverse(o => {
      if (!o.material) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(attach);
    });
  }

  return { state, uniforms, update, attach, attachScene };
}
