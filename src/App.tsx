import { useCallback, useEffect, useRef, useState } from 'react';
import { loadManifest, type StationManifest } from './assets/manifest';
import { CameraRig, type CameraRequest } from './camera/CameraRig';
import { FLY_IN_MS, PRESET_MS } from './camera/flight';
import type { PresetId } from './camera/presets';
import { readConfig } from './config';
import { AppBoundary } from './errors/AppBoundary';
import { SceneBoundary } from './errors/SceneBoundary';
import { Toasts } from './alerts/Toasts';
import { Hud } from './hud/Hud';
import { I18nProvider } from './i18n/I18nProvider';
import { useDataSource } from './source/useDataSource';
import { LoadingScreen } from './splash/LoadingScreen';
import { StoreProvider } from './state/StoreProvider';
import { StationCanvas, type AssetsMode } from './scene/StationCanvas';
import { SelectionOutline } from './scene/SelectionOutline';
import { PopupLayer, PopupTracker } from './selection/Popups';
import { createSelectionStore } from './selection/selection';
import { SelectionProvider } from './selection/SelectionProvider';
import { createStationStore } from './state/store';
import { TestHooks } from './testHooks';

const config = readConfig(import.meta.env as Record<string, string | undefined>, window.location.search);
const store = createStationStore();
const selection = createSelectionStore();

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function Shell() {
  useDataSource(config, store);
  const [shot, setShot] = useState<CameraRequest>({ id: 'overview', durationMs: FLY_IN_MS });
  const crossfade = useRef<HTMLCanvasElement>(null);
  const [loading, setLoading] = useState(true);
  const [manifest, setManifest] = useState<StationManifest | null | undefined>(undefined);
  const [progress, setProgress] = useState(0);
  const [assetsMode, setAssetsMode] = useState<AssetsMode | null>(null);
  const [sceneFailed, setSceneFailed] = useState(false);
  const ready = assetsMode !== null;

  useEffect(() => {
    let live = true;
    void loadManifest(config.assetsBaseUrl).then((m) => {
      if (live) setManifest(m);
    });
    return () => {
      live = false;
    };
  }, []);

  const onReady = useCallback((mode: AssetsMode) => {
    setProgress(1);
    setAssetsMode(mode);
  }, []);

  const onPreset = (id: PresetId) => setShot({ id, durationMs: loading ? FLY_IN_MS : PRESET_MS });

  return (
    <div className="app">
      <main className="scene-slot">
        <SceneBoundary onFail={() => setSceneFailed(true)}>
          {manifest !== undefined ? (
            <StationCanvas manifest={manifest} onProgress={setProgress} onReady={onReady}>
              <CameraRig started={!loading} request={shot} overlay={crossfade} />
              <PopupTracker />
              <SelectionOutline />
              {config.testHooks ? (
                <TestHooks ready={ready} assetsMode={assetsMode ?? (manifest ? 'manifest' : 'placeholder')} />
              ) : null}
            </StationCanvas>
          ) : null}
        </SceneBoundary>
        <canvas ref={crossfade} className="camera-crossfade" width={0} height={0} aria-hidden="true" />
      </main>
      <PopupLayer />
      <Hud config={config} preset={shot.id} onPreset={onPreset} />
      <Toasts onFly={onPreset} />
      {loading && !sceneFailed ? (
        <LoadingScreen
          progress={ready ? 1 : progress}
          ready={ready}
          reducedMotion={reducedMotion()}
          onDone={() => setLoading(false)}
        />
      ) : null}
    </div>
  );
}

export function App() {
  return (
    <AppBoundary>
      <I18nProvider>
        <StoreProvider store={store}>
          <SelectionProvider store={selection}>
            <Shell />
          </SelectionProvider>
        </StoreProvider>
      </I18nProvider>
    </AppBoundary>
  );
}
