import { Canvas } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { ACESFilmicToneMapping, SRGBColorSpace } from 'three';
import type { StationManifest } from '../assets/manifest';
import { disposeObject, useStationAssets, type StationAssets } from '../assets/useStationAssets';
import { useI18n } from '../i18n/I18nProvider';
import { Lighting } from './Lighting';
import { createPlaceholderAssets } from './Placeholders';
import { StationModel } from './StationModel';

export type AssetsMode = StationAssets['mode'];

interface StationCanvasProps {
  manifest: StationManifest | null;
  onProgress(progress: number): void;
  onReady(mode: AssetsMode): void;
  children?: ReactNode;
}

/** Start pose until Task 10's camera rig: plan overview eye/target (proposed). */
const START_EYE: [number, number, number] = [-95, 22, 30];
const START_TARGET: [number, number, number] = [0, 2, 0];

function Station({ manifest, onProgress, onReady }: Omit<StationCanvasProps, 'children'>) {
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

export function StationCanvas({ manifest, onProgress, onReady, children }: StationCanvasProps) {
  const { t } = useI18n();
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 2]}
      gl={{ antialias: true, toneMapping: ACESFilmicToneMapping, outputColorSpace: SRGBColorSpace }}
      camera={{ position: START_EYE, fov: 50, near: 0.1, far: 2000 }}
      onCreated={({ gl, camera }) => {
        gl.localClippingEnabled = true;
        camera.lookAt(...START_TARGET);
      }}
      role="img"
      aria-label={t('scene.label')}
    >
      <color attach="background" args={['#111721']} />
      <Lighting />
      <Station manifest={manifest} onProgress={onProgress} onReady={onReady} />
      {children}
    </Canvas>
  );
}
