/**
 * Household profile form.
 * @module ui/profile
 */
import { updateProfile } from '../actions.js';
import { COOKING, HEATING, MODES, PEOPLE } from '../engine.js';
import { state } from '../state.js';
import { $, $$, html, setHtml, targetInput } from '../utils.js';

const OPTIONS = {
  commute: Object.entries(MODES).map(([k, v]) => [k, v.label]),
  heating: HEATING,
  cooking: COOKING,
};

const select = (key, label) =>
  html` <label for="prof-${key}">${label}</label>
    <select id="prof-${key}" data-k="${key}">
      ${OPTIONS[key].map(([value, text]) => html`<option value="${value}" ${value === state.profile[key] ? 'selected' : ''}>${text}</option>`)}
    </select>`;

export function initProfile() {
  const form = $('#profileForm');
  const p = state.profile;
  setHtml(
    form,
    html` <fieldset class="field">
        <legend class="lab">Who's at home?</legend>
        <div class="pills">
          ${PEOPLE.map(
            ([key, label]) =>
              html`<button type="button" class="pill ${p.people.includes(key) ? 'on' : ''}" aria-pressed="${String(p.people.includes(key))}" data-p="${key}">
                ${label}
              </button>`,
          )}
        </div>
      </fieldset>
      <div class="field">
        ${select('commute', 'Daily commute')}
        <label for="km" class="mt">One-way distance · <b id="kmv">${p.km}</b> km</label>
        <input type="range" id="km" min="1" max="40" value="${p.km}" aria-valuetext="${p.km} km" />
      </div>
      <div class="field">
        ${select('heating', 'Home heating')}
        <div class="mt">${select('cooking', 'Cooking fuel')}</div>
      </div>
      <fieldset class="field">
        <legend class="lab">At home</legend>
        <label class="check"><input type="checkbox" id="pur" ${p.purifier ? 'checked' : ''} />I own an air purifier</label>
        <label class="check"><input type="checkbox" id="hood" ${p.hood ? 'checked' : ''} />Kitchen hood / exhaust fan</label>
      </fieldset>`,
  );

  $$('[data-p]', form).forEach((button) =>
    button.addEventListener('click', () => {
      const key = button.dataset.p;
      const people = state.profile.people.includes(key) ? state.profile.people.filter((x) => x !== key) : [...state.profile.people, key];
      const on = people.includes(key);
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', String(on));
      updateProfile({ people });
    }),
  );
  $$('select', form).forEach((el) => el.addEventListener('change', (event) => updateProfile({ [el.dataset.k]: targetInput(event).value })));
  $('#km').addEventListener('input', (event) => {
    const range = targetInput(event);
    const km = Number(range.value);
    $('#kmv').textContent = String(km);
    range.setAttribute('aria-valuetext', `${km} km`);
    updateProfile({ km });
  });
  $('#pur').addEventListener('change', (event) => updateProfile({ purifier: targetInput(event).checked }));
  $('#hood').addEventListener('change', (event) => updateProfile({ hood: targetInput(event).checked }));
}
