import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { loadManifest, type StationManifest } from './assets/manifest';
import { CameraRig, type CameraHandle, type CameraRequest } from './camera/CameraRig';
import { FLY_IN_MS, PRESET_MS } from './camera/flight';
import type { CameraCommand } from './camera/nudge';
import { isPortrait } from './camera/fov';
import { FLY_IN_START, presetPose, type CameraPose, type PresetId } from './camera/presets';
import { viewOf } from './panel/flyTo';
import { readConfig } from './config';
import { AppBoundary } from './errors/AppBoundary';
import { SceneBoundary } from './errors/SceneBoundary';
import { Toasts } from './alerts/Toasts';
import { Hud } from './hud/Hud';
import { PlaceholderChip } from './hud/PlaceholderChip';
import { I18nProvider } from './i18n/I18nProvider';
import { createSessionClient } from './session/session';
import { SessionContext } from './session/useSession';
import { useDataSource } from './source/useDataSource';
import { LoadingScreen } from './splash/LoadingScreen';
import { StoreProvider, useStation } from './state/StoreProvider';
import { StationCanvas, type AssetsMode } from './scene/StationCanvas';
import { SelectionOutline } from './scene/SelectionOutline';
import { PopupLayer, PopupTracker } from './selection/Popups';
import { createSelectionStore, findTarget, type SelectionTarget } from './selection/selection';
import { SelectionProvider } from './selection/SelectionProvider';
import { createStationStore } from './state/store';
import { TestHooks } from './testHooks';

const config = readConfig(import.meta.env as Record<string, string | undefined>, window.location.search);
const store = createStationStore();
const selection = createSelectionStore();
const auth = config.authUrl ? createSessionClient(config.authUrl) : null;

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const poseOf = (id: PresetId): CameraPose => presetPose(id, isPortrait(window.innerWidth, window.innerHeight));

function Shell() {
  const retry = useDataSource(config, store);
  const [shot, setShot] = useState<CameraRequest>({ id: 'overview', pose: poseOf('overview'), durationMs: FLY_IN_MS });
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
  const hasData = useStation((s) => s.station !== null);
  /** `?focus=` until it is used: once, or never when the user flies somewhere first. */
  const focus = useRef(config.focus);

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

  const durationMs = loading ? FLY_IN_MS : PRESET_MS;
  const onPreset = (id: PresetId) => {
    focus.current = null;
    setShot({ id, pose: poseOf(id), durationMs });
  };
  const command = useCallback((c: CameraCommand) => commands.current?.run(c), []);
  const onFly = (target: SelectionTarget) => {
    focus.current = null;
    selection.dispatch({ type: 'open', target });
    // Before the fly-in the rig waits at its start, so frame from the view it is about to fly to.
    const view = viewOf(target, (loading ? null : commands.current?.pose()) ?? shot.pose);
    if (!view) return;
    setShot({ ...view, durationMs });
  };
  const flyToFocus = () => {
    const snapshot = store.getState().station?.snapshot;
    if (focus.current === null || !ready || !snapshot) return;
    const target = findTarget(focus.current, snapshot);
    focus.current = null;
    if (target) onFly(target);
  };
  const flyToFocusLate = useEffectEvent(flyToFocus);
  useEffect(() => {
    if (loading || !ready || !hasData) return;
    // The next frame: the canvas mounts the snapshot's trains in its own commit.
    const frame = requestAnimationFrame(() => flyToFocusLate());
    return () => cancelAnimationFrame(frame);
  }, [loading, ready, hasData]);

  return (
    <div className="app">
      <main className="scene-slot">
        <SceneBoundary onFail={() => setSceneFailed(true)}>
          {manifest !== undefined ? (
            <StationCanvas manifest={manifest} onProgress={setProgress} onReady={onReady} fixedDpr={config.capture ? 2 : undefined}>
              <CameraRig
                start={FLY_IN_START}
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
                <TestHooks
                  ready={ready}
                  assetsMode={assetsMode ?? (manifest ? 'manifest' : 'placeholder')}
                  onPreset={onPreset}
                  onLook={(pose) => setShot({ id: null, pose, durationMs })}
                />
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
      {assetsMode === 'placeholder' && !config.capture ? <PlaceholderChip /> : null}
      {config.capture ? null : <Toasts onFly={onFly} />}
      {loading && !sceneFailed ? (
        <LoadingScreen
          progress={ready ? 1 : progress}
          ready={ready}
          reducedMotion={reducedMotion()}
          onDone={() => {
            // In one commit with the end of loading, so the fly-in itself goes to the focused object.
            flyToFocus();
            setLoading(false);
          }}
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
            <SessionContext value={auth}>
              <Shell />
            </SessionContext>
          </SelectionProvider>
        </StoreProvider>
      </I18nProvider>
    </AppBoundary>
  );
}
