import { useMemo } from 'react';
import type { Object3D } from 'three';
import { gateCabinets } from './layout';

/** 9 ticket-gate cabinets per GATE-n (yaw 0: passenger walks +X, placements.json). */
export function Gates({ cabinet }: { cabinet: Object3D }) {
  const clones = useMemo(
    () =>
      (['GATE-1', 'GATE-2'] as const).flatMap((gate) =>
        gateCabinets(gate).map((p) => {
          const c = cabinet.clone(true);
          c.position.copy(p);
          return c;
        }),
      ),
    [cabinet],
  );
  return (
    <group name="gates">
      {clones.map((c, i) => (
        <primitive key={i} object={c} />
      ))}
    </group>
  );
}
