import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../config';
import { I18nProvider } from '../i18n/I18nProvider';
import en from '../i18n/en.json';
import id from '../i18n/id.json';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore, type ConnectionStatus } from '../state/store';
import { makeSnapshot } from '../state/testMessages';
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
  it('shows clock, day type and speed from the snapshot', () => {
    mount();
    expect(screen.getByText(id['hud.sim_time'])).toBeTruthy();
    expect(screen.getByText('07:00:00')).toBeTruthy();
    expect(screen.getByText(id['daytype.weekday'])).toBeTruthy();
    expect(screen.getByText('60×')).toBeTruthy();
  });

  it('a recording shows the replay speed: multiplier times mockRate', () => {
    mount({ mockMode: true, mockRate: 10 });
    expect(screen.getByText('600×')).toBeTruthy();
  });

  it.each([
    ['connecting', 'conn.connecting'],
    ['connected', 'conn.connected'],
    ['disconnected', 'conn.disconnected'],
    ['mock', 'conn.mock'],
  ] as const)('connection %s has word and icon', (status, key) => {
    mount({}, status);
    const word = screen.getByText(id[key]);
    expect(word.parentElement?.querySelector('svg')).not.toBeNull();
  });

  it('disclaimer chip: ID shows both lines, EN only EN, toggle without remount', () => {
    mount();
    const chip = document.querySelector('.disclaimer-chip') as HTMLElement;
    expect(chip.textContent).toContain(id['disclaimer.id']);
    expect(chip.textContent).toContain(en['disclaimer.en']);
    const sign = document.querySelector('.sign-band');
    fireEvent.click(screen.getByRole('radio', { name: en['lang.en'] }));
    expect(document.querySelector('.disclaimer-chip')).toBe(chip);
    expect(document.querySelector('.sign-band')).toBe(sign);
    expect(chip.textContent).toContain(en['disclaimer.en']);
    expect(chip.textContent).not.toContain(id['disclaimer.id']);
    expect(screen.getByText(en['daytype.weekday'])).toBeTruthy();
  });

  it('mock banner only in mock mode, with rate when not 1', () => {
    const a = mount();
    expect(screen.queryByText(id['mock.notice'])).toBeNull();
    a.unmount();
    mount({ mockMode: true, mockRate: 4 });
    expect(screen.getByText(id['mock.notice'])).toBeTruthy();
    expect(screen.getByText('Kecepatan putar ulang 4×')).toBeTruthy();
  });

  it('chip is outside the .hud stacking context and connection has a dot', () => {
    mount();
    const chip = document.querySelector('.disclaimer-chip') as HTMLElement;
    const hud = document.querySelector('.hud') as HTMLElement;
    expect(hud.contains(chip)).toBe(false);
    expect(document.querySelector('.sign-band .status-dot')).not.toBeNull();
  });

  it('speed is labelled for pointer and screen reader (V7)', () => {
    mount();
    const speed = screen.getByTitle('Kecepatan simulasi 60×');
    expect(speed.textContent).toBe('Kecepatan simulasi 60×60×');
    expect(screen.getByText('Kecepatan simulasi 60×').className).toBe('sr-only');
    expect(screen.getByText('60×').getAttribute('aria-hidden')).toBe('true');
  });

  it('links sit in a nav group with the language toggle, out of the status cluster (V7)', () => {
    mount();
    const nav = screen.getByRole('navigation');
    expect(nav.querySelectorAll('a')).toHaveLength(2);
    expect(nav.querySelector('[role="radiogroup"]')).not.toBeNull();
    expect(document.querySelector('.sign-status a')).toBeNull();
  });

  it('has links to web and dashboard', () => {
    mount();
    expect(screen.getByRole('link', { name: id['nav.web'] }).getAttribute('href')).toBe('http://web');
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
