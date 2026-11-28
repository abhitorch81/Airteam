/**
 * Boots a jsdom window from the real index.html and installs the browser globals the UI
 * modules expect (document, window, localStorage, matchMedia, a GSAP stub, fetch).
 * Import this before any `js/ui/*` module.
 */
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
export const dom = new JSDOM(html, { url: 'http://localhost/', pretendToBeVisual: true });
export const { window } = dom;
export const { document } = window;

/** Minimal GSAP stand-in: applies `onUpdate`/`onComplete` immediately, returns chainable objects. */
const immediate = (targets, vars = {}) => {
  const list = Array.isArray(targets) ? targets : [targets];
  const props = Object.fromEntries(
    Object.entries(vars).filter(
      ([k]) =>
        !['duration', 'ease', 'onUpdate', 'onComplete', 'stagger', 'delay', 'yoyo', 'repeat', 'clearProps', 'scrollTrigger', 'transformOrigin'].includes(k),
    ),
  );
  for (const t of list) if (t && typeof t === 'object') Object.assign(t, props);
  vars.onUpdate?.();
  vars.onComplete?.();
  return gsap;
};
export const gsap = {
  to: immediate,
  from: () => gsap,
  fromTo: (t, _from, to) => immediate(t, to),
  set: immediate,
  timeline: () => ({ to: () => gsap.timeline(), from: () => gsap.timeline() }),
  registerPlugin() {},
  killTweensOf() {},
  utils: { toArray: () => [] },
};

const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
define('window', window);
define('document', document);
define('localStorage', window.localStorage);
define('sessionStorage', window.sessionStorage);
define('navigator', window.navigator);
define('requestAnimationFrame', (fn) => setTimeout(fn, 0));
define('cancelAnimationFrame', clearTimeout);
for (const key of [
  'HTMLElement',
  'HTMLInputElement',
  'Element',
  'Node',
  'Event',
  'KeyboardEvent',
  'MouseEvent',
  'CustomEvent',
  'getComputedStyle',
  'ResizeObserver',
]) {
  if (window[key]) define(key, window[key]);
}
window.gsap = gsap;
window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} }); // reduced motion on
define('matchMedia', window.matchMedia);
window.scrollTo = () => {};
window.HTMLElement.prototype.scrollIntoView = () => {};
define('innerWidth', 1280);
define('innerHeight', 800);

/** Reject every request by default; tests install their own fetch stubs. */
define('fetch', async () => {
  throw new Error('network disabled in tests');
});

export const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
export const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
export const key = (el, k, init = {}) => el.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
export const input = (el, value) => {
  el.value = value;
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
};
