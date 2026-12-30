import type { Train } from '../contracts/types';
import data from '../data/stations.json';

export type StationStatus = 'live' | 'not_simulated';

export interface Station {
  id: string;
  name: string;
  status: StationStatus;
}

export interface Line {
  name: { id: string; en: string };
  stations: Station[];
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** `reference/stations.json` (decision 134), synced from platform; a broken file fails loudly, not as an empty switcher. */
export function parseLine(raw: unknown): Line {
  const r = raw as { line?: { name?: { id?: unknown; en?: unknown } }; stations?: unknown };
  const name = r.line?.name;
  if (!isText(name?.id) || !isText(name.en)) throw new Error('stations.json: line.name needs id and en');
  if (!Array.isArray(r.stations) || r.stations.length === 0) throw new Error('stations.json: no stations');
  const stations = r.stations.map((s: { id?: unknown; name?: unknown; status?: unknown } | null, i): Station => {
    if (!isText(s?.id) || !isText(s.name) || (s.status !== 'live' && s.status !== 'not_simulated')) {
      throw new Error(`stations.json: station ${i} needs id, name and status live or not_simulated`);
    }
    return { id: s.id, name: s.name, status: s.status };
  });
  if (new Set(stations.map((s) => s.id)).size !== stations.length) throw new Error('stations.json: duplicate station id');
  if (!stations.some((s) => s.status === 'live')) throw new Error('stations.json: no live station');
  return { name: { id: name.id, en: name.en }, stations };
}

/** North–South line in line order, south to north. */
export const LINE = parseLine(data);

/** The station this viewer shows (Bundaran HI); the others are names only. */
export const LIVE_STATION = LINE.stations.find((s) => s.status === 'live')!;

/** The line ends here: a train comes until its doors have opened, and from when people get on it is the train back. */
export const comesIn = (state: Train['state']): boolean => state === 'approaching' || state === 'arriving' || state === 'doors_open';

/** Where a train goes: here, or to the other end of the line. */
export const goesTo = (state: Train['state']): string => (comesIn(state) ? LIVE_STATION : LINE.stations[0]!).name;
