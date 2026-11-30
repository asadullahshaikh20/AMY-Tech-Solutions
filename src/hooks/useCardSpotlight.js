import { useEffect } from 'react';

const SELECTOR = 'main section article';
const MAX_TILT_DEG = 3.5;

/**
 * Spotlight + tilt for the marketing site's cards: a soft glow follows the mouse (CSS vars --mx/--my,
 * drawn by .spotlight-card::after) and the card leans slightly towards the pointer.
 * One delegated listener for the whole page; only for a real mouse, never on touch, and off for reduced motion.
 */
export default function useCardSpotlight(active) {
  useEffect(() => {
    if (!active) return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    document.querySelectorAll(SELECTOR).forEach((el) => el.classList.add('spotlight-card'));

    let current = null;
    let frame = 0;
    let last = null;

    const reset = (el) => {
      el.classList.remove('is-hovered');
      el.style.removeProperty('transform');
    };

    const apply = () => {
      frame = 0;
      if (!current || !last) return;
      const rect = current.getBoundingClientRect();
      const x = last.clientX - rect.left;
      const y = last.clientY - rect.top;
      current.style.setProperty('--mx', `${x}px`);
      current.style.setProperty('--my', `${y}px`);
      if (!reduceMotion) {
        const rx = ((y / rect.height) - 0.5) * -2 * MAX_TILT_DEG;
        const ry = ((x / rect.width) - 0.5) * 2 * MAX_TILT_DEG;
        current.style.transform = `perspective(1000px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
      }
    };

    const onMove = (e) => {
      const card = e.target instanceof Element ? e.target.closest(SELECTOR) : null;
      if (card !== current) {
        if (current) reset(current);
        current = card;
        if (current) {
          current.classList.add('spotlight-card', 'is-hovered');
        }
      }
      last = e;
      if (current && !frame) frame = requestAnimationFrame(apply);
    };

    const onLeave = () => {
      if (current) reset(current);
      current = null;
    };

    document.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      document.querySelectorAll('.spotlight-card').forEach((el) => {
        reset(el);
        el.classList.remove('spotlight-card');
      });
    };
  }, [active]);
}
