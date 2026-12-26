import { CircleHelp, Home, LayoutGrid, Minus, Orbit, Plus, RotateCcw, RotateCw, X, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { useLessMotion } from '../a11y/motion';
import type { CameraCommand } from '../camera/nudge';
import type { CameraPose, PresetId } from '../camera/presets';
import type { AppConfig } from '../config';
import { useI18n, type MessageKey } from '../i18n/I18nProvider';
import { useStation } from '../state/StoreProvider';
import { MapCredit } from '../world/WorldCredit';
import { keyAction } from './keys';
import { useHeightVar } from './heightVar';
import { useDismiss } from './Menu';
import { ReportLink } from './ReportLink';
import { setShortcuts, useShortcutsOn } from './shortcuts';
import { activeIncidentView, dockedTrainView, MAIN_VIEWS } from './views';
import { ViewsMenu } from './ViewsMenu';

interface ToolProps {
  icon: LucideIcon;
  label: string;
  shortcut: string;
  onClick(): void;
  pressed?: boolean;
  disabled?: boolean;
  menu?: { open: boolean; controls: string; kind?: 'dialog' };
  buttonRef?: RefObject<HTMLButtonElement | null>;
  className?: string;
}

function Tool({ icon: Icon, label, shortcut, onClick, pressed, disabled, menu, buttonRef, className }: ToolProps) {
  const keysOn = useShortcutsOn();
  return (
    <button
      ref={buttonRef}
      type="button"
      className={className ? `cam-tool ${className}` : 'cam-tool'}
      aria-label={label}
      aria-keyshortcuts={keysOn ? shortcut : undefined}
      aria-pressed={pressed}
      aria-haspopup={menu ? (menu.kind ?? 'menu') : undefined}
      aria-expanded={menu?.open}
      aria-controls={menu?.open ? menu.controls : undefined}
      aria-disabled={disabled || undefined}
      tabIndex={-1}
      onClick={() => !disabled && onClick()}
    >
      <Icon size={18} aria-hidden="true" />
      <span className="cam-tip" aria-hidden="true">
        {label}
        {keysOn ? <kbd>{shortcut}</kbd> : null}
      </span>
    </button>
  );
}

const NOTE_MS = 3000;

const SHORTCUTS: [MessageKey, string[]][] = [
  ['keys.zoom', ['+', '−']],
  ['keys.rotate', ['Q', 'E']],
  ['keys.pan', ['W', 'A', 'S', 'D']],
  ['keys.reset', ['0']],
  ['keys.orbit', ['O']],
  ['keys.views', ['1', '–', '4', 'V']],
  ['camera.cinema', ['C']],
  ['keys.incident', ['I']],
  ['keys.floor', ['Page Up', 'Page Down']],
  ['keys.panel', [']']],
  ['keys.close', ['Esc']],
  ['keys.all', ['?']],
];

/**
 * Camera toolbar (DESIGN "Camera toolbar"): zoom · rotate · reset, orbit, views; tooltips name the key. Owns the
 * global key map (DESIGN "Camera and input") and the "?" help sheet: the guided tour, "Laporkan tampilan ini" and the shortcuts.
 */
export function CameraToolbar({
  config,
  current,
  orbiting,
  command,
  pose,
  onPreset,
  onCinema,
  onTour,
}: {
  config: AppConfig;
  /** The view the camera is on; null after a framed-object flight. */
  current: PresetId | null;
  orbiting: boolean;
  command(c: CameraCommand): void;
  pose(): CameraPose | null;
  onPreset(p: PresetId): void;
  onCinema?: ((linked: boolean) => Promise<boolean>) | undefined;
  onTour(): void;
}) {
  const { t } = useI18n();
  /** The streets round the station are there: their source is named and there is a roundabout to see. */
  const { world } = config;
  const keysOn = useShortcutsOn();
  const incident = useStation((s) => activeIncidentView(s.station?.snapshot ?? null));
  const train = useStation((s) => dockedTrainView(s.station?.snapshot ?? null));
  const [views, setViews] = useState(false);
  const [sheet, setSheet] = useState(false);
  const viewsId = useId();
  const sheetId = useId();
  const viewsRoot = useRef<HTMLDivElement>(null);
  const viewsButton = useRef<HTMLButtonElement>(null);
  const sheetRoot = useRef<HTMLDivElement>(null);
  const sheetButton = useRef<HTMLButtonElement>(null);
  const sheetReturn = useRef<HTMLElement | null>(null);
  const closeViews = useCallback(() => setViews(false), []);
  const closeSheet = useCallback(() => setSheet(false), []);
  useDismiss(views, closeViews, viewsRoot, viewsButton);
  useDismiss(sheet, closeSheet, sheetRoot, sheetButton, sheetReturn);
  const reduced = useLessMotion();
  // Also while it turns: the choice is made beside it.
  useEffect(() => {
    if (reduced && orbiting) command({ type: 'orbit', on: false });
  }, [reduced, orbiting, command]);
  /** Why nothing happened, such as `I` with no incident to show: said for a moment beside the toolbar. */
  const [note, setNote] = useState<MessageKey | null>(null);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);

  const pick = (p: PresetId) => {
    setViews(false);
    viewsButton.current?.focus();
    onPreset(p);
  };

  /** By menu or key; the page that opens with it (`fromLink`) has no way there. */
  const play = (fromLink = false) => {
    if (!onCinema) return;
    if (views) viewsButton.current?.focus();
    setViews(false);
    if (reduced) setNote('camera.cinema.reduced');
    else void onCinema(fromLink).then((came) => (came ? undefined : setNote('camera.cinema.missing')));
  };
  const linked = useRef(config.cinema);
  const playLinked = useEffectEvent(() => {
    if (linked.current) play(true);
    linked.current = false;
  });
  const playable = onCinema !== undefined;
  useEffect(() => {
    if (playable) playLinked();
  }, [playable]);

  const latest = useRef({ command, onPreset, incident, orbiting, reduced, play });
  useEffect(() => {
    latest.current = { command, onPreset, incident, orbiting, reduced, play };
  });

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const a = keyAction(e);
      if (!a || a.type === 'panel' || a.type === 'floor') return;
      const l = latest.current;
      e.preventDefault();
      switch (a.type) {
        case 'reset':
          return l.onPreset('overview');
        case 'view':
          setViews(false);
          return l.onPreset(MAIN_VIEWS[a.n - 1]!.id);
        case 'incident':
          setViews(false);
          return l.incident ? l.onPreset(l.incident) : setNote('camera.to_incident.none');
        case 'orbit-toggle':
          return l.command({ type: 'orbit', on: !l.orbiting });
        case 'cinema':
          return l.play();
        case 'views-menu':
          return setViews((o) => !o);
        case 'shortcuts':
          sheetReturn.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          return setSheet((o) => !o);
        default:
          return l.command(a);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (sheet) sheetRoot.current?.querySelector<HTMLElement>('.shortcut-sheet button')?.focus();
  }, [sheet]);

  // Roving tabindex (WAI-ARIA toolbar): one stop in the tab order, arrows move.
  const bar = useRef<HTMLDivElement>(null);
  useHeightVar(bar, '--toolbar-w', 'width');
  const [focusIndex, setFocusIndex] = useState(0);
  useEffect(() => {
    const tools = Array.from(bar.current?.querySelectorAll<HTMLElement>('.cam-tool') ?? []).filter((el) => el.offsetParent !== null);
    tools.forEach((el, i) => (el.tabIndex = i === Math.min(focusIndex, tools.length - 1) ? 0 : -1));
  });
  const onBarKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!(e.target as HTMLElement).classList.contains('cam-tool')) return;
    const tools = Array.from(bar.current?.querySelectorAll<HTMLElement>('.cam-tool') ?? []).filter((el) => el.offsetParent !== null);
    const i = tools.indexOf(e.target as HTMLElement);
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    const to = step ? (i + step + tools.length) % tools.length : e.key === 'Home' ? 0 : e.key === 'End' ? tools.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    setFocusIndex(to);
    tools[to]?.focus();
  };

  return (
    <div className="camera-toolbar-wrap">
      <div className="camera-toolbar" role="toolbar" aria-label={t('camera.group')} aria-orientation="vertical" ref={bar} onKeyDown={onBarKey}>
        <div className="cam-group cam-fine">
          <Tool icon={Plus} label={t('camera.zoom_in')} shortcut="+" onClick={() => command({ type: 'zoom', dir: 1 })} />
          <Tool icon={Minus} label={t('camera.zoom_out')} shortcut="−" onClick={() => command({ type: 'zoom', dir: -1 })} />
        </div>
        <div className="cam-group cam-fine">
          <Tool icon={RotateCcw} label={t('camera.rotate_left')} shortcut="Q" onClick={() => command({ type: 'rotate', dir: -1 })} />
          <Tool icon={RotateCw} label={t('camera.rotate_right')} shortcut="E" onClick={() => command({ type: 'rotate', dir: 1 })} />
        </div>
        <div className="cam-group">
          <Tool icon={Home} label={t('camera.reset')} shortcut="0" onClick={() => onPreset('overview')} />
          <Tool
            icon={Orbit}
            label={reduced ? t('camera.orbit.reduced') : t('camera.orbit')}
            shortcut="O"
            pressed={orbiting}
            disabled={reduced}
            onClick={() => command({ type: 'orbit', on: !orbiting })}
          />
          <div className="menu-root" ref={viewsRoot}>
            <Tool
              icon={LayoutGrid}
              label={t('camera.views')}
              shortcut="V"
              className="cam-views"
              buttonRef={viewsButton}
              menu={{ open: views, controls: viewsId }}
              onClick={() => setViews((o) => !o)}
            />
            {views ? <ViewsMenu id={viewsId} current={current} incident={incident} train={train} world={world} reduced={reduced} onPick={pick} onCinema={() => play()} /> : null}
          </div>
        </div>
        <div className="cam-group">
          <Tool
            icon={CircleHelp}
            label={t('help.title')}
            shortcut="?"
            buttonRef={sheetButton}
            menu={{ open: sheet, controls: sheetId, kind: 'dialog' }}
            onClick={() => {
              sheetReturn.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
              setSheet((o) => !o);
            }}
          />
        </div>
      </div>
      <p className="cam-note" role="status">
        {note ? t(note) : null}
      </p>
      {sheet ? (
        <div className="menu shortcut-sheet" role="dialog" id={sheetId} ref={sheetRoot} aria-labelledby={`${sheetId}-title`}>
          <div className="shortcut-head">
            <h2 id={`${sheetId}-title`} className="mode-explainer-title">
              {t('help.title')}
            </h2>
            <button type="button" className="sheet-close" aria-label={t('help.close')} onClick={closeSheet}>
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="help-actions">
            <button
              type="button"
              className="btn-small"
              onClick={() => {
                closeSheet();
                // The tour gives the focus back to where it was.
                sheetButton.current?.focus();
                onTour();
              }}
            >
              {t('tour.open')}
            </button>
            <ReportLink config={config} pose={pose} />
          </div>
          <h3>{t('keys.title')}</h3>
          <button type="button" role="switch" className="shortcut-switch" aria-checked={keysOn} aria-describedby={`${sheetId}-single`} onClick={() => setShortcuts(!keysOn)}>
            {t('keys.single')}
            <span className="switch-track" aria-hidden="true" />
          </button>
          <p className="menu-hint" id={`${sheetId}-single`}>
            {t('keys.single.hint')}
          </p>
          <dl className="shortcut-list" data-off={!keysOn}>
            {SHORTCUTS.filter(([label]) => world || label !== 'camera.cinema').map(([label, keys]) => (
              <div key={label}>
                <dt>{t(label)}</dt>
                <dd>
                  {keys.map((k) => (k === '–' ? <span key={k}>–</span> : <kbd key={k} data-char={k.length === 1}>{k}</kbd>))}
                </dd>
              </div>
            ))}
          </dl>
          <p className="menu-hint">{t('keys.mouse')}</p>
          {world ? (
            <p className="menu-hint">
              {reduced ? null : t('world.traffic')} {t('world.source')} <MapCredit />
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
