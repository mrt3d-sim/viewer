import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { JOURNEYS } from '../crowd/journeys';
import { PAVEMENT, ROW, rowAt, walkOf } from '../crowd/walk';
import { ENTRANCE_PEOPLE, facilityRect, grow, inRect, WELLS } from '../scene/layout';
import { forecourtTrees, heightAt } from './forecourts';
import { SHELTER_SIGN } from './furniture';
import { guideStrip } from './guideStrip';
import { bagAt, BIN, BINS, litter, litterPlaces, plasticBag } from './litter';
import street from './street.json';
import { HOLES } from './surfaces';
import { busLaneAt, CROSSING, groundAt, kerbAt, PAVEMENT_Y, STOPS, WALKS } from './thamrin';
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
    const wrong = places.filter(({ kind, at: [x, , z] }) => {
      // Loose stones lie round the hole they broke out of, also in a lane.
      if (kind === 'stone') return !HOLES.some((hole) => Math.hypot(hole.x - x, hole.z - z) < 2.5 * hole.r) || guideStrip().some((r) => inRect(r, x, z));
      const side = z < 0 ? -1 : 1;
      const crossing = Math.abs(x - CROSSING.x) < CROSSING.half && Math.abs(z) < Math.abs(kerbAt(side, x));
      const lanes = side * z > Math.abs(busLaneAt(side, x)) + 1.5 && side * z < Math.abs(kerbAt(side, x)) - 1.6;
      const stair = [...WELLS, facilityRect('LFT-2'), facilityRect('LFT-3')].some((r) => inRect(r, x, z));
      return crossing || lanes || stair || z < WALKS[0] || z > WALKS[1] || guideStrip().some((r) => inRect(r, x, z));
    });
    expect(wrong).toEqual([]);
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
    // Under the trees before the houses too, where some of it lies on lawns and some on raised paving.
    const more = litterPlaces(forecourtTrees(false));
    expect(more.length).toBeGreaterThan(places.length + 300);
    for (const { at: [x, y, z] } of more) expect(y).toBe(heightAt(x, z));
  });

  it('has the same shapes on every visit, and a phone has half of it', () => {
    const [all, again, half] = [litter(false), litter(false), litter(true)].map((s) => s.geometry());
    expect(again!.attributes['position']!.array).toEqual(all!.attributes['position']!.array);
    expect(half!.index!.count / all!.index!.count).toBeGreaterThan(0.4);
    expect(half!.index!.count / all!.index!.count).toBeLessThan(0.6);
  });
});

it('street bins stand on the pavement, clear of the strips, of people, trees and lamps', () => {
  const posts: [number, number][] = [];
  for (const [list, size] of [[street.trees, 2], [street.palms, 2], [street.lanterns, 2], [street.lamps, 3]] as const) for (let i = 0; i < list.length; i += size) posts.push([list[i]! / 10, list[i + 1]! / 10]);
  for (const { x, z, turn } of BINS) {
    const at = `${x} ${z}`;
    for (const d of [-BIN.half[1], BIN.half[1]]) expect(groundAt(x + d, z), at).toBe(PAVEMENT_Y);
    expect(guideStrip().some((r) => inRect(grow(r, 0.55 + BIN.half[0]), x, z)), at).toBe(false);
    for (const { position } of ENTRANCE_PEOPLE) expect(Math.hypot(position[0] - x, position[2] - z), at).toBeGreaterThan(1);
    for (const [px, pz] of posts) expect(Math.hypot(px - x, pz - z), at).toBeGreaterThan(0.9);
    const [ahead, beside] = turn % 180 ? [BIN.half[1], BIN.half[0]] : BIN.half;
    // The post of the sign of a stop; the one in the east stands turned round.
    for (const stop of STOPS) {
      const [along, out] = [SHELTER_SIGN.x, SHELTER_SIGN.z].map(([a, b]) => -Math.sign(stop.z) * ((a + b) / 2)) as [number, number];
      expect(Math.abs(stop.x + along - x) > ahead + 0.3 || Math.abs(stop.z + out - z) > beside + 0.3, at).toBe(true);
    }
  }
});

it('the plastic bag never flies through the legs of those who walk along the pavement', () => {
  const [place, foot] = [new Matrix4(), new Matrix4()];
  const round = Array.from({ length: GUSTS_S * 2 }, (_, i) => (bagAt(i / 2, place, foot), new Vector3().setFromMatrixPosition(foot)));
  const [row, at] = [new Float32Array(ROW), new Vector3()];
  let nearest = Infinity;
  for (const { way } of Object.values(JOURNEYS)) {
    const walk = walkOf(way);
    for (let s = 0; s < walk.takes; s += 0.2) {
      at.fromArray(rowAt(walk, s, row));
      if (at.y > PAVEMENT - 0.5) for (const bag of round) nearest = Math.min(nearest, Math.hypot(bag.x - at.x, bag.z - at.z));
    }
  }
  expect(nearest).toBeGreaterThan(0.5);
  expect(nearest, 'but where one sees it').toBeLessThan(2);
});

it('the plastic bag lies still in a lull, goes on with a gust, never jumps, and keeps off the strip, the rack and the hedge', () => {
  const [place, foot] = [new Matrix4(), new Matrix4()];
  const [now, last] = [new Vector3(), new Vector3()];
  const { position } = plasticBag().geometry().attributes;
  const corner = new Vector3();
  const lowest = (): number => Math.min(...Array.from({ length: position!.count }, (_, i) => corner.fromBufferAttribute(position!, i).applyMatrix4(place).y));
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
      expect(lowest() - now.y, 'lies flat on the ground').toBeGreaterThan(-0.005);
      expect(lowest() - now.y, 'lies flat on the ground').toBeLessThan(0.02);
    } else moving++;
    expect(lowest() - now.y, `in the ground at ${t}`).toBeGreaterThan(-0.01);
    expect(now.z).toBeGreaterThan(WALKS[0] + 0.3);
    expect(now.z).toBeLessThan(-24.6);
    expect(guideStrip().some((r) => inRect(r, now.x, now.z))).toBe(false);
    last.copy(now);
  }
  expect(still).toBeGreaterThan(moving);
  expect(moving * 0.05, 'seconds').toBeGreaterThan(10);
});
