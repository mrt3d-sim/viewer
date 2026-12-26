import { ChevronDown, ChevronUp } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { Platform, Track } from '../contracts/types';
import { StatusBadge } from '../hud/StatusBadge';
import { useHeightVar } from '../hud/heightVar';
import { useI18n } from '../i18n/I18nProvider';
import { resolveMsg, type Translate } from '../i18n/message';
import { facilityNameMsg } from '../selection/facilities';
import { formatHm } from '../selection/format';
import { ROW_ICON } from '../selection/Popup';
import { CROWD_STATUS } from '../selection/popupModels';
import { useStation, useStationStore, useStationThrottled } from '../state/StoreProvider';
import { isClosed } from '../state/simTime';
import { formatHeadway, occupancyBufferFor, placeLabels, stripModel, type StripIncident, type StripModel } from './occupancy';

const KEY = 'strip';
const TRACKS: Track[] = [1, 2];
/** Redrawn per sim tick at most four times a second (DESIGN perf rule: never per frame). */
const STRIP_MS = 250;
const AXIS_H = 15;
const GRID_S = 5 * 60;
/** Widths of the 12 px labels per character, figures (one width) and words: `shortcut: estimated, measure the text if a label font changes`. */
const CHAR_W = 6.9;
const CHAR_W_TEXT = 6.6;
/** A train id sits inside its block when this much is left around it. */
const LABEL_PAD = 4;
const labelW = (text: string): number => text.length * CHAR_W + 2 * LABEL_PAD;

function initialOpen(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'collapsed';
  } catch {
    return true;
  }
}

function incidentLabel(t: Translate, i: StripIncident): string {
  if (i.facility) return resolveMsg(t, facilityNameMsg(i.facility));
  return i.train ? t('strip.incident.train', { train: i.train }) : t('panel.tab.incidents');
}

/** Width and height of an element, followed on resize; the SVG is drawn in real pixels so text never scales. */
function useSize(ref: RefObject<HTMLElement | null>, mounted: boolean): { w: number; h: number } {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      setSize((s) => (s.w === Math.round(r.width) && s.h === Math.round(r.height) ? s : { w: Math.round(r.width), h: Math.round(r.height) }));
    };
    read();
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, mounted]);
  return size;
}

function Graph({ m, w, h, compact }: { m: StripModel; w: number; h: number; compact: boolean }) {
  const { t, lang } = useI18n();
  const top = compact ? 16 : 15;
  const rowH = (h - top - AXIS_H) / 2;
  const x = (s: number) => ((s - m.from) / (m.to - m.from)) * w;
  const y = (track: Track) => top + (track - 1) * rowH;
  const block = rowH * 0.7;
  const out: ReactNode[] = [];

  /** On a phone two times five minutes apart would touch: every other line keeps its time. */
  const labelS = x(m.from + GRID_S) < labelW('00.00') ? 2 * GRID_S : GRID_S;
  for (let g = Math.ceil(m.from / GRID_S) * GRID_S; g <= m.to; g += GRID_S) {
    out.push(<line key={`g${g}`} className="g-grid" x1={x(g)} x2={x(g)} y1={top - 4} y2={h - AXIS_H} />);
    const label = formatHm(g, lang);
    const half = (label.length * CHAR_W) / 2;
    // A label the plot edge would cut is left out (G4); its grid line stays.
    if (g % labelS !== 0 || x(g) < half || x(g) + half > w) continue;
    out.push(
      <text key={`a${g}`} className="g-axis" x={x(g)} y={h - 4} textAnchor="middle">
        {label}
      </text>,
    );
  }
  out.push(<line key="row" className="g-grid" x1={0} x2={w} y1={top + rowH} y2={top + rowH} />);
  out.push(<line key="base" className="g-grid" x1={0} x2={w} y1={h - AXIS_H} y2={h - AXIS_H} />);

  // Without trains the reason stands there instead.
  if (m.closed && m.runs.length > 0) {
    const [from, to] = m.closed.map(x) as [number, number];
    const label = t('closed.title');
    out.push(<rect key="closed" className="g-closed" x={from} y={top} width={to - from} height={2 * rowH} />);
    if (to - from > label.length * CHAR_W_TEXT + 2 * LABEL_PAD) {
      out.push(
        <text key="closedl" className="g-closed-lbl" x={(from + to) / 2} y={top + rowH + 4} textAnchor="middle">
          {label}
        </text>,
      );
    }
  }

  for (const r of m.runs) {
    const Y = y(r.track) + (rowH - block) / 2;
    const sx = x(r.schedArr);
    const actEnd = r.actDep ?? m.now;
    // The dashed timetable block shows only where it differs from the actual one (it would outline it otherwise).
    const onPlan = r.actArr === r.schedArr && (r.actDep === null ? m.now <= r.schedDep : r.actDep === r.schedDep);
    if (!onPlan) out.push(<rect key={`s${r.key}`} className="g-sched" x={sx} y={Y} width={Math.max(2, x(r.schedDep) - sx)} height={block} rx={2} />);
    if (r.actArr !== null) {
      const ax = x(r.actArr);
      const aw = Math.max(2, x(actEnd) - ax);
      out.push(<rect key={`a${r.key}`} className="g-run" data-track={r.track} x={ax} y={Y} width={aw} height={block} rx={2} />);
      if (r.actArr > r.schedArr) out.push(<rect key={`l${r.key}`} className="g-late" x={sx} y={Y + block + 1} width={ax - sx} height={2} />);
      if (r.actDep !== null && r.actDep > r.schedDep) {
        out.push(<rect key={`d${r.key}`} className="g-late" x={x(r.schedDep)} y={Y + block + 1} width={x(r.actDep) - x(r.schedDep)} height={2} />);
      }
      const lx = Math.max(ax, 0);
      if (x(actEnd) - lx > labelW(r.train)) {
        out.push(
          <text key={`i${r.key}`} className="g-id" x={lx + LABEL_PAD} y={Y + block / 2 + 4}>
            {r.train}
          </text>,
        );
      }
    } else if (x(r.schedDep) - Math.max(sx, 0) > labelW(r.train)) {
      out.push(
        <text key={`i${r.key}`} className="g-id-sched" x={Math.max(sx, 0) + LABEL_PAD} y={Y + block / 2 + 4}>
          {r.train}
        </text>,
      );
    }
  }

  const nx = x(m.now);
  const nowLabel = formatHm(m.now, lang);
  const incidents = m.incidents.map((i) => ({ i, label: incidentLabel(t, i) }));
  const places = placeLabels({
    width: w,
    now: { x: nx, w: nowLabel.length * CHAR_W },
    incidents: incidents.map(({ i, label }) => ({ x: x(i.at), w: label.length * CHAR_W_TEXT })),
    headways: m.headways.map((hw) => ({ x: x(hw.at), w: formatHeadway(hw.s).length * CHAR_W })),
  });
  if (!compact) {
    m.headways.forEach((hw, n) => {
      if (!places.headways[n]) return;
      out.push(
        <text key={`h${hw.at}`} className="g-head" x={x(hw.at)} y={top - 6} textAnchor="middle">
          {formatHeadway(hw.s)}
        </text>,
      );
    });
  }

  incidents.forEach(({ i, label }, n) => {
    const ix = x(i.at);
    const from = places.incidents[n] ?? null;
    out.push(<line key={`n${i.id}`} className="g-inc" x1={ix} x2={ix} y1={top - 4} y2={h - AXIS_H} />);
    if (!compact && from !== null) {
      out.push(
        <text key={`nl${i.id}`} className="g-inc-lbl" x={from < ix ? ix - 4 : from} y={top - 6} textAnchor={from < ix ? 'end' : 'start'}>
          {label}
        </text>,
      );
    }
  });

  out.push(<line key="now" className="g-now" x1={nx} x2={nx} y1={top - 6} y2={h - AXIS_H} />);
  out.push(
    <text key="nowl" className="g-now-lbl" x={nx + 4} y={top - 6}>
      {nowLabel}
    </text>,
  );

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" focusable="false">
      {out}
    </svg>
  );
}

/** The same rows as text for screen readers (DESIGN "Track-occupancy graph": a visually hidden table). */
function RowsTable({ m }: { m: StripModel }) {
  const { t, lang } = useI18n();
  const at = (s: number | null) => (s === null ? '—' : formatHm(s, lang, true));
  return (
    <table>
      <caption>{t('strip.table.caption')}</caption>
      <thead>
        <tr>
          <th scope="col">{t('strip.col.train')}</th>
          <th scope="col">{t('strip.col.track')}</th>
          <th scope="col">{t('strip.col.sched_arr')}</th>
          <th scope="col">{t('strip.col.act_arr')}</th>
          <th scope="col">{t('strip.col.sched_dep')}</th>
          <th scope="col">{t('strip.col.act_dep')}</th>
        </tr>
      </thead>
      <tbody>
        {m.runs.map((r) => (
          <tr key={r.key}>
            <th scope="row">{r.train}</th>
            <td>{r.track}</td>
            <td>{at(r.schedArr)}</td>
            <td>{at(r.actArr)}</td>
            <td>{at(r.schedDep)}</td>
            <td>{at(r.actDep)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RowLabel({ track, platform, compact }: { track: Track; platform: Platform | undefined; compact: boolean }) {
  const { t } = useI18n();
  return (
    <div className="strip-row">
      <span className="strip-track">
        <i className="series-swatch" data-track={track} aria-hidden="true" />
        {t('panel.track', { track })}
      </span>
      {/* Always-visible crowd level per platform, icon + word (decision 74, NFR-22). */}
      {platform && !compact ? (
        <StatusBadge tone={CROWD_STATUS[platform.crowd_level]} icon={ROW_ICON[`crowd-${platform.crowd_level}`]} label={t(`crowd.${platform.crowd_level}`)} />
      ) : null}
    </div>
  );
}

/**
 * Track-occupancy strip (DESIGN direction B signature): Jalur 1 / Jalur 2 against sim time, actual blocks over dashed
 * timetable blocks, lateness ticks, headways, incident onsets and a now line. `compact` is the bottom-sheet row.
 */
export function OccupancyStrip({ compact = false }: { compact?: boolean }) {
  const { t, lang } = useI18n();
  const snapshot = useStationThrottled((s) => s.station?.snapshot ?? null, STRIP_MS);
  const buffer = occupancyBufferFor(useStationStore());
  const [open, setOpen] = useState(initialOpen);
  const id = useId();
  const root = useRef<HTMLElement>(null);
  const plot = useRef<HTMLDivElement>(null);
  const shown = compact || open;
  const { w, h } = useSize(plot, shown);
  useHeightVar(root, compact ? null : '--strip-h');
  // Never half a chart: what came before is on its way.
  const waiting = useStation((s) => s.past === 'awaited') && !buffer.past;
  const m = snapshot && !waiting ? stripModel(buffer, snapshot) : null;
  const offline = useStation((s) => s.connection === 'disconnected');
  /** Why the rows are empty (G3); null once there is a train to draw. */
  const reason = !snapshot || !m
    ? t(offline && !snapshot ? 'conn.none' : 'panel.loading')
    : m.runs.length > 0
      ? null
      : offline
        ? t('conn.stale', { t: formatHm(snapshot.sim_time, lang, true) })
        : t(isClosed(snapshot) ? 'closed.title' : 'strip.empty');
  const toggle = () =>
    setOpen((o) => {
      try {
        localStorage.setItem(KEY, o ? 'collapsed' : 'open');
      } catch {
        // storage unavailable
      }
      return !o;
    });

  return (
    <section ref={root} className="occupancy-strip" data-compact={compact} data-open={shown} aria-labelledby={`${id}-title`}>
      <header className="strip-head">
        <h2 id={`${id}-title`}>{t('strip.title')}</h2>
        {!compact && open ? (
          <ul className="strip-legend" aria-label={t('strip.legend')}>
            <li>
              <i className="lg-sched" aria-hidden="true" />
              {t('strip.legend.sched')}
            </li>
            <li>
              <i className="lg-late" aria-hidden="true" />
              {t('strip.legend.late')}
            </li>
            <li>
              <i className="lg-inc" aria-hidden="true" />
              {t('strip.legend.incident')}
            </li>
          </ul>
        ) : null}
        {!compact && open ? (
          <p className="strip-note" title={t('strip.dwell')}>
            {t('strip.note')}
          </p>
        ) : null}
        {!compact ? (
          <button
            type="button"
            className="strip-toggle"
            aria-expanded={open}
            aria-controls={`${id}-body`}
            aria-label={open ? t('strip.collapse') : t('strip.expand')}
            title={open ? t('strip.collapse') : t('strip.expand')}
            onClick={toggle}
          >
            {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}
          </button>
        ) : null}
      </header>
      {shown ? (
        <div className="strip-body" id={`${id}-body`}>
          <div className="strip-rows">
            {TRACKS.map((tr) => (
              <RowLabel key={tr} track={tr} platform={snapshot?.platforms.find((p) => p.track === tr)} compact={compact} />
            ))}
          </div>
          <div
            ref={plot}
            className="strip-plot"
            role="img"
            aria-label={
              reason ?? (m ? t('strip.label', { from: formatHm(m.from, lang), to: formatHm(m.to, lang), n: m.runs.length }) : undefined)
            }
          >
            {m && w > 0 && h > 0 ? <Graph m={m} w={w} h={h} compact={compact} /> : null}
            {reason ? <p className="strip-empty">{reason}</p> : null}
          </div>
          {m ? (
            <div className="sr-only">
              <RowsTable m={m} />
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
