/** Vertical angle at the full-width viewports, whose aspect is 16:10. */
const BASE_FOV = 50;
const BASE_ASPECT = 1.6;
const MAX_FOV = 100;

/**
 * Keeps what 1280x800 shows from side to side as the window narrows (owner decision 2026-11-22, 2A): the
 * presets then still frame the trains in a ~720 px side-by-side window.
 */
export function fovFor(width: number, height: number): number {
  if (width <= 0 || height <= 0) return BASE_FOV;
  const aspect = width / height;
  if (aspect >= BASE_ASPECT) return BASE_FOV;
  const half = Math.atan(Math.tan((BASE_FOV * Math.PI) / 360) * (BASE_ASPECT / aspect));
  return Math.min(MAX_FOV, (half * 360) / Math.PI);
}
