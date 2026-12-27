import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { pickRegistry } from '../scene/picking';
import { projectPickPoint } from '../scene/pickPoint';
import { placePopups, leaderEnd, type Point, type Rect } from './placement';
import { Popup } from './Popup';
import { popupElements } from './popupDom';
import { targetKey } from './selection';
import { useSelection } from './SelectionProvider';

/** DOM layer above the canvas holding the open popups (max 2), oldest first. */
export function PopupLayer() {
  const open = useSelection((s) => s.open);
  return (
    <div className="popup-layer">
      {/* A platform's figures live in the station panel (redesign 1.4), so it has no popover. */}
      {open
        .filter((t) => t.kind !== 'platform')
        .map((t) => (
          <Popup key={targetKey(t)} target={t} />
        ))}
    </div>
  );
}

function relRect(el: Element | null, origin: DOMRect): Rect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left - origin.left, top: r.top - origin.top, right: r.right - origin.left, bottom: r.bottom - origin.top };
}

/** Anchors under the header, the disclaimer bar or off screen get no dot/leader (popup stays put). */
function insideSafe(a: { x: number; y: number }, vp: { width: number; height: number }, top: number, chip: Rect | null): boolean {
  return a.x >= 0 && a.x <= vp.width && a.y >= top && a.y <= vp.height && !(chip && under(a, chip));
}

const under = (a: Point, r: Rect): boolean => a.x >= r.left && a.x <= r.right && a.y >= r.top && a.y <= r.bottom;

const lastAnchor = new Map<string, { x: number; y: number }>();
/** Where each popup was last frame, so it stays put unless a clearly better place opens. */
const lastRect = new Map<string, Rect>();

interface Layout {
  origin: DOMRect;
  canvas: DOMRect;
  hudTop: Rect | null;
  chip: Rect | null;
  /** Always-visible platform crowd labels (decision 74): never covered, like the chip. */
  labels: Rect | null;
  /** The floor switch: never covered. */
  floors: Rect | null;
  /** Toasts, the camera toolbar and, during the guided tour, the station panel. */
  prefer: Rect[];
  /** The station panel: never covered but during the guided tour. */
  panel: Rect | null;
  /** The recording / real time bar: never covered. */
  bar: Rect | null;
  /** The guided tour's card: never covered. */
  tour: Rect | null;
  /** The map credit: never covered. */
  credit: Rect | null;
}

/** A toast's settled box: offsets leave out the transform it slides in with. */
function toastRects(stack: HTMLElement | null, origin: DOMRect): Rect[] {
  if (!stack) return [];
  const box = stack.getBoundingClientRect();
  return Array.from(stack.querySelectorAll<HTMLElement>('.toast'), (el) => {
    const left = box.left - origin.left + el.offsetLeft;
    const top = box.top - origin.top + el.offsetTop;
    return { left, top, right: Math.min(left + el.offsetWidth, box.right - origin.left), bottom: Math.min(top + el.offsetHeight, box.bottom - origin.top) };
  }).filter((r) => r.bottom > r.top && r.right > r.left);
}

/** Layer, canvas and HUD rects, with the toasts and camera presets popups keep off. */
export function readLayout(canvas: HTMLElement): Layout {
  const origin = (document.querySelector('.popup-layer') ?? canvas).getBoundingClientRect();
  const toolbar = relRect(document.querySelector('.camera-toolbar'), origin);
  const panel = relRect(document.querySelector('.station-panel'), origin);
  const tour = relRect(document.querySelector('.tour'), origin);
  return {
    origin,
    canvas: canvas.getBoundingClientRect(),
    hudTop: relRect(document.querySelector('.header'), origin),
    chip: relRect(document.querySelector('.disclaimer-bar'), origin),
    labels: relRect(document.querySelector('.occupancy-strip'), origin),
    floors: relRect(document.querySelector('.floor-switch'), origin),
    prefer: [...toastRects(document.querySelector<HTMLElement>('.toast-stack'), origin), ...[toolbar, tour && panel].filter((r) => r !== null)],
    // Where a narrow window has no room beside the card of the guided tour, a popup lies on the tab and not on the words.
    panel: tour ? null : panel,
    bar: relRect(document.querySelector('.replay-bar'), origin),
    tour,
    credit: relRect(document.querySelector('.world-credit'), origin),
  };
}

/** readLayout, re-read only when one of its parts changes (no per-frame layout reads). */
export function useLayoutRects(gl: { domElement: HTMLElement }) {
  const layout = useRef<Layout | null>(null);
  useEffect(() => {
    const layer = document.querySelector('.popup-layer');
    const hud = document.querySelector('.header');
    const chipEl = document.querySelector('.disclaimer-bar');
    const toolbar = document.querySelector('.camera-toolbar');
    const panel = document.querySelector('.station-panel');
    const labels = document.querySelector('.occupancy-strip');
    const floors = document.querySelector('.floor-switch');
    const stack = document.querySelector<HTMLElement>('.toast-stack');
    const measure = () => {
      layout.current = readLayout(gl.domElement);
    };
    measure();
    window.addEventListener('resize', measure);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    for (const el of [layer, hud, chipEl, toolbar, floors, panel, labels, stack, gl.domElement]) if (el && ro) ro.observe(el);
    const mo = new MutationObserver(measure);
    if (stack) mo.observe(stack, { childList: true, characterData: true, subtree: true });
    // The bar moves the toast stack, which is watched. The guided tour's card comes, goes and changes height with its step.
    mo.observe(document.documentElement, { attributeFilter: ['data-tour'] });
    // The map credit comes and goes with the street, beside this layer.
    if (layer) mo.observe(layer.parentElement!, { childList: true });
    return () => {
      mo.disconnect();
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, [gl]);
  return layout;
}

interface Entry {
  key: string;
  el: HTMLElement;
  box: HTMLElement;
  dot: HTMLElement;
  lines: SVGLineElement[];
  size: { width: number; height: number };
}

/** In-canvas: projects each open target's pick point and writes popup, dot and leader positions to the DOM. */
export function PopupTracker() {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const layout = useLayoutRects(gl);

  useFrame(() => {
    for (const k of lastAnchor.keys()) if (!popupElements.has(k)) lastAnchor.delete(k);
    for (const k of lastRect.keys()) if (!popupElements.has(k)) lastRect.delete(k);
    const l = layout.current;
    if (popupElements.size === 0 || !l) return;
    const { origin, canvas, hudTop, chip, labels, floors, prefer, panel, bar, tour, credit } = l;
    const topInset = hudTop?.bottom ?? 0;
    const viewport = { width: origin.width, height: origin.height };
    const avoid = [chip, labels, floors, panel, bar, tour, credit].filter((r) => r !== null);

    // Read every size first, then write: no forced layout between writes.
    const entries: Entry[] = [];
    for (const [key, el] of popupElements) {
      const box = el.querySelector<HTMLElement>('.popup-box');
      const dot = el.querySelector<HTMLElement>('.popup-dot');
      const lines = Array.from(el.querySelectorAll('line'));
      if (box && dot && lines.length) entries.push({ key, el, box, dot, lines, size: { width: box.offsetWidth, height: box.offsetHeight } });
    }

    const anchors = entries.map(({ key }): { live: Point | null; placedAt: Point } => {
      const obj = pickRegistry.get(key);
      const inLayer = (p: Point): Point => ({ x: p.x + canvas.left - origin.left, y: p.y + canvas.top - origin.top });
      const safe = (q: Point): boolean => insideSafe(inLayer(q), viewport, topInset, chip);
      const open = (q: Point): boolean => safe(q) && ![...avoid, ...prefer].some((r) => under(inLayer(q), r));
      const p = obj && (projectPickPoint(obj, camera, canvas, open) ?? projectPickPoint(obj, camera, canvas, safe));
      const live = p ? inLayer(p) : null;
      return { live, placedAt: live ?? lastAnchor.get(key) ?? { x: viewport.width / 2, y: viewport.height / 2 } };
    });
    const rects = placePopups(
      entries.map(({ key, size }, i) => ({ anchor: anchors[i]!.placedAt, size, previous: lastRect.get(key) })),
      // The room ends at the disclaimer: over a pulled-up sheet no place is free, and the disclaimer weighs no more than the sheet.
      { viewport: { ...viewport, height: chip?.top ?? viewport.height }, topInset, avoid, prefer },
    );
    entries.forEach(({ key, el, box, dot, lines }, i) => {
      const r = rects[i]!;
      const anchor = anchors[i]!.live;
      lastRect.set(key, r);
      box.style.transform = `translate(${r.left}px, ${r.top}px)`;
      if (anchor) {
        lastAnchor.set(key, anchor);
        const end = leaderEnd(anchor, r);
        dot.style.transform = `translate(${anchor.x}px, ${anchor.y}px)`;
        for (const line of lines) {
          line.setAttribute('x1', String(anchor.x));
          line.setAttribute('y1', String(anchor.y));
          line.setAttribute('x2', String(end.x));
          line.setAttribute('y2', String(end.y));
        }
        el.removeAttribute('data-detached');
      } else {
        el.setAttribute('data-detached', 'true');
      }
      el.setAttribute('data-placed', 'true');
    });
  });

  return null;
}
