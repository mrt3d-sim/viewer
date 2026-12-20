import { describe, expect, it } from 'vitest';
import { liveEnv } from '../e2e/live-env';

const all = { VIEWER_URL: 'http://h:1', DASHBOARD_URL: 'http://h:2', API_BASE_URL: 'http://h:3', AUTH_URL: 'http://h:4', DEMO_BEARER: 'b', COMPOSE_PROJECT_NAME: 'p' };

describe('live tests have no default stack (decision 278)', () => {
  it.each(Object.keys(all))('refuse without %s, and name it', (name) => {
    expect(() => liveEnv({ ...all, [name]: undefined })).toThrow(`Live tests refuse to run without ${name} `);
    expect(() => liveEnv({ ...all, [name]: '' })).toThrow(`Live tests refuse to run without ${name} `);
  });

  it('name everything that is missing at once', () => {
    expect(() => liveEnv({})).toThrow(Object.keys(all).join(', '));
  });

  it('take the addresses as they are given', () => {
    expect(liveEnv(all)).toEqual({ viewer: 'http://h:1', dashboard: 'http://h:2', api: 'http://h:3', auth: 'http://h:4', bearer: 'b' });
  });
});
