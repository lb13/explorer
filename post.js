// Post-processing: the scene is drawn into a high-range buffer, then put on
// screen in one pass with bloom, light shafts, the filmic tone curve, a light
// grade, a vignette and (on phones, where the scene has no multisampling)
// FXAA.
//
// Drawing into a render target, three.js leaves the scene in linear light with
// no tone mapping, so the tone curve here is three's own ACES fit with the
// renderer's exposure: with bloom and the grade turned down the picture is the
// same as drawing straight to the screen.

const FULL_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// Bright parts of the frame, quartered with a 4-tap filter. Each tap is
// weighted down by its brightness (Karis) so the sun's few pixels don't
// flicker. Alpha carries the light-shaft source: bright sky round the sun.
const BRIGHT_FRAG = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uExposure, uThreshold, uKnee;
uniform vec2 uSun;
uniform float uAspect, uShaftOn;
varying vec2 vUv;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main() {
  vec3 s = vec3(0.0); float wsum = 0.0, shaft = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i == 0 || i == 2 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0) * uTexel;
    vec3 c = min(texture2D(tSrc, vUv + o).rgb * uExposure, vec3(40.0));
    float l = luma(c);
    float w = 1.0 / (1.0 + l);
    s += c * w; wsum += w;
    shaft += smoothstep(0.75, 2.5, l);
  }
  vec3 c = s / wsum;
  float l = luma(c);
  float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float k = max(soft, l - uThreshold) / max(l, 1e-4);
  vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
  float nearSun = 1.0 - smoothstep(0.05, 0.5, length(d));
  gl_FragColor = vec4(c * k / uExposure, shaft * 0.25 * nearSun * uShaftOn);
}`;

// Separable Gaussian, 9 taps in 5 bilinear fetches.
const BLUR_FRAG = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tSrc, vUv) * 0.2270270270;
  c += texture2D(tSrc, vUv + uDir * 1.3846153846) * 0.3162162162;
  c += texture2D(tSrc, vUv - uDir * 1.3846153846) * 0.3162162162;
  c += texture2D(tSrc, vUv + uDir * 3.2307692308) * 0.0702702703;
  c += texture2D(tSrc, vUv - uDir * 3.2307692308) * 0.0702702703;
  gl_FragColor = c;
}`;

// Halve again for the wide glow.
const DOWN_FRAG = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  gl_FragColor = 0.25 * (texture2D(tSrc, vUv + vec2(-1.0, -1.0) * uTexel) + texture2D(tSrc, vUv + vec2(1.0, -1.0) * uTexel)
    + texture2D(tSrc, vUv + vec2(-1.0, 1.0) * uTexel) + texture2D(tSrc, vUv + vec2(1.0, 1.0) * uTexel));
}`;

// Light shafts: the bright sky round the sun smeared out from it, so whatever
// stands against it (ridges, trees, cloud edges) leaves dark rays.
const SHAFT_FRAG = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uSun;
uniform float uJitter;
varying vec2 vUv;
const int N = 40;
void main() {
  vec2 step = (vUv - uSun) * (0.92 / float(N));
  vec2 uv = vUv - step * uJitter;
  float s = 0.0, w = 1.0;
  for (int i = 0; i < N; i++) {
    s += texture2D(tSrc, uv).a * w;
    w *= 0.955;
    uv -= step;
  }
  gl_FragColor = vec4(vec3(s / float(N) * 3.0), 1.0);
}`;

const COMPOSITE_FRAG = /* glsl */`
uniform sampler2D tScene, tBloomA, tBloomB, tShaft;
uniform vec2 uTexel, uSun;
uniform float uExposure, uBloom, uShaft, uWarm, uVignette, uAspect, uFrame;
uniform vec3 uShaftColour;
varying vec2 vUv;

vec3 RRTAndODTFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 aces(vec3 color) {
  const mat3 IN = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 OUT = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  color *= uExposure / 0.6;
  return clamp(OUT * RRTAndODTFit(IN * color), 0.0, 1.0);
}
vec3 toSRGB(vec3 c) {
  return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// Tone-compressed brightness, for finding edges.
float edgeLuma(vec3 c) { float l = luma(c) * uExposure; return l / (1.0 + l); }

vec3 sceneColour() {
#ifdef FXAA
  vec3 nw = texture2D(tScene, vUv + vec2(-1.0, -1.0) * uTexel).rgb;
  vec3 ne = texture2D(tScene, vUv + vec2(1.0, -1.0) * uTexel).rgb;
  vec3 sw = texture2D(tScene, vUv + vec2(-1.0, 1.0) * uTexel).rgb;
  vec3 se = texture2D(tScene, vUv + vec2(1.0, 1.0) * uTexel).rgb;
  vec3 m = texture2D(tScene, vUv).rgb;
  float lNW = edgeLuma(nw), lNE = edgeLuma(ne), lSW = edgeLuma(sw), lSE = edgeLuma(se), lM = edgeLuma(m);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  if (lMax - lMin < max(0.04, lMax * 0.12)) return m;
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
  float reduce = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -8.0, 8.0) * uTexel;
  vec3 a = 0.5 * (texture2D(tScene, vUv - dir * 0.1667).rgb + texture2D(tScene, vUv + dir * 0.1667).rgb);
  vec3 b = 0.5 * a + 0.25 * (texture2D(tScene, vUv - dir * 0.5).rgb + texture2D(tScene, vUv + dir * 0.5).rgb);
  float lB = edgeLuma(b);
  return (lB < lMin || lB > lMax) ? a : b;
#else
  return texture2D(tScene, vUv).rgb;
#endif
}

void main() {
  vec3 c = sceneColour();
  c += (texture2D(tBloomA, vUv).rgb * 0.6 + texture2D(tBloomB, vUv).rgb * 0.4) * uBloom;
#ifdef SHAFTS
  c += texture2D(tShaft, vUv).r * uShaft * uShaftColour / max(uExposure, 1e-3);
#endif
  c = aces(c);
  // Grade: a touch more colour, and warmer light when the sun is low.
  float l = luma(c);
  c = max(mix(vec3(l), c, 1.06), 0.0);
  c *= mix(vec3(1.0), vec3(1.035, 1.0, 0.95), uWarm);
  c = toSRGB(clamp(c, 0.0, 1.0));
  // A gentle S-curve in display space.
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.14);
  // Vignette.
  vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
  c *= 1.0 - uVignette * smoothstep(0.25, 1.0, length(d) / length(vec2(uAspect, 1.0) * 0.5));
  // Dither away banding in the sky.
  vec2 q = gl_FragCoord.xy + uFrame * vec2(17.0, 31.0);
  float n = fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453) + fract(sin(dot(q, vec2(39.346, 11.135))) * 24634.6345) - 1.0;
  gl_FragColor = vec4(c + n / 255.0, 1.0);
}`;

export function createPost(THREE, renderer, { isMobile = false } = {}) {
  const ext = renderer.extensions;
  const supported = renderer.capabilities.isWebGL2 && (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'));
  if (!supported) {
    return { enabled: false, render: (scene, camera) => renderer.render(scene, camera), setSize() {} };
  }
  const shafts = !isMobile;

  const rt = (w, h, opts = {}) => new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    depthBuffer: false, stencilBuffer: false, ...opts
  });
  const sceneRT = rt(1, 1, { depthBuffer: true, samples: isMobile ? 0 : 4 });
  const quarterA = rt(1, 1), quarterB = rt(1, 1);
  const eighthA = rt(1, 1), eighthB = rt(1, 1);
  const shaftRT = shafts ? rt(1, 1) : null;

  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const mat = (frag, uniforms, defines = {}) => new THREE.ShaderMaterial({
    vertexShader: FULL_VERT, fragmentShader: frag, uniforms, defines,
    depthTest: false, depthWrite: false, toneMapped: false
  });

  const bright = mat(BRIGHT_FRAG, {
    tSrc: { value: sceneRT.texture }, uTexel: { value: new THREE.Vector2() },
    uExposure: { value: 1 }, uThreshold: { value: 2.2 }, uKnee: { value: 1.2 },
    uSun: { value: new THREE.Vector2(-9, -9) }, uAspect: { value: 1 }, uShaftOn: { value: 0 }
  });
  const blur = mat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });
  const down = mat(DOWN_FRAG, { tSrc: { value: quarterA.texture }, uTexel: { value: new THREE.Vector2() } });
  const shaft = shafts ? mat(SHAFT_FRAG, { tSrc: { value: quarterA.texture }, uSun: bright.uniforms.uSun, uJitter: { value: 0 } }) : null;
  const defines = {};
  if (isMobile) defines.FXAA = '';
  if (shafts) defines.SHAFTS = '';
  const composite = mat(COMPOSITE_FRAG, {
    tScene: { value: sceneRT.texture }, tBloomA: { value: quarterA.texture }, tBloomB: { value: eighthA.texture },
    tShaft: { value: shaftRT ? shaftRT.texture : null },
    uTexel: { value: new THREE.Vector2() }, uSun: bright.uniforms.uSun,
    uExposure: bright.uniforms.uExposure, uBloom: { value: 0.09 }, uShaft: { value: 0 },
    uShaftColour: { value: new THREE.Color(1, 0.9, 0.75) },
    uWarm: { value: 0 }, uVignette: { value: 0.2 }, uAspect: bright.uniforms.uAspect, uFrame: { value: 0 }
  }, defines);

  const size = new THREE.Vector2();
  let qw = 1, qh = 1, ew = 1, eh = 1;
  function setSize() {
    renderer.getDrawingBufferSize(size);
    const w = Math.max(1, size.x), h = Math.max(1, size.y);
    sceneRT.setSize(w, h);
    qw = Math.max(1, Math.round(w / 4)); qh = Math.max(1, Math.round(h / 4));
    ew = Math.max(1, Math.round(w / 8)); eh = Math.max(1, Math.round(h / 8));
    quarterA.setSize(qw, qh); quarterB.setSize(qw, qh);
    eighthA.setSize(ew, eh); eighthB.setSize(ew, eh);
    if (shaftRT) shaftRT.setSize(qw, qh);
    bright.uniforms.uTexel.value.set(1 / w, 1 / h);
    down.uniforms.uTexel.value.set(0.5 / qw, 0.5 / qh);
    composite.uniforms.uTexel.value.set(1 / w, 1 / h);
    bright.uniforms.uAspect.value = w / h;
  }
  setSize();

  function pass(material, target) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  }
  function blurInto(a, b, w, h, spread) {
    blur.uniforms.tSrc.value = a.texture; blur.uniforms.uDir.value.set(spread / w, 0); pass(blur, b);
    blur.uniforms.tSrc.value = b.texture; blur.uniforms.uDir.value.set(0, spread / h); pass(blur, a);
  }

  const _sun = new THREE.Vector3(), _fwd = new THREE.Vector3();
  let frame = 0;
  // light: { sunDir, sunColour, shafts (0–1: clear sky, sun up), warm (0–1) }
  function render(scene, camera, light = {}) {
    const U = bright.uniforms;
    U.uExposure.value = renderer.toneMappingExposure;
    frame = (frame + 1) % 600;
    composite.uniforms.uFrame.value = frame;
    composite.uniforms.uWarm.value = light.warm || 0;

    // Where the sun is on screen, and how much it faces us.
    let shaftAmount = 0;
    if (shafts && light.sunDir && (light.shafts || 0) > 0) {
      camera.getWorldDirection(_fwd);
      const facing = _fwd.dot(light.sunDir);
      _sun.copy(light.sunDir).multiplyScalar(1000).add(camera.position).project(camera);
      if (facing > 0.1) {
        U.uSun.value.set(_sun.x * 0.5 + 0.5, _sun.y * 0.5 + 0.5);
        shaftAmount = light.shafts * THREE.MathUtils.smoothstep(facing, 0.1, 0.6)
          * (1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(_sun.x), Math.abs(_sun.y)), 1.0, 1.8));
      }
    }
    U.uShaftOn.value = shaftAmount > 0.001 ? 1 : 0;
    composite.uniforms.uShaft.value = shaftAmount * 0.5;
    if (light.sunColour) composite.uniforms.uShaftColour.value.copy(light.sunColour);

    renderer.setRenderTarget(sceneRT);
    renderer.render(scene, camera);
    const autoClear = renderer.autoClear;
    renderer.autoClear = true;
    pass(bright, quarterA);
    if (shaftAmount > 0.001) {
      shaft.uniforms.uJitter.value = (frame * 0.618) % 1;
      pass(shaft, shaftRT);
    }
    blurInto(quarterA, quarterB, qw, qh, 1);
    pass(down, eighthA);
    blurInto(eighthA, eighthB, ew, eh, 1.5);
    pass(composite, null);
    renderer.autoClear = autoClear;
  }

  return { enabled: true, render, setSize, uniforms: composite.uniforms };
}
