import { RotateCw } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { AppConfig } from '../config';
import { useI18n, type MessageKey } from '../i18n/I18nProvider';
import { returnToRealtime, type ControlOutcome } from '../source/control';
import { SessionContext, useSession } from '../session/useSession';
import { useStation } from '../state/StoreProvider';
import type { Show } from '../state/store';
import { useMode } from './mode';

/** DESIGN "Controls panel": an API result shows inline for 4 s. */
const RESULT_MS = 4000;
const RESULT: Record<ControlOutcome, { key: MessageKey; tone: string }> = {
  ack: { key: 'mode.return.ack', tone: 'ok' },
  timeout: { key: 'control.timeout', tone: 'warn' },
  unreachable: { key: 'control.unreachable', tone: 'crit' },
  replay_mode: { key: 'control.replay_mode', tone: 'crit' },
  rejected: { key: 'control.rejected', tone: 'crit' },
  rate_limited: { key: 'control.rate_limited', tone: 'warn' },
  forbidden: { key: 'control.forbidden', tone: 'crit' },
};

/** The way between real time (null) and the recordings. */
export interface Worlds {
  see(show: Show | null): void;
}

interface ModePopoverState {
  worlds: Worlds;
  id: string;
  open: boolean;
  close(): void;
  toggle(from: HTMLElement): void;
  /** Makes `from` the trigger before the press reaches useDismiss, so a press on an open trigger closes it once. */
  press(from: HTMLElement): void;
  trigger: RefObject<HTMLElement | null>;
  clock: RefObject<HTMLButtonElement | null>;
  /** Ref for anything that can go while focused: focus then moves to the clock, never to the page body. */
  keepFocus(el: HTMLElement | null): () => void;
}

const ModePopoverContext = createContext<ModePopoverState | null>(null);

/** One popover for the clock and every mode chip (decision 113). */
export function ModePopoverProvider({ worlds, children }: { worlds: Worlds; children: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLElement>(null);
  const clock = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const press = useCallback((from: HTMLElement) => {
    trigger.current = from;
  }, []);
  const toggle = useCallback(
    (from: HTMLElement) => {
      press(from);
      setOpen((o) => !o);
    },
    [press],
  );
  const keepFocus = useCallback(
    (el: HTMLElement | null) => () => {
      if (el?.contains(document.activeElement)) clock.current?.focus();
    },
    [],
  );
  const value = useMemo(() => ({ worlds, id, open, close, toggle, press, trigger, clock, keepFocus }), [worlds, id, open, close, toggle, press, keepFocus]);
  return <ModePopoverContext value={value}>{children}</ModePopoverContext>;
}

export function useModePopover(): ModePopoverState {
  const state = useContext(ModePopoverContext);
  if (!state) throw new Error('useModePopover outside ModePopoverProvider');
  return state;
}

export function RetryButton({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  const { keepFocus } = useModePopover();
  return (
    <button ref={keepFocus} type="button" className="btn-small retry-btn" aria-label={t('conn.retry.label')} title={t('conn.retry.label')} onClick={onRetry}>
      <RotateCw size={14} aria-hidden="true" />
      <span className="retry-label">{t('conn.retry')}</span>
    </button>
  );
}

/**
 * "Kembali ke waktu nyata" with its result; once the clock follows real time only the result is left. It is there only
 * when the session shared with the other apps holds `sim.control`, and auth is asked only here, where that matters:
 * a visitor sees no trace of a sign-in (decision 251, VIEW-18).
 */
function ReturnAction({ config, done }: { config: AppConfig; done: boolean }) {
  const { t } = useI18n();
  const { keepFocus } = useModePopover();
  const client = useContext(SessionContext);
  const { user, reload, end } = useSession(done ? null : client);
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<ControlOutcome | null>(null);
  useEffect(() => {
    if (!outcome) return;
    const timer = setTimeout(() => setOutcome(null), RESULT_MS);
    return () => clearTimeout(timer);
  }, [outcome]);
  const run = async () => {
    if (pending) return;
    setPending(true);
    setOutcome(null);
    const next = await returnToRealtime(config.apiBaseUrl, () => client?.refresh() ?? Promise.resolve(false));
    setPending(false);
    if (next === 'unauthorized') {
      end();
      return;
    }
    if (next === 'forbidden') reload();
    setOutcome(next);
  };
  return (
    <div className="mode-return">
      {!done && user?.permissions.includes('sim.control') ? (
        <button ref={keepFocus} type="button" className="btn-small" aria-disabled={pending} onClick={() => void run()}>
          {t('mode.return')}
        </button>
      ) : null}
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

const WORLDS = [[null, 'replay.to_live'], ['peak', 'replay.to_peak'], ['sunday', 'replay.to_sunday']] as const;

/** The other worlds, at any hour: also when the bar at the top of the scene has nothing to say. */
function WorldChoice() {
  const { t } = useI18n();
  const { worlds, close } = useModePopover();
  const here = useStation((s) => s.replay?.show ?? null);
  return (
    <div className="mode-choice">
      {WORLDS.filter(([show]) => show !== here).map(([show, key]) => (
        <button
          key={key}
          type="button"
          className="btn-small"
          onClick={() => {
            worlds.see(show);
            close();
          }}
        >
          {t(key)}
        </button>
      ))}
    </div>
  );
}

/** Explains the mode, the day type and that the data is simulated (DESIGN "Mode chip + explainer"). */
export function ModePopover({ config, onRetry }: { config: AppConfig; onRetry?: (() => void) | undefined }) {
  const { t } = useI18n();
  const { id, keepFocus } = useModePopover();
  const clock = useStation((s) => s.station?.snapshot.clock ?? null);
  const { kind, label, speed } = useMode(config);
  const rate = t('hud.speed', { n: speed });
  // The chip that opened it may be far away in the tab order (the phone sheet).
  useEffect(() => document.getElementById(id)?.focus(), [id]);
  return (
    <div className="menu mode-explainer" role="dialog" id={id} aria-labelledby={`${id}-title`} tabIndex={-1} ref={keepFocus}>
      <h2 id={`${id}-title`} className="mode-explainer-title">
        {label}
      </h2>
      <p>{t(`mode.${kind}.body`, { speed: rate })}</p>
      {clock ? (
        <dl className="mode-facts">
          <dt>{t('mode.speed')}</dt>
          <dd className={kind === 'paused' ? undefined : 'num'}>{kind === 'paused' ? label : rate}</dd>
          <dt>{t('mode.daytype')}</dt>
          <dd>{t(`daytype.${clock.day_type}`)}</dd>
        </dl>
      ) : null}
      {config.mockMode ? null : <WorldChoice />}
      {kind === 'recording' ? <p>{t('mode.golive')}</p> : null}
      {kind === 'simulated' || kind === 'paused' || kind === 'realtime' ? <ReturnAction config={config} done={kind === 'realtime'} /> : null}
      <p className="mode-note">{t('mode.note')}</p>
      {kind === 'disconnected' && onRetry ? <RetryButton onRetry={onRetry} /> : null}
    </div>
  );
}
