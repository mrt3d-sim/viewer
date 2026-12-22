import { Vector2 } from 'three';
import { describe, expect, it } from 'vitest';
import { dprFor, drawAtMost, settlingFactor, START_FACTOR } from './adaptiveDpr';

describe('dprFor (NFR-01, decision 78)', () => {
  it('starts at 1.5', () => {
    expect(dprFor(START_FACTOR)).toBe(1.5);
  });

  it('maps the monitor factor onto 1–2 in 0.1 steps', () => {
    expect([0, 0.333, 1].map(dprFor)).toEqual([1, 1.3, 2]);
  });

  it('clamps factors outside 0–1', () => {
    expect([-0.2, 1.4].map(dprFor)).toEqual([1, 2]);
  });
});

describe('drawAtMost (decision 532)', () => {
  const renderer = (canvasDpr: number) => ({ getPixelRatio: () => canvasDpr, getSize: (v: Vector2) => v.set(1001, 700), getDrawingBufferSize: (v: Vector2) => v });

  it('tells the composer the resolution of the picture, not that of the canvas', () => {
    const gl = renderer(2);
    let dpr = 1.5;
    drawAtMost(gl, () => dpr);
    expect(gl.getPixelRatio()).toBe(1.5);
    expect(gl.getDrawingBufferSize(new Vector2()).toArray()).toEqual([1501, 1050]);
    dpr = 1;
    expect(gl.getPixelRatio()).toBe(1);
    expect(gl.getDrawingBufferSize(new Vector2()).toArray()).toEqual([1001, 700]);
  });

  it('never goes over the canvas', () => {
    const gl = renderer(1);
    drawAtMost(gl, () => 1.5);
    expect(gl.getPixelRatio()).toBe(1);
  });
});

describe('settlingFactor (decision 78)', () => {
  it('follows the monitor while the frame rate only climbs', () => {
    const settle = settlingFactor(3);
    for (const factor of [0.6, 0.7, 0.8, 0.9, 1, 1, 1]) expect(settle(1, factor)).toBe(factor);
  });

  it('stays at 0 from the third change of direction', () => {
    const settle = settlingFactor(3);
    expect([settle(1, 0.6), settle(-1, 0.5), settle(1, 0.6), settle(1, 0.7)]).toEqual([0.6, 0.5, 0.6, 0.7]);
    expect([settle(-1, 0.6), settle(1, 0.7), settle(1, 0.8)]).toEqual([0, 0, 0]);
  });
});
