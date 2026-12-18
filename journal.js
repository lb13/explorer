// Field journal: named places you discover, the wildlife you meet, the sky,
// and things you aren't sure you saw. Saved in localStorage.
//
// Places are fixed and named deterministically (lakes, the highest peaks,
// caves and the stone landmarks), so every device has the same names.

const KEY = 'explorer.journal.v1';

const CSS = `
#journal{position:fixed;inset:0;z-index:7;display:none;place-items:center;background:#0b120ea8;backdrop-filter:blur(3px);color:#f0ebe0;font:12px system-ui}
#journal.open{display:grid}
#journal .card{width:min(460px,92vw);max-height:86vh;display:flex;flex-direction:column;background:#1b1a14f4;border:1px solid #ffffff2e;border-radius:16px;padding:18px 18px 12px;box-shadow:0 24px 70px #000a}
#journal h2{margin:0 0 4px;font-size:10px;letter-spacing:.32em;font-weight:600;color:#d8cfae}
#journal .sum{color:#b9b29a;font-size:11px;margin:4px 0 10px;line-height:1.5}
#journal .tabs{display:flex;gap:6px;margin-bottom:6px;flex-wrap:wrap}
#journal .tabs button{padding:7px 10px;font-size:9px;letter-spacing:.14em;background:transparent;color:#d9d2bb;border:1px solid #ffffff33;border-radius:14px}
#journal .tabs button.on{background:#d8c58b;color:#1c2119;border-color:#f6e8bd}
#journal .list{overflow:auto;flex:1;min-height:80px;padding-right:4px}
#journal .e{padding:10px 0;border-top:1px solid #ffffff14}
#journal .e b{display:block;font:600 14px Georgia,'Times New Roman',serif;color:#f6efdc}
#journal .e p{margin:3px 0 0;font:italic 13px/1.4 Georgia,'Times New Roman',serif;color:#d6cfb8}
#journal .e small{display:block;margin-top:4px;color:#8f8a76;font-size:10px;letter-spacing:.04em}
#journal .empty{color:#9a947f;font:italic 13px Georgia,serif;padding:14px 0}
#journal .close{align-self:flex-end;margin:-6px -6px -22px 0;padding:8px 12px;font-size:10px;background:transparent;color:#e7e2cf;border:1px solid #ffffff44}
#journal .keys{margin-top:8px;font-size:10px;letter-spacing:.06em;color:#8f8a76}
#discovery{position:fixed;left:50%;top:22%;transform:translateX(-50%);z-index:5;text-align:center;pointer-events:none;opacity:0;transition:opacity 1.2s ease;color:#f4ecd6;text-shadow:0 1px 3px #000c,0 2px 14px #000c;padding:22px 70px;background:radial-gradient(closest-side,#0b0d0a8c,#0b0d0a00)}
#discovery.show{opacity:1}
#discovery small{display:block;font:600 10px system-ui;letter-spacing:.42em;color:#d8cfae;margin-bottom:6px}
#discovery b{display:block;font:400 clamp(22px,4.2vw,36px) Georgia,'Times New Roman',serif;letter-spacing:.06em}
#discovery i{display:block;margin-top:6px;font:italic 13px Georgia,serif;color:#d6cfb8}
#journalToggle{position:absolute;right:18px;top:236px;z-index:4;pointer-events:auto;background:#101b16b8;color:#f3edda;border:1px solid #ffffff55;border-radius:22px;padding:9px 13px;font-size:10px;letter-spacing:.1em;backdrop-filter:blur(8px)}
`;

const LAKE_NAMES = ['Harrow Mere', 'Stillwater', 'Blackwater Tarn', 'Coldwell Water', 'Reedmere', 'Greymere', 'Hollin Tarn', 'Lantern Water', 'Whisper Mere', 'Otter Water', 'Moss Tarn', 'Glass Water', 'Ember Tarn', 'Sedge Water'];
const PEAK_NAMES = ['Hightop Pike', 'Grey Crag', 'The Old Man', 'Raven Fell', 'Cold Knott', 'Storm Pike', 'Whitecap', 'Hollow Fell', 'Lantern Crag', 'Skarth Pike', 'Thorn Knott', 'Mardale Fell'];
const CAVE_NAMES = ['Wolf Hole', 'The Dark Mouth', 'Gallows Cave', 'Owl Hollow', "The Sleeper's Door", 'Dripping Cave', 'Fox Hole'];

const LAKE_NOTES = ['Still water, the hills upside down in it.', 'Reeds along the margin. Something plopped into the water as I came down.', 'Cold, clear water over pale stones.', 'A wide water, wind-ruffled.', 'Dark and deep-looking. I kept to the shallows.'];
const PEAK_NOTES = ['The whole country laid out below.', 'Wind and bare rock, and a long way to see.', 'Snow in the hollows near the top.', 'Clouds below me in the valleys.'];
const CAVE_NOTES = ['Cold air breathing out of the dark.', 'A mouth in the hillside. I did not go far in.', 'Water dripping somewhere inside.'];

const EMLOID_NOTES = {
  watch: ['Someone standing at the edge of things, watching. Too thin. When I looked again there was only the light on the grass.',
    'A figure, quite still, facing me. I could not make out a face.',
    'A grey shape that might have been a person. It did not move. I am not sure it was there.'],
  move: ['Something tall and grey walking, far off. The way it moved was wrong somehow.',
    'A figure crossing the open ground. It walked as if it was not used to walking.'],
  flee: ['It turned and ran as I came closer, faster than anything that shape should run.',
    'I got close. It went, all at once, long arms swinging.'],
  torch: ['Caught something in the torch beam. Pale, tall. Then nothing.',
    'The torch found a figure among the shadows. It was looking straight at the light.']
};
const UFO_NOTES = ['A light moving fast and low across the sky. No sound at all.',
  'A bright point that stopped dead, hung there, then was gone in a blink.',
  'A light zig-zagging over the hills. No aircraft moves like that.',
  'Something white and smooth, long like a pill, glowing from within. No wings, no noise.'];

/** The highest summits: local maxima on a 100 m grid, well apart, refined. */
export function findPeaks(height, worldHalf, max = PEAK_NAMES.length) {
  const STEP = 100, N = Math.floor(worldHalf * 2 / STEP);
  const hs = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) hs[j * (N + 1) + i] = height(-worldHalf + i * STEP, -worldHalf + j * STEP);
  const cands = [];
  for (let j = 3; j <= N - 3; j++) for (let i = 3; i <= N - 3; i++) {
    const h = hs[j * (N + 1) + i];
    if (h < 140) continue;
    let top = true;
    for (let dj = -3; dj <= 3 && top; dj++) for (let di = -3; di <= 3; di++) if ((di || dj) && hs[(j + dj) * (N + 1) + i + di] >= h) { top = false; break; }
    if (top) cands.push({ x: -worldHalf + i * STEP, z: -worldHalf + j * STEP, h });
  }
  cands.sort((a, b) => b.h - a.h);
  const peaks = [];
  for (const c of cands) {
    if (peaks.length >= max) break;
    if (peaks.every(p => Math.hypot(p.x - c.x, p.z - c.z) > 1100)) peaks.push(c);
  }
  return peaks.map(p => {
    let best = p;
    for (let dz = -90; dz <= 90; dz += 15) for (let dx = -90; dx <= 90; dx += 15) {
      const h = height(p.x + dx, p.z + dz);
      if (h > best.h) best = { x: p.x + dx, z: p.z + dz, h };
    }
    return best;
  });
}

const FALLS_NAMES = ['High Force', 'Spout Linn', 'White Mare Force', 'Grey Mare\'s Tail', 'Cauldron Linn', 'Ladder Force', 'Hollin Spout'];
const FALLS_NOTES = [
  'The beck goes over in a run of ledges, each with its pool, white water all the way down. You feel it in your chest before you see it.',
  'Water falling step by step down the rock, pool to pool. The spray drifts across and wets everything; moss and fern grow thick in it.',
  'A stair of falls. Each pool below a ledge is dark and deep and turning, and the noise fills the whole gill.',
  'The stream throws itself down the hillside. Standing at the foot, the air is cold and wet and loud.'
];
function hash(i) { let s = (i * 2654435761) >>> 0; s ^= s >>> 15; s = Math.imul(s, 2246822519) >>> 0; s ^= s >>> 13; return s >>> 0; }
const pick = (list, i) => list[hash(i) % list.length];

/**
 * @param {object} o
 * @param {(x:number,z:number)=>number} o.height        world-generation height (deterministic)
 * @param {{x:number,z:number,r:number}[]} o.lakes
 * @param {(L:object,a:number)=>number} o.lakeRadius
 * @param {{x:number,z:number,name:string}[]} o.landmarks
 * @param {{x:number,z:number}[]} o.caves
 * @param {number} o.worldHalf
 * @param {(open:boolean)=>void} [o.onOpenChange]
 */
export function createJournal(THREE, o) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  // ── Named places ─────────────────────────────────────────────────
  const places = [];
  o.lakes.forEach((L, i) => places.push({ id: 'lake' + i, kind: 'lake', name: LAKE_NAMES[i % LAKE_NAMES.length], x: L.x, z: L.z, lake: L, note: pick(LAKE_NOTES, i) }));
  o.landmarks.forEach((s, i) => places.push({ id: 'mark' + i, kind: 'landmark', name: s.name, x: s.x, z: s.z, reach: 70, note: 'Old stones, set up by someone long ago.' }));
  o.caves.forEach((s, i) => places.push({ id: 'cave' + i, kind: 'cave', name: CAVE_NAMES[i % CAVE_NAMES.length], x: s.x, z: s.z, reach: 45, note: pick(CAVE_NOTES, i) }));
  (o.peaks || findPeaks(o.height, o.worldHalf)).forEach((p, i) =>
    places.push({ id: 'peak' + i, kind: 'peak', name: PEAK_NAMES[i], x: p.x, z: p.z, h: p.h, reach: 55, note: pick(PEAK_NOTES, i) }));
  // Ruins of the people who lived here (ruins.js).
  for (const r of o.ruins || []) places.push({ reach: 40, ...r, kind: 'ruin' });
  // Waterfalls: each run of falls with more than 20 m of drop in all.
  (o.falls || []).forEach((f, i) => places.push({ id: 'falls' + i, kind: 'falls', name: FALLS_NAMES[i % FALLS_NAMES.length], x: f.x, z: f.z, h: f.drop, reach: 70, note: pick(FALLS_NOTES, i) }));

  // Fairy rings (fairy.js).
  for (const r of o.rings || []) places.push({ id: r.id, kind: 'ring', name: r.name, x: r.x, z: r.z, reach: r.reach, note: r.note });

  // ── Saved state ──────────────────────────────────────────────────
  let state = { found: {}, entries: [], seen: {} };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && s.found && Array.isArray(s.entries)) state = { seen: {}, ...s };
  } catch (e) { /* fresh journal */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage full or blocked */ } };

  function add(kind, title, note, x, z) {
    const entry = { t: Date.now(), kind, title, note, x: Math.round(x), z: Math.round(z) };
    state.entries.push(entry);
    if (state.entries.length > 400) state.entries.splice(0, state.entries.length - 400);
    save();
    if (isOpen) render();
    return entry;
  }

  // ── Discovery banner ─────────────────────────────────────────────
  const banner = document.createElement('div');
  banner.id = 'discovery';
  document.body.appendChild(banner);
  let bannerTimer = 0;
  const bannerQueue = [];
  function showBanner(small, big, sub) { bannerQueue.push([small, big, sub]); }

  // ── Panel ────────────────────────────────────────────────────────
  const root = document.createElement('div');
  root.id = 'journal';
  root.innerHTML = `<div class="card"><button class="close">CLOSE · J</button><h2>FIELD JOURNAL</h2><div class="sum"></div>
    <div class="tabs"><button data-f="all" class="on">ALL</button><button data-f="place">PLACES</button><button data-f="wildlife">WILDLIFE</button><button data-f="sky">SKY</button><button data-f="find">FINDS</button><button data-f="strange">UNEXPLAINED</button></div>
    <div class="list"></div><div class="keys">Reaching a named place, finding something old, meeting an animal, or seeing something odd writes it here.</div></div>`;
  document.body.appendChild(root);
  const list = root.querySelector('.list'), sum = root.querySelector('.sum');
  let filter = 'all', isOpen = false;
  root.querySelector('.close').addEventListener('click', e => { e.preventDefault(); close(); });
  root.addEventListener('click', e => { if (e.target === root) close(); });
  for (const b of root.querySelectorAll('.tabs button')) b.addEventListener('click', e => {
    e.preventDefault(); filter = b.dataset.f;
    for (const x of root.querySelectorAll('.tabs button')) x.classList.toggle('on', x === b);
    render();
  });

  const button = document.createElement('button');
  button.id = 'journalToggle'; button.title = 'Open your field journal (J)'; button.textContent = 'JOURNAL · J';
  button.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); toggle(); });
  const sib = document.getElementById('bagToggle');
  (sib ? sib.parentNode : document.body).appendChild(button);

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function when(t) {
    const d = new Date(t);
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  function render() {
    const nFound = places.filter(p => state.found[p.id]).length;
    const kinds = ['lake', 'falls', 'peak', 'cave', 'landmark', 'ruin', 'ring'].map(k => {
      const all = places.filter(p => p.kind === k), f = all.filter(p => state.found[p.id]).length;
      return all.length ? `${f}/${all.length} ${k === 'landmark' ? 'stones' : k === 'falls' ? 'falls' : k + 's'}` : '';
    }).filter(Boolean);
    const finds = o.findCount ? ` · ${Object.keys(state.seen).filter(k => k.startsWith('find:')).length}/${o.findCount} finds` : '';
    sum.textContent = `Places found ${nFound} of ${places.length} · ${kinds.join(' · ')}${finds}`;
    const items = state.entries.filter(e => filter === 'all' || e.kind === filter).slice().reverse();
    list.innerHTML = items.length ? items.map(e => `<div class="e"><b>${esc(e.title)}</b>${e.note ? `<p>${esc(e.note)}</p>` : ''}<small>${when(e.t)} · ${e.x >= 0 ? 'E' : 'W'}${Math.abs(e.x)} ${e.z <= 0 ? 'N' : 'S'}${Math.abs(e.z)}</small></div>`).join('')
      : `<div class="empty">Nothing written yet.</div>`;
  }
  function open() { if (isOpen) return; isOpen = true; render(); root.classList.add('open'); o.onOpenChange && o.onOpenChange(true); }
  function close() { if (!isOpen) return; isOpen = false; root.classList.remove('open'); o.onOpenChange && o.onOpenChange(false); }
  function toggle() { isOpen ? close() : open(); }

  // ── Watching for things to write down ────────────────────────────
  let checkTimer = 0;
  const _v = new THREE.Vector3(), _f = new THREE.Vector3();
  function inView(camera, x, y, z, cosLimit = 0.8) {
    camera.getWorldDirection(_f);
    _v.set(x - camera.position.x, y - camera.position.y, z - camera.position.z).normalize();
    return _f.dot(_v) > cosLimit;
  }
  const watchTime = {};
  function sightingTimer(key, cond, dt, need) {
    watchTime[key] = cond ? (watchTime[key] || 0) + dt : 0;
    return watchTime[key] >= need;
  }
  const cooled = (key, ms) => !state.seen[key] || Date.now() - state.seen[key] > ms;
  const mark = key => { state.seen[key] = Date.now(); };

  function update(dt, env) {
    // Banner sequencing.
    if (bannerTimer > 0) {
      bannerTimer -= dt;
      if (bannerTimer < 1.3) banner.classList.remove('show');
    } else if (bannerQueue.length) {
      const [small, big, sub] = bannerQueue.shift();
      banner.innerHTML = `<small>${esc(small)}</small><b>${esc(big)}</b>${sub ? `<i>${esc(sub)}</i>` : ''}`;
      banner.classList.add('show');
      bannerTimer = 5.5;
    }

    const { camera, player } = env;
    // Places: a few times a second is plenty.
    checkTimer -= dt;
    if (checkTimer <= 0) {
      checkTimer = 0.4;
      for (const p of places) {
        if (state.found[p.id]) continue;
        const dx = player.x - p.x, dz = player.z - p.z;
        let reached;
        if (p.kind === 'lake') {
          if (Math.abs(dx) > p.lake.r * 1.6 || Math.abs(dz) > p.lake.r * 1.6) continue;
          reached = Math.hypot(dx, dz) < o.lakeRadius(p.lake, Math.atan2(dz, dx)) + 45;
        } else reached = dx * dx + dz * dz < p.reach * p.reach;
        if (reached) {
          state.found[p.id] = Date.now();
          add('place', p.name, p.note, p.x, p.z);
          showBanner('DISCOVERED', p.name, { lake: 'Lake', falls: `Waterfall · ${Math.round(p.h)} m`, peak: `Summit · ${Math.round(p.h)} m`, cave: 'Cave', landmark: 'Standing stones', ruin: p.sub || 'Ruin', ring: 'Fairy ring' }[p.kind]);
        }
      }
    }

    // Wildlife: the first of each kind, then again only after a long while.
    if (env.wildlife) {
      for (const c of env.wildlife.creatures) {
        if (!c.mesh.visible) continue;
        const p = c.mesh.position, d = Math.hypot(p.x - player.x, p.z - player.z);
        if (d > 80 || !inView(camera, p.x, p.y + 0.6, p.z, 0.85)) continue;
        const key = 'animal:' + c.kind;
        if (!sightingTimer(key, true, dt * 4, 1)) continue;
        if (!cooled(key, 6 * 3600e3)) continue;
        mark(key);
        const n = c.herd.count ?? c.herd.members.length;
        const notes = {
          deer: n > 1 ? `${n} deer grazing. They lifted their heads together and watched me.` : 'A lone deer at the edge of the trees.',
          fox: 'A fox, red against the green, going about its business.',
          hare: n > 1 ? 'Hares in the open, ears up.' : 'A hare, frozen still, then gone in a zig-zag.'
        };
        add('wildlife', { deer: 'Deer', fox: 'Fox', hare: 'Hare' }[c.kind] || c.kind, notes[c.kind] || '', p.x, p.z);
      }
      for (const k in watchTime) if (k.startsWith('animal:')) watchTime[k] = Math.max(0, watchTime[k] - dt);
    }

    // Emloids: never a clear look. A couple of seconds of sight writes a note.
    if (env.anomalies) {
      for (const [i, e] of env.anomalies.emloids.entries()) {
        const r = e.model.root;
        const d = Math.hypot(e.x - player.x, e.z - player.z);
        const visible = r.visible && d < 900 && inView(camera, r.position.x, r.position.y + 1.2, r.position.z, 0.88);
        if (!sightingTimer('emloid' + i, visible, dt, 0.8)) continue;
        if (!cooled('emloid', 25 * 60e3)) continue;
        mark('emloid');
        const mood = env.torchOn && d < 60 ? 'torch' : e.state === 'flee' || e.state === 'startled' ? 'flee' : e.state === 'watch' || e.state === 'linger' ? 'watch' : 'move';
        const n = (state.entries.filter(x => x.kind === 'strange').length);
        add('strange', n ? 'The figure again?' : 'A figure?', pick(EMLOID_NOTES[mood], n + i), e.x, e.z);
      }
      for (const [i, u] of env.anomalies.ufos.entries()) {
        const visible = u.glow.visible && u.glow.material.opacity > 0.2 && inView(camera, u.glow.position.x, u.glow.position.y, u.glow.position.z, 0.8);
        if (!sightingTimer('ufo' + i, visible, dt, 0.6)) continue;
        if (!cooled('ufo', 15 * 60e3)) continue;
        mark('ufo');
        const close = Math.hypot(u.pos.x - player.x, u.pos.z - player.z) < 1500 && u.pos.y < 400;
        const n = state.entries.filter(x => x.title.startsWith('Light')).length;
        add('strange', 'Light in the sky', close ? UFO_NOTES[3] : pick(UFO_NOTES.slice(0, 3), n + i), player.x, player.z);
      }
    }

    // The sky: shooting stars counted per night; fireflies once a summer.
    if (env.nightlife) {
      const m = env.nightlife.meteorDir;
      if (m && m.y > 0 && inView(camera, camera.position.x + m.x, camera.position.y + m.y, camera.position.z + m.z, 0.6)) {
        if (sightingTimer('meteor', true, dt, 0.15) && !watchTime.meteorLogged) {
          watchTime.meteorLogged = 1;
          const d = new Date(Date.now() - 12 * 3600e3); // a night runs from noon to noon
          const nightKey = d.toDateString();
          const tonight = state.entries.slice().reverse().find(x => x.night === nightKey);
          if (tonight) {
            tonight.count = (tonight.count || 1) + 1;
            tonight.title = `Shooting stars · ${tonight.count}`;
            tonight.note = `${tonight.count} seen tonight.`;
            save();
            if (isOpen) render();
          } else {
            const entry = add('sky', 'Shooting star', 'A streak of light, there and gone. I made a wish.', player.x, player.z);
            entry.night = nightKey; save();
          }
        }
      } else { watchTime.meteor = 0; watchTime.meteorLogged = 0; }
      if (env.nightlife.fireflyLevel > 0.3) {
        const yearKey = 'fireflies' + new Date().getFullYear();
        if (!state.seen[yearKey]) { mark(yearKey); add('sky', 'Fireflies', 'Little green lights winking on and off over the wet ground.', player.x, player.z); }
      }
    }
  }

  // Write something once (by key), optionally with a banner.
  function record(key, kind, title, note, x, z, banner) {
    if (state.seen[key]) return false;
    mark(key);
    add(kind, title, note, x, z);
    if (banner) showBanner(...banner);
    return true;
  }

  return {
    update, open, close, toggle, record,
    /** Whether something has been recorded under this key. */
    has: key => !!state.seen[key],
    /** Remember something without writing it down. */
    mark: key => { if (!state.seen[key]) { mark(key); save(); } },
    /** A banner without a journal entry. */
    banner: (small, big, sub) => showBanner(small, big, sub),
    placeName: id => (places.find(p => p.id === id) || {}).name,
    get isOpen() { return isOpen; },
    places,
    // Places you have found, for the map.
    foundPlaces: () => places.filter(p => state.found[p.id]),
    // ?debug: mark everything found, or forget the journal.
    discoverAll() { for (const p of places) state.found[p.id] = state.found[p.id] || Date.now(); save(); },
    reset() { state = { found: {}, entries: [], seen: {} }; save(); }
  };
}
