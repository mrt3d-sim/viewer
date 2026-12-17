import type { FacilityId, FacilityType } from '../contracts/types';
import type { Msg } from '../i18n/message';

/** Ported from ../dashboard/src/reference/{facilities,facilityName}.ts (same names as the dashboard). */
export interface FacilityMeta {
  id: FacilityId;
  type: FacilityType;
  level: 'concourse' | 'platform';
  number: number;
}

const TYPES: Record<string, FacilityType> = {
  ESC: 'escalator',
  STR: 'stair',
  LFT: 'lift',
  GATE: 'gate_array',
  PSD: 'platform_screen_doors',
};

export function facilityMeta(id: FacilityId): FacilityMeta | null {
  const [prefix = '', rest = ''] = id.split('-');
  const type = TYPES[prefix];
  if (!type) return null;
  // The ids of lifts and doors do not carry their level: LFT-1 serves the platform, the other lifts the street.
  const level = rest.startsWith('P') || prefix === 'PSD' || id === 'LFT-1' ? 'platform' : 'concourse';
  return { id, type, level, number: Number(rest.replace(/\D/g, '')) };
}

/** "{type} {n}, {level}"; the raw id for an unknown facility (dashboard behaviour). */
export function facilityNameMsg(id: FacilityId): Msg | string {
  const m = facilityMeta(id);
  if (!m) return id;
  return {
    key: 'facility.name',
    params: { type: { key: `facility.type.${m.type}` }, n: m.number, level: { key: `level.inline.${m.level}` } },
  };
}
