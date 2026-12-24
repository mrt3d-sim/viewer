import { storedSwitch } from './stored';

/** Single-character shortcuts on or off (WCAG 2.1.4); the dashboard has the same switch and storage key. */
export const { get: shortcutsOn, set: setShortcuts, use: useShortcutsOn } = storedSwitch('shortcuts', true);
