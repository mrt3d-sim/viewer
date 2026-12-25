import { afterEach, expect, it, vi } from 'vitest';
import { presetPose } from '../camera/presets';
import { viewOf } from './flyTo';

afterEach(() => vi.unstubAllGlobals());

it.each([
  { width: 390, height: 844, portrait: true },
  { width: 1280, height: 800, portrait: false },
])('flies to the pose for a window of $width x $height, from an alert and from the panel', ({ width, height, portrait }) => {
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', height);
  const from = presetPose('overview', portrait);
  expect(viewOf({ kind: 'facility', id: 'ESC-P2' }, from)).toEqual({ id: 'incident', pose: presetPose('incident', portrait) });
  expect(viewOf({ kind: 'platform', track: 1 }, from)).toEqual({ id: 'platform', pose: presetPose('platform', portrait) });
});
