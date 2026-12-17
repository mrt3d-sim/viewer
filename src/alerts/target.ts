import type { Alert, FacilityId, Track } from '../contracts/types';
import type { SelectionTarget } from '../selection/selection';

/** What "Lihat di 3D" selects and flies to; null when the subject is not something in the scene. */
export function alertTarget(a: Alert): SelectionTarget | null {
  const { kind, id } = a.subject;
  if (kind === 'facility') return { kind, id: id as FacilityId };
  if (kind === 'train') return { kind, id };
  const track = Number(id);
  return track === 1 || track === 2 ? { kind, track: track as Track } : null;
}
