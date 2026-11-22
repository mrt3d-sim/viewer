import { useCallback, useEffect, useState } from 'react';
import { loadManifest, type StationManifest } from './assets/manifest';
import type { PresetId } from './camera/presets';
import { readConfig } from './config';
import { Toasts } from './alerts/Toasts';
import { Hud } from './hud/Hud';
import { I18nProvider } from './i18n/I18nProvider';
import { useDataSource } from './source/useDataSource';
import { LoadingScreen } from './splash/LoadingScreen';
import { StoreProvider } from './state/StoreProvider';
import { StationCanvas } from './scene/StationCanvas';
import { SelectionOutline } from './scene/SelectionOutline';
import { PopupLayer, PopupTracker } from './selection/Popups';
import { createSelectionStore } from './selection/selection';
import { SelectionProvider } from './selection/SelectionProvider';
import { createStationStore } from './state/store';

const config = readConfig(import.meta.env as Record<string, string | undefined>, window.location.search);
const store = createStationStore();
const selection = createSelectionStore();

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function Shell() {
  useDataSource(config, store);
  const [preset, setPreset] = useState<PresetId>('overview');
  const [loading, setLoading] = useState(true);
  const [manifest, setManifest] = useState<StationManifest | null | undefined>(undefined);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    void loadManifest(config.assetsBaseUrl).then((m) => {
      if (live) setManifest(m);
    });
    return () => {
      live = false;
    };
  }, []);

  const onReady = useCallback(() => {
    setProgress(1);
    setReady(true);
  }, []);

  return (
    <div className="app">
      <main className="scene-slot">
        {manifest !== undefined ? (
          <StationCanvas manifest={manifest} onProgress={setProgress} onReady={onReady}>
            <PopupTracker />
            <SelectionOutline />
          </StationCanvas>
        ) : null}
      </main>
      <PopupLayer />
      <Hud config={config} preset={preset} onPreset={setPreset} />
      <Toasts />
      {loading ? (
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
    <I18nProvider>
      <StoreProvider store={store}>
        <SelectionProvider store={selection}>
          <Shell />
        </SelectionProvider>
      </StoreProvider>
    </I18nProvider>
  );
}
