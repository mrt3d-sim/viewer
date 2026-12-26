import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Floor } from '../scene/floors';
import { roomOf } from './flight';
import { amongWalls, FLOOR_VIEW, floorAt, viewAt } from './floorView';
import { FLY_IN_START, presetPose, PRESETS, type PresetId } from './presets';

const OUTSIDE = { street: false, room: null, cutaway: true, flying: false };
const at = (id: PresetId) => new Vector3(...PRESETS[id].eye);
const inside = (id: PresetId) => ({ street: false, room: roomOf(at(id)), cutaway: false, flying: false });

describe('floorAt', () => {
  it.each([
    ['overview', 'all'],
    ['floor-street', 'street'],
    ['floor-concourse', 'concourse'],
    ['floor-platform', 'platform'],
    ['concourse', 'concourse'],
    ['paid', 'concourse'],
    ['security', 'concourse'],
    ['side-exit', 'concourse'],
    ['ent-b', 'concourse'],
    ['ent-c', 'concourse'],
    ['ent-f', 'concourse'],
    ['platform', 'platform'],
    ['incident', 'platform'],
    ['train-1', 'platform'],
    ['arrival-2', 'platform'],
    ['street-a', 'street'],
    ['street-b', 'street'],
    ['roundabout', 'street'],
  ] as const)('%s belongs to %s, on a phone too', (id, floor) => {
    for (const portrait of [false, true]) expect(floorAt(presetPose(id, portrait), id)).toBe(floor);
  });

  it('a view from above without a floor of its own shows the whole station', () => {
    expect(floorAt(FLY_IN_START)).toBe('all');
    expect(floorAt(PRESETS['floor-platform'])).toBe('all');
  });

  it('every view of a floor is from outside, over the street, so that the cut is what it shows', () => {
    for (const id of Object.values(FLOOR_VIEW)) {
      for (const portrait of [false, true]) expect(presetPose(id, portrait).eye[1], id).toBeGreaterThan(22);
    }
  });
});

describe('amongWalls', () => {
  it.each([
    ['platform', 'the platform', [-45, 1.8, 3.5], true],
    ['street', 'the street before Entrance A', [-186.5, 20.2, -20.8], true],
    ['platform', 'the concourse, cut away over the platform', [-34.6, 10.5, -6.8], false],
    ['concourse', 'the street, cut away over the concourse', [-147.1, 19.4, -19], false],
  ] as const)('floor "%s", an eye in %s', (floor, _, eye, walls) => {
    expect(amongWalls(floor, new Vector3(...eye), false)).toBe(walls);
  });
});

describe('viewAt', () => {
  it('keeps the chosen floor while the camera moves outside', () => {
    for (const floor of ['all', 'concourse', 'platform'] as const) {
      expect(viewAt(floor, at('overview'), OUTSIDE)).toEqual({ floor, shell: floor, outdoors: false });
    }
    expect(viewAt('street', at('overview'), OUTSIDE)).toEqual({ floor: 'street', shell: 'street', outdoors: true });
  });

  it.each([
    ['all', 'concourse', 'concourse', false],
    ['all', 'platform', 'platform', false],
    ['concourse', 'platform', 'platform', false],
    ['street', 'concourse', 'concourse', false],
    // An entrance passage sees the street.
    ['all', 'ent-a', 'concourse', true],
  ] as const)('from %s into the room of %s: solid, and the floor of that room', (chosen, id, floor, outdoors) => {
    expect(viewAt(chosen, at(id), inside(id))).toEqual({ floor, shell: 'solid', outdoors });
  });

  it('over the cut-free platform there is no concourse to go into', () => {
    expect(viewAt('platform', at('concourse'), inside('concourse'))).toEqual({ floor: 'platform', shell: 'platform', outdoors: false });
    expect(viewAt('platform', at('platform'), inside('platform'))).toEqual({ floor: 'platform', shell: 'solid', outdoors: false });
  });

  it('a street view is the street', () => {
    for (const floor of ['all', 'street'] satisfies Floor[]) {
      expect(viewAt(floor, at('street-a'), { ...inside('street-a'), street: true })).toEqual({ floor: 'street', shell: 'street', outdoors: true });
    }
  });

  it('below ground the street is open: on a flight up it stays the floor, by hand it is left', () => {
    const below = new Vector3(-150, 10, 40);
    expect(viewAt('street', below, { ...OUTSIDE, flying: true })).toEqual({ floor: 'street', shell: 'all', outdoors: false });
    expect(viewAt('street', below, OUTSIDE)).toEqual({ floor: 'all', shell: 'all', outdoors: false });
  });
});
