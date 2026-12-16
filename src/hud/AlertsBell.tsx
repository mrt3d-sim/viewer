import { Bell, Info, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { alertText } from '../alerts/alertText';
import type { Severity } from '../contracts/types';
import { useI18n } from '../i18n/I18nProvider';
import type { LoggedAlert } from '../state/reducer';
import { useStation } from '../state/StoreProvider';
import { useDismiss } from './Menu';

const ICON: Record<Severity, LucideIcon> = { info: Info, warning: TriangleAlert, critical: OctagonAlert };
const NONE: readonly LoggedAlert[] = [];

/**
 * Bell with the active-alert count; opens the active list. shortcut: a plain list, the full alerts center
 * (Aktif / Semua, "Lihat di 3D") replaces it in roadmap step 1.5.
 */
export function AlertsBell() {
  const { t } = useI18n();
  const log = useStation((s) => s.station?.alertLog) ?? NONE;
  const active = log.filter((l) => !l.cleared);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, root, button);

  return (
    <div className="menu-root" ref={root}>
      <button
        ref={button}
        type="button"
        className="header-control bell"
        aria-label={t('alerts.bell', { n: active.length })}
        title={t('alerts.center')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <Bell size={18} aria-hidden="true" />
        <span className="tool-label" aria-hidden="true">
          {t('alerts.center')}
        </span>
        {active.length > 0 ? (
          <span className="bell-count" aria-hidden="true">
            {active.length}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="menu alerts-list" role="dialog" id={id} aria-labelledby={`${id}-title`}>
          <h2 id={`${id}-title`} className="mode-explainer-title">
            {t('alerts.title')}
          </h2>
          {active.length === 0 ? (
            <p className="menu-hint">{t('alerts.empty')}</p>
          ) : (
            <ul>
              {active.map(({ alert }) => {
                const Icon = ICON[alert.severity];
                return (
                  <li key={`${alert.id}|${alert.raised_at}`} data-severity={alert.severity}>
                    <Icon size={16} aria-hidden="true" />
                    <span>
                      <span className="alerts-text">{alertText(t, alert)}</span>
                      <span className="alerts-meta">
                        {t(`alert.severity.${alert.severity}`)} · <time>{alert.raised_at}</time>
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
