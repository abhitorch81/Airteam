/**
 * Optional Claude-backed answers. The key is supplied by the user, kept in session
 * storage only, and sent solely to api.anthropic.com over HTTPS.
 * @module claude
 */
import { contextSummary } from './engine.js';

export const CLAUDE_MODEL = 'claude-sonnet-5-5';
const ENDPOINT = 'https://api.anthropic.com/v1/messages';
const MAX_TOKENS = 600;
const TIMEOUT_MS = 20000;

const SYSTEM_PROMPT =
  'You are Aerly, a warm, practical assistant helping families and communities cope with severe winter smog. ' +
  'Use ONLY the live context below for numbers. Give concise, specific, low-emission and low-cost advice, tailored to ' +
  'the household profile, and explain the direct impact of each suggestion with approximate numbers (say they are ' +
  'estimates). Not a doctor: for symptoms, advise seeing a clinician. Keep answers under 170 words, use short bullets.';

/** Basic sanity check so we fail fast on obviously wrong keys without sending them anywhere. */
export const looksLikeApiKey = (key) => typeof key === 'string' && /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key.trim());

/**
 * Ask Claude a question using the live app context.
 * @param {string} question
 * @param {Parameters<typeof contextSummary>[0]} ctx
 * @param {{ role: 'user'|'assistant', content: string }[]} history
 * @param {string} apiKey
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<string>} plain-text / markdown answer
 */
export async function askClaude(question, ctx, history, apiKey, { fetchImpl = globalThis.fetch } = {}) {
  if (!looksLikeApiKey(apiKey)) throw new Error('Invalid API key format');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(ENDPOINT, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: CLAUDE_MODEL,
        max_tokens: MAX_TOKENS,
        system: `${SYSTEM_PROMPT}\nCONTEXT: ${contextSummary(ctx)}`,
        messages: [...history, { role: 'user', content: question }],
      }),
    });
    if (!response.ok) throw new Error(`API ${response.status}`);
    const payload = await response.json();
    const text = (payload.content || [])
      .map((block) => block.text || '')
      .join('')
      .trim();
    if (!text) throw new Error('Empty response');
    return text;
  } finally {
    clearTimeout(timer);
  }
}
