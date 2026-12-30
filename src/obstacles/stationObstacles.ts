import type { StationFacilityId as FacilityId } from '../assets/facilityIds';
import { GROUND_Y } from '../scene/Ground';
import {
  AMBIENT_FOOTPRINT,
  AMBIENT_HEIGHT,
  AMBIENT_PROPS,
  BUS_ARMS,
  BUS_CABINET,
  BUS_GATES,
  BUS_RAIL,
  CONCOURSE_PUBLIC,
  CONCOURSE_Y,
  FACILITY_LAYOUT,
  facilityRect,
  facilityRise,
  footprint,
  gateCabinets,
  grow,
  HALL_COLUMNS,
  HALL_ROOMS,
  inRect,
  KIOSKS,
  OFFICE_COUNTERS,
  PAID_FENCE_Z,
  PASSAGES,
  PLATFORM_COLUMNS,
  PLATFORM_EDGE,
  PLATFORM_ENDS,
  PLATFORM_HEIGHT,
  PLATFORM_LENGTH,
  PLATFORM_Y,
  PSD_HEIGHT,
  PSD_Z,
  psdBayCentres,
  RAILING_HEIGHT,
  RAILING_OUT,
  SECURITY,
  SECURITY_CHECKS,
  SHOP,
  SHOPS,
  SIDE_EXIT,
  SORTED_BIN,
  SORTED_BINS,
  STAIR_GROUPS,
  STAIR_WALL_M,
  STREET_Y,
  VOIDS,
  WELLS,
  WIDE_GATES,
  type AmbientPropId,
  type GateId,
  type Pose,
  type Rect,
} from '../scene/layout';
import { PERSON, rectangle, type Height, type Obstacle, type Spot } from './obstacles';

/** Read off the model where no table has them (`assumption` there): the ceilings of corridors and hall, how thick a wall and a floor count here. */
const [CORRIDOR_M, HALL_M, WALL_M, SLAB_M] = [3.2, 3.1, 0.3, 0.3];
/** A cabinet of the ticket gates, the wide one's two and the leaves between them; the flaps close the middle of a lane from … to over the floor. */
const GATE = { long: 1.6, wide: 0.3, high: 1, flap: [0.25, 0.71] } as const;
const WIDE_GATE = { long: 2, across: 1.5, wide: 0.3 } as const;
/** The way through a screen door and through a lift door, how high the doors of a lift are, and how thick its wall is with that of its car. */
const [PSD_WAY, LIFT_WAY, LIFT_DOOR, LIFT_WALL] = [2, 0.9, 2.1, 0.2];
/** The side of a stair and of an escalator with its hand rail, and how high that is over the steps. */
const SIDE_M = 0.15;
const RAIL_M = { stair: 1.1, escalator: 1.03 } as const;
/** So far the hand rails of a stair begin before its foot. */
const RAIL_END_M = 0.35;
/** So deep the body of an escalator hangs under its steps. */
const TRUSS_M = 1;

/** Stairs: flights of 12 steps, after each but the last a landing (shell.yaml stairs). */
const STEP = { rise: 1 / 6, tread: 0.3, flight: 12, landing: 1.2 } as const;
const FLIGHT_M = (STEP.flight - 1) * STEP.tread + STEP.landing;
/** How high a stair is, so many metres from its foot. */
export function stairHeight(from: number): number {
  const flight = Math.floor(from / FLIGHT_M);
  return Math.max(0, (flight * STEP.flight + Math.min(STEP.flight, Math.floor((from - flight * FLIGHT_M) / STEP.tread + 1e-6) + 1)) * STEP.rise);
}
/** Of an escalator that rises so far: level at both ends, 30 degrees between them, round in the bends. `along`: metres from its middle. It is the `path` of the steps in its file. */
export function escalatorHeight(rise: number, along: number): number {
  const [bend, slope] = [1.35, Math.PI / 6];
  const [half, off] = [(rise / 2 - bend * (1 - Math.cos(slope))) / Math.tan(slope), Math.abs(along)];
  const end = half + bend * Math.sin(slope);
  const up = off < half ? off * Math.tan(slope) : rise / 2 - bend + Math.sqrt(bend ** 2 - Math.max(0, end - off) ** 2);
  return rise / 2 + Math.sign(along) * up;
}

export const box = (name: string, { x, z }: Rect, low: Height, high: Height): Obstacle => ({ name, at: rectangle({ x, z }), low, high });

/** What lies in one of `rects` and in none of `holes`, in pieces that are as long as they can be. */
export function without(rects: readonly Rect[], holes: readonly Rect[]): Rect[] {
  const zs = [...new Set([...rects, ...holes].flatMap(({ z }) => z))].sort((a, b) => a - b);
  const xs = [...new Set([...rects, ...holes].flatMap(({ x }) => x))].sort((a, b) => a - b);
  return zs.slice(1).flatMap((z1, k) => {
    const z: [number, number] = [zs[k]!, z1];
    const out: Rect[] = [];
    xs.slice(1).forEach((x1, i) => {
      const [x0, mx, mz] = [xs[i]!, (xs[i]! + x1) / 2, (z[0] + z1) / 2];
      if (!rects.some((r) => inRect(r, mx, mz)) || holes.some((r) => inRect(r, mx, mz))) return;
      const last = out.at(-1);
      if (last?.x[1] === x0) last.x[1] = x1;
      else out.push({ x: [x0, x1], z });
    });
    return out;
  });
}

/** Walls along the outside of what `floors` cover together. */
function wallsRound(floors: readonly Rect[]): Rect[] {
  const reach = grow({ x: [Math.min(...floors.map(({ x }) => x[0])), Math.max(...floors.map(({ x }) => x[1]))], z: [Math.min(...floors.map(({ z }) => z[0])), Math.max(...floors.map(({ z }) => z[1]))] }, WALL_M);
  // All that is no floor would do; of that only what lies near one.
  return without([reach], floors).flatMap((r) => floors.flatMap((floor) => {
    const { x, z } = grow(floor, WALL_M);
    const piece: Rect = { x: [Math.max(x[0], r.x[0]), Math.min(x[1], r.x[1])], z: [Math.max(z[0], r.z[0]), Math.min(z[1], r.z[1])] };
    return piece.x[0] < piece.x[1] && piece.z[0] < piece.z[1] ? [piece] : [];
  }));
}

/** A stair or an escalator from its foot up, in its own measures: `along` it from its middle, `across` it. */
function flight(name: string, [x, y, z]: readonly [number, number, number], { length, width, rise, degrees, escalator }: { length: number; width: number; rise: number; degrees: number; escalator: boolean }): Obstacle[] {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const place = (along: number, across: number): Spot => [x + along * cos + across * sin, z - along * sin + across * cos];
  const height = (px: number, pz: number): number => {
    const along = (px - x) * cos - (pz - z) * sin;
    return y + Math.min(rise, escalator ? escalatorHeight(rise, along) : stairHeight(along + length / 2));
  };
  const strip = (name: string, from: number, to: number, low: Height, high: Height, before = 0): Obstacle => {
    const [foot, head] = [-length / 2 - before, length / 2];
    return { name, at: [place(foot, from), place(head, from), place(head, to), place(foot, to)], low, high };
  };
  const under: Height = escalator ? (px, pz) => Math.max(y, height(px, pz) - TRUSS_M) : y;
  const rail: Height = (px, pz) => height(px, pz) + RAIL_M[escalator ? 'escalator' : 'stair'];
  const half = width / 2;
  return [
    strip(name, -half, half, under, height),
    ...[[-half, SIDE_M - half], [half - SIDE_M, half], ...(width > 3 ? [[-0.03, 0.03]] : [])].map(([from, to]) => strip(`${name} rail`, from!, to!, under, rail, escalator ? 0 : RAIL_END_M)),
  ];
}

/** Railings round an opening. At its head, the side to which `head` points, they leave the way free to the flights that come up there. */
function railing(opening: Rect, [hx, hz]: readonly [number, number], flights: readonly Rect[], y: number): Obstacle[] {
  const { x, z } = grow(opening, RAILING_OUT);
  const [west, east]: Rect[] = [{ x, z: [z[0], opening.z[0]] }, { x, z: [opening.z[1], z[1]] }];
  const [south, north]: Rect[] = [{ x: [x[0], opening.x[0]], z }, { x: [opening.x[1], x[1]], z }];
  const ways = flights.map((flight): Rect => (hx ? { x: (hx < 0 ? south! : north!).x, z: flight.z } : { x: flight.x, z: (hz < 0 ? west! : east!).z }));
  return without([west!, east!, south!, north!], ways).map((side) => box('railing', side, y, y + RAILING_HEIGHT));
}

/** Walls with a door in two of them on every floor, all of these closed: `LFT-1 8 +` is the one on the floor at 8 m that looks to where +Z turns with the lift. */
function lift(id: FacilityId): Obstacle[] {
  const { position: [x, y, z], rotationDeg } = FACILITY_LAYOUT[id];
  const outer = facilityRect(id);
  const top = y + facilityRise(id);
  const alongX = Math.abs(rotationDeg) === 90;
  // In the measures of the lift: `out` to its doors, `side` along them.
  const piece = (name: string, out: readonly [number, number], side: readonly [number, number], low: number, high: number): Obstacle => {
    const [a, b] = alongX ? [out, side] : [side, out];
    return box(name, { x: [x + a[0], x + a[1]], z: [z + b[0], z + b[1]] }, low, high);
  };
  const half = (outer.x[1] - outer.x[0]) / 2;
  const front = Math.sign(rotationDeg) || 1;
  // To the street there is one door on each floor, on the platform's lift one on each side.
  const doors = id === 'LFT-1' ? [1, -1] : [front];
  const way = LIFT_WAY / 2;
  return [
    ...[-1, 1].map((s) => piece(id, [-half, half], s < 0 ? [-half, LIFT_WALL - half] : [half - LIFT_WALL, half], y, top + 3)),
    ...[-1, 1].flatMap((s) => {
      const out: [number, number] = s < 0 ? [-half, LIFT_WALL - half] : [half - LIFT_WALL, half];
      if (!doors.includes(s)) return [piece(id, out, [-half, half], y, top + 3)];
      return [
        piece(id, out, [-half, -way], y, top + 3),
        piece(id, out, [way, half], y, top + 3),
        piece(id, out, [-way, way], y + LIFT_DOOR, top),
        piece(id, out, [-way, way], top + LIFT_DOOR, top + 3),
        ...[y, top].map((floor) => piece(`${id} ${floor} ${s === front ? '+' : '-'}`, out, [-way, way], floor, floor + LIFT_DOOR)),
      ];
    }),
  ];
}

/**
 * Lanes between cabinets that stand in a row, each closed at `at`: `GATE-1 0` is the first one. `across`: the way in which the cabinets follow each other; `ends`: what the row stands between.
 * A gap in which nobody has room is closed for good.
 */
function lanes(name: string, cabinets: readonly Rect[], across: 'x' | 'z', at: readonly [number, number], [low, high]: readonly [number, number], ends: readonly (readonly [number, number])[] = []): Obstacle[] {
  const row = [...cabinets.map((r) => r[across]), ...ends].sort((a, b) => a[0] - b[0]);
  let lane = 0;
  return row.slice(1).flatMap((next, i) => {
    const [from, to] = [row[i]![1], next[0]];
    if (to - from < 0.05 || to - from > 1.2) return [];
    const r = across === 'x' ? { x: [from, to], z: [...at] } : { x: [...at], z: [from, to] };
    return box(to - from > 2 * PERSON.r ? `${name} ${lane++}` : name, r as Rect, CONCOURSE_Y + low, CONCOURSE_Y + high);
  });
}

/** The two cabinets of a wide gate, which looks to where +X turns with it. */
function wideCabinets({ position: [x, , z], yaw }: Pose): Rect[] {
  const off = (WIDE_GATE.across - WIDE_GATE.wide) / 2;
  const turned = Math.abs(Math.sin(yaw)) > 0.5;
  return [-off, off].map((side) => footprint(x + (turned ? side : 0), z + (turned ? 0 : side), [WIDE_GATE.long, WIDE_GATE.wide], yaw));
}

function gates(): Obstacle[] {
  const closed = (at: number): [number, number] => [at - 0.03, at + 0.03];
  const cabinetsOf = (name: string, cabinets: readonly Rect[]): Obstacle[] => cabinets.map((r) => box(name, r, CONCOURSE_Y, CONCOURSE_Y + GATE.high));
  const lines = (['GATE-1', 'GATE-2'] as const satisfies readonly GateId[]).flatMap((id) => {
    const cabinets = [...gateCabinets(id).map(({ position: { x, z } }) => footprint(x, z, [GATE.long, GATE.wide])), ...wideCabinets(WIDE_GATES[id]!)];
    const line = FACILITY_LAYOUT[id].position[0];
    const office = HALL_ROOMS.find((room) => inRect(room, line, 0))!;
    return [...cabinetsOf(id, cabinets), ...lanes(id, cabinets, 'z', closed(line), GATE.flap, [[PAID_FENCE_Z, PAID_FENCE_Z], office.z])];
  });
  const exits = [...SIDE_EXIT.cabinets.map(({ position: [x, , z], yaw }) => footprint(x, z, [GATE.long, GATE.wide], yaw)), ...wideCabinets(SIDE_EXIT.wide)];
  const { x: [wall, front], z: [west, east] } = BUS_GATES;
  const bus = [0, 1, 2].map((i): Rect => ({ x: [front - BUS_CABINET.long, front], z: [west + i * BUS_CABINET.pitch, west + i * BUS_CABINET.pitch + BUS_CABINET.wide] }));
  const fence = (z: number, end: number): Rect => ({ x: [wall, end], z: [z - BUS_RAIL, z + BUS_RAIL] });
  // The arms of a turnstile, one across the lane and two that hang down.
  const [turn, reach] = [front - BUS_ARMS.behind, BUS_ARMS.reach + 0.02];
  return [
    ...lines,
    ...cabinetsOf('side exit', exits),
    // The leaves of its wide gate stand a little before the flaps of the others.
    ...lanes('side exit', exits, 'x', [SIDE_EXIT.cabinets[0]!.position[2] - 0.01, SIDE_EXIT.wide.position[2] + 0.02], GATE.flap),
    ...bus.map((r) => box('bus gates', r, CONCOURSE_Y, CONCOURSE_Y + BUS_CABINET.high)),
    ...lanes('bus gates', bus, 'z', [turn - reach, turn + reach], [BUS_ARMS.low - 0.05, BUS_ARMS.high + 0.05], [[east, east]]),
    ...[fence(west, front - BUS_CABINET.long), fence(east, front)].map((r) => box('bus gates', r, CONCOURSE_Y, CONCOURSE_Y + BUS_CABINET.high)),
  ];
}

/** The side fence of the paid area with its gap for the side exit, and a piece from each gate line to the wall. */
function fences(): Obstacle[] {
  const [south, north] = [FACILITY_LAYOUT['GATE-1'].position[0], FACILITY_LAYOUT['GATE-2'].position[0]];
  const exit = [SIDE_EXIT.cabinets[0]!.position[0] - GATE.wide / 2, SIDE_EXIT.wide.position[0] + WIDE_GATE.across / 2] as const;
  const thin = 0.05;
  return [
    ...[[south, exit[0]], [exit[1], north]].map(([a, b]): Rect => ({ x: [a!, b!], z: [PAID_FENCE_Z - thin, PAID_FENCE_Z + thin] })),
    ...[south, north].map((x): Rect => ({ x: [x - thin, x + thin], z: [9.3, 9.7] })),
  ].map((r) => box('fence', r, CONCOURSE_Y, CONCOURSE_Y + RAILING_HEIGHT));
}

function securityChecks(): Obstacle[] {
  const { cabinet, belt, detector, posts, screen } = SECURITY;
  const place = ({ position: [x, , z], yaw }: Pose, [a0, a1]: readonly [number, number], [c0, c1]: readonly [number, number]): Rect => {
    // They stand along x, one way or the other.
    const way = Math.sign(Math.cos(yaw));
    const [xs, zs] = [[x + way * a0, x + way * a1], [z + way * c0, z + way * c1]].map((ns) => ns.sort((a, b) => a - b)) as [[number, number], [number, number]];
    return { x: xs, z: zs };
  };
  const over = (r: Rect, low: number, high: number): Obstacle => box('security check', r, CONCOURSE_Y + low, CONCOURSE_Y + high);
  return SECURITY_CHECKS.flatMap((check) => [
    over(place(check.machine, [-cabinet.long, cabinet.long], [-cabinet.wide, cabinet.wide]), 0, cabinet.high),
    over(place(check.machine, [belt.near, belt.far], [-belt.wide - 0.06, belt.wide + 0.06]), 0, belt.y + 0.03),
    ...[-1, 1].map((side) => over(place(check.detector, [-detector.deep - detector.edge, detector.deep + detector.edge], [side * (detector.way + detector.edge) - detector.edge, side * (detector.way + detector.edge) + detector.edge]), 0, detector.high)),
    over(place(check.detector, [-detector.deep, detector.deep], [-detector.way, detector.way]), detector.high - detector.beam, detector.high),
    { name: 'security check', at: [[check.screen.position[0], check.screen.position[2]]], r: 0.05, low: CONCOURSE_Y, high: CONCOURSE_Y + screen.low },
    { name: 'security check', at: [[check.screen.position[0], check.screen.position[2]]], r: screen.wide, low: CONCOURSE_Y + screen.low, high: CONCOURSE_Y + screen.high },
    ...check.lines.map((line, i) => over(place(line, [-0.04, (posts.many[i]! - 1) * posts.pitch + 0.04], [-0.04, 0.04]), 0, posts.high)),
  ]);
}

/** Between two bays the panels that stand still, before each bay its door: `PSD-1 0` is the one farthest south. */
function screenDoors(): Obstacle[] {
  return ([1, 2] as const).flatMap((track) => {
    const z: [number, number] = [PSD_Z[track] - 0.13, PSD_Z[track] + 0.13];
    const ends = psdBayCentres().flatMap((x) => [x - PSD_WAY / 2, x + PSD_WAY / 2]);
    const solid = [-PLATFORM_LENGTH / 2, ...ends, PLATFORM_LENGTH / 2];
    return [
      ...solid.flatMap((from, i) => (i % 2 ? [] : [box('screen doors', { x: [from, solid[i + 1]!], z }, PLATFORM_Y, PLATFORM_HEIGHT)])),
      ...psdBayCentres().flatMap((x, bay) => {
        const way: Rect = { x: [x - PSD_WAY / 2, x + PSD_WAY / 2], z };
        return [box(`PSD-${track} ${bay}`, way, PLATFORM_Y, PSD_HEIGHT - 0.3), box('screen doors', way, PSD_HEIGHT - 0.3, PLATFORM_HEIGHT)];
      }),
    ];
  });
}

/** A shop at one of the hall's end walls: one can walk in by its open door, which looks to the middle of the hall. */
function shopWalls(shop: Rect): Rect[] {
  const { x, z } = shop;
  const middle = (z[0] + z[1]) / 2;
  const front: [number, number] = x[0] > 0 ? [x[0], x[0] + SHOP.wall] : [x[1] - SHOP.wall, x[1]];
  return without([shop], [grow(shop, -SHOP.wall), { x: front, z: [middle - SHOP.door / 2, middle + SHOP.door / 2] }]);
}

/** To where a flight rises that is turned so far. */
const HEADS: Record<number, readonly [number, number]> = { 0: [1, 0], 180: [-1, 0], 90: [0, -1], [-90]: [0, 1] };

/** Everything solid of the two floors of the station, of what leads to them and of the openings over that in the street: from the tables of `layout.ts`, all gates and doors closed. */
export function stationObstacles(): Obstacle[] {
  const halls = [...CONCOURSE_PUBLIC, ...Object.values(PASSAGES).flat()];
  const platform: Rect = { x: [-PLATFORM_LENGTH / 2, PLATFORM_LENGTH / 2], z: [-PLATFORM_EDGE, PLATFORM_EDGE] };
  const shafts = [...WELLS, facilityRect('LFT-2'), facilityRect('LFT-3')];
  const hall = CONCOURSE_PUBLIC[2]!;
  /** The stair of Entrance C has no ID: it fills its opening. */
  const wellC = WELLS[3]!;
  const stairs = [
    ...(Object.keys(FACILITY_LAYOUT) as FacilityId[]).flatMap((id) => {
      const { kind, position, length, width, rotationDeg: degrees } = FACILITY_LAYOUT[id];
      return kind === 'stair' || kind === 'escalator' ? [{ name: id as string, rect: facilityRect(id), position, length, width, degrees, rise: facilityRise(id), escalator: kind === 'escalator' }] : [];
    }),
    { name: 'stair C', rect: wellC, position: [(wellC.x[0] + wellC.x[1]) / 2, CONCOURSE_Y, (wellC.z[0] + wellC.z[1]) / 2] as const, length: wellC.x[1] - wellC.x[0], width: wellC.z[1] - wellC.z[0], degrees: 180, rise: STREET_Y - CONCOURSE_Y, escalator: false },
  ];
  const railingRound = (opening: Rect, y: number): Obstacle[] => {
    const inside = stairs.filter(({ position: [x, , z] }) => inRect(opening, x, z));
    return railing(opening, HEADS[inside[0]!.degrees]!, inside.map(({ rect }) => rect), y);
  };
  return [
    box('floor', platform, PLATFORM_Y - SLAB_M, PLATFORM_Y),
    ...without(halls, VOIDS).map((r) => box('floor', r, CONCOURSE_Y - SLAB_M, CONCOURSE_Y)),
    ...without([platform], VOIDS).map((r) => box('ceiling', r, PLATFORM_HEIGHT, CONCOURSE_Y - SLAB_M)),
    ...without([hall], shafts).map((r) => box('ceiling', r, CONCOURSE_Y + HALL_M, GROUND_Y - SLAB_M)),
    ...without(halls, [hall, ...shafts]).map((r) => box('ceiling', r, CONCOURSE_Y + CORRIDOR_M, GROUND_Y - SLAB_M)),
    ...wallsRound(halls).map((r) => box('wall', r, CONCOURSE_Y - SLAB_M, STREET_Y - 0.6)),
    ...PLATFORM_ENDS.map((r) => box('wall', r, PLATFORM_Y, PLATFORM_HEIGHT)),
    ...STAIR_GROUPS.flatMap(({ x, z }, i): Rect[] => {
      const back: Rect = i < 2 ? { x: [x[1] - STAIR_WALL_M, x[1]], z } : { x: [x[0], x[0] + STAIR_WALL_M], z };
      return [{ x, z: [z[0], z[0] + STAIR_WALL_M] }, { x, z: [z[1] - STAIR_WALL_M, z[1]] }, back];
    }).map((r) => box('wall', r, PLATFORM_Y, PLATFORM_HEIGHT)),
    ...PLATFORM_COLUMNS.map((r) => box('column', r, PLATFORM_Y, PLATFORM_HEIGHT)),
    ...HALL_COLUMNS.map((r) => box('column', r, CONCOURSE_Y, CONCOURSE_Y + CORRIDOR_M)),
    ...[...HALL_ROOMS.filter((r) => !SHOPS.includes(r)), ...SHOPS.flatMap(shopWalls)].map((r) => box('room', r, CONCOURSE_Y, CONCOURSE_Y + CORRIDOR_M)),
    ...OFFICE_COUNTERS.map((r) => box('counter', r, CONCOURSE_Y + 1.05, CONCOURSE_Y + 1.1)),
    ...stairs.flatMap(({ name, position, ...form }) => flight(name, position, form)),
    ...VOIDS.slice(0, 3).flatMap((r) => railingRound(r, CONCOURSE_Y)),
    ...WELLS.flatMap((r) => railingRound(r, STREET_Y)),
    ...(['LFT-1', 'LFT-2', 'LFT-3'] as const).flatMap(lift),
    ...gates(),
    ...fences(),
    ...securityChecks(),
    ...screenDoors(),
    ...KIOSKS.map(({ high, ...r }) => box('kiosk', r, CONCOURSE_Y, CONCOURSE_Y + high)),
    ...SORTED_BINS.map(({ position: [x, y, z], yaw }) => box('sorted bins', footprint(x, z, [SORTED_BIN[0], SORTED_BIN[1]], yaw), y, y + SORTED_BIN[2] + SORTED_BIN[3])),
    // People in wheelchairs are people: they are not here while the station is closed.
    ...(Object.keys(AMBIENT_PROPS) as AmbientPropId[]).filter((id) => id !== 'crowd-wheelchair').flatMap((id) =>
      AMBIENT_PROPS[id].map(({ position: [x, y, z], yaw }): Obstacle => {
        const high = y + AMBIENT_HEIGHT[id];
        // A pot with a plant is round.
        return id === 'planter' ? { name: id, at: [[x, z]], r: AMBIENT_FOOTPRINT[id][0] / 2, low: y, high } : box(id, footprint(x, z, AMBIENT_FOOTPRINT[id], yaw), y, high);
      }),
    ),
  ];
}
