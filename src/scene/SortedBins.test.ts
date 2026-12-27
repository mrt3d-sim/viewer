import { Box3, BoxGeometry, Group, Mesh, MeshStandardMaterial, Raycaster, Vector3, type Intersection } from 'three';
import { describe, expect, it } from 'vitest';
import { AMBIENT_FOOTPRINT, AMBIENT_PROPS, CONCOURSE_OBSTACLES, CONCOURSE_PUBLIC, CONCOURSE_Y, containsRect, facilityRect, footprint, grow, HALL_COLUMNS, HALL_ROOMS, overlaps, PASSAGES, SECURITY_RECTS, SORTED_BIN_RECTS, SORTED_BINS, WHEELCHAIR_RECTS } from './layout';
import { drawSign, SIGN_MM, sortedBins } from './SortedBins';

const steel = Object.assign(new Mesh(new BoxGeometry(), new MeshStandardMaterial()), { name: 'ticket-gate-body', castShadow: true, receiveShadow: true });
const [body, fronts] = sortedBins(new Group().add(steel));

/** What `drawSign` draws, in the order it does: coloured fields and words. */
const drawn: { color: string; x: number; y: number; wide: number; high: number; words: { text: string; color: string; px: number }[] }[] = [];
const pen = {
  fillStyle: '',
  font: '',
  fillRect(x: number, y: number, wide: number, high: number) {
    drawn.push({ color: this.fillStyle, x, y, wide, high, words: [] });
  },
  fillText(text: string, x: number, y: number) {
    const on = drawn.filter((field) => x > field.x && x < field.x + field.wide && y > field.y && y < field.y + field.high).at(-1)!;
    on.words.push({ text, color: this.fillStyle, px: Number(/(\d+)px/.exec(this.font)![1]) });
  },
};
drawSign(pen as unknown as CanvasRenderingContext2D);
const [dark, ...fields] = drawn;
/** The colour in the picture that a point of the fronts shows. */
const shown = ({ uv }: Intersection): string => drawn.filter(({ x, y, wide, high }) => uv!.x * SIGN_MM[0] >= x && uv!.x * SIGN_MM[0] <= x + wide && (1 - uv!.y) * SIGN_MM[1] >= y && (1 - uv!.y) * SIGN_MM[1] <= y + high).at(-1)!.color;

/** Relative luminance in the picture, where the lamps of the hall make a colour about twice as bright. */
const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return Math.min(1, 2 * (0.2126 * r + 0.7152 * g + 0.0722 * b));
};

it('has the four kinds of the rule of 2026 from left to right, in their colours, Indonesian large and English below, to be read under the lamps of the hall too', () => {
  expect(fields.map(({ words }) => words.map(({ text }) => text))).toEqual([['Organik', 'Organic'], ['Anorganik', 'Recyclable'], ['B3', 'Hazardous'], ['Residu', 'Residual']]);
  expect(fields.map(({ x }) => x)).toEqual([...fields].map(({ x }) => x).sort((a, b) => a - b));
  const channels = fields.map(({ color }) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) as [number, number, number]);
  const [green, yellow, red, grey] = channels as [[number, number, number], [number, number, number], [number, number, number], [number, number, number]];
  expect(green[1]).toBeGreaterThan(1.5 * Math.max(green[0], green[2]));
  expect(Math.min(yellow[0], yellow[1])).toBeGreaterThan(3 * yellow[2]);
  expect(red[0]).toBeGreaterThan(3 * Math.max(red[1], red[2]));
  expect(Math.max(...grey) - Math.min(...grey)).toBeLessThan(20);
  for (const { color, words } of fields) {
    const [indonesian, english] = words as [(typeof words)[number], (typeof words)[number]];
    expect(indonesian.px).toBeGreaterThan(1.5 * english.px);
    for (const word of words) {
      const [low, high] = [luminance(word.color), luminance(color)].sort((a, b) => a - b) as [number, number];
      expect((high + 0.05) / (low + 0.05), word.text).toBeGreaterThan(4.5);
    }
  }
});

describe.each(SORTED_BINS.map((pose, i) => [i === 0 ? 'before the ticket machines' : 'on the way from Entrance B', pose, SORTED_BIN_RECTS[i]!] as const))('%s', (_, { position, yaw }, rect) => {
  const place = footprint(position[0], position[2], [1.8, 0.46], yaw);
  const forth = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  /** What an eye sees that stands before it, so far to the right of its middle and so high over the floor. */
  const seen = (along: number, high: number): Intersection => {
    const eye = new Vector3(...position).addScaledVector(forth, 1.5).addScaledVector(right, along).add(new Vector3(0, high, 0));
    return new Raycaster(eye, forth.clone().negate()).intersectObjects([body, fronts])[0]!;
  };
  const colorAt = (along: number, high: number): string => {
    const hit = seen(along, high);
    return hit.object === body ? 'steel' : shown(hit);
  };

  it('stands at the wall in its measures, on a floor for everybody, clear of all else, with a metre before it that people leave free', () => {
    const size = new Box3().setFromObject(body).union(new Box3().setFromObject(fronts));
    expect(size.min.y).toBeCloseTo(CONCOURSE_Y);
    expect(size.max.y).toBeCloseTo(CONCOURSE_Y + 1.26);
    expect([seen(-0.89, 0.5), seen(0.89, 0.5)].map(({ object }) => object)).toEqual([body, body]);
    expect(Math.min(...[-0.89, 0.89].map((along) => seen(along, 0.5).distance))).toBeCloseTo(1.5 - 0.23);
    expect(containsRect(grow(rect, 1e-6), place)).toBe(true);
    const before = footprint(position[0] + forth.x * 0.73, position[2] + forth.z * 0.73, [1.8, 1], yaw);
    expect(CONCOURSE_OBSTACLES.some((r) => containsRect(grow(r, 1e-6), before))).toBe(true);
    const floors = [...CONCOURSE_PUBLIC, ...Object.values(PASSAGES).flat()];
    expect(floors.some((r) => containsRect(r, rect))).toBe(true);
    // Its back is less than a hand from a wall.
    expect(floors.some((r) => containsRect(r, footprint(position[0] - forth.x * 0.1, position[2] - forth.z * 0.1, [1.8, 0.46], yaw)))).toBe(false);
    const props = (Object.keys(AMBIENT_FOOTPRINT) as (keyof typeof AMBIENT_FOOTPRINT)[]).flatMap((id) => AMBIENT_PROPS[id].filter((p) => p.position[1] >= CONCOURSE_Y).map((p) => footprint(p.position[0], p.position[2], AMBIENT_FOOTPRINT[id], p.yaw)));
    expect([...props, ...SECURITY_RECTS, ...HALL_COLUMNS, ...HALL_ROOMS, ...WHEELCHAIR_RECTS.slice(2), facilityRect('GATE-1'), facilityRect('GATE-2')].filter((r) => overlaps(r, rect))).toEqual([]);
  });

  it('has a back, because the views from above look at it from behind its wall', () => {
    for (const i of [0, 1, 2, 3]) {
      const behind = new Vector3(...position).addScaledVector(forth, -1).addScaledVector(right, (i - 1.5) * 0.45).add(new Vector3(0, 0.5, 0));
      expect(new Raycaster(behind, forth).intersectObjects([body, fronts])[0]?.distance, `${i}`).toBeCloseTo(1 - 0.23 + 0.02);
    }
  });

  it('shows each kind in its colour, on its door and behind its word', () => {
    for (const [i, { color }] of fields.entries()) {
      const middle = (i - 1.5) * 0.45;
      expect(colorAt(middle, 0.3), `${i}`).toBe(color);
      expect(colorAt(middle - 0.19, 1.14), `${i}`).toBe(color);
    }
    // The steel between two of them.
    expect([-0.45, 0, 0.45].map((along) => colorAt(along, 0.5))).toEqual(['steel', 'steel', 'steel']);
  });

  it('has a square flap, a round hole, a small round hole and a flat slot', () => {
    /** Half the width and half the height of what is not coloured round the middle of the opening. */
    const open = (i: number, wanted: string): [number, number] => {
      const middle = (i - 1.5) * 0.45;
      const reach = (at: (r: number) => string): number => Array.from({ length: 200 }, (_, k) => k / 1000).filter((r) => at(r) === wanted).at(-1)!;
      return [reach((r) => colorAt(middle + r, 0.7825)), reach((r) => colorAt(middle, 0.7825 + r))];
    };
    const [hole, small, slot] = [open(1, dark!.color), open(2, dark!.color), open(3, dark!.color)];
    expect(colorAt(-0.675, 0.7825)).toBe('steel');
    expect(open(0, dark!.color)).toEqual([expect.closeTo(0.14, 2), expect.closeTo(0.14, 2)]);
    expect(hole).toEqual([expect.closeTo(0.1, 2), expect.closeTo(0.1, 2)]);
    expect(small).toEqual([expect.closeTo(0.055, 2), expect.closeTo(0.055, 2)]);
    expect(slot[0]).toBeGreaterThan(4 * slot[1]);
    // Round: nothing dark in the corner of the square round it.
    expect(colorAt(-0.225 + 0.09, 0.7825 + 0.09)).not.toBe(dark!.color);
    expect(colorAt(-0.675 + 0.135, 0.7825 + 0.13)).toBe(dark!.color);
  });
});

it('is two draws: the steel of the gates, which throws the shadow, and all that is painted', () => {
  expect(body.material).toBe(steel.material);
  expect([body, fronts].map((mesh) => [mesh.castShadow, mesh.receiveShadow])).toEqual([[true, true], [false, true]]);
});
