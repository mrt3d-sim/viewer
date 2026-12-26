import { useEffect, useMemo, useRef } from 'react';
import type { AppConfig } from '../config';
import type { History, Snapshot } from '../contracts/types';
import type { Show, StationStore } from '../state/store';
import type { DataSource } from './dataSource';
import { createFixtureSource } from './fixtureSource';
import { loadPast } from './past';
import { createSiteSource, type SiteSource } from './siteSource';

const FIXTURE_FILE = 'mock/bhi-weekday-am-peak.ndjson';
/** What the live site plays; Sunday 06:55–07:50 was recorded with `../simulator` too, command in docs/notes.md. */
const SHOW_FILES = { peak: FIXTURE_FILE, sunday: 'mock/bhi-sunday-car-free.ndjson' } as const satisfies Record<Show, string>;
/** Weekday 16:28–17:08 with the ESC-P2 outage, recorded with `../simulator`; command in README "Capture" (decisions 150, 159). */
const PM_FIXTURE_FILE = 'mock/bhi-weekday-pm-1630.ndjson';

/** What came before the recording, from the file beside it; it plays without. */
async function loadHistory(file: string): Promise<History | null> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}${file.replace('.ndjson', '.history.json')}`);
    return r.ok ? ((await r.json()) as History) : null;
  } catch {
    return null;
  }
}

/** The recording with what came before it in its first message. */
async function loadFixture(file: string): Promise<string> {
  const [history, r] = await Promise.all([loadHistory(file), fetch(`${import.meta.env.BASE_URL}${file}`)]);
  if (!r.ok) throw new Error(`fixture request failed: ${r.status}`);
  const text = await r.text();
  if (!history) return text;
  const [first = '', ...rest] = text.split('\n');
  return [JSON.stringify({ ...(JSON.parse(first) as Snapshot), history }), ...rest].join('\n');
}

export type SourceControls = Omit<SiteSource, 'start' | 'stop'>;

/** Starts the configured source; returns its controls. In mock mode they do nothing: it plays its fixture only. */
export function useDataSource(config: AppConfig, store: StationStore): SourceControls {
  const { mockMode, mockRate, apiBaseUrl, wsUrl, pmFixture, replay } = config;
  const site = useRef<SiteSource | null>(null);
  useEffect(() => {
    let source: DataSource;
    if (mockMode) source = createFixtureSource({ load: () => loadFixture(pmFixture ? PM_FIXTURE_FILE : FIXTURE_FILE), store, rate: mockRate });
    else {
      source = site.current = createSiteSource({
        store,
        url: wsUrl,
        replay,
        load: (show) => loadFixture(SHOW_FILES[show]),
        loadPast: (stop) => loadPast(apiBaseUrl, stop),
      });
    }
    source.start();
    return () => {
      source.stop();
      site.current = null;
    };
  }, [mockMode, mockRate, apiBaseUrl, wsUrl, pmFixture, replay, store]);
  return useMemo(
    () => ({
      retry: () => site.current?.retry(),
      see: (show) => site.current?.see(show),
      toArrival: () => site.current?.toArrival(),
    }),
    [],
  );
}
