/**
 * Application entry point: boots the 3D background, wires UI modules and loads the first location.
 * @module main
 */
import { loadLocation } from './actions.js';
import { state } from './state.js';
import { $ } from './utils.js';
import { initBrief } from './ui/brief.js';
import { initChat } from './ui/chat.js';
import { initImpact } from './ui/impact.js';
import { initLabPanel } from './ui/lab-panel.js';
import { initLocation } from './ui/location.js';
import { intro, scrollMotion } from './ui/motion.js';
import { initOverview } from './ui/overview.js';
import { initProfile } from './ui/profile.js';
import { notify } from './ui/status.js';
import { initTour } from './ui/tour.js';

async function createBackground() {
  try {
    const { createScene } = await import('./scene.js');
    return createScene($('#gl'));
  } catch (error) {
    console.warn('3D background unavailable, continuing without it:', error?.message ?? error);
    document.body.classList.add('no-webgl');
    return null;
  }
}

async function boot() {
  if (!window.gsap) {
    notify('Animation library failed to load; the page will work without motion.');
  }
  const scene = await createBackground();

  initProfile();
  initOverview(scene);
  initImpact(scene);
  initLocation();
  initChat();
  initLabPanel(scene);
  initTour();
  initBrief();

  try {
    await loadLocation(state.loc);
  } catch (error) {
    console.error(error);
    notify('Could not load air data. Try searching for a city.');
    $('#loader')?.remove();
    return;
  }
  intro();
  scrollMotion(scene);
}

boot();
