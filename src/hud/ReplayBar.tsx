import { useRef } from 'react';
import type { AppConfig } from '../config';
import { useI18n, type MessageKey } from '../i18n/I18nProvider';
import { useStation } from '../state/StoreProvider';
import { isBusy, isClosed } from '../state/simTime';
import type { StoreState } from '../state/store';
import { carFreeAt } from '../world/carFree';
import { useHeightVar } from './heightVar';
import { useModePopover } from './ModePopover';

/** What the bar says; null: the station is worth seeing as it is, or somebody gives a demo. */
function notice({ replay, connection, station }: StoreState): MessageKey | null {
  if (replay) return replay.show === 'peak' ? 'replay.on' : 'replay.sunday';
  const s = station?.snapshot;
  if (!s || connection !== 'connected') return null;
  if (carFreeAt(s)) return 'carfree.on';
  if (s.clock.mode !== 'realtime' || s.clock.paused || isBusy(s)) return null;
  return isClosed(s) ? 'closed.title' : 'replay.quiet';
}

function Bar({ text, action, onAction }: { text: string; action: string | null; onAction(): void }) {
  const { keepFocus } = useModePopover();
  const ref = useRef<HTMLDivElement>(null);
  useHeightVar(ref, '--bar-h');
  return (
    <div className="replay-bar" ref={ref}>
      <p role="status">{text}</p>
      {action ? (
        <button ref={keepFocus} type="button" className="btn-small" onClick={onAction}>
          {action}
        </button>
      ) : null}
    </div>
  );
}

/** Top of the scene on the live site: says that this is a recording, that the station is quiet now or that the road is closed to cars, with the way to the other world; none out of a demo. */
export function ReplayBar({ config }: { config: AppConfig }) {
  const { t } = useI18n();
  const { worlds } = useModePopover();
  const key = useStation(notice);
  const replaying = useStation((s) => s.replay !== null);
  const demo = useStation((s) => !s.replay && s.station?.snapshot.clock.mode !== 'realtime');
  if (config.mockMode || key === null) return null;
  return <Bar text={t(key)} action={demo ? null : t(replaying ? 'replay.to_live' : 'replay.to_peak')} onAction={() => worlds.see(replaying ? null : 'peak')} />;
}
