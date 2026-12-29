/** Of the scene, in metres. Without an import, so that scripts can use this file. */
type P3 = readonly [x: number, y: number, z: number];

/** What is drawn between these heights over a floor is in somebody's way. */
const BODY_M = [0.3, 1.8] as const;
/** The floor in fields of 10 cm. */
export const PER_M = 10;
/** Of the middle of a field. */
export const metres = (field: number): number => (field + 0.5) / PER_M;

/** What is left of a flat piece above (`side` 1) or below (-1) a height. */
const cut = (piece: readonly P3[], height: number, side: 1 | -1): P3[] =>
  piece.flatMap((p, i) => {
    const q = piece[(i + 1) % piece.length]!;
    const [a, b] = [side * (p[1] - height), side * (q[1] - height)];
    const crossed: P3[] = a * b < 0 ? [[p[0] + ((q[0] - p[0]) * a) / (a - b), height, p[2] + ((q[2] - p[2]) * a) / (a - b)]] : [];
    return a >= 0 ? [p, ...crossed] : crossed;
  });

/** Tells the fields in which a triangle shows at the height of a body over the floor `y`: along its edges, which for what stands upright is all of it. */
export function markDrawn(triangle: readonly P3[], y: number, mark: (i: number, k: number) => void): void {
  const [low, high] = [y + BODY_M[0], y + BODY_M[1]];
  if (triangle.every((p) => p[1] < low) || triangle.every((p) => p[1] > high)) return;
  const piece = cut(cut(triangle, low, 1), high, -1);
  piece.forEach((p, n) => {
    const q = piece[(n + 1) % piece.length]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[2] - p[2]) * PER_M * 2));
    for (let s = 0; s < steps; s++) mark(Math.floor((p[0] + ((q[0] - p[0]) * s) / steps) * PER_M), Math.floor((p[2] + ((q[2] - p[2]) * s) / steps) * PER_M));
  });
}
