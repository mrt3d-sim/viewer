import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Alert } from '../contracts/types';
import { I18nProvider, useI18n } from '../i18n/I18nProvider';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore } from '../state/store';
import { makeDelta, makeSnapshot } from '../state/testMessages';
import type { SelectionTarget } from '../selection/selection';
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

function mount(alerts: Alert[], now?: () => number, onFly?: (t: SelectionTarget) => void) {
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

const toastOf = () => document.querySelector<HTMLElement>('.toast')!;

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
});

describe('Toasts', () => {
  it('shows a joined alert and re-renders it on the language toggle', () => {
    mount([outage]);
    const toast = toastOf();
    expect(toast.textContent).toContain('Eskalator 2, peron tidak beroperasi');
    expect(toast.textContent).toContain('Peringatan');
    expect(toast.textContent).toContain('07.05.00');
    fireEvent.click(screen.getByText('en'));
    expect(toastOf().textContent).toContain('Escalator 2, platform out of service');
    expect(toastOf().textContent).toContain('Warning');
  });

  it('re-schedules when the expiry timer fires before the clock reaches the expiry', () => {
    vi.useFakeTimers();
    let time = 0;
    mount([{ ...outage, severity: 'info' }], () => time);
    expect(toastOf()).toBeTruthy();

    time = 5990;
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(toastOf()).toBeTruthy();

    time = 6000;
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(toastOf()).toBeNull();
  });

  it('marks a cleared toast resolved; it leaves speaking to the announcer', () => {
    const store = mount([{ ...outage, severity: 'critical' }]);
    expect(document.querySelector('[role="alert"], [role="status"], [aria-live]')).toBeNull();
    act(() => {
      store.receive(makeDelta(101, { alerts: [{ ...outage, severity: 'critical', cleared_at: '07:12:00' }] }));
    });
    const toast = toastOf();
    expect(toast.getAttribute('data-cleared')).toBe('true');
    expect(toast.textContent).toContain('Selesai · 07.12.00');
  });

  it('"Lihat" flies to the subject; closing moves the toast to the bell only', () => {
    const flown: SelectionTarget[] = [];
    const store = mount([outage], undefined, (t) => flown.push(t));
    fireEvent.click(screen.getByRole('button', { name: 'Lihat: Eskalator 2, peron tidak beroperasi' }));
    expect(flown).toEqual([{ kind: 'facility', id: 'ESC-P2' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Tutup, simpan di pusat peringatan' }));
    expect(toastOf()).toBeNull();
    expect(store.getState().station?.alertLog).toHaveLength(1);
  });

  it('when one that waited is closed with the focus in it, the newest is in sight again', () => {
    mount([outage, { ...outage, id: 'alr-0005', params: { facility_id: 'LFT-1' }, subject: { kind: 'facility', id: 'LFT-1' } }]);
    const stack = document.querySelector<HTMLElement>('.toast-stack')!;
    const close = screen.getAllByRole('button', { name: 'Tutup, simpan di pusat peringatan' })[1]!;
    close.focus();
    stack.scrollLeft = 300;
    fireEvent.click(close);
    expect(stack.scrollLeft).toBe(0);
  });
});
