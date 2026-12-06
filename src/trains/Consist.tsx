import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { Group, Material, Mesh, Object3D, Raycaster, Intersection, Side } from 'three';
import { DoubleSide, FrontSide, Mesh as ThreeMesh } from 'three';
import { RAIL_Y, TRACK_Z, type Track } from '../scene/layout';
import { Pickable } from '../scene/Pickable';
import { registerOutline } from '../scene/picking';
import { platformLeaves, platformSide, type DoorLeaf } from './doors';
import { CAR_OFFSETS, CLIP_X } from './trackMath';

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

interface ConsistProps {
  id: string;
  track: Track;
  /** Clipped prototypes from Trains (clones share their geometry and materials). */
  head: Object3D;
  middle: Object3D;
  register(id: string, group: Group | null, doors?: DoorLeaf[]): void;
}

/** Six-car Ratangga: head (nose +X) + 4 middle + head turned π; track 2 consist yawed π. */
export const Consist = memo(function Consist({ id, track, head, middle, register }: ConsistProps) {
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

  const hitSide = useMemo(() => drawnSide(middle), [middle]);
  const hitRaycast = useMemo(
    () =>
      function (this: Mesh, raycaster: Raycaster, hits: Intersection[]): void {
        if (!ref.current?.visible) return;
        const found: Intersection[] = [];
        ThreeMesh.prototype.raycast.call(this, raycaster, found);
        // The raycaster ignores clipping planes: past the end walls nothing is drawn, so nothing is hit.
        for (const hit of found) if (Math.abs(hit.point.x) <= CLIP_X) hits.push(hit);
      },
    [],
  );

  useLayoutEffect(() => {
    const g = ref.current;
    if (!g) return;
    g.visible = false;
    g.position.set(0, RAIL_Y, TRACK_Z[track]);
    g.rotation.y = track === 2 ? Math.PI : 0;
    register(id, g, doors);
    return () => register(id, null);
  }, [id, track, register, doors]);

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
