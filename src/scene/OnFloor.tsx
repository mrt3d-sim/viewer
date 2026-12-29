import { useFrame } from '@react-three/fiber';
import { useRef, type ReactNode } from 'react';
import type { Group } from 'three';
import { drawnOn } from './cutaway';
import type { Level } from './floors';

/** Things that a cut to another floor takes away; the street takes all but what one sees down its stairs. */
export function OnFloor({ floors, children }: { floors: readonly Level[]; children: ReactNode }) {
  const ref = useRef<Group>(null);
  useFrame(() => {
    if (ref.current) ref.current.visible = drawnOn(floors);
  });
  return <group ref={ref}>{children}</group>;
}
