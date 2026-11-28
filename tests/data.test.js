import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as D from '../js/data.js';
import { fakeFetch, LOC, NOW } from './helpers.js';

const AQ = {
  current: { time: '2026-01-15T18:00', us_aqi: 180, pm2_5: 110, pm10: 200, nitrogen_dioxide: 40, ozone: 20 },
  hourly: {
    time: Array.from({ length: 48 }, (_, i) => `2026-01-${15 + Math.floor(i / 24)}T${String(i % 24).padStart(2, '0')}:00`),
    pm2_5: Array.from({ length: 48 }, (_, i) => 80 + (i % 24)),
  },
};
const WX = { current: { temperature_2m: 9, relative_humidity_2m: 70, wind_speed_10m: 4 } };

describe('sanitizeLocation', () => {
  it('accepts valid coordinates and trims strings', () => {
    const loc = D.sanitizeLocation({ name: 'x'.repeat(200), country: 'IN', lat: '28.6', lon: 77.2 });
    assert.equal(loc.name.length, 80);
    assert.equal(loc.lat, 28.6);
    assert.equal(loc.lon, 77.2);
  });

  it('rejects out-of-range or missing coordinates', () => {
    assert.equal(D.sanitizeLocation({ lat: 91, lon: 0 }), null);
    assert.equal(D.sanitizeLocation({ lat: 0, lon: -181 }), null);
    assert.equal(D.sanitizeLocation({ lat: 'abc', lon: 1 }), null);
    assert.equal(D.sanitizeLocation(null), null);
  });
});

describe('demoData', () => {
  it('is deterministic, 48 hours long and starts at the current hour', () => {
    const a = D.demoData(LOC, NOW);
    const b = D.demoData(LOC, NOW);
    assert.deepEqual(a, b);
    assert.equal(a.source, 'demo');
    assert.equal(a.hourly.length, 48);
    assert.equal(a.hourly[a.nowIdx].hod, NOW.getHours());
    assert.ok(a.now.aqi > 0);
  });

  it('uses the preset base level for known cities and a default otherwise', () => {
    const delhi = D.demoData({ name: 'Delhi' }, NOW).now.pm25;
    const nowhere = D.demoData({ name: 'Nowhere' }, NOW).now.pm25;
    assert.ok(delhi > nowhere);
  });
});

describe('parseLive', () => {
  it('parses Open-Meteo payloads', () => {
    const data = D.parseLive(AQ, WX);
    assert.equal(data.source, 'live');
    assert.equal(data.now.aqi, 180);
    assert.equal(data.now.pm25, 110);
    assert.equal(data.now.temp, 9);
    assert.equal(data.now.wind, 4);
    assert.equal(data.nowIdx, 18);
    assert.equal(data.hourly.length, 48);
    assert.equal(data.hourly[5].hod, 5);
  });

  it('works without weather and fills missing hourly values', () => {
    const aq = structuredClone(AQ);
    aq.hourly.pm2_5[3] = null;
    const data = D.parseLive(aq, null);
    assert.equal(data.now.temp, undefined);
    assert.equal(data.hourly[3].pm25, 110);
  });

  it('throws on malformed payloads', () => {
    assert.throws(() => D.parseLive({}, null));
    assert.throws(() => D.parseLive({ hourly: { time: [], pm2_5: [] }, current: {} }, null));
  });
});

describe('fetchAir', () => {
  it('returns live data when both requests succeed', async () => {
    const fetchImpl = fakeFetch({ 'air-quality-api': AQ, 'api.open-meteo.com': WX });
    const data = await D.fetchAir(LOC, { fetchImpl, now: NOW });
    assert.equal(data.source, 'live');
    assert.equal(fetchImpl.calls.length, 2);
    assert.match(fetchImpl.calls[0].url, /latitude=28\.61&longitude=77\.21/);
  });

  it('falls back to demo data when the network fails', async () => {
    const fetchImpl = async () => {
      throw new Error('offline');
    };
    const data = await D.fetchAir(LOC, { fetchImpl, now: NOW });
    assert.equal(data.source, 'demo');
  });

  it('falls back to demo data on HTTP errors', async () => {
    const fetchImpl = fakeFetch({ 'air-quality-api': {}, 'api.open-meteo.com': WX }, { status: 500 });
    const data = await D.fetchAir(LOC, { fetchImpl, now: NOW });
    assert.equal(data.source, 'demo');
  });

  it('still returns live air data when only weather fails', async () => {
    const fetchImpl = fakeFetch({ 'air-quality-api': AQ });
    const data = await D.fetchAir(LOC, { fetchImpl, now: NOW });
    assert.equal(data.source, 'live');
    assert.equal(data.now.temp, undefined);
  });
});

describe('geocode', () => {
  it('maps results to sanitized locations', async () => {
    const fetchImpl = fakeFetch({
      geocoding: {
        results: [
          { name: 'Lahore', country: 'Pakistan', admin1: 'Punjab', latitude: 31.5, longitude: 74.3 },
          { name: 'Bad', latitude: 999, longitude: 0 },
        ],
      },
    });
    const results = await D.geocode('lah', { fetchImpl });
    assert.equal(results.length, 1);
    assert.deepEqual(results[0], { name: 'Lahore', country: 'Pakistan', lat: 31.5, lon: 74.3, admin: 'Punjab' });
    assert.match(fetchImpl.calls[0].url, /name=lah/);
  });

  it('url-encodes the query and skips short queries', async () => {
    const fetchImpl = fakeFetch({ geocoding: { results: [] } });
    assert.deepEqual(await D.geocode('a', { fetchImpl }), []);
    assert.equal(fetchImpl.calls.length, 0);
    await D.geocode('São Paulo&x=1', { fetchImpl });
    assert.match(fetchImpl.calls[0].url, /name=S%C3%A3o%20Paulo%26x%3D1/);
  });
});
