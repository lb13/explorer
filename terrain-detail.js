// High-resolution terrain around the player.
//
// The world terrain is a 900×900 grid (13.3 m spacing): fine for distant
// hills, but close up it creases under low sun, chops river and shoreline
// edges into triangles, and hides the small-scale shape of the land. This
// patch renders the true ground (renderedHeight) at ~2 m spacing in a square
// around the player.
//
// Heights live in a wrap-around (toroidal) texture indexed by world grid cell,
// so moving only computes the newly exposed rows or columns. The patch
// geometry is a fixed grid whose vertex shader reads that texture. Within a
// band at its edge it blends to the coarse terrain's own height so the two
// meet without cracks; the coarse terrain discards its pixels under the patch.

export const COARSE_HEIGHT_GLSL = /* glsl */`
uniform sampler2D uCoarseHeight;
uniform float uTerrainSize;
uniform float uTerrainSeg;
float tdCoarseHeight(vec2 p) {
  float stepSize = uTerrainSize / uTerrainSeg;
  vec2 f = (p + uTerrainSize * 0.5) / stepSize;
  ivec2 i = clamp(ivec2(floor(f)), ivec2(0), ivec2(int(uTerrainSeg) - 1));
  vec2 t = f - vec2(i);
  float ha = texelFetch(uCoarseHeight, i, 0).r;
  float hd = texelFetch(uCoarseHeight, i + ivec2(1, 0), 0).r;
  float hb = texelFetch(uCoarseHeight, i + ivec2(0, 1), 0).r;
  float hc = texelFetch(uCoarseHeight, i + ivec2(1, 1), 0).r;
  if (t.x + t.y < 1.0) return ha + (hd - ha) * t.x + (hb - ha) * t.y;
  return hc + (hb - hc) * (1.0 - t.x) + (hd - hc) * (1.0 - t.y);
}`;

// Shared with other shaders (grass) that need the fine ground height.
export const DETAIL_HEIGHT_GLSL = /* glsl */`
uniform sampler2D uDetailHeight;
uniform vec2 uDetailCenter;   // centre cell (integer grid coordinates)
uniform float uDetailSpacing;
uniform float uDetailTexSize;
float tdFineAt(ivec2 cell) {
  // Integer % is undefined for negatives in GLSL ES, so wrap via floor().
  // The +0.5 keeps the quotient away from whole numbers: many mobile GPUs
  // divide by multiplying with an approximate reciprocal, so an exact
  // multiple of the texture size (e.g. 1148 / 164 = 7) could come out as
  // 6.9999, wrap to the texel one past the edge and read a height of 0. That
  // drew a deep, one-cell-wide "trench" every 410 m on phones.
  vec2 c = vec2(cell);
  ivec2 t = ivec2(c - uDetailTexSize * floor((c + 0.5) / uDetailTexSize));
  t = clamp(t, ivec2(0), ivec2(int(uDetailTexSize) - 1));
  return texelFetch(uDetailHeight, t, 0).r;
}
// Bilinear ground height at a world position (valid inside the patch).
float tdDetailHeight(vec2 p) {
  vec2 g = p / uDetailSpacing;
  ivec2 c = ivec2(floor(g));
  vec2 f = g - vec2(c);
  float h00 = tdFineAt(c), h10 = tdFineAt(c + ivec2(1, 0));
  float h01 = tdFineAt(c + ivec2(0, 1)), h11 = tdFineAt(c + ivec2(1, 1));
  return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
}`;

export function createDetailTerrain(THREE, {
  scene, baseMaterial, heightFn, coarseHeightTexture, groundTexture, terrainSize, terrainSegments, isMobile
}) {
  const spacing = isMobile ? 2.5 : 2.0;
  const half = isMobile ? 80 : 128;               // cells from centre to edge
  const morphCells = isMobile ? 12 : 16;          // blend band at the edge
  const texSize = half * 2 + 4;                   // toroidal store ≥ window
  const heights = new Float32Array(texSize * texSize);
  const heldCell = new Int32Array(texSize * texSize * 2).fill(0x7fffffff);
  const heightTexture = new THREE.DataTexture(heights, texSize, texSize, THREE.RedFormat, THREE.FloatType);
  heightTexture.needsUpdate = true;

  const uniforms = {
    uDetailHeight: { value: heightTexture },
    uDetailCenter: { value: new THREE.Vector2(1e6, 1e6) },
    uDetailSpacing: { value: spacing },
    uDetailTexSize: { value: texSize },
    uDetailHalf: { value: half },
    uDetailMorph: { value: morphCells },
    uCoarseHeight: { value: coarseHeightTexture },
    uGroundTex: { value: groundTexture },
    uTerrainSize: { value: terrainSize },
    uTerrainSeg: { value: terrainSegments }
  };

  const wrap = v => ((v % texSize) + texSize) % texSize;
  function fillCell(cx, cz) {
    const t = wrap(cz) * texSize + wrap(cx);
    if (heldCell[t * 2] === cx && heldCell[t * 2 + 1] === cz) return false;
    heldCell[t * 2] = cx; heldCell[t * 2 + 1] = cz;
    heights[t] = heightFn(cx * spacing, cz * spacing);
    return true;
  }
  // Ensure every cell in the window around (cx, cz) is present. Cells already
  // held are skipped, so a one-cell step only evaluates one row or column.
  let centreX = null, centreZ = null;
  function recentre(cx, cz) {
    let changed = false;
    if (centreX === null || Math.abs(cx - centreX) > half || Math.abs(cz - centreZ) > half) {
      for (let z = cz - half - 1; z <= cz + half + 1; z++) for (let x = cx - half - 1; x <= cx + half + 1; x++) changed = fillCell(x, z) || changed;
    } else {
      const xs = cx > centreX ? [centreX + half + 2, cx + half + 1] : [cx - half - 1, centreX - half - 2];
      const zs = cz > centreZ ? [centreZ + half + 2, cz + half + 1] : [cz - half - 1, centreZ - half - 2];
      for (let x = xs[0]; x <= xs[1]; x++) for (let z = cz - half - 1; z <= cz + half + 1; z++) changed = fillCell(x, z) || changed;
      for (let z = zs[0]; z <= zs[1]; z++) for (let x = cx - half - 1; x <= cx + half + 1; x++) changed = fillCell(x, z) || changed;
    }
    centreX = cx; centreZ = cz;
    uniforms.uDetailCenter.value.set(cx, cz);
    if (changed) heightTexture.needsUpdate = true;
  }

  // Fixed grid of integer cell offsets; the shader places it around the centre.
  const verts = half * 2 + 1;
  const positions = new Float32Array(verts * verts * 3);
  for (let j = 0; j < verts; j++) for (let i = 0; i < verts; i++) {
    const k = (j * verts + i) * 3;
    positions[k] = i - half; positions[k + 1] = 0; positions[k + 2] = j - half;
  }
  const index = [];
  for (let j = 0; j < verts - 1; j++) for (let i = 0; i < verts - 1; i++) {
    const a = j * verts + i, b = a + verts;
    // Alternate the diagonal so slopes do not show a uniform grain.
    if ((i + j) & 1) index.push(a, b, a + 1, a + 1, b, b + 1);
    else index.push(a, b, b + 1, a, b + 1, a + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: baseMaterial.roughness, metalness: 0,
    map: baseMaterial.map, vertexColors: true
  });
  const baseCompile = baseMaterial.userData.terrainShader;
  material.onBeforeCompile = (shader, renderer) => {
    baseCompile(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
${DETAIL_HEIGHT_GLSL}
${COARSE_HEIGHT_GLSL}
uniform sampler2D uGroundTex;
uniform float uDetailHalf;
uniform float uDetailMorph;
float tdHeightAt(ivec2 cell, float morph) {
  float fine = tdFineAt(cell);
  if (morph <= 0.0) return fine;
  return mix(fine, tdCoarseHeight(vec2(cell) * uDetailSpacing), morph);
}`)
      // color_vertex runs first in the standard vertex shader, so the cell,
      // height and ground colour are set up there; the normal follows.
      .replace('#include <color_vertex>', `
ivec2 tdOff = ivec2(position.xz);
ivec2 tdCell = ivec2(uDetailCenter) + tdOff;
vec2 tdWorld = vec2(tdCell) * uDetailSpacing;
float tdEdge = uDetailHalf - max(abs(position.x), abs(position.z));
float tdMorph = 1.0 - smoothstep(0.0, uDetailMorph, tdEdge);
float tdH = tdHeightAt(tdCell, tdMorph);
vec3 tdGround = texture2D(uGroundTex, (tdWorld + uTerrainSize * 0.5) / uTerrainSize).rgb;
vColor = tdGround * tdGround;`)
      .replace('#include <beginnormal_vertex>', `
// Central differences, one-sided at the outer edge of the window.
int tdL = tdOff.x > -int(uDetailHalf) ? 1 : 0, tdR = tdOff.x < int(uDetailHalf) ? 1 : 0;
int tdD = tdOff.y > -int(uDetailHalf) ? 1 : 0, tdU = tdOff.y < int(uDetailHalf) ? 1 : 0;
float tdHx = tdHeightAt(tdCell + ivec2(tdR, 0), tdMorph) - tdHeightAt(tdCell - ivec2(tdL, 0), tdMorph);
float tdHz = tdHeightAt(tdCell + ivec2(0, tdU), tdMorph) - tdHeightAt(tdCell - ivec2(0, tdD), tdMorph);
vec3 objectNormal = normalize(vec3(-tdHx / (float(tdL + tdR) * uDetailSpacing), 1.0, -tdHz / (float(tdD + tdU) * uDetailSpacing)));`)
      .replace('#include <begin_vertex>', 'vec3 transformed = vec3(tdWorld.x, tdH, tdWorld.y);')
      .replace('vGroundWorld = (modelMatrix * vec4(position, 1.0)).xyz;', 'vGroundWorld = transformed;');
  };
  material.customProgramCacheKey = () => 'detailTerrain';

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.userData.noChunk = true;
  scene.add(mesh);

  // The coarse terrain hides itself inside the patch (less a small overlap
  // band under the blended edge, so no sky shows through at the seam).
  const coarseClip = { centre: new THREE.Vector2(1e9, 1e9), halfSize: (half - 1) * spacing };
  const clipUniforms = {
    uDetailClipCentre: { value: coarseClip.centre },
    uDetailClipHalf: { value: coarseClip.halfSize }
  };
  function clipCoarse(coarseMaterial) {
    const previous = coarseMaterial.onBeforeCompile;
    coarseMaterial.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      Object.assign(shader.uniforms, clipUniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec2 uDetailClipCentre;\nuniform float uDetailClipHalf;')
        .replace('void main() {', `void main() {
  {
    vec2 tdRel = abs(vGroundWorld.xz - uDetailClipCentre);
    if (max(tdRel.x, tdRel.y) < uDetailClipHalf) discard;
  }`);
    };
    coarseMaterial.customProgramCacheKey = () => 'coarseTerrainClipped';
  }

  return {
    mesh, uniforms, spacing, half,
    clipCoarse,
    update(position) {
      const cx = Math.round(position.x / spacing), cz = Math.round(position.z / spacing);
      if (cx !== centreX || cz !== centreZ) recentre(cx, cz);
      coarseClip.centre.set(cx * spacing, cz * spacing);
    }
  };
}
