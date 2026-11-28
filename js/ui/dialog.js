/**
 * Accessible dialog helpers: focus management, Escape to close, optional focus trap,
 * and `inert` on background content while a modal is open.
 * @module ui/dialog
 */

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Open a dialog-like element.
 * @param {HTMLElement} el
 * @param {{ initialFocus?: HTMLElement|null, onClose: () => void, modal?: boolean, inertTargets?: Element[] }} options
 * @returns {() => void} function to call when the dialog closes; restores focus and inert state
 */
export function openDialog(el, { initialFocus, onClose, modal = false, inertTargets = [] }) {
  const opener = /** @type {HTMLElement|null} */ (document.activeElement);
  el.removeAttribute('inert');
  el.setAttribute('aria-hidden', 'false');
  inertTargets.forEach((t) => t.setAttribute('inert', ''));

  const onKey = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (!modal || event.key !== 'Tab') return;
    const items = /** @type {HTMLElement[]} */ (Array.from(el.querySelectorAll(FOCUSABLE))).filter((n) => n.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  el.addEventListener('keydown', onKey);
  setTimeout(() => (initialFocus ?? /** @type {HTMLElement|null} */ (el.querySelector(FOCUSABLE)))?.focus(), 50);

  return () => {
    el.removeEventListener('keydown', onKey);
    inertTargets.forEach((t) => t.removeAttribute('inert'));
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('inert', '');
    if (opener && document.contains(opener)) opener.focus();
  };
}
