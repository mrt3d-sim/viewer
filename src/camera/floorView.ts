import { Vector3 } from 'three';
import type { ShellView } from '../scene/cutaway';
import { FLOORS, type Floor } from '../scene/floors';
import { BOX_CENTRE_X, BOX_LENGTH, STREET_Y } from '../scene/layout';
import type { CameraDriver } from './driver';
import { roomOf, shaftOf, streetAt, type Room } from './flight';
import type { CameraPose, PresetId } from './presets';

/** The view the floor switch flies to. */
export const FLOOR_VIEW: Record<Floor, PresetId> = {
  street: 'floor-street',
  concourse: 'floor-concourse',
  platform: 'floor-platform',
  all: 'overview',
};

const floorOf = (room: Room): Floor => (room === 'platform' ? 'platform' : 'concourse');

/** The floor that belongs to a view: its own for a view of a floor, the street for the roundabout from above, else that of the room or the street it is in. */
export function floorAt(pose: CameraPose, id: PresetId | null = null): Floor {
  const own = id === 'roundabout' ? 'street' : FLOORS.find((f) => FLOOR_VIEW[f] === id);
  if (own) return own;
  const eye = new Vector3(...pose.eye);
  const room = roomOf(eye) ?? shaftOf(eye);
  return room ? floorOf(room) : streetAt(pose) ? 'street' : 'all';
}

/** Whether the walls round an eye there are drawn. In the cut-away station they are not, and a turn may go through. */
export function amongWalls(chosen: Floor, eye: Vector3, street: boolean): boolean {
  const { shell } = viewAt(chosen, eye, { street, room: roomOf(eye), cutaway: false, flying: false });
  return shell === 'solid' || shell === 'street';
}

/** Whether the station or one of its entrances lies under this place. */
export function overStation({ x, z }: Vector3): boolean {
  return Math.abs(x - BOX_CENTRE_X) < BOX_LENGTH / 2 + 5 && z > -60 && z < 45;
}

export interface FloorView {
  floor: Floor;
  shell: ShellView;
  /** The street and the sky are drawn too. */
  outdoors: boolean;
}

/** What to draw from where the camera is, and which floor that is: the one chosen until the eye goes into another. */
export function viewAt(chosen: Floor, eye: Vector3, { street, room, cutaway, flying }: Pick<CameraDriver, 'street' | 'room' | 'cutaway' | 'flying'>): FloorView {
  if (street) return { floor: 'street', shell: 'street', outdoors: true };
  // Seen from above, the platform has no concourse over it to go into.
  if (room && !cutaway && (chosen !== 'platform' || room === 'platform')) {
    return { floor: floorOf(room), shell: 'solid', outdoors: room !== 'platform' && room !== 'concourse' };
  }
  if (chosen !== 'street') return { floor: chosen, shell: chosen, outdoors: false };
  if (eye.y > STREET_Y) return { floor: chosen, shell: 'street', outdoors: true };
  // Below ground the street would be a lid: a flight up opens the station until it is through, a move by hand leaves the floor.
  return { floor: flying ? chosen : 'all', shell: 'all', outdoors: false };
}
