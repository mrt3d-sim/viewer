import { act } from '@testing-library/react';
import { Group } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { mountScene, type TestRoot } from '../scene/testRoot';
import { createStationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { makeSnapshot } from '../state/testMessages';
import { Walkers } from './Walkers';

const drawn = vi.hoisted(() => ({ move: vi.fn(), refine: vi.fn(), dispose: vi.fn() }));
vi.mock('./walking', () => ({ walkers: async () => ({ ...drawn, group: new Group() }) }));
vi.mock('../scene/warmUp', async (original) => ({ ...(await original<object>()), startPrograms() {}, programsReady: async () => {} }));

let root: TestRoot | undefined;
afterEach(() => {
  root?.unmount();
  delete document.documentElement.dataset['motion'];
});

const PLATFORM = { platform_id: 'PLATFORM-1', track: 1, occupancy: 0, occupancy_pct: 0 } as const;

it('tells those who walk what is out of service, when the station closes and that somebody asks for less motion', async () => {
  const store = createStationStore();
  root = await mountScene(
    <StoreProvider store={store}>
      <Walkers figures={{} as never} light={false} />
    </StoreProvider>,
    [0, 2, 10],
    [0, 0, 0],
  );
  const look = async (): Promise<{ seconds: number | null; shut: boolean; out: string[]; come: number }> => {
    await act(async () => void root!.state.advance(0));
    const [seconds, , shut, out, , come] = drawn.move.mock.lastCall as [number | null, unknown, boolean, ReadonlySet<string>, unknown, number];
    return { seconds, shut, out: [...out], come };
  };
  const failed = { id: 'GATE-1', type: 'gate', status: 'out_of_service' };
  await act(async () => store.receive(makeSnapshot(100, { platforms: [{ ...PLATFORM, next_departure: '07:05:00' }] as never, facilities: [failed, { ...failed, id: 'GATE-2', status: 'running' }] as never })));
  expect(await look()).toMatchObject({ seconds: expect.any(Number), shut: false, out: ['GATE-1'] });
  await act(async () => store.receive(makeSnapshot(101, { platforms: [{ ...PLATFORM, next_departure: null }] as never })));
  expect(await look()).toMatchObject({ shut: true, out: [] });
  await act(async () => void (document.documentElement.dataset['motion'] = 'less'));
  expect(await look()).toMatchObject({ seconds: null, come: 1 });
});
