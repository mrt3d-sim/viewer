import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useContext, useEffect, useRef, type ReactNode } from 'react';
import type { Group } from 'three';
import { SelectionContext, targetKey, type SelectionTarget } from '../selection/selection';
import { isDragRelease } from './clickGuard';
import { inView } from './cutaway';
import { blockerHits, choosePick, registerPick } from './picking';

function resolve(e: ThreeEvent<PointerEvent | MouseEvent>): SelectionTarget | null {
  return choosePick([...e.intersections, ...blockerHits(e.ray)]);
}

function usePickHandlers() {
  const { onSelect, onHover, onHoverEnd } = useContext(SelectionContext);
  /** What the last move over this volume hovered, which rank can make another target than its own. */
  const hovering = useRef<SelectionTarget>(null);

  const endHover = (): void => {
    if (hovering.current) onHoverEnd(hovering.current);
    hovering.current = null;
  };

  return {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (isDragRelease()) return;
      const t = resolve(e);
      if (t) onSelect(t);
    },
    // Not onPointerOver: R3F skips that on the same object, where what blocks can change with the mode.
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      const t = resolve(e);
      if (!t) {
        endHover();
        return;
      }
      hovering.current = t;
      onHover(t);
    },
    onPointerOut: endHover,
  };
}

/**
 * A further volume inside a Pickable. R3F books hover per event object, so a second mesh sharing the
 * Pickable's would lose the booking when it becomes the nearest and leave the hover stuck.
 */
export function PickArea({ children }: { children: ReactNode }) {
  return <group {...usePickHandlers()}>{children}</group>;
}

/** Pick root for a target; the chosen target is resolved across all hits (choosePick), not the nearest one. */
export function Pickable({ target, children }: { target: SelectionTarget; children: ReactNode }) {
  const handlers = usePickHandlers();
  const ref = useRef<Group>(null);
  const key = targetKey(target);
  const targetRef = useRef(target);

  useEffect(() => {
    targetRef.current = target;
  });

  useEffect(() => {
    const obj = ref.current;
    if (!obj) return;
    return registerPick(targetRef.current, obj);
  }, [key]);

  // Hidden with its floor: a popup loses its line then, and the pointer passes through.
  useFrame(() => {
    if (ref.current) ref.current.visible = inView(targetRef.current);
  });

  return (
    <group ref={ref} name={key} {...handlers}>
      {children}
    </group>
  );
}
