import type { AppConfig } from '../config';
import { useI18n } from '../i18n/I18nProvider';
import { useStation } from '../state/StoreProvider';
import type { StoreState } from '../state/store';

/** Dot tone of each mode; the word always says it too (NFR-22). */
const TONE = { connecting: 'neutral', disconnected: 'crit', recording: 'info', peak: 'info', sunday: 'info', paused: 'warn', simulated: 'info', realtime: 'ok' } as const;
export type ModeKind = keyof typeof TONE;

/** Decision 111, first match wins: the live site playing a recording comes before all; a stream without `clock.mode` is simulated, or a recording when the viewer replays it. */
function modeKind({ connection, station, replay }: StoreState): ModeKind {
  if (replay) return replay.show;
  if (connection === 'connecting' || connection === 'disconnected') return connection;
  const clock = station?.snapshot.clock;
  const mode = clock?.mode ?? (connection === 'mock' ? 'recording' : 'simulated');
  return mode !== 'recording' && clock?.paused ? 'paused' : mode;
}

/** What drives the clock, in words, with the speed on screen: a recording plays back mockRate times faster. */
export function useMode(config: AppConfig): { kind: ModeKind; label: string; tone: string; speed: number } {
  const { t } = useI18n();
  const kind = useStation(modeKind);
  const multiplier = useStation((s) => s.station?.snapshot.clock.multiplier ?? 1);
  const speed = multiplier * (config.mockMode ? config.mockRate : 1);
  return { kind, label: t(`mode.${kind}`, { n: speed }), tone: TONE[kind], speed };
}
