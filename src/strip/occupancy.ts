import type { FacilityId, Incident, IncidentType, Snapshot, Track, TrainState } from '../contracts/types';
import { ago, DAY_S, DWELL_S, near, OPENS_S, rebuilt, seconds } from '../state/simTime';
import type { Past, StationStore, StoreState } from '../state/store';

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
  /** The last sim time on a time line that counts on past midnight. */
  last: number | null;
  prev: Snapshot | null;
  /** What it was filled from. */
  past: Past | null;
}

export function createOccupancyBuffer(): OccupancyBuffer {
  return { runs: new Map(), incidents: new Map(), last: null, prev: null, past: null };
}

function run(buf: OccupancyBuffer, train: string, track: Track, scheduled: string, now: number): Run {
  const key = `${train}|${scheduled}`;
  let r = buf.runs.get(key);
  if (!r) {
    const schedDep = near(scheduled, now);
    r = { key, train, track, schedArr: schedDep - DWELL_S, schedDep, actArr: null, actDep: null, watched: false };
    buf.runs.set(key, r);
  }
  return r;
}

/** The snapshot's time on the buffer's time line. */
function nowOn(buf: OccupancyBuffer, s: Snapshot): number {
  return buf.last === null ? seconds(s.sim_time) : near(s.sim_time, buf.last);
}

function keepIncident(buf: OccupancyBuffer, i: Incident, now: number): void {
  buf.incidents.set(i.id, {
    id: i.id,
    at: ago(i.started_at, now),
    type: i.type,
    ...(i.facility_id ? { facility: i.facility_id } : {}),
    ...(i.train_id ? { train: i.train_id } : {}),
  });
}

/** The time before, as the simulator knows it, in place of what the page saw of it. */
function fill(buf: OccupancyBuffer, past: Past, now: number): void {
  const until = near(past.sim_time, now);
  buf.past = past;
  // Of another run, when that was reset a few minutes ahead with another seed. The trains of now come back from the state.
  for (const [k, r] of buf.runs) if ((r.actDep ?? r.actArr ?? until) <= until) buf.runs.delete(k);
  for (const stop of past.history.stops) {
    const r = run(buf, stop.train_id, stop.track, stop.scheduled, until);
    r.actArr = near(stop.arrived, until);
    if (stop.actual) r.actDep = near(stop.actual, until);
  }
  for (const [k, i] of buf.incidents) if (i.at <= until) buf.incidents.delete(k);
  for (const i of [...past.history.incidents, ...past.incidents]) keepIncident(buf, i, until);
}

/**
 * Adds one store state, and before it what is known of the time before; a rebuilt clock (a jump, the recording looping,
 * the return to real time) starts a new buffer.
 */
export function recordRuns(buf: OccupancyBuffer, s: Snapshot, past?: StoreState['past']): void {
  if (buf.prev && rebuilt(buf.prev, s)) Object.assign(buf, createOccupancyBuffer());
  buf.prev = s;
  const now = nowOn(buf, s);
  buf.last = now;
  if (past && past !== 'awaited' && past !== buf.past) fill(buf, past, now);
  for (const d of s.recent_departures) {
    const r = run(buf, d.train_id, d.track, d.scheduled, now);
    r.actDep = near(d.actual, now);
    // Departed before the viewer saw it arrive (a mid-run join): arrival estimated one dwell earlier.
    r.actArr ??= r.actDep - DWELL_S;
  }
  for (const t of s.trains) {
    if (t.state === 'departed') continue;
    const r = run(buf, t.id, t.track, t.scheduled_departure, now);
    if (!AT_PLATFORM.has(t.state)) {
      if (t.state !== 'departing') r.watched = true;
    } else if (r.actArr === null) {
      r.actArr = r.watched ? now : Math.min(now, r.schedDep + t.delay_s - DWELL_S);
    }
  }
  for (const i of s.incidents) if (!buf.incidents.has(i.id)) keepIncident(buf, i, now);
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
  /** The part of the window between midnight and the opening. */
  closed: [from: number, to: number] | null;
}

export function stripModel(buf: OccupancyBuffer, s: Snapshot): StripModel {
  const now = nowOn(buf, s);
  const from = now - WINDOW_BACK_S;
  const to = now + WINDOW_AHEAD_S;
  const runs = [...buf.runs.values()]
    .filter((r) => r.schedArr <= to && (r.actDep ?? Math.max(r.schedDep, now)) >= from)
    .sort((a, b) => a.schedDep - b.schedDep);
  const deps = runs.map((r) => r.actDep ?? Math.max(r.schedDep, now)).filter((t) => t >= from && t <= to).sort((a, b) => a - b);
  const headways = deps.slice(1).map((t, i) => ({ at: (t + deps[i]!) / 2, s: t - deps[i]! }));
  const incidents = [...buf.incidents.values()].filter((i) => i.at >= from && i.at <= to);
  const midnight = Math.floor(now / DAY_S) * DAY_S;
  const opens = midnight + OPENS_S;
  const closed: StripModel['closed'] = from < opens ? [Math.max(from, midnight), Math.min(opens, to)] : null;
  return { from, to, now, runs, headways, incidents, closed };
}

export interface LabelBox {
  x: number;
  w: number;
}

/**
 * Who gets the top band of the strip (G1), in plot pixels: the now label, then incident labels (left of their line, or
 * right of it at the edge; null = no room, the line stays), then the headway figures that still fit between them.
 */
export function placeLabels(o: { width: number; now: LabelBox; incidents: LabelBox[]; headways: LabelBox[] }): {
  incidents: (number | null)[];
  headways: boolean[];
} {
  const taken: [number, number][] = [[o.now.x + 4, o.now.x + 4 + o.now.w]];
  const take = (from: number, w: number): boolean => {
    if (from < 0 || from + w > o.width || taken.some(([a, b]) => from < b + 4 && a < from + w + 4)) return false;
    taken.push([from, from + w]);
    return true;
  };
  return {
    incidents: o.incidents.map((i) => [i.x - 4 - i.w, i.x + 4].find((from) => take(from, i.w)) ?? null),
    headways: o.headways.map((hw) => take(hw.x - hw.w / 2, hw.w)),
  };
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
    const { station, past } = store.getState();
    if (station) recordRuns(buf, station.snapshot, past);
    else Object.assign(buf, createOccupancyBuffer());
  };
  record();
  store.subscribe(record);
  return buf;
}
