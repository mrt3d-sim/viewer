import { Color } from 'three';

/**
 * D1 time of day (research 08 section D, owner values): colours and strengths as if the sun rose at 05:40 and set at 17:50 WIB all year (it is up to half an hour off).
 * Phases: pre-dawn blue 05:10–05:40, warm low sun to 07:00, day to 16:00, warm low sun to 17:50, dusk to 18:20, then night (dark blue-grey, never black).
 * They are `assumption`, by eye. By day the sun gives a road rather more light than sky and environment together, so that one in the shade looks half as bright.
 */
export const SUNRISE_MIN = 5 * 60 + 40;
export const SUNSET_MIN = 17 * 60 + 50;
/** Service hours start (research 08: subtle interior dimming 00:00–05:00 only). */
const SERVICE_START_MIN = 5 * 60;
export const NIGHT_DIM = 0.85;

export interface Sky {
  sunColor: Color;
  sunIntensity: number;
  hemiSky: Color;
  hemiGround: Color;
  hemiIntensity: number;
  /** Scene environment (IBL) strength outdoors; it would otherwise light the street as by day. */
  env: number;
  zenith: Color;
  horizon: Color;
  /** The same behind the open station, where the sky is a plain backdrop: without the pale air over the city, and with the warm colour of a low sun all round. */
  backdrop: { zenith: Color; horizon: Color };
  /** Between sunrise and sunset: the "follow simulated day/night" theme is light. */
  day: boolean;
  /** Interior lightmaps and emissive strips scale, 1 during service. */
  interior: number;
}

interface Key {
  min: number;
  zenith: string;
  horizon: string;
  sun: string;
  sunI: number;
  hemiSky: string;
  hemiGround: string;
  hemiI: number;
  env: number;
  backdrop?: readonly [zenith: string, horizon: string];
}

const NIGHT: Omit<Key, 'min'> = {
  zenith: '#0E1828',
  horizon: '#2B3A52',
  sun: '#8EA4C8',
  sunI: 0.25,
  hemiSky: '#33445F',
  hemiGround: '#1C1E22',
  hemiI: 0.3,
  env: 0.18,
};
const DAY: Omit<Key, 'min'> = {
  zenith: '#3A74C2',
  horizon: '#C6D0D4',
  sun: '#FFF0D6',
  sunI: 5.2,
  hemiSky: '#B9CFEB',
  hemiGround: '#756B5C',
  hemiI: 1.15,
  env: 0.4,
  backdrop: ['#2F6DC0', '#B4D0EA'],
};
const LOW_SUN: Omit<Key, 'min'> = {
  zenith: '#5F83B4',
  horizon: '#DCC7AE',
  sun: '#FFB46E',
  sunI: 3.8,
  hemiSky: '#C9C2C0',
  hemiGround: '#6E6258',
  hemiI: 0.9,
  env: 0.34,
  backdrop: ['#4C6FA3', '#F0B37A'],
};

const KEYS: Key[] = [
  { min: 0, ...NIGHT },
  { min: 310, ...NIGHT },
  { min: SUNRISE_MIN, zenith: '#43608F', horizon: '#C6A595', sun: '#FF9C5C', sunI: 2.2, hemiSky: '#7F8BA6', hemiGround: '#4A4440', hemiI: 0.5, env: 0.45, backdrop: ['#34507F', '#E59A6A'] },
  { min: 7 * 60, ...DAY },
  { min: 16 * 60, ...DAY },
  { min: 17 * 60, ...LOW_SUN },
  { min: SUNSET_MIN, zenith: '#47638F', horizon: '#C9A794', sun: '#FF8E4E', sunI: 1.9, hemiSky: '#8A88A0', hemiGround: '#4E4642', hemiI: 0.5, env: 0.45, backdrop: ['#3A5584', '#EE9058'] },
  { min: 18 * 60 + 20, zenith: '#1A2742', horizon: '#56506E', sun: '#9AA6C8', sunI: 0.3, hemiSky: '#3E4A66', hemiGround: '#222428', hemiI: 0.45, env: 0.25 },
  { min: 19 * 60, ...NIGHT },
  { min: 24 * 60, ...NIGHT },
];

const a = new Color();
const b = new Color();
function mix(x: string, y: string, t: number): Color {
  return a.set(x).lerp(b.set(y), t).clone();
}

const behind = (k: Key): readonly [zenith: string, horizon: string] => k.backdrop ?? [k.zenith, k.horizon];

/** Where the key light stands at night. */
const MOON = [0.3, 1, 0.4] as const;
/** Pre-dawn and dusk: so long it takes from the horizon to the moon's place, so that the light never jumps. */
const TWILIGHT_MIN = 30;

type Way = [x: number, y: number, z: number];

/** The station, and the meridian of its clock (WIB). */
const PLACE = { latitude: (-6.195 * Math.PI) / 180, longitude: 106.823, meridian: 105 } as const;

/**
 * Where the sun stands over Jakarta at a minute of a day of the year (1 January is 1), under the horizon too: +x is north, +z east. In December it comes from the south, in June
 * from the north. The usual short formulas for its tilt and for how far a sundial is off, good to a degree and a half.
 */
export function sunAt(min: number, day: number): Way {
  const year = (2 * Math.PI * (day - 81)) / 365;
  const tilt = (23.44 * Math.PI * Math.sin(year)) / 180;
  const dial = 9.87 * Math.sin(2 * year) - 7.53 * Math.cos(year) - 1.5 * Math.sin(year) + 4 * (PLACE.longitude - PLACE.meridian);
  const hour = ((min + dial - 720) / 720) * Math.PI;
  const [across, along] = [Math.cos(tilt) * Math.cos(hour), Math.sin(tilt)];
  return [
    Math.cos(PLACE.latitude) * along - Math.sin(PLACE.latitude) * across,
    Math.sin(PLACE.latitude) * along + Math.cos(PLACE.latitude) * across,
    -Math.cos(tilt) * Math.sin(hour),
  ];
}

/** Where the light comes from that throws the shadows: the sun, and at night a faint moon from high up. */
export function lightFrom(min: number, day: number): Way {
  const [x, y, z] = sunAt(min, day);
  // A few degrees up even at the horizon, so that shadows stay finite.
  const sun: Way = [x, Math.max(0.08, y), z];
  const night = Math.min(1, Math.max(0, SUNRISE_MIN - min, min - SUNSET_MIN) / TWILIGHT_MIN);
  return normal(sun.map((v, i) => v + (MOON[i]! - v) * night) as Way);
}

/** So many times as thick as at noon: thicker in the two rush hours of a working day, a little thinner on a day off (`assumption`). */
export function hazeAt(min: number, dayOff: boolean): number {
  if (dayOff) return 0.85;
  const rush = (peak: number): number => Math.exp(-(((min - peak) / 80) ** 2));
  return 1 + 0.65 * (rush(7.5 * 60) + rush(17.5 * 60));
}

function normal(v: Way): Way {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** The sky for a minute of the day (0 … 1439; other values wrap). */
export function skyAt(minuteOfDay: number): Sky {
  const min = ((minuteOfDay % 1440) + 1440) % 1440;
  let i = 0;
  while (KEYS[i + 1]!.min <= min) i++;
  const k0 = KEYS[i]!;
  const k1 = KEYS[i + 1]!;
  const t = (min - k0.min) / (k1.min - k0.min);
  return {
    sunColor: mix(k0.sun, k1.sun, t),
    sunIntensity: k0.sunI + (k1.sunI - k0.sunI) * t,
    hemiSky: mix(k0.hemiSky, k1.hemiSky, t),
    hemiGround: mix(k0.hemiGround, k1.hemiGround, t),
    hemiIntensity: k0.hemiI + (k1.hemiI - k0.hemiI) * t,
    env: k0.env + (k1.env - k0.env) * t,
    zenith: mix(k0.zenith, k1.zenith, t),
    horizon: mix(k0.horizon, k1.horizon, t),
    backdrop: { zenith: mix(behind(k0)[0], behind(k1)[0], t), horizon: mix(behind(k0)[1], behind(k1)[1], t) },
    day: min >= SUNRISE_MIN && min < SUNSET_MIN,
    interior: min < SERVICE_START_MIN ? NIGHT_DIM : 1,
  };
}

/** Minute of the day of a `HH:MM:SS` sim time; null for none. */
export function minuteOf(simTime: string | null | undefined): number | null {
  if (!simTime) return null;
  const [h, m] = simTime.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h! * 60 + m! : null;
}
