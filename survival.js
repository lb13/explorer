// Inventory, gathering, campfires and warmth.
//
// Walk up to a tree, stump or rock (or rocky ground and riverbanks) and press
// E (or GATHER on touch) to collect firewood and stones. With 4 firewood and 3
// stones you can build a campfire (C, or from the bag). Fires burn on the real
// clock, like the day and night: they light and warm the ground around them,
// burn down, and can be fed (E) to keep going. Fires, the bag and your warmth
// are saved in localStorage, so they are still there after a refresh.
//
// Warmth falls slowly at night, in rain, wind, high ground and water, and
// returns by day or next to a fire. Being cold frosts the edges of the view
// and slows stamina recovery; it never kills you.

const BAG_KEY = 'explorer.inventory.v1';
const FIRES_KEY = 'explorer.fires.v1';
const MIN = 60 * 1000;

export const ITEMS = {
  firewood: { name: 'Firewood', max: 20, blurb: 'Dead branches from under trees and around old stumps.' },
  stones: { name: 'Stones', max: 12, blurb: 'Fist-sized stones from rocks, scree, riverbeds and beaches.' }
};
const CAMPFIRE_COST = { firewood: 4, stones: 3 };
const BUILD_BURN = 40 * MIN;          // a new fire burns for 40 minutes
const FEED_BURN = 12 * MIN;           // each extra piece of firewood adds 12
const MAX_BURN = 3 * 60 * MIN;        // and a fire holds at most 3 hours of fuel
const MAX_FIRES = 24;

const CSS = `
#survival-prompt{position:fixed;left:50%;top:58%;transform:translateX(-50%);z-index:2;font:600 11px system-ui;letter-spacing:.12em;color:#f3edda;text-shadow:0 1px 4px #000c;background:#0e1612a0;border:1px solid #ffffff22;border-radius:16px;padding:6px 12px;pointer-events:none;opacity:0;transition:opacity .2s;white-space:nowrap}
#survival-prompt.show{opacity:1}
#survival-toast{position:fixed;left:50%;top:64%;transform:translateX(-50%);z-index:2;font:11px system-ui;letter-spacing:.08em;color:#f6e6c4;text-shadow:0 1px 4px #000;pointer-events:none;opacity:0;transition:opacity .35s}
#survival-toast.show{opacity:1}
#warmth{position:absolute;left:50%;bottom:72px;transform:translateX(-50%);width:140px;display:flex;align-items:center;gap:7px;opacity:0;transition:opacity .5s}
#warmth span{font-size:8px;letter-spacing:.2em;color:#e9e0cc;text-shadow:0 1px 3px #000}
#warmth>div{flex:1;height:4px;background:#0e161280;border-radius:2px;overflow:hidden}
#warmFill{height:100%;width:100%;background:#d9944f;transition:width .3s linear,background .5s}
#frost{position:fixed;inset:0;z-index:1;pointer-events:none;opacity:0;background:radial-gradient(ellipse at center,transparent 52%,rgba(196,222,240,.22) 74%,rgba(225,240,250,.62) 100%);mix-blend-mode:screen}
#bag{position:fixed;inset:0;z-index:7;display:none;place-items:center;background:#0b120ea8;backdrop-filter:blur(3px);color:#f0ebe0;font:12px system-ui}
#bag.open{display:grid}
#bag .card{width:min(420px,92vw);max-height:88vh;overflow:auto;background:#142019f4;border:1px solid #ffffff2e;border-radius:16px;padding:18px 18px 14px;box-shadow:0 24px 70px #000a}
#bag h2{margin:0 0 12px;font-size:10px;letter-spacing:.32em;font-weight:600;color:#c9d2b6}
#bag .item{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid #ffffff14}
#bag .icon{width:34px;height:34px;flex:none}
#bag .item b,#bag .craft b{display:block;font-size:13px;font-weight:600;color:#f6efdc}
#bag .item small,#bag .craft small{display:block;color:#b8bfa9;font-size:11px;line-height:1.35;margin-top:2px}
#bag .count{margin-left:auto;font:600 15px system-ui;color:#f6efdc;white-space:nowrap}
#bag .count i{font-style:normal;font-size:10px;color:#9aa38c}
#bag .craft{margin-top:6px;padding:12px;border-radius:12px;background:#0e1712;border:1px solid #ffffff18;display:flex;align-items:center;gap:12px}
#bag .craft button{margin-left:auto;white-space:nowrap;flex:none;padding:10px 14px;font-size:10px;letter-spacing:.12em}
#bag .craft button:disabled{opacity:.4}
#bag .status{margin-top:12px;font-size:11px;color:#c8ceb9;line-height:1.5}
#bag .keys{margin-top:10px;font-size:10px;letter-spacing:.06em;color:#8f9886}
#bag .close{float:right;margin:-6px -6px 0 0;padding:8px 12px;font-size:10px;background:transparent;color:#e7e2cf;border:1px solid #ffffff44}
`;

const ICONS = {
  firewood: '<svg viewBox="0 0 34 34"><g stroke-linecap="round"><path d="M6 24 L27 13" stroke="#6b4a2c" stroke-width="5"/><path d="M7 14 L28 22" stroke="#7d5733" stroke-width="5"/><circle cx="27" cy="13" r="2.4" fill="#c9a777"/><circle cx="28" cy="22" r="2.4" fill="#d4b483"/></g></svg>',
  stones: '<svg viewBox="0 0 34 34"><ellipse cx="12" cy="21" rx="8" ry="6" fill="#7f7d74"/><ellipse cx="22" cy="23" rx="7" ry="5" fill="#93908a"/><ellipse cx="18" cy="14" rx="6" ry="4.6" fill="#a7a49b"/></svg>',
  campfire: '<svg viewBox="0 0 34 34"><path d="M17 5 C22 12 24 15 22 21 C21 24 13 24 12 21 C10 16 14 13 17 5Z" fill="#e98a3a"/><path d="M17 12 C20 16 20 19 18.5 21 C17.5 22 16 22 15.5 20.5 C15 18 16 16 17 12Z" fill="#ffd27a"/><path d="M7 27 L27 22 M7 22 L27 27" stroke="#6b4a2c" stroke-width="3.4" stroke-linecap="round"/></svg>'
};

const FLAME_VERT = `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const FLAME_FRAG = `
uniform float uTime; uniform float uPower; uniform float uSeed;
varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*n(p); p*=2.03; a*=0.5; } return s; }
void main(){
  vec2 uv = vUv;
  float t = uTime * 1.6 + uSeed * 7.0;
  // Rising turbulence bends and tears the flame.
  float turb = fbm(vec2(uv.x * 3.0 + uSeed, uv.y * 2.2 - t * 1.3));
  float x = (uv.x - 0.5) * 2.0 + (turb - 0.5) * 0.9 * uv.y;
  float y = uv.y;
  // Teardrop: wide at the base, a tongue at the top.
  float width = mix(0.78, 0.04, pow(y, 0.85)) * (0.75 + 0.25 * uPower);
  float body = 1.0 - smoothstep(width * 0.55, width, abs(x));
  float top = 1.0 - smoothstep(0.35 + 0.45 * uPower, 0.95, y + (turb - 0.5) * 0.35);
  float base = smoothstep(0.0, 0.08, y);
  float f = body * top * base;
  f *= 0.65 + 0.7 * fbm(vec2(uv.x * 5.0, uv.y * 4.0 - t * 2.2));
  f = clamp(f, 0.0, 1.0) * uPower;
  vec3 deep = vec3(0.55, 0.08, 0.01), mid = vec3(1.0, 0.42, 0.06), hot = vec3(1.0, 0.86, 0.5);
  vec3 col = mix(deep, mid, smoothstep(0.05, 0.45, f));
  col = mix(col, hot, smoothstep(0.55, 0.95, f) * (1.0 - y * 0.6));
  gl_FragColor = vec4(col * f * 2.2, 1.0);
}`;
const GLOW_FRAG = `
uniform float uPower; varying vec2 vUv;
void main(){ float d = length(vUv - vec2(0.5, 0.42)) * 2.0; float g = exp(-d * d * 4.0) * uPower;
  gl_FragColor = vec4(vec3(1.0, 0.45, 0.12) * g * 0.35, 1.0); }`;
const EMBER_VERT = `
uniform float uTime; uniform float uPower; uniform float uPixel;
attribute vec3 aSeed; varying float vLife;
void main(){
  float life = fract(uTime * (0.22 + aSeed.x * 0.25) + aSeed.y);
  vLife = life;
  vec3 p = position;
  float rise = life * (2.2 + aSeed.z * 2.5);
  p.y += rise;
  p.x += sin(life * 6.0 + aSeed.y * 30.0) * 0.25 * life;
  p.z += cos(life * 5.0 + aSeed.x * 30.0) * 0.25 * life;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uPixel * (1.6 + aSeed.z * 1.6) * (1.0 - life) * step(0.02, uPower) * clamp(6.0 / -mv.z, 0.4, 2.0);
}`;
const EMBER_FRAG = `
uniform float uPower; varying float vLife;
void main(){ vec2 c = gl_PointCoord - 0.5; float a = 1.0 - smoothstep(0.2, 0.5, length(c));
  vec3 col = mix(vec3(1.0, 0.75, 0.35), vec3(0.9, 0.2, 0.03), vLife);
  gl_FragColor = vec4(col * a * (1.0 - vLife) * 1.6 * min(1.0, uPower * 1.5), 1.0); }`;
const SMOKE_VERT = `
uniform float uTime; uniform float uPixel; uniform float uPower; uniform float uRoof;
attribute vec3 aSeed; varying float vLife;
void main(){
  float life = fract(uTime * (0.06 + aSeed.x * 0.04) + aSeed.y);
  vLife = life;
  vec3 p = position;
  float rise = 0.8 + life * (5.0 + aSeed.z * 3.0);
  // Under a roof it climbs to the rock, then spreads out along it.
  float top = max(0.9, uRoof - 0.5);
  float pool = max(0.0, rise - top);
  p.y += min(rise, top) - pool * 0.03;
  float spread = 2.2 + pool * 0.9;
  p.x += (aSeed.x - 0.5) * life * spread + sin(life * 4.0 + aSeed.z * 20.0) * 0.3;
  p.z += (aSeed.z - 0.5) * life * spread;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uPixel * (30.0 + life * 120.0) / max(1.0, -mv.z) * step(0.02, uPower);
}`;
const SMOKE_FRAG = `
uniform vec3 uSmoke; uniform float uPower; varying float vLife;
void main(){ vec2 c = gl_PointCoord - 0.5; float a = 1.0 - smoothstep(0.1, 0.5, length(c));
  a *= smoothstep(0.0, 0.15, vLife) * (1.0 - vLife) * 0.16 * min(1.0, 0.4 + uPower);
  gl_FragColor = vec4(uSmoke, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function makeRng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/**
 * @param {typeof import('three')} THREE
 * @param {object} o
 */
export function createSurvival(THREE, o) {
  const { scene, isMobile, heightAt, slopeAt, riverDistanceAt, seaLevel, findColliders, addCollider, removeCollider } = o;
  const waterAt = o.waterAt || (() => -Infinity), isShore = o.isShore || (() => false);
  // o.caveSpotAt(x, z) gives { floor, roof, light } there (or null).
  const inCave = o.inCave || (() => false), caveSpotAt = o.caveSpotAt || (() => null);
  const rng = makeRng(Date.now() & 0xffffffff);

  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  // ── HUD pieces ──────────────────────────────────────────────────
  const prompt = document.createElement('div'); prompt.id = 'survival-prompt'; document.body.appendChild(prompt);
  const toast = document.createElement('div'); toast.id = 'survival-toast'; document.body.appendChild(toast);
  const frost = document.createElement('div'); frost.id = 'frost'; document.body.appendChild(frost);
  const warmthEl = document.createElement('div'); warmthEl.id = 'warmth';
  warmthEl.innerHTML = '<span>WARMTH</span><div><div id="warmFill"></div></div>';
  (document.getElementById('hud') || document.body).appendChild(warmthEl);
  const warmFill = warmthEl.querySelector('#warmFill');
  let toastTimer = 0;
  function say(text, secs = 2.2) { toast.textContent = text; toast.classList.add('show'); toastTimer = secs; }

  // ── Bag ─────────────────────────────────────────────────────────
  const bag = { firewood: 0, stones: 0 };
  let warmth = 1;
  try {
    const saved = JSON.parse(localStorage.getItem(BAG_KEY) || 'null');
    if (saved) {
      for (const k of Object.keys(ITEMS)) if (Number.isFinite(saved[k])) bag[k] = Math.max(0, Math.min(ITEMS[k].max, Math.floor(saved[k])));
      if (Number.isFinite(saved.warmth)) warmth = Math.max(0, Math.min(1, saved.warmth));
    }
  } catch (e) { /* fresh bag */ }
  let bagDirty = false;
  const saveBag = () => {
    try { localStorage.setItem(BAG_KEY, JSON.stringify({ ...bag, warmth: Math.round(warmth * 1000) / 1000 })); } catch (e) { /* ignore */ }
    bagDirty = false;
  };

  const panel = document.createElement('div');
  panel.id = 'bag';
  panel.innerHTML = `<div class="card"><button class="close">CLOSE · I</button><h2>SATCHEL</h2><div class="items"></div>
    <div class="craft">${ICONS.campfire.replace('<svg', '<svg class="icon"')}<div><b>Campfire</b><small>4 firewood · 3 stones. Light and heat through the night.</small></div><button class="build">BUILD · C</button></div>
    <div class="status"></div>
    <div class="keys">E · gather / tend fire &nbsp; C · build campfire &nbsp; I · close</div></div>`;
  document.body.appendChild(panel);
  const itemsEl = panel.querySelector('.items');
  const statusEl = panel.querySelector('.status');
  const buildBtn = panel.querySelector('.build');
  let bagOpen = false;
  function renderBag() {
    itemsEl.innerHTML = Object.entries(ITEMS).map(([k, it]) =>
      `<div class="item">${ICONS[k].replace('<svg', '<svg class="icon"')}<div><b>${it.name}</b><small>${it.blurb}</small></div><div class="count">${bag[k]}<i> / ${it.max}</i></div></div>`).join('');
    buildBtn.disabled = !canAfford(CAMPFIRE_COST);
    const w = Math.round(warmth * 100);
    const feel = warmth > 0.8 ? 'You feel warm.' : warmth > 0.55 ? 'You are getting chilly.' : warmth > 0.3 ? 'You are cold. A fire would help.' : 'You are freezing. Build or find a fire.';
    const lit = fires.filter(f => f.litUntil > Date.now()).length;
    statusEl.textContent = `Warmth ${w}% · ${feel}` + (lit ? ` · ${lit} fire${lit > 1 ? 's' : ''} burning.` : '');
  }
  function setBagOpen(v) {
    if (v === bagOpen) return;
    bagOpen = v;
    panel.classList.toggle('open', v);
    if (v) renderBag();
    o.onOpenChange && o.onOpenChange(v);
  }
  panel.querySelector('.close').addEventListener('click', () => setBagOpen(false));
  panel.addEventListener('pointerdown', e => { if (e.target === panel) setBagOpen(false); });
  buildBtn.addEventListener('click', () => { setBagOpen(false); buildCampfire(); });

  const canAfford = cost => Object.entries(cost).every(([k, n]) => bag[k] >= n);
  function addItem(k, n) {
    const before = bag[k];
    bag[k] = Math.min(ITEMS[k].max, bag[k] + n);
    bagDirty = true;
    return bag[k] - before;
  }

  // ── Fires ───────────────────────────────────────────────────────
  const stoneGeo = new THREE.DodecahedronGeometry(0.17, 0);
  const logGeo = new THREE.CylinderGeometry(0.065, 0.08, 0.95, 6);
  const ashGeo = new THREE.CircleGeometry(0.62, 16).rotateX(-Math.PI / 2);
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x77736a, roughness: 0.95 });
  const logMat = new THREE.MeshStandardMaterial({ color: 0x5a3f28, roughness: 0.9 });
  const charMat = new THREE.MeshStandardMaterial({ color: 0x1d1814, roughness: 1 });
  const emberMat = new THREE.MeshStandardMaterial({ color: 0x2a1a12, roughness: 1, emissive: 0xff4a10, emissiveIntensity: 0 });
  const ashMat = new THREE.MeshStandardMaterial({ color: 0x2c2a27, roughness: 1, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const sharedMats = new Set([stoneMat, logMat, charMat, ashMat]);
  // Cave-shaded copies of the ring materials: direct sun and sky light scaled
  // by how much daylight gets this far in (the fire's own light is untouched).
  const caveMats = new Map();
  function caveShaded(base, light) {
    const q = Math.round(Math.min(1, light) * 20) / 20;
    const key = base.uuid + q;
    let m = caveMats.get(key);
    if (m) return m;
    m = base.clone();
    m.onBeforeCompile = shader => {
      shader.uniforms.uSkyReach = { value: q };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uSkyReach;')
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin
          .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= uSkyReach;')
          .replace('\n#endif\n#if defined( RE_IndirectSpecular )', '\n\tirradiance *= max(uSkyReach, 0.04);\n#endif\n#if defined( RE_IndirectSpecular )'));
    };
    m.customProgramCacheKey = () => 'fire-cave';
    caveMats.set(key, m); sharedMats.add(m);
    return m;
  }
  const flameGeo = new THREE.PlaneGeometry(0.95, 1.45).translate(0, 0.72, 0);
  const glowGeo = new THREE.PlaneGeometry(3.4, 3.4).translate(0, 0.9, 0);
  const pixel = Math.min(isMobile ? 1.5 : 2, window.devicePixelRatio || 1);

  const EMBERS = 36, SMOKE = 14;
  function seededPoints(count, spread, seed) {
    const r = makeRng(seed);
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(count * 3), s = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      p[i * 3] = (r() - 0.5) * spread; p[i * 3 + 1] = 0.3; p[i * 3 + 2] = (r() - 0.5) * spread;
      s[i * 3] = r(); s[i * 3 + 1] = r(); s[i * 3 + 2] = r();
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(s, 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 4, 0), 9);
    return g;
  }
  const emberGeo = seededPoints(EMBERS, 0.6, 11);
  const smokeGeo = seededPoints(SMOKE, 0.3, 23);

  const fires = [];
  function loadFires() {
    try {
      const raw = JSON.parse(localStorage.getItem(FIRES_KEY) || '[]');
      if (Array.isArray(raw)) for (const f of raw.slice(-MAX_FIRES)) if (Number.isFinite(f.x) && Number.isFinite(f.z)) makeFire(f);
    } catch (e) { /* none */ }
  }
  const saveFires = () => {
    try { localStorage.setItem(FIRES_KEY, JSON.stringify(fires.map(f => ({ id: f.id, x: f.x, z: f.z, y: f.y, cave: f.cave, litUntil: f.litUntil, built: f.built, rot: f.rot })))); } catch (e) { /* ignore */ }
  };

  function makeFire(d) {
    const f = { id: d.id || (Date.now().toString(36) + Math.floor(rng() * 1e6).toString(36)), x: d.x, z: d.z, y: Number.isFinite(d.y) ? d.y : undefined, litUntil: d.litUntil || 0, built: d.built || Date.now(), rot: d.rot ?? rng() * 6.28, power: 0,
      cave: d.cave && Number.isFinite(d.cave.roof) ? { roof: d.cave.roof, light: Math.max(0, Math.min(1, +d.cave.light || 0)) } : null };
    // Fires laid in a cave before they were marked as such: well below the land above.
    if (!f.cave && f.y !== undefined && f.y < heightAt(f.x, f.z) - 3) f.cave = { roof: 4, light: 0 };
    // Underground the sun and sky barely reach the ring: shade it as the cave walls are.
    const mat = m => f.cave ? caveShaded(m, f.cave.light) : m;
    const r = makeRng(Math.floor(Math.abs(f.x * 73.1 + f.z * 19.7)) + 1);
    const g = new THREE.Group();
    g.position.set(f.x, f.y ?? heightAt(f.x, f.z), f.z);
    g.rotation.y = f.rot;
    const ash = new THREE.Mesh(ashGeo, mat(ashMat)); ash.position.y = 0.03; ash.renderOrder = 1; g.add(ash);
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2 + (r() - 0.5) * 0.3;
      const s = new THREE.Mesh(stoneGeo, mat(stoneMat));
      s.position.set(Math.cos(a) * 0.66, 0.06, Math.sin(a) * 0.66);
      s.scale.set(1 + r() * 0.5, 0.7 + r() * 0.4, 1 + r() * 0.4);
      s.rotation.set(r() * 3, r() * 3, r() * 3);
      s.castShadow = !isMobile;
      g.add(s);
    }
    f.logs = [];
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * Math.PI * 2 + 0.4;
      const l = new THREE.Mesh(logGeo, mat(logMat));
      // Leaning teepee: feet out on the ring, tops meeting over the centre.
      l.position.set(Math.cos(a) * 0.2, 0.3, Math.sin(a) * 0.2);
      l.rotation.set(0, -a, 0);
      l.rotateZ(0.62);
      g.add(l);
      f.logs.push(l);
    }
    const coals = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), emberMat.clone());
    coals.scale.y = 0.35; coals.position.y = 0.02; g.add(coals);
    f.coals = coals;

    const mkFlame = (seed, scale, off) => {
      const m = new THREE.Mesh(flameGeo, new THREE.ShaderMaterial({
        vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { uTime: { value: 0 }, uPower: { value: 0 }, uSeed: { value: seed } }
      }));
      m.scale.setScalar(scale); m.position.set(off, 0.05, 0); m.renderOrder = 3;
      return m;
    };
    f.flames = [mkFlame(0.13, 1.0, 0), mkFlame(0.71, 0.75, 0.12), mkFlame(0.42, 0.7, -0.14)];
    f.billboard = new THREE.Group();
    f.flames.forEach(m => f.billboard.add(m));
    f.glow = new THREE.Mesh(glowGeo, new THREE.ShaderMaterial({
      vertexShader: FLAME_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uPower: { value: 0 } }
    }));
    f.glow.renderOrder = 2;
    f.billboard.add(f.glow);
    g.add(f.billboard);
    f.embers = new THREE.Points(emberGeo, new THREE.ShaderMaterial({
      vertexShader: EMBER_VERT, fragmentShader: EMBER_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uPower: { value: 0 }, uPixel: { value: pixel } }
    }));
    f.smoke = new THREE.Points(smokeGeo, new THREE.ShaderMaterial({
      vertexShader: SMOKE_VERT, fragmentShader: SMOKE_FRAG, transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uPower: { value: 0 }, uPixel: { value: pixel * (window.innerHeight || 800) / 14 }, uSmoke: { value: new THREE.Color(0x8d8a86) }, uRoof: { value: f.cave ? f.cave.roof : 99 } }
    }));
    f.embers.renderOrder = 4; f.smoke.renderOrder = 5;
    g.add(f.embers, f.smoke);
    f.group = g;
    f.collider = addCollider(f.x, f.z, 0.75, 'fire');
    scene.add(g);
    fires.push(f);
    setFireLook(f, Date.now());
    return f;
  }
  function removeFire(f) {
    scene.remove(f.group);
    f.group.traverse(n => { if (n.material && !sharedMats.has(n.material)) n.material.dispose(); });
    f.coals.geometry.dispose();
    if (f.collider) removeCollider(f.collider);
    fires.splice(fires.indexOf(f), 1);
  }
  function burnLeft(f, now) { return Math.max(0, f.litUntil - now); }
  function firePower(f, now) {
    const left = burnLeft(f, now);
    if (left <= 0) return 0;
    // Full flames, sinking to a low glow over the last eight minutes.
    return Math.min(1, 0.18 + 0.82 * (left / (8 * MIN)));
  }
  function setFireLook(f, now) {
    const left = burnLeft(f, now);
    const lit = left > 0;
    const charred = !lit || left < 15 * MIN;
    const lm = charred ? charMat : logMat;
    for (const l of f.logs) l.material = f.cave ? caveShaded(lm, f.cave.light) : lm;
    f.billboard.visible = f.embers.visible = f.smoke.visible = lit;
  }

  function nearestFire(x, z, maxD) {
    let best = null, bd = maxD;
    for (const f of fires) { const d = Math.hypot(f.x - x, f.z - z); if (d < bd) { bd = d; best = f; } }
    return best ? { fire: best, dist: bd } : null;
  }

  function buildCampfire() {
    if (!canAfford(CAMPFIRE_COST)) {
      say(`A campfire needs ${CAMPFIRE_COST.firewood} firewood and ${CAMPFIRE_COST.stones} stones (you have ${bag.firewood} and ${bag.stones}).`, 3);
      return false;
    }
    const p = o.getPlayer();
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const x = p.x + fx * 2.3, z = p.z + fz * 2.3;
    let h, caveY, spot = null;
    if (inCave()) {
      spot = caveSpotAt(x, z);
      if (!spot) { say('Not enough room here. Find a wider spot.'); return false; }
      if (spot.roof - spot.floor < 2.2) { say('The roof is too low here for a fire.'); return false; }
      h = caveY = spot.floor;
    } else {
      h = heightAt(x, z);
      if (waterAt(x, z) > h - 0.25 || riverDistanceAt(x, z) < 11) { say('Too wet here. Find dry ground for a fire.'); return false; }
      if (slopeAt(x, z) > 0.42) { say('Too steep here. Find level ground.'); return false; }
    }
    for (const c of (caveY === undefined ? findColliders(x, z, 2.5) : [])) {
      if (Math.hypot(c.x - x, c.z - z) < c.r + 0.9) { say(c.kind === 'fire' ? 'There is already a fire here.' : 'Not enough room here. Step into the open.'); return false; }
    }
    bag.firewood -= CAMPFIRE_COST.firewood;
    bag.stones -= CAMPFIRE_COST.stones;
    bagDirty = true;
    // Too many fires: let the oldest cold ones go.
    while (fires.length >= MAX_FIRES) {
      const cold = fires.filter(f => burnLeft(f, Date.now()) <= 0).sort((a, b) => a.built - b.built)[0] || fires[0];
      removeFire(cold);
    }
    makeFire({ x, z, y: caveY, cave: spot ? { roof: +(spot.roof - spot.floor).toFixed(2), light: +spot.light.toFixed(3) } : undefined, litUntil: Date.now() + BUILD_BURN, built: Date.now() });
    saveFires(); saveBag();
    say('You build a ring of stones and light a fire. (E to add firewood)', 3);
    return true;
  }

  // ── Gathering ───────────────────────────────────────────────────
  // Each spot gives a few handfuls, then needs time to recover.
  const picked = new Map();
  const RECOVER = 45 * MIN;
  function spotLeft(key, cap) {
    const s = picked.get(key);
    if (!s) return cap;
    if (Date.now() - s.t > RECOVER) { picked.delete(key); return cap; }
    return cap - s.n;
  }
  function takeFrom(key) {
    const s = picked.get(key) || { n: 0, t: Date.now() };
    s.n++; s.t = Date.now(); picked.set(key, s);
  }

  function findAction(p) {
    const near = nearestFire(p.x, p.z, 2.6);
    if (near) {
      const f = near.fire, left = burnLeft(f, Date.now());
      if (left > 0) {
        if (left > MAX_BURN - FEED_BURN * 0.5) return { label: 'Fire is well stocked', kind: 'none' };
        return bag.firewood > 0 ? { label: 'E · Add firewood (' + bag.firewood + ')', short: 'ADD WOOD', kind: 'feed', fire: f }
          : { label: 'Gather firewood to keep the fire going', kind: 'none' };
      }
      return bag.firewood >= 2 ? { label: 'E · Relight fire (2 firewood)', short: 'RELIGHT', kind: 'relight', fire: f }
        : { label: 'Cold fire · needs 2 firewood to relight', kind: 'none' };
    }
    // In a cave: loose stones on the floor, nothing from the land above.
    if (inCave()) {
      const key = 'cave:' + Math.floor(p.x / 9) + ',' + Math.floor(p.z / 9);
      if (bag.stones >= ITEMS.stones.max) return { label: ITEMS.stones.name + ' · satchel full', kind: 'none' };
      if (spotLeft(key, 3) <= 0) return { label: 'No loose stones left here', kind: 'none' };
      return { label: 'E · Gather stones', short: 'GATHER', kind: 'gather', item: 'stones', key, cap: 3, from: 'ground' };
    }
    // Nearest tree, stump or rock within reach.
    let best = null, bd = Infinity;
    const spots = o.findGatherSpots ? o.findGatherSpots(p.x, p.z, 5) : [];
    for (const c of [...findColliders(p.x, p.z, 4), ...spots]) {
      if (c.kind !== 'tree' && c.kind !== 'rock') continue;
      const cd = Math.hypot(c.x - p.x, c.z - p.z);
      const d = cd - c.r;
      if (d >= 2.1) continue;
      // Prefer what you are facing, so a boulder beside a tree can be chosen.
      const facing = cd > 0.01 ? ((c.x - p.x) * -Math.sin(p.yaw) + (c.z - p.z) * -Math.cos(p.yaw)) / cd : 1;
      const score = Math.max(0, d) + (1 - facing) * 1.2;
      if (score < bd) { bd = score; best = c; }
    }
    if (best) {
      const item = best.kind === 'tree' ? 'firewood' : 'stones';
      const key = best.kind + ':' + Math.round(best.x * 10) + ',' + Math.round(best.z * 10);
      const cap = best.kind === 'tree' ? 3 : 2;
      if (spotLeft(key, cap) <= 0) return { label: best.kind === 'tree' ? 'Nothing left to gather here' : 'No loose stones left here', kind: 'none' };
      if (bag[item] >= ITEMS[item].max) return { label: ITEMS[item].name + ' · satchel full', kind: 'none' };
      return { label: 'E · Gather ' + ITEMS[item].name.toLowerCase(), short: 'GATHER', kind: 'gather', item, key, cap, from: best.kind };
    }
    // Loose stones on rocky ground, scree, riverbanks and the beach.
    const slope = slopeAt(p.x, p.z);
    const river = riverDistanceAt(p.x, p.z);
    const h = heightAt(p.x, p.z);
    if (slope > 0.38 || (river > 8 && river < 22) || (p.x > 4700 && h > seaLevel) || (isShore(p.x, p.z) && waterAt(p.x, p.z) < h)) {
      const key = 'ground:' + Math.floor(p.x / 14) + ',' + Math.floor(p.z / 14);
      if (spotLeft(key, 2) <= 0 || bag.stones >= ITEMS.stones.max) return null;
      return { label: 'E · Gather stones', short: 'GATHER', kind: 'gather', item: 'stones', key, cap: 2, from: 'ground' };
    }
    return null;
  }

  let action = null, readyAt = 0;
  function interact() {
    if (performance.now() < readyAt || bagOpen) return;
    const p = o.getPlayer();
    action = findAction(p);
    if (!action || action.kind === 'none') { if (action) say(action.label); return; }
    readyAt = performance.now() + 600;
    if (action.kind === 'gather') {
      const n = action.from === 'tree' ? 1 + (rng() < 0.55 ? 1 : 0) : 1 + (rng() < 0.35 ? 1 : 0);
      const got = addItem(action.item, n);
      takeFrom(action.key);
      const from = action.from === 'tree' ? 'from beneath the tree' : action.from === 'rock' ? 'from around the rock' : 'from the ground';
      say(`+${got} ${ITEMS[action.item].name.toLowerCase()} ${from}  ·  ${bag[action.item]} / ${ITEMS[action.item].max}`);
      if (navigator.vibrate) navigator.vibrate(12);
    } else if (action.kind === 'feed') {
      const f = action.fire, now = Date.now();
      f.litUntil = Math.min(now + MAX_BURN, f.litUntil + FEED_BURN);
      bag.firewood--; bagDirty = true;
      say('The fire takes the wood. ' + Math.round(burnLeft(f, now) / MIN) + ' minutes of fuel.');
      setFireLook(f, now); saveFires();
    } else if (action.kind === 'relight') {
      const f = action.fire, now = Date.now();
      f.litUntil = now + 2 * FEED_BURN;
      bag.firewood -= 2; bagDirty = true;
      say('The fire catches again. ' + Math.round(burnLeft(f, now) / MIN) + ' minutes of fuel.');
      setFireLook(f, now); saveFires();
    }
    if (bagOpen) renderBag();
  }

  // ── Fire light ──────────────────────────────────────────────────
  // One point light, always in the scene (so materials never recompile), moved
  // to the nearest burning fire.
  const light = new THREE.PointLight(0xff8a3c, 0, 26, 1.6);
  light.castShadow = false;
  scene.add(light);
  let lightFire = null;

  loadFires();

  // ── Per frame ───────────────────────────────────────────────────
  let promptText = '', promptAt = 0, saveTimer = 0, lookTimer = 0;
  let fireHeat = 0, warmthShown = false;
  const _cam = new THREE.Vector3();
  function update(dt, env) {
    const now = Date.now();
    const p = o.getPlayer();
    if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) toast.classList.remove('show'); }

    // Fires: flames, embers and the shared light.
    lookTimer -= dt;
    const refreshLook = lookTimer <= 0;
    if (refreshLook) lookTimer = 2;
    let nearest = null, nd = 160;
    fireHeat = 0;
    env.camera.getWorldPosition(_cam);
    for (const f of fires) {
      if (refreshLook) setFireLook(f, now);
      const power = firePower(f, now);
      const dist = Math.hypot(f.x - p.x, f.z - p.z);
      if (power > 0) {
        if (dist < nd) { nd = dist; nearest = f; }
        fireHeat = Math.max(fireHeat, power * (1 - smooth(1.4, 7.5, dist)));
      }
      f.coals.material.emissiveIntensity = power > 0 ? 0.6 + 1.4 * power : 0;
      if (power <= 0 || dist > 400) continue;
      f.billboard.rotation.y = Math.atan2(_cam.x - f.x, _cam.z - f.z) - f.rot;
      for (const m of f.flames) { m.material.uniforms.uTime.value = env.elapsed; m.material.uniforms.uPower.value = power; }
      // Underground it is always night as far as the fire is concerned.
      const dark = f.cave ? Math.max(env.night, 1 - f.cave.light) : env.night;
      f.glow.material.uniforms.uPower.value = power * (0.35 + 0.65 * dark);
      f.embers.material.uniforms.uTime.value = env.elapsed; f.embers.material.uniforms.uPower.value = power;
      f.smoke.material.uniforms.uTime.value = env.elapsed; f.smoke.material.uniforms.uPower.value = power;
      // Smoke colour is scene light (tone-mapped like everything else).
      if (f.cave) f.smoke.material.uniforms.uSmoke.value.setRGB(0.2 + 0.25 * power, 0.14 + 0.16 * power, 0.1 + 0.1 * power).convertSRGBToLinear().multiplyScalar(0.6);
      else f.smoke.material.uniforms.uSmoke.value.setScalar(0.04 + 0.2 * env.daylight);
    }
    lightFire = nearest;
    if (nearest) {
      const power = firePower(nearest, now);
      const flicker = 0.82 + 0.1 * Math.sin(env.elapsed * 13.1) + 0.06 * Math.sin(env.elapsed * 23.7 + 1.3) + 0.05 * Math.sin(env.elapsed * 5.3);
      light.position.set(nearest.x, nearest.group.position.y + 0.9, nearest.z);
      const dark = nearest.cave ? Math.max(env.night, 1 - nearest.cave.light) : env.night;
      // Underground the eye has opened up to the dark: the same flames light far more.
      light.intensity = 32 * power * flicker * (0.4 + 0.6 * dark) * (nearest.cave ? 0.4 : 1);
    } else light.intensity = 0;

    // Warmth.
    const ambient = Math.max(0, Math.min(1, 0.3 + 0.75 * env.daylight - 0.3 * env.rain - 0.15 * env.wind - 0.35 * env.altitude - 0.12 * env.mist - 0.15 * (env.winter || 0) - (env.wading ? 0.5 : 0)));
    const target = Math.min(1, ambient + fireHeat * 1.2);
    // Cooling takes a few minutes to bite; a fire warms you within half a minute.
    const tau = target < warmth ? 360 : fireHeat > 0.15 ? 20 : 150;
    warmth += (target - warmth) * Math.min(1, dt / tau);
    const cold = smooth(0.5, 0.12, warmth);
    frost.style.opacity = (cold * 0.95).toFixed(3);
    const showWarmth = warmth < 0.88 || fireHeat > 0.05;
    if (showWarmth !== warmthShown) { warmthEl.style.opacity = showWarmth ? '1' : '0'; warmthShown = showWarmth; }
    if (showWarmth) {
      warmFill.style.width = (warmth * 100).toFixed(1) + '%';
      warmFill.style.background = warmth > 0.55 ? '#d9944f' : warmth > 0.3 ? '#c5c0a8' : '#9fc4dc';
    }

    // Context prompt, refreshed a few times a second.
    if (performance.now() >= promptAt) {
      promptAt = performance.now() + 200;
      action = env.blocked ? null : findAction(p);
      const text = action ? action.label : '';
      if (text !== promptText) {
        promptText = text;
        prompt.textContent = text;
        prompt.classList.toggle('show', !!text);
        o.onAction && o.onAction(action && action.kind !== 'none' ? action.short : null);
      }
    }

    saveTimer -= dt;
    if (saveTimer <= 0) { saveTimer = 5; saveBag(); }
    if (bagDirty) saveBag();

    return {
      cold,
      staminaRegen: 1 - 0.6 * cold,
      shiver: smooth(0.3, 0.05, warmth),
      fireSound: lightFire ? firePower(lightFire, now) * (1 - smooth(2, 26, nd)) : 0
    };
  }

  function smooth(a, b, v) { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); }

  return {
    update, interact, buildCampfire,
    toggleBag() { setBagOpen(!bagOpen); },
    closeBag() { setBagOpen(false); },
    get bagOpen() { return bagOpen; },
    get warmth() { return warmth; },
    get bag() { return bag; },
    get fires() { return fires; },
    setHidden(v) { prompt.style.visibility = toast.style.visibility = v ? 'hidden' : ''; },
    debugGive(k, n) { addItem(k, n); saveBag(); },
    say
  };
}
