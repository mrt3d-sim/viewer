import { HitVolume } from './HitVolume';
import { PLATFORM_2_REACH, PLATFORM_HALVES, type Track } from './layout';
import { PickArea, Pickable } from './Pickable';
import { spareRaycast } from './picking';

const TRACKS: readonly Track[] = [1, 2];

/** Each platform's floor half, and platform 2's raised volume for the cutaway. */
export function PlatformVolumes() {
  return (
    <>
      {TRACKS.map((track) => (
        <Pickable key={track} target={{ kind: 'platform', track }}>
          <HitVolume centre={PLATFORM_HALVES[track].centre}>
            <boxGeometry args={PLATFORM_HALVES[track].size} />
          </HitVolume>
          {track === 2 ? (
            <PickArea>
              <mesh position={PLATFORM_2_REACH.centre} raycast={spareRaycast} userData={{ spare: true }}>
                <boxGeometry args={PLATFORM_2_REACH.size} />
                <meshBasicMaterial visible={false} />
              </mesh>
            </PickArea>
          ) : null}
        </Pickable>
      ))}
    </>
  );
}
