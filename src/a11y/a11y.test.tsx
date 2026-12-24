import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readConfig } from '../config';
import id from '../i18n/id.json';
import { I18nProvider } from '../i18n/I18nProvider';
import { A11yMenu } from './A11yMenu';
import { choose, resetChoices } from './choices';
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
  resetChoices();
  setCookie('', 0);
  runHeadScript();
});

describe('head script: accessibility choices (decision 635)', () => {
  it('marks what the cookie says, ignores what it does not know, and writes nothing', () => {
    const cookie = 'theme=dark&text=larger&contrast=more&motion=less&links=underline&focus=strong&view=text&announce=off&new=1';
    setCookie(cookie);
    runHeadScript();
    expect(dataset).toMatchObject({ text: 'larger', contrast: 'more', motion: 'less', links: 'underline', focus: 'strong', view: 'text', announce: 'off' });
    expect(document.cookie).toBe(`mrt3d_prefs=${cookie}`);
    setCookie('text=huge&contrast=less&motion=&links=1&focus=on&view=3d&announce=on');
    runHeadScript();
    for (const name of ['text', 'contrast', 'motion', 'links', 'focus', 'view', 'announce']) expect(dataset[name], name).toBeUndefined();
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

describe('accessibility panel', () => {
  const open = async () => {
    const user = userEvent.setup();
    render(
      <I18nProvider initialLang="id">
        <A11yMenu config={readConfig({ VITE_WEB_URL: 'http://web' }, '')} />
      </I18nProvider>,
    );
    const button = screen.getByRole('button', { name: id['a11y.title'] });
    await user.click(button);
    return { user, button, panel: within(screen.getByRole('dialog', { name: id['a11y.title'] })) };
  };

  it('has the size as a group and six switches, sets and clears each, and takes all back', async () => {
    const { user, panel } = await open();
    const sizes = within(panel.getByRole('group', { name: id['a11y.text'] }));
    expect(sizes.getByRole('radio', { name: 'Normal' })).toBeChecked();
    await user.click(sizes.getByRole('radio', { name: 'Sangat besar' }));
    expect(dataset['text']).toBe('larger');
    for (const [name, label, value] of [
      ['contrast', id['a11y.contrast'], 'more'],
      ['motion', id['a11y.motion'], 'less'],
      ['links', id['a11y.links'], 'underline'],
      ['focus', id['a11y.focus'], 'strong'],
      ['view', id['a11y.view'], 'text'],
    ] as const) {
      const control = panel.getByRole('switch', { name: label });
      expect(control).not.toBeChecked();
      await user.click(control);
      expect(dataset[name]).toBe(value);
      expect(control).toBeChecked();
      await user.click(control);
      expect(dataset[name]).toBeUndefined();
    }
    const announce = panel.getByRole('switch', { name: id['a11y.announce'] });
    expect(announce, 'on by default').toBeChecked();
    await user.click(announce);
    expect(announce).not.toBeChecked();
    expect(document.cookie).toBe('mrt3d_prefs=text=larger&announce=off');
    expect(panel.getByRole('status')).toHaveTextContent(id['a11y.saved']);
    await user.click(panel.getByRole('button', { name: id['a11y.reset'] }));
    expect(document.cookie).toBe('mrt3d_prefs=');
    expect(panel.getByRole('status')).toHaveTextContent(id['a11y.resetDone']);
    expect(sizes.getByRole('radio', { name: 'Normal' })).toBeChecked();
    expect(announce).toBeChecked();
    expect(panel.getByRole('link', { name: id['a11y.more'] })).toHaveAttribute('href', 'http://web/aksesibilitas/?theme=dark&lang=id');
  });

  it('what the device asks for is on, says so, and cannot be switched off', async () => {
    device('prefers-reduced-motion');
    setCookie('motion=less');
    runHeadScript();
    const { user, panel } = await open();
    const motion = panel.getByRole('switch', { name: id['a11y.motion'] });
    expect(motion).toBeChecked();
    expect(motion).toHaveAttribute('aria-disabled', 'true');
    expect(motion).toHaveAccessibleDescription(id['a11y.system']);
    await user.click(motion);
    expect(motion).toBeChecked();
    expect(document.cookie, 'the choice stays').toBe('mrt3d_prefs=motion=less');
    expect(panel.getByRole('switch', { name: id['a11y.contrast'] })).toHaveAttribute('aria-checked', 'false');
  });

  it('Escape closes it and gives the focus back', async () => {
    const { user, button } = await open();
    await user.tab();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button).toHaveFocus();
    act(() => button.blur());
  });
});
