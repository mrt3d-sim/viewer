import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '../contracts/types';
import { I18nProvider } from '../i18n/I18nProvider';
import id from '../i18n/id.json';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore, type ConnectionStatus, type StationStore } from '../state/store';
import { makePast, makeSnapshot } from '../state/testMessages';
import { OccupancyStrip } from './OccupancyStrip';

const show = (store: StationStore) =>
  render(
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <OccupancyStrip />
      </StoreProvider>
    </I18nProvider>,
  );

function reason(connection: ConnectionStatus, snapshot: Snapshot | null): string | null {
  const store = createStationStore();
  if (snapshot) store.receive(snapshot);
  store.setConnection(connection);
  const view = show(store);
  const text = view.container.querySelector('.strip-empty')?.textContent ?? null;
  if (text !== null) expect(view.container.querySelector('.strip-plot')?.getAttribute('aria-label')).toBe(text);
  view.unmount();
  return text;
}

describe('OccupancyStrip without trains (G3)', () => {
  const platforms: Snapshot['platforms'] = [{ track: 1, waiting: 0, occupancy: 0, crowd_level: 'normal' }];

  it('says why its rows are empty', () => {
    expect(reason('connecting', null)).toBe(id['panel.loading']);
    expect(reason('disconnected', null)).toBe(id['conn.none']);
    expect(reason('disconnected', makeSnapshot(1, { sim_time: '01:30:00' }))).toBe('Data berhenti pada 01.30.00. Viewer mencoba menyambung lagi.');
    expect(reason('connected', makeSnapshot(1, { platforms }))).toBe('Stasiun tutup');
    expect(reason('connected', makeSnapshot(1, { platforms: [{ ...platforms[0]!, next_departure: '07:30:00' }] }))).toBe(id['strip.empty']);
  });

  it('shows no reason once there is a train in the window', () => {
    const s = makeSnapshot(1, { recent_departures: [{ train_id: 'TS-01', track: 1, scheduled: '06:50:00', actual: '06:50:00' }] });
    expect(reason('disconnected', s)).toBeNull();
  });
});

describe('OccupancyStrip and the time before the page', () => {
  const trains: Snapshot['trains'] = [{ id: 'TS-12', state: 'boarding', track: 1, load: 0.1, delay_s: 0, position_m: 150, scheduled_departure: '07:03:00' }];
  const words = () => Array.from(document.querySelectorAll('.strip-plot :is(p, text)'), (el) => el.textContent);
  const blocks = () => Array.from(document.querySelectorAll('.g-run'), (el) => Number(el.getAttribute('x')));

  /** 1000 px for 40 minutes. */
  const measured = () => vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 1000, height: 100 } as DOMRect);
  afterEach(() => vi.restoreAllMocks());

  it('waits for it, and then draws from the left edge', () => {
    measured();
    const store = createStationStore();
    store.setPast('awaited');
    store.receive(makeSnapshot(100, { trains }));
    show(store);
    expect(words()).toEqual([id['panel.loading']]);
    expect(blocks()).toEqual([]);
    const stops = [{ train_id: 'TS-08', track: 2 as const, scheduled: '06:32:00', arrived: '06:25:00', actual: '06:32:00' }];
    act(() => store.setPast(makePast(100, { trains }, { stops })));
    expect(words()).not.toContain(id['panel.loading']);
    expect(blocks()).toEqual([-125, 650]);
    // The next question, after a reconnect, takes nothing away.
    act(() => store.setPast('awaited'));
    expect(blocks()).toHaveLength(2);
  });

  it('says that the station was closed before the opening', () => {
    measured();
    const store = createStationStore();
    store.receive(makeSnapshot(100, { sim_time: '05:15:00', trains: [{ ...trains[0]!, scheduled_departure: '05:20:00' }] }));
    show(store);
    expect(words()).toContain('Stasiun tutup');
    expect(document.querySelector('.g-closed')?.getAttribute('width')).toBe('375');
  });
});
