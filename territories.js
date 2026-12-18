// Where the animals live, and what they are doing at any moment.
//
// Every deer herd, fox and hare has a fixed home range, chosen once from the
// world seed, so they are the same on every device:
//   • a deer herd beds down in a wood by day, walks out at dusk to graze an
//     open meadow through the night, goes down to drink at first light, then
//     back into the trees: always along the same few paths, which wear into
//     game trails;
//   • a fox lies up in its earth by day and at dusk trots out on a hunting
//     round, stopping to listen and pounce for voles, until near dawn;
//   • a hare lies flat in its form in open ground by day and grazes around it
//     from dusk until after sunrise.
// Their position is a pure function of the real clock (local solar time) and
// the sun times for the date, so where an animal was an hour ago is known as
// well as where it is now: that is what leaves the tracks (tracks.js).

const DEG = Math.PI / 180;
const LAT = 47 * DEG;

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
export function hash(a, b = 0) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;

// ── Time ───────────────────────────────────────────────────────────
// Hours since the epoch in local *standard* time, so solar noon is near 12:00
// all year (the same convention as atmosphere.js).
export function createClock() {
  const now = new Date();
  const std = Math.max(new Date(now.getFullYear(), 0, 1).getTimezoneOffset(), new Date(now.getFullYear(), 6, 1).getTimezoneOffset());
  const cache = new Map();
  return {
    hours(date) { return (date.getTime() - std * 60000) / 3600000; },
    /** Sunrise and sunset (hours of that day) for day index floor(T / 24). */
    sun(day) {
      let v = cache.get(day);
      if (v) return v;
      const d = new Date(day * 86400000);
      const doy = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000;
      const decl = 23.44 * DEG * Math.sin(2 * Math.PI * (284 + doy) / 365);
      const c = (Math.sin(-0.833 * DEG) - Math.sin(LAT) * Math.sin(decl)) / (Math.cos(LAT) * Math.cos(decl));
      const h0 = Math.acos(Math.max(-1, Math.min(1, c))) / DEG / 15;
      v = { S: 12 - h0, E: 12 + h0 };
      if (cache.size > 64) cache.clear();
      cache.set(day, v);
      return v;
    }
  };
}

// ── Paths ──────────────────────────────────────────────────────────
function makePath(pts) {
  const n = pts.length;
  const xs = new Float32Array(n), zs = new Float32Array(n), cum = new Float32Array(n);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    xs[i] = pts[i][0]; zs[i] = pts[i][1];
    if (i) cum[i] = cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
    minX = Math.min(minX, xs[i]); maxX = Math.max(maxX, xs[i]); minZ = Math.min(minZ, zs[i]); maxZ = Math.max(maxZ, zs[i]);
  }
  return { xs, zs, cum, n, len: cum[n - 1], box: [minX, minZ, maxX, maxZ] };
}
/** Position and heading (x += sin, z += cos) at distance s along the path. */
export function pathAt(p, s, out) {
  if (s <= 0) s = 0; else if (s >= p.len) s = p.len - 1e-3;
  let lo = 0, hi = p.n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.cum[m] <= s) lo = m; else hi = m; }
  const t = (s - p.cum[lo]) / Math.max(1e-6, p.cum[hi] - p.cum[lo]);
  const dx = p.xs[hi] - p.xs[lo], dz = p.zs[hi] - p.zs[lo];
  out.x = p.xs[lo] + dx * t; out.z = p.zs[lo] + dz * t; out.dir = Math.atan2(dx, dz);
  return out;
}
export function nearBox(p, x, z, r) {
  return x > p.box[0] - r && x < p.box[2] + r && z > p.box[1] - r && z < p.box[3] + r;
}
function reversePath(p) {
  const pts = [];
  for (let i = p.n - 1; i >= 0; i--) pts.push([p.xs[i], p.zs[i]]);
  return makePath(pts);
}

// A wandering line from A to B: midpoint displacement, smoothed, resampled
// every 4 m, and checked step by step with ok(x, z, fraction).
function wiggle(r, ax, az, bx, bz, ok, amp0 = 0.16) {
  for (let attempt = 0; attempt < 6; attempt++) {
    let pts = [[ax, az], [bx, bz]];
    let amp = amp0;
    for (let lvl = 0; lvl < 4; lvl++) {
      const out = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
        const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1;
        const o = (r() * 2 - 1) * amp * L;
        out.push([(x0 + x1) / 2 - dz / L * o, (z0 + z1) / 2 + dx / L * o], pts[i]);
      }
      pts = out; amp *= 0.6;
    }
    for (let k = 0; k < 2; k++) {
      const out = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
        out.push([x0 * 0.75 + x1 * 0.25, z0 * 0.75 + z1 * 0.25], [x0 * 0.25 + x1 * 0.75, z0 * 0.25 + z1 * 0.75]);
      }
      out.push(pts[pts.length - 1]);
      pts = out;
    }
    // Resample every 4 m.
    const res = [pts[0]];
    let carry = 0;
    for (let i = 1; i < pts.length; i++) {
      const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
      const L = Math.hypot(x1 - x0, z1 - z0);
      let d = 4 - carry;
      while (d <= L) { res.push([x0 + (x1 - x0) * d / L, z0 + (z1 - z0) * d / L]); d += 4; }
      carry = L - (d - 4);
    }
    res.push(pts[pts.length - 1]);
    let good = true;
    for (let i = 0; i < res.length && good; i++) good = ok(res[i][0], res[i][1], i / (res.length - 1));
    if (good) return makePath(res);
  }
  return null;
}

// ── Movement along a path: walk, pause, walk ───────────────────────
const GAITS = {
  deer: { v: 1.1, go: 40, stop: 22 },
  fox: { v: 1.35, go: 46, stop: 14 }
};
function travelDist(g, sec) {
  if (sec <= 0) return 0;
  const c = g.go + g.stop, n = Math.floor(sec / c), r = sec - n * c;
  return g.v * (n * g.go + Math.min(r, g.go));
}
function travelTime(g, len) {
  const per = g.v * g.go, n = Math.floor(len / per);
  return n * (g.go + g.stop) + (len - n * per) / g.v;
}
const pausing = (g, sec) => sec > 0 && (sec % (g.go + g.stop)) >= g.go;

// Slow wandering about a centre (T in hours).
function wander(T, ph, R, out) {
  out.x = R * (0.62 * Math.sin(T * 0.83 + ph) + 0.38 * Math.sin(T * 2.1 + ph * 1.7));
  out.z = R * (0.62 * Math.cos(T * 0.71 + ph * 2.3) + 0.38 * Math.sin(T * 1.9 + ph * 0.6));
  return out;
}

// Seasons by day of the year.
export const SEASON = {
  rut: d => d >= 262 && d <= 305,                 // late Sept – Oct
  stagsWithHinds: d => d >= 255 && d <= 315,
  fawns: d => d >= 156 && d <= 300,                // born early June
  foxCubs: d => d >= 125 && d <= 200,              // seen at the earth May – mid July
  vixens: d => d >= 349 || d <= 59,                // screaming on winter nights
  boxing: d => d >= 60 && d <= 120,                // March – April
  castAntlers: d => d >= 85 && d <= 210            // a shed antler lying about
};
export function antlerState(stagSeed, d) {
  const cast = 78 + stagSeed * 30;                 // March – April
  if (d >= cast && d < cast + 12) return { scale: 0, velvet: 0 };
  const grow = d >= cast + 12 ? (d - cast - 12) / 125 : 1;
  return { scale: Math.max(0.2, Math.min(1, grow)), velvet: d >= cast + 12 && d < 232 + stagSeed * 10 ? 1 : 0 };
}

// ── Building the home ranges ───────────────────────────────────────
export function buildTerritories(env) {
  const { heightAt, riverDistance, biomeAt, isWater, woodAt, isMobile } = env;
  const clock = createClock();
  const r = rng(0x5eed7a11);
  const slope = (x, z) => Math.max(Math.abs(heightAt(x + 4, z) - heightAt(x - 4, z)), Math.abs(heightAt(x, z + 4) - heightAt(x, z - 4))) / 8;
  const land = (x, z, maxH = 175) => Math.abs(x) < 5300 && Math.abs(z) < 5300 && !isWater(x, z) && riverDistance(x, z) > 17 && (() => { const h = heightAt(x, z); return h > 0.8 && h < maxH; })();
  const DEER_LAND = new Set(['temperate', 'pinewood', 'highlands', 'heath', 'wetlands']);
  const OPEN = new Set(['temperate', 'heath', 'highlands', 'wetlands']);
  const deer = [], foxes = [], hares = [];
  const far = (list, x, z, d, key = 'x') => list.every(t => Math.hypot(t.ax - x, t.az - z) > d);

  // Deer.
  const NDEER = 76;
  for (let tries = 0; deer.length < NDEER && tries < 12000; tries++) {
    const bx = (r() * 2 - 1) * 5100, bz = (r() * 2 - 1) * 5100;
    if (!DEER_LAND.has(biomeAt(bx, bz)) || woodAt(bx, bz) < 0.6 || !land(bx, bz) || slope(bx, bz) > 0.32) continue;
    if (!far(deer, bx, bz, 460)) continue;
    // A quarter of the herds live up in the hills, where winter snow takes their tracks.
    if (deer.length < NDEER / 4 && tries < 7000 && heightAt(bx, bz) < 75) continue;
    let F = null;
    for (let k = 0; k < 16 && !F; k++) {
      const a = r() * Math.PI * 2, d = 240 + r() * 420;
      const fx = bx + Math.cos(a) * d, fz = bz + Math.sin(a) * d;
      if (OPEN.has(biomeAt(fx, fz)) && woodAt(fx, fz) < 0.2 && land(fx, fz, 185) && slope(fx, fz) < 0.24) F = [fx, fz];
    }
    if (!F) continue;
    // Water: the nearest river bank or lake shore to the meadow.
    let W = null;
    for (let rad = 40; rad <= 950 && !W; rad += 30) {
      for (let k = 0; k < 18 && !W; k++) {
        const a = k / 18 * Math.PI * 2 + rad * 0.01;
        const wx = F[0] + Math.cos(a) * rad, wz = F[1] + Math.sin(a) * rad;
        if (isWater(wx, wz) || Math.abs(wx) > 5300 || Math.abs(wz) > 5300) continue;
        const h = heightAt(wx, wz);
        if (h < 0.8 || h > 175 || slope(wx, wz) > 0.3) continue;
        const rd = riverDistance(wx, wz);
        if (rd > 16.5 && rd < 19.5) {
          const gx = riverDistance(wx + 3, wz) - riverDistance(wx - 3, wz), gz = riverDistance(wx, wz + 3) - riverDistance(wx, wz - 3);
          W = [wx, wz, Math.atan2(-gx, -gz)];
        } else if (rd > 17) {
          for (let q = 0; q < 8 && !W; q++) {
            const b = q / 8 * Math.PI * 2;
            if (isWater(wx + Math.sin(b) * 7, wz + Math.cos(b) * 7)) W = [wx, wz, b];
          }
        }
      }
    }
    const ok = (nearWEnd) => (x, z, t) => {
      if (Math.abs(x) > 5350 || Math.abs(z) > 5350 || isWater(x, z)) return false;
      const h = heightAt(x, z);
      if (h < 0.6 || h > 185 || slope(x, z) > 0.5) return false;
      const rd = riverDistance(x, z);
      return rd > 17 || (nearWEnd(t) && rd > 16);
    };
    const none = () => false;
    let FW = null, WB = null, BF = null, FB = null;
    if (W) {
      FW = wiggle(r, F[0], F[1], W[0], W[1], ok(t => t > 0.8));
      WB = FW && wiggle(r, W[0], W[1], bx, bz, ok(t => t < 0.2));
      if (!FW || !WB) { W = null; FW = WB = null; }
    }
    BF = wiggle(r, bx, bz, F[0], F[1], ok(none));
    if (!BF) continue;
    if (!W) { FB = wiggle(r, F[0], F[1], bx, bz, ok(none)); if (!FB) continue; }
    const id = deer.length;
    const beds = [];
    for (let k = 0; k < 9; k++) { const a = r() * Math.PI * 2, d = 1.5 + r() * 5; beds.push([bx + Math.cos(a) * d, bz + Math.sin(a) * d, r() * Math.PI * 2]); }
    deer.push({
      kind: 'deer', id, ax: bx, az: bz, B: [bx, bz], F, W, FW, WB, BF, FB, beds,
      hinds: 2 + Math.floor(hash(id, 11) * 4),
      keepsStag: hash(id, 12) < 0.3,
      fawnCount: hash(id, 13) < 0.25 ? 0 : hash(id, 13) < 0.75 ? 1 : 2,
      stagSeed: hash(id, 14),
      bold: hash(id, 15) < 0.5,
      ph: r() * 6.28
    });
  }

  // Foxes.
  const NFOX = 40;
  for (let tries = 0; foxes.length < NFOX && tries < 9000; tries++) {
    const dx = (r() * 2 - 1) * 5100, dz = (r() * 2 - 1) * 5100;
    const w = woodAt(dx, dz), sl = slope(dx, dz);
    if (w < 0.22 || w > 0.75 || sl < 0.06 || sl > 0.42 || !land(dx, dz, 150)) continue;
    if (!['temperate', 'heath', 'pinewood', 'highlands', 'wetlands'].includes(biomeAt(dx, dz))) continue;
    if (!far(foxes, dx, dz, 600)) continue;
    const a0 = r() * Math.PI * 2, cx = dx + Math.cos(a0) * 220, cz = dz + Math.sin(a0) * 220, R = 110 + r() * 110;
    const wps = [];
    for (let k = 0; k < 6; k++) {
      const a = a0 + Math.PI + k / 6 * Math.PI * 2;
      let px = cx + Math.cos(a) * R, pz = cz + Math.sin(a) * R, got = false;
      for (let q = 0; q < 6 && !got; q++) {
        const qx = px + (r() - 0.5) * 60 * q, qz = pz + (r() - 0.5) * 60 * q;
        if (land(qx, qz, 160) && slope(qx, qz) < 0.35) { px = qx; pz = qz; got = true; }
      }
      if (!got) break;
      wps.push([px, pz]);
    }
    if (wps.length < 6) continue;
    const ok = (x, z) => Math.abs(x) < 5350 && Math.abs(z) < 5350 && !isWater(x, z) && riverDistance(x, z) > 17 && heightAt(x, z) > 0.6 && slope(x, z) < 0.55;
    const out = wiggle(r, dx, dz, wps[0][0], wps[0][1], ok, 0.2);
    if (!out) continue;
    const pts = [];
    let fail = false;
    for (let k = 0; k < 6 && !fail; k++) {
      const a = wps[k], b = wps[(k + 1) % 6];
      const seg = wiggle(r, a[0], a[1], b[0], b[1], ok, 0.22);
      if (!seg) { fail = true; break; }
      for (let i = k ? 1 : 0; i < seg.n; i++) pts.push([seg.xs[i], seg.zs[i]]);
    }
    if (fail) continue;
    const id = foxes.length;
    // The earth opens downhill.
    const gx = heightAt(dx + 3, dz) - heightAt(dx - 3, dz), gz = heightAt(dx, dz + 3) - heightAt(dx, dz - 3);
    foxes.push({ kind: 'fox', id, ax: dx, az: dz, den: [dx, dz, Math.atan2(-gx, -gz)], out, back: reversePath(out), loop: makePath(pts), cubs: hash(id, 21) < 0.55 ? 2 + Math.floor(hash(id, 22) * 2) : 0, ph: r() * 6.28 });
  }

  // Hares.
  const NHARE = 320;
  for (let tries = 0; hares.length < NHARE && tries < 12000; tries++) {
    const hx = (r() * 2 - 1) * 5100, hz = (r() * 2 - 1) * 5100;
    if (!['heath', 'wetlands', 'temperate', 'highlands'].includes(biomeAt(hx, hz)) || woodAt(hx, hz) > 0.12 || !land(hx, hz, 130) || slope(hx, hz) > 0.22) continue;
    if (riverDistance(hx, hz) < 30 || !far(hares, hx, hz, 190)) continue;
    const id = hares.length;
    hares.push({ kind: 'hare', id, ax: hx, az: hz, H: [hx, hz], pair: hash(id, 31) < 0.35, ph: r() * 6.28, R: 30 + r() * 30, bold: hash(id, 32) < 0.4 });
  }

  // ── Schedules ────────────────────────────────────────────────────
  const W2 = { x: 0, z: 0 }, P = { x: 0, z: 0, dir: 0 };
  // A deer herd's day as a list of segments {mode, t0, t1, path} in hours of
  // that day: night grazing on the meadow, down to drink at first light, into
  // the wood to lie up, (for bolder herds) out again to graze around midday,
  // and out to the meadow for the night.
  const deerDays = new Map();
  function deerDay(t, day) {
    const key = t.id * 100000 + day;
    let segs = deerDays.get(key);
    if (segs) return segs;
    const { S, E } = clock.sun(day);
    const j = (hash(t.id, day) - 0.5) * 0.4;
    // Bold herds come out to graze the open around midday every day; the
    // others on some days (it varies with the herd and the day).
    const bold = t.bold || hash(t.id * 3 + 1, day + 7) < 0.4 ? 1 : 0;
    const g = GAITS.deer, tt = p => travelTime(g, p.len) / 3600;
    segs = [];
    let h = (t.W ? S - 1.2 : S - 0.7) + j + bold * 1.6;
    segs.push({ mode: 'feed', t0: -Infinity, t1: h });
    const go = p => { segs.push({ mode: 'travel', t0: h, t1: h + tt(p), path: p }); h += tt(p); };
    if (t.W) {
      go(t.FW);
      const lw = Math.max(h + 0.2, S + 0.3 + j + bold * 1.6);
      segs.push({ mode: 'drink', t0: h, t1: lw }); h = lw;
      go(t.WB);
    } else go(t.FB);
    const leaveB = E - 1.5 + j - bold * 1.7;
    if (bold) {
      const back = t.FB || t.BFr || (t.BFr = reversePath(t.BF));
      const m0 = Math.max(h + 0.8, 9.3 + j), m1 = m0 + tt(t.BF) + 4.4, home = m1 + tt(back);
      if (home + 0.5 < leaveB) {
        segs.push({ mode: 'bed', t0: h, t1: m0 }); h = m0;
        go(t.BF);
        segs.push({ mode: 'feed', t0: h, t1: m1, midday: true }); h = m1;
        go(back);
      }
    }
    segs.push({ mode: 'bed', t0: h, t1: leaveB, browse: bold ? null : [12.3 + j, 12.9 + j] }); h = leaveB;
    go(t.BF);
    segs.push({ mode: 'feed', t0: h, t1: Infinity });
    if (deerDays.size > 4000) deerDays.clear();
    deerDays.set(key, segs);
    return segs;
  }
  function travel(out, path, sec, g, mode = 'travel') {
    pathAt(path, travelDist(g, sec), P);
    out.mode = mode; out.x = P.x; out.z = P.z; out.dir = P.dir; out.path = path; out.s = travelDist(g, sec); out.moving = !pausing(g, sec);
    return out;
  }
  function planDeer(t, T, out) {
    const day = Math.floor(T / 24), h = T - day * 24, segs = deerDay(t, day), g = GAITS.deer;
    out.path = null; out.moving = false; out.dir = 0;
    let sg = segs[segs.length - 1];
    for (const q of segs) if (h < q.t1) { sg = q; break; }
    if (sg.mode === 'travel') return travel(out, sg.path, (h - sg.t0) * 3600, g);
    if (sg.mode === 'feed') {
      // Spread out wandering over the meadow; gathered at the path's end when arriving or leaving.
      const e = clamp01(Math.min(h - sg.t0, sg.t1 - h) / 0.4);
      wander(T, t.ph, 55, W2); out.mode = 'feed'; out.x = t.F[0] + W2.x * e; out.z = t.F[1] + W2.z * e; return out;
    }
    if (sg.mode === 'drink') { out.mode = 'drink'; out.x = t.W[0]; out.z = t.W[1]; out.dir = t.W[2]; return out; }
    out.mode = sg.browse && h > sg.browse[0] && h < sg.browse[1] ? 'browse' : 'bed'; out.x = t.B[0]; out.z = t.B[1];
    return out;
  }

  const foxNights = new Map();
  function foxNight(t, day) {
    const key = t.id * 100000 + day;
    let n = foxNights.get(key);
    if (n) return n;
    const g = GAITS.fox;
    const { E } = clock.sun(day), { S } = clock.sun(day + 1);
    const emerge = E + 0.2 + (hash(t.id, day) - 0.3) * 0.6;
    const tO = travelTime(g, t.out.len) / 3600, tL = travelTime(g, t.loop.len) / 3600;
    const laps = Math.max(1, Math.ceil((S + 24 - 0.6 - emerge - 2 * tO) / tL));
    n = { emerge, tO, tL, laps, end: emerge + 2 * tO + laps * tL, E };
    if (foxNights.size > 4000) foxNights.clear();
    foxNights.set(key, n);
    return n;
  }
  function planFox(t, T, out, seasonDay) {
    const day = Math.floor(T / 24), h = T - day * 24, g = GAITS.fox;
    out.path = null; out.moving = false;
    let n = foxNight(t, day), tau = h - n.emerge;
    if (tau < 0) { n = foxNight(t, day - 1); tau = h + 24 - n.emerge; }
    if (tau >= 0 && tau < n.end - n.emerge) {
      const sec = tau * 3600;
      if (tau < n.tO) return travel(out, t.out, sec, g, 'hunt');
      if (tau < n.tO + n.laps * n.tL) return travel(out, t.loop, (sec - n.tO * 3600) % (n.tL * 3600), g, 'hunt');
      return travel(out, t.back, sec - (n.tO + n.laps * n.tL) * 3600, g, 'hunt');
    }
    out.x = t.den[0]; out.z = t.den[1]; out.dir = t.den[2];
    const today = foxNight(t, day);
    out.mode = t.cubs && SEASON.foxCubs(seasonDay) && h > today.emerge - 1.4 && h < today.emerge ? 'cubs' : 'den';
    return out;
  }

  // Bolder hares also graze by daylight in spring and summer.
  function hareWindow(t, day) {
    const { E } = clock.sun(day), { S } = clock.sun(day + 1);
    const d = new Date(day * 86400000), doy = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000;
    const extra = t.bold && doy > 70 && doy < 250 ? 4.6 : 0;
    return { a: E - 0.7 - extra + (hash(t.id, day) - 0.5) * 0.5, b: S + 24 + 0.8 + extra * 0.8 + (hash(t.id, day + 7) - 0.5) * 0.5, S: S + 24, E };
  }
  function planHare(t, T, out, seasonDay) {
    const day = Math.floor(T / 24), h = T - day * 24;
    out.path = null; out.moving = false; out.dir = t.ph;
    let w = hareWindow(t, day), hh = h;
    if (h < w.a) { w = hareWindow(t, day - 1); hh = h + 24; }
    if (hh >= w.a && hh < w.b) {
      const e = clamp01(Math.min(hh - w.a, w.b - hh) / 0.3);
      wander(T, t.ph, t.R, W2);
      out.x = t.H[0] + W2.x * e; out.z = t.H[1] + W2.z * e;
      const dawn = hh > w.S - 1 && hh < w.S + 0.4, dusk = hh < w.a + 1.2;
      out.mode = t.pair && SEASON.boxing(seasonDay) && (dawn || dusk) ? 'box' : 'graze';
      return out;
    }
    out.mode = 'form'; out.x = t.H[0]; out.z = t.H[1];
    return out;
  }

  const plan = (t, T, out, seasonDay) => t.kind === 'deer' ? planDeer(t, T, out) : t.kind === 'fox' ? planFox(t, T, out, seasonDay) : planHare(t, T, out, seasonDay);

  // ── Where they have been: prints over the last `back` hours ──────
  // emit(x, z, heading, madeAtT, type) for every footprint within R of (px, pz).
  const Q = { x: 0, z: 0, dir: 0 };
  function alongPath(path, startT, g, px, pz, R, Tnow, back, type, spacing, lines, emit, reverse) {
    if (!nearBox(path, px, pz, R)) return;
    const R2 = R * R;
    for (let j = 0; j < path.n - 1; j++) {
      const dx = path.xs[j] - px, dz = path.zs[j] - pz;
      if (dx * dx + dz * dz > R2) continue;
      const s0 = path.cum[j], s1 = path.cum[j + 1];
      for (let s = s0, k = 0; s < s1; s += spacing, k++) {
        const made = startT + travelTime(g, s) / 3600;
        if (made > Tnow || made < Tnow - back) continue;
        for (let l = 0; l < lines; l++) {
          // Several animals in file: their prints overlap, a little out of step.
          pathAt(path, s + l * 0.33, Q);
          const c = Math.cos(Q.dir), sn = Math.sin(Q.dir);
          const side = (((j * 7 + k + l) & 1) ? 1 : -1) * (type === 'fox' ? 0.04 : 0.12);
          const lat = side + (l ? (hash(l, j) - 0.5) * 0.45 : 0);
          emit(Q.x + c * lat, Q.z - sn * lat, reverse ? Q.dir + Math.PI : Q.dir, made + l * 0.002, type);
        }
      }
    }
  }
  function prints(t, Tnow, px, pz, R, back, emit, seasonDay) {
    const d0 = Math.floor((Tnow - back) / 24) - 1, d1 = Math.floor(Tnow / 24);
    if (t.kind === 'deer') {
      const lines = Math.min(3, t.hinds);
      const g = GAITS.deer;
      for (let day = d0; day <= d1; day++) {
        const segs = deerDay(t, day), base = day * 24;
        for (let qi = 0; qi < segs.length; qi++) {
          const q = segs[qi];
          if (base + q.t0 > Tnow) break;
          if (q.mode === 'travel') alongPath(q.path, base + q.t0, g, px, pz, R, Tnow, back, 'deer', 0.8, lines, emit);
          else if (q.mode === 'drink') {
            const atW = base + q.t0;
            if (atW > Tnow - back && Math.hypot(t.W[0] - px, t.W[1] - pz) < R + 6) {
              for (let k = 0; k < 26; k++) {
                const a = hash(k, day) * 6.28, d = hash(k + 50, day) * 4.5;
                emit(t.W[0] + Math.cos(a) * d - Math.sin(t.W[2]) * 1.5, t.W[1] + Math.sin(a) * d - Math.cos(t.W[2]) * 1.5, hash(k + 90, day) * 6.28, atW + k * 0.004, 'deer');
              }
            }
          } else if (q.mode === 'bed') {
            const atB = base + q.t0;
            if (atB > Tnow - back && Math.hypot(t.B[0] - px, t.B[1] - pz) < R + 8) {
              const n = t.hinds + (t.keepsStag ? 1 : 0);
              for (let k = 0; k < n; k++) emit(t.beds[k][0], t.beds[k][1], t.beds[k][2], Math.min(Tnow, base + q.t1), 'bed');
            }
          } else if (Math.hypot(t.F[0] - px, t.F[1] - pz) < R + 90) {
            // Grazing: short wandering strings of prints about the meadow.
            const from = Math.max(base + (q.t0 === -Infinity ? -12 : q.t0), Tnow - back), to = Math.min(base + (q.t1 === Infinity ? 36 : q.t1), Tnow);
            for (let T = Math.ceil(from * 5) / 5; T < to; T += 0.2) {
              wander(T, t.ph, 55, W2);
              const i = Math.round(T * 5);
              for (let m = 0; m < 2; m++) {
                const cx = t.F[0] + W2.x + (hash(i, m) - 0.5) * 30, cz = t.F[1] + W2.z + (hash(i, m + 9) - 0.5) * 30;
                if ((cx - px) ** 2 + (cz - pz) ** 2 > R * R) continue;
                const dir = hash(i, m + 17) * 6.28, c = Math.cos(dir), sn = Math.sin(dir);
                for (let k = 0; k < 6; k++) {
                  const side = (k & 1 ? 1 : -1) * 0.12;
                  emit(cx + sn * k * 0.75 + c * side, cz + c * k * 0.75 - sn * side, dir, T + k * 0.0002, 'deer');
                }
              }
            }
          }
        }
      }
    } else if (t.kind === 'fox') {
      const g = GAITS.fox;
      for (let day = d0; day <= d1; day++) {
        const n = foxNight(t, day), base = day * 24 + n.emerge;
        alongPath(t.out, base, g, px, pz, R, Tnow, back, 'fox', 0.6, 1, emit);
        for (let l = 0; l < n.laps; l++) alongPath(t.loop, base + n.tO + l * n.tL, g, px, pz, R, Tnow, back, 'fox', 0.6, 1, emit);
        alongPath(t.back, base + n.tO + n.laps * n.tL, g, px, pz, R, Tnow, back, 'fox', 0.6, 1, emit);
      }
    } else {
      if (Math.hypot(t.H[0] - px, t.H[1] - pz) > R + t.R * 1.1) return;
      for (let day = d0; day <= d1; day++) {
        const w = hareWindow(t, day), base = day * 24;
        let lx = null, lz = 0;
        for (let hh = w.a; hh < w.b; hh += 0.04) {
          const T = base + hh;
          if (T > Tnow) break;
          const e = clamp01(Math.min(hh - w.a, w.b - hh) / 0.3);
          wander(T, t.ph, t.R, W2);
          const x = t.H[0] + W2.x * e + (hash(Math.round(T * 25), 3) - 0.5) * 6, z = t.H[1] + W2.z * e + (hash(Math.round(T * 25), 4) - 0.5) * 6;
          if (lx !== null && T > Tnow - back) {
            const L = Math.hypot(x - lx, z - lz), dir = Math.atan2(x - lx, z - lz);
            for (let s = 0; s < L; s += 1.5) {
              const qx = lx + (x - lx) * s / L, qz = lz + (z - lz) * s / L;
              if ((qx - px) ** 2 + (qz - pz) ** 2 < R * R) emit(qx, qz, dir, T, 'hare');
            }
          }
          lx = x; lz = z;
        }
      }
    }
  }

  return { deer, foxes, hares, all: [...deer, ...foxes, ...hares], clock, plan, prints };
}
