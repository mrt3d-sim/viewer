import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, applyLang, readStoredLang, useI18n } from './I18nProvider';
import { LanguageToggle } from './LanguageToggle';

function Probe() {
  const { t, lang } = useI18n();
  return (
    <div>
      <span data-testid="lang">{lang}</span>
      <span data-testid="busy">{t('crowd.busy')}</span>
      <span data-testid="alert">{t('alert.platform_crowded', { track: 1 })}</span>
      <span data-testid="missing">{t('alert.train_delayed', { train_id: 'T1' })}</span>
      <LanguageToggle />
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
  document.documentElement.lang = '';
});

describe('I18nProvider', () => {
  it('defaults to id with empty storage', () => {
    setup();
    expect(screen.getByTestId('lang')).toHaveTextContent('id');
    expect(screen.getByTestId('busy')).toHaveTextContent('Ramai');
    expect(document.documentElement.lang).toBe('id');
  });

  it('switches to en, persists and sets html lang', async () => {
    setup();
    await userEvent.click(screen.getByRole('radio', { name: 'English' }));
    expect(screen.getByTestId('busy')).toHaveTextContent('Busy');
    expect(localStorage.getItem('lang')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe('3D Station Simulation');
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

  it('moves selection with arrow keys', async () => {
    setup();
    expect(screen.getByRole('radiogroup')).toBeInTheDocument();
    const idRadio = screen.getByRole('radio', { name: 'Bahasa Indonesia' });
    expect(idRadio).toHaveAttribute('aria-checked', 'true');
    idRadio.focus();
    await userEvent.keyboard('{ArrowRight}');
    const enRadio = screen.getByRole('radio', { name: 'English' });
    expect(enRadio).toHaveAttribute('aria-checked', 'true');
    expect(enRadio).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('radio', { name: 'Bahasa Indonesia' })).toHaveAttribute('aria-checked', 'true');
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
