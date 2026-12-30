import { CanvasTexture, SRGBColorSpace, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import type { Train } from '../contracts/types';
import type { MessageKey, MessageParams } from '../i18n/I18nProvider';
import { goesTo, LINE, LIVE_STATION } from '../reference/stations';
import { mirrorPlatform } from '../scene/FloorMirror';
import type { Track } from '../scene/layout';

export interface DisplayText {
  caption: string;
  name: string;
  /** Door side or destination; empty for none. */
  note: string;
  /** Where the train goes, on both ends of it and on its sides. */
  to: string;
}

type T = (key: MessageKey, params?: MessageParams) => string;

const here = LINE.stations.findIndex((s) => s.id === LIVE_STATION.id);
/** Line order runs south to north and Bundaran HI is the northern terminus: trains come from and leave toward the south. */
const NEXT_SOUTH = LINE.stations[here - 1] ?? LIVE_STATION;

/**
 * Door side for a train heading north into the terminus: track 1 lies west of the island platform and track 2 east
 * (decision 30, `assumption`), and facing north (+X) east (+Z) is on the right.
 */
export function doorSide(track: Track): 'left' | 'right' {
  return track === 1 ? 'right' : 'left';
}

/** What the door indicators show for a train state (decision 135): the station, arriving / departing, the door side; and what its ends do. */
export function displayText(state: Train['state'], track: Track, t: T): DisplayText {
  const doors = t(doorSide(track) === 'right' ? 'display.doors.right' : 'display.doors.left');
  const to = goesTo(state);
  switch (state) {
    case 'approaching':
    case 'arriving':
      return { caption: t('display.arriving'), name: LIVE_STATION.name, note: doors, to };
    case 'doors_open':
    case 'boarding':
      return { caption: t('display.this'), name: LIVE_STATION.name, note: doors, to };
    default:
      return { caption: t('display.next'), name: NEXT_SOUTH.name, note: t('display.to', { name: to }), to };
  }
}

const FONT = '"Archivo Variable", "Archivo", system-ui, sans-serif';
const DISPLAY_W = 512;
const PAD = 18;
const WIDTH = DISPLAY_W - 2 * PAD;
const AMBER = '#F2B33D';

/** Text is shrunk to fit, never cut. */
function fit(ctx: CanvasRenderingContext2D, s: string, weight: number, size: number, max: number): void {
  let px = size;
  ctx.font = `${weight} ${px}px ${FONT}`;
  while (px > 12 && ctx.measureText(s).width > max) {
    px -= 2;
    ctx.font = `${weight} ${px}px ${FONT}`;
  }
}

function drawDoors(ctx: CanvasRenderingContext2D, text: DisplayText): void {
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  fit(ctx, text.caption, 600, 26, WIDTH * 0.48);
  ctx.fillStyle = AMBER;
  ctx.fillText(text.caption, PAD, 38);
  if (text.note) {
    ctx.textAlign = 'right';
    fit(ctx, text.note, 500, 24, WIDTH * 0.5);
    ctx.fillStyle = '#E6E9EC';
    ctx.fillText(text.note, DISPLAY_W - PAD, 38);
    ctx.textAlign = 'left';
  }
  fit(ctx, text.name, 700, 52, WIDTH);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(text.name, PAD, 102);
}

function drawDestination(ctx: CanvasRenderingContext2D, { to }: DisplayText): void {
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  fit(ctx, to, 700, 62, WIDTH);
  ctx.fillStyle = AMBER;
  ctx.fillText(to, DISPLAY_W / 2, 38);
}

/** The screens of the cars by what the model says of them, as wide as the canvas: 4 : 1 over the doors, 7.2 : 1 on the nose and on the sides. Generic amber-on-black indicators, no operator styling. */
const SCREENS: Readonly<Record<string, { height: number; draw: (ctx: CanvasRenderingContext2D, text: DisplayText) => void }>> = {
  'door-indicator': { height: 128, draw: drawDoors },
  destination: { height: 71, draw: drawDestination },
};

export interface Displays {
  /** Redraws only when the text changed. */
  show(text: DisplayText): void;
  dispose(): void;
}

/**
 * One canvas for each kind of screen on all of these cars (handoff: CanvasTexture flipY false as map and emissiveMap). Both sides show the same text, so the node names
 * (right/left flip on the trailing head car) do not matter.
 */
export function createDisplays(cars: readonly Object3D[]): Displays {
  const all = Object.keys(SCREENS).flatMap((kind) => createDisplay(cars, kind) ?? []);
  return { show: (text) => all.forEach((d) => d.show(text)), dispose: () => all.forEach((d) => d.dispose()) };
}

function createDisplay(cars: readonly Object3D[], kind: string): Displays | null {
  const screens: Mesh[] = [];
  for (const car of cars) {
    car.traverse((o) => {
      if (!(o as Mesh).isMesh || (o.userData['display'] ?? o.parent?.userData['display']) !== kind) return;
      // Flat on a wall: its shadow is that of the wall, and would be one more draw in each map.
      o.castShadow = false;
      screens.push(o as Mesh);
    });
  }
  const { height, draw: write } = SCREENS[kind]!;
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  const ctx = canvas?.getContext('2d') ?? null;
  if (!screens.length || !canvas || !ctx) return null;
  canvas.width = DISPLAY_W;
  canvas.height = height;
  const tex = new CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = SRGBColorSpace;
  const source = screens[0]!.material as MeshStandardMaterial;
  const material = source.clone();
  // A copy has none of it: beside the parts round it a sign was grey.
  mirrorPlatform(material);
  material.map = tex;
  material.emissiveMap = tex;
  material.emissive.set(0xffffff);
  material.emissiveIntensity = 1;
  // `Trains` pushes the inside of a car back a little: with that the sign on the nose went behind the glass it lies on.
  material.polygonOffset = false;
  const originals = new Map<Mesh, Material | Material[]>();
  for (const s of screens) {
    originals.set(s, s.material);
    s.material = material;
  }
  let last = '';
  return {
    show(text) {
      const key = Object.values(text).join('|');
      if (key === last) return;
      last = key;
      const draw = () => {
        if (last !== key) return;
        ctx.fillStyle = '#0B0E12';
        ctx.fillRect(0, 0, DISPLAY_W, height);
        write(ctx, text);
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
