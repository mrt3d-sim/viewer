import { useEffect, useMemo } from 'react';
import { Group, MathUtils, type Object3D } from 'three';
import { gateCabinets, SIDE_EXIT, WIDE_GATES, type GateId } from './layout';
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

/** A gate where it stands, flaps and leaves closed, but for the flap `end`: it closes no lane. */
function closed(prop: Object3D, { position, yaw }: { position: Iterable<number>; yaw: number }, end?: string): Object3D {
  const gate = prop.clone(true);
  gate.position.fromArray([...position]);
  gate.rotation.y = yaw;
  closeGateParts(gate);
  const flap = end && gate.getObjectByName(end);
  if (flap) flap.visible = false;
  return gate;
}

/** The gates of the side exit. Their two outer flaps close no lane. */
export const sideExit = (cabinet: Object3D, wide: Object3D): Object3D[] => [
  ...SIDE_EXIT.cabinets.map((at, i) => closed(cabinet, at, i === 0 ? 'ticket-gate-flap-b' : undefined)),
  closed(wide, SIDE_EXIT.wide, 'ticket-gate-wide-flap-a'),
];

/**
 * The ticket-gate cabinets and the ticket-gate-wide of each GATE-n (GATE-1 yaw 0, GATE-2 yaw 180; placements.json), flaps
 * and leaves closed. They stay closed: the crowd is static, so no figure passes. Each GATE-n is merged: as 102 parts they
 * were over 40 % of the draw calls of the start view, and three draws glass twice.
 */
export function Gates({ cabinet, wide }: { cabinet: Object3D; wide: Object3D }) {
  const gates = useMemo(
    () =>
      GATES.map((gate) => {
        const cabinets = gateCabinets(gate).map((at) => closed(cabinet, at));
        // The outer flap faces world +Z (the array end): local +Z (flap-a) unless turned by 180°.
        const wides = [WIDE_GATES[gate] ?? []].flat().map((at) => closed(wide, at, Math.cos(at.yaw) > 0 ? 'ticket-gate-wide-flap-a' : 'ticket-gate-wide-flap-b'));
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
