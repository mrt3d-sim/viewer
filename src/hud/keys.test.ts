import { describe, expect, it } from 'vitest';
import { keyAction } from './keys';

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
    ['3', { type: 'view', n: 3 }],
    ['v', { type: 'views-menu' }],
    ['i', { type: 'incident' }],
    ['?', { type: 'shortcuts' }],
    [']', { type: 'panel' }],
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
