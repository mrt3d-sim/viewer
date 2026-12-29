import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useRef, useState, type ComponentType } from 'react';
import { useChoice } from './a11y/choices';
import type { StationFiles } from './assets/stationFiles';
import type { LoadStep } from './assets/useStationAssets';
import { CameraRig, type CameraHandle, type CameraRequest } from './camera/CameraRig';
import { FLY_IN_MS, PRESET_MS } from './camera/flight';
import type { CameraCommand } from './camera/nudge';
import { isPortrait } from './camera/fov';
import { approach, FLY_IN_START, presetPose, START_VIEW, type CameraPose, type PresetId } from './camera/presets';
import { FLOOR_VIEW, floorAt } from './camera/floorView';
import { Walkers } from './crowd/Walkers';
import { viewOf } from './panel/flyTo';
import { AppBoundary } from './errors/AppBoundary';
import { logError } from './errors/logError';
import { SceneBoundary } from './errors/SceneBoundary';
import { Toasts } from './alerts/Toasts';
import { Hud } from './hud/Hud';
import { LateChip } from './hud/LateChip';
import { PlaceholderChip } from './hud/PlaceholderChip';
import { arrivalView } from './hud/views';
import { I18nProvider } from './i18n/I18nProvider';
import { createSessionClient } from './session/session';
import { SessionContext } from './session/useSession';
import { useDataSource, type SourceControls } from './source/useDataSource';
import { LoadingScreen, overall } from './splash/LoadingScreen';
import { StoreProvider, useStation } from './state/StoreProvider';
import { StationCanvas, type SceneState } from './scene/StationCanvas';
import { floorFor, floorToOpen, getFloor, setFloor, storeFloor, type Floor } from './scene/floors';
import { SelectionOutline } from './scene/SelectionOutline';
import { PopupLayer, PopupTracker } from './selection/Popups';
import { createSelectionStore, findTarget, targetKey, type SelectionTarget } from './selection/selection';
import { SelectionProvider } from './selection/SelectionProvider';
import { createStationStore } from './state/store';
import { asked, config, files, loadWorld, opensOutside, phone } from './station';
import { TestHooks } from './testHooks';
import { Announcer } from './text/Announcer';
import { StationText, TITLE_ID } from './text/StationText';
import { TextView } from './text/TextView';
import type { TourStep } from './tour/Tour';
import { useTour } from './tour/useTour';
import { trainDoorsOpen } from './trains/doors';
import type { WorldProps } from './world/World';
import { WorldCredit } from './world/WorldCredit';

/** The streets round the station. When they do not come, the page is as without them. */
const World = lazy<ComponentType<WorldProps>>(() => loadWorld().then((m) => ({ default: m.World }), () => ({ default: NoWorld })));
function NoWorld({ onMissing }: { onMissing(): void }) {
  useEffect(onMissing, [onMissing]);
  return null;
}

const loadCinema = () => import('./cinema/Cinema');
/** The shot at the roundabout, loaded when somebody asks for it. */
const Cinema = lazy(() => loadCinema().then((m) => ({ default: m.Cinema })));
if (config.cinema) void loadCinema().catch(() => undefined);

const store = createStationStore();
const selection = createSelectionStore();
const auth = config.authUrl ? createSessionClient(config.authUrl) : null;

const poseOf = (id: PresetId): CameraPose => presetPose(id, isPortrait(window.innerWidth, window.innerHeight), window.innerWidth, window.innerHeight);

// Opened as text, or where WebGL does not start, there is no camera that sets the floor.
if (!config.capture) setFloor(floorToOpen());
/** The capture orbit always goes round the overview (decision 75). */
const FIRST_VIEW: PresetId = config.capture ? 'overview' : asked ? FLOOR_VIEW[asked] : START_VIEW;
/** Where the camera waits under the loading screen: a flight into the station needs more room than the entrance gives. */
const FIRST_POSE = config.capture || config.focus ? FLY_IN_START : approach(poseOf(FIRST_VIEW));
const FIRST_FLOOR = floorAt(FIRST_POSE, config.focus ? null : FIRST_VIEW);
/** What they take of the bar (`assumption`), and how long the page waits for them once the station stands. */
const STREETS_SHARE = 0.1;
const STREETS_MS = 5000;
const NOTHING_YET: { step: LoadStep['step']; progress: number } = { step: 'download', progress: 0 };

/** The 3D view, or the same in words (VIEW-24). The way back loads the page again, because nothing of the 3D view has been started. */
function Shell() {
  const source = useDataSource(config, store);
  const asText = useChoice('view') === 'text' && !config.capture;
  const [inWords, setInWords] = useState(asText);
  if (asText && !inWords) setInWords(true);
  useEffect(() => {
    if (!inWords || !files) return;
    files.stop();
    // The switch that was pressed has gone with the 3D view.
    document.getElementById(TITLE_ID)?.focus();
  }, [inWords]);
  const leave = !asText && (inWords || files === null);
  useEffect(() => {
    if (leave) location.reload();
  }, [leave]);
  return files && !inWords ? <SceneShell files={files} source={source} /> : <TextView config={config} source={source} />;
}

function SceneShell({ files, source }: { files: StationFiles; source: SourceControls }) {
  const [shot, setShot] = useState<CameraRequest>(() => ({ id: FIRST_VIEW, pose: poseOf(FIRST_VIEW), durationMs: FLY_IN_MS }));
  const [orbiting, setOrbiting] = useState(false);
  const [shift, setShift] = useState({ x: 0, y: 0 });
  const onDock = useCallback((x: number, y: number) => setShift((s) => (s.x === x && s.y === y ? s : { x, y })), []);
  const commands = useRef<CameraHandle | null>(null);
  const crossfade = useRef<HTMLCanvasElement>(null);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(NOTHING_YET);
  const [scene, setScene] = useState<SceneState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const retryLoad = useRef<() => void>(() => undefined);
  const [sceneFailed, setSceneFailed] = useState(false);
  /** The configuration; without the streets when they did not come. */
  const [settings, setSettings] = useState(config);
  const [worldReady, setWorldReady] = useState(false);
  const [worldShown, setWorldShown] = useState(false);
  const [streets, setStreets] = useState(0);
  /** The first picture still lacks the streets. */
  const [lacking, setLacking] = useState(opensOutside);
  /** The shot at the roundabout, and whether the names of the buildings may come back already. */
  const [cinema, setCinema] = useState<{ linked: boolean; back: boolean } | null>(null);
  const ready = scene !== null;
  /** The first picture is drawn: the loading screen may go. */
  const drawn = ready && !lacking;
  const hasData = useStation((s) => s.station !== null);
  const show = useStation((s) => s.replay?.show ?? 'live');
  const opens = !loading || sceneFailed;
  useEffect(() => {
    if (!lacking) return;
    const done = () => setLacking(false);
    if (worldShown) {
      // From the frame that first draws them to the next.
      let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(done)));
      return () => cancelAnimationFrame(frame);
    }
    if (!ready) return;
    let id: ReturnType<typeof setTimeout>;
    // A tab in the background draws nothing, so the streets cannot come there: it waits anew when it is back.
    const wait = () => {
      clearTimeout(id);
      if (!document.hidden) id = setTimeout(done, STREETS_MS);
    };
    wait();
    document.addEventListener('visibilitychange', wait);
    return () => {
      clearTimeout(id);
      document.removeEventListener('visibilitychange', wait);
    };
  }, [lacking, worldShown, ready]);
  /** `?focus=` until it is used: once, or never when the user flies somewhere first. */
  const focus = useRef(config.focus);

  const onStep = useCallback(
    (next: LoadStep) => setProgress((p) => (overall(next) < p.progress ? p : { step: next.step, progress: overall(next) })),
    [],
  );
  const look = useCallback((pose: CameraPose, id?: PresetId) => commands.current?.cut(pose, pose === FIRST_POSE ? FIRST_FLOOR : floorAt(pose, id)), []);
  const onRetryLoad = () => {
    setLoadFailed(false);
    setProgress(NOTHING_YET);
    retryLoad.current();
  };

  const durationMs = loading ? FLY_IN_MS : PRESET_MS;
  const onPreset = (id: PresetId) => {
    focus.current = null;
    setShot({ id, pose: poseOf(id), durationMs });
  };
  const onFloor = (floor: Floor) => {
    storeFloor(floor);
    onPreset(FLOOR_VIEW[floor]);
  };
  const command = useCallback((c: CameraCommand) => commands.current?.run(c), []);
  const pose = useCallback(() => commands.current?.pose() ?? null, []);
  const lend = useCallback<CameraHandle['lend']>((frame) => commands.current?.lend(frame) ?? null, []);
  /** Only once it is here: whether it came. */
  const playCinema = (linked: boolean) =>
    loadCinema().then(
      () => {
        setCinema({ linked, back: false });
        return true;
      },
      (error: unknown) => {
        logError('cinema', error);
        return false;
      },
    );
  const playing = settings.world && !sceneFailed ? cinema : null;
  const onFly = (target: SelectionTarget) => {
    focus.current = null;
    selection.dispatch({ type: 'open', target });
    // Before the fly-in the rig waits at its start, so frame from the view it is about to fly to.
    const view = viewOf(target, (loading ? null : commands.current?.pose()) ?? shot.pose);
    if (!view) return;
    setShot({ ...view, floor: view.id ? undefined : floorFor(target, getFloor()), durationMs });
  };
  const flyToFocus = () => {
    const snapshot = store.getState().station?.snapshot;
    if (focus.current === null || !ready || !snapshot) return;
    const target = findTarget(focus.current, snapshot);
    focus.current = null;
    if (target) onFly(target);
  };
  const flyToFocusLate = useEffectEvent(flyToFocus);

  const tour = useTour(hasData && !loading && !sceneFailed && !config.capture && config.focus === null && asked === null && !config.cinema);
  /** The popup the guided tour opened itself. */
  const example = useRef<SelectionTarget | null>(null);
  const closeExample = () => {
    if (example.current) selection.dispatch({ type: 'close', key: targetKey(example.current) });
    example.current = null;
  };
  const onTourStep = (step: TourStep) => {
    closeExample();
    if (step === 1) onPreset(START_VIEW);
    else if (step === 2) {
      source.toArrival();
      onPreset(arrivalView(store.getState().station?.snapshot ?? null));
    } else if (step === 3) onPreset('concourse');
    else if (step === 4) {
      const train = store.getState().station?.snapshot.trains.find((t) => trainDoorsOpen(t.state));
      example.current = train ? { kind: 'train', id: train.id } : { kind: 'facility', id: 'LFT-1' };
      onFly(example.current);
    }
  };
  /** In a window of another shape the card of the tour stands elsewhere, and so does the train. */
  const onShape = useEffectEvent(() => {
    const { id, pose: from } = shot;
    if (tour.open && (id === 'arrival-1' || id === 'arrival-2') && poseOf(id) !== from) onPreset(id);
  });
  useEffect(() => {
    const resized = () => onShape();
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, []);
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
          <StationCanvas
            files={files}
            until={config.capture ? 'whole' : config.focus ? 'lit' : 'first'}
            retry={retryLoad}
            start={FIRST_POSE}
            look={look}
            open={!loading}
            phone={phone}
            covered={!drawn}
            onStep={onStep}
            onFail={() => setLoadFailed(true)}
            onReady={setScene}
            fixedDpr={config.capture ? 2 : undefined}
          >
            <CameraRig
              start={FIRST_POSE}
              floor={FIRST_FLOOR}
              started={!loading}
              request={shot}
              overlay={crossfade}
              commands={commands}
              onOrbit={setOrbiting}
              capture={config.capture}
              world={settings.world}
              offsetX={config.capture ? 0 : shift.x}
              offsetY={config.capture ? 0 : shift.y}
            />
            {/* It looks up only once what the popups keep clear of, and the floor switch is part of that. */}
            {ready ? <PopupTracker /> : null}
            {settings.world && (opensOutside || !loading) ? (
              <Suspense fallback={null}>
                <World
                  light={phone}
                  bare={playing !== null && !playing.back}
                  covered={!drawn}
                  crowd={scene?.crowd ?? null}
                  vehicles={scene?.vehicles ?? null}
                  onPiece={setStreets}
                  onReady={() => setWorldReady(true)}
                  onShow={setWorldShown}
                  onMissing={() => {
                    setSettings({ ...config, world: false });
                    setLacking(false);
                  }}
                />
              </Suspense>
            ) : null}
            {scene?.crowd && drawn ? <Walkers figures={scene.crowd} light={phone} /> : null}
            <SelectionOutline />
            {config.testHooks ? (
              <TestHooks
                ready={scene?.whole ?? false}
                assetsMode={scene?.mode ?? 'manifest'}
                onPreset={onPreset}
                onLook={(pose, floor) => setShot({ id: null, pose, floor, durationMs })}
              />
            ) : null}
          </StationCanvas>
        </SceneBoundary>
        <canvas ref={crossfade} className="camera-crossfade" width={0} height={0} aria-hidden="true" />
        {config.capture ? null : (
          <div className="sr-only">
            <StationText config={config} view={shot.id} scene={!loading && !sceneFailed} world={worldShown} />
          </div>
        )}
      </main>
      {config.capture ? null : <PopupLayer />}
      {worldShown && !sceneFailed ? <WorldCredit /> : null}
      <Hud
        config={settings}
        current={shot.id}
        orbiting={orbiting}
        command={command}
        pose={pose}
        onPreset={onPreset}
        onFloor={ready && !sceneFailed ? onFloor : undefined}
        onCinema={settings.world && ready && !loading && !sceneFailed ? playCinema : undefined}
        onFly={onFly}
        onDock={onDock}
        onRetry={source.retry}
        worlds={source}
        tour={{
          open: tour.open && !sceneFailed,
          start: () => {
            onTourStep(1);
            tour.start();
          },
          close: () => {
            closeExample();
            tour.close();
          },
          onStep: onTourStep,
        }}
      />
      {playing ? (
        <Suspense fallback={null}>
          <Cinema ready={worldReady} linked={playing.linked} lend={lend} onBack={() => setCinema({ ...playing, back: true })} onEnd={() => setCinema(null)} />
        </Suspense>
      ) : null}
      {scene?.mode === 'placeholder' && !config.capture ? <PlaceholderChip /> : null}
      {scene && !scene.whole && !loading ? <LateChip files={files} failed={scene.lateFailed} onRetry={() => retryLoad.current()} /> : null}
      {config.capture ? null : <Toasts key={show} onFly={onFly} />}
      {opens && !config.capture ? <Announcer config={config} quiet={playing !== null || (tour.open && !sceneFailed)} /> : null}
      {loading && !sceneFailed ? (
        <LoadingScreen
          step={progress.step}
          progress={drawn ? 1 : opensOutside ? progress.progress * (1 - STREETS_SHARE) + streets * STREETS_SHARE : progress.progress}
          ready={drawn}
          failed={loadFailed}
          onRetry={onRetryLoad}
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
