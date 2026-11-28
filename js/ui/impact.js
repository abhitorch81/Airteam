/**
 * Impact simulator: presets, toggles and the before/after result card.
 * @module ui/impact
 */
import { setChoices, toggleChoice } from '../actions.js';
import * as E from '../engine.js';
import { on, state } from '../state.js';
import { $, $$, html, prefersReducedMotion, setHtml } from '../utils.js';

const gsap = window.gsap;

export const TOGGLES = [
  { key: 'windows', icon: '🪟', title: 'Seal up, air out once', desc: 'Windows shut except the cleanest hour' },
  { key: 'purifier', icon: '🌀', title: 'Run a HEPA / DIY filter', desc: 'Purifier or Corsi-Rosenthal box' },
  { key: 'mask', icon: '😷', title: 'N95 outdoors & commute', desc: 'Well-fitted respirator' },
  { key: 'shift', icon: '⏱️', title: 'Move outdoor time to the dip', desc: 'Exercise / play in the cleanest hour' },
  { key: 'swap', icon: '🚇', title: 'Take the metro', desc: 'Replace your commute mode' },
  { key: 'cook', icon: '🍳', title: 'Cook cleaner', desc: 'Lid + hood, induction/LPG' },
  { key: 'noburn', icon: '🔥', title: 'No indoor burning', desc: 'Skip wood, coal, incense' },
];
const PRESET_LABELS = [
  ['none', 'Do nothing'],
  ['easy', 'Easy wins'],
  ['full', 'Full plan'],
];

/** True when a toggle cannot apply to this household (e.g. "take the metro" for a metro commuter). */
export const notApplicable = (key, profile) => (key === 'swap' && E.hasCleanCommute(profile)) || (key === 'noburn' && !E.burnsSolidFuel(profile));

const sameChoices = (a, b) => E.CHOICES.every((k) => Boolean(a[k]) === Boolean(b[k]));

/**
 * Render a list of switch buttons. Shared with the 3D Lab panel.
 * @param {HTMLElement} container
 * @param {{ key: string, icon: string, title: string, desc: string }[]} items
 * @param {{ isOn(key: string): boolean, isNa(key: string): boolean, onToggle(key: string): void }} handlers
 */
export function renderSwitches(container, items, { isOn, isNa, onToggle }) {
  setHtml(
    container,
    html`${items.map((t) => {
      const na = isNa(t.key);
      return html` <button
        type="button"
        role="switch"
        aria-checked="${String(isOn(t.key))}"
        aria-disabled="${String(na)}"
        class="tg ${isOn(t.key) ? 'on' : ''} ${na ? 'na' : ''}"
        data-k="${t.key}"
      >
        <span class="e" aria-hidden="true">${t.icon}</span>
        <span><b>${t.title}</b><small>${na ? 'Not applicable to your setup' : t.desc}</small></span>
        <span class="sw" aria-hidden="true"></span>
      </button>`;
    })}`,
  );
  $$('.tg', container).forEach((b) =>
    b.addEventListener('click', () => {
      if (!isNa(b.dataset.k)) onToggle(b.dataset.k);
    }),
  );
}

function renderControls() {
  const presets = $('#presets');
  setHtml(
    presets,
    html`${PRESET_LABELS.map(([key, label]) => html`<button type="button" class="pill ${sameChoices(state.choices, E.PRESETS[key]) ? 'on' : ''}" aria-pressed="${String(sameChoices(state.choices, E.PRESETS[key]))}" data-pre="${key}">${label}</button>`)}`,
  );
  $$('.pill', presets).forEach((b) => b.addEventListener('click', () => setChoices(E.PRESETS[b.dataset.pre])));
  renderSwitches($('#toggles'), TOGGLES, {
    isOn: (k) => Boolean(state.choices[k]),
    isNa: (k) => notApplicable(k, state.profile),
    onToggle: toggleChoice,
  });
}

const tweenNumber = (el, value, decimals = 0, suffix = '') => {
  if (prefersReducedMotion()) {
    el.textContent = value.toFixed(decimals) + suffix;
    return;
  }
  const obj = { v: Number(el.dataset.v || 0) };
  gsap.to(obj, {
    v: value,
    duration: 0.9,
    ease: 'power2.out',
    onUpdate: () => {
      el.textContent = obj.v.toFixed(decimals) + suffix;
      el.dataset.v = String(obj.v);
    },
  });
};

function renderResult(scene) {
  const { data, profile, choices } = state;
  const base = E.simulate(data, profile, {});
  const cur = E.simulate(data, profile, choices);
  const reduction = Math.max(0, 1 - cur.avg / base.avg);

  tweenNumber($('#mBase'), base.avg);
  tweenNumber($('#mNow'), cur.avg);
  tweenNumber($('#mRed'), reduction * 100, 0, '%');
  $('#barBase').style.setProperty('--c', E.catFor(E.aqiFromPm25(base.avg)).color);
  $('#barNow').style.setProperty('--c', E.catFor(E.aqiFromPm25(cur.avg)).color);
  gsap.to('#barBase', { scaleX: 1, duration: 0.8 });
  gsap.to('#barNow', { scaleX: Math.max(0.03, cur.avg / base.avg), duration: 0.9, ease: 'power3.out' });

  const total = cur.avg || 1;
  const stack = $('#stack');
  setHtml(
    stack,
    html`${['home', 'commute', 'outdoor'].map((k, i) => html`<i class="c${i + 1}" data-w="${((cur.parts[k] / total) * 100).toFixed(1)}%" title="${k}: ${cur.parts[k].toFixed(0)} µg/m³"></i>`)}`,
  );
  $$('[data-w]', stack).forEach((el) => (el.style.width = el.dataset.w));
  stack.setAttribute(
    'aria-label',
    `Exposure share: home ${Math.round((cur.parts.home / total) * 100)}%, commute ${Math.round((cur.parts.commute / total) * 100)}%, outdoors ${Math.round((cur.parts.outdoor / total) * 100)}%`,
  );

  const cigsNow = E.cigs(cur.avg);
  const cigsBase = E.cigs(base.avg);
  const count = Math.min(14, Math.ceil(cigsNow));
  const row = $('#cigRow');
  setHtml(
    row,
    html`${Array.from({ length: count }, (_, i) => html`<div class="cg" data-w="${i === count - 1 && cigsNow % 1 ? Math.max(8, (cigsNow % 1) * 34) : 34}px"></div>`)}`,
  );
  $$('[data-w]', row).forEach((el) => (el.style.width = el.dataset.w));
  if (!prefersReducedMotion()) gsap.from('#cigRow .cg', { scaleX: 0, transformOrigin: 'left', stagger: 0.04, duration: 0.35 });
  setHtml(
    $('#cigTxt'),
    html`≈ <b>${cigsNow.toFixed(1)}</b> cigarettes/day of particle load <span class="muted">(vs ${cigsBase.toFixed(1)} on a typical day)</span>`,
  );

  const co2 = Math.round(E.co2Saved(profile));
  $('#co2Txt').textContent = !co2
    ? ''
    : choices.swap
      ? `🌍 Your commute swap also saves ≈ ${co2} kg CO₂ per year.`
      : `🌍 Switching your commute would also save ≈ ${co2} kg CO₂/yr.`;

  scene?.setProtection(reduction * 1.1, cur.avg / base.avg);
}

/**
 * @param {{ setProtection(level: number, innerRatio: number): void } | null} scene
 */
export function initImpact(scene) {
  on('plan', () => {
    renderControls();
    renderResult(scene);
  });
  on('choices', () => {
    renderControls();
    renderResult(scene);
  });
}
