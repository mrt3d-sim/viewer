import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Vector3, type DirectionalLight, type InstancedMesh, type Mesh, type Object3D, type PerspectiveCamera } from 'three';
import type { StationFacilityId } from './assets/facilityIds';
import type { CameraPose, PresetId } from './camera/presets';
import { escalatorSteps } from './scene/Escalators';
import type { AssetsMode } from './scene/StationCanvas';
import type { Floor } from './scene/floors';
import type { Track, Vec3 } from './scene/layout';
import { SHADOW_LAYER } from './scene/nearAndFar';
import { pickRegistry } from './scene/picking';
import { psdLeaves } from './scene/Psd';
import { isAside } from './scene/sunMaps';
import { themeMix } from './scene/themeFade';
import { projectPickPoint } from './scene/pickPoint';
import { targetKey, type SelectionTarget } from './selection/selection';
import { useStationStore } from './state/StoreProvider';

/** `window.__viewer`, present only with ?testHooks=1. It reads the app and cannot change it. */
export interface ViewerTestHooks {
  /** The station is in the scene; the loading screen may still be playing out. */
  readonly ready: boolean;
  /** Final once `ready`. */
  readonly assetsMode: AssetsMode;
  /** CSS-pixel screen position of the target's pick point, null if off-screen; it may be occluded. */
  project(target: SelectionTarget): { x: number; y: number } | null;
  /** World x of the train's consist group on the last rendered frame, null if it has none in the scene. */
  trainX(id: string): number | null;
  startFrameLog(id: string): void;
  /** That x on each rendered frame since startFrameLog. */
  stopFrameLog(): number[];
  simTime(): string | null;
  /** The train's moved door leaves: name, local slide and the world x/z of the leaf panel. */
  doorLeaves(id: string): { name: string; slide: number; x: number; z: number }[];
  /** The consist's `interior.screen_glass` materials (assets handoff batch 4: kept see-through) and whether their meshes cast shadows. */
  screenGlass(id: string): { transparent: boolean; depthWrite: boolean; opacity: number; castShadow: boolean }[];
  /** Local slide of each PSD leaf of a track. */
  psdSlides(track: Track): number[];
  /** Step phase (m) of the escalator's instanced steps, null if it has none in the scene. */
  stepPhase(id: string): number | null;
  /** CSS pixels the lens shifts the image left / up (re-centring beside the panel or above the sheet). */
  viewOffset(): { x: number; y: number };
  /** How dark the theme-dependent 3D colours (void, sky tint) are now: 0 light … 1 dark (decision 144). */
  themeMix(): number;
  /** Camera position and view direction on the last rendered frame. */
  camera(): { eye: [number, number, number]; dir: [number, number, number] };
  /** Pixels per CSS pixel that the picture is drawn with; the canvas itself keeps those of the screen. */
  pictureDpr(): number;
  /** The street is drawn: false in the cutaway and on the station's own floors. */
  streetShown(): boolean;
  /** Which streets are drawn: those round the station, and the plain ones of the station file that they take the place of. `people`: how many are in the picture there, on foot. */
  streets(): { finished: boolean; plain: boolean; people: number };
  /** The light that shines and throws the widest of the shadow maps. */
  sun(): DirectionalLight;
  /** All that have a shadow map in use: three on the street, one in the station. */
  suns(): DirectionalLight[];
  /** Something at this place threw a shadow on the last rendered frame. */
  casts(at: Vec3): boolean;
  /** How many of a group's figures are drawn; the platform sides are '1' and '2'. */
  figures(group: 'entrance' | 'concourse' | 'wheelchair' | '1' | '2'): number;
  /** Flies to a preset, including those no menu offers (a facility's view before its incident). */
  preset(id: PresetId): void;
  /** Flies to any pose: framing checks and screenshots of views no menu offers. Shows the floor it is on, or the one given. */
  look(pose: CameraPose, floor?: Floor): void;
}

declare global {
  interface Window {
    readonly __viewer?: ViewerTestHooks;
  }
}

/**
 * After Trains has placed the groups (−0.3), the composer has rendered (1) and the camera rig has cut (2).
 * Rendering is already manual through those two, so this priority takes nothing over from R3F.
 */
const AFTER_RENDER_PRIORITY = 3;
const TRAIN_KEY = 'train:';
const world = new Vector3();

/** Each car is there with one model for afar and one for close by. */
const drawnCars = (id: string): Object3D[] =>
  (pickRegistry.get(`${TRAIN_KEY}${id}`)?.getObjectByName(`consist-${id}`)?.children ?? []).filter(
    (car) => car.visible && !car.getObjectByProperty('isMesh', true)?.layers.isEnabled(SHADOW_LAYER),
  );

interface Props {
  ready: boolean;
  assetsMode: AssetsMode;
  onPreset: (id: PresetId) => void;
  onLook: (pose: CameraPose, floor?: Floor) => void;
}

/** In-canvas, for the camera and the frame loop. App mounts it only when `config.testHooks`. */
export function TestHooks(props: Props) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const store = useStationStore();
  const latest = useRef(props);
  const log = useRef<{ id: string; xs: number[] }>(null);
  const rendered = useRef(new Map<string, number>());

  useLayoutEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    const hooks: ViewerTestHooks = Object.freeze({
      get ready() {
        return latest.current.ready;
      },
      get assetsMode() {
        return latest.current.assetsMode;
      },
      project(target: SelectionTarget) {
        const root = pickRegistry.get(targetKey(target));
        if (!root) return null;
        const rect = gl.domElement.getBoundingClientRect();
        const p = projectPickPoint(root, camera, rect);
        if (!p || p.x < 0 || p.x > rect.width || p.y < 0 || p.y > rect.height) return null;
        return { x: p.x + rect.left, y: p.y + rect.top };
      },
      trainX: (id: string) => rendered.current.get(id) ?? null,
      startFrameLog(id: string) {
        log.current = { id, xs: [] };
      },
      stopFrameLog() {
        const xs = log.current?.xs ?? [];
        log.current = null;
        return xs;
      },
      simTime: () => store.getState().station?.snapshot.sim_time ?? null,
      doorLeaves(id: string) {
        const out: { name: string; slide: number; x: number; z: number }[] = [];
        for (const car of drawnCars(id)) {
          car.traverse((o) => {
            const panel = o.children[0];
            if (!/-door-(left|right)-\d[ab]$/.test(o.name) || o.position.x === 0 || !panel) return;
            const p = panel.getWorldPosition(new Vector3());
            out.push({ name: o.name, slide: o.position.x, x: p.x, z: p.z });
          });
        }
        return out;
      },
      screenGlass(id: string) {
        const out: { transparent: boolean; depthWrite: boolean; opacity: number; castShadow: boolean }[] = [];
        for (const car of drawnCars(id)) {
          car.traverse((o) => {
            const mesh = o as Mesh;
            if (!mesh.isMesh) return;
            for (const m of [mesh.material].flat()) {
              if (m.name === 'interior.screen_glass') out.push({ transparent: m.transparent, depthWrite: m.depthWrite, opacity: m.opacity, castShadow: mesh.castShadow });
            }
          });
        }
        return out;
      },
      psdSlides: (track: Track) => psdLeaves[track].map((l) => l.object.position.x - l.closedX),
      stepPhase: (id: string) => escalatorSteps.get(id as StationFacilityId)?.phase ?? null,
      viewOffset() {
        const view = (camera as PerspectiveCamera).view;
        return view?.enabled ? { x: view.offsetX, y: view.offsetY } : { x: 0, y: 0 };
      },
      themeMix: () => themeMix(),
      camera: () => ({ eye: camera.position.toArray(), dir: camera.getWorldDirection(new Vector3()).toArray() }),
      pictureDpr: () => gl.getPixelRatio(),
      streetShown: () => scene.getObjectByName('SHELL-street')?.visible ?? false,
      streets: () => ({
        finished: scene.getObjectByName('world')?.visible ?? false,
        plain: ['SHELL-street', 'SHELL-road'].every((name) => scene.getObjectByName(name)?.visible),
        people: (scene.getObjectByName('people-shades') as InstancedMesh | undefined)?.count ?? 0,
      }),
      sun: () => scene.getObjectByProperty('isDirectionalLight', true) as DirectionalLight,
      suns: () => (scene.getObjectsByProperty('isDirectionalLight', true) as DirectionalLight[]).filter((light) => !isAside(light)),
      casts: (at: Vec3) => hooks.sun().shadow.getFrustum().containsPoint(new Vector3(...at)),
      figures(group: string) {
        const root = scene.getObjectByName(`crowd-${group}`);
        if (!root?.visible) return 0;
        // The rings cast no shadow.
        return [root, ...root.children].reduce((sum, o) => sum + (o.castShadow && o.visible ? (o as InstancedMesh).count : 0), 0);
      },
      preset: (id: PresetId) => latest.current.onPreset(id),
      look: (pose: CameraPose, floor?: Floor) => latest.current.onLook(pose, floor),
    });
    Object.defineProperty(window, '__viewer', { value: hooks, configurable: true });
    return () => {
      Reflect.deleteProperty(window, '__viewer');
    };
  }, [camera, gl, scene, store]);

  useFrame(() => {
    const xs = rendered.current;
    xs.clear();
    for (const [key, root] of pickRegistry) {
      if (!key.startsWith(TRAIN_KEY)) continue;
      const id = key.slice(TRAIN_KEY.length);
      const group = root.getObjectByName(`consist-${id}`);
      if (group) xs.set(id, group.getWorldPosition(world).x);
    }
    const current = log.current;
    if (!current) return;
    const x = xs.get(current.id);
    if (x !== undefined) current.xs.push(x);
  }, AFTER_RENDER_PRIORITY);

  return null;
}
