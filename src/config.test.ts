import { describe, expect, it } from 'vitest';
import { readConfig } from './config';

describe('readConfig', () => {
  it('returns defaults for empty env', () => {
    expect(readConfig({}, '')).toEqual({
      apiBaseUrl: 'http://localhost:8080',
      wsUrl: 'ws://localhost:8080/api/v1/stream',
      assetsBaseUrl: '/assets',
      webUrl: 'http://localhost:4321',
      dashboardUrl: 'http://localhost:5173',
      mockMode: false,
      mockRate: 1,
      testHooks: false,
      capture: false,
    });
  });

  it('derives wss url from https api base', () => {
    expect(readConfig({ VITE_API_BASE_URL: 'https://h:9' }, '').wsUrl).toBe('wss://h:9/api/v1/stream');
  });

  it('prefers explicit VITE_WS_URL', () => {
    expect(readConfig({ VITE_API_BASE_URL: 'https://h:9', VITE_WS_URL: 'ws://x/y' }, '').wsUrl).toBe('ws://x/y');
  });

  it('reads web and dashboard urls', () => {
    const cfg = readConfig({ VITE_WEB_URL: 'http://w', VITE_DASHBOARD_URL: 'http://d' }, '');
    expect(cfg.webUrl).toBe('http://w');
    expect(cfg.dashboardUrl).toBe('http://d');
  });

  it('parses mock mode', () => {
    expect(readConfig({ VITE_MOCK_MODE: 'true' }, '').mockMode).toBe(true);
    expect(readConfig({ VITE_MOCK_MODE: 'false' }, '').mockMode).toBe(false);
    expect(readConfig({ VITE_MOCK_MODE: '' }, '').mockMode).toBe(false);
  });

  it('parses mockRate from query, falling back to 1', () => {
    expect(readConfig({}, '?mockRate=10').mockRate).toBe(10);
    expect(readConfig({}, '?mockRate=0').mockRate).toBe(1);
    expect(readConfig({}, '?mockRate=abc').mockRate).toBe(1);
  });

  it('enables test hooks from query', () => {
    expect(readConfig({}, '?testHooks=1').testHooks).toBe(true);
    expect(readConfig({}, '?testHooks=0').testHooks).toBe(false);
  });

  it('removes trailing slashes from the assets base url', () => {
    expect(readConfig({ VITE_ASSETS_BASE_URL: 'http://a/assets/' }, '').assetsBaseUrl).toBe('http://a/assets');
  });
});
