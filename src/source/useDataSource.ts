import { useCallback, useEffect, useRef } from 'react';
import type { AppConfig } from '../config';
import type { StationStore } from '../state/store';
import type { DataSource } from './dataSource';
import { createFixtureSource } from './fixtureSource';
import { createWsSource } from './wsSource';

const FIXTURE_FILE = 'mock/bhi-weekday-am-peak.ndjson';

async function loadFixture(url: string): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`fixture request failed: ${r.status}`);
  return r.text();
}

/** Starts the configured source; returns its retry action ("Coba lagi"). */
export function useDataSource(config: AppConfig, store: StationStore): () => void {
  const { mockMode, mockRate, wsUrl } = config;
  const current = useRef<DataSource | null>(null);
  useEffect(() => {
    const source = mockMode
      ? createFixtureSource({
          load: () => loadFixture(`${import.meta.env.BASE_URL}${FIXTURE_FILE}`),
          store,
          rate: mockRate,
        })
      : createWsSource({ url: wsUrl, store });
    current.current = source;
    source.start();
    return () => {
      source.stop();
      current.current = null;
    };
  }, [mockMode, mockRate, wsUrl, store]);
  return useCallback(() => current.current?.retry(), []);
}
