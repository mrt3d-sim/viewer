import { Canvas } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { ACESFilmicToneMapping, SRGBColorSpace } from 'three';
import type { StationManifest } from '../assets/manifest';
import { disposeObject, useStationAssets, type StationAssets } from '../assets/useStationAssets';
import { FLY_IN_START } from '../camera/presets';
import { useI18n } from '../i18n/I18nProvider';
import { Lighting } from './Lighting';
import { createPlaceholderAssets } from './Placeholders';
import { StationModel } from './StationModel';
import { TOKENS } from '../styles/tokens';

export type AssetsMode = StationAssets['mode'];

interface StationCanvasProps {
  manifest: StationManifest | null;
  onProgress(progress: number): void;
  onReady(mode: AssetsMode): void;
  children?: ReactNode;
}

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
      camera={{ position: FLY_IN_START.eye, fov: 50, near: 0.1, far: 2000 }}
      onCreated={({ gl, camera }) => {
        gl.localClippingEnabled = true;
        camera.lookAt(...FLY_IN_START.target);
      }}
      role="img"
      aria-label={t('scene.label')}
    >
      <color attach="background" args={[TOKENS['color-bg']]} />
      <Lighting />
      <Station manifest={manifest} onProgress={onProgress} onReady={onReady} />
      {children}
    </Canvas>
  );
}
