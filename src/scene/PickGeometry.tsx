import { useEffect, useMemo } from 'react';
import type { StationFacilityId } from '../assets/facilityIds';
import { pickVolume } from './pickVolume';

/** A facility's pick volume as the geometry of the mesh around it, centred on its hit box. */
export function PickGeometry({ id }: { id: StationFacilityId }) {
  const geometry = useMemo(() => pickVolume(id), [id]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <primitive object={geometry} attach="geometry" />;
}
