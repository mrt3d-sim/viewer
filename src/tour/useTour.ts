import { useCallback, useEffect, useMemo, useState } from 'react';
import { FLY_IN_MS } from '../camera/flight';

const KEY = 'tour';

export interface TourState {
  open: boolean;
  start(): void;
  close(): void;
}

/**
 * True once per browser: a person's first visit. Not where storage is blocked (it would come back every time), not for a
 * script (tests, pictures, the video).
 */
function firstVisit(): boolean {
  if (navigator.webdriver) return false;
  try {
    if (localStorage.getItem(KEY) !== null) return false;
    localStorage.setItem(KEY, 'seen');
    return true;
  } catch {
    return false;
  }
}

/** The guided tour opens by itself on the first visit, `ready` and the first flight over; Bantuan opens it again. */
export function useTour(ready: boolean): TourState {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => {
      if (firstVisit()) setOpen(true);
    }, FLY_IN_MS);
    return () => clearTimeout(timer);
  }, [ready]);
  const start = useCallback(() => setOpen(true), []);
  const close = useCallback(() => setOpen(false), []);
  return useMemo(() => ({ open, start, close }), [open, start, close]);
}
