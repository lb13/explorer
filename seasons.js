// The time of year, seen in the land.
//
// Everything follows the real date (northern hemisphere), like the sun and
// moon: broadleaf woods come into fresh leaf in spring, grass dries golden
// in late summer, the woods turn gold, orange and red through autumn and
// stand bare in winter, and in winter the snowline comes down the hills,
// dusting conifers and burying grass and low plants.
//
// It is all done in shaders from a handful of shared uniforms, so nothing
// about the world's layout changes: the same land, in a different season.
// Add ?season=MM-DD to the URL to see another time of year.

// [day of year, value] keyframes, wrapping round the year.
const TRACKS = {
  // Autumn colour in the broadleaf woods (held through winter for the few
  // leaves that hang on; gone when the new leaves open).
  autumn: [[0, 1], [100, 1], [112, 0], [245, 0], [268, 0.3], [292, 0.85], [305, 1], [366, 1]],
  // How much of the canopy has fallen.
  leafFall: [[0, 1], [96, 1], [126, 0], [292, 0], [318, 0.6], [336, 1], [366, 1]],
  // Fresh, yellow-green new growth.
  spring: [[0, 0], [100, 0], [126, 1], [160, 0.55], [186, 0], [366, 0]],
  // Late-summer grass drying golden.
  dry: [[0, 0], [182, 0], [215, 0.65], [245, 0.65], [276, 0], [366, 0]],
  // Winter dullness: straw-coloured grass, dark conifers.
  winter: [[0, 1], [52, 1], [88, 0], [305, 0], [340, 1], [366, 1]],
  // Snowline in metres. It climbs through spring and lies highest in late
  // summer (only the tops keep snow, in drifts on their shaded sides), then
  // comes down the hills again from October.
  snowLine: [[0, 112], [32, 100], [62, 140], [92, 205], [122, 265], [160, 320], [230, 340], [270, 335], [300, 290], [326, 215], [352, 140], [366, 112]]
};

function sample(track, d) {
  for (let i = 1; i < track.length; i++) {
    if (d <= track[i][0]) {
      const [d0, v0] = track[i - 1], [d1, v1] = track[i];
      const t = (d - d0) / Math.max(1e-6, d1 - d0);
      const s = t * t * (3 - 2 * t);
      return v0 + (v1 - v0) * s;
    }
  }
  return track[track.length - 1][1];
}

/** Day of the year (0–365, fractional) of a date, in local time. */
export function dayOfYear(date) {
  const start = new Date(date.getFullYear(), 0, 1);
  return (date - start) / 86400000;
}

// Shared GLSL: uniform declarations and helpers. Guarded, so a shader can
// receive it from more than one patch.
const DECL = /* glsl */`
#ifndef SEASON_DECL
#define SEASON_DECL
uniform float uAutumn;
uniform float uLeafFall;
uniform float uSpring;
uniform float uDry;
uniform float uWinter;
uniform float uSnowLine;
float seaHash(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 19.19); return fract(p.x * p.y); }
float seaNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(seaHash(i), seaHash(i + vec2(1, 0)), f.x), mix(seaHash(i + vec2(0, 1)), seaHash(i + vec2(1, 1)), f.x), f.y);
}
// Lying snow at a world point (0–1), on ground facing up by 'up' (0–1) and
// north by 'north' (−1 sunny south face … 1 shaded north face).
float seasonSnowA(vec3 p, float up, float north) {
  float line = uSnowLine + 22.0 * sin(p.x * 0.0041) * cos(p.z * 0.0053) + 10.0 * sin(p.x * 0.023 + p.z * 0.019);
  line += (seaNoise(p.xz * 0.05) - 0.5) * 26.0 + (seaNoise(p.xz * 0.4) - 0.5) * 6.0;
  // The edge is ragged: snow lingers in drifts and hollows below the main
  // cover, and longer on shaded slopes than sunny ones.
  float drift = seaNoise(p.xz * 0.021 + 3.7) * 0.6 + seaNoise(p.xz * 0.083) * 0.4;
  line += (drift - 0.5) * 48.0 - 26.0 * north;
  return smoothstep(line, line + 10.0, p.y) * smoothstep(0.62, 0.86, up);
}
float seasonSnow(vec3 p, float up) { return seasonSnowA(p, up, 0.0); }
vec3 seaHue(vec3 c, vec3 hue, float brighten) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return hue * (l / max(1e-4, dot(hue, vec3(0.2126, 0.7152, 0.0722)))) * brighten;
}
// Grass and green ground through the year.
vec3 seasonGrass(vec3 c) {
  float green = clamp((c.g - max(c.r, c.b)) / max(c.g, 1e-4) * 3.0, 0.0, 1.0);
  vec3 g = c;
  g = mix(g, g * vec3(1.06, 1.16, 0.82), uSpring * 0.6 * green);
  g = mix(g, seaHue(c, vec3(0.62, 0.5, 0.2), 1.12), uDry * 0.55 * green);
  g = mix(g, seaHue(c, vec3(0.5, 0.42, 0.24), 0.92), uWinter * 0.7 * green);
  return g;
}
const vec3 SEASON_SNOW = vec3(0.8, 0.84, 0.9);
#endif
`;

/**
 * @param {typeof import('three')} THREE
 * @param {{ override?: string|null }} [o]  'MM-DD' to pin the date
 */
export function createSeasons(THREE, o = {}) {
  // Bare-twig sprays, used on leaf cards once their leaves have fallen.
  function twigTexture(size = 256) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d');
    let seed = 0x7a1c;
    const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    g.strokeStyle = '#fff'; g.lineCap = 'round';
    const branch = (x, y, a, len, w, depth) => {
      const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
      g.lineWidth = w;
      g.beginPath(); g.moveTo(x, y);
      g.quadraticCurveTo((x + x2) / 2 + (r() - 0.5) * len * 0.3, (y + y2) / 2 + (r() - 0.5) * len * 0.3, x2, y2);
      g.stroke();
      if (depth <= 0) return;
      const n = 2 + (r() < 0.4 ? 1 : 0);
      for (let i = 0; i < n; i++) branch(x2, y2, a + (r() - 0.5) * 1.3, len * (0.55 + r() * 0.2), Math.max(1, w * 0.62), depth - 1);
    };
    for (let k = 0; k < 4; k++) branch(size / 2, size / 2, k / 4 * Math.PI * 2 + r(), size * 0.2, 4.5, 3);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    return t;
  }
  const uniforms = {
    uTwigTex: { value: null },
    uAutumn: { value: 0 }, uLeafFall: { value: 0 }, uSpring: { value: 0 },
    uDry: { value: 0 }, uWinter: { value: 0 }, uSnowLine: { value: 335 }
  };
  const state = { day: 0, autumn: 0, leafFall: 0, spring: 0, dry: 0, winter: 0, snowLine: 335, baseSnowLine: 335, name: '' };
  // Fresh snow from the weather can bring the line lower for a while.
  let freshLine = Infinity;
  let override = null;
  function setOverride(s) {
    const m = /^(\d{1,2})-(\d{1,2})$/.exec(s || '');
    override = m ? dayOfYear(new Date(2025, +m[1] - 1, +m[2], 12)) : null;
  }
  setOverride(o.override);

  function update(date = new Date()) {
    const d = override ?? dayOfYear(date);
    state.day = d;
    for (const k of Object.keys(TRACKS)) {
      state[k] = sample(TRACKS[k], d);
      uniforms['u' + k[0].toUpperCase() + k.slice(1)].value = state[k];
    }
    state.baseSnowLine = state.snowLine;
    setFreshSnow(freshLine);
    state.name = d < 59 || d >= 335 ? 'winter' : d < 152 ? 'spring' : d < 244 ? 'summer' : 'autumn';
    return state;
  }
  function setFreshSnow(line) {
    freshLine = line;
    state.snowLine = uniforms.uSnowLine.value = Math.min(state.baseSnowLine, line);
  }
  update();

  /**
   * Patch a material for the seasons.
   * kind: 'leafCards' (broadleaf card crowns; needs geometry attribute aCard),
   *       'leafFar' (distant broadleaf blobs), 'conifer', 'grass' (instanced
   *       grass and low plants), 'plant' (shrubs, reeds, heather), 'ground'
   *       (terrain; expects the varying vGroundWorld), 'grassField'.
   */
  function apply(material, kind) {
    const previous = material.onBeforeCompile;
    const previousKey = material.customProgramCacheKey();
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      let v = shader.vertexShader, f = shader.fragmentShader;
      v = v.replace('#include <common>', '#include <common>\n' + DECL);
      f = f.replace('#include <common>', '#include <common>\n' + DECL);
      const inst = 'instanceMatrix';
      if (kind === 'leafCards') {
        if (!uniforms.uTwigTex.value) uniforms.uTwigTex.value = twigTexture();
        shader.uniforms.uTwigTex = uniforms.uTwigTex;
        f = f.replace('#include <common>', '#include <common>\nuniform sampler2D uTwigTex;');
      }
      if (kind === 'grassField') {
        v = v.replace('float gfS = uTuftScale', `float gfSnow = seasonSnow(vec3(gfWorld.x, gfTerrainHeight(gfWorld), gfWorld.y), 1.0);
float gfS = (1.0 - smoothstep(0.25, 0.7, gfSnow)) * uTuftScale`)
          .replace('vGrassH = position.y;', 'vGrassH = position.y;\nvGrassCol = seasonGrass(vGrassCol);');
      } else if (kind === 'ground') {
        f = f.replace('#include <color_fragment>', `#include <color_fragment>
  {
    // The smooth vertex normal: per-triangle facets would make the snow blocky.
    vec3 sgN = normalize((vec4(vNormal, 0.0) * viewMatrix).xyz);
    float sgSnow = seasonSnowA(vGroundWorld, sgN.y, clamp(-sgN.z * 2.5, -1.0, 1.0));
    diffuseColor.rgb = mix(seasonGrass(diffuseColor.rgb), SEASON_SNOW, sgSnow);
  }`);
      } else {
        // Instance-level values: a per-plant random and its base in the world.
        v = v.replace('#include <common>', `#include <common>
varying float vSeaJ;
varying vec3 vSeaWorld;
varying float vSeaUp;
${kind === 'leafCards' ? 'attribute float aCard;\nvarying float vSeaCard;' : ''}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  #ifdef USE_INSTANCING
  vec3 seaBase = (modelMatrix * ${inst} * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 seaUpV = (modelMatrix * ${inst} * vec4(normal, 0.0)).xyz;
  #else
  vec3 seaBase = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 seaUpV = (modelMatrix * vec4(normal, 0.0)).xyz;
  #endif
  vSeaJ = fract(sin(dot(seaBase.xz, vec2(41.31, 17.77))) * 9731.17);
  vSeaUp = normalize(seaUpV).y;
  ${kind === 'leafCards' ? 'vSeaCard = aCard;' : ''}
  ${kind === 'leafFar' ? 'transformed *= 1.0 - 0.22 * uLeafFall;' : ''}
  ${kind === 'grass' || kind === 'plant' ? `
  // Buried where the snow lies.
  float seaSnowHere = seasonSnow(seaBase, 1.0);
  transformed *= 1.0 - smoothstep(0.25, 0.75, seaSnowHere) * ${kind === 'grass' ? '1.0' : '0.75'};` : ''}
  #ifdef USE_INSTANCING
  vSeaWorld = (modelMatrix * ${inst} * vec4(transformed, 1.0)).xyz;
  #else
  vSeaWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
  #endif
}`);
        f = f.replace('#include <common>', `#include <common>
varying float vSeaJ;
varying vec3 vSeaWorld;
varying float vSeaUp;
${kind === 'leafCards' ? 'varying float vSeaCard;' : ''}`);
        let body = '';
        if (kind === 'leafCards' || kind === 'leafFar') body = `
    // Each tree turns, and drops its leaves, in its own time.
    float turn = smoothstep(vSeaJ * 0.45, vSeaJ * 0.45 + 0.55, uAutumn);
    vec3 hue = vSeaJ < 0.3 ? vec3(0.66, 0.44, 0.05) : vSeaJ < 0.55 ? vec3(0.7, 0.24, 0.03) : vSeaJ < 0.72 ? vec3(0.5, 0.08, 0.03) : vec3(0.4, 0.24, 0.07);
    vec3 c = diffuseColor.rgb;
    c = mix(c, c * vec3(1.12, 1.22, 0.74), uSpring * 0.75);
    c = mix(c, seaHue(diffuseColor.rgb, hue, 1.25), turn);
    float fall = clamp(uLeafFall * 1.25 - vSeaJ * 0.25, 0.0, 1.0);
    ${kind === 'leafCards' ? `
    // Where the leaves have fallen the card shows bare twigs; the few
    // leaves that hang on are dead brown.
    c = mix(c, seaHue(diffuseColor.rgb, vec3(0.32, 0.2, 0.1), 0.9), fall * 0.85);
    #ifdef USE_MAP
    if (vSeaCard < fall * 0.88) {
      vec2 tc = vMapUv * 256.0;
      float tlod = 0.5 * log2(max(max(dot(dFdx(tc), dFdx(tc)), dot(dFdy(tc), dFdy(tc))), 1.0));
      diffuseColor.a = clamp(texture2D(uTwigTex, vMapUv).a * (1.0 + tlod * 0.35), 0.0, 1.0);
      c = vec3(0.075, 0.062, 0.052) * (0.85 + 0.3 * vSeaJ);
    }
    #endif` : `
    // From afar a bare wood is a grey-brown haze of twigs.
    c = mix(c, seaHue(diffuseColor.rgb, vec3(0.22, 0.19, 0.18), 1.3), fall * 0.9);`}
    diffuseColor.rgb = c;`;
        else if (kind === 'conifer') body = `
    vec3 c = diffuseColor.rgb * (1.0 - 0.18 * uWinter);
    // Snow caught on the upper sides of the boughs.
    float s = seasonSnow(vec3(vSeaWorld.x, vSeaWorld.y - 4.0, vSeaWorld.z), 1.0) * smoothstep(-0.1, 0.6, vSeaUp);
    s *= 0.55 + 0.45 * seaNoise(vSeaWorld.xz * 3.1 + vSeaWorld.y * 2.3);
    diffuseColor.rgb = mix(c, SEASON_SNOW * 0.9, clamp(s * 1.2, 0.0, 0.85));`;
        else if (kind === 'grass') body = `
    diffuseColor.rgb = seasonGrass(diffuseColor.rgb);`;
        else if (kind === 'plant') body = `
    vec3 c = diffuseColor.rgb;
    c = mix(c, seaHue(diffuseColor.rgb, vec3(0.5, 0.26, 0.08), 1.0), uAutumn * (1.0 - uWinter) * 0.45 * step(0.4, vSeaJ));
    c = mix(c, seaHue(diffuseColor.rgb, vec3(0.38, 0.3, 0.2), 0.9), uWinter * 0.55);
    c = mix(c, c * vec3(1.05, 1.12, 0.85), uSpring * 0.5);
    diffuseColor.rgb = c;`;
        f = f.replace('#include <color_fragment>', `#include <color_fragment>
  {${body}
  }`);
      }
      shader.vertexShader = v; shader.fragmentShader = f;
    };
    material.customProgramCacheKey = () => previousKey + '|season:' + kind;
    material.needsUpdate = true;
    return material;
  }

  return { uniforms, state, update, apply, setOverride, setFreshSnow };
}
