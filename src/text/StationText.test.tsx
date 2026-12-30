import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { choose } from '../a11y/choices';
import { readConfig, type AppConfig } from '../config';
import type { Snapshot } from '../contracts/types';
import { I18nProvider } from '../i18n/I18nProvider';
import id from '../i18n/id.json';
import { setFloor, storedFloor } from '../scene/floors';
import { createSelectionStore } from '../selection/selection';
import { SelectionProvider } from '../selection/SelectionProvider';
import { createStationStore } from '../state/store';
import { StoreProvider } from '../state/StoreProvider';
import { makeDelta, makeSnapshot } from '../state/testMessages';
import { Announcer } from './Announcer';
import { StationText } from './StationText';
import { TextView } from './TextView';
import { loadWord, viewName } from './words';

const config = readConfig({ VITE_MOCK_MODE: 'true' }, '');
const DAY: Partial<Snapshot> = {
  sim_time: '07:06:00',
  trains: [
    { id: 'TS-13', state: 'approaching', track: 2, load: 0.7, delay_s: 180, position_m: 900, scheduled_departure: '07:14:10' },
    { id: 'TS-12', state: 'boarding', track: 1, load: 0.2, delay_s: 0, position_m: 150, scheduled_departure: '07:08:10' },
    { id: 'TS-11', state: 'departed', track: 2, load: 0.9, delay_s: 0, position_m: 400, scheduled_departure: '07:01:10' },
  ],
  platforms: [
    { track: 2, waiting: 3, occupancy: 0.2, crowd_level: 'normal' },
    { track: 1, waiting: 48, occupancy: 0.9, crowd_level: 'crowded', next_departure: '07:08:10' },
  ],
  facilities: [
    { id: 'ESC-P1', status: 'in_service' },
    { id: 'ESC-P2', status: 'out_of_service' },
  ],
  alerts: [{ id: 'alr-4', key: 'alert.facility_out_of_service', params: { facility_id: 'ESC-P2' }, severity: 'warning', subject: { kind: 'facility', id: 'ESC-P2' }, raised_at: '07:05:00' }],
};

function mount(over: Partial<Snapshot> | null, element = <StationText config={config} view="ent-a" />) {
  const store = createStationStore();
  store.setConnection('mock');
  if (over) store.receive(makeSnapshot(100, over));
  render(
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>{element}</StoreProvider>
    </I18nProvider>,
  );
  return store;
}
function mountTextView(over: Partial<Snapshot> | null, of: AppConfig = config) {
  const none = () => undefined;
  return mount(
    over,
    <SelectionProvider store={createSelectionStore()}>
      <TextView config={of} source={{ retry: none, see: none, toArrival: none }} />
    </SelectionProvider>,
  );
}
/** The list or line under a heading. */
const under = (name: string) => {
  const next = screen.getByRole('heading', { name }).nextElementSibling as HTMLElement;
  return next.matches('ul') ? within(next).getAllByRole('listitem').map((li) => li.textContent) : next.textContent;
};

describe('the 3D view in words', () => {
  beforeEach(() => act(() => setFloor('platform')));
  afterEach(() => act(() => setFloor('street')));

  it('says time, floor, view, trains, people, faults and alerts as headings and lists', () => {
    mount(DAY);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Stasiun Bundaran HI dalam teks');
    expect(document.getElementById('station-summary')).toHaveTextContent('Pukul 07.06 WIB. Hari kerja. Rekaman. Lantai yang terlihat: Peron. Tampilan yang dipilih: Pintu Masuk A.');
    expect(under('Kereta sekarang')).toEqual([
      'Kereta TS-11, jalur 2: Telah berangkat. Tujuan Lebak Bulus. Muatan: penuh, 90 %.',
      'Kereta TS-12, jalur 1: Naik turun penumpang. Tujuan Lebak Bulus. Dijadwalkan berangkat pukul 07.08. Muatan: masih longgar, 20 %.',
      'Kereta TS-13, jalur 2: Mendekat. Tujuan Bundaran HI. Dijadwalkan berangkat pukul 07.14. Terlambat 3 menit. Muatan: cukup penuh, 70 %.',
    ]);
    expect(under('Orang di peron')).toEqual([
      'Jalur 1: 48 orang menunggu. Kepadatan: Padat, 90 %. Kereta berikutnya berangkat pukul 07.08.',
      'Jalur 2: 3 orang menunggu. Kepadatan: Normal, 20 %. ',
    ]);
    expect(under('Fasilitas yang tidak beroperasi')).toEqual(['Eskalator 2, peron']);
    expect(under('Peringatan aktif')).toEqual(['Peringatan: Eskalator 2, peron tidak beroperasi, sejak pukul 07.05.']);
    expect(document.querySelector('[aria-live], [role="status"], [role="alert"]'), 'it does not speak by itself').toBeNull();
  });

  it('a quiet station, a closed one, and no data yet', () => {
    mount({ ...DAY, trains: [], facilities: [{ id: 'ESC-P1', status: 'in_service' }], alerts: [] });
    expect(under('Kereta sekarang')).toBe('Tidak ada kereta di sekitar stasiun.');
    expect(under('Fasilitas yang tidak beroperasi')).toBe('Tidak ada. Semua 1 fasilitas beroperasi.');
    expect(under('Peringatan aktif')).toBe('Tidak ada peringatan aktif.');
  });

  it('says that the station is closed, and that data is on its way', () => {
    mount({ platforms: [{ track: 1, waiting: 0, occupancy: 0, crowd_level: 'normal' }] });
    expect(under('Kereta sekarang')).toBe('Stasiun tutup');
    mount(null);
    expect(screen.getAllByText(/Memuat data stasiun/)).toHaveLength(1);
  });

  it('a train after midnight comes after one before it', () => {
    const [a, b] = DAY.trains!;
    mount({ sim_time: '23:57:00', trains: [{ ...a!, scheduled_departure: '00:03:00' }, { ...b!, scheduled_departure: '23:58:00' }] });
    expect(under('Kereta sekarang')).toEqual([expect.stringContaining('TS-12'), expect.stringContaining('TS-13')]);
  });

  it('says only what is there: the streets when they show, a floor and a view when the scene does', () => {
    act(() => setFloor('street'));
    const words = (props: Partial<ComponentProps<typeof StationText>>) => {
      mount(DAY, <StationText config={config} view="ent-a" {...props} />);
      return screen.getAllByRole('region').at(-1)!.textContent;
    };
    expect(words({})).toMatch(/Jalan: trotoar .* bundaran dengan kolam air mancur\. Di antara trotoar dan gedung .* tempat parkir\. Mobil, .*orang-orang di jalan dan di stasiun hanya hiasan, bukan data\. Hanya jumlah yang menunggu .* mengikuti data\. Sinematik bundaran: /);
    for (const props of [{ world: false }, { config: readConfig({ VITE_MOCK_MODE: 'true' }, '?world=0') }]) {
      expect(words(props)).toMatch(/Jalan: trotoar (?!.*bundaran dengan)/);
    }
    act(() => setFloor('concourse'));
    expect(words({ world: true }), 'they show in the passages too').not.toContain('bundaran dengan');
    expect(words({ scene: false })).toMatch(/^Stasiun Bundaran HI dalam teks ?Pukul 07\.06 WIB\. Hari kerja\. Rekaman\. *Kereta sekarang/);
  });

  it('on a car-free Sunday it says who has the road, on the street alone', () => {
    const sunday: Partial<Snapshot> = { sim_time: '09:59:00', clock: { day_type: 'weekend_holiday', multiplier: 1, paused: false, seed: 1, mode: 'recording' } };
    act(() => setFloor('street'));
    const store = mount(sunday);
    const words = () => screen.getByRole('region').textContent;
    expect(words()).toContain(`${id['text.world']} ${id['text.carfree']} ${id['world.traffic']}`);
    act(() => setFloor('platform'));
    expect(words()).not.toContain(id['text.carfree']);
    act(() => setFloor('street'));
    vi.useFakeTimers();
    act(() => {
      store.receive(makeDelta(101, { sim_time: '10:00:00' }));
      vi.advanceTimersByTime(1100);
    });
    vi.useRealTimers();
    expect(words()).not.toContain(id['text.carfree']);
  });

  it('the text view goes to the floor that is chosen and keeps it for this tab', () => {
    mountTextView(DAY);
    fireEvent.click(screen.getByRole('button', { name: 'Concourse' }));
    expect(screen.getByRole('button', { name: 'Concourse', pressed: true })).toBeInTheDocument();
    expect(document.getElementById('station-summary')).toHaveTextContent('Lantai yang terlihat: Concourse.');
    expect(storedFloor()).toBe('concourse');
    sessionStorage.clear();
  });

  it('the text view says that the connection is lost, also to a screen reader', () => {
    const store = mountTextView(null, readConfig({ VITE_MOCK_MODE: 'false', VITE_WS_URL: 'ws://x' }, '?floor=street'));
    act(() => store.setConnection('disconnected'));
    expect(document.getElementById('station-summary')).toHaveTextContent('Terputus · mencoba lagi. Lantai yang terlihat: Peron.');
    const told = () => screen.getAllByRole('status').map((el) => el.textContent).join(' ');
    expect(told()).toContain(id['conn.none']);
    act(() => {
      store.receive(makeSnapshot(100, DAY));
      store.setConnection('disconnected');
    });
    expect(told()).toContain('Data berhenti pada 07.06.00');
  });

  it('names views as their menus do', () => {
    expect(viewName('overview')).toEqual({ key: 'camera.overview' });
    expect(viewName('floor-street')).toEqual({ key: 'floor.street' });
    expect(viewName('street-b')).toEqual({ key: 'camera.street_b' });
    expect(viewName('train-2')).toEqual({ key: 'camera.train' });
    for (const id of [null, 'incident', 'arrival-1'] as const) expect(viewName(id)).toBeNull();
    expect([0, 0.1, 0.5, 0.85, 1].map(loadWord)).toEqual(['text.load.empty', 'text.load.light', 'text.load.busy', 'text.load.full', 'text.load.full']);
  });
});

describe('announcements', () => {
  beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => {
    vi.useRealTimers();
    choose('announce', '');
  });
  const tick = (ms = 1000) => act(() => vi.advanceTimersByTime(ms));

  it('go into one polite live region, and the text leaves again', () => {
    const store = mount(DAY, <Announcer config={config} />);
    const voice = screen.getByRole('status');
    tick();
    expect(voice).toBeEmptyDOMElement();
    act(() => void store.receive(makeDelta(101, { sim_time: '07:08:10', trains: [{ ...DAY.trains![1]!, state: 'departing' }] })));
    tick();
    expect(voice).toHaveTextContent('Kereta TS-12 berangkat dari jalur 1.');
    tick(9000);
    expect(voice).toBeEmptyDOMElement();
    act(() => void store.receive(makeDelta(102, { sim_time: '07:10:00', alerts: [{ ...DAY.alerts![0]!, cleared_at: '07:10:00' }], facilities: [{ id: 'ESC-P2', status: 'in_service' }] })));
    tick();
    expect(voice).toHaveTextContent('Selesai: Eskalator 2, peron tidak beroperasi.');
  });

  it('the recording and real time are two worlds, also when their clocks are minutes apart: what is there is no news', () => {
    const store = mount({ ...DAY, sim_time: '07:20:00' }, <Announcer config={config} />);
    tick();
    act(() => {
      store.restart({ show: 'peak', t0: 1 });
      store.receive(makeSnapshot(1, { ...DAY, sim_time: '07:22:30', alerts: [], facilities: [], trains: [{ ...DAY.trains![0]!, state: 'boarding' }] }));
    });
    tick();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    act(() => void store.receive(makeDelta(2, { sim_time: '07:22:40', trains: [{ ...DAY.trains![0]!, state: 'departing' }] })));
    tick();
    expect(screen.getByRole('status')).toHaveTextContent('Kereta TS-13 berangkat dari jalur 2.');
  });

  it('what begins while the tab is in the background is said on the way back, once', () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const store = mount({ ...DAY, facilities: [], alerts: [] }, <Announcer config={config} />);
    const voice = screen.getByRole('status');
    tick();
    act(() => void store.receive(makeDelta(101, { sim_time: '07:06:10', trains: [{ ...DAY.trains![1]!, state: 'departing' }], alerts: DAY.alerts! })));
    tick(30_000);
    expect(voice).toBeEmptyDOMElement();
    hidden.mockReturnValue(false);
    tick();
    expect(voice).toHaveTextContent(/^[^.]*Eskalator 2, peron tidak beroperasi\.$/);
    tick(30_000);
    expect(voice).toBeEmptyDOMElement();
    hidden.mockRestore();
  });

  it('are not there when they are switched off, and nothing goes on listening', async () => {
    mount(DAY, <Announcer config={config} />);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(1);
    await act(async () => choose('announce', 'off'));
    expect(screen.queryByRole('status')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
