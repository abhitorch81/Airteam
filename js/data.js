// Live air-quality + weather via Open-Meteo (free, no key). Falls back to a realistic demo curve offline.
import { aqiFromPm25 } from './engine.js';

export const DEMO_CITIES = [
  { name: 'Delhi', country: 'India', lat: 28.6139, lon: 77.209, base: 190 },
  { name: 'Lahore', country: 'Pakistan', lat: 31.5204, lon: 74.3587, base: 170 },
  { name: 'Beijing', country: 'China', lat: 39.9042, lon: 116.4074, base: 95 },
  { name: 'Kathmandu', country: 'Nepal', lat: 27.7172, lon: 85.324, base: 120 },
  { name: 'Kraków', country: 'Poland', lat: 50.0647, lon: 19.945, base: 55 },
  { name: 'Los Angeles', country: 'USA', lat: 34.0522, lon: -118.2437, base: 22 },
];

const j = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status);
  return r.json();
};

export async function geocode(q) {
  const d = await j(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5&language=en`);
  return (d.results || []).map((r) => ({
    name: r.name, country: r.country || '', admin: r.admin1 || '', lat: r.latitude, lon: r.longitude,
  }));
}

export async function fetchAir(loc) {
  try {
    const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${loc.lat}&longitude=${loc.lon}` +
      `&current=us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone&hourly=pm2_5&forecast_days=2&timezone=auto`;
    const wxUrl = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}` +
      `&current=temperature_2m,relative_humidity_2m,wind_speed_10m&timezone=auto`;
    const [aq, wx] = await Promise.all([j(aqUrl), j(wxUrl).catch(() => null)]);
    const times = aq.hourly.time;
    const hourly = times.map((t, i) => {
      const pm = aq.hourly.pm2_5[i] ?? aq.current.pm2_5 ?? 0;
      return { t, hod: +t.slice(11, 13), pm25: pm, aqi: aqiFromPm25(pm) };
    });
    let nowIdx = times.findIndex((t) => t.slice(0, 13) === aq.current.time.slice(0, 13));
    if (nowIdx < 0) nowIdx = 0;
    const c = aq.current;
    return {
      source: 'live',
      now: {
        aqi: Math.round(c.us_aqi ?? aqiFromPm25(c.pm2_5)), pm25: c.pm2_5, pm10: c.pm10, no2: c.nitrogen_dioxide, o3: c.ozone,
        temp: wx?.current?.temperature_2m, wind: wx?.current?.wind_speed_10m, rh: wx?.current?.relative_humidity_2m,
      },
      hourly, nowIdx,
    };
  } catch (e) {
    console.warn('Live data unavailable, using demo curve', e);
    return demoData(loc);
  }
}

// Winter smog shape: stagnant night/morning peak, midday dip, evening burn/traffic rise.
function demoData(loc) {
  const known = DEMO_CITIES.find((c) => c.name === loc.name);
  const base = known?.base ?? 80;
  const curve = (h) => {
    const m = [1.25, 1.3, 1.3, 1.25, 1.2, 1.2, 1.25, 1.35, 1.3, 1.05, 0.85, 0.7, 0.6, 0.55, 0.55, 0.6, 0.75, 0.95, 1.1, 1.2, 1.25, 1.3, 1.3, 1.3];
    return m[h];
  };
  const nowH = new Date().getHours();
  const hourly = [];
  for (let i = 0; i < 48; i++) {
    const hod = i % 24;
    const wobble = 1 + 0.06 * Math.sin(i * 1.7);
    const pm = Math.max(3, base * curve(hod) * wobble * (i >= 24 ? 0.95 : 1));
    hourly.push({ t: `demo-${i}`, hod, pm25: pm, aqi: aqiFromPm25(pm) });
  }
  const pm = hourly[nowH].pm25;
  return {
    source: 'demo',
    now: { aqi: aqiFromPm25(pm), pm25: pm, pm10: pm * 1.6, no2: 35 + base * 0.15, o3: 18, temp: base > 100 ? 7 : 3, wind: 3.2, rh: 78 },
    hourly, nowIdx: nowH,
  };
}
