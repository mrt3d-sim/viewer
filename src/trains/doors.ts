import type { Train } from '../contracts/types';
import type { Track } from '../scene/layout';

export const DOOR_SLIDE_MS = 800;

/** PSD leaves of a track are open while that track's train is doors_open or boarding (constraints "Doors"). */
export function doorsOpen(trains: readonly Train[], track: Track): boolean {
  return trains.some((t) => t.track === track && (t.state === 'doors_open' || t.state === 'boarding'));
}

/** Advance an open fraction 0..1 toward open (1) or closed (0); full travel takes DOOR_SLIDE_MS. */
export function stepDoor(current: number, open: boolean, dtMs: number, reducedMotion: boolean): number {
  const goal = open ? 1 : 0;
  if (reducedMotion) return goal;
  const step = Math.max(0, dtMs) / DOOR_SLIDE_MS;
  return open ? Math.min(1, current + step) : Math.max(0, current - step);
}

/** Smoothstep for the leaf position so the slide eases in and out. */
export function easeDoor(f: number): number {
  return f * f * (3 - 2 * f);
}
