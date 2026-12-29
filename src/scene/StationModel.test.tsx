import { act } from '@testing-library/react';
import { Group, Mesh, MeshStandardMaterial, NoBlending, PlaneGeometry, type Object3D } from 'three';
import { afterEach, expect, it } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider';
import { SelectionProvider } from '../selection/SelectionProvider';
import { createSelectionStore } from '../selection/selection';
import { createStationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { setShellView } from './cutaway';
import { PLATFORM_HEIGHT } from './layout';
import { createPlaceholderAssets } from './Placeholders';
import { StationModel } from './StationModel';
import { mountScene, type TestRoot } from './testRoot';

let root: TestRoot;
afterEach(() => {
  setShellView('solid');
  root.unmount();
});

const store = createStationStore();
const selection = createSelectionStore();
const model = (assets: Partial<ReturnType<typeof createPlaceholderAssets>>) => (
  <I18nProvider>
    <StoreProvider store={store}>
      <SelectionProvider store={selection}>
        <StationModel assets={{ ...createPlaceholderAssets(), crowd: null, ...assets }} covered={false} />
      </SelectionProvider>
    </StoreProvider>
  </I18nProvider>
);

/** The meshes under this name that the next picture shows. */
function shown(name: string): number {
  // The cutaway follows the view from the second one on.
  for (let i = 0; i < 2; i++) act(() => root.state.advance(0.01));
  const visible = (o: Object3D | null): boolean => !o || (o.visible && visible(o.parent));
  return (root.state.scene.getObjectByName(name)?.getObjectsByProperty('isMesh', true) ?? []).filter(visible).length;
}

it('has the plates round the heads of the columns with the light of the rooms, and without them where a view opens the ceiling', async () => {
  const geometry = new PlaneGeometry(126, 10).rotateX(Math.PI / 2).translate(0, PLATFORM_HEIGHT, 0);
  geometry.setAttribute('uv1', geometry.attributes['uv']!);
  const shell = new Group().add(Object.assign(new Mesh(geometry, new MeshStandardMaterial()), { name: 'SHELL-platform-ceiling' }));
  root = await mountScene(model({ shell, lit: false }), [0, 10, 0], [0, 8, 5]);
  expect(shown('SHELL-column-heads'), 'before the first picture they would only hold it up').toBe(0);
  // The page may open on a floor seen from above, and the light comes then.
  setShellView('platform');
  expect(shown('SHELL-column-heads')).toBe(0);
  root.render(model({ shell, lit: true }));
  for (const [view, plates] of [['platform', 0], ['solid', 1], ['all', 0], ['concourse', 0], ['solid', 1]] as const) {
    setShellView(view);
    expect(shown('SHELL-column-heads'), view).toBe(plates);
  }
});

it('has the sorted bins with the furniture, not before', async () => {
  const { 'waste-bin': late, ...props } = createPlaceholderAssets().props;
  root = await mountScene(model({ props }), [0, 10, 0], [0, 8, 5]);
  expect(shown('sorted-bins')).toBe(0);
  root.render(model({ props: { ...props, 'waste-bin': late } }));
  expect(shown('sorted-bins')).toBe(2);
});

it('shows from the street what one sees down its stairs and lifts, and nothing else of the station; the ground is opaque and ends in the sky', async () => {
  root = await mountScene(model({}), [0, 30, -60], [0, 18, 0]);
  setShellView('street');
  for (const name of ['escalator-concourse', 'lift-street', 'plain-gates', 'planter', 'crowd-wheelchair']) expect(shown(name), name).toBeGreaterThan(0);
  for (const name of ['escalator', 'lift', 'gates', 'security-checks', 'sorted-bins', 'psd', 'tvm']) expect(shown(name), name).toBe(0);
  const { material } = root.state.scene.getObjectByName('SHELL-street') as Mesh<PlaneGeometry, MeshStandardMaterial>;
  expect([material.blending, material.customProgramCacheKey()]).toEqual([NoBlending, expect.stringContaining('ends in the sky')]);
});
