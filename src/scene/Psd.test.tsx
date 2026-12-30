import { Group, Mesh, MeshStandardMaterial, PlaneGeometry, type InstancedMesh } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider';
import { Psd } from './Psd';
import { mountScene } from './testRoot';

afterEach(() => vi.restoreAllMocks());

it('over each screen door stands where the trains go, on both models', async () => {
  const said = new Map<HTMLCanvasElement, string>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return { fillRect() {}, measureText: () => ({ width: 0 }), fillText: (word: string) => said.set(this, word) } as never;
  });
  const panel = (name: string) => new Group().add(Object.assign(new Mesh(new PlaneGeometry(), new MeshStandardMaterial()), { name, userData: { display: 'destination' } }));
  const root = await mountScene(<I18nProvider initialLang="id"><Psd panel={panel('far')} near={panel('near')} /></I18nProvider>, [0, 2, 0], [0, 2, 6]);
  const signs = (root.state.scene.getObjectsByProperty('isMesh', true) as InstancedMesh<PlaneGeometry, MeshStandardMaterial>[]).map(({ name, material }) => [name, said.get(material.map!.image as HTMLCanvasElement)]);
  expect(signs).toEqual(Array(2).fill([['far', 'Tujuan Lebak Bulus'], ['near', 'Tujuan Lebak Bulus']]).flat());
  root.unmount();
});
