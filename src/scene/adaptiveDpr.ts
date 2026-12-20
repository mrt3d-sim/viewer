/** PerformanceMonitor's starting factor: dpr 1.5 until the first verdict (decision 78). */
export const START_FACTOR = 0.5;

/** Canvas dpr range for a PerformanceMonitor factor: up to 1–2 in 0.1 steps, never above the screen's own. */
export function dprFor(factor: number): [number, number] {
  const f = Math.min(1, Math.max(0, factor));
  return [1, Math.round((1 + f) * 10) / 10];
}

/**
 * The factor to use after each PerformanceMonitor step: 0 for good from the limit-th change of direction. drei's own
 * `flipflops` counts every step, so a steady 60 fps (four steps up) settled at dpr 1 after about 12 s.
 */
export function settlingFactor(limit: number): (direction: 1 | -1, factor: number) => number {
  let last = 0;
  let swings = 0;
  return (direction, factor) => {
    if (last !== 0 && direction !== last) swings++;
    last = direction;
    return swings >= limit ? 0 : factor;
  };
}
