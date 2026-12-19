// Water: rivers, lakes and the sea.
//
// Every surface shares a tiling wave normal map (built here, no image files)
// and one lighting function: Fresnel-weighted sky reflection, a sharp sun
// glint, light scattered up through wave crests, and the same haze as the
// land. Depth decides colour and clarity, so shallows show the bed and every
// shore fades out instead of ending in a hard line.
//
// Rivers are ribbons following each river's samples (rivers.js). Their
// ripples flow downstream at the local current speed (a two-phase flow map, so
// the pattern never stretches), run faster in mid-stream than at the edges,
// and break into white water over rapids.

import { ATMOSPHERE_GLSL } from './atmosphere.js';
import { DETAIL_HEIGHT_GLSL, COARSE_HEIGHT_GLSL } from './terrain-detail.js';

// Tileable wave heights: a sum of waves with whole-number frequencies, turned
// into a normal map (xy: slope, z: up) with a foam pattern in alpha.
export function makeWaterNormalTexture(THREE, size = 256) {
  let seed = 0x3a7e;
  const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const waves = [];
  for (let k = 0; k < 28; k++) {
    const f = 1 + Math.floor(r() * (k < 8 ? 4 : k < 18 ? 10 : 22));
    const a = r() * Math.PI * 2;
    waves.push({ kx: Math.round(Math.cos(a) * f), kz: Math.round(Math.sin(a) * f), amp: 1 / Math.pow(f, 1.25), ph: r() * Math.PI * 2 });
  }
  // Each wave is separable (sin(a + b) = sin a cos b + cos a sin b), so it
  // needs only a row and a column of sines.
  const H = new Float32Array(size * size);
  const si = new Float32Array(size), ci = new Float32Array(size), sj = new Float32Array(size), cj = new Float32Array(size);
  for (const w of waves) {
    for (let n = 0; n < size; n++) {
      const a = 2 * Math.PI * w.kx * n / size + w.ph, b = 2 * Math.PI * w.kz * n / size;
      si[n] = Math.sin(a) * w.amp; ci[n] = Math.cos(a) * w.amp; sj[n] = Math.sin(b); cj[n] = Math.cos(b);
    }
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) H[j * size + i] += si[i] * cj[j] + ci[i] * sj[j];
  }
  // Foam: a cellular pattern of bubbles, tileable. Each bubble marks only
  // the pixels it covers.
  const foamField = new Float32Array(size * size);
  for (let k = 0; k < 90; k++) {
    const cx = r() * size, cz = r() * size, cr = 3 + r() * 9;
    for (let j = Math.floor(cz - cr); j <= Math.ceil(cz + cr); j++) for (let i = Math.floor(cx - cr); i <= Math.ceil(cx + cr); i++) {
      const d = Math.hypot(i - cx, j - cz) / cr;
      if (d >= 1) continue;
      const o = ((j + size) % size) * size + ((i + size) % size);
      foamField[o] = Math.max(foamField[o], 1 - d * d);
    }
  }
  const data = new Uint8Array(size * size * 4);
  const at = (i, j) => H[((j + size) % size) * size + ((i + size) % size)];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const dx = (at(i + 1, j) - at(i - 1, j)) * 0.9, dz = (at(i, j + 1) - at(i, j - 1)) * 0.9;
    const l = Math.hypot(dx, dz, 1);
    const foam = foamField[j * size + i];
    const o = (j * size + i) * 4;
    data[o] = Math.round((-dx / l * 0.5 + 0.5) * 255);
    data[o + 1] = Math.round((-dz / l * 0.5 + 0.5) * 255);
    data[o + 2] = Math.round((1 / l) * 255);
    data[o + 3] = Math.round(Math.min(1, foam * 0.6 + 0.4 * (at(i, j) * 0.5 + 0.5)) * 255);
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// Shared GLSL: atmosphere, the wave texture and the lighting.
export const WATER_GLSL = /* glsl */`
${ATMOSPHERE_GLSL}
uniform vec3 uSunDisk;
uniform sampler2D uWaterNormal;
uniform float uDaylight;
// Wave normal (world space, y up) from the tiling texture at p (metres / scale).
vec3 waveN(vec2 p) { vec3 n = texture2D(uWaterNormal, p).xyz * 2.0 - 1.0; return vec3(n.x, n.z, n.y); }
float waveFoam(vec2 p) { return texture2D(uWaterNormal, p).a; }
// Light a water surface. body: the water's own colour (absorption and
// scattering); returns colour, and the reflectance in fres.
vec3 waterLight(vec3 body, vec3 worldPos, vec3 N, float crest, out float fres) {
  vec3 viewVec = worldPos - cameraPosition;
  vec3 V = normalize(viewVec);
  float cosV = max(dot(-V, N), 0.0);
  fres = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
  vec3 R = reflect(V, N);
  R.y = abs(R.y);
  // Sky in the reflection; darkened towards the horizon, where real water
  // mirrors banks, trees and hills rather than open sky.
  vec3 sky = mix(atmoScatter(R), uZenith, pow(clamp(R.y, 0.0, 1.0), 0.5));
  sky *= mix(0.55, 0.92, smoothstep(0.0, 0.35, R.y));
  float sunAmt = max(dot(R, uSunDir), 0.0);
  vec3 spec = uSunDisk * (pow(sunAmt, 900.0) * 14.0 + pow(sunAmt, 90.0) * 0.4);
  // Light passing through the thin tops of waves facing the sun.
  float sss = pow(max(dot(V, uSunDir), 0.0), 3.0) * crest * smoothstep(-0.05, 0.2, uSunDir.y);
  vec3 lit = body * (0.12 + 0.88 * uDaylight) + vec3(0.06, 0.16, 0.13) * sss * uDaylight;
  vec3 col = mix(lit, sky, fres) + spec;
  return mix(col, atmoScatter(V), atmoFogAmount(viewVec));
}
`;

// The ground under the water, per pixel: the fine terrain patch around the
// player (blended into the coarse grid at its rim, as the patch itself is),
// the coarse grid beyond. Needs the detail terrain's uniforms.
export const WATER_GROUND_GLSL = /* glsl */`
${DETAIL_HEIGHT_GLSL}
${COARSE_HEIGHT_GLSL}
uniform float uDetailHalf;
uniform float uDetailMorph;
float waterGround(vec2 p) {
  if (max(abs(p.x), abs(p.y)) > uTerrainSize * 0.5 - 2.0) return -60.0;
  vec2 d = abs(p / uDetailSpacing - uDetailCenter);
  float edge = uDetailHalf - max(d.x, d.y);
  if (edge <= 0.0) return tdCoarseHeight(p);
  if (edge >= uDetailMorph) return tdDetailHeight(p);
  return mix(tdCoarseHeight(p), tdDetailHeight(p), smoothstep(0.0, uDetailMorph, edge));
}
`;

/**
 * River ribbons.
 * @param {object} o
 * @param {{list:any[]}} o.rivers
 * @param {(x:number,z:number)=>number} o.ground   the carved land (river bed)
 * @param {(x:number,z:number)=>boolean} o.skip      no river surface here (lakes, sea)
 * @param {object} o.uniforms  shared atmosphere uniforms
 * @param {THREE.Texture} o.normalMap
 * @param {object} o.groundUniforms  the detail terrain's uniforms (WATER_GROUND_GLSL)
 */
export function createRiverWater(THREE, o) {
  const pos = [], uv = [], flow = [], dir = [], idx = [];
  // Lateral stations across the river, as fractions of the half-width; the
  // outermost run past the water's edge into the bank, where the water fades.
  const across = [-1.3, -1, -0.62, -0.25, 0, 0.25, 0.62, 1, 1.3];
  const main = o.rivers.list[0];
  for (const r of o.rivers.list) {
    const S = r.S;
    // Trim: not inside lakes or the sea, and a tributary stops inside the
    // river it joins (that river's surface carries on).
    let i0 = 0, i1 = r.N - 1;
    while (i0 < i1 && o.skip(S.x[i0], S.z[i0])) i0++;
    while (i1 > i0 && o.skip(S.x[i1], S.z[i1])) i1--;
    if (r !== main) {
      while (i1 > i0) {
        const h = o.rivers.nearestOn(main, S.x[i1], S.z[i1]);
        if (h.d > main.S.w[h.i] / 2 - 1.5) break;
        i1--;
      }
      i1 = Math.min(r.N - 1, i1 + 1);
    }
    const base = pos.length / 3;
    let rows = 0;
    for (let i = i0; i <= i1; i++) {
      const hw = S.w[i] / 2, nx = -S.tz[i], nz = S.tx[i];
      for (const a of across) {
        const lat = a * (Math.abs(a) > 1 ? hw + 3 : hw);
        const x = S.x[i] + nx * lat, z = S.z[i] + nz * lat;
        pos.push(x, S.level[i], z);
        // Depth of water at this point; negative over the bank.
        const depth = S.level[i] - o.ground(x, z);
        uv.push(S.s[i], lat);
        const edgeSlow = 1 - 0.65 * Math.min(1, (a * a));
        flow.push(S.speed[i] * edgeSlow, S.rapid[i], depth, hw);
        dir.push(S.tx[i], S.tz[i]);
      }
      if (rows > 0) {
        const a0 = base + (rows - 1) * across.length, b0 = base + rows * across.length;
        for (let k = 0; k < across.length - 1; k++) idx.push(a0 + k, b0 + k, a0 + k + 1, a0 + k + 1, b0 + k, b0 + k + 1);
      }
      rows++;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 4));
  geo.setAttribute('aDir', new THREE.Float32BufferAttribute(dir, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { ...o.uniforms, ...o.groundUniforms, uTime: { value: 0 }, uDaylight: { value: 1 }, uWaterNormal: { value: o.normalMap } },
    vertexShader: /* glsl */`
      attribute vec4 aFlow;
      attribute vec2 aDir;
      uniform float uTime;
      varying vec2 vUv;
      varying vec2 vDir;
      varying vec4 vFlow;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vFlow = aFlow;
        vDir = aDir;
        vec3 p = position;
        // A little chop over rapids.
        p.y += aFlow.y * 0.08 * sin(uv.x * 1.7 - uTime * 6.0 + uv.y * 2.3);
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uTime;
      varying vec2 vUv;
      varying vec2 vDir;
      varying vec4 vFlow;
      varying vec3 vWorld;
      ${WATER_GLSL}
      ${WATER_GROUND_GLSL}
      void main() {
        float speed = vFlow.x, rapid = vFlow.y, hw = vFlow.w;
        // Depth from the ground under this very pixel, so the water's edge
        // follows the bank exactly however coarse the ribbon is.
        float depth = vWorld.y - waterGround(vWorld.xz);
        if (depth < -0.05) discard;
        // Two-phase flow: each layer slides downstream and is reset while
        // the other is fully visible, so ripples travel without stretching.
        float t = uTime * 0.35;
        float p0 = fract(t), p1 = fract(t + 0.5);
        float wgt = abs(1.0 - 2.0 * p0);
        vec2 drift0 = vec2(speed * p0 / 0.35, 0.0), drift1 = vec2(speed * p1 / 0.35, 0.0);
        // Ripples are stretched along the flow.
        vec2 q = vUv * vec2(1.0 / 9.0, 1.0 / 5.0);
        vec3 nA = mix(waveN(q - drift0 / 9.0 * vec2(1.0, 0.0)), waveN(q - drift1 / 9.0 + 0.37), 1.0 - wgt);
        vec2 q2 = vUv * vec2(1.0 / 2.6, 1.0 / 1.7) + 0.21;
        vec3 nB = mix(waveN(q2 - drift0 / 2.6), waveN(q2 - drift1 / 2.6 + 0.61), 1.0 - wgt);
        float chop = 0.35 + 0.35 * min(1.0, speed) + 1.4 * rapid;
        vec3 N = normalize(vec3((nA.x + nB.x * 0.7) * chop, 1.0, (nA.z + nB.z * 0.7) * chop));
        // uv x runs downstream, y across: turn the slopes into the world.
        vec3 along = normalize(vec3(vDir.x, 0.0, vDir.y) + vec3(1e-5, 0.0, 0.0));
        vec3 side = vec3(-along.z, 0.0, along.x);
        N = normalize(along * N.x + vec3(0.0, N.y, 0.0) + side * N.z);

        // Colour: peaty brown-green in the shallows, deep green-blue in pools.
        float d = max(depth, 0.0);
        vec3 shallow = vec3(0.12, 0.13, 0.075), deep = vec3(0.012, 0.045, 0.05);
        vec3 body = mix(shallow, deep, 1.0 - exp(-d * 0.9));
        float edge = abs(vUv.y) / max(hw, 0.5);
        // White water: over rapids, and where fast water meets the banks.
        // It stands in fixed places (over rocks and ledges) while its bubbles
        // run through it, so the sites come from an unmoving sample.
        float f0 = waveFoam(q * 2.3 - drift0 * 0.25), f1 = waveFoam(q * 2.3 - drift1 * 0.25 + 0.5);
        float foamTex = mix(f0, f1, 1.0 - wgt);
        float siteA = waveFoam(vUv * vec2(1.0 / 16.0, 1.0 / 7.0) + 0.13);
        float siteB = waveFoam(vUv * vec2(1.0 / 6.0, 1.0 / 3.1) + 0.71);
        float site = smoothstep(0.5, 0.78, siteA * 0.6 + siteB * 0.4 + rapid * 0.22 - 0.08);
        float churn = rapid * site * smoothstep(0.32, 0.75, foamTex);
        // Faint flecks over the rest of the rapid, so it is never glassy.
        churn += rapid * 0.3 * smoothstep(0.72, 0.92, foamTex);
        float bankFoam = smoothstep(0.82, 1.0, edge) * smoothstep(0.9, 2.2, speed) * smoothstep(0.55, 0.85, foamTex);
        // Drifting foam trails below white water, carried on the flow phases.
        vec2 qs = vUv * vec2(1.0 / 11.0, 1.0 / 1.3) + 0.4;
        float sA = waveFoam(qs - drift0 / 11.0), sB = waveFoam(qs - drift1 / 11.0 + 0.29);
        float streaks = smoothstep(0.8, 0.96, mix(sA, sB, 1.0 - wgt)) * smoothstep(0.7, 1.6, speed) * (0.12 + 0.3 * rapid);
        float foam = clamp(churn + bankFoam + streaks, 0.0, 1.0);
        float crest = clamp(N.x * N.x + N.z * N.z, 0.0, 1.0) * 4.0;
        float fres;
        vec3 col = waterLight(body, vWorld, N, crest, fres);
        vec3 foamCol = vec3(0.82, 0.86, 0.84) * (0.1 + 0.9 * uDaylight);
        col = mix(col, foamCol, foam * 0.85);
        // Clear in the shallows (the bed shows), opaque when deep; and
        // reflections and foam are opaque wherever they are.
        float clarity = 1.0 - exp(-d * 1.5);
        float alpha = clamp(0.18 + 0.8 * clarity, 0.0, 0.96);
        alpha = max(alpha, max(fres * 0.9, foam * 0.9));
        alpha *= smoothstep(-0.05, 0.12, depth);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return { mesh, material };
}

/**
 * Lakes and the sea: one material for any flat water surface. Waves are the
 * shared normal map at three scales drifting on the wind; the sea has a swell
 * that builds offshore. Depth from the ground under each pixel colours the
 * water (turquoise-green over sand at sea, peaty in the lakes), lets the bed
 * show through the shallows, and laps foam up and down every shore.
 * @param {object} o
 * @param {object} o.uniforms        shared atmosphere uniforms
 * @param {object} o.groundUniforms  the detail terrain's uniforms
 * @param {THREE.Texture} o.normalMap
 * @param {number} o.seaFromX        the sea lies east of here
 */
export function createStillWater(THREE, o) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...o.uniforms, ...o.groundUniforms, uTime: { value: 0 }, uDaylight: { value: 1 }, uWaterNormal: { value: o.normalMap }, uSeaGlow: { value: 0 } },
    vertexShader: /* glsl */`
      uniform float uTime;
      varying vec3 vWorld;
      ${WATER_GROUND_GLSL}
      void main() {
        vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
        // Swell builds in deep water at sea; in the shallows the surface
        // stays close to sea level so troughs never bare the seabed.
        float offshore = step(${o.seaFromX.toFixed(1)}, p.x) * smoothstep(2.5, 7.5, p.y - waterGround(p.xz));
        p.y += (sin(p.x * 0.012 + uTime * 0.42) * 0.42 + sin(p.z * 0.019 - uTime * 0.31 + p.x * 0.006) * 0.24) * offshore;
        vWorld = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform float uSeaGlow;
      varying vec3 vWorld;
      ${WATER_GLSL}
      ${WATER_GROUND_GLSL}
      void main() {
        vec2 p = vWorld.xz;
        float sea = smoothstep(${(o.seaFromX - 200).toFixed(1)}, ${(o.seaFromX + 50).toFixed(1)}, p.x);
        float depth = vWorld.y - waterGround(p);
        // The seabed's slope from screen-space derivatives (taken outside any
        // branch): solve for the gradient of depth across the surface.
        vec2 ax = dFdx(p), ay = dFdy(p);
        float ddx = dFdx(depth), ddy = dFdy(depth);
        float det = ax.x * ay.y - ax.y * ay.x;
        vec2 grad = abs(det) > 1e-6 ? vec2(ddx * ay.y - ddy * ax.y, ax.x * ddy - ay.x * ddx) / det : vec2(0.05);
        if (depth < -0.4) discard;
        // Waves: broad, middle and fine, each drifting its own way; they calm
        // with distance (where they would only shimmer) and in the shallows.
        float dist = length(vWorld - cameraPosition);
        float t = uTime;
        vec3 n1 = waveN(p / 61.0 + t * vec2(0.0042, 0.0019));
        vec3 n2 = waveN(p / 17.0 + t * vec2(-0.0063, 0.0081) + 0.37);
        vec3 n3 = waveN(p / 4.3 + t * vec2(0.021, -0.013) + 0.71);
        float rough = mix(0.55, 1.0, sea) * mix(0.55, 1.0, smoothstep(0.0, 2.5, depth));
        float far = 1.0 / (1.0 + dist / 260.0);
        vec2 slope = (n1.xz * 0.9 + n2.xz * 0.55 * (0.4 + 0.6 * far) + n3.xz * 0.35 * far) * rough;
        vec3 N = normalize(vec3(slope.x, 1.0, slope.y));
        float d = max(depth, 0.0);
        vec3 shallow = mix(vec3(0.1, 0.11, 0.07), vec3(0.06, 0.17, 0.15), sea);
        vec3 deep = mix(vec3(0.01, 0.04, 0.045), vec3(0.008, 0.05, 0.07), sea);
        vec3 body = mix(shallow, deep, 1.0 - exp(-d * mix(0.45, 0.22, sea)));
        float crest = clamp(dot(slope, slope), 0.0, 1.0) * 3.0;
        float fres;
        vec3 col = waterLight(body, vWorld, N, crest, fres);
        // Foam lapping the shore: a swash line that runs up and back, broken
        // up, measured in metres from the waterline (so it is as wide on a
        // flat beach as under a cliff); at sea, a fainter line of breakers.
        float shoreFoam = 0.0;
        if (depth < 3.0) {
          float run = max(depth, 0.0) / max(length(grad), 0.006);
          float lap = 0.5 + 0.5 * sin(t * mix(0.8, 0.5, sea) + dot(p, vec2(0.021, 0.013)) + waveFoam(p / 90.0) * 6.0);
          float swash = mix(0.6, 5.0, sea) * lap;
          float foamTex = waveFoam(p / 5.0 + t * vec2(0.012, 0.005));
          float line = 1.0 - smoothstep(0.0, mix(0.7, 2.6, sea), abs(run - swash));
          float breakers = sea * (1.0 - smoothstep(0.0, 6.0, abs(run - 22.0 - 6.0 * lap))) * 0.55;
          shoreFoam = clamp(line + breakers, 0.0, 1.0) * smoothstep(0.38, 0.72, foamTex + 0.15 * line) * mix(0.55, 0.9, sea);
        }
        col = mix(col, vec3(0.8, 0.84, 0.82) * (0.1 + 0.9 * uDaylight), shoreFoam);
        // Sea sparkle: on some warm nights the plankton in the sea light up
        // blue wherever the water is broken, brightest in the swash.
        float seaGlow = 0.0;
        if (uSeaGlow > 0.001 && sea > 0.01 && depth < 6.0) {
          vec2 cell = floor(p * 2.2);
          float h1 = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
          float spark = step(0.93, h1) * pow(0.5 + 0.5 * sin(t * (2.0 + 5.0 * h1) + h1 * 60.0), 6.0);
          seaGlow = (shoreFoam * 1.6 + spark * 0.8 * (1.0 - smoothstep(1.0, 6.0, depth)) * (0.4 + shoreFoam)) * sea * uSeaGlow;
          col += vec3(0.06, 0.42, 1.0) * seaGlow * 1.6;
        }
        // The bed shows through the shallows; deep water and reflections are
        // opaque; the very edge fades out into the wet shore.
        float clarity = 1.0 - exp(-d * mix(1.1, 0.7, sea));
        float alpha = max(clamp(0.12 + 0.86 * clarity, 0.0, 0.97), max(fres * 0.9, max(shoreFoam, min(1.0, seaGlow))));
        alpha *= smoothstep(-0.04, 0.1, depth) + shoreFoam * (1.0 - smoothstep(-0.04, 0.1, depth));
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
}
