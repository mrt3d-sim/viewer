import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref } from 'react';
import type { Snapshot } from '../contracts/types';
import type { AppConfig } from '../config';
import { ModeChip } from '../hud/ModeChip';
import { StatusBadge } from '../hud/StatusBadge';
import { useI18n } from '../i18n/I18nProvider';
import { formatPercent } from '../selection/format';
import { ROW_ICON } from '../selection/Popup';
import { CROWD_STATUS } from '../selection/popupModels';
import { OccupancyStrip } from '../strip/OccupancyStrip';
import type { Kpis } from './kpis';

export type Snap = 'peek' | 'half' | 'full';
export const SHEET_KEY = 'sheet';
const UP: Record<Snap, Snap> = { peek: 'half', half: 'full', full: 'full' };
const DOWN: Record<Snap, Snap> = { peek: 'peek', half: 'peek', full: 'half' };
/** The handle cycles peek → half → full → peek. */
const NEXT: Record<Snap, Snap> = { peek: 'half', half: 'full', full: 'peek' };
const LABEL = { peek: 'sheet.to.peek', half: 'sheet.to.half', full: 'sheet.to.full' } as const;
/** A drag on the handle shorter than this is a tap. */
const DRAG_PX = 30;
const FOCUSABLE = 'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export function initialSnap(): Snap {
  try {
    const v = localStorage.getItem(SHEET_KEY);
    return v === 'half' || v === 'full' ? v : 'peek';
  } catch {
    return 'peek';
  }
}

/**
 * Mobile bottom sheet (DESIGN "Mobile bottom sheet", < 600 px): snap points peek / half / full, a drag handle that is
 * also a button for keyboards, focus kept inside only at full (Esc returns to half); the 3D stays usable above it.
 */
export function BottomSheet({
  ref,
  id,
  snap,
  onSnap,
  head,
  children,
}: {
  ref: Ref<HTMLElement>;
  id: string;
  snap: Snap;
  onSnap(s: Snap): void;
  head: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const drag = useRef<{ y: number; moved: boolean } | null>(null);

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    drag.current = { y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const dy = e.clientY - d.y;
    if (Math.abs(dy) < DRAG_PX) return;
    d.moved = true;
    onSnap(dy < 0 ? UP[snap] : DOWN[snap]);
  };
  const onClick = () => {
    const moved = drag.current?.moved ?? false;
    drag.current = null;
    if (!moved) onSnap(NEXT[snap]);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (snap !== 'full') return;
    if (e.key === 'Escape') {
      // An open menu or dialog inside the sheet takes Esc first.
      if ((e.target as HTMLElement).closest('[role=dialog], [role=menu]')) return;
      e.stopPropagation();
      onSnap('half');
      return;
    }
    if (e.key !== 'Tab') return;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
    const first = items[0];
    const last = items.at(-1);
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <aside ref={ref} id={id} className="station-panel bottom-sheet" data-snap={snap} aria-labelledby={`${id}-title`} onKeyDown={onKeyDown}>
      <button
        type="button"
        className="sheet-handle"
        aria-expanded={snap !== 'peek'}
        aria-controls={`${id}-more`}
        aria-label={t(LABEL[NEXT[snap]])}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onClick={onClick}
      >
        <span className="sheet-grip" aria-hidden="true" />
      </button>
      {head}
      <div className="sheet-more" id={`${id}-more`} hidden={snap === 'peek'}>
        {snap === 'peek' ? null : children}
      </div>
    </aside>
  );
}

/** Peek row: station, state chip, mode chip (live/recording visible without a menu, F4), 3 KPIs, compact strip. */
export function SheetPeek({
  config,
  chip,
  s,
  k,
  onRetry,
  titleId,
}: {
  config: AppConfig;
  chip: ReactNode;
  s: Snapshot | null;
  k: Kpis | null;
  onRetry?: (() => void) | undefined;
  titleId: string;
}) {
  const { t, lang } = useI18n();
  const platforms = [...(s?.platforms ?? [])].sort((a, b) => a.track - b.track);
  return (
    <div className="sheet-peek">
      <div className="sheet-title-row">
        <div className="panel-heading">
          <h2 id={titleId} className="panel-title" title={t('station.bhi')}>
            {t('station.bhi.short')}
          </h2>
          {s ? <p className="panel-daytype">{t(`daytype.${s.clock.day_type}`)}</p> : null}
        </div>
        {chip}
        <ModeChip config={config} onRetry={onRetry} />
      </div>
      {s && k ? (
        <dl className="kpis sheet-kpis">
          <div className="kpi">
            <dt className="kpi-label">{t('kpi.waiting')}</dt>
            <dd className="kpi-value num">{k.waiting.toLocaleString(lang === 'id' ? 'id-ID' : 'en-GB')}</dd>
            <dd className="kpi-note" data-tone={k.waitingDelta !== null && k.waitingDelta > 0 ? 'warn' : undefined}>
              {k.waitingDelta === null ? '—' : t('kpi.delta', { sign: k.waitingDelta > 0 ? '▲' : k.waitingDelta < 0 ? '▼' : '=', n: Math.abs(k.waitingDelta) })}
            </dd>
          </div>
          {platforms.map((p) => (
            <div className="kpi" key={p.track}>
              <dt className="kpi-label">
                <i className="series-swatch" data-track={p.track} aria-hidden="true" /> {t('panel.track', { track: p.track })}
              </dt>
              <dd className="kpi-value num">{formatPercent(p.occupancy)}</dd>
              <dd>
                <StatusBadge tone={CROWD_STATUS[p.crowd_level]} icon={ROW_ICON[`crowd-${p.crowd_level}`]} label={t(`crowd.${p.crowd_level}`)} />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      <OccupancyStrip compact />
    </div>
  );
}
