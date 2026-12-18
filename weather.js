// Weather for Explorer.
//
// Weather follows the real clock, like the sun: time is cut into 45-minute
// spells and each spell's weather comes from a hash of its number, so everyone
// sees the same sky at the same moment and a reload does not reroll it. Spells
// blend into each other over the last quarter hour, so rain arrives under
// thickening cloud rather than switching on.
//
// Rain or snow: each spell also has a freezing level, low in a cold winter
// spell and high in summer. Above it rain falls as snow (sleet near it), and
// snow that falls below the season's snowline lies there for a while, the
// fresh snowline creeping back up the hills as it melts over the next hours.
// That too comes from the clock, so everyone sees the same snow.
//
// Add ?weather=rain (clear, fair, cloudy, overcast, drizzle, rain, mist, snow)
// to the URL to pin one for testing.

export const WEATHER_TYPES = {
  clear:    { label: 'CLEAR',    cover: 0.06, rain: 0,    mist: 0,    wind: 0.25 },
  fair:     { label: 'FAIR',     cover: 0.3,  rain: 0,    mist: 0,    wind: 0.35 },
  cloudy:   { label: 'CLOUDY',   cover: 0.62, rain: 0,    mist: 0.08, wind: 0.5 },
  overcast: { label: 'OVERCAST', cover: 0.92, rain: 0,    mist: 0.25, wind: 0.45 },
  drizzle:  { label: 'DRIZZLE',  cover: 0.96, rain: 0.3,  mist: 0.45, wind: 0.35 },
  rain:     { label: 'RAIN',     cover: 1,    rain: 0.85, mist: 0.3,  wind: 0.8 },
  mist:     { label: 'MIST',     cover: 0.45, rain: 0,    mist: 1,    wind: 0.08 },
  // Only when pinned with ?weather=snow: rain with the freezing level on the floor.
  snow:     { label: 'SNOW',     cover: 1,    rain: 0.7,  mist: 0.3,  wind: 0.35 }
};

const SPELL_MINUTES = 45;
const BLEND_MINUTES = 15;

function hash(n) {
  let x = (n | 0) ^ 0x2c1b3c6d;
  x = Math.imul(x ^ (x >>> 16), 0x297a2d39);
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

// Weighted pick, with mist far likelier in the early morning.
function spellType(index) {
  const start = new Date(index * SPELL_MINUTES * 60000);
  const hour = start.getHours();
  const morning = hour >= 4 && hour < 9;
  const weights = [
    ['clear', 24], ['fair', 30], ['cloudy', 18], ['overcast', 11],
    ['drizzle', 6], ['rain', 7], ['mist', morning ? 22 : 3]
  ];
  let total = 0;
  for (const w of weights) total += w[1];
  let r = hash(index) * total;
  for (const w of weights) {
    r -= w[1];
    if (r <= 0) return w[0];
  }
  return 'fair';
}

const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// The summer snowline: above it snow lies all year.
const SUMMER_LINE = 335;

/**
 * @param {object} [o]
 * @param {string} [o.override]  a pinned weather type
 * @param {() => number} [o.snowLine]  the season's snowline in metres
 */
export function createWeather({ override, snowLine = () => SUMMER_LINE } = {}) {
  const pinned = override && WEATHER_TYPES[override] ? override : null;
  const state = {
    cover: 0, rain: 0, mist: 0, wind: 0.3, wetness: 0, name: 'clear', label: 'CLEAR', pinned,
    // Freezing level (m), the share of the precipitation falling as snow where
    // you are, rain and snow amounts there, and how far down fresh snow lies.
    freeze: 400, snowShare: 0, liquid: 0, snow: 0, freshSnowLine: Infinity,
    // From the land around you: cloud base (m), how far you are in hill fog,
    // and the valley mist (0..1) with the height of its top.
    cloudBase: 2000, inCloud: 0, pool: 0, poolTop: 0
  };

  // How cold a spell is: in deep winter the freezing level can fall below the sea.
  function freezeLevel(index, base) {
    const winterness = clamp01((SUMMER_LINE - base) / 150);
    const chill = hash(index * 7 + 3);
    return base + 80 - 330 * winterness * chill * chill * chill;
  }
  // Lowest fresh snow, from the last day or so of spells.
  function freshLine(minutes, base) {
    const index = Math.floor(minutes / SPELL_MINUTES);
    const melt = 9 + 24 * clamp01((base - 112) / 150);   // metres an hour
    let line = Infinity;
    for (let j = index - 40; j <= index; j++) {
      const T = WEATHER_TYPES[spellType(j)];
      if (T.rain < 0.2) continue;
      const fl = freezeLevel(j, base) + 15;
      if (fl >= base) continue;
      const start = j * SPELL_MINUTES, end = start + SPELL_MINUTES;
      // It settles over the spell, then melts back uphill.
      const l = minutes < end ? base + (fl - base) * smooth(0, 1, (minutes - start) / SPELL_MINUTES)
        : fl + melt * (minutes - end) / 60;
      line = Math.min(line, l);
    }
    return line;
  }
  let freshTimer = 0;
  let initialised = false;

  function sample(date) {
    if (pinned) return { ...WEATHER_TYPES[pinned], name: pinned };
    const minutes = date.getTime() / 60000;
    const index = Math.floor(minutes / SPELL_MINUTES);
    const into = minutes - index * SPELL_MINUTES;
    const a = spellType(index), b = spellType(index + 1);
    let t = Math.max(0, (into - (SPELL_MINUTES - BLEND_MINUTES)) / BLEND_MINUTES);
    t = t * t * (3 - 2 * t);
    const A = WEATHER_TYPES[a], B = WEATHER_TYPES[b];
    const mix = k => A[k] + (B[k] - A[k]) * t;
    // Rain waits for the cloud: it fades in late and out early.
    const rainT = a === b ? t : Math.pow(t, B.rain > A.rain ? 2.5 : 0.4);
    return {
      cover: mix('cover'), mist: mix('mist'), wind: mix('wind'),
      rain: A.rain + (B.rain - A.rain) * rainT,
      name: t < 0.5 ? a : b, previousRain: WEATHER_TYPES[spellType(index - 1)].rain
    };
  }

  /**
   * altitude: the height of the viewer, for rain or snow where you are.
   * place (optional): what the land around the viewer is like —
   *   { ground, upland 0..1, lee 0..1, hollow m, floor m, coast 0..1, hour }
   * The spell is the same everywhere; the land shapes what it does locally.
   */
  function update(date, dt, altitude = 0, place = null) {
    const s = sample(date);
    _minutes = date.getTime() / 60000;
    state.cover = s.cover; state.rain = s.rain; state.mist = s.mist; state.name = s.name;
    applyPlace(s, altitude, place, dt);
    const base = snowLine();
    const minutes = date.getTime() / 60000;
    if (pinned) {
      state.freeze = pinned === 'snow' ? -400 : 400;
      state.freshSnowLine = pinned === 'snow' ? -400 : Infinity;
    } else {
      const index = Math.floor(minutes / SPELL_MINUTES);
      const into = (minutes - index * SPELL_MINUTES) / SPELL_MINUTES;
      const a = freezeLevel(index, base), b = freezeLevel(index + 1, base);
      state.freeze = a + (b - a) * smooth(0.67, 1, into);
      if ((freshTimer -= dt) <= 0 || !initialised) { freshTimer = 4; state.freshSnowLine = freshLine(minutes, base); }
    }
    state.snowShare = smooth(state.freeze - 20, state.freeze + 25, altitude);
    state.snow = state.rain * state.snowShare;
    state.liquid = state.rain - state.snow;
    // Gusts on top of the spell's mean wind.
    const t = date.getTime() / 1000;
    state.wind = Math.min(1, s.wind * (0.85 + 0.3 * Math.sin(t * 0.13) * Math.sin(t * 0.047 + 1.3)));
    if (!initialised) {
      state.wetness = Math.max(state.rain, (s.previousRain || 0) * 0.6);
      initialised = true;
    }
    // Ground soaks in a couple of minutes and dries over ten or so.
    if (state.liquid > 0.05) state.wetness = Math.min(1, state.wetness + dt * state.liquid / 90);
    else state.wetness = Math.max(0, state.wetness - dt / 600);

    state.label = state.name === 'rain' && state.rain < 0.5 ? 'LIGHT RAIN' : WEATHER_TYPES[state.name].label;
    if (state.inCloud > 0.5 && state.rain < 0.05) state.label = 'HILL FOG';
    else if (state.name !== 'drizzle' && state.name !== 'rain' && state.rain > 0.12 && state.rain < 0.5) state.label = 'DRIZZLE';
    else if (state.pool > 0.5 && state.name !== 'mist' && state.rain < 0.05) state.label = 'VALLEY MIST';
    if (state.rain > 0.05 && state.snowShare > 0.65) state.label = state.rain < 0.5 ? 'LIGHT SNOW' : 'SNOW';
    else if (state.rain > 0.05 && state.snowShare > 0.25) state.label = 'SLEET';
    return state;
  }

  // ── The land's hand in the weather ─────────────────────────────────
  // Westerly air rises over the high ground and drops its water there: the
  // hills are cloudier and wetter, and the country in their lee drier. Under
  // a low deck the cloud base sits on the tops, so climbing takes you into
  // hill fog. On still, clear nights cold air drains into the valleys and by
  // dawn they are filled with mist, a lid you can climb out of.
  let poolNow = 0, poolFloor = 0, _minutes = 0;
  function applyPlace(s, altitude, p, dt) {
    state.inCloud = 0; state.pool = 0; state.poolTop = 0; state.cloudBase = 2000;
    if (!p) return;
    const { upland = 0, lee = 0, coast = 0 } = p;
    // Cloud piles up on the hills, thins in their lee.
    const c0 = state.cover;
    state.cover = clamp01(c0 + (1 - c0) * c0 * 0.55 * upland - 0.22 * lee * c0 * (1 - smooth(0.85, 1, c0)));
    // Rain is heavier on the windward hills, lighter in the lee; a thick
    // deck over the hills gives orographic drizzle even when the lowlands
    // stay dry.
    let r = state.rain * (1 + 0.45 * upland) * (1 - 0.4 * lee);
    r = Math.max(r, 0.3 * upland * smooth(0.82, 0.97, state.cover) * (1 - lee));
    state.rain = Math.min(1, r);
    // Cloud base: high for fair-weather cumulus, down on the tops under a
    // grey deck, lower still in rain.
    const base = 900 - 600 * smooth(0.45, 0.95, state.cover) - 140 * smooth(0.2, 0.8, state.rain);
    state.cloudBase = base;
    state.inCloud = smooth(base - 50, base + 25, altitude) * smooth(0.55, 0.85, state.cover);
    // Sea fret drifts a little way inland when the air is misty anyway.
    state.mist = Math.max(state.mist * (1 + 0.5 * coast), state.inCloud * 0.95);
    state.mist = Math.min(1, state.mist);
    // Valley mist: needs a still night under a clear sky behind it, peaks
    // around dawn and burns off by mid-morning.
    const hour = p.hour ?? 12;
    const dawn = smooth(1, 5, hour) * (1 - smooth(8, 10.5, hour));
    const still = 1 - smooth(0.25, 0.55, s.wind);
    const clearNight = 1 - smooth(0.55, 0.85, s.cover);
    const target = dawn * still * clearNight * (0.35 + 0.65 * hash(Math.floor(_minutes / 1440) * 13 + 5)) * (1 - smooth(0.05, 0.3, state.rain));
    poolNow = initialised ? poolNow + (target - poolNow) * Math.min(1, dt / 20) : target;
    // The lid sits a few tens of metres above the valley floor; it follows
    // the floor slowly as you travel.
    const floor = p.floor ?? p.ground ?? 0;
    poolFloor += (floor - poolFloor) * (!initialised || Math.abs(floor - poolFloor) > 200 ? 1 : Math.min(1, dt / 15));
    state.pool = poolNow;
    state.poolTop = poolFloor + 25 + 50 * poolNow;
  }

  return { state, update };
}
