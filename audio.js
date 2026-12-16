// Procedural ambient audio for Explorer — no external sound files required.
// Uses Web Audio API: wind, water, distant birds, and surface-aware footsteps.

export function createAudioSystem() {
  let ctx = null;
  let master = null;
  let windGain = null, waterGain = null, birdGain = null, stepGain = null;
  let windFilter = null, waterFilter = null;
  let started = false;
  let lastStep = 0;
  let birdTimer = 0;

  function ensure() {
    if (ctx) return true;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = 0.55;
      master.connect(ctx.destination);

      // Wind: filtered noise with slow LFO
      const windBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const windData = windBuf.getChannelData(0);
      for (let i = 0; i < windData.length; i++) windData[i] = Math.random() * 2 - 1;
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = windBuf;
      windSrc.loop = true;
      windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 280;
      windFilter.Q.value = 0.6;
      windGain = ctx.createGain();
      windGain.gain.value = 0.0;
      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSrc.start();

      // Water: higher, softer noise
      const waterBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const waterData = waterBuf.getChannelData(0);
      for (let i = 0; i < waterData.length; i++) waterData[i] = Math.random() * 2 - 1;
      const waterSrc = ctx.createBufferSource();
      waterSrc.buffer = waterBuf;
      waterSrc.loop = true;
      waterFilter = ctx.createBiquadFilter();
      waterFilter.type = 'lowpass';
      waterFilter.frequency.value = 900;
      waterGain = ctx.createGain();
      waterGain.gain.value = 0.0;
      waterSrc.connect(waterFilter);
      waterFilter.connect(waterGain);
      waterGain.connect(master);
      waterSrc.start();

      birdGain = ctx.createGain();
      birdGain.gain.value = 0.22;
      birdGain.connect(master);

      stepGain = ctx.createGain();
      stepGain.gain.value = 0.35;
      stepGain.connect(master);

      started = true;
      return true;
    } catch (e) {
      console.warn('Audio unavailable', e);
      return false;
    }
  }

  function resume() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  // Simple chirp for distant birds
  function playBirdChirp() {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const f = 1800 + Math.random() * 2200;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * (0.6 + Math.random() * 0.5), t + 0.12 + Math.random() * 0.15);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.04 + Math.random() * 0.05, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18 + Math.random() * 0.2);
    osc.connect(g);
    g.connect(birdGain);
    osc.start(t);
    osc.stop(t + 0.45);
  }

  function playFootstep(surface, sprinting) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.08, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * (1 - i / nd.length);
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const g = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';

    if (surface === 'water') {
      filter.frequency.value = 600;
      osc.frequency.value = 90;
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    } else if (surface === 'sand') {
      filter.frequency.value = 850;
      osc.frequency.value = 105;
      g.gain.setValueAtTime(sprinting ? 0.095 : 0.06, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    } else if (surface === 'rock') {
      filter.frequency.value = 1400;
      osc.frequency.value = 140;
      g.gain.setValueAtTime(sprinting ? 0.12 : 0.07, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    } else {
      // grass / soft earth
      filter.frequency.value = 400;
      osc.frequency.value = 70;
      g.gain.setValueAtTime(sprinting ? 0.09 : 0.05, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    }

    osc.type = 'triangle';
    osc.connect(filter);
    noise.connect(filter);
    filter.connect(g);
    g.connect(stepGain);
    osc.start(t);
    noise.start(t);
    osc.stop(t + 0.15);
    noise.stop(t + 0.1);
  }

  /**
   * Call each frame.
   * @param {object} opts
   * @param {number} opts.dt
   * @param {number} opts.daylight 0–1
   * @param {number} opts.nearWater 0–1 proximity to river/coast
   * @param {number} opts.altitude normalised height influence on wind
   * @param {boolean} opts.moving
   * @param {boolean} opts.sprinting
   * @param {string} opts.surface 'grass'|'rock'|'water'|'sand'
   * @param {number} opts.speed 0–1 movement intensity
   */
  function update(opts) {
    if (!started || !ctx) return;
    if (ctx.state === 'suspended') return;

    const { dt, daylight = 0.6, nearWater = 0, altitude = 0.3, moving = false, sprinting = false, surface = 'grass', speed = 0 } = opts;

    // Wind stronger at night and on high ground
    const windTarget = 0.04 + altitude * 0.08 + (1 - daylight) * 0.03;
    windGain.gain.setTargetAtTime(windTarget, ctx.currentTime, 0.8);
    windFilter.frequency.setTargetAtTime(220 + altitude * 180 + Math.sin(performance.now() * 0.0003) * 40, ctx.currentTime, 1.2);

    // Water louder when near river or coast
    const waterTarget = nearWater * 0.14;
    waterGain.gain.setTargetAtTime(waterTarget, ctx.currentTime, 0.5);

    // Occasional bird chirps (more by day)
    birdTimer -= dt;
    if (birdTimer <= 0 && daylight > 0.15) {
      if (Math.random() < 0.55) playBirdChirp();
      birdTimer = 2.5 + Math.random() * 6 - daylight * 1.5;
    }

    // Footsteps
    if (moving && speed > 0.08) {
      const interval = sprinting ? 0.28 : 0.48;
      lastStep += dt;
      if (lastStep >= interval) {
        playFootstep(surface, sprinting);
        lastStep = 0;
      }
    } else {
      lastStep = Math.min(lastStep, 0.2);
    }
  }

  function setMuted(muted) {
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.55, ctx ? ctx.currentTime : 0, 0.15);
  }

  return { resume, update, setMuted, ensure };
}
