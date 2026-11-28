/**
 * Assistant drawer: local reasoning engine by default, Claude when the user supplies a key,
 * with spoken replies and voice input.
 * @module ui/chat
 */
import { askClaude, looksLikeApiKey } from '../claude.js';
import * as E from '../engine.js';
import { engineContext, on, state } from '../state.js';
import { $, $$, $input, html, prefersReducedMotion, raw, sessionStore, setHtml, sleep, store, stripTags } from '../utils.js';
import * as V from '../voice.js';
import { openDialog } from './dialog.js';
import { notify } from './status.js';

const gsap = window.gsap;
const SUGGESTIONS = [
  'What should I do today?',
  'Do masks really help?',
  'Best time to ventilate?',
  'Is it safe for my kids to play outside?',
  'How much does this reduce my exposure?',
];
const HISTORY_TURNS = 8;
const LOCAL_THINKING_MS = 450;

let isOpen = false;
let closeHandle = null;
let speakOn = store.get('speak', false);
let recognition = null;

const drawer = () => $('#chat');

/** Append a message bubble. `content` is trusted HTML (from the engine) or plain text. */
function say(role, content) {
  const msg = document.createElement('div');
  msg.className = `msg ${role}`;
  setHtml(msg, content);
  const log = $('#chatLog');
  log.appendChild(msg);
  if (!prefersReducedMotion()) gsap.from(msg, { y: 12, opacity: 0, duration: 0.35 });
  log.scrollTop = log.scrollHeight;
  return msg;
}

function greet() {
  if (!state.data) return;
  const log = $('#chatLog');
  log.replaceChildren();
  say('bot', html`Hi! It’s <b>AQI ${state.data.now.aqi}</b> in ${state.loc.name}. ${state.plan.headline}<br />Ask me anything or tap a question.`);
  const chips = $('#chatChips');
  setHtml(chips, html`${SUGGESTIONS.map((q) => html`<button type="button">${q}</button>`)}`);
  $$('button', chips).forEach((b) => b.addEventListener('click', () => ask(b.textContent)));
}

async function ask(question) {
  const q = String(question).trim().slice(0, 500);
  if (!q || !state.data) return;
  say('me', q);
  $input('#chatInput').value = '';
  const key = sessionStore.get('key', '');
  const typing = say('bot typing', 'Thinking…');
  let answerHtml;
  if (key) {
    try {
      const text = await askClaude(q, engineContext(), state.chat.slice(-HISTORY_TURNS), key);
      answerHtml = E.mdToHtml(text);
      state.chat.push({ role: 'user', content: q }, { role: 'assistant', content: text });
    } catch (error) {
      answerHtml = `<i>Claude request failed (${E.mdToHtml(error.message)}) — using the local engine.</i><br>${E.answer(q, engineContext())}`;
    }
  } else {
    await sleep(LOCAL_THINKING_MS);
    answerHtml = E.answer(q, engineContext());
  }
  typing.remove();
  say('bot', raw(answerHtml));
  if (speakOn) V.speak(stripTags(answerHtml).replace(/µg\/m³/g, 'micrograms per cubic metre'));
}

export function openChat() {
  if (isOpen) return;
  isOpen = true;
  const el = drawer();
  closeHandle = openDialog(el, { initialFocus: $input('#chatInput'), onClose: closeChat });
  gsap.to(el, { xPercent: -105, duration: prefersReducedMotion() ? 0 : 0.55, ease: 'power3.out' });
  gsap.to('#fab', { scale: 0, duration: 0.3 });
  $('#fab').setAttribute('aria-expanded', 'true');
}

export function closeChat() {
  if (!isOpen) return;
  isOpen = false;
  closeHandle?.();
  closeHandle = null;
  gsap.to(drawer(), { xPercent: 0, duration: prefersReducedMotion() ? 0 : 0.55, ease: 'power3.out' });
  gsap.to('#fab', { scale: 1, duration: 0.3 });
  $('#fab').setAttribute('aria-expanded', 'false');
  V.stop();
}

function renderSpeakButton() {
  const button = $('#speakBtn');
  button.textContent = speakOn ? '🔊' : '🔇';
  button.setAttribute('aria-pressed', String(speakOn));
  button.setAttribute('aria-label', speakOn ? 'Spoken replies on' : 'Spoken replies off');
}

function renderEngineBadge() {
  $('#engineBadge').textContent = sessionStore.get('key', '') ? 'Powered by Claude (your key)' : 'Local reasoning engine';
}

function initKeyBox() {
  const box = $('#keyBox');
  $('#keyBtn').addEventListener('click', () => {
    box.hidden = !box.hidden;
    $('#keyBtn').setAttribute('aria-expanded', String(!box.hidden));
    if (!box.hidden) $input('#keyInput').focus();
  });
  $('#keySave').addEventListener('click', () => {
    const value = $input('#keyInput').value.trim();
    if (!looksLikeApiKey(value)) {
      notify('That does not look like an Anthropic API key (sk-ant-…).');
      return;
    }
    sessionStore.set('key', value);
    $input('#keyInput').value = '';
    box.hidden = true;
    renderEngineBadge();
    notify('Claude enabled for this tab.');
  });
  $('#keyClear').addEventListener('click', () => {
    sessionStore.remove('key');
    $input('#keyInput').value = '';
    box.hidden = true;
    renderEngineBadge();
    notify('API key removed.');
  });
}

function initVoice() {
  renderSpeakButton();
  $('#speakBtn').addEventListener('click', () => {
    speakOn = !speakOn;
    store.set('speak', speakOn);
    if (speakOn) V.speak('Voice replies are on.');
    else V.stop();
    renderSpeakButton();
  });
  const mic = $('#micBtn');
  mic.addEventListener('click', () => {
    if (recognition) {
      recognition.stop();
      return;
    }
    speakOn = true;
    renderSpeakButton();
    recognition = V.listen(
      (text) => ask(text),
      () => {
        recognition = null;
        mic.classList.remove('on');
        mic.setAttribute('aria-pressed', 'false');
      },
    );
    if (recognition) {
      mic.classList.add('on');
      mic.setAttribute('aria-pressed', 'true');
    } else {
      say('bot', 'Voice input isn’t supported in this browser — try Chrome or Edge.');
    }
  });
}

export function initChat() {
  const el = drawer();
  gsap.set(el, { xPercent: 0 });
  el.setAttribute('inert', '');
  $('#fab').addEventListener('click', openChat);
  $('#openChat').addEventListener('click', openChat);
  $('#closeChat').addEventListener('click', closeChat);
  $('#chatForm').addEventListener('submit', (event) => {
    event.preventDefault();
    ask($input('#chatInput').value);
  });
  initKeyBox();
  initVoice();
  renderEngineBadge();
  on('data', greet);
}
