import { PerformanceMonitor } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ACESFilmicToneMapping, Color, SRGBColorSpace } from 'three';
import type { StationManifest } from '../assets/manifest';
import { disposeObject, useStationAssets, type StationAssets } from '../assets/useStationAssets';
import { FLY_IN_START } from '../camera/presets';
import { useI18n } from '../i18n/I18nProvider';
import { dprFor, settlingFactor, START_FACTOR } from './adaptiveDpr';
import { Lighting } from './Lighting';
import { cutawayActive } from './cutaway';
import { fadeTheme, themeMix } from './themeFade';
import { useReducedMotion } from './useReducedMotion';
import { createPlaceholderAssets } from './Placeholders';
import { StationModel } from './StationModel';
import { TOKENS } from '../styles/tokens';
import { useTheme } from '../theme/theme';

/** fps band of the dpr monitor: drei's default upper bound (60) is never exceeded on a 60 Hz screen, so dpr could only fall. */
const DPR_BOUNDS = (): [number, number] => [50, 58];

export type AssetsMode = StationAssets['mode'];

interface StationCanvasProps {
  /** Capture mode pins dpr 2 (decision 75). */
  fixedDpr?: number;
  manifest: StationManifest | null;
  onProgress(progress: number): void;
  onReady(mode: AssetsMode): void;
  children?: ReactNode;
}

function Station({ manifest, onProgress, onReady }: Omit<StationCanvasProps, 'children' | 'fixedDpr'>) {
  const loaded = useStationAssets(manifest, onProgress);
  const usePlaceholder = manifest === null || loaded.status === 'failed';
  const placeholder = useMemo(() => (usePlaceholder ? createPlaceholderAssets() : null), [usePlaceholder]);
  const assets = loaded.assets ?? placeholder;
  const readyRef = useRef(onReady);

  useEffect(() => {
    readyRef.current = onReady;
  }, [onReady]);

  useEffect(() => {
    if (!placeholder) return;
    return () => {
      for (const p of Object.values(placeholder.props)) disposeObject(p);
    };
  }, [placeholder]);

  useEffect(() => {
    if (assets) readyRef.current(assets.mode);
  }, [assets]);

  return assets ? <StationModel assets={assets} /> : null;
}

/** DESIGN `mat.wall-white`: inside the shell the clear colour reads as wall, not as a dark crack along seams. */
const INTERIOR_BG = '#EEF0F2';

/**
 * Clear colour by camera mode. shell.glb positions are quantized per mesh (~5 mm steps over the 324 m passages), so
 * shared corners can leave sub-pixel gaps. The cutaway void follows the UI theme (F6); light uses `--grid`, one step
 * darker than the page, so the white walls and glass of the cut-away station keep an edge against it. With a sim clock
 * the sky dome covers it (decision 138); the void shows before the first clock message.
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

export function StationCanvas({ manifest, onProgress, onReady, fixedDpr, children }: StationCanvasProps) {
  const { t } = useI18n();
  const [factor, setFactor] = useState(START_FACTOR);
  const [settle] = useState(() => settlingFactor(3));
  const dpr = useMemo(() => dprFor(factor), [factor]);
  return (
    <Canvas
      shadows="percentage"
      dpr={fixedDpr ?? dpr}
      gl={{ antialias: true, toneMapping: ACESFilmicToneMapping, outputColorSpace: SRGBColorSpace }}
      camera={{ position: FLY_IN_START.eye, fov: 50, near: 0.1, far: 2000 }}
      onCreated={({ gl, camera }) => {
        gl.localClippingEnabled = true;
        camera.lookAt(...FLY_IN_START.target);
      }}
      role="img"
      aria-label={t('scene.label')}
    >
      {/* NFR-01 at Retina density (decision 78); after 3 up/down swings it settles at dpr 1. */}
      <PerformanceMonitor
        factor={START_FACTOR}
        bounds={DPR_BOUNDS}
        onIncline={(api) => setFactor(settle(1, api.factor))}
        onDecline={(api) => setFactor(settle(-1, api.factor))}
      />
      <Backdrop />
      <Lighting />
      <Station manifest={manifest} onProgress={onProgress} onReady={onReady} />
      {children}
    </Canvas>
  );
}
