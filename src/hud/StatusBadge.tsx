import type { LucideIcon } from 'lucide-react';

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';

export function StatusBadge({ tone, icon: Icon, label }: { tone: Tone; icon: LucideIcon; label: string }) {
  return (
    <span className="status-badge" data-tone={tone}>
      <Icon size={14} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
