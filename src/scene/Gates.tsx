import { useEffect, useMemo } from 'react';
import type { Object3D } from 'three';
import { gateCabinets } from './layout';
import { registerOutline } from './picking';

/** 9 ticket-gate cabinets per GATE-n (yaw 0: passenger walks +X, placements.json). */
export function Gates({ cabinet }: { cabinet: Object3D }) {
  const clones = useMemo(
    () =>
      (['GATE-1', 'GATE-2'] as const).map((gate) => ({
        gate,
        cabinets: gateCabinets(gate).map((p) => {
          const c = cabinet.clone(true);
          c.position.copy(p);
          return c;
        }),
      })),
    [cabinet],
  );
  useEffect(() => {
    const offs = clones.map((g) => registerOutline(`facility:${g.gate}`, g.cabinets));
    return () => offs.forEach((off) => off());
  }, [clones]);
  return (
    <group name="gates">
      {clones.flatMap((g) => g.cabinets).map((c, i) => (
        <primitive key={i} object={c} />
      ))}
    </group>
  );
}
