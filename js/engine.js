/**
 * Reasoning engine: exposure model, daily plan, indoor hacks, sustainable swaps and the local Q&A.
 * This module is pure (no DOM, no network) so it can be unit-tested in Node.
 *
 * All impact numbers are order-of-magnitude estimates from commonly cited ranges. They are not medical advice.
 * @module engine
 */

// ---------------------------------------------------------------------------
// Air-quality scales
// ---------------------------------------------------------------------------

/** US AQI categories. `lvl` is a 0–5 severity index used for colouring and advice. */
export const CATS = [
  { max: 50, name: 'Good', color: '#3ddc97', lvl: 0 },
  { max: 100, name: 'Moderate', color: '#ffd166', lvl: 1 },
  { max: 150, name: 'Unhealthy for sensitive groups', color: '#ff9f4a', lvl: 2 },
  { max: 200, name: 'Unhealthy', color: '#ff5d5d', lvl: 3 },
  { max: 300, name: 'Very unhealthy', color: '#c77dff', lvl: 4 },
  { max: Infinity, name: 'Hazardous', color: '#ff3b7a', lvl: 5 },
];

/** @param {number} aqi */
export const catFor = (aqi) => CATS.find((c) => aqi <= c.max);

/** US EPA 2024 PM2.5 breakpoints: [concLow, concHigh, aqiLow, aqiHigh]. */
const PM25_BREAKPOINTS = [
  [0, 9, 0, 50],
  [9.1, 35.4, 51, 100],
  [35.5, 55.4, 101, 150],
  [55.5, 125.4, 151, 200],
  [125.5, 225.4, 201, 300],
  [225.5, 325.4, 301, 500],
];
const AQI_MAX = 500;

/**
 * Convert a PM2.5 concentration (µg/m³) to US AQI.
 * @param {number} pm
 */
export function aqiFromPm25(pm) {
  const value = Math.max(0, Math.round((Number(pm) || 0) * 10) / 10);
  for (const [cLow, cHigh, iLow, iHigh] of PM25_BREAKPOINTS) {
    if (value <= cHigh) return Math.round(((iHigh - iLow) / (cHigh - cLow)) * (value - cLow) + iLow);
  }
  return AQI_MAX;
}

/** Berkeley Earth rule of thumb: ~22 µg/m³ daily average ≈ one cigarette per day. */
const UG_PER_CIGARETTE = 22;
export const cigs = (pm) => pm / UG_PER_CIGARETTE;

// ---------------------------------------------------------------------------
// Household profile
// ---------------------------------------------------------------------------

export const PEOPLE = [
  ['kids', 'Young children'],
  ['elderly', 'Older adults'],
  ['resp', 'Asthma / heart / lung'],
  ['pregnant', 'Pregnancy'],
  ['adults', 'Healthy adults'],
];
const SENSITIVE = new Set(['kids', 'elderly', 'resp', 'pregnant']);
export const isSensitive = (profile) => profile.people.some((p) => SENSITIVE.has(p));

/** Commute modes: `ef` = kg CO₂ per km, `f` = exposure factor relative to roadside air. */
export const MODES = {
  car: { label: 'Car', ef: 0.17, f: 0.8 },
  twowheeler: { label: 'Motorbike / scooter', ef: 0.07, f: 1.15 },
  bus: { label: 'Bus', ef: 0.08, f: 0.85 },
  metro: { label: 'Metro / train', ef: 0.04, f: 0.55 },
  walk: { label: 'Walk / cycle', ef: 0, f: 1.0 },
  wfh: { label: 'Work / study from home', ef: 0, f: 0 },
};
export const HEATING = [
  ['wood', 'Wood / dung cake'],
  ['coal', 'Coal / charcoal'],
  ['gas', 'Gas heater / boiler'],
  ['electric', 'Electric / heat pump'],
  ['none', 'No heating'],
];
export const COOKING = [
  ['biomass', 'Wood / biomass stove'],
  ['gas', 'LPG / gas stove'],
  ['induction', 'Induction'],
  ['electric', 'Electric coil'],
];
const SOLID_FUELS = new Set(['wood', 'coal']);
const CLEAN_COMMUTES = new Set(['metro', 'wfh']);
export const burnsSolidFuel = (profile) => SOLID_FUELS.has(profile.heating);
export const hasCleanCommute = (profile) => CLEAN_COMMUTES.has(profile.commute);

/**
 * @typedef {object} Profile
 * @property {string[]} people keys from `PEOPLE`
 * @property {keyof typeof MODES} commute
 * @property {number} km one-way commute distance
 * @property {string} heating key from `HEATING`
 * @property {string} cooking key from `COOKING`
 * @property {boolean} purifier owns an air purifier
 * @property {boolean} hood has a kitchen hood / exhaust fan
 *
 * @typedef {Partial<Record<string, number|boolean>>} Choices impact-simulator toggles keyed by `CHOICES`
 */

/** @type {Readonly<Profile>} */
export const defaultProfile = Object.freeze({
  people: ['kids'],
  commute: 'twowheeler',
  km: 12,
  heating: 'wood',
  cooking: 'gas',
  purifier: false,
  hood: false,
});

/**
 * Coerce an untrusted profile object (e.g. from storage) into a valid one.
 * @param {Partial<Profile>} input
 * @returns {Profile}
 */
export function sanitizeProfile(input = {}) {
  const validPeople = new Set(PEOPLE.map(([k]) => k));
  const pick = (value, list, fallback) => (list.some(([k]) => k === value) ? value : fallback);
  return {
    people: Array.isArray(input.people) ? input.people.filter((p) => validPeople.has(p)) : [...defaultProfile.people],
    commute: MODES[input.commute] ? input.commute : defaultProfile.commute,
    km: Math.min(40, Math.max(1, Math.round(Number(input.km) || defaultProfile.km))),
    heating: pick(input.heating, HEATING, defaultProfile.heating),
    cooking: pick(input.cooking, COOKING, defaultProfile.cooking),
    purifier: Boolean(input.purifier),
    hood: Boolean(input.hood),
  };
}

// ---------------------------------------------------------------------------
// Forecast helpers
// ---------------------------------------------------------------------------

/** @param {number} hour 0–23 */
export const fmtHour = (hour) => `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;
const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

/**
 * The next 24 hourly points starting at "now", wrapping if the forecast is short.
 * @param {import('./data.js').AirData} data
 */
export function series(data) {
  const all = data.hourly;
  const out = all.slice(data.nowIdx, data.nowIdx + 24);
  while (out.length < 24 && all.length) out.push(all[out.length % all.length]);
  return out;
}

/** Cleanest 2-hour daytime window (6am–9pm) for outdoor activity. */
export function bestWindow(s) {
  let best = null;
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i];
    const b = s[i + 1];
    if (a.hod < 6 || b.hod > 20 || b.hod < a.hod) continue;
    const avg = (a.pm25 + b.pm25) / 2;
    if (!best || avg < best.avg) best = { i, avg, from: a.hod, to: b.hod + 1 };
  }
  return best || { i: 0, avg: s[0].pm25, from: s[0].hod, to: s[0].hod + 1 };
}

/** Dirtiest 3-hour window in the next 24 hours. */
export function worstWindow(s) {
  let worst = null;
  for (let i = 0; i < s.length - 2; i++) {
    const avg = (s[i].pm25 + s[i + 1].pm25 + s[i + 2].pm25) / 3;
    if (!worst || avg > worst.avg) worst = { i, avg, from: s[i].hod, to: (s[i + 2].hod + 1) % 24 };
  }
  return worst;
}

// ---------------------------------------------------------------------------
// Exposure model
// ---------------------------------------------------------------------------

/** Keys of the impact-simulator toggles. */
export const CHOICES = ['windows', 'purifier', 'mask', 'shift', 'swap', 'cook', 'noburn'];
/** @type {Readonly<Record<'none'|'easy'|'full', Choices>>} */
export const PRESETS = Object.freeze({
  none: {},
  easy: { windows: 1, shift: 1, cook: 1 },
  full: Object.fromEntries(CHOICES.map((k) => [k, 1])),
});

/** Model constants (fractions of outdoor concentration or µg/m³ additions). */
const MODEL = {
  infiltrationOpen: 0.85, // indoor/outdoor ratio with windows and gaps as usual
  infiltrationSealed: 0.5, // sealed up, airing out only in the clean hour
  maskFactor: 0.4, // well-fitted N95 in real-world use
  purifierFactor: 0.45, // HEPA / Corsi-Rosenthal box in the occupied room
  cookingHours: [7, 19, 20],
  cooking: { biomass: 28, biomassClean: 8, gas: 10, gasClean: 3 },
  solidFuelHeating: 18,
  gasHeating: 1.5,
  commuteHours: [8, 18],
  defaultOutdoorHour: 17,
};

const cookingSource = (profile, cleanCooking) => {
  if (profile.cooking === 'biomass') return cleanCooking ? MODEL.cooking.biomassClean : MODEL.cooking.biomass;
  if (profile.cooking === 'gas') return cleanCooking || profile.hood ? MODEL.cooking.gasClean : MODEL.cooking.gas;
  return 0;
};

/**
 * 24-hour personal-exposure model (time-weighted µg/m³ PM2.5).
 * @param {import('./data.js').AirData} data
 * @param {Profile} profile
 * @param {Choices} [choices]
 */
export function simulate(data, profile, choices = {}) {
  const s = series(data);

  // Cleanest midday-ish hour, used when the user shifts outdoor time.
  let bestIdx = -1;
  let bestPm = Infinity;
  s.forEach((x, i) => {
    if (x.hod >= 10 && x.hod <= 16 && x.pm25 < bestPm) {
      bestPm = x.pm25;
      bestIdx = i;
    }
  });
  if (bestIdx < 0) bestIdx = s.findIndex((x) => x.pm25 === Math.min(...s.map((y) => y.pm25)));

  const outdoorIdx = choices.shift ? bestIdx : s.findIndex((x) => x.hod === MODEL.defaultOutdoorHour);
  const mode = choices.swap && !hasCleanCommute(profile) ? 'metro' : profile.commute;
  const burning = burnsSolidFuel(profile) && !choices.noburn;
  const maskFactor = choices.mask ? MODEL.maskFactor : 1;

  const parts = { home: 0, commute: 0, outdoor: 0 };
  const ser = s.map((x, i) => {
    const out = x.pm25;
    const h = x.hod;
    let kind;
    let c;
    if (MODEL.commuteHours.includes(h) && mode !== 'wfh') {
      kind = 'commute';
      c = out * MODES[mode].f * maskFactor;
    } else if (i === outdoorIdx) {
      kind = 'outdoor';
      c = out * maskFactor;
    } else {
      kind = 'home';
      const airingOut = choices.windows && i === bestIdx;
      const infiltration = choices.windows && !airingOut ? MODEL.infiltrationSealed : MODEL.infiltrationOpen;
      let source = 0;
      if (MODEL.cookingHours.includes(h)) source += cookingSource(profile, choices.cook);
      if (burning && (h >= 17 || h <= 7)) source += MODEL.solidFuelHeating;
      else if (profile.heating === 'gas') source += MODEL.gasHeating;
      c = (out * infiltration + source) * (choices.purifier ? MODEL.purifierFactor : 1);
    }
    parts[kind] += c / 24;
    return { hod: h, c, kind };
  });

  return { avg: parts.home + parts.commute + parts.outdoor, parts, ser, bestIdx, mode };
}

/** Annual kg CO₂ saved by switching the commute to metro (250 working days, return trips). */
export function co2Saved(profile) {
  const target = hasCleanCommute(profile) ? profile.commute : 'metro';
  return Math.max(0, MODES[profile.commute].ef - MODES[target].ef) * profile.km * 2 * 250;
}

/**
 * Estimated PM2.5 per room for the 3D Home Air Lab, using the same factors as `simulate`.
 * @param {number} outdoor µg/m³
 * @param {{ sealed?: boolean, purifier?: boolean, clean?: boolean, noburn?: boolean, cookType: 'biomass'|'gas'|'none', burnPossible: boolean }} s
 */
export function roomLevels(outdoor, s) {
  const infiltration = s.sealed ? MODEL.infiltrationSealed : MODEL.infiltrationOpen;
  const cook =
    s.cookType === 'biomass'
      ? s.clean
        ? MODEL.cooking.biomassClean
        : MODEL.cooking.biomass
      : s.cookType === 'gas'
        ? s.clean
          ? MODEL.cooking.gasClean
          : MODEL.cooking.gas
        : 0;
  const burn = s.burnPossible && !s.noburn ? MODEL.solidFuelHeating : 0;
  const living = outdoor * infiltration + cook + burn;
  let bed = outdoor * infiltration * 0.97 + 0.3 * (cook + burn);
  if (s.purifier) bed *= MODEL.purifierFactor;
  return { out: outdoor, living, bed, cook, burn };
}

// ---------------------------------------------------------------------------
// Daily plan
// ---------------------------------------------------------------------------

const SLOTS = [
  { key: 'morning', label: 'Morning', range: '6–11am', icon: '🌅', match: (h) => h >= 6 && h < 11 },
  { key: 'midday', label: 'Midday', range: '11am–4pm', icon: '☀️', match: (h) => h >= 11 && h < 16 },
  { key: 'evening', label: 'Evening', range: '4–9pm', icon: '🌆', match: (h) => h >= 16 && h < 21 },
  { key: 'night', label: 'Night', range: '9pm–6am', icon: '🌙', match: (h) => h >= 21 || h < 6 },
];

const COMMUTE_TIPS = {
  car: 'Windows up, recirculate mode, cabin filter on.',
  twowheeler: 'Wear an N95 — you ride inside the traffic plume.',
  bus: 'Mask at stops; sit away from the doors.',
  metro: 'Mask on crowded platforms; metro is your cleanest ride.',
  walk: 'Take side streets and park paths, not arterial roads.',
  wfh: 'Working from home dodges the rush-hour peak — nice.',
};

function slotActions(slot, { grade, profile, best, bestTxt, avg, middayAvg }) {
  const actions = [];
  const kids = profile.people.includes('kids');
  switch (slot) {
    case 'morning':
      if (grade <= 1) actions.push('Normal routine is fine — open a window while you get ready.');
      else if (grade <= 3) {
        actions.push(
          'Delay outdoor exercise and long school walks; the cold air is holding smog near the ground.',
          'Keep windows shut and start the purifier or fan-filter before you wake the kids.',
        );
      } else {
        actions.push('Stay in if you can. Move PE, play and workouts indoors.', 'If you must go out: a snug N95/FFP2 (not cloth), main roads avoided.');
      }
      actions.push(COMMUTE_TIPS[profile.commute]);
      if (kids) actions.push('School run: back streets, avoid gate idling zones, indoor PE if AQI > 150.');
      break;
    case 'midday':
      if (grade <= 3) {
        actions.push(`Cleanest window today: ${bestTxt} (~${Math.round(best.avg)} µg/m³). Use it for kids' outdoor time, errands and a 10-minute airing-out.`);
      } else {
        actions.push(
          `Even the best window (${bestTxt}, ~${Math.round(best.avg)} µg/m³) is poor. Air out only with the purifier running; keep movement indoors.`,
        );
      }
      actions.push('Vent kitchen/bathroom only during this dip, then close up again.');
      if (profile.people.includes('resp')) {
        actions.push('Keep reliever medication handy and log symptoms; follow your doctor’s action plan.');
      }
      break;
    case 'evening':
      actions.push(
        `Smog rebuilds as the air cools and traffic, cooking and heating add up (~${Math.round(avg)} vs ~${Math.round(middayAvg)} µg/m³ at midday).`,
        'Be home with windows shut before the evening rise; do workouts indoors.',
      );
      if (!['induction', 'electric'].includes(profile.cooking)) {
        actions.push('Cook with a lid, low flame and the hood/exhaust on; skip deep-frying at peak hours.');
      }
      if (burnsSolidFuel(profile)) {
        actions.push('Skip burning wood/coal tonight — it is one of the biggest indoor + neighbourhood sources. Use a heater, layers or a hot-water bottle.');
      }
      break;
    case 'night':
      actions.push(
        'Bedroom = clean room: purifier on high 30 min before bed, then low; door closed.',
        'No incense, candles or mosquito coils; keep humidity 40–60%.',
      );
      if (kids || profile.people.includes('elderly')) {
        actions.push('Place the purifier near the sleeper, 1–2 m from the bed, not blocked by furniture.');
      }
      break;
    default:
      break;
  }
  return actions;
}

/**
 * Build the day plan: four time blocks with advice, plus the best/worst windows and model baselines.
 * @param {import('./data.js').AirData} data
 * @param {Profile} profile
 */
export function buildPlan(data, profile) {
  const s = series(data);
  const sensitive = isSensitive(profile);
  const best = bestWindow(s);
  const worst = worstWindow(s);
  const base = simulate(data, profile, {});
  const full = simulate(data, profile, PRESETS.full);
  const bestTxt = `${fmtHour(best.from)}–${fmtHour(best.to % 24)}`;
  const middayAvg = mean(s.filter((x) => x.hod >= 11 && x.hod < 16).map((x) => x.pm25));

  const slots = SLOTS.map(({ key, label, range, icon, match }) => {
    const idx = s.map((x, i) => (match(x.hod) ? i : -1)).filter((i) => i >= 0);
    const avg = mean(idx.map((i) => s[i].pm25));
    const aqi = aqiFromPm25(avg);
    const cat = catFor(aqi);
    const grade = Math.min(5, cat.lvl + (sensitive && cat.lvl >= 1 ? 1 : 0));
    const baseSum = idx.reduce((t, i) => t + base.ser[i].c, 0);
    const fullSum = idx.reduce((t, i) => t + full.ser[i].c, 0);
    const gain = baseSum ? 1 - fullSum / baseSum : 0;
    const actions = slotActions(key, { grade, profile, best, bestTxt, avg, middayAvg });
    return { key, label, range, icon, avg, aqi, cat, grade, actions, gain };
  });

  const level = catFor(data.now.aqi).lvl;
  const headline =
    level <= 1
      ? `Air is decent right now — enjoy it, and still use ${bestTxt} for exercise.`
      : `Shift outdoor time to ${bestTxt}. Expect the worst around ${fmtHour(worst.from)}–${fmtHour(worst.to)} (~${Math.round(worst.avg)} µg/m³).`;

  return { slots, best, worst, bestTxt, headline, base, full, sensitive };
}

// ---------------------------------------------------------------------------
// Hacks and swaps
// ---------------------------------------------------------------------------

/** Indoor air hacks ranked for the household. */
export function hacks(profile) {
  const list = [
    profile.purifier
      ? {
          icon: '📦',
          title: 'Run your purifier where you spend time',
          tag: 'Filtration',
          effort: 'Easy',
          cost: 'Free',
          impact: 3,
          desc: 'Put it in the bedroom at night and the main room by day; keep doors closed, replace filters on schedule.',
          gain: 'Typically cuts room PM2.5 by 50–80%',
        }
      : {
          icon: '📦',
          title: 'Build a Corsi-Rosenthal box',
          tag: 'Filtration',
          effort: 'Medium',
          cost: '$$',
          impact: 3,
          desc: 'A box fan taped to four MERV-13 filters (~$50–70) can clean a room as effectively as many commercial HEPA units.',
          gain: 'Typically cuts room PM2.5 by 50–80%',
        },
    {
      icon: '🧱',
      title: 'Seal the leaks',
      tag: 'Envelope',
      effort: 'Easy',
      cost: '$',
      impact: 2,
      desc: 'Door sweeps, window weatherstrip and damp towels on gaps slow smog sneaking in.',
      gain: 'Fewer µg/m³ infiltrating — ~30–40% less indoors with windows shut',
    },
    {
      icon: '⏱️',
      title: 'Air out only in the cleanest hour',
      tag: 'Habit',
      effort: 'Easy',
      cost: 'Free',
      impact: 2,
      desc: 'Check the forecast bar chart: open windows for 10 minutes in the dip, then shut.',
      gain: 'Keeps CO₂ and VOCs in check without a smog spike',
    },
  ];
  if (!['induction', 'electric'].includes(profile.cooking)) {
    list.push({
      icon: '🍳',
      title: 'Cook cleaner',
      tag: 'Source control',
      effort: 'Easy',
      cost: 'Free',
      impact: 2,
      desc: 'Lid on, hood on, medium heat; boil/steam over fry. Biomass stoves are the worst — LPG or induction cuts indoor PM sharply.',
      gain: 'Cooking can add 10–30 µg/m³ for the hours around meals',
    });
  }
  if (burnsSolidFuel(profile)) {
    list.push({
      icon: '🔥',
      title: 'Stop indoor burning',
      tag: 'Source control',
      effort: 'Medium',
      cost: '$$',
      impact: 3,
      desc: 'Wood, coal, incense and dung-cake burning dump fine particles straight into your lungs and the neighbourhood.',
      gain: 'Removes ~15–25 µg/m³ of indoor sources in the evening',
    });
  }
  list.push(
    {
      icon: '🧹',
      title: 'Wet-mop, don’t sweep',
      tag: 'Habit',
      effort: 'Easy',
      cost: 'Free',
      impact: 1,
      desc: 'HEPA vacuum or damp-mop to stop settled dust from re-launching into the air.',
      gain: 'Cuts re-suspended coarse dust',
    },
    {
      icon: '👟',
      title: 'Shoes off, rinse up',
      tag: 'Habit',
      effort: 'Easy',
      cost: 'Free',
      impact: 1,
      desc: 'Leave outdoor shoes and coats at the door; wash face and nose with saline after long smoggy exposure.',
      gain: 'Less particulate tracked in',
    },
    {
      icon: '🚗',
      title: 'Car: recirculate + cabin filter',
      tag: 'Commute',
      effort: 'Easy',
      cost: '$',
      impact: 2,
      desc: 'Windows up, recirculation on, replace the cabin filter annually. Don’t idle in tunnels.',
      gain: 'In-car PM often 30–50% below roadside',
    },
    {
      icon: '🌿',
      title: 'Plants: nice, not a filter',
      tag: 'Myth-buster',
      effort: '—',
      cost: '—',
      impact: 0,
      desc: 'Honest take: houseplants clean air too slowly to matter at smog levels. Spend on a filter instead.',
      gain: 'Negligible vs ventilation + filtration',
    },
    {
      icon: '⚠️',
      title: 'Avoid ozone “ionisers”',
      tag: 'Myth-buster',
      effort: '—',
      cost: '—',
      impact: 0,
      desc: 'Skip air cleaners that deliberately make ozone or ions; use mechanical HEPA / MERV-13 filtration.',
      gain: 'Avoids adding lung irritants',
    },
  );
  return list;
}

/** Sustainable swaps that reduce both smog and carbon. */
export function swaps(profile) {
  const list = [];
  if (!hasCleanCommute(profile)) {
    list.push({
      icon: '🚇',
      title: `Swap ${MODES[profile.commute].label} → metro / bus`,
      co2: Math.round(co2Saved(profile)),
      desc: `For ${profile.km} km each way, 250 working days.`,
      pm: 'Fewer tailpipe particles on your street',
      how: 'Start with 2 days/week; pair with a mask on crowded platforms.',
    });
  }
  if (burnsSolidFuel(profile)) {
    list.push({
      icon: '♨️',
      title: 'Replace wood/coal with electric, heat pump or district heat',
      co2: 900,
      desc: 'Residential burning is a leading winter PM2.5 source in many cities.',
      pm: 'Removes the biggest controllable indoor + local source',
      how: 'Check local subsidies; an efficient heat pump uses ~3× less energy than resistive heaters.',
    });
  }
  if (['biomass', 'gas'].includes(profile.cooking)) {
    list.push({
      icon: '🍲',
      title: 'Move to induction or clean-LPG cooking',
      co2: 150,
      desc: 'Biomass → LPG/induction is among the largest household health wins globally.',
      pm: 'Cuts mealtime PM2.5 spikes by up to 80–90% vs biomass',
      how: 'Start with a single portable induction hob for daily cooking.',
    });
  }
  list.push(
    {
      icon: '🛑',
      title: 'Engine off at long stops',
      co2: 60,
      desc: 'Idling more than ~10 seconds burns more fuel than restarting. Start a school-gate “engines off” pledge.',
      pm: 'Cleaner air where kids queue',
      how: 'Make a sign, share in the parents’ group chat.',
    },
    {
      icon: '🚫',
      title: 'Never burn waste or leaves',
      co2: 0,
      desc: 'Report open burning to local authorities; it releases particles, dioxins and black carbon.',
      pm: 'Local PM spikes in your lane',
      how: 'Compost, collect or use municipal pickup.',
    },
    {
      icon: '🏘️',
      title: 'Start a neighbourhood air watch',
      co2: 0,
      desc: 'Share a low-cost sensor, post daily “clean window” alerts and check on elders on bad days.',
      pm: 'Community awareness drives faster action',
      how: 'Use the “Copy neighbourhood brief” button in the plan section.',
    },
  );
  return list;
}

// ---------------------------------------------------------------------------
// Local Q&A
// ---------------------------------------------------------------------------

const bullets = (items) => `<ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul>`;
const pct = (after, before) => Math.round((1 - after / before) * 100);

/**
 * Answer a free-text question from rules. Returns trusted HTML built only from
 * constants and numbers (never from user input), so callers may insert it directly.
 * @param {string} question
 * @param {{ data: import('./data.js').AirData, profile: Profile, plan: ReturnType<typeof buildPlan> }} ctx
 */
export function answer(question, ctx) {
  const { data, profile: p, plan } = ctx;
  const t = String(question).toLowerCase();
  const has = (re) => re.test(t);
  const aqi = data.now.aqi;
  const cat = catFor(aqi);
  const none = plan.base.avg;
  const full = plan.full.avg;
  const withChoice = (choice) => pct(simulate(data, p, choice).avg, none);

  if (has(/mask|n95|ffp2|respirator/)) {
    return `<b>Use an N95/FFP2/KN95, not cloth or surgical masks.</b> Fit matters: a good seal blocks ~95% of fine particles on paper; real-world leaks bring it to roughly 60–70%. In my model a mask on commute and outdoor hours trims your daily exposure by about <b>${withChoice({ mask: 1 })}%</b>. Worth it at AQI ${aqi}${aqi > 100 ? ' — yes, today' : ' only on busy roads'}. Not recommended for children under 2 or anyone with breathing difficulty without medical advice.`;
  }
  if (has(/purif|hepa|corsi|filter|fan/)) {
    return `<b>A filter is your biggest indoor lever.</b> Run it in the room you use most, doors closed. With one running, my model drops your daily exposure by <b>${withChoice({ purifier: 1 })}%</b>.${p.purifier ? '' : ' No purifier? Build a Corsi-Rosenthal box: box fan + four MERV-13 filters (~$50–70).'} Replace filters on schedule and avoid ozone-producing devices.`;
  }
  if (has(/window|ventilat|air out|fresh/)) {
    return `<b>Close up at peaks, air out in the dip.</b> Today's cleanest 2 hours: <b>${plan.bestTxt}</b> (~${Math.round(plan.best.avg)} µg/m³); worst around ${fmtHour(plan.worst.from)}–${fmtHour(plan.worst.to)}. That habit alone lowers exposure about <b>${withChoice({ windows: 1 })}%</b>.`;
  }
  if (has(/cook|kitchen|stove|fry|gas/)) {
    return `<b>Cooking can add 10–30 µg/m³ around meals.</b> ${bullets(['Hood or window-fan on during and 15 min after cooking', 'Lid on, medium heat, steam/boil over deep-fry', 'Induction or clean LPG beats biomass by a large margin'])} Today this trims about <b>${withChoice({ cook: 1 })}%</b> of exposure.`;
  }
  if (has(/kid|child|school|baby|infant|toddler/)) {
    return `<b>Kids breathe faster and take in more air per kilo.</b> ${bullets([`Outdoor play in the <b>${plan.bestTxt}</b> window only, and only if AQI is under ~150`, 'Indoor PE and active play when AQI is higher; keep a purifier in the nursery/bedroom', 'School run on side streets; avoid idling zones at the gate', 'Masks aren’t advised for very young children — keep them indoors instead'])}`;
  }
  if (has(/elder|grand|old age|senior/)) {
    return `<b>Older adults and people with heart/lung conditions are most at risk.</b> ${bullets(['Keep them indoors with a purifier at peak hours', 'Check in by phone on bad days', 'Have a doctor-approved action plan and medication handy'])}`;
  }
  if (has(/asthma|breath|cough|symptom|health|doctor|sick|chest/)) {
    return 'I’m not a doctor. <b>If you or a child has trouble breathing, chest pain, or an asthma attack that reliever medication doesn’t settle, seek urgent care.</b> Otherwise: stay inside, run a filter, use prescribed medicines, and talk to your clinician about a smog action plan.';
  }
  if (has(/exercis|run|jog|gym|workout|play|outdoor|walk/)) {
    return aqi > 150
      ? `At AQI <b>${aqi}</b>, skip outdoor workouts. Try indoor strength/yoga. If you must go out, the best 2-hour window is <b>${plan.bestTxt}</b> (~${Math.round(plan.best.avg)} µg/m³), away from main roads.`
      : `Go in the <b>${plan.bestTxt}</b> window (~${Math.round(plan.best.avg)} µg/m³) and prefer parks to roadsides. Moving it from 5pm cuts exposure about <b>${withChoice({ shift: 1 })}%</b>.`;
  }
  if (has(/commute|drive|car|bike|motor|scooter|metro|bus|train|office/)) {
    return `<b>${MODES[p.commute].label} today:</b> ${COMMUTE_TIPS[p.commute]} Switching to metro/bus changes exposure about <b>${withChoice({ swap: 1 })}%</b> and saves ~<b>${Math.round(co2Saved(p))} kg CO₂/yr</b> over ${p.km} km each way.`;
  }
  if (has(/heat|wood|coal|fire|burn|incense/)) {
    return `<b>Indoor burning is a top winter pollutant source.</b> ${burnsSolidFuel(p) ? `Stopping it takes about <b>${withChoice({ noburn: 1 })}%</b> off your daily exposure and helps the whole street.` : 'You don’t burn solids — great; keep it that way and avoid incense/candles.'} Use a heat pump, electric heater or layers.`;
  }
  if (has(/plant/)) {
    return 'Houseplants are lovely but remove particles far too slowly to matter in smog. Filtration + sealing + source control are what work.';
  }
  if (has(/cigarette|smok|equivalen/)) {
    return `A rough rule of thumb: a daily average of ~22 µg/m³ PM2.5 ≈ 1 cigarette/day. Your estimated day: <b>${cigs(none).toFixed(1)}</b> cigarettes without changes → <b>${cigs(full).toFixed(1)}</b> with the full plan. It’s a communication aid, not a precise risk calculator.`;
  }
  if (has(/co2|climate|sustain|green|eco|alternativ|carbon/)) {
    const top = swaps(p).slice(0, 3);
    return `<b>Cleaner air and lower carbon go together:</b> ${bullets(top.map((x) => `${x.title}${x.co2 ? ` (~${x.co2} kg CO₂/yr)` : ''}`))}`;
  }
  if (has(/communit|neighb|group|street|school|workplace/)) {
    return `<b>Make it a team sport:</b> ${bullets(['Post the daily clean-window time in your group chat', 'Start engines-off at the school gate', 'Share one sensor and one DIY filter build-day', 'Check on elders on bad days'])} Use the “Copy neighbourhood brief” button in the Plan section.`;
  }
  if (has(/impact|how much|reduce|reduction|difference|save/)) {
    return `With today’s air and your profile, a typical day exposes you to ~<b>${Math.round(none)} µg/m³</b>. With the full plan: ~<b>${Math.round(full)} µg/m³</b> — about <b>${pct(full, none)}% lower</b>. Try the toggles in the Impact simulator and watch the shield around the house.`;
  }
  if (has(/when|best time|today|now|plan|schedule|what should|routine/)) {
    return `<b>${plan.headline}</b> ${bullets(plan.slots.map((x) => `<b>${x.label}</b> (${x.range}): ${x.actions[0]}`))}`;
  }
  return `Right now it’s <b>AQI ${aqi} (${cat.name})</b> — PM2.5 ~${Math.round(data.now.pm25)} µg/m³. ${plan.headline} Ask me about masks, purifiers, kids, cooking, commuting, or “what’s my impact?”.`;
}

/** Compact JSON summary of the live context for an LLM system prompt. */
export function contextSummary(ctx) {
  const { data, profile, plan, loc } = ctx;
  return JSON.stringify({
    location: loc.name + (loc.country ? ', ' + loc.country : ''),
    dataSource: data.source,
    aqi: data.now.aqi,
    pm25: data.now.pm25,
    pm10: data.now.pm10,
    no2: data.now.no2,
    temperatureC: data.now.temp,
    windKmh: data.now.wind,
    bestOutdoorWindow: plan.bestTxt,
    bestWindowPm25: Math.round(plan.best.avg),
    worstWindow: `${fmtHour(plan.worst.from)}-${fmtHour(plan.worst.to)}`,
    profile,
    modelledExposureUgm3: { typicalDay: Math.round(plan.base.avg), fullPlan: Math.round(plan.full.avg) },
    forecastNext24hPm25: series(data)
      .map((x) => `${x.hod}h:${Math.round(x.pm25)}`)
      .join(' '),
  });
}

/**
 * Convert a small markdown subset (paragraphs, bullets, **bold**) to HTML.
 * Input is escaped first, so untrusted model output cannot inject markup.
 * @param {string} text
 */
export function mdToHtml(text) {
  const escaped = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let out = '';
  let inList = false;
  for (const line of escaped.split('\n')) {
    const bullet = line.match(/^\s*[-*•]\s+(.*)/);
    if (bullet) {
      if (!inList) {
        out += '<ul>';
        inList = true;
      }
      out += `<li>${bullet[1]}</li>`;
    } else {
      if (inList) {
        out += '</ul>';
        inList = false;
      }
      if (line.trim()) out += `<p>${line}</p>`;
    }
  }
  if (inList) out += '</ul>';
  return out.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
}
