import type { Departure, FacilityType, Snapshot, Train } from '../contracts/types';
import { facilityMeta } from '../selection/facilities';
import { near, rebuilt, seconds } from '../state/simTime';
import type { StationStore } from '../state/store';

/** DESIGN "KPI card": waiting delta over a client 15-minute rolling buffer. */
export const DELTA_S = 15 * 60;
export const HOUR_S = 60 * 60;
/** Decision 106 (`assumption`): a departure within ±60 s of its schedule is on time. */
export const ON_TIME_S = 60;

/** Client-side history the snapshot does not keep: departures for an hour, waiting totals for the delta. */
export interface KpiBuffer {
  departures: Map<string, Departure>;
  waiting: { t: number; n: number }[];
  /** Earliest sim time the buffer has seen, from samples or the oldest departure it was given. */
  since: number | null;
  prev: Snapshot | null;
}

export function createKpiBuffer(): KpiBuffer {
  return { departures: new Map(), waiting: [], since: null, prev: null };
}

const waitingOf = (s: Snapshot): number => s.platforms.reduce((sum, p) => sum + p.waiting, 0);

/** The snapshot's time on the buffer's time line. */
function nowOn(buf: KpiBuffer, s: Snapshot): number {
  const last = buf.waiting.at(-1)?.t;
  return last === undefined ? seconds(s.sim_time) : near(s.sim_time, last);
}

/** Adds one store state, on a time line that counts on past midnight; a rebuilt clock starts a new buffer. */
export function recordKpis(buf: KpiBuffer, s: Snapshot): void {
  if (buf.prev && rebuilt(buf.prev, s)) Object.assign(buf, createKpiBuffer());
  buf.prev = s;
  const now = nowOn(buf, s);
  for (const d of s.recent_departures) {
    buf.departures.set(`${d.train_id}|${d.scheduled}`, d);
    buf.since = Math.min(buf.since ?? now, near(d.actual, now));
  }
  buf.since ??= now;
  if (buf.waiting.at(-1)?.t !== now) buf.waiting.push({ t: now, n: waitingOf(s) });
  while (buf.waiting.length > 1 && buf.waiting[1]!.t <= now - DELTA_S) buf.waiting.shift();
  for (const [k, d] of buf.departures) if (near(d.actual, now) <= now - HOUR_S && near(d.scheduled, now) <= now - HOUR_S) buf.departures.delete(k);
}

export interface Kpis {
  waiting: number;
  /** Change against 15 minutes ago; null until the buffer covers that long. */
  waitingDelta: number | null;
  /** Sim time the delta becomes available; null once it is (or before any sample). */
  deltaFrom: number | null;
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
  const base = buf.waiting[0];
  const waiting = waitingOf(s);
  return {
    waiting,
    waitingDelta: base && base.t <= now - DELTA_S ? waiting - base.n : null,
    deltaFrom: base && base.t > now - DELTA_S ? base.t + DELTA_S : null,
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
    const s = store.getState().station?.snapshot;
    if (s) recordKpis(buf, s);
  };
  record();
  store.subscribe(record);
  return buf;
}
