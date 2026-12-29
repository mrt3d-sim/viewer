import { describe, expect, it } from 'vitest';
import { BICYCLE, boarding, BOARD, CLIMB, cycle, cycling, DESCEND, GLIDE_M, kneeling, lookUp, MOTORCYCLE, POSE_SIZE, poseRow, riding, RUN, SHORT_STEPS, SKATE, skating, stepping, WALK, type Gait, type Joints, type Pose } from './gait';

/** The tallest figure of the station, and the smallest. */
const BODIES: [string, Joints][] = [
  ['tall', { hip: 0.88, knee: 0.44, shoulder: 1.33, elbow: 1.07 }],
  ['small', { hip: 0.78, knee: 0.42, shoulder: 1.22, elbow: 1 }],
];
const PHASES = Array.from({ length: 96 }, (_, i) => i / 96);
const LIMBS = [0, 1] as const;

/** Where a sole is, from the place under the middle of the body: ahead, and over the road. */
function sole({ hip, knee }: Joints, pose: Pose, side: 0 | 1): { ahead: number; up: number } {
  const [thigh, shin] = [pose.hip[side], pose.hip[side] - pose.knee[side]];
  return { ahead: (hip - knee) * Math.sin(thigh) + knee * Math.sin(shin), up: hip + pose.up - (hip - knee) * Math.cos(thigh) - knee * Math.cos(shin) };
}
/** Where a hand is; the arms hang on an upper body that leans round the hips. */
function hand({ hip, shoulder, elbow }: Joints, { shoulder: arms, elbow: elbows, lean, up }: Pose, side: 0 | 1): { ahead: number; up: number } {
  const [ahead, down] = [(shoulder - elbow) * Math.sin(arms[side]) + 0.24 * Math.sin(arms[side] + elbows[side]), (shoulder - elbow) * Math.cos(arms[side]) + 0.24 * Math.cos(arms[side] + elbows[side])];
  // As `bent` in `figures.ts` does it: first the arm, then the lean.
  const high = shoulder - hip - down;
  return { ahead: ahead * Math.cos(lean) + high * Math.sin(lean), up: hip + up + high * Math.cos(lean) - ahead * Math.sin(lean) };
}

describe.each(BODIES)('a %s one', (_, j) => {
  it.each<[string, Gait]>([['walks', WALK], ['walks in a long dress', SHORT_STEPS], ['runs', RUN]])('%s without sliding: a foot that stands stays where it is, and none goes into the road', (_, gait) => {
    for (const side of LIMBS) {
      const stood: number[] = [];
      for (const phase of PHASES) {
        const { ahead, up } = sole(j, stepping(j, gait, phase), side);
        expect(up, `${phase}`).toBeGreaterThan(-0.012);
        const own = (phase + side * 0.5) % 1;
        if (own < gait.stands) {
          expect(up, `${phase}`).toBeLessThan(0.02);
          stood.push(own * gait.stride + ahead);
        }
      }
      expect(stood.length).toBeGreaterThan(20);
      expect(Math.max(...stood) - Math.min(...stood)).toBeLessThan(0.02);
    }
  });

  it('who walks has a foot on the road all the time, who runs is in the air twice in each cycle', () => {
    const feet = (gait: Gait) => PHASES.map((phase) => LIMBS.filter((side) => sole(j, stepping(j, gait, phase), side).up < 0.02).length);
    expect(Math.min(...feet(WALK))).toBe(1);
    const air = feet(RUN).map((n) => n === 0);
    expect(air.filter((is, i) => is && !air.at(i - 1)).length).toBe(2);
  });

  it.each<[string, Gait]>([['up', CLIMB], ['down', DESCEND]])('goes %s a stair with each foot on its tread, and over the edges between them', (_, gait) => {
    const slope = gait.slope!;
    /** Over the line through the middles of the treads: so high is the stair, at so many metres from the middle of one. */
    const edge = (from: number): number => Math.round(from / 0.3) / 6 - (Math.abs(slope) * from);
    for (const side of LIMBS) {
      for (const phase of PHASES) {
        const { ahead, up } = sole(j, stepping(j, gait, phase), side);
        const own = (phase + side * 0.5) % 1;
        const over = up - slope * ahead;
        // From the tread it stands on, or has left: metres that the foot has gone.
        const gone = own * gait.stride + ahead - gait.ahead;
        if (own < gait.stands) {
          expect(Math.abs(gone), `${phase}`).toBeLessThan(0.02);
          expect(Math.abs(over), `${phase}`).toBeLessThan(0.02);
        } else expect(over, `${phase}`).toBeGreaterThan(edge(Math.sign(slope) * gone) - 0.012);
      }
    }
  });

  it('a cyclist has the feet on the pedals and the hands on the bars', () => {
    const { seat, crank, arm, bars } = BICYCLE;
    for (const phase of PHASES) {
      const pose = cycling(j, phase);
      for (const side of LIMBS) {
        const a = 2 * Math.PI * (phase + side * 0.5);
        const foot = sole(j, pose, side);
        expect([seat[0] + foot.ahead - crank[0] - arm * Math.sin(a), foot.up - crank[1] - arm * Math.cos(a)].map((d) => Math.abs(d) < 0.02), `${phase}`).toEqual([true, true]);
        const held = hand(j, pose, side);
        expect([seat[0] + held.ahead - bars[0], held.up - bars[1]].map((d) => Math.abs(d) < 0.12), `${phase}`).toEqual([true, true]);
      }
    }
  });

  it('a rider has the feet on the pegs and the hands on the bars', () => {
    const { pegs, bars } = MOTORCYCLE;
    const [foot, held] = [sole(j, riding(j), 0), hand(j, riding(j), 0)];
    expect(foot.ahead).toBeCloseTo(pegs[0]);
    expect(foot.up).toBeCloseTo(pegs[1]);
    expect(Math.hypot(held.ahead - bars[0], held.up - bars[1])).toBeLessThan(0.1);
  });

  it('on skates one leg carries at every moment, on a board one all the time', () => {
    for (const phase of PHASES) {
      expect(Math.min(...LIMBS.map((side) => Math.abs(sole(j, skating(j, phase), side).up - SKATE))), `${phase}`).toBeLessThan(0.015);
      expect(sole(j, boarding(j, phase), 0).up, `${phase}`).toBeCloseTo(BOARD);
      expect(sole(j, boarding(j, phase), 1).up, `${phase}`).toBeGreaterThan(-0.01);
    }
    expect(GLIDE_M).toBeGreaterThan(3);
  });

  it('who kneels has one foot and one knee on the road', () => {
    const pose = kneeling(j);
    expect(sole(j, pose, 0).up).toBeCloseTo(0);
    expect(j.hip + pose.up - (j.hip - j.knee) * Math.cos(pose.hip[1])).toBeCloseTo(0.05, 1);
  });
});

it('a frame reads its pose from a table: the same as the formula, and without a jump from one cycle to the next', () => {
  const [, j] = BODIES[0]!;
  const table = cycle((phase) => stepping(j, RUN, phase));
  const read = (phase: number): number[] => [...lookUp(table, phase, new Float32Array(POSE_SIZE))];
  for (const phase of [0, 0.123, 0.5, 0.77, 0.999]) {
    const real = poseRow(stepping(j, RUN, phase));
    read(phase).forEach((value, i) => expect(Math.abs(value - real[i]!), `${phase} ${i}`).toBeLessThan(0.05));
    expect(read(phase + 41)).toEqual(read(phase).map((v) => expect.closeTo(v, 4) as number));
  }
});
