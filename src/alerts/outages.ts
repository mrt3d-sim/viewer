import { FACILITY_IDS, type StationFacilityId } from '../assets/facilityIds';
import type { FacilityId, Severity, Snapshot } from '../contracts/types';
import { CONCOURSE_Y, FACILITY_BOXES, FACILITY_LAYOUT, PLATFORM_Y, type Vec3 } from '../scene/layout';

export function outOfService(s: Snapshot): Set<FacilityId> {
  return new Set(s.facilities.filter((f) => f.status === 'out_of_service').map((f) => f.id));
}

export interface Outage {
  id: StationFacilityId;
  severity: Severity;
}

const STATION_IDS = new Set<string>(FACILITY_IDS);
const SEVERITIES = new Set<string>(['info', 'warning', 'critical']);

function isStationFacility(id: string): id is StationFacilityId {
  return STATION_IDS.has(id);
}

/**
 * Out-of-service station facilities as a stable string ("ESC-P2:warning|LFT-1:critical"), for a store
 * selector; severity from the active alert naming the facility, `critical` when none does.
 */
export function outageKey(s: Snapshot): string {
  const severity = new Map<string, Severity>();
  for (const a of s.alerts) if (a.subject.kind === 'facility') severity.set(a.subject.id, a.severity);
  return [...outOfService(s)]
    .filter(isStationFacility)
    .sort()
    .map((id) => `${id}:${severity.get(id) ?? 'critical'}`)
    .join('|');
}

export function parseOutageKey(key: string): Outage[] {
  if (key === '') return [];
  return key.split('|').flatMap((part) => {
    const [id = '', sev = ''] = part.split(':');
    return isStationFacility(id) && SEVERITIES.has(sev) ? [{ id, severity: sev as Severity }] : [];
  });
}

/** DESIGN "Alert pulse": 1200 ms per ring; critical 3, warning 2, info 0; emissive 0 → 1.5 over 400 ms. */
export const PULSE_MS = 1200;
export const PULSES: Record<Severity, number> = { critical: 3, warning: 2, info: 0 };
export const GLOW_MAX = 1.5;
export const GLOW_RISE_MS = 400;
const STEADY = { ringScale: 1.25, ringOpacity: 0.35 };

/** `--ease-exit` cubic-bezier(0.3, 0, 1, 1): solve x(s) = p for s, return y(s). */
function easeExit(p: number): number {
  const x1 = 0.3;
  const x2 = 1;
  const bx = (s: number) => 3 * (1 - s) ** 2 * s * x1 + 3 * (1 - s) * s * s * x2 + s ** 3;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (bx(mid) < p) lo = mid;
    else hi = mid;
  }
  const s = (lo + hi) / 2;
  return 3 * (1 - s) * s * s + s ** 3;
}

export interface MarkerFrame {
  ringScale: number;
  ringOpacity: number;
  glow: number;
  pulsing: boolean;
}

export function markerFrame(elapsedMs: number, severity: Severity, reducedMotion: boolean): MarkerFrame {
  if (reducedMotion) return { ...STEADY, glow: GLOW_MAX, pulsing: false };
  const t = Math.max(0, elapsedMs);
  const glow = Math.min(1, t / GLOW_RISE_MS) * GLOW_MAX;
  if (t < PULSES[severity] * PULSE_MS) {
    const e = easeExit((t % PULSE_MS) / PULSE_MS);
    return { ringScale: 1 + 0.8 * e, ringOpacity: 0.6 * (1 - e), glow, pulsing: true };
  }
  return { ...STEADY, glow, pulsing: false };
}

/** Marker height above the facility's level floor (inside the 5 m platform hall). */
const MARKER_HEIGHT_M = 3;
/** Escalators and stairs: the marker stands this far in from the lower end, over the landing, not in the truss. */
const LANDING_IN_M = 1.5;

/** At the foot, or on the concourse at the head of what comes up from the platform. */
export function markerPosition(id: StationFacilityId, onConcourse = false): Vec3 {
  const f = FACILITY_LAYOUT[id];
  const [x, , z] = FACILITY_BOXES[id].centre;
  const head = onConcourse && f.position[1] === PLATFORM_Y;
  const y = (head ? CONCOURSE_Y : f.position[1]) + MARKER_HEIGHT_M;
  if (f.kind !== 'escalator' && f.kind !== 'stair') return [x, y, z];
  // Rising direction (cos θ, 0, −sin θ); step back from the centre to the lower landing.
  const a = (f.rotationDeg * Math.PI) / 180;
  const back = (f.length / 2 - LANDING_IN_M) * (head ? -1 : 1);
  return [x - Math.cos(a) * back, y, z + Math.sin(a) * back];
}
