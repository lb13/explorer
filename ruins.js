// The people who were here before: their ruins, the things they left, and
// the times of year their places still keep.
//
// Everything is placed deterministically from the land and the rivers, so
// every device has the same ruins in the same places:
//  - the Crown of Stones gains an avenue and an outlying stone on the line of
//    the midsummer sunrise (and the midwinter sunset, the same line the other
//    way), and a stone due east for the equinoxes;
//  - a cairn on every named summit;
//  - a round watchtower on the rim of the south-east gorge;
//  - a longhouse with a hearth beside a lake, and its orchard gone wild;
//  - piers and stepping stones at an old ford on the main river;
//  - the Old Way, a line of waystones from the Crown to The Watchers by the
//    ford, and on it a stone whose carvings only show in low light;
//  - a low slab in the middle of The Watchers, which glows faintly on dark
//    nights when the tall figures come to stand around it.
// Twelve small things can be found (walk up to them); the journal gathers
// them, and every few finds the explorer writes down what they make of it.

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function hash(a, b = 0) { let s = (Math.imul(a | 0, 0x9E3779B1) ^ Math.imul(b | 0, 0x85EBCA77)) >>> 0; s ^= s >>> 15; s = Math.imul(s, 0x2C1B3C6D) >>> 0; s ^= s >>> 12; return (s >>> 0) / 4294967296; }

const LATITUDE = 47 * Math.PI / 180;
// Where the sun stands on the horizon at a given declination, rising (x east, z south).
function sunriseDir(dec) {
  const cosH = -Math.tan(dec) * Math.tan(LATITUDE), H = -Math.acos(Math.max(-1, Math.min(1, cosH)));
  const cd = Math.cos(dec), sd = Math.sin(dec);
  const east = -cd * Math.sin(H), north = sd * Math.cos(LATITUDE) - cd * Math.cos(H) * Math.sin(LATITUDE);
  const l = Math.hypot(east, north);
  return [east / l, -north / l];
}

// ── What can be found ───────────────────────────────────────────────
const FINDS = [
  { id: 'disc', at: 'crown', name: 'A notched stone disc', note: 'A stone disc the size of my palm, with a hole bored through the middle and a notch in the rim. Standing in the ring and sighting through the hole, the notch lines up with the tall stone out beyond the avenue, off to the north-east. They were marking something on the horizon.' },
  { id: 'flute', at: 'sisters', name: 'A bone flute', note: 'A flute made from a bird\u2019s wing bone, with three holes. I blew across it and got a thin, wavering note that the wind took away.' },
  { id: 'axe', at: 'ring', name: 'A green stone axe', note: 'A polished axe head of green stone, not a chip on it. Never used. Something made to be given, not to cut with.' },
  { id: 'bead', at: 'cairn', name: 'An amber bead', note: 'An amber bead at the foot of the long cairn, warm-coloured against the grey. Someone was laid under these stones with their beads on.' },
  { id: 'figure', at: 'watchers', name: 'An antler figure', note: 'A little figure carved from antler: too tall, too thin, arms hanging past its knees. No face. The same shape as the figures painted in the caves.' },
  { id: 'sling', at: 'tower', name: 'Sling stones', note: 'A heap of smooth river stones by the tower door, all the same size. Sling stones. Whoever kept watch up here was expecting something to come up the gorge.' },
  { id: 'deer', at: 'longhouse', name: 'A clay deer', note: 'By the hearth, a clay deer small enough for a child\u2019s hand. A fire, children, the lake outside the door. Ordinary lives.' },
  { id: 'quern', at: 'longhouse2', name: 'A worn quern', note: 'A saddle quern for grinding grain, worn hollow by years of hands. They grew their own grain here, and the apple trees outside must be theirs, gone wild.' },
  { id: 'blade', at: 'ford', name: 'A bent blade', note: 'A bronze blade in the shallows by the old pier, bent double on purpose. You do not lose a thing like that. It was given to the river.' },
  { id: 'quartz', at: 'summit', name: 'A ring of quartz', note: 'White quartz pebbles set in a ring around the summit cairn. From up here you can see their places one after another: the rings, the tower, the lake. As if the whole country was laid out to be read from above.' },
  { id: 'marks', at: 'marked', name: 'Carvings in low light', note: 'With the sun low the stone is covered in carvings: spirals, a ring with a line through it again and again, tall thin figures, and a long shape with lines all round it. At midday I would have walked past it.', read: true },
  { id: 'lamp', at: 'cavemouth', name: 'A stone lamp and ochre', note: 'A stone lamp still black with soot, and a lump of red ochre, tucked under the rock by a cave mouth. They came this way to paint the deep chambers.' }
];
const REFLECTIONS = [
  [3, 'What the stones say', 'They lived here a long time: farmers and herders, by the look of it. They buried their dead under cairns, made beautiful things and gave them away. And everywhere the same sign, a ring with a line through it. I have started calling them the Ringmarkers, for want of a better name.'],
  [6, 'They watched the sky', 'Everything they built points somewhere. The avenue at the Crown looks to where the sun rises at midsummer. There is a stone due east for the equinox. The tower watches the gorge. And in the caves, and on the antler figure, the tall thin shapes. They knew about the tall ones. They put them in their pictures like they put the deer.'],
  [9, 'Not afraid', 'I do not think they were afraid of them. You do not carve something you fear that carefully. They kept certain nights, I think, the dark ones, and left gifts in the rivers and on the hilltops. The slab in the middle of The Watchers is worn smooth on top, as if it was stood on, or something was set down on it, again and again.'],
  [12, 'Where did they go?', 'Their houses fell in slowly. No burning, no sign of anyone driving them out. The orchard simply went on without them. Either they left, all at once, for somewhere else, or they went with whoever they were waiting for. On the dark nights the tall figures still come and stand in the ring at The Watchers, facing the middle. As if they were still waiting for someone too.']
];
const RUIN_NOTES = {
  tower: 'A round tower of dry-stone walling on the edge of the gorge, mostly fallen. You could see a long way up and down the river from here.',
  longhouse: 'The footings of a long house: low walls, a gap for a door, a ring of hearth stones. Apple trees growing wild around it.',
  ford: 'Stone piers on either bank, and stepping stones across, the river running between them. There was a crossing here once.',
  marked: 'A standing stone, a little taller than the others along the old way. Smooth grey stone.'
};

/**
 * @param {object} o
 * @param {THREE.Scene} o.scene
 * @param {(x:number,z:number)=>number} o.heightAt     the rendered ground
 * @param {(x:number,z:number)=>boolean} o.isWet
 * @param {(x:number,z:number,r:number)=>void} o.addCollider
 * @param {object} o.rivers
 * @param {{x:number,z:number,r:number,level:number}[]} o.lakes
 * @param {(L:object,a:number)=>number} o.lakeRadius
 * @param {{name:string,x:number,z:number,type:string,group:THREE.Group}[]} o.landmarks
 * @param {{x:number,z:number,a:number}[]} o.caves
 * @param {{x:number,z:number,h:number}[]} o.peaks
 * @param {boolean} o.isMobile
 */
export function createRuins(THREE, o) {
  const H = o.heightAt;
  const slope = (x, z, d = 4) => Math.hypot(H(x + d, z) - H(x - d, z), H(x, z + d) - H(x, z - d)) / (2 * d);
  const blocks = [], rubble = [];
  // A dressed block: centre, size, yaw, and a lean.
  const block = (x, y, z, sx, sy, sz, ry, rx = 0, rz = 0, shade = 1) => blocks.push({ x, y, z, sx, sy, sz, ry, rx, rz, shade });
  const stone = (x, y, z, r, sy = 1, ry = 0, shade = 1) => rubble.push({ x, y, z, sx: r, sy: r * sy, sz: r * (0.8 + 0.4 * hash(x * 7, z * 3)), ry, rx: 0, rz: 0, shade });
  const collide = (x, z, r) => o.addCollider(x, z, r);
  const sites = {};
  const places = [];
  const landmark = type => o.landmarks.find(l => l.type === type);

  // ── The Crown of Stones: avenue to the midsummer sunrise ────────────
  const crown = landmark('crown');
  const axis = sunriseDir(23.44 * Math.PI / 180);   // [x, z], north-east
  {
    const [ux, uz] = axis, px = -uz, pz = ux;
    const heel = [crown.x + ux * 52, crown.z + uz * 52];
    block(heel[0], H(...heel) + 2.0, heel[1], 1.7, 4.8, 1.2, Math.atan2(ux, uz), 0.06, -0.08, 0.85);
    collide(heel[0], heel[1], 1.3);
    for (let k = 0; k < 4; k++) for (const side of [-1, 1]) {
      const d = 21 + k * 7.5, x = crown.x + ux * d + px * side * 4.2, z = crown.z + uz * d + pz * side * 4.2;
      const fallen = hash(k, side + 5) < 0.3, h = 1.8 + hash(k, side) * 0.9;
      if (fallen) block(x, H(x, z) + 0.3, z, 0.8, h, 0.6, Math.atan2(ux, uz) + 0.4 * side, 1.45, 0.1);
      else { block(x, H(x, z) + h / 2 - 0.15, z, 0.8, h, 0.55, Math.atan2(ux, uz), 0.05 * side, 0.04, 0.95); collide(x, z, 0.7); }
    }
    // Due east: two stones with a narrow gap, for the equinox sun.
    for (const side of [-1, 1]) {
      const x = crown.x + 30, z = crown.z + side * 0.75;
      block(x, H(x, z) + 1.3, z, 0.7, 2.9, 0.9, 0, 0, side * 0.05, 0.9);
      collide(x, z, 0.6);
    }
    sites.crown = { x: crown.x, z: crown.z, axis, heel };
  }

  // ── The Watchers: a slab in the middle ──────────────────────────────
  const watchers = landmark('watchers');
  sites.watchers = { x: watchers.x, z: watchers.z };
  const slabMat = new THREE.MeshStandardMaterial({ color: 0x77766a, roughness: 0.9, emissive: 0x9fc4d8, emissiveIntensity: 0 });
  {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.55, 1.9, 3, 1, 2), slabMat);
    roughen(slab.geometry, 0.09, 11);
    slab.position.set(watchers.x, H(watchers.x, watchers.z) + 0.15, watchers.z);
    slab.rotation.y = 0.6;
    slab.castShadow = !o.isMobile; slab.receiveShadow = true;
    o.scene.add(slab);
    collide(watchers.x, watchers.z, 1.6);
  }

  // ── Summit cairns ───────────────────────────────────────────────────
  o.peaks.forEach((p, i) => {
    const g = H(p.x, p.z);
    const layers = [[7, 1.3, 0.55], [5, 0.85, 0.48], [3, 0.42, 0.42], [1, 0, 0.36]];
    let y = g + 0.15;
    for (const [n, r, s] of layers) {
      for (let k = 0; k < n; k++) {
        const a = k / n * Math.PI * 2 + i;
        stone(p.x + Math.cos(a) * r, y, p.z + Math.sin(a) * r, s * (0.85 + 0.3 * hash(i, k + n * 9)), 0.75, a, 0.8 + 0.3 * hash(k, i));
      }
      y += s * 0.95;
    }
    collide(p.x, p.z, 1.7);
  });
  sites.summit = o.peaks[0];

  // ── The tower on the gorge rim ──────────────────────────────────────
  {
    const main = o.rivers.list[0], S = main.S;
    let best = null;
    for (let s = 11000; s < 12900; s += 40) {
      const i = Math.min(main.N - 1, Math.round(s / o.rivers.DS));
      for (const side of [-1, 1]) for (let e = 28; e <= 70; e += 7) {
        const lat = side * (S.w[i] / 2 + e), x = S.x[i] - S.tz[i] * lat, z = S.z[i] + S.tx[i] * lat;
        if (o.isWet(x, z) || slope(x, z, 5) > 0.2) continue;
        const score = H(x, z) - S.level[i] - e * 0.12;
        if (!best || score > best.score) best = { x, z, score, rx: S.x[i], rz: S.z[i] };
      }
    }
    const { x: cx, z: cz } = best;
    const door = Math.atan2(best.rx - cx, best.rz - cz) + Math.PI;   // away from the river
    const R = 4.2, N = 18, CH = 0.62;
    let base = Infinity;
    for (let k = 0; k < N; k++) { const a = k / N * Math.PI * 2; base = Math.min(base, H(cx + Math.sin(a) * R, cz + Math.cos(a) * R)); }
    for (let k = 0; k < N; k++) {
      const a = k / N * Math.PI * 2, x = cx + Math.sin(a) * R, z = cz + Math.cos(a) * R;
      const da = Math.abs(Math.atan2(Math.sin(a - door), Math.cos(a - door)));
      const isDoor = da < 0.2;
      // Broken top: tall on the gorge side, fallen low elsewhere.
      const courses = Math.round(2 + 9 * smooth(0.3, 1, 0.5 + 0.5 * Math.cos(a - door - Math.PI)) * (0.7 + 0.3 * hash(k, 3)));
      const g = H(x, z);
      for (let c = isDoor ? Math.min(courses, 4) : 0; c < courses; c++) {
        const y = c === 0 ? (g + base + CH) / 2 - 0.1 : base + (c + 0.5) * CH;
        const sy = c === 0 ? base + CH - g + 0.25 : CH * 0.96;
        block(x, y, z, 1.4, sy, 0.85, a + (c % 2) * 0.17, 0, 0, 0.82 + 0.25 * hash(k, c));
      }
      if (!isDoor && courses > 1) collide(x, z, 1.05);
    }
    for (let k = 0; k < 26; k++) {
      const a = hash(k, 41) * Math.PI * 2, d = R + 1.5 + hash(k, 42) * 9, x = cx + Math.sin(a) * d, z = cz + Math.cos(a) * d;
      block(x, H(x, z) + 0.22, z, 1.3, 0.55, 0.8, hash(k, 43) * 6, (hash(k, 44) - 0.5) * 0.5, (hash(k, 45) - 0.5) * 0.4, 0.75 + 0.2 * hash(k, 46));
    }
    sites.tower = { x: cx, z: cz, door };
    places.push({ id: 'ruin-tower', name: 'Gorge Watch', sub: 'Ruined tower', x: cx, z: cz, reach: 30, note: RUIN_NOTES.tower });
  }

  // ── The longhouse by the lake, and its orchard ─────────────────────
  const orchardTrees = [];
  {
    const L = o.lakes.reduce((b, l) => (Math.hypot(l.x - 1800, l.z - 1350) < Math.hypot(b.x - 1800, b.z - 1350) ? l : b));
    let best = null;
    for (let k = 0; k < 72; k++) for (let d = 40; d <= 200; d += 20) {
      const a = k / 72 * Math.PI * 2, R = o.lakeRadius(L, a) + d;
      const x = L.x + Math.cos(a) * R, z = L.z + Math.sin(a) * R;
      if (o.isWet(x, z)) continue;
      const sl = slope(x, z, 12), h = H(x, z) - L.level;
      if (h < 1.5) continue;
      const score = -sl * 40 - Math.abs(h - 4) * 0.3 - d * 0.01;
      if (!best || score > best.score) best = { x, z, score, a };
    }
    const { x: cx, z: cz } = best;
    // Long axis along the shore; the door faces the lake.
    const yaw = best.a + Math.PI / 2;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), sx = Math.cos(yaw), sz = -Math.sin(yaw);
    const toLake = [L.x - cx, L.z - cz], doorSide = Math.sign(toLake[0] * sx + toLake[1] * sz) || 1;
    const halfL = 10, halfW = 3.6, CH = 0.6;
    const wall = (ax, az, bx, bz, gap) => {
      const len = Math.hypot(bx - ax, bz - az), n = Math.round(len / 1.4), ry = Math.atan2(bx - ax, bz - az);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        if (gap && Math.abs(t - 0.5) * len < 1.1) continue;
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t, g = H(x, z);
        const courses = Math.floor(1 + 2.6 * hash(Math.round(x * 3), Math.round(z * 3)));
        for (let c = 0; c < courses; c++) block(x, g + (c + 0.4) * CH, z, 0.75, CH * 0.95, 1.4 * len / n / 1.4, ry + (hash(k, c) - 0.5) * 0.1, 0, 0, 0.8 + 0.25 * hash(c, k));
        if (courses >= 2) collide(x, z, 0.8);
      }
    };
    const corner = (u, v) => [cx + fx * u + sx * v, cz + fz * u + sz * v];
    const c1 = corner(-halfL, -halfW), c2 = corner(halfL, -halfW), c3 = corner(halfL, halfW), c4 = corner(-halfL, halfW);
    wall(...c1, ...c2, doorSide < 0); wall(...c2, ...c3, false); wall(...c3, ...c4, doorSide > 0); wall(...c4, ...c1, false);
    // Hearth ring in the middle.
    for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2, x = cx + Math.cos(a) * 0.95, z = cz + Math.sin(a) * 0.95; stone(x, H(x, z) + 0.08, z, 0.28, 0.6, a, 0.7); }
    // Tumbled stones.
    for (let k = 0; k < 18; k++) {
      const u = (hash(k, 71) - 0.5) * 26, v = (hash(k, 72) < 0.5 ? -1 : 1) * (halfW + 0.8 + hash(k, 73) * 3);
      const [x, z] = corner(u, v);
      block(x, H(x, z) + 0.2, z, 0.75, 0.55, 1.3, yaw + hash(k, 74), (hash(k, 75) - 0.5) * 0.4, 0, 0.75);
    }
    // The orchard, inland of the house.
    for (let k = 0; k < 9; k++) {
      const u = -12 + (k % 3) * 11 + (hash(k, 81) - 0.5) * 4, v = -doorSide * (halfW + 10 + Math.floor(k / 3) * 9 + (hash(k, 82) - 0.5) * 3);
      const [x, z] = corner(u, v);
      if (o.isWet(x, z)) continue;
      orchardTrees.push({ x, z, y: H(x, z), lean: (hash(k, 83) - 0.5) * 0.35, yaw: hash(k, 84) * 6.3, s: 0.8 + 0.4 * hash(k, 85) });
      collide(x, z, 0.45);
    }
    sites.longhouse = { x: cx, z: cz, yaw, corner, doorSide };
    places.push({ id: 'ruin-longhouse', name: 'Applegarth', sub: 'Ruined longhouse', x: cx, z: cz, reach: 32, note: RUIN_NOTES.longhouse });
  }

  // ── The old ford ─────────────────────────────────────────────────────
  {
    const main = o.rivers.list[0], S = main.S;
    let bi = -1;
    for (let s = 5200; s < 9800; s += 8) {
      const i = Math.round(s / o.rivers.DS);
      if (S.rapid[i] > 0.05 || S.canyon[2 * i] > 0.2 || S.canyon[2 * i + 1] > 0.2) continue;
      if (bi < 0 || S.w[i] < S.w[bi]) bi = i;
    }
    const i = bi, hw = S.w[i] / 2, nx = -S.tz[i], nz = S.tx[i], level = S.level[i];
    const ry = Math.atan2(S.tx[i], S.tz[i]);
    for (const side of [-1, 1]) {
      const x = S.x[i] + nx * side * (hw + 2.2), z = S.z[i] + nz * side * (hw + 2.2), g = H(x, z);
      const courses = side < 0 ? 4 : 2;
      for (let c = 0; c < courses; c++) for (const off of [-0.55, 0.55]) {
        const bx = x + S.tx[i] * off, bz = z + S.tz[i] * off;
        block(bx, Math.min(g, level) - 0.4 + (c + 0.5) * 0.65, bz, 2.2, 0.62, 1.05, ry + (c % 2) * 0.05, 0, 0, 0.75 + 0.2 * hash(c, side + 2));
      }
      collide(x, z, 1.5);
    }
    const n = Math.floor((hw * 2 - 1) / 1.7);
    for (let k = 0; k <= n; k++) {
      const lat = -hw + 0.5 + k * (hw * 2 - 1) / Math.max(1, n), x = S.x[i] + nx * lat, z = S.z[i] + nz * lat;
      stone(x, level - 0.06, z, 0.5 + 0.12 * hash(k, 91), 0.42, hash(k, 92) * 6, 0.85);
    }
    sites.ford = { x: S.x[i], z: S.z[i], i, nx, nz, hw, level };
    places.push({ id: 'ruin-ford', name: 'The Old Ford', sub: 'Stepping stones', x: S.x[i], z: S.z[i], reach: 30, note: RUIN_NOTES.ford });
  }

  // ── The Old Way: waystones from the Crown to The Watchers, by the ford ─
  const waystones = [];
  {
    const route = [[crown.x + axis[0] * 60, crown.z + axis[1] * 60], [sites.ford.x - sites.ford.nx * 24, sites.ford.z - sites.ford.nz * 24], [sites.ford.x + sites.ford.nx * 24, sites.ford.z + sites.ford.nz * 24], [watchers.x - 22, watchers.z - 18]];
    let k = 0;
    for (let seg = 0; seg < route.length - 1; seg++) {
      if (seg === 1) continue;   // the ford itself
      const [ax, az] = route[seg], [bx, bz] = route[seg + 1];
      const len = Math.hypot(bx - ax, bz - az), n = Math.floor(len / 150), px = -(bz - az) / len, pz = (bx - ax) / len;
      for (let j = 1; j <= n; j++, k++) {
        const t = j / (n + 1), off = (hash(k, 101) - 0.5) * 14;
        const x = ax + (bx - ax) * t + px * off, z = az + (bz - az) * t + pz * off;
        if (o.isWet(x, z) || slope(x, z) > 0.55) continue;
        waystones.push({ x, z, k, ry: Math.atan2(bx - ax, bz - az) + (hash(k, 102) - 0.5) * 0.6 });
      }
    }
    // The marked stone: the waystone nearest the middle of the first leg.
    const mid = [(route[0][0] + route[1][0]) / 2, (route[0][1] + route[1][1]) / 2];
    let mi = 0;
    waystones.forEach((w, i) => { if (Math.hypot(w.x - mid[0], w.z - mid[1]) < Math.hypot(waystones[mi].x - mid[0], waystones[mi].z - mid[1])) mi = i; });
    waystones.forEach((w, i) => {
      if (i === mi) return;
      const fallen = hash(w.k, 103) < 0.22, g = H(w.x, w.z);
      if (fallen) block(w.x, g + 0.2, w.z, 0.55, 1.5, 0.35, w.ry, 1.5, 0.1, 0.8);
      else { block(w.x, g + 0.55, w.z, 0.55, 1.5, 0.35, w.ry, (hash(w.k, 104) - 0.5) * 0.18, (hash(w.k, 105) - 0.5) * 0.18, 0.9); collide(w.x, w.z, 0.5); }
    });
    const m = waystones[mi];
    sites.marked = { x: m.x, z: m.z, ry: m.ry };
    sites.way = route;
    places.push({ id: 'ruin-marked', name: 'The Marked Stone', sub: 'On the old way', x: m.x, z: m.z, reach: 14, note: RUIN_NOTES.marked });
  }

  // ── The carved stone (carvings show only in raking light or torchlight) ─
  const carveUniform = { value: 0.1 };
  {
    const tex = carvingTexture(THREE);
    const mat = new THREE.MeshStandardMaterial({ color: 0x7a786c, roughness: 0.95 });
    mat.onBeforeCompile = shader => {
      shader.uniforms.uCarve = { value: tex };
      shader.uniforms.uRake = carveUniform;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vCarveUv;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvCarveUv = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uCarve;\nuniform float uRake;\nvarying vec2 vCarveUv;')
        .replace('#include <color_fragment>', `#include <color_fragment>
  vec2 cv = texture2D(uCarve, vCarveUv).rg;
  diffuseColor.rgb *= 1.0 - cv.r * uRake * 0.75;
  diffuseColor.rgb += cv.g * (1.0 - cv.r) * uRake * 0.06;`);
    };
    mat.customProgramCacheKey = () => 'carvedStone';
    const geo = new THREE.BoxGeometry(1, 1, 1, 2, 4, 1);
    roughen(geo, 0.025, 5);
    const m = new THREE.Mesh(geo, mat);
    const { x, z, ry } = sites.marked;
    m.scale.set(1.05, 2.7, 0.5);
    m.position.set(x, H(x, z) + 1.2, z);
    m.rotation.set(0.04, ry + Math.PI / 2, -0.03);
    m.castShadow = !o.isMobile; m.receiveShadow = true;
    o.scene.add(m);
    collide(x, z, 0.8);
  }

  // ── Instanced stone ─────────────────────────────────────────────────
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96 });
  function instanced(geo, list) {
    const mesh = new THREE.InstancedMesh(geo, stoneMat, list.length);
    const d = new THREE.Object3D(), c = new THREE.Color();
    list.forEach((b, i) => {
      d.position.set(b.x, b.y, b.z); d.rotation.set(b.rx, b.ry, b.rz, 'YXZ'); d.scale.set(b.sx, b.sy, b.sz); d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
      const v = 0.85 + 0.3 * hash(Math.round(b.x * 10), Math.round(b.z * 10));
      c.setRGB(0.36 * v * b.shade, 0.35 * v * b.shade, 0.31 * v * b.shade);
      mesh.setColorAt(i, c);
    });
    mesh.castShadow = !o.isMobile; mesh.receiveShadow = true;
    mesh.userData.settled = true;
    mesh.userData.drawDistance = o.isMobile ? 1400 : 2600;
    o.scene.add(mesh);
    return mesh;
  }
  const blockGeo = new THREE.BoxGeometry(1, 1, 1, 2, 2, 2); roughen(blockGeo, 0.06, 3);
  const rubbleGeo = new THREE.DodecahedronGeometry(1, 0); roughen(rubbleGeo, 0.12, 7);
  instanced(blockGeo, blocks);
  instanced(rubbleGeo, rubble);

  // ── Orchard trees: blossom, leaf, fruit, bare ────────────────────────
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3c2e, roughness: 1 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x5d7a3e, roughness: 0.9 });
  const fruitMat = new THREE.MeshStandardMaterial({ color: 0x9a2a1c, roughness: 0.6 });
  const trunkGeo = new THREE.CylinderGeometry(0.12, 0.22, 2.0, 6, 3).translate(0, 1.0, 0);
  {
    const p = trunkGeo.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) + Math.sin(y * 2.1) * 0.12); }
    trunkGeo.computeVertexNormals();
  }
  const crownGeo = new THREE.IcosahedronGeometry(1.7, 1); roughen(crownGeo, 0.25, 13);
  const fruitGeo = new THREE.IcosahedronGeometry(0.09, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, orchardTrees.length);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, orchardTrees.length);
  const fruits = new THREE.InstancedMesh(fruitGeo, fruitMat, orchardTrees.length * 14);
  {
    const d = new THREE.Object3D();
    orchardTrees.forEach((t, i) => {
      d.position.set(t.x, t.y - 0.1, t.z); d.rotation.set(t.lean, t.yaw, t.lean * 0.5); d.scale.setScalar(t.s); d.updateMatrix();
      trunks.setMatrixAt(i, d.matrix);
      d.position.set(t.x + Math.sin(t.yaw) * t.lean * 1.6, t.y + 2.5 * t.s, t.z + Math.cos(t.yaw) * t.lean * 1.6);
      d.scale.set(1.25 * t.s, 0.85 * t.s, 1.15 * t.s); d.rotation.set(0, t.yaw, 0); d.updateMatrix();
      crowns.setMatrixAt(i, d.matrix);
      const cx = d.position.x, cy = d.position.y, cz = d.position.z;
      for (let k = 0; k < 14; k++) {
        const a = hash(i, k * 3) * Math.PI * 2, b = (hash(i, k * 3 + 1) - 0.4) * 1.4;
        d.position.set(cx + Math.cos(a) * Math.cos(b) * 2.05 * t.s, cy + Math.sin(b) * 1.4 * t.s - 0.2, cz + Math.sin(a) * Math.cos(b) * 1.9 * t.s);
        d.scale.setScalar(1); d.updateMatrix();
        fruits.setMatrixAt(i * 14 + k, d.matrix);
      }
    });
    for (const m of [trunks, crowns, fruits]) { m.castShadow = !o.isMobile; m.receiveShadow = true; m.userData.settled = true; m.userData.noChunk = true; o.scene.add(m); }
  }
  let orchardDay = -1;
  const _leaf = new THREE.Color(0x5d7a3e), _blossom = new THREE.Color(0xe8d8d6), _autumn = new THREE.Color(0xa0782e);
  function updateOrchard(day) {
    if (Math.round(day) === orchardDay) return;
    orchardDay = Math.round(day);
    // Bare in winter; blossom in late April and May; leaves; apples from late August.
    const leafOut = smooth(95, 115, day) * (1 - smooth(300, 318, day));
    const blossom = smooth(108, 118, day) * (1 - smooth(135, 148, day));
    const autumn = smooth(262, 290, day);
    crownMat.color.copy(_leaf).lerp(_autumn, autumn).lerp(_blossom, blossom);
    crowns.visible = leafOut > 0.05;
    crowns.scale.setScalar(1);
    crownMat.transparent = false;
    fruits.visible = day > 236 && day < 300;
  }

  // ── Finds ───────────────────────────────────────────────────────────
  const findMats = {
    stone: new THREE.MeshStandardMaterial({ color: 0x8a8676, roughness: 0.9 }),
    green: new THREE.MeshStandardMaterial({ color: 0x4e6a4a, roughness: 0.35 }),
    bone: new THREE.MeshStandardMaterial({ color: 0xd9ceb0, roughness: 0.7 }),
    amber: new THREE.MeshStandardMaterial({ color: 0xc8741c, roughness: 0.25, emissive: 0x5a2a04, emissiveIntensity: 0.3 }),
    bronze: new THREE.MeshStandardMaterial({ color: 0x6e5a2e, roughness: 0.5, metalness: 0.6 }),
    clay: new THREE.MeshStandardMaterial({ color: 0x9a5c3a, roughness: 0.9 }),
    ochre: new THREE.MeshStandardMaterial({ color: 0x9a3a22, roughness: 0.95 }),
    quartz: new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.3 })
  };
  const MODELS = {
    disc: g => add(g, new THREE.CylinderGeometry(0.11, 0.11, 0.025, 14), findMats.stone, 0, 0.02, 0, 0.3, 0, 0.1),
    flute: g => add(g, new THREE.CylinderGeometry(0.012, 0.014, 0.22, 6), findMats.bone, 0, 0.02, 0, Math.PI / 2, 0.4, 0),
    axe: g => { const m = add(g, new THREE.DodecahedronGeometry(0.08, 0), findMats.green, 0, 0.03, 0, 0, 0.5, 0); m.scale.set(1.6, 0.45, 0.85); },
    bead: g => add(g, new THREE.SphereGeometry(0.035, 10, 8), findMats.amber, 0, 0.025, 0),
    figure: g => { add(g, new THREE.CylinderGeometry(0.012, 0.016, 0.2, 6), findMats.bone, 0, 0.02, 0, Math.PI / 2, 1.1, 0); add(g, new THREE.SphereGeometry(0.018, 8, 6), findMats.bone, 0.11 * Math.cos(1.1), 0.02, -0.11 * Math.sin(1.1)); },
    sling: g => { for (let k = 0; k < 9; k++) add(g, new THREE.SphereGeometry(0.045, 7, 5), findMats.stone, (hash(k, 1) - 0.5) * 0.25, 0.03 + (k > 5 ? 0.06 : 0), (hash(k, 2) - 0.5) * 0.25); },
    deer: g => { const b = add(g, new THREE.BoxGeometry(0.1, 0.045, 0.04), findMats.clay, 0, 0.06, 0); add(g, new THREE.BoxGeometry(0.03, 0.05, 0.03), findMats.clay, 0.06, 0.09, 0); for (const lx of [-0.04, 0.04]) for (const lz of [-0.012, 0.012]) add(g, new THREE.BoxGeometry(0.012, 0.05, 0.012), findMats.clay, lx, 0.025, lz); return b; },
    quern: g => { const m = add(g, new THREE.CylinderGeometry(0.28, 0.3, 0.12, 10), findMats.stone, 0, 0.04, 0); m.scale.set(1.5, 1, 0.9); add(g, new THREE.SphereGeometry(0.08, 8, 6), findMats.stone, 0.1, 0.12, 0); },
    blade: g => { add(g, new THREE.BoxGeometry(0.16, 0.01, 0.035), findMats.bronze, -0.06, 0.02, 0, 0, 0, 0.5); add(g, new THREE.BoxGeometry(0.16, 0.01, 0.035), findMats.bronze, 0.06, 0.02, 0, 0, 0, -0.5); },
    quartz: g => { for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; add(g, new THREE.DodecahedronGeometry(0.07, 0), findMats.quartz, Math.cos(a) * 2.6, 0.03, Math.sin(a) * 2.6); } },
    marks: () => {},
    lamp: g => { add(g, new THREE.CylinderGeometry(0.09, 0.07, 0.06, 10), findMats.stone, 0, 0.03, 0); add(g, new THREE.DodecahedronGeometry(0.05, 0), findMats.ochre, 0.15, 0.03, 0.05); }
  };
  function add(g, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m; }

  const finds = FINDS.map((f, n) => {
    const at = findSpot(f.at, n);
    const g = new THREE.Group();
    MODELS[f.id](g);
    g.position.set(at[0], H(at[0], at[1]) - 0.02, at[1]);
    g.rotation.y = hash(n, 200) * 6.3;
    g.visible = false;
    o.scene.add(g);
    return { ...f, key: 'find:' + f.id, x: at[0], z: at[1], group: g, glint: null, found: false };
  });
  function findSpot(at, n) {
    const j = (a, b, r) => [a + (hash(n, 210) - 0.5) * r, b + (hash(n, 211) - 0.5) * r];
    const l = type => landmark(type);
    switch (at) {
      case 'crown': return j(crown.x + 3, crown.z + 4, 2);
      case 'sisters': return j(l('sisters').x + 7, l('sisters').z - 2, 2);
      case 'ring': return j(l('ring').x - 6, l('ring').z + 8, 2);
      case 'cairn': return j(l('cairn').x + 4, l('cairn').z + 4.5, 1.5);
      case 'watchers': return j(watchers.x + 2.4, watchers.z - 1.2, 0.5);
      case 'tower': { const { x, z, door } = sites.tower; return [x + Math.sin(door) * 6.2, z + Math.cos(door) * 6.2]; }
      case 'longhouse': return [sites.longhouse.x + 1.6, sites.longhouse.z + 0.6];
      case 'longhouse2': return sites.longhouse.corner(-7, 0.8 * sites.longhouse.doorSide);
      case 'ford': { const f = sites.ford; return [f.x + f.nx * (f.hw - 1.2), f.z + f.nz * (f.hw - 1.2)]; }
      case 'summit': return [sites.summit.x, sites.summit.z];
      case 'marked': return [sites.marked.x, sites.marked.z];
      case 'cavemouth': { const c = o.caves[4 % o.caves.length]; return [c.x + Math.cos(c.a) * 9 + 2.5, c.z + Math.sin(c.a) * 9]; }
    }
    return [0, 0];
  }
  // A glint catches the eye from a little way off, by day.
  const glintTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 30); gr.addColorStop(0, 'rgba(255,250,235,1)'); gr.addColorStop(0.15, 'rgba(255,240,210,0.6)'); gr.addColorStop(1, 'rgba(255,240,210,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(255,250,240,0.8)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(32, 4); g.lineTo(32, 60); g.moveTo(4, 32); g.lineTo(60, 32); g.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  for (const f of finds) {
    if (f.read) continue;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
    s.scale.setScalar(0.5);
    s.position.copy(f.group.position).add(new THREE.Vector3(0, f.id === 'quartz' ? 0.15 : 0.12, 0));
    if (f.id === 'quartz') s.position.x += 2.6;
    s.visible = false;
    o.scene.add(s);
    f.glint = s;
  }

  // ── Through the year and the night ──────────────────────────────────
  const crownMats = [];
  crown.group.traverse(m => { if (m.isMesh) { m.material = m.material.clone(); m.material.emissive = new THREE.Color(0xffb060); m.material.emissiveIntensity = 0; crownMats.push(m.material); } });
  let glow = 0, slabGlow = 0, checkTimer = 0, foundCount = 0;
  const _f = new THREE.Vector3(), _v = new THREE.Vector3();
  const dayOf = d => (d - new Date(d.getFullYear(), 0, 0)) / 86400000;
  const near = (day, target, w) => Math.abs(day - target) <= w;

  /**
   * @param {number} dt
   * @param {object} env  { player, camera, date, atmo, journal, anomalies, torchOn, debugEvent }
   */
  function update(dt, env) {
    const { player, camera, atmo, journal } = env;
    const day = dayOf(env.date);
    updateOrchard(day);

    // Raking light on the marked stone: low sun across its face, or a torch close by.
    {
      const { x, z, ry } = sites.marked;
      const e = atmo.sunElevation, nX = Math.cos(ry), nZ = -Math.sin(ry);
      const across = 1 - Math.abs(atmo.sunDir.x * nX + atmo.sunDir.z * nZ) / Math.max(0.05, Math.hypot(atmo.sunDir.x, atmo.sunDir.z));
      let rake = e > -0.01 ? (1 - smooth(0.06, 0.26, e)) * (0.55 + 0.45 * across) * smooth(-0.01, 0.02, e) : 0;
      if (env.torchOn && Math.hypot(player.x - x, player.z - z) < 12) rake = Math.max(rake, 0.85);
      carveUniform.value += (Math.max(0.08, rake) - carveUniform.value) * Math.min(1, dt * 0.8);
    }

    // Finds: shown and glinting only nearby; picked up by walking onto them.
    camera.getWorldDirection(_f);
    foundCount = 0;
    for (const f of finds) {
      if (!f.found && journal.has(f.key)) { f.found = true; f.group.visible = false; if (f.glint) f.glint.visible = false; }
      if (f.found) foundCount++;
    }
    for (const f of finds) {
      if (f.found) continue;
      const d = Math.hypot(player.x - f.x, player.z - f.z);
      f.group.visible = d < 90;
      if (f.glint) {
        f.glint.visible = d < 60 && d > 1.5;
        if (f.glint.visible) {
          _v.copy(f.glint.position).sub(camera.position).normalize();
          const tw = 0.5 + 0.5 * Math.sin(performance.now() * 0.004 + f.x);
          f.glint.material.opacity = smooth(0.15, 0.5, atmo.daylight) * smooth(0.9, 0.97, _f.dot(_v)) * (0.35 + 0.65 * tw * tw) * (1 - smooth(30, 60, d));
        }
      }
      const reach = f.id === 'quartz' ? 4 : f.read ? 7 : 2.2;
      if (d > reach) continue;
      if (f.read && carveUniform.value < 0.45) {
        if (d < 5) journal.record('find-pre:marks', 'find', 'A smooth stone', 'A taller stone on the old way. I ran my hand over it and thought I felt grooves, but in this light there is nothing to see.', f.x, f.z);
        continue;
      }
      f.found = true; f.group.visible = false; if (f.glint) f.glint.visible = false;
      journal.record(f.key, 'find', f.name, f.note, f.x, f.z, [f.read ? 'IN THE LOW LIGHT' : 'FOUND', f.name, f.read ? 'Carvings' : 'Something old']);
      foundCount++;
      for (const [n, title, text] of REFLECTIONS) if (foundCount >= n) journal.record('lore:' + n, 'find', title, text, player.x, player.z);
    }

    checkTimer -= dt;
    if (checkTimer <= 0) {
      checkTimer = 0.5;
      // The Old Way: the first waystone you come close to.
      for (const w of waystones) if (Math.abs(w.x - player.x) < 8 && Math.abs(w.z - player.z) < 8) {
        journal.record('ruin:way', 'place', 'The Old Way', 'A small standing stone, and another beyond it, and another: a line of them across the country. An old road, marked out so you could not lose it.', w.x, w.z, ['DISCOVERED', 'The Old Way', 'A line of waystones']);
        break;
      }
    }

    // ── The sun in the stones ──────────────────────────────────────
    const c = sites.crown, dc = Math.hypot(player.x - c.x, player.z - c.z);
    let target = 0;
    const e = atmo.sunElevation, sh = Math.hypot(atmo.sunDir.x, atmo.sunDir.z);
    // ?debug: __explorer.ruinsEvent forces the alignment whatever the sun is doing.
    const forced = env.debugEvent === 'midsummer' || env.debugEvent === 'midwinter' || env.debugEvent === 'equinox';
    if (dc < 60 && ((e > -0.012 && e < 0.09 && sh > 0) || forced)) {
      const sx = sh > 0 ? atmo.sunDir.x / sh : 0, sz = sh > 0 ? atmo.sunDir.z / sh : 0;
      const onAxis = forced ? 1 : Math.abs(sx * c.axis[0] + sz * c.axis[1]);     // midsummer rise / midwinter set
      const onEast = forced ? 1 : Math.abs(sx);                                    // equinox rise and set
      const summer = near(day, 172, 4) || env.debugEvent === 'midsummer', winter = near(day, 355, 4) || env.debugEvent === 'midwinter';
      const equinox = near(day, 79, 3) || near(day, 265, 3) || env.debugEvent === 'equinox';
      const y = env.date.getFullYear();
      if ((summer || winter) && onAxis > Math.cos(9 * Math.PI / 180)) {
        target = 1;
        const rising = forced ? env.debugEvent === 'midsummer' : atmo.sunDir.x > 0;
        if (summer && rising) journal.record('event:midsummer:' + y, 'find', 'The longest day', 'I was in the ring at sunrise on the longest day. The sun came up exactly over the far stone, and its light ran straight down the avenue and in between the stones, and they all went gold at once. They built the whole thing for this.', player.x, player.z, ['MIDSUMMER', 'The sun in the stones', 'The Crown of Stones']);
        if (winter && !rising) journal.record('event:midwinter:' + y, 'find', 'The shortest day', 'The sun went down on the shortest day exactly along the avenue, behind the circle as I stood by the far stone, the last of it shining through between the stones. The same line as the midsummer sunrise, the other way. Turn of the year.', player.x, player.z, ['MIDWINTER', 'The sun goes down in the stones', 'The Crown of Stones']);
      } else if (equinox && onEast > Math.cos(6 * Math.PI / 180)) {
        target = 0.8;
        journal.record('event:equinox:' + y + (day > 180 ? 'b' : 'a'), 'find', 'Equinox', 'The sun stood exactly in the gap between the two east stones. Day and night the same length. They marked this too.', player.x, player.z, ['EQUINOX', 'Day and night in balance', 'The Crown of Stones']);
      }
    }
    glow += (target - glow) * Math.min(1, dt * 0.6);
    for (const m of crownMats) m.emissiveIntensity = glow * 0.22;

    // ── Dark nights at The Watchers ────────────────────────────────
    const dark = atmo.night > 0.85 && atmo.moonIllumination < 0.3;
    const vigilNight = dark || env.debugEvent === 'vigil';
    if (env.anomalies) {
      env.anomalies.setVigil(vigilNight ? { x: watchers.x, z: watchers.z, r: 5.5, a0: 0.4 } : null);
      const active = vigilNight && env.anomalies.vigilActive;
      slabGlow += ((active ? 1 : 0) - slabGlow) * Math.min(1, dt * 0.3);
      slabMat.emissiveIntensity = slabGlow * (0.55 + 0.1 * Math.sin(performance.now() * 0.0009));
      const dw = Math.hypot(player.x - watchers.x, player.z - watchers.z);
      if (active && dw < 450) {
        camera.getWorldDirection(_f);
        _v.set(watchers.x - camera.position.x, 0, watchers.z - camera.position.z).normalize();
        if (_f.x * _v.x + _f.z * _v.z > 0.85)
          journal.record('event:vigil', 'strange', 'They were standing in the ring', 'A pale light in the middle of The Watchers, low down, and tall thin figures standing round it in the dark, quite still, all facing in. I did not go closer.', player.x, player.z, ['THE WATCHERS', 'On a dark night', 'Something is standing in the ring']);
      }
    }
  }

  return {
    update, places, sites, finds, findCount: FINDS.length, waystones,
    get foundCount() { return foundCount; }
  };
}

// Push vertices about a little so stone does not look machined.
function roughen(geo, amount, seed) {
  const p = geo.attributes.position, seen = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let d = seen.get(key);
    if (!d) { d = [hash(i, seed) - 0.5, hash(i, seed + 1) - 0.5, hash(i, seed + 2) - 0.5]; seen.set(key, d); }
    p.setXYZ(i, p.getX(i) + d[0] * amount, p.getY(i) + d[1] * amount, p.getZ(i) + d[2] * amount);
  }
  geo.computeVertexNormals();
}

// Grooves (red) and their lit upper edges (green): spirals, the ring-and-line
// sign, tall figures and a long shape with lines around it.
function carvingTexture(THREE) {
  const W = 256, Hh = 512;
  const c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, Hh);
  const draw = (colour, dy) => {
    g.save(); g.translate(0, dy); g.strokeStyle = colour; g.lineCap = 'round'; g.lineWidth = 7;
    const spiral = (cx, cy, r, turns) => { g.beginPath(); for (let t = 0; t <= turns * Math.PI * 2; t += 0.15) { const rr = r * t / (turns * Math.PI * 2); g.lineTo(cx + Math.cos(t) * rr, cy + Math.sin(t) * rr); } g.stroke(); };
    const sign = (cx, cy, r) => { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(cx, cy - r * 1.6); g.lineTo(cx, cy + r * 1.6); g.stroke(); };
    const figure = (cx, cy, s) => {
      g.beginPath(); g.arc(cx, cy - 70 * s, 9 * s, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(cx, cy - 60 * s); g.lineTo(cx, cy - 18 * s); g.lineTo(cx - 8 * s, cy + 20 * s); g.moveTo(cx, cy - 18 * s); g.lineTo(cx + 8 * s, cy + 20 * s);
      g.moveTo(cx, cy - 55 * s); g.quadraticCurveTo(cx - 14 * s, cy - 30 * s, cx - 12 * s, cy + 4 * s); g.moveTo(cx, cy - 55 * s); g.quadraticCurveTo(cx + 14 * s, cy - 30 * s, cx + 12 * s, cy + 4 * s); g.stroke();
    };
    spiral(70, 70, 46, 3); spiral(190, 95, 38, 2.5);
    sign(128, 190, 22);
    g.beginPath(); g.ellipse(128, 290, 70, 16, 0, 0, Math.PI * 2); g.stroke();
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; g.beginPath(); g.moveTo(128 + Math.cos(a) * 82, 290 + Math.sin(a) * 24); g.lineTo(128 + Math.cos(a) * 100, 290 + Math.sin(a) * 32); g.stroke(); }
    figure(80, 420, 1.2); figure(128, 425, 1.3); figure(176, 420, 1.2);
    sign(60, 480, 12); sign(196, 480, 12);
    g.restore();
  };
  // Draw edges first (green, shifted up), then grooves (red) on top additively.
  g.globalCompositeOperation = 'lighter';
  draw('#00ff00', -4);
  draw('#ff0000', 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}
