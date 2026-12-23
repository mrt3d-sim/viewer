import { Mesh, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PRESETS } from '../camera/presets';
import { groundGeometry } from './Ground';
import { WELLS } from './layout';

describe('groundGeometry', () => {
  const ground = new Mesh(groundGeometry());
  ground.rotation.x = -Math.PI / 2;
  ground.updateMatrixWorld();
  const under = (x: number, z: number) => new Raycaster(new Vector3(x, 50, z), new Vector3(0, -1, 0)).intersectObject(ground).length > 0;

  it.each([
    ['the start view', PRESETS['street-a'].eye],
    ['entrance B', PRESETS['street-b'].eye],
    ['a view past the south edge of the pavement', [-300, 20, -60]],
    ['a view past the north edge', [130, 20, -90]],
  ] as [string, [number, number, number]][])('lies under %s', (_, [x, , z]) => {
    expect(under(x, z)).toBe(true);
  });

  it('leaves the stairs, escalators and lifts to the street open', () => {
    for (const { x, z } of WELLS) expect(under((x[0] + x[1]) / 2, (z[0] + z[1]) / 2), `${x} ${z}`).toBe(false);
    expect(under(48.66, -27.15), 'LFT-3').toBe(false);
    expect(under(-59.24, 22.16), 'LFT-2').toBe(false);
  });
});
