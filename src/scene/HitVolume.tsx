import type { ReactNode } from 'react';
import type { Vec3 } from './layout';
import { volumeRaycast } from './picking';

/** Invisible (material.visible = false: skipped by every render pass, still raycast) pick volume. */
export function HitVolume({ centre, children }: { centre: Vec3; children: ReactNode }) {
  return (
    <mesh position={centre} raycast={volumeRaycast} userData={{ pick: true }}>
      {children}
      <meshBasicMaterial visible={false} />
    </mesh>
  );
}
