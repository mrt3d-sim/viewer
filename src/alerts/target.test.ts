import { describe, expect, it } from 'vitest';
import type { Alert } from '../contracts/types';
import { alertTarget } from './target';

const base: Alert = { id: 'a', key: 'alert.platform_crowded', params: {}, severity: 'warning', subject: { kind: 'platform', id: '2' }, raised_at: '07:00:00' };

describe('alertTarget', () => {
  it('maps each subject kind to a selection target', () => {
    expect(alertTarget(base)).toEqual({ kind: 'platform', track: 2 });
    expect(alertTarget({ ...base, subject: { kind: 'facility', id: 'ESC-P2' } })).toEqual({ kind: 'facility', id: 'ESC-P2' });
    expect(alertTarget({ ...base, subject: { kind: 'train', id: 'TS-12' } })).toEqual({ kind: 'train', id: 'TS-12' });
  });

  it('is null for a platform track the station does not have', () => {
    expect(alertTarget({ ...base, subject: { kind: 'platform', id: '7' } })).toBeNull();
  });
});
