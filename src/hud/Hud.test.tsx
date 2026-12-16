import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../config';
import { I18nProvider } from '../i18n/I18nProvider';
import en from '../i18n/en.json';
import id from '../i18n/id.json';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore, type ConnectionStatus } from '../state/store';
import { makeSnapshot } from '../state/testMessages';
import { Clocks } from './Clocks';
import { Hud } from './Hud';

const config: AppConfig = {
  apiBaseUrl: 'http://api',
  wsUrl: 'ws://api',
  assetsBaseUrl: '/assets',
  webUrl: 'http://web',
  dashboardUrl: 'http://dash',
  mockMode: false,
  mockRate: 1,
  testHooks: false,
};

function mount(over: Partial<AppConfig> = {}, status?: ConnectionStatus) {
  const store = createStationStore();
  store.receive(makeSnapshot(100, { clock: { day_type: 'weekday', multiplier: 60, paused: false, seed: 42 } }));
  if (status) store.setConnection(status);
  const onPreset = () => undefined;
  const view = render(
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <Hud config={{ ...config, ...over }} preset="overview" onPreset={onPreset} />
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

  it('disconnected reads "Terputus · mencoba lagi"', () => {
    mount({}, 'disconnected');
    expect(screen.getByText('Terputus · mencoba lagi')).toBeTruthy();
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

  it('camera presets are a radiogroup, keyboard operable', () => {
    const picked: string[] = [];
    const store = createStationStore();
    render(
      <I18nProvider initialLang="id">
        <StoreProvider store={store}>
          <Hud config={config} preset="overview" onPreset={(p) => picked.push(p)} />
        </StoreProvider>
      </I18nProvider>,
    );
    const group = screen.getByRole('radiogroup', { name: id['camera.group'] });
    expect(group).toBeTruthy();
    const overview = screen.getByRole('radio', { name: id['camera.overview'] });
    expect(overview.getAttribute('aria-checked')).toBe('true');
    act(() => {
      fireEvent.keyDown(group, { key: 'ArrowRight' });
    });
    expect(picked).toEqual(['concourse']);
    fireEvent.click(overview);
    expect(picked).toEqual(['concourse', 'overview']);
  });

  it('more views: a labelled select of the incident, paid area, details, entrances A-F and the scissors crossing', () => {
    const picked: string[] = [];
    const store = createStationStore();
    const view = render(
      <I18nProvider initialLang="id">
        <StoreProvider store={store}>
          <Hud config={config} preset="overview" onPreset={(p) => picked.push(p)} />
        </StoreProvider>
      </I18nProvider>,
    );
    const select = screen.getByRole('combobox', { name: id['camera.more'] }) as HTMLSelectElement;
    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      id['camera.incident'],
      id['camera.paid'],
      id['camera.wide_gate'],
      id['camera.benches'],
      id['camera.lift'],
      ...['A', 'B', 'C', 'D', 'E', 'F'].map((l) => id['camera.ent'].replace('{letter}', l)),
      id['camera.scissors'],
    ]);
    expect(select.value).toBe('');
    fireEvent.change(select, { target: { value: 'ent-b' } });
    expect(picked).toEqual(['ent-b']);
    view.rerender(
      <I18nProvider initialLang="id">
        <StoreProvider store={store}>
          <Hud config={config} preset="ent-b" onPreset={(p) => picked.push(p)} />
        </StoreProvider>
      </I18nProvider>,
    );
    expect(select.value).toBe('');
    expect(select.selectedOptions[0]?.textContent).toBe('Pintu Masuk B');
    fireEvent.change(select, { target: { value: 'ent-b' } });
    expect(picked).toEqual(['ent-b', 'ent-b']);
    for (const radio of screen.getAllByRole('radio', { name: /Ikhtisar|Concourse|Peron/ })) {
      expect(radio.getAttribute('aria-checked')).toBe('false');
    }
    // A main button resets the select to its prompt.
    view.rerender(
      <I18nProvider initialLang="id">
        <StoreProvider store={store}>
          <Hud config={config} preset="platform" onPreset={(p) => picked.push(p)} />
        </StoreProvider>
      </I18nProvider>,
    );
    expect(select.selectedOptions[0]?.textContent).toBe(id['camera.more']);
  });
});
