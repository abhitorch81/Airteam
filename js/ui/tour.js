/**
 * Narrated tour: scrolls through the page reading a script built from live numbers.
 * @module ui/tour
 */
import { setChoices } from '../actions.js';
import * as E from '../engine.js';
import { state } from '../state.js';
import { $, sleep } from '../utils.js';
import * as V from '../voice.js';
import { closeChat, openChat } from './chat.js';
import { notify } from './status.js';

const SETTLE_MS = 900;
const PAUSE_MS = 700;
let touring = false;

const scrollTo = (selector) =>
  selector ? $(selector)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) : window.scrollTo({ top: 0, behavior: 'smooth' });

function buildSteps() {
  const now = state.data.now;
  const plan = state.plan;
  const cat = E.catFor(now.aqi).name.toLowerCase();
  const base = plan.base;
  const full = plan.full;
  const pct = Math.round((1 - full.avg / base.avg) * 100);
  return [
    {
      sel: null,
      text: `Welcome to Aerly, your assistant for breathing smarter through smog season. Right now in ${state.loc.name}, the air quality index is ${now.aqi}, which is ${cat}. ${plan.headline}`,
    },
    {
      sel: '#hero .chart-card',
      text: `This chart shows the next twenty-four hours of fine particle pollution. The outlined bars are the cleanest two hours, ${plan.bestTxt}. That is your window to open the windows, run errands and let the kids play.`,
    },
    {
      sel: '#profile',
      text: 'Tell Aerly who is at home, how you commute, and how you heat and cook. The whole plan reshapes itself around your family, instantly.',
    },
    {
      sel: '#plan',
      text: 'Here is your day, broken into morning, midday, evening and night. Each block says what to do and how much exposure the full plan removes. The evening is usually the worst, when traffic, cooking and heating pile up.',
    },
    {
      sel: '#hacks',
      text: 'Indoor air hacks, ranked for your home. From sealing leaks to building a DIY filter box for about sixty dollars, each one shows its effort, cost and impact.',
    },
    {
      sel: '#swaps',
      text: 'Sustainable swaps cut smog and carbon together, like taking the metro, replacing wood or coal heating, and switching to cleaner cooking.',
    },
    {
      sel: '#impact',
      before: () => setChoices(E.PRESETS.full),
      text: `And here is the direct impact. Flip on every protection and watch the dome clear. For this household, daily exposure drops from ${Math.round(base.avg)} to ${Math.round(full.avg)} micrograms per cubic metre. That is ${pct} percent lower. It is an estimate, not medical advice.`,
    },
    {
      sel: '#impact',
      before: openChat,
      text: 'Finally, ask the assistant anything, by typing or by voice. Aerly will answer using your live air data. Breathe easier.',
    },
  ];
}

export function endTour() {
  touring = false;
  V.stop();
  $('#tourBar').hidden = true;
  $('#tourBtn').setAttribute('aria-pressed', 'false');
}

export async function runTour() {
  if (touring) {
    endTour();
    return;
  }
  if (!V.supported) {
    notify('Speech isn’t supported in this browser.');
    return;
  }
  if (!state.plan) return;
  closeChat();
  touring = true;
  $('#tourBar').hidden = false;
  $('#tourBtn').setAttribute('aria-pressed', 'true');
  for (const step of buildSteps()) {
    if (!touring) break;
    scrollTo(step.sel);
    step.before?.();
    $('#tourCap').textContent = step.text;
    await sleep(SETTLE_MS);
    if (!touring) break;
    await V.speak(step.text);
    if (!touring) break;
    await sleep(PAUSE_MS);
  }
  endTour();
}

export function initTour() {
  $('#tourBtn').addEventListener('click', runTour);
  $('#tourStop').addEventListener('click', endTour);
}
