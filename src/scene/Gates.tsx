import { useEffect, useMemo } from 'react';
import { MathUtils, type Object3D } from 'three';
import { gateCabinets, WIDE_GATES, type GateId } from './layout';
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
 * 9 ticket-gate cabinets and one ticket-gate-wide per GATE-n (GATE-1 yaw 0, GATE-2 yaw 180; placements.json), flaps
 * and leaves closed. They stay closed: the crowd is static, so no figure passes.
 */
export function Gates({ cabinet, wide }: { cabinet: Object3D; wide: Object3D }) {
  const clones = useMemo(
    () =>
      GATES.map((gate) => {
        const cabinets = gateCabinets(gate).map(({ position, yaw }) => {
          const c = cabinet.clone(true);
          c.position.copy(position);
          c.rotation.y = yaw;
          closeGateParts(c);
          return c;
        });
        const w = wide.clone(true);
        w.position.set(...WIDE_GATES[gate].position);
        w.rotation.y = WIDE_GATES[gate].yaw;
        closeGateParts(w);
        // The outer flap facing world −Z (the array end) closes no lane: local −Z (flap-b) unless turned by 180°.
        const end = w.getObjectByName(Math.cos(WIDE_GATES[gate].yaw) > 0 ? 'ticket-gate-wide-flap-b' : 'ticket-gate-wide-flap-a');
        if (end) end.visible = false;
        return { gate, parts: [...cabinets, w] };
      }),
    [cabinet, wide],
  );
  useEffect(() => {
    const offs = clones.map((g) => registerOutline(`facility:${g.gate}`, g.parts));
    return () => offs.forEach((off) => off());
  }, [clones]);
  return (
    <group name="gates">
      {clones.flatMap((g) => g.parts).map((c, i) => (
        <primitive key={i} object={c} />
      ))}
    </group>
  );
}
