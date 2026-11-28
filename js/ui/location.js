/**
 * City search (accessible combobox) and geolocation.
 * @module ui/location
 */
import { loadLocation } from '../actions.js';
import { geocode } from '../data.js';
import { $, $$, $input, debounce, html, setHtml } from '../utils.js';
import { notify } from './status.js';

export function initLocation() {
  const input = $input('#locInput');
  const list = $('#locResults');
  let results = [];

  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  };

  const choose = (index) => {
    const loc = results[index];
    if (!loc) return;
    close();
    input.value = '';
    loadLocation(loc).catch(() => notify('Could not load that location.'));
  };

  const search = debounce(async (query) => {
    try {
      results = await geocode(query);
      setHtml(
        list,
        results.length
          ? html`${results.map((r, i) => html`<li role="option" id="loc-opt-${i}" tabindex="-1" data-i="${i}">${r.name} <small>${[r.admin, r.country].filter(Boolean).join(', ')}</small></li>`)}`
          : html`<li role="option" aria-disabled="true">No match</li>`,
      );
      $$('li[data-i]', list).forEach((li) => {
        li.addEventListener('click', () => choose(Number(li.dataset.i)));
        li.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            choose(Number(li.dataset.i));
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            /** @type {HTMLElement|null} */ (li.nextElementSibling)?.focus();
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            /** @type {HTMLElement|null} */ (li.previousElementSibling ?? input).focus();
          } else if (event.key === 'Escape') {
            close();
            input.focus();
          }
        });
      });
    } catch {
      results = [];
      setHtml(list, html`<li role="option" aria-disabled="true">Search needs an internet connection</li>`);
    }
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }, 300);

  input.addEventListener('input', () => {
    const query = input.value.trim();
    if (query.length < 2) {
      close();
      return;
    }
    search(query);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' && !list.hidden) {
      event.preventDefault();
      $('li[data-i]', list)?.focus();
    } else if (event.key === 'Escape') close();
  });
  $('#locForm').addEventListener('submit', (event) => {
    event.preventDefault();
    choose(0);
  });
  document.addEventListener('click', (event) => {
    if (!(/** @type {Element} */ (event.target).closest('.loc'))) close();
  });

  $('#locateBtn').addEventListener('click', () => {
    if (!navigator.geolocation) {
      notify('Geolocation is not available in this browser.');
      return;
    }
    notify('Finding your location…', { silent: true });
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        loadLocation({ name: 'Your location', country: '', lat: pos.coords.latitude, lon: pos.coords.longitude }).catch(() =>
          notify('Could not load air data for your location.'),
        ),
      () => notify('Location permission denied — search for your city instead.'),
      { timeout: 8000 },
    );
  });
}
