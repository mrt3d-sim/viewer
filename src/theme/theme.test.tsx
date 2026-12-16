import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { applyTheme, readTheme, setTheme, useTheme } from './theme';

function Probe() {
  const { pref, resolved } = useTheme();
  return <p>{`${pref}/${resolved}`}</p>;
}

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

  it('persists the choice and re-renders readers', () => {
    render(<Probe />);
    act(() => setTheme('dark'));
    expect(screen.getByText('dark/dark')).toBeInTheDocument();
    expect(localStorage.getItem('theme')).toBe('dark');
    act(() => setTheme('system'));
    // jsdom has no matchMedia: system resolves to light.
    expect(screen.getByText('system/light')).toBeInTheDocument();
  });
});
