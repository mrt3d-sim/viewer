import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FLY_IN_MS } from '../camera/flight';
import id from '../i18n/id.json';
import { I18nProvider } from '../i18n/I18nProvider';
import { createSelectionStore } from '../selection/selection';
import { SelectionProvider } from '../selection/SelectionProvider';
import { createStationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { Tour } from './Tour';
import { useTour } from './useTour';

const selection = createSelectionStore();

function Page({ ready = true, onStep = () => undefined }: { ready?: boolean; onStep?: (step: number) => void }) {
  const tour = useTour(ready);
  return (
    <I18nProvider initialLang="id">
      <StoreProvider store={createStationStore()}>
        <SelectionProvider store={selection}>
          <button type="button" onClick={tour.start}>
            help
          </button>
          {tour.open ? <Tour onStep={onStep} onClose={tour.close} /> : null}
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
