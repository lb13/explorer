// Rain for Explorer: GPU-animated streaks in a box that wraps around the
// camera. Each drop has a fixed place in the world (it does not move with the
// camera), so turning your head shows parallax rather than a pasted overlay.
// One draw call; drops beyond the current intensity collapse to nothing.

export function createRain(THREE, { scene, isMobile }) {
  const COUNT = isMobile ? 3500 : 9000;
  const BOX = new THREE.Vector3(44, 26, 44);
  let s = 0x5eed1234;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);

  const pos = new Float32Array(COUNT * 2 * 3);
  const seed = new Float32Array(COUNT * 2 * 2);
  for (let i = 0; i < COUNT; i++) {
    const x = rand(), y = rand(), z = rand(), keep = rand(), speed = rand();
    for (let e = 0; e < 2; e++) {
      const v = i * 2 + e;
      pos.set([x, y, z], v * 3);
      seed.set([keep, e === 0 ? speed : speed + 2.0], v * 2);   // y > 1 marks the tail vertex
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 2));

  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uBox: { value: BOX },
      uRain: { value: 0 },
      uDrift: { value: new THREE.Vector2(1.5, 0.6) },
      uColour: { value: new THREE.Color(0.6, 0.65, 0.7) }
    },
    vertexShader: /* glsl */`
      attribute vec2 aSeed;
      uniform float uTime;
      uniform vec3 uCam;
      uniform vec3 uBox;
      uniform float uRain;
      uniform vec2 uDrift;
      varying float vAlpha;
      void main() {
        float tail = step(1.5, aSeed.y);
        float speed = 8.5 + fract(aSeed.y) * 3.0;
        vec3 vel = vec3(uDrift.x, -speed, uDrift.y);
        vec3 p = position * uBox + vel * uTime;
        // Wrap into a box centred on the camera.
        vec3 rel = mod(p - uCam + 0.5 * uBox, uBox) - 0.5 * uBox;
        vec3 world = uCam + rel - vel * tail * 0.045;
        float keep = step(aSeed.x, uRain);
        float d = length(rel);
        vAlpha = keep * smoothstep(0.6, 2.5, d) * (1.0 - smoothstep(14.0, 21.0, d)) * (1.0 - tail * 0.85);
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        if (keep < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColour;
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(uColour, vAlpha * 0.42);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const lines = new THREE.LineSegments(geo, material);
  lines.frustumCulled = false;
  lines.renderOrder = 5;
  lines.visible = false;
  scene.add(lines);

  function update(time, camera, rain, wind, lightColour) {
    lines.visible = rain > 0.01;
    if (!lines.visible) return;
    const u = material.uniforms;
    u.uTime.value = time;
    u.uCam.value.copy(camera.position);
    u.uRain.value = rain;
    u.uDrift.value.set(0.6 + 4.5 * wind, 0.3 + 1.6 * wind);   // downwind, matching the grass
    u.uColour.value.copy(lightColour);
  }

  return { update, mesh: lines };
}
