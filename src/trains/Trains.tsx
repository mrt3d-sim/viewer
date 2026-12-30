import { useFrame } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plane, Vector3, type Group, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import type { Track } from '../scene/layout';
import { useStation, useStationStore } from '../state/StoreProvider';
import type { StoreState } from '../state/store';
import { useI18n } from '../i18n/I18nProvider';
import { Consist, setInterior, type CarModels, type Cars } from './Consist';
import { displayText } from './doorDisplay';
import { lampGlow, lampLooks, leadingEnd } from './lamps';
import { DOOR_SLIDE_MS, placeLeaves, stepDoor, trainDoorsOpen } from './doors';
import { mirrorPlatform } from '../scene/FloorMirror';
import { drawOnce } from '../scene/glass';
import { usePrograms } from '../scene/nearAndFar';
import { MATERIAL_TOKENS } from '../scene/Placeholders';
import { useReducedMotion } from '../scene/useReducedMotion';
import { TrainInterpolator } from './interpolator';
import { asTrack, CLIP_X, drawnX, isConsistVisible } from './trackMath';
import { PAINTED, placePanes, seeInside } from './windows';
import { TRACK_Z } from '../scene/layout';
import { psdLeaves } from '../scene/Psd';
import type { Train } from '../contracts/types';

/**
 * The train at each platform, or the one that comes there or leaves: metres from its stop, and how far its doors stand open, 0 to 1; its state and its load as the last message has them.
 * For those who get on and off (`platforms.ts`), in the same frame.
 */
export const trainsNow: Record<Track, ({ x: number; open: number } & Pick<Train, 'id' | 'state' | 'load'>) | null> = { 1: null, 2: null };
/** After the camera, and before who walks and who waits. */
const TRAINS_PRIORITY = -0.3;

/** "id:track" list of renderable trains; a string so the selector result is stable between deltas. */
function trainKey(s: StoreState): string {
  const trains = s.station?.snapshot.trains ?? [];
  return trains
    .filter((t) => asTrack(t.track) !== null)
    .map((t) => `${t.id}:${t.track}`)
    .join(',');
}

/** "id:state" list, so a consist re-renders (and its displays redraw) only when a train changes state. */
function stateKey(s: StoreState): string {
  return (s.station?.snapshot.trains ?? []).map((t) => `${t.id}:${t.state}`).join(',');
}

/** Camera on the platform level beside the consist (decision 135 "camera near"): the interior shows without open doors. */
const NEAR = { below: 5, across: 12, along: 70 };

interface Prototypes extends CarModels {
  materials: Material[];
}

/** Nothing of a train is drawn beyond the end walls of the box. */
const BOX_ENDS = [new Plane(new Vector3(-1, 0, 0), CLIP_X[1]), new Plane(new Vector3(1, 0, 0), -CLIP_X[0])];

/** Clones of the loaded cars whose materials (cloned once, shared by every consist) clip at the box end walls. */
function clippedPrototypes(head: Object3D, middle: Object3D): Prototypes {
  const cache = new Map<Material, MeshStandardMaterial>();
  const clip = (m: Material): Material => {
    let c = cache.get(m);
    if (!c) {
      c = (m as MeshStandardMaterial).clone();
      c.clippingPlanes = BOX_ENDS;
      c.clipShadows = true;
      mirrorPlatform(c);
      // The lining and the floor end in one plane with the body at both ends of a car: the body wins, or both flicker in the gap. As bright as the outside, the lining was white.
      if (m.name.startsWith('interior.')) Object.assign(c, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4, envMapIntensity: 1 });
      if (m.name === 'interior.screen_glass') {
        // Pale as in the files, a row of these panes was a milky wall in the open doors.
        drawOnce(c);
        c.color.set(MATERIAL_TOKENS.glass.color);
        c.opacity = MATERIAL_TOKENS.glass.opacity;
      }
      if (PAINTED.includes(m.name)) c.onBeforeCompile = seeInside;
      cache.set(m, c);
    }
    return c;
  };
  const proto = (src: Object3D): Object3D => {
    const root = src.clone(true);
    placePanes(root);
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(clip) : clip(mesh.material);
    });
    return root;
  };
  const cars = { head: proto(head), middle: proto(middle) };
  const looks = lampLooks([...cache.values()]);
  return { ...cars, looks, materials: [...cache.values(), ...Object.values(looks).flatMap(({ lit, dark }) => [lit, dark])] };
}

interface Placed {
  group: Group;
  /** Once, or for afar and for close by. */
  cars: readonly Cars[];
  track: Track;
}

function place(group: Group, x: number | undefined): void {
  if (x !== undefined) group.position.x = x;
  group.visible = x !== undefined && isConsistVisible(x);
}

interface TrainsProps {
  head: Object3D;
  middle: Object3D;
  /** The models for the cars by the camera, once they are here. */
  nearHead?: Object3D | undefined;
  nearMiddle?: Object3D | undefined;
}

/** One consist per train at its interpolated x (VIEW-03), braking and pulling away (`drawnX`); positions written per frame, no React state. */
export function Trains({ head, middle, nearHead, nearMiddle }: TrainsProps) {
  const store = useStationStore();
  const key = useStation(trainKey);
  const states = useStation(stateKey);
  const { t } = useI18n();
  const [interpolator] = useState(() => new TrainInterpolator());
  const groups = useRef(new Map<string, Placed>());
  const told = useRef(new Map<string, Train>());
  const leaving = useRef(new Set<string>());
  /** Door open fraction 0..1 per consist: it stays when the models for close by join it. */
  const fractions = useRef(new WeakMap<Group, number>());
  const version = useRef(-1);
  const pace = useRef(1);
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

  const shown = useMemo(() => {
    const byId = new Map<string, Train['state']>(
      states === '' ? [] : states.split(',').map((e) => [e.slice(0, e.lastIndexOf(':')), e.slice(e.lastIndexOf(':') + 1) as Train['state']]),
    );
    return new Map(
      trains.map(({ id, track }) => {
        const state = byId.get(id) ?? 'approaching';
        return [id, { display: displayText(state, track, t), ahead: leadingEnd(state, track) }];
      }),
    );
  }, [states, trains, t]);

  const protos = useMemo(() => clippedPrototypes(head, middle), [head, middle]);
  useEffect(() => () => {
    for (const m of protos.materials) m.dispose();
  }, [protos]);
  const glow = useMemo(() => lampGlow(head, BOX_ENDS), [head]);
  useEffect(() => () => {
    glow?.geometry.dispose();
    (glow?.material as Material | undefined)?.dispose();
  }, [glow]);
  const near = useMemo(() => (nearHead && nearMiddle ? clippedPrototypes(nearHead, nearMiddle) : null), [nearHead, nearMiddle]);
  useEffect(() => () => {
    for (const m of near?.materials ?? []) m.dispose();
  }, [near]);
  // Here, once for all trains.
  const ready = usePrograms(useMemo(() => (near ? [near.head, near.middle] : []).map((car) => ({ near: car })), [near]));

  const register = useCallback((id: string, group: Group | null, cars: readonly Cars[] = []) => {
    if (!group) return void groups.current.delete(id);
    // Consist placed its group on its track before registering.
    groups.current.set(id, { group, cars, track: group.position.z > 0 ? 2 : 1 });
    for (const { doors } of cars) placeLeaves(doors, fractions.current.get(group) ?? 0);
  }, []);

  useFrame(({ camera }, delta) => {
    const now = performance.now();
    const v = store.getVersion();
    if (v !== version.current) {
      version.current = v;
      const snapshot = store.getState().station?.snapshot;
      const trains = snapshot?.trains ?? [];
      interpolator.update(trains, now, snapshot?.clock.paused ?? false);
      told.current = new Map(trains.map((t) => [t.id, t]));
      leaving.current = new Set(trains.filter((t) => t.state === 'departing' || t.state === 'departed').map((t) => t.id));
      // The simulator shuts the doors 30 simulated seconds before a train leaves: from 11× on they slide faster, to be shut after 24 of them.
      pace.current = Math.max(1, ((snapshot?.clock.multiplier ?? 1) * DOOR_SLIDE_MS) / 24_000);
    }
    const samples = interpolator.sample(now);
    const screens: Record<Track, number> = { 1: 0, 2: 0 };
    trainsNow[1] = trainsNow[2] = null;
    for (const [id, p] of groups.current) {
      const sample = samples.get(id);
      const drawn = sample && drawnX(sample.x, leaving.current.has(id));
      const prev = fractions.current.get(p.group) ?? 0;
      // The picture is a message behind: a train stands only when this frame and the one before have it where the last message has it. Until then it rolls, with its doors shut.
      const rolling = !sample || sample.x !== sample.toX || p.group.position.x !== drawn;
      const { state = 'departed', load = 0 } = told.current.get(id) ?? {};
      const next = rolling ? 0 : stepDoor(prev, trainDoorsOpen(state), delta * 1000 * pace.current, reduced.current);
      screens[p.track] = Math.max(screens[p.track], next);
      place(p.group, drawn);
      if (drawn !== undefined && p.group.visible && !(Math.abs(drawn) >= Math.abs(trainsNow[p.track]?.x ?? Infinity))) trainsNow[p.track] = { id, x: drawn, open: next, state, load };
      const { x, y, z } = camera.position;
      const beside = y < NEAR.below && Math.abs(z - TRACK_Z[p.track]) < NEAR.across && Math.abs(x - p.group.position.x) < NEAR.along;
      for (const { interior } of p.cars) setInterior(interior, p.group.visible && (next > 0 || beside));
      if (next === prev) continue;
      fractions.current.set(p.group, next);
      for (const { doors } of p.cars) placeLeaves(doors, next);
    }
    // The screen doors go with the doors of the train behind them.
    for (const track of [1, 2] as const) placeLeaves(psdLeaves[track], screens[track]);
  }, TRAINS_PRIORITY);
  useEffect(() => () => void (trainsNow[1] = trainsNow[2] = null), []);

  return (
    <group name="trains">
      {trains.map((tr) => (
        <Consist
          key={`${tr.id}:${tr.track}`}
          id={tr.id}
          track={tr.track}
          models={protos}
          near={near}
          ready={ready}
          register={register}
          glow={glow}
          {...shown.get(tr.id)!}
        />
      ))}
    </group>
  );
}
