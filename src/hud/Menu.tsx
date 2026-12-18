import { Check, ChevronDown } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

interface Layer {
  close: RefObject<() => void>;
  root: RefObject<HTMLElement | null>;
  trigger: RefObject<HTMLElement | null>;
}

/** Every open popover, menu and sheet of the HUD (DESIGN "HUD popovers": one open at a time). */
const openLayers = new Set<Layer>();

/** True when `inner` opened from inside `outer` (a language menu in the phone header menu). */
function nested(inner: Layer, outer: Layer): boolean {
  const box = outer.root.current;
  return !!box && [inner.root, inner.trigger].some((r) => !!r.current && box.contains(r.current));
}

/**
 * Closes on Escape (focus back to `returnTo`, else the trigger), on a pointer press outside `root` and `trigger` and when focus
 * leaves them. Escape is consumed, so only the innermost open layer closes and the 3D popups (SelectionProvider) keep theirs
 * for the next press. Opening closes every other open layer except those it opened from, also when opened by a key.
 */
export function useDismiss(
  open: boolean,
  close: () => void,
  root: RefObject<HTMLElement | null>,
  trigger: RefObject<HTMLElement | null>,
  returnTo: RefObject<HTMLElement | null> = trigger,
): void {
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    if (!open) return;
    const layer: Layer = { close: closeRef, root, trigger };
    for (const other of [...openLayers]) if (!nested(layer, other)) other.close.current();
    openLayers.add(layer);
    return () => {
      openLayers.delete(layer);
    };
  }, [open, root, trigger]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      close();
      returnTo.current?.focus();
    };
    const outside = (e: Event) => {
      if (![root, trigger].some((r) => r.current?.contains(e.target as Node))) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open, close, root, trigger, returnTo]);
}

export interface MenuItem<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  lang?: string;
  /** Shown, reachable with the arrows, but not selectable; `hint` says why. */
  disabled?: boolean;
  hint?: string;
}

interface MenuProps<T extends string> {
  /** Accessible name of the trigger, e.g. "Bahasa: Bahasa Indonesia". */
  label: string;
  /** Shows `label` as a tooltip on hover and keyboard focus, in place of the browser's `title` (which never shows on focus). */
  tip?: boolean;
  /** Visible trigger content. */
  trigger: ReactNode;
  triggerClass: string;
  items: MenuItem<T>[];
  value: T;
  onSelect(id: T): void;
  /** Rendered under the items, inside the menu (hints, disabled options). */
  footer?: ReactNode;
  /** Extra class on the root, e.g. to open the menu from the left edge. */
  className?: string;
}

/** Menu button with `menuitemradio` items (WAI-ARIA menu button): Enter/Space/↓ open, arrows move, Enter selects, Esc closes. */
export function Menu<T extends string>({ label, tip = false, trigger, triggerClass, items, value, onSelect, footer, className }: MenuProps<T>) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const refs = useRef<(HTMLElement | null)[]>([]);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, root, button);

  const checked = Math.max(0, items.findIndex((it) => it.id === value));
  const checkedRef = useRef(checked);
  useEffect(() => {
    checkedRef.current = checked;
  });
  // Only on opening: a re-render while open (OS theme flip under "system") must not pull focus back.
  useEffect(() => {
    if (open) refs.current[checkedRef.current]?.focus();
  }, [open]);

  const choose = (next: T) => {
    if (items.find((it) => it.id === next)?.disabled) return;
    onSelect(next);
    setOpen(false);
    button.current?.focus();
  };

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = refs.current.indexOf(document.activeElement as HTMLElement);
    const n = items.length;
    const to =
      e.key === 'ArrowDown' ? (i + 1) % n : e.key === 'ArrowUp' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (to >= 0) {
      e.preventDefault();
      refs.current[to]?.focus();
    } else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div className={className ? `menu-root ${className}` : 'menu-root'} ref={root}>
      <button
        ref={button}
        type="button"
        className={triggerClass}
        aria-label={label}
        title={tip ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {trigger}
        <ChevronDown className="menu-chevron" size={16} aria-hidden="true" />
        {tip ? (
          <span className="tip" aria-hidden="true">
            {label}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="menu" role="menu" id={id} aria-label={label} onKeyDown={onMenuKey}>
          {items.map((it, i) => (
            <div
              key={it.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              role="menuitemradio"
              aria-checked={it.id === value}
              aria-disabled={it.disabled || undefined}
              tabIndex={-1}
              lang={it.lang}
              className="menu-item"
              onClick={() => choose(it.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  choose(it.id);
                }
              }}
            >
              {it.icon}
              <span>{it.label}</span>
              {it.hint ? <span className="menu-item-hint">{it.hint}</span> : null}
              {it.id === value ? <Check className="menu-check" size={16} aria-hidden="true" /> : null}
            </div>
          ))}
          {footer}
        </div>
      ) : null}
    </div>
  );
}
