import { useEffect, useMemo } from 'react';
import { Group, MathUtils, type Object3D } from 'three';
import { gateCabinets, WIDE_GATES, type GateId } from './layout';
import { mergeParts } from './mergeParts';
import { registerOutline } from './picking';

const GATES: readonly GateId[] = ['GATE-1', 'GATE-2'];

type Axis = 'x' | 'y' | 'z';

/**
 * Moves every part that rests open (extras `restState: "open"`) to its closed pose: `slideAxis` translates by
 * `slideDistance`, `hingeAxis` rotates by `swingAngleDeg` (assets README "Gates").
 */
export function closeGateParts(root: Object3D): void {
  root.traverse((o) => {
    const x = o.userData as { restState?: string; slideAxis?: Axis; slideDistance?: number; hingeAxis?: Axis; swingAngleDeg?: number };
    if (x.restState !== 'open') return;
    if (x.slideAxis && x.slideDistance !== undefined) o.position[x.slideAxis] += x.slideDistance;
    if (x.hingeAxis && x.swingAngleDeg !== undefined) o.rotation[x.hingeAxis] += MathUtils.degToRad(x.swingAngleDeg);
  });
}

/**
 * The ticket-gate cabinets and the ticket-gate-wide of each GATE-n (GATE-1 yaw 0, GATE-2 yaw 180; placements.json), flaps
 * and leaves closed. They stay closed: the crowd is static, so no figure passes. Each GATE-n is merged: as 102 parts they
 * were over 40 % of the draw calls of the start view, and three draws glass twice.
 */
export function Gates({ cabinet, wide }: { cabinet: Object3D; wide: Object3D }) {
  const gates = useMemo(
    () =>
      GATES.map((gate) => {
        const cabinets = gateCabinets(gate).map(({ position, yaw }) => {
          const c = cabinet.clone(true);
          c.position.copy(position);
          c.rotation.y = yaw;
          closeGateParts(c);
          return c;
        });
        const wides = [WIDE_GATES[gate] ?? []].flat().map(({ position, yaw }) => {
          const w = wide.clone(true);
          w.position.set(...position);
          w.rotation.y = yaw;
          closeGateParts(w);
          // The outer flap facing world +Z (the array end) closes no lane: local +Z (flap-a) unless turned by 180°.
          const end = w.getObjectByName(Math.cos(yaw) > 0 ? 'ticket-gate-wide-flap-a' : 'ticket-gate-wide-flap-b');
          if (end) end.visible = false;
          return w;
        });
        const meshes = mergeParts([...cabinets, ...wides]);
        const group = new Group();
        group.name = gate;
        group.add(...meshes);
        return { gate, group, meshes };
      }),
    [cabinet, wide],
  );
  useEffect(() => {
    const offs = gates.map(({ gate, group }) => registerOutline(`facility:${gate}`, [group]));
    return () => {
      offs.forEach((off) => off());
      for (const { meshes } of gates) for (const mesh of meshes) mesh.geometry.dispose();
    };
  }, [gates]);
  return (
    <group name="gates">
      {gates.map(({ gate, group }) => (
        <primitive key={gate} object={group} />
      ))}
    </group>
  );
}
