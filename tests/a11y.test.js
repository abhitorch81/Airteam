import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { a11yViolations, securityViolations } from './a11y-rules.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const { document } = new JSDOM(html).window;

describe('index.html accessibility', () => {
  it('has no static accessibility violations', () => {
    assert.deepEqual(a11yViolations(document), []);
  });

  it('exposes the main landmarks and live regions', () => {
    assert.ok(document.querySelector('header'));
    assert.ok(document.querySelector('nav[aria-label]'));
    assert.ok(document.querySelector('form[role=search]'));
    assert.ok(document.querySelector('#liveStatus[aria-live]'));
    assert.equal(document.querySelector('#chat').getAttribute('role'), 'dialog');
    assert.equal(document.querySelector('#lab').getAttribute('aria-modal'), 'true');
    assert.ok(document.querySelector('#lab').hasAttribute('inert'), 'lab overlay starts inert');
  });

  it('lets the combobox drive the results listbox', () => {
    const input = document.querySelector('#locInput');
    assert.equal(input.getAttribute('role'), 'combobox');
    assert.equal(input.getAttribute('aria-controls'), 'locResults');
    assert.equal(document.querySelector('#locResults').getAttribute('role'), 'listbox');
  });
});

describe('index.html security', () => {
  it('ships a strict CSP, SRI on CDN scripts and no inline handlers', () => {
    assert.deepEqual(securityViolations(document), []);
  });

  it('pins the import map with integrity hashes', () => {
    const map = JSON.parse(document.querySelector('script[type=importmap]').textContent);
    assert.ok(map.imports.three.startsWith('https://cdn.jsdelivr.net/npm/three@'));
    for (const url of Object.values(map.imports)) {
      if (!url.endsWith('/')) assert.match(map.integrity[url] ?? '', /^sha384-/, `${url} lacks integrity`);
    }
  });

  it('keeps the CSP hash in sync with the inline import map', async () => {
    const { createHash } = await import('node:crypto');
    const source = html.match(/<script type="importmap">(.*?)<\/script>/s)[1];
    const digest = createHash('sha256').update(source).digest('base64');
    const policy = document.querySelector('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    assert.ok(policy.includes(`'sha256-${digest}'`), 'import map hash must appear in script-src');
  });
});
