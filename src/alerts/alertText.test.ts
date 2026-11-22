import { describe, expect, it } from 'vitest';
import type { Alert } from '../contracts/types';
import en from '../i18n/en.json';
import id from '../i18n/id.json';
import { makeT } from '../i18n/message';
import { alertText } from './alertText';

function mk(over: Partial<Alert> & Pick<Alert, 'key' | 'params'>): Alert {
  return {
    id: 'alr-0001',
    severity: 'critical',
    subject: { kind: 'facility', id: 'ESC-P2' },
    raised_at: '07:10:00',
    ...over,
  };
}

describe('alertText', () => {
  const tId = makeT(id);
  const tEn = makeT(en);

  it('localizes the facility param like the dashboard', () => {
    const a = mk({ key: 'alert.facility_out_of_service', params: { facility_id: 'ESC-P2' } });
    expect(alertText(tId, a)).toBe('Eskalator 2, peron tidak beroperasi');
    expect(alertText(tEn, a)).toBe('Escalator 2, platform out of service');
  });

  it('falls back to the raw id for an unknown facility', () => {
    const a = mk({ key: 'alert.facility_out_of_service', params: { facility_id: 'XYZ-9' } });
    expect(alertText(tEn, a)).toBe('XYZ-9 out of service');
  });

  it('renders crowded and delayed alerts in ID and EN', () => {
    const crowded = mk({ key: 'alert.platform_crowded', params: { track: '1' } });
    expect(alertText(tId, crowded)).toBe('Peron jalur 1 padat');
    expect(alertText(tEn, crowded)).toBe('Platform track 1 crowded');
    const delayed = mk({ key: 'alert.train_delayed', params: { train_id: 'TS-07', delay_minutes: '3' } });
    expect(alertText(tId, delayed)).toBe('TS-07 terlambat 3 menit');
    expect(alertText(tEn, delayed)).toBe('TS-07 delayed 3 min');
  });
});
