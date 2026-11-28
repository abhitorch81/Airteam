/**
 * Status messages: a visible toast plus a screen-reader live region.
 * Replaces `alert()` so messages are non-blocking and accessible.
 * @module ui/status
 */
import { $ } from '../utils.js';

let timer;

/**
 * Show a short message. Screen readers announce it; sighted users see a toast.
 * @param {string} message
 * @param {{ ms?: number, silent?: boolean }} [options] `silent` announces without showing the toast
 */
export function notify(message, { ms = 3200, silent = false } = {}) {
  const live = $('#liveStatus');
  if (live) {
    live.textContent = '';
    // Re-insert on the next tick so identical consecutive messages are announced again.
    setTimeout(() => (live.textContent = message), 30);
  }
  if (silent) return;
  const toast = $('#toast');
  if (!toast) return;
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (toast.hidden = true), ms);
}
