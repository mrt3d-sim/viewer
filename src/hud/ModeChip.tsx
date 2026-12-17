import { Info, RotateCw } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import type { AppConfig } from '../config';
import { useI18n, type MessageKey } from '../i18n/I18nProvider';
import type { ConnectionStatus } from '../state/store';
import { useStation } from '../state/StoreProvider';
import { useSpeed } from './Clocks';
import { useDismiss } from './Menu';

const MODE: Record<ConnectionStatus, { label: MessageKey; title: MessageKey; body: MessageKey; tone: string }> = {
  mock: { label: 'mode.mock', title: 'mode.mock.title', body: 'mode.mock.body', tone: 'info' },
  connected: { label: 'mode.live', title: 'mode.live', body: 'mode.live.body', tone: 'ok' },
  connecting: { label: 'mode.connecting', title: 'mode.connecting', body: 'mode.connecting.body', tone: 'neutral' },
  disconnected: { label: 'mode.disconnected', title: 'mode.disconnected', body: 'mode.disconnected.body', tone: 'crit' },
};

/** Mode chip + explainer (DESIGN): recording / live / connection state; click explains mode, speed and day type. */
export function ModeChip({ config, onRetry }: { config: AppConfig; onRetry?: (() => void) | undefined }) {
  const { t } = useI18n();
  const connection = useStation((s) => s.connection);
  const clock = useStation((s) => s.station?.snapshot.clock ?? null);
  const speed = useSpeed(config);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, root, button);
  const mode = MODE[connection];
  const retry =
    connection === 'disconnected' && onRetry ? (
      <button type="button" className="btn-small retry-btn" aria-label={t('conn.retry.label')} onClick={onRetry}>
        <RotateCw size={14} aria-hidden="true" />
        {t('conn.retry')}
      </button>
    ) : null;

  return (
    <div className="menu-root mode-root" ref={root}>
      <button
        ref={button}
        type="button"
        className="mode-chip"
        data-tone={mode.tone}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="mode-dot" aria-hidden="true" />
        <span className="mode-label">{t(mode.label)}</span>
        <Info size={16} aria-hidden="true" />
      </button>
      {retry}
      {open ? (
        <div className="menu mode-explainer" role="dialog" id={id} aria-labelledby={`${id}-title`}>
          <h2 id={`${id}-title`} className="mode-explainer-title">
            {t(mode.title)}
          </h2>
          <p>{t(mode.body, { speed: t('hud.speed', { n: speed ?? 1 }) })}</p>
          {clock ? (
            <dl className="mode-facts">
              <dt>{t('mode.speed')}</dt>
              <dd>{clock.paused ? t('hud.paused') : t('hud.speed', { n: speed ?? 1 })}</dd>
              <dt>{t('mode.daytype')}</dt>
              <dd>{t(`daytype.${clock.day_type}`)}</dd>
            </dl>
          ) : null}
          <p className="mode-simulated">{t('mode.simulated')}</p>
          {retry}
        </div>
      ) : null}
    </div>
  );
}
