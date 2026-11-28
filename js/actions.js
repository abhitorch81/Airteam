/**
 * State-changing actions. UI modules call these instead of mutating `state` directly,
 * which keeps persistence and event emission in one place.
 * @module actions
 */
import * as D from './data.js';
import * as E from './engine.js';
import { emit, state } from './state.js';
import { debounce, store } from './utils.js';

/** Recompute the plan from the current data + profile and notify subscribers. */
export function recomputePlan() {
  if (!state.data) return;
  state.plan = E.buildPlan(state.data, state.profile);
  emit('plan');
  state.mounted = true;
}

const recomputeSoon = debounce(recomputePlan, 120);

/**
 * Load air data for a location (live, or demo when offline) and rebuild the plan.
 * @param {Partial<import('./state.js').Location>} loc
 */
export async function loadLocation(loc) {
  const safe = D.sanitizeLocation(loc);
  if (!safe) throw new Error('Invalid location');
  state.loc = safe;
  store.set('loc', safe);
  emit('loading', true);
  try {
    state.data = await D.fetchAir(safe);
  } finally {
    emit('loading', false);
  }
  state.plan = E.buildPlan(state.data, state.profile);
  emit('data');
  emit('plan');
  state.mounted = true;
}

/** Merge a partial profile, persist it and (debounced) rebuild the plan. */
export function updateProfile(patch) {
  state.profile = E.sanitizeProfile({ ...state.profile, ...patch });
  store.set('profile', state.profile);
  recomputeSoon();
}

/** Replace the impact-simulator choices. */
export function setChoices(choices) {
  state.choices = { ...choices };
  emit('choices');
}

export function toggleChoice(key) {
  if (!E.CHOICES.includes(key)) return;
  setChoices({ ...state.choices, [key]: state.choices[key] ? 0 : 1 });
}
