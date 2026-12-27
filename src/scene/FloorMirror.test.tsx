import { createRoot, extend } from '@react-three/fiber';
import { act } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider';
import { SelectionProvider } from '../selection/SelectionProvider';
import { createSelectionStore } from '../selection/selection';
import { createStationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { setShellView } from './cutaway';
import { FloorMirror, polishFloors, ROOMS } from './FloorMirror';
import { createPlaceholderAssets } from './Placeholders';
import { StationModel } from './StationModel';
import { mountScene } from './testRoot';
import { COME_MS } from './warmUp';

const [hall, platform] = ROOMS as [(typeof ROOMS)[0], (typeof ROOMS)[0]];

function floorOf(name: string): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ name, roughness: 0.5, lightMap: new THREE.Texture() });
  material.lightMapIntensity = 4;
  return material;
}

/** What three.js would compile, with the pieces of its own shader. */
function compiled(material: THREE.Material): THREE.WebGLProgramParametersWithUniforms {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.physical;
  const shader = { uniforms: {}, vertexShader, fragmentShader } as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

describe('polishFloors', () => {
  it('finds every piece of the shader of three.js that it changes', () => {
    const plain = compiled(new THREE.MeshStandardMaterial());
    for (const room of ROOMS) {
      const material = floorOf(room.floor);
      polishFloors([material]);
      const { vertexShader, fragmentShader, uniforms } = compiled(material);
      expect(vertexShader).toContain('varying vec4 vRoom;');
      expect(vertexShader).toContain('vRoom.w = ');
      for (const piece of ['vec3 mirrored()', 'roughnessFactor = mix(', 'radiance += mirrored()', 'directSpecular *= 1.0 - gloss']) expect(fragmentShader, piece).toContain(piece);
      expect(fragmentShader, 'the light map is read once').not.toContain('#include <lights_fragment_maps>');
      expect(fragmentShader.includes('diffuseColor.rgb *= mix(1.0, tiles()')).toBe(room.tiles);
      expect(Object.keys(uniforms)).toEqual(expect.arrayContaining(['roomPicture', 'roomLight', 'shine', 'grain']));
      expect(material.roughness, 'the see-through copies of the floors have no gloss').toBe(0.5);
    }
    expect(plain.fragmentShader).toBe(THREE.ShaderLib.physical.fragmentShader);
  });

  it('leaves all others alone, and gives each floor a program of its own', () => {
    const [wall, one, two] = [floorOf('mat.wall-paint@concourse'), floorOf(hall.floor), floorOf(platform.floor)];
    polishFloors([wall, one, two]);
    expect(compiled(wall).fragmentShader).toBe(THREE.ShaderLib.physical.fragmentShader);
    expect(new Set([wall, one, two].map((m) => m.customProgramCacheKey())).size).toBe(3);
  });
});

describe('FloorMirror', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setShellView('solid');
    delete document.documentElement.dataset['motion'];
  });

  const mesh = (name: string, material: THREE.Material = new THREE.MeshStandardMaterial()): THREE.Mesh => {
    const object = new THREE.Mesh(new THREE.BufferGeometry(), material);
    object.name = name;
    return object;
  };

  async function mount() {
    const floors = [floorOf(hall.floor), floorOf(platform.floor)] as const;
    const lamps = new THREE.MeshStandardMaterial({ name: 'mat.led-strip', emissiveIntensity: 2 });
    const steel = new THREE.MeshStandardMaterial({ roughness: 0.3 });
    const shell = new THREE.Group();
    shell.add(mesh('SHELL-concourse-floor', floors[0]), mesh('SHELL-platform-floor', floors[1]), mesh('SHELL-concourse-ceiling'), mesh('SHELL-platform-ceiling', steel), mesh('SHELL-platform-columns'), mesh('SHELL-led-strips', lamps));
    shell.getObjectByName('SHELL-platform-columns')!.visible = false;
    const [people, sun, fog] = [mesh('crowd'), new THREE.DirectionalLight(0xffffff, 3), new THREE.FogExp2(0, 0.5)];

    /** What each picture is taken of. */
    const pictures: { shown: string[]; lamps: number; steel: number; sun: number; fog: number; at: THREE.Vector3 }[] = [];
    const freed = vi.fn();
    const generator = vi.spyOn(THREE.PMREMGenerator.prototype, 'dispose');
    const take = vi.spyOn(THREE.PMREMGenerator.prototype, 'fromScene').mockImplementation(((scene: THREE.Scene, _s: number, _n: number, _f: number, { position }: { position: THREE.Vector3 }) => {
      const shown: string[] = [];
      scene.traverseVisible((o) => (o as THREE.Mesh).isMesh && shown.push(o.name));
      pictures.push({ shown, lamps: lamps.emissiveIntensity, steel: steel.roughness, sun: sun.intensity, fog: fog.density, at: position });
      return { texture: new THREE.Texture(), dispose: freed };
    }) as never);
    extend(THREE as never);
    const gl = { shadowMap: { autoUpdate: true }, xr: { addEventListener() {}, removeEventListener() {} }, render() {}, setSize() {}, setPixelRatio() {}, domElement: document.createElement('canvas') };
    const root = createRoot(gl.domElement);
    await root.configure({ gl: gl as never, frameloop: 'never', size: { width: 1, height: 1, top: 0, left: 0 } });
    let r3f!: ReturnType<ReturnType<typeof root.render>['getState']>;
    await act(async () => {
      r3f = root.render(<><primitive object={fog} attach="fog" /><primitive object={shell} /><primitive object={people} /><primitive object={sun} /><FloorMirror shell={shell} /></>).getState();
    });
    polishFloors(floors);
    const { shine } = compiled(floors[0]).uniforms as { shine: THREE.IUniform<number> };
    let now = 0;
    /** One picture on the screen, so many milliseconds after the last. */
    const frame = (ms: number) => act(() => r3f.advance((now += ms / 1000)));
    /** What a picture changes for its moment. */
    const now3d = () => [people.visible, shell.children.map((o) => o.visible), sun.intensity, fog.density, lamps.emissiveIntensity, steel.roughness, gl.shadowMap.autoUpdate];
    return { root, now3d, floors, take, pictures, freed, generator, shine, frame };
  }
  const UNTOUCHED = [true, [true, true, true, true, false, true], 3, 0.5, 2, 0.3, true];

  it('takes one picture of each room, of what is built there with its lamps far brighter, puts everything back and frees what it took', async () => {
    const { root, now3d, floors, pictures, freed, generator, frame } = await mount();
    floors[1].lightMapIntensity = 1.4;
    for (let i = 0; i < 4; i++) frame(10);
    expect(pictures.map((p) => p.shown)).toEqual([['SHELL-concourse-ceiling', 'SHELL-led-strips'], ['SHELL-platform-ceiling', 'SHELL-led-strips']]);
    for (const [i, p] of pictures.entries()) {
      expect(p).toMatchObject({ sun: 0, fog: 0, steel: 1 });
      expect(p.lamps).toBeGreaterThan(20);
      expect(p.at.toArray()).toEqual(ROOMS[i]!.eye);
    }
    expect(ROOMS.map((room) => room.light.value), 'dimmed later, the reflection gets darker by as much').toEqual([4, 1.4]);
    expect(now3d()).toEqual(UNTOUCHED);
    expect([generator.mock.calls.length, freed.mock.calls.length], 'the generator goes at once, the pictures stay').toEqual([1, 0]);
    act(() => root.unmount());
    expect(freed).toHaveBeenCalledTimes(2);
    expect(ROOMS.map((room) => room.picture.value)).toEqual([null, null]);
  });

  it('puts everything back also when a picture fails, and takes the next one', async () => {
    const { root, now3d, take, pictures, frame } = await mount();
    take.mockImplementationOnce(() => {
      throw new Error('no memory');
    });
    expect(() => frame(10)).toThrow('no memory');
    expect(now3d()).toEqual(UNTOUCHED);
    frame(10);
    expect(pictures.map((p) => p.shown)).toEqual([['SHELL-platform-ceiling', 'SHELL-led-strips']]);
    act(() => root.unmount());
  });

  it('comes in softly, and goes while a view opens the ceiling', async () => {
    const { root, pictures, shine, frame } = await mount();
    setShellView('all');
    frame(10);
    expect(pictures, 'no picture without a ceiling').toHaveLength(0);
    setShellView('solid');
    for (let i = 0; i < 3; i++) frame(10);
    expect([pictures.length, shine.value]).toEqual([2, 0]);
    frame(COME_MS / 2);
    expect(shine.value).toBeCloseTo(0.5);
    frame(COME_MS);
    expect(shine.value).toBe(1);
    setShellView('platform');
    frame(COME_MS / 4);
    expect(shine.value).toBeCloseTo(0.75);
    frame(COME_MS);
    expect(shine.value).toBe(0);
    act(() => root.unmount());
  });

  it('is there at once with less motion', async () => {
    document.documentElement.dataset['motion'] = 'less';
    const { root, shine, frame } = await mount();
    for (let i = 0; i < 4; i++) frame(10);
    expect(shine.value).toBe(1);
    act(() => root.unmount());
  });

  it('comes with the station once its light is there and the loading screen is gone', async () => {
    const taken = vi.spyOn(THREE.PMREMGenerator.prototype, 'fromScene').mockReturnValue({ texture: new THREE.Texture(), dispose() {} } as never);
    const shell = new THREE.Group().add(mesh('SHELL-concourse-floor', floorOf(hall.floor)));
    const store = createStationStore();
    const model = (lit: boolean, covered: boolean) => (
      <I18nProvider>
        <StoreProvider store={store}>
          <SelectionProvider store={createSelectionStore()}>
            <StationModel assets={{ ...createPlaceholderAssets(), shell, lit, crowd: null }} covered={covered} />
          </SelectionProvider>
        </StoreProvider>
      </I18nProvider>
    );
    const root = await mountScene(model(false, false), [0, 10, 0], [0, 8, 5]);
    const pictures = (): number => {
      act(() => root.state.advance(0.01));
      return taken.mock.calls.length;
    };
    expect(pictures(), 'without its light').toBe(0);
    root.render(model(true, true));
    expect(pictures(), 'behind the loading screen').toBe(0);
    root.render(model(true, false));
    expect(pictures()).toBe(1);
    root.unmount();
  });
});
