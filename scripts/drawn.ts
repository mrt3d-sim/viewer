// What the station model draws at the height of a body, for the test of what is solid (src/obstacles):
//
//   node scripts/drawn.ts <viewerUrl>
//
// Writes src/obstacles/drawn.json: for each floor the fields of 10 cm in which something shows between 0.3 and 1.8 m over it, row by row: [z, first x, how many, how many free, how many, …].
// CI has no model, so the record is kept in the repo. Make it anew from a finished mock build with the real assets when something in the station has changed its place or its size.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { markDrawn, metres } from '../src/obstacles/drawnCells.ts';
import { CONCOURSE_PUBLIC, CONCOURSE_Y, facilityRect, grow, inRect, PASSAGES, PLATFORM_EDGE, PLATFORM_LENGTH, PLATFORM_Y, STREET_Y, WELLS, type Rect } from '../src/scene/layout.ts';

type P3 = [x: number, y: number, z: number];
interface Hooks {
  __viewer: { ready: boolean; look(pose: { eye: P3; target: P3 }, floor: string): void };
  __scenes: { getObjectByName(name: string): object | undefined }[];
  __THREE_DEVTOOLS__: EventTarget;
}

const [url] = process.argv.slice(2);
if (!url) {
  console.error('usage: drawn.ts <viewerUrl>');
  process.exit(2);
}

/** From each floor the viewer leaves out something of the others: three looks show all of it. */
const LOOKS: Record<string, { eye: P3; target: P3 }> = {
  platform: { eye: [-40, 1.6, 3], target: [0, 1.6, 3] },
  concourse: { eye: [-20, 9.6, 0], target: [10, 9.4, 0] },
  street: { eye: [-192.1, 19.65, -22], target: [-150, 19, -22] },
};
/** People, trains and the doors that open for them, bags; the street, which its own test looks at. */
const NOT = 'crowd-(concourse|entrance|wheelchair|1|2)(/|$)|walkers/|shades|trains/|psd-panel-leaf|/bag/|^world';

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
await page.addInitScript(() => {
  const w = window as unknown as Hooks;
  w.__scenes = [];
  w.__THREE_DEVTOOLS__ = new EventTarget();
  w.__THREE_DEVTOOLS__.addEventListener('observe', (e) => {
    const { detail } = e as CustomEvent<Hooks['__scenes'][number] & { isScene?: boolean }>;
    if (detail.isScene) w.__scenes.push(detail);
  });
  localStorage.setItem('tour', 'seen');
});
await page.goto(`${url}?testHooks=1&fixture=pm`);
await page.waitForFunction(() => (window as unknown as Hooks).__viewer?.ready && document.querySelector('.world-credit'), null, { timeout: 120_000 });

/** Where somebody walks, with the walls round it; in the street only round what leads down. */
const floorOf = (name: string, y: number, places: readonly Rect[], round: number) => ({ name, y, rects: places.map((r) => grow(r, round)), rows: new Map<number, Set<number>>() });
const floors = [
  floorOf('platform', PLATFORM_Y, [{ x: [-PLATFORM_LENGTH / 2, PLATFORM_LENGTH / 2], z: [-PLATFORM_EDGE, PLATFORM_EDGE] }], 0.1),
  floorOf('concourse', CONCOURSE_Y, [...CONCOURSE_PUBLIC, ...Object.values(PASSAGES).flat()], 0.1),
  floorOf('street', STREET_Y, [...WELLS, facilityRect('LFT-2'), facilityRect('LFT-3')], 1),
];
for (const [name, pose] of Object.entries(LOOKS)) {
  await page.evaluate(({ pose, name }) => (window as unknown as Hooks).__viewer.look(pose, name), { pose, name });
  await page.waitForTimeout(4000);
  const drawn = await page.evaluate(
    ({ heights, not }) => {
      // three's own types are not here: only what is read of them.
      type Attribute = { count: number; getX(i: number): number };
      type Vector = { x: number; y: number; z: number; clone(): Vector; fromBufferAttribute(a: Attribute, i: number): Vector; applyMatrix4(m: Matrix): Vector };
      type Matrix = { clone(): Matrix; multiplyMatrices(a: Matrix, b: Matrix): Matrix };
      type Node = {
        name: string; parent: Node | null; isMesh?: boolean; isInstancedMesh?: boolean; count: number; layers: { mask: number }; position: Vector; matrixWorld: Matrix; getMatrixAt(i: number, m: Matrix): void;
        material: { colorWrite: boolean; visible: boolean; transparent: boolean; opacity: number }; geometry: { index: Attribute | null; attributes: { position?: Attribute } };
        updateMatrixWorld(force: boolean): void; traverseVisible(look: (o: Node) => void): void;
      };
      const scene = (window as unknown as Hooks).__scenes.find((s) => s.getObjectByName('station')) as unknown as Node;
      scene.updateMatrixWorld(true);
      const skip = new RegExp(not);
      const nameOf = (o: Node | null): string => (o ? [nameOf(o.parent), o.name].filter(Boolean).join('/') : '');
      const found: number[] = [];
      scene.traverseVisible((mesh) => {
        const position = mesh.geometry?.attributes.position;
        if (!mesh.isMesh || !position || mesh.layers.mask !== 1 || skip.test(nameOf(mesh))) return;
        const material = [mesh.material].flat()[0]!;
        if (!material.colorWrite || !material.visible || (material.transparent && material.opacity === 0)) return;
        const { index } = mesh.geometry;
        const p = mesh.position.clone();
        const [place, own] = [mesh.matrixWorld.clone(), mesh.matrixWorld.clone()];
        for (let n = 0; n < (mesh.isInstancedMesh ? mesh.count : 1); n++) {
          if (mesh.isInstancedMesh) {
            mesh.getMatrixAt(n, own);
            place.multiplyMatrices(mesh.matrixWorld, own);
          }
          for (let i = 0; i < (index ?? position).count; i += 3) {
            const corners = [0, 1, 2].flatMap((c) => {
              p.fromBufferAttribute(position, index ? index.getX(i + c) : i + c).applyMatrix4(place);
              return [p.x, p.y, p.z];
            });
            const ys = [corners[1]!, corners[4]!, corners[7]!];
            if (heights.some((y) => Math.max(...ys) > y + 0.3 && Math.min(...ys) < y + 1.8)) found.push(...corners.map((v) => Math.round(v * 1000) / 1000));
          }
        }
      });
      return found;
    },
    { heights: floors.map(({ y }) => y), not: NOT },
  );
  for (let t = 0; t < drawn.length; t += 9) {
    const triangle = [0, 3, 6].map((c) => drawn.slice(t + c, t + c + 3) as P3);
    for (const { y, rects, rows } of floors) {
      markDrawn(triangle, y, (i, k) => {
        if (rects.some((r) => inRect(r, metres(i), metres(k)))) (rows.get(k) ?? rows.set(k, new Set()).get(k)!).add(i);
      });
    }
  }
}
await browser.close();

/** The fields of one z: where the first one lies, then how many show something, how many do not, and so on. */
function row(k: number, fields: ReadonlySet<number>): number[] {
  const xs = [...fields].sort((a, b) => a - b);
  const runs = [k, xs[0]!];
  let from = xs[0]!;
  xs.forEach((x, n) => {
    const next = xs[n + 1];
    if (next === x + 1) return;
    runs.push(x + 1 - from);
    if (next !== undefined) runs.push(next - x - 1);
    from = next ?? from;
  });
  return runs;
}
const lines = floors.map(({ name, rows }) => {
  console.log(name, [...rows.values()].reduce((sum, { size }) => sum + size, 0), 'fields');
  return `"${name}": [\n${[...rows].sort(([a], [b]) => a - b).map(([k, fields]) => JSON.stringify(row(k, fields))).join(',\n')}\n]`;
});
writeFileSync(join(import.meta.dirname, '../src/obstacles/drawn.json'), `{\n${lines.join(',\n')}\n}\n`);
