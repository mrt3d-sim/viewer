import { useEffect, useMemo } from 'react';
import { Matrix4, type Material } from 'three';
import { AMBIENT_FOOTPRINT, AMBIENT_PROPS, CONCOURSE_Y, facilityRect, footprint, gateCabinets, PLATFORM_Y, SIDE_EXIT, WIDE_GATES, type Pose, type Rect } from './layout';
import { OnFloor } from './OnFloor';
import { ThingShades } from './thrown';

/** A cabinet of a gate, one of a wide gate, and how far the two of that stand beside its middle (m). */
const [GATE, WIDE, BESIDE] = [[1.6, 0.3] as [number, number], [2, 0.3] as [number, number], 0.6];
const bothOf = ({ position: [x, , z], yaw }: Pose): Rect[] => [-BESIDE, BESIDE].map((off) => footprint(x + off * Math.abs(Math.sin(yaw)), z + off * Math.abs(Math.cos(yaw)), WIDE, yaw));

/** The gates, lifts and ticket machines, floor by floor. */
export const FEET = {
  concourse: {
    y: CONCOURSE_Y,
    rects: [
      ...(['GATE-1', 'GATE-2'] as const).flatMap(gateCabinets).map(({ position: { x, z } }) => footprint(x, z, GATE)),
      ...SIDE_EXIT.cabinets.map(({ position: [x, , z], yaw }) => footprint(x, z, GATE, yaw)),
      ...[...Object.values(WIDE_GATES), SIDE_EXIT.wide].flatMap(bothOf),
      ...(['LFT-1', 'LFT-2', 'LFT-3'] as const).map(facilityRect),
      ...AMBIENT_PROPS.tvm.map(({ position: [x, , z], yaw }) => footprint(x, z, AMBIENT_FOOTPRINT.tvm, yaw)),
    ],
  },
  platform: { y: PLATFORM_Y, rects: [facilityRect('LFT-1')] },
};

const shadesOf = ({ y, rects }: (typeof FEET)['concourse']): ThingShades => {
  const shades = new ThingShades('foot-shades', rects.length);
  for (const { x, z } of rects) {
    const place = new Matrix4().makeTranslation((x[0] + x[1]) / 2, y, (z[0] + z[1]) / 2);
    shades.add(place.elements, { low: [0, (x[1] - x[0]) / 2, (z[1] - z[0]) / 2, 1], under: 0 });
  }
  shades.send();
  return shades;
};

/** The light of the station comes from all sides and is baked softly: without the dark round their foot these seem to hover. One draw for each floor. */
export function FootShades() {
  const shades = useMemo(() => [shadesOf(FEET.concourse), shadesOf(FEET.platform)], []);
  useEffect(() => () => shades.forEach(({ mesh }) => [mesh.geometry, mesh.material as Material, mesh].forEach((made) => made.dispose())), [shades]);
  return (['concourse', 'platform'] as const).map((floor, i) => (
    <OnFloor key={floor} floors={[floor]}>
      <primitive object={shades[i]!.mesh} />
    </OnFloor>
  ));
}
