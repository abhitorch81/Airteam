/** Shared fixtures for the Node test suite. */
import { demoData } from '../js/data.js';
import { buildPlan, defaultProfile } from '../js/engine.js';

/** Fixed clock so plans are deterministic: 18:00 on a winter evening. */
export const NOW = new Date(2026, 0, 15, 18, 0, 0);

export const LOC = { name: 'Delhi', country: 'India', lat: 28.61, lon: 77.21 };

export const profileWith = (patch = {}) => ({ ...defaultProfile, people: [...defaultProfile.people], ...patch });

export function fixture(patch = {}) {
  const data = demoData(LOC, NOW);
  const profile = profileWith(patch);
  const plan = buildPlan(data, profile);
  return { data, profile, plan, loc: LOC };
}

/** A fetch stub returning canned JSON per URL substring. */
export function fakeFetch(routes, { status = 200 } = {}) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    const match = Object.keys(routes).find((key) => url.includes(key));
    if (!match) return { ok: false, status: 404, json: async () => ({}) };
    const body = typeof routes[match] === 'function' ? routes[match](url, init) : routes[match];
    return { ok: status < 400, status, json: async () => body };
  };
  impl.calls = calls;
  return impl;
}
