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
  const positions = [], indices = [];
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
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function buildBiomeAssets(THREE, { scene, heightAt, riverX, biomeAt, isMobile }) {
  const random = rng(0x6b10b3 ^ 0x51a7c0de);
  const mobile = !!isMobile;
  const counts = {
    reeds: mobile ? 520 : 1250,
    cattails: mobile ? 160 : 380,
    heather: mobile ? 1150 : 2700,
    heatherBloom: mobile ? 1250 : 3000,
    alpine: mobile ? 900 : 2100,
    scree: mobile ? 420 : 980,
    dune: mobile ? 500 : 1200
  };
  const reedMat = new THREE.MeshStandardMaterial({ color: 0x75845a, roughness: 0.96, side: THREE.DoubleSide });
  const cattailMat = new THREE.MeshStandardMaterial({ color: 0x493b2d, roughness: 0.95 });
  const heatherMat = new THREE.MeshStandardMaterial({ color: 0x536344, roughness: 1 });
  const bloomMats = [
    new THREE.MeshStandardMaterial({ color: 0x9a7893, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0xb58ca0, roughness: 0.9 })
  ];
  const alpineMat = new THREE.MeshStandardMaterial({ color: 0x879078, roughness: 1 });
  const screeMat = new THREE.MeshStandardMaterial({ color: 0x77786e, roughness: 0.98 });
  const duneMat = new THREE.MeshStandardMaterial({ color: 0x9b9a65, roughness: 1, side: THREE.DoubleSide });
  for (const m of [reedMat, heatherMat, alpineMat, duneMat]) makeWindy(m, m === duneMat ? 0.2 : 0.14);

  const reedGeo = tuftGeometry(THREE, 5, 1.75, 0.055, 0.16);
  const duneGeo = tuftGeometry(THREE, 9, 1.35, 0.07, 0.24);
  const heatherGeo = new THREE.IcosahedronGeometry(1, 1);
  const alpineGeo = new THREE.IcosahedronGeometry(1, 1);
  const bloomGeo = new THREE.SphereGeometry(0.075, 5, 4);
  const cattailStemGeo = new THREE.CylinderGeometry(0.025, 0.045, 1, 5);
  const cattailHeadGeo = new THREE.CylinderGeometry(0.075, 0.09, 0.34, 6);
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
      if (Math.abs(x-riverX(z))<24) continue;
      if (!place(x,z,y,random)) continue;
      made++;
    }
  };

  sample('wetlands', counts.reeds, (x,z,y,r) => {
    if (y < -1 || y > 18 || r() < 0.13) return false;
    const s=0.65+r()*1.05;
    dummy.position.set(x,y+0.02,z); dummy.scale.set(s,s,s);
    dummy.rotation.set((r()-0.5)*0.16,r()*6.28,(r()-0.5)*0.16);
    dummy.updateMatrix(); reeds.setMatrixAt(rc++,dummy.matrix);
    return true;
  });
  sample('wetlands', counts.cattails, (x,z,y,r) => {
    if (y < -0.5 || y > 12 || r() < 0.58) return false;
    const h=1.3+r()*1.3, a=r()*6.28, ox=Math.cos(a)*0.2, oz=Math.sin(a)*0.2;
    dummy.position.set(x+ox,y+h*0.5,z+oz); dummy.scale.set(1,h,1);
    dummy.rotation.set(0,a,0); dummy.updateMatrix(); cattailStems.setMatrixAt(cs++,dummy.matrix);
    dummy.position.y=y+h*0.91; dummy.scale.set(1,h/1.3,1);
    dummy.updateMatrix(); cattailHeads.setMatrixAt(ch++,dummy.matrix);
    return true;
  });
  sample('heath', counts.heather, (x,z,y,r) => {
    if (y < 0 || y > 28 || r() < 0.18) return false;
    const s=0.55+r()*1.0;
    dummy.position.set(x,y+s*0.34,z); dummy.scale.set(s*1.35,s*0.72,s);
    dummy.rotation.set(0,r()*6.28,0); dummy.updateMatrix(); heather.setMatrixAt(ha++,dummy.matrix);
    return true;
  });
  sample('heath', counts.heatherBloom, (x,z,y,r) => {
    if (y < 0 || y > 28 || r() < 0.32) return false;
    const a=r()*6.28, radius=r()*0.75, s=0.55+r()*0.7;
    dummy.position.set(x+Math.cos(a)*radius,y+0.48+r()*0.42,z+Math.sin(a)*radius);
    dummy.scale.setScalar(s); dummy.rotation.set(r(),r()*6.28,r()); dummy.updateMatrix();
    if (r()<0.5) bloomsA.setMatrixAt(ba++,dummy.matrix); else bloomsB.setMatrixAt(bb++,dummy.matrix);
    return true;
  });
  sample('alpine', counts.alpine, (x,z,y,r) => {
    if (y < 12 || y > 66 || r() < 0.18) return false;
    const s=0.28+r()*0.62;
    dummy.position.set(x,y+s*0.25,z); dummy.scale.set(s*1.3,s*0.5,s);
    dummy.rotation.set(r()*0.18,r()*6.28,r()*0.18); dummy.updateMatrix();
    alpine.setMatrixAt(ac++,dummy.matrix); return true;
  });
  sample('alpine', counts.scree, (x,z,y,r) => {
    if (y < 18 || y > 76 || r() < 0.35) return false;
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
    coast: { duneGrass:dc },
    windMaterials: [reedMat,heatherMat,alpineMat,duneMat]
  };
}

export function updateBiomeWind(time, materials) {
  for (const material of materials) {
    if (material.userData.windShader) material.userData.windShader.uniforms.uBiomeWind.value=time;
  }
}
