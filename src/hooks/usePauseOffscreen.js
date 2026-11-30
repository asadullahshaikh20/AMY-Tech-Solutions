import { useEffect, useRef } from 'react';

/**
 * Adds `is-offscreen` to the element while it is out of view, so CSS can pause its endless animations
 * (see `.is-offscreen` in index.css). Endless animations keep the browser producing frames even when nobody
 * can see them, which on phones costs CPU, battery and responsiveness.
 */
export default function usePauseOffscreen() {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => el.classList.toggle('is-offscreen', !entry.isIntersecting), {
      rootMargin: '100px 0px',
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return ref;
}
