import { useFrame } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plane, Vector3, type Group, type Material, type Mesh, type Object3D } from 'three';
import type { Track } from '../scene/layout';
import { useStation, useStationStore } from '../state/StoreProvider';
import type { StoreState } from '../state/store';
import { Consist } from './Consist';
import { TrainInterpolator, type TrainSample } from './interpolator';
import { asTrack, CLIP_X, isConsistVisible } from './trackMath';

const displayed = new Map<string, TrainSample>();

/**
 * Test hook (Task 11): the interpolated consist centre x of the last rendered frame (also while the
 * consist is hidden beyond ±210 m), or null for a train not in the stream. Cleared on <Trains> unmount.
 */
export function displayedTrainX(id: string): number | null {
  return displayed.get(id)?.x ?? null;
}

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

/** Clones of the loaded cars whose materials (cloned once, shared by every consist) clip at x = ±150. */
function clippedPrototypes(head: Object3D, middle: Object3D): Prototypes {
  const planes = [new Plane(new Vector3(-1, 0, 0), CLIP_X), new Plane(new Vector3(1, 0, 0), CLIP_X)];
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

function place(group: Group, s: TrainSample | undefined): void {
  if (s) group.position.x = s.x;
  group.visible = s !== undefined && isConsistVisible(s.x);
}

/** One consist per train at its interpolated x (VIEW-03); positions written per frame, no React state. */
export function Trains({ head, middle }: { head: Object3D; middle: Object3D }) {
  const store = useStationStore();
  const key = useStation(trainKey);
  const [interpolator] = useState(() => new TrainInterpolator());
  const groups = useRef(new Map<string, Group>());
  const version = useRef(-1);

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

  useEffect(() => () => displayed.clear(), []);

  const register = useCallback((id: string, group: Group | null) => {
    if (group) groups.current.set(id, group);
    else groups.current.delete(id);
  }, []);

  useFrame(() => {
    const now = performance.now();
    const v = store.getVersion();
    if (v !== version.current) {
      version.current = v;
      const snapshot = store.getState().station?.snapshot;
      interpolator.update(snapshot?.trains ?? [], now, snapshot?.clock.paused ?? false);
    }
    const samples = interpolator.sample(now);
    displayed.clear();
    for (const [id, s] of samples) displayed.set(id, s);
    for (const [id, group] of groups.current) place(group, samples.get(id));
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
