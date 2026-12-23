import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Train } from '../contracts/types';
import { I18nProvider, useI18n } from '../i18n/I18nProvider';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore } from '../state/store';
import { makeDelta, makeSnapshot } from '../state/testMessages';
import { PopupLayer } from './Popups';
import { createSelectionStore } from './selection';
import { SelectionProvider } from './SelectionProvider';

const train = (over: Partial<Train> = {}): Train => ({
  id: 'TS-07',
  state: 'boarding',
  track: 1,
  load: 0.4,
  delay_s: 0,
  position_m: 0,
  scheduled_departure: '07:05:00',
  ...over,
});

function EnButton() {
  const { setLang } = useI18n();
  return <button onClick={() => setLang('en')}>en</button>;
}

function mount() {
  const store = createStationStore();
  store.receive(
    makeSnapshot(100, {
      trains: [train()],
      platforms: [{ track: 1, waiting: 12, occupancy: 0.9, crowd_level: 'crowded' }],
      facilities: [{ id: 'LFT-1', status: 'in_service' }],
    }),
  );
  const selection = createSelectionStore();
  render(
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <SelectionProvider store={selection}>
          <EnButton />
          <PopupLayer />
        </SelectionProvider>
      </StoreProvider>
    </I18nProvider>,
  );
  return { store, selection };
}

beforeEach(() => localStorage.clear());

describe('Popups', () => {
  it('updates an open train popup live and marks the changed value', () => {
    const { store, selection } = mount();
    act(() => selection.dispatch({ type: 'open', target: { kind: 'train', id: 'TS-07' } }));
    expect(screen.getByRole('heading', { name: 'Kereta TS-07' })).toBeTruthy();
    const cell = screen.getByText('Muatan').nextElementSibling!;
    expect(cell.textContent).toBe('40 %');
    act(() => {
      store.receive(makeDelta(101, { trains: [train({ load: 0.55 })] }));
    });
    expect(cell.textContent).toBe('55 %');
    expect(cell.getAttribute('data-changed')).toBe('true');
    expect(screen.getAllByRole('heading')).toHaveLength(1);
  });

  it('switches language without reopening', () => {
    const { selection } = mount();
    act(() => selection.dispatch({ type: 'open', target: { kind: 'train', id: 'TS-07' } }));
    fireEvent.click(screen.getByText('en'));
    expect(screen.getByRole('heading', { name: 'Train TS-07' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(document.querySelector('[data-changed="true"]')).toBeNull();
  });

  it('closes when the train is removed', () => {
    const { store, selection } = mount();
    act(() => selection.dispatch({ type: 'open', target: { kind: 'train', id: 'TS-07' } }));
    act(() => {
      store.receive(makeDelta(101, { trains_removed: ['TS-07'] }));
    });
    expect(screen.queryByRole('heading', { name: 'Kereta TS-07' })).toBeNull();
    expect(selection.getState().open).toEqual([]);
  });

  it('Esc closes the newest popup; the close button closes its own', () => {
    const { selection } = mount();
    act(() => {
      selection.dispatch({ type: 'open', target: { kind: 'train', id: 'TS-07' } });
      selection.dispatch({ type: 'open', target: { kind: 'facility', id: 'LFT-1' } });
    });
    expect(screen.getAllByRole('heading')).toHaveLength(2);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('heading', { name: /Lift 1/ })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Kereta TS-07' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }));
    expect(screen.queryAllByRole('heading')).toHaveLength(0);
  });

  it('gives the focus back when it closes under it, and leaves it alone when it is elsewhere', () => {
    const { selection } = mount();
    const row = screen.getByText('en');
    const open = () => act(() => selection.dispatch({ type: 'open', target: { kind: 'train', id: 'TS-07' } }));
    act(() => row.focus());
    open();
    act(() => screen.getByRole('button', { name: 'Tutup' }).focus());
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }));
    expect(row).toHaveFocus();
    open();
    act(() => row.blur());
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryAllByRole('heading')).toHaveLength(0);
    expect(document.body).toHaveFocus();
  });

  it('a platform opens no popover: its figures live in the station panel', () => {
    const { selection } = mount();
    act(() => selection.dispatch({ type: 'open', target: { kind: 'platform', track: 1 } }));
    expect(screen.queryAllByRole('heading')).toHaveLength(0);
  });
});

describe('Esc handling', () => {
  it('ignores Esc from editable targets and prevented events', () => {
    const { selection } = mount();
    act(() => selection.dispatch({ type: 'open', target: { kind: 'train', id: 'TS-07' } }));
    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(selection.getState().open).toHaveLength(1);
    const e = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    e.preventDefault();
    act(() => {
      window.dispatchEvent(e);
    });
    expect(selection.getState().open).toHaveLength(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(selection.getState().open).toHaveLength(0);
    input.remove();
  });
});
