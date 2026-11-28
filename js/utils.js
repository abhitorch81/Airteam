/**
 * Small, dependency-free helpers shared across the app.
 * Everything here is pure or wraps a browser API defensively, so it can run in Node for tests.
 * @module utils
 */

/**
 * Query one element.
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {HTMLElement|null}
 */
export const $ = (selector, root = document) => /** @type {HTMLElement|null} */ (root.querySelector(selector));

/**
 * Query all elements as a real array.
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {HTMLElement[]}
 */
export const $$ = (selector, root = document) => /** @type {HTMLElement[]} */ (Array.from(root.querySelectorAll(selector)));

/**
 * Query a form control; the caller promises the selector matches an input, select or textarea.
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {HTMLInputElement}
 */
export const $input = (selector, root = document) => /** @type {HTMLInputElement} */ (root.querySelector(selector));

/**
 * Query a canvas element.
 * @param {string} selector
 * @returns {HTMLCanvasElement}
 */
export const $canvas = (selector) => /** @type {HTMLCanvasElement} */ (document.querySelector(selector));

/** Narrow an event target to the form control that fired it. @param {Event} event */
export const targetInput = (event) => /** @type {HTMLInputElement} */ (event.target);

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/**
 * Escape a value for safe insertion into HTML.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

/** Marker class for strings that are already safe HTML. */
export class SafeHtml {
  /** @param {string} value */
  constructor(value) {
    this.value = value;
  }

  toString() {
    return this.value;
  }
}

/**
 * Mark a string as trusted HTML. Only use for markup built from constants.
 * @param {string} value
 */
export const raw = (value) => new SafeHtml(String(value));

const renderValue = (value) => {
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(renderValue).join('');
  if (value == null || value === false) return '';
  return escapeHtml(value);
};

/**
 * Tagged template that escapes interpolated values by default.
 * Nested `html` results and `raw()` values pass through; arrays are joined.
 * @returns {SafeHtml}
 */
export function html(strings, ...values) {
  let out = '';
  strings.forEach((chunk, i) => {
    out += chunk;
    if (i < values.length) out += renderValue(values[i]);
  });
  return new SafeHtml(out);
}

/**
 * Replace an element's content. Plain strings are escaped; pass `html\`...\`` for markup.
 * @param {Element} el
 * @param {SafeHtml|string} content
 */
export function setHtml(el, content) {
  el.innerHTML = content instanceof SafeHtml ? content.value : escapeHtml(content);
}

/** Remove tags from an HTML string and decode the few entities we emit. */
export function stripTags(markup) {
  return String(markup)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Debounce a function.
 * @template {(...args: any[]) => void} F
 * @param {F} fn
 * @param {number} wait
 * @returns {F}
 */
export function debounce(fn, wait) {
  let timer;
  return /** @type {F} */ (
    (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), wait);
    }
  );
}

/**
 * Create a JSON key/value store over a Web Storage object that never throws
 * (private mode, quota errors and missing storage all degrade to defaults).
 * @param {Storage|undefined} storage
 * @param {string} prefix
 */
export function createStore(storage, prefix = 'aerly.') {
  const key = (name) => prefix + name;
  return {
    get(name, fallback) {
      try {
        const item = storage?.getItem(key(name));
        return item == null ? fallback : JSON.parse(item);
      } catch {
        return fallback;
      }
    },
    set(name, value) {
      try {
        storage?.setItem(key(name), JSON.stringify(value));
      } catch {
        /* storage unavailable: keep in memory only */
      }
    },
    remove(name) {
      try {
        storage?.removeItem(key(name));
      } catch {
        /* noop */
      }
    },
  };
}

const safeStorage = (name) => {
  try {
    return globalThis[name];
  } catch {
    return undefined;
  }
};

/** Persistent preferences (profile, location, settings). */
export const store = createStore(safeStorage('localStorage'));

/** Tab-scoped secrets such as an API key; cleared when the tab closes. */
export const sessionStore = createStore(safeStorage('sessionStorage'));

export const prefersReducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Fetch JSON with a timeout. Throws on network errors, timeouts and non-2xx responses.
 * @param {string} url
 * @param {RequestInit & { timeoutMs?: number, fetchImpl?: typeof fetch }} [options]
 */
export async function fetchJson(url, { timeoutMs = 8000, fetchImpl = globalThis.fetch, ...init } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}
