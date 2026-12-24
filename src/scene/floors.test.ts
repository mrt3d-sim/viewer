import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SelectionTarget } from '../selection/selection';
import { floorBeside, floorFor, floorsOf, floorToOpen, getFloor, parseFloor, setFloor, storedFloor, storeFloor, type Floor } from './floors';

const facility = (id: string): SelectionTarget => ({ kind: 'facility', id });
const train: SelectionTarget = { kind: 'train', id: 'TS-01' };

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

describe('floors', () => {
  it('knows the floors something can be seen on, its own first', () => {
    expect(floorsOf(train)).toEqual(['platform']);
    expect(floorsOf({ kind: 'platform', track: 1 })).toEqual(['platform']);
    expect(floorsOf(facility('PSD-1'))).toEqual(['platform']);
    expect(floorsOf(facility('GATE-2'))).toEqual(['concourse']);
    for (const id of ['ESC-P2', 'STR-P3', 'LFT-1']) expect(floorsOf(facility(id)), id).toEqual(['platform', 'concourse']);
    for (const id of ['ESC-C1', 'STR-C4', 'LFT-2']) expect(floorsOf(facility(id)), id).toEqual(['concourse', 'street']);
    expect(floorsOf(facility('XYZ-9'))).toEqual([]);
  });

  it.each([
    ['all', 'ESC-P2', 'platform'],
    ['platform', 'ESC-P2', 'platform'],
    ['concourse', 'ESC-P2', 'concourse'],
    ['street', 'ESC-P2', 'platform'],
    ['platform', 'GATE-1', 'concourse'],
    ['platform', 'LFT-2', 'concourse'],
    // The canopy and the ground would hide it.
    ['street', 'LFT-2', 'concourse'],
    ['concourse', 'XYZ-9', 'concourse'],
  ] as const)('from %s, %s is shown on %s', (from, id, floor) => {
    expect(floorFor(facility(id), from)).toBe(floor);
  });

  it('goes one floor up or down and stops at either end', () => {
    const walk = (step: 1 | -1) => (['street', 'concourse', 'platform', 'all'] as const).map((f) => floorBeside(f, step));
    expect(walk(1)).toEqual([null, 'street', 'concourse', 'platform']);
    expect(walk(-1)).toEqual(['concourse', 'platform', null, 'street']);
  });

  it('tells who listens only when the floor changes', () => {
    setFloor('all');
    setFloor('platform');
    expect(getFloor()).toBe('platform');
  });
});

describe('the floor of this session', () => {
  it('comes back, and anything else in storage is as if absent', () => {
    expect(storedFloor()).toBeNull();
    storeFloor('platform');
    expect(storedFloor()).toBe('platform');
    for (const bad of ['', 'roof', 'Platform', '{}']) {
      sessionStorage.setItem('floor', bad);
      expect(storedFloor(), bad).toBeNull();
    }
    expect(parseFloor(null)).toBeNull();
  });

  it('a link that names a floor names the one chosen since, so a reload opens there; any other address stays as it is', () => {
    history.replaceState(null, '', '/?world=0');
    storeFloor('platform');
    expect(location.search).toBe('?world=0');
    history.replaceState(null, '', '/?floor=platform&world=0');
    storeFloor('concourse');
    expect(location.search).toBe('?floor=concourse&world=0');
  });

  it.each([
    ['', null, 'street'],
    ['', 'concourse', 'concourse'],
    ['?floor=platform', 'concourse', 'platform'],
    ['?focus=GATE-1', 'platform', 'concourse'],
    ['?focus=TS-03&floor=street', null, 'platform'],
    ['?focus=XYZ-9&floor=platform', 'concourse', 'street'],
    ['?focus=ESC-P9', 'concourse', 'street'],
    ['?focus=%3Cimg%3E', 'concourse', 'concourse'],
  ] as const)('the address %j with %j kept opens on %s', (address, kept, floor) => {
    history.replaceState(null, '', `/${address}`);
    if (kept) sessionStorage.setItem('floor', kept);
    expect(floorToOpen()).toBe(floor);
  });

  it('a floor that is chosen ends the object in the address, and leaves real time or the moment of the recording', () => {
    history.replaceState(null, '', '/?focus=ESC-P2&world=0');
    storeFloor('concourse');
    expect([location.search, floorToOpen()]).toEqual(['?world=0&replay=off&floor=concourse', 'concourse']);
    history.replaceState(null, '', '/?focus=ESC-P2&replay=600');
    storeFloor('street');
    expect(location.search).toBe('?replay=600&floor=street');
    history.replaceState(null, '', '/?focus=%3Cimg%3E');
    storeFloor('platform');
    expect(location.search, 'it was no object, so the recording could play').toBe('?floor=platform');
  });

  const blocked = (): never => {
    throw new DOMException('blocked', 'SecurityError');
  };

  it('works without storage', () => {
    vi.stubGlobal('sessionStorage', { getItem: blocked, setItem: blocked, clear: () => undefined });
    history.replaceState(null, '', '/?floor=platform');
    expect(storedFloor()).toBeNull();
    expect(() => storeFloor('street' satisfies Floor)).not.toThrow();
    expect(location.search).toBe('?floor=street');
  });

  it('works when the browser refuses the address', () => {
    history.replaceState(null, '', '/?floor=platform');
    const refused = vi.spyOn(history, 'replaceState').mockImplementation(blocked);
    expect(() => storeFloor('street')).not.toThrow();
    refused.mockRestore();
    expect(storedFloor()).toBe('street');
  });
});
