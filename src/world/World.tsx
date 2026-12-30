import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { DataTexture, Group, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, Vector3, type Camera, type Object3D, type WebGLRenderer } from 'three';
import type { CrowdId } from '../assets/manifest';
import type { StationAssets } from '../assets/useStationAssets';
import type { Snapshot } from '../contracts/types';
import { mulberry32 } from '../crowd/mulberry32';
import { logError } from '../errors/logError';
import { outdoorsActive } from '../scene/cutaway';
import { grainMap } from '../scene/grain';
import { fadeMap, GROUND_Y, groundFade, roadOver } from '../scene/Ground';
import { later } from '../scene/later';
import { DOWN } from '../scene/Lighting';
import { shown as isDrawn } from '../scene/pickPoint';
import { minuteOf } from '../scene/timeOfDay';
import { useReducedMotion } from '../scene/useReducedMotion';
import { COME_MS, comeIn, nextFrame, programsReady, startPrograms } from '../scene/warmUp';
import { useStationStore } from '../state/StoreProvider';
import { buildingNames, otherNames } from '../hud/stored';
import { roadNow } from './carFree';
import type { Flyers } from './flyers';
import { Labels } from './Labels';
import { landmarks as makeLandmarks } from './landmarks';
import { laneMap, WHEELS } from './laneMap';
import { leafMap } from './leafMap';
import type { People } from './people';
import { StreetPicture } from './shopWindows';
import street from './street.json';
import { createStreetObjects, lampLevel } from './streetObjects';
import { groundMaterial } from './surfaces';
import type { Traffic } from './traffic';
import { flatGeometry, ROAD_ORDER } from './worldGeometry';

/** Which windows are lit at night: 16 storeys of 16 that repeat, each of one colour. Their shape comes from the shader of the buildings. */
const WINDOWS = 16;
function windowMap(): DataTexture {
  const rand = mulberry32(17);
  const data = Array.from({ length: WINDOWS * WINDOWS }, () => {
    if (rand() > 0.22) return [0, 0, 0, 255];
    const [warm, power] = [rand(), 0.42 + rand() * 0.5];
    return [255 * power, (206 + warm * 34) * power, (140 + warm * 95) * power, 255];
  });
  const map = new DataTexture(new Uint8Array(data.flat()), WINDOWS, WINDOWS);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.repeat.setScalar(1 / WINDOWS);
  map.colorSpace = SRGBColorSpace;
  map.needsUpdate = true;
  return map;
}

/** So many are made, one a frame, so that the page stays free. */
export const PIECES = 31;
/** Under the loading screen one frame takes so much of them (ms, `assumption`): its drawing still moves, and a slow graphics chip is not waited for after each. */
const SLICE_MS = 30;

async function build(gl: WebGLRenderer, light: boolean, turn: () => Promise<void>, onPiece: (done: number) => void) {
  let made = 0;
  const next = (): Promise<void> => {
    onPiece(++made / PIECES);
    return turn();
  };
  const fade = fadeMap();
  const windows = windowMap();
  // For the shaders, which ask for them when they are built: their workers begin now.
  grainMap();
  const leaves = leafMap().drawn;
  await next();
  const flat = flatGeometry(street);
  await next();
  const lanes = laneMap();
  await next();
  const { houses, strips, panes } = makeLandmarks(windows, groundFade, street);
  const inPanes = new StreetPicture(gl, light);
  await next();
  const objects = await createStreetObjects(street, light, next);
  const paint = groundMaterial(fade, lanes, WHEELS);
  // A map of the sun that is drawn before would stay without the crowns.
  await leaves;
  const eye = new Vector3();
  return {
    flat,
    paint,
    houses,
    strips,
    panes: { group: new Group().add(panes), dispose: () => panes.material.dispose() },
    inPanes,
    objects: objects.group,
    setOpacity(opacity: number): void {
      for (const material of [paint, houses.material, panes.material]) comeIn(material, opacity);
      objects.setOpacity(opacity);
    },
    night: objects.night,
    /** `before`: the snapshot of the last picture. */
    update(now: Snapshot | undefined, before: Snapshot | undefined, seconds: number | null, traffic: Traffic | null, people: People | null, camera: Camera): void {
      const road = roadNow(now, before);
      objects.update(now?.sim_time, seconds, eye.copy(camera.position).setY(camera.position.y - GROUND_Y));
      // The road belongs to cars or to people: who comes waits until the others have gone.
      const cars = traffic?.move(seconds, camera, !road.closed && (road.jump || !people?.busy), road.jump) ?? false;
      people?.move(seconds, road, cars, camera);
      for (const { material } of [houses, panes]) material.emissiveIntensity = 0.6 * lampLevel(minuteOf(now?.sim_time) ?? 720);
    },
    dispose(): void {
      for (const part of [fade, windows, lanes, flat, houses.geometry, houses.material, strips.geometry, inPanes, objects, paint]) part.dispose();
    },
  };
}

/** Of the station model: what stands in for the street and the houses of the entrances as long as the streets are not there. */
const STAND_INS = ['SHELL-road', 'SHELL-pavement', 'SHELL-plinths', 'SHELL-canopies', 'SHELL-entrance-B', 'SHELL-entrance-A'] as const;

export interface WorldProps {
  /** For a phone. */
  light: boolean;
  /** Without the names. */
  bare: boolean;
  /** The loading screen lies over it: nothing comes in softly, the first picture is the whole one. */
  covered: boolean;
  /** The figures of the station, once they are here: they walk and ride in the street too. */
  crowd: Record<CrowdId, Object3D[]> | null;
  /** Without them the road stays empty. */
  vehicles: StationAssets['vehicles'];
  /** Share of the pieces that are made. */
  onPiece(done: number): void;
  /** They can stand whole in the next picture. */
  onReady(): void;
  onShow(shown: boolean): void;
  onMissing(): void;
}

/**
 * The streets round the station (none with `?world=0`): roads, pavements and plain blocks from OpenStreetMap, and what stands there. Drawn
 * with the street of the model: outside, and on the stairs and in the passages, from where people look up at it. Never in the hall, in the
 * cutaway or on another floor.
 */
export function World({ light, bare, covered, crowd, vehicles, onPiece, onReady, onShow, onMissing }: WorldProps) {
  const get = useThree((s) => s.get);
  const store = useStationStore();
  const group = useRef<Group>(null);
  const state = useRef({ ready: false, shown: false, drawn: false, late: false, whole: false, slice: 0, since: 0, opacity: 0, peopleSince: 0, trafficSince: 0, before: undefined as Snapshot | undefined });
  const reduced = useReducedMotion();
  const names = buildingNames.use();
  const others = otherNames.use();
  const [parts, setParts] = useState<Awaited<ReturnType<typeof build>> | null>(null);
  const [people, setPeople] = useState<People | null>(null);
  const [traffic, setTraffic] = useState<Traffic | null>(null);
  const [flyers, setFlyers] = useState<Flyers | null>(null);
  const [panes, setPanes] = useState<{ group: Group } | null>(null);

  const missing = useEffectEvent(onMissing);
  const piece = useEffectEvent(onPiece);
  const turn = useEffectEvent(async () => {
    if (covered && performance.now() - state.current.slice < SLICE_MS) return;
    await nextFrame();
    state.current.slice = performance.now();
  });
  const isReady = useEffectEvent(() => {
    state.current.ready = true;
    onReady();
  });
  useEffect(() => {
    let live = true;
    const building = build(get().gl, light, () => turn(), (done) => live && piece(done));
    building.then(
      (made) => {
        if (live) setParts(made);
      },
      (error: unknown) => {
        logError('world', error);
        if (live) missing();
      },
    );
    return () => {
      live = false;
      building.then((made) => made.dispose(), () => undefined);
    };
  }, [get, light]);

  useEffect(() => {
    if (!parts) return;
    let live = true;
    const { gl, scene, camera } = get();
    startPrograms(gl, group.current!, camera, scene);
    void programsReady(gl).then(() => {
      if (live) isReady();
    });
    return () => {
      live = false;
    };
  }, [get, parts]);

  const figures = useEffectEvent(() => crowd!);
  // The finest figure of each, which nobody in the street uses, comes later and makes another record of them.
  const far = crowd?.['crowd-office'][1];
  useEffect(() => {
    if (!parts || !far) return;
    const coming = import('./people').then(({ people }) => people(figures(), parts.night, light));
    return later('people', get, coming, (made) => {
      state.current.peopleSince = 0;
      setPeople(made);
    });
  }, [get, parts, far, light]);
  const { others: models, finest } = vehicles ?? {};
  useEffect(() => {
    if (!parts || !models) return;
    const coming = import('./traffic').then(({ traffic }) => traffic(models, parts.night, light));
    return later('traffic', get, coming, (made) => {
      state.current.trafficSince = 0;
      setTraffic(made);
    });
  }, [get, parts, models, light]);
  useEffect(() => {
    if (!traffic || !finest) return;
    return later('vehicles', get, Promise.resolve().then(() => traffic.finest(finest)), (made) => traffic.show(made));
  }, [get, traffic, finest]);
  // Not before the first picture people see: it does not wait for a bird.
  useEffect(() => {
    if (!parts || covered) return;
    return later('flyers', get, import('./flyers').then(({ flyers }) => flyers(light)), setFlyers);
  }, [get, parts, covered, light]);
  // Nor for the long program of the tall panes.
  useEffect(() => {
    if (!parts || covered) return;
    return later('panes', get, Promise.resolve(parts.panes), setPanes);
  }, [get, parts, covered]);

  /** The streets show whole, so nothing of the model may show through them. */
  const setWhole = (whole: boolean): void => {
    if (whole === state.current.whole) return;
    const parts = STAND_INS.flatMap((name) => get().scene.getObjectByName(name) ?? []);
    // The streets can be there before the station is.
    if (whole && parts.length === 0) return;
    state.current.whole = roadOver.value = whole;
    for (const part of parts) part.visible = !whole;
  };

  /** Until all its programs are there it stands hidden. */
  const stationStands = (): boolean => {
    const station = get().scene.getObjectByName('station');
    return station !== undefined && isDrawn(station);
  };

  const away = useEffectEvent(() => {
    setWhole(false);
    onShow(false);
  });
  useEffect(() => away, []);

  useFrame(() => {
    const s = state.current;
    const outside = outdoorsActive();
    const shown = parts !== null && s.ready && outside;
    // Until they come, the street of the model is in the picture: over that they fade in.
    if (!shown) s.late = outside && !covered;
    if (shown !== s.shown) {
      s.shown = shown;
      onShow(shown);
    }
    // Under the loading screen one picture brings them to the graphics chip. Then they rest, because a slow chip has the station to take in. Once that stands,
    // the next pictures are the first ones people see: the canvas hears later than the page that the loading screen goes.
    const visible = shown && (!covered || !s.drawn || stationStands());
    group.current!.visible = visible;
    if (visible) {
      s.drawn = true;
      const now = performance.now();
      // On the way from a recording to real time nothing is known for a moment: the road stays as it was.
      const snapshot = store.getState().station?.snapshot ?? s.before;
      const come = (since: number): number => (reduced.current ? 1 : Math.min(1, (now - since) / COME_MS));
      people?.setOpacity(come((s.peopleSince ||= now)));
      traffic?.setOpacity(come((s.trafficSince ||= now)));
      const seconds = reduced.current ? null : now / 1000;
      parts.update(snapshot, s.before, seconds, traffic, people, get().camera);
      const minute = minuteOf(snapshot?.sim_time) ?? 720;
      flyers?.move(seconds, minute, lampLevel(minute), get().camera);
      s.before = snapshot;
      if (s.opacity < 1) {
        s.since ||= now;
        s.opacity = reduced.current || !s.late ? 1 : Math.min(1, (now - s.since) / COME_MS);
        parts.setOpacity(s.opacity);
      } else if (panes && get().camera.position.y > DOWN[1]) {
        // Farther down everything has the light of the station.
        parts.inPanes.take(get().scene, minute, now, !reduced.current);
      }
    }
    setWhole(shown && s.opacity === 1);
  });

  return (
    <group ref={group} name="world" position={[0, GROUND_Y, 0]} visible={false}>
      {parts ? (
        <>
          <mesh name="ground" geometry={parts.flat} material={parts.paint} renderOrder={ROAD_ORDER} receiveShadow />
          <primitive object={parts.houses} />
          {panes ? <primitive object={panes.group} /> : <primitive object={parts.strips} />}
          {names || others ? <Labels known={names} others={others} gone={bare} /> : null}
          <primitive object={parts.objects} />
          {people ? <primitive object={people.group} /> : null}
          {traffic ? <primitive object={traffic.group} /> : null}
          {flyers ? <primitive object={flyers.group} /> : null}
        </>
      ) : null}
    </group>
  );
}
