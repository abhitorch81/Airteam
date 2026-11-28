import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { askClaude, CLAUDE_MODEL, looksLikeApiKey } from '../js/claude.js';
import { fixture } from './helpers.js';

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789';

describe('looksLikeApiKey', () => {
  it('accepts Anthropic-shaped keys only', () => {
    assert.equal(looksLikeApiKey(KEY), true);
    assert.equal(looksLikeApiKey(`  ${KEY}  `), true);
    assert.equal(looksLikeApiKey('sk-ant-short'), false);
    assert.equal(looksLikeApiKey('hunter2'), false);
    assert.equal(looksLikeApiKey(''), false);
    assert.equal(looksLikeApiKey(undefined), false);
  });
});

describe('askClaude', () => {
  const ctx = fixture();

  it('refuses to send a malformed key anywhere', async () => {
    let called = false;
    const fetchImpl = async () => {
      called = true;
    };
    await assert.rejects(askClaude('hi', ctx, [], 'bad-key', { fetchImpl }), /Invalid API key/);
    assert.equal(called, false);
  });

  it('posts to the Messages API with context in the system prompt and returns the text', async () => {
    let request;
    const fetchImpl = async (url, init) => {
      request = { url, init };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          content: [
            { type: 'text', text: 'Stay ' },
            { type: 'text', text: 'inside.' },
          ],
        }),
      };
    };
    const history = [
      { role: 'user', content: 'earlier' },
      { role: 'assistant', content: 'reply' },
    ];
    const text = await askClaude('What now?', ctx, history, KEY, { fetchImpl });
    assert.equal(text, 'Stay inside.');
    assert.equal(request.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(request.init.method, 'POST');
    assert.equal(request.init.headers['x-api-key'], KEY);
    const body = JSON.parse(request.init.body);
    assert.equal(body.model, CLAUDE_MODEL);
    assert.match(body.system, /"aqi":\d+/);
    assert.deepEqual(body.messages.at(-1), { role: 'user', content: 'What now?' });
    assert.equal(body.messages.length, 3);
  });

  it('surfaces API errors and empty responses', async () => {
    await assert.rejects(askClaude('q', ctx, [], KEY, { fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({}) }) }), /API 401/);
    await assert.rejects(
      askClaude('q', ctx, [], KEY, { fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ content: [] }) }) }),
      /Empty response/,
    );
  });
});
