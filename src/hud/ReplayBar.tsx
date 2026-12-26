import { useEffect, useRef } from 'react';
import type { AppConfig } from '../config';
import { useI18n, type MessageKey } from '../i18n/I18nProvider';
import { useStation, useStationStore } from '../state/StoreProvider';
import { isBusy, isClosed } from '../state/simTime';
import type { StoreState } from '../state/store';
import { useHeightVar } from './heightVar';
import { useModePopover } from './ModePopover';

/** So long the bar says that the recording did not come. */
const MISSING_MS = 8000;

/** What the bar says; null: the station is worth seeing as it is, or somebody gives a demo. */
function notice({ replay, recording, connection, station }: StoreState): MessageKey | null {
  if (replay !== null) return 'replay.on';
  if (recording) return `replay.${recording}`;
  const s = station?.snapshot;
  if (!s || connection !== 'connected' || s.clock.mode !== 'realtime' || s.clock.paused || isBusy(s)) return null;
  return isClosed(s) ? 'closed.title' : 'replay.quiet';
}

function Bar({ text, action, busy, onAction }: { text: string; action: string; busy: boolean; onAction(): void }) {
  const { keepFocus } = useModePopover();
  const ref = useRef<HTMLDivElement>(null);
  useHeightVar(ref, '--bar-h');
  return (
    <div className="replay-bar" ref={ref}>
      <p role="status">{text}</p>
      <button ref={keepFocus} type="button" className="btn-small" aria-disabled={busy} onClick={onAction}>
        {action}
      </button>
    </div>
  );
}

/** Top of the scene on the live site: says that this is the recording, or that the station is quiet now, with the way to the other one. */
export function ReplayBar({ config }: { config: AppConfig }) {
  const { t } = useI18n();
  const { worlds } = useModePopover();
  const store = useStationStore();
  const key = useStation(notice);
  useEffect(() => {
    if (key !== 'replay.missing') return;
    const timer = setTimeout(() => store.setRecording(null), MISSING_MS);
    return () => clearTimeout(timer);
  }, [key, store]);
  if (config.mockMode || key === null) return null;
  const replay = key === 'replay.on';
  return <Bar text={t(key)} action={t(replay ? 'replay.to_live' : 'replay.to_peak')} busy={key === 'replay.loading'} onAction={replay ? worlds.seeLive : worlds.seePeak} />;
}
