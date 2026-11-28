/**
 * DOM-level tests for the UI modules, run against the real index.html in jsdom.
 * GSAP is stubbed (tweens apply instantly) and reduced motion is on, so rendering is synchronous.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { click, document, input, key, tick, window } from './dom-env.js';
import { a11yViolations } from './a11y-rules.js';
import { fakeFetch, LOC, NOW } from './helpers.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

// Imported after dom-env installed the globals.
const { state, emit } = await import('../js/state.js');
const { loadLocation, setChoices } = await import('../js/actions.js');
const { demoData } = await import('../js/data.js');
const E = await import('../js/engine.js');
const { initProfile } = await import('../js/ui/profile.js');
const { initOverview } = await import('../js/ui/overview.js');
const { initImpact } = await import('../js/ui/impact.js');
const { initLocation } = await import('../js/ui/location.js');
const { initChat, openChat, closeChat } = await import('../js/ui/chat.js');
const { initLabPanel } = await import('../js/ui/lab-panel.js');
const { initBrief, buildBrief } = await import('../js/ui/brief.js');
const { initTour } = await import('../js/ui/tour.js');
const { notify } = await import('../js/ui/status.js');
const { openDialog } = await import('../js/ui/dialog.js');

/** Seed state with deterministic demo data and render everything once. */
function seed() {
  state.loc = LOC;
  state.data = demoData(LOC, NOW);
  state.plan = E.buildPlan(state.data, state.profile);
  emit('data');
  emit('plan');
  state.mounted = true;
}

before(() => {
  initProfile();
  initOverview(null);
  initImpact(null);
  initLocation();
  initChat();
  initLabPanel(null);
  initBrief();
  initTour();
  seed();
});

after(() => window.close());

describe('overview', () => {
  it('renders hero, chart, plan, hacks and swaps from state', () => {
    assert.equal($('#locName').textContent, 'Delhi, India');
    assert.equal($('#aqiNum').textContent, String(state.data.now.aqi));
    assert.match($('#aqiNum').getAttribute('aria-label'), /^AQI \d+, /);
    assert.equal($$('#chart .bar').length, 24);
    assert.match($('#chart').getAttribute('aria-label'), /Cleanest window/);
    assert.equal($$('#timeline .slot').length, 4);
    assert.ok($$('#hackGrid .card').length >= 5);
    assert.ok($$('#swapGrid .card').length >= 3);
    assert.equal($$('#demoChips button').length, 6);
  });

  it('sets chart bar heights through CSS variables, never style attributes in markup', () => {
    const bar = $('#chart .bar');
    assert.match(bar.style.getPropertyValue('--h'), /%$/);
    assert.match(bar.style.getPropertyValue('--c'), /^#/);
  });

  it('marks the AQI as busy while loading', () => {
    emit('loading', true);
    assert.ok($('#aqiNum').classList.contains('busy'));
    emit('loading', false);
    assert.ok(!$('#aqiNum').classList.contains('busy'));
  });
});

describe('profile form', () => {
  it('renders labelled controls with current values', () => {
    assert.equal($('#prof-commute').value, state.profile.commute);
    assert.equal($('label[for="prof-heating"]').textContent, 'Home heating');
    assert.equal($('#km').getAttribute('aria-valuetext'), `${state.profile.km} km`);
    assert.deepEqual(a11yViolations(document), []);
  });

  it('toggles household members with aria-pressed and updates state', () => {
    const pill = $('[data-p="elderly"]');
    assert.equal(pill.getAttribute('aria-pressed'), 'false');
    click(pill);
    assert.equal(pill.getAttribute('aria-pressed'), 'true');
    assert.ok(state.profile.people.includes('elderly'));
    click(pill);
    assert.ok(!state.profile.people.includes('elderly'));
  });

  it('updates the distance label and rebuilds the plan (debounced)', async () => {
    const before = state.plan;
    input($('#km'), '25');
    assert.equal($('#kmv').textContent, '25');
    assert.equal($('#km').getAttribute('aria-valuetext'), '25 km');
    assert.equal(state.profile.km, 25);
    await tick(200);
    assert.notEqual(state.plan, before, 'plan recomputed after debounce');
  });
});

describe('impact simulator', () => {
  it('renders switches with boolean aria state', () => {
    const switches = $$('#toggles [role=switch]');
    assert.equal(switches.length, E.CHOICES.length);
    for (const s of switches) assert.match(s.getAttribute('aria-checked'), /^(true|false)$/);
  });

  it('flips a switch and lowers modelled exposure', () => {
    setChoices({});
    const base = Number($('#mNow').textContent);
    click($('#toggles [data-k="purifier"]'));
    assert.equal($('#toggles [data-k="purifier"]').getAttribute('aria-checked'), 'true');
    assert.ok(Number($('#mNow').textContent) < base);
    assert.match($('#mRed').textContent, /\d+%/);
  });

  it('disables toggles that do not apply to the household', () => {
    $('#prof-commute').value = 'metro';
    $('#prof-commute').dispatchEvent(new window.Event('change', { bubbles: true }));
    return tick(200).then(() => {
      const swap = $('#toggles [data-k="swap"]');
      assert.equal(swap.getAttribute('aria-disabled'), 'true');
      const before = swap.getAttribute('aria-checked');
      click(swap);
      assert.equal(swap.getAttribute('aria-checked'), before, 'click on a disabled switch is ignored');
      $('#prof-commute').value = 'car';
      $('#prof-commute').dispatchEvent(new window.Event('change', { bubbles: true }));
      return tick(200);
    });
  });

  it('presets select the matching pill', () => {
    click($('[data-pre="full"]'));
    assert.equal($('[data-pre="full"]').getAttribute('aria-pressed'), 'true');
    assert.ok(E.CHOICES.every((k) => state.choices[k]));
    assert.equal($$('#stack i').length, 3);
  });
});

describe('city search', () => {
  it('shows results as listbox options, supports keyboard and loads the chosen city', async () => {
    globalThis.fetch = fakeFetch({
      geocoding: { results: [{ name: 'Lahore', country: 'Pakistan', admin1: 'Punjab', latitude: 31.5, longitude: 74.3 }] },
    });
    const box = $('#locInput');
    input(box, 'Lah');
    await tick(400);
    assert.equal(box.getAttribute('aria-expanded'), 'true');
    const options = $$('#locResults [role=option]');
    assert.equal(options.length, 1);
    assert.match(options[0].textContent, /Lahore/);

    key(box, 'ArrowDown');
    assert.equal(document.activeElement, options[0]);
    key(options[0], 'Escape');
    assert.equal($('#locResults').hidden, true);

    input(box, 'Lah');
    await tick(400);
    key($('#locResults [role=option]'), 'Enter');
    await tick(50);
    assert.equal(state.loc.name, 'Lahore');
    assert.equal(state.data.source, 'demo', 'air-quality calls are not stubbed, so demo data is used');
    assert.equal($('#locName').textContent, 'Lahore, Pakistan');
  });

  it('tells the user when geocoding is offline', async () => {
    globalThis.fetch = async () => {
      throw new Error('offline');
    };
    input($('#locInput'), 'Par');
    await tick(400);
    assert.match($('#locResults').textContent, /internet connection/);
  });

  it('loadLocation rejects bad coordinates', async () => {
    await assert.rejects(loadLocation({ name: 'x', lat: 999, lon: 0 }), /Invalid location/);
  });
});

describe('assistant drawer', () => {
  it('opens as a dialog, answers locally, escapes user input and closes on Escape', async () => {
    const chat = $('#chat');
    assert.ok(chat.hasAttribute('inert'), 'closed drawer is inert');
    openChat();
    await tick(80);
    assert.equal(chat.getAttribute('aria-hidden'), 'false');
    assert.ok(!chat.hasAttribute('inert'));
    assert.equal($('#fab').getAttribute('aria-expanded'), 'true');
    assert.match($('#chatLog .msg.bot').textContent, /AQI \d+/);

    $('#chatInput').value = 'Do masks help? <img src=x onerror=alert(1)>';
    $('#chatForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await tick(600);
    const mine = $('#chatLog .msg.me');
    assert.ok(!mine.querySelector('img'), 'user markup is escaped');
    assert.match($$('#chatLog .msg.bot').at(-1).textContent, /N95/);

    key(chat, 'Escape');
    await tick(10);
    assert.ok(chat.hasAttribute('inert'));
    assert.equal($('#fab').getAttribute('aria-expanded'), 'false');
  });

  it('rejects malformed API keys and never stores them', () => {
    openChat();
    click($('#keyBtn'));
    assert.equal($('#keyBox').hidden, false);
    $('#keyInput').value = 'not-a-key';
    click($('#keySave'));
    assert.equal(window.sessionStorage.getItem('aerly.key'), null);
    assert.match($('#toast').textContent, /does not look like/);
    click($('#keyClear'));
    closeChat();
  });
});

describe('3D Lab panel', () => {
  it('fails gracefully when WebGL/Three.js cannot load', async () => {
    click($('#labBtn'));
    await tick(100);
    assert.match($('#toast').textContent, /could not start/i);
    assert.equal($('#lab').hidden, true);
    assert.ok(!$('#main').hasAttribute('inert'), 'page is interactive again');
  });
});

describe('brief, tour and status', () => {
  it('copies the brief or shows it for manual copy', async () => {
    assert.match(buildBrief(), /Neighbourhood air brief — Lahore/);
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async () => {} }, configurable: true });
    click($('#briefBtn'));
    await tick(10);
    assert.match($('#toast').textContent, /copied/);
    Object.defineProperty(window.navigator, 'clipboard', {
      value: {
        writeText: async () => {
          throw new Error('denied');
        },
      },
      configurable: true,
    });
    click($('#briefBtn'));
    await tick(10);
    assert.equal($('#briefText').hidden, false);
    assert.match($('#briefText').value, /AQI \d+/);
  });

  it('explains when speech is unsupported', () => {
    click($('#tourBtn'));
    assert.match($('#toast').textContent, /Speech isn’t supported/);
  });

  it('announces status to the live region and hides silent messages', async () => {
    notify('Hello world', { silent: true });
    await tick(40);
    assert.equal($('#liveStatus').textContent, 'Hello world');
    notify('Visible', { ms: 20 });
    assert.equal($('#toast').hidden, false);
    await tick(40);
    assert.equal($('#toast').hidden, true);
  });
});

describe('dialog helper', () => {
  it('traps focus, closes on Escape and restores focus', async () => {
    const opener = $('#openChat');
    opener.focus();
    const dialog = $('#lab');
    dialog.hidden = false;
    let closed = false;
    const close = openDialog(dialog, { modal: true, initialFocus: $('#labClose'), onClose: () => (closed = true), inertTargets: [$('#main')] });
    await tick(80);
    assert.equal(document.activeElement, $('#labClose'));
    assert.ok($('#main').hasAttribute('inert'));
    key(dialog, 'Escape');
    assert.equal(closed, true);
    close();
    assert.ok(!$('#main').hasAttribute('inert'));
    assert.equal(document.activeElement, opener);
    dialog.hidden = true;
  });

  it('rendered page still has no accessibility violations', () => {
    assert.deepEqual(a11yViolations(document), []);
  });
});
