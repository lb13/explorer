// Biome-specific vegetation for Explorer.
// Deterministic, instanced assets add a distinct visual identity to wetlands,
// heath, alpine ground and the coast without creating per-plant draw calls.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function makeWindy(material, strength = 0.12) {
  // Strength is baked into the shader source, so it must be part of the cache
  // key; otherwise every windy material shares the first-compiled program.
  material.customProgramCacheKey = () => 'biomeWind:' + strength.toFixed(3);
  material.onBeforeCompile = shader => {
    shader.uniforms.uBiomeWind = { value: 0 };
    material.userData.windShader = shader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nuniform float uBiomeWind;'
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
#ifdef USE_INSTANCING
vec4 biomeWorld = instanceMatrix * vec4(transformed, 1.0);
float biomeFlex = max(0.0, position.y + 0.12) * (0.45 + 1.65 * uWind);
float biomeGust = sin(biomeWorld.x * 0.025 + biomeWorld.z * 0.019 + uBiomeWind);
transformed.x += biomeGust * ${strength.toFixed(3)} * biomeFlex;
transformed.z += cos(biomeWorld.z * 0.023 + uBiomeWind * 0.78) * ${(strength * 0.62).toFixed(3)} * biomeFlex;
#endif`
    );
  };
}

function tuftGeometry(THREE, blades, height, width, lean = 0.18) {
  const { positions, indices } = tuftArrays(blades, height, width, lean);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}
function tuftArrays(blades, height, width, lean, positions = [], indices = []) {
  for (let i = 0; i < blades; i++) {
    const a = i / blades * Math.PI * 2;
    const dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx;
    const h = height * (0.68 + ((i * 7) % 5) * 0.08);
    const w = width * (0.75 + (i % 3) * 0.16);
    const l = lean * (0.65 + (i % 4) * 0.13);
    const n = positions.length / 3;
    positions.push(
      sx*w,0,sz*w, -sx*w,0,-sz*w,
      dx*l+sx*w*0.08,h,dz*l+sz*w*0.08,
      dx*l-sx*w*0.08,h,dz*l-sz*w*0.08
    );
    indices.push(n,n+1,n+2,n+1,n+3,n+2);
  }
  return { positions, indices };
}

// Reedmace (bulrush): a stiff stem as thin as a pencil, carrying the brown
// seed head with a bare spike above it, among a few long strap leaves.
// Built in a unit-tall frame (y −0.5…0.5) that instances stretch to the
// plant's height; the head (below) shares the frame, so both sway together.
function reedmaceGeometry(THREE) {
  const positions = [], indices = [];
  const sides = 4, r0 = 0.007, r1 = 0.0035;
  for (let i = 0; i < sides; i++) {
    const a0 = i / sides * Math.PI * 2, a1 = (i + 1) / sides * Math.PI * 2, n = positions.length / 3;
    positions.push(Math.cos(a0)*r0,-0.5,Math.sin(a0)*r0, Math.cos(a1)*r0,-0.5,Math.sin(a1)*r0,
      Math.cos(a0)*r1,0.5,Math.sin(a0)*r1, Math.cos(a1)*r1,0.5,Math.sin(a1)*r1);
    indices.push(n,n+2,n+1,n+1,n+2,n+3);
  }
  const n0 = positions.length / 3;
  tuftArrays(5, 0.85, 0.028, 0.16, positions, indices);
  for (let k = n0 * 3 + 1; k < positions.length; k += 3) positions[k] -= 0.5;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function buildBiomeAssets(THREE, { scene, heightAt, riverDistance, biomeAt, isMobile, shallows = [], groundAt = heightAt }) {
  const random = rng(0x6b10b3 ^ 0x51a7c0de);
  const mobile = !!isMobile;
  const counts = {
    // Same plants on every device; phones only draw them less far.
    reeds: 1250,
    cattails: 2400,
    heather: 2700,
    heatherBloom: 3000,
    alpine: 2100,
    scree: 980,
    dune: 1200
  };
  const reedMat = new THREE.MeshStandardMaterial({ color: 0x75845a, roughness: 0.96, side: THREE.DoubleSide });
  const cattailMat = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.95 });
  const heatherMat = new THREE.MeshStandardMaterial({ color: 0x536344, roughness: 1 });
  const bloomMats = [
    new THREE.MeshStandardMaterial({ color: 0x9a7893, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0xb58ca0, roughness: 0.9 })
  ];
  const alpineMat = new THREE.MeshStandardMaterial({ color: 0x879078, roughness: 1 });
  const screeMat = new THREE.MeshStandardMaterial({ color: 0x77786e, roughness: 0.98 });
  const duneMat = new THREE.MeshStandardMaterial({ color: 0x9b9a65, roughness: 1, side: THREE.DoubleSide });
  for (const m of [reedMat, heatherMat, alpineMat, duneMat, cattailMat]) makeWindy(m, m === duneMat ? 0.2 : 0.14);

  const reedGeo = tuftGeometry(THREE, 5, 1.75, 0.055, 0.16);
  const duneGeo = tuftGeometry(THREE, 9, 1.35, 0.07, 0.24);
  const heatherGeo = new THREE.IcosahedronGeometry(1, 1);
  const alpineGeo = new THREE.IcosahedronGeometry(1, 1);
  const bloomGeo = new THREE.SphereGeometry(0.075, 5, 4);
  const cattailStemGeo = reedmaceGeometry(THREE);
  // The seed head: a slim brown cylinder a tenth of the plant's height,
  // ending a little below the tip (the spike carries on above it).
  const cattailHeadGeo = new THREE.CylinderGeometry(0.016, 0.017, 0.11, 6);
  cattailHeadGeo.translate(0, 0.35, 0);
  const screeGeo = new THREE.DodecahedronGeometry(1, 0);

  const reeds = new THREE.InstancedMesh(reedGeo, reedMat, counts.reeds);
  const cattailStems = new THREE.InstancedMesh(cattailStemGeo, reedMat, counts.cattails);
  const cattailHeads = new THREE.InstancedMesh(cattailHeadGeo, cattailMat, counts.cattails);
  const heather = new THREE.InstancedMesh(heatherGeo, heatherMat, counts.heather);
  const bloomsA = new THREE.InstancedMesh(bloomGeo, bloomMats[0], counts.heatherBloom);
  const bloomsB = new THREE.InstancedMesh(bloomGeo, bloomMats[1], counts.heatherBloom);
  const alpine = new THREE.InstancedMesh(alpineGeo, alpineMat, counts.alpine);
  const scree = new THREE.InstancedMesh(screeGeo, screeMat, counts.scree);
  const dune = new THREE.InstancedMesh(duneGeo, duneMat, counts.dune);

  const dummy = new THREE.Object3D();
  let rc=0, cs=0, ch=0, ha=0, ba=0, bb=0, ac=0, sc=0, dc=0;
  const sample = (biome, maxAttempts, place) => {
    let made=0, tries=0;
    while (made < maxAttempts && tries < maxAttempts * 24) {
      tries++;
      const x=(random()-0.5)*11200, z=(random()-0.5)*11200;
      if (biomeAt(x,z)!==biome) continue;
      const y=heightAt(x,z);
      if (riverDistance(x, z)<24) continue;
      if (!place(x,z,y,random)) continue;
      made++;
    }
  };

  sample('wetlands', counts.reeds, (x,z,y,r) => {
    if (y < -1 || y > 90 || r() < 0.13) return false;
    const s=0.65+r()*1.05;
    dummy.position.set(x,y+0.02,z); dummy.scale.set(s,s,s);
    dummy.rotation.set((r()-0.5)*0.16,r()*6.28,(r()-0.5)*0.16);
    dummy.updateMatrix(); reeds.setMatrixAt(rc++,dummy.matrix);
    return true;
  });
  // Reedmace grows in stands in still or slow shallow water and on the wet
  // margin just above it: lake shallows, quiet river edges, open ponds.
  // shallows: candidate [x, z, waterLevel] points along those edges. Placed
  // on the rendered ground (groundAt) and marked settled.
  {
    const rr = rng(0x7e3d1a5);
    let tries = 0;
    while (cs < counts.cattails && shallows.length && tries++ < counts.cattails * 4) {
      const [sx, sz, level] = shallows[Math.floor(rr() * shallows.length)];
      if (level > 140 || rr() < 0.35) continue;
      // A stand: a dozen or so stems, denser in the middle.
      const n = 12 + Math.floor(rr() * 24), spread = 1.5 + rr() * 3;
      for (let k = 0; k < n && cs < counts.cattails; k++) {
        const a = rr() * 6.283, d = spread * Math.sqrt(rr());
        const x = sx + Math.cos(a) * d, z = sz + Math.sin(a) * d, g = groundAt(x, z);
        const depth = level - g;
        if (depth < -0.3 || depth > 0.75) continue;
        const h = 1.4 + rr() * 0.9;
        dummy.position.set(x, g + h * 0.5, z); dummy.scale.set(1, h, 1);
        dummy.rotation.set((rr()-0.5)*0.06, rr()*6.28, (rr()-0.5)*0.06); dummy.updateMatrix();
        cattailStems.setMatrixAt(cs++, dummy.matrix);
        // Some stems carry no head (this year's growth, or last year's spent).
        if (rr() < 0.7) cattailHeads.setMatrixAt(ch++, dummy.matrix);
      }
    }
    cattailStems.userData.settled = cattailHeads.userData.settled = true;
  }
  sample('heath', counts.heather, (x,z,y,r) => {
    if (y < 0 || y > 130 || r() < 0.18) return false;
    const s=0.55+r()*1.0;
    dummy.position.set(x,y+s*0.34,z); dummy.scale.set(s*1.35,s*0.72,s);
    dummy.rotation.set(0,r()*6.28,0); dummy.updateMatrix(); heather.setMatrixAt(ha++,dummy.matrix);
    return true;
  });
  sample('heath', counts.heatherBloom, (x,z,y,r) => {
    if (y < 0 || y > 130 || r() < 0.32) return false;
    const a=r()*6.28, radius=r()*0.75, s=0.55+r()*0.7;
    dummy.position.set(x+Math.cos(a)*radius,y+0.48+r()*0.42,z+Math.sin(a)*radius);
    dummy.scale.setScalar(s); dummy.rotation.set(r(),r()*6.28,r()); dummy.updateMatrix();
    if (r()<0.5) bloomsA.setMatrixAt(ba++,dummy.matrix); else bloomsB.setMatrixAt(bb++,dummy.matrix);
    return true;
  });
  sample('alpine', counts.alpine, (x,z,y,r) => {
    if (y < 50 || y > 240 || r() < 0.18) return false;
    const s=0.28+r()*0.62;
    dummy.position.set(x,y+s*0.25,z); dummy.scale.set(s*1.3,s*0.5,s);
    dummy.rotation.set(r()*0.18,r()*6.28,r()*0.18); dummy.updateMatrix();
    alpine.setMatrixAt(ac++,dummy.matrix); return true;
  });
  sample('alpine', counts.scree, (x,z,y,r) => {
    if (y < 60 || y > 330 || r() < 0.35) return false;
    const s=0.35+r()*1.15;
    dummy.position.set(x,y+s*0.22,z); dummy.scale.set(s*1.4,s*0.8,s);
    dummy.rotation.set(r(),r()*6.28,r()); dummy.updateMatrix();
    scree.setMatrixAt(sc++,dummy.matrix); return true;
  });
  sample('coast', counts.dune, (x,z,y,r) => {
    if (x < 4750 || x > 5350 || y > 1 || r() < 0.22) return false;
    const s=0.65+r()*1.15;
    // Ground height here; the game snaps it onto the rendered beach afterwards.
    dummy.position.set(x,y+0.05,z); dummy.scale.set(s,s,s);
    dummy.rotation.set((r()-0.5)*0.22,r()*6.28,(r()-0.5)*0.22);
    dummy.updateMatrix(); dune.setMatrixAt(dc++,dummy.matrix); return true;
  });

  const meshes = [
    [reeds,rc],[cattailStems,cs],[cattailHeads,ch],[heather,ha],
    [bloomsA,ba],[bloomsB,bb],[alpine,ac],[scree,sc],[dune,dc]
  ];
  // Draw distances (metres) used by the spatial chunker in render-utils.js.
  const drawDistance = new Map([[reeds,520],[cattailStems,450],[cattailHeads,450],[heather,850],[bloomsA,380],[bloomsB,380],[alpine,700],[scree,1100],[dune,520]]);
  for (const [mesh, dist] of drawDistance) {
    mesh.userData.drawDistance = mobile ? dist * 0.7 : dist;
    mesh.userData.cellSize = 450;
  }
  for (const [mesh,count] of meshes) {
    mesh.count=count; mesh.instanceMatrix.needsUpdate=true;
    mesh.castShadow=!mobile; mesh.receiveShadow=true; scene.add(mesh);
  }
  return {
    wetlands: { reeds:rc, cattails:cs },
    heath: { shrubs:ha, blooms:ba+bb },
    alpine: { cushions:ac, stones:sc },
    screeMesh: scree,
    coast: { duneGrass:dc },
    windMaterials: [reedMat,heatherMat,alpineMat,duneMat],
    // Everything that sways (the reedmace heads sway with their stems).
    swayMaterials: [reedMat,heatherMat,alpineMat,duneMat,cattailMat]
  };
}

export function updateBiomeWind(time, materials) {
  for (const material of materials) {
    if (material.userData.windShader) material.userData.windShader.uniforms.uBiomeWind.value=time;
  }
}
