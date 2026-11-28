import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

/** A fake SpeechSynthesis that records utterances and finishes each one on the next tick. */
const spoken = [];
let cancelled = 0;
class Utterance {
  constructor(text) {
    this.text = text;
  }
}
const synth = {
  getVoices: () => [
    { name: 'Robot', lang: 'en-GB', localService: true },
    { name: 'Samantha (Enhanced)', lang: 'en-US', localService: true },
    { name: 'Marie', lang: 'fr-FR', localService: true },
  ],
  speak(u) {
    spoken.push(u.text);
    setTimeout(() => u.onend?.(), 0);
  },
  cancel() {
    cancelled++;
  },
};
globalThis.window = { speechSynthesis: synth };
globalThis.SpeechSynthesisUtterance = Utterance;

const V = await import('../js/voice.js');

describe('voice', () => {
  it('reports support and prefers natural English voices', () => {
    assert.equal(V.supported, true);
    assert.equal(V.voiceName(), 'Samantha (Enhanced)');
  });

  it('speaks sentence by sentence and resolves when done', async () => {
    await V.speak('Hello there. Air is bad today! Stay inside?');
    assert.deepEqual(spoken, ['Hello there.', 'Air is bad today!', 'Stay inside?']);
  });

  it('stop() cancels playback and makes the pending promise resolve', async () => {
    spoken.length = 0;
    const p = V.speak('One. Two. Three.');
    V.stop();
    await p;
    assert.ok(cancelled >= 1);
    assert.ok(spoken.length < 3, 'remaining sentences are not spoken after stop');
  });

  it('listen() returns null when speech recognition is unavailable', () => {
    assert.equal(
      V.listen(
        () => {},
        () => {},
      ),
      null,
    );
  });

  it('listen() wires a recogniser when available', () => {
    let started = false;
    globalThis.window.SpeechRecognition = class {
      start() {
        started = true;
      }
    };
    const heard = [];
    const r = V.listen(
      (t) => heard.push(t),
      () => {},
    );
    assert.ok(r);
    assert.equal(started, true);
    r.onresult({ results: [[{ transcript: 'do masks help' }]] });
    assert.deepEqual(heard, ['do masks help']);
    delete globalThis.window.SpeechRecognition;
  });
});
