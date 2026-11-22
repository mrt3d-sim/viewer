import { useEffect, useState } from 'react';
import type { PresetId } from './camera/presets';
import { readConfig } from './config';
import { Hud } from './hud/Hud';
import { I18nProvider } from './i18n/I18nProvider';
import { useDataSource } from './source/useDataSource';
import { LoadingScreen } from './splash/LoadingScreen';
import { StoreProvider } from './state/StoreProvider';
import { createStationStore } from './state/store';

const config = readConfig(import.meta.env as Record<string, string | undefined>, window.location.search);
const store = createStationStore();

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function Shell() {
  useDataSource(config, store);
  const [preset, setPreset] = useState<PresetId>('overview');
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);

  // Task 5 replaces this with real scene readiness
  useEffect(() => {
    const id = setTimeout(() => setReady(true), 0);
    return () => clearTimeout(id);
  }, []);

  return (
    <div className="app">
      <main className="scene-slot" />
      <Hud config={config} preset={preset} onPreset={setPreset} />
      {loading ? (
        <LoadingScreen
          progress={ready ? 1 : 0}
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
        <Shell />
      </StoreProvider>
    </I18nProvider>
  );
}
