import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Alert } from '../contracts/types';
import { I18nProvider, useI18n } from '../i18n/I18nProvider';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore } from '../state/store';
import { makeDelta, makeSnapshot } from '../state/testMessages';
import { Toasts } from './Toasts';

const outage: Alert = {
  id: 'alr-0004',
  key: 'alert.facility_out_of_service',
  params: { facility_id: 'ESC-P2' },
  severity: 'warning',
  subject: { kind: 'facility', id: 'ESC-P2' },
  raised_at: '07:05:00',
};

function EnButton() {
  const { setLang } = useI18n();
  return <button onClick={() => setLang('en')}>en</button>;
}

function mount(alerts: Alert[], now?: () => number, onFly?: (p: string) => void) {
  const store = createStationStore();
  store.receive(makeSnapshot(100, { alerts }));
  render(
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <EnButton />
        <Toasts now={now} onFly={onFly} />
      </StoreProvider>
    </I18nProvider>,
  );
  return store;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
});

describe('Toasts', () => {
  it('shows a joined alert and re-renders it on the language toggle', () => {
    mount([outage]);
    const toast = screen.getByRole('status');
    expect(toast.textContent).toContain('Eskalator 2, peron tidak beroperasi');
    expect(toast.textContent).toContain('Peringatan');
    expect(toast.textContent).toContain('07:05:00');
    fireEvent.click(screen.getByText('en'));
    expect(screen.getByRole('status').textContent).toContain('Escalator 2, platform out of service');
    expect(screen.getByRole('status').textContent).toContain('Warning');
  });

  it('re-schedules when the expiry timer fires before the clock reaches the expiry', () => {
    vi.useFakeTimers();
    let time = 0;
    mount([{ ...outage, severity: 'info' }], () => time);
    expect(screen.getByRole('status')).toBeTruthy();

    time = 5990;
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByRole('status')).toBeTruthy();

    time = 6000;
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('uses role alert for critical and marks a cleared toast resolved', () => {
    const store = mount([{ ...outage, severity: 'critical' }]);
    expect(screen.getByRole('alert')).toBeTruthy();
    act(() => {
      store.receive(makeDelta(101, { alerts: [{ ...outage, severity: 'critical', cleared_at: '07:12:00' }] }));
    });
    const toast = screen.getByRole('alert');
    expect(toast.getAttribute('data-cleared')).toBe('true');
    expect(toast.textContent).toContain('Selesai');
  });

  it('the demo incident toast flies to its view; other facilities stay plain text', () => {
    const flown: string[] = [];
    const other: Alert = { ...outage, id: 'alr-0005', params: { facility_id: 'ESC-P3' }, subject: { kind: 'facility', id: 'ESC-P3' } };
    mount([outage, other], undefined, (p) => flown.push(p));
    fireEvent.click(screen.getByRole('button', { name: 'Eskalator 2, peron tidak beroperasi' }));
    expect(flown).toEqual(['incident']);
    expect(screen.queryByRole('button', { name: /Eskalator 3/ })).toBeNull();
  });
});
