import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { AppConfig } from '../config';
import type { Snapshot } from '../contracts/types';
import { I18nProvider } from '../i18n/I18nProvider';
import en from '../i18n/en.json';
import id from '../i18n/id.json';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore, type ConnectionStatus, type Show } from '../state/store';
import { makeDelta, makeSnapshot } from '../state/testMessages';
import { Clock } from './Clock';
import { Hud } from './Hud';
import { storedSwitch } from './stored';
import { setTheme } from '../theme/theme';
import { ModePopoverProvider } from './ModePopover';
import { createSelectionStore } from '../selection/selection';
import { SelectionProvider } from '../selection/SelectionProvider';
import type { SessionClient, SessionUser } from '../session/session';
import { SessionContext } from '../session/useSession';
import type { ComponentProps } from 'react';

const config: AppConfig = {
  apiBaseUrl: 'http://api',
  wsUrl: 'ws://api',
  assetsBaseUrl: '/assets',
  webUrl: 'http://web',
  dashboardUrl: 'http://dash',
  authUrl: '',
  mockMode: false,
  mockRate: 1,
  testHooks: false,
  capture: false,
  pmFixture: false,
  focus: null,
  floor: null,
  world: false,
  cinema: false,
  replay: null,
  version: 'dev',
};

const NO_TOUR = { open: false, start: () => undefined, close: () => undefined, onStep: () => undefined };

function hudProps(over: Partial<ComponentProps<typeof Hud>> = {}): Omit<ComponentProps<typeof Hud>, 'config'> {
  return { current: 'overview', orbiting: false, command: () => undefined, pose: () => null, onPreset: () => undefined, onFly: () => undefined, worlds: { see: () => undefined }, tour: NO_TOUR, ...over };
}

const OPERATOR = { display_name: 'Operator One', permissions: ['sim.control'], admin_url: null } as unknown as SessionUser;

function mount(over: Partial<AppConfig> = {}, status?: ConnectionStatus, client: SessionClient | null = null, props: Parameters<typeof hudProps>[0] = {}) {
  const store = createStationStore();
  store.receive(makeSnapshot(100, { clock: { day_type: 'weekday', multiplier: 60, paused: false, seed: 42 } }));
  if (status) store.setConnection(status);
  const view = render(
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <SelectionProvider store={createSelectionStore()}>
          <SessionContext value={client}>
            <Hud config={{ ...config, ...over }} {...hudProps(props)} />
          </SessionContext>
        </SelectionProvider>
      </StoreProvider>
    </I18nProvider>,
  );
  return { store, ...view };
}

describe('Hud', () => {
  const CLOCK = { day_type: 'weekday', multiplier: 10, paused: false, seed: 42 } as const;

  it.each([
    ['id', '07.08.58 WIB'],
    ['en', '07:08:58 WIB'],
  ] as const)('one clock: the stream sim_time in WIB, %s format, never the browser clock', (lang, text) => {
    const store = createStationStore();
    store.receive(makeSnapshot(100, { sim_time: '07:08:58', clock: { ...CLOCK, mode: 'simulated' } }));
    store.setConnection('connected');
    render(
      <I18nProvider initialLang={lang}>
        <StoreProvider store={store}>
          <ModePopoverProvider worlds={hudProps().worlds}>
            <Clock config={config} />
          </ModePopoverProvider>
        </StoreProvider>
      </I18nProvider>,
    );
    const clock = screen.getByRole('button');
    expect(clock.textContent).toBe(text);
    expect(clock.getAttribute('aria-label')).toBe(lang === 'id' ? 'Jam 07.08 WIB, Simulasi 10×' : 'Clock 07:08 WIB, Simulation 10×');
  });

  it.each([
    ['recording wins over pause', { mode: 'recording', paused: true }, 'Rekaman', 'info'],
    ['paused', { mode: 'simulated', paused: true }, 'Dijeda', 'warn'],
    ['simulated', { mode: 'simulated' }, 'Simulasi 10×', 'info'],
    ['simulated at 1×', { mode: 'simulated', multiplier: 1 }, 'Simulasi 1×', 'info'],
    ['no mode from an older producer', {}, 'Simulasi 10×', 'info'],
    ['real time', { mode: 'realtime', multiplier: 1 }, 'Waktu nyata', 'ok'],
  ] as const)('chip: %s', (_name, over, label, tone) => {
    const { store } = mount({}, 'connected');
    act(() => void store.receive(makeSnapshot(101, { clock: { ...CLOCK, ...over } })));
    expect(document.querySelector('.mode-label')?.textContent ?? null).toBe(label);
    expect(document.querySelector('.mode-chip')?.getAttribute('data-tone') ?? null).toBe(tone);
  });

  it('a fixture without a mode reads as a recording; its popover shows the rate and how to go live, no action', () => {
    mount({ mockMode: true, mockRate: 10 }, 'mock');
    fireEvent.click(screen.getByRole('button', { name: 'Rekaman' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('600×');
    expect(dialog.textContent).toContain(id['mode.golive']);
    expect(dialog.textContent).toContain(id['mode.note']);
    expect(dialog.textContent).toContain(id['daytype.weekday']);
    expect(dialog.querySelector('button')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Rekaman' })).toHaveFocus();
  });

  const clockButton = () => screen.getByRole('button', { name: /^Jam / });
  const REALTIME = { clock: { ...CLOCK, multiplier: 1, mode: 'realtime' } } as const;

  it('real time: the clock opens the popover with the day type and the note; nothing in it changes the simulation', () => {
    const { store } = mount({}, 'connected');
    act(() => void store.receive(makeSnapshot(101, REALTIME)));
    expect(clockButton().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(clockButton());
    const dialog = screen.getByRole('dialog', { name: id['mode.realtime'] });
    expect(clockButton().getAttribute('aria-expanded')).toBe('true');
    expect(dialog).toHaveFocus();
    expect(dialog.textContent).toContain(id['daytype.weekday']);
    expect(dialog.textContent).toContain(id['mode.note']);
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual([id['replay.to_peak'], id['replay.to_sunday']]);
    act(() => void store.receive(makeSnapshot(102, { sim_time: '00:00:00', clock: { ...REALTIME.clock, day_type: 'weekend_holiday' } })));
    expect(dialog.textContent).toContain(id['daytype.weekend_holiday']);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(clockButton()).toHaveFocus();
  });

  it.each([
    ['at the peak hour', { sim_time: '07:30:00', clock: REALTIME.clock }],
    ['at a quiet hour', { sim_time: '12:00:00', clock: REALTIME.clock }],
    ['in a demo', { sim_time: '12:00:00', clock: { ...CLOCK, mode: 'simulated' } }],
  ] as const)('%s the popover leads to both recordings, from one to the other and back; the focus stays on the clock', (_name, state) => {
    const worlds = { see: vi.fn() };
    const { store } = mount({}, 'connected', null, { worlds });
    act(() => void store.receive(makeSnapshot(101, state)));
    const choose = (name: string, others: string[]) => {
      fireEvent.click(clockButton());
      expect(within(screen.getByRole('dialog')).getAllByRole('button').map((b) => b.textContent).filter((text) => text !== name)).toEqual(others);
      const button = within(screen.getByRole('dialog')).getByRole('button', { name });
      act(() => button.focus());
      fireEvent.click(button);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(clockButton()).toHaveFocus();
    };
    const plays = (show: Show) =>
      act(() => {
        store.restart({ show, t0: 1797900000 });
        store.receive(makeSnapshot(0, { clock: { ...CLOCK, multiplier: 1, mode: 'recording' } }));
      });
    choose(id['replay.to_peak'], [id['replay.to_sunday']]);
    plays('peak');
    choose(id['replay.to_sunday'], [id['replay.to_live']]);
    plays('sunday');
    choose(id['replay.to_live'], [id['replay.to_peak']]);
    expect(worlds.see.mock.calls.flat()).toEqual(['peak', 'sunday', null]);
  });

  it('the chip and the clock share one popover, anchored to the clock; a press on the chip also closes it', () => {
    mount({}, 'connected');
    const chip = screen.getByRole('button', { name: 'Simulasi 60×' });
    fireEvent.click(clockButton());
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(chip.getAttribute('aria-expanded')).toBe('true');
    fireEvent.pointerDown(chip);
    fireEvent.click(chip);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.pointerDown(chip);
    fireEvent.click(chip);
    expect(clockButton().parentElement).toContainElement(screen.getByRole('dialog'));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('focus stays on the chip when the mode changes, and comes back to it from the popover', () => {
    const { store } = mount({}, 'connected');
    const chip = screen.getByRole('button', { name: 'Simulasi 60×' });
    act(() => chip.focus());
    act(() => void store.receive(makeSnapshot(101, REALTIME)));
    expect(chip).toHaveFocus();
    expect(chip).toHaveAccessibleName('Waktu nyata');
    fireEvent.click(chip);
    expect(screen.getByRole('dialog')).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(chip).toHaveFocus();
  });

  it.each(['realtime', 'simulated', 'recording'] as const)('a lost connection shows in mode %s, without the return action', (mode) => {
    const { store } = mount({}, 'disconnected');
    act(() => void store.receive(makeSnapshot(101, { clock: { ...CLOCK, mode } })));
    const chip = screen.getByRole('button', { name: 'Terputus · mencoba lagi' });
    expect(chip.getAttribute('data-tone')).toBe('crit');
    fireEvent.click(chip);
    expect(screen.queryByRole('button', { name: id['mode.return'] })).toBeNull();
  });

  describe('"Kembali ke waktu nyata"', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    const action = () => screen.queryByRole('button', { name: 'Kembali ke waktu nyata' });
    /** Whoever `users` says is signed in, answer after answer (the last one stays), with the popover open. */
    const openAs = async (...users: (SessionUser | null)[]) => {
      const load = vi.fn<SessionClient['load']>(async () => (users.length > 1 ? users.shift()! : users[0]!));
      const refresh = vi.fn(() => Promise.resolve(false));
      const view = mount({ authUrl: 'http://auth.test' }, 'connected', { load, refresh });
      expect(load, 'auth is asked only where the answer matters').not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Simulasi 60×' }));
      expect(action()).toBeNull();
      await act(async () => {});
      return { ...view, load, refresh, dialog: screen.getByRole('dialog') };
    };
    const openReturn = async () => {
      const view = await openAs(OPERATOR);
      return { ...view, action: action()! };
    };
    const refused = (status: number, reason: string) => Promise.resolve(Response.json({ reason }, { status }));

    it.each([
      ['a visitor', null],
      ['a person without the permission', { ...OPERATOR, permissions: [] }],
    ])('%s sees no action and no word about it, here or in the header', async (_name, user) => {
      const { dialog } = await openAs(user);
      expect(within(dialog).queryAllByRole('button').map((b) => b.textContent), 'only the ways to the recordings').toEqual([id['replay.to_peak'], id['replay.to_sunday']]);
      expect(within(dialog).queryAllByRole('link')).toEqual([]);
      expect(within(dialog).getByRole('status')).toBeEmptyDOMElement();
      expect(screen.getAllByRole('link').map((a) => new URL(a.getAttribute('href')!).host)).toEqual(['web', 'dash']);
      expect(document.body).not.toHaveTextContent(/masuk dengan|izin|akun|keluar/i);
    });

    it('in real time auth is not asked', async () => {
      const load = vi.fn<SessionClient['load']>().mockResolvedValue(OPERATOR);
      const { store } = mount({}, 'connected', { load, refresh: () => Promise.resolve(false) });
      act(() => void store.receive(makeSnapshot(101, REALTIME)));
      await act(async () => void fireEvent.click(clockButton()));
      expect(load).not.toHaveBeenCalled();
      await act(async () => void store.receive(makeSnapshot(102)));
      expect(action()).toBeInTheDocument();
    });

    it('a session that ends elsewhere takes the action away', async () => {
      await openAs(OPERATOR, null);
      expect(action()).toBeInTheDocument();
      await act(async () => void window.dispatchEvent(new Event('focus')));
      expect(action()).toBeNull();
    });

    it('401: refreshes once and repeats once', async () => {
      const fetched = vi.fn().mockImplementationOnce(() => refused(401, 'unauthenticated')).mockResolvedValue(new Response('{}'));
      vi.stubGlobal('fetch', fetched);
      const view = await openReturn();
      view.refresh.mockResolvedValue(true);
      await act(async () => void fireEvent.click(view.action));
      expect(view.refresh).toHaveBeenCalledTimes(1);
      expect(fetched).toHaveBeenCalledTimes(2);
      expect(view.dialog).toHaveTextContent(id['mode.return.ack']);
    });

    it('401 without a way to refresh: the action goes without a word; the focus goes to the clock and the popover stays', async () => {
      const fetched = vi.fn(() => refused(401, 'unauthenticated'));
      vi.stubGlobal('fetch', fetched);
      const view = await openReturn();
      act(() => view.action.focus());
      await act(async () => void fireEvent.click(view.action));
      expect(fetched).toHaveBeenCalledTimes(1);
      expect(action()).toBeNull();
      expect(view.dialog).toBeInTheDocument();
      expect(within(view.dialog).getByRole('status')).toBeEmptyDOMElement();
      expect(clockButton()).toHaveFocus();
    });

    it('403: says so, and asks auth again who this is', async () => {
      vi.stubGlobal('fetch', vi.fn(() => refused(403, 'permission_denied')));
      const { dialog } = await openAs(OPERATOR, { ...OPERATOR, permissions: [] });
      await act(async () => void fireEvent.click(action()!));
      expect(dialog).toHaveTextContent(id['control.forbidden']);
      expect(action()).toBeNull();
    });

    it('posts once; the action goes, focus moves to the clock, the result stays readable for 4 s', async () => {
      vi.useFakeTimers();
      let answer: (r: Response) => void = () => undefined;
      const fetched = vi.fn(() => new Promise<Response>((r) => (answer = r)));
      vi.stubGlobal('fetch', fetched);
      const { store, action } = await openReturn();
      act(() => action.focus());
      fireEvent.click(action);
      fireEvent.click(action);
      expect(fetched).toHaveBeenCalledTimes(1);
      expect(fetched).toHaveBeenCalledWith('http://api/api/v1/control/realtime', expect.objectContaining({ method: 'POST', credentials: 'include' }));
      act(() => void store.receive(makeSnapshot(101, REALTIME)));
      expect(action).not.toBeInTheDocument();
      expect(clockButton()).toHaveFocus();
      await act(async () => answer(new Response('{}')));
      const dialog = screen.getByRole('dialog');
      act(() => void vi.advanceTimersByTime(3900));
      expect(dialog.textContent).toContain(id['mode.return.ack']);
      act(() => void vi.advanceTimersByTime(200));
      expect(dialog.textContent).not.toContain(id['mode.return.ack']);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('button', { name: 'Waktu nyata' })).toHaveFocus();
    });

    it.each([
      ['replay mode', () => Promise.resolve(Response.json({ reason: 'replay_mode' }, { status: 409 })), 'control.replay_mode', 'crit'],
      ['another refusal', () => Promise.resolve(new Response('', { status: 422 })), 'control.rejected', 'crit'],
      ['too many requests', () => Promise.resolve(Response.json({ reason: 'rate_limited' }, { status: 429 })), 'control.rate_limited', 'warn'],
      ['no answer from the simulator', () => Promise.resolve(Response.json({ reason: 'simulator_timeout' }, { status: 504 })), 'control.timeout', 'warn'],
      ['api down', () => Promise.reject(new TypeError('failed')), 'control.unreachable', 'crit'],
    ] as const)('says so inline: %s', async (_name, reply, key, tone) => {
      vi.stubGlobal('fetch', vi.fn(reply));
      const { action } = await openReturn();
      await act(async () => void fireEvent.click(action));
      const result = document.querySelector('.mode-result')!;
      expect(result.textContent).toBe(id[key]);
      expect(result.getAttribute('data-tone')).toBe(tone);
    });
  });

  describe('the bar at the top of the scene', () => {
    const live = { mode: 'realtime', multiplier: 1 } as const;
    const bar = () => document.querySelector('.replay-bar');

    it.each([
      ['a quiet hour', { sim_time: '12:00:00' }, 'Stasiun sedang sepi'],
      ['closed', { sim_time: '00:30:00', platforms: [{ track: 1, waiting: 0, occupancy: 0, crowd_level: 'normal' }] as Snapshot['platforms'] }, 'Stasiun tutup'],
      ['the peak hour', { sim_time: '07:30:00' }, null],
      // 07:30 in Jakarta on 27 December 2026, a Sunday, and on the day before.
      ['a car-free Sunday', { sim_time: '07:30:00', emitted_at: '2026-12-27T00:30:00Z', clock: { ...CLOCK, ...live, day_type: 'weekend_holiday' } }, 'Car Free Day sampai 10.00'],
      ['a Saturday', { sim_time: '07:30:00', emitted_at: '2026-12-26T00:30:00Z', clock: { ...CLOCK, ...live, day_type: 'weekend_holiday' } }, 'Stasiun sedang sepi'],
    ] as const)('in real time, %s', (_name, over, text) => {
      const { store } = mount({}, 'connected');
      act(() => void store.receive(makeSnapshot(101, { clock: { ...CLOCK, ...live }, ...over })));
      expect(bar()?.querySelector('p')?.textContent ?? null).toBe(text);
      if (text) expect(within(bar() as HTMLElement).getByRole('button', { name: 'Lihat jam sibuk' })).toBeInTheDocument();
    });

    it.each([
      ['12:00:00', null],
      ['07:30:00', 'Car Free Day sampai 10.00'],
    ])('a demo of a weekend at %s: only the road without cars gets a line, and no way out of the demo', (sim_time, text) => {
      const { store } = mount({}, 'connected');
      act(() => void store.receive(makeSnapshot(101, { sim_time, clock: { ...CLOCK, mode: 'simulated', day_type: 'weekend_holiday' } })));
      expect(bar()?.textContent ?? null).toBe(text);
      expect(bar()?.querySelector('button') ?? null).toBeNull();
    });

    it('names the recording of the Sunday morning; the dashboard, which does not have it, opens in real time', () => {
      const { store } = mount({}, 'connected');
      act(() => {
        store.restart({ show: 'sunday', t0: 1797900000 });
        store.receive(makeSnapshot(0, { clock: { ...CLOCK, multiplier: 1, mode: 'recording', day_type: 'weekend_holiday' } }));
      });
      expect(within(bar() as HTMLElement).getByRole('status')).toHaveTextContent('Rekaman · Car Free Day sampai 10.00');
      expect(within(bar() as HTMLElement).getByRole('button', { name: 'Lihat waktu nyata' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Rekaman Minggu' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: id['nav.dashboard'] }).getAttribute('href')).toBe('http://dash/?theme=system&lang=id');
    });

    it('names the recording, in the chip and the popover too; the dashboard link shows the same second', () => {
      const { store } = mount({}, 'connected');
      act(() => {
        store.restart({ show: 'peak', t0: 1797900000 });
        store.receive(makeSnapshot(0, { clock: { ...CLOCK, multiplier: 1, mode: 'recording' } }));
      });
      expect(within(bar() as HTMLElement).getByRole('status')).toHaveTextContent('Rekaman jam sibuk · hari kerja');
      expect(within(bar() as HTMLElement).getByRole('button', { name: 'Lihat waktu nyata' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: id['nav.dashboard'] }).getAttribute('href')).toBe('http://dash/?theme=system&lang=id&replay=1797900000');
      fireEvent.click(screen.getByRole('button', { name: 'Rekaman jam sibuk' }));
      expect(screen.getByRole('dialog')).toHaveTextContent('diputar berulang pada 1×');
      expect(screen.getByRole('dialog')).not.toHaveTextContent(/pnpm|simulator/);
    });

    it('says at any hour that the recording loads, and for a while that it did not come', () => {
      vi.useFakeTimers();
      onTestFinished(() => void vi.useRealTimers());
      const worlds = { see: vi.fn() };
      const { store } = mount({}, 'connected', null, { worlds });
      act(() => void store.receive(makeSnapshot(101, { sim_time: '07:30:00', clock: { ...CLOCK, ...live } })));
      const says = (recording: 'loading' | 'missing') => {
        act(() => store.setRecording(recording));
        expect(within(bar() as HTMLElement).getByRole('status')).toHaveTextContent(id[`replay.${recording}`]);
        return within(bar() as HTMLElement).getByRole('button');
      };
      expect(says('loading')).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(says('loading'));
      expect(worlds.see, 'one is on its way').not.toHaveBeenCalled();
      expect(says('missing')).toHaveAttribute('aria-disabled', 'false');
      expect(says('missing')).toHaveTextContent(id['replay.to_peak']);
      act(() => vi.advanceTimersByTime(8000));
      expect(bar()).toBeNull();
      // From one recording to the other: the way back to real time stays open.
      act(() => store.restart({ show: 'sunday', t0: 1 }));
      expect(says('loading')).toHaveTextContent(id['replay.to_live']);
      expect(says('loading')).toHaveAttribute('aria-disabled', 'false');
      fireEvent.click(says('loading'));
      expect(worlds.see).toHaveBeenLastCalledWith(null);
    });

    it('is not there in mock mode, whose link carries no replay', () => {
      const { store } = mount({ mockMode: true }, 'connected');
      act(() => void store.receive(makeSnapshot(101, { sim_time: '12:00:00', clock: { ...CLOCK, ...live } })));
      expect(bar()).toBeNull();
      expect(screen.getByRole('link', { name: id['nav.dashboard'] }).getAttribute('href')).not.toContain('replay');
    });
  });

  it('Escape in a header menu is consumed, so a 3D popup listener on window does not also close', () => {
    mount();
    let reachedWindow = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) reachedWindow += 1;
    };
    window.addEventListener('keydown', onKey);
    fireEvent.click(screen.getByRole('button', { name: 'Bahasa: Bahasa Indonesia' }));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    window.removeEventListener('keydown', onKey);
    expect(reachedWindow).toBe(1);
  });

  it('a popover closes when focus moves out of it', () => {
    mount({}, 'mock');
    fireEvent.click(screen.getByRole('button', { name: 'Rekaman' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.focusIn(screen.getByRole('link', { name: id['nav.dashboard'] }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('disconnected reads "Terputus · mencoba lagi"; header and panel offer "Coba lagi" with the stale time', () => {
    const store = createStationStore();
    store.receive(makeSnapshot(100));
    store.setConnection('disconnected');
    let retried = 0;
    render(
      <I18nProvider initialLang="id">
        <StoreProvider store={store}>
          <SelectionProvider store={createSelectionStore()}>
            <Hud config={config} {...hudProps({ onRetry: () => (retried += 1) })} />
          </SelectionProvider>
        </StoreProvider>
      </I18nProvider>,
    );
    expect(screen.getByText('Terputus · mencoba lagi')).toBeTruthy();
    const buttons = screen.getAllByRole('button', { name: 'Coba sambungkan lagi sekarang' });
    expect(buttons.length).toBeGreaterThanOrEqual(1);
    buttons.forEach((b) => fireEvent.click(b));
    expect(retried).toBe(buttons.length);
    act(() => store.setConnection('connected'));
    expect(screen.queryByRole('button', { name: 'Coba sambungkan lagi sekarang' })).toBeNull();
  });

  it('bell counts active alerts and lists them', () => {
    const { store } = mount();
    expect(screen.getByRole('button', { name: 'Pusat peringatan, 0 aktif' })).toBeTruthy();
    act(() => {
      store.receive(
        makeSnapshot(101, {
          alerts: [
            { id: 'A1', key: 'alert.platform_crowded', severity: 'warning', params: { track: '2' }, subject: { kind: 'platform', id: '2' }, raised_at: '07:05:00' },
          ],
        }),
      );
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pusat peringatan, 1 aktif' }));
    expect(screen.getByRole('dialog').textContent).toContain('Peron jalur 2 padat');
    expect(screen.getByRole('dialog').textContent).toContain('Peringatan · 07.05.00');
    act(() => {
      store.receive(makeDelta(102, { alerts: [{ id: 'A1', key: 'alert.platform_crowded', severity: 'warning', params: { track: '2' }, subject: { kind: 'platform', id: '2' }, raised_at: '07:05:00', cleared_at: '07:09:00' }] }));
    });
    expect(screen.getByRole('tab', { name: /^Aktif,\s?0$/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('dialog').textContent).not.toContain('Peron jalur 2 padat');
    fireEvent.click(screen.getByRole('tab', { name: /^Semua,\s?1$/ }));
    expect(screen.getByRole('dialog').textContent).toContain('Selesai · 07.09.00');
  });

  it('"Lihat di 3D" in the alerts center flies to the subject and closes the center', () => {
    const flown: unknown[] = [];
    const store = createStationStore();
    store.receive(
      makeSnapshot(100, {
        alerts: [{ id: 'A1', key: 'alert.platform_crowded', severity: 'warning', params: { track: '2' }, subject: { kind: 'platform', id: '2' }, raised_at: '07:05:00' }],
      }),
    );
    render(
      <I18nProvider initialLang="id">
        <StoreProvider store={store}>
          <SelectionProvider store={createSelectionStore()}>
            <Hud config={config} {...hudProps({ onFly: (t) => flown.push(t) })} />
          </SelectionProvider>
        </StoreProvider>
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Pusat peringatan, 1 aktif' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lihat di 3D: Peron jalur 2 padat' }));
    expect(flown).toEqual([{ kind: 'platform', track: 2 }]);
    expect(screen.queryByRole('dialog')).toBeNull();

    // On a phone the bell stands in the menu of the header, which goes too.
    const menu = screen.getByRole('button', { name: 'Menu, 1 peringatan aktif' });
    fireEvent.click(menu);
    const sheet = within(document.querySelector<HTMLElement>('.header-sheet')!);
    fireEvent.click(sheet.getByRole('button', { name: 'Pusat peringatan, 1 aktif' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Lihat di 3D: Peron jalur 2 padat' }));
    expect(flown).toHaveLength(2);
    expect(document.querySelector('.header-sheet')).toBeNull();
    expect(document.activeElement).toBe(menu);
  });

  it('disclaimer bar: one line in the active language, language switch without remount (decision 142)', () => {
    mount();
    const bar = document.querySelector('.disclaimer-bar') as HTMLElement;
    const hud = document.querySelector('.hud') as HTMLElement;
    expect(hud.contains(bar)).toBe(false);
    expect(bar.textContent).toBe(id['disclaimer.id']);
    expect(bar.querySelectorAll('p')).toHaveLength(1);
    expect(bar.querySelector('p')!.lang).toBe('id');
    fireEvent.click(screen.getByRole('button', { name: 'Bahasa: Bahasa Indonesia' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: en['lang.en'] }));
    expect(document.querySelector('.disclaimer-bar')).toBe(bar);
    expect(bar.textContent).toBe(en['disclaimer.en']);
    expect(bar.querySelector('p')!.lang).toBe('en');
    expect(screen.getByRole('button', { name: /^Clock 07:00 WIB/ })).toBeTruthy();
  });

  it('theme menu persists the choice and sets data-theme', () => {
    mount();
    const button = screen.getByRole('button', { name: 'Tema: Ikuti sistem' });
    // Decision 156: the app-drawn tooltip, not the native title.
    expect(button.querySelector('.tip')).toHaveTextContent('Tema: Ikuti sistem');
    expect(button).not.toHaveAttribute('title');
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('menuitemradio', { name: id['theme.dark'] }));
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(localStorage.getItem('theme')).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: 'Tema: Gelap' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: id['theme.system'] }));
    expect(document.documentElement.dataset['theme']).toBeUndefined();
  });

  it('"Ikuti siang/malam simulasi" follows simulated sunrise and sunset (decision 109)', () => {
    const { store } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Tema: Ikuti sistem' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: id['theme.follow_sim'] }));
    expect(localStorage.getItem('theme')).toBe('sim');
    act(() => store.receive(makeDelta(101, { sim_time: '18:30:00' })));
    expect(document.documentElement.dataset['theme']).toBe('dark');
    act(() => store.receive(makeDelta(102, { sim_time: '06:00:00' })));
    expect(document.documentElement.dataset['theme']).toBe('light');
    fireEvent.click(screen.getByRole('button', { name: `Tema: ${id['theme.follow_sim']}` }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: id['theme.system'] }));
    act(() => store.receive(makeDelta(103, { sim_time: '19:00:00' })));
    expect(document.documentElement.dataset['theme']).toBeUndefined();
  });

  it('mark links home, an icon link goes to the dashboard', () => {
    mount();
    const brand = screen.getByRole('link', { name: /^MRT3D Sim/ });
    // Decision 144: cross-app links carry the current theme and language.
    expect(brand.getAttribute('href')).toBe('http://web/?theme=system&lang=id');
    // Decision 132: the mark only, no product label beside it.
    expect(brand.textContent).toBe('');
    const dashboard = screen.getByRole('link', { name: id['nav.dashboard'] });
    expect(dashboard.getAttribute('href')).toBe('http://dash/?theme=system&lang=id');
    fireEvent.click(screen.getByRole('button', { name: 'Bahasa: Bahasa Indonesia' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: en['lang.en'] }));
    act(() => setTheme('dark'));
    expect(dashboard.getAttribute('href')).toBe('http://dash/?theme=dark&lang=en');
    expect(brand.getAttribute('href')).toBe('http://web/?theme=dark&lang=en');
    act(() => setTheme('sim'));
    // "Follow simulated day/night" is the viewer's own: the link sends what shows (light until the first clock).
    expect(dashboard.getAttribute('href')).toBe('http://dash/?theme=light&lang=en');
    act(() => setTheme('system'));
  });

  it('station menu: the line in order, only Bundaran HI can be chosen (decision 134)', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Stasiun: BHI Bundaran HI' }));
    const items = screen.getAllByRole('menuitemradio');
    expect(items).toHaveLength(13);
    expect(items[0]).toHaveTextContent('Lebak Bulusbelum disimulasikan');
    expect(items[0]).toHaveAttribute('aria-disabled', 'true');
    expect(items[11]).toHaveTextContent('Dukuh Atasbelum disimulasikan');
    expect(items[12]).toHaveAttribute('aria-checked', 'true');
    expect(items[12]).not.toHaveAttribute('aria-disabled');
    fireEvent.click(items[3]!);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.click(items[12]!);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('the orbit stops when less motion is chosen while it turns', async () => {
    const commands: unknown[] = [];
    render(
      <I18nProvider initialLang="id">
        <StoreProvider store={createStationStore()}>
          <SelectionProvider store={createSelectionStore()}>
            <Hud config={config} {...hudProps({ orbiting: true, command: (c) => commands.push(c) })} />
          </SelectionProvider>
        </StoreProvider>
      </I18nProvider>,
    );
    expect(commands).toEqual([]);
    await act(async () => void (document.documentElement.dataset['motion'] = 'less'));
    expect(commands).toEqual([{ type: 'orbit', on: false }]);
    await act(async () => void delete document.documentElement.dataset['motion']);
  });

  it('camera toolbar: grouped tools named with their key, roving tabindex, orbit pressed state', () => {
    const commands: unknown[] = [];
    const picked: string[] = [];
    render(
      <I18nProvider initialLang="id">
        <StoreProvider store={createStationStore()}>
          <SelectionProvider store={createSelectionStore()}>
            <Hud config={config} {...hudProps({ current: 'platform', command: (c) => commands.push(c), onPreset: (p) => picked.push(p) })} />
          </SelectionProvider>
        </StoreProvider>
      </I18nProvider>,
    );
    const bar = screen.getByRole('toolbar', { name: id['camera.group'] });
    const zoomIn = screen.getByRole('button', { name: id['camera.zoom_in'] });
    expect(zoomIn.getAttribute('aria-keyshortcuts')).toBe('+');
    expect(zoomIn.querySelector('.cam-tip kbd')?.textContent).toBe('+');
    fireEvent.click(zoomIn);
    fireEvent.click(screen.getByRole('button', { name: id['camera.rotate_right'] }));
    fireEvent.click(screen.getByRole('button', { name: id['camera.orbit'] }));
    expect(commands).toEqual([{ type: 'zoom', dir: 1 }, { type: 'rotate', dir: 1 }, { type: 'orbit', on: true }]);
    expect(screen.getByRole('button', { name: id['camera.orbit'] }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: id['camera.reset'] }));
    expect(picked).toEqual(['overview']);
    expect(bar.querySelectorAll('[tabindex="0"]').length).toBeLessThanOrEqual(1);
  });

  it('views menu: groups, the current view checked, re-selecting flies again; "Ke insiden aktif" off without an incident', () => {
    const picked: string[] = [];
    render(
      <I18nProvider initialLang="id">
        <StoreProvider store={createStationStore()}>
          <SelectionProvider store={createSelectionStore()}>
            <Hud config={config} {...hudProps({ current: 'ent-b', onPreset: (p) => picked.push(p) })} />
          </SelectionProvider>
        </StoreProvider>
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: id['camera.views'] }));
    const menu = screen.getByRole('menu', { name: id['camera.views'] });
    expect(Array.from(menu.querySelectorAll('[role="group"]'), (g) => g.getAttribute('aria-label'))).toEqual([
      id['camera.group.main'],
      id['camera.group.entrances'],
      id['camera.group.detail'],
    ]);
    const items = screen.getAllByRole('menuitemradio');
    expect(items.map((i) => i.textContent)).toEqual([
      `${id['camera.overview']}1`,
      `${id['camera.concourse']}2`,
      `${id['camera.platform']}3`,
      `${id['camera.paid']}4`,
      'A', 'B', 'C', 'D', 'E', 'F',
      id['camera.security'],
      id['camera.lift'],
      id['camera.benches'],
      id['camera.side_exit'],
      id['camera.scissors'],
      id['camera.train'],
      id['camera.street_a'],
      id['camera.street_b'],
    ]);
    // No snapshot: no train stands at the platform, so "Dalam kereta" is disabled and says why.
    const train = screen.getByRole('menuitemradio', { name: id['camera.train'] });
    expect(train.getAttribute('aria-disabled')).toBe('true');
    expect(menu).toHaveTextContent(id['camera.train.none']);
    fireEvent.click(train);
    expect(picked).toEqual([]);
    const b = screen.getByRole('menuitemradio', { name: 'B' });
    expect(b.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(b);
    fireEvent.click(b);
    expect(picked).toEqual(['ent-b']);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: id['camera.views'] }));
    const toIncident = screen.getByRole('menuitem', { name: new RegExp(id['camera.to_incident']) });
    expect(toIncident.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(toIncident);
    expect(picked).toEqual(['ent-b']);
  });

  it('views menu: the roundabout is offered only with the streets round the station', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: id['camera.views'] }));
    expect(screen.queryByRole('menuitemradio', { name: id['camera.roundabout'] })).toBeNull();
    expect(screen.queryByRole('menuitemcheckbox')).toBeNull();
    cleanup();
    mount({ world: true });
    fireEvent.click(screen.getByRole('button', { name: id['camera.views'] }));
    expect(screen.getByRole('menuitemradio', { name: id['camera.roundabout'] })).toBeInTheDocument();
  });

  describe('the shot at the roundabout', () => {
    const play = vi.fn<(linked: boolean) => Promise<boolean>>(() => Promise.resolve(true));
    const hud = (over: Partial<AppConfig> = {}, onCinema: typeof play | undefined = play) => (
      <I18nProvider initialLang="id">
        <StoreProvider store={createStationStore()}>
          <SelectionProvider store={createSelectionStore()}>
            <Hud config={{ ...config, world: true, ...over }} {...hudProps({ onCinema })} />
          </SelectionProvider>
        </StoreProvider>
      </I18nProvider>
    );
    const press = (key: string) => act(() => void fireEvent.keyDown(window, { key }));
    const item = () => screen.getByRole('menuitem', { name: id['camera.cinema'] });
    afterEach(() => {
      play.mockClear();
      delete document.documentElement.dataset['motion'];
    });

    it('plays from the menu, beside the roundabout, and by key', () => {
      render(hud());
      press('v');
      const items: Element[] = Array.from(screen.getByRole('menu').querySelectorAll('[role^="menuitem"]'));
      expect(items.indexOf(item()) - items.indexOf(screen.getByRole('menuitemradio', { name: id['camera.roundabout'] }))).toBe(1);
      expect(item()).toHaveAttribute('aria-keyshortcuts', 'C');
      fireEvent.keyDown(item(), { key: 'Enter' });
      expect(play).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('menu')).toBeNull();
      expect(screen.getByRole('button', { name: id['camera.views'] }), 'where the focus comes back to').toHaveFocus();
      press('v');
      fireEvent.click(item());
      press('c');
      expect(play.mock.calls, 'with the way there').toEqual([[false], [false], [false]]);
      press('?');
      expect(screen.getByRole('dialog', { name: id['help.title'] })).toHaveTextContent(`${id['camera.cinema']}C`);
    });

    it('its link plays it once, as soon as it can', () => {
      const { rerender } = render(hud({ cinema: true }, undefined));
      rerender(hud({ cinema: true }));
      expect(play.mock.calls).toEqual([[true]]);
      rerender(hud({ cinema: true }, undefined));
      rerender(hud({ cinema: true }));
      expect(play).toHaveBeenCalledTimes(1);
      press('c');
      expect(play).toHaveBeenLastCalledWith(false);
    });

    it('says it when it does not come', async () => {
      play.mockResolvedValueOnce(false);
      render(hud());
      press('c');
      expect(await screen.findByText(id['camera.cinema.missing'])).toHaveAttribute('role', 'status');
    });

    it.each(['menu', 'key', 'link'])('with less motion it is off and says why: %s', async (way) => {
      document.documentElement.dataset['motion'] = 'less';
      render(hud({ cinema: way === 'link' }));
      if (way === 'menu') {
        press('v');
        expect(item()).toHaveAttribute('aria-disabled', 'true');
        expect(item()).toHaveAccessibleDescription(id['camera.cinema.reduced']);
        fireEvent.click(item());
      } else if (way === 'key') press('c');
      expect(screen.getByText(id['camera.cinema.reduced'])).toHaveAttribute('role', 'status');
      expect(play).not.toHaveBeenCalled();
      await act(async () => void delete document.documentElement.dataset['motion']);
      press('c');
      expect(play.mock.calls, 'with the way there, though the link asked for it').toEqual([[false]]);
    });

    it('Help says that who drives and walks in the street is decoration', () => {
      render(hud());
      press('?');
      expect(screen.getByRole('dialog', { name: id['help.title'] })).toHaveTextContent(id['world.traffic']);
    });

    it('is not offered without the streets', () => {
      render(hud({ world: false }, undefined));
      press('v');
      expect(screen.queryByRole('menuitem', { name: id['camera.cinema'] })).toBeNull();
      press('c');
      press('?');
      expect(screen.getByRole('dialog', { name: id['help.title'] })).not.toHaveTextContent(id['camera.cinema']);
    });
  });

  it('views menu: the best known names are on and the others off; each goes and comes by click and by key on its own, and the browser remembers it', () => {
    mount({ world: true });
    fireEvent.click(screen.getByRole('button', { name: id['camera.views'] }));
    const names = screen.getByRole('menuitemcheckbox', { name: id['world.names'] });
    const others = screen.getByRole('menuitemcheckbox', { name: id['world.names.others'] });
    const expectOn = (known: boolean, other: boolean): void => {
      expect([names, others].map((n) => n.getAttribute('aria-checked'))).toEqual([`${known}`, `${other}`]);
      expect([storedSwitch('building-names', true).get(), storedSwitch('other-building-names', false).get()], 'as after a reload').toEqual([known, other]);
    };
    expectOn(true, false);
    fireEvent.click(names);
    expectOn(false, false);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'End' });
    expect(others).toHaveFocus();
    fireEvent.keyDown(others, { key: ' ' });
    expectOn(false, true);
    fireEvent.keyDown(others, { key: 'ArrowUp' });
    expect(names).toHaveFocus();
    fireEvent.keyDown(names, { key: 'Enter' });
    expectOn(true, true);
    fireEvent.click(others);
    expectOn(true, false);
  });

  it('keys drive the camera and open the views menu and the help sheet, never while typing', () => {
    const commands: unknown[] = [];
    const picked: string[] = [];
    render(
      <I18nProvider initialLang="id">
        <StoreProvider store={createStationStore()}>
          <SelectionProvider store={createSelectionStore()}>
            <Hud config={config} {...hudProps({ command: (c) => commands.push(c), onPreset: (p) => picked.push(p) })} />
          </SelectionProvider>
        </StoreProvider>
      </I18nProvider>,
    );
    fireEvent.keyDown(window, { key: 'q' });
    fireEvent.keyDown(window, { key: 'w' });
    fireEvent.keyDown(window, { key: '3' });
    fireEvent.keyDown(window, { key: '0' });
    expect(commands).toEqual([{ type: 'rotate', dir: -1 }, { type: 'pan', x: 0, z: 1 }]);
    expect(picked).toEqual(['platform', 'overview']);
    const input = document.createElement('input');
    document.body.append(input);
    fireEvent.keyDown(input, { key: 'e' });
    expect(commands).toHaveLength(2);
    input.remove();
    act(() => {
      fireEvent.keyDown(window, { key: '?' });
    });
    const sheet = screen.getByRole('dialog', { name: id['help.title'] });
    expect(sheet.textContent).toContain(id['keys.orbit']);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: id['help.title'] })).toBeNull();
    act(() => {
      fireEvent.keyDown(window, { key: 'v' });
    });
    expect(screen.getByRole('menu', { name: id['camera.views'] })).toBeTruthy();
  });

  it('opening one popover closes the other: sheet then views by key, views then language, language then sheet', () => {
    mount();
    const sheetName = { name: id['help.title'] };
    act(() => {
      fireEvent.keyDown(window, { key: '?' });
    });
    expect(screen.getByRole('dialog', sheetName)).toBeTruthy();
    act(() => {
      fireEvent.keyDown(document.body, { key: 'v' });
    });
    expect(screen.getByRole('menu', { name: id['camera.views'] })).toBeTruthy();
    expect(screen.queryByRole('dialog', sheetName)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bahasa: Bahasa Indonesia' }));
    expect(screen.queryByRole('menu', { name: id['camera.views'] })).toBeNull();
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    act(() => {
      fireEvent.keyDown(document.body, { key: '?' });
    });
    expect(screen.getByRole('dialog', sheetName)).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('the help sheet switches single-key shortcuts off and, from its toolbar button, on again', () => {
    mount();
    const sheetName = { name: id['help.title'] };
    fireEvent.keyDown(window, { key: '?' });
    const toggle = screen.getByRole('switch', { name: id['keys.single'] });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    // No control advertises a key that does nothing; the open sheet ignores ? too.
    expect(document.querySelector('[aria-keyshortcuts]')).toBeNull();
    fireEvent.keyDown(window, { key: '?' });
    expect(screen.getByRole('dialog', sheetName)).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', sheetName)).toBeNull();
    fireEvent.keyDown(window, { key: '?' });
    expect(screen.queryByRole('dialog', sheetName)).toBeNull();
    fireEvent.click(screen.getByRole('button', sheetName));
    fireEvent.click(screen.getByRole('switch', { name: id['keys.single'] }));
    fireEvent.keyDown(window, { key: '?' });
    expect(screen.queryByRole('dialog', sheetName)).toBeNull();
  });
});
