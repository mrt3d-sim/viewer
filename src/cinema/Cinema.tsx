import type { Size } from '@react-three/fiber';
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react';
import type { PerspectiveCamera } from 'three';
import { useLessMotion } from '../a11y/motion';
import type { CameraHandle } from '../camera/CameraRig';
import { DisclaimerText } from '../hud/DisclaimerText';
import { useI18n } from '../i18n/I18nProvider';
import { setPictureMinute } from '../scene/timeOfDay';
import { MapCredit } from '../world/WorldCredit';
import { cinemaMinute, cinemaPose, SHOT_S } from './shot';

/**
 * The shot at the roundabout (VIEW-25): a picture between black bars over the canvas, which keeps its size (decision 532). A modal dialog, so
 * nothing else can be reached and the focus goes back by itself. However it ends, the camera, the light and the page are as they were.
 */
export function Cinema({ streets, lend, onEnd }: {
  /** The streets show: until then the picture is black and the shot waits. */
  streets: boolean;
  lend: CameraHandle['lend'];
  onEnd(): void;
}) {
  const { t } = useI18n();
  const about = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const exit = useRef<HTMLButtonElement>(null);
  const began = useRef<number | null>(null);
  const [offersFull, setOffersFull] = useState(() => document.fullscreenEnabled);
  const less = useLessMotion();

  const end = useEffectEvent(onEnd);
  const frame = useEffectEvent((lens: PerspectiveCamera, { width, height, left, top }: Size) => {
    const now = performance.now();
    if (streets) began.current ??= now;
    const seconds = (now - (began.current ?? now)) / 1000;
    if (seconds >= SHOT_S) return onEnd();
    const box = picture.current!.getBoundingClientRect();
    const { eye, target, fov } = cinemaPose(seconds, box.height > box.width);
    setPictureMinute(cinemaMinute(seconds));
    lens.position.set(...eye);
    lens.lookAt(...target);
    // The angle is that of the picture; the canvas shows more above and below it, and its middle goes to the middle of the picture.
    lens.fov = (Math.atan((Math.tan((fov * Math.PI) / 360) * height) / Math.max(1, box.height)) * 360) / Math.PI;
    lens.setViewOffset(width, height, width / 2 - (box.left - left + box.width / 2), height / 2 - (box.top - top + box.height / 2), width, height);
    lens.updateMatrixWorld();
  });

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    exit.current!.focus();
    const giveBack = lend((lens, size) => frame(lens, size));
    // Esc leaves the full screen without a word to the page.
    const onFull = () => (document.fullscreenElement ? setOffersFull(false) : end());
    document.addEventListener('fullscreenchange', onFull);
    return () => {
      document.removeEventListener('fullscreenchange', onFull);
      if (document.fullscreenElement) void document.exitFullscreen();
      setPictureMinute(null);
      giveBack();
      el.close();
    };
  }, [lend]);

  useEffect(() => {
    if (less) end();
  }, [less]);

  return (
    <dialog
      ref={dialog}
      className="cinema"
      // A press on the picture would leave the focus on the page behind it, and its keys would work again.
      tabIndex={-1}
      aria-label={t('cinema.title')}
      aria-describedby={about}
      onClick={onEnd}
      onClose={() => {
        if (!dialog.current?.open) onEnd();
      }}
      // The keys of the page behind it.
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="cinema-bar cinema-controls">
        {offersFull ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              // This button goes.
              exit.current?.focus();
              document.documentElement.requestFullscreen().catch(() => setOffersFull(false));
            }}
          >
            {t('cinema.full')}
          </button>
        ) : null}
        <button type="button" ref={exit}>
          {t('cinema.exit')}
        </button>
      </div>
      <div className="cinema-picture" ref={picture} data-on={streets}>
        {streets ? null : <p role="status">{t('cinema.wait')}</p>}
      </div>
      <div className="cinema-bar">
        <DisclaimerText />
        <MapCredit />
      </div>
      <p className="sr-only" id={about}>
        {t('cinema.about')}
      </p>
    </dialog>
  );
}
