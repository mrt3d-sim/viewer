import { ChevronDown } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

/** Closes on Escape (focus back to the trigger) and on a pointer press outside `root`. */
export function useDismiss(open: boolean, close: () => void, root: RefObject<HTMLElement | null>, trigger: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      close();
      trigger.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open, close, root, trigger]);
}

export interface MenuItem<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  lang?: string;
}

interface MenuProps<T extends string> {
  /** Accessible name of the trigger, e.g. "Bahasa: Bahasa Indonesia". */
  label: string;
  /** Visible trigger content. */
  trigger: ReactNode;
  triggerClass: string;
  items: MenuItem<T>[];
  value: T;
  onSelect(id: T): void;
  /** Rendered under the items, inside the menu (hints, disabled options). */
  footer?: ReactNode;
}

/** Menu button with `menuitemradio` items (WAI-ARIA menu button): Enter/Space/↓ open, arrows move, Enter selects, Esc closes. */
export function Menu<T extends string>({ label, trigger, triggerClass, items, value, onSelect, footer }: MenuProps<T>) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const refs = useRef<(HTMLElement | null)[]>([]);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, root, button);

  useEffect(() => {
    if (!open) return;
    const i = Math.max(0, items.findIndex((it) => it.id === value));
    refs.current[i]?.focus();
  }, [open, items, value]);

  const choose = (next: T) => {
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
    <div className="menu-root" ref={root}>
      <button
        ref={button}
        type="button"
        className={triggerClass}
        aria-label={label}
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
            </div>
          ))}
          {footer}
        </div>
      ) : null}
    </div>
  );
}
