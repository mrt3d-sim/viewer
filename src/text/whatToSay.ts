import type { Snapshot } from '../contracts/types';
import type { Msg } from '../i18n/message';
import { rebuilt } from '../state/simTime';
import { faults, phaseOf, type Phase } from './words';

/** At most one message in this time. */
export const PAUSE_MS = 10_000;
/** From this speed on trains come and go faster than anybody can listen. */
export const FAST = 10;

/** What the listener knows. */
export interface Heard {
  snapshot: Snapshot;
  faults: Map<string, Msg>;
  phases: Map<string, Phase>;
  /** The newest arrival or departure that was not said yet. */
  train: Msg | null;
  /** When the last message was said. */
  at: number;
}

const phasesOf = (s: Snapshot): Map<string, Phase> => new Map(s.trains.map((t) => [t.id, phaseOf(t)]));

/**
 * What to say now (VIEW-24), given what was said: trains that arrive or leave and faults that begin or end, faults first. What was
 * there at the start, or after a jump of the clock, is not news. Faults are compared with what the listener knows, so one that came
 * and went during a pause is never said; of the trains only the newest event waits. `quiet`: somebody else is speaking.
 */
export function whatToSay(heard: Heard | null, s: Snapshot, now: number, { quiet, speed }: { quiet: boolean; speed: number }): { heard: Heard; say: Msg[] } {
  const current = faults(s);
  const phases = phasesOf(s);
  if (!heard || rebuilt(heard.snapshot, s)) return { heard: { snapshot: s, faults: current, phases, train: null, at: heard?.at ?? -Infinity }, say: [] };

  let { train } = heard;
  for (const { id, track } of s.trains) {
    const before = heard.phases.get(id);
    const phase = phases.get(id);
    if (before && phase !== before && phase !== 'coming') train = { key: phase === 'here' ? 'say.arrived' : 'say.left', params: { id, track } };
  }
  if (quiet || speed >= FAST) train = null;
  const next = { ...heard, snapshot: s, phases, train };
  if (quiet || now - heard.at < PAUSE_MS) return { heard: next, say: [] };

  const say: Msg[] = [
    ...[...current].filter(([key]) => !heard.faults.has(key)).map(([, alert]): Msg => ({ key: 'say.fault', params: { alert } })),
    ...[...heard.faults].filter(([key]) => !current.has(key)).map(([, alert]): Msg => ({ key: 'say.over', params: { alert } })),
  ];
  if (say.length > 0) return { heard: { ...next, faults: current, at: now }, say };
  return train ? { heard: { ...next, train: null, at: now }, say: [train] } : { heard: next, say };
}
