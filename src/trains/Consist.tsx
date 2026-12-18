import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { Group, Material, Mesh, Object3D, Raycaster, Intersection, Side } from 'three';
import { DoubleSide, FrontSide, Mesh as ThreeMesh } from 'three';
import { RAIL_Y, TRACK_Z, type Track } from '../scene/layout';
import { Pickable } from '../scene/Pickable';
import { registerOutline } from '../scene/picking';
import { createDoorDisplay, type DisplayText } from './doorDisplay';
import { platformLeaves, platformSide, type DoorLeaf } from './doors';
import { CAR_OFFSETS, insideBox } from './trackMath';

/** Car body size (assets README "Ratangga cars"): 6 × 20 m long, 3.7 m high, 3.0 m wide. */
const HIT_SIZE: [number, number, number] = [120, 3.7, 3.0];

const noRaycast = (): void => {};

/** Cars drawn double-sided show their inside where the end wall cuts them, so the cut is picked too. */
function drawnSide(car: Object3D): Side {
  const materials: Material[] = [];
  car.traverse((o) => {
    if ((o as Mesh).isMesh) materials.push(...[(o as Mesh).material].flat());
  });
  return materials.some((m) => m.side === DoubleSide) ? DoubleSide : FrontSide;
}

/** Car interior (decision 135): `<car>-interior` shows, its `hideWhileShown` vestibules hide; off by default. */
export interface Interior {
  shows: Object3D[];
  hides: Object3D[];
  on: boolean;
}

export function setInterior(interior: Interior, on: boolean): void {
  if (interior.on === on) return;
  interior.on = on;
  for (const o of interior.shows) o.visible = on;
  for (const o of interior.hides) o.visible = !on;
}

function interiorOf(cars: readonly Object3D[]): Interior {
  const interior: Interior = { shows: [], hides: [], on: true };
  for (const car of cars) {
    car.traverse((o) => {
      const hide: unknown = o.userData['hideWhileShown'];
      if (typeof o.userData['showWhen'] !== 'string') return;
      interior.shows.push(o);
      // Inside the body: its shadow is the body's, so no shadow draws for it.
      o.traverse((c) => (c.castShadow = false));
      const vestibules = typeof hide === 'string' ? car.getObjectByName(hide) : undefined;
      if (vestibules) interior.hides.push(vestibules);
    });
  }
  setInterior(interior, false);
  return interior;
}

interface ConsistProps {
  id: string;
  track: Track;
  /** Clipped prototypes from Trains (clones share their geometry and materials). */
  head: Object3D;
  middle: Object3D;
  register(id: string, group: Group | null, doors?: DoorLeaf[], interior?: Interior): void;
  /** Door indicator text; redrawn only when it changes. */
  display?: DisplayText | undefined;
}

/** Six-car Ratangga: head (nose +X) + 4 middle + head turned π; track 2 consist yawed π. */
export const Consist = memo(function Consist({ id, track, head, middle, register, display }: ConsistProps) {
  const ref = useRef<Group>(null);

  const cars = useMemo(
    () =>
      CAR_OFFSETS.map((x, i) => {
        const isHead = i === 0 || i === CAR_OFFSETS.length - 1;
        const car = (isHead ? head : middle).clone(true);
        car.position.x = x;
        if (i === CAR_OFFSETS.length - 1) car.rotation.y = Math.PI;
        // One invisible box per consist takes the picks instead of ~50k-triangle car meshes.
        car.traverse((o) => {
          if ((o as Mesh).isMesh) o.raycast = noRaycast;
        });
        return car;
      }),
    [head, middle],
  );
  const doors = useMemo(() => cars.flatMap((car) => platformLeaves(car, platformSide(track, car.rotation.y))), [cars, track]);
  const interior = useMemo(() => interiorOf(cars), [cars]);
  const screens = useMemo(() => createDoorDisplay(cars), [cars]);
  useEffect(() => () => screens?.dispose(), [screens]);
  useEffect(() => {
    if (display) screens?.show(display);
  }, [screens, display]);

  const hitSide = useMemo(() => drawnSide(middle), [middle]);
  const hitRaycast = useMemo(
    () =>
      function (this: Mesh, raycaster: Raycaster, hits: Intersection[]): void {
        if (!ref.current?.visible) return;
        const found: Intersection[] = [];
        ThreeMesh.prototype.raycast.call(this, raycaster, found);
        // The raycaster ignores clipping planes: past the end walls nothing is drawn, so nothing is hit.
        for (const hit of found) if (insideBox(hit.point.x)) hits.push(hit);
      },
    [],
  );

  useLayoutEffect(() => {
    const g = ref.current;
    if (!g) return;
    g.visible = false;
    g.position.set(0, RAIL_Y, TRACK_Z[track]);
    g.rotation.y = track === 2 ? Math.PI : 0;
    register(id, g, doors, interior);
    return () => register(id, null);
  }, [id, track, register, doors, interior]);

  useEffect(() => registerOutline(`train:${id}`, cars), [id, cars]);

  return (
    <Pickable target={{ kind: 'train', id }}>
      <group ref={ref} name={`consist-${id}`}>
        {cars.map((c, i) => (
          <primitive key={i} object={c} />
        ))}
        <mesh position={[0, HIT_SIZE[1] / 2, 0]} raycast={hitRaycast} userData={{ pick: true }}>
          <boxGeometry args={HIT_SIZE} />
          <meshBasicMaterial visible={false} side={hitSide} />
        </mesh>
      </group>
    </Pickable>
  );
});
