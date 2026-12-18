import { CanvasTexture, SRGBColorSpace, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import type { Train } from '../contracts/types';
import type { MessageKey, MessageParams } from '../i18n/I18nProvider';
import { LINE, LIVE_STATION } from '../reference/stations';
import type { Track } from '../scene/layout';

/** Assets handoff batch 3: 0.64 × 0.16 m screens (4:1). */
export const DISPLAY_W = 512;
export const DISPLAY_H = 128;

export interface DisplayText {
  caption: string;
  name: string;
  /** Door side or destination; empty for none. */
  note: string;
}

type T = (key: MessageKey, params?: MessageParams) => string;

const here = LINE.stations.findIndex((s) => s.id === LIVE_STATION.id);
/** Line order runs south to north and Bundaran HI is the northern terminus: trains come from and leave toward the south. */
const NEXT_SOUTH = LINE.stations[here - 1] ?? LIVE_STATION;
const TERMINUS_SOUTH = LINE.stations[0]!;

/**
 * Door side for a train heading north into the terminus: track 1 lies west of the island platform and track 2 east
 * (decision 30, `assumption`), and facing north (+X) east (+Z) is on the right.
 */
export function doorSide(track: Track): 'left' | 'right' {
  return track === 1 ? 'right' : 'left';
}

/** What the door indicators show for a train state (decision 135): the station, arriving / departing, the door side. */
export function displayText(state: Train['state'], track: Track, t: T): DisplayText {
  const doors = t(doorSide(track) === 'right' ? 'display.doors.right' : 'display.doors.left');
  switch (state) {
    case 'approaching':
    case 'arriving':
      return { caption: t('display.arriving'), name: LIVE_STATION.name, note: doors };
    case 'doors_open':
    case 'boarding':
      return { caption: t('display.this'), name: LIVE_STATION.name, note: doors };
    default:
      return { caption: t('display.next'), name: NEXT_SOUTH.name, note: t('display.to', { name: TERMINUS_SOUTH.name }) };
  }
}

const FONT = '"Archivo Variable", "Archivo", system-ui, sans-serif';
const PAD = 18;

/** Generic amber-on-black indicator, no operator styling. Text is shrunk to fit, never cut. */
export function drawDisplay(ctx: CanvasRenderingContext2D, text: DisplayText): void {
  const fit = (s: string, weight: number, size: number, max: number): void => {
    let px = size;
    ctx.font = `${weight} ${px}px ${FONT}`;
    while (px > 12 && ctx.measureText(s).width > max) {
      px -= 2;
      ctx.font = `${weight} ${px}px ${FONT}`;
    }
  };
  const width = DISPLAY_W - 2 * PAD;
  ctx.fillStyle = '#0B0E12';
  ctx.fillRect(0, 0, DISPLAY_W, DISPLAY_H);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  fit(text.caption, 600, 26, width * 0.48);
  ctx.fillStyle = '#F2B33D';
  ctx.fillText(text.caption, PAD, 38);
  if (text.note) {
    ctx.textAlign = 'right';
    fit(text.note, 500, 24, width * 0.5);
    ctx.fillStyle = '#E6E9EC';
    ctx.fillText(text.note, DISPLAY_W - PAD, 38);
    ctx.textAlign = 'left';
  }
  fit(text.name, 700, 52, width);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(text.name, PAD, 102);
}

export interface DoorDisplay {
  /** Redraws only when the text changed. */
  show(text: DisplayText): void;
  dispose(): void;
}

/**
 * One canvas per consist on every `interior.display` screen of its cars (handoff: CanvasTexture flipY false as map and
 * emissiveMap). Both sides show the same text, so the node names (right/left flip on the trailing head car) do not matter.
 */
export function createDoorDisplay(cars: readonly Object3D[]): DoorDisplay | null {
  const screens: Mesh[] = [];
  for (const car of cars) {
    car.traverse((o) => {
      if ((o as Mesh).isMesh && o.parent?.userData['display'] === 'door-indicator') screens.push(o as Mesh);
      else if ((o as Mesh).isMesh && o.userData['display'] === 'door-indicator') screens.push(o as Mesh);
    });
  }
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  const ctx = canvas?.getContext('2d') ?? null;
  if (!screens.length || !canvas || !ctx) return null;
  canvas.width = DISPLAY_W;
  canvas.height = DISPLAY_H;
  const tex = new CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = SRGBColorSpace;
  const source = screens[0]!.material as MeshStandardMaterial;
  const material = source.clone();
  material.map = tex;
  material.emissiveMap = tex;
  material.emissive.set(0xffffff);
  material.emissiveIntensity = 1;
  const originals = new Map<Mesh, Material | Material[]>();
  for (const s of screens) {
    originals.set(s, s.material);
    s.material = material;
  }
  let last = '';
  return {
    show(text) {
      const key = `${text.caption}|${text.name}|${text.note}`;
      if (key === last) return;
      last = key;
      const draw = () => {
        if (last !== key) return;
        drawDisplay(ctx, text);
        tex.needsUpdate = true;
      };
      draw();
      // Once Archivo has loaded, draw again in it (the first draw may have used the fallback font).
      document.fonts?.load(`700 52px ${FONT}`).then(draw, () => {});
    },
    dispose() {
      for (const [s, m] of originals) s.material = m;
      tex.dispose();
      material.dispose();
    },
  };
}
