import { HitVolume } from './HitVolume';
import { PLATFORM_HALVES, PLATFORM_REACH, type Track } from './layout';
import { PickArea, Pickable } from './Pickable';
import { spareRaycast } from './picking';

const TRACKS: readonly Track[] = [1, 2];

/** Each platform's floor half, and its raised volume for the cutaway. */
export function PlatformVolumes() {
  return (
    <>
      {TRACKS.map((track) => (
        <Pickable key={track} target={{ kind: 'platform', track }}>
          <HitVolume centre={PLATFORM_HALVES[track].centre}>
            <boxGeometry args={PLATFORM_HALVES[track].size} />
          </HitVolume>
          <PickArea>
            <mesh position={PLATFORM_REACH[track].centre} raycast={spareRaycast} userData={{ spare: true }}>
              <boxGeometry args={PLATFORM_REACH[track].size} />
              <meshBasicMaterial visible={false} />
            </mesh>
          </PickArea>
        </Pickable>
      ))}
    </>
  );
}
