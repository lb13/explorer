// Waterfall spray for Explorer.
//
// rivers.js turns the steepest reaches into stairs of falls and plunge
// pools. Here each fall gets its spray: puffs of mist thrown up from the
// foot of the drop, billowing and drifting downstream and downwind before
// they thin away, more and higher for a bigger fall. One point cloud for the
// whole world, animated entirely in the vertex shader.

const VERT = /* glsl */`
attribute vec4 aSeed;      // phase, side, rise, size
attribute vec3 aDir;       // downstream direction (xz), fall height
uniform float uTime;
uniform float uWind;
uniform float uPixel;
uniform vec3 uCam;
varying float vAlpha;
void main() {
  float drop = aDir.z;
  // Each puff lives a few seconds, staggered.
  float life = 2.6 + aSeed.z * 1.8;
  float t = fract(uTime / life + aSeed.x);
  vec3 p = position;
  vec2 down = aDir.xy;
  vec2 side = vec2(-down.y, down.x);
  // Thrown up and out from the plunge, slowing and spreading as it goes.
  float rise = (0.25 + 0.45 * aSeed.z) * drop * (1.0 - (1.0 - t) * (1.0 - t));
  p.y += 0.3 + rise;
  p.xz += down * (1.0 + 5.0 * t + 0.4 * drop * t) + side * aSeed.y * (0.6 + 2.4 * t);
  p.x += uWind * 3.0 * t;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = length(p - uCam);
  // In, then out; and only near enough to matter.
  vAlpha = smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.45, 1.0, t)) * (1.0 - smoothstep(220.0, 380.0, dist));
  float size = (0.8 + 1.6 * aSeed.w) * (0.6 + 2.2 * t) * (0.6 + 0.08 * drop);
  gl_PointSize = clamp(size * uPixel / max(1.0, -mv.z), 0.0, 160.0);
}`;

const FRAG = /* glsl */`
uniform vec3 uLight;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = dot(c, c) * 4.0;
  if (r > 1.0) discard;
  float a = (1.0 - r) * (1.0 - r) * vAlpha * 0.32;
  gl_FragColor = vec4(uLight, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * @param {object} o
 * @param {{x:number,z:number,y:number,drop:number,river:object,i:number}[]} o.falls
 * @param {THREE.Scene} o.scene
 */
export function createFalls(THREE, o) {
  const hash = (a, b) => { const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return h - Math.floor(h); };
  const pos = [], seed = [], dir = [];
  o.falls.forEach((f, n) => {
    const S = f.river.S, w = S.w[f.i];
    const count = Math.round(Math.min(70, 14 + f.drop * 4 + w * 2));
    for (let k = 0; k < count; k++) {
      pos.push(S.x[f.i], f.y, S.z[f.i]);
      seed.push(hash(n, k), (hash(k, n + 7) - 0.5) * Math.max(1.5, w * 0.6), hash(n + 3, k * 2), hash(k + 11, n));
      dir.push(S.tx[f.i], S.tz[f.i], f.drop);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
  geo.setAttribute('aDir', new THREE.Float32BufferAttribute(dir, 3));
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
    uniforms: {
      uTime: { value: 0 }, uWind: { value: 0 }, uPixel: { value: 600 },
      uCam: { value: new THREE.Vector3() }, uLight: { value: new THREE.Color(1, 1, 1) }
    }
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  points.renderOrder = 2;
  points.userData.settled = true;
  o.scene.add(points);

  /** Loudness (0–1) of falling water heard at (x, z). */
  function roarAt(x, z) {
    let best = 0;
    for (const f of o.falls) {
      const d = Math.hypot(x - f.x, z - f.z);
      if (d > 180) continue;
      best = Math.max(best, Math.min(1, f.drop / 7) * (1 - Math.min(1, Math.max(0, (d - 8) / 172))) ** 1.6);
    }
    return best;
  }

  function update(time, camera, wind, light, viewportHeight) {
    const u = material.uniforms;
    u.uTime.value = time % 3600;
    u.uWind.value = wind;
    u.uCam.value.copy(camera.position);
    u.uLight.value.copy(light).multiplyScalar(2.2);
    u.uPixel.value = viewportHeight / (2 * Math.tan(camera.fov * Math.PI / 360));
  }

  return { points, update, roarAt, count: pos.length / 3 };
}
