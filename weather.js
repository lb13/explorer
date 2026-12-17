// Weather for Explorer.
//
// Weather follows the real clock, like the sun: time is cut into 45-minute
// spells and each spell's weather comes from a hash of its number, so everyone
// sees the same sky at the same moment and a reload does not reroll it. Spells
// blend into each other over the last quarter hour, so rain arrives under
// thickening cloud rather than switching on.
//
// Add ?weather=rain (clear, fair, cloudy, overcast, drizzle, rain, mist) to the
// URL to pin one for testing.

export const WEATHER_TYPES = {
  clear:    { label: 'CLEAR',    cover: 0.06, rain: 0,    mist: 0,    wind: 0.25 },
  fair:     { label: 'FAIR',     cover: 0.3,  rain: 0,    mist: 0,    wind: 0.35 },
  cloudy:   { label: 'CLOUDY',   cover: 0.62, rain: 0,    mist: 0.08, wind: 0.5 },
  overcast: { label: 'OVERCAST', cover: 0.92, rain: 0,    mist: 0.25, wind: 0.45 },
  drizzle:  { label: 'DRIZZLE',  cover: 0.96, rain: 0.3,  mist: 0.45, wind: 0.35 },
  rain:     { label: 'RAIN',     cover: 1,    rain: 0.85, mist: 0.3,  wind: 0.8 },
  mist:     { label: 'MIST',     cover: 0.45, rain: 0,    mist: 1,    wind: 0.08 }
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

export function createWeather({ override } = {}) {
  const pinned = override && WEATHER_TYPES[override] ? override : null;
  const state = { cover: 0, rain: 0, mist: 0, wind: 0.3, wetness: 0, name: 'clear', label: 'CLEAR', pinned };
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

  function update(date, dt) {
    const s = sample(date);
    state.cover = s.cover; state.rain = s.rain; state.mist = s.mist; state.name = s.name;
    // Gusts on top of the spell's mean wind.
    const t = date.getTime() / 1000;
    state.wind = Math.min(1, s.wind * (0.85 + 0.3 * Math.sin(t * 0.13) * Math.sin(t * 0.047 + 1.3)));
    if (!initialised) {
      state.wetness = Math.max(state.rain, (s.previousRain || 0) * 0.6);
      initialised = true;
    }
    // Ground soaks in a couple of minutes and dries over ten or so.
    if (state.rain > 0.05) state.wetness = Math.min(1, state.wetness + dt * state.rain / 90);
    else state.wetness = Math.max(0, state.wetness - dt / 600);

    const base = WEATHER_TYPES[state.name].label;
    state.label = state.name === 'rain' && state.rain < 0.5 ? 'LIGHT RAIN' : base;
    return state;
  }

  return { state, update };
}
