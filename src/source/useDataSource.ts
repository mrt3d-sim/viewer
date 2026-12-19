import { useCallback, useEffect, useRef } from 'react';
import type { AppConfig } from '../config';
import type { StationStore } from '../state/store';
import type { DataSource } from './dataSource';
import { createFixtureSource } from './fixtureSource';
import { createWsSource } from './wsSource';

const FIXTURE_FILE = 'mock/bhi-weekday-am-peak.ndjson';
/** Weekday 16:28–17:08 with the ESC-P2 outage, recorded with `../simulator`; command in README "Capture" (decisions 150, 159). */
const PM_FIXTURE_FILE = 'mock/bhi-weekday-pm-1630.ndjson';

async function loadFixture(url: string): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`fixture request failed: ${r.status}`);
  return r.text();
}

/** Starts the configured source; returns its retry action ("Coba lagi"). */
export function useDataSource(config: AppConfig, store: StationStore): () => void {
  const { mockMode, mockRate, wsUrl, pmFixture } = config;
  const current = useRef<DataSource | null>(null);
  useEffect(() => {
    const source = mockMode
      ? createFixtureSource({
          load: () => loadFixture(`${import.meta.env.BASE_URL}${pmFixture ? PM_FIXTURE_FILE : FIXTURE_FILE}`),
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
  }, [mockMode, mockRate, wsUrl, pmFixture, store]);
  return useCallback(() => current.current?.retry(), []);
}
