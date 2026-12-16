// Reusable procedural environment asset kit for Explorer.
// Canvas-generated maps keep the project self-contained: no external texture downloads.
function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeNoiseTexture(THREE, kind, seed = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const rand = seededRandom(seed);
  const palettes = {
    bark: ['#30271f', '#554333', '#72583f', '#3d3025'],
    rock: ['#454943', '#66685e', '#858477', '#555950'],
    moss: ['#293b28', '#435638', '#65734a', '#82905a']
  };
  const p = palettes[kind];
  ctx.fillStyle = p[1];
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 17000; i++) {
    const x = rand() * 512, y = rand() * 512;
    const w = kind === 'bark' ? 1 + rand() * 4 : 1 + rand() * 7;
    const h = kind === 'bark' ? 8 + rand() * 54 : 1 + rand() * 5;
    ctx.globalAlpha = 0.12 + rand() * 0.28;
    ctx.fillStyle = p[Math.floor(rand() * p.length)];
    if (kind === 'bark') {
      ctx.fillRect(x, y, w, h);
      if (rand() > 0.82) {
        ctx.strokeStyle = '#1e1914';
        ctx.lineWidth = 1 + rand() * 2;
        ctx.beginPath(); ctx.moveTo(x + 2, y); ctx.lineTo(x - 2, y + h); ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.ellipse(x, y, w, h, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  // Subtle broad mottling prevents the fine noise reading as a flat colour at distance.
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = p[Math.floor(rand() * p.length)];
    ctx.globalAlpha = 0.025 + rand() * 0.045;
    ctx.beginPath();
    ctx.arc(rand() * 512, rand() * 512, 12 + rand() * 65, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeFernGeometry(THREE) {
  const positions = [], uvs = [], indices = [];
  const addLeaf = (a, b, c, d) => {
    const n = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  // A fan of arching fronds with paired leaflets; all geometry is shared by instances.
  for (let f = 0; f < 7; f++) {
    const angle = f / 7 * Math.PI * 2;
    const dir = [Math.cos(angle), 0, Math.sin(angle)];
    const side = [-dir[2], 0, dir[0]];
    const steps = 8;
    const spine = [];
    for (let j = 0; j <= steps; j++) {
      const t = j / steps;
      spine.push([dir[0] * (0.12 + t * 0.62), 0.08 + Math.sin(t * Math.PI * 0.82) * (0.42 + f % 3 * 0.035), dir[2] * (0.12 + t * 0.62)]);
    }
    for (let j = 0; j < steps; j++) {
      const p = spine[j], q = spine[j + 1];
      const width = 0.035 * (1 - j / steps);
      addLeaf(
        [p[0] - side[0] * width, p[1], p[2] - side[2] * width],
        [p[0] + side[0] * width, p[1], p[2] + side[2] * width],
        [q[0] + side[0] * width * 0.7, q[1], q[2] + side[2] * width * 0.7],
        [q[0] - side[0] * width * 0.7, q[1], q[2] - side[2] * width * 0.7]
      );
      for (const sign of [-1, 1]) {
        const leafLen = 0.12 * (1 - j / (steps + 1));
        const tip = [p[0] + side[0] * sign * leafLen + dir[0] * 0.045, p[1] + 0.035, p[2] + side[2] * sign * leafLen + dir[2] * 0.045];
        addLeaf(
          [p[0], p[1], p[2]],
          [p[0] + side[0] * sign * leafLen * 0.48, p[1] + 0.035, p[2] + side[2] * sign * leafLen * 0.48],
          [tip[0], tip[1], tip[2]],
          [p[0] + dir[0] * 0.035, p[1] + 0.018, p[2] + dir[2] * 0.035]
        );
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildEnvironmentAssets(THREE, { scene, heightAt, riverX, addCollider, isMobile }) {
  const rand = seededRandom(91373);
  const barkMap = makeNoiseTexture(THREE, 'bark', 31);
  const rockMap = makeNoiseTexture(THREE, 'rock', 47);
  const mossMap = makeNoiseTexture(THREE, 'moss', 59);
  const barkMat = new THREE.MeshStandardMaterial({ map: barkMap, color: 0xc5ad8b, roughness: 0.98 });
  const cutWoodMat = new THREE.MeshStandardMaterial({ color: 0x9b7954, roughness: 1 });
  const rockMat = new THREE.MeshStandardMaterial({ map: rockMap, color: 0xc4c4b8, roughness: 0.96 });
  const mossMat = new THREE.MeshStandardMaterial({ map: mossMap, color: 0xb3c18c, roughness: 1 });
  const fernMat = new THREE.MeshStandardMaterial({ color: 0x567347, roughness: 0.9, side: THREE.DoubleSide });
  const darkFernMat = new THREE.MeshStandardMaterial({ color: 0x3e5a3a, roughness: 0.94, side: THREE.DoubleSide });

  const logCount = isMobile ? 46 : 88;
  const stumpCount = isMobile ? 42 : 78;
  const fernCount = isMobile ? 260 : 520;
  const pebbleCount = isMobile ? 300 : 620;
  const logGeo = new THREE.CylinderGeometry(0.24, 0.31, 1, 9, 1);
  const endGeo = new THREE.CircleGeometry(0.245, 12);
  const stumpGeo = new THREE.CylinderGeometry(0.38, 0.52, 0.85, 9, 1);
  const pebbleGeo = new THREE.IcosahedronGeometry(1, 1);
  const fernGeo = makeFernGeometry(THREE);
  const logs = new THREE.InstancedMesh(logGeo, barkMat, logCount);
  const logEnds = new THREE.InstancedMesh(endGeo, cutWoodMat, logCount * 2);
  const stumps = new THREE.InstancedMesh(stumpGeo, barkMat, stumpCount);
  const fernA = new THREE.InstancedMesh(fernGeo, fernMat, fernCount);
  const fernB = new THREE.InstancedMesh(fernGeo, darkFernMat, fernCount);
  const pebbles = new THREE.InstancedMesh(pebbleGeo, rockMat, pebbleCount);
  const mossPatches = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 7, 5), mossMat, isMobile ? 180 : 360);
  const dummy = new THREE.Object3D();
  let lc = 0, ec = 0, sc = 0, fa = 0, fb = 0, pc = 0, mc = 0;

  // Fallen trunks and cut stumps are clustered in older woodland, away from the river edge.
  for (let i = 0; i < logCount + stumpCount; i++) {
    const x = (rand() - 0.5) * 2800, z = (rand() - 0.5) * 2800;
    if (Math.abs(x - riverX(z)) < 34) continue;
    const h = heightAt(x, z);
    if (h > 34 || h < -1) continue;
    const woodland = 0.25 + Math.max(0, Math.sin(x * 0.0017) * Math.cos(z * 0.0014)) * 0.55;
    if (rand() > woodland) continue;
    if (i < logCount) {
      const length = 3.2 + rand() * 5.2;
      const yaw = rand() * Math.PI * 2;
      const tilt = (rand() - 0.5) * 0.13;
      dummy.position.set(x, h + 0.34, z);
      dummy.rotation.set(tilt, yaw, Math.PI / 2 + (rand() - 0.5) * 0.12);
      dummy.scale.set(1, length, 1);
      dummy.updateMatrix(); logs.setMatrixAt(lc, dummy.matrix);
      // End-grain disks are oriented to match the fallen trunk.
      const axis = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
      for (const sign of [-1, 1]) {
        dummy.position.set(x + axis.x * length * 0.5, h + 0.34, z + axis.z * length * 0.5);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix(); logEnds.setMatrixAt(ec++, dummy.matrix);
      }
      lc++;
    } else {
      const s = 0.72 + rand() * 0.55;
      dummy.position.set(x, h + 0.4 * s, z);
      dummy.scale.set(s, s, s);
      dummy.rotation.set((rand() - 0.5) * 0.08, rand() * 6.28, (rand() - 0.5) * 0.08);
      dummy.updateMatrix(); stumps.setMatrixAt(sc++, dummy.matrix);
      addCollider(x, z, 0.5 * s);
    }
  }

  for (let i = 0; i < fernCount; i++) {
    const x = (rand() - 0.5) * 3000, z = (rand() - 0.5) * 3000;
    if (Math.abs(x - riverX(z)) < 20) continue;
    const h = heightAt(x, z);
    if (h > 30 || h < -1) continue;
    const density = 0.45 + Math.max(0, Math.sin(x * 0.002) * Math.cos(z * 0.0018)) * 0.5;
    if (rand() > density) continue;
    const s = 0.65 + rand() * 1.35;
    dummy.position.set(x, h, z);
    dummy.rotation.set((rand() - 0.5) * 0.12, rand() * 6.28, (rand() - 0.5) * 0.12);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    if (rand() > 0.42) fernA.setMatrixAt(fa++, dummy.matrix);
    else fernB.setMatrixAt(fb++, dummy.matrix);
  }

  for (let i = 0; i < pebbleCount; i++) {
    const x = (rand() - 0.5) * 3200, z = (rand() - 0.5) * 3200;
    if (Math.abs(x - riverX(z)) > 42 && rand() > 0.18) continue;
    const h = heightAt(x, z);
    const s = 0.12 + rand() * 0.42;
    dummy.position.set(x, h + s * 0.35, z);
    dummy.scale.set(s * (1.1 + rand()), s * 0.65, s);
    dummy.rotation.set(rand(), rand() * 6.28, rand());
    dummy.updateMatrix(); pebbles.setMatrixAt(pc++, dummy.matrix);
  }

  const mossCount = isMobile ? 180 : 360;
  for (let i = 0; i < mossCount; i++) {
    const x = (rand() - 0.5) * 2600, z = (rand() - 0.5) * 2600;
    if (Math.abs(x - riverX(z)) < 24) continue;
    const h = heightAt(x, z);
    if (h > 26) continue;
    const s = 0.25 + rand() * 0.7;
    dummy.position.set(x, h + 0.025, z);
    dummy.scale.set(s * 1.8, 0.035, s);
    dummy.rotation.y = rand() * 6.28;
    dummy.updateMatrix(); mossPatches.setMatrixAt(mc++, dummy.matrix);
  }

  logs.count = lc; logEnds.count = ec; stumps.count = sc;
  fernA.count = fa; fernB.count = fb; pebbles.count = pc; mossPatches.count = mc;
  // Draw distances (metres) used by the spatial chunker in render-utils.js.
  for (const [mesh, dist] of [[logs, 900], [logEnds, 500], [stumps, 800], [fernA, 320], [fernB, 320], [pebbles, 260], [mossPatches, 240]]) {
    mesh.userData.drawDistance = isMobile ? dist * 0.7 : dist;
    mesh.userData.cellSize = 400;
  }
  for (const mesh of [logs, logEnds, stumps, fernA, fernB, pebbles, mossPatches]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = !isMobile && mesh !== fernA && mesh !== fernB;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  return { barkMap, rockMap, mossMap, logCount: lc, stumpCount: sc, fernCount: fa + fb, pebbleCount: pc };
}
