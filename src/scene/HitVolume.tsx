import type { ReactNode } from 'react';
import type { Vec3 } from './layout';

/** Invisible (material.visible = false: skipped by every render pass, still raycast) pick volume. */
export function HitVolume({ centre, children }: { centre: Vec3; children: ReactNode }) {
  return (
    <mesh position={centre} userData={{ pick: true }}>
      {children}
      <meshBasicMaterial visible={false} />
    </mesh>
  );
}
