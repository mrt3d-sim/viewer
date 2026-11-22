import type { ThreeEvent } from '@react-three/fiber';
import { useContext, useEffect, useRef, type ReactNode } from 'react';
import type { Group, Object3D } from 'three';
import { SelectionContext, targetKey, type SelectionTarget } from '../selection/selection';

/** targetKey → picked object, for test hooks (project a target to screen via its world box). */
export const pickRegistry = new Map<string, Object3D>();

export function Pickable({ target, children }: { target: SelectionTarget; children: ReactNode }) {
  const { onSelect, onHover, onHoverEnd } = useContext(SelectionContext);
  const ref = useRef<Group>(null);
  const key = targetKey(target);

  useEffect(() => {
    const obj = ref.current;
    if (!obj) return;
    pickRegistry.set(key, obj);
    return () => {
      if (pickRegistry.get(key) === obj) pickRegistry.delete(key);
    };
  }, [key]);

  return (
    <group
      ref={ref}
      name={key}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onSelect(target);
      }}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        onHover(target);
      }}
      onPointerOut={() => onHoverEnd(target)}
    >
      {children}
    </group>
  );
}
