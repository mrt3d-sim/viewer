import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { useHeightVar } from '../hud/heightVar';
import { useMedia } from '../hud/useMedia';
import { useI18n } from '../i18n/I18nProvider';
import { formatHm } from '../selection/format';
import { isClosed, nextTrain } from '../state/simTime';
import { useStation, useStationStore } from '../state/StoreProvider';
import type { StoreState } from '../state/store';

const STEPS = [1, 2, 3, 4, 5, 6] as const;
export type TourStep = (typeof STEPS)[number];

/** Why step 2 has no train to show in real time, with the time of the next one; null: there is one, or it comes within two minutes. */
function noTrain({ station, replay }: StoreState): { key: 'tour.2.none' | 'tour.2.closed' | 'tour.2.wait'; at: number } | null {
  if (replay !== null) return null;
  const s = station?.snapshot;
  if (!s) return { key: 'tour.2.none', at: 0 };
  if (isClosed(s)) return { key: 'tour.2.closed', at: 0 };
  const next = nextTrain(s);
  return next && { key: 'tour.2.wait', at: next.at };
}

/** Guided tour (DESIGN "Guided tour"): one card that stays in its place, beside a scene that stays usable. app.css (`html[data-tour]`) outlines what a step talks about. */
export function Tour({ onStep, onClose, onPeak }: { onStep(step: TourStep): void; onClose(): void; onPeak?: (() => void) | undefined }) {
  const { t, lang } = useI18n();
  const touch = useMedia('(pointer: coarse)');
  const [step, setStep] = useState<TourStep>(1);
  const id = useId();
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const last = step === STEPS.length;
  const store = useStationStore();
  const replaying = useStation((s) => s.replay !== null);
  /** Decided when step 2 opens, so that nothing moves under the hand while one reads; another world has its own trains. */
  const [without, setWithout] = useState<ReturnType<typeof noTrain>>(null);
  const [world, setWorld] = useState(replaying);
  if (world !== replaying) {
    setWorld(replaying);
    setWithout(null);
  }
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
    setWithout(at === 2 && onPeak ? noTrain(store.getState()) : null);
    onStep(at);
  };

  return (
    <div className="tour" role="dialog" ref={card} aria-labelledby={`${id}-title`} aria-describedby={`${id}-text`}>
      <div aria-live="polite" aria-atomic="true">
        <p className="tour-step">{t('tour.step', { n: step, of: STEPS.length })}</p>
        <h2 id={`${id}-title`}>{t(`tour.${step}.title`)}</h2>
        <p id={`${id}-text`}>
          {without ? t(without.key, { t: formatHm(without.at, lang) }) : t(step === 3 && touch ? 'tour.3.body.touch' : step === 5 && !onPeak ? 'tour.5.body.mock' : `tour.${step}.body`)}
        </p>
      </div>
      {without ? (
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
      ) : null}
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
