// Species-level canopy assets. These are deliberately instanced and share geometry
// so richer silhouettes do not create hundreds of individual draw calls.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function makeBarkTexture(THREE, birch = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const r = rng(birch ? 771 : 227);
  ctx.fillStyle = birch ? '#c9c5b4' : '#554332';
  ctx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < (birch ? 1600 : 3600); i++) {
    const x = r() * 256, y = r() * 512;
    ctx.globalAlpha = 0.12 + r() * 0.34;
    if (birch) {
      ctx.fillStyle = r() > 0.55 ? '#eee9d8' : '#49483e';
      ctx.fillRect(x, y, 1 + r() * 5, 1 + r() * 18);
      if (r() > 0.78) {
        ctx.fillStyle = '#34352f';
        ctx.fillRect(x - 2, y + 8, 8 + r() * 14, 2 + r() * 3);
      }
    } else {
      ctx.fillStyle = r() > 0.5 ? '#8a6b4c' : '#241f19';
      ctx.fillRect(x, y, 1 + r() * 3, 8 + r() * 50);
    }
  }
  ctx.globalAlpha = 1;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function makeLeafCluster(THREE, seed) {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const p = geo.attributes.position;
  const r = rng(seed);
  for (let i = 0; i < p.count; i++) {
    const n = 0.91 + r() * 0.18;
    p.setXYZ(i, p.getX(i) * n, p.getY(i) * n, p.getZ(i) * n);
  }
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function addWind(material) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uTreeWind = { value: 0 };
    material.userData.windShader = shader;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTreeWind;');
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
vec4 treeWorld = instanceMatrix * vec4(transformed, 1.0);
float treeFlex = max(0.0, position.y + 0.35);
transformed.x += sin(treeWorld.x * 0.022 + treeWorld.z * 0.019 + uTreeWind) * 0.16 * treeFlex;
transformed.z += cos(treeWorld.z * 0.026 + uTreeWind * 0.83) * 0.10 * treeFlex;
#endif`);
  };
}

export function buildTreeSpecies(THREE, { scene, heightAt, riverDistance, forestDensity, biomeAt, addCollider, isMobile }) {
  const random = rng(481516);
  // Cover a much larger portion of the 12 km world while staying performant
  // Same trees on every device (the layout must not depend on it).
  const total = 900;
  const oakTarget = Math.floor(total * 0.56);
  const birchTarget = total - oakTarget;
  const spread = 7200;

  const oakBark = new THREE.MeshStandardMaterial({ map: makeBarkTexture(THREE), color: 0xc3a987, roughness: 0.98 });
  const birchBark = new THREE.MeshStandardMaterial({ map: makeBarkTexture(THREE, true), color: 0xf0eee0, roughness: 0.94 });
  const oakLeaf = new THREE.MeshStandardMaterial({ color: 0x526b3e, roughness: 0.92 });
  const oakLeafLight = new THREE.MeshStandardMaterial({ color: 0x71804a, roughness: 0.94 });
  const birchLeaf = new THREE.MeshStandardMaterial({ color: 0x71834c, roughness: 0.9 });
  [oakLeaf, oakLeafLight, birchLeaf].forEach(addWind);

  const trunkGeo = new THREE.CylinderGeometry(0.48, 1, 1, 8, 3);
  const branchGeo = new THREE.CylinderGeometry(0.12, 0.42, 1, 6, 1);
  const oakCrownGeo = makeLeafCluster(THREE, 61);
  const birchCrownGeo = makeLeafCluster(THREE, 97);

  const oakTrunks = new THREE.InstancedMesh(trunkGeo, oakBark, oakTarget);
  const oakBranches = new THREE.InstancedMesh(branchGeo, oakBark, oakTarget * 4);
  const oakCrowns = new THREE.InstancedMesh(oakCrownGeo, oakLeaf, oakTarget * 5);
  const oakHighlights = new THREE.InstancedMesh(oakCrownGeo, oakLeafLight, oakTarget * 2);
  const birchTrunks = new THREE.InstancedMesh(trunkGeo, birchBark, birchTarget);
  const birchBranches = new THREE.InstancedMesh(branchGeo, birchBark, birchTarget * 3);
  const birchCrowns = new THREE.InstancedMesh(birchCrownGeo, birchLeaf, birchTarget * 4);

  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const direction = new THREE.Vector3();
  const midpoint = new THREE.Vector3();
  let ot = 0, ob = 0, oc = 0, oh = 0, bt = 0, bb = 0, bc = 0;
  let oakPlaced = 0, birchPlaced = 0, attempts = 0;
  const locations = [];

  while ((oakPlaced < oakTarget || birchPlaced < birchTarget) && attempts < total * 40) {
    attempts++;
    const x = (random() - 0.5) * spread;
    const z = (random() - 0.5) * spread;
    if (riverDistance(x, z) < 42) continue;
    const ground = heightAt(x, z);
    if (ground < 1.5 || ground > 130) continue;
    const biome = biomeAt ? biomeAt(x, z) : 'temperate';
    if (biome === 'coast' || biome === 'alpine') continue;
    const density = forestDensity(x, z);
    if (density < 0.32 || random() > density + 0.15) continue;
    // Prefer temperate / pinewood / highlands for oaks; birch more flexible
    const isOak = oakPlaced < oakTarget && (birchPlaced >= birchTarget || random() < 0.56);
    if (isOak && (biome === 'heath' || biome === 'wetlands') && random() < 0.55) continue;
    if (locations.some(p => (p.x - x) ** 2 + (p.z - z) ** 2 < 180)) continue;

    const height = isOak ? 10 + random() * 7 : 12 + random() * 8;
    const width = isOak ? 0.95 + random() * 0.55 : 0.48 + random() * 0.26;
    const yaw = random() * Math.PI * 2;
    locations.push({ x, z });

    // The crown occupies the upper part of the tree: stop the exposed trunk
    // well inside that foliage instead of carrying it to the full tree height.
    const trunkHeight = height * (isOak ? 0.78 : 0.84);
    dummy.position.set(x, ground + trunkHeight * 0.5, z);
    dummy.scale.set(width, trunkHeight, width);
    dummy.rotation.set(0, yaw, 0);
    dummy.updateMatrix();

    if (isOak) {
      oakTrunks.setMatrixAt(ot++, dummy.matrix);
      const branchCount = 3 + Math.floor(random() * 2);
      for (let j = 0; j < branchCount; j++) {
        const a = yaw + j / branchCount * Math.PI * 2 + (random() - 0.5) * 0.5;
        const start = new THREE.Vector3(x, ground + height * (0.48 + random() * 0.19), z);
        const len = 2.3 + random() * 2.8;
        const end = new THREE.Vector3(x + Math.cos(a) * len, start.y + 1.2 + random() * 2.0, z + Math.sin(a) * len);
        direction.copy(end).sub(start);
        midpoint.copy(start).add(end).multiplyScalar(0.5);
        dummy.position.copy(midpoint);
        dummy.quaternion.setFromUnitVectors(up, direction.clone().normalize());
        dummy.scale.set(width * 0.42, direction.length(), width * 0.42);
        dummy.updateMatrix(); oakBranches.setMatrixAt(ob++, dummy.matrix);
      }
      const clusters = 4 + Math.floor(random() * 2);
      for (let j = 0; j < clusters; j++) {
        const a = random() * Math.PI * 2, radius = random() * 3.5;
        const size = 2.0 + random() * 2.0;
        dummy.position.set(x + Math.cos(a) * radius, ground + height * 0.80 + (random() - 0.3) * 3.2, z + Math.sin(a) * radius);
        dummy.scale.set(size * (1.0 + random() * 0.35), size * (0.72 + random() * 0.28), size);
        dummy.rotation.set(random() * 0.3, random() * 6.28, random() * 0.3);
        dummy.updateMatrix(); oakCrowns.setMatrixAt(oc++, dummy.matrix);
        if (j < 2) {
          dummy.scale.multiplyScalar(0.72);
          dummy.position.y += 0.65;
          dummy.updateMatrix(); oakHighlights.setMatrixAt(oh++, dummy.matrix);
        }
      }
      oakPlaced++;
      addCollider(x, z, 1.0 + width * 0.3, 'tree');
    } else {
      birchTrunks.setMatrixAt(bt++, dummy.matrix);
      for (let j = 0; j < 3; j++) {
        const a = yaw + j * 2.094 + (random() - 0.5) * 0.35;
        const start = new THREE.Vector3(x, ground + height * (0.56 + random() * 0.18), z);
        const len = 1.6 + random() * 2.2;
        const end = new THREE.Vector3(x + Math.cos(a) * len, start.y + 1.8 + random() * 1.6, z + Math.sin(a) * len);
        direction.copy(end).sub(start);
        midpoint.copy(start).add(end).multiplyScalar(0.5);
        dummy.position.copy(midpoint);
        dummy.quaternion.setFromUnitVectors(up, direction.clone().normalize());
        dummy.scale.set(width * 0.28, direction.length(), width * 0.28);
        dummy.updateMatrix(); birchBranches.setMatrixAt(bb++, dummy.matrix);
      }
      const clusters = 3 + Math.floor(random() * 2);
      for (let j = 0; j < clusters; j++) {
        const a = random() * Math.PI * 2, radius = random() * 1.8;
        const size = 1.7 + random() * 1.5;
        dummy.position.set(x + Math.cos(a) * radius, ground + height * 0.84 + (random() - 0.5) * 3, z + Math.sin(a) * radius);
        dummy.scale.set(size * 0.85, size * 1.25, size * 0.85);
        dummy.rotation.set(random() * 0.2, random() * 6.28, random() * 0.2);
        dummy.updateMatrix(); birchCrowns.setMatrixAt(bc++, dummy.matrix);
      }
      birchPlaced++;
      addCollider(x, z, 0.82, 'tree');
    }
  }

  oakTrunks.count = ot; oakBranches.count = ob; oakCrowns.count = oc; oakHighlights.count = oh;
  birchTrunks.count = bt; birchBranches.count = bb; birchCrowns.count = bc;
  const meshes = [oakTrunks, oakBranches, oakCrowns, oakHighlights, birchTrunks, birchBranches, birchCrowns];
  for (const mesh of meshes) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = !isMobile;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  return { oakTrees: oakPlaced, birchTrees: birchPlaced, attempts, windMaterials: [oakLeaf, oakLeafLight, birchLeaf] };
}

export function updateTreeWind(time, materials) {
  for (const material of materials) {
    if (material.userData.windShader) material.userData.windShader.uniforms.uTreeWind.value = time;
  }
}
