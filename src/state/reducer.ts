import type { Alert, Delta, Snapshot, StreamMessage } from '../contracts/types';
import { rebuilt } from './simTime';

export interface LoggedAlert {
  alert: Alert;
  cleared: boolean;
}

export interface StationState {
  snapshot: Snapshot;
  alertLog: LoggedAlert[];
}

export type ApplyResult =
  /** `anew`: a delta of a day that was built anew, so what was known of the time before is void. */
  | { kind: 'applied'; state: StationState; anew: boolean }
  | { kind: 'dropped' }
  | { kind: 'gap'; expected: number; got: number };

const ALERT_LOG_MAX = 200;
const RECENT_DEPARTURES_MAX = 10;

function upsertBy<T, K>(items: readonly T[], incoming: readonly T[] | undefined, key: (item: T) => K): T[] {
  if (!incoming || incoming.length === 0) return [...items];
  const result = [...items];
  for (const item of incoming) {
    const k = key(item);
    const i = result.findIndex((existing) => key(existing) === k);
    if (i >= 0) result[i] = item;
    else result.push(item);
  }
  return result;
}

function mergeActive<T extends { cleared_at?: string }>(
  items: readonly T[],
  incoming: readonly T[] | undefined,
  id: (item: T) => string,
): T[] {
  if (!incoming || incoming.length === 0) return [...items];
  return upsertBy(items, incoming, id).filter((item) => item.cleared_at === undefined);
}

export function alertKey(alert: Alert): string {
  return `${alert.id}|${alert.raised_at}`;
}

function logAlerts(log: readonly LoggedAlert[], incoming: readonly Alert[]): LoggedAlert[] {
  const next = [...log];
  const fresh: LoggedAlert[] = [];
  for (const alert of incoming) {
    const entry: LoggedAlert = { alert, cleared: alert.cleared_at !== undefined };
    const i = next.findIndex((l) => alertKey(l.alert) === alertKey(alert));
    if (i >= 0) next[i] = entry;
    else fresh.unshift(entry);
  }
  return [...fresh, ...next].slice(0, ALERT_LOG_MAX);
}

function fromSnapshot(snapshot: Snapshot, prevLog: readonly LoggedAlert[]): StationState {
  const activeKeys = new Set(snapshot.alerts.map(alertKey));
  const marked = prevLog.map((l) =>
    !l.cleared && !activeKeys.has(alertKey(l.alert)) ? { ...l, cleared: true } : l,
  );
  return { snapshot, alertLog: logAlerts(marked, snapshot.alerts) };
}

function fromDelta(state: StationState, delta: Delta, anew: boolean): StationState {
  const { snapshot } = state;
  const removed = new Set(delta.trains_removed ?? []);
  const trains = upsertBy(snapshot.trains, delta.trains, (t) => t.id).filter((t) => !removed.has(t.id));
  // A rebuild sends its delta first and its own departures in the snapshot after it.
  const past = anew ? [] : snapshot.recent_departures;
  const departures = [...past, ...(delta.departures ?? [])].slice(
    -RECENT_DEPARTURES_MAX,
  );
  return {
    snapshot: {
      ...snapshot,
      seq: delta.seq,
      sim_time: delta.sim_time,
      emitted_at: delta.emitted_at,
      clock: delta.clock ?? snapshot.clock,
      trains,
      platforms: upsertBy(snapshot.platforms, delta.platforms, (p) => p.track),
      facilities: upsertBy(snapshot.facilities, delta.facilities, (f) => f.id),
      alerts: mergeActive(snapshot.alerts, delta.alerts, (a) => a.id),
      incidents: mergeActive(snapshot.incidents, delta.incidents, (i) => i.id),
      recent_departures: departures,
    },
    alertLog: delta.alerts ? logAlerts(state.alertLog, delta.alerts) : state.alertLog,
  };
}

export function applyMessage(state: StationState | null, msg: StreamMessage): ApplyResult {
  if (msg.type === 'snapshot') {
    return { kind: 'applied', state: fromSnapshot(msg, state?.alertLog ?? []), anew: false };
  }
  if (!state) return { kind: 'dropped' };
  const current = state.snapshot.seq;
  if (msg.seq <= current) return { kind: 'dropped' };
  if (msg.seq !== current + 1) return { kind: 'gap', expected: current + 1, got: msg.seq };
  const anew = rebuilt(state.snapshot, { sim_time: msg.sim_time, clock: msg.clock ?? state.snapshot.clock });
  return { kind: 'applied', state: fromDelta(state, msg, anew), anew };
}
