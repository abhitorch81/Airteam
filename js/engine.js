// Reasoning engine: exposure model, daily plan, hacks, swaps, Q&A, optional Claude call.
// All impact numbers are order-of-magnitude estimates from commonly cited ranges — not medical advice.

export const CATS = [
  { max: 50, name: 'Good', color: '#3ddc97', lvl: 0 },
  { max: 100, name: 'Moderate', color: '#ffd166', lvl: 1 },
  { max: 150, name: 'Unhealthy for sensitive groups', color: '#ff9f4a', lvl: 2 },
  { max: 200, name: 'Unhealthy', color: '#ff5d5d', lvl: 3 },
  { max: 300, name: 'Very unhealthy', color: '#c77dff', lvl: 4 },
  { max: Infinity, name: 'Hazardous', color: '#ff3b7a', lvl: 5 },
];
export const catFor = (a) => CATS.find((c) => a <= c.max);

export function aqiFromPm25(pm) {
  const bp = [[0, 9, 0, 50], [9.1, 35.4, 51, 100], [35.5, 55.4, 101, 150], [55.5, 125.4, 151, 200], [125.5, 225.4, 201, 300], [225.5, 325.4, 301, 500]];
  pm = Math.round(pm * 10) / 10;
  for (const [cl, ch, il, ih] of bp) if (pm <= ch) return Math.round(((ih - il) / (ch - cl)) * (pm - cl) + il);
  return 500;
}

export const PEOPLE = [['kids', 'Young children'], ['elderly', 'Older adults'], ['resp', 'Asthma / heart / lung'], ['pregnant', 'Pregnancy'], ['adults', 'Healthy adults']];
const SENSITIVE = ['kids', 'elderly', 'resp', 'pregnant'];
export const isSensitive = (p) => p.people.some((x) => SENSITIVE.includes(x));

export const MODES = {
  car: { label: 'Car', ef: 0.17, f: 0.8 },
  twowheeler: { label: 'Motorbike / scooter', ef: 0.07, f: 1.15 },
  bus: { label: 'Bus', ef: 0.08, f: 0.85 },
  metro: { label: 'Metro / train', ef: 0.04, f: 0.55 },
  walk: { label: 'Walk / cycle', ef: 0, f: 1.0 },
  wfh: { label: 'Work / study from home', ef: 0, f: 0 },
};
export const defaultProfile = { people: ['kids'], commute: 'twowheeler', km: 12, heating: 'wood', cooking: 'gas', purifier: false, hood: false };

export const fmtHour = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
export const series = (data) => {
  const a = data.hourly; const out = a.slice(data.nowIdx, data.nowIdx + 24);
  while (out.length < 24) out.push(a[out.length % a.length]);
  return out;
};

export const CHOICES = ['windows', 'purifier', 'mask', 'shift', 'swap', 'cook', 'noburn'];
export const PRESETS = { none: {}, easy: { windows: 1, shift: 1, cook: 1 }, full: Object.fromEntries(CHOICES.map((k) => [k, 1])) };

export function bestWindow(s) {
  let best = null;
  for (let i = 0; i < s.length - 1; i++) {
    if (s[i].hod < 6 || s[i + 1].hod > 20 || s[i + 1].hod < s[i].hod) continue;
    const v = (s[i].pm25 + s[i + 1].pm25) / 2;
    if (!best || v < best.avg) best = { i, avg: v, from: s[i].hod, to: s[i + 1].hod + 1 };
  }
  return best || { i: 0, avg: s[0].pm25, from: s[0].hod, to: s[0].hod + 1 };
}
export function worstWindow(s) {
  let w = null;
  for (let i = 0; i < s.length - 2; i++) {
    const v = (s[i].pm25 + s[i + 1].pm25 + s[i + 2].pm25) / 3;
    if (!w || v > w.avg) w = { i, avg: v, from: s[i].hod, to: (s[i + 2].hod + 1) % 24 };
  }
  return w;
}

// 24h personal-exposure model (µg/m³ PM2.5, time-weighted).
export function simulate(data, p, ch = {}) {
  const s = series(data);
  let bi = -1; let bv = 1e9;
  s.forEach((x, i) => { if (x.hod >= 10 && x.hod <= 16 && x.pm25 < bv) { bv = x.pm25; bi = i; } });
  if (bi < 0) bi = s.findIndex((x) => x.pm25 === Math.min(...s.map((y) => y.pm25)));
  const actIdx = ch.shift ? bi : s.findIndex((x) => x.hod === 17);
  let mode = p.commute;
  if (ch.swap && !['metro', 'wfh'].includes(mode)) mode = 'metro';
  const burn = ['wood', 'coal'].includes(p.heating) && !ch.noburn;
  const parts = { home: 0, commute: 0, outdoor: 0 }; const ser = [];
  s.forEach((x, i) => {
    const o = x.pm25; const h = x.hod; let c; let kind;
    if ((h === 8 || h === 18) && mode !== 'wfh') { kind = 'commute'; c = o * MODES[mode].f * (ch.mask ? 0.4 : 1); }
    else if (i === actIdx) { kind = 'outdoor'; c = o * (ch.mask ? 0.4 : 1); }
    else {
      kind = 'home';
      let inf = ch.windows ? 0.5 : 0.85; if (ch.windows && i === bi) inf = 0.85;
      let src = 0;
      if ([7, 19, 20].includes(h)) src += p.cooking === 'biomass' ? (ch.cook ? 8 : 28) : p.cooking === 'gas' ? (ch.cook || p.hood ? 3 : 10) : 0;
      if (burn && (h >= 17 || h <= 7)) src += 18; else if (p.heating === 'gas') src += 1.5;
      c = (o * inf + src) * (ch.purifier ? 0.45 : 1);
    }
    parts[kind] += c / 24; ser.push({ hod: h, c, kind });
  });
  return { avg: parts.home + parts.commute + parts.outdoor, parts, ser, bestIdx: bi, mode };
}
export const cigs = (pm) => pm / 22; // Berkeley Earth rule of thumb: ~22 µg/m³ daily avg ≈ 1 cigarette/day
export function co2Saved(p) {
  const t = ['metro', 'wfh'].includes(p.commute) ? p.commute : 'metro';
  return Math.max(0, MODES[p.commute].ef - MODES[t].ef) * p.km * 2 * 250;
}

const SLOTS = [
  ['morning', 'Morning', '6–11am', (h) => h >= 6 && h < 11, '🌅'],
  ['midday', 'Midday', '11am–4pm', (h) => h >= 11 && h < 16, '☀️'],
  ['evening', 'Evening', '4–9pm', (h) => h >= 16 && h < 21, '🌆'],
  ['night', 'Night', '9pm–6am', (h) => h >= 21 || h < 6, '🌙'],
];

export function buildPlan(data, p) {
  const s = series(data); const sens = isSensitive(p);
  const best = bestWindow(s); const worst = worstWindow(s);
  const base = simulate(data, p, {}); const full = simulate(data, p, PRESETS.full);
  const bestTxt = `${fmtHour(best.from)}–${fmtHour(best.to % 24)}`;
  const slots = SLOTS.map(([key, label, range, f, icon]) => {
    const idx = s.map((x, i) => (f(x.hod) ? i : -1)).filter((i) => i >= 0);
    const avg = mean(idx.map((i) => s[i].pm25)); const aqi = aqiFromPm25(avg); const cat = catFor(aqi);
    const g = Math.min(5, cat.lvl + (sens && cat.lvl >= 1 ? 1 : 0));
    const b = idx.reduce((t, i) => t + base.ser[i].c, 0); const fl = idx.reduce((t, i) => t + full.ser[i].c, 0);
    const gain = b ? 1 - fl / b : 0;
    const a = [];
    if (key === 'morning') {
      if (g <= 1) a.push('Normal routine is fine — open a window while you get ready.');
      else if (g <= 3) a.push('Delay outdoor exercise and long school walks; the cold air is holding smog near the ground.', 'Keep windows shut and start the purifier or fan-filter before you wake the kids.');
      else a.push('Stay in if you can. Move PE, play and workouts indoors.', 'If you must go out: a snug N95/FFP2 (not cloth), main roads avoided.');
      const m = { car: 'Windows up, recirculate mode, cabin filter on.', twowheeler: 'Wear an N95 — you ride inside the traffic plume.', bus: 'Mask at stops; sit away from the doors.', metro: 'Mask on crowded platforms; metro is your cleanest ride.', walk: 'Take side streets and park paths, not arterial roads.', wfh: 'Working from home dodges the rush-hour peak — nice.' };
      a.push(m[p.commute]);
      if (p.people.includes('kids')) a.push('School run: back streets, avoid gate idling zones, indoor PE if AQI > 150.');
    }
    if (key === 'midday') {
      if (g <= 3) a.push(`Cleanest window today: ${bestTxt} (~${Math.round(best.avg)} µg/m³). Use it for kids' outdoor time, errands and a 10-minute airing-out.`);
      else a.push(`Even the best window (${bestTxt}, ~${Math.round(best.avg)} µg/m³) is poor. Air out only with the purifier running; keep movement indoors.`);
      a.push('Vent kitchen/bathroom only during this dip, then close up again.');
      if (p.people.includes('resp')) a.push('Keep reliever medication handy and log symptoms; follow your doctor’s action plan.');
    }
    if (key === 'evening') {
      const mid = mean(s.filter((x) => x.hod >= 11 && x.hod < 16).map((x) => x.pm25));
      a.push(`Smog rebuilds as the air cools and traffic, cooking and heating add up (~${Math.round(avg)} vs ~${Math.round(mid)} µg/m³ at midday).`);
      a.push('Be home with windows shut before the evening rise; do workouts indoors.');
      if (p.cooking !== 'induction' && p.cooking !== 'electric') a.push('Cook with a lid, low flame and the hood/exhaust on; skip deep-frying at peak hours.');
      if (['wood', 'coal'].includes(p.heating)) a.push('Skip burning wood/coal tonight — it is one of the biggest indoor + neighbourhood sources. Use a heater, layers or a hot-water bottle.');
    }
    if (key === 'night') {
      a.push('Bedroom = clean room: purifier on high 30 min before bed, then low; door closed.');
      a.push('No incense, candles or mosquito coils; keep humidity 40–60%.');
      if (p.people.includes('kids') || p.people.includes('elderly')) a.push('Place the purifier near the sleeper, 1–2 m from the bed, not blocked by furniture.');
    }
    return { key, label, range, icon, avg, aqi, cat, g, actions: a, gain };
  });
  const lvl = catFor(data.now.aqi).lvl;
  const headline = lvl <= 1 ? `Air is decent right now — enjoy it, and still use ${bestTxt} for exercise.`
    : `Shift outdoor time to ${bestTxt}. Expect the worst around ${fmtHour(worst.from)}–${fmtHour(worst.to)} (~${Math.round(worst.avg)} µg/m³).`;
  return { slots, best, worst, bestTxt, headline, base, full, sens };
}

export function hacks(p) {
  const L = [];
  L.push({ icon: '📦', title: p.purifier ? 'Run your purifier where you spend time' : 'Build a Corsi-Rosenthal box', desc: p.purifier ? 'Put it in the bedroom at night and the main room by day; keep doors closed, replace filters on schedule.' : 'A box fan taped to four MERV-13 filters (~$50–70) can clean a room as effectively as many commercial HEPA units.', effort: p.purifier ? 'Easy' : 'Medium', cost: p.purifier ? 'Free' : '$$', impact: 3, tag: 'Filtration', gain: 'Typically cuts room PM2.5 by 50–80%' });
  L.push({ icon: '🧱', title: 'Seal the leaks', desc: 'Door sweeps, window weatherstrip and damp towels on gaps slow smog sneaking in.', effort: 'Easy', cost: '$', impact: 2, tag: 'Envelope', gain: 'Fewer µg/m³ infiltrating — ~30–40% less indoors with windows shut' });
  L.push({ icon: '⏱️', title: 'Air out only in the cleanest hour', desc: 'Check the forecast bar chart: open windows for 10 minutes in the dip, then shut.', effort: 'Easy', cost: 'Free', impact: 2, tag: 'Habit', gain: 'Keeps CO₂ and VOCs in check without a smog spike' });
  if (p.cooking !== 'induction' && p.cooking !== 'electric') L.push({ icon: '🍳', title: 'Cook cleaner', desc: 'Lid on, hood on, medium heat; boil/steam over fry. Biomass stoves are the worst — LPG or induction cuts indoor PM sharply.', effort: 'Easy', cost: 'Free', impact: 2, tag: 'Source control', gain: 'Cooking can add 10–30 µg/m³ for the hours around meals' });
  if (['wood', 'coal'].includes(p.heating)) L.push({ icon: '🔥', title: 'Stop indoor burning', desc: 'Wood, coal, incense and dung-cake burning dump fine particles straight into your lungs and the neighbourhood.', effort: 'Medium', cost: '$$', impact: 3, tag: 'Source control', gain: 'Removes ~15–25 µg/m³ of indoor sources in the evening' });
  L.push({ icon: '🧹', title: 'Wet-mop, don’t sweep', desc: 'HEPA vacuum or damp-mop to stop settled dust from re-launching into the air.', effort: 'Easy', cost: 'Free', impact: 1, tag: 'Habit', gain: 'Cuts re-suspended coarse dust' });
  L.push({ icon: '👟', title: 'Shoes off, rinse up', desc: 'Leave outdoor shoes and coats at the door; wash face and nose with saline after long smoggy exposure.', effort: 'Easy', cost: 'Free', impact: 1, tag: 'Habit', gain: 'Less particulate tracked in' });
  L.push({ icon: '🚗', title: 'Car: recirculate + cabin filter', desc: 'Windows up, recirculation on, replace the cabin filter annually. Don’t idle in tunnels.', effort: 'Easy', cost: '$', impact: 2, tag: 'Commute', gain: 'In-car PM often 30–50% below roadside' });
  L.push({ icon: '🌿', title: 'Plants: nice, not a filter', desc: 'Honest take: houseplants clean air too slowly to matter at smog levels. Spend on a filter instead.', effort: '—', cost: '—', impact: 0, tag: 'Myth-buster', gain: 'Negligible vs ventilation + filtration' });
  L.push({ icon: '⚠️', title: 'Avoid ozone “ionisers”', desc: 'Skip air cleaners that deliberately make ozone or ions; use mechanical HEPA / MERV-13 filtration.', effort: '—', cost: '—', impact: 0, tag: 'Myth-buster', gain: 'Avoids adding lung irritants' });
  return L;
}

export function swaps(p) {
  const co2 = co2Saved(p); const L = [];
  if (!['metro', 'wfh'].includes(p.commute)) L.push({ icon: '🚇', title: `Swap ${MODES[p.commute].label} → metro / bus`, desc: `For ${p.km} km each way, 250 working days.`, co2: Math.round(co2), pm: 'Fewer tailpipe particles on your street', how: 'Start with 2 days/week; pair with a mask on crowded platforms.' });
  if (['wood', 'coal'].includes(p.heating)) L.push({ icon: '♨️', title: 'Replace wood/coal with electric, heat pump or district heat', desc: 'Residential burning is a leading winter PM2.5 source in many cities.', co2: 900, pm: 'Removes the biggest controllable indoor + local source', how: 'Check local subsidies; an efficient heat pump uses ~3× less energy than resistive heaters.' });
  if (['biomass', 'gas'].includes(p.cooking)) L.push({ icon: '🍲', title: 'Move to induction or clean-LPG cooking', desc: 'Biomass → LPG/induction is among the largest household health wins globally.', co2: 150, pm: 'Cuts mealtime PM2.5 spikes by up to 80–90% vs biomass', how: 'Start with a single portable induction hob for daily cooking.' });
  L.push({ icon: '🛑', title: 'Engine off at long stops', desc: 'Idling more than ~10 seconds burns more fuel than restarting. Start a school-gate “engines off” pledge.', co2: 60, pm: 'Cleaner air where kids queue', how: 'Make a sign, share in the parents’ group chat.' });
  L.push({ icon: '🚫', title: 'Never burn waste or leaves', desc: 'Report open burning to local authorities; it releases particles, dioxins and black carbon.', co2: 0, pm: 'Local PM spikes in your lane', how: 'Compost, collect or use municipal pickup.' });
  L.push({ icon: '🏘️', title: 'Start a neighbourhood air watch', desc: 'Share a low-cost sensor, post daily “clean window” alerts and check on elders on bad days.', co2: 0, pm: 'Community awareness drives faster action', how: 'Use the “Copy neighbourhood brief” button in the plan section.' });
  return L;
}

// ---------- Q&A ----------
const li = (a) => '<ul>' + a.map((x) => `<li>${x}</li>`).join('') + '</ul>';
export function answer(q, ctx) {
  const { data, profile: p, plan } = ctx; const t = q.toLowerCase(); const s = series(data);
  const aqi = data.now.aqi; const cat = catFor(aqi);
  const none = plan.base.avg; const full = plan.full.avg;
  const pct = (a, b) => Math.round((1 - a / b) * 100);
  const has = (re) => re.test(t);
  if (has(/mask|n95|ffp2|respirator/)) return `<b>Use an N95/FFP2/KN95, not cloth or surgical masks.</b> Fit matters: a good seal blocks ~95% of fine particles on paper; real-world leaks bring it to roughly 60–70%. In my model a mask on commute and outdoor hours trims your daily exposure by about <b>${pct(simulate(data, p, { mask: 1 }).avg, none)}%</b>. Worth it at AQI ${aqi}${aqi > 100 ? ' — yes, today' : ' only on busy roads'}. Not recommended for children under 2 or anyone with breathing difficulty without medical advice.`;
  if (has(/purif|hepa|corsi|filter|fan/)) return `<b>A filter is your biggest indoor lever.</b> Run it in the room you use most, doors closed. With one running, my model drops your daily exposure by <b>${pct(simulate(data, p, { purifier: 1 }).avg, none)}%</b>.${p.purifier ? '' : ' No purifier? Build a Corsi-Rosenthal box: box fan + four MERV-13 filters (~$50–70).'} Replace filters on schedule and avoid ozone-producing devices.`;
  if (has(/window|ventilat|air out|fresh/)) return `<b>Close up at peaks, air out in the dip.</b> Today's cleanest 2 hours: <b>${plan.bestTxt}</b> (~${Math.round(plan.best.avg)} µg/m³); worst around ${fmtHour(plan.worst.from)}–${fmtHour(plan.worst.to)}. That habit alone lowers exposure about <b>${pct(simulate(data, p, { windows: 1 }).avg, none)}%</b>.`;
  if (has(/cook|kitchen|stove|fry|gas/)) return `<b>Cooking can add 10–30 µg/m³ around meals.</b> ${li(['Hood or window-fan on during and 15 min after cooking', 'Lid on, medium heat, steam/boil over deep-fry', 'Induction or clean LPG beats biomass by a large margin'])} Today this trims about <b>${pct(simulate(data, p, { cook: 1 }).avg, none)}%</b> of exposure.`;
  if (has(/kid|child|school|baby|infant|toddler/)) return `<b>Kids breathe faster and take in more air per kilo.</b> ${li([`Outdoor play in the <b>${plan.bestTxt}</b> window only, and only if AQI is under ~150`, 'Indoor PE and active play when AQI is higher; keep a purifier in the nursery/bedroom', 'School run on side streets; avoid idling zones at the gate', 'Masks aren’t advised for very young children — keep them indoors instead'])}`;
  if (has(/elder|grand|old age|senior/)) return `<b>Older adults and people with heart/lung conditions are most at risk.</b> ${li(['Keep them indoors with a purifier at peak hours', 'Check in by phone on bad days', 'Have a doctor-approved action plan and medication handy'])}`;
  if (has(/asthma|breath|cough|symptom|health|doctor|sick|chest/)) return `I’m not a doctor. <b>If you or a child has trouble breathing, chest pain, or an asthma attack that reliever medication doesn’t settle, seek urgent care.</b> Otherwise: stay inside, run a filter, use prescribed medicines, and talk to your clinician about a smog action plan.`;
  if (has(/exercis|run|jog|gym|workout|play|outdoor|walk/)) return aqi > 150 ? `At AQI <b>${aqi}</b>, skip outdoor workouts. Try indoor strength/yoga. If you must go out, the best 2-hour window is <b>${plan.bestTxt}</b> (~${Math.round(plan.best.avg)} µg/m³), away from main roads.` : `Go in the <b>${plan.bestTxt}</b> window (~${Math.round(plan.best.avg)} µg/m³) and prefer parks to roadsides. Moving it from 5pm cuts exposure about <b>${pct(simulate(data, p, { shift: 1 }).avg, none)}%</b>.`;
  if (has(/commute|drive|car|bike|motor|scooter|metro|bus|train|office/)) return `<b>${MODES[p.commute].label} today:</b> ${plan.slots[0].actions.slice(-1)[0]} Switching to metro/bus changes exposure about <b>${pct(simulate(data, p, { swap: 1 }).avg, none)}%</b> and saves ~<b>${Math.round(co2Saved(p))} kg CO₂/yr</b> over ${p.km} km each way.`;
  if (has(/heat|wood|coal|fire|burn|incense/)) return `<b>Indoor burning is a top winter pollutant source.</b> ${['wood', 'coal'].includes(p.heating) ? `Stopping it takes about <b>${pct(simulate(data, p, { noburn: 1 }).avg, none)}%</b> off your daily exposure and helps the whole street.` : 'You don’t burn solids — great; keep it that way and avoid incense/candles.'} Use a heat pump, electric heater or layers.`;
  if (has(/plant/)) return 'Houseplants are lovely but remove particles far too slowly to matter in smog. Filtration + sealing + source control are what work.';
  if (has(/cigarette|smok|equivalen/)) return `A rough rule of thumb: a daily average of ~22 µg/m³ PM2.5 ≈ 1 cigarette/day. Your estimated day: <b>${cigs(none).toFixed(1)}</b> cigarettes without changes → <b>${cigs(full).toFixed(1)}</b> with the full plan. It’s a communication aid, not a precise risk calculator.`;
  if (has(/co2|climate|sustain|green|eco|alternativ|carbon/)) { const sw = swaps(p).slice(0, 3); return `<b>Cleaner air and lower carbon go together:</b> ${li(sw.map((x) => `${x.title}${x.co2 ? ` (~${x.co2} kg CO₂/yr)` : ''}`))}`; }
  if (has(/communit|neighb|group|street|school|workplace/)) return `<b>Make it a team sport:</b> ${li(['Post the daily clean-window time in your group chat', 'Start engines-off at the school gate', 'Share one sensor and one DIY filter build-day', 'Check on elders on bad days'])} Use the “Copy neighbourhood brief” button in the Plan section.`;
  if (has(/impact|how much|reduce|reduction|difference|save/)) return `With today’s air and your profile, a typical day exposes you to ~<b>${Math.round(none)} µg/m³</b>. With the full plan: ~<b>${Math.round(full)} µg/m³</b> — about <b>${pct(full, none)}% lower</b>. Try the toggles in the Impact simulator and watch the shield around the house.`;
  if (has(/when|best time|today|now|plan|schedule|what should|routine/)) return `<b>${plan.headline}</b> ${li(plan.slots.map((x) => `<b>${x.label}</b> (${x.range}): ${x.actions[0]}`))}`;
  return `Right now it’s <b>AQI ${aqi} (${cat.name})</b> — PM2.5 ~${Math.round(data.now.pm25)} µg/m³. ${plan.headline} Ask me about masks, purifiers, kids, cooking, commuting, or “what’s my impact?”.`;
}

export function contextSummary(ctx) {
  const { data, profile, plan, loc } = ctx;
  return JSON.stringify({
    location: loc.name + (loc.country ? ', ' + loc.country : ''), dataSource: data.source, aqi: data.now.aqi, pm25: data.now.pm25, pm10: data.now.pm10, no2: data.now.no2,
    temperatureC: data.now.temp, windKmh: data.now.wind, bestOutdoorWindow: plan.bestTxt, bestWindowPm25: Math.round(plan.best.avg),
    worstWindow: `${fmtHour(plan.worst.from)}-${fmtHour(plan.worst.to)}`, profile,
    modelledExposureUgm3: { typicalDay: Math.round(plan.base.avg), fullPlan: Math.round(plan.full.avg) },
    forecastNext24hPm25: series(data).map((x) => `${x.hod}h:${Math.round(x.pm25)}`).join(' '),
  });
}

export async function askClaude(q, ctx, history, key) {
  const system = `You are Aerly, a warm, practical assistant helping families and communities cope with severe winter smog. Use ONLY the live context below for numbers. Give concise, specific, low-emission and low-cost advice, tailored to the household profile, and explain the direct impact of each suggestion with approximate numbers (say they are estimates). Not a doctor: for symptoms, advise seeing a clinician. Keep answers under 170 words, use short bullets.\nCONTEXT: ${contextSummary(ctx)}`;
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: 'claude-sonnet-5-5', max_tokens: 600, system, messages: [...history, { role: 'user', content: q }] }),
  });
  if (!r.ok) throw new Error(`API ${r.status}`);
  const d = await r.json();
  return d.content?.map((b) => b.text || '').join('') || '';
}

export function mdToHtml(t) {
  const esc = t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = esc.split('\n'); let out = ''; let open = false;
  for (const l of lines) {
    const m = l.match(/^\s*[-*•]\s+(.*)/);
    if (m) { if (!open) { out += '<ul>'; open = true; } out += `<li>${m[1]}</li>`; }
    else { if (open) { out += '</ul>'; open = false; } if (l.trim()) out += `<p>${l}</p>`; }
  }
  if (open) out += '</ul>';
  return out.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
}
