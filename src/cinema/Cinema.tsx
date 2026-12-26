import type { Size } from '@react-three/fiber';
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react';
import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import { useLessMotion } from '../a11y/motion';
import type { CameraHandle, Loan } from '../camera/CameraRig';
import { fovFor } from '../camera/fov';
import { DisclaimerText } from '../hud/DisclaimerText';
import { useI18n } from '../i18n/I18nProvider';
import { outdoorsActive } from '../scene/cutaway';
import { STREET_Y } from '../scene/layout';
import { MapCredit } from '../world/WorldCredit';
import { trip, type Place, type Trip } from './trip';
import { directionOf } from './way';

/** The bars come and go in this time, and the page with them. */
const BARS_MS = 1500;
/** Whoever ends it early sees the last picture melt into the view from before. */
const LEAVE_MS = 300;

const { degToRad, radToDeg } = MathUtils;
/** The angle of a picture, from top to bottom, that has this share of the height of another with `fov`. */
const angleOf = (fov: number, share: number): number => 2 * radToDeg(Math.atan(Math.tan(degToRad(fov) / 2) * share));

/** The hole between the bars, as large as the window: from there it shrinks to the shape of the picture. */
function wholeWindow({ offsetLeft, offsetTop, offsetWidth, offsetHeight }: HTMLElement): string {
  const [x, y] = [innerWidth / 2 - offsetLeft - offsetWidth / 2, innerHeight / 2 - offsetTop - offsetHeight / 2];
  return `translate(${x}px, ${y}px) scale(${innerWidth / offsetWidth}, ${innerHeight / offsetHeight})`;
}

/**
 * The shot at the roundabout (VIEW-25), with a flight there from wherever the camera is and back again: a picture between black bars over the
 * canvas, which keeps its size (decision 532). A modal dialog, so nothing else can be reached and the focus goes back by itself. However it
 * ends, the camera and the page are as they were.
 */
export function Cinema({ ready, linked, lend, onBack, onEnd }: {
  /** The streets have come: until then the camera stays where it is. */
  ready: boolean;
  /** The page opens with it: it begins with the shot itself. */
  linked: boolean;
  lend: CameraHandle['lend'];
  /** The names of the buildings may come again: it ends among them, and the bars open or somebody has ended it. */
  onBack(): void;
  onEnd(): void;
}) {
  const { t } = useI18n();
  const about = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const exit = useRef<HTMLButtonElement>(null);
  const loan = useRef<Loan>(null);
  const run = useRef<{ began: number; upright: boolean; trip: Trip; start: Place; home: Place; offset: { x: number; y: number }; streets: boolean }>(null);
  const [part, setPart] = useState<'in' | 'back' | 'out'>('in');
  const [offersFull, setOffersFull] = useState(() => document.fullscreenEnabled);
  const less = useLessMotion();

  const comeBack = (how: 'back' | 'out') => {
    setPart(how);
    if (loan.current?.outside) onBack();
  };
  const leave = () => {
    if (part === 'out') return;
    comeBack('out');
    loan.current?.end(LEAVE_MS);
    loan.current = null;
    setTimeout(onEnd, LEAVE_MS);
  };
  const leaveLate = useEffectEvent(leave);

  const frame = useEffectEvent((lens: PerspectiveCamera, { width, height, left, top }: Size) => {
    if (!ready || !loan.current) return;
    const box = picture.current!;
    const [wide, tall] = [Math.max(1, box.offsetWidth), Math.max(1, box.offsetHeight)];
    const upright = tall > wide;
    const now = performance.now();
    // Of the window as it is now: it may change its size meanwhile.
    const whole = angleOf(fovFor(width, height), tall / height);
    if (!run.current) {
      const eye = lens.position.toArray();
      const { home: back, outside } = loan.current;
      const start = { eye, ...directionOf(eye, lens.getWorldDirection(new Vector3()).add(lens.position).toArray()), fov: whole, outside: outdoorsActive() && eye[1] > STREET_Y };
      const home = { eye: back.eye, ...directionOf(back.eye, back.target), fov: whole, outside };
      const offset = lens.view?.enabled ? { x: lens.view.offsetX, y: lens.view.offsetY } : { x: 0, y: 0 };
      run.current = { began: now, upright, trip: trip(start, home, upright, linked), start, home, offset, streets: !linked && start.outside };
    }
    const r = run.current;
    if (r.upright !== upright || r.home.fov !== whole) {
      r.start.fov = r.home.fov = whole;
      Object.assign(r, { upright, trip: trip(r.start, r.home, upright, linked) });
    }
    const seconds = (now - r.began) / 1000;
    if (seconds >= r.trip.seconds) {
      // No picture for a while, in a tab out of sight: the page is not there yet to take the focus back.
      if (part === 'in') return leave();
      loan.current.end(0);
      loan.current = null;
      return onEnd();
    }
    if (part === 'in' && seconds >= r.trip.seconds - BARS_MS / 1000) comeBack('back');
    const { eye, target, fov, own, streets } = r.trip.at(seconds);
    if (streets !== r.streets) {
      r.streets = streets;
      return loan.current.streets(streets);
    }
    lens.position.set(...eye);
    lens.lookAt(...target);
    // The angle is that of the picture; the canvas shows more above and below it, and its middle goes to the middle of the picture.
    lens.fov = angleOf(fov, height / tall);
    const middle = { x: width / 2 + left - box.offsetLeft - wide / 2, y: height / 2 + top - box.offsetTop - tall / 2 };
    const page = seconds < r.trip.seconds / 2 ? r.offset : loan.current.offset();
    lens.setViewOffset(width, height, middle.x + (page.x - middle.x) * own, middle.y + (page.y - middle.y) * own, width, height);
    lens.updateMatrixWorld();
  });

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    exit.current!.focus();
    loan.current = lend((lens, size) => frame(lens, size));
    // Esc leaves the full screen without a word to the page.
    const onFull = () => (document.fullscreenElement ? setOffersFull(false) : leaveLate());
    document.addEventListener('fullscreenchange', onFull);
    return () => {
      document.removeEventListener('fullscreenchange', onFull);
      if (document.fullscreenElement) void document.exitFullscreen();
      loan.current?.end(LEAVE_MS);
      loan.current = null;
      el.close();
    };
  }, [lend]);

  useLayoutEffect(() => {
    if (part === 'out' || (part === 'in' && linked)) return;
    const bars = [{ transform: wholeWindow(picture.current!) }, { transform: 'none' }];
    picture.current!.animate(part === 'in' ? bars : bars.reverse(), { duration: BARS_MS, easing: 'ease-in-out', fill: 'forwards' });
  }, [part, linked]);

  useEffect(() => {
    if (!less) return;
    const frame = requestAnimationFrame(() => leaveLate());
    return () => cancelAnimationFrame(frame);
  }, [less]);

  return (
    <dialog
      ref={dialog}
      className="cinema"
      data-part={linked && part === 'in' ? 'link' : part}
      // A press on the picture would leave the focus on the page behind it, and its keys would work again.
      tabIndex={-1}
      aria-label={t('cinema.title')}
      aria-describedby={about}
      onClick={() => leave()}
      onCancel={(e) => {
        e.preventDefault();
        leave();
      }}
      onClose={() => {
        if (!dialog.current?.open) onEnd();
      }}
      onKeyDown={(e) => {
        // The keys of the page behind it.
        e.stopPropagation();
        if (e.key !== 'Escape') return;
        // Else the browser may close it at once, without a fade.
        e.preventDefault();
        leave();
      }}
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
      <div className="cinema-picture" ref={picture} />
      <div className="cinema-bar">
        <DisclaimerText />
        {ready ? null : <p role="status">{t('cinema.wait')}</p>}
        <MapCredit />
      </div>
      <p className="sr-only" id={about}>
        {t('cinema.about')}
      </p>
    </dialog>
  );
}
