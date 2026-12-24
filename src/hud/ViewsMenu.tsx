import { OctagonX, Square, SquareCheck } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { PresetId } from '../camera/presets';
import { useI18n } from '../i18n/I18nProvider';
import { useShortcutsOn } from './shortcuts';
import { buildingNames, otherNames } from './stored';
import { ENTRANCE_VIEWS, INSIDE_VIEWS, MAIN_VIEWS, STREET_VIEWS, WORLD_VIEW } from './views';

const INCIDENT_KEY = 'I';
const CINEMA_KEY = 'C';

function NamesItem({ choice, label }: { choice: typeof buildingNames; label: string }) {
  const on = choice.use();
  return (
    <div
      role="menuitemcheckbox"
      aria-checked={on}
      tabIndex={-1}
      className="menu-item views-item views-names"
      onClick={() => choice.set(!on)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          choice.set(!on);
        }
      }}
    >
      <span>{label}</span>
      {on ? <SquareCheck size={16} aria-hidden="true" /> : <Square size={16} aria-hidden="true" />}
    </div>
  );
}

/**
 * Grouped views menu (DESIGN "Views menu"): Utama 1–4, Pintu masuk A–F, Detail with "Dalam kereta" and "Putar sinematik", "Ke insiden aktif".
 * All items are one arrow-key ring in reading order; the current view is checked and choosing it again flies back to it.
 */
export function ViewsMenu({
  id,
  current,
  incident,
  train,
  world,
  reduced,
  onPick,
  onCinema,
}: {
  id: string;
  current: PresetId | null;
  incident: PresetId | null;
  /** "Dalam kereta" for the docked train's track; null when no train stands with its doors open. */
  train: PresetId | null;
  /** With the streets round the station there is a roundabout to see. */
  world: boolean;
  /** Less motion: the cinematic shot is off, and choosing it says so. */
  reduced: boolean;
  onPick(view: PresetId): void;
  onCinema(): void;
}) {
  const { t } = useI18n();
  const keysOn = useShortcutsOn();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const items = root.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])');
    const checked = root.current?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]');
    (checked ?? items?.[0])?.focus();
  }, []);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(root.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    const n = items.length;
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    const to = step ? (i + step + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (to >= 0) {
      e.preventDefault();
      items[to]?.focus();
    }
  };

  const item = (view: PresetId, label: string, className = 'menu-item views-item', shortcut?: string, disabled = false) => (
    <div
      key={view + label}
      role="menuitemradio"
      data-view={view}
      aria-checked={view === current && !disabled}
      aria-disabled={disabled || undefined}
      aria-keyshortcuts={keysOn ? shortcut : undefined}
      tabIndex={-1}
      className={className}
      onClick={() => !disabled && onPick(view)}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !disabled) {
          e.preventDefault();
          onPick(view);
        }
      }}
    >
      <span>{label}</span>
      {shortcut && keysOn ? <kbd aria-hidden="true">{shortcut}</kbd> : null}
    </div>
  );

  return (
    <div className="menu views-menu" role="menu" id={id} aria-label={t('camera.views')} ref={root} onKeyDown={onKey}>
      <h3 className="views-heading" aria-hidden="true">
        {t('camera.group.main')}
      </h3>
      <div role="group" aria-label={t('camera.group.main')} className="views-grid">
        {MAIN_VIEWS.map((v, i) => item(v.id, t(v.label), undefined, String(i + 1)))}
      </div>
      <hr />
      <h3 className="views-heading" aria-hidden="true">
        {t('camera.group.entrances')}
      </h3>
      <div role="group" aria-label={t('camera.group.entrances')} className="views-letters">
        {ENTRANCE_VIEWS.map((v) => (
          <span key={v.id} className="views-letter-wrap" title={t('camera.ent', { letter: v.letter })}>
            {item(v.id, v.letter, 'views-letter')}
          </span>
        ))}
      </div>
      <hr />
      <h3 className="views-heading" aria-hidden="true">
        {t('camera.group.detail')}
      </h3>
      <div role="group" aria-label={t('camera.group.detail')} className="views-grid">
        {INSIDE_VIEWS.map((v) => item(v.id, t(v.label)))}
        {item(train ?? 'train-1', t('camera.train'), undefined, undefined, train === null)}
        {STREET_VIEWS.map((v) => item(v.id, t(v.label)))}
        {world ? (
          <>
            {item(WORLD_VIEW.id, t(WORLD_VIEW.label))}
            <div
              role="menuitem"
              aria-disabled={reduced || undefined}
              aria-keyshortcuts={keysOn ? CINEMA_KEY : undefined}
              tabIndex={-1}
              className="menu-item views-item views-cinema"
              title={reduced ? t('camera.cinema.reduced') : undefined}
              onClick={onCinema}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onCinema();
                }
              }}
            >
              <span>{t('camera.cinema')}</span>
              {keysOn ? <kbd aria-hidden="true">{CINEMA_KEY}</kbd> : null}
            </div>
            <NamesItem choice={buildingNames} label={t('world.names')} />
            <NamesItem choice={otherNames} label={t('world.names.others')} />
          </>
        ) : null}
      </div>
      {train === null ? <p className="menu-hint views-hint">{t('camera.train.none')}</p> : null}
      <hr />
      <div
        role="menuitem"
        aria-disabled={incident === null || undefined}
        aria-keyshortcuts={keysOn ? INCIDENT_KEY : undefined}
        tabIndex={-1}
        className="menu-item views-item views-incident"
        data-active={incident !== null}
        title={incident === null ? t('camera.to_incident.none') : undefined}
        onClick={() => incident && onPick(incident)}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && incident) {
            e.preventDefault();
            onPick(incident);
          }
        }}
      >
        <span className="views-incident-label">
          <OctagonX size={16} aria-hidden="true" />
          {t('camera.to_incident')}
        </span>
        {keysOn ? <kbd aria-hidden="true">{INCIDENT_KEY}</kbd> : null}
      </div>
      {incident === null ? <p className="menu-hint views-hint">{t('camera.to_incident.none')}</p> : null}
    </div>
  );
}
