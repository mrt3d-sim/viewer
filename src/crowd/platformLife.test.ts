import { describe, expect, it } from 'vitest';
import { outOfService } from '../alerts/outages';
import { presetPose, PRESETS, type PresetId } from '../camera/presets';
import type { FacilityId, Snapshot } from '../contracts/types';
import { Obstacles } from '../obstacles/obstacles';
import { stationObstacles } from '../obstacles/stationObstacles';
import { trainObstacles } from '../obstacles/trainObstacles';
import { facilityRect, inRect, PLATFORM_EDGE, PSD_BAYS, type Track } from '../scene/layout';
import { seconds } from '../state/simTime';
import { createStationStore } from '../state/store';
import { trainDoorsOpen } from '../trains/doors';
import { readFixture } from '../trains/fixture';
import { trainCentreX } from '../trains/trackMath';
import type { P3 } from '../world/solid';
import { crowdMarkerCount, platformCrowd } from './crowdMath';
import { hiddenFrom, PlatformLife, TOP, type Goer, type PlatformNow } from './platformLife';
import { flightOf, PACE, ROW, ROW_S } from './walk';

const TRACKS = [1, 2] as const;
const [one, two] = [platformCrowd(1), platformCrowd(2)];
const slots = { 1: one.slots, 2: two.slots };
const made = (): PlatformLife => {
  const life = new PlatformLife(slots, { 1: one.look, 2: two.look });
  life.prepare(Infinity);
  return life;
};
/** All of the station and a train at each platform, and every door open. */
const solid = new Obstacles([...stationObstacles(), ...TRACKS.flatMap(trainObstacles)]);
for (const track of TRACKS) for (const name of [`TRAIN-${track}`, ...Array.from({ length: PSD_BAYS }, (_, n) => `PSD-${track} ${n}`)]) solid.open.add(name);

interface Somebody {
  at: P3;
  walks: boolean;
}
const placeOf = (track: Track, place: number): P3 => [slots[track][place * 2]!, 0, slots[track][place * 2 + 1]!];
const rowsOf = ({ walk }: Goer): number => walk.rows.length / ROW - 1;
const rowOf = ({ walk: { rows } }: Goer, k: number): P3 => [rows[k * ROW]!, rows[k * ROW + 1]!, rows[k * ROW + 2]!];
/** Everybody at a row of the clock: who waits, who is under way and who stands in a train. */
const everybody = ({ sides, going }: PlatformLife, n: number): Somebody[] => [
  ...TRACKS.flatMap((track) => sides[track].stands.map((place): Somebody => ({ at: placeOf(track, place), walks: false }))),
  ...going.flatMap((goer): Somebody[] => {
    const [k, last] = [n - goer.start, rowsOf(goer)];
    if ((k < 0 && !goer.stood) || (k > last && !goer.waits && !goer.rides)) return [];
    return [{ at: rowOf(goer, Math.min(last, Math.max(0, k))), walks: k > 0 && k < last }];
  }),
];
const EYE = presetPose('platform', false).eye;
/** Of all views that stand on the platform. */
const EYES = (Object.keys(PRESETS) as PresetId[]).flatMap((id) => [false, true].map((portrait) => presetPose(id, portrait).eye)).filter(([, y, z]) => y < 3 && Math.abs(z) < PLATFORM_EDGE);
/** Whether one sees somebody who is there: something of his body, which is as wide as it is. */
const sees = (eye: P3, [x, y, z]: P3): boolean => [-0.2, 0, 0.2].some((aside) => [0.3, 1, 1.7].some((high) => solid.reach(eye, [x, y + high, z + aside], 0.02) > 0.999));
const nowOf = (over: Partial<PlatformNow> = {}): PlatformNow => ({ counts: { 1: 0, 2: 0 }, trains: { 1: null, 2: null }, out: new Set(), every: Infinity, eye: EYE, top: Infinity, ...over });

/** What the trains do in a message: a train is there from its first one on, and its doors are open two seconds after the message says so. */
function trainsOf({ trains }: Snapshot, opened: Map<string, number>, second: number): PlatformNow['trains'] {
  const at = (track: Track): PlatformNow['trains'][Track] => {
    const [train] = trains.filter((one) => one.track === track).sort((a, b) => Math.abs(trainCentreX(a.position_m)) - Math.abs(trainCentreX(b.position_m)));
    if (!train) return null;
    if (!trainDoorsOpen(train.state)) opened.delete(train.id);
    else if (!opened.has(train.id)) opened.set(train.id, second);
    return { id: train.id, open: second - (opened.get(train.id) ?? Infinity) > 2, off: train.state === 'doors_open', load: train.state === 'boarding' ? 0 : train.load };
  };
  return { 1: at(1), 2: at(2) };
}

// The last number: so many wait for a train when it comes. In the morning nobody does.
describe.each([
  ['bhi-weekday-am-peak', '07:01:00', 180, 0],
  // The fullest trains of the recordings: 131 and 120 of them get off, each within a minute.
  ['bhi-weekday-am-peak', '07:36:00', 240, 0],
  ['bhi-weekday-pm-1630', '16:28:30', 60, 2],
  ['bhi-sunday-car-free', '06:55:00', 35, 18],
])('ten minutes of %s from %s on', (recording, from, many, waited) => {
  const store = createStationStore();
  const life = made();
  const opened = new Map<string, number>();
  const out = new Set<FacilityId>();
  /** What somebody would see who looks closely at every fifth of a second. */
  const wrong = new Map<string, number>();
  const note = (what: string): void => void wrong.set(what, (wrong.get(what) ?? 0) + 1);
  let [second, onTheWay, boarded, camedown, gotOff, wentUp, along, more, less] = [-1, 0, 0, 0, 0, 0, 0, 0, 0];
  let before: Record<Track, number> | undefined;
  const late: Record<Track, number> = { 1: 0, 2: 0 };
  let [lately, inside, stay] = [0, 0, 0];
  const begins = seconds(from);
  const met = new Set<Goer>();
  const beside = facilityRect('ESC-P2');

  for (const message of readFixture(recording)) {
    store.receive(message);
    const snapshot = store.getState().station?.snapshot;
    if (!snapshot || snapshot.sim_time < from || (message.type !== 'snapshot' && message.type !== 'delta')) continue;
    // Every few seconds one of them says a second again.
    if (seconds(snapshot.sim_time) - begins === second) continue;
    second = seconds(snapshot.sim_time) - begins;
    if (second > 600) break;
    const counts = { 1: 0, 2: 0 };
    for (const platform of snapshot.platforms) counts[platform.track as Track] = crowdMarkerCount(platform);
    if (!before) life.reset({ 1: Array.from({ length: counts[1] }, (_, i) => i), 2: Array.from({ length: counts[2] }, (_, i) => i) });
    for (const track of TRACKS) {
      more += Math.max(0, counts[track] - (before ?? counts)[track]);
      less += Math.max(0, (before ?? counts)[track] - counts[track]);
    }
    before = counts;
    const trains = trainsOf(snapshot, opened, second);
    const now = nowOf({ counts, trains, out: outOfService(snapshot), every: 12 });
    for (const id of now.out) out.add(id);
    for (let frame = 0; frame < 30; frame++) {
      life.update(1000 + second + frame / 30, now);
      const called = life.going.filter(({ waits, rides }) => waits && rides).length;
      inside = Math.max(inside, called);
      stay += called / 30;
      if (frame % 6) continue;
      const n = Math.round((1000 + second + frame / 30) / ROW_S);
      const all = everybody(life, n);
      const walking = all.filter(({ walks }) => walks);
      onTheWay = Math.max(onTheWay, walking.length);
      for (const { at: [x, y, z] } of walking) {
        const floor = solid.ground(x, z, y + 0.1);
        const hit = solid.inTheWay(x, Math.max(floor, y - 0.25), z);
        if (hit) note(`somebody in ${hit.name}`);
        if (y < 1 && EYES.some((eye) => Math.hypot(x - eye[0], z - eye[2]) < 0.99)) note(`somebody at ${x.toFixed(2)} ${z.toFixed(2)} before the eye ${EYES.find((eye) => Math.hypot(x - eye[0], z - eye[2]) < 0.99)}`);
        if (Math.abs(z) > PLATFORM_EDGE - 0.4 && Math.abs(z) < PLATFORM_EDGE + 0.3 && !trains[z < 0 ? 1 : 2]?.open) note('somebody in a door that is not open');
      }
      for (const a of walking) {
        for (const b of all) {
          const far = Math.hypot(a.at[0] - b.at[0], a.at[2] - b.at[2]);
          if (a === b || Math.abs(a.at[1] - b.at[1]) > 1.9 || far >= (b.walks ? 0.59 : 0.45)) continue;
          note(b.walks ? 'two who walk too near' : 'too near to somebody who stands');
        }
      }
      for (const goer of life.going) {
        if (met.has(goer)) continue;
        met.add(goer);
        const [first, last] = [rowOf(goer, 0), rowOf(goer, rowsOf(goer))];
        const inTrain = Math.abs(first[2]) > PLATFORM_EDGE;
        if (goer.rides) boarded += goer.who.other ? 0 : 1;
        else if (goer.off) gotOff++;
        else if (goer.waits) camedown++;
        else if (!goer.stood) along++;
        else wentUp++;
        if (goer.waits && !goer.off && trains[goer.waits.track]?.off) note('somebody comes down a stair while a train lets people off');
        if (goer.off && !goer.rides && goer.walk.takes > Math.hypot(first[0] - last[0], first[2] - last[2]) / PACE + 8) note('somebody walks a long way round');
        // Nobody comes or goes on the floor.
        if (!goer.stood && !inTrain && first[1] < 0.8) note(`somebody appears at ${first.map((v) => v.toFixed(1)).join(' ')}`);
        if (!goer.waits && !goer.rides && last[1] < 7) note(`somebody vanishes at ${last.map((v) => v.toFixed(1)).join(' ')}`);
        if (!goer.stood && sees(EYE, first)) note('somebody appears where one sees him');
        if (now.out.has('ESC-P2') && !goer.waits && inRect(beside, last[0], last[2])) note('somebody takes an escalator that stands');
      }
    }
    // One who walks through a narrow place may be in the way of somebody who has not come yet, or does not get away.
    for (const track of TRACKS) {
      late[track] = life.waiting(track) === counts[track] ? 0 : late[track] + 1;
      if (late[track]) lately++;
      if (late[track] > 9) note('a wrong number nine seconds after the message');
    }
  }

  it('so many wait as the message says, and nobody comes or goes where one sees it', () => {
    expect(second).toBeGreaterThan(600);
    expect([...wrong]).toEqual([]);
    expect(life.faded).toBe(0);
    expect(lately, 'seconds with a number that is not right yet').toBeLessThan(6);
    expect(inside, 'so many count already and are still in the train').toBeLessThan(10);
    expect(stay / gotOff, 'seconds until one of them sets out').toBeLessThan(1);
  });

  it('all of it happens: they get off, stand there and go up, who has waited gets on, and some walk along', () => {
    expect(more).toBeGreaterThan(many);
    expect(less).toBeGreaterThan(many);
    // Some have not come yet in the last second.
    expect(gotOff + camedown).toBeGreaterThan(more - 3);
    expect(gotOff).toBeGreaterThan(more - 10);
    expect(boarded).toBe(waited);
    expect(boarded + wentUp).toBeGreaterThan(less - 3);
    expect(along).toBeGreaterThan(20);
    expect(onTheWay).toBeGreaterThan(25);
    if (recording.endsWith('1630')) expect(out, 'an escalator stands meanwhile').toContain('ESC-P2');
  });
});

it('from no place on the platform one sees somebody begin on a stair, unless he comes from its very top', () => {
  const plain: string[] = [];
  let places = 0;
  for (const [group, id, lanes] of [[0, 'STR-P1', [-0.45, 0.45]], [1, 'STR-P2', [-0.45, 0.45]], [2, 'STR-P3', [1.25, 0.55]]] as const) {
    const flight = flightOf(id);
    const { foot: [footX, , footZ], way: [ux], long, rise } = flight;
    for (let x = footX - 12; x <= footX + 12; x += 0.75) {
      for (let z = -4.4; z <= 4.4; z += 0.55) {
        const eye: P3 = [x, 1.65, z];
        const high = hiddenFrom(eye, group, flight);
        if (high === TOP || solid.inTheWay(x, 0, z, { r: 0.05, tall: 1.7 })) continue;
        places++;
        for (const left of lanes) if (sees(eye, [footX + (ux * long * high) / rise, high, footZ - ux * left])) plain.push(`${id} from ${x.toFixed(1)} ${z.toFixed(1)}: at ${high.toFixed(1)}`);
      }
    }
  }
  expect(places).toBeGreaterThan(800);
  expect(plain).toEqual([]);
});

describe('who comes and who goes', () => {
  const life = made();
  let t = 5000;
  /** So many seconds with these people, trains and outages; everybody who sets out meanwhile. */
  const play = (seconds: number, over: Partial<PlatformNow>): Set<Goer> => {
    const met = new Set<Goer>();
    for (const until = t + seconds; t < until; t += 0.05) {
      life.update(t, nowOf(over));
      for (const goer of life.going) met.add(goer);
    }
    return met;
  };
  const first = (many: number): number[] => Array.from({ length: many }, (_, i) => i);
  /** Where somebody's way ends: at the top of a flight, or on a track. */
  const endsAt = (goer: Goer): string => {
    const [x, y, z] = rowOf(goer, rowsOf(goer));
    if (y > 7) return (['ESC-P1', 'ESC-P2', 'STR-P1', 'STR-P2', 'STR-P3'] as const).find((id) => inRect(facilityRect(id), x, z)) ?? `nowhere: ${x} ${z}`;
    return Math.abs(z) > PLATFORM_EDGE ? 'train' : goer.waits ? 'place' : `nowhere: ${x} ${z}`;
  };
  const ends = (goers: Iterable<Goer>): string[] => [...new Set([...goers].map(endsAt))].sort();
  const shut = { 1: { id: 'A', open: false, off: false, load: 0.02 }, 2: null };
  /** People get off; and it takes people. */
  const off = { 1: { id: 'A', open: true, off: true, load: 0.02 }, 2: null };
  const open = { 1: { id: 'A', open: true, off: false, load: 0 }, 2: null };

  it.each<[string, Partial<PlatformNow>, string[]]>([
    ['no train is there', {}, ['ESC-P1', 'ESC-P2', 'STR-P3']],
    ['its doors are shut, and one escalator stands', { trains: shut, out: new Set<FacilityId>(['ESC-P2']) }, ['ESC-P1', 'STR-P3']],
    ['no escalator runs', { out: new Set<FacilityId>(['ESC-P1', 'ESC-P2']) }, ['STR-P3']],
    ['its doors stand open', { trains: open }, ['train']],
  ])('whoever goes takes what is open: %s', (_, now, expected) => {
    life.reset({ 1: first(40), 2: [] });
    life.faded = 0;
    const gone = [...play(12, { counts: { 1: 24, 2: 0 }, ...now })].filter(({ who }) => !who.other);
    expect(gone).toHaveLength(16);
    expect(ends(gone)).toEqual(expected);
    expect(life.faded).toBe(0);
    expect(life.waiting(1)).toBe(24);
  });

  it('nobody comes down a stair that is out of service, and with none left they come softly', () => {
    const startsAt = (goer: Goer): string => {
      const [x, y, z] = rowOf(goer, 0);
      return goer.fades ? 'softly' : y < 0.8 ? 'the floor' : (['STR-P1', 'STR-P2', 'STR-P3'] as const).find((id) => inRect(facilityRect(id), x, z)) ?? `nowhere: ${x} ${z}`;
    };
    for (const [out, expected] of [[[], ['STR-P1', 'STR-P2', 'STR-P3']], [['STR-P1'], ['STR-P2', 'STR-P3']], [['STR-P1', 'STR-P2', 'STR-P3'], ['softly']]] as const) {
      life.reset({ 1: first(10), 2: [] });
      const some = { counts: { 1: 50, 2: 0 }, out: new Set<FacilityId>(out) };
      const came = [...play(30, some)];
      expect(life.waiting(1)).toBe(50);
      expect([...new Set(came.filter(({ who }) => !who.other).map(startsAt))].sort()).toEqual(expected);
      life.reset({ 1: first(10), 2: [] });
      const others = [...play(60, { counts: { 1: 10, 2: 0 }, out: some.out, every: 1 })];
      expect([...new Set(others.map(startsAt))].sort()).toEqual(expected.filter((way) => way !== 'softly'));
    }
  });

  it('while a train lets people off the new ones come out of it and stand before a stair; then who has waited gets on, and they go up', () => {
    for (const [out, expected] of [[[], ['ESC-P1', 'ESC-P2', 'STR-P1', 'STR-P2', 'STR-P3']], [['ESC-P1', 'STR-P2'], ['ESC-P2', 'STR-P1', 'STR-P3']]] as const) {
      /** From one number evenly to another one, two more or two less a second. */
      const change = (from: number, to: number, trains: PlatformNow['trains']): Goer[] => {
        const met = new Set<Goer>();
        for (let many = from; many !== to; ) {
          many += Math.sign(to - from);
          for (const goer of play(0.5, { counts: { 1: many, 2: 0 }, trains, out: new Set<FacilityId>(out) })) met.add(goer);
          expect(life.waiting(1)).toBe(many);
        }
        return [...met];
      };
      life.reset({ 1: first(10), 2: [] });
      life.faded = 0;
      expect(play(1, { counts: { 1: 10, 2: 0 }, trains: shut }).size, 'so many stand at its doors').toBe(43);
      const came = change(10, 70, off).filter(({ rides }) => !rides);
      expect(came.every((goer) => Math.abs(rowOf(goer, 0)[2]) > PLATFORM_EDGE)).toBe(true);
      expect(ends(came)).toEqual(['place']);
      play(40, { counts: { 1: 70, 2: 0 }, trains: off });
      expect(life.going.filter((goer) => goer.off === 'stands')).toHaveLength(60);
      expect(life.sides[1].stands).toEqual(first(10));

      expect(ends(change(70, 60, open))).toEqual(['place', 'train']);
      expect(life.sides[1].stands).toEqual([]);
      expect(ends(change(60, 0, open).filter(({ waits, rides }) => !waits && !rides))).toEqual(expected);
      expect(life.faded).toBe(0);
      expect(life.going.some(({ rides }) => rides)).toBe(true);
      play(0.2, {});
      expect(life.going.filter(({ rides }) => rides), 'all in it leave with it').toEqual([]);
    }
    life.reset({ 1: first(10), 2: [] });
    expect(play(1, { counts: { 1: 10, 2: 0 }, trains: open }).size, 'nobody saw this train come').toBe(0);
  });

  it('who has come with the train and stays in it leaves room for all who have waited', () => {
    for (const load of [0.02, 0.03, 0.05, 0.3]) {
      const train = { id: 'A', open: true, off: true, load };
      life.reset({ 1: first(60), 2: [] });
      life.faded = 0;
      play(3, { counts: { 1: 60, 2: 0 }, trains: { 1: train, 2: null } });
      for (let many = 59; many >= 0; many--) {
        play(0.5, { counts: { 1: many, 2: 0 }, trains: { 1: { ...train, off: false }, 2: null } });
        expect(life.waiting(1), `with a load of ${load}`).toBe(many);
      }
      expect(life.going.filter(({ who, rides }) => rides && !who.other)).toHaveLength(60);
      expect(life.faded).toBe(0);
    }
  });

  it('after a jump in time so many of those who stand there get on as have waited, and the others go up', () => {
    life.reset({ 1: first(40), 2: [] }, { 1: 30, 2: 0 });
    const gone = [...play(20, { counts: { 1: 20, 2: 0 }, trains: open })];
    expect(gone.filter(({ rides }) => rides)).toHaveLength(10);
    expect(ends(gone.filter(({ rides }) => !rides))).toEqual(['ESC-P1', 'ESC-P2']);
    expect(life.waiting(1)).toBe(20);
  });

  it('nobody goes on through a door that shuts', () => {
    life.reset({ 1: first(60), 2: [] });
    play(2.5, { counts: { 1: 30, 2: 0 }, trains: open });
    const n = Math.ceil(t / ROW_S);
    const before = life.going.filter((goer) => Math.abs(rowOf(goer, Math.min(rowsOf(goer), Math.max(0, n - goer.start)))[2]) < PLATFORM_EDGE);
    expect(before.length).toBeGreaterThan(5);
    life.faded = 0;
    play(0.05, { counts: { 1: 30, 2: 0 }, trains: shut });
    expect(life.faded).toBe(before.length);
    expect(life.going.filter(({ fades }) => fades === -1)).toHaveLength(before.length);
    play(1, { counts: { 1: 30, 2: 0 }, trains: shut });
    expect(life.going.every(({ rides }) => rides)).toBe(true);
  });

  it('when the number falls before the new ones are there, so many of them go on as soon as they are', () => {
    life.reset({ 1: [], 2: [] });
    play(4, { counts: { 1: 12, 2: 0 } });
    expect(life.sides[1].stands).toEqual([]);
    play(3, { counts: { 1: 3, 2: 0 } });
    expect(life.waiting(1)).toBe(3);
    play(90, { counts: { 1: 3, 2: 0 } });
    expect(life.sides[1].stands).toHaveLength(3);
    expect(life.waiting(1)).toBe(3);
  });
});
