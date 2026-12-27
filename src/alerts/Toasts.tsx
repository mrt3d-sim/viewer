import { Info, OctagonAlert, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Severity } from '../contracts/types';
import { useI18n } from '../i18n/I18nProvider';
import { formatHm } from '../selection/format';
import type { SelectionTarget } from '../selection/selection';
import type { LoggedAlert } from '../state/reducer';
import { useStation } from '../state/StoreProvider';
import { alertText } from './alertText';
import { alertTarget } from './target';
import { dismissToast, EMPTY_TOASTS, nextExpiry, toastQueue, visibleToasts, type ToastItem, type ToastState } from './toastQueue';

const SEVERITY_ICON: Record<Severity, LucideIcon> = {
  info: Info,
  warning: TriangleAlert,
  critical: OctagonAlert,
};

const NO_LOG: readonly LoggedAlert[] = [];

/** Toast state from the alert log: updated when the log changes and when a toast expires, never per frame. */
function useToastQueue(log: readonly LoggedAlert[], now: () => number): [ToastState, (key: string) => void] {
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

  const dismiss = useCallback((key: string) => setState((s) => ({ ...s, toasts: dismissToast(s.toasts, key) })), []);
  return [state.toasts, dismiss];
}

type OnFly = (target: SelectionTarget) => void;

function Toast({ item, onFly, onClose }: { item: ToastItem; onFly?: OnFly | undefined; onClose(): void }) {
  const { t, lang } = useI18n();
  const { alert, cleared } = item;
  const Icon = SEVERITY_ICON[alert.severity];
  const target = alertTarget(alert);
  const text = alertText(t, alert);
  return (
    <div
      className="toast"
      data-severity={alert.severity}
      data-cleared={cleared ? 'true' : 'false'}
    >
      <Icon className="toast-icon" size={20} aria-hidden="true" />
      <div className="toast-body">
        <p className="toast-text">{text}</p>
        <p className="toast-meta">
          {cleared
            ? t('alerts.resolved', { t: formatHm(alert.cleared_at ?? alert.raised_at, lang, true) })
            : t('alerts.meta', { severity: t(`alert.severity.${alert.severity}`), t: formatHm(alert.raised_at, lang, true) })}
        </p>
      </div>
      {target && onFly && !cleared ? (
        <button type="button" className="btn-small" aria-label={t('toast.show.label', { alert: text })} onClick={() => onFly(target)}>
          {t('toast.show')}
        </button>
      ) : null}
      <button type="button" className="toast-close" aria-label={t('toast.close')} title={t('toast.close')} onClick={onClose}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Alert toasts (VIEW-10, DESIGN "Alerts center"): top centre of the scene, clear of the toolbar and the panel (above
 * the sheet on phones), newest first, max 3; info goes to the bell after 6 s, warnings and criticals stay until
 * cleared or closed. Every alert stays in the bell's history. No live region: Announcer says the same in its turn.
 * One without room is out of sight until the keyboard gets to it; the newest comes back when the focus leaves.
 */
export function Toasts({ now = Date.now, onFly }: { now?: () => number; onFly?: OnFly }) {
  const log = useStation((s) => s.station?.alertLog) ?? NO_LOG;
  const [toasts, dismiss] = useToastQueue(log, now);
  const stack = useRef<HTMLElement>(null);
  // A toast that goes with the focus in it sends no blur.
  useEffect(() => {
    if (!stack.current!.contains(document.activeElement)) stack.current!.scrollLeft = 0;
  }, [toasts]);
  return (
    <section ref={stack} className="toast-stack" onBlur={(e) => (e.currentTarget.scrollLeft = 0)}>
      {visibleToasts(toasts).map((item) => (
        <Toast key={item.key} item={item} onFly={onFly} onClose={() => dismiss(item.key)} />
      ))}
    </section>
  );
}
