import { DotLottieReact, type DotLottie } from '@lottiefiles/dotlottie-react';
import { useEffect, useRef, useState } from 'react';
import type { LoadStep } from '../assets/useStationAssets';
import { AsText, ErrorPanel } from '../errors/ErrorPanel';
import { DisclaimerBar } from '../hud/DisclaimerBar';
import { useI18n } from '../i18n/I18nProvider';
import { useTheme } from '../theme/theme';
import './wasm';
import { INTRO, LOOP, REDUCED_MOTION_FRAME } from './markers';

/** Light and dark variants from the assets manifest (`splash.path`, `splash.dark.path`), picked by resolved theme. */
const SRC = {
  light: `${import.meta.env.BASE_URL}splash-light.lottie`,
  dark: `${import.meta.env.BASE_URL}splash-dark.lottie`,
} as const;
const INTRO_SEGMENT: [number, number] = [INTRO[0], INTRO[1]];
/** `--dur-base`: the screen fades out over the finished scene. */
export const FADE_MS = 200;

const STEP_TEXT = { download: 'splash.download', decode: 'splash.decode', warm: 'splash.warm' } as const;
/** Where each step starts and ends on the bar: about the share of the wait it takes on a phone (`assumption`). */
const SPAN = { download: [0, 0.7], decode: [0.7, 0.8], warm: [0.8, 1] } as const;

export function overall({ step, done }: LoadStep): number {
  const [from, to] = SPAN[step];
  return from + (to - from) * Math.min(1, Math.max(0, done));
}

export interface LoadingScreenProps {
  step: LoadStep['step'];
  /** Of the whole wait, 0..1. */
  progress: number;
  ready: boolean;
  failed: boolean;
  reducedMotion: boolean;
  onRetry(): void;
  onDone(): void;
}

/** Stays until the scene is drawn, however long that takes; a failure shows what to do about it. */
export function LoadingScreen({ step, progress, ready, failed, reducedMotion, onRetry, onDone }: LoadingScreenProps) {
  const { t } = useI18n();
  const { resolved } = useTheme();
  const [player, setPlayer] = useState<DotLottie | null>(null);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  });

  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(() => onDoneRef.current(), FADE_MS);
    return () => clearTimeout(id);
  }, [ready]);

  useEffect(() => {
    if (!player) return;
    const onLoad = () => {
      if (reducedMotion) player.setFrame(REDUCED_MOTION_FRAME);
    };
    const onComplete = () => {
      if (reducedMotion) return;
      player.setLoop(true);
      player.setSegment(LOOP[0], LOOP[1]);
      player.play();
    };
    player.addEventListener('load', onLoad);
    player.addEventListener('complete', onComplete);
    if (player.isLoaded) onLoad();
    return () => {
      player.removeEventListener('load', onLoad);
      player.removeEventListener('complete', onComplete);
    };
  }, [player, reducedMotion]);

  const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100);
  const text = t(STEP_TEXT[step]);

  return (
    <div className="splash" role="region" aria-label={t('splash.loading')} aria-busy={!failed} data-leaving={ready || undefined}>
      <div className="splash-stage">
        {failed ? (
          <ErrorPanel titleKey="error.load.title" bodyKey="error.load.body" onRetry={onRetry}>
            <AsText />
          </ErrorPanel>
        ) : (
          <>
            <div className="splash-player" aria-hidden="true">
              <DotLottieReact
                src={SRC[resolved]}
                autoplay={!reducedMotion}
                loop={false}
                segment={reducedMotion ? undefined : INTRO_SEGMENT}
                dotLottieRefCallback={setPlayer}
              />
            </div>
            <p className="splash-progress-text">
              {/* Announced when the step changes; the figure is read from the bar. */}
              <span role="status">{text}</span> <span className="splash-pct num" aria-hidden="true">{pct} %</span>
            </p>
            <div className="splash-progress" role="progressbar" aria-label={text} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <div className="splash-progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </>
        )}
      </div>
      <div className="splash-disclaimer">
        <DisclaimerBar />
      </div>
    </div>
  );
}
