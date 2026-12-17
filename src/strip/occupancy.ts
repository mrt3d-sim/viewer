import type { FacilityId, IncidentType, Snapshot, Track, TrainState } from '../contracts/types';
import { seconds } from '../panel/kpis';
import type { StationStore } from '../state/store';

/** Dwell between arrival and departure: `assumption`, simulator `internal/config/assumptions.json` `dwell_s`. */
export const DWELL_S = 240;
export const WINDOW_BACK_S = 30 * 60;
export const WINDOW_AHEAD_S = 10 * 60;

/** SIM-07: a train has arrived once its doors open; it stays at the platform until it departs. */
const AT_PLATFORM: ReadonlySet<TrainState> = new Set(['doors_open', 'boarding', 'doors_closed']);

/** One stop of one train: scheduled block over actual block (DESIGN "Track-occupancy graph"). */
export interface Run {
  key: string;
  train: string;
  track: Track;
  schedArr: number;
  schedDep: number;
  /** Null until the train is at the platform. */
  actArr: number | null;
  actDep: number | null;
  /** Seen before it reached the platform, so `actArr` is observed rather than estimated. */
  watched: boolean;
}

export interface StripIncident {
  id: string;
  at: number;
  type: IncidentType;
  facility?: FacilityId;
  train?: string;
}

export interface OccupancyBuffer {
  runs: Map<string, Run>;
  incidents: Map<string, StripIncident>;
  last: number | null;
}

export function createOccupancyBuffer(): OccupancyBuffer {
  return { runs: new Map(), incidents: new Map(), last: null };
}

function run(buf: OccupancyBuffer, train: string, track: Track, scheduled: string): Run {
  const key = `${train}|${scheduled}`;
  let r = buf.runs.get(key);
  if (!r) {
    const schedDep = seconds(scheduled);
    r = { key, train, track, schedArr: schedDep - DWELL_S, schedDep, actArr: null, actDep: null, watched: false };
    buf.runs.set(key, r);
  }
  return r;
}

/** Adds one store state; a sim clock that runs backwards (the recording loops, a jump) starts a new buffer. */
export function recordRuns(buf: OccupancyBuffer, s: Snapshot): void {
  const now = seconds(s.sim_time);
  if (buf.last !== null && now < buf.last) Object.assign(buf, createOccupancyBuffer());
  buf.last = now;
  for (const d of s.recent_departures) {
    const r = run(buf, d.train_id, d.track, d.scheduled);
    r.actDep = seconds(d.actual);
    // Departed before the viewer saw it arrive (a mid-run join): arrival estimated one dwell earlier.
    r.actArr ??= r.actDep - DWELL_S;
  }
  for (const t of s.trains) {
    if (t.state === 'departed') continue;
    const r = run(buf, t.id, t.track, t.scheduled_departure);
    if (!AT_PLATFORM.has(t.state)) {
      if (t.state !== 'departing') r.watched = true;
    } else if (r.actArr === null) {
      r.actArr = r.watched ? now : Math.min(now, r.schedDep + t.delay_s - DWELL_S);
    }
  }
  for (const i of s.incidents) {
    if (buf.incidents.has(i.id)) continue;
    buf.incidents.set(i.id, {
      id: i.id,
      at: seconds(i.started_at),
      type: i.type,
      ...(i.facility_id ? { facility: i.facility_id } : {}),
      ...(i.train_id ? { train: i.train_id } : {}),
    });
  }
  const keepFrom = now - WINDOW_BACK_S - DWELL_S;
  for (const [k, r] of buf.runs) if ((r.actDep ?? Math.max(r.schedDep, now)) < keepFrom) buf.runs.delete(k);
  for (const [k, i] of buf.incidents) if (i.at < keepFrom) buf.incidents.delete(k);
}

export interface StripModel {
  from: number;
  to: number;
  now: number;
  runs: Run[];
  /** Between consecutive departures (both tracks): the midpoint and the gap in seconds. */
  headways: { at: number; s: number }[];
  incidents: StripIncident[];
}

export function stripModel(buf: OccupancyBuffer, s: Snapshot): StripModel {
  const now = seconds(s.sim_time);
  const from = now - WINDOW_BACK_S;
  const to = now + WINDOW_AHEAD_S;
  const runs = [...buf.runs.values()]
    .filter((r) => r.schedArr <= to && (r.actDep ?? Math.max(r.schedDep, now)) >= from)
    .sort((a, b) => a.schedDep - b.schedDep);
  const deps = runs.map((r) => r.actDep ?? Math.max(r.schedDep, now)).filter((t) => t >= from && t <= to).sort((a, b) => a - b);
  const headways = deps.slice(1).map((t, i) => ({ at: (t + deps[i]!) / 2, s: t - deps[i]! }));
  const incidents = [...buf.incidents.values()].filter((i) => i.at >= from && i.at <= to);
  return { from, to, now, runs, headways, incidents };
}

/** DESIGN Copy: durations in charts read `7′20″`. */
export function formatHeadway(s: number): string {
  const total = Math.max(0, Math.round(s));
  return `${Math.floor(total / 60)}′${String(total % 60).padStart(2, '0')}″`;
}

const buffers = new WeakMap<StationStore, OccupancyBuffer>();

/** One buffer per store, recording every store change for the app's lifetime (also while the strip is collapsed). */
export function occupancyBufferFor(store: StationStore): OccupancyBuffer {
  const known = buffers.get(store);
  if (known) return known;
  const buf = createOccupancyBuffer();
  buffers.set(store, buf);
  const record = () => {
    const s = store.getState().station?.snapshot;
    if (s) recordRuns(buf, s);
  };
  record();
  store.subscribe(record);
  return buf;
}
