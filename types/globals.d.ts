// Ambient declarations for the globals the CDN scripts add to `window`.
import type { gsap as Gsap } from 'gsap';

declare global {
  interface Window {
    gsap: typeof Gsap;
    ScrollTrigger?: typeof ScrollTrigger;
    SpeechRecognition?: typeof SpeechRecognition;
    webkitSpeechRecognition?: typeof SpeechRecognition;
  }
}

export {};
