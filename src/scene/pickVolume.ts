import { BoxGeometry, ExtrudeGeometry, Shape, Vector2, type BufferGeometry } from 'three';
import type { StationFacilityId } from '../assets/facilityIds';
import { FACILITY_BOXES, FACILITY_LAYOUT, facilityRise } from './layout';

type Profile = [x: number, y: number][];

/**
 * Side view from the lower end, rising toward +X: escalator prop (landings, 1 m truss, 1 m balustrade) and
 * the concourse primitive. It reaches every side of the hit box, so the centre stays.
 */
function escalatorProfile(length: number, rise: number): Profile {
  return [[0, 0], [1.5, 0], [length, rise - 1], [length, rise], [length - 3, rise], [1.5, 1.75], [0, 1.1]];
}

/** SHELL-stairs: a solid wedge under the steps; the straight top edge clears every flight end and stays in the handrails over the landings. */
function stairProfile(length: number, rise: number): Profile {
  return [[0, 0], [length, 0], [length, rise], [length - 0.5, rise], [0, 0.6]];
}

/**
 * Pick geometry of a facility, centred on its hit box. Escalators and stairs get their side profile, turned
 * like the prop so it rises along the prop's +X: in the cutaway the empty half of their boxes lies in front of
 * the steps of their neighbours.
 */
export function pickVolume(id: StationFacilityId): BufferGeometry {
  const { size } = FACILITY_BOXES[id];
  const { kind, length, width, rotationDeg } = FACILITY_LAYOUT[id];
  if (kind !== 'escalator' && kind !== 'stair') return new BoxGeometry(...size);
  const rise = facilityRise(id);
  const profile = kind === 'escalator' ? escalatorProfile(length, rise) : stairProfile(length, rise);
  const shape = new Shape(profile.map(([x, y]) => new Vector2(x - length / 2, y - rise / 2)));
  return new ExtrudeGeometry(shape, { depth: width, bevelEnabled: false })
    .translate(0, 0, -width / 2)
    .rotateY((rotationDeg * Math.PI) / 180);
}
