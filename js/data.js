/**
 * Air-quality, weather and geocoding data from Open-Meteo (free, no key).
 * Falls back to a realistic winter-smog demo curve when offline.
 * @module data
 */
import { aqiFromPm25 } from './engine.js';
import { fetchJson } from './utils.js';

/**
 * @typedef {Object} AirNow
 * @property {number} aqi
 * @property {number} pm25
 * @property {number} [pm10]
 * @property {number} [no2]
 * @property {number} [o3]
 * @property {number} [temp]
 * @property {number} [wind]
 * @property {number} [rh]
 *
 * @typedef {{ t: string, hod: number, pm25: number, aqi: number }} HourPoint
 *
 * @typedef {Object} AirData
 * @property {'live'|'demo'} source
 * @property {AirNow} now
 * @property {HourPoint[]} hourly
 * @property {number} nowIdx index into `hourly` of the current hour
 */

export const DEMO_CITIES = [
  { name: 'Delhi', country: 'India', lat: 28.6139, lon: 77.209, base: 190 },
  { name: 'Lahore', country: 'Pakistan', lat: 31.5204, lon: 74.3587, base: 170 },
  { name: 'Beijing', country: 'China', lat: 39.9042, lon: 116.4074, base: 95 },
  { name: 'Kathmandu', country: 'Nepal', lat: 27.7172, lon: 85.324, base: 120 },
  { name: 'Kraków', country: 'Poland', lat: 50.0647, lon: 19.945, base: 55 },
  { name: 'Los Angeles', country: 'USA', lat: 34.0522, lon: -118.2437, base: 22 },
];

const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const AIR_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';

/** Finite number or `undefined`. */
const num = (value) => (value == null || value === '' || !Number.isFinite(Number(value)) ? undefined : Number(value));

/** Coerce an untrusted location object into a safe one. */
export function sanitizeLocation(loc) {
  const lat = num(loc?.lat);
  const lon = num(loc?.lon);
  if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return {
    name: String(loc.name ?? 'Unknown').slice(0, 80),
    country: String(loc.country ?? '').slice(0, 80),
    lat,
    lon,
  };
}

/**
 * Search for a place by name.
 * @param {string} query
 * @param {{ fetchImpl?: typeof fetch }} [options]
 */
export async function geocode(query, { fetchImpl } = {}) {
  const q = String(query).trim().slice(0, 100);
  if (q.length < 2) return [];
  const url = `${GEOCODE_URL}?name=${encodeURIComponent(q)}&count=5&language=en`;
  const payload = await fetchJson(url, { fetchImpl });
  return (payload.results || [])
    .map((r) => sanitizeLocation({ name: r.name, country: r.country, lat: r.latitude, lon: r.longitude }))
    .filter(Boolean)
    .map((loc, i) => ({ ...loc, admin: String(payload.results[i]?.admin1 ?? '').slice(0, 80) }));
}

/**
 * Parse Open-Meteo air-quality (+ optional weather) payloads into `AirData`.
 * Throws if the payload is malformed so the caller can fall back to demo data.
 * @returns {AirData}
 */
export function parseLive(aq, wx) {
  const times = aq?.hourly?.time;
  const pmSeries = aq?.hourly?.pm2_5;
  const current = aq?.current;
  if (!Array.isArray(times) || !Array.isArray(pmSeries) || !current) throw new Error('Malformed air-quality payload');

  const currentPm = num(current.pm2_5) ?? 0;
  const hourly = times.map((t, i) => {
    const pm = num(pmSeries[i]) ?? currentPm;
    return { t, hod: Number(String(t).slice(11, 13)) || 0, pm25: pm, aqi: aqiFromPm25(pm) };
  });
  if (!hourly.length) throw new Error('Empty forecast');

  const nowKey = String(current.time ?? '').slice(0, 13);
  const nowIdx = Math.max(
    0,
    times.findIndex((t) => String(t).slice(0, 13) === nowKey),
  );

  return {
    source: 'live',
    now: {
      aqi: Math.round(num(current.us_aqi) ?? aqiFromPm25(currentPm)),
      pm25: currentPm,
      pm10: num(current.pm10),
      no2: num(current.nitrogen_dioxide),
      o3: num(current.ozone),
      temp: num(wx?.current?.temperature_2m),
      wind: num(wx?.current?.wind_speed_10m),
      rh: num(wx?.current?.relative_humidity_2m),
    },
    hourly,
    nowIdx,
  };
}

/**
 * Fetch live air data for a location, or demo data when the network is unavailable.
 * @param {{ name: string, lat: number, lon: number }} loc
 * @param {{ fetchImpl?: typeof fetch, now?: Date }} [options]
 * @returns {Promise<AirData>}
 */
export async function fetchAir(loc, { fetchImpl, now } = {}) {
  try {
    const aqUrl =
      `${AIR_URL}?latitude=${loc.lat}&longitude=${loc.lon}` + '&current=us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone&hourly=pm2_5&forecast_days=2&timezone=auto';
    const wxUrl = `${WEATHER_URL}?latitude=${loc.lat}&longitude=${loc.lon}` + '&current=temperature_2m,relative_humidity_2m,wind_speed_10m&timezone=auto';
    const [aq, wx] = await Promise.all([fetchJson(aqUrl, { fetchImpl }), fetchJson(wxUrl, { fetchImpl }).catch(() => null)]);
    return parseLive(aq, wx);
  } catch (error) {
    console.warn('Live data unavailable, using demo curve:', error?.message ?? error);
    return demoData(loc, now);
  }
}

/** Typical winter-smog diurnal shape: stagnant night/morning peak, midday dip, evening traffic + burning. */
const DIURNAL = [1.25, 1.3, 1.3, 1.25, 1.2, 1.2, 1.25, 1.35, 1.3, 1.05, 0.85, 0.7, 0.6, 0.55, 0.55, 0.6, 0.75, 0.95, 1.1, 1.2, 1.25, 1.3, 1.3, 1.3];

/**
 * Deterministic offline dataset shaped like a real smog day.
 * @param {{ name?: string }} loc
 * @param {Date} [now]
 * @returns {AirData}
 */
export function demoData(loc, now = new Date()) {
  const known = DEMO_CITIES.find((c) => c.name === loc?.name);
  const base = known?.base ?? 80;
  const nowHour = now.getHours();
  const hourly = [];
  for (let i = 0; i < 48; i++) {
    const hod = i % 24;
    const wobble = 1 + 0.06 * Math.sin(i * 1.7);
    const pm = Math.max(3, base * DIURNAL[hod] * wobble * (i >= 24 ? 0.95 : 1));
    hourly.push({ t: `demo-${i}`, hod, pm25: pm, aqi: aqiFromPm25(pm) });
  }
  const pm = hourly[nowHour].pm25;
  return {
    source: 'demo',
    now: { aqi: aqiFromPm25(pm), pm25: pm, pm10: pm * 1.6, no2: 35 + base * 0.15, o3: 18, temp: base > 100 ? 7 : 3, wind: 3.2, rh: 78 },
    hourly,
    nowIdx: nowHour,
  };
}
