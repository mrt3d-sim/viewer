import { ChevronRight, CircleCheck, DoorClosed, OctagonX, PanelRightClose, PanelRightOpen, TrainFront, TriangleAlert, WifiOff } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { lessMotion } from '../a11y/motion';
import { alertText } from '../alerts/alertText';
import type { FacilityId, Snapshot, Train } from '../contracts/types';
import { keyAction } from '../hud/keys';
import { useShortcutsOn } from '../hud/shortcuts';
import { StatusBadge } from '../hud/StatusBadge';
import { Figures } from '../i18n/Figures';
import { useI18n } from '../i18n/I18nProvider';
import type { Translate } from '../i18n/message';
import { resolveMsg } from '../i18n/message';
import { facilityMeta, facilityNameMsg } from '../selection/facilities';
import { EMPTY, formatDuration, formatHm, formatPercent } from '../selection/format';
import { HEADER_ICON } from '../selection/Popup';
import { targetKey, type SelectionTarget } from '../selection/selection';
import { useSelection } from '../selection/SelectionProvider';
import { useStation, useStationStore, useStationThrottled } from '../state/StoreProvider';
import { isClosed } from '../state/simTime';
import type { AppConfig } from '../config';
import { useHeightVar } from '../hud/heightVar';
import { PHONE_QUERY, useMedia } from '../hud/useMedia';
import { BottomSheet, initialSnap, SheetPeek, SHEET_KEY, type Snap } from './BottomSheet';
import { CrowdMeter } from './CrowdMeter';
import { FACILITY_ORDER, facilityCounts, kpiBufferFor, kpis, nextDepartures, type Kpis } from './kpis';

type Tab = 'station' | 'trains' | 'facilities' | 'incidents';
const TABS: Tab[] = ['station', 'trains', 'facilities', 'incidents'];
const KEY = 'panel';
const noop = (): void => undefined;
type OnDock = (x: number, y: number) => void;
/** DESIGN "Layout": docked at ≥ 1200 px; narrower it is an overlay drawer, closed by default. */
const DOCK_QUERY = '(min-width: 1200px)';

function initialOpen(): boolean {
  const docked = typeof window.matchMedia !== 'function' || window.matchMedia(DOCK_QUERY).matches;
  if (!docked) return false;
  try {
    return localStorage.getItem(KEY) !== 'collapsed';
  } catch {
    return true;
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage unavailable
  }
}

const storeOpen = (open: boolean): void => store(KEY, open ? 'open' : 'collapsed');

function trainLine(t: Translate, tr: Train): string {
  const parts = [t('panel.track', { track: tr.track }), t(`train.state.${tr.state}`)];
  if (tr.delay_s > 0) parts.push(t('panel.late', { d: formatDuration(tr.delay_s) }));
  return parts.join(' · ');
}

const PANEL_MS = 250;

/**
 * Publishes the width the panel takes from the right edge as `--dock-w` (toasts and the strip keep clear of it) and,
 * when docked and open, half of it to `onDock` so the camera re-centres the scene in the space left of the panel. As
 * a bottom sheet it reports half its height instead (capped: a full sheet hides the scene anyway).
 */
function useDockWidth(ref: RefObject<HTMLElement | null>, expanded: boolean, onDock: OnDock, sheet: boolean): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const docked = typeof window.matchMedia === 'function' ? window.matchMedia(DOCK_QUERY) : null;
    const write = (): void => {
      if (sheet) {
        onDock(0, Math.round(Math.min(el.getBoundingClientRect().height, window.innerHeight * 0.4) / 2));
        return;
      }
      // Its settled place: the offset leaves out the transform it slides in with.
      const w = Math.max(0, window.innerWidth - el.offsetLeft);
      root.style.setProperty('--dock-w', `${w}px`);
      onDock(expanded && (docked?.matches ?? true) ? w / 2 : 0, 0);
    };
    write();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(write) : null;
    ro?.observe(el);
    window.addEventListener('resize', write);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', write);
      root.style.removeProperty('--dock-w');
      onDock(0, 0);
    };
  }, [ref, expanded, onDock, sheet]);
}
/** DESIGN Motion `--dur-highlight`. */
const FLASH_MS = 600;

/**
 * Station panel (DESIGN "Station dock"): tabs Stasiun / Kereta / Fasilitas / Insiden. Replaces the platform popover;
 * its rows are the keyboard path to 3D selection and fly the camera there.
 */
export function StationPanel({
  config,
  onFly,
  onDock = noop,
  onRetry,
}: {
  config: AppConfig;
  onFly(target: SelectionTarget): void;
  onDock?: OnDock;
  onRetry?: (() => void) | undefined;
}) {
  const { t, lang } = useI18n();
  const keysOn = useShortcutsOn();
  // Four updates a second: at 60x replay every delta would re-lay the whole panel beside the canvas.
  const snapshot = useStationThrottled((s) => s.station?.snapshot ?? null, PANEL_MS);
  const alerts = snapshot?.alerts;
  const offline = useStation((s) => s.connection === 'disconnected');
  // Records from mount, collapsed or not, so the KPIs are whole when the panel first opens.
  const buffer = kpiBufferFor(useStationStore());
  /** What came before is on its way: the figures of the last hour wait for it. */
  const waiting = useStation((s) => s.past === 'awaited') && !buffer.past;
  const open = useSelection((s) => s.open);
  const [expanded, setExpanded] = useState(initialOpen);
  const [tab, setTab] = useState<Tab>('station');
  /** The platform whose selection opened a collapsed panel: deselecting it collapses the panel again. */
  const [auto, setAuto] = useState<string | null>(null);
  const id = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const toggle = useRef<HTMLButtonElement>(null);
  const aside = useRef<HTMLElement>(null);
  const phone = useMedia(PHONE_QUERY);
  const [snap, setSnapState] = useState<Snap>(initialSnap);
  const setSnap = (next: Snap) => {
    setSnapState(next);
    setAuto(null);
    store(SHEET_KEY, next);
  };
  /** Docked/drawer: expanded; bottom sheet: anything above peek. */
  const showBody = phone ? snap !== 'peek' : expanded;
  useDockWidth(aside, expanded, onDock, phone);
  useHeightVar(aside, phone ? '--sheet-h' : null);
  const phoneRef = useRef(phone);
  useEffect(() => {
    phoneRef.current = phone;
  });
  /** The two toggles are different buttons: focus moves to the new one when the old one had it. */
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    toggle.current?.focus();
  }, [expanded]);

  const setOpen = (next: boolean) => {
    refocus.current = document.activeElement === toggle.current;
    setAuto(null);
    setExpanded(next);
    storeOpen(next);
  };

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (keyAction(e)?.type !== 'panel') return;
      e.preventDefault();
      if (phoneRef.current) {
        setAuto(null);
        setSnapState((s) => {
          const next = s === 'peek' ? 'half' : 'peek';
          store(SHEET_KEY, next);
          return next;
        });
        return;
      }
      refocus.current = document.activeElement === toggle.current;
      setAuto(null);
      setExpanded((o) => {
        storeOpen(!o);
        return !o;
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A platform has no popover: selecting it shows its row on Stasiun, opening the panel if needed. Trains and
  // facilities keep their popovers, so the tab under them does not jump.
  const newest = open.at(-1);
  const newestKey = newest ? targetKey(newest) : null;
  const [seen, setSeen] = useState(newestKey);
  const selected = new Set(open.map(targetKey));
  /** A selection made in 3D (or elsewhere) whose panel row should scroll into view and flash once. */
  const [reveal, setReveal] = useState<SelectionTarget | null>(null);
  if (newestKey !== seen) {
    setSeen(newestKey);
    setReveal(newest ?? null);
    if (newest?.kind === 'platform') {
      if (phone && snap === 'peek') {
        setSnapState('half');
        setAuto(newestKey);
      } else if (!phone && !expanded) {
        setExpanded(true);
        setAuto(newestKey);
      }
      setTab('station');
    } else if (newest && !rowOnTab(tab, newest, snapshot)) {
      // Trains and facilities have their own lists: show the one that holds the row.
      setTab(newest.kind === 'train' ? 'trains' : 'facilities');
    }
  }
  const body = useRef<HTMLDivElement>(null);
  const revealed = useRef<SelectionTarget | null>(null);
  useEffect(() => {
    if (!reveal || !showBody || revealed.current === reveal) return;
    const el = body.current?.querySelector<HTMLElement>(`[data-target="${CSS.escape(targetKey(reveal))}"]`);
    if (!el) return;
    revealed.current = reveal;
    if (el === document.activeElement) return;
    el.scrollIntoView({ block: 'nearest', behavior: lessMotion() ? 'auto' : 'smooth' });
    el.dataset['flash'] = 'true';
    // Not cleared on re-run: the effect re-runs as soon as `reveal` resets, and the flash must still end.
    setTimeout(() => delete el.dataset['flash'], FLASH_MS);
  }, [reveal, showBody, tab, snapshot]);
  if (auto !== null && !selected.has(auto)) {
    setAuto(null);
    if (phone) setSnapState('peek');
    else setExpanded(false);
  }

  const out = snapshot?.facilities.filter((f) => f.status === 'out_of_service').length ?? 0;
  const activeIncidents = snapshot?.incidents.filter((i) => !i.cleared_at) ?? [];
  const counts: Record<Tab, string | null> = {
    station: null,
    trains: snapshot ? String(snapshot.trains.length) : null,
    facilities: snapshot ? `${snapshot.facilities.length - out}/${snapshot.facilities.length}` : null,
    incidents: snapshot ? String(activeIncidents.length) : null,
  };
  // Worst first: an active incident outranks facility faults; "Normal" only when neither.
  const attention =
    activeIncidents.length > 0
      ? { tone: 'bad' as const, icon: OctagonX, label: t('panel.incidents', { n: activeIncidents.length }) }
      : out > 0
        ? { tone: 'warn' as const, icon: TriangleAlert, label: t('panel.faults', { n: out }) }
        : null;
  const chip = attention ? (
    <StatusBadge tone={attention.tone} icon={attention.icon} label={attention.label} />
  ) : snapshot && isClosed(snapshot) ? (
    <StatusBadge tone="muted" icon={DoorClosed} label={t('closed.title')} />
  ) : (
    <StatusBadge tone="ok" icon={CircleCheck} label={t('panel.normal')} />
  );

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.indexOf(tab);
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const to = step ? (i + step + TABS.length) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    setTab(TABS[to]!);
    tabRefs.current[to]?.focus();
  };

  if (!phone && !expanded) {
    return (
      <aside ref={aside} className="station-panel" data-expanded="false" aria-label={t('panel.label')}>
        <button
          ref={toggle}
          type="button"
          className="panel-tab"
          aria-expanded={false}
          aria-controls={id}
          aria-keyshortcuts={keysOn ? ']' : undefined}
          title={t('panel.expand') + (keysOn ? ' (])' : '')}
          onClick={() => setOpen(true)}
        >
          <PanelRightOpen size={18} aria-hidden="true" />
          <span className="panel-tab-label">{t('panel.tab')}</span>
          {attention ? (
            <span className="panel-tab-warn" data-tone={attention.tone} title={attention.label}>
              <attention.icon size={14} aria-hidden="true" />
              <span className="sr-only">{attention.label}</span>
            </span>
          ) : null}
        </button>
      </aside>
    );
  }

  const row = (target: SelectionTarget) => ({
    'data-target': targetKey(target),
    'aria-pressed': selected.has(targetKey(target)),
    onClick: () => onFly(target),
  });

  const tabs = (
    <div className="panel-tabs" role="tablist" aria-label={t('panel.label')} onKeyDown={onTabKey}>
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
          aria-controls={`${id}-panel`}
          tabIndex={tab === k ? 0 : -1}
          onClick={() => setTab(k)}
        >
          {t(`panel.tab.${k}`)}
          {counts[k] !== null ? (
            <span className="panel-count">
              <span className="sr-only">, </span>
              {counts[k]}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
  const panelBody = (
    <div ref={body} className="panel-body" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${tab}`} tabIndex={0}>
      {offline ? <StaleNotice at={snapshot?.sim_time ?? null} onRetry={onRetry} /> : null}
      {!snapshot ? (
        <Skeleton label={offline ? null : t('panel.loading')} />
      ) : tab === 'station' ? (
        <StationTab s={snapshot} k={kpis(buffer, snapshot)} waiting={waiting} row={row} lang={lang} phone={phone} />
      ) : tab === 'trains' ? (
        <TrainsTab s={snapshot} row={row} />
      ) : tab === 'facilities' ? (
        <FacilitiesTab s={snapshot} row={row} />
      ) : (
        <IncidentsTab s={snapshot} alerts={alerts ?? []} onFly={onFly} />
      )}
    </div>
  );

  if (phone) {
    return (
      <BottomSheet
        ref={aside}
        id={id}
        snap={snap}
        onSnap={setSnap}
        head={
          <SheetPeek config={config} chip={snapshot ? chip : null} s={snapshot} k={snapshot ? kpis(buffer, snapshot) : null} onRetry={onRetry} titleId={`${id}-title`} />
        }
      >
        {tabs}
        {panelBody}
      </BottomSheet>
    );
  }

  return (
    <aside ref={aside} className="station-panel" data-expanded="true" aria-labelledby={`${id}-title`} id={id}>
      <header className="panel-head">
        <div className="panel-heading">
          <h2 id={`${id}-title`} className="panel-title">
            {t('station.bhi')}
          </h2>
          {snapshot ? <p className="panel-daytype">{t(`daytype.${snapshot.clock.day_type}`)}</p> : null}
        </div>
        {snapshot ? chip : null}
        <button
          ref={toggle}
          type="button"
          className="panel-collapse"
          aria-expanded={true}
          aria-controls={id}
          aria-label={t('panel.collapse')}
          aria-keyshortcuts={keysOn ? ']' : undefined}
          title={t('panel.collapse') + (keysOn ? ' (])' : '')}
          onClick={() => setOpen(false)}
        >
          <PanelRightClose size={18} aria-hidden="true" />
        </button>
      </header>
      {tabs}
      {panelBody}
    </aside>
  );
}

/** Whether `tab` lists a row for `target` (Stasiun shows platforms and the next departures). */
function rowOnTab(tab: Tab, target: SelectionTarget, s: Snapshot | null): boolean {
  if (target.kind === 'platform') return tab === 'station';
  if (target.kind === 'facility') return tab === 'facilities';
  return tab === 'trains' || (tab === 'station' && s !== null && nextDepartures(s).some((t) => t.id === target.id));
}

/** DESIGN "Empty / loading / error": what happened, what the viewer does, and "Coba lagi" in place (F14). */
export function StaleNotice({ at, onRetry }: { at: string | null; onRetry?: (() => void) | undefined }) {
  const { t, lang } = useI18n();
  return (
    <div className="panel-stale" role="status">
      <WifiOff size={16} aria-hidden="true" />
      <p>{at ? t('conn.stale', { t: formatHm(at, lang, true) }) : t('conn.none')}</p>
      {onRetry ? (
        <button type="button" className="btn-small" aria-label={t('conn.retry.label')} onClick={onRetry}>
          {t('conn.retry')}
        </button>
      ) : null}
    </div>
  );
}

/** Skeleton rows instead of a spinner; the label names what is loading. */
function Skeleton({ label }: { label: string | null }) {
  return (
    <div className="panel-skeleton" aria-busy="true">
      {label ? <p className="panel-empty">{label}</p> : null}
      {[72, 100, 88, 64].map((w) => (
        <span key={w} className="skeleton-row" style={{ width: `${w}%` }} aria-hidden="true" />
      ))}
    </div>
  );
}

/** Only faults get a tinted chip (owner, 1.4 report): in service is a quiet icon + word. */
function InService() {
  const { t } = useI18n();
  return (
    <span className="in-service">
      <CircleCheck size={14} aria-hidden="true" />
      {t('facility.in_service')}
    </span>
  );
}

type RowProps = (target: SelectionTarget) => { 'data-target': string; 'aria-pressed': boolean; onClick(): void };

function StationTab({ s, k, waiting, row, lang, phone }: { s: Snapshot; k: Kpis; waiting: boolean; row: RowProps; lang: string; phone: boolean }) {
  const { t } = useI18n();
  const next = nextDepartures(s);
  return (
    <>
      <dl className="kpis">
        {/* The sheet's peek row above already carries it (G2). */}
        {phone ? null : (
          <div className="kpi">
            <dt className="kpi-label">{t('kpi.people')}</dt>
            <dd className="kpi-value">
              <Figures text={String(k.people)} />
            </dd>
            <dd className="kpi-note">{t('panel.waiting', { n: k.waiting })}</dd>
          </div>
        )}
        <div className="kpi">
          <dt className="kpi-label">{t('kpi.departures')}</dt>
          <dd className="kpi-value">
            <Figures text={waiting ? EMPTY : String(k.departed)} />
          </dd>
          <dd className="kpi-note">
            {waiting
              ? t('panel.loading')
              : k.partialFrom === null
                ? t('kpi.scheduled', { n: k.scheduled })
                : t('kpi.since', { n: k.scheduled, t: formatHm(k.partialFrom, lang) })}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label" title={t('kpi.on_time.hint')}>
            {t('kpi.on_time')}
          </dt>
          <dd className="kpi-value">
            <Figures text={waiting || k.departed === 0 ? EMPTY : formatPercent(k.onTime / k.departed)} />
          </dd>
          <dd className="kpi-note">{waiting ? t('panel.loading') : t('kpi.on_time.of', { n: k.onTime, of: k.departed })}</dd>
        </div>
      </dl>

      <section className="panel-sect" aria-labelledby="panel-platforms">
        <h3 id="panel-platforms">
          {t('panel.platforms')} <span>{t('panel.platforms.meta')}</span>
        </h3>
        <ul className="panel-rows">
          {[...s.platforms]
            .sort((a, b) => a.track - b.track)
            .map((p) => (
              <li key={p.track}>
                <button type="button" className="panel-row plat-row" {...row({ kind: 'platform', track: p.track })}>
                  <span className="plat-name">
                    <i className="series-swatch" data-track={p.track} aria-hidden="true" />
                    {t('panel.track', { track: p.track })}
                  </span>
                  <span className="plat-waiting">
                    <Figures text={t('panel.waiting', { n: p.waiting })} />
                  </span>
                  <CrowdMeter occupancy={p.occupancy} level={p.crowd_level} />
                  {p.next_departure ? (
                    <span className="plat-next">
                      <Figures text={t('panel.next', { t: formatHm(p.next_departure, lang) })} />
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
        </ul>
      </section>

      <section className="panel-sect" aria-labelledby="panel-next">
        <h3 id="panel-next">{t('panel.next_departures')}</h3>
        {isClosed(s) ? (
          <p className="panel-empty">
            <b>{t('closed.title')}</b> {t('closed.hint')}
          </p>
        ) : next.length === 0 ? (
          <p className="panel-empty">{t('panel.next.none')}</p>
        ) : (
          <ul className="panel-rows">
            {next.map((tr) => (
              <li key={tr.id}>
                <button type="button" className="panel-row next-row" {...row({ kind: 'train', id: tr.id })}>
                  <b className="num">{tr.id}</b>
                  <span>{trainLine(t, tr)}</span>
                  <span className="num">{formatHm(tr.scheduled_departure, lang, true)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="panel-sect" aria-labelledby="panel-facilities">
        <h3 id="panel-facilities">
          {t('panel.facilities')} <span>{t('panel.facilities.meta')}</span>
        </h3>
        <ul className="fac-summary">
          {facilityCounts(s).map((c) => {
            const Icon = HEADER_ICON[c.type];
            const down = c.total - c.inService;
            return (
              <li key={c.type}>
                <Icon size={16} aria-hidden="true" />
                <span>{t(`facility.type.${c.type}`)}</span>
                <span className="num fac-count">
                  {c.inService}/{c.total}
                </span>
                {down > 0 ? (
                  <StatusBadge tone="bad" icon={OctagonX} label={t('panel.down', { n: down })} />
                ) : (
                  <InService />
                )}
              </li>
            );
          })}
        </ul>
      </section>

    </>
  );
}

function TrainsTab({ s, row }: { s: Snapshot; row: RowProps }) {
  const { t } = useI18n();
  const trains = [...s.trains].sort((a, b) => a.scheduled_departure.localeCompare(b.scheduled_departure));
  if (trains.length === 0) return <p className="panel-empty">{t(isClosed(s) ? 'closed.title' : 'panel.trains.none')}</p>;
  return (
    <ul className="panel-rows">
      {trains.map((tr) => (
        <li key={tr.id}>
          <button type="button" className="panel-row train-row" {...row({ kind: 'train', id: tr.id })}>
            <TrainFront size={16} aria-hidden="true" />
            <b className="num">{tr.id}</b>
            <span className="train-line">{trainLine(t, tr)}</span>
            <span className="train-load">
              <Figures text={t('panel.load', { p: formatPercent(tr.load) })} />
            </span>
            <ChevronRight size={16} aria-hidden="true" className="row-go" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function FacilitiesTab({ s, row }: { s: Snapshot; row: RowProps }) {
  const { t } = useI18n();
  return (
    <>
      {FACILITY_ORDER.map((type) => {
        const of = s.facilities.filter((f) => facilityMeta(f.id)?.type === type);
        if (of.length === 0) return null;
        const Icon = HEADER_ICON[type];
        return (
          <section key={type} className="panel-sect" aria-labelledby={`fac-${type}`}>
            <h3 id={`fac-${type}`}>
              <span className="fac-type">
                <Icon size={16} aria-hidden="true" />
                {t(`facility.type.${type}`)}
              </span>
              <span className="num">
                {of.filter((f) => f.status === 'in_service').length}/{of.length}
              </span>
            </h3>
            <ul className="panel-rows">
              {of.map((f) => (
                <li key={f.id}>
                  <button type="button" className="panel-row fac-row" {...row({ kind: 'facility', id: f.id as FacilityId })}>
                    <span>{resolveMsg(t, facilityNameMsg(f.id))}</span>
                    {f.status === 'out_of_service' ? (
                      <StatusBadge tone="bad" icon={OctagonX} label={t('facility.out_of_service')} />
                    ) : (
                      <InService />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

function IncidentsTab({ s, alerts, onFly }: { s: Snapshot; alerts: Snapshot['alerts']; onFly(t: SelectionTarget): void }) {
  const { t, lang } = useI18n();
  const active = s.incidents.filter((i) => !i.cleared_at);
  if (active.length === 0) return <p className="panel-empty">{t('panel.incidents.none')}</p>;
  return (
    <ul className="panel-rows">
      {active.map((i) => {
        const alert = alerts.find((a) => a.incident_id === i.id);
        const target: SelectionTarget | null = i.facility_id
          ? { kind: 'facility', id: i.facility_id }
          : i.train_id
            ? { kind: 'train', id: i.train_id }
            : null;
        return (
          <li key={i.id} className="incident-row" data-severity={alert?.severity ?? 'warning'}>
            <OctagonX size={16} aria-hidden="true" />
            <span>
              <span className="incident-text">{alert ? alertText(t, alert) : t(`incident.type.${i.type}`)}</span>
              <span className="incident-meta">
                {alert ? `${t(`alert.severity.${alert.severity}`)} · ` : ''}
                {t('panel.since_sim', { t: formatHm(i.started_at, lang, true) })}
              </span>
            </span>
            {target ? (
              <button type="button" className="btn-small" onClick={() => onFly(target)}>
                {t('panel.show')}
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
