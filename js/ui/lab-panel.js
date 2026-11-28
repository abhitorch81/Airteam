/**
 * 3D Home Air Lab overlay: wires the side panel to the Three.js lab scene (loaded lazily).
 * @module ui/lab-panel
 */
import * as E from '../engine.js';
import { state } from '../state.js';
import { $, $$, $canvas, $input, html, prefersReducedMotion, setHtml, targetInput } from '../utils.js';
import { closeChat } from './chat.js';
import { openDialog } from './dialog.js';
import { renderSwitches } from './impact.js';
import { notify } from './status.js';

const gsap = window.gsap;

const LAB_TOGGLES = [
  { key: 'sealed', icon: '🪟', title: 'Seal up windows', desc: 'Shut at peak hours, seal gaps' },
  { key: 'purifier', icon: '🌀', title: 'Bedroom HEPA / DIY filter', desc: 'Door closed, run 30 min before bed' },
  { key: 'clean', icon: '🍳', title: 'Cook cleaner', desc: 'Lid + hood, induction / clean LPG' },
  { key: 'noburn', icon: '🔥', title: 'No indoor burning', desc: 'Electric heater instead of wood/coal' },
];

let lab = null;
let HOT = null;
let isOpen = false;
let closeHandle = null;
/** Lab-local state: outdoor level plus the four protections. */
let labState = null;

const modelInput = () => ({
  ...labState,
  cookType: ['biomass', 'gas'].includes(state.profile.cooking) ? state.profile.cooking : 'none',
  burnPossible: E.burnsSolidFuel(state.profile),
});

function render() {
  const input = modelInput();
  const levels = lab.apply(input);
  const reading = (label, value) => {
    const aqi = E.aqiFromPm25(value);
    return html`<div class="read"><small>${label}</small><b data-c="${E.catFor(aqi).color}">${Math.round(value)}</b><span>AQI ~${aqi}</span></div>`;
  };
  const reads = $('#labReads');
  setHtml(reads, html`${reading('Outside', levels.out)}${reading('Living', levels.living)}${reading('Bedroom', levels.bed)}`);
  $$('[data-c]', reads).forEach((el) => (el.style.color = el.dataset.c));
  reads.setAttribute(
    'aria-label',
    `Outside ${Math.round(levels.out)}, living room ${Math.round(levels.living)}, bedroom ${Math.round(levels.bed)} micrograms per cubic metre`,
  );
  $('#outV').textContent = String(Math.round(labState.out));
  $input('#outR').setAttribute('aria-valuetext', `${Math.round(labState.out)} micrograms per cubic metre`);
  renderSwitches($('#labToggles'), LAB_TOGGLES, {
    isOn: (k) => Boolean(labState[k]),
    isNa: (k) => (k === 'noburn' && !input.burnPossible) || (k === 'clean' && input.cookType === 'none'),
    onToggle: (k) => {
      labState[k] = !labState[k];
      render();
    },
  });
}

function showHotspot(key) {
  const hot = HOT[key];
  if (!hot) return;
  const applied = Boolean(labState[hot.toggle]);
  setHtml(
    $('#hotCard'),
    html`<h3>${hot.title}</h3>
      <p>${hot.body}</p>
      <button type="button" class="btn sm ${applied ? 'ghost' : 'primary'}" id="hotBtn">${applied ? '✓ Applied — undo' : hot.cta}</button>`,
  );
  $('#hotBtn').addEventListener('click', () => {
    labState[hot.toggle] = !labState[hot.toggle];
    render();
    showHotspot(key);
  });
}

async function openLab(scene) {
  if (isOpen || !state.data) return;
  isOpen = true;
  closeChat();
  const el = $('#lab');
  el.hidden = false;
  document.body.classList.add('lab-open');
  scene?.setPaused(true);
  $('#labTab').setAttribute('aria-pressed', 'true');

  try {
    if (!lab) {
      const mod = await import('../lab.js');
      HOT = mod.HOT;
      lab = mod.createLab($canvas('#labGL'), $('#labTags'), { onSelect: showHotspot });
      const c = state.choices;
      labState = { out: state.data.now.pm25, sealed: Boolean(c.windows), purifier: Boolean(c.purifier), clean: Boolean(c.cook), noburn: Boolean(c.noburn) };
    } else {
      labState.out = state.data.now.pm25;
    }
  } catch (error) {
    console.error('3D Lab failed to load', error);
    notify('The 3D Lab could not start in this browser.');
    closeLab(scene);
    return;
  }

  $input('#outR').value = String(labState.out);
  render();
  showHotspot('window');
  closeHandle = openDialog(el, { initialFocus: $('#labClose'), onClose: () => closeLab(scene), modal: true, inertTargets: [$('#main'), $('#fab')] });
  if (!prefersReducedMotion()) gsap.from('.lab-panel', { x: 60, opacity: 0, duration: 0.7, ease: 'power3.out' });
  lab.open();
}

function closeLab(scene) {
  if (!isOpen) return;
  isOpen = false;
  lab?.close();
  closeHandle?.();
  closeHandle = null;
  $('#lab').hidden = true;
  document.body.classList.remove('lab-open');
  $('#labTab').setAttribute('aria-pressed', 'false');
  scene?.setPaused(false);
}

/**
 * @param {{ setPaused(paused: boolean): void } | null} scene main background scene, paused while the lab is open
 */
export function initLabPanel(scene) {
  $('#labTab').addEventListener('click', () => (isOpen ? closeLab(scene) : openLab(scene)));
  $('#labBtn').addEventListener('click', () => openLab(scene));
  $('#labClose').addEventListener('click', () => closeLab(scene));
  $('.brand').addEventListener('click', () => closeLab(scene));
  $input('#outR').addEventListener('input', (event) => {
    labState.out = Number(targetInput(event).value);
    render();
  });
  $('#outLive').addEventListener('click', () => {
    labState.out = state.data.now.pm25;
    $input('#outR').value = String(labState.out);
    render();
  });
}
