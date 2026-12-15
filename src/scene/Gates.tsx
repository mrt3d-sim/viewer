import { useEffect, useMemo } from 'react';
import type { Object3D } from 'three';
import { gateCabinets, WIDE_GATES, type GateId } from './layout';
import { registerOutline } from './picking';

const GATES: readonly GateId[] = ['GATE-1', 'GATE-2'];

/** 9 ticket-gate cabinets and one ticket-gate-wide per GATE-n (GATE-1 yaw 0, GATE-2 yaw 180; placements.json). */
export function Gates({ cabinet, wide }: { cabinet: Object3D; wide: Object3D }) {
  const clones = useMemo(
    () =>
      GATES.map((gate) => {
        const cabinets = gateCabinets(gate).map(({ position, yaw }) => {
          const c = cabinet.clone(true);
          c.position.copy(position);
          c.rotation.y = yaw;
          return c;
        });
        const w = wide.clone(true);
        w.position.set(...WIDE_GATES[gate].position);
        w.rotation.y = WIDE_GATES[gate].yaw;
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
