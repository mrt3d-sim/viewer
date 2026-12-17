import { useCallback, useEffect, useRef, useState } from 'react';
import { loadManifest, type StationManifest } from './assets/manifest';
import { CameraRig, type CameraHandle, type CameraRequest } from './camera/CameraRig';
import { FLY_IN_MS, PRESET_MS } from './camera/flight';
import type { CameraCommand } from './camera/nudge';
import { PRESETS, type PresetId } from './camera/presets';
import { viewOf } from './panel/flyTo';
import type { SelectionTarget } from './selection/selection';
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
  const retry = useDataSource(config, store);
  const [shot, setShot] = useState<CameraRequest>({ id: 'overview', pose: PRESETS.overview, durationMs: FLY_IN_MS });
  const [orbiting, setOrbiting] = useState(false);
  const [shift, setShift] = useState({ x: 0, y: 0 });
  const onDock = useCallback((x: number, y: number) => setShift((s) => (s.x === x && s.y === y ? s : { x, y })), []);
  const commands = useRef<CameraHandle | null>(null);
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

  const onPreset = (id: PresetId) => {
    setShot({ id, pose: PRESETS[id], durationMs: loading ? FLY_IN_MS : PRESET_MS });
  };
  const command = useCallback((c: CameraCommand) => commands.current?.run(c), []);
  const onFly = (target: SelectionTarget) => {
    selection.dispatch({ type: 'open', target });
    const view = viewOf(target, commands.current?.pose() ?? shot.pose);
    if (!view) return;
    setShot({ ...view, durationMs: PRESET_MS });
  };

  return (
    <div className="app">
      <main className="scene-slot">
        <SceneBoundary onFail={() => setSceneFailed(true)}>
          {manifest !== undefined ? (
            <StationCanvas manifest={manifest} onProgress={setProgress} onReady={onReady} fixedDpr={config.capture ? 2 : undefined}>
              <CameraRig
                started={!loading}
                request={shot}
                overlay={crossfade}
                commands={commands}
                onOrbit={setOrbiting}
                capture={config.capture}
                offsetX={config.capture ? 0 : shift.x}
                offsetY={config.capture ? 0 : shift.y}
              />
              <PopupTracker />
              <SelectionOutline />
              {config.testHooks ? (
                <TestHooks ready={ready} assetsMode={assetsMode ?? (manifest ? 'manifest' : 'placeholder')} onPreset={onPreset} />
              ) : null}
            </StationCanvas>
          ) : null}
        </SceneBoundary>
        <canvas ref={crossfade} className="camera-crossfade" width={0} height={0} aria-hidden="true" />
      </main>
      {config.capture ? null : <PopupLayer />}
      <Hud
        config={config}
        current={shot.id}
        orbiting={orbiting}
        command={command}
        onPreset={onPreset}
        onFly={onFly}
        onDock={onDock}
        onRetry={retry}
      />
      {config.capture ? null : <Toasts onFly={onFly} />}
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
