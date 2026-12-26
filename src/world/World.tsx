import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { DataTexture, LinearMipmapLinearFilter, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, type Group } from 'three';
import { mulberry32 } from '../crowd/crowdMath';
import { logError } from '../errors/logError';
import { outdoorsActive } from '../scene/cutaway';
import { fadeMap, GROUND_Y, groundFade } from '../scene/Ground';
import { shown as isDrawn } from '../scene/pickPoint';
import { minuteOf } from '../scene/timeOfDay';
import { useReducedMotion } from '../scene/useReducedMotion';
import { COME_MS, nextFrame, programsReady, startPrograms } from '../scene/warmUp';
import { useStationStore } from '../state/StoreProvider';
import { buildingNames, otherNames } from '../hud/stored';
import { Labels } from './Labels';
import { landmarks as makeLandmarks } from './landmarks';
import street from './street.json';
import { createStreetObjects, lampLevel } from './streetObjects';
import { blockGeometry, flatGeometry, ROAD_ORDER } from './worldGeometry';

/** Windows in each direction of the night picture, and pixels of one. */
const WINDOWS = 16;
const PX = 16;
/** Which pixels of a window are glass: two panes with a bar between them. */
const glass = (x: number, y: number): boolean => y > 4 && y < 13 && x > 1 && x < 14 && x !== 8;

/** Repeats, with sharp edges from near by. */
function tiled(data: Uint8Array, size: number): DataTexture {
  const map = new DataTexture(data, size, size);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** One window of one storey by day: its glass a little darker than the wall, and a faint line at the floor. */
function storeyMap(): DataTexture {
  const data = new Uint8Array(PX * PX * 4).fill(255);
  for (let i = 0; i < PX * PX; i++) {
    const [x, y] = [i % PX, Math.floor(i / PX)];
    if (glass(x, y)) data.set([184, 196, 206], i * 4);
    else if (y < 2) data.fill(205, i * 4, i * 4 + 3);
  }
  return tiled(data, PX);
}

/** The same windows at night, some of them lit; the first of the first storey is dark, which is where the roofs look it up. */
function windowMap(): DataTexture {
  const rand = mulberry32(17);
  const size = WINDOWS * PX;
  const data = new Uint8Array(size * size * 4).fill(255);
  for (let i = 0; i < size * size; i++) data.fill(0, i * 4, i * 4 + 3);
  for (let n = 1; n < WINDOWS * WINDOWS; n++) {
    if (rand() > 0.24) continue;
    const warm = rand();
    const power = 0.3 + rand() * 0.6;
    const colour = [255, 206 + warm * 34, 140 + warm * 95].map((c) => c * power);
    for (let i = 0; i < PX * PX; i++) {
      const [x, y] = [i % PX, Math.floor(i / PX)];
      if (glass(x, y)) data.set(colour, ((Math.floor(n / WINDOWS) * PX + y) * size + (n % WINDOWS) * PX + x) * 4);
    }
  }
  const map = tiled(data, size);
  map.repeat.setScalar(1 / WINDOWS);
  map.colorSpace = SRGBColorSpace;
  return map;
}

/** So many are made, one a frame, so that the page stays free. */
export const PIECES = 16;
/** Under the loading screen one frame takes so much of them (ms, `assumption`): its drawing still moves, and a slow graphics chip is not waited for after each. */
const SLICE_MS = 30;

async function build(light: boolean, turn: () => Promise<void>, onPiece: (done: number) => void) {
  let made = 0;
  const next = (): Promise<void> => {
    onPiece(++made / PIECES);
    return turn();
  };
  const fade = fadeMap();
  const storey = storeyMap();
  const windows = windowMap();
  await next();
  const flat = flatGeometry(street);
  await next();
  const blocks = blockGeometry(street, groundFade);
  await next();
  const landmarks = makeLandmarks(windows, groundFade);
  await next();
  const objects = await createStreetObjects(street, light, next);
  // At one height the later shape wins, so none can flicker. They come after what stands on them; the offset lifts them off the street of the model while they fade in.
  const paint = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, alphaMap: fade, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  const walls = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, map: storey, emissive: '#FFFFFF', emissiveMap: windows, emissiveIntensity: 0, transparent: true });
  return {
    flat,
    blocks,
    paint,
    walls,
    landmarks,
    objects: objects.group,
    setOpacity(opacity: number): void {
      paint.opacity = walls.opacity = landmarks.material.opacity = opacity;
      objects.setOpacity(opacity);
    },
    update(simTime: string | undefined, seconds: number | null): void {
      objects.update(simTime, seconds);
      walls.emissiveIntensity = landmarks.material.emissiveIntensity = 0.6 * lampLevel(minuteOf(simTime) ?? 720);
    },
    dispose(): void {
      for (const part of [fade, storey, windows, flat, blocks, landmarks.geometry, landmarks.material, objects, paint, walls]) part.dispose();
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
export function World({ light, bare, covered, onPiece, onReady, onShow, onMissing }: WorldProps) {
  const get = useThree((s) => s.get);
  const store = useStationStore();
  const group = useRef<Group>(null);
  const state = useRef({ ready: false, shown: false, drawn: false, late: false, whole: false, slice: 0, since: 0, opacity: 0 });
  const reduced = useReducedMotion();
  const names = buildingNames.use();
  const others = otherNames.use();
  const [parts, setParts] = useState<Awaited<ReturnType<typeof build>> | null>(null);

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
    const building = build(light, () => turn(), (done) => live && piece(done));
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
  }, [light]);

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

  /** The streets show whole, so nothing of the model may show through them. */
  const setWhole = (whole: boolean): void => {
    if (whole === state.current.whole) return;
    const parts = STAND_INS.flatMap((name) => get().scene.getObjectByName(name) ?? []);
    // The streets can be there before the station is.
    if (whole && parts.length === 0) return;
    state.current.whole = whole;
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
      parts.update(store.getState().station?.snapshot.sim_time, reduced.current ? null : now / 1000);
      if (s.opacity < 1) {
        s.since ||= now;
        s.opacity = reduced.current || !s.late ? 1 : Math.min(1, (now - s.since) / COME_MS);
        parts.setOpacity(s.opacity);
      }
    }
    setWhole(shown && s.opacity === 1);
  });

  return (
    <group ref={group} name="world" position={[0, GROUND_Y, 0]} visible={false}>
      {parts ? (
        <>
          <mesh geometry={parts.flat} material={parts.paint} renderOrder={ROAD_ORDER} receiveShadow />
          <mesh geometry={parts.blocks} material={parts.walls} renderOrder={-0.5} />
          <primitive object={parts.landmarks} />
          {names || others ? <Labels known={names} others={others} gone={bare} /> : null}
          <primitive object={parts.objects} />
        </>
      ) : null}
    </group>
  );
}
