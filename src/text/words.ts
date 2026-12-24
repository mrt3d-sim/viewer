import type { PresetId } from '../camera/presets';
import { FLOOR_VIEW } from '../camera/floorView';
import type { Alert, FacilityId, Snapshot, Train } from '../contracts/types';
import { alertMessage } from '../alerts/alertText';
import { ENTRANCE_VIEWS, INSIDE_VIEWS, MAIN_VIEWS, STREET_VIEWS, WORLD_VIEW } from '../hud/views';
import type { MessageKey, Msg } from '../i18n/message';
import { FLOORS } from '../scene/floors';
import { facilityNameMsg } from '../selection/facilities';

/** Share of a train's places that are taken, in words; the steps are an `assumption`. */
export function loadWord(load: number): MessageKey {
  if (load < 0.1) return 'text.load.empty';
  if (load < 0.5) return 'text.load.light';
  return load < 0.85 ? 'text.load.busy' : 'text.load.full';
}

/** Whether a train is on its way in, at the platform or on its way out. */
export type Phase = 'coming' | 'here' | 'gone';
const PHASE: Record<Train['state'], Phase> = {
  approaching: 'coming',
  arriving: 'coming',
  doors_open: 'here',
  boarding: 'here',
  doors_closed: 'here',
  departing: 'gone',
  departed: 'gone',
};
export const phaseOf = (train: Train): Phase => PHASE[train.state];

/** The name of a view as its menu or the floor switch has it; null for one that has none there, such as a train that was flown to. */
export function viewName(id: PresetId | null): Msg | null {
  const letter = ENTRANCE_VIEWS.find((v) => v.id === id)?.letter;
  if (letter) return { key: 'camera.ent', params: { letter } };
  const floor = FLOORS.find((f) => FLOOR_VIEW[f] === id);
  const label = [...MAIN_VIEWS, ...INSIDE_VIEWS, ...STREET_VIEWS, WORLD_VIEW].find((v) => v.id === id)?.label ?? (floor && (`floor.${floor}` as const));
  if (label) return { key: label };
  return id === 'train-1' || id === 'train-2' ? { key: 'camera.train' } : null;
}

const outage = (id: FacilityId): Msg => ({ key: 'alert.facility_out_of_service', params: { facility: facilityNameMsg(id) } });
const faultKey = (a: Alert): string => (a.key === 'alert.facility_out_of_service' ? `facility:${a.params['facility_id']}` : a.id);

/** Everything that is wrong now, each thing once: a facility that is out of service, with or without an alert that says so, and the other alerts. */
export function faults(s: Pick<Snapshot, 'facilities' | 'alerts'>): Map<string, Msg> {
  return new Map([
    ...s.facilities.filter((f) => f.status === 'out_of_service').map((f): [string, Msg] => [`facility:${f.id}`, outage(f.id)]),
    ...s.alerts.map((a): [string, Msg] => [faultKey(a), alertMessage(a)]),
  ]);
}
