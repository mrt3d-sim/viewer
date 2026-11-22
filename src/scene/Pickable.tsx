import type { ThreeEvent } from '@react-three/fiber';
import { useContext, useEffect, useRef, type ReactNode } from 'react';
import type { Group } from 'three';
import { SelectionContext, targetKey, type SelectionTarget } from '../selection/selection';
import { isDragRelease } from './clickGuard';
import { blockerHits, choosePick, registerPick } from './picking';

function resolve(e: ThreeEvent<PointerEvent | MouseEvent>): SelectionTarget | null {
  return choosePick([...e.intersections, ...blockerHits(e.ray)]);
}

/** Pick root for a target; the chosen target is resolved across all hits (choosePick), not the nearest one. */
export function Pickable({ target, children }: { target: SelectionTarget; children: ReactNode }) {
  const { onSelect, onHover, onHoverEnd } = useContext(SelectionContext);
  const ref = useRef<Group>(null);
  const key = targetKey(target);
  const targetRef = useRef(target);
  /** What the last move over this volume hovered, which rank can make another target than its own. */
  const hovering = useRef<SelectionTarget>(null);

  useEffect(() => {
    targetRef.current = target;
  });

  useEffect(() => {
    const obj = ref.current;
    if (!obj) return;
    return registerPick(targetRef.current, obj);
  }, [key]);

  const endHover = (): void => {
    if (hovering.current) onHoverEnd(hovering.current);
    hovering.current = null;
  };

  return (
    <group
      ref={ref}
      name={key}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        if (isDragRelease()) return;
        const t = resolve(e);
        if (t) onSelect(t);
      }}
      // Not onPointerOver: R3F skips that on the same object, where what blocks can change with the mode.
      onPointerMove={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        const t = resolve(e);
        if (!t) {
          endHover();
          return;
        }
        hovering.current = t;
        onHover(t);
      }}
      onPointerOut={endHover}
    >
      {children}
    </group>
  );
}
