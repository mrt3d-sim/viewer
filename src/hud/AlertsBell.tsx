import { Bell, CircleCheck, Info, OctagonAlert, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { alertText } from '../alerts/alertText';
import { alertTarget } from '../alerts/target';
import type { Severity } from '../contracts/types';
import { useI18n } from '../i18n/I18nProvider';
import { formatHm } from '../selection/format';
import type { SelectionTarget } from '../selection/selection';
import type { LoggedAlert } from '../state/reducer';
import { useStation } from '../state/StoreProvider';
import { useDismiss } from './Menu';

const ICON: Record<Severity, LucideIcon> = { info: Info, warning: TriangleAlert, critical: OctagonAlert };
const NONE: readonly LoggedAlert[] = [];
type Tab = 'active' | 'all';
const TABS: Tab[] = ['active', 'all'];
const TAB_LABEL = { active: 'alerts.tab.active', all: 'alerts.tab.all' } as const;

/**
 * Alerts center (DESIGN "Alerts center"): the bell with the active count opens Aktif / Semua, newest first; resolved
 * alerts stay in Semua, muted, with "Selesai"; "Lihat di 3D" selects the subject and flies the camera there.
 */
export function AlertsBell({ onFly }: { onFly?: ((target: SelectionTarget) => void) | undefined }) {
  const { t, lang } = useI18n();
  const log = useStation((s) => s.station?.alertLog) ?? NONE;
  const active = log.filter((l) => !l.cleared);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('active');
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const close = () => setOpen(false);
  useDismiss(open, close, root, button);
  const rows = tab === 'active' ? active : log;
  const counts: Record<Tab, number> = { active: active.length, all: log.length };

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const to = (TABS.indexOf(tab) + step + TABS.length) % TABS.length;
    setTab(TABS[to]!);
    tabRefs.current[to]?.focus();
  };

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
        <div className="menu alerts-center" role="dialog" id={id} aria-labelledby={`${id}-title`}>
          <div className="alerts-head">
            <h2 id={`${id}-title`} className="mode-explainer-title">
              {t('alerts.title')}
            </h2>
            <button type="button" className="sheet-close" aria-label={t('alerts.close')} onClick={() => {
              setOpen(false);
              button.current?.focus();
            }}>
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="alerts-tabs" role="tablist" aria-label={t('alerts.title')} onKeyDown={onTabKey}>
            {TABS.map((k, i) => (
              <button
                key={k}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`${id}-tab-${k}`}
                aria-selected={tab === k}
                aria-controls={`${id}-list`}
                tabIndex={tab === k ? 0 : -1}
                onClick={() => setTab(k)}
              >
                {t(TAB_LABEL[k])}
                <span className="panel-count">
                  <span className="sr-only">, </span>
                  {counts[k]}
                </span>
              </button>
            ))}
          </div>
          <div className="alerts-scroll" role="tabpanel" id={`${id}-list`} aria-labelledby={`${id}-tab-${tab}`}>
            {rows.length === 0 ? (
              <p className="menu-hint">{t(tab === 'active' ? 'alerts.empty' : 'alerts.empty.all')}</p>
            ) : (
              <ul className="alerts-rows">
                {rows.map(({ alert, cleared }) => {
                  const Icon = cleared ? CircleCheck : ICON[alert.severity];
                  const text = alertText(t, alert);
                  const target = alertTarget(alert);
                  return (
                    <li key={`${alert.id}|${alert.raised_at}`} data-severity={alert.severity} data-cleared={cleared}>
                      <Icon size={16} aria-hidden="true" />
                      <span className="alerts-main">
                        <span className="alerts-text">{text}</span>
                        <span className="alerts-meta">
                          {t('alerts.meta', { severity: t(`alert.severity.${alert.severity}`), t: formatHm(alert.raised_at, lang, true) })}
                          {cleared ? (
                            <>
                              <br />
                              {t('alerts.resolved', { t: formatHm(alert.cleared_at ?? alert.raised_at, lang, true) })}
                            </>
                          ) : null}
                        </span>
                      </span>
                      {target && onFly ? (
                        <button
                          type="button"
                          className="btn-small"
                          aria-label={t('alerts.show3d.label', { alert: text })}
                          onClick={() => {
                            setOpen(false);
                            button.current?.focus();
                            onFly(target);
                          }}
                        >
                          {t('alerts.show3d')}
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
