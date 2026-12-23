import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, readStoredLang } from '../i18n/I18nProvider';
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

  it('starts with a choice that its tab took over while the app was loading', async () => {
    document.documentElement.dataset['theme'] = 'light';
    localStorage.setItem('theme', 'dark');
    vi.resetModules();
    await import('./theme');
    expect(document.documentElement.dataset['theme']).toBe('dark');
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

  it('a choice from another tab comes at once: a transition would swallow the click that brought this window to the front', () => {
    const start = stub(false);
    setTheme('system');
    start.mockClear();
    localStorage.setItem('theme', 'dark');
    window.dispatchEvent(new Event('prefs'));
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(start).not.toHaveBeenCalled();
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

  it('takes over what was chosen elsewhere since, when its tab comes to the front or Back shows it', () => {
    runHeadScript('/');
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );
    const { dataset } = document.documentElement;
    const after = (event: Event) => {
      act(() => void window.dispatchEvent(event));
      return [document.documentElement.lang, dataset['theme'] ?? 'system'];
    };
    setCookie('theme=dark&lang=en');
    expect(after(new PageTransitionEvent('pageshow'))).toEqual(['id', 'system']);
    expect(after(new Event('focus'))).toEqual(['en', 'dark']);
    expect(screen.getByText('dark/dark')).toBeInTheDocument();
    setCookie('theme=system&lang=id');
    expect(after(new PageTransitionEvent('pageshow', { persisted: true }))).toEqual(['id', 'system']);
    // Simulated day and night shows as light or dark, and stays when a link to another app has put that into the cookie.
    setCookie('theme=sim&lang=fr');
    expect(after(new Event('focus'))).toEqual(['id', 'light']);
    setCookie('theme=dark&lang=en');
    expect(after(new Event('focus'))).toEqual(['en', 'light']);
    expect(screen.getByText('sim/light')).toBeInTheDocument();
  });
});
