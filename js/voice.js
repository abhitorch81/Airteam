// Browser speech: picks the most natural installed voice; supports speech input where available.
const synth = window.speechSynthesis;
let voice = null;
let token = 0;

function pick() {
  if (!synth) return;
  const score = (v) =>
    (/natural|neural|premium|enhanced/i.test(v.name) ? 100 : 0) +
    (/google (us|uk) english/i.test(v.name) ? 60 : 0) +
    (/samantha|ava|allison|serena|karen|daniel|moira|tessa/i.test(v.name) ? 40 : 0) +
    (v.lang === 'en-US' ? 10 : 0) +
    (v.localService ? 0 : 5);
  voice =
    synth
      .getVoices()
      .filter((v) => /^en/i.test(v.lang))
      .sort((a, b) => score(b) - score(a))[0] || null;
}
if (synth) {
  pick();
  synth.onvoiceschanged = pick;
}

export const supported = !!synth;
export const voiceName = () => voice?.name || 'default';

export function speak(text) {
  return new Promise((resolve) => {
    if (!synth) return resolve();
    const mine = ++token;
    synth.cancel();
    const parts = text.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]*/g) || [text];
    let i = 0;
    const next = () => {
      if (mine !== token || i >= parts.length) return resolve();
      const u = new SpeechSynthesisUtterance(parts[i++].trim());
      if (voice) u.voice = voice;
      u.rate = 0.97;
      u.onend = next;
      u.onerror = next;
      synth.speak(u);
    };
    next();
  });
}
export function stop() {
  token++;
  synth?.cancel();
}

export function listen(onText, onEnd) {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) return null;
  const r = new R();
  r.lang = 'en-US';
  r.interimResults = false;
  r.onresult = (e) => onText(e.results[0][0].transcript);
  r.onend = onEnd;
  r.onerror = onEnd;
  r.start();
  return r;
}
