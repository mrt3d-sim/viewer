import { Box3, PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FACILITY_BOXES, FACILITY_LAYOUT, PSD_Z } from '../scene/layout';
import { CROWD_MAX, crowdSlots } from '../crowd/crowdMath';
import { PRESETS } from './presets';

/** StationCanvas camera; both acceptance viewports are 16:10. */
const FOV = 50;
const VIEWPORTS = [
  [1280, 800],
  [1440, 900],
] as const;
/** No lift or stair may take this share of the frame. */
const MAX_COVER = 0.1;

type Id = keyof typeof FACILITY_BOXES;

const ids = Object.keys(FACILITY_BOXES) as Id[];
/** STR-P1 belongs to group 1, which the v2 platform preset frames (layout v2 report "Suggested camera targets"). */
const obstructions = ids.filter((id) => id !== 'STR-P1' && (id === 'LFT-1' || FACILITY_LAYOUT[id].kind === 'stair'));
const { eye, target } = PRESETS.platform;

function boxOf(id: Id): Box3 {
  const { centre, size } = FACILITY_BOXES[id];
  return new Box3().setFromCenterAndSize(new Vector3(...centre), new Vector3(...size));
}

function platformCamera(width: number, height: number): PerspectiveCamera {
  const camera = new PerspectiveCamera(FOV, width / height, 0.1, 2000);
  camera.position.set(...eye);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
  return camera;
}

/** Share of the frame whose rays meet the facility's box, an upper bound on what it hides. */
function cover(id: Id, width: number, height: number): number {
  const camera = platformCamera(width, height);
  const box = boxOf(id);
  const raycaster = new Raycaster();
  let hit = 0;
  let total = 0;
  for (let x = 8; x < width; x += 16) {
    for (let y = 8; y < height; y += 16) {
      raycaster.setFromCamera(new Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), camera);
      total++;
      if (raycaster.ray.intersectsBox(box)) hit++;
    }
  }
  return hit / total;
}

describe('platform preset', () => {
  it.each(VIEWPORTS)('eye to target view is clear of LFT-1 and the stairs at %ix%i', (width, height) => {
    for (const id of obstructions) expect(cover(id, width, height), id).toBeLessThan(MAX_COVER);
  });

  it.each(VIEWPORTS)('has ESC-P2, the demo incident, in view at %ix%i', (width, height) => {
    const p = new Vector3(...FACILITY_BOXES['ESC-P2'].centre).project(platformCamera(width, height));
    expect(Math.abs(p.x)).toBeLessThan(0.8);
    expect(Math.abs(p.y)).toBeLessThan(0.8);
    expect(p.z).toBeLessThan(1);
  });

  it('stands at eye height, outside every facility box and inside the screen doors', () => {
    const [x, y, z] = eye;
    expect(y).toBeGreaterThanOrEqual(1.6);
    expect(y).toBeLessThanOrEqual(1.8);
    for (const id of ids) expect(boxOf(id).containsPoint(new Vector3(x, y, z)), id).toBe(false);
    expect(Math.abs(z)).toBeLessThan(Math.abs(PSD_Z[2]));
  });

  it('stands clear of every crowd slot', () => {
    const [x, , z] = PRESETS.platform.eye;
    for (const track of [1, 2] as const) {
      const a = crowdSlots(track);
      for (let i = 0; i < CROWD_MAX; i++) expect(Math.hypot(a[i * 2]! - x, a[i * 2 + 1]! - z)).toBeGreaterThanOrEqual(1);
    }
  });
});
