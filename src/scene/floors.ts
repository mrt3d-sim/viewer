import { useSyncExternalStore } from 'react';
import { isStationFacility } from '../assets/facilityIds';
import type { FacilityType } from '../contracts/types';
import { facilityMeta } from '../selection/facilities';
import type { SelectionTarget } from '../selection/selection';

/** The floors from the top down, then the whole station with its floors drawn faint (VIEW-21). */
export const FLOORS = ['street', 'concourse', 'platform', 'all'] as const;
export type Floor = (typeof FLOORS)[number];
export type Level = Exclude<Floor, 'all'>;

/** Untrusted input (`?floor=`, storage): anything but a floor is as if absent. */
export function parseFloor(raw: string | null): Floor | null {
  return FLOORS.find((f) => f === raw) ?? null;
}

/** Untrusted input (`?focus=`): upper-case contract ids (ESC-P2, TS-11) pass, anything else is as if absent. */
export function parseFocus(raw: string | null): string | null {
  return raw !== null && /^[A-Z0-9-]{1,32}$/.test(raw) ? raw : null;
}

const KEY = 'floor';

/** The floor chosen earlier in this tab. */
export function storedFloor(): Floor | null {
  try {
    return parseFloor(sessionStorage.getItem(KEY));
  } catch {
    return null;
  }
}

/** Kept for this tab, and in an address that names a floor or an object (`?focus=`): the address counts first when the page is loaded again. */
export function storeFloor(floor: Floor): void {
  const url = new URL(location.href);
  if (url.searchParams.has('floor') || url.searchParams.has('focus')) {
    // The link to an object is what shows real time (config.ts); without it the page could change to the recording.
    if (parseFocus(url.searchParams.get('focus')) && !url.searchParams.has('replay')) url.searchParams.set('replay', 'off');
    url.searchParams.delete('focus');
    url.searchParams.set('floor', floor);
    try {
      history.replaceState(history.state, '', url);
    } catch {
      // WebKit takes 100 in ten seconds; a held key makes more
    }
  }
  try {
    sessionStorage.setItem(KEY, floor);
  } catch {
    // storage unavailable
  }
}

let current: Floor = 'street';
const listeners = new Set<() => void>();

/** The floor in view, which the switch marks: the camera rig sets it. */
export function getFloor(): Floor {
  return current;
}

export function setFloor(next: Floor): void {
  if (next === current) return;
  current = next;
  for (const fn of [...listeners]) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useFloor(): Floor {
  return useSyncExternalStore(subscribe, getFloor);
}

/** One floor up or down; from the whole station into it at the platform or the street. Null at either end. */
export function floorBeside(floor: Floor, step: 1 | -1): Floor | null {
  if (floor === 'all') return step > 0 ? 'platform' : 'street';
  const next = FLOORS[FLOORS.indexOf(floor) - step];
  return next === undefined || next === 'all' ? null : next;
}

const UPSTAIRS = { platform: 'concourse', concourse: 'street' } as const;
const BETWEEN_FLOORS: ReadonlySet<FacilityType> = new Set(['escalator', 'stair', 'lift']);

/** The floors something can be seen on, its own (lower) one first; none for an id this station does not have. */
export function floorsOf(target: SelectionTarget): readonly Level[] {
  if (target.kind !== 'facility') return ['platform'];
  const meta = isStationFacility(target.id) ? facilityMeta(target.id) : null;
  if (!meta) return [];
  return BETWEEN_FLOORS.has(meta.type) ? [meta.level, UPSTAIRS[meta.level]] : [meta.level];
}

/** The floor that this page opens on when it is loaded again: that of the object in its address (the street for one that is not in this station), else the one in it, else the one kept for this tab. */
export function floorToOpen(): Floor {
  const asked = new URLSearchParams(location.search);
  const id = parseFocus(asked.get('focus'));
  if (id) return floorsOf(id.startsWith('TS-') ? { kind: 'train', id } : { kind: 'facility', id })[0] ?? 'street';
  return parseFloor(asked.get('floor')) ?? storedFloor() ?? 'street';
}

/** The floor to show something on: the one in view when it reaches it, but not the street, which covers it. */
export function floorFor(target: SelectionTarget, from: Floor): Floor {
  const floors = floorsOf(target);
  return floors.find((f) => f === from && f !== 'street') ?? floors[0] ?? from;
}
