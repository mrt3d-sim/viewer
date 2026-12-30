import { Mesh, MeshStandardMaterial, PlaneGeometry, Raycaster, Vector3, type Group } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setShellView } from '../scene/cutaway';
import { TRACK_Z, type Track, type Vec3 } from '../scene/layout';
import { choosePick, outlineRegistry } from '../scene/picking';
import { createPlaceholderAssets } from '../scene/Placeholders';
import { mountScene } from '../scene/testRoot';
import { Consist } from './Consist';
import { CLIP_X } from './trackMath';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
  setShellView('solid');
});

/** A consist centred at `centre`, hit by rays through Consist's own raycast. */
async function consistAt(track: Track, centre: number, doubleSided = false) {
  const { props } = createPlaceholderAssets();
  const [head, middle] = [props['ratangga-head'], props['ratangga-middle']];
  if (doubleSided) {
    for (const car of [head, middle]) {
      car.traverse((o) => {
        const { material } = o as Mesh;
        if (material && !Array.isArray(material)) material.side = 2;
      });
    }
  }
  let group: Group | null = null;
  const register = (_: string, g: Group | null): void => {
    group ??= g;
  };
  const root = await mountScene(
    <Consist id="TS-11" track={track} models={{ head, middle, looks: {} }} near={null} ready={{ current: false }} register={register} display={{ caption: '', name: '', note: '', to: '' }} ahead={1} glow={null} />,
    [0, 10, 60],
    [0, 0, 0],
  );
  cleanups.push(root.unmount);
  group!.position.x = centre;
  group!.visible = true;
  root.state.scene.updateMatrixWorld(true);
  return (from: Vec3, through: Vec3) => {
    const eye = new Vector3(...from);
    const ray = new Raycaster(eye, new Vector3(...through).sub(eye).normalize());
    return choosePick(ray.intersectObject(root.state.scene, true));
  };
}

const TRAIN = { kind: 'train', id: 'TS-11' };

it('the cars close by are outlined with the others and say the same on their screens; the nose says where the train goes', async () => {
  const said = new Map<HTMLCanvasElement, string[]>();
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const words: string[] = [];
    said.set(this, words);
    return { fillRect: () => (words.length = 0), measureText: () => ({ width: 0 }), fillText: (word: string) => words.push(word) } as never;
  });
  cleanups.push(() => canvas.mockRestore());
  const models = () => {
    const { props } = createPlaceholderAssets();
    const screen = (display: string) => Object.assign(new Mesh(new PlaneGeometry(), new MeshStandardMaterial({ polygonOffset: true })), { userData: { display } });
    return { head: props['ratangga-head'].add(screen('destination')), middle: props['ratangga-middle'].add(screen('door-indicator')), looks: {} };
  };
  const [far, near, ready, register] = [models(), models(), { current: true }, () => undefined];
  const train = (name: string, to: string) => <Consist id="TS-11" track={1} models={far} near={near} ready={ready} register={register} display={{ caption: 'Next', name, note: '', to }} ahead={1} glow={null} />;
  const root = await mountScene(train('A', 'B'), [0, 10, 60], [0, 0, 0]);
  cleanups.push(root.unmount);
  const cars = outlineRegistry.get('train:TS-11')!;
  expect(cars).toHaveLength(12);
  const screens = (display: string) =>
    cars.flatMap((car) => car.getObjectsByProperty('isMesh', true) as Mesh<PlaneGeometry, MeshStandardMaterial>[]).filter(({ userData }) => userData['display'] === display).map(({ material }) => material);
  const words = (display: string) => screens(display).map(({ map }) => said.get(map!.image as HTMLCanvasElement));
  expect(screens('destination').filter(({ polygonOffset }) => polygonOffset), 'it does not go behind its glass').toEqual([]);
  expect(words('destination')).toEqual(Array(4).fill(['B']));
  expect(words('door-indicator')).toEqual(Array(8).fill(['Next', 'A']));
  root.render(train('C', 'D'));
  expect(words('destination')).toEqual(Array(4).fill(['D']));
  expect(words('door-indicator')).toEqual(Array(8).fill(['Next', 'C']));
});

describe.each(['all', 'platform', 'solid'] as const)('Consist picking, view %s', (view) => {
  describe.each([1, 2] as const)('track %s', (track) => {
    const z = TRACK_Z[track];

    it.each([1, -1])('only the part drawn inside the end wall on the %s side is picked', async (end) => {
      setShellView(view);
      const wall = end === 1 ? CLIP_X[1] : CLIP_X[0];
      const pick = await consistAt(track, wall);
      // From both sides and from above, at places along the 120 m box.
      const views: ((x: number) => [Vec3, Vec3])[] = [
        (x) => [[x, 1, z + 40], [x, 1, z]],
        (x) => [[x, 1, z - 40], [x, 1, z]],
        (x) => [[x, 40, z], [x, 1, z]],
      ];
      for (const view of views) {
        for (const d of [-58, -20, -0.5]) expect(pick(...view(wall + end * d)), `drawn at ${wall + end * d}`).toEqual(TRAIN);
        for (const d of [0.5, 10, 55]) expect(pick(...view(wall + end * d)), `clipped at ${wall + end * d}`).toBeNull();
      }
    });

    it('a consist wholly inside is picked along all of it', async () => {
      setShellView(view);
      const pick = await consistAt(track, 0);
      for (const x of [-59.5, 0, 59.5]) expect(pick([x, 40, z], [x, 1, z]), `${x}`).toEqual(TRAIN);
    });

    it('the cut end is picked only where the cars show their inside', async () => {
      setShellView(view);
      // Into the cut from beyond the wall, leaving through the far side inside the station.
      const wall = CLIP_X[1];
      const ray: [Vec3, Vec3] = [[wall + 20, 1.5, z + 2], [wall - 2, 1.5, z - 0.2]];
      expect((await consistAt(track, wall, true))(...ray), 'double-sided cars').toEqual(TRAIN);
      while (cleanups.length) cleanups.pop()?.();
      expect((await consistAt(track, wall))(...ray), 'single-sided cars').toBeNull();
    });
  });
});
