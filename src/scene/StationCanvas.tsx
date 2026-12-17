import { PerformanceMonitor } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ACESFilmicToneMapping, Color, SRGBColorSpace } from 'three';
import type { StationManifest } from '../assets/manifest';
import { disposeObject, useStationAssets, type StationAssets } from '../assets/useStationAssets';
import { FLY_IN_START } from '../camera/presets';
import { useI18n } from '../i18n/I18nProvider';
import { dprFor, START_FACTOR } from './adaptiveDpr';
import { Lighting } from './Lighting';
import { cutawayActive } from './cutaway';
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
 * darker than the page, so the white walls and glass of the cut-away station keep an edge against it.
 */
const VOID = { light: TOKENS.light.grid, dark: TOKENS.dark.bg } as const;

function Backdrop() {
  const { resolved } = useTheme();
  const color = useMemo(() => new Color(TOKENS.dark.bg), []);
  useFrame(() => {
    color.set(cutawayActive() ? VOID[resolved] : INTERIOR_BG);
  });
  return <primitive object={color} attach="background" />;
}

export function StationCanvas({ manifest, onProgress, onReady, fixedDpr, children }: StationCanvasProps) {
  const { t } = useI18n();
  const [dpr, setDpr] = useState(() => dprFor(START_FACTOR));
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
        flipflops={3}
        onChange={({ factor }) => setDpr(dprFor(factor))}
        onFallback={() => setDpr(dprFor(0))}
      />
      <Backdrop />
      <Lighting />
      <Station manifest={manifest} onProgress={onProgress} onReady={onReady} />
      {children}
    </Canvas>
  );
}
