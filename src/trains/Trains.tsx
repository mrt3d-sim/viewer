import { useFrame } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plane, Vector3, type Group, type Material, type Mesh, type Object3D } from 'three';
import type { Track } from '../scene/layout';
import { useStation, useStationStore } from '../state/StoreProvider';
import type { StoreState } from '../state/store';
import { Consist } from './Consist';
import { placeLeaves, stepDoor, trainDoorsOpen, type DoorLeaf } from './doors';
import { useReducedMotion } from '../scene/useReducedMotion';
import { TrainInterpolator, type TrainSample } from './interpolator';
import { asTrack, CLIP_X, isConsistVisible } from './trackMath';

/** "id:track" list of renderable trains; a string so the selector result is stable between deltas. */
function trainKey(s: StoreState): string {
  const trains = s.station?.snapshot.trains ?? [];
  return trains
    .filter((t) => asTrack(t.track) !== null)
    .map((t) => `${t.id}:${t.track}`)
    .join(',');
}

interface Prototypes {
  head: Object3D;
  middle: Object3D;
  materials: Material[];
}

/** Clones of the loaded cars whose materials (cloned once, shared by every consist) clip at the box end walls. */
function clippedPrototypes(head: Object3D, middle: Object3D): Prototypes {
  const planes = [new Plane(new Vector3(-1, 0, 0), CLIP_X[1]), new Plane(new Vector3(1, 0, 0), -CLIP_X[0])];
  const cache = new Map<Material, Material>();
  const clip = (m: Material): Material => {
    let c = cache.get(m);
    if (!c) {
      c = m.clone();
      c.clippingPlanes = planes;
      c.clipShadows = true;
      cache.set(m, c);
    }
    return c;
  };
  const proto = (src: Object3D): Object3D => {
    const root = src.clone(true);
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(clip) : clip(mesh.material);
    });
    return root;
  };
  return { head: proto(head), middle: proto(middle), materials: [...cache.values()] };
}

interface Placed {
  group: Group;
  /** Platform-side door leaves (Consist). */
  doors: DoorLeaf[];
}

function place(group: Group, s: TrainSample | undefined): void {
  if (s) group.position.x = s.x;
  group.visible = s !== undefined && isConsistVisible(s.x);
}

/** One consist per train at its interpolated x (VIEW-03); positions written per frame, no React state. */
export function Trains({ head, middle }: { head: Object3D; middle: Object3D }) {
  const store = useStationStore();
  const key = useStation(trainKey);
  const [interpolator] = useState(() => new TrainInterpolator());
  const groups = useRef(new Map<string, Placed>());
  const open = useRef(new Set<string>());
  /** Door open fraction 0..1 per train. */
  const fractions = useRef(new Map<string, number>());
  const version = useRef(-1);
  const reduced = useReducedMotion();

  const trains = useMemo(
    () =>
      key === ''
        ? []
        : key.split(',').map((entry) => {
            const i = entry.lastIndexOf(':');
            return { id: entry.slice(0, i), track: Number(entry.slice(i + 1)) as Track };
          }),
    [key],
  );

  const protos = useMemo(() => clippedPrototypes(head, middle), [head, middle]);
  useEffect(() => () => {
    for (const m of protos.materials) m.dispose();
  }, [protos]);

  const register = useCallback((id: string, group: Group | null, doors: DoorLeaf[] = []) => {
    fractions.current.delete(id);
    if (group) groups.current.set(id, { group, doors });
    else groups.current.delete(id);
  }, []);

  useFrame((_, delta) => {
    const now = performance.now();
    const v = store.getVersion();
    if (v !== version.current) {
      version.current = v;
      const snapshot = store.getState().station?.snapshot;
      const trains = snapshot?.trains ?? [];
      interpolator.update(trains, now, snapshot?.clock.paused ?? false);
      open.current = new Set(trains.filter((t) => trainDoorsOpen(t.state)).map((t) => t.id));
    }
    const samples = interpolator.sample(now);
    for (const [id, p] of groups.current) {
      place(p.group, samples.get(id));
      // Same step and easing as the PSD leaves (Psd.tsx), so both slide together.
      const prev = fractions.current.get(id) ?? 0;
      const next = stepDoor(prev, open.current.has(id), delta * 1000, reduced.current);
      if (next === prev) continue;
      fractions.current.set(id, next);
      placeLeaves(p.doors, next);
    }
  });

  return (
    <group name="trains">
      {trains.map((t) => (
        <Consist
          key={`${t.id}:${t.track}`}
          id={t.id}
          track={t.track}
          head={protos.head}
          middle={protos.middle}
          register={register}
        />
      ))}
    </group>
  );
}
