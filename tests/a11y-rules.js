/**
 * Static accessibility and security checks that run against a DOM (the shipped index.html,
 * and again after the app has rendered its dynamic content). Each rule returns a list of
 * human-readable violations; tests assert the list is empty.
 */

const SKIPPABLE_HEADINGS = 1; // allow at most one level jump

const describe = (el) =>
  `<${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}>`;

const isHidden = (el) => el.closest('[hidden],[aria-hidden="true"]') !== null;

function accessibleName(el, doc) {
  const labelled = el.getAttribute('aria-labelledby');
  if (labelled)
    return labelled
      .split(/\s+/)
      .map((id) => doc.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim();
  const aria = el.getAttribute('aria-label');
  if (aria) return aria.trim();
  if (el.id) {
    const label = doc.querySelector(`label[for="${el.id}"]`);
    if (label) return label.textContent.trim();
  }
  const wrapping = el.closest('label');
  if (wrapping) return wrapping.textContent.trim();
  if (el.hasAttribute('title')) return el.getAttribute('title').trim();
  return el.textContent.trim();
}

/** @param {Document} doc */
export function a11yViolations(doc) {
  const out = [];

  if (!doc.documentElement.getAttribute('lang')) out.push('<html> has no lang attribute');
  if (doc.querySelectorAll('main').length !== 1) out.push('expected exactly one <main>');
  if (doc.querySelectorAll('h1').length !== 1) out.push('expected exactly one <h1>');

  const skip = doc.querySelector('a.skip');
  if (!skip) out.push('missing skip link');
  else if (!doc.querySelector(skip.getAttribute('href'))) out.push('skip link target missing');

  // Form controls need a label.
  for (const el of doc.querySelectorAll('input:not([type=hidden]),select,textarea')) {
    if (!accessibleName(el, doc)) out.push(`${describe(el)} has no label`);
  }

  // Buttons and links need a name.
  for (const el of doc.querySelectorAll('button,a[href],[role=button]')) {
    if (isHidden(el)) continue;
    if (!accessibleName(el, doc)) out.push(`${describe(el)} has no accessible name`);
  }

  // Non-text content needs a name or must be decorative.
  for (const el of doc.querySelectorAll('img,canvas,svg')) {
    if (el.getAttribute('aria-hidden') === 'true') continue;
    if (!el.getAttribute('alt') && !accessibleName(el, doc)) out.push(`${describe(el)} needs alt/aria-label or aria-hidden`);
  }

  // Dialogs must be labelled.
  for (const el of doc.querySelectorAll('[role=dialog],[role=alertdialog]')) {
    const by = el.getAttribute('aria-labelledby');
    if (!by || !doc.getElementById(by)) out.push(`${describe(el)} dialog is not labelled by an existing element`);
  }

  // Switches/pressed states must be real booleans.
  for (const el of doc.querySelectorAll('[aria-pressed],[aria-checked],[aria-expanded],[aria-disabled]')) {
    for (const attr of ['aria-pressed', 'aria-checked', 'aria-expanded', 'aria-disabled']) {
      const v = el.getAttribute(attr);
      if (v !== null && !['true', 'false', 'mixed'].includes(v)) out.push(`${describe(el)} ${attr}="${v}" is not a boolean`);
    }
  }

  // No duplicate ids.
  const seen = new Set();
  for (const el of doc.querySelectorAll('[id]')) {
    if (seen.has(el.id)) out.push(`duplicate id #${el.id}`);
    seen.add(el.id);
  }

  // aria-controls / aria-labelledby / aria-describedby must point somewhere.
  for (const attr of ['aria-controls', 'aria-labelledby', 'aria-describedby']) {
    for (const el of doc.querySelectorAll(`[${attr}]`)) {
      for (const id of el.getAttribute(attr).split(/\s+/)) {
        if (!doc.getElementById(id)) out.push(`${describe(el)} ${attr} points to missing #${id}`);
      }
    }
  }

  // Heading levels should not jump by more than one.
  let last = 0;
  for (const h of doc.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    if (isHidden(h)) continue;
    const level = Number(h.tagName[1]);
    if (last && level > last + SKIPPABLE_HEADINGS) out.push(`heading ${describe(h)} jumps from h${last} to h${level}`);
    last = level;
  }

  // Listbox options should be reachable.
  for (const el of doc.querySelectorAll('[role=listbox]')) {
    if (!el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')) out.push(`${describe(el)} listbox has no label`);
  }

  return out;
}

/** @param {Document} doc */
export function securityViolations(doc) {
  const out = [];
  const csp = doc.querySelector('meta[http-equiv="Content-Security-Policy"]');
  if (!csp) out.push('missing Content-Security-Policy meta');
  else {
    const policy = csp.getAttribute('content');
    const directive = (name) => (policy.split(';').find((d) => d.trim().startsWith(name + ' ')) ?? '').trim();
    if (/unsafe-inline|unsafe-eval/.test(directive('script-src'))) out.push("script-src allows 'unsafe-inline' or 'unsafe-eval'");
    if (/unsafe-inline/.test(directive('style-src'))) out.push("style-src allows 'unsafe-inline'");
    if (!/object-src 'none'/.test(policy)) out.push("object-src is not 'none'");
    if (!/base-uri 'self'/.test(policy)) out.push("base-uri is not 'self'");
  }
  for (const script of doc.querySelectorAll('script[src]')) {
    const src = script.getAttribute('src');
    if (/^https?:/.test(src)) {
      if (!script.getAttribute('integrity')) out.push(`${src} has no integrity hash`);
      if (script.getAttribute('crossorigin') !== 'anonymous') out.push(`${src} has no crossorigin="anonymous"`);
    }
  }
  for (const script of doc.querySelectorAll('script:not([src])')) {
    if (script.getAttribute('type') !== 'importmap') out.push('inline script found (only the import map is allowed)');
  }
  for (const a of doc.querySelectorAll('a[target=_blank]')) {
    if (!/noopener/.test(a.getAttribute('rel') ?? '')) out.push(`${a.getAttribute('href')} opens a new tab without rel="noopener"`);
  }
  for (const el of doc.querySelectorAll('[style]')) out.push(`${describe(el)} has an inline style attribute (blocked by CSP)`);
  for (const el of doc.querySelectorAll('*')) {
    for (const attr of el.getAttributeNames()) {
      if (attr.startsWith('on')) out.push(`${describe(el)} has inline handler ${attr}`);
    }
  }
  return out;
}
