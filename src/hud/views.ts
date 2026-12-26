import { FACILITY_PRESET, type PresetId } from '../camera/presets';
import type { Snapshot, TrainState } from '../contracts/types';
import { nextTrain } from '../state/simTime';
import { trainDoorsOpen } from '../trains/doors';
import { asTrack } from '../trains/trackMath';
import type { MessageKey } from '../i18n/I18nProvider';

/** Views menu groups (DESIGN "Views menu"); Utama carries keys 1–4. */
export const MAIN_VIEWS: { id: PresetId; label: MessageKey }[] = [
  { id: 'overview', label: 'camera.overview' },
  { id: 'concourse', label: 'camera.concourse' },
  { id: 'platform', label: 'camera.platform' },
  { id: 'paid', label: 'camera.paid' },
];
export const ENTRANCE_VIEWS = ['A', 'B', 'C', 'D', 'E', 'F'].map((l) => ({ id: `ent-${l.toLowerCase()}` as PresetId, letter: l }));
/** Detail, in and round the station. */
export const INSIDE_VIEWS: { id: PresetId; label: MessageKey }[] = [
  { id: 'security', label: 'camera.security' },
  { id: 'lift', label: 'camera.lift' },
  { id: 'benches', label: 'camera.benches' },
  { id: 'side-exit', label: 'camera.side_exit' },
  { id: 'scissors', label: 'camera.scissors' },
];
export const STREET_VIEWS: { id: PresetId; label: MessageKey }[] = [
  { id: 'street-a', label: 'camera.street_a' },
  { id: 'street-b', label: 'camera.street_b' },
];
/** Only with the streets round the station. */
export const WORLD_VIEW: { id: PresetId; label: MessageKey } = { id: 'roundabout', label: 'camera.roundabout' };

/** The view of the first active incident whose facility has one; null disables "Ke insiden aktif". */
export function activeIncidentView(s: Snapshot | null): PresetId | null {
  for (const i of s?.incidents ?? []) {
    const view = i.cleared_at || !i.facility_id ? undefined : FACILITY_PRESET[i.facility_id];
    if (view) return view;
  }
  return null;
}

/** "Dalam kereta" (decision 138): the view inside the train stopped with its doors open, track 1 first; null disables it. */
export function dockedTrainView(s: Snapshot | null): PresetId | null {
  for (const track of [1, 2] as const) {
    if (s?.trains.some((t) => t.track === track && trainDoorsOpen(t.state))) return `train-${track}`;
  }
  return null;
}

/** Guided tour: the track where a train arrives, else where one stands, else where the next one comes; without one the platform. */
export function arrivalView(s: Snapshot | null): PresetId {
  const first = (...states: TrainState[]) => s?.trains.find((t) => states.includes(t.state));
  const train = first('arriving') ?? first('doors_open', 'boarding', 'doors_closed') ?? first('approaching') ?? (s && nextTrain(s));
  const track = train && asTrack(train.track);
  return track ? `arrival-${track}` : 'platform';
}
