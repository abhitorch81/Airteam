/**
 * Application state and a tiny event bus.
 * UI modules read `state`, call actions in `actions.js`, and subscribe to events:
 *  - 'data'     a new location/forecast was loaded
 *  - 'plan'     the plan was recomputed (after data or profile changes)
 *  - 'choices'  impact-simulator toggles changed
 *  - 'loading'  payload `true` while a location is being fetched, `false` when done
 * @module state
 */
import { DEMO_CITIES } from './data.js';
import { PRESETS, sanitizeProfile } from './engine.js';
import { store } from './utils.js';

/** @typedef {{ name: string, country: string, lat: number, lon: number }} Location */
/** @typedef {'data'|'plan'|'choices'|'loading'} AppEvent */

export const state = {
  /** @type {Location} */
  loc: store.get('loc', DEMO_CITIES[0]),
  /** @type {import('./data.js').AirData|null} */
  data: null,
  /** @type {ReturnType<import('./engine.js').buildPlan>|null} */
  plan: null,
  /** @type {import('./engine.js').Profile} */
  profile: sanitizeProfile(store.get('profile', {})),
  /** @type {import('./engine.js').Choices} */
  choices: { ...PRESETS.easy },
  /** Chat history sent to Claude (last few turns). @type {{ role: 'user'|'assistant', content: string }[]} */
  chat: [],
  /** True once the first render has happened. */
  mounted: false,
};

const listeners = new Map();

/**
 * Subscribe to an event.
 * @param {AppEvent} event
 * @param {(payload?: unknown) => void} fn
 * @returns {() => void} unsubscribe
 */
export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event).delete(fn);
}

/** @param {AppEvent} event */
export function emit(event, payload) {
  listeners.get(event)?.forEach((fn) => fn(payload));
}

/** Context object handed to the reasoning engine. */
export const engineContext = () => ({ data: state.data, profile: state.profile, plan: state.plan, loc: state.loc });
