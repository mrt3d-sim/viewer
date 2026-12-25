import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { useHeightVar } from '../hud/heightVar';
import { useMedia } from '../hud/useMedia';
import { useI18n } from '../i18n/I18nProvider';
import { formatHm } from '../selection/format';
import { isClosed, nextLeaves } from '../state/simTime';
import { useStation } from '../state/StoreProvider';

const STEPS = [1, 2, 3, 4, 5, 6] as const;
export type TourStep = (typeof STEPS)[number];

/** Guided tour (DESIGN "Guided tour"): one card that stays in its place, beside a scene that stays usable. app.css (`html[data-tour]`) outlines what a step talks about. */
export function Tour({ onStep, onClose, onPeak }: { onStep(step: TourStep): void; onClose(): void; onPeak?: (() => void) | undefined }) {
  const { t, lang } = useI18n();
  const touch = useMedia('(pointer: coarse)');
  const [step, setStep] = useState<TourStep>(1);
  const id = useId();
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const last = step === STEPS.length;
  const replaying = useStation((s) => s.replay !== null);
  /** Step 2 in real time: '' when the station is closed, else when the next train leaves if none is near. Null: there are trains to see. */
  const without = useStation(({ station, replay }) => {
    const s = station?.snapshot;
    return step !== 2 || !onPeak || replay !== null || !s ? null : isClosed(s) ? '' : nextLeaves(s);
  });
  useHeightVar(card, '--tour-h');

  useEffect(() => {
    const from = document.activeElement;
    next.current?.focus({ preventScroll: true });
    return () => {
      if (from instanceof HTMLElement) from.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset['tour'] = String(step);
    return () => {
      delete root.dataset['tour'];
    };
  }, [step]);

  const toTrain = useEffectEvent(() => {
    if (step === 2) onStep(2);
  });
  useEffect(() => {
    if (replaying) toTrain();
  }, [replaying]);

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    e.preventDefault();
    onClose();
  });
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey(e);
    // On the window: an open menu, whose listener is on the document, takes Esc first.
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  const go = (to: number) => {
    const at = STEPS[to - 1];
    if (!at) return onClose();
    // "Kembali" goes away on the first step.
    if (at === 1) next.current?.focus();
    setStep(at);
    onStep(at);
  };

  return (
    <div className="tour" role="dialog" ref={card} aria-labelledby={`${id}-title`} aria-describedby={`${id}-text`}>
      <div aria-live="polite" aria-atomic="true">
        <p className="tour-step">{t('tour.step', { n: step, of: STEPS.length })}</p>
        <h2 id={`${id}-title`}>{t(`tour.${step}.title`)}</h2>
        <p id={`${id}-text`}>
          {without === null ? t(step === 3 && touch ? 'tour.3.body.touch' : `tour.${step}.body`) : without ? t('tour.2.wait', { t: formatHm(without, lang) }) : t('tour.2.closed')}
        </p>
      </div>
      {without === null ? null : (
        <button
          type="button"
          className="btn-small tour-peak"
          onClick={() => {
            // This button goes with the change.
            next.current?.focus();
            onPeak?.();
          }}
        >
          {t('replay.to_peak')}
        </button>
      )}
      <div className="tour-buttons">
        <button ref={next} type="button" className="btn-small tour-next" onClick={() => go(step + 1)}>
          {t(last ? 'tour.done' : 'tour.next')}
        </button>
        {step > 1 ? (
          <button type="button" className="btn-small" onClick={() => go(step - 1)}>
            {t('tour.back')}
          </button>
        ) : null}
        {last ? null : (
          <button type="button" className="tour-skip" onClick={onClose}>
            {t('tour.skip')}
          </button>
        )}
      </div>
    </div>
  );
}
