import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CrowdLevel, Platform } from '../contracts/types';
import { I18nProvider } from '../i18n/I18nProvider';
import { LanguageMenu } from '../i18n/LanguageMenu';
import { StoreProvider } from '../state/StoreProvider';
import { createStationStore } from '../state/store';
import { makeSnapshot } from '../state/testMessages';
import { CrowdLabels } from './CrowdLabels';

const platform = (track: 1 | 2, crowd_level: CrowdLevel): Platform => ({ track, waiting: 10, occupancy: 0.5, crowd_level });

function mount() {
  const store = createStationStore();
  render(
    <I18nProvider initialLang="id">
      <StoreProvider store={store}>
        <CrowdLabels />
        <LanguageMenu />
      </StoreProvider>
    </I18nProvider>,
  );
  return store;
}

const rows = () =>
  Array.from(document.querySelectorAll('.crowd-labels dt'), (dt) => {
    const dd = dt.nextElementSibling!;
    return { name: dt.textContent, word: dd.textContent, icon: dd.querySelector('svg') !== null, tone: dd.querySelector('[data-tone]')?.getAttribute('data-tone') };
  });

describe('CrowdLabels (decision 74)', () => {
  it('is mounted but hidden before the first snapshot', () => {
    mount();
    expect(document.querySelector<HTMLElement>('.crowd-labels')!.hidden).toBe(true);
  });

  it('one row per platform, icon + word, tone by level, ID then EN', () => {
    const store = mount();
    act(() => {
      store.receive(makeSnapshot(1, { platforms: [platform(2, 'busy'), platform(1, 'normal')] }));
    });
    expect(screen.getByRole('region', { name: 'Kepadatan peron' })).toBeTruthy();
    expect(rows()).toEqual([
      { name: 'Peron jalur 1', word: 'Normal', icon: true, tone: 'ok' },
      { name: 'Peron jalur 2', word: 'Ramai', icon: true, tone: 'warn' },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Bahasa: Bahasa Indonesia' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'English' }));
    expect(screen.getByRole('region', { name: 'Platform crowding' })).toBeTruthy();
    expect(rows().map((r) => `${r.name}: ${r.word}`)).toEqual(['Platform track 1: Normal', 'Platform track 2: Busy']);
  });

  it('follows the store', () => {
    const store = mount();
    act(() => {
      store.receive(makeSnapshot(1, { platforms: [platform(1, 'normal'), platform(2, 'normal')] }));
    });
    act(() => {
      store.receive(makeSnapshot(2, { platforms: [platform(1, 'crowded'), platform(2, 'normal')] }));
    });
    expect(rows()[0]).toMatchObject({ word: 'Padat', tone: 'bad' });
  });
});
