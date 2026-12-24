import { Color } from 'three';

/**
 * D1 time of day (research 08 section D, owner values): Jakarta 6.2° S, sunrise ≈ 05:40, sunset ≈ 17:50 WIB all year
 * (seasonal drift ignored); a fixed path slightly north of the zenith. Phases: pre-dawn blue 05:10–05:40, warm low sun
 * to 07:00, neutral day to 16:00, warm low sun to 17:50, dusk to 18:20, then night (dark blue-grey, never black).
 * Colours and intensities are `assumption`, tuned by eye against the street materials.
 */
export const SUNRISE_MIN = 5 * 60 + 40;
export const SUNSET_MIN = 17 * 60 + 50;
/** Service hours start (research 08: subtle interior dimming 00:00–05:00 only). */
const SERVICE_START_MIN = 5 * 60;
export const NIGHT_DIM = 0.85;

export interface Sky {
  /** Unit vector toward the sun (or, at night, a faint moon-like key light from high up). */
  sunDir: [number, number, number];
  sunColor: Color;
  sunIntensity: number;
  hemiSky: Color;
  hemiGround: Color;
  hemiIntensity: number;
  /** Scene environment (IBL) strength outdoors; it would otherwise light the street as by day. */
  env: number;
  zenith: Color;
  horizon: Color;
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
  zenith: '#2F6DC0',
  horizon: '#B4D0EA',
  sun: '#FFF3DE',
  sunI: 1.7,
  hemiSky: '#C9DCEE',
  hemiGround: '#6F675C',
  hemiI: 0.55,
  env: 1,
};
const LOW_SUN: Omit<Key, 'min'> = {
  zenith: '#4C6FA3',
  horizon: '#F0B37A',
  sun: '#FFB46E',
  sunI: 1.2,
  hemiSky: '#C9C2C0',
  hemiGround: '#6E6258',
  hemiI: 0.5,
  env: 0.7,
};

const KEYS: Key[] = [
  { min: 0, ...NIGHT },
  { min: 310, ...NIGHT },
  { min: SUNRISE_MIN, zenith: '#34507F', horizon: '#E59A6A', sun: '#FF9C5C', sunI: 0.7, hemiSky: '#7F8BA6', hemiGround: '#4A4440', hemiI: 0.5, env: 0.45 },
  { min: 7 * 60, ...DAY },
  { min: 16 * 60, ...DAY },
  { min: 17 * 60, ...LOW_SUN },
  { min: SUNSET_MIN, zenith: '#3A5584', horizon: '#EE9058', sun: '#FF8E4E', sunI: 0.6, hemiSky: '#8A88A0', hemiGround: '#4E4642', hemiI: 0.5, env: 0.45 },
  { min: 18 * 60 + 20, zenith: '#1A2742', horizon: '#56506E', sun: '#9AA6C8', sunI: 0.3, hemiSky: '#3E4A66', hemiGround: '#222428', hemiI: 0.45, env: 0.25 },
  { min: 19 * 60, ...NIGHT },
  { min: 24 * 60, ...NIGHT },
];

const a = new Color();
const b = new Color();
function mix(x: string, y: string, t: number): Color {
  return a.set(x).lerp(b.set(y), t).clone();
}

/** Where the key light stands at night. */
const MOON = [0.3, 1, 0.4] as const;
/** Pre-dawn and dusk: so long it takes from the horizon to the moon's place, so that the light never jumps. */
const TWILIGHT_MIN = 30;

/** Sun position: rises in the east (+Z), sets in the west (−Z), tilted a little north (+X); at night a moon from above. */
function sunDirection(min: number): [number, number, number] {
  const angle = Math.min(1, Math.max(0, (min - SUNRISE_MIN) / (SUNSET_MIN - SUNRISE_MIN))) * Math.PI;
  // Keep the light a few degrees up even at the horizon, so street shadows stay finite.
  const sun = [0.25 * Math.sin(angle), Math.max(0.08, Math.sin(angle)), Math.cos(angle)] as const;
  const night = Math.min(1, Math.max(0, SUNRISE_MIN - min, min - SUNSET_MIN) / TWILIGHT_MIN);
  return normal([0, 1, 2].map((i) => sun[i]! + (MOON[i]! - sun[i]!) * night) as [number, number, number]);
}

function normal(v: [number, number, number]): [number, number, number] {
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
    sunDir: sunDirection(min),
    sunColor: mix(k0.sun, k1.sun, t),
    sunIntensity: k0.sunI + (k1.sunI - k0.sunI) * t,
    hemiSky: mix(k0.hemiSky, k1.hemiSky, t),
    hemiGround: mix(k0.hemiGround, k1.hemiGround, t),
    hemiIntensity: k0.hemiI + (k1.hemiI - k0.hemiI) * t,
    env: k0.env + (k1.env - k0.env) * t,
    zenith: mix(k0.zenith, k1.zenith, t),
    horizon: mix(k0.horizon, k1.horizon, t),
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

let pictureMinute: number | null = null;
/** Gives the picture a light of its own (`src/cinema/`), whatever the clock says; null: the clock's again. */
export function setPictureMinute(minute: number | null): void {
  pictureMinute = minute;
}

/** The minute of the day whose light the scene has. */
export function lightMinute(simTime: string | null | undefined): number | null {
  return pictureMinute ?? minuteOf(simTime);
}
