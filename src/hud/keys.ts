import type { CameraCommand } from '../camera/nudge';
import { shortcutsOn } from './shortcuts';

export type KeyAction =
  | CameraCommand
  | { type: 'orbit-toggle' }
  | { type: 'cinema' }
  | { type: 'reset' }
  | { type: 'view'; n: 1 | 2 | 3 | 4 }
  | { type: 'views-menu' }
  | { type: 'incident' }
  | { type: 'shortcuts' }
  | { type: 'panel' }
  | { type: 'floor'; step: 1 | -1 };

const PAN: Record<string, [number, number]> = {
  w: [0, 1],
  arrowup: [0, 1],
  s: [0, -1],
  arrowdown: [0, -1],
  a: [-1, 0],
  arrowleft: [-1, 0],
  d: [1, 0],
  arrowright: [1, 0],
};

export function isEditable(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
}

/**
 * DESIGN "Camera and input" key map. Nothing while typing, with Ctrl/Meta/Alt (browser shortcuts), or when a menu, tab
 * list or popover already handled the key; arrows only when focus is not in a control or scroll area that uses them.
 * With single-key shortcuts off no character key acts (WCAG 2.1.4); named keys such as arrows still do.
 */
export function keyAction(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'defaultPrevented' | 'target'>): KeyAction | null {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isEditable(e.target)) return null;
  if (e.key.length === 1 && !shortcutsOn()) return null;
  const k = e.key.toLowerCase();
  if (k.startsWith('arrow') && e.target instanceof HTMLElement && e.target.closest('[role="menu"], [role="tablist"], [role="radiogroup"], [role="toolbar"], [role="tabpanel"], [role="dialog"]')) return null;
  // Where Page Up and Page Down scroll, they do that.
  if (k.startsWith('page') && e.target instanceof HTMLElement && e.target.closest('[role="menu"], [role="tabpanel"], [role="dialog"]')) return null;
  const pan = PAN[k];
  if (pan) return { type: 'pan', x: pan[0], z: pan[1] };
  switch (k) {
    case '+':
    case '=':
      return { type: 'zoom', dir: 1 };
    case '-':
    case '_':
    case '−':
      return { type: 'zoom', dir: -1 };
    case 'q':
      return { type: 'rotate', dir: -1 };
    case 'e':
      return { type: 'rotate', dir: 1 };
    case '0':
      return { type: 'reset' };
    case 'o':
      return { type: 'orbit-toggle' };
    case 'c':
      return { type: 'cinema' };
    case '1':
    case '2':
    case '3':
    case '4':
      return { type: 'view', n: Number(k) as 1 | 2 | 3 | 4 };
    case 'v':
      return { type: 'views-menu' };
    case 'i':
      return { type: 'incident' };
    case '?':
      return { type: 'shortcuts' };
    case 'pageup':
      return { type: 'floor', step: 1 };
    case 'pagedown':
      return { type: 'floor', step: -1 };
    case ']':
      return { type: 'panel' };
    default:
      return null;
  }
}
