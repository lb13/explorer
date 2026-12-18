// Field map for Explorer.
//
// A full-screen map you open to check your bearings and close again (M, or
// the MAP button). It is drawn from the real terrain on first open: land
// colour, hill shading, 10 m contours, the river and sea, forest stands and a
// 1 km grid. Drag to pan, scroll or pinch to zoom.
//
// Long-press anywhere to drop a pin and give it a label; tap a pin to rename
// or delete it. Pins are kept in localStorage (like your position), so they
// survive a refresh, and they also appear on the compass while you walk.

const PINS_KEY = 'explorer.pins.v1';
const WORLD_HALF = 5800;            // playable area: -5800 … 5800 on x and z
const LONG_PRESS_MS = 550;

function loadPins() {
  try {
    const raw = JSON.parse(localStorage.getItem(PINS_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter(p => Number.isFinite(p.x) && Number.isFinite(p.z)).slice(0, 300) : [];
  } catch (e) { return []; }
}
function savePins(pins) {
  try { localStorage.setItem(PINS_KEY, JSON.stringify(pins)); } catch (e) { /* storage full or blocked */ }
}

const CSS = `
#mapview{position:fixed;inset:0;z-index:8;display:none;background:#1b221c;color:#f0ebe0;font:12px system-ui,sans-serif;user-select:none;-webkit-user-select:none}
#mapview.open{display:block}
#mapcanvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:grab}
#mapcanvas.dragging{cursor:grabbing}
#mapbar{position:absolute;left:14px;right:14px;top:12px;display:flex;align-items:center;gap:10px;pointer-events:none}
#mapbar .title{font-size:10px;letter-spacing:.3em;color:#e8e2cc;text-shadow:0 1px 3px #000c;flex:1}
#mapbar button{pointer-events:auto;padding:9px 14px;background:#101b16d8;color:#f3edda;border:1px solid #ffffff44;font-size:10px;letter-spacing:.1em}
#maphint{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);font-size:11px;background:#0e1612c8;border:1px solid #ffffff22;border-radius:20px;padding:8px 14px;white-space:nowrap;pointer-events:none}
#mapstatus{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);font-size:11px;letter-spacing:.2em;color:#cfd6bf;pointer-events:none}
#pineditor{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:none;flex-direction:column;gap:10px;min-width:260px;padding:16px;background:#152019f2;border:1px solid #ffffff33;border-radius:14px;box-shadow:0 20px 60px #000b}
#pineditor.open{display:flex}
#pineditor .head{font-size:10px;letter-spacing:.25em;color:#b9c4a8}
#pineditor input{font:14px system-ui;padding:10px 12px;border-radius:10px;border:1px solid #ffffff44;background:#0c130f;color:#f3edda;outline:none;user-select:text;-webkit-user-select:text}
#pineditor .row{display:flex;gap:8px;justify-content:flex-end}
#pineditor button{padding:9px 14px;font-size:10px}
#pineditor button.ghost{background:transparent;color:#e7e2cf;border:1px solid #ffffff44}
#pineditor button.danger{background:#8c3b2e;color:#fbe9e2;margin-right:auto}
.compass-pin{position:absolute;top:2px;width:9px;height:9px;margin-left:-4.5px;transform:rotate(45deg);background:#e07a4f;border:1px solid #fff4;box-shadow:0 0 6px #e07a4f88;pointer-events:none}
.compass-pin-label{position:absolute;top:24px;transform:translateX(-50%);font-size:9px;letter-spacing:.08em;color:#f1d3c3;text-shadow:0 1px 3px #000;white-space:nowrap;pointer-events:none}
`;

/**
 * @param {object} o
 * @param {(x:number,z:number,out:number[])=>void} o.groundColour linear RGB 0..1
 * @param {(x:number,z:number)=>number} o.height
 * @param {(x:number,z:number)=>number} o.riverDistance
 * @param {(x:number,z:number)=>{conifer:number,broadleaf:number}} o.stands
 * @param {number} o.seaLevel
 * @param {()=>{x:number,z:number,yaw:number}} o.getPlayer
 * @param {(open:boolean)=>void} o.onOpenChange
 * @param {()=>{x:number,z:number,name:string,kind:string}[]} [o.places] named places to label
 * @param {()=>{points:number[][],complete:boolean}[]} [o.caves] explored cave passages
 * @param {boolean} o.isMobile
 */
export function createMap(o) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'mapview';
  root.innerHTML = `
    <canvas id="mapcanvas"></canvas>
    <div id="mapbar"><div class="title">FIELD MAP</div><button id="mapcentre">CENTRE ON ME</button><button id="mapclose">CLOSE · M</button></div>
    <div id="mapstatus">SURVEYING THE LAND…</div>
    <div id="maphint">Drag to pan · scroll or pinch to zoom · long-press to drop a pin · tap a pin to edit</div>
    <div id="pineditor"><div class="head">PIN</div><input id="pinlabel" maxlength="40" placeholder="Label (e.g. Camp, Lake view)"><div class="row"><button id="pindelete" class="danger">DELETE</button><button id="pincancel" class="ghost">CANCEL</button><button id="pinsave">SAVE</button></div></div>`;
  document.body.appendChild(root);
  const canvas = root.querySelector('#mapcanvas');
  const g = canvas.getContext('2d');
  const status = root.querySelector('#mapstatus');
  const editor = root.querySelector('#pineditor');
  const labelInput = root.querySelector('#pinlabel');

  let pins = loadPins();
  let isOpen = false;
  let image = null, building = false;
  const view = { cx: 0, cz: 0, scale: 0.2 };   // screen px (CSS) per metre

  // ── Map image ────────────────────────────────────────────────────
  const N = o.isMobile ? 768 : 1024;
  const STEP = (WORLD_HALF * 2) / N;
  function buildImage() {
    if (image || building) return;
    building = true;
    const heights = new Float32Array(N * N);
    const off = document.createElement('canvas');
    off.width = off.height = N;
    const oc = off.getContext('2d');
    const data = oc.createImageData(N, N);
    const col = [0, 0, 0];
    let row = 0;
    const toByte = v => Math.max(0, Math.min(255, Math.round(Math.pow(Math.max(0, v), 1 / 2.2) * 255)));
    // Pass 1: heights (fast), in slices so the page stays responsive.
    const pass1 = () => {
      const end = Math.min(N, row + 96);
      for (; row < end; row++) {
        const z = -WORLD_HALF + (row + 0.5) * STEP;
        for (let c = 0; c < N; c++) heights[row * N + c] = o.height(-WORLD_HALF + (c + 0.5) * STEP, z);
      }
      if (row < N) setTimeout(pass1, 0); else { row = 0; smoothHeights(); setTimeout(pass2, 0); }
    };
    // The land has ~55 m ripples that alias into stripes at map scale, so the
    // shading and contours use a smoothed copy (5-pixel box blur, ~75 m).
    const smoothH = new Float32Array(N * N);
    const smoothHeights = () => {
      const tmp = new Float32Array(N * N), R = 2;
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        let a = 0, n = 0;
        for (let k = -R; k <= R; k++) { const cc = c + k; if (cc >= 0 && cc < N) { a += heights[r * N + cc]; n++; } }
        tmp[r * N + c] = a / n;
      }
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        let a = 0, n = 0;
        for (let k = -R; k <= R; k++) { const rr = r + k; if (rr >= 0 && rr < N) { a += tmp[rr * N + c]; n++; } }
        smoothH[r * N + c] = a / n;
      }
    };
    // Pass 2: colour, shading, water, forest, contours.
    const pass2 = () => {
      const end = Math.min(N, row + 48);
      for (; row < end; row++) {
        const z = -WORLD_HALF + (row + 0.5) * STEP;
        for (let c = 0; c < N; c++) {
          const x = -WORLD_HALF + (c + 0.5) * STEP;
          const i = row * N + c, h = heights[i];
          o.groundColour(x, z, col);
          let r = col[0], gg = col[1], b = col[2];
          // Brighten and lift toward a printed-map palette.
          r = r * 1.25 + 0.03; gg = gg * 1.2 + 0.03; b = b * 1.1 + 0.02;
          const s = o.stands(x, z);
          if (s.conifer > 0.05) { const k = s.conifer * 0.75; r = r * (1 - k) + 0.09 * k; gg = gg * (1 - k) + 0.2 * k; b = b * (1 - k) + 0.12 * k; }
          if (s.broadleaf > 0.05) { const k = s.broadleaf * 0.6; r = r * (1 - k) + 0.18 * k; gg = gg * (1 - k) + 0.3 * k; b = b * (1 - k) + 0.12 * k; }
          // Hill shading, lit from the north-west.
          const hs = smoothH[i];
          const hl = smoothH[i - (c > 0 ? 1 : 0)], hr = smoothH[i + (c < N - 1 ? 1 : 0)];
          const hu = smoothH[i - (row > 0 ? N : 0)], hd = smoothH[i + (row < N - 1 ? N : 0)];
          const dx = (hr - hl) / (2 * STEP), dz = (hd - hu) / (2 * STEP);
          const shade = Math.max(0.72, Math.min(1.22, 1 + (-dx - dz) * 1.3));
          r *= shade; gg *= shade; b *= shade;
          // 10 m contours (every 50 m a little stronger).
          const band = Math.floor(hs / 10);
          if (band !== Math.floor(hr / 10) || band !== Math.floor(hd / 10)) {
            const strong = Math.floor(hs / 50) !== Math.floor(hr / 50) || Math.floor(hs / 50) !== Math.floor(hd / 50);
            const k = strong ? 0.7 : 0.86;
            r *= k; gg *= k; b *= k * 0.95;
          }
          // Water.
          // Only the eastern sea is water; inland hollows below sea level are dry.
          const lakeLevel = o.lakeLevel ? o.lakeLevel(x, z) : null;
          if ((h < o.seaLevel && (o.isSea ? o.isSea(x, z) : x > 4400)) || (lakeLevel !== null && h < lakeLevel)) {
            const depth = Math.max(0, Math.min(1, ((lakeLevel !== null ? lakeLevel : o.seaLevel) - h) / 8));
            r = 0.16 - depth * 0.06; gg = 0.3 - depth * 0.08; b = 0.42 - depth * 0.06;
          } else if (o.riverDistance(x, z) < 9) {
            r = 0.2; gg = 0.36; b = 0.5;
          }
          const p = i * 4;
          data.data[p] = toByte(r); data.data[p + 1] = toByte(gg); data.data[p + 2] = toByte(b); data.data[p + 3] = 255;
        }
      }
      status.textContent = 'SURVEYING THE LAND… ' + Math.round(row / N * 100) + '%';
      if (row < N) { setTimeout(pass2, 0); return; }
      oc.putImageData(data, 0, 0);
      image = off;
      building = false;
      status.style.display = 'none';
      draw();
    };
    pass1();
  }

  // ── Coordinates ─────────────────────────────────────────────────
  let cssW = 1, cssH = 1, dpr = 1;
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cssW = root.clientWidth || window.innerWidth;
    cssH = root.clientHeight || window.innerHeight;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  const toScreen = (x, z) => [cssW / 2 + (x - view.cx) * view.scale, cssH / 2 + (z - view.cz) * view.scale];
  const toWorld = (sx, sy) => [view.cx + (sx - cssW / 2) / view.scale, view.cz + (sy - cssH / 2) / view.scale];
  const minScale = () => Math.min(cssW, cssH) / (WORLD_HALF * 2.1);
  const clampView = () => {
    view.scale = Math.max(minScale(), Math.min(6, view.scale));
    view.cx = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, view.cx));
    view.cz = Math.max(-WORLD_HALF, Math.min(WORLD_HALF, view.cz));
  };

  // ── Drawing ─────────────────────────────────────────────────────
  function draw() {
    if (!isOpen) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#1b221c';
    g.fillRect(0, 0, cssW, cssH);
    if (image) {
      const [x0, y0] = toScreen(-WORLD_HALF, -WORLD_HALF);
      const size = WORLD_HALF * 2 * view.scale;
      g.imageSmoothingEnabled = view.scale < 0.6;
      g.drawImage(image, x0, y0, size, size);
    }
    // 1 km grid with labels.
    g.strokeStyle = 'rgba(255,255,240,0.13)';
    g.lineWidth = 1;
    g.fillStyle = 'rgba(240,235,215,0.55)';
    g.font = '9px system-ui';
    for (let k = -5; k <= 5; k++) {
      const [sx] = toScreen(k * 1000, 0), [, sy] = toScreen(0, k * 1000);
      g.beginPath(); g.moveTo(sx, 0); g.lineTo(sx, cssH); g.stroke();
      g.beginPath(); g.moveTo(0, sy); g.lineTo(cssW, sy); g.stroke();
      if (sx > 20 && sx < cssW - 20) g.fillText((k >= 0 ? 'E' : 'W') + Math.abs(k), sx + 3, cssH - 44);
      if (sy > 60 && sy < cssH - 60) g.fillText((k <= 0 ? 'N' : 'S') + Math.abs(k), 6, sy - 3);
    }
    // Cave passages you have walked: dashed, as they run under the hills.
    if (o.caves) {
      g.save();
      g.lineCap = 'round'; g.lineJoin = 'round';
      for (const c of o.caves()) {
        g.beginPath();
        c.points.forEach(([px, pz], k) => { const [sx, sy] = toScreen(px, pz); k ? g.lineTo(sx, sy) : g.moveTo(sx, sy); });
        g.setLineDash([]); g.lineWidth = 4; g.strokeStyle = 'rgba(20,16,12,0.55)'; g.stroke();
        g.setLineDash([5, 4]); g.lineWidth = 2; g.strokeStyle = 'rgba(236,214,170,0.95)'; g.stroke();
        if (c.complete) {
          const [ex, ey] = toScreen(...c.points[c.points.length - 1]);
          g.setLineDash([]); g.fillStyle = 'rgba(236,214,170,0.95)';
          g.beginPath(); g.arc(ex, ey, 3, 0, Math.PI * 2); g.fill();
        }
      }
      g.restore();
    }
    // Named places you have found.
    if (o.places) {
      g.textBaseline = 'middle';
      for (const p of o.places()) {
        const [sx, sy] = toScreen(p.x, p.z);
        if (sx < -80 || sy < -20 || sx > cssW + 80 || sy > cssH + 20) continue;
        g.fillStyle = 'rgba(20,18,12,0.85)';
        g.beginPath();
        if (p.kind === 'peak') { g.moveTo(sx, sy - 6); g.lineTo(sx + 6, sy + 4); g.lineTo(sx - 6, sy + 4); g.closePath(); }
        else g.arc(sx, sy, 3.5, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = p.kind === 'lake' ? '#dceaf2' : '#f2ead2';
        g.beginPath();
        if (p.kind === 'peak') { g.moveTo(sx, sy - 4); g.lineTo(sx + 4, sy + 3); g.lineTo(sx - 4, sy + 3); g.closePath(); }
        else g.arc(sx, sy, 2, 0, Math.PI * 2);
        g.fill();
        g.font = 'italic 12px Georgia, serif';
        g.lineWidth = 3; g.strokeStyle = 'rgba(20,24,18,0.75)';
        g.strokeText(p.name, sx + 8, sy);
        g.fillText(p.name, sx + 8, sy);
      }
    }
    // Pins.
    g.font = '600 11px system-ui';
    g.textBaseline = 'middle';
    for (const p of pins) {
      const [sx, sy] = toScreen(p.x, p.z);
      if (sx < -40 || sy < -40 || sx > cssW + 40 || sy > cssH + 40) continue;
      g.fillStyle = '#e07a4f';
      g.strokeStyle = '#2a120a';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(sx, sy);
      g.bezierCurveTo(sx - 9, sy - 11, sx - 7, sy - 22, sx, sy - 22);
      g.bezierCurveTo(sx + 7, sy - 22, sx + 9, sy - 11, sx, sy);
      g.fill(); g.stroke();
      g.fillStyle = '#fff4ec';
      g.beginPath(); g.arc(sx, sy - 15, 2.8, 0, Math.PI * 2); g.fill();
      if (p.label) {
        const w = g.measureText(p.label).width;
        g.fillStyle = 'rgba(16,24,20,0.82)';
        g.fillRect(sx + 9, sy - 23, w + 10, 16);
        g.fillStyle = '#f6eadf';
        g.fillText(p.label, sx + 14, sy - 15);
      }
    }
    // Player.
    const pl = o.getPlayer();
    const [px, py] = toScreen(pl.x, pl.z);
    const fx = -Math.sin(pl.yaw), fz = -Math.cos(pl.yaw);
    const ang = Math.atan2(fz, fx);
    g.save();
    g.translate(px, py); g.rotate(ang);
    g.fillStyle = '#fbf6e4'; g.strokeStyle = '#1b1f1a'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(13, 0); g.lineTo(-8, -8); g.lineTo(-4, 0); g.lineTo(-8, 8); g.closePath();
    g.stroke(); g.fill();
    g.restore();
    // Scale bar.
    const target = 120 / view.scale;
    const nice = [50, 100, 200, 250, 500, 1000, 2000, 5000].find(v => v >= target * 0.6) || 5000;
    const bw = nice * view.scale;
    g.fillStyle = 'rgba(16,24,20,0.75)';
    g.fillRect(14, cssH - 66, bw + 16, 26);
    g.strokeStyle = '#f0ebe0'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(22, cssH - 48); g.lineTo(22 + bw, cssH - 48); g.stroke();
    g.fillStyle = '#f0ebe0'; g.font = '9px system-ui'; g.textBaseline = 'alphabetic';
    g.fillText(nice >= 1000 ? (nice / 1000) + ' km' : nice + ' m', 22, cssH - 53);
    // North arrow.
    g.fillStyle = '#f0ebe0'; g.font = '600 11px system-ui';
    g.fillText('N', cssW - 26, 70);
    g.beginPath(); g.moveTo(cssW - 22, 74); g.lineTo(cssW - 27, 88); g.lineTo(cssW - 17, 88); g.closePath(); g.fill();
  }

  // ── Pin editing ─────────────────────────────────────────────────
  let editing = null;   // { pin, isNew }
  function openEditor(pin, isNew) {
    editing = { pin, isNew };
    labelInput.value = pin.label || '';
    root.querySelector('#pindelete').style.display = isNew ? 'none' : '';
    root.querySelector('.head').textContent = isNew ? 'NEW PIN' : 'EDIT PIN';
    editor.classList.add('open');
    setTimeout(() => labelInput.focus(), 30);
    draw();
  }
  function closeEditor(save) {
    if (!editing) return;
    const { pin, isNew } = editing;
    if (save) {
      pin.label = labelInput.value.trim().slice(0, 40);
      if (isNew) pins.push(pin);
      savePins(pins);
    }
    editing = null;
    editor.classList.remove('open');
    labelInput.blur();
    draw();
  }
  root.querySelector('#pinsave').addEventListener('click', () => closeEditor(true));
  root.querySelector('#pincancel').addEventListener('click', () => closeEditor(false));
  root.querySelector('#pindelete').addEventListener('click', () => {
    if (!editing) return;
    pins = pins.filter(p => p !== editing.pin);
    savePins(pins);
    editing = null;
    editor.classList.remove('open');
    draw();
  });
  labelInput.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') closeEditor(true);
    if (e.key === 'Escape') closeEditor(false);
  });

  // ── Pointer input: pan, pinch, long-press, tap ──────────────────
  const pointers = new Map();
  let press = null;       // { id, x, y, t, timer, moved }
  let pinch = null;       // { dist, scale, cx, cz }
  const pinAt = (sx, sy) => {
    let best = null, bd = 22;
    for (const p of pins) {
      const [px, py] = toScreen(p.x, p.z);
      const d = Math.hypot(px - sx, py - 12 - sy);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  };
  function dropPin(sx, sy) {
    const [wx, wz] = toWorld(sx, sy);
    if (Math.abs(wx) > WORLD_HALF || Math.abs(wz) > WORLD_HALF) return;
    if (navigator.vibrate) navigator.vibrate(18);
    const pin = { id: Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), x: Math.round(wx), z: Math.round(wz), label: '', t: Date.now() };
    openEditor(pin, true);
  }
  canvas.addEventListener('pointerdown', e => {
    if (editing) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (pointers.size === 1) {
      press = { id: e.pointerId, x: e.offsetX, y: e.offsetY, t: performance.now(), moved: false };
      press.timer = setTimeout(() => {
        if (!press || press.moved) return;
        const { x, y } = press;
        press = null;
        dropPin(x, y);
      }, LONG_PRESS_MS);
    } else if (pointers.size === 2) {
      if (press) { clearTimeout(press.timer); press = null; }
      const [a, b] = [...pointers.values()];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const [wx, wz] = toWorld(mx, my);
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale: view.scale, wx, wz };
    }
  });
  canvas.addEventListener('pointermove', e => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.offsetX, y: e.offsetY };
    pointers.set(e.pointerId, cur);
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      view.scale = pinch.scale * d / Math.max(1, pinch.dist);
      clampView();
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      view.cx = pinch.wx - (mx - cssW / 2) / view.scale;
      view.cz = pinch.wz - (my - cssH / 2) / view.scale;
      clampView(); draw();
      return;
    }
    if (press && press.id === e.pointerId && Math.hypot(cur.x - press.x, cur.y - press.y) > 8) {
      press.moved = true; clearTimeout(press.timer);
    }
    if (pointers.size === 1 && (!press || press.moved)) {
      view.cx -= (cur.x - prev.x) / view.scale;
      view.cz -= (cur.y - prev.y) / view.scale;
      canvas.classList.add('dragging');
      clampView(); draw();
    }
  });
  const endPointer = e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    canvas.classList.remove('dragging');
    if (pointers.size < 2) pinch = null;
    if (press && press.id === e.pointerId) {
      clearTimeout(press.timer);
      const held = performance.now() - press.t;
      if (!press.moved && held >= LONG_PRESS_MS) dropPin(press.x, press.y);   // a busy frame delayed the timer
      else if (!press.moved) { const p = pinAt(press.x, press.y); if (p) openEditor(p, false); }
      press = null;
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const [wx, wz] = toWorld(e.offsetX, e.offsetY);
    view.scale *= Math.exp(-e.deltaY * 0.0015);
    clampView();
    view.cx = wx - (e.offsetX - cssW / 2) / view.scale;
    view.cz = wz - (e.offsetY - cssH / 2) / view.scale;
    clampView(); draw();
  }, { passive: false });

  function centreOnPlayer() {
    const pl = o.getPlayer();
    view.cx = pl.x; view.cz = pl.z;
    clampView(); draw();
  }
  root.querySelector('#mapcentre').addEventListener('click', centreOnPlayer);
  root.querySelector('#mapclose').addEventListener('click', () => close());

  // ── Open / close ────────────────────────────────────────────────
  let firstOpen = true;
  function open() {
    if (isOpen) return;
    isOpen = true;
    root.classList.add('open');
    resize();
    if (firstOpen) { view.scale = Math.min(cssW, cssH) / 2600; firstOpen = false; }
    centreOnPlayer();
    buildImage();
    o.onOpenChange && o.onOpenChange(true);
  }
  function close() {
    if (!isOpen) return;
    if (editing) closeEditor(false);
    isOpen = false;
    root.classList.remove('open');
    o.onOpenChange && o.onOpenChange(false);
  }
  window.addEventListener('resize', () => { if (isOpen) { resize(); clampView(); draw(); } });

  // ── Compass markers ─────────────────────────────────────────────
  // Pins within 3 km appear on the compass tape; the nearest ahead is labelled.
  let compassEls = [];
  function updateCompass(compass, x, z, headingDeg, pxPerDeg) {
    const halfWidth = compass.clientWidth / 2;
    const near = [];
    for (const p of pins) {
      const dx = p.x - x, dz = p.z - z, dist = Math.hypot(dx, dz);
      if (dist > 3000 || dist < 4) continue;
      const bearing = Math.atan2(dx, -dz) * 180 / Math.PI;
      const rel = ((bearing - headingDeg + 540) % 360) - 180;
      const off = rel * pxPerDeg;
      if (Math.abs(off) > halfWidth - 6) continue;
      near.push({ p, off, dist, rel });
    }
    while (compassEls.length < near.length) {
      const d = document.createElement('div'); d.className = 'compass-pin';
      const l = document.createElement('div'); l.className = 'compass-pin-label';
      compass.appendChild(d); compass.appendChild(l);
      compassEls.push([d, l]);
    }
    const focus = near.reduce((best, n) => (!best || Math.abs(n.rel) < Math.abs(best.rel)) ? n : best, null);
    compassEls.forEach(([d, l], i) => {
      const n = near[i];
      if (!n) { d.style.display = l.style.display = 'none'; return; }
      d.style.display = '';
      d.style.left = (halfWidth + n.off) + 'px';
      const show = n === focus && Math.abs(n.rel) < 12;
      l.style.display = show ? '' : 'none';
      if (show) {
        l.style.left = (halfWidth + n.off) + 'px';
        const dist = n.dist >= 1000 ? (n.dist / 1000).toFixed(1) + ' km' : Math.round(n.dist / 10) * 10 + ' m';
        l.textContent = (n.p.label ? n.p.label + ' · ' : '') + dist;
      }
    });
  }

  return {
    open, close,
    toggle() { isOpen ? close() : open(); },
    get isOpen() { return isOpen; },
    get editing() { return !!editing; },
    get pins() { return pins; },
    redraw: draw,
    updateCompass
  };
}
