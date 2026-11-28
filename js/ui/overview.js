/**
 * Hero, forecast chart, daily plan, hacks and swaps.
 * @module ui/overview
 */
import { loadLocation } from '../actions.js';
import { DEMO_CITIES } from '../data.js';
import * as E from '../engine.js';
import { on, state } from '../state.js';
import { $, $$, html, prefersReducedMotion, setHtml } from '../utils.js';
import { notify } from './status.js';

const gsap = window.gsap;
const fh = E.fmtHour;
const colorOf = (aqi) => E.catFor(aqi).color;
const animated = () => !prefersReducedMotion();
const counter = { aqi: 0 };

/** Apply CSS custom properties from data attributes (keeps inline `style=` out of templates for CSP). */
const applyVars = (root, map) =>
  $$('[data-h],[data-c],[data-w]', root).forEach((el) => {
    Object.entries(map).forEach(([attr, prop]) => {
      if (el.dataset[attr] != null) el.style.setProperty(prop, el.dataset[attr]);
    });
  });

function renderHero(scene) {
  const { data, plan, loc } = state;
  const now = data.now;
  const cat = E.catFor(now.aqi);
  document.documentElement.style.setProperty('--aqi', cat.color);
  $('#locName').textContent = `${loc.name}${loc.country ? ', ' + loc.country : ''}`;
  $('#srcBadge').textContent = data.source === 'live' ? '● live data' : 'demo data (offline)';
  $('#aqiCat').textContent = cat.name;
  $('#aqiSummary').textContent = plan.headline;
  $('#aqiNum').setAttribute('aria-label', `AQI ${now.aqi}, ${cat.name}`);

  if (animated()) {
    gsap.to(counter, { aqi: now.aqi, duration: 1.6, ease: 'power3.out', onUpdate: () => ($('#aqiNum').textContent = String(Math.round(counter.aqi))) });
  } else {
    counter.aqi = now.aqi;
    $('#aqiNum').textContent = String(now.aqi);
  }

  const chip = (label, value, unit = '') => html`<span class="chip"><b>${label}</b> ${Math.round(value ?? 0)}${unit}</span>`;
  const chips = [chip('PM2.5', now.pm25, ' µg/m³'), chip('PM10', now.pm10), chip('NO₂', now.no2), chip('O₃', now.o3)];
  if (now.temp != null)
    chips.push(html`<span class="chip">🌡 ${Math.round(now.temp)}°C</span>`, html`<span class="chip">💨 ${Math.round(now.wind ?? 0)} km/h</span>`);
  if (now.wind != null && now.wind < 8 && now.temp < 12 && now.aqi > 100) {
    chips.push(html`<span class="chip warn">⚠ Cold + calm air = smog trapped near the ground</span>`);
  }
  setHtml($('#pollutants'), html`${chips}`);
  scene?.setAQI(now.aqi, !state.mounted);
  notify(`${loc.name}: AQI ${now.aqi}, ${cat.name}. ${plan.headline}`, { silent: true });
}

function renderChart() {
  const s = E.series(state.data);
  const { best, worst, bestTxt } = state.plan;
  const max = Math.max(60, ...s.map((x) => x.pm25));
  const chart = $('#chart');
  setHtml(
    chart,
    html`${s.map(
      (x, i) =>
        html` <div
          class="bar ${i === best.i || i === best.i + 1 ? 'best' : ''} ${i === 0 ? 'now' : ''}"
          data-h="${((x.pm25 / max) * 100).toFixed(1)}%"
          data-c="${colorOf(x.aqi)}"
          title="${fh(x.hod)} · PM2.5 ${x.pm25.toFixed(0)} µg/m³ · AQI ${x.aqi}"
        >
          <i></i><span>${i % 3 === 0 ? fh(x.hod) : ''}</span>
        </div>`,
    )}`,
  );
  applyVars(chart, { h: '--h', c: '--c' });
  chart.setAttribute(
    'aria-label',
    `24-hour PM2.5 forecast. Cleanest window ${bestTxt} at about ${Math.round(best.avg)} micrograms per cubic metre; worst ${fh(worst.from)} to ${fh(worst.to)} at about ${Math.round(worst.avg)}.`,
  );
  $('#chartMeta').textContent = `Cleanest: ${bestTxt} · worst: ${fh(worst.from)}–${fh(worst.to)}`;
  if (animated()) gsap.from('#chart .bar i', { scaleY: 0, duration: 0.9, stagger: 0.025, ease: 'power3.out' });
}

function renderPlan() {
  const { plan } = state;
  $('#planLede').textContent = plan.headline;
  const timeline = $('#timeline');
  setHtml(
    timeline,
    html`${plan.slots.map(
      (slot) =>
        html` <article class="slot" data-c="${slot.cat.color}" aria-labelledby="slot-${slot.key}">
          <div class="slot-top">
            <div>
              <h3 id="slot-${slot.key}">${slot.label}</h3>
              <span class="rng">${slot.range}</span>
            </div>
            <span class="icon" aria-hidden="true">${slot.icon}</span>
          </div>
          <div class="lvl"><i aria-hidden="true"></i>AQI ~${slot.aqi} · ${slot.cat.name}</div>
          <ul>
            ${slot.actions.map((a) => html`<li>${a}</li>`)}
          </ul>
          <div class="gain">Full plan cuts exposure in this block by ~${Math.round(slot.gain * 100)}%</div>
        </article>`,
    )}`,
  );
  applyVars(timeline, { c: '--c' });
  if (animated() && state.mounted) gsap.from('.slot', { y: 24, opacity: 0, stagger: 0.08, duration: 0.6, ease: 'power2.out' });
}

function renderHacksAndSwaps() {
  const impactDots = (n) => [1, 2, 3].map((i) => html`<i class="${i <= n ? 'f' : ''}"></i>`);
  setHtml(
    $('#hackGrid'),
    html`${E.hacks(state.profile).map(
      (h) =>
        html` <article class="card">
          <div class="ic" aria-hidden="true">${h.icon}</div>
          <h3>${h.title}</h3>
          <p>${h.desc}</p>
          <div class="gainl">${h.gain}</div>
          <div class="meta">
            <span class="tag">${h.tag}</span><span class="tag">Effort: ${h.effort}</span><span class="tag">Cost: ${h.cost}</span>
            <span class="dots" role="img" aria-label="Impact ${h.impact} of 3">${impactDots(h.impact)}</span>
          </div>
        </article>`,
    )}`,
  );
  setHtml(
    $('#swapGrid'),
    html`${E.swaps(state.profile).map(
      (s) =>
        html` <article class="card">
          <div class="ic" aria-hidden="true">${s.icon}</div>
          <h3>${s.title}</h3>
          <p>${s.desc}</p>
          ${s.co2 ? html`<div class="co2b">−${s.co2} kg CO₂/yr</div>` : ''}
          <div class="gainl">${s.pm}</div>
          <p class="muted">${s.how}</p>
        </article>`,
    )}`,
  );
  if (animated() && state.mounted) gsap.from('.card', { y: 20, opacity: 0, stagger: 0.04, duration: 0.5, ease: 'power2.out' });
}

function renderDemoChips() {
  const group = $('#demoChips');
  setHtml(group, html`${DEMO_CITIES.map((c, i) => html`<button type="button" data-i="${i}">${c.name}</button>`)}`);
  $$('button', group).forEach((b) =>
    b.addEventListener('click', () => loadLocation(DEMO_CITIES[Number(b.dataset.i)]).catch(() => notify('Could not load that city.'))),
  );
}

/**
 * @param {{ setAQI(aqi: number, instant: boolean): void } | null} scene
 */
export function initOverview(scene) {
  renderDemoChips();
  on('loading', (busy) => {
    $('#aqiNum').classList.toggle('busy', Boolean(busy));
  });
  on('plan', () => {
    renderHero(scene);
    renderChart();
    renderPlan();
    renderHacksAndSwaps();
    window.ScrollTrigger?.refresh();
  });
}
