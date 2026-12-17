/** Ported from ../dashboard/src/panels/format.ts so popup values equal the dashboard's. */
export const EMPTY = '—';

export function formatDuration(seconds: number | null): string {
  if (seconds === null) return EMPTY;
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatPercent(fraction: number): string {
  return `${Math.round(fraction * 100)} %`;
}

/** DESIGN Copy: sim time in text and axes is `07.08` (ID) / `07:08` (EN), `07.08.58` with seconds; takes `HH:MM[:SS]` or seconds of day. */
export function formatHm(t: string | number, lang: string, seconds = false): string {
  const s = typeof t === 'number' ? t : t.split(':').reduce((acc, x, i) => acc + Number(x) * [3600, 60, 1][i]!, 0);
  const day = ((Math.floor(s) % 86400) + 86400) % 86400;
  const p = (x: number) => String(Math.floor(x)).padStart(2, '0');
  const sep = lang === 'id' ? '.' : ':';
  return `${p(day / 3600)}${sep}${p((day % 3600) / 60)}${seconds ? `${sep}${p(day % 60)}` : ''}`;
}
