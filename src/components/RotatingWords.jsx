import { useEffect, useState } from 'react';

/**
 * Cycles through `words`, sliding the old one up and out while the new one slides in.
 * Screen readers get the first word only (the container is aria-hidden; pass the stable text separately).
 * Stays on the first word for people who prefer reduced motion, and pauses while the tab is hidden.
 */
export default function RotatingWords({ words, interval = 2600, startDelay = 2200, className = '' }) {
  const [index, setIndex] = useState(0);
  const [prev, setPrev] = useState(null);

  useEffect(() => {
    if (words.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let timer;
    const tick = () => {
      if (!document.hidden) {
        setIndex((i) => {
          setPrev(i);
          return (i + 1) % words.length;
        });
      }
      timer = setTimeout(tick, interval);
    };
    timer = setTimeout(tick, startDelay);
    return () => clearTimeout(timer);
  }, [words.length, interval, startDelay]);

  return (
    <span className={`word-rotator ${className}`} aria-hidden="true">
      {prev !== null && (
        <span key={`out-${prev}-${index}`} className="word-out">
          {words[prev]}
        </span>
      )}
      <span key={`in-${index}`} className={prev === null ? '' : 'word-in'}>
        {words[index]}
      </span>
    </span>
  );
}
