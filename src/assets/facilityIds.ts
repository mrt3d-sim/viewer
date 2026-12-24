/** Same order as ../dashboard/src/reference/facilities.ts; names of the shell anchor nodes. */
export const FACILITY_IDS = [
  'ESC-C1', 'ESC-C2', 'ESC-C3', 'ESC-C4',
  'ESC-P1', 'ESC-P2',
  'STR-C1', 'STR-C2', 'STR-C3', 'STR-C4',
  'STR-P1', 'STR-P2', 'STR-P3',
  'LFT-1', 'LFT-2', 'LFT-3',
  'GATE-1', 'GATE-2',
  'PSD-1', 'PSD-2',
] as const;

/** The 20 facilities of Bundaran HI, contract 0.2.0 (contract FacilityId is a plain string). */
export type StationFacilityId = (typeof FACILITY_IDS)[number];

const KNOWN: ReadonlySet<string> = new Set(FACILITY_IDS);

export const isStationFacility = (id: string): id is StationFacilityId => KNOWN.has(id);
