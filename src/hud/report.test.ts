import { describe, expect, it } from 'vitest';
import type { CameraPose } from '../camera/presets';
import { reportUrl, type ReportedView } from './report';

/** `FeedbackView` in ../platform/contracts/cms/openapi.yaml. */
const PATTERN = {
  floor: /^[a-z0-9-]{1,20}$/,
  camera: /^-?[0-9]{1,4}(\.[0-9]{1,2})?(,-?[0-9]{1,4}(\.[0-9]{1,2})?){5}$/,
  sim_time: /^[0-9]{1,10}$/,
  version: /^[A-Za-z0-9.-]{1,40}$/,
};
const CONFIG = { webUrl: 'https://sim.example.org', version: 'a5b3975' };
const POSE: CameraPose = { eye: [-246, 20.5, -16.004], target: [-232.129, 1e-7, -0.001] };
const SNAPSHOT = { sim_time: '07:06:00', emitted_at: '2026-12-24T00:06:00.482Z' };

const open = (view: Partial<ReportedView> = {}, lang: 'id' | 'en' = 'id') =>
  new URL(reportUrl(CONFIG, 'dark', lang, { floor: 'platform', pose: POSE, snapshot: SNAPSHOT, ...view }));

describe('the address of "Laporkan tampilan ini"', () => {
  it('is the form in the language of the page, with what is on screen', () => {
    const url = open();
    expect(url.origin + url.pathname).toBe('https://sim.example.org/masukan/');
    expect(open({}, 'en').pathname).toBe('/en/feedback/');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      theme: 'dark',
      lang: 'id',
      kind: 'looks_wrong',
      app: 'viewer',
      floor: 'platform',
      camera: '-246,20.5,-16,-232.13,0,0',
      sim_time: '1798070760',
      version: 'a5b3975',
    });
    for (const [name, pattern] of Object.entries(PATTERN)) expect(url.searchParams.get(name), name).toMatch(pattern);
  });

  it.each([
    ['a clock a moment behind midnight', '23:59:59', '2026-12-24T17:00:00.300Z', '2026-12-24T16:59:59Z'],
    ['midnight', '00:00:00', '2026-12-24T17:00:00.300Z', '2026-12-24T17:00:00Z'],
    ['a demo of the evening, given in the morning', '18:30:00', '2026-12-24T02:00:00Z', '2026-12-24T11:30:00Z'],
  ])('the day is the nearest one: %s', (_name, sim_time, emitted_at, at) => {
    expect(Number(open({ snapshot: { sim_time, emitted_at } }).searchParams.get('sim_time'))).toBe(Date.parse(at) / 1000);
  });

  it('leaves out what is not known: no scene, no data yet', () => {
    const { searchParams } = open({ pose: null, snapshot: null });
    expect([...searchParams.keys()]).toEqual(['theme', 'lang', 'kind', 'app', 'floor', 'version']);
  });
});
