import type { ResolvedTheme } from '../theme/theme';

/** Decision 144: theme cross-fade over `--dur-base` with `--ease-standard`, the 3D colours included. */
export const THEME_FADE_MS = 200;

/** `--ease-standard` cubic-bezier(0.2, 0, 0, 1): x(s) solved by bisection, y(s) returned. */
export function easeStandard(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  let lo = 0;
  let hi = 1;
  let s = t;
  for (let i = 0; i < 24; i++) {
    s = (lo + hi) / 2;
    const x = 0.6 * s * (1 - s) ** 2 + s ** 3;
    if (x < t) lo = s;
    else hi = s;
  }
  return 3 * s * s - 2 * s ** 3;
}

let fade = { from: 0, to: 0, at: 0 };
let started = false;

/** How dark the theme-dependent 3D colours are now: 0 light … 1 dark. */
export function themeMix(now = performance.now()): number {
  const t = (now - fade.at) / THEME_FADE_MS;
  return fade.from + (fade.to - fade.from) * easeStandard(t);
}

/** Heads for a resolved theme; the first call (first paint) and `animate` false jump there at once. */
export function fadeTheme(next: ResolvedTheme, animate: boolean, now = performance.now()): void {
  const to = next === 'dark' ? 1 : 0;
  if (started && to === fade.to) return;
  fade = { from: started && animate ? themeMix(now) : to, to, at: now };
  started = true;
}
