import { Group, Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { closeGateParts, sideExit } from './Gates';
import { inRect, SIDE_EXIT_RECT } from './layout';

function part(name: string, extras: Record<string, unknown>): Object3D {
  const o = new Group();
  o.name = name;
  o.userData = extras;
  return o;
}

describe('closeGateParts', () => {
  it('slides a flap along its axis, swings a leaf about its hinge and leaves closed parts alone', () => {
    const root = new Group();
    const flap = part('ticket-gate-flap-a', { slideAxis: 'z', slideDistance: 0.25, restState: 'open' });
    const leaf = part('ticket-gate-wide-leaf-a', { hingeAxis: 'y', swingAngleDeg: -90, restState: 'open' });
    const door = part('SHELL-staff-door-1', { hingeAxis: 'y', swingAngleDeg: -90, restState: 'closed' });
    root.add(flap, leaf.add(door));
    closeGateParts(root);
    expect(flap.position.toArray()).toEqual([0, 0, 0.25]);
    expect(leaf.rotation.y).toBeCloseTo(-Math.PI / 2);
    expect(door.rotation.y).toBe(0);
    expect(door.position.toArray()).toEqual([0, 0, 0]);
  });
});

describe('sideExit', () => {
  it('shows every flap but the two outer ones, which close no lane', () => {
    const gate = (name: string, reach: number): Group => {
      const flaps = ['a', 'b'].map((side) => part(`${name}-flap-${side}`, {}));
      flaps.forEach((flap, i) => flap.position.setZ(i ? -reach : reach));
      return new Group().add(...flaps);
    };
    const flaps = sideExit(gate('ticket-gate', 0.3), gate('ticket-gate-wide', 0.9)).flatMap(({ children }) => children);
    const outside = flaps.filter((flap) => {
      const { x, z } = flap.getWorldPosition(new Vector3());
      return !inRect(SIDE_EXIT_RECT, x, z);
    });
    expect(flaps).toHaveLength(8);
    expect(outside).toHaveLength(2);
    expect(flaps.filter((flap) => !flap.visible)).toEqual(outside);
  });
});
