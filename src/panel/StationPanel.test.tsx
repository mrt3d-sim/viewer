import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AppConfig } from '../config';
import { I18nProvider } from '../i18n/I18nProvider';
import { createSelectionStore } from '../selection/selection';
import { SelectionProvider } from '../selection/SelectionProvider';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore } from '../state/store';
import { makeSnapshot } from '../state/testMessages';
import { StationPanel } from './StationPanel';

const config = { mockMode: true, mockRate: 1 } as AppConfig;

function mount() {
  const store = createStationStore();
  store.receive(
    makeSnapshot(100, {
      facilities: [
        { id: 'ESC-P2', status: 'out_of_service' },
        { id: 'LFT-1', status: 'in_service' },
      ],
    }),
  );
  const selection = createSelectionStore();
  render(
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <SelectionProvider store={selection}>
          <StationPanel config={config} onFly={() => undefined} />
        </SelectionProvider>
      </StoreProvider>
    </I18nProvider>,
  );
  return selection;
}

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = function () {};
});

describe('StationPanel', () => {
  it('a facility selected in 3D switches to Fasilitas and flashes its row', () => {
    const selection = mount();
    act(() => selection.dispatch({ type: 'open', target: { kind: 'facility', id: 'LFT-1' } }));
    expect(screen.getByRole('tab', { name: /^Fasilitas/ }).getAttribute('aria-selected')).toBe('true');
    const row = document.querySelector<HTMLElement>('[data-target="facility:LFT-1"]')!;
    expect(row.getAttribute('aria-pressed')).toBe('true');
    expect(row.dataset['flash']).toBe('true');
  });

  it('only faults get a tinted chip; in service is quiet text', () => {
    mount();
    fireEvent.click(screen.getByRole('tab', { name: /^Fasilitas/ }));
    expect(document.querySelectorAll('.status-badge[data-tone="ok"]')).toHaveLength(0);
    expect(document.querySelectorAll('.in-service').length).toBeGreaterThan(0);
    expect(document.querySelector('[data-target="facility:ESC-P2"] .status-badge[data-tone="bad"]')).not.toBeNull();
  });
});
