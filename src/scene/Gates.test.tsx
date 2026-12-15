import { Group, Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { closeGateParts } from './Gates';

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
