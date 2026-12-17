// Procedural ambient audio for Explorer: no sound files, all Web Audio.
//
// Layers: wind (low roar + gusts + high-ground whistle), leaf rustle in
// woodland, river rush, sea surf on a wave cycle, birdsong by day (a dawn
// chorus near sunrise), crickets and the odd owl at night, surface-aware
// footsteps and landing thuds. Everything goes through a gentle compressor so
// the mix sits at a normal listening level.

function makeRandom(seed) {
  // Own generator: the page replaces Math.random with a seeded sequence for
  // world generation, and audio must not depend on (or disturb) it.
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const rand = makeRandom((Date.now() ^ 0x9e3779b9) >>> 0);
const range = (a, b) => a + (b - a) * rand();
const clamp01 = v => Math.max(0, Math.min(1, v));

function noiseBuffer(ctx, seconds, colour) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buffer.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < length; i++) {
      const w = rand() * 2 - 1;
      if (colour === 'pink') {
        // Paul Kellet's pink-noise filter.
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      } else if (colour === 'brown') {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    // Cross-fade the loop point so the loop has no click.
    const fade = Math.min(2048, length >> 3);
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      d[i] = d[i] * t + d[length - fade + i] * (1 - t);
    }
  }
  return buffer;
}

// A short silent WAV, played once through an <audio> element. On iOS this
// moves the page into the "playback" audio session, so Web Audio is heard
// even when the ring/silent switch is set to silent.
function silentWavUrl() {
  const rate = 8000, samples = 800;
  const buf = new ArrayBuffer(44 + samples * 2);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true);
  v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, samples * 2, true);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

export function createAudioSystem() {
  let ctx = null, master = null, ambience = null, effects = null;
  let started = false, muted = false, unlockedSession = false;
  const MASTER_LEVEL = 1.0;

  // Continuous layers
  let windLow, windLowFilter, windHigh, windHighFilter, rustle, rustleFilter;
  let river, riverFilter, babble, sea, seaFilter, surfHiss, crickets, rainHiss, rainBody;
  let dripTimer = 0;

  // Modulation state
  let gust = 0.4, gustTarget = 0.4, gustTimer = 0;
  let wavePhase = rand() * 10;
  let birdTimer = 1.5, owlTimer = 20, landingArmed = true;

  function loop(buffer, filterSetup, destGain) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = 0;
    src.playbackRate.value = range(0.97, 1.03);
    let node = src;
    const filters = [];
    for (const f of filterSetup) {
      const b = ctx.createBiquadFilter();
      b.type = f.type; b.frequency.value = f.frequency; b.Q.value = f.Q ?? 0.7;
      node.connect(b); node = b; filters.push(b);
    }
    const g = ctx.createGain();
    g.gain.value = 0;
    node.connect(g);
    g.connect(destGain);
    src.start(0, rand() * buffer.duration);
    return { gain: g, filters };
  }

  function ensure() {
    if (ctx) return true;
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return false;
      ctx = new Ctor({ latencyHint: 'playback' });

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 3.5;
      comp.attack.value = 0.01; comp.release.value = 0.25;
      master = ctx.createGain();
      master.gain.value = muted ? 0 : MASTER_LEVEL;
      master.connect(comp);
      comp.connect(ctx.destination);
      ambience = ctx.createGain(); ambience.gain.value = 1; ambience.connect(master);
      // Footsteps and landings: kept well under the ambience, with the top end
      // rolled off so no step has a hard, clap-like edge.
      const fxTone = ctx.createBiquadFilter();
      fxTone.type = 'lowpass'; fxTone.frequency.value = 2600; fxTone.Q.value = 0.5;
      fxTone.connect(master);
      effects = ctx.createGain(); effects.gain.value = 0.32; effects.connect(fxTone);

      const pink = noiseBuffer(ctx, 6, 'pink');
      const brown = noiseBuffer(ctx, 6, 'brown');
      const white = noiseBuffer(ctx, 3, 'white');

      ({ gain: windLow, filters: [windLowFilter] } = loop(brown, [{ type: 'lowpass', frequency: 420, Q: 0.4 }], ambience));
      ({ gain: windHigh, filters: [windHighFilter] } = loop(pink, [{ type: 'bandpass', frequency: 900, Q: 2.2 }], ambience));
      ({ gain: rustle, filters: [rustleFilter] } = loop(pink, [{ type: 'highpass', frequency: 2200, Q: 0.5 }, { type: 'lowpass', frequency: 7500, Q: 0.4 }], ambience));
      ({ gain: river, filters: [riverFilter] } = loop(pink, [{ type: 'lowpass', frequency: 1300, Q: 0.3 }, { type: 'highpass', frequency: 120, Q: 0.5 }], ambience));
      ({ gain: babble } = loop(white, [{ type: 'bandpass', frequency: 2600, Q: 1.4 }], ambience));
      ({ gain: sea, filters: [seaFilter] } = loop(brown, [{ type: 'lowpass', frequency: 500, Q: 0.5 }], ambience));
      ({ gain: surfHiss } = loop(white, [{ type: 'highpass', frequency: 3000, Q: 0.4 }], ambience));
      // Rain: a bright hiss of distant drops plus a softer, fuller body.
      ({ gain: rainHiss } = loop(white, [{ type: 'highpass', frequency: 1800, Q: 0.4 }, { type: 'lowpass', frequency: 9000, Q: 0.4 }], ambience));
      ({ gain: rainBody } = loop(pink, [{ type: 'bandpass', frequency: 800, Q: 0.5 }], ambience));

      // Crickets: a 4.4 kHz tone chopped by a fast square LFO, gated slowly
      // from update() into chirp trains.
      const carrier = ctx.createOscillator();
      carrier.frequency.value = 4400;
      const chop = ctx.createGain(); chop.gain.value = 0;
      const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 31;
      const lfoDepth = ctx.createGain(); lfoDepth.gain.value = 0.5;
      lfo.connect(lfoDepth); lfoDepth.connect(chop.gain);
      const cricketOffset = ctx.createConstantSource ? ctx.createConstantSource() : null;
      if (cricketOffset) { cricketOffset.offset.value = 0.5; cricketOffset.connect(chop.gain); cricketOffset.start(); }
      crickets = ctx.createGain(); crickets.gain.value = 0;
      const cricketPan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      carrier.connect(chop);
      if (cricketPan) { cricketPan.pan.value = -0.3; chop.connect(crickets); crickets.connect(cricketPan); cricketPan.connect(ambience); }
      else { chop.connect(crickets); crickets.connect(ambience); }
      carrier.start(); lfo.start();

      started = true;
      return true;
    } catch (e) {
      console.warn('Audio unavailable', e);
      ctx = null;
      return false;
    }
  }

  function unlockSession() {
    if (unlockedSession) return;
    unlockedSession = true;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* not supported */ }
    try {
      const el = new Audio(silentWavUrl());
      el.setAttribute('playsinline', '');
      el.volume = 0.01;
      const p = el.play();
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* not supported */ }
  }

  // Must be called from a user gesture (click / tap / key).
  function resume() {
    unlockSession();
    if (!ensure()) return;
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  }

  // ── One-shot voices ──────────────────────────────────────────────
  function voice(pan, distanceDamp) {
    const g = ctx.createGain();
    let out = g;
    if (distanceDamp < 1) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2500 + 9000 * distanceDamp;
      out.connect(lp); out = lp;
    }
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      out.connect(p); out = p;
    }
    out.connect(ambience);
    return g;
  }

  function note(dest, t, f0, f1, dur, level, type = 'sine') {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + Math.min(0.015, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.02);
  }

  const birdSongs = [
    // Warbler-like trill: a fast run of short notes.
    (d, t, k) => {
      const base = range(3200, 4600), n = 6 + Math.floor(rand() * 8), dir = rand() < 0.5 ? -1 : 1;
      for (let i = 0; i < n; i++) {
        const f = base * (1 + dir * i * 0.025);
        note(d, t + i * 0.065, f * 1.12, f * 0.88, 0.05, 0.16 * k);
      }
    },
    // Two-note "tea-cher" call, repeated.
    (d, t, k) => {
      const hi = range(4200, 5200), lo = hi * range(0.68, 0.78), reps = 2 + Math.floor(rand() * 3);
      for (let i = 0; i < reps; i++) {
        note(d, t + i * 0.34, hi, hi * 0.97, 0.11, 0.2 * k);
        note(d, t + i * 0.34 + 0.15, lo, lo * 1.02, 0.13, 0.17 * k);
      }
    },
    // Thrush-like phrase: varied sweeps with gaps, often repeated.
    (d, t, k) => {
      const parts = 3 + Math.floor(rand() * 3);
      let time = t;
      for (let i = 0; i < parts; i++) {
        const a = range(1800, 4200), b = a * range(0.6, 1.5), dur = range(0.07, 0.22);
        note(d, time, a, b, dur, 0.17 * k);
        if (rand() < 0.4) note(d, time + dur + 0.03, b, a, dur * 0.7, 0.13 * k);
        time += dur + range(0.06, 0.18);
      }
    },
    // Wood-pigeon-like coo, low and soft.
    (d, t, k) => {
      const f = range(420, 560);
      const pattern = [0.38, 0.6, 0.3, 0.3, 0.55];
      let time = t;
      for (const dur of pattern) {
        note(d, time, f * 0.92, f * 1.04, dur, 0.22 * k, 'triangle');
        time += dur + 0.12;
      }
    },
    // Single sharp "chip" calls.
    (d, t, k) => {
      const f = range(5000, 6500), n = 2 + Math.floor(rand() * 4);
      for (let i = 0; i < n; i++) note(d, t + i * range(0.25, 0.5), f, f * 0.7, 0.035, 0.14 * k);
    }
  ];

  function playBird(level) {
    const distance = rand();                       // 0 near … 1 far
    const k = level * (1 - distance * 0.75);
    const dest = voice(range(-0.9, 0.9), 1 - distance * 0.7);
    const song = rand() < 0.12 ? birdSongs[3] : birdSongs[[0, 1, 2, 4][Math.floor(rand() * 4)]];
    song(dest, ctx.currentTime + 0.02, k);
  }

  // A single heavy drop on a leaf or puddle near the listener.
  function playDrip(level) {
    const dest = voice(range(-0.8, 0.8), 1);
    const t = ctx.currentTime + 0.01, f = range(900, 2600);
    note(dest, t, f, f * range(1.3, 1.9), range(0.02, 0.05), level);
  }

  function playOwl() {
    const dest = voice(range(-0.8, 0.8), 0.35);
    const t = ctx.currentTime + 0.05, f = range(340, 400);
    note(dest, t, f, f * 0.96, 0.32, 0.22, 'triangle');
    note(dest, t + 0.75, f * 1.02, f * 0.92, 0.55, 0.2, 'triangle');
    if (rand() < 0.6) note(dest, t + 1.45, f, f * 0.9, 0.42, 0.16, 'triangle');
  }

  // Soft-edged noise for footsteps: a short fade-in (no hard transient) and,
  // optionally, sparse grains spread through it so it crunches rather than
  // slapping.
  function softNoise(dest, t, dur, attack, grains, filters, level, pan) {
    const len = Math.floor(ctx.sampleRate * dur);
    const a = Math.max(1, Math.floor(ctx.sampleRate * attack));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.min(1, i / a) * Math.pow(1 - i / len, 1.6);
      let v = (rand() * 2 - 1) * (1 - grains);
      if (grains > 0 && rand() < 0.012) v += (rand() * 2 - 1) * 2.2 * grains;   // twig / leaf crackle
      d[i] = v * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    let node = src;
    for (const [type, freq, Q] of filters) {
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = Q;
      node.connect(f); node = f;
    }
    const g = ctx.createGain();
    g.gain.value = level;
    node.connect(g);
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner(); p.pan.value = pan;
      g.connect(p); p.connect(dest);
    } else g.connect(dest);
    src.start(t);
  }

  function softThump(dest, t, freq, dur, level) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.7, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.02);
  }

  let footSide = 1;
  function playFootstep(surface, intensity) {
    const t = ctx.currentTime + 0.005;
    footSide = -footSide;
    const pan = footSide * 0.12;
    const k = (0.7 + intensity * 0.45) * range(0.75, 1.1);     // step-to-step variation
    const v = range(0.85, 1.15);
    if (surface === 'water') {
      softNoise(effects, t, 0.28, 0.02, 0, [['lowpass', 1100 * v, 0.7], ['highpass', 180, 0.5]], 0.55 * k, pan);
      softNoise(effects, t + 0.05, 0.18, 0.015, 0.4, [['bandpass', 1600 * v, 0.9]], 0.18 * k, pan);
      softThump(effects, t, 80, 0.14, 0.18 * k);
    } else if (surface === 'sand') {
      softNoise(effects, t, 0.2, 0.025, 0.15, [['lowpass', 1300 * v, 0.6], ['highpass', 250, 0.5]], 0.4 * k, pan);
      softThump(effects, t, 70, 0.1, 0.16 * k);
    } else if (surface === 'rock') {
      softNoise(effects, t, 0.09, 0.006, 0.3, [['bandpass', 1500 * v, 0.9]], 0.3 * k, pan);
      softThump(effects, t, 110, 0.08, 0.2 * k);
    } else {
      // Grass and soil: a soft heel thud, then a muted crunch rolling off.
      softThump(effects, t, 62, 0.12, 0.24 * k);
      softNoise(effects, t + 0.02, 0.24, 0.035, 0.45, [['lowpass', 1900 * v, 0.6], ['highpass', 260, 0.5]], 0.36 * k, pan);
    }
  }

  function playLanding(surface, strength) {
    const t = ctx.currentTime;
    softThump(effects, t, 60, 0.2, 0.45 * strength);
    softNoise(effects, t + 0.01, 0.3, 0.03, 0.4, [['lowpass', surface === 'water' ? 1000 : 1400, 0.6], ['highpass', 200, 0.5]], 0.5 * strength, 0);
  }

  // ── Per-frame update ─────────────────────────────────────────────
  /**
   * @param {object} o
   * @param {number} o.dt
   * @param {number} o.daylight 0–1
   * @param {number} [o.dawn] 0–1, peaks around sunrise (dawn chorus)
   * @param {number} [o.river] 0–1 closeness to the river
   * @param {number} [o.coast] 0–1 closeness to the sea
   * @param {number} [o.nearWater] legacy: used for river if river not given
   * @param {number} [o.trees] 0–1 woodland cover around the player
   * @param {number} o.altitude 0–1
   * @param {boolean} o.moving
   * @param {boolean} o.sprinting
   * @param {string} o.surface 'grass'|'rock'|'water'|'sand'
   * @param {number} [o.groundSpeed] metres per second over the ground
   * @param {number} [o.landed] impact speed this frame, 0 if none
   * @param {boolean} [o.step] a foot touched down this frame
   * @param {number} [o.rain] 0–1 rain intensity
   * @param {number} [o.wind] 0–1 weather wind (0.33 is a normal breeze)
   */
  function update(o) {
    if (!started || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const dt = o.dt || 0.016;
    const daylight = o.daylight ?? 0.6;
    const night = clamp01(1 - daylight * 3);
    const altitude = o.altitude ?? 0.3;
    const riverNear = o.river ?? o.nearWater ?? 0;
    const coastNear = o.coast ?? 0;
    const trees = o.trees ?? 0.3;
    const dawn = o.dawn ?? 0;
    const rainAmt = o.rain ?? 0;
    const weatherWind = o.wind ?? 0.33;
    const surface = o.surface || 'grass';

    // Gusts: a slow random walk the wind and leaves both follow.
    gustTimer -= dt;
    if (gustTimer <= 0) {
      gustTarget = rand() < 0.25 ? range(0.75, 1) : range(0.15, 0.55);
      gustTimer = range(2.5, 7);
    }
    gust += (gustTarget - gust) * Math.min(1, dt * 0.6);

    const exposure = (0.55 + altitude * 0.9) * (0.35 + 2.0 * weatherWind);
    windLow.gain.setTargetAtTime((0.11 + 0.2 * gust) * exposure * (1 - trees * 0.35), now, 0.4);
    windLowFilter.frequency.setTargetAtTime(260 + gust * 380 + altitude * 200, now, 0.6);
    windHigh.gain.setTargetAtTime(0.05 * clamp01(altitude * 1.6 - 0.35) * (0.3 + gust), now, 0.5);
    windHighFilter.frequency.setTargetAtTime(700 + gust * 700 + altitude * 300, now, 0.8);
    rustle.gain.setTargetAtTime(0.07 * trees * (0.25 + gust * gust * 1.4) * (0.4 + 1.8 * weatherWind), now, 0.3);
    rainHiss.gain.setTargetAtTime(0.11 * rainAmt * (0.7 + 0.3 * gust), now, 0.6);
    rainBody.gain.setTargetAtTime(0.2 * rainAmt * (0.6 + 0.6 * trees), now, 0.6);
    dripTimer -= dt;
    if (rainAmt > 0.05 && dripTimer <= 0) {
      playDrip((0.05 + 0.08 * rand()) * (0.5 + trees));
      dripTimer = range(0.05, 0.5) / (rainAmt * (0.5 + trees));
    }
    rustleFilter.frequency.setTargetAtTime(1800 + gust * 1200, now, 0.5);

    river.gain.setTargetAtTime(0.42 * riverNear * riverNear, now, 0.5);
    riverFilter.frequency.setTargetAtTime(700 + riverNear * 1300, now, 0.5);
    babble.gain.setTargetAtTime(0.06 * Math.pow(riverNear, 3) * (0.6 + 0.4 * Math.sin(now * 2.3) * Math.sin(now * 0.7)), now, 0.08);

    // Surf: each wave builds, breaks and drains over about nine seconds.
    wavePhase += dt / range(8.5, 9.5);
    const w = wavePhase % 1;
    const swell = w < 0.55 ? Math.pow(w / 0.55, 2) : Math.exp(-(w - 0.55) * 7);
    sea.gain.setTargetAtTime(coastNear * (0.12 + 0.5 * swell), now, 0.25);
    seaFilter.frequency.setTargetAtTime(280 + 900 * swell, now, 0.25);
    surfHiss.gain.setTargetAtTime(coastNear * 0.06 * Math.max(0, swell - 0.4), now, 0.2);

    // Insects at night, quieter on high, open or cold ground.
    const cricketLevel = night * (1 - altitude * 0.8) * (1 - coastNear * 0.6) * (1 - rainAmt) * (1 - 0.5 * weatherWind) * 0.022;
    const chirpOn = (Math.sin(now * 2 * Math.PI * 1.6) > 0.15) && (Math.sin(now * 0.31) > -0.6);
    crickets.gain.setTargetAtTime(chirpOn ? cricketLevel : 0, now, 0.02);

    // Birdsong: by day, busiest at dawn, sparse over open sea or high peaks.
    const habitat = clamp01(0.35 + trees * 0.8) * (1 - coastNear * 0.5) * (1 - clamp01(altitude * 1.4 - 0.6));
    birdTimer -= dt;
    if (birdTimer <= 0) {
      const activity = clamp01(daylight * 1.2) * habitat * (1 + dawn * 1.5) * (1 - 0.9 * rainAmt) * (1 - 0.4 * clamp01(weatherWind * 1.5 - 0.6));
      if (activity > 0.05 && rand() < Math.min(0.95, activity)) playBird(0.55 + 0.45 * rand());
      birdTimer = range(0.8, 3.5) / Math.max(0.35, activity * 1.4);
    }
    if (night > 0.6) {
      owlTimer -= dt;
      if (owlTimer <= 0) {
        if (trees > 0.25 && rand() < 0.6) playOwl();
        owlTimer = range(25, 70);
      }
    }

    // Footsteps: the game sends a step event in time with the head-bob.
    if (o.step) playFootstep(surface, o.sprinting ? 0.75 : 0.45);

    if (o.landed > 4 && landingArmed) {
      playLanding(surface, clamp01((o.landed - 3) / 8));
      landingArmed = false;
    } else if (!o.landed) landingArmed = true;
  }

  function setMuted(m) {
    muted = !!m;
    if (master) master.gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL, ctx.currentTime, 0.15);
  }

  return {
    resume, update, setMuted, ensure,
    get state() { return ctx ? ctx.state : 'none'; },
    // For testing from the console (?debug): play one footstep now.
    debugFootstep(surface = 'grass', sprinting = false) { if (ctx && ctx.state === 'running') playFootstep(surface, sprinting ? 0.75 : 0.45); }
  };
}
