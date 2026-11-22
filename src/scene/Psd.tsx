import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { Object3D } from 'three';
import { useStationStore } from '../state/StoreProvider';
import { registerOutline } from './picking';
import { doorsOpen, easeDoor, stepDoor } from '../trains/doors';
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

function useReducedMotion() {
  const ref = useRef(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = (): void => {
      ref.current = mq.matches;
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return ref;
}

/** Slides each track's leaves open while its train is doors_open/boarding (constraints "Doors"). */
function PsdDoors() {
  const store = useStationStore();
  const reduced = useReducedMotion();
  const version = useRef(-1);
  const open = useRef<Record<Track, boolean>>({ 1: false, 2: false });
  const fraction = useRef<Record<Track, number>>({ 1: 0, 2: 0 });

  useFrame((_, delta) => {
    const v = store.getVersion();
    if (v !== version.current) {
      version.current = v;
      const trains = store.getState().station?.snapshot.trains ?? [];
      for (const track of TRACKS) open.current[track] = doorsOpen(trains, track);
    }
    for (const track of TRACKS) {
      const prev = fraction.current[track];
      const next = stepDoor(prev, open.current[track], delta * 1000, reduced.current);
      if (next === prev) continue;
      fraction.current[track] = next;
      const e = easeDoor(next);
      for (const leaf of psdLeaves[track]) leaf.object.position.x = leaf.closedX + leaf.slideDistance * e;
    }
  });

  return null;
}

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
    const offs = sides.map((s) => registerOutline(`facility:PSD-${s.track}`, s.bays));
    return () => offs.forEach((off) => off());
  }, [sides]);

  useEffect(() => {
    for (const s of sides) psdLeaves[s.track] = s.leaves;
    return () => {
      for (const s of sides) if (psdLeaves[s.track] === s.leaves) psdLeaves[s.track] = [];
    };
  }, [sides]);

  return (
    <group name="psd">
      <PsdDoors />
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
