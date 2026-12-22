import { describe, expect, it } from 'vitest';
import type { Alert, Severity } from '../contracts/types';
import type { LoggedAlert } from '../state/reducer';
import { dismissToast, EMPTY_TOASTS, nextExpiry, toastQueue, visibleToasts, type ToastState } from './toastQueue';

function alert(id: string, severity: Severity, raised_at = '07:05:00'): Alert {
  return {
    id,
    key: 'alert.facility_out_of_service',
    params: { facility_id: 'ESC-P2' },
    severity,
    subject: { kind: 'facility', id: 'ESC-P2' },
    raised_at,
  };
}

const logged = (a: Alert, cleared = false): LoggedAlert => ({
  alert: cleared ? { ...a, cleared_at: '07:12:00' } : a,
  cleared,
});

function run(steps: { log: LoggedAlert[]; at: number }[]): ToastState {
  return steps.reduce((s, { log, at }) => toastQueue(s, log, at), EMPTY_TOASTS);
}

describe('toastQueue', () => {
  it('adds an unseen log entry as a new toast', () => {
    const s = toastQueue(EMPTY_TOASTS, [logged(alert('a1', 'warning'))], 1000);
    expect(s.items).toHaveLength(1);
    expect(s.items[0]).toMatchObject({ cleared: false, shownAt: 1000 });
    expect(s.items[0]?.alert.id).toBe('a1');
  });

  it('removes an info toast 6 s after it was shown', () => {
    const log = [logged(alert('i1', 'info'))];
    let s = toastQueue(EMPTY_TOASTS, log, 0);
    s = toastQueue(s, log, 5999);
    expect(s.items).toHaveLength(1);
    s = toastQueue(s, log, 6000);
    expect(s.items).toHaveLength(0);
    s = toastQueue(s, log, 7000);
    expect(s.items).toHaveLength(0);
  });

  it('keeps a warning until cleared, then shows it cleared for 4 s', () => {
    const a = alert('w1', 'warning');
    let s = run([
      { log: [logged(a)], at: 0 },
      { log: [logged(a)], at: 60_000 },
    ]);
    expect(s.items).toHaveLength(1);
    expect(s.items[0]?.cleared).toBe(false);

    s = toastQueue(s, [logged(a, true)], 61_000);
    expect(s.items[0]).toMatchObject({ cleared: true, clearedAt: 61_000 });
    expect(s.items[0]?.alert.cleared_at).toBe('07:12:00');
    s = toastQueue(s, [logged(a, true)], 64_999);
    expect(s.items).toHaveLength(1);
    s = toastQueue(s, [logged(a, true)], 65_000);
    expect(s.items).toHaveLength(0);
  });

  it('shows at most 3 toasts, newest first, keeping the rest in state', () => {
    const log: LoggedAlert[] = [];
    let s = EMPTY_TOASTS;
    ['c1', 'c2', 'c3', 'c4'].forEach((id, i) => {
      log.unshift(logged(alert(id, 'critical')));
      s = toastQueue(s, log, i * 100);
    });
    expect(s.items.map((t) => t.alert.id)).toEqual(['c4', 'c3', 'c2', 'c1']);
    expect(visibleToasts(s).map((t) => t.alert.id)).toEqual(['c4', 'c3', 'c2']);
  });

  it('shows alerts already present in the first snapshot at join', () => {
    const s = toastQueue(EMPTY_TOASTS, [logged(alert('j2', 'warning')), logged(alert('j1', 'critical'))], 5);
    expect(s.items.map((t) => t.alert.id)).toEqual(['j2', 'j1']);
  });

  it('one that is already over when it is first seen is not shown', () => {
    expect(toastQueue(EMPTY_TOASTS, [logged(alert('a1', 'warning'), true)], 0).items).toEqual([]);
  });

  it('does not bring back an expired toast and keeps the state when nothing changes', () => {
    const log = [logged(alert('i1', 'info'))];
    const s1 = toastQueue(EMPTY_TOASTS, log, 0);
    expect(toastQueue(s1, log, 100)).toBe(s1);
    const s2 = toastQueue(s1, log, 6000);
    expect(toastQueue(s2, log, 9000).items).toHaveLength(0);
  });

  it('toasts again when a cleared alert is raised again under the same key (replay loop, time jump)', () => {
    const a = alert('w1', 'warning');
    const gone = run([
      { log: [logged(a)], at: 0 },
      { log: [logged(a, true)], at: 1000 },
      { log: [logged(a, true)], at: 5000 },
    ]);
    expect(gone.items).toHaveLength(0);
    const again = toastQueue(gone, [logged(a)], 9000);
    expect(again.items).toEqual([expect.objectContaining({ cleared: false, shownAt: 9000 })]);

    const clearing = run([
      { log: [logged(a)], at: 0 },
      { log: [logged(a, true)], at: 1000 },
      { log: [logged(a)], at: 2000 },
      { log: [logged(a)], at: 8000 },
    ]);
    expect(clearing.items).toEqual([expect.objectContaining({ cleared: false, shownAt: 2000 })]);
  });

  it('reports the next expiry time', () => {
    expect(nextExpiry(EMPTY_TOASTS)).toBeNull();
    const w = alert('w1', 'warning');
    let s = toastQueue(EMPTY_TOASTS, [logged(alert('i1', 'info')), logged(w)], 1000);
    expect(nextExpiry(s)).toBe(7000);
    s = toastQueue(s, [logged(alert('i1', 'info')), logged(w, true)], 2000);
    expect(nextExpiry(s)).toBe(6000);
  });

  it('a dismissed toast stays gone until its alert is raised again', () => {
    const a = alert('a1', 'warning');
    let s = toastQueue(EMPTY_TOASTS, [logged(a)], 0);
    s = dismissToast(s, s.items[0]!.key);
    expect(s.items).toHaveLength(0);
    s = toastQueue(s, [logged(a)], 1000);
    expect(s.items).toHaveLength(0);
    s = toastQueue(s, [logged(alert('a1', 'warning', '07:20:00')), logged(a)], 2000);
    expect(s.items.map((t) => t.alert.raised_at)).toEqual(['07:20:00']);
    expect(dismissToast(s, 'missing')).toBe(s);
  });
});

