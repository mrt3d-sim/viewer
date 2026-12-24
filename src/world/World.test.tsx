import { Group } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider';
import { setOutdoors, setShellView, type ShellView } from '../scene/cutaway';
import { mountScene, type TestRoot } from '../scene/testRoot';
import { createStationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { World } from './World';

vi.mock('../scene/warmUp', () => ({ nextFrame: () => Promise.resolve(), startPrograms() {}, programsReady: () => Promise.resolve() }));
vi.mock('./streetObjects', () => ({ lampLevel: () => 0, createStreetObjects: () => Promise.resolve({ group: new Group(), setOpacity() {}, update() {}, dispose() {} }) }));

const STAND_INS = ['SHELL-road', 'SHELL-pavement', 'SHELL-plinths', 'SHELL-canopies', 'SHELL-entrance-B', 'SHELL-entrance-A'];

let root: TestRoot | undefined;
afterEach(() => {
  root?.unmount();
  root = undefined;
  setShellView('solid');
  setOutdoors(false);
});

/** What is drawn in the next frame: the streets, and how many of the parts of the model that stand in for them. */
function drawn(view: ShellView, outdoors: boolean): [streets: boolean, standIns: number] {
  setShellView(view);
  setOutdoors(outdoors);
  root!.state.advance(0);
  const { scene } = root!.state;
  return [scene.getObjectByName('world')?.visible ?? false, STAND_INS.filter((name) => scene.getObjectByName(name)!.visible).length];
}

it('one street at a time: the streets wherever people see the outdoors, the one of the model elsewhere and until they are there', async () => {
  const shown: boolean[] = [];
  root = await mountScene(
    <StoreProvider store={createStationStore()}>
      {STAND_INS.map((name) => (
        <group key={name} name={name} />
      ))}
      <I18nProvider>
        <World light onShow={(on) => shown.push(on)} onMissing={() => expect.unreachable('the streets are missing')} />
      </I18nProvider>
    </StoreProvider>,
    [0, 30, 30],
    [0, 0, 0],
  );
  expect(drawn('street', true), 'before they are made').toEqual([false, STAND_INS.length]);
  await vi.waitFor(() => expect(drawn('street', true), 'coming in').toEqual([true, STAND_INS.length]), { timeout: 5000, interval: 5 });
  await vi.waitFor(() => expect(drawn('street', true), 'on the pavement').toEqual([true, 0]), { timeout: 5000 });
  expect(drawn('solid', true), 'on the stairs of an entrance').toEqual([true, 0]);
  expect(drawn('solid', false), 'in the hall').toEqual([false, STAND_INS.length]);
  expect(drawn('solid', true), 'back on the stairs').toEqual([true, 0]);
  expect(drawn('all', false), 'in the cutaway').toEqual([false, STAND_INS.length]);
  expect(shown).toEqual([true, false, true, false]);
});
