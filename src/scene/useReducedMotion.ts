import { useEffect, useRef, type RefObject } from 'react';

/** OS reduced-motion setting as a ref, for per-frame readers. */
export function useReducedMotion(): RefObject<boolean> {
  const ref = useRef(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = (): void => {
      ref.current = mq.matches;
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return ref;
}
