// Grown trees for Explorer.
//
// Every broadleaf tree in the world used to be a straight pole with two to
// four leafy balls on top: the same lollipop at every size, everywhere. This
// module grows a handful of real trees instead — a trunk that forks, limbs
// that bend and taper, twigs, and leaf cards clustered at the twig ends — for
// a few species with their own habits:
//
//   oak       short trunk, low fork, broad crown of crooked limbs
//   ash       tall straight leader, limbs rising steeply, airy oval crown
//   birch     slender, narrow, white bark, twigs hanging at the tips
//   thorn     a small crooked tree, many-stemmed, dense round head
//   hazel     an understory bush of springing rods from one stool
//
// Each species has a few variants (archetypes). Trees in the world are
// instances of an archetype: moved, turned, scaled and tinted. Three levels
// of detail per tree — full wood (all twigs) near, light wood (trunk and limbs)
// in the middle distance, leaf cards to TREE_LOD, and beyond that a few soft
// lobes on a plain trunk, computed from the same tree so the switch keeps the
// silhouette. In winter the cards turn to bare twig sprays and the limbs show.

export function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
export function hash2(ix, iz) {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function valueNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

// The stand map sampled on a 16 m lattice over one block and interpolated:
// placement loops ask for it at every few metres, and the stand edges are
// broad, so this is much cheaper and looks the same.
export function blockStands(standsAt, bx, bz, size) {
  const n = Math.round(size / 16) + 1, step = size / (n - 1);
  const C = new Float32Array(n * n), B = new Float32Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const st = standsAt(bx + i * step, bz + j * step);
    C[i * n + j] = st.conifer; B[i * n + j] = st.broadleaf;
  }
  let max = 0;
  for (let k = 0; k < n * n; k++) max = Math.max(max, C[k], B[k]);
  const out = { conifer: 0, broadleaf: 0 };
  const at = (x, z) => {
    const fx = Math.min(n - 1.001, Math.max(0, (x - bx) / step)), fz = Math.min(n - 1.001, Math.max(0, (z - bz) / step));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const k = i * n + j;
    out.conifer = (C[k] * (1 - u) + C[k + n] * u) * (1 - v) + (C[k + 1] * (1 - u) + C[k + n + 1] * u) * v;
    out.broadleaf = (B[k] * (1 - u) + B[k + n] * u) * (1 - v) + (B[k + 1] * (1 - u) + B[k + n + 1] * u) * v;
    return out;
  };
  at.max = max;
  return at;
}

// ── Species ───────────────────────────────────────────────────────
// H: height of the archetype in metres (instances scale from it).
// fork: trunk height (fraction of H) where the limbs start.
// limbs: [count, angle from vertical (rad), spread of angle, length × H].
// leader: the trunk carries on up through the crown.
// twigs: side shoots per limb; droop: tips hang (birch).
// cards: leaf cards; card: card half-size in metres; cluster: tuft radius.
export const SPECIES = {
  oak:   { H: 16, fork: 0.3, trunkR: 0.42, limbs: [6, 0.78, 0.3, 0.46], leader: false, twigs: 4, bend: 0.55, droop: 0, cards: 180, card: 1.15, cluster: 2.2, crownY: 0.68, barkKey: 'oak', leafKey: 'oak' },
  ash:   { H: 21, fork: 0.4, trunkR: 0.34, limbs: [7, 0.62, 0.2, 0.42], leader: true, twigs: 3, bend: 0.32, droop: 0.15, cards: 165, card: 1.1, cluster: 2.0, crownY: 0.7, barkKey: 'ash', leafKey: 'ash' },
  birch: { H: 18, fork: 0.34, trunkR: 0.2, limbs: [8, 0.8, 0.25, 0.27], leader: true, twigs: 3, bend: 0.25, droop: 0.65, cards: 135, card: 0.85, cluster: 1.4, crownY: 0.68, barkKey: 'birch', leafKey: 'birch' },
  thorn: { H: 6.5, fork: 0.24, trunkR: 0.16, limbs: [5, 0.9, 0.35, 0.48], leader: false, twigs: 3, bend: 0.8, droop: 0.1, cards: 100, card: 0.62, cluster: 1.05, crownY: 0.64, barkKey: 'oak', leafKey: 'thorn', stems: 2 },
  // Scots pine: a tall clean stem, orange above, and a flat-topped crown of
  // needle tufts on a few spreading, upturned limbs.
  pine:  { H: 24, fork: 0.6, trunkR: 0.34, limbs: [6, 1.12, 0.2, 0.21], leader: true, twigs: 3, bend: 0.45, droop: -0.15, cards: 150, card: 0.95, cluster: 1.6, crownY: 0.84, barkKey: 'pine', leafKey: 'pine', flat: true, stubs: 5 },
  // Norway spruce: straight to the tip, whorl on whorl of sweeping boughs.
  spruce: { H: 22, kind: 'spruce', trunkR: 0.36, barkKey: 'spruce', leafKey: 'spruce' },
  // A low dome of a bush (blackthorn, bramble, gorse from afar).
  bush:  { H: 2.2, fork: 0.0, trunkR: 0.04, limbs: [10, 0.95, 0.3, 0.62], leader: false, twigs: 2, bend: 0.7, droop: 0.25, cards: 70, card: 0.42, cluster: 0.6, crownY: 0.5, barkKey: 'hazel', leafKey: 'bush', stool: true },
  hazel: { H: 4.2, fork: 0.0, trunkR: 0.05, limbs: [8, 0.38, 0.25, 0.9], leader: false, twigs: 2, bend: 0.4, droop: 0.35, cards: 64, card: 0.5, cluster: 0.75, crownY: 0.6, barkKey: 'hazel', leafKey: 'hazel', stool: true }
};
export const VARIANTS = 3;

// ── Geometry ──────────────────────────────────────────────────────

class Buf {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.idx = []; this.extra = []; this.col = []; }
  geometry(THREE, extraName) {
    const g = new THREE.BufferGeometry();
    if (this.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (extraName) g.setAttribute(extraName, new THREE.Float32BufferAttribute(this.extra, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

// A tapered tube through points (THREE.Vector3[]) with radii, using a
// parallel-transported frame so it does not twist.
function addTube(THREE, buf, pts, radii, radial, colourAt = null) {
  const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), prevT = new THREE.Vector3();
  const q = new THREE.Quaternion(), axis = new THREE.Vector3(), P = new THREE.Vector3(), nn = new THREE.Vector3();
  const base = buf.pos.length / 3;
  let along = 0;
  for (let k = 0; k < pts.length; k++) {
    const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)];
    T.subVectors(b, a).normalize();
    if (k === 0) {
      N.set(0, 0, 1); if (Math.abs(T.z) > 0.9) N.set(1, 0, 0);
      N.sub(T.clone().multiplyScalar(N.dot(T))).normalize();
    } else {
      axis.crossVectors(prevT, T);
      const s = axis.length();
      if (s > 1e-6) { q.setFromAxisAngle(axis.multiplyScalar(1 / s), Math.asin(Math.min(1, s))); N.applyQuaternion(q); }
      along += pts[k].distanceTo(pts[k - 1]);
    }
    prevT.copy(T);
    B.crossVectors(T, N);
    const r = radii[k];
    for (let j = 0; j <= radial; j++) {
      const ang = j / radial * Math.PI * 2, c = Math.cos(ang), s = Math.sin(ang);
      nn.copy(N).multiplyScalar(c).addScaledVector(B, s);
      P.copy(pts[k]).addScaledVector(nn, r);
      buf.pos.push(P.x, P.y, P.z);
      buf.nor.push(nn.x, nn.y, nn.z);
      // Bark texture: about one repeat around a 0.5 m girth, square texels.
      buf.uv.push(j / radial * Math.max(1, Math.round(r * 6)), along / 1.6);
      buf.extra.push(0);
      if (colourAt) { const c = colourAt(P.y); buf.col.push(c[0], c[1], c[2]); } else buf.col.push(1, 1, 1);
    }
  }
  const ring = radial + 1;
  for (let k = 0; k < pts.length - 1; k++) for (let j = 0; j < radial; j++) {
    const a = base + k * ring + j, b = a + ring;
    buf.idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
}

/**
 * Grow one archetype. Returns geometries (wood: all branches; woodLite:
 * trunk and limbs only; leaves: cards with aCard) plus the far-LOD lobes
 * [{x,y,z,rx,ry}] and the bare trunk {r, h} in archetype metres.
 */
export function growArchetype(THREE, speciesName, variant) {
  const sp = SPECIES[speciesName];
  if (sp.kind === 'spruce') return growSpruce(THREE, speciesName, variant);
  const random = rng(0x7ee5 + variant * 977 + speciesName.length * 131 + speciesName.charCodeAt(0) * 7);
  const H = sp.H;
  const wood = new Buf(), lite = new Buf(), leaves = new Buf(), leavesLite = new Buf();
  const tips = [];                     // leaf tuft centres
  // Scots pine bark: grey-brown and plated below, flaking orange above.
  const colourAt = sp.barkKey === 'pine' ? (y) => { const t = Math.min(1, Math.max(0, (y / H - 0.35) / 0.3)); return [0.62 + 0.5 * t, 0.56 + 0.12 * t, 0.52 - 0.1 * t]; } : null;
  const up = new THREE.Vector3(0, 1, 0);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // A limb: a bending polyline from p0 along dir, length len, radius r0→r1.
  // Returns its points so children can sprout from them.
  function limb(p0, dir, len, r0, r1, segs, radial, depth) {
    const pts = [p0.clone()], radii = [r0];
    const d = dir.clone().normalize();
    const p = p0.clone();
    for (let k = 1; k <= segs; k++) {
      // Wander, rise towards the light, and (for slender twigs) sag.
      const wob = sp.bend * (depth === 0 ? 0.3 : 1);
      d.x += (random() - 0.5) * wob * 0.7;
      d.z += (random() - 0.5) * wob * 0.7;
      d.y += (random() - 0.5) * wob * 0.35 + (depth === 0 ? 0.08 : 0.04) - (depth >= 1 ? sp.droop * 0.12 * k / segs : 0);
      d.normalize();
      p.addScaledVector(d, len / segs);
      pts.push(p.clone());
      radii.push(r0 + (r1 - r0) * (k / segs));
    }
    // Thin limbs need fewer sides.
    radial = Math.min(radial, r0 > 0.2 ? 8 : r0 > 0.1 ? 5 : r0 > 0.05 ? 4 : 3);
    addTube(THREE, wood, pts, radii, radial, colourAt);
    if (depth <= 1) addTube(THREE, lite, pts, radii, Math.max(3, radial - 2), colourAt);
    return { pts, dir: d };
  }
  const sideDir = (parent, angle, azimuth) => {
    // A direction at `angle` from the parent axis, turned `azimuth` around it.
    const a = parent.clone().normalize();
    const ref = Math.abs(a.y) < 0.95 ? up : V(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(a, ref).normalize();
    const w = new THREE.Vector3().crossVectors(a, u);
    return a.multiplyScalar(Math.cos(angle)).addScaledVector(u, Math.sin(angle) * Math.cos(azimuth)).addScaledVector(w, Math.sin(angle) * Math.sin(azimuth)).normalize();
  };
  const at = (pts, t) => {
    const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f));
    return pts[i].clone().lerp(pts[i + 1], f - i);
  };

  // Twigs off a limb, ending in leaf tufts.
  function twigs(L, len, r, count) {
    for (let k = 0; k < count; k++) {
      const t = 0.35 + 0.65 * (k + random() * 0.8) / count;
      const p = at(L.pts, Math.min(1, t));
      const d = sideDir(L.dir, 0.6 + random() * 0.5, random() * 6.28);
      if (sp.droop > 0.3) d.y -= sp.droop * 0.35;
      // Twigs themselves are on the leaf (and winter twig) cards.
      tips.push(p.addScaledVector(d, len * (0.4 + random() * 0.4)));
    }
    tips.push(L.pts[L.pts.length - 1].clone());
  }

  const stems = sp.stool ? 0 : (sp.stems && random() < 0.6 ? sp.stems : 1);
  const trunkTop = H * sp.fork * (0.88 + random() * 0.24);
  let trunkR = sp.trunkR * (0.9 + random() * 0.2);
  const lobesFrom = [];
  if (sp.stool) {
    // Rods springing from a stool at the ground.
    const [n, ang, spread, lf] = sp.limbs;
    for (let k = 0; k < n; k++) {
      const az = k / n * 6.28 + random() * 0.6;
      const d = sideDir(up, ang + (random() - 0.5) * spread * 2, az);
      const L = limb(V(Math.cos(az) * 0.15, 0, Math.sin(az) * 0.15), d, H * lf * (0.75 + random() * 0.35), 0.045, 0.012, 4, 4, 0);
      twigs(L, H * 0.18, 0.012, sp.twigs);
    }
  } else {
    for (let s = 0; s < stems; s++) {
      const az = random() * 6.28;
      const lean = stems > 1 ? 0.25 + random() * 0.15 : 0.04 + random() * 0.05;
      const tdir = sideDir(up, lean, az);
      const base = stems > 1 ? V(Math.cos(az) * 0.12, 0, Math.sin(az) * 0.12) : V(0, 0, 0);
      const r = stems > 1 ? trunkR * 0.75 : trunkR;
      // Root flare: a short wide collar at the foot.
      addTube(THREE, wood, [V(base.x, -0.3, base.z), V(base.x, 0.35, base.z)], [r * 1.55, r * 1.05], 8, colourAt);
      addTube(THREE, lite, [V(base.x, -0.3, base.z), V(base.x, 0.35, base.z)], [r * 1.55, r * 1.05], 6, colourAt);
      const trunkLen = sp.leader ? H * 0.9 : trunkTop / Math.cos(lean);
      const T = limb(base.clone().setY(0.3), tdir, trunkLen, r, sp.leader ? r * 0.12 : r * 0.72, sp.leader ? 7 : 3, 8, 0);
      const [n, ang, spread, lf] = sp.limbs;
      const count = Math.max(3, n + Math.floor((random() - 0.5) * 3) - (stems - 1));
      let laz = random() * 6.28;
      for (let k = 0; k < count; k++) {
        laz += 2.39996 + (random() - 0.5) * 0.7;    // golden angle: limbs spiral round
        // Where on the trunk: at the fork for oaks, up the leader for ash/birch.
        const t = sp.leader ? (sp.fork / 0.9) + (1 - sp.fork / 0.9) * (k + 0.5) / count * 0.92 : 0.92 + random() * 0.08;
        const p = at(T.pts, t);
        const high = sp.leader ? (k / count) : 0;
        const a = ang * (1 - high * 0.45) + (random() - 0.5) * spread * 2;
        const d = sideDir(up, a, laz);
        const len = H * lf * (0.75 + random() * 0.45) * (sp.leader ? 1 - high * 0.55 : 1);
        const r0 = (sp.leader ? r * (1 - t * 0.7) : r * 0.72) * (0.55 + random() * 0.2);
        const L = limb(p, d, len, Math.max(0.03, r0), Math.max(0.015, r0 * 0.3), 4, 5, 1);
        // Secondary branches off the limb.
        const subs = sp.leader ? 2 : 3;
        for (let j = 0; j < subs; j++) {
          const q = at(L.pts, 0.35 + 0.55 * (j + random()) / subs);
          const d2 = sideDir(L.dir, 0.55 + random() * 0.45, random() * 6.28);
          d2.y += 0.15 - sp.droop * 0.3;
          const L2 = limb(q, d2, len * (0.45 + random() * 0.25), Math.max(0.02, r0 * 0.45), 0.012, 3, 3, 2);
          twigs(L2, H * 0.08, 0.012, sp.twigs - 1);
        }
        twigs(L, H * 0.1, 0.016, sp.twigs);
      }
      for (let k = 0; k < (sp.stubs || 0); k++) {
        // Dead lower branches: short grey snags on the clean stem.
        const p = at(T.pts, 0.25 + random() * (sp.fork / 0.9 - 0.3));
        const d = sideDir(up, 1.3 + random() * 0.4, random() * 6.28);
        limb(p, d, 0.6 + random() * 1.2, 0.04, 0.012, 1, 3, 2);
      }
      if (sp.leader) {
        // The leader's top is itself a tuft.
        tips.push(T.pts[T.pts.length - 1].clone());
        tips.push(at(T.pts, 0.93));
      }
      lobesFrom.push({ base, top: at(T.pts, sp.leader ? sp.fork / 0.9 : 1), r });
    }
  }

  // Leaf cards round the tufts. Normals point away from the crown's centre so
  // the head lights as one soft volume.
  const centre = new THREE.Vector3();
  for (const t of tips) centre.add(t);
  centre.multiplyScalar(1 / tips.length);
  const crownCentre = centre.clone(); crownCentre.y = Math.min(centre.y, H * sp.crownY);
  const n = new THREE.Vector3(), tv = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), P = new THREE.Vector3(), sn = new THREE.Vector3();
  const cardCentres = [];
  // The crown's envelope: an ellipsoid round the tufts. Some cards fill its
  // outer shell so the head reads as a full, rounded mass, not a spray.
  const env = V(0, 0, 0);
  for (const t of tips) { env.x += (t.x - centre.x) ** 2 + (t.z - centre.z) ** 2; env.y += (t.y - centre.y) ** 2; }
  const ex = Math.sqrt(env.x / tips.length / 2) * 1.5 + sp.cluster * 0.6, ey = sp.flat ? Math.min(Math.sqrt(env.y / tips.length) * 1.5 + sp.cluster * 0.5, ex * 0.45) : Math.max(Math.sqrt(env.y / tips.length) * 1.5 + sp.cluster * 0.5, ex * 0.74);
  for (let i = 0; i < sp.cards; i++) {
    let c;
    if (i % 5 < 2) {
      const z = random() * 2 - 1, a = random() * 6.28, rr = Math.sqrt(1 - z * z), rad = 0.62 + 0.38 * Math.sqrt(random());
      c = centre.clone().add(V(Math.cos(a) * rr * rad * ex, z * rad * ey * 0.9 + ey * 0.08, Math.sin(a) * rr * rad * ex));
    } else {
      const tip = tips[Math.floor(random() * tips.length)];
      const z = random() * 2 - 1, a = random() * 6.28, rr = Math.sqrt(1 - z * z), rad = sp.cluster * Math.cbrt(random());
      c = tip.clone().add(V(Math.cos(a) * rr * rad, z * rad * 0.75 - sp.droop * 0.4 * sp.cluster, Math.sin(a) * rr * rad));
    }
    cardCentres.push(c);
    const out = c.clone().sub(crownCentre).normalize();
    tv.set(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1).normalize();
    n.copy(out).multiplyScalar(0.5).addScaledVector(tv, 0.5).normalize();
    u.set(0, 1, 0).cross(n); if (u.lengthSq() < 1e-4) u.set(1, 0, 0); u.normalize();
    v.crossVectors(n, u).normalize();
    const spin = random() * 6.28, cs = Math.cos(spin), ss = Math.sin(spin);
    const uu = u.clone().multiplyScalar(cs).addScaledVector(v, ss), vv = v.clone().multiplyScalar(cs).addScaledVector(u, -ss);
    const s = sp.card * (0.8 + random() * 0.45);
    const h = Math.abs(Math.sin(i * 12.9898 + variant * 78.233 + sp.H) * 43758.5453), card = h - Math.floor(h);
    // Every card near; every other card, half again as large, further off.
    for (const [buf, scale] of i % 2 ? [[leaves, 1]] : [[leaves, 1], [leavesLite, 1.45]]) {
      const base = buf.pos.length / 3;
      for (const [a1, b1, tu, tvv] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) {
        P.copy(c).addScaledVector(uu, a1 * s * scale).addScaledVector(vv, b1 * s * scale);
        buf.pos.push(P.x, P.y, P.z);
        sn.copy(P).sub(crownCentre).normalize().multiplyScalar(0.85).addScaledVector(n, 0.15).normalize();
        buf.nor.push(sn.x, sn.y, sn.z);
        buf.uv.push(tu, tvv);
        buf.extra.push(card);
      }
      buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  // Far lobes: k-means of the card centres into three soft blobs.
  const K = 3, lobes = [];
  for (let k = 0; k < K; k++) lobes.push({ c: cardCentres[Math.floor(k * cardCentres.length / K)].clone(), list: [] });
  for (let it = 0; it < 6; it++) {
    lobes.forEach(l => { l.list = []; });
    for (const c of cardCentres) {
      let best = lobes[0], bd = Infinity;
      for (const l of lobes) { const d = l.c.distanceToSquared(c); if (d < bd) { bd = d; best = l; } }
      best.list.push(c);
    }
    for (const l of lobes) if (l.list.length) { l.c.set(0, 0, 0); l.list.forEach(c => l.c.add(c)); l.c.multiplyScalar(1 / l.list.length); }
  }
  const far = lobes.filter(l => l.list.length > 2).map(l => {
    let rx = 0, ry = 0;
    for (const c of l.list) { rx += (c.x - l.c.x) ** 2 + (c.z - l.c.z) ** 2; ry += (c.y - l.c.y) ** 2; }
    rx = Math.sqrt(rx / l.list.length / 2) * 1.55 + sp.card * 1.2;
    ry = Math.sqrt(ry / l.list.length) * 1.45 + sp.card * 1.1;
    return { x: l.c.x, y: l.c.y, z: l.c.z, rx, ry };
  });
  const trunk = lobesFrom.length ? { r: lobesFrom[0].r, h: Math.max(1, lobesFrom[0].top.y) } : { r: 0.05, h: H * 0.5 };

  return {
    species: speciesName, variant, H,
    wood: wood.geometry(THREE), woodLite: lite.geometry(THREE), leaves: leaves.geometry(THREE, 'aCard'), leavesLite: leavesLite.geometry(THREE, 'aCard'),
    lobes: far, trunk, crownCentre
  };
}

// A spruce: one straight stem, and whorl after whorl of boughs, each bough
// a pair of needle-spray cards (twig along the card) sweeping down and out.
function growSpruce(THREE, speciesName, variant) {
  const sp = SPECIES[speciesName];
  const random = rng(0x5b7c + variant * 613);
  const H = sp.H;
  const wood = new Buf(), lite = new Buf(), leaves = new Buf(), leavesLite = new Buf();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const lean = V((random() - 0.5) * 0.04, 1, (random() - 0.5) * 0.04).normalize();
  const stem = [];
  for (let k = 0; k <= 6; k++) stem.push(V(0, -0.3, 0).addScaledVector(lean, (H + 0.3) * k / 6));
  const radii = stem.map((p, k) => sp.trunkR * (1 - k / 6 * 0.94) * (k === 0 ? 1.4 : 1));
  addTube(THREE, wood, stem, radii, 7);
  addTube(THREE, lite, stem, radii, 5);
  const side = new THREE.Vector3(), along = new THREE.Vector3(), q = new THREE.Quaternion(), P = new THREE.Vector3(), N = new THREE.Vector3();
  const card = (buf, A, B, width, roll, aCard) => {
    along.subVectors(B, A).normalize();
    side.set(-along.z, 0, along.x).normalize();
    q.setFromAxisAngle(along, roll);
    side.applyQuaternion(q);
    const base = buf.pos.length / 3;
    for (const [pt, sgn, u, v] of [[A, -1, 0, 0], [B, -1, 1, 0], [B, 1, 1, 1], [A, 1, 0, 1]]) {
      P.copy(pt).addScaledVector(side, sgn * width * (u ? 1 : 0.4));
      buf.pos.push(P.x, P.y, P.z);
      // Cone normal: outward and up, so the tree shades as a soft cone.
      N.set(P.x, 0, P.z); if (N.lengthSq() < 1e-6) N.set(0, 1, 0); else N.normalize();
      N.y = 0.7; N.normalize();
      buf.nor.push(N.x, N.y, N.z);
      buf.uv.push(u, v);
      buf.extra.push(aCard);
    }
    buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const crownBase = H * (0.12 + random() * 0.08);
  const step = 0.85;
  let whorl = 0, maxR = 0;
  for (let y = crownBase; y < H - 0.6; y += step * (0.85 + random() * 0.3), whorl++) {
    const t = (y - crownBase) / (H - crownBase);
    const L = (H * 0.24 * Math.pow(1 - t, 0.85) + 0.5) * (0.85 + random() * 0.25);
    maxR = Math.max(maxR, L);
    const n = 5 + (random() < 0.4 ? 1 : 0);
    const off = random() * 6.28;
    for (let b = 0; b < n; b++) {
      const az = off + b / n * 6.28 + (random() - 0.5) * 0.5;
      const ox = lean.x / lean.y * (y + 0.3), oz = lean.z / lean.y * (y + 0.3);
      const A = V(ox + Math.cos(az) * 0.08, y, oz + Math.sin(az) * 0.08);
      // Boughs droop more low down (spruce skirts) and lift near the top.
      const sag = (0.55 - t * 0.6) * L * 0.45 + (random() - 0.5) * 0.3;
      const B = V(ox + Math.cos(az) * L, y - sag, oz + Math.sin(az) * L);
      const w = 0.32 + L * 0.2;
      const h = (Math.sin((whorl * 7 + b) * 12.9898 + variant) * 43758.5453) % 1;
      card(leaves, A, B, w, (random() - 0.5) * 0.5, Math.abs(h));
      card(leaves, A, B, w * 0.85, 1.2 + (random() - 0.5) * 0.4, Math.abs(h));
      if (whorl % 2 === 0) card(leavesLite, A, V(B.x * 1.08, B.y - 0.15, B.z * 1.08), w * 1.5, (random() - 0.5) * 0.5, Math.abs(h));
    }
  }
  // The leader: two crossed upright sprays.
  for (const buf of [leaves, leavesLite]) for (let k = 0; k < 2; k++) {
    const a = k * Math.PI / 2;
    card(buf, V(0, H - 1.6, 0), V(Math.cos(a) * 0.03, H + 0.3, Math.sin(a) * 0.03), 0.4, a, 0.5);
  }
  return {
    species: speciesName, variant, H,
    wood: wood.geometry(THREE), woodLite: lite.geometry(THREE), leaves: leaves.geometry(THREE, 'aCard'), leavesLite: leavesLite.geometry(THREE, 'aCard'),
    lobes: [], cone: { y0: crownBase - 0.6, h: H - crownBase + 0.9, r: maxR * 1.02 }, trunk: { r: sp.trunkR, h: crownBase + 1 }, crownCentre: V(0, H * 0.45, 0)
  };
}

// ── Textures ─────────────────────────────────────────────────────

export function makeBarkTexture(THREE, kind = 'oak') {
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const r = rng(kind === 'birch' ? 771 : kind === 'ash' ? 341 : kind === 'hazel' ? 913 : kind === 'pine' ? 557 : kind === 'spruce' ? 619 : 227);
  const rough = kind === 'oak' || kind === 'pine', fine = kind === 'ash' || kind === 'spruce';
  const birch = kind === 'birch';
  // Neutral-ish: the material colour supplies the hue.
  ctx.fillStyle = birch ? '#e4e2da' : rough ? '#8a8078' : '#a09a92';
  ctx.fillRect(0, 0, 128, 256);
  if (birch) {
    for (let i = 0; i < 700; i++) {
      const x = r() * 128, y = r() * 256;
      ctx.globalAlpha = 0.15 + r() * 0.3;
      ctx.fillStyle = r() > 0.4 ? '#f7f6f0' : '#9a988e';
      ctx.fillRect(x, y, 2 + r() * 10, 1 + r() * 2);
    }
    // Dark lenticels and fissured patches, wider than tall.
    for (let i = 0; i < 90; i++) {
      const x = r() * 128, y = r() * 256;
      ctx.globalAlpha = 0.5 + r() * 0.45;
      ctx.fillStyle = '#26241f';
      ctx.fillRect(x, y, 4 + r() * 22, 1 + r() * 3.5);
    }
  } else {
    // Vertical fissures: deep for oak, a fine net for ash, smooth for hazel.
    const n = rough ? 1500 : fine ? 900 : 300;
    for (let i = 0; i < n; i++) {
      const x = r() * 128, y = r() * 256;
      ctx.globalAlpha = 0.14 + r() * 0.36;
      ctx.fillStyle = r() > 0.5 ? (kind === 'hazel' ? '#c8b8a0' : '#b4aaa0') : '#2c2824';
      ctx.fillRect(x, y, rough ? 1 + r() * 3 : 1 + r() * 1.5, kind === 'hazel' ? 2 + r() * 4 : kind === 'pine' ? 5 + r() * 14 : 10 + r() * 40);
    }
  }
  ctx.globalAlpha = 1;
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// Scots pine needles: bursts of long paired needles round short shoots.
export function makeNeedleTuftTexture(THREE, { seed = 17, size = 256 } = {}) {
  const random = rng(seed);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.lineCap = 'round';
  for (let k = 0; k < 9; k++) {
    const r = Math.sqrt(random()) * size * 0.3, a = random() * 6.28;
    const cx = size / 2 + Math.cos(a) * r, cy = size / 2 + Math.sin(a) * r;
    g.strokeStyle = 'rgb(80,64,46)'; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(size / 2, size / 2); g.lineTo(cx, cy); g.stroke();
    for (let n = 0; n < 34; n++) {
      const na = random() * 6.28, len = size * (0.07 + random() * 0.07);
      const v = 130 + random() * 110;
      g.strokeStyle = `rgb(${v | 0},${(v * 1.04) | 0},${(v * 0.86) | 0})`;
      g.lineWidth = 1.3 + random() * 0.8;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(na) * len, cy + Math.sin(na) * len); g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ── Wind ─────────────────────────────────────────────────────────
// Wood and leaves bend by the same rule (so leaves stay on their twigs):
// the whole tree sways from the ground, more with height; leaves also flutter.
const windUniform = { value: 0 };
export function addGrownWind(material, H, { flutter = false } = {}) {
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    shader.uniforms.uGrownTime = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uGrownTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
{
  vec3 gwBase = instanceMatrix[3].xyz;
  float gwH = clamp(position.y / ${H.toFixed(2)}, 0.0, 1.3);
  float gwStrength = 0.35 + 1.9 * uWind;
  float gwPhase = uGrownTime * (0.9 + 0.25 * fract(gwBase.x * 0.137)) + gwBase.x * 0.031 + gwBase.z * 0.023;
  float gwSway = (sin(gwPhase) + 0.35 * sin(gwPhase * 2.31 + 1.7)) * gwH * gwH * gwStrength;
  transformed.x += gwSway * ${(H * 0.012).toFixed(3)};
  transformed.z += cos(gwPhase * 0.77 + 0.6) * gwH * gwH * gwStrength * ${(H * 0.007).toFixed(3)};
  ${flutter ? `float gwF = sin(uGrownTime * 6.3 + dot(position, vec3(1.7, 2.3, 1.3))) * gwStrength * gwH * 0.045;
  transformed += normal * gwF;` : ''}
}
#endif`);
  };
  material.customProgramCacheKey = () => previousKey + `|grown:${H}:${flutter}`;
  return material;
}
export function updateGrownWind(t) { windUniform.value = t; }

// ── Instances ────────────────────────────────────────────────────

/**
 * Build instanced meshes for a list of trees.
 * trees: [{ x, y, z, species, variant, scale, wide, yaw, tint }] (tint 0..1).
 * Materials are keyed by species' barkKey / leafKey and already prepared:
 * woodMats (all branches), liteMats (trunk and limbs), leafMats (every
 * card), leafLiteMats (half the cards), farLeafMat (lobes), farConeMat
 * (spruce cones), farTrunkMat.
 */
export function instanceTrees(THREE, trees, archetypes, { woodMats, liteMats, leafMats, leafLiteMats, farLeafMat, farConeMat, farTrunkMat, lobeGeo, coneGeo, trunkGeo, farFilter = () => true }) {
  const groups = new Map();
  for (const t of trees) {
    const key = t.species + ':' + t.variant;
    let g = groups.get(key);
    if (!g) groups.set(key, g = []);
    g.push(t);
  }
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const out = { wood: [], lite: [], leaves: [], leavesLite: [], far: [] };
  const lobes = [], cones = [], trunks = [];
  for (const [key, list] of groups) {
    const [species, variant] = key.split(':');
    const arch = archetypes[species][+variant];
    const sp = SPECIES[species];
    const make = (geo, m) => new THREE.InstancedMesh(geo, m, list.length);
    const wood = make(arch.wood, woodMats[sp.barkKey]), lite = make(arch.woodLite, liteMats[sp.barkKey]);
    const leaves = make(arch.leaves, leafMats[sp.leafKey]), leavesLite = make(arch.leavesLite, leafLiteMats[sp.leafKey]);
    list.forEach((t, i) => {
      const w = t.scale * (t.wide || 1);
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.set(w, t.scale, w);
      dummy.updateMatrix();
      for (const m of [wood, lite, leaves, leavesLite]) m.setMatrixAt(i, dummy.matrix);
      // Leaf tint: a little lighter/darker, warmer/cooler, per tree.
      col.setRGB(0.88 + t.tint * 0.24, 0.9 + t.tint * 0.2, 0.86 + (1 - t.tint) * 0.22);
      leaves.setColorAt(i, col); leavesLite.setColorAt(i, col);
      const b = 0.85 + ((t.tint * 7.31) % 1) * 0.3;
      col.setRGB(b, b, b); wood.setColorAt(i, col); lite.setColorAt(i, col);
      if (!farFilter(t)) return;
      const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
      for (const l of arch.lobes) lobes.push({ x: t.x + (l.x * c + l.z * s) * w, y: t.y + l.y * t.scale, z: t.z + (-l.x * s + l.z * c) * w, sx: l.rx * w, sy: l.ry * t.scale, tint: t.tint });
      if (arch.cone) cones.push({ x: t.x, y: t.y + arch.cone.y0 * t.scale, z: t.z, r: arch.cone.r * w, h: arch.cone.h * t.scale, tint: t.tint });
      trunks.push({ x: t.x, y: t.y, z: t.z, r: arch.trunk.r * t.scale * 1.2, h: arch.trunk.h * t.scale, species });
    });
    for (const m of [wood, lite, leaves, leavesLite]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    out.wood.push(wood); out.lite.push(lite); out.leaves.push(leaves); out.leavesLite.push(leavesLite);
  }
  const far = (geo, material, list, place) => {
    const mesh = new THREE.InstancedMesh(geo, material, Math.max(1, list.length));
    list.forEach((l, i) => { place(l, i); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); mesh.setColorAt(i, col); });
    mesh.count = list.length;
    out.far.push(mesh);
    return mesh;
  };
  far(lobeGeo, farLeafMat, lobes, (l, i) => {
    dummy.position.set(l.x, l.y, l.z); dummy.rotation.set(0, (i * 2.4) % 6.28, 0); dummy.scale.set(l.sx, l.sy, l.sx);
    col.setRGB(0.9 + l.tint * 0.2, 0.92 + l.tint * 0.16, 0.9 + (1 - l.tint) * 0.16);
  });
  // (ConeGeometry is centred: lift by half its height.)
  far(coneGeo, farConeMat, cones, (l, i) => {
    dummy.position.set(l.x, l.y + l.h / 2, l.z); dummy.rotation.set(0, (i * 2.4) % 6.28, 0); dummy.scale.set(l.r, l.h, l.r);
    col.setRGB(0.9 + l.tint * 0.2, 0.92 + l.tint * 0.16, 0.92);
  });
  far(trunkGeo, farTrunkMat, trunks, (t) => {
    dummy.position.set(t.x, t.y + t.h / 2, t.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(t.r, t.h, t.r);
    if (t.species === 'birch') col.setRGB(2.2, 2.15, 2.0); else if (t.species === 'pine') col.setRGB(1.5, 1.15, 0.95); else col.setRGB(1, 1, 1);
  });
  return out;
}
