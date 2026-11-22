import { useEffect, useMemo } from 'react';
import type { Object3D } from 'three';
import { PSD_YAW, PSD_Z, psdBayCentres, type Track } from './layout';

export interface PsdLeaf {
  /** Bay index 0..23, ordered by world x (psdBayCentres()). */
  bay: number;
  /** Leaf node; slide it along its local X (panel frame). */
  object: Object3D;
  /** Local x when closed. */
  closedX: number;
  /** Node extras slideDistance (±1 m): open = closedX + slideDistance. */
  slideDistance: number;
}

/** Door leaves per track for Task 6; filled while <Psd> is mounted. */
export const psdLeaves: Record<Track, PsdLeaf[]> = { 1: [], 2: [] };

const TRACKS: readonly Track[] = [1, 2];
const LEAF_NAMES = ['psd-panel-leaf-left', 'psd-panel-leaf-right'];

/** 24 psd-panel clones per platform edge (shared geometry/materials) at the PSD bay centres. */
export function Psd({ panel }: { panel: Object3D }) {
  const sides = useMemo(
    () =>
      TRACKS.map((track) => {
        const leaves: PsdLeaf[] = [];
        const bays = psdBayCentres().map((x, bay) => {
          const clone = panel.clone(true);
          clone.position.set(x, 0, PSD_Z[track]);
          clone.rotation.y = PSD_YAW[track];
          for (const name of LEAF_NAMES) {
            const leaf = clone.getObjectByName(name);
            const slide: unknown = leaf?.userData['slideDistance'];
            if (leaf && typeof slide === 'number') {
              leaves.push({ bay, object: leaf, closedX: leaf.position.x, slideDistance: slide });
            }
          }
          return clone;
        });
        return { track, bays, leaves };
      }),
    [panel],
  );

  useEffect(() => {
    for (const s of sides) psdLeaves[s.track] = s.leaves;
    return () => {
      for (const s of sides) if (psdLeaves[s.track] === s.leaves) psdLeaves[s.track] = [];
    };
  }, [sides]);

  return (
    <group name="psd">
      {sides.map((s) => (
        <group key={s.track} name={`psd-track-${s.track}`}>
          {s.bays.map((b, i) => (
            <primitive key={i} object={b} />
          ))}
        </group>
      ))}
    </group>
  );
}
