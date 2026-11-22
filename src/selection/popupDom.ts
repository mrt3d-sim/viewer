/** targetKey → popup root element, written per frame by PopupTracker (no React state per frame). */
export const popupElements = new Map<string, HTMLElement>();

export function registerPopupElement(key: string, el: HTMLElement | null): void {
  if (el) popupElements.set(key, el);
  else popupElements.delete(key);
}
