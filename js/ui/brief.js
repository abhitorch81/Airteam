/**
 * "Copy neighbourhood brief": a shareable summary for community group chats.
 * @module ui/brief
 */
import * as E from '../engine.js';
import { state } from '../state.js';
import { $, $input } from '../utils.js';
import { notify } from './status.js';

const fh = E.fmtHour;

export function buildBrief() {
  const { plan, data, loc } = state;
  const now = data.now;
  const reduction = Math.round((1 - plan.full.avg / plan.base.avg) * 100);
  return [
    `🌫️ Neighbourhood air brief — ${loc.name}`,
    `AQI ${now.aqi} (${E.catFor(now.aqi).name}), PM2.5 ${Math.round(now.pm25)} µg/m³`,
    `Cleanest window: ${plan.bestTxt} · Worst: ${fh(plan.worst.from)}–${fh(plan.worst.to)}`,
    '',
    'Today:',
    '• Kids/elders: indoors at peak hours, outdoor play in the clean window only',
    '• Windows shut except the clean hour; run a filter',
    '• No burning of wood, coal, waste or incense',
    '• Engines off at school gates',
    '• Check on neighbours who are elderly or have lung conditions',
    '',
    `Expected effect of the full plan: ~${reduction}% lower personal exposure (estimate).`,
  ].join('\n');
}

export function initBrief() {
  const button = $('#briefBtn');
  const fallback = $input('#briefText');
  button.addEventListener('click', async () => {
    if (!state.plan) return;
    const text = buildBrief();
    try {
      await navigator.clipboard.writeText(text);
      notify('Brief copied — paste it in your group chat.');
      fallback.hidden = true;
    } catch {
      // Clipboard blocked (permissions / insecure context): show the text so it can be copied by hand.
      fallback.value = text;
      fallback.hidden = false;
      fallback.focus();
      fallback.select();
      notify('Clipboard unavailable — the brief is shown below for manual copy.');
    }
  });
}
