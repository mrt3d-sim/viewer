import { Check, OctagonX } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { outageKey, parseOutageKey } from '../alerts/outages';
import { useI18n } from '../i18n/I18nProvider';
import { floorBeside, FLOORS, floorsOf, getFloor, useFloor, type Floor } from '../scene/floors';
import { useStation } from '../state/StoreProvider';
import { useHeightVar } from './heightVar';
import { keyAction } from './keys';

/**
 * Floor switch (DESIGN "Floor switch", VIEW-21): the station's floors as on a building's floor map. It marks the floor in view,
 * also when the camera got there another way, and which other floor has something out of service.
 */
export function FloorSwitch({ onFloor }: { onFloor(floor: Floor): void }) {
  const { t } = useI18n();
  const floor = useFloor();
  const outages = useStation((s) => (s.station ? outageKey(s.station.snapshot) : ''));
  const faulty = new Set<Floor>(parseOutageKey(outages).flatMap(({ id }) => floorsOf({ kind: 'facility', id }).slice(0, 1)));
  const group = useRef<HTMLDivElement>(null);
  useHeightVar(group, '--floor-h');
  useHeightVar(group, '--floor-w', 'width');

  const latest = useRef(onFloor);
  useEffect(() => {
    latest.current = onFloor;
  });
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const a = keyAction(e);
      if (a?.type !== 'floor') return;
      e.preventDefault();
      const next = floorBeside(getFloor(), a.step);
      if (next) latest.current(next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onArrow = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    // From the one with the focus: the floor in view follows a moment later.
    const at = FLOORS.findIndex((f) => f === (e.target as HTMLElement).dataset['floor']);
    const next = FLOORS[(at + step + FLOORS.length) % FLOORS.length]!;
    group.current?.querySelector<HTMLElement>(`[data-floor="${next}"]`)?.focus();
    onFloor(next);
  };

  return (
    <>
      <div className="floor-switch" role="radiogroup" aria-label={t('floor.group')} ref={group} onKeyDown={onArrow}>
        {FLOORS.map((f) => (
          <button
            key={f}
            type="button"
            role="radio"
            data-floor={f}
            aria-checked={f === floor}
            tabIndex={f === floor ? 0 : -1}
            onClick={() => onFloor(f)}
          >
            {t(`floor.${f}`)}
            {f === floor ? <Check size={16} aria-hidden="true" /> : null}
            {f !== floor && faulty.has(f) ? (
              <span className="floor-fault" title={t('floor.fault')}>
                <OctagonX size={16} aria-hidden="true" />
                <span className="sr-only">, {t('floor.fault')}</span>
              </span>
            ) : null}
          </button>
        ))}
      </div>
      <p className="sr-only" role="status">
        {t('floor.now', { floor: t(`floor.${floor}`) })}
      </p>
    </>
  );
}
