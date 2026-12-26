import { PerformanceMonitor } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ACESFilmicToneMapping, Color, SRGBColorSpace, type Group } from 'three';
import type { StationFiles } from '../assets/stationFiles';
import { disposeObject, useStationAssets, type StationAssets, type StationLoading } from '../assets/useStationAssets';
import { PRESETS, type CameraPose, type PresetId } from '../camera/presets';
import { useI18n } from '../i18n/I18nProvider';
import { dprFor, drawAtMost, settlingFactor, START_FACTOR } from './adaptiveDpr';
import { Lighting } from './Lighting';
import { cutawayActive, cutPlane } from './cutaway';
import { fadeTheme, themeMix } from './themeFade';
import { useReducedMotion } from './useReducedMotion';
import { createPlaceholderAssets } from './Placeholders';
import { StationModel } from './StationModel';
import { TOKENS } from '../styles/tokens';
import { SUMMARY_ID } from '../text/StationText';
import { useTheme } from '../theme/theme';
import { furnitureLike, nextFrame, programsReady, startPrograms } from './warmUp';

/** fps band of the dpr monitor: drei's default upper bound (60) is never exceeded on a 60 Hz screen, so dpr could only fall. */
const DPR_BOUNDS = (): [number, number] => [50, 58];

export type AssetsMode = StationAssets['mode'];

/** What is on screen once the loading screen may go. */
export interface SceneState {
  mode: AssetsMode;
  /** Nothing more is on its way. */
  whole: boolean;
  /** Part of what was still on its way did not come. */
  lateFailed: boolean;
  crowd: StationAssets['crowd'];
}

interface StationProps extends Omit<StationLoading, 'opened'> {
  files: StationFiles;
  /** Where the camera waits. */
  start: CameraPose;
  /** Puts the camera somewhere at once; the view of a floor shows that floor. */
  look(pose: CameraPose, id?: PresetId): void;
  onFail(): void;
  onReady(scene: SceneState): void;
  /** The loading screen lies over everything. */
  covered: boolean;
}

interface StationCanvasProps extends StationProps {
  /** Capture mode pins dpr 2 (decision 75). */
  fixedDpr?: number;
  /** The loading screen is gone. */
  open: boolean;
  children?: ReactNode;
}

/** Views that between them use every program and texture of the first part, solid and cut away. */
const TOUR: readonly PresetId[] = ['concourse', 'platform', 'floor-concourse', 'floor-platform', 'overview'];

/** Two, so that at least one frame of the scene has been drawn between them. */
const drawn = async (): Promise<void> => {
  await nextFrame();
  await nextFrame();
};

function Station({ files, start, look, onFail, onReady, covered, ...loading }: StationProps) {
  const { until, onStep, retry } = loading;
  const [opening] = useState(() => {
    let open = (): void => {};
    return { opened: new Promise<void>((resolve) => (open = resolve)), open: () => open() };
  });
  const loaded = useStationAssets(files, { until, onStep, opened: opening.opened, retry });
  const get = useThree((s) => s.get);
  const missing = loaded.status === 'missing';
  const placeholder = useMemo(() => (missing ? createPlaceholderAssets() : null), [missing]);
  const assets = loaded.assets ?? placeholder;
  const mode = assets?.mode ?? null;
  const failed = loaded.status === 'failed';
  const lateFailed = loaded.status === 'ready' && loaded.lateFailed;
  const [warmedUp, setWarmedUp] = useState(false);
  // The placeholder scene has a handful of flat materials.
  const warm = warmedUp || mode === 'placeholder';
  const group = useRef<Group>(null);

  const warmUp = useEffectEvent(async (live: () => boolean): Promise<boolean> => {
    const { gl, scene, camera } = get();
    const casters = furnitureLike();
    group.current?.add(casters);
    try {
      // Programs first, with the station hidden: a frame that needs one would hold the page until it is compiled.
      for (const pose of [start, PRESETS.overview]) {
        look(pose);
        await drawn();
        if (!live()) return false;
        startPrograms(gl, scene, camera, scene);
      }
      await programsReady(gl, (done) => onStep({ step: 'warm', done }));
      if (!live() || !group.current) return false;
      group.current.visible = true;
      // The driver finishes a program and takes in a texture when something is first drawn with it: here, not in the first flight.
      for (const id of [...TOUR, null]) {
        if (id) look(PRESETS[id], id);
        else look(start);
        await drawn();
        if (!live()) return false;
      }
      return true;
    } finally {
      casters.removeFromParent();
      disposeObject(casters);
    }
  });

  useEffect(() => {
    if (mode !== 'manifest') return;
    let live = true;
    void warmUp(() => live).then((done) => {
      if (!done) return;
      setWarmedUp(true);
      opening.open();
    });
    return () => {
      live = false;
    };
  }, [mode, opening]);

  useEffect(() => {
    if (!placeholder) return;
    return () => {
      for (const p of Object.values(placeholder.props)) disposeObject(p);
    };
  }, [placeholder]);

  const report = useEffectEvent((scene: SceneState | null) => (scene ? onReady(scene) : onFail()));
  const whole = assets?.whole ?? false;
  const crowd = assets?.crowd ?? null;
  useEffect(() => {
    if (failed) report(null);
    else if (mode && warm) report({ mode, whole, lateFailed, crowd });
  }, [failed, mode, warm, whole, lateFailed, crowd]);

  return assets ? (
    <group ref={group} visible={warm}>
      <StationModel assets={warm ? assets : { ...assets, whole: false }} covered={covered} />
    </group>
  ) : null;
}

/** DESIGN `mat.wall-white`: inside the shell the clear colour reads as wall, not as a dark crack along seams. */
const INTERIOR_BG = '#EEF0F2';

/**
 * Clear colour by camera mode. Where the corner of one face of the shell lies on the edge of another, a single pixel of it
 * can show. The cutaway void follows the UI theme (F6); light uses `--grid`, one step darker than the page, so the white
 * walls and glass of the cut-away station keep an edge against it. With a sim clock the sky dome covers it (decision 138);
 * the void shows before the first clock message.
 */
const VOID = { light: TOKENS.light.grid, dark: TOKENS.dark.bg } as const;

const VOID_LIGHT = new Color(VOID.light);
const VOID_DARK = new Color(VOID.dark);

/** Decision 144: the void lerps with the UI's theme cross-fade (themeFade); never on first paint or under reduced motion. */
function Backdrop() {
  const { resolved } = useTheme();
  const reduced = useReducedMotion();
  const color = useMemo(() => new Color(TOKENS.dark.bg), []);
  useLayoutEffect(() => fadeTheme(resolved, !reduced.current), [resolved, reduced]);
  useFrame(() => {
    if (cutawayActive()) color.lerpColors(VOID_LIGHT, VOID_DARK, themeMix());
    else color.set(INTERIOR_BG);
  });
  return <primitive object={color} attach="background" />;
}

export function StationCanvas({ fixedDpr, open, children, ...station }: StationCanvasProps) {
  const { t } = useI18n();
  const [settle] = useState(() => settlingFactor(3));
  const pictureDpr = useRef(fixedDpr ?? dprFor(START_FACTOR));
  return (
    <Canvas
      shadows="percentage"
      dpr={fixedDpr ?? [1, 2]}
      // The composer draws into multisampled buffers of its own; those of the canvas would only cost time.
      gl={{ antialias: false, depth: false, toneMapping: ACESFilmicToneMapping, outputColorSpace: SRGBColorSpace }}
      camera={{ position: station.start.eye, fov: 50, near: 0.1, far: 2000 }}
      onCreated={({ gl, camera }) => {
        gl.localClippingEnabled = true;
        gl.clippingPlanes = [cutPlane];
        drawAtMost(gl, () => pictureDpr.current);
        camera.lookAt(...station.start.target);
      }}
      role="img"
      aria-label={t('scene.label')}
      aria-describedby={SUMMARY_ID}
    >
      {/* NFR-01 at Retina density (decision 78); after 3 up/down swings it settles at dpr 1. Loading would count as slow frames. */}
      {open && fixedDpr === undefined ? (
        <PerformanceMonitor
          factor={START_FACTOR}
          bounds={DPR_BOUNDS}
          onIncline={(api) => (pictureDpr.current = dprFor(settle(1, api.factor)))}
          onDecline={(api) => (pictureDpr.current = dprFor(settle(-1, api.factor)))}
        />
      ) : null}
      <Backdrop />
      <Lighting />
      <Station {...station} />
      {children}
    </Canvas>
  );
}
