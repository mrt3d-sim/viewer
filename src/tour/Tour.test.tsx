import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FLY_IN_MS } from '../camera/flight';
import id from '../i18n/id.json';
import { I18nProvider } from '../i18n/I18nProvider';
import { createSelectionStore } from '../selection/selection';
import { SelectionProvider } from '../selection/SelectionProvider';
import type { Snapshot } from '../contracts/types';
import { createStationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { makeSnapshot } from '../state/testMessages';
import { Tour } from './Tour';
import { useTour } from './useTour';

const selection = createSelectionStore();

function Page({ ready = true, onStep = () => undefined, onPeak, store = createStationStore() }: { ready?: boolean; onStep?: (step: number) => void; onPeak?: () => void; store?: ReturnType<typeof createStationStore> }) {
  const tour = useTour(ready);
  return (
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <SelectionProvider store={selection}>
          <button type="button" onClick={tour.start}>
            help
          </button>
          {tour.open ? <Tour onStep={onStep} onClose={tour.close} onPeak={onPeak} /> : null}
        </SelectionProvider>
      </StoreProvider>
    </I18nProvider>
  );
}

const tour = () => screen.queryByRole('dialog');

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the tour opens by itself', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const wait = () => act(() => vi.advanceTimersByTime(FLY_IN_MS));

  it('once per browser, after the first flight', () => {
    const { rerender, unmount } = render(<Page ready={false} />);
    wait();
    expect(tour()).toBeNull();
    expect(localStorage.getItem('tour')).toBeNull();
    rerender(<Page />);
    expect(tour()).toBeNull();
    wait();
    expect(tour()).toHaveAccessibleName(id['tour.1.title']);
    expect(tour()).toHaveAccessibleDescription(id['tour.1.body']);
    expect(localStorage.getItem('tour')).toBe('seen');
    unmount();
    render(<Page />);
    wait();
    expect(tour()).toBeNull();
  });

  it('not where storage is blocked, and not for a script', () => {
    const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { unmount } = render(<Page />);
    wait();
    expect(tour()).toBeNull();
    unmount();
    blocked.mockRestore();
    vi.stubGlobal('navigator', { ...navigator, webdriver: true });
    render(<Page />);
    wait();
    expect(tour()).toBeNull();
    expect(localStorage.getItem('tour')).toBeNull();
  });
});

describe('the tour', () => {
  it('goes on and back through six steps by keyboard, tells each one and gives the focus back', async () => {
    const user = userEvent.setup();
    const onStep = vi.fn();
    render(<Page onStep={onStep} />);
    const help = screen.getByRole('button', { name: 'help' });
    await user.click(help);
    const next = () => screen.getByRole('button', { name: id['tour.next'] });
    expect(next()).toHaveFocus();
    expect(screen.queryByRole('button', { name: id['tour.back'] })).toBeNull();
    await user.keyboard('{Enter}');
    expect(tour()).toHaveAccessibleName(id['tour.2.title']);
    expect(document.documentElement).toHaveAttribute('data-tour', '2');
    expect(next()).toHaveFocus();
    await user.click(screen.getByRole('button', { name: id['tour.back'] }));
    expect(tour()).toHaveTextContent('Langkah 1 dari 6');
    expect(next()).toHaveFocus();
    for (let n = 0; n < 5; n++) await user.keyboard('{Enter}');
    expect(tour()).toHaveAccessibleName(id['tour.6.title']);
    expect(screen.queryByRole('button', { name: id['tour.skip'] })).toBeNull();
    await user.click(screen.getByRole('button', { name: id['tour.done'] }));
    expect(onStep.mock.calls.flat()).toEqual([2, 1, 2, 3, 4, 5, 6]);
    expect(tour()).toBeNull();
    expect(help).toHaveFocus();
    expect(document.documentElement).not.toHaveAttribute('data-tour');
  });

  describe('the trains of step 2', () => {
    const platforms = (...times: string[]) =>
      [1, 2].map((track, i) => ({ track, waiting: 0, occupancy: 0, crowd_level: 'normal', ...(times[i] && { next_departure: times[i] }) })) as Snapshot['platforms'];
    const train = { id: 'TS-01', track: 1, state: 'approaching', load: 0, delay_s: 0, position_m: 0, scheduled_departure: '12:12:00' } as Snapshot['trains'][number];
    const peak = () => screen.queryByRole('button', { name: id['replay.to_peak'] });
    const second = async (at: Partial<Snapshot> | null, withPeak = true) => {
      const user = userEvent.setup();
      const store = createStationStore();
      const onStep = vi.fn();
      const onPeak = vi.fn();
      if (at) store.receive(makeSnapshot(1, at));
      render(<Page store={store} onStep={onStep} {...(withPeak && { onPeak })} />);
      await user.click(screen.getByRole('button', { name: 'help' }));
      expect(peak(), 'only where the trains are').toBeNull();
      await user.click(screen.getByRole('button', { name: id['tour.next'] }));
      return { user, store, onStep, onPeak };
    };

    it('none near: says when the next one comes, and offers the peak hour, whose arrival it then shows', async () => {
      const { user, store, onStep, onPeak } = await second({ sim_time: '05:10:00', platforms: platforms('05:26:00', '05:20:00') });
      expect(tour()).toHaveAccessibleDescription(id['tour.2.wait'].replace('{t}', '05.13'));
      await user.click(peak()!);
      expect(onPeak).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: id['tour.next'] })).toHaveFocus();
      onStep.mockClear();
      act(() => {
        store.restart({ show: 'peak', t0: 1 });
        store.receive(makeSnapshot(1, { sim_time: '07:22:30', platforms: platforms('07:28:00', '07:24:00') }));
      });
      expect(onStep.mock.calls.flat()).toEqual([2]);
      expect(tour()).toHaveAccessibleDescription(id['tour.2.body']);
      expect(peak()).toBeNull();
      await user.click(screen.getByRole('button', { name: id['tour.next'] }));
      act(() => store.restart(null));
      act(() => store.restart({ show: 'sunday', t0: 2 }));
      expect(onStep.mock.calls.flat(), 'the camera goes nowhere in the other steps').toEqual([2, 3]);
    });

    it('closed: says so, and offers the peak hour', async () => {
      await second({ sim_time: '00:30:00', platforms: platforms() });
      expect(tour()).toHaveAccessibleDescription(id['tour.2.closed']);
      expect(peak()).toBeInTheDocument();
    });

    it('nothing changes while one reads; the step opened again tells the news', async () => {
      const { user, store } = await second({ sim_time: '12:00:00', platforms: platforms('12:12:00', '12:20:00') });
      const wait = id['tour.2.wait'].replace('{t}', '12.05');
      act(() => void store.receive(makeSnapshot(2, { sim_time: '12:03:30', platforms: platforms('12:12:00', '12:20:00'), trains: [train] })));
      expect(tour()).toHaveAccessibleDescription(wait);
      expect(peak()).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: id['tour.back'] }));
      await user.click(screen.getByRole('button', { name: id['tour.next'] }));
      expect(tour()).toHaveAccessibleDescription(id['tour.2.body']);
      act(() => void store.receive(makeSnapshot(3, { sim_time: '12:13:00', platforms: platforms('12:24:00', '12:20:00') })));
      expect(tour()).toHaveAccessibleDescription(id['tour.2.body']);
      expect(peak()).toBeNull();
    });

    it('no data yet: says so, and offers the peak hour, which needs no connection', async () => {
      await second(null);
      expect(tour()).toHaveAccessibleDescription(id['tour.2.none']);
      expect(peak()).toBeInTheDocument();
    });

    it('without a recording to go to: as ever, and step 5 promises none', async () => {
      const { user } = await second({ sim_time: '00:30:00', platforms: platforms() }, false);
      expect(tour()).toHaveAccessibleDescription(id['tour.2.body']);
      expect(peak()).toBeNull();
      for (let n = 0; n < 3; n++) await user.click(screen.getByRole('button', { name: id['tour.next'] }));
      expect(tour()).toHaveAccessibleDescription(id['tour.5.body.mock']);
    });
  });

  it('names the gestures of a touch screen there', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'help' }));
    for (let n = 0; n < 2; n++) await user.click(screen.getByRole('button', { name: id['tour.next'] }));
    expect(tour()).toHaveAccessibleDescription(id['tour.3.body.touch']);
  });

  it('Esc closes an open menu first, then the tour, then the popups', async () => {
    const user = userEvent.setup();
    render(<Page />);
    act(() => selection.dispatch({ type: 'open', target: { kind: 'facility', id: 'LFT-1' } }));
    await user.click(screen.getByRole('button', { name: 'help' }));
    const menu = (e: KeyboardEvent) => e.preventDefault();
    document.addEventListener('keydown', menu);
    await user.keyboard('{Escape}');
    expect(tour()).not.toBeNull();
    document.removeEventListener('keydown', menu);
    await user.keyboard('{Escape}');
    expect(tour()).toBeNull();
    expect(selection.getState().open).toHaveLength(1);
    await user.keyboard('{Escape}');
    expect(selection.getState().open).toHaveLength(0);
  });
});
