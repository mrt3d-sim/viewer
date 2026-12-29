import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LoadStep } from './assets/useStationAssets';
import type { SceneState } from './scene/StationCanvas';
import type { LoadingScreenProps } from './splash/LoadingScreen';
import type { WorldProps } from './world/World';

/** What the parts of the page were given last. */
const given = vi.hoisted(() => ({ canvas: null as null | { onReady(s: SceneState): void; onStep(s: LoadStep): void; covered: boolean }, screen: null as null | LoadingScreenProps, world: null as null | WorldProps, asked: 0 }));
vi.mock('./scene/StationCanvas', () => ({
  StationCanvas: ({ children, ...props }: { children: React.ReactNode } & NonNullable<typeof given.canvas>) => {
    given.canvas = props;
    // Of what stands in the canvas only the streets can be mounted without one.
    return <>{[children].flat().filter((c) => (c as { props?: { fallback?: unknown } } | null)?.props?.fallback === null)}</>;
  },
}));
vi.mock('./splash/LoadingScreen', async (original) => ({
  ...(await original<object>()),
  LoadingScreen: (props: LoadingScreenProps) => {
    given.screen = props;
    return <p>loading</p>;
  },
}));
vi.mock('./source/useDataSource', () => ({ useDataSource: () => ({}) }));
vi.mock('./assets/stationFiles', () => ({ createStationFiles: () => ({}) }));

const SCENE: SceneState = { mode: 'manifest', whole: false, lateFailed: false, crowd: null, vehicles: null };

/** The address is read when the app is loaded. */
async function open(address: string) {
  history.replaceState(null, '', address);
  vi.resetModules();
  given.canvas = given.screen = given.world = null;
  given.asked = 0;
  vi.doMock('./world/World', () => {
    given.asked += 1;
    return {
      World: (props: WorldProps) => {
        given.world = props;
        return null;
      },
    };
  });
  const { App } = await import('./App');
  render(<App />);
  await act(async () => void (await vi.dynamicImportSettled()));
}
const frames = (): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(50)));
const loading = (): boolean => screen.queryByText('loading') !== null;

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  sessionStorage.clear();
  delete document.documentElement.dataset['view'];
});

it('opens in the street with the streets whole: they come with the station, and the loading screen waits for both', async () => {
  await open('/');
  expect(given.world?.covered).toBe(true);
  act(() => given.canvas!.onStep({ step: 'warm', done: 1 }));
  expect(given.screen!.progress, 'the bar counts the streets').toBeCloseTo(0.9);
  act(() => given.world!.onPiece(0.5));
  expect(given.screen!.progress).toBeCloseTo(0.95);
  act(() => given.canvas!.onReady(SCENE));
  await frames();
  expect(given.screen!.ready, 'the station alone is not enough').toBe(false);
  act(() => given.world!.onShow(true));
  expect(given.screen!.ready, 'shown, not drawn yet').toBe(false);
  await frames();
  expect(given.screen).toMatchObject({ ready: true, progress: 1 });
  expect(given.world!.covered).toBe(false);
  expect(given.canvas!.covered).toBe(false);
  act(() => given.screen!.onDone());
  expect(loading()).toBe(false);
});

it('waits for streets that are there before the station too', async () => {
  await open('/?cinema=1');
  act(() => given.world!.onShow(true));
  await frames();
  expect(given.screen!.ready).toBe(false);
  act(() => given.canvas!.onReady(SCENE));
  expect(given.screen!.ready).toBe(true);
});

it('opens without them when they do not come, and after five seconds when they are late', async () => {
  await open('/');
  act(() => given.canvas!.onReady(SCENE));
  act(() => given.world!.onMissing());
  expect(given.screen!.ready).toBe(true);

  document.body.innerHTML = '';
  await open('/');
  act(() => given.canvas!.onReady(SCENE));
  await act(async () => void (await vi.advanceTimersByTimeAsync(4900)));
  expect(given.screen!.ready).toBe(false);
  await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
  expect(given.screen!.ready).toBe(true);
  expect(given.world!.covered, 'from now on they come in softly').toBe(false);
});

it('the five seconds stand still in a tab in the background, which draws no streets', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const turn = (away: boolean) => {
    hidden.mockReturnValue(away);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
  };
  await open('/');
  act(() => given.canvas!.onReady(SCENE));
  await act(async () => void (await vi.advanceTimersByTimeAsync(4900)));
  turn(true);
  await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
  turn(false);
  await act(async () => void (await vi.advanceTimersByTimeAsync(4900)));
  expect(given.screen!.ready).toBe(false);
  await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
  expect(given.screen!.ready).toBe(true);
});

it.each([
  ['the link', '/?floor=street', null],
  ['this tab, which was there last', '/', 'street'],
])('opens in the street by %s: the same', async (_name, address, floor) => {
  if (floor) sessionStorage.setItem('floor', floor);
  await open(address);
  expect(given.asked).toBe(1);
  expect(given.world?.covered).toBe(true);
  act(() => given.canvas!.onReady(SCENE));
  expect(given.screen!.ready).toBe(false);
});

it('as text it asks for no streets', async () => {
  document.documentElement.dataset['view'] = 'text';
  await open('/');
  expect(given.asked).toBe(0);
});

for (const address of ['/?floor=platform', '/?focus=ESC-P2', '/?world=0', '/?capture=1']) {
  it(`${address}: nothing waits for the streets`, async () => {
    await open(address);
    expect(given.asked, 'asked for after the station').toBe(0);
    expect(given.world).toBeNull();
    act(() => given.canvas!.onStep({ step: 'warm', done: 1 }));
    expect(given.screen!.progress).toBe(1);
    act(() => given.canvas!.onReady(SCENE));
    expect(given.screen!.ready).toBe(true);
  });
}
