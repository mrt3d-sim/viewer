import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readStoredLang } from '../i18n/I18nProvider';
import { applyTheme, readTheme, setTheme, useTheme } from './theme';

function Probe() {
  const { pref, resolved } = useTheme();
  return <p>{`${pref}/${resolved}`}</p>;
}

/** The cookie of all apps, as another one of them left it. */
function setCookie(value: string, maxAge = 60): void {
  document.cookie = `mrt3d_prefs=${value}; path=/; max-age=${maxAge}`;
}

afterEach(() => setCookie('', 0));

describe('theme', () => {
  afterEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset['theme'];
  });

  it('defaults to system and ignores junk in storage', () => {
    expect(readTheme()).toBe('system');
    localStorage.setItem('theme', 'neon');
    expect(readTheme()).toBe('system');
  });

  it('sets data-theme only for light and dark', () => {
    applyTheme('dark');
    expect(document.documentElement.dataset['theme']).toBe('dark');
    applyTheme('system');
    expect(document.documentElement.dataset['theme']).toBeUndefined();
  });

  it('persists the choice, for every app too, and re-renders readers', () => {
    setCookie('theme=light&lang=en');
    render(<Probe />);
    act(() => setTheme('dark'));
    expect(screen.getByText('dark/dark')).toBeInTheDocument();
    expect(localStorage.getItem('theme')).toBe('dark');
    expect(document.cookie).toBe('mrt3d_prefs=theme=dark&lang=en');
    act(() => setTheme('system'));
    // jsdom has no matchMedia: system resolves to light.
    expect(screen.getByText('system/light')).toBeInTheDocument();
  });
});

describe('theme cross-fade (decision 144)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document, 'startViewTransition');
    localStorage.clear();
    delete document.documentElement.dataset['theme'];
  });

  const stub = (reduce: boolean) => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduce && q.includes('reduced-motion'), addEventListener() {}, removeEventListener() {} }));
    const start = vi.fn((update: () => void) => update());
    Object.defineProperty(document, 'startViewTransition', { value: start, configurable: true });
    return start;
  };

  it('a choice runs in a view transition', () => {
    const start = stub(false);
    setTheme('dark');
    expect(start).toHaveBeenCalledOnce();
    expect(document.documentElement.dataset['theme']).toBe('dark');
  });

  it('switches at once under reduced motion', () => {
    const start = stub(true);
    setTheme('light');
    expect(start).not.toHaveBeenCalled();
    expect(document.documentElement.dataset['theme']).toBe('light');
  });
});

/** public/head.js, which index.html loads before first paint. */
function runHeadScript(url: string): void {
  const code = readFileSync(resolve(__dirname, '../../public/head.js'), 'utf8');
  history.replaceState(null, '', url);
  new Function(code)();
}

describe('head script (decisions 144 and 580)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
    delete document.documentElement.dataset['theme'];
    document.documentElement.lang = 'id';
    history.replaceState(null, '', '/');
  });

  it('stores ?theme=&lang=, applies them, and strips only those two', () => {
    localStorage.setItem('theme', 'light');
    setCookie('theme=light&lang=id');
    runHeadScript('/?capture=1&theme=dark&focus=ESC-P2&lang=en&tour=main#x');
    expect(document.cookie).toBe('mrt3d_prefs=theme=dark&lang=en');
    expect(localStorage.getItem('theme')).toBe('dark');
    expect(localStorage.getItem('lang')).toBe('en');
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(document.documentElement.lang).toBe('en');
    expect(location.pathname + location.search + location.hash).toBe('/?capture=1&focus=ESC-P2&tour=main#x');
    expect(readTheme()).toBe('dark');
  });

  it('system is stored and leaves data-theme off', () => {
    localStorage.setItem('theme', 'dark');
    runHeadScript('/?theme=system');
    expect(localStorage.getItem('theme')).toBe('system');
    expect(document.cookie).toBe('mrt3d_prefs=theme=system');
    expect(document.documentElement.dataset['theme']).toBeUndefined();
    expect(location.search).toBe('');
  });

  it("ignores invalid values (sim is the viewer's own), keeps the stored ones, and still cleans the address bar", () => {
    localStorage.setItem('theme', 'light');
    localStorage.setItem('lang', 'en');
    runHeadScript('/?theme=sim&lang=fr&mockRate=10');
    expect(localStorage.getItem('theme')).toBe('light');
    expect(localStorage.getItem('lang')).toBe('en');
    expect(document.documentElement.dataset['theme']).toBe('light');
    expect(document.documentElement.lang).toBe('en');
    expect(location.search).toBe('?mockRate=10');
    expect(document.cookie).toBe('');
  });

  it('without parameters it only applies what is stored, and writes no cookie', () => {
    localStorage.setItem('theme', 'dark');
    runHeadScript('/?mockRate=10');
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(location.search).toBe('?mockRate=10');
    expect(document.cookie).toBe('');
  });

  it.each([
    ['counts before the own copy', 'theme=dark&lang=en', ['light', 'id'], ['dark', 'en']],
    ['says one of the two', 'theme=system', ['dark', 'en'], ['system', 'en']],
    ['is nonsense', 'theme=neon&lang=sim', ['light', 'en'], ['light', 'en']],
  ])('a cookie that %s', (_, cookie, [theme, lang], want) => {
    setCookie(cookie);
    localStorage.setItem('theme', theme!);
    localStorage.setItem('lang', lang!);
    runHeadScript('/');
    expect([document.documentElement.dataset['theme'] ?? 'system', document.documentElement.lang]).toEqual(want);
    // The app starts from its own copy.
    expect([localStorage.getItem('theme'), localStorage.getItem('lang')]).toEqual(want);
    expect(document.cookie).toBe(`mrt3d_prefs=${cookie}`);
  });

  it('the cookie may say sim, which no address can', () => {
    localStorage.setItem('theme', 'dark');
    setCookie('theme=sim');
    runHeadScript('/');
    expect(readTheme()).toBe('sim');
    runHeadScript('/?theme=light');
    runHeadScript('/?theme=sim');
    expect(readTheme()).toBe('light');
    expect(document.cookie).toBe('mrt3d_prefs=theme=light');
  });

  it('?theme=&lang= also count in a browser that keeps no cookies', () => {
    vi.spyOn(document, 'cookie', 'get').mockReturnValue('');
    runHeadScript('/?theme=dark&lang=en');
    expect([document.documentElement.dataset['theme'], document.documentElement.lang]).toEqual(['dark', 'en']);
    expect([localStorage.getItem('theme'), localStorage.getItem('lang')]).toEqual(['dark', 'en']);
  });

  it('?theme=&lang= also count in a browser that keeps nothing at all', () => {
    vi.spyOn(document, 'cookie', 'get').mockReturnValue('');
    for (const method of ['getItem', 'setItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error('blocked');
      });
    }
    runHeadScript('/?theme=dark&lang=en');
    expect([readTheme(), readStoredLang()]).toEqual(['dark', 'en']);
  });

  it('a choice reaches the other apps, also when this one cannot keep it', () => {
    runHeadScript('/');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    setTheme('dark');
    expect(document.cookie).toBe('mrt3d_prefs=theme=dark');
    setTheme('system');
  });

  it('a page that comes back as it was left loads again, only when something else was chosen since', () => {
    const listen = vi.spyOn(window, 'addEventListener');
    runHeadScript('/');
    const pageshow = listen.mock.calls.find(([type]) => type === 'pageshow')![1] as EventListener;
    const reload = vi.fn();
    vi.stubGlobal('location', { hostname: 'localhost', reload });
    const loadsAgain = (cookie: string, persisted = true) => {
      setCookie(cookie);
      reload.mockClear();
      pageshow(new PageTransitionEvent('pageshow', { persisted }));
      return reload.mock.calls.length === 1;
    };
    // The link to the dashboard says what nobody has chosen yet.
    expect(loadsAgain('theme=system&lang=id')).toBe(false);
    expect(loadsAgain('theme=neon&lang=fr')).toBe(false);
    expect(loadsAgain('theme=dark', false)).toBe(false);
    expect(loadsAgain('theme=dark')).toBe(true);
    expect(loadsAgain('lang=en')).toBe(true);
    // Another page of the viewer has put it into the own copy, which all its pages share.
    localStorage.setItem('theme', 'dark');
    expect(loadsAgain('theme=dark')).toBe(true);
    // Simulated day and night shows as light or dark.
    setTheme('sim');
    expect(document.documentElement.dataset['theme']).toBe('light');
    expect(loadsAgain('theme=sim')).toBe(false);
    expect(loadsAgain('theme=light')).toBe(true);
    setTheme('system');
  });
});
