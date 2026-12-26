import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readConfig } from '../config';
import { I18nProvider } from '../i18n/I18nProvider';
import { setTheme } from '../theme/theme';
import { CHOICES, WORDS } from './a11y.js';
import { A11yMenu } from './A11yMenu';
import { choose } from './choices';
import { lessMotion, onLessMotion } from './motion';

const { dataset } = document.documentElement;
const runHeadScript = () => new Function(readFileSync(resolve(__dirname, '../../public/head.js'), 'utf8'))();
/** The cookie of all apps, as another one of them left it. */
const setCookie = (value: string, maxAge = 60) => void (document.cookie = `mrt3d_prefs=${value}; path=/; max-age=${maxAge}`);

/** A device that asks for what `asked` names. */
function device(asked: string): { ask(next: string): void } {
  const listeners = new Set<() => void>();
  let now = asked;
  vi.stubGlobal('matchMedia', (q: string) => ({
    get matches() {
      return now !== '' && q.includes(now);
    },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }));
  return {
    ask(next) {
      now = next;
      for (const fn of [...listeners]) fn();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  runHeadScript();
  for (const name of Object.keys(CHOICES)) window.sharePref(name, '');
  setCookie('', 0);
  runHeadScript();
});

describe('head script: accessibility choices (decision 635)', () => {
  it.each(Object.entries(CHOICES).flatMap(([name, values]) => values.map((value) => [name, value] as const)))('puts %s=%s of the shared panel on <html>, and writes nothing', (name, value) => {
    setCookie(`theme=dark&${name}=${value}&rate=125`);
    runHeadScript();
    expect(Object.keys(CHOICES).filter((key) => dataset[key] !== undefined)).toEqual([name]);
    expect(dataset[name]).toBe(value);
    expect(document.cookie).toBe(`mrt3d_prefs=theme=dark&${name}=${value}&rate=125`);
  });

  it('ignores what it does not know', () => {
    setCookie('text=huge&read=1&contrast=less&motion=&links=1&focus=on&view=3d&announce=on');
    runHeadScript();
    for (const name of Object.keys(CHOICES)) expect(dataset[name], name).toBeUndefined();
  });

  it('a system that asks for more contrast or less motion counts without a choice, and follows when it changes', () => {
    const system = device('prefers-contrast');
    runHeadScript();
    expect([dataset['contrast'], dataset['motion']]).toEqual(['more', undefined]);
    system.ask('prefers-reduced-motion');
    expect([dataset['contrast'], dataset['motion']]).toEqual([undefined, 'less']);
  });

  it('an empty value removes the key and leaves the others', () => {
    setCookie('theme=dark&text=large&new=1');
    runHeadScript();
    choose('text', '');
    expect(document.cookie).toBe('mrt3d_prefs=theme=dark&new=1');
    expect(dataset['text']).toBeUndefined();
    choose('focus', 'strong');
    expect(document.cookie).toBe('mrt3d_prefs=theme=dark&new=1&focus=strong');
  });

  it('an open tab takes over what was chosen elsewhere', () => {
    runHeadScript();
    setCookie('contrast=more');
    window.dispatchEvent(new Event('focus'));
    expect(dataset['contrast']).toBe('more');
    setCookie('lang=id');
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    expect(dataset['contrast']).toBeUndefined();
  });

  it('without cookies a choice holds for the open page, also when its tab comes back to the front', () => {
    vi.spyOn(document, 'cookie', 'get').mockReturnValue('');
    runHeadScript();
    choose('text', 'large');
    choose('links', 'underline');
    window.dispatchEvent(new Event('focus'));
    expect([dataset['text'], dataset['links']]).toEqual(['large', 'underline']);
  });
});

describe('less motion', () => {
  it('is asked for by the system or by the choice, and tells when either changes', async () => {
    const system = device('');
    const told = vi.fn();
    const off = onLessMotion(told);
    expect(lessMotion()).toBe(false);
    choose('motion', 'less');
    await vi.waitFor(() => expect(told).toHaveBeenCalledTimes(1));
    expect(lessMotion()).toBe(true);
    choose('motion', '');
    expect(lessMotion()).toBe(false);
    system.ask('prefers-reduced-motion');
    expect(lessMotion()).toBe(true);
    expect(told.mock.calls.length).toBeGreaterThan(1);
    off();
  });
});

describe('A11yMenu: the shared panel under its button', () => {
  const show = async (lang: 'id' | 'en') => {
    document.documentElement.lang = lang;
    const user = userEvent.setup();
    render(
      <I18nProvider initialLang={lang}>
        <A11yMenu config={readConfig({ VITE_WEB_URL: 'http://web' }, '')} />
      </I18nProvider>,
    );
    const button = screen.getByRole('button', { name: WORDS[lang].title });
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(button);
    return { user, button };
  };

  it('opens with the focus on it, a choice counts at once, and Escape leads back to the button', async () => {
    const { title, motion } = WORDS.id;
    const { user, button } = await show('id');
    expect(screen.getByRole('dialog', { name: title! })).toHaveFocus();
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await user.click(screen.getByRole('switch', { name: motion! }));
    expect(lessMotion()).toBe(true);
    expect(document.cookie).toBe('mrt3d_prefs=motion=less');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button).toHaveFocus();
    act(() => button.blur());
  });

  it('keeps the focus when the theme changes under it', async () => {
    const { user } = await show('id');
    await user.tab();
    act(() => setTheme('light'));
    expect(screen.getByRole('dialog')).toHaveFocus();
    act(() => setTheme('dark'));
  });

  it.each([
    ['id', 'http://web/aksesibilitas/?theme=dark&lang=id'],
    ['en', 'http://web/en/accessibility/?theme=dark&lang=en'],
  ] as const)('%s: leads to the page about accessibility in the language and theme of the moment', async (lang, href) => {
    await show(lang);
    expect(screen.getByRole('link', { name: WORDS[lang].more! })).toHaveAttribute('href', href);
  });
});
