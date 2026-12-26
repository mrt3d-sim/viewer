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
      authUrl: '',
      mockMode: false,
      mockRate: 1,
      testHooks: false,
      capture: false,
      pmFixture: false,
      focus: null,
      floor: null,
      world: true,
      cinema: false,
      replay: null,
      version: 'dev',
    });
  });

  it('knows the commit it was built from by its short hash', () => {
    expect(readConfig({ VITE_VERSION: 'a5b397524da8b0ab2ad5c69c5ac5ae24f7b0df31' }, '').version).toBe('a5b3975');
    // An argument that the Docker build was not given is empty.
    expect(readConfig({ VITE_VERSION: '' }, '').version).toBe('dev');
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
    expect(readConfig({ VITE_WEB_URL: 'http://w/' }, '').webUrl).toBe('http://w');
    expect(cfg.dashboardUrl).toBe('http://d');
  });

  it('parses mock mode', () => {
    expect(readConfig({ VITE_MOCK_MODE: 'true' }, '').mockMode).toBe(true);
    expect(readConfig({ VITE_MOCK_MODE: 'false' }, '').mockMode).toBe(false);
    expect(readConfig({ VITE_MOCK_MODE: '' }, '').mockMode).toBe(false);
  });

  it('reads the auth url; a recording and the capture orbit have none', () => {
    const env = { VITE_AUTH_URL: 'http://a/' };
    expect(readConfig(env, '').authUrl).toBe('http://a');
    expect(readConfig({ ...env, VITE_MOCK_MODE: 'true' }, '').authUrl).toBe('');
    expect(readConfig(env, '?capture=1').authUrl).toBe('');
  });

  it('parses mockRate from query, falling back to 1', () => {
    expect(readConfig({}, '?mockRate=10').mockRate).toBe(10);
    expect(readConfig({}, '?mockRate=0').mockRate).toBe(1);
    expect(readConfig({}, '?mockRate=abc').mockRate).toBe(1);
  });

  it('shows the streets round the station unless asked not to', () => {
    expect(readConfig({}, '?world=0').world).toBe(false);
    for (const search of ['?world=1', '?world=', '?world=false']) expect(readConfig({}, search).world, search).toBe(true);
  });

  it('plays the shot at the roundabout for its link, unless an object is asked for or there are no streets', () => {
    expect(readConfig({}, '?cinema=1').cinema).toBe(true);
    for (const search of ['', '?cinema=', '?cinema=0', '?cinema=1&world=0', '?cinema=1&focus=ESC-P2', '?cinema=1&capture=1']) expect(readConfig({}, search).cinema, search).toBe(false);
  });

  it('enables test hooks from query', () => {
    expect(readConfig({}, '?testHooks=1').testHooks).toBe(true);
    expect(readConfig({}, '?testHooks=0').testHooks).toBe(false);
  });

  it('reads an id-shaped focus, beside the other parameters', () => {
    expect(readConfig({}, '?focus=ESC-P2').focus).toBe('ESC-P2');
    expect(readConfig({}, '?mockRate=10&focus=TS-11&testHooks=1')).toMatchObject({ focus: 'TS-11', mockRate: 10, testHooks: true });
  });

  it.each(['', '?focus=', '?focus=esc-p2', '?focus=%3Cscript%3E', '?focus=ESC-P2%20', '?focus=ESC-P2%0A', '?focus=..%2F..', `?focus=${'A'.repeat(33)}`, '?focus=%E0%A4%A'])(
    'ignores a missing or malformed focus: %s',
    (search) => {
      expect(readConfig({}, search).focus).toBeNull();
    },
  );

  it('plays the 16:30 fixture only for fixture=pm', () => {
    expect(readConfig({}, '?capture=1&fixture=pm').pmFixture).toBe(true);
    expect(readConfig({}, '?fixture=am').pmFixture).toBe(false);
    expect(readConfig({}, '').pmFixture).toBe(false);
  });

  it('reads a floor to open on; an object to fly to wins', () => {
    for (const floor of ['street', 'concourse', 'platform', 'all']) expect(readConfig({}, `?floor=${floor}`).floor).toBe(floor);
    for (const search of ['', '?floor=', '?floor=Platform', '?floor=roof', '?floor=platform%20', '?focus=ESC-P2&floor=street', '?capture=1&floor=street']) {
      expect(readConfig({}, search).floor, search).toBeNull();
    }
    expect(readConfig({}, '?focus=nonsense&floor=platform').floor, 'a focus that does not count').toBe('platform');
  });

  it('capture mode ignores focus', () => {
    expect(readConfig({}, '?capture=1&focus=ESC-P2').focus).toBeNull();
  });

  it.each([
    ['?replay=1797900000&focus=TS-16', { show: 'peak', t0: 1797900000 }],
    ['?carfree=1797900000&focus=TS-12', { show: 'sunday', t0: 1797900000 }],
    ['?replay=off&carfree=1', { show: 'sunday', t0: 1 }],
    ['?replay=2&carfree=1', { show: 'peak', t0: 2 }],
    ['?carfree=today', null],
    ['', null],
    ['?replay=off', null],
    ['?replay=', null],
    ['?replay=on', null],
    ['?replay=-5', null],
    ['?replay=1.5', null],
    ['?replay=1e9', null],
    ['?replay=999999999999', null],
    ['?capture=1&replay=1797900000', null],
  ])('replay: %s; without a moment of a recording it is real time', (search, replay) => {
    expect(readConfig({}, search).replay).toEqual(replay);
  });

  it('removes trailing slashes from the assets base url', () => {
    expect(readConfig({ VITE_ASSETS_BASE_URL: 'http://a/assets/' }, '').assetsBaseUrl).toBe('http://a/assets');
  });
});
