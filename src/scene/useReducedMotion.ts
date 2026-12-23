import { useEffect, useRef, type RefObject } from 'react';
import { lessMotion, onLessMotion } from '../a11y/motion';

/** Whether less motion is asked for, as a ref, for per-frame readers. */
export function useReducedMotion(): RefObject<boolean> {
  const ref = useRef(false);
  useEffect(() => {
    const sync = (): void => {
      ref.current = lessMotion();
    };
    sync();
    return onLessMotion(sync);
  }, []);
  return ref;
}
