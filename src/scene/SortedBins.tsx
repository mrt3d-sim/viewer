import { useEffect, useMemo } from 'react';
import { ExtrudeGeometry, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, ShapeGeometry, type BufferGeometry, type Object3D, type Shape } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { canvasTexture } from '../alerts/OutageMarkers';
import { SORTED_BINS } from './layout';
import { mergeParts } from './mergeParts';
import { box, rounded, tube } from './shapes';

/** All in metres, round the middle of its place on the floor: the front looks to +Z, its left is -X. Sizes and shades are an `assumption`, by eye. */
const [WIDE, DEEP, HIGH, SIGN] = [1.8, 0.46, 1.02, 0.24];
/** One of the four, the steel round its front, and how high the feet are. */
const [PART, EDGE, FEET] = [WIDE / 4, 0.015, 0.07];
/** The coloured fronts lie a little behind the steel, and what is dark a little behind them. */
const [FRONT, INSIDE] = [DEEP / 2 - 0.015, DEEP / 2 - 0.075];
/** The front has a door below and above it a face with the opening in its middle. */
const DOOR = [FEET + EDGE, 0.554] as const;
const FACE = [0.56, HIGH - EDGE] as const;
const FACE_Y = (FACE[0] + FACE[1]) / 2;

const DARK = '#111721';
const WHITE = '#FFFFFF';
/**
 * The four kinds and colours of the governor's instruction 5 of 2026 (docs/notes.md "Sorted bins"), from left to right. The lamps of the hall make every
 * colour about twice as bright: these are so dark that the words stand out there too. `opening`: width, height and the radius of its corners.
 */
const KINDS = [
  { words: ['Organik', 'Organic'], color: '#135E2C', ink: WHITE, opening: [0.28, 0.28, 0.02] },
  { words: ['Anorganik', 'Recyclable'], color: '#D9A90C', ink: DARK, opening: [0.2, 0.2, 0.1] },
  { words: ['B3', 'Hazardous'], color: '#9E1E1C', ink: WHITE, opening: [0.11, 0.11, 0.055] },
  { words: ['Residu', 'Residual'], color: '#4C5259', ink: WHITE, opening: [0.3, 0.055, 0.0275] },
] as const;

const FONT = '"Archivo Variable", "Archivo", system-ui, sans-serif';
/** The picture of the sign, a pixel to the millimetre. All that is painted takes its colour from it. */
export const SIGN_MM = [WIDE * 1000, SIGN * 1000] as const;
const FIELD = { wide: 426, margin: 12 };

export function drawSign(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = DARK;
  ctx.fillRect(0, 0, ...SIGN_MM);
  ctx.textAlign = 'center';
  KINDS.forEach(({ words: [indonesian, english], color, ink }, i) => {
    const left = i * PART * 1000 + FIELD.margin;
    ctx.fillStyle = color;
    ctx.fillRect(left, FIELD.margin, FIELD.wide, SIGN_MM[1] - 2 * FIELD.margin);
    ctx.fillStyle = ink;
    ctx.font = `700 76px ${FONT}`;
    ctx.fillText(indonesian, left + FIELD.wide / 2, 118);
    ctx.font = `600 46px ${FONT}`;
    ctx.fillText(english, left + FIELD.wide / 2, 188);
  });
}

/** `outer` with the opening `inner`, `deep` to the front from 0, its edges blunted so that they catch the light. */
function ring(outer: Shape, inner: Shape, deep: number, curveSegments: number): BufferGeometry {
  const edge = 0.003;
  outer.holes.push(inner);
  return new ExtrudeGeometry(outer, { depth: deep - 2 * edge, bevelThickness: edge, bevelSize: edge, bevelOffset: -edge, bevelSegments: 1, curveSegments }).translate(0, 0, edge);
}

function steelPieces(): BufferGeometry[] {
  return KINDS.flatMap(({ opening: [wide, high, round] }, i) => {
    const high0 = HIGH - FEET;
    const rim = 0.018;
    const pieces = [
      ring(rounded(PART, high0, 0.006), rounded(PART - 2 * EDGE, high0 - 2 * EDGE, 0.004), DEEP, 1).translate(0, (FEET + HIGH) / 2, -DEEP / 2),
      ring(rounded(wide + 2 * rim, high + 2 * rim, round + rim), rounded(wide, high, round), 0.012, 4).translate(0, FACE_Y, FRONT - 0.002),
      tube([0.16, 0.42, FRONT], [0.16, 0.42, FRONT + 0.012], 0.013),
    ];
    // The flap, on its hinge.
    if (i === 0) pieces.push(box([-0.13, FACE_Y - 0.13, FRONT - 0.012], [0.13, FACE_Y + 0.13, FRONT - 0.004]), tube([-0.13, FACE_Y + 0.13, FRONT - 0.006], [0.13, FACE_Y + 0.13, FRONT - 0.006], 0.008));
    return pieces.map((piece) => piece.translate((i - 1.5) * PART, 0, 0));
  });
}

/** The piece in the one colour that the picture has there, so many millimetres from its top left corner. */
function inColor(piece: BufferGeometry, x: number, y: number): BufferGeometry {
  const uv = piece.attributes['uv']!;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, x / SIGN_MM[0], 1 - y / SIGN_MM[1]);
  return piece;
}

function paintedPieces(): BufferGeometry[] {
  // Between the first two fields.
  const dark = (piece: BufferGeometry): BufferGeometry => inColor(piece, PART * 1000, SIGN_MM[1] / 2);
  return [
    dark(box([0.04 - WIDE / 2, 0, 0.03 - DEEP / 2], [WIDE / 2 - 0.04, FEET, DEEP / 2 - 0.06])),
    dark(new PlaneGeometry(WIDE - 2 * EDGE, HIGH - FEET - 2 * EDGE).translate(0, (FEET + HIGH) / 2, INSIDE)),
    // The back: from above one looks over the wall behind it.
    dark(new PlaneGeometry(WIDE - 2 * EDGE, HIGH - FEET - 2 * EDGE).rotateY(Math.PI).translate(0, (FEET + HIGH) / 2, 0.02 - DEEP / 2)),
    // Right behind the slits between doors and faces, where one would see the steel of the sides at their ends.
    dark(new PlaneGeometry(WIDE - 2 * EDGE, 0.03).translate(0, (DOOR[1] + FACE[0]) / 2, FRONT - 0.003)),
    dark(box([-WIDE / 2, HIGH, -DEEP / 2], [WIDE / 2, HIGH + SIGN, 0.028 - DEEP / 2])),
    new PlaneGeometry(WIDE, SIGN).translate(0, HIGH + SIGN / 2, 0.03 - DEEP / 2),
    ...KINDS.flatMap(({ opening: [wide, high, round] }, i) => {
      const [face, door] = [FACE, DOOR].map(([from, to]) => rounded(PART - 2 * EDGE, to - from, 0.004)) as [Shape, Shape];
      // A little wider than the ring before it, whose edge would else show a thread of colour.
      face.holes.push(rounded(wide + 0.016, high + 0.016, round + 0.008));
      return [new ShapeGeometry(face, 4).translate(0, FACE_Y, FRONT), new ShapeGeometry(door, 1).translate(0, (DOOR[0] + DOOR[1]) / 2, FRONT)].map((piece) =>
        inColor(piece.translate((i - 1.5) * PART, 0, 0), i * PART * 1000 + FIELD.margin + 8, FIELD.margin + 8),
      );
    }),
  ];
}

/** The SORTED_BINS in two draws: the steel of the station's own gates, and all that is painted in one picture with the material of the station's signs. So there is no new shader program for them. */
export function sortedBins(cabinet: Object3D): [body: Mesh, painted: Mesh] {
  const steel = cabinet.getObjectByName('ticket-gate-body') as Mesh;
  const placed = (pieces: BufferGeometry[]): BufferGeometry[] =>
    SORTED_BINS.flatMap(({ position, yaw }) => pieces.map((piece) => piece.clone().applyMatrix4(new Matrix4().makeRotationY(yaw).setPosition(...position))));
  const [body] = mergeParts(placed(steelPieces()).map((piece) => Object.assign(new Mesh(piece, steel.material), { castShadow: true, receiveShadow: true }))) as [Mesh];
  const map = canvasTexture(drawSign, SIGN_MM);
  // Once more in the page's own face, when that comes later.
  document.fonts?.load(`700 80px ${FONT}`).then(() => {
    const ctx = (map.image as HTMLCanvasElement).getContext('2d');
    if (ctx) drawSign(ctx);
    map.needsUpdate = true;
  }, () => {});
  return [body, Object.assign(new Mesh(mergeGeometries(placed(paintedPieces())), new MeshStandardMaterial({ map })), { receiveShadow: true })];
}

/** Four bins in one body, at both ends of the hall. They have no ID and no state. */
export function SortedBins({ cabinet }: { cabinet: Object3D }) {
  const [body, painted] = useMemo(() => sortedBins(cabinet), [cabinet]);
  useEffect(
    () => () => {
      for (const { geometry } of [body, painted]) geometry.dispose();
      const material = painted.material as MeshStandardMaterial;
      material.map!.dispose();
      material.dispose();
    },
    [body, painted],
  );
  return (
    <group name="sorted-bins">
      <primitive object={body} />
      <primitive object={painted} />
    </group>
  );
}
