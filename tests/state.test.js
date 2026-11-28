import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emit, engineContext, on, state } from '../js/state.js';
import { DEMO_CITIES } from '../js/data.js';
import { CHOICES, defaultProfile } from '../js/engine.js';

describe('state', () => {
  it('starts from the first demo city and a sanitised default profile', () => {
    assert.deepEqual(state.loc, DEMO_CITIES[0]);
    assert.deepEqual(state.profile, { ...defaultProfile });
    assert.equal(state.data, null);
    assert.equal(state.plan, null);
    assert.ok(
      CHOICES.some((k) => state.choices[k]),
      'easy preset is on by default',
    );
  });

  it('delivers events to subscribers until they unsubscribe', () => {
    const seen = [];
    const off = on('plan', (payload) => seen.push(payload));
    emit('plan', 1);
    emit('plan', 2);
    off();
    emit('plan', 3);
    assert.deepEqual(seen, [1, 2]);
  });

  it('ignores events nobody listens to', () => {
    assert.doesNotThrow(() => emit('choices'));
  });

  it('exposes the engine context', () => {
    const ctx = engineContext();
    assert.equal(ctx.loc, state.loc);
    assert.equal(ctx.profile, state.profile);
    assert.deepEqual(Object.keys(ctx).sort(), ['data', 'loc', 'plan', 'profile']);
  });
});
