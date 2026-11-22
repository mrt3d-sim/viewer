import { useEffect } from 'react';
import type { AppConfig } from '../config';
import type { StationStore } from '../state/store';
import { createFixtureSource } from './fixtureSource';
import { createWsSource } from './wsSource';

const FIXTURE_FILE = 'mock/bhi-weekday-am-peak.ndjson';

async function loadFixture(url: string): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`fixture request failed: ${r.status}`);
  return r.text();
}

export function useDataSource(config: AppConfig, store: StationStore): void {
  const { mockMode, mockRate, wsUrl } = config;
  useEffect(() => {
    const source = mockMode
      ? createFixtureSource({
          load: () => loadFixture(`${import.meta.env.BASE_URL}${FIXTURE_FILE}`),
          store,
          rate: mockRate,
        })
      : createWsSource({ url: wsUrl, store });
    source.start();
    return () => source.stop();
  }, [mockMode, mockRate, wsUrl, store]);
}
