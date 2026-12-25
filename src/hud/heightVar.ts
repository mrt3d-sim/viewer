import { useEffect, type RefObject } from 'react';

/** Mirrors an element's height (or width) into a CSS custom property on <html> (toast and strip clearance). */
export function useHeightVar(ref: RefObject<HTMLElement | null>, name: string | null, dim: 'height' | 'width' = 'height'): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || !name) return;
    const root = document.documentElement;
    const write = (): void => {
      const h = el.getBoundingClientRect()[dim];
      if (h > 0) root.style.setProperty(name, `${Math.ceil(h)}px`);
    };
    write();
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(write);
    ro.observe(el, { box: 'border-box' });
    return () => {
      ro.disconnect();
      root.style.removeProperty(name);
    };
  }, [ref, name, dim]);
}
