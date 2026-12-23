import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, applyLang, readStoredLang, useI18n } from './I18nProvider';
import { LanguageMenu } from './LanguageMenu';

function Probe() {
  const { t, lang } = useI18n();
  return (
    <div>
      <span data-testid="lang">{lang}</span>
      <span data-testid="busy">{t('crowd.busy')}</span>
      <span data-testid="alert">{t('alert.platform_crowded', { track: 1 })}</span>
      <span data-testid="missing">{t('alert.train_delayed', { train_id: 'T1' })}</span>
      <LanguageMenu />
    </div>
  );
}

const setup = (initialLang?: 'id' | 'en') =>
  render(
    <I18nProvider initialLang={initialLang}>
      <Probe />
    </I18nProvider>,
  );

beforeEach(() => {
  localStorage.clear();
  document.cookie = 'mrt3d_prefs=; path=/; max-age=0';
  document.documentElement.lang = '';
});

describe('I18nProvider', () => {
  it('defaults to id with empty storage', () => {
    setup();
    expect(screen.getByTestId('lang')).toHaveTextContent('id');
    expect(screen.getByTestId('busy')).toHaveTextContent('Ramai');
    expect(document.documentElement.lang).toBe('id');
  });

  it('switches to en, persists for this app and for all, and sets html lang', async () => {
    document.cookie = 'mrt3d_prefs=theme=sim&lang=id; path=/';
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Bahasa: Bahasa Indonesia' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'English' }));
    expect(screen.getByTestId('busy')).toHaveTextContent('Busy');
    expect(localStorage.getItem('lang')).toBe('en');
    expect(document.cookie).toBe('mrt3d_prefs=theme=sim&lang=en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe('3D view · Bundaran HI · MRT3D Sim');
  });

  it('reads stored lang at mount', () => {
    localStorage.setItem('lang', 'en');
    setup();
    expect(screen.getByTestId('busy')).toHaveTextContent('Busy');
  });

  it('interpolates params and leaves missing ones', () => {
    setup();
    expect(screen.getByTestId('alert')).toHaveTextContent('Peron jalur 1 padat');
    expect(screen.getByTestId('missing')).toHaveTextContent('T1 terlambat {delay_minutes} menit');
  });

  it('language menu: arrow-down opens on the current item, arrows move, Enter selects, focus returns', async () => {
    setup();
    const button = screen.getByRole('button', { name: 'Bahasa: Bahasa Indonesia' });
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    // Decision 143: flag only; the name is the accessible name and the tooltip, the menu keeps flag + endonym.
    expect(button.querySelector('svg.flag')).not.toBeNull();
    expect(button.querySelector('.tip')).toHaveTextContent('Bahasa: Bahasa Indonesia');
    expect(button.querySelector('.tool-label')).toHaveAttribute('aria-hidden', 'true');
    expect(button).not.toHaveAttribute('title');
    button.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const idItem = screen.getByRole('menuitemradio', { name: 'Bahasa Indonesia' });
    expect(idItem).toHaveFocus();
    expect(idItem).toHaveAttribute('aria-checked', 'true');
    expect(idItem).toHaveAttribute('lang', 'id');
    expect(idItem.querySelector('svg.flag')).not.toBeNull();
    expect(screen.getByRole('menuitemradio', { name: 'English' })).toHaveAttribute('lang', 'en');
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitemradio', { name: 'English' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByTestId('lang')).toHaveTextContent('en');
    const enButton = screen.getByRole('button', { name: 'Language: English' });
    expect(enButton).toHaveFocus();
    expect(enButton.querySelector('.tip')).toHaveTextContent('Language: English');
  });

  it('language menu: Escape closes without a change and returns focus', async () => {
    setup();
    const button = screen.getByRole('button', { name: 'Bahasa: Bahasa Indonesia' });
    await userEvent.click(button);
    await userEvent.keyboard('{ArrowDown}{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(button).toHaveFocus();
    expect(screen.getByTestId('lang')).toHaveTextContent('id');
  });
});

describe('readStoredLang / applyLang', () => {
  it('sets html lang synchronously from stored en', () => {
    localStorage.setItem('lang', 'en');
    applyLang(readStoredLang());
    expect(document.documentElement.lang).toBe('en');
  });

  it('returns id for empty or invalid storage', () => {
    expect(readStoredLang()).toBe('id');
    localStorage.setItem('lang', 'fr');
    expect(readStoredLang()).toBe('id');
  });

  it('returns id when storage throws', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readStoredLang()).toBe('id');
    spy.mockRestore();
  });
});
