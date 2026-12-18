// Procedural ambient audio for Explorer, all Web Audio (plus an optional
// recorded campfire crackle, see sounds/README.md).
//
// Layers: wind (low roar + gusts + high-ground whistle), leaf rustle in
// woodland, river rush, sea surf on a wave cycle, birdsong by day (a dawn
// chorus near sunrise), rain and leaf drips, crickets and the odd owl at
// night, lake-shore waves, frogs and a diver calling at dusk. Everything
// goes through a gentle compressor so the mix sits at a normal listening
// level. (Footsteps were removed: synthesised steps kept
// sounding like hand-claps.)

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
  let ctx = null, master = null, ambience = null;
  let started = false, muted = false, unlockedSession = false;
  const MASTER_LEVEL = 1.0;

  // Continuous layers
  let windLow, windLowFilter, windHigh, windHighFilter, rustle, rustleFilter;
  let river, riverFilter, babble, sea, seaFilter, surfHiss, crickets, rainHiss, rainBody;
  let fireRoar, fireRoarFilter, fireHiss, fireFlutter = 0.5;
  // An optional recorded crackle for campfires (see sounds/README.md). If the
  // file is not there, the fire keeps its synthesized roar only.
  const FIRE_SAMPLE_URL = 'sounds/fire-crackle.mp3';
  let fireSample = null;
  let dripTimer = 0;

  // Modulation state
  let gust = 0.4, gustTarget = 0.4, gustTimer = 0;
  let wavePhase = rand() * 10;
  let birdTimer = 1.5, owlTimer = 20;
  let lapTimer = 1, frogTimer = 3, diverTimer = 40, lapBuffer = null;
  let caveWet = null, caveTone = null, caveDripTimer = 1;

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
      const pink = noiseBuffer(ctx, 6, 'pink');
      const brown = noiseBuffer(ctx, 6, 'brown');
      const white = noiseBuffer(ctx, 3, 'white');
      lapBuffer = brown;
      // Caves: everything also feeds a long, dark echo, mixed in by depth.
      {
        const len = Math.floor(ctx.sampleRate * 2.6);
        const ir = ctx.createBuffer(2, len, ctx.sampleRate);
        for (let ch = 0; ch < 2; ch++) {
          const d = ir.getChannelData(ch);
          for (let i = 0; i < len; i++) {
            const t = i / ctx.sampleRate;
            d[i] = (rand() * 2 - 1) * Math.exp(-t * 2.6) * (t < 0.012 ? t / 0.012 : 1);
          }
          // A few distinct early reflections off near walls.
          for (const at of [0.023, 0.041, 0.067, 0.093]) { const k = Math.floor(at * ctx.sampleRate) + ch * 37; d[k] += 0.6; }
        }
        const conv = ctx.createConvolver();
        conv.buffer = ir;
        const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 3200;
        caveWet = ctx.createGain(); caveWet.gain.value = 0;
        ambience.connect(conv); conv.connect(tone); tone.connect(caveWet); caveWet.connect(master);
        // Room tone: the low hum of still air underground.
        ({ gain: caveTone } = loop(brown, [{ type: 'lowpass', frequency: 160, Q: 0.5 }], master));
      }

      ({ gain: windLow, filters: [windLowFilter] } = loop(brown, [{ type: 'lowpass', frequency: 420, Q: 0.4 }], ambience));
      ({ gain: windHigh, filters: [windHighFilter] } = loop(pink, [{ type: 'bandpass', frequency: 900, Q: 2.2 }], ambience));
      ({ gain: rustle, filters: [rustleFilter] } = loop(pink, [{ type: 'highpass', frequency: 2200, Q: 0.5 }, { type: 'lowpass', frequency: 7500, Q: 0.4 }], ambience));
      ({ gain: river, filters: [riverFilter] } = loop(pink, [{ type: 'lowpass', frequency: 1300, Q: 0.3 }, { type: 'highpass', frequency: 120, Q: 0.5 }], ambience));
      ({ gain: babble } = loop(white, [{ type: 'bandpass', frequency: 2600, Q: 1.4 }], ambience));
      ({ gain: sea, filters: [seaFilter] } = loop(brown, [{ type: 'lowpass', frequency: 500, Q: 0.5 }], ambience));
      ({ gain: surfHiss } = loop(white, [{ type: 'highpass', frequency: 3000, Q: 0.4 }], ambience));
      // Campfire: a soft, breathy roar and a faint hiss. No crackle transients on
      // purpose: sharp clicks read as clapping, as the footsteps did.
      ({ gain: fireRoar, filters: [fireRoarFilter] } = loop(brown, [{ type: 'lowpass', frequency: 380, Q: 0.5 }], ambience));
      ({ gain: fireHiss } = loop(pink, [{ type: 'bandpass', frequency: 1700, Q: 0.6 }, { type: 'lowpass', frequency: 3200, Q: 0.4 }], ambience));
      fetch(FIRE_SAMPLE_URL).then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error('no fire sample')))
        .then(data => new Promise((resolve, reject) => ctx.decodeAudioData(data, resolve, reject)))
        .then(buffer => {
          const src = ctx.createBufferSource();
          src.buffer = buffer; src.loop = true;
          const g = ctx.createGain(); g.gain.value = 0;
          src.connect(g); g.connect(ambience);
          src.start(0, rand() * buffer.duration);
          fireSample = g;
        })
        .catch(() => { /* no recording: synthesized fire only */ });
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
    // (The pure-tone wood-pigeon coo, birdSongs[3], is not used: it read as a
    // synthetic 'bloop' rather than a bird.)
    const song = birdSongs[[0, 1, 2, 4][Math.floor(rand() * 4)]];
    song(dest, ctx.currentTime + 0.02, k);
  }

  // A single heavy drop on a leaf or puddle near the listener.
  // A single drop on a leaf: a tiny burst of filtered noise (no pitch, so it
  // never sounds like a chime).
  // A drop falling into a pool somewhere in the dark.
  function playPlink(level) {
    const dest = voice(range(-0.9, 0.9), range(0.5, 1));
    const t = ctx.currentTime + 0.02, f = range(900, 2200);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f * 1.5, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.012);
    o.frequency.exponentialRampToValueAtTime(f * 1.25, t + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + 0.13);
  }

  function playDrip(level) {
    const dest = voice(range(-0.8, 0.8), 1);
    const len = Math.floor(ctx.sampleRate * 0.025);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (rand() * 2 - 1) * Math.min(1, i / 40) * Math.pow(1 - i / len, 3);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = range(2500, 5000); f.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.value = level * 0.6;
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(ctx.currentTime + 0.01);
  }

  // A small wave folding onto a lake shore: a soft low slosh.
  function playLap(level) {
    const dest = voice(range(-0.6, 0.6), 0.5);
    const t = ctx.currentTime + 0.02, dur = range(0.5, 1.1);
    const src = ctx.createBufferSource();
    src.buffer = lapBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(range(350, 520), t);
    lp.frequency.linearRampToValueAtTime(range(900, 1400), t + dur * 0.3);
    lp.frequency.linearRampToValueAtTime(300, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(lp); lp.connect(g); g.connect(dest);
    src.start(t, rand() * 4); src.stop(t + dur + 0.05);
  }

  // Frogs: a short burst of rasping pulses, sometimes answered.
  function playFrog(level) {
    const dest = voice(range(-0.9, 0.9), range(0.25, 0.7));
    const t0 = ctx.currentTime + 0.05, f = range(110, 220), pulses = 2 + Math.floor(rand() * 4), rate = range(5, 8);
    for (let k = 0; k < pulses; k++) {
      const t = t0 + k / rate, dur = range(0.07, 0.12);
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 1.06, t);
      osc.frequency.linearRampToValueAtTime(f * 0.94, t + dur);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.Q.value = 4; bp.frequency.value = f * range(4, 6);
      // Amplitude rattle inside each croak.
      const am = ctx.createGain(); am.gain.value = 0.5;
      const rattle = ctx.createOscillator(); rattle.type = 'square'; rattle.frequency.value = range(38, 60);
      const depth = ctx.createGain(); depth.gain.value = 0.5;
      rattle.connect(depth); depth.connect(am.gain);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(level, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(bp); bp.connect(am); am.connect(g); g.connect(dest);
      osc.start(t); rattle.start(t); osc.stop(t + dur + 0.02); rattle.stop(t + dur + 0.02);
    }
  }

  // A diver's wail carrying across still water at dusk: a long, rising,
  // slightly wavering tone from far away.
  function playDiver() {
    const dest = voice(range(-0.9, 0.9), 0.12);
    const t0 = ctx.currentTime + 0.1, f = range(560, 640);
    const notes = rand() < 0.5 ? [[0, 1.3, 1, 1.5]] : [[0, 1.1, 1, 1.5], [1.25, 1.6, 1.5, 1.32]];
    for (const [at, dur, a, b] of notes) {
      const t = t0 + at;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * a * 0.97, t);
      osc.frequency.exponentialRampToValueAtTime(f * b, t + dur * 0.35);
      osc.frequency.setValueAtTime(f * b, t + dur * 0.8);
      osc.frequency.exponentialRampToValueAtTime(f * b * 0.93, t + dur);
      const vib = ctx.createOscillator(); vib.frequency.value = range(5, 6.5);
      const vibDepth = ctx.createGain(); vibDepth.gain.value = f * 0.012;
      vib.connect(vibDepth); vibDepth.connect(osc.frequency);
      const harm = ctx.createOscillator(); harm.type = 'sine';
      harm.frequency.setValueAtTime(f * a * 0.97 * 2, t);
      harm.frequency.exponentialRampToValueAtTime(f * b * 2, t + dur * 0.35);
      const hg = ctx.createGain(); hg.gain.value = 0.12;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.25);
      g.gain.setValueAtTime(0.09, t + dur * 0.75);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); harm.connect(hg); hg.connect(g); g.connect(dest);
      for (const n of [osc, vib, harm]) { n.start(t); n.stop(t + dur + 0.05); }
    }
  }

  // Tawny-owl-like hoots: breath (band-passed noise) shaped into soft hoots,
  // not a pure tone.
  function playOwl() {
    const dest = voice(range(-0.8, 0.8), 0.35);
    const t0 = ctx.currentTime + 0.05, f = range(330, 390);
    const hoot = (t, dur, level) => {
      const len = Math.floor(ctx.sampleRate * (dur + 0.05));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = rand() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.Q.value = 9;
      bp.frequency.setValueAtTime(f * 0.94, t);
      bp.frequency.linearRampToValueAtTime(f, t + dur * 0.3);
      bp.frequency.linearRampToValueAtTime(f * 0.9, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(level, t + dur * 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp); bp.connect(g); g.connect(dest);
      src.start(t); src.stop(t + dur + 0.05);
    };
    hoot(t0, 0.45, 0.5);
    hoot(t0 + 0.9, 0.7, 0.45);
    if (rand() < 0.5) hoot(t0 + 1.75, 0.5, 0.35);
  }


  // ── Animal calls placed in the world (wildlife.js decides when) ──
  // distance01: 0 close … 1 at the edge of hearing; pan −1 … 1.
  function harsh(dest, t, dur, f0, fPeak, f1, level, formant, q, rough) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(fPeak, t + dur * 0.3);
    osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
    // Roughness: a fast tremolo on the amplitude.
    const am = ctx.createGain(); am.gain.value = 1 - rough * 0.5;
    const lfo = ctx.createOscillator(); lfo.frequency.value = range(24, 38);
    const lfoDepth = ctx.createGain(); lfoDepth.gain.value = rough * 0.5;
    lfo.connect(lfoDepth); lfoDepth.connect(am.gain);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = formant; bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + Math.min(0.25, dur * 0.2));
    g.gain.setValueAtTime(level * 0.85, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(am); am.connect(bp); bp.connect(g); g.connect(dest);
    for (const n of [osc, lfo]) { n.start(t); n.stop(t + dur + 0.05); }
  }
  const CALLS = {
    // A red-deer stag roaring in the rut: a few deep, rasping bellows.
    roar(dest, k) {
      let t = ctx.currentTime + 0.1;
      const n = 2 + Math.floor(rand() * 3), f = range(95, 125);
      for (let i = 0; i < n; i++) {
        const dur = range(1.1, 2.2);
        harsh(dest, t, dur, f * 0.8, f * 1.25, f * 0.7, 0.5 * k, 420, 1.4, 0.8);
        harsh(dest, t, dur, f * 1.6, f * 2.5, f * 1.4, 0.18 * k, 900, 2.5, 0.9);
        t += dur + range(0.5, 1.4);
      }
    },
    // A vixen's scream on a winter night: short, harsh and unsettling.
    vixen(dest, k) {
      let t = ctx.currentTime + 0.1;
      const n = 1 + Math.floor(rand() * 3);
      for (let i = 0; i < n; i++) {
        const dur = range(0.6, 1.1), f = range(700, 900);
        harsh(dest, t, dur, f, f * 1.35, f * 0.72, 0.32 * k, 1500, 1.8, 0.6);
        t += dur + range(1.2, 3);
      }
    },
    // A skein of geese: many nasal honks, overlapping.
    geese(dest, k) {
      const t0 = ctx.currentTime + 0.1, n = 10 + Math.floor(rand() * 12);
      for (let i = 0; i < n; i++) {
        const t = t0 + rand() * 5, f = range(330, 470), dur = range(0.12, 0.22);
        const o = ctx.createOscillator(); o.type = 'square';
        o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.86, t + dur);
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 2;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.12 * k, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(bp); bp.connect(g); g.connect(dest);
        o.start(t); o.stop(t + dur + 0.03);
      }
    },
    // A buzzard's mewing "pee-yaa", high and drawn out, falling at the end.
    buzzard(dest, k) {
      let t = ctx.currentTime + 0.1;
      const n = 1 + Math.floor(rand() * 2);
      for (let i = 0; i < n; i++) {
        const dur = range(0.8, 1.2), f = range(1500, 1800);
        const o = ctx.createOscillator(); o.type = 'triangle';
        o.frequency.setValueAtTime(f * 0.92, t);
        o.frequency.linearRampToValueAtTime(f, t + dur * 0.2);
        o.frequency.exponentialRampToValueAtTime(f * 0.62, t + dur);
        const vib = ctx.createOscillator(); vib.frequency.value = 22;
        const vg = ctx.createGain(); vg.gain.value = f * 0.025;
        vib.connect(vg); vg.connect(o.frequency);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.07 * k, t + 0.08);
        g.gain.setValueAtTime(0.07 * k, t + dur * 0.6);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(dest);
        o.start(t); o.stop(t + dur + 0.05); vib.start(t); vib.stop(t + dur + 0.05);
        t += dur + range(0.6, 1.5);
      }
    },
    // Small birds bursting out of the grass: a whirr of wings and thin calls.
    flush(dest, k) {
      const t0 = ctx.currentTime + 0.02;
      const len = Math.floor(ctx.sampleRate * 0.9);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const tt = i / ctx.sampleRate;
        d[i] = (rand() * 2 - 1) * Math.exp(-tt * 4) * (0.6 + 0.4 * Math.sin(tt * 2 * Math.PI * 23));
      }
      const src = ctx.createBufferSource(); src.buffer = buf;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.7;
      const g = ctx.createGain(); g.gain.value = 0.22 * k;
      src.connect(bp); bp.connect(g); g.connect(dest); src.start(t0);
      const n = 3 + Math.floor(rand() * 5);
      for (let i = 0; i < n; i++) {
        const t = t0 + rand() * 1.4, f = range(4800, 6400), dur = range(0.05, 0.09);
        const o = ctx.createOscillator(); o.type = 'sine';
        o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.15, t + dur);
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.0001, t);
        cg.gain.exponentialRampToValueAtTime(0.035 * k, t + 0.01);
        cg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(cg); cg.connect(dest); o.start(t); o.stop(t + dur + 0.02);
      }
    },
    // Thousands of starlings turning together: a soft rushing roar of wings.
    murmur(dest, k) {
      const t = ctx.currentTime + 0.05, dur = 2.6;
      const len = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { last = (last + 0.25 * (rand() * 2 - 1)) / 1.25; d[i] = last * 2.5; }
      const src = ctx.createBufferSource(); src.buffer = buf;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.3 * k, t + 0.9);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(lp); lp.connect(g); g.connect(dest); src.start(t); src.stop(t + dur);
    },
    // A wisp: one faint glassy note that swells and dies away.
    wisp(dest, k) {
      const t = ctx.currentTime + 0.05, dur = range(1.6, 2.6);
      const f = [1568, 1760, 2093, 2349, 2637][Math.floor(rand() * 5)];
      for (const [m, a] of [[1, 0.03], [2.01, 0.008]]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * m;
        o.frequency.linearRampToValueAtTime(f * m * 1.012, t + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(a * k, t + dur * 0.4);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
      }
    },
    // The ring taking you: a rising shimmer of bell-like notes over a low hum.
    chime(dest, k) {
      const t0 = ctx.currentTime + 0.05;
      const scale = [523, 659, 784, 988, 1175, 1319, 1568, 1976, 2349, 2637];
      for (let i = 0; i < 16; i++) {
        const t = t0 + i * 0.13 + rand() * 0.05, f = scale[Math.min(scale.length - 1, Math.floor(i * 0.6 + rand() * 3))];
        const dur = 2.2 + rand() * 1.5;
        for (const [m, a] of [[1, 0.05], [2.76, 0.012], [5.4, 0.005]]) {
          const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * m;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(a * k, t + 0.008);
          g.gain.exponentialRampToValueAtTime(0.0001, t + dur / m);
          o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
        }
      }
      const hum = ctx.createOscillator(); hum.type = 'triangle'; hum.frequency.setValueAtTime(65, t0);
      hum.frequency.exponentialRampToValueAtTime(131, t0 + 3.2);
      const hg = ctx.createGain();
      hg.gain.setValueAtTime(0.0001, t0);
      hg.gain.exponentialRampToValueAtTime(0.12 * k, t0 + 1.8);
      hg.gain.exponentialRampToValueAtTime(0.0001, t0 + 4.5);
      hum.connect(hg); hg.connect(dest); hum.start(t0); hum.stop(t0 + 4.6);
    }
  };
  function call(name, distance01, pan) {
    if (!started || !ctx || ctx.state !== 'running' || !CALLS[name]) return;
    const d = Math.min(1, Math.max(0, distance01));
    CALLS[name](voice(Math.max(-1, Math.min(1, pan)), 1 - d * 0.9), 0.15 + 0.85 * (1 - d) * (1 - d));
  }

  // A colossal footfall a long way off: more felt than heard. level 0–1.
  function thud(level, pan = 0) {
    if (!started || !ctx || ctx.state !== 'running' || level < 0.003) return;
    const t = ctx.currentTime + 0.02;
    const dest = voice(Math.max(-1, Math.min(1, pan)) * 0.6, 0.05);
    const out = ctx.createGain(); out.gain.value = Math.min(1, level); out.connect(dest);
    for (const [f0, f1, a, dur] of [[38, 24, 0.9, 1.9], [74, 48, 0.45, 1.1], [112, 70, 0.18, 0.6]]) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(a, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
    }
    // The ground giving: a low rumble of noise that rolls on after the blow.
    const len = Math.floor(ctx.sampleRate * 2.6);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (rand() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    const src = ctx.createBufferSource(); src.buffer = buf;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 140;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.7, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.5);
    src.connect(lp); lp.connect(g); g.connect(out); src.start(t); src.stop(t + 2.6);
  }

  // ── Per-frame update ─────────────────────────────────────────────
  /**
   * @param {object} o
   * @param {number} o.dt
   * @param {number} o.daylight 0–1
   * @param {number} [o.dawn] 0–1, peaks around sunrise (dawn chorus)
   * @param {number} [o.river] 0–1 closeness to the river (and how loud it is)
   * @param {number} [o.rapids] 0–1 white water nearby: brighter, more babble
   * @param {number} [o.coast] 0–1 closeness to the sea
   * @param {number} [o.nearWater] legacy: used for river if river not given
   * @param {number} [o.trees] 0–1 woodland cover around the player
   * @param {number} o.altitude 0–1
   * @param {number} [o.rain] 0–1 rain intensity
   * @param {number} [o.wind] 0–1 weather wind (0.33 is a normal breeze)
   * @param {number} [o.fire] 0–1 loudness of the nearest campfire
   * @param {number} [o.lake] 0–1 closeness to a lake shore
   * @param {number} [o.wetland] 0–1 marshy ground around the player
   * @param {number} [o.season] 0–1 how warm the time of year is (frogs)
   * @param {number} [o.cave] 0–1 how far into a cave you are
   * @param {number} [o.hush] 0–1 birds, insects and frogs fall silent (something vast is near)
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
    const cave = clamp01(o.cave ?? 0);
    // Underground the outside fades to a murmur.
    const outside = 1 - 0.9 * cave;
    const rainAmt = (o.rain ?? 0) * outside;
    const weatherWind = (o.wind ?? 0.33) * outside;
    const still = 1 - clamp01(o.hush ?? 0);

    // Gusts: a slow random walk the wind and leaves both follow.
    gustTimer -= dt;
    if (gustTimer <= 0) {
      gustTarget = rand() < 0.25 ? range(0.75, 1) : range(0.15, 0.55);
      gustTimer = range(2.5, 7);
    }
    gust += (gustTarget - gust) * Math.min(1, dt * 0.6);

    const exposure = (0.55 + altitude * 0.9) * (0.35 + 2.0 * weatherWind) * outside;
    windLow.gain.setTargetAtTime((0.11 + 0.2 * gust) * exposure * (1 - trees * 0.35), now, 0.4);
    windLowFilter.frequency.setTargetAtTime(260 + gust * 380 + altitude * 200, now, 0.6);
    windHigh.gain.setTargetAtTime(0.05 * outside * clamp01(altitude * 1.6 - 0.35) * (0.3 + gust), now, 0.5);
    windHighFilter.frequency.setTargetAtTime(700 + gust * 700 + altitude * 300, now, 0.8);
    rustle.gain.setTargetAtTime(0.07 * outside * trees * (0.25 + gust * gust * 1.4) * (0.4 + 1.8 * weatherWind), now, 0.3);
    rainHiss.gain.setTargetAtTime(0.11 * rainAmt * (0.7 + 0.3 * gust), now, 0.6);
    rainBody.gain.setTargetAtTime(0.2 * rainAmt * (0.6 + 0.6 * trees), now, 0.6);
    dripTimer -= dt;
    if (rainAmt > 0.05 && dripTimer <= 0) {
      playDrip((0.05 + 0.08 * rand()) * (0.5 + trees));
      dripTimer = range(0.05, 0.5) / (rainAmt * (0.5 + trees));
    }
    rustleFilter.frequency.setTargetAtTime(1800 + gust * 1200, now, 0.5);

    const fireNear = clamp01(o.fire ?? 0);
    fireFlutter += (rand() - fireFlutter) * Math.min(1, dt * 3);
    fireRoar.gain.setTargetAtTime(0.32 * fireNear * (0.7 + 0.5 * fireFlutter), now, 0.15);
    fireRoarFilter.frequency.setTargetAtTime(260 + 220 * fireFlutter, now, 0.2);
    fireHiss.gain.setTargetAtTime(0.022 * fireNear * (0.5 + fireFlutter), now, 0.2);
    if (fireSample) {
      // With a real crackle, the synthesized roar steps back to a low bed.
      fireSample.gain.setTargetAtTime(0.9 * fireNear, now, 0.2);
      fireRoar.gain.setTargetAtTime(0.12 * fireNear, now, 0.15);
      fireHiss.gain.setTargetAtTime(0, now, 0.2);
    }

    river.gain.setTargetAtTime(0.42 * riverNear * riverNear * outside, now, 0.5);
    const rapids = clamp01(o.rapids ?? 0) * outside;
    riverFilter.frequency.setTargetAtTime(700 + riverNear * 1300 + rapids * 1800, now, 0.5);
    babble.gain.setTargetAtTime((0.06 * Math.pow(riverNear, 3) + 0.12 * rapids) * (0.6 + 0.4 * Math.sin(now * 2.3) * Math.sin(now * 0.7)), now, 0.08);

    // Surf: each wave builds, breaks and drains over about nine seconds.
    wavePhase += dt / range(8.5, 9.5);
    const w = wavePhase % 1;
    const swell = w < 0.55 ? Math.pow(w / 0.55, 2) : Math.exp(-(w - 0.55) * 7);
    sea.gain.setTargetAtTime(coastNear * outside * (0.12 + 0.5 * swell), now, 0.25);
    seaFilter.frequency.setTargetAtTime(280 + 900 * swell, now, 0.25);
    surfHiss.gain.setTargetAtTime(coastNear * outside * 0.06 * Math.max(0, swell - 0.4), now, 0.2);

    // Caves: echo, room tone and drips.
    caveWet.gain.setTargetAtTime(0.55 * cave, now, 0.6);
    caveTone.gain.setTargetAtTime(0.07 * cave, now, 0.8);
    caveDripTimer -= dt;
    if (cave > 0.25 && caveDripTimer <= 0) {
      if (rand() < 0.6) playPlink(range(0.03, 0.09) * cave); else playDrip(range(0.05, 0.12) * cave);
      caveDripTimer = range(0.5, 3.5);
    }

    // Insects at night, quieter on high, open or cold ground.
    const cricketLevel = still * outside * night * (1 - altitude * 0.8) * (1 - coastNear * 0.6) * (1 - rainAmt) * (1 - 0.5 * weatherWind) * 0.022;
    const chirpOn = (Math.sin(now * 2 * Math.PI * 1.6) > 0.15) && (Math.sin(now * 0.31) > -0.6);
    crickets.gain.setTargetAtTime(chirpOn ? cricketLevel : 0, now, 0.02);

    // Birdsong: by day, busiest at dawn, sparse over open sea or high peaks.
    const habitat = outside * clamp01(0.35 + trees * 0.8) * (1 - coastNear * 0.5) * (1 - clamp01(altitude * 1.4 - 0.6));
    birdTimer -= dt;
    if (birdTimer <= 0) {
      const activity = still * clamp01(daylight * 1.2) * habitat * (1 + dawn * 1.5) * (1 - 0.9 * rainAmt) * (1 - 0.4 * clamp01(weatherWind * 1.5 - 0.6));
      if (activity > 0.05 && rand() < Math.min(0.95, activity)) playBird(0.55 + 0.45 * rand());
      birdTimer = range(0.8, 3.5) / Math.max(0.35, activity * 1.4);
    }
    // Lakes: small waves on the shore (bigger in wind), frogs on warm
    // evenings in wet places, and now and then a diver calling at dusk.
    const lakeNear = clamp01(o.lake ?? 0) * outside, wetland = clamp01(o.wetland ?? 0) * outside, season = clamp01(o.season ?? 0.6);
    lapTimer -= dt;
    if (lakeNear > 0.05 && lapTimer <= 0) {
      playLap(0.16 * lakeNear * (0.6 + 1.2 * weatherWind));
      lapTimer = range(0.6, 2.4) / (0.6 + weatherWind);
    }
    const evening = clamp01(1 - daylight * 2.2);
    const frogHabitat = Math.max(wetland, lakeNear) * season * (1 - altitude) * (1 - 0.7 * clamp01(weatherWind * 1.6 - 0.5));
    frogTimer -= dt;
    if (frogTimer <= 0) {
      const activity = still * frogHabitat * (0.25 + 0.75 * evening) * (1 - 0.5 * rainAmt);
      if (activity > 0.08 && rand() < activity) playFrog(0.05 + 0.07 * rand());
      frogTimer = range(0.4, 3) / Math.max(0.3, activity * 2);
    }
    diverTimer -= dt;
    if (diverTimer <= 0) {
      if (still > 0.5 && lakeNear > 0.25 && evening > 0.4 && weatherWind < 0.55 && rand() < 0.5) playDiver();
      diverTimer = range(45, 160);
    }

    if (night > 0.6) {
      owlTimer -= dt;
      if (owlTimer <= 0) {
        if (trees > 0.25 && cave < 0.5 && rand() < 0.6 * still) playOwl();
        owlTimer = range(25, 70);
      }
    }
  }

  function setMuted(m) {
    muted = !!m;
    if (master) master.gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL, ctx.currentTime, 0.15);
  }

  return {
    resume, update, setMuted, ensure, call, thud,
    get state() { return ctx ? ctx.state : 'none'; }
  };
}
