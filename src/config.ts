import type { Lang } from './i18n/I18nProvider';
import { parseFloor, type Floor } from './scene/floors';

export interface AppConfig {
  apiBaseUrl: string;
  wsUrl: string;
  assetsBaseUrl: string;
  webUrl: string;
  dashboardUrl: string;
  /** The auth service, asked whether the shared session may control the simulation; empty: nobody may. Always empty in mock and capture mode, which call no service. */
  authUrl: string;
  mockMode: boolean;
  mockRate: number;
  testHooks: boolean;
  /** `?capture=1`: HUD hidden but the disclaimer, dpr 2, one deterministic orbit (decision 75). */
  capture: boolean;
  /** `?fixture=pm`: mock mode plays the 16:28–17:08 recording with the ESC-P2 outage (decisions 150, 159). */
  pmFixture: boolean;
  /** `?focus=<facility id | train id>`: the object to fly to after loading. Only id-shaped; not yet known to exist. */
  focus: string | null;
  /** `?floor=street|concourse|platform|all`: the floor to open on; `focus` wins. */
  floor: Floor | null;
  /** The streets round the station from OpenStreetMap; `?world=0` leaves them out. */
  world: boolean;
  /** `?cinema=1`: plays the shot at the roundabout once the page is open. Not without the streets, and `focus` wins. */
  cinema: boolean;
  /** `?replay=`: the recording of the peak hour, by the unix time its first message would have played at, or real time ('off'). Null: the viewer chooses at the first snapshot. */
  replay: number | 'off' | null;
  /** Short hash of the commit this was built from; 'dev' for a build that was not told. */
  version: string;
}

const DEFAULT_API = 'http://localhost:8080';

function nonEmpty(value: string | undefined, fallback: string): string {
  return value && value.trim() !== '' ? value : fallback;
}

function deriveWsUrl(apiBaseUrl: string): string {
  const url = new URL(apiBaseUrl);
  const scheme = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${url.host}/api/v1/stream`;
}

function parseMockRate(search: string): number {
  const raw = new URLSearchParams(search).get('mockRate');
  const rate = raw === null || raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(rate) && rate > 0 ? rate : 1;
}

/** Untrusted input: upper-case contract ids (ESC-P2, TS-11) pass, anything else is as if absent. */
function parseFocus(search: string): string | null {
  const raw = new URLSearchParams(search).get('focus') ?? '';
  return /^[A-Z0-9-]{1,32}$/.test(raw) ? raw : null;
}

/** Anything but `off` and whole seconds is as if absent. */
function parseReplay(search: string): AppConfig['replay'] {
  const raw = new URLSearchParams(search).get('replay') ?? '';
  if (raw === 'off') return raw;
  return /^\d{1,11}$/.test(raw) ? Number(raw) : null;
}

export function readConfig(env: Record<string, string | undefined>, search: string): AppConfig {
  const apiBaseUrl = nonEmpty(env['VITE_API_BASE_URL'], DEFAULT_API);
  const capture = new URLSearchParams(search).get('capture') === '1';
  const mockMode = env['VITE_MOCK_MODE'] === 'true';
  // The capture orbit always starts from the overview (decision 75).
  const focus = capture ? null : parseFocus(search);
  const world = new URLSearchParams(search).get('world') !== '0';
  return {
    apiBaseUrl,
    wsUrl: nonEmpty(env['VITE_WS_URL'], deriveWsUrl(apiBaseUrl)),
    assetsBaseUrl: nonEmpty(env['VITE_ASSETS_BASE_URL'], '/assets').replace(/\/+$/, ''),
    webUrl: nonEmpty(env['VITE_WEB_URL'], 'http://localhost:4321').replace(/\/+$/, ''),
    dashboardUrl: nonEmpty(env['VITE_DASHBOARD_URL'], 'http://localhost:5173'),
    authUrl: mockMode || capture ? '' : (env['VITE_AUTH_URL'] ?? '').trim().replace(/\/+$/, ''),
    mockMode,
    mockRate: parseMockRate(search),
    testHooks: new URLSearchParams(search).get('testHooks') === '1',
    capture,
    pmFixture: new URLSearchParams(search).get('fixture') === 'pm',
    focus,
    floor: capture || focus ? null : parseFloor(new URLSearchParams(search).get('floor')),
    world,
    cinema: world && !capture && !focus && new URLSearchParams(search).get('cinema') === '1',
    // An object somebody links to is one of the live station.
    replay: capture ? 'off' : (parseReplay(search) ?? (focus ? 'off' : null)),
    version: nonEmpty(env['VITE_VERSION'], 'dev').slice(0, 7),
  };
}

/** A link to another app (web, dashboard). Decision 144: it carries the current `theme` and `lang`, which that app stores and strips. `more` says what is on screen here; empty values are left out. */
export function appUrl(base: string, theme: 'light' | 'dark' | 'system', lang: Lang, more: Record<string, string | null | undefined> = {}): string {
  const url = new URL(base, location.href);
  for (const [name, value] of Object.entries({ theme, lang, ...more })) if (value) url.searchParams.set(name, value);
  return url.toString();
}
