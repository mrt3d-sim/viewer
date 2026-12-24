import { afterEach, describe, expect, it, vi } from 'vitest';
import { keyAction } from './keys';
import { setShortcuts, shortcutsOn } from './shortcuts';

const ev = (key: string, extra: Partial<Parameters<typeof keyAction>[0]> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  defaultPrevented: false,
  target: document.body,
  ...extra,
});

describe('keyAction', () => {
  it.each([
    ['+', { type: 'zoom', dir: 1 }],
    ['=', { type: 'zoom', dir: 1 }],
    ['-', { type: 'zoom', dir: -1 }],
    ['Q', { type: 'rotate', dir: -1 }],
    ['e', { type: 'rotate', dir: 1 }],
    ['w', { type: 'pan', x: 0, z: 1 }],
    ['ArrowLeft', { type: 'pan', x: -1, z: 0 }],
    ['d', { type: 'pan', x: 1, z: 0 }],
    ['0', { type: 'reset' }],
    ['o', { type: 'orbit-toggle' }],
    ['C', { type: 'cinema' }],
    ['3', { type: 'view', n: 3 }],
    ['v', { type: 'views-menu' }],
    ['i', { type: 'incident' }],
    ['?', { type: 'shortcuts' }],
    [']', { type: 'panel' }],
    ['PageUp', { type: 'floor', step: 1 }],
    ['PageDown', { type: 'floor', step: -1 }],
  ])('%s', (key, action) => {
    expect(keyAction(ev(key))).toEqual(action);
  });

  it('never steals keys while typing, with modifiers or once handled', () => {
    const input = document.createElement('input');
    expect(keyAction(ev('w', { target: input }))).toBeNull();
    expect(keyAction(ev('w', { target: document.createElement('select') }))).toBeNull();
    expect(keyAction(ev('+', { metaKey: true }))).toBeNull();
    expect(keyAction(ev('0', { ctrlKey: true }))).toBeNull();
    expect(keyAction(ev('w', { defaultPrevented: true }))).toBeNull();
    expect(keyAction(ev('5'))).toBeNull();
  });

  it('Page Up and Page Down scroll where something scrolls, and change the floor on the switch itself', () => {
    const inside = (role: string) => {
      const box = document.createElement('div');
      box.setAttribute('role', role);
      return box.appendChild(document.createElement('button'));
    };
    for (const role of ['tabpanel', 'dialog', 'menu']) expect(keyAction(ev('PageDown', { target: inside(role) })), role).toBeNull();
    expect(keyAction(ev('PageDown', { target: inside('radiogroup') }))).toEqual({ type: 'floor', step: -1 });
  });

  describe('single-key shortcuts off (WCAG 2.1.4)', () => {
    afterEach(() => setShortcuts(true));

    it('no character key acts, at once and stored; arrows still do', () => {
      setShortcuts(false);
      expect(localStorage.getItem('shortcuts')).toBe('off');
      for (const key of ['+', '=', '-', '_', '−', 'q', 'E', 'w', 'a', 's', 'd', '0', 'o', 'c', '1', '2', '3', '4', 'v', 'i', '?', ']', '/']) {
        expect(keyAction(ev(key)), key).toBeNull();
      }
      expect(keyAction(ev('ArrowLeft'))).toEqual({ type: 'pan', x: -1, z: 0 });
      expect(keyAction(ev('PageUp'))).toEqual({ type: 'floor', step: 1 });
      setShortcuts(true);
      expect(localStorage.getItem('shortcuts')).toBe('on');
      expect(keyAction(ev('q'))).toEqual({ type: 'rotate', dir: -1 });
    });

    it.each([
      ['off', false],
      ['on', true],
      ['nonsense', true],
      [null, true],
    ])('starts from the stored value %s', async (stored, expected) => {
      localStorage.clear();
      if (stored !== null) localStorage.setItem('shortcuts', stored);
      vi.resetModules();
      const fresh = await import('./shortcuts');
      expect(fresh.shortcutsOn()).toBe(expected);
      expect(shortcutsOn()).toBe(true);
    });
  });

  it('leaves arrows to menus, tabs and toolbars', () => {
    const tabs = document.createElement('div');
    tabs.setAttribute('role', 'tablist');
    const tab = document.createElement('button');
    tabs.append(tab);
    expect(keyAction(ev('ArrowRight', { target: tab }))).toBeNull();
    expect(keyAction(ev('d', { target: tab }))).toEqual({ type: 'pan', x: 1, z: 0 });
  });

  it('leaves arrows to the scrolling panel body and dialogs', () => {
    for (const role of ['tabpanel', 'dialog']) {
      const box = document.createElement('div');
      box.setAttribute('role', role);
      const row = document.createElement('button');
      box.append(row);
      expect(keyAction(ev('ArrowDown', { target: row }))).toBeNull();
      expect(keyAction(ev('s', { target: row }))).toEqual({ type: 'pan', x: 0, z: -1 });
    }
  });
});
