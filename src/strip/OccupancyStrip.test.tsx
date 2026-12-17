import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../contracts/types';
import { I18nProvider } from '../i18n/I18nProvider';
import id from '../i18n/id.json';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore, type ConnectionStatus } from '../state/store';
import { makeSnapshot } from '../state/testMessages';
import { OccupancyStrip } from './OccupancyStrip';

function reason(connection: ConnectionStatus, snapshot: Snapshot | null): string | null {
  const store = createStationStore();
  if (snapshot) store.receive(snapshot);
  store.setConnection(connection);
  const view = render(
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <OccupancyStrip />
      </StoreProvider>
    </I18nProvider>,
  );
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
