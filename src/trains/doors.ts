import type { Object3D } from 'three';
import type { Train } from '../contracts/types';
import { TRACK_Z, type Track } from '../scene/layout';

export const DOOR_SLIDE_MS = 800;

/** A train's doors (and its track's PSD leaves) are open while it is doors_open or boarding (constraints "Doors"). */
export function trainDoorsOpen(state: Train['state']): boolean {
  return state === 'doors_open' || state === 'boarding';
}

/** PSD leaves of a track are open while that track's train is doors_open or boarding (constraints "Doors"). */
export function doorsOpen(trains: readonly Train[], track: Track): boolean {
  return trains.some((t) => t.track === track && trainDoorsOpen(t.state));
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

/** Car side: right = the car's +Z face (assets README "Ratangga cars"). */
export type DoorSide = 'left' | 'right';

/**
 * Side of a car facing the island platform: the platform lies toward z = 0 from the track, so the car's
 * +Z face is on it when its world yaw (track 2 consist π, trailing head another π) keeps +Z pointing there.
 */
export function platformSide(track: Track, carYaw: number): DoorSide {
  const yaw = carYaw + (track === 2 ? Math.PI : 0);
  return Math.cos(yaw) * -Math.sign(TRACK_Z[track]) > 0 ? 'right' : 'left';
}

export interface DoorLeaf {
  object: Object3D;
  /** Local x when closed. */
  closedX: number;
  /** Node extras slideDistance (±0.63 m on the cars): open = closedX + slideDistance. */
  slideDistance: number;
}

/** The car's sliding leaves `<car>-door-<side>-<n><a|b>` on one side (assets README "Door leaves"). */
export function platformLeaves(car: Object3D, side: DoorSide): DoorLeaf[] {
  const name = new RegExp(`-door-${side}-\\d[ab]$`);
  const leaves: DoorLeaf[] = [];
  car.traverse((o) => {
    const slide: unknown = o.userData['slideDistance'];
    if (name.test(o.name) && typeof slide === 'number') {
      leaves.push({ object: o, closedX: o.position.x, slideDistance: slide });
    }
  });
  return leaves;
}

/** Place leaves at an open fraction 0..1 (eased). */
export function placeLeaves(leaves: readonly DoorLeaf[], fraction: number): void {
  const e = easeDoor(fraction);
  for (const leaf of leaves) leaf.object.position.x = leaf.closedX + leaf.slideDistance * e;
}
