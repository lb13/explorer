// Specimen oaks and birches: the sites of 900 trees across the middle of the
// world. The trees are grown by trees.js; this keeps the original placement
// (and every draw of its generator, so no site moves).
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function buildTreeSpecies(THREE, { heightAt, riverDistance, forestDensity, biomeAt, addCollider }) {
  const random = rng(481516);
  // Cover a much larger portion of the 12 km world while staying performant
  // Same trees on every device (the layout must not depend on it).
  const total = 900;
  const oakTarget = Math.floor(total * 0.56);
  const birchTarget = total - oakTarget;
  const spread = 7200;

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
    random(); // (yaw)
    locations.push({ x, z, species: isOak ? 'oak' : 'birch', height, width });

    // The draws the old branch and crown meshes made, in order (their values
    // no longer matter, only that the generator advances the same way).
    const skip = n => { for (let k = 0; k < n; k++) random(); };
    if (isOak) {
      const branches = 3 + Math.floor(random() * 2); skip(branches * 4);
      const clusters = 4 + Math.floor(random() * 2); skip(clusters * 9);
      oakPlaced++;
      addCollider(x, z, 1.0 + width * 0.3, 'tree');
    } else {
      skip(3 * 4);
      const clusters = 3 + Math.floor(random() * 2); skip(clusters * 7);
      birchPlaced++;
      addCollider(x, z, 0.82, 'tree');
    }
  }

  return { oakTrees: oakPlaced, birchTrees: birchPlaced, attempts, records: locations };
}
