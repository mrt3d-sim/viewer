import { act } from '@testing-library/react';
import { BoxGeometry, Group, Matrix4, Mesh, Object3D, Vector3, type InstancedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { GATE_LANES, openLanes } from './gateLanes';
import { closeGateParts, Gates, laneFlaps, moveFlaps, sideExit } from './Gates';
import { gateCabinets, inRect, SIDE_EXIT_RECT } from './layout';
import { outlineRegistry } from './picking';
import { mountScene } from './testRoot';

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

describe('laneFlaps', () => {
  /** As in its file: at rest both flaps stand in the cabinet. */
  const cabinet = (): Group => {
    const flaps = [['a', 0.25], ['b', -0.25]] as const;
    const parts = flaps.map(([side, slideDistance]) => {
      const flap = part(`ticket-gate-flap-${side}`, { slideAxis: 'z', slideDistance, restState: 'open' });
      const panel = new Mesh(new BoxGeometry(0.02, 0.4, 0.25));
      panel.name = `${flap.name}-panel`;
      return flap.add(panel);
    });
    return new Group().add(...parts);
  };
  const standing = (['GATE-1', 'GATE-2'] as const).flatMap((gate) =>
    gateCabinets(gate).map(({ position, yaw }) => {
      const one = cabinet();
      one.position.copy(position);
      one.rotation.y = yaw;
      closeGateParts(one);
      return one;
    }),
  );
  const flaps = laneFlaps(standing);
  const middleOf = ({ mesh }: (typeof flaps)[number], i: number): number => {
    const at = new Matrix4();
    mesh.getMatrixAt(i, at);
    return at.elements[14]!;
  };

  it('closes every lane from both sides, and leaves the flaps beside the rows where they stand', () => {
    expect(flaps).toHaveLength(2);
    for (const { lanes } of flaps) expect(lanes.map(({ name }) => name).sort()).toEqual(GATE_LANES.map(({ name }) => name).sort());
    GATE_LANES.forEach(({ name, z }) => {
      const sides = flaps.map((part) => middleOf(part, part.lanes.findIndex((lane) => lane.name === name)) - z).sort((a, b) => a - b);
      expect(sides[0], name).toBeCloseTo(-0.2);
      expect(sides[1], name).toBeCloseTo(0.2);
    });
    const left = standing.flatMap(({ children }) => children).filter(({ visible }) => visible);
    expect(left).toHaveLength(2 * standing.length - 2 * GATE_LANES.length);
  });

  it('belong to their gate line, so that they turn red with it when it fails', async () => {
    const root = await mountScene(<Gates cabinet={cabinet()} wide={new Group()} />, [0, 10, 0], [0, 8, 1]);
    for (const gate of ['GATE-1', 'GATE-2']) {
      const flaps = outlineRegistry.get(`facility:${gate}`)!.flatMap((o) => o.getObjectsByProperty('isInstancedMesh', true) as InstancedMesh[]);
      expect(flaps.map(({ count }) => count)).toEqual(Array(2).fill(GATE_LANES.filter((lane) => lane.gate === gate).length));
    }
    root.unmount();
  });

  it('of the model for close by stand as those of the other one do', async () => {
    const { name, gate, z } = GATE_LANES[3]!;
    const root = await mountScene(<Gates cabinet={cabinet()} wide={new Group()} nearCabinet={cabinet()} nearWide={new Group()} />, [0, 10, 0], [0, 8, 1]);
    openLanes.set(name, 1);
    act(() => root.state.advance(0.01));
    openLanes.clear();
    const [far, near] = outlineRegistry.get(`facility:${gate}`)!.map((line) =>
      (line.getObjectsByProperty('isInstancedMesh', true) as InstancedMesh[]).flatMap((mesh) => Array.from({ length: mesh.count }, (_, i) => +(mesh.instanceMatrix.array[16 * i + 14]! - z).toFixed(3))),
    );
    expect(far).toEqual(expect.arrayContaining([-0.45, 0.45]));
    expect(near).toEqual(far);
    root.unmount();
  });

  it('slides the two flaps of the lane that opens into their cabinets, and no other one', () => {
    const { name, z } = GATE_LANES[3]!;
    for (const part of flaps) {
      const before = part.lanes.map((_, i) => middleOf(part, i));
      moveFlaps(part, new Map([[name, 1]]));
      part.lanes.forEach((lane, i) => {
        if (lane.name === name) expect(Math.abs(middleOf(part, i) - z)).toBeCloseTo(0.45);
        else expect(middleOf(part, i)).toBe(before[i]);
      });
      moveFlaps(part, new Map());
      expect(part.lanes.map((_, i) => middleOf(part, i))).toEqual(before);
    }
  });
});
