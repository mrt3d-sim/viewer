import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { choose } from '../a11y/choices';
import type { AppConfig } from '../config';
import type { Snapshot } from '../contracts/types';
import { I18nProvider } from '../i18n/I18nProvider';
import { createSelectionStore } from '../selection/selection';
import { SelectionProvider } from '../selection/SelectionProvider';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore } from '../state/store';
import { makeSnapshot } from '../state/testMessages';
import { ModePopoverProvider } from '../hud/ModePopover';
import { StationPanel } from './StationPanel';

const config = { mockMode: true, mockRate: 1 } as AppConfig;

function mountWithStore(over: Partial<Snapshot> = {}) {
  const store = createStationStore();
  store.receive(
    makeSnapshot(100, {
      facilities: [
        { id: 'ESC-P2', status: 'out_of_service' },
        { id: 'LFT-1', status: 'in_service' },
      ],
      ...over,
    }),
  );
  const selection = createSelectionStore();
  render(
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <SelectionProvider store={selection}>
          <ModePopoverProvider worlds={{ seeLive: () => undefined, seePeak: () => undefined }}>
            <StationPanel config={config} onFly={() => undefined} />
          </ModePopoverProvider>
        </SelectionProvider>
      </StoreProvider>
    </I18nProvider>,
  );
  return { store, selection };
}

const mount = (over?: Partial<Snapshot>) => mountWithStore(over).selection;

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

  it.each([
    ['', 'smooth'],
    ['less', 'auto'],
  ])('motion "%s": its row comes into view with behavior "%s"', (motion, behavior) => {
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView');
    choose('motion', motion);
    const selection = mount();
    act(() => selection.dispatch({ type: 'open', target: { kind: 'facility', id: 'LFT-1' } }));
    choose('motion', '');
    expect(scrolled.mock.calls).toEqual([[{ block: 'nearest', behavior }]]);
  });

  it('only faults get a tinted chip; in service is quiet text', () => {
    mount();
    fireEvent.click(screen.getByRole('tab', { name: /^Fasilitas/ }));
    expect(document.querySelectorAll('.status-badge[data-tone="ok"]')).toHaveLength(0);
    expect(document.querySelectorAll('.in-service').length).toBeGreaterThan(0);
    expect(document.querySelector('[data-target="facility:ESC-P2"] .status-badge[data-tone="bad"]')).not.toBeNull();
  });

  const CLOSED: Partial<Snapshot> = {
    sim_time: '01:30:00',
    facilities: [],
    platforms: [1, 2].map((track) => ({ track: track as 1 | 2, waiting: 0, occupancy: 0, crowd_level: 'normal' as const })),
  };

  it('outside operating hours it says "Stasiun tutup" in place of the next departures, without an error', () => {
    mount(CLOSED);
    expect(document.querySelector('.panel-head .status-badge')?.textContent).toBe('Stasiun tutup');
    expect(document.querySelector('.panel-head .status-badge')?.getAttribute('data-tone')).toBe('muted');
    const next = screen.getByRole('region', { name: 'Keberangkatan berikutnya' });
    expect(next.textContent).toContain('Stasiun tutup');
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  const CLOCK = { day_type: 'weekday', multiplier: 1, paused: false, seed: 42 } as const;
  const PHONE = (q: string) => ({ matches: q.includes('600px'), addEventListener() {}, removeEventListener() {} });

  describe.each(['dock', 'sheet'] as const)('day type in the %s header', (kind) => {
    beforeEach(() => {
      if (kind === 'sheet') vi.stubGlobal('matchMedia', PHONE);
    });
    afterEach(() => vi.unstubAllGlobals());
    const header = () => document.querySelector(kind === 'sheet' ? '.sheet-title-row' : '.panel-head')!;

    it.each([
      ['real time', { mode: 'realtime' }],
      ['simulated', { mode: 'simulated', multiplier: 10 }],
      ['paused', { mode: 'simulated', paused: true }],
      ['recording', { mode: 'recording' }],
    ] as const)('%s', (_name, over) => {
      mount({ clock: { ...CLOCK, ...over } });
      expect(header().textContent).toContain('Hari kerja');
    });

    it('changes at midnight', async () => {
      const { store } = mountWithStore({ sim_time: '23:59:59', clock: { ...CLOCK, mode: 'realtime' } });
      expect(header().textContent).toContain('Hari kerja');
      act(() => void store.receive(makeSnapshot(101, { sim_time: '00:00:00', clock: { ...CLOCK, mode: 'realtime', day_type: 'weekend_holiday' } })));
      await waitFor(() => expect(header().textContent).toContain('Akhir pekan/libur'));
      expect(header().textContent).not.toContain('Hari kerja');
    });
  });

  it('phone sheet: "Orang di peron" shows once, in the peek row (G2)', () => {
    vi.stubGlobal('matchMedia', PHONE);
    localStorage.setItem('sheet', 'half');
    mount(CLOSED);
    expect(document.querySelector('.bottom-sheet')).not.toBeNull();
    expect(screen.getAllByText('Orang di peron')).toHaveLength(1);
    expect(screen.getByText('Berangkat/jam')).toBeTruthy();
    vi.unstubAllGlobals();
  });
});
