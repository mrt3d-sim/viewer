export interface AppConfig {
  apiBaseUrl: string;
  wsUrl: string;
  assetsBaseUrl: string;
  webUrl: string;
  dashboardUrl: string;
  mockMode: boolean;
  mockRate: number;
  testHooks: boolean;
  /** `?capture=1`: HUD hidden but the disclaimer, dpr 2, one deterministic orbit (decision 75). */
  capture: boolean;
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

export function readConfig(env: Record<string, string | undefined>, search: string): AppConfig {
  const apiBaseUrl = nonEmpty(env['VITE_API_BASE_URL'], DEFAULT_API);
  return {
    apiBaseUrl,
    wsUrl: nonEmpty(env['VITE_WS_URL'], deriveWsUrl(apiBaseUrl)),
    assetsBaseUrl: nonEmpty(env['VITE_ASSETS_BASE_URL'], '/assets').replace(/\/+$/, ''),
    webUrl: nonEmpty(env['VITE_WEB_URL'], 'http://localhost:4321'),
    dashboardUrl: nonEmpty(env['VITE_DASHBOARD_URL'], 'http://localhost:5173'),
    mockMode: env['VITE_MOCK_MODE'] === 'true',
    mockRate: parseMockRate(search),
    testHooks: new URLSearchParams(search).get('testHooks') === '1',
    capture: new URLSearchParams(search).get('capture') === '1',
  };
}
