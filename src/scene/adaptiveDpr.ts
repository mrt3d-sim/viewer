import type { WebGLRenderer } from 'three';

/** PerformanceMonitor's starting factor: dpr 1.5 until the first verdict (decision 78). */
export const START_FACTOR = 0.5;

/** Dpr of the picture for a PerformanceMonitor factor: 1–2 in 0.1 steps. */
export function dprFor(factor: number): number {
  const f = Math.min(1, Math.max(0, factor));
  return Math.round((1 + f) * 10) / 10;
}

/**
 * Draws the picture at `dpr` at most while the canvas keeps the resolution of the screen: the effect composer sizes its buffers
 * by what the renderer says here, and stretches the last one over the canvas. Another canvas size would stop the page until the
 * GPU has finished every frame it still has (60–130 ms, decision 532).
 */
export function drawAtMost(gl: Pick<WebGLRenderer, 'getPixelRatio' | 'getSize' | 'getDrawingBufferSize'>, dpr: () => number): void {
  const canvasDpr = gl.getPixelRatio.bind(gl);
  gl.getPixelRatio = () => Math.min(dpr(), canvasDpr());
  gl.getDrawingBufferSize = (target) => gl.getSize(target).multiplyScalar(gl.getPixelRatio()).floor();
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
