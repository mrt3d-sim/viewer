import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../config';
import { I18nProvider } from '../i18n/I18nProvider';
import en from '../i18n/en.json';
import id from '../i18n/id.json';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore, type ConnectionStatus } from '../state/store';
import { makeDelta, makeSnapshot } from '../state/testMessages';
import { Clocks } from './Clocks';
import { Hud } from './Hud';
import { createSelectionStore } from '../selection/selection';
import { SelectionProvider } from '../selection/SelectionProvider';
import type { ComponentProps } from 'react';

const config: AppConfig = {
  apiBaseUrl: 'http://api',
  wsUrl: 'ws://api',
  assetsBaseUrl: '/assets',
  webUrl: 'http://web',
  dashboardUrl: 'http://dash',
  mockMode: false,
  mockRate: 1,
  testHooks: false,
  capture: false,
};

function hudProps(over: Partial<ComponentProps<typeof Hud>> = {}): Omit<ComponentProps<typeof Hud>, 'config'> {
  return { current: 'overview', orbiting: false, command: () => undefined, onPreset: () => undefined, onFly: () => undefined, ...over };
}

function mount(over: Partial<AppConfig> = {}, status?: ConnectionStatus) {
  const store = createStationStore();
  store.receive(makeSnapshot(100, { clock: { day_type: 'weekday', multiplier: 60, paused: false, seed: 42 } }));
  if (status) store.setConnection(status);
  const onPreset = () => undefined;
  const view = render(
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <SelectionProvider store={createSelectionStore()}>
          <Hud config={{ ...config, ...over }} {...hudProps({ onPreset })} />
        </SelectionProvider>
      </StoreProvider>
    </I18nProvider>,
  );
  return { store, ...view };
}

describe('Hud', () => {
  it('clock pair: sim time with the speed tag, WIB time, in a labelled group', () => {
    mount();
    const group = screen.getByRole('group', { name: id['hud.clocks'] });
    expect(group.textContent).toContain(id['hud.sim_time']);
    expect(group.textContent).toContain(id['hud.wib']);
    expect(screen.getByText('07:00:00')).toBeTruthy();
    expect(screen.getByText('60×')).toBeTruthy();
    expect(group.querySelector('.clock-wib')?.textContent).toMatch(/^\d\d:\d\d$/);
  });

  it('WIB is the Asia/Jakarta wall clock, minute precision', () => {
    const store = createStationStore();
    render(
      <I18nProvider initialLang="id">
        <StoreProvider store={store}>
          <Clocks config={config} now={() => Date.UTC(2026, 11, 17, 13, 31, 59)} />
        </StoreProvider>
      </I18nProvider>,
    );
    expect(document.querySelector('.clock-wib')?.textContent).toBe('20:31');
    expect(document.querySelector('.clock-sim')?.textContent).toBe('--:--:--');
  });

  it('a paused clock says Dijeda instead of the speed', () => {
    const { store } = mount();
    act(() => {
      store.receive(makeSnapshot(101, { clock: { day_type: 'weekday', multiplier: 60, paused: true, seed: 42 } }));
    });
    expect(screen.getByText(id['hud.paused'])).toBeTruthy();
    expect(screen.queryByText('60×')).toBeNull();
  });

  it('a recording shows the replay speed: multiplier times mockRate', () => {
    mount({ mockMode: true, mockRate: 10 });
    expect(screen.getByText('600×')).toBeTruthy();
  });

  it.each([
    ['connecting', 'mode.connecting', 'neutral'],
    ['connected', 'mode.live', 'ok'],
    ['disconnected', 'mode.disconnected', 'crit'],
    ['mock', 'mode.mock', 'info'],
  ] as const)('mode chip for %s: word, dot tone and explainer', (status, key, tone) => {
    mount({}, status);
    const chip = screen.getByRole('button', { name: new RegExp(id[key]) });
    expect(chip.getAttribute('data-tone')).toBe(tone);
    expect(chip.getAttribute('aria-haspopup')).toBe('dialog');
    fireEvent.click(chip);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain(id['mode.simulated']);
    expect(dialog.textContent).toContain(id['daytype.weekday']);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(chip).toHaveFocus();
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
    fireEvent.click(screen.getByRole('button', { name: new RegExp(id['mode.mock']) }));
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
    expect(screen.getByRole('dialog').textContent).toContain('Peringatan · 07.05.00 waktu simulasi');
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
  });

  it('disclaimer bar: ID shows both lines, EN only EN, language switch without remount', () => {
    mount();
    const bar = document.querySelector('.disclaimer-bar') as HTMLElement;
    const hud = document.querySelector('.hud') as HTMLElement;
    expect(hud.contains(bar)).toBe(false);
    expect(bar.textContent).toContain(id['disclaimer.id']);
    expect(bar.textContent).toContain(en['disclaimer.en']);
    fireEvent.click(screen.getByRole('button', { name: 'Bahasa: Bahasa Indonesia' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: en['lang.en'] }));
    expect(document.querySelector('.disclaimer-bar')).toBe(bar);
    expect(bar.textContent).toContain(en['disclaimer.en']);
    expect(bar.textContent).not.toContain(id['disclaimer.id']);
    expect(screen.getByRole('group', { name: en['hud.clocks'] })).toBeTruthy();
  });

  it('theme menu persists the choice and sets data-theme', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Tema: Ikuti sistem' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: id['theme.dark'] }));
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(localStorage.getItem('theme')).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: 'Tema: Gelap' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: id['theme.system'] }));
    expect(document.documentElement.dataset['theme']).toBeUndefined();
  });

  it('speed is labelled for pointer and screen reader (V7)', () => {
    mount();
    const speed = screen.getByTitle('Kecepatan simulasi 60×');
    expect(speed.textContent).toBe('Kecepatan simulasi 60×60×');
    expect(screen.getByText('Kecepatan simulasi 60×').className).toBe('sr-only');
    expect(screen.getByText('60×').getAttribute('aria-hidden')).toBe('true');
  });

  it('mark links home, an icon link goes to the dashboard', () => {
    mount();
    expect(screen.getByRole('link', { name: /^MRT3D Sim/ }).getAttribute('href')).toBe('http://web');
    expect(screen.getByRole('link', { name: id['nav.dashboard'] }).getAttribute('href')).toBe('http://dash');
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
      id['camera.lift'],
      id['camera.benches'],
      id['camera.scissors'],
    ]);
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

  it('keys drive the camera and open the views menu and the shortcut sheet, never while typing', () => {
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
    const sheet = screen.getByRole('dialog', { name: id['keys.title'] });
    expect(sheet.textContent).toContain(id['keys.orbit']);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: id['keys.title'] })).toBeNull();
    act(() => {
      fireEvent.keyDown(window, { key: 'v' });
    });
    expect(screen.getByRole('menu', { name: id['camera.views'] })).toBeTruthy();
  });
});
