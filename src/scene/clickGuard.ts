/** Pointer travel that still counts as a click. */
export const CLICK_SLOP_PX = 4;

let dragged = false;

/** True when the press being released moved: R3F fires onClick after an orbit drag too. */
export function isDragRelease(): boolean {
  return dragged;
}

/** Follows the furthest travel of each press that starts on `el`, so a drag back to its start still counts. */
export function trackPointerTravel(el: HTMLElement): () => void {
  let start: { x: number; y: number } | null = null;
  const down = (e: MouseEvent): void => {
    start = { x: e.clientX, y: e.clientY };
    dragged = false;
  };
  const move = (e: MouseEvent): void => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_SLOP_PX) dragged = true;
  };
  const up = (): void => {
    start = null;
  };
  el.addEventListener('pointerdown', down, true);
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  return () => {
    el.removeEventListener('pointerdown', down, true);
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
    dragged = false;
  };
}
