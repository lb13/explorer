// Rendering helpers for Explorer.

// Split world-spanning InstancedMeshes into square spatial cells.
//
// three.js culls an InstancedMesh by one bounding sphere around *all* of its
// instances. A mesh scattered across the whole 11 km map is therefore never
// culled — not by the camera and, more expensively, not by the sun's shadow
// camera either. Cells give each chunk a tight sphere so both passes skip
// everything outside their frustum.
//
// A mesh may set userData.drawDistance (metres); its chunks are hidden beyond
// that range, which suits small props that are invisible far away anyway.
export function chunkInstancedMeshes(THREE, scene, { cellSize = 1400, minCount = 60 } = {}) {
  const sources = [];
  scene.traverse(o => { if (o.isInstancedMesh && o.count >= minCount && !o.userData.noChunk) sources.push(o); });
  const chunks = [];
  for (const src of sources) {
    const buckets = new Map();
    const cell = src.userData.cellSize || cellSize;
    const arr = src.instanceMatrix.array;
    for (let i = 0; i < src.count; i++) {
      const x = arr[i * 16 + 12], z = arr[i * 16 + 14];
      const key = Math.floor(x / cell) + ',' + Math.floor(z / cell);
      let list = buckets.get(key);
      if (!list) buckets.set(key, list = []);
      list.push(i);
    }
    const parent = src.parent;
    for (const list of buckets.values()) {
      const chunk = new THREE.InstancedMesh(src.geometry, src.material, list.length);
      // Straight array copies (no per-instance objects: there can be a
      // great many instances).
      const dst = chunk.instanceMatrix.array;
      for (let j = 0; j < list.length; j++) {
        const o = list[j] * 16;
        for (let k = 0; k < 16; k++) dst[j * 16 + k] = arr[o + k];
      }
      if (src.instanceColor) {
        const sc = src.instanceColor.array;
        chunk.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
        const dc = chunk.instanceColor.array;
        for (let j = 0; j < list.length; j++) { const o = list[j] * 3; dc[j * 3] = sc[o]; dc[j * 3 + 1] = sc[o + 1]; dc[j * 3 + 2] = sc[o + 2]; }
      }
      chunk.castShadow = src.castShadow;
      chunk.receiveShadow = src.receiveShadow;
      chunk.renderOrder = src.renderOrder;
      chunk.name = src.name;
      chunk.userData = { ...src.userData };
      chunk.instanceMatrix.needsUpdate = true;
      chunk.computeBoundingSphere();
      chunk.matrixAutoUpdate = false;
      chunk.updateMatrix();
      parent.add(chunk);
      chunks.push(chunk);
    }
    parent.remove(src);
    src.dispose();
  }
  return chunks.filter(c => Number.isFinite(c.userData.drawDistance));
}

// Hide distance-limited chunks that are beyond their draw distance.
export function updateChunkVisibility(chunks, cameraPosition) {
  for (const c of chunks) {
    const s = c.boundingSphere;
    const dx = s.center.x - cameraPosition.x, dz = s.center.z - cameraPosition.z;
    const limit = c.userData.drawDistance + s.radius;
    c.visible = !c.userData.off && dx * dx + dz * dz < limit * limit;
  }
}

// Foliage shading layered on top of any existing onBeforeCompile (e.g. wind):
//  - ambient occlusion from the bottom of each instance to its top
//    (grass roots and the underside of canopies sit in shadow),
//  - per-instance brightness/hue jitter so identical meshes do not repeat,
//  - light transmission: leaves glow when the sun is behind them.
// `aoLow`/`aoHigh` give the local-space y range that maps from dark to lit.
export function addFoliageShading(material, sunDirUniform, { aoLow = -1, aoHigh = 1, aoStrength = 0.55, tipTint = null, translucency = 0.35, jitter = 0.14 } = {}) {
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey();
  const tint = tipTint ? `vec3(${tipTint.map(v => v.toFixed(3)).join(',')})` : 'vec3(1.0)';
  const params = [aoLow, aoHigh, aoStrength, translucency, jitter].map(v => v.toFixed(3));
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying float vFoliageH;
varying float vFoliageJitter;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vFoliageH = clamp((position.y - (${params[0]})) / ((${params[1]}) - (${params[0]})), 0.0, 1.0);
#ifdef USE_INSTANCING
vFoliageJitter = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
#else
vFoliageJitter = 0.5;
#endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vFoliageH;
varying float vFoliageJitter;
uniform vec3 uFoliageSunDir;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float ao = mix(1.0 - ${params[2]}, 1.0, smoothstep(0.0, 1.0, vFoliageH));
  vec3 tipTint = mix(vec3(1.0), ${tint}, vFoliageH);
  float j = (vFoliageJitter - 0.5) * ${params[4]} * 2.0;
  diffuseColor.rgb *= ao * tipTint * vec3(1.0 + j * 0.9, 1.0 + j * 0.6, 1.0 - j * 0.4);
}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{
  // Cheap transmission: brightens foliage seen against the sun.
  vec3 viewDirW = normalize(cameraPosition - vFoliageWorld);
  float back = pow(max(dot(-viewDirW, uFoliageSunDir), 0.0), 3.0);
  float sunUp = smoothstep(-0.02, 0.12, uFoliageSunDir.y);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * back * sunUp * ${params[3]} * 2.2 * vec3(1.0, 0.92, 0.72) * (0.5 + 0.5 * vFoliageH);
}`);
    // World position for the transmission term.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFoliageWorld;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
{
  vec4 fw = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  fw = instanceMatrix * fw;
  #endif
  vFoliageWorld = (modelMatrix * fw).xyz;
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFoliageWorld;');
    shader.uniforms.uFoliageSunDir = sunDirUniform;
  };
  material.customProgramCacheKey = () => previousKey + '|foliage:' + params.join(',') + tint;
  return material;
}
