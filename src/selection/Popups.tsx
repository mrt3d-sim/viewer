import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Box3, Vector3, type Mesh, type Object3D } from 'three';
import { pickRegistry } from '../scene/picking';
import { placePopup, leaderEnd, type Rect } from './placement';
import { Popup } from './Popup';
import { popupElements } from './popupDom';
import { targetKey } from './selection';
import { useSelection } from './SelectionProvider';

/** DOM layer above the canvas holding the open popups (max 2), oldest first. */
export function PopupLayer() {
  const open = useSelection((s) => s.open);
  return (
    <div className="popup-layer">
      {open.map((t) => (
        <Popup key={targetKey(t)} target={t} />
      ))}
    </div>
  );
}

interface PickPoint {
  object: Object3D;
  local: Vector3;
}

const pickPoints = new WeakMap<Object3D, PickPoint>();

/** Centre of the target's hit box (or of its bounds), in a descendant's local frame so moving trains carry it. */
function pickPointOf(root: Object3D): PickPoint {
  const cached = pickPoints.get(root);
  if (cached) return cached;
  let hit: Mesh | undefined;
  root.traverse((o) => {
    const m = o as Mesh;
    if (!hit && m.isMesh && m.userData['pick'] === true) hit = m;
  });
  let point: PickPoint;
  if (hit) {
    const g = hit.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox as Box3;
    point = { object: hit, local: b.getCenter(new Vector3()) };
  } else {
    root.updateWorldMatrix(true, true);
    const b = new Box3().setFromObject(root);
    point = { object: root, local: root.worldToLocal(b.getCenter(new Vector3())) };
  }
  pickPoints.set(root, point);
  return point;
}

function shown(o: Object3D | null): boolean {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

function relRect(el: Element | null, origin: DOMRect): Rect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left - origin.left, top: r.top - origin.top, right: r.right - origin.left, bottom: r.bottom - origin.top };
}

/** Anchors under the sign band, the disclaimer chip or off screen get no dot/leader (popup stays put). */
function insideSafe(a: { x: number; y: number }, vp: { width: number; height: number }, top: number, chip: Rect | null): boolean {
  if (a.x < 0 || a.x > vp.width || a.y < top || a.y > vp.height) return false;
  return !chip || a.x < chip.left || a.x > chip.right || a.y < chip.top || a.y > chip.bottom;
}

const world = new Vector3();
const lastAnchor = new Map<string, { x: number; y: number }>();

interface Layout {
  origin: DOMRect;
  canvas: DOMRect;
  hudTop: Rect | null;
  chip: Rect | null;
}

/** Layer, canvas, sign band and chip rects; re-read only when one of them resizes (no per-frame layout reads). */
function useLayoutRects(gl: { domElement: HTMLElement }) {
  const layout = useRef<Layout | null>(null);
  useEffect(() => {
    const layer = document.querySelector('.popup-layer');
    const hud = document.querySelector('.hud-top');
    const chipEl = document.querySelector('.disclaimer-chip');
    const measure = () => {
      const origin = (layer ?? gl.domElement).getBoundingClientRect();
      layout.current = {
        origin,
        canvas: gl.domElement.getBoundingClientRect(),
        hudTop: relRect(hud, origin),
        chip: relRect(chipEl, origin),
      };
    };
    measure();
    window.addEventListener('resize', measure);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    for (const el of [layer, hud, chipEl, gl.domElement]) if (el && ro) ro.observe(el);
    return () => {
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
  line: SVGLineElement;
  size: { width: number; height: number };
}

/** In-canvas: projects each open target's pick point and writes popup, dot and leader positions to the DOM. */
export function PopupTracker() {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const layout = useLayoutRects(gl);

  useFrame(() => {
    for (const k of lastAnchor.keys()) if (!popupElements.has(k)) lastAnchor.delete(k);
    const l = layout.current;
    if (popupElements.size === 0 || !l) return;
    const { origin, canvas, hudTop, chip } = l;
    const topInset = hudTop?.bottom ?? 0;
    const viewport = { width: origin.width, height: origin.height };

    // Read every size first, then write: no forced layout between writes.
    const entries: Entry[] = [];
    for (const [key, el] of popupElements) {
      const box = el.querySelector<HTMLElement>('.popup-box');
      const dot = el.querySelector<HTMLElement>('.popup-dot');
      const line = el.querySelector('line');
      if (box && dot && line) entries.push({ key, el, box, dot, line, size: { width: box.offsetWidth, height: box.offsetHeight } });
    }

    const avoid: Rect[] = chip ? [chip] : [];
    for (const { key, el, box, dot, line, size } of entries) {
      const obj = pickRegistry.get(key);
      let anchor: { x: number; y: number } | null = null;
      if (obj) {
        const pp = pickPointOf(obj);
        world.copy(pp.local);
        pp.object.localToWorld(world);
        world.project(camera);
        if (shown(pp.object) && world.z > -1 && world.z < 1) {
          const a = {
            x: ((world.x + 1) / 2) * canvas.width + canvas.left - origin.left,
            y: ((1 - world.y) / 2) * canvas.height + canvas.top - origin.top,
          };
          if (insideSafe(a, viewport, topInset, chip)) anchor = a;
        }
      }
      const placedAt = anchor ?? lastAnchor.get(key) ?? { x: viewport.width / 2, y: viewport.height / 2 };
      const r = placePopup({ anchor: placedAt, size, viewport, topInset, avoid });
      avoid.push(r);
      box.style.transform = `translate(${r.left}px, ${r.top}px)`;
      if (anchor) {
        lastAnchor.set(key, anchor);
        const end = leaderEnd(anchor, r);
        dot.style.transform = `translate(${anchor.x}px, ${anchor.y}px)`;
        line.setAttribute('x1', String(anchor.x));
        line.setAttribute('y1', String(anchor.y));
        line.setAttribute('x2', String(end.x));
        line.setAttribute('y2', String(end.y));
        el.removeAttribute('data-detached');
      } else {
        el.setAttribute('data-detached', 'true');
      }
      el.setAttribute('data-placed', 'true');
    }
  });

  return null;
}
