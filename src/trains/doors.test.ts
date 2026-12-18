import { describe, expect, it } from 'vitest';
import type { Train } from '../contracts/types';
import { createStationStore } from '../state/store';
import { Group, Object3D, Vector3 } from 'three';
import { TRACK_Z } from '../scene/layout';
import { CAR_OFFSETS } from './trackMath';
import { DOOR_SLIDE_MS, doorsOpen, platformLeaves, platformSide, stepDoor } from './doors';
import { readFixture } from './fixture';

describe('doorsOpen', () => {
  it('opens track 2 on the message where its train enters doors_open and closes on doors_closed', () => {
    const store = createStationStore();
    const prev = new Map<string, string>();
    let opened = 0;
    let closed = 0;
    for (const msg of readFixture()) {
      store.receive(msg);
      const trains = store.getState().station?.snapshot.trains ?? [];
      for (const t of trains) {
        const before = prev.get(t.id);
        if (t.track === 2 && before !== t.state) {
          if (t.state === 'doors_open') {
            expect(doorsOpen(trains, 2)).toBe(true);
            opened += 1;
          }
          if (t.state === 'doors_closed' && before === 'boarding') {
            expect(doorsOpen(trains, 2)).toBe(false);
            closed += 1;
          }
        }
        prev.set(t.id, t.state);
      }
    }
    expect(opened).toBeGreaterThan(0);
    expect(closed).toBeGreaterThan(0);
  });

  it('is per track and true for boarding', () => {
    const trains = [{ id: 'TS-01', track: 1, state: 'boarding' } as Train];
    expect(doorsOpen(trains, 1)).toBe(true);
    expect(doorsOpen(trains, 2)).toBe(false);
  });
});

describe('stepDoor', () => {
  it('slides open over 800 ms and back', () => {
    expect(DOOR_SLIDE_MS).toBe(800);
    expect(stepDoor(0, true, 400, false)).toBeCloseTo(0.5, 6);
    expect(stepDoor(0.5, true, 800, false)).toBe(1);
    expect(stepDoor(1, false, 200, false)).toBeCloseTo(0.75, 6);
    expect(stepDoor(0.1, false, 800, false)).toBe(0);
  });

  it('snaps under reduced motion', () => {
    expect(stepDoor(0, true, 1, true)).toBe(1);
    expect(stepDoor(1, false, 1, true)).toBe(0);
  });
});

describe('platformSide', () => {
  it('opens the right (+Z) side of forward cars and the left side of the turned trailing head, on both tracks', () => {
    for (const track of [1, 2] as const) {
      expect(platformSide(track, 0)).toBe('right');
      expect(platformSide(track, Math.PI)).toBe('left');
    }
  });
});

describe('platformSide against the assets sideNormal extras (handoff batch 4)', () => {
  it('picks, for every car of both consists, the door group whose world normal faces the island (z toward 0)', () => {
    for (const track of [1, 2] as const) {
      const consist = new Group();
      consist.position.z = TRACK_Z[track];
      consist.rotation.y = track === 2 ? Math.PI : 0;
      const cars = CAR_OFFSETS.map((x, i) => {
        const car = new Group();
        car.position.x = x;
        if (i === CAR_OFFSETS.length - 1) car.rotation.y = Math.PI;
        for (const [side, nz] of [['right', 1], ['left', -1]] as const) {
          const doors = new Group();
          doors.name = `car-doors-${side}`;
          doors.userData = { side, sideNormal: [0, 0, nz] };
          car.add(doors);
        }
        consist.add(car);
        return car;
      });
      consist.updateMatrixWorld(true);
      for (const car of cars) {
        const side = platformSide(track, car.rotation.y);
        const group = car.getObjectByName(`car-doors-${side}`)!;
        const n = new Vector3(...(group.userData['sideNormal'] as [number, number, number])).transformDirection(group.matrixWorld);
        expect(Math.sign(n.z), `track ${track}, car at ${car.position.x}: ${side}`).toBe(-Math.sign(TRACK_Z[track]));
      }
    }
  });
});

describe('platformLeaves', () => {
  it('collects only the leaves of the given side with their slide distance', () => {
    const car = new Group();
    for (const side of ['left', 'right']) {
      const doors = new Group();
      doors.name = `ratangga-middle-doors-${side}`;
      for (const leaf of ['1a', '1b']) {
        const o = new Object3D();
        o.name = `ratangga-middle-door-${side}-${leaf}`;
        o.userData = { slideAxis: 'x', slideDistance: leaf.endsWith('a') ? -0.63 : 0.63 };
        o.add(Object.assign(new Object3D(), { name: `${o.name}-panel` }));
        doors.add(o);
      }
      car.add(doors);
    }
    const leaves = platformLeaves(car, 'right');
    expect(leaves.map((l) => [l.object.name, l.slideDistance])).toEqual([
      ['ratangga-middle-door-right-1a', -0.63],
      ['ratangga-middle-door-right-1b', 0.63],
    ]);
    expect(leaves.every((l) => l.closedX === 0)).toBe(true);
  });
});
