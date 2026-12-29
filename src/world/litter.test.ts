import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ENTRANCE_PEOPLE, facilityRect, grow, inRect, WELLS } from '../scene/layout';
import { guideStrip } from './guideStrip';
import { bagAt, BIN, BINS, litterPlaces } from './litter';
import street from './street.json';
import { busLaneAt, CROSSING, groundAt, kerbAt, PAVEMENT_Y, WALKS } from './thamrin';
import { GUSTS_S } from './wind';

describe('litter', () => {
  const places = litterPlaces();

  it('there is a little of everything, the same on every visit', () => {
    const of = (kind: string): number => places.filter((p) => p.kind === kind).length;
    expect(places.length).toBeGreaterThan(300);
    expect(places.length, 'an ordinary street, not a dump').toBeLessThan(800);
    for (const kind of ['leaf', 'paper', 'wrapper', 'ball', 'cup', 'bottle', 'end', 'stone']) expect(of(kind), kind).toBeGreaterThan(0);
    expect(of('leaf')).toBeGreaterThan(places.length / 2);
    expect(litterPlaces()).toEqual(places);
  });

  it('none lies on a strip for blind people, on the crossing, in a stair or lift of the station, or where wheels roll', () => {
    const wrong = places.filter(({ at: [x, , z] }) => {
      const side = z < 0 ? -1 : 1;
      const crossing = Math.abs(x - CROSSING.x) < CROSSING.half && Math.abs(z) < Math.abs(kerbAt(side, x));
      const lanes = side * z > Math.abs(busLaneAt(side, x)) + 1.5 && side * z < Math.abs(kerbAt(side, x)) - 1.6;
      const stair = [...WELLS, facilityRect('LFT-2'), facilityRect('LFT-3')].some((r) => inRect(r, x, z));
      return crossing || lanes || stair || z < WALKS[0] || z > WALKS[1] || guideStrip().some((r) => inRect(r, x, z));
    });
    // The loose stones round the hole in the lane lie where they broke off.
    expect(wrong.filter(({ kind }) => kind !== 'stone')).toEqual([]);
  });

  it('a few leaves lie under every tree on the pavement, and no more than a few', () => {
    const trees = [[-97, -20.6], [-80, -20.6], [2.6, -24.2]] as const;
    const more = litterPlaces(trees).filter(({ kind }) => kind === 'leaf');
    for (const [x, z] of trees) {
      const under = more.filter(({ at }) => Math.hypot(at[0] - x, at[2] - z) < 2.7).length;
      expect(under).toBeGreaterThan(3);
      expect(under).toBeLessThan(14);
    }
  });

  it('lies on the ground', () => {
    for (const { at: [x, y, z] } of places) expect(y).toBe(groundAt(x, z));
  });
});

it('street bins stand on the pavement, clear of the strips, of people, trees and lamps', () => {
  const posts: [number, number][] = [];
  for (const [list, size] of [[street.trees, 2], [street.palms, 2], [street.lanterns, 2], [street.lamps, 3]] as const) for (let i = 0; i < list.length; i += size) posts.push([list[i]! / 10, list[i + 1]! / 10]);
  for (const { x, z } of BINS) {
    const at = `${x} ${z}`;
    for (const d of [-BIN.half[1], BIN.half[1]]) expect(groundAt(x + d, z), at).toBe(PAVEMENT_Y);
    expect(guideStrip().some((r) => inRect(grow(r, 0.55 + BIN.half[0]), x, z)), at).toBe(false);
    for (const { position } of ENTRANCE_PEOPLE) expect(Math.hypot(position[0] - x, position[2] - z), at).toBeGreaterThan(1);
    for (const [px, pz] of posts) expect(Math.hypot(px - x, pz - z), at).toBeGreaterThan(0.9);
  }
});

it('the plastic bag lies still in a lull, goes on with a gust, never jumps, and keeps off the strip, the rack and the hedge', () => {
  const [place, foot] = [new Matrix4(), new Matrix4()];
  const [now, last] = [new Vector3(), new Vector3()];
  let [still, moving] = [0, 0];
  bagAt(0, place, foot);
  last.setFromMatrixPosition(foot);
  for (let t = 0.05; t <= GUSTS_S + 1; t += 0.05) {
    const up = bagAt(t, place, foot);
    now.setFromMatrixPosition(foot);
    const metres = now.distanceTo(last);
    expect(metres, `at ${t}`).toBeLessThan(0.2);
    if (metres < 1e-6) {
      still++;
      expect(up).toBeLessThan(0.005);
    } else moving++;
    expect(now.z).toBeGreaterThan(WALKS[0] + 0.3);
    expect(now.z).toBeLessThan(-24.6);
    expect(guideStrip().some((r) => inRect(r, now.x, now.z))).toBe(false);
    last.copy(now);
  }
  expect(still).toBeGreaterThan(moving);
  expect(moving * 0.05, 'seconds').toBeGreaterThan(10);
});
