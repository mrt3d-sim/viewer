import { Info } from 'lucide-react';
import type { AppConfig } from '../config';
import { useMode } from './mode';
import { RetryButton, useModePopover } from './ModePopover';

/** Shown only when the clock is not real time or the connection is down; opens the clock's popover (decisions 111, 113). */
export function ModeChip({ config, onRetry }: { config: AppConfig; onRetry?: (() => void) | undefined }) {
  const { kind, label, tone } = useMode(config);
  const { id, open, toggle, press, keepFocus } = useModePopover();
  if (kind === 'realtime') return null;
  return (
    <div className="mode-root">
      <button
        ref={keepFocus}
        type="button"
        className="mode-chip"
        data-tone={tone}
        data-mode={kind}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onPointerDown={(e) => press(e.currentTarget)}
        onClick={(e) => toggle(e.currentTarget)}
      >
        <span className="mode-dot" aria-hidden="true" />
        <span className="mode-label">{label}</span>
        <Info size={16} aria-hidden="true" />
      </button>
      {kind === 'disconnected' && onRetry ? <RetryButton onRetry={onRetry} /> : null}
    </div>
  );
}
