import { alertMessage } from '../alerts/alertText';
import type { CrowdLevel, FacilityId, FacilityType, Snapshot, Track } from '../contracts/types';
import type { MessageKey, Msg } from '../i18n/message';
import { facilityMeta, facilityNameMsg } from './facilities';
import { EMPTY, formatDuration, formatPercent } from './format';

export type RowStatus = 'ok' | 'warn' | 'bad' | 'info';
export type RowIcon = 'crowd-normal' | 'crowd-busy' | 'crowd-crowded' | 'in-service' | 'out-of-service';
export type PopupValue = string | Msg;

export interface PopupRow {
  label: MessageKey;
  value: PopupValue;
  /** The one key figure, shown in --text-stat. */
  key?: boolean;
  status?: RowStatus;
  icon?: RowIcon;
  meter?: { occupancy: number; level: CrowdLevel };
}

export interface PopupModel {
  title: Msg | string;
  icon: 'train' | 'platform' | FacilityType;
  rows: PopupRow[];
}

export const CROWD_STATUS: Record<CrowdLevel, RowStatus> = { normal: 'ok', busy: 'warn', crowded: 'bad' };

export function trainPopup(s: Snapshot, id: string): PopupModel | null {
  const tr = s.trains.find((t) => t.id === id);
  if (!tr) return null;
  return {
    title: { key: 'popup.train.title', params: { id: tr.id } },
    icon: 'train',
    rows: [
      { label: 'popup.field.load', value: formatPercent(tr.load), key: true },
      { label: 'popup.field.state', value: { key: `train.state.${tr.state}` } },
      { label: 'popup.field.track', value: String(tr.track) },
      { label: 'popup.field.delay', value: tr.delay_s === 0 ? EMPTY : formatDuration(tr.delay_s) },
    ],
  };
}

export function platformPopup(s: Snapshot, track: Track): PopupModel | null {
  const p = s.platforms.find((x) => x.track === track);
  if (!p) return null;
  return {
    title: { key: 'popup.platform.title', params: { track: p.track } },
    icon: 'platform',
    rows: [
      { label: 'popup.field.waiting', value: String(p.waiting), key: true },
      {
        label: 'popup.field.crowd',
        value: { key: `crowd.${p.crowd_level}` },
        status: CROWD_STATUS[p.crowd_level],
        icon: `crowd-${p.crowd_level}`,
        meter: { occupancy: p.occupancy, level: p.crowd_level },
      },
      { label: 'popup.field.next_departure', value: p.next_departure ?? EMPTY },
    ],
  };
}

function incidentValue(s: Snapshot, id: FacilityId, incidentId: string | undefined): PopupValue {
  const incident =
    s.incidents.find((i) => i.id === incidentId) ?? s.incidents.find((i) => i.facility_id === id && !i.cleared_at);
  if (!incident) return incidentId ?? { key: 'popup.incident.none' };
  const alert = s.alerts.find((a) => a.incident_id === incident.id);
  return alert ? { key: 'popup.incident.value', params: { id: incident.id, text: alertMessage(alert) } } : incident.id;
}

export function facilityPopup(s: Snapshot, id: FacilityId): PopupModel | null {
  const meta = facilityMeta(id);
  if (!meta) return null;
  const f = s.facilities.find((x) => x.id === id);
  const out = f?.status === 'out_of_service';
  return {
    title: facilityNameMsg(id),
    icon: meta.type,
    rows: [
      { label: 'popup.field.type', value: { key: `facility.type.${meta.type}` } },
      out
        ? { label: 'popup.field.status', value: { key: 'facility.out_of_service' }, status: 'bad', icon: 'out-of-service' }
        : { label: 'popup.field.status', value: { key: 'facility.in_service' }, status: 'ok', icon: 'in-service' },
      { label: 'popup.field.incident', value: incidentValue(s, id, f?.incident_id) },
    ],
  };
}
