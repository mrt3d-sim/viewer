import { useFrame, useThree, type RootState } from '@react-three/fiber';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { DataTexture, LinearMipmapLinearFilter, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, type Camera, type Group, type Object3D } from 'three';
import type { CrowdId } from '../assets/manifest';
import type { Snapshot } from '../contracts/types';
import { mulberry32 } from '../crowd/mulberry32';
import { logError } from '../errors/logError';
import { outdoorsActive } from '../scene/cutaway';
import { grainMap } from '../scene/grain';
import { fadeMap, GROUND_Y, groundFade, roadOver } from '../scene/Ground';
import { shown as isDrawn } from '../scene/pickPoint';
import { endInSky, MIRRORED } from '../scene/skyLook';
import { minuteOf } from '../scene/timeOfDay';
import { useReducedMotion } from '../scene/useReducedMotion';
import { COME_MS, comeIn, nextFrame, programsReady, startPrograms } from '../scene/warmUp';
import { useStationStore } from '../state/StoreProvider';
import { buildingNames, otherNames } from '../hud/stored';
import { roadNow } from './carFree';
import type { Flyers } from './flyers';
import { Labels } from './Labels';
import { landmarks as makeLandmarks } from './landmarks';
import type { People } from './people';
import street from './street.json';
import { createStreetObjects, lampLevel } from './streetObjects';
import { groundMaterial } from './surfaces';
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
  // For the shaders, which ask for it when they are built: its worker begins now.
  grainMap();
  await next();
  const flat = flatGeometry(street);
  await next();
  const blocks = blockGeometry(street, groundFade);
  await next();
  const landmarks = makeLandmarks(windows, groundFade);
  await next();
  const objects = await createStreetObjects(street, light, next);
  const paint = groundMaterial(fade);
  const walls = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, map: storey, emissive: '#FFFFFF', emissiveMap: windows, emissiveIntensity: 0, transparent: true });
  walls.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_pars_fragment>', `#include <normal_pars_fragment>\n${MIRRORED}`)
      // The glass of `storeyMap` is what is darker than its wall.
      .replace('#include <map_fragment>', '#include <map_fragment>\nvec4 inGlass = 0.8 * (1.0 - smoothstep(0.62, 0.95, sampledDiffuseColor.r)) * mirrored(normalize(vViewPosition), normalize(vNormal), 0.24);\ndiffuseColor.rgb *= 1.0 - inGlass.a;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += inGlass.rgb;');
  };
  endInSky(walls);
  return {
    flat,
    blocks,
    paint,
    walls,
    landmarks,
    objects: objects.group,
    setOpacity(opacity: number): void {
      for (const material of [paint, walls, landmarks.material]) comeIn(material, opacity);
      objects.setOpacity(opacity);
    },
    night: objects.night,
    /** `before`: the snapshot of the last picture. */
    update(now: Snapshot | undefined, before: Snapshot | undefined, seconds: number | null, people: People | null, camera: Camera): void {
      const road = roadNow(now, before);
      // The road belongs to cars or to people: who comes waits until the others have gone.
      const cars = objects.update(now?.sim_time, seconds, !road.closed && (road.jump || !people?.busy), road.jump);
      people?.move(seconds, road, cars, camera);
      walls.emissiveIntensity = landmarks.material.emissiveIntensity = 0.6 * lampLevel(minuteOf(now?.sim_time) ?? 720);
    },
    dispose(): void {
      for (const part of [fade, storey, windows, flat, blocks, landmarks.geometry, landmarks.material, objects, paint, walls]) part.dispose();
    },
  };
}

/** Shows what comes after the streets once its programs are there; returns how to take it away again. */
function later<T extends { group: Group; dispose(): void }>(name: string, get: () => RootState, coming: Promise<T | null>, show: (made: T | null) => void): () => void {
  let live = true;
  coming.then(
    async (made) => {
      if (!made || !live) return;
      const { gl, scene, camera } = get();
      startPrograms(gl, made.group, camera, scene);
      await programsReady(gl);
      if (live) show(made);
    },
    (error: unknown) => logError(name, error),
  );
  return () => {
    live = false;
    show(null);
    coming.then((made) => made?.dispose(), () => undefined);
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
  /** The figures of the station, once they are here: they walk in the street too. */
  crowd: Record<CrowdId, Object3D[]> | null;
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
export function World({ light, bare, covered, crowd, onPiece, onReady, onShow, onMissing }: WorldProps) {
  const get = useThree((s) => s.get);
  const store = useStationStore();
  const group = useRef<Group>(null);
  const state = useRef({ ready: false, shown: false, drawn: false, late: false, whole: false, slice: 0, since: 0, opacity: 0, peopleSince: 0, before: undefined as Snapshot | undefined });
  const reduced = useReducedMotion();
  const names = buildingNames.use();
  const others = otherNames.use();
  const [parts, setParts] = useState<Awaited<ReturnType<typeof build>> | null>(null);
  const [people, setPeople] = useState<People | null>(null);
  const [flyers, setFlyers] = useState<Flyers | null>(null);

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
  // Not before the first picture people see: it does not wait for a bird.
  useEffect(() => {
    if (!parts || covered) return;
    return later('flyers', get, import('./flyers').then(({ flyers }) => flyers(light)), setFlyers);
  }, [get, parts, covered, light]);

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
      if (people) {
        s.peopleSince ||= now;
        people.setOpacity(reduced.current ? 1 : Math.min(1, (now - s.peopleSince) / COME_MS));
      }
      const seconds = reduced.current ? null : now / 1000;
      parts.update(snapshot, s.before, seconds, people, get().camera);
      const minute = minuteOf(snapshot?.sim_time) ?? 720;
      flyers?.move(seconds, minute, lampLevel(minute), get().camera);
      s.before = snapshot;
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
          <mesh geometry={parts.blocks} material={parts.walls} renderOrder={-0.5} castShadow receiveShadow />
          <primitive object={parts.landmarks} />
          {names || others ? <Labels known={names} others={others} gone={bare} /> : null}
          <primitive object={parts.objects} />
          {people ? <primitive object={people.group} /> : null}
          {flyers ? <primitive object={flyers.group} /> : null}
        </>
      ) : null}
    </group>
  );
}
