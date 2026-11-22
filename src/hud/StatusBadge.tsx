import type { LucideIcon } from 'lucide-react';

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';

export function StatusBadge({ tone, icon: Icon, label, dot = false }: { tone: Tone; icon: LucideIcon; label: string; dot?: boolean }) {
  return (
    <span className="status-badge" data-tone={tone}>
      {dot ? <span className="status-dot" aria-hidden="true" /> : null}
      <Icon size={14} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
