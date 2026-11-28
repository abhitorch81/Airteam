/**
 * Page motion: intro timeline and scroll-driven choreography (GSAP + ScrollTrigger).
 * Respects `prefers-reduced-motion` by skipping non-essential animation.
 * @module ui/motion
 */
import { $, prefersReducedMotion } from '../utils.js';

const gsap = window.gsap;
const ScrollTrigger = window.ScrollTrigger;

export function intro() {
  const loader = $('#loader');
  if (prefersReducedMotion()) {
    loader?.remove();
    return;
  }
  gsap
    .timeline()
    .to(loader, { opacity: 0, duration: 0.7, onComplete: () => loader?.remove() })
    .from('.top', { y: -40, opacity: 0, duration: 0.7 }, '-=.3')
    .from('.hero-main > *', { y: 36, opacity: 0, stagger: 0.09, duration: 0.8, ease: 'power3.out' }, '-=.3')
    .from('.chart-card', { y: 50, opacity: 0, duration: 0.9, ease: 'power3.out' }, '-=.5')
    .from('#fab', { scale: 0, duration: 0.5, ease: 'back.out(2)' }, '-=.3');
}

/**
 * @param {{ cam: Record<string, number> } | null} scene
 */
export function scrollMotion(scene) {
  if (prefersReducedMotion() || !ScrollTrigger) return;
  gsap.registerPlugin(ScrollTrigger);

  if (scene) {
    const cam = scene.cam;
    gsap
      .timeline({ scrollTrigger: { trigger: '#main', start: 'top top', end: 'bottom bottom', scrub: 1.2 } })
      .to(cam, { px: -16, py: 11, pz: 40, tx: -4, ty: 15, tz: -70, ease: 'none', duration: 1 })
      .to(cam, { px: 4, py: 9, pz: 36, tx: 4, ty: 8, tz: -20, ease: 'none', duration: 1 })
      .to(cam, { px: 12, py: 6.5, pz: 38, tx: 5, ty: 4, tz: 18, ease: 'none', duration: 1.3 });
  }

  const reveal = (elements, options) => gsap.from(elements, { opacity: 0, ease: 'power3.out', clearProps: 'all', ...options });
  ScrollTrigger.batch('.reveal', { start: 'top 88%', once: true, onEnter: (els) => reveal(els, { y: 50, duration: 0.9, stagger: 0.12 }) });
  gsap.utils
    .toArray('.sec-head')
    .forEach((head) =>
      gsap.from(head.children, { scrollTrigger: { trigger: head, start: 'top 85%', once: true }, y: 30, opacity: 0, stagger: 0.1, duration: 0.8 }),
    );
  ScrollTrigger.batch('.slot,.card', {
    start: 'top 92%',
    once: true,
    onEnter: (els) => reveal(els, { y: 40, duration: 0.7, stagger: 0.07, ease: 'power2.out' }),
  });
}
