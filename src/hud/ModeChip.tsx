import { Info, RotateCw } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { AppConfig } from '../config';
import { useI18n, type MessageKey } from '../i18n/I18nProvider';
import { returnToRealtime, type ControlOutcome } from '../source/control';
import { useStation } from '../state/StoreProvider';
import { useDismiss } from './Menu';
import { useMode } from './mode';

/** DESIGN "Controls panel": an API result shows inline for 4 s. */
const RESULT_MS = 4000;
const RESULT: Record<ControlOutcome, { key: MessageKey; tone: string }> = {
  ack: { key: 'mode.return.ack', tone: 'ok' },
  timeout: { key: 'control.timeout', tone: 'warn' },
  unreachable: { key: 'control.unreachable', tone: 'crit' },
  replay_mode: { key: 'control.replay_mode', tone: 'crit' },
  rejected: { key: 'control.rejected', tone: 'crit' },
};

/** "Kembali ke waktu nyata" with its result; off (but still focusable) once the clock follows real time. */
function ReturnAction({ config, done }: { config: AppConfig; done: boolean }) {
  const { t } = useI18n();
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<ControlOutcome | null>(null);
  useEffect(() => {
    if (!outcome) return;
    const timer = setTimeout(() => setOutcome(null), RESULT_MS);
    return () => clearTimeout(timer);
  }, [outcome]);
  const off = pending || done;
  const run = async () => {
    if (off) return;
    setPending(true);
    setOutcome(null);
    setOutcome(await returnToRealtime(config.apiBaseUrl));
    setPending(false);
  };
  return (
    <div className="mode-return">
      <button type="button" className="btn-small" aria-disabled={off} onClick={() => void run()}>
        {t('mode.return')}
      </button>
      <span role="status">
        {outcome ? (
          <span className="mode-result" data-tone={RESULT[outcome].tone}>
            {t(RESULT[outcome].key)}
          </span>
        ) : null}
      </span>
    </div>
  );
}

/**
 * Mode chip + explainer (DESIGN, decision 111): shown only when the clock is not real time or the connection is down.
 * An open explainer outlives the switch to real time, so the result of its own action can still be read.
 */
export function ModeChip({ config, onRetry }: { config: AppConfig; onRetry?: (() => void) | undefined }) {
  const { t } = useI18n();
  const clock = useStation((s) => s.station?.snapshot.clock ?? null);
  const { kind, label, tone, speed } = useMode(config);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, root, button);
  if (kind === 'realtime' && !open) return null;
  const rate = t('hud.speed', { n: speed });
  const retry =
    kind === 'disconnected' && onRetry ? (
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
        data-tone={tone}
        data-mode={kind}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="mode-dot" aria-hidden="true" />
        <span className="mode-label">{label}</span>
        <Info size={16} aria-hidden="true" />
      </button>
      {retry}
      {open ? (
        <div className="menu mode-explainer" role="dialog" id={id} aria-labelledby={`${id}-title`}>
          <h2 id={`${id}-title`} className="mode-explainer-title">
            {label}
          </h2>
          <p>{t(`mode.${kind}.body`, { speed: rate })}</p>
          {clock ? (
            <dl className="mode-facts">
              <dt>{t('mode.speed')}</dt>
              <dd>{kind === 'paused' ? label : rate}</dd>
              <dt>{t('mode.daytype')}</dt>
              <dd>{t(`daytype.${clock.day_type}`)}</dd>
            </dl>
          ) : null}
          {kind === 'recording' ? <p>{t('mode.golive')}</p> : null}
          {kind === 'simulated' || kind === 'paused' || kind === 'realtime' ? <ReturnAction config={config} done={kind === 'realtime'} /> : null}
          <p className="mode-note">{t('mode.note')}</p>
          {retry}
        </div>
      ) : null}
    </div>
  );
}
