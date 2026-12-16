import { Info, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FACILITY_PRESET, type PresetId } from '../camera/presets';
import type { Severity } from '../contracts/types';
import { StatusBadge } from '../hud/StatusBadge';
import { useI18n } from '../i18n/I18nProvider';
import type { LoggedAlert } from '../state/reducer';
import { useStation } from '../state/StoreProvider';
import { alertText } from './alertText';
import { EMPTY_TOASTS, nextExpiry, toastQueue, visibleToasts, type ToastItem, type ToastState } from './toastQueue';

const SEVERITY_ICON: Record<Severity, LucideIcon> = {
  info: Info,
  warning: TriangleAlert,
  critical: OctagonAlert,
};

const NO_LOG: readonly LoggedAlert[] = [];

/** Toast state from the alert log: updated when the log changes and when a toast expires, never per frame. */
function useToastQueue(log: readonly LoggedAlert[], now: () => number): ToastState {
  const [state, setState] = useState<{ log: readonly LoggedAlert[] | null; toasts: ToastState }>({
    log: null,
    toasts: EMPTY_TOASTS,
  });

  if (state.log !== log) {
    setState({ log, toasts: toastQueue(state.toasts, log, now()) });
  }

  // Depends on the whole state, not only the toasts: a timer that fires before the clock reaches the expiry
  // leaves the toasts as they are, and the new state object schedules the next timer.
  useEffect(() => {
    const at = nextExpiry(state.toasts);
    if (at === null) return;
    const id = setTimeout(
      () => setState((s) => ({ ...s, toasts: toastQueue(s.toasts, log, now()) })),
      Math.max(0, at - now()),
    );
    return () => clearTimeout(id);
  }, [state, log, now]);

  return state.toasts;
}

type OnFly = (preset: PresetId) => void;

function Toast({ item, onFly }: { item: ToastItem; onFly?: OnFly | undefined }) {
  const { t } = useI18n();
  const { alert, cleared } = item;
  const Icon = SEVERITY_ICON[alert.severity];
  const preset = alert.subject.kind === 'facility' ? FACILITY_PRESET[alert.subject.id] : undefined;
  const text = alertText(t, alert);
  return (
    <div
      className="toast"
      role={alert.severity === 'critical' ? 'alert' : 'status'}
      data-severity={alert.severity}
      data-cleared={cleared ? 'true' : 'false'}
    >
      <Icon className="toast-icon" size={20} aria-hidden="true" />
      <div className="toast-body">
        <p className="toast-text">
          {preset && onFly ? (
            <button type="button" className="toast-fly" onClick={() => onFly(preset)}>
              {text}
            </button>
          ) : (
            text
          )}
        </p>
        <p className="toast-meta">
          <span>{t(`alert.severity.${alert.severity}`)}</span>
          <span aria-hidden="true"> · </span>
          <time className="toast-time">{alert.raised_at}</time>
        </p>
      </div>
      {cleared ? <StatusBadge tone="muted" icon={Info} label={t('alert.cleared')} /> : null}
    </div>
  );
}

/** Alert toasts (VIEW-10, DESIGN "Alert toast"): top-right under the HUD band, newest on top, max 3. */
export function Toasts({ now = Date.now, onFly }: { now?: () => number; onFly?: OnFly }) {
  const log = useStation((s) => s.station?.alertLog) ?? NO_LOG;
  const toasts = useToastQueue(log, now);
  return (
    <section className="toast-stack">
      {visibleToasts(toasts).map((item) => (
        <Toast key={item.key} item={item} onFly={onFly} />
      ))}
    </section>
  );
}
