import { memo, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import type { Group, Material, Mesh, Object3D, Raycaster, Intersection, Side } from 'three';
import { Box3, DoubleSide, FrontSide, Mesh as ThreeMesh, Vector3 } from 'three';
import { RAIL_Y, TRACK_Z, type Track } from '../scene/layout';
import { useNearAndFar, type Pair } from '../scene/nearAndFar';
import { Pickable } from '../scene/Pickable';
import { registerOutline } from '../scene/picking';
import { createDoorDisplay, type DisplayText, type DoorDisplay } from './doorDisplay';
import { platformLeaves, platformSide, type DoorLeaf } from './doors';
import { setLamps, type End, type LampLooks } from './lamps';
import { CAR_OFFSETS, insideBox } from './trackMath';

/** Car body size (assets README "Ratangga cars"): 6 × 20 m long, 3.7 m high, 3.0 m wide. */
const HIT_SIZE: [number, number, number] = [120, 3.7, 3.0];

const noRaycast = (): void => {};
const CAR = new Box3(new Vector3(-HIT_SIZE[0] / 12, 0, -HIT_SIZE[2] / 2), new Vector3(HIT_SIZE[0] / 12, HIT_SIZE[1], HIT_SIZE[2] / 2));
const at = new Vector3();
/** From the camera to a car: it stands along the track, the one way or the other. */
const metresTo = (car: Object3D, eye: Vector3): number => CAR.distanceToPoint(car.getWorldPosition(at).sub(eye).negate());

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

/** The clipped cars from Trains (clones share their geometry and materials). */
export interface CarModels {
  head: Object3D;
  middle: Object3D;
  looks: LampLooks;
}

/** The six cars of a train in one model: head (nose +X) + 4 middle + head turned π. */
export interface Cars {
  cars: Object3D[];
  looks: LampLooks;
  /** Platform-side door leaves. */
  doors: DoorLeaf[];
  interior: Interior;
  displays: DoorDisplay | null;
}

function carsOf({ head, middle, looks }: CarModels, track: Track): Cars {
  const cars = CAR_OFFSETS.map((x, i) => {
    const isHead = i === 0 || i === CAR_OFFSETS.length - 1;
    const car = (isHead ? head : middle).clone(true);
    car.position.x = x;
    if (i === CAR_OFFSETS.length - 1) car.rotation.y = Math.PI;
    // One invisible box per consist takes the picks instead of ~50k-triangle car meshes.
    car.traverse((o) => {
      if ((o as Mesh).isMesh) o.raycast = noRaycast;
    });
    return car;
  });
  return { cars, looks, doors: cars.flatMap((car) => platformLeaves(car, platformSide(track, car.rotation.y))), interior: interiorOf(cars), displays: createDoorDisplay(cars) };
}

interface ConsistProps {
  id: string;
  track: Track;
  models: CarModels;
  /** For the cars by the camera, once they are here; `ready`: they can be drawn. */
  near: CarModels | null;
  ready: RefObject<boolean>;
  register(id: string, group: Group | null, cars?: readonly Cars[]): void;
  /** Door indicator text; redrawn only when it changes. */
  display: DisplayText;
  /** The end with the white lamps. */
  ahead: End;
  /** Their light, and that of the red ones, for a train that leads with its first car. */
  glow: Mesh | null;
}

/** Six-car Ratangga; track 2 consist yawed π. */
export const Consist = memo(function Consist({ id, track, models, near, ready, register, display, ahead, glow }: ConsistProps) {
  const ref = useRef<Group>(null);

  const far = useMemo(() => carsOf(models, track), [models, track]);
  const close = useMemo(() => near && carsOf(near, track), [near, track]);
  const drawn = useMemo(() => (close ? [far, close] : [far]), [far, close]);
  useEffect(() => () => far.displays?.dispose(), [far]);
  useEffect(() => () => close?.displays?.dispose(), [close]);
  useEffect(() => {
    for (const { displays } of drawn) displays?.show(display);
  }, [drawn, display]);
  useLayoutEffect(() => {
    for (const { cars, looks } of drawn) setLamps(cars, looks, ahead);
  }, [drawn, ahead]);
  const light = useMemo(() => glow?.clone(), [glow]);
  const pairs = useMemo(() => (close?.cars ?? []).map((car, i): Pair => ({ far: far.cars[i]!, near: car, metres: (eye) => metresTo(car, eye) })), [far, close]);
  useNearAndFar('car', pairs, ready);

  const hitSide = useMemo(() => drawnSide(models.middle), [models]);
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
  }, [track]);
  useLayoutEffect(() => {
    register(id, ref.current, drawn);
    return () => register(id, null);
  }, [id, register, drawn]);

  useEffect(() => registerOutline(`train:${id}`, drawn.flatMap(({ cars }) => cars)), [id, drawn]);

  return (
    <Pickable target={{ kind: 'train', id }}>
      <group ref={ref} name={`consist-${id}`}>
        {drawn.flatMap(({ cars }) => cars).map((c, i) => (
          <primitive key={i} object={c} />
        ))}
        {light && <primitive object={light} rotation-y={ahead === 1 ? 0 : Math.PI} raycast={noRaycast} />}
        <mesh position={[0, HIT_SIZE[1] / 2, 0]} raycast={hitRaycast} userData={{ pick: true }}>
          <boxGeometry args={HIT_SIZE} />
          <meshBasicMaterial visible={false} side={hitSide} />
        </mesh>
      </group>
    </Pickable>
  );
});
