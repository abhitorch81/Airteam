import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as E from '../js/engine.js';
import { fixture, profileWith } from './helpers.js';

describe('AQI scale', () => {
  it('maps EPA 2024 PM2.5 breakpoints to AQI', () => {
    assert.equal(E.aqiFromPm25(0), 0);
    assert.equal(E.aqiFromPm25(9), 50);
    assert.equal(E.aqiFromPm25(35.4), 100);
    assert.equal(E.aqiFromPm25(55.4), 150);
    assert.equal(E.aqiFromPm25(125.4), 200);
    assert.equal(E.aqiFromPm25(225.4), 300);
    assert.equal(E.aqiFromPm25(325.4), 500);
  });

  it('is monotonic, clamps at 500 and tolerates bad input', () => {
    let prev = -1;
    for (let pm = 0; pm <= 400; pm += 0.7) {
      const aqi = E.aqiFromPm25(pm);
      assert.ok(aqi >= prev, `AQI should not decrease at ${pm}`);
      prev = aqi;
    }
    assert.equal(E.aqiFromPm25(9999), 500);
    assert.equal(E.aqiFromPm25(-5), 0);
    assert.equal(E.aqiFromPm25('nonsense'), 0);
    assert.equal(E.aqiFromPm25(undefined), 0);
  });

  it('categorises AQI values', () => {
    assert.equal(E.catFor(0).name, 'Good');
    assert.equal(E.catFor(50).name, 'Good');
    assert.equal(E.catFor(51).name, 'Moderate');
    assert.equal(E.catFor(150).lvl, 2);
    assert.equal(E.catFor(301).name, 'Hazardous');
    assert.equal(E.catFor(5000).name, 'Hazardous');
  });

  it('converts to cigarette equivalents with the 22 µg/m³ rule', () => {
    assert.equal(E.cigs(22), 1);
    assert.equal(E.cigs(0), 0);
  });
});

describe('profile', () => {
  it('sanitizes untrusted profile objects', () => {
    const p = E.sanitizeProfile({ people: ['kids', '<script>', 'elderly'], commute: 'rocket', km: '999', heating: 'wood', cooking: 42, purifier: 'yes' });
    assert.deepEqual(p.people, ['kids', 'elderly']);
    assert.equal(p.commute, E.defaultProfile.commute);
    assert.equal(p.km, 40);
    assert.equal(p.heating, 'wood');
    assert.equal(p.cooking, E.defaultProfile.cooking);
    assert.equal(p.purifier, true);
    assert.equal(p.hood, false);
  });

  it('falls back to defaults for empty input and never mutates defaults', () => {
    const p = E.sanitizeProfile();
    assert.deepEqual(p, { ...E.defaultProfile });
    p.people.push('kids');
    assert.ok(!E.defaultProfile.people.includes('kids') || E.defaultProfile.people.length !== p.people.length);
    assert.ok(Object.isFrozen(E.defaultProfile));
  });

  it('detects sensitive households and fuel/commute types', () => {
    assert.equal(E.isSensitive(profileWith({ people: ['adults'] })), false);
    assert.equal(E.isSensitive(profileWith({ people: ['kids'] })), true);
    assert.equal(E.burnsSolidFuel(profileWith({ heating: 'wood' })), true);
    assert.equal(E.burnsSolidFuel(profileWith({ heating: 'electric' })), false);
    assert.equal(E.hasCleanCommute(profileWith({ commute: 'metro' })), true);
    assert.equal(E.hasCleanCommute(profileWith({ commute: 'car' })), false);
  });
});

describe('forecast helpers', () => {
  it('formats hours in 12h clock', () => {
    assert.equal(E.fmtHour(0), '12am');
    assert.equal(E.fmtHour(9), '9am');
    assert.equal(E.fmtHour(12), '12pm');
    assert.equal(E.fmtHour(23), '11pm');
  });

  it('returns a 24-point series starting now', () => {
    const { data } = fixture();
    const s = E.series(data);
    assert.equal(s.length, 24);
    assert.equal(s[0].hod, data.hourly[data.nowIdx].hod);
  });

  it('pads short forecasts to 24 points', () => {
    const hourly = [8, 9, 10].map((hod) => ({ hod, pm25: 10, aqi: 50, t: '' }));
    assert.equal(E.series({ hourly, nowIdx: 0 }).length, 24);
  });

  it('finds the cleanest daytime window and the dirtiest 3 hours', () => {
    const { data } = fixture();
    const s = E.series(data);
    const best = E.bestWindow(s);
    assert.ok(best.from >= 6 && best.to <= 21, 'best window must be in daytime');
    const worst = E.worstWindow(s);
    assert.ok(worst.avg >= best.avg);
  });
});

describe('exposure model', () => {
  it('every protection reduces or keeps exposure', () => {
    const { data } = fixture();
    const profile = profileWith({ heating: 'gas', cooking: 'gas', commute: 'car', people: ['kids'] });
    const base = E.simulate(data, profile, {}).avg;
    for (const key of E.CHOICES.filter((k) => k !== 'noburn')) {
      const withOne = E.simulate(data, profile, { [key]: 1 }).avg;
      assert.ok(withOne <= base + 1e-9, `${key} should not raise exposure (${withOne} > ${base})`);
    }
    const wood = profileWith({ heating: 'wood', cooking: 'biomass', commute: 'car' });
    const woodBase = E.simulate(data, wood, {}).avg;
    assert.ok(E.simulate(data, wood, { noburn: 1 }).avg < woodBase, 'no-burn helps solid-fuel homes');
    assert.ok(E.simulate(data, wood, E.PRESETS.full).avg < woodBase * 0.6, 'full plan should cut exposure substantially');
  });

  it('splits exposure into home, commute and outdoor parts that sum to the average', () => {
    const { data, profile } = fixture();
    const r = E.simulate(data, profile, {});
    const sum = r.parts.home + r.parts.commute + r.parts.outdoor;
    assert.ok(Math.abs(sum - r.avg) < 1e-9);
    assert.equal(r.ser.length, 24);
    assert.ok(r.ser.every((x) => ['home', 'commute', 'outdoor'].includes(x.kind)));
  });

  it('work-from-home has no commute exposure', () => {
    const { data } = fixture();
    const r = E.simulate(data, profileWith({ commute: 'wfh' }), {});
    assert.equal(r.parts.commute, 0);
  });

  it('swap only changes mode for dirty commutes', () => {
    const { data } = fixture();
    assert.equal(E.simulate(data, profileWith({ commute: 'car' }), { swap: 1 }).mode, 'metro');
    assert.equal(E.simulate(data, profileWith({ commute: 'metro' }), { swap: 1 }).mode, 'metro');
  });

  it('estimates CO₂ savings only when a cleaner commute exists', () => {
    assert.ok(E.co2Saved(profileWith({ commute: 'car', km: 10 })) > 0);
    assert.equal(E.co2Saved(profileWith({ commute: 'metro', km: 10 })), 0);
  });

  it('room levels respond to each protection', () => {
    const base = E.roomLevels(100, { cookType: 'biomass', burnPossible: true });
    assert.ok(base.living > 100 * 0.85);
    assert.ok(E.roomLevels(100, { sealed: true, cookType: 'biomass', burnPossible: true }).living < base.living);
    assert.ok(E.roomLevels(100, { purifier: true, cookType: 'biomass', burnPossible: true }).bed < base.bed);
    assert.ok(E.roomLevels(100, { clean: true, cookType: 'biomass', burnPossible: true }).cook < base.cook);
    assert.equal(E.roomLevels(100, { noburn: true, cookType: 'biomass', burnPossible: true }).burn, 0);
    assert.equal(E.roomLevels(100, { cookType: 'none', burnPossible: false }).cook, 0);
  });
});

describe('plan, hacks and swaps', () => {
  it('builds four slots with advice and gains', () => {
    const { plan } = fixture();
    assert.equal(plan.slots.length, 4);
    for (const slot of plan.slots) {
      assert.ok(slot.actions.length >= 2, `${slot.key} needs actions`);
      assert.ok(slot.gain >= 0 && slot.gain <= 1);
      assert.ok(slot.cat.name);
    }
    assert.match(plan.headline, /\d/);
    assert.ok(plan.full.avg <= plan.base.avg);
  });

  it('adds sensitive-group advice when children are at home', () => {
    const kids = fixture({ people: ['kids'] });
    assert.equal(kids.plan.sensitive, true);
    const text = kids.plan.slots
      .flatMap((s) => s.actions)
      .join(' ')
      .toLowerCase();
    assert.match(text, /kid|child|school|play/);
  });

  it('ranks hacks and swaps for the household', () => {
    const wood = E.hacks(profileWith({ heating: 'wood', cooking: 'biomass' }));
    assert.ok(wood.length >= 5);
    assert.ok(wood.every((h) => h.title && h.desc && h.impact >= 0 && h.impact <= 3));
    const swaps = E.swaps(profileWith({ commute: 'car', heating: 'wood' }));
    assert.ok(
      swaps.some((s) => s.co2 > 0),
      'car commuters get a CO₂ swap',
    );
    const hasPurifier = E.hacks(profileWith({ purifier: true }))
      .map((h) => h.title)
      .join(' ');
    assert.doesNotMatch(hasPurifier, /Corsi-Rosenthal/i);
  });
});

describe('local Q&A', () => {
  const ctx = fixture({ heating: 'wood', commute: 'car', people: ['kids'] });
  const cases = [
    ['Do masks really help?', /N95/],
    ['Should I buy a purifier?', /filter/i],
    ['When should I open the windows?', /cleanest 2 hours/i],
    ['Is cooking a problem?', /Cooking/],
    ['Can my kids play outside?', /Kids/],
    ['Is it good for exercise now?', /window|AQI/],
    ['Should I drive?', /commute|metro/i],
    ['What about our wood fire?', /burning/i],
    ['How many cigarettes is this?', /cigarette/],
    ['What is my impact?', /lower/],
    ['What should I do today?', /Morning|Midday|Evening|Night/],
    ['Tell me a joke', /AQI \d+/],
  ];
  for (const [q, re] of cases) {
    it(`answers "${q}"`, () => assert.match(E.answer(q, ctx), re));
  }

  it('never echoes the question back into the HTML answer', () => {
    const evil = '<img src=x onerror=alert(1)>';
    assert.doesNotMatch(E.answer(evil, ctx), /onerror/);
  });

  it('summarises context as compact JSON', () => {
    const summary = JSON.parse(E.contextSummary(ctx));
    assert.equal(summary.location, 'Delhi, India');
    assert.equal(typeof summary.aqi, 'number');
    assert.match(summary.forecastNext24hPm25, /^\d+h:\d+/);
  });
});

describe('mdToHtml', () => {
  it('renders paragraphs, bullets and bold', () => {
    const out = E.mdToHtml('Hello **world**\n- one\n- two\n\nBye');
    assert.equal(out, '<p>Hello <b>world</b></p><ul><li>one</li><li>two</li></ul><p>Bye</p>');
  });

  it('escapes HTML from the model', () => {
    const out = E.mdToHtml('<script>alert(1)</script> & **x**');
    assert.doesNotMatch(out, /<script>/);
    assert.match(out, /&lt;script&gt;/);
    assert.match(out, /&amp;/);
  });
});
