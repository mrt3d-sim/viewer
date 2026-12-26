import type { Departure, FacilityType, Snapshot, Train } from '../contracts/types';
import { facilityMeta } from '../selection/facilities';
import { near, rebuilt, seconds } from '../state/simTime';
import type { Past, StationStore, StoreState } from '../state/store';

export const HOUR_S = 60 * 60;
/** Decision 106 (`assumption`): a departure within ±60 s of its schedule is on time. */
export const ON_TIME_S = 60;
/** People one platform side holds at crowding 1.0: `assumption`, simulator `internal/config/assumptions.json` `platform_capacity`. */
const PLATFORM_CAPACITY = 100;

/** Client-side history the snapshot does not keep: the departures of an hour. */
export interface KpiBuffer {
  departures: Map<string, Departure>;
  /** The last sim time on a time line that counts on past midnight. */
  last: number | null;
  /** Earliest sim time the buffer has seen, its own or that of the oldest departure it was given. */
  since: number | null;
  prev: Snapshot | null;
  /** What it was filled from. */
  past: Past | null;
}

export function createKpiBuffer(): KpiBuffer {
  return { departures: new Map(), last: null, since: null, prev: null, past: null };
}

/** The snapshot's time on the buffer's time line. */
function nowOn(buf: KpiBuffer, s: Snapshot): number {
  return buf.last === null ? seconds(s.sim_time) : near(s.sim_time, buf.last);
}

/** The departures before, as the simulator knows them, in place of what the page saw of them. */
function fill(buf: KpiBuffer, past: Past, now: number): void {
  const until = near(past.sim_time, now);
  buf.past = past;
  buf.since = near(past.history.from, until);
  // Of another run, when that was reset a few minutes ahead with another seed.
  for (const [k, d] of buf.departures) if (near(d.actual, now) <= until) buf.departures.delete(k);
  for (const { actual, ...stop } of past.history.stops) if (actual) buf.departures.set(`${stop.train_id}|${stop.scheduled}`, { ...stop, actual });
}

/**
 * Adds one store state, and before it what is known of the time before, on a time line that counts on past midnight; a
 * rebuilt clock starts a new buffer.
 */
export function recordKpis(buf: KpiBuffer, s: Snapshot, past?: StoreState['past']): void {
  if (buf.prev && rebuilt(buf.prev, s)) Object.assign(buf, createKpiBuffer());
  buf.prev = s;
  const now = nowOn(buf, s);
  buf.last = now;
  if (past && past !== 'awaited' && past !== buf.past) fill(buf, past, now);
  for (const d of s.recent_departures) {
    buf.departures.set(`${d.train_id}|${d.scheduled}`, d);
    buf.since = Math.min(buf.since ?? now, near(d.actual, now));
  }
  buf.since ??= now;
  for (const [k, d] of buf.departures) if (near(d.actual, now) <= now - HOUR_S && near(d.scheduled, now) <= now - HOUR_S) buf.departures.delete(k);
}

export interface Kpis {
  /** On both platform sides, from the crowding (decision 462). */
  people: number;
  /** Those of them who wait for a train; the others have just got off. */
  waiting: number;
  departed: number;
  scheduled: number;
  onTime: number;
  /** Sim time the hour window starts at when the buffer covers less than an hour (a late join); else null. */
  partialFrom: number | null;
}

export function kpis(buf: KpiBuffer, s: Snapshot): Kpis {
  const now = nowOn(buf, s);
  const from = now - HOUR_S;
  const inHour = (t: string) => {
    const x = near(t, now);
    return x > from && x <= now;
  };
  const deps = [...buf.departures.values()];
  const departed = deps.filter((d) => inHour(d.actual));
  const done = new Set(deps.map((d) => `${d.train_id}|${d.scheduled}`));
  const overdue = s.trains.filter((t) => inHour(t.scheduled_departure) && t.state !== 'departed' && !done.has(`${t.id}|${t.scheduled_departure}`));
  return {
    people: s.platforms.reduce((sum, p) => sum + Math.round(p.occupancy * PLATFORM_CAPACITY), 0),
    waiting: s.platforms.reduce((sum, p) => sum + p.waiting, 0),
    departed: departed.length,
    scheduled: deps.filter((d) => inHour(d.scheduled)).length + overdue.length,
    onTime: departed.filter((d) => Math.abs(near(d.actual, now) - near(d.scheduled, now)) <= ON_TIME_S).length,
    partialFrom: buf.since !== null && buf.since > from ? buf.since : null,
  };
}

export const FACILITY_ORDER: FacilityType[] = ['escalator', 'stair', 'lift', 'gate_array', 'platform_screen_doors'];

export function facilityCounts(s: Snapshot): { type: FacilityType; total: number; inService: number }[] {
  return FACILITY_ORDER.map((type) => {
    const of = s.facilities.filter((f) => facilityMeta(f.id)?.type === type);
    return { type, total: of.length, inService: of.filter((f) => f.status === 'in_service').length };
  }).filter((c) => c.total > 0);
}

/** Trains still to leave, soonest scheduled first. */
export function nextDepartures(s: Snapshot, n = 3): Train[] {
  return s.trains
    .filter((t) => t.state !== 'departed')
    .sort((a, b) => seconds(a.scheduled_departure) - seconds(b.scheduled_departure))
    .slice(0, n);
}

const buffers = new WeakMap<StationStore, KpiBuffer>();

/** One buffer per store, recording every store change for the app's lifetime (also while the panel is collapsed). */
export function kpiBufferFor(store: StationStore): KpiBuffer {
  const known = buffers.get(store);
  if (known) return known;
  const buf = createKpiBuffer();
  buffers.set(store, buf);
  const record = () => {
    const { station, past } = store.getState();
    if (station) recordKpis(buf, station.snapshot, past);
    else Object.assign(buf, createKpiBuffer());
  };
  record();
  store.subscribe(record);
  return buf;
}
