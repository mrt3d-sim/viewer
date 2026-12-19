import { DotLottieReact, type DotLottie } from '@lottiefiles/dotlottie-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DisclaimerBar } from '../hud/DisclaimerBar';
import { useI18n } from '../i18n/I18nProvider';
import { useTheme } from '../theme/theme';
import './wasm';
import {
  INTRO,
  LOADING_HARD_CAP_MS,
  LOADING_REDUCED_MS,
  LOOP,
  OUTRO,
  REDUCED_MOTION_FRAME,
} from './markers';

/** Light and dark variants from the assets manifest (`splash.path`, `splash.dark.path`), picked by resolved theme. */
const SRC = {
  light: `${import.meta.env.BASE_URL}splash-light.lottie`,
  dark: `${import.meta.env.BASE_URL}splash-dark.lottie`,
} as const;
const INTRO_SEGMENT: [number, number] = [INTRO[0], INTRO[1]];

export interface LoadingScreenProps {
  progress: number;
  ready: boolean;
  reducedMotion: boolean;
  onDone(): void;
}

export function LoadingScreen({ progress, ready, reducedMotion, onDone }: LoadingScreenProps) {
  const { t } = useI18n();
  const { resolved } = useTheme();
  const [player, setPlayer] = useState<DotLottie | null>(null);
  const onDoneRef = useRef(onDone);
  const readyRef = useRef(ready);
  const finished = useRef(false);
  const phase = useRef<'intro' | 'loop' | 'outro'>('intro');

  useEffect(() => {
    onDoneRef.current = onDone;
    readyRef.current = ready;
  });

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    onDoneRef.current();
  }, []);

  useEffect(() => {
    const id = setTimeout(finish, LOADING_HARD_CAP_MS);
    return () => clearTimeout(id);
  }, [finish]);

  useEffect(() => {
    if (!reducedMotion || !ready) return;
    const id = setTimeout(finish, LOADING_REDUCED_MS);
    return () => clearTimeout(id);
  }, [reducedMotion, ready, finish]);

  useEffect(() => {
    if (!player) return;
    const playOutro = () => {
      phase.current = 'outro';
      player.setLoop(false);
      player.setSegment(OUTRO[0], OUTRO[1]);
      // Straight from the intro the player would first run 72-120 unseen, 1.6 s of a still picture.
      player.setFrame(OUTRO[0]);
      player.play();
    };
    const playLoop = () => {
      phase.current = 'loop';
      player.setLoop(true);
      player.setSegment(LOOP[0], LOOP[1]);
      player.play();
    };
    const onLoad = () => {
      if (reducedMotion) player.setFrame(REDUCED_MOTION_FRAME);
    };
    const onComplete = () => {
      if (reducedMotion) return;
      if (phase.current === 'intro') {
        if (readyRef.current) playOutro();
        else playLoop();
      } else if (phase.current === 'outro') finish();
    };
    const onLoopComplete = () => {
      if (!reducedMotion && phase.current === 'loop' && readyRef.current) playOutro();
    };
    player.addEventListener('load', onLoad);
    player.addEventListener('complete', onComplete);
    player.addEventListener('loop', onLoopComplete);
    if (player.isLoaded) onLoad();
    return () => {
      player.removeEventListener('load', onLoad);
      player.removeEventListener('complete', onComplete);
      player.removeEventListener('loop', onLoopComplete);
    };
  }, [player, reducedMotion, finish]);

  const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100);

  return (
    <div className="splash" role="region" aria-label={t('splash.loading')} aria-busy="true">
      <div className="splash-stage">
        <div className="splash-player" aria-hidden="true">
          <DotLottieReact
            src={SRC[resolved]}
            autoplay={!reducedMotion}
            loop={false}
            segment={reducedMotion ? undefined : INTRO_SEGMENT}
            dotLottieRefCallback={setPlayer}
          />
        </div>
        <p className="splash-progress-text">{t('splash.progress', { pct })}</p>
        <div className="splash-progress" aria-hidden="true">
          <div className="splash-progress-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div className="splash-disclaimer">
        <DisclaimerBar />
      </div>
    </div>
  );
}
