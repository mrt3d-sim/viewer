import { describe, expect, it } from 'vitest';
import { FACILITY_IDS } from '../assets/facilityIds';
import type { Alert, Train } from '../contracts/types';
import en from '../i18n/en.json';
import id from '../i18n/id.json';
import { makeT, resolveMsg } from '../i18n/message';
import { makeSnapshot } from '../state/testMessages';
import { facilityNameMsg } from './facilities';
import { facilityPopup, trainPopup, type PopupModel } from './popupModels';

const tId = makeT(id);
const tEn = makeT(en);

const train = (over: Partial<Train> = {}): Train => ({
  id: 'TS-07',
  state: 'boarding',
  track: 1,
  load: 0.92,
  delay_s: 180,
  position_m: 0,
  scheduled_departure: '07:05:00',
  ...over,
});

const alert: Alert = {
  id: 'alr-0002',
  key: 'alert.facility_out_of_service',
  params: { facility_id: 'ESC-P2' },
  severity: 'critical',
  subject: { kind: 'facility', id: 'ESC-P2' },
  raised_at: '07:10:00',
  incident_id: 'inc-0001',
};

function row(m: PopupModel | null, label: string) {
  const r = m?.rows.find((x) => x.label === label);
  if (!r) throw new Error(`no row ${label}`);
  return r;
}

const text = (m: PopupModel | null, label: string, t = tId) => resolveMsg(t, row(m, label).value);

describe('trainPopup', () => {
  it('formats load, delay, state and track like the dashboard', () => {
    const m = trainPopup(makeSnapshot(1, { trains: [train()] }), 'TS-07');
    expect(resolveMsg(tId, m!.title)).toBe('Kereta TS-07');
    expect(resolveMsg(tEn, m!.title)).toBe('Train TS-07');
    expect(m!.icon).toBe('train');
    expect(text(m, 'popup.field.load')).toBe('92 %');
    expect(row(m, 'popup.field.load').key).toBe(true);
    expect(text(m, 'popup.field.delay')).toBe('3:00');
    expect(text(m, 'popup.field.state')).toBe('Naik turun penumpang');
    expect(text(m, 'popup.field.state', tEn)).toBe('Boarding');
    expect(text(m, 'popup.field.track')).toBe('1');
  });

  it('shows an em dash for zero delay', () => {
    const m = trainPopup(makeSnapshot(1, { trains: [train({ delay_s: 0 })] }), 'TS-07');
    expect(text(m, 'popup.field.delay')).toBe('—');
  });

  it('returns null for an unknown train', () => {
    expect(trainPopup(makeSnapshot(1), 'TS-07')).toBeNull();
  });
});

describe('facilityPopup', () => {
  it('ESC-P2 with an incident is bad with the alert text', () => {
    const s = makeSnapshot(1, {
      facilities: [{ id: 'ESC-P2', status: 'out_of_service', incident_id: 'inc-0001' }],
      incidents: [{ id: 'inc-0001', type: 'facility_out_of_service', facility_id: 'ESC-P2', started_at: '07:10:00' }],
      alerts: [alert],
    });
    const m = facilityPopup(s, 'ESC-P2');
    expect(resolveMsg(tId, m!.title)).toBe('Eskalator 2, peron');
    expect(resolveMsg(tEn, m!.title)).toBe('Escalator 2, platform');
    expect(m!.icon).toBe('escalator');
    expect(text(m, 'popup.field.type')).toBe('Eskalator');
    const status = row(m, 'popup.field.status');
    expect(status.status).toBe('bad');
    expect(status.icon).toBe('out-of-service');
    expect(resolveMsg(tId, status.value)).toBe('Tidak beroperasi');
    const incident = text(m, 'popup.field.incident');
    expect(incident).toContain('inc-0001');
    expect(incident).toContain('Eskalator 2, peron tidak beroperasi');
  });

  it('in service without incident', () => {
    const m = facilityPopup(makeSnapshot(1, { facilities: [{ id: 'GATE-1', status: 'in_service' }] }), 'GATE-1');
    expect(row(m, 'popup.field.status').status).toBe('ok');
    expect(row(m, 'popup.field.status').icon).toBe('in-service');
    expect(text(m, 'popup.field.incident')).toBe('Tidak ada');
    expect(text(m, 'popup.field.incident', tEn)).toBe('None');
  });

  it('treats a facility absent from the stream as in service', () => {
    expect(row(facilityPopup(makeSnapshot(1), 'LFT-1'), 'popup.field.status').status).toBe('ok');
  });

  it('shows the incident id alone when its alert is not in the stream', () => {
    const s = makeSnapshot(1, {
      facilities: [{ id: 'ESC-P2', status: 'out_of_service', incident_id: 'inc-0009' }],
    });
    expect(text(facilityPopup(s, 'ESC-P2'), 'popup.field.incident')).toBe('inc-0009');
  });
});

it('names every facility like its label in the simulator seed (internal/seed/facilities.json)', () => {
  const names = (t: typeof tId) => FACILITY_IDS.map((f) => resolveMsg(t, facilityNameMsg(f)));
  expect(names(tId)).toEqual([
    'Eskalator 1, concourse', 'Eskalator 2, concourse', 'Eskalator 3, concourse', 'Eskalator 4, concourse',
    'Eskalator 1, peron', 'Eskalator 2, peron',
    'Tangga 1, concourse', 'Tangga 2, concourse', 'Tangga 3, concourse', 'Tangga 4, concourse',
    'Tangga 1, peron', 'Tangga 2, peron', 'Tangga 3, peron',
    'Lift 1, peron', 'Lift 2, concourse', 'Lift 3, concourse',
    'Gerbang tiket 1, concourse', 'Gerbang tiket 2, concourse',
    'Pintu peron 1, peron', 'Pintu peron 2, peron',
  ]);
  expect(names(tEn)).toEqual([
    'Escalator 1, concourse', 'Escalator 2, concourse', 'Escalator 3, concourse', 'Escalator 4, concourse',
    'Escalator 1, platform', 'Escalator 2, platform',
    'Stairs 1, concourse', 'Stairs 2, concourse', 'Stairs 3, concourse', 'Stairs 4, concourse',
    'Stairs 1, platform', 'Stairs 2, platform', 'Stairs 3, platform',
    'Lift 1, platform', 'Lift 2, concourse', 'Lift 3, concourse',
    'Ticket gates 1, concourse', 'Ticket gates 2, concourse',
    'Platform screen doors 1, platform', 'Platform screen doors 2, platform',
  ]);
});
