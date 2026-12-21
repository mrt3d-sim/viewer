/** Vertical angle at the full-width viewports, whose aspect is 16:10. */
const BASE_FOV = 50;
const BASE_ASPECT = 1.6;
/** Phones and tablets held upright (3:4 and narrower); the side-by-side windows of the demo (720x900) are wider. */
const PORTRAIT_ASPECT = 0.76;
const PORTRAIT_FOV = 60;

export function isPortrait(width: number, height: number): boolean {
  return height > 0 && width / height < PORTRAIT_ASPECT;
}

/**
 * Keeps what 1280x800 shows from side to side as the window narrows (owner decision 2026-11-22, 2A): the
 * presets then still frame the trains in a ~720 px side-by-side window. An upright phone is too narrow for that: it would
 * need over 100° and show mostly sky, so it has an angle of its own (research viewer-phone-framing).
 */
export function fovFor(width: number, height: number): number {
  if (width <= 0 || height <= 0) return BASE_FOV;
  if (isPortrait(width, height)) return PORTRAIT_FOV;
  const aspect = width / height;
  if (aspect >= BASE_ASPECT) return BASE_FOV;
  const half = Math.atan(Math.tan((BASE_FOV * Math.PI) / 360) * (BASE_ASPECT / aspect));
  return (half * 360) / Math.PI;
}
