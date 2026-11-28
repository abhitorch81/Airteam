import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clamp, createStore, debounce, escapeHtml, fetchJson, html, raw, SafeHtml, sleep, stripTags } from '../js/utils.js';

describe('escaping', () => {
  it('escapes the five HTML metacharacters', () => {
    assert.equal(escapeHtml(`<a href="x" title='y'>&</a>`), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
    assert.equal(escapeHtml(null), '');
    assert.equal(escapeHtml(42), '42');
  });

  it('html tag escapes interpolations but keeps nested html and raw()', () => {
    const user = '<img src=x onerror=alert(1)>';
    const out = html`<p class="${'a"b'}">${user}</p>${html`<b>${'&'}</b>`}${raw('<i>ok</i>')}`;
    assert.ok(out instanceof SafeHtml);
    assert.equal(String(out), '<p class="a&quot;b">&lt;img src=x onerror=alert(1)&gt;</p><b>&amp;</b><i>ok</i>');
  });

  it('html tag joins arrays and drops null/false', () => {
    const out = html`<ul>${[1, 2].map((n) => html`<li>${n}</li>`)}</ul>${null}${false}${0}`;
    assert.equal(String(out), '<ul><li>1</li><li>2</li></ul>0');
  });

  it('stripTags removes markup and decodes entities', () => {
    assert.equal(stripTags('<b>Hi</b> &amp; <i>bye</i>&#39;s'), "Hi & bye 's");
  });
});

describe('misc helpers', () => {
  it('clamps', () => {
    assert.equal(clamp(5, 0, 3), 3);
    assert.equal(clamp(-1, 0, 3), 0);
    assert.equal(clamp(2, 0, 3), 2);
  });

  it('debounces trailing calls', async () => {
    let calls = [];
    const fn = debounce((x) => calls.push(x), 10);
    fn(1);
    fn(2);
    fn(3);
    await sleep(30);
    assert.deepEqual(calls, [3]);
  });
});

describe('createStore', () => {
  const memory = () => {
    const map = new Map();
    return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k), map };
  };

  it('round-trips JSON with a prefix', () => {
    const backing = memory();
    const store = createStore(backing, 'test.');
    store.set('profile', { km: 5 });
    assert.deepEqual(store.get('profile'), { km: 5 });
    assert.ok(backing.map.has('test.profile'));
    store.remove('profile');
    assert.equal(store.get('profile', 'gone'), 'gone');
  });

  it('never throws on broken storage or corrupt JSON', () => {
    const broken = {
      getItem: () => '{not json',
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('nope');
      },
    };
    const store = createStore(broken);
    assert.equal(store.get('x', 'fallback'), 'fallback');
    assert.doesNotThrow(() => store.set('x', 1));
    assert.doesNotThrow(() => store.remove('x'));
    assert.equal(createStore(undefined).get('x', 7), 7);
  });
});

describe('fetchJson', () => {
  it('returns parsed JSON and passes an abort signal', async () => {
    let seen;
    const fetchImpl = async (url, init) => {
      seen = init;
      return { ok: true, status: 200, json: async () => ({ url }) };
    };
    const out = await fetchJson('https://x.test/a', { fetchImpl });
    assert.deepEqual(out, { url: 'https://x.test/a' });
    assert.ok(seen.signal instanceof AbortSignal);
  });

  it('throws on non-2xx', async () => {
    const fetchImpl = async () => ({ ok: false, status: 503, json: async () => ({}) });
    await assert.rejects(fetchJson('https://x.test', { fetchImpl }), /HTTP 503/);
  });

  it('aborts after the timeout', async () => {
    const fetchImpl = (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
    await assert.rejects(fetchJson('https://x.test', { fetchImpl, timeoutMs: 5 }), /aborted/);
  });
});
