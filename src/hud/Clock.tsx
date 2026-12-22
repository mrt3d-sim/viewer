import { useRef } from 'react';
import type { AppConfig } from '../config';
import { Figures } from '../i18n/Figures';
import { useI18n } from '../i18n/I18nProvider';
import { formatHm } from '../selection/format';
import { useStation } from '../state/StoreProvider';
import { useDismiss } from './Menu';
import { useMode } from './mode';
import { ModePopover, useModePopover } from './ModePopover';

/**
 * The one clock (decision 111): the stream's sim_time, in WIB in every mode; a button for the mode popover (decision
 * 113). No live region: its name changes once a minute, never per tick.
 */
export function Clock({ config, onRetry }: { config: AppConfig; onRetry?: (() => void) | undefined }) {
  const { t, lang } = useI18n();
  const time = useStation((s) => s.station?.snapshot.sim_time ?? null);
  const { label } = useMode(config);
  const { id, open, close, toggle, trigger, clock } = useModePopover();
  const root = useRef<HTMLDivElement>(null);
  useDismiss(open, close, root, trigger);
  return (
    <div className="menu-root clock-root" ref={root}>
      <button
        ref={clock}
        type="button"
        className="header-control clock"
        aria-label={t('hud.clock', { time: time ? formatHm(time, lang) : '—', mode: label })}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(e) => toggle(e.currentTarget)}
      >
        <time className="clock-sim">
          <Figures text={t('hud.wib', { time: time ? formatHm(time, lang, true) : '--:--:--' })} />
        </time>
      </button>
      {open ? <ModePopover config={config} onRetry={onRetry} /> : null}
    </div>
  );
}
