/** PerformanceMonitor's starting factor: dpr 1.5 until the first verdict (decision 78). */
export const START_FACTOR = 0.5;

/** Canvas dpr range for a PerformanceMonitor factor: up to 1–2 in 0.1 steps, never above the screen's own. */
export function dprFor(factor: number): [number, number] {
  const f = Math.min(1, Math.max(0, factor));
  return [1, Math.round((1 + f) * 10) / 10];
}
