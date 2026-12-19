import { describe, expect, it, vi } from 'vitest';
import { createSessionClient } from './session';

const USER = { id: 'u', login: 'operator.one', display_name: 'Operator One', roles: ['operator'], permissions: ['sim.control'], admin_url: null, expires_at: '2026-12-19T09:10:00Z' };
const state = (s: string, user: object | null = null) => new Response(JSON.stringify({ state: s, user }));
const ended = () => new Response('{"reason":"session_ended","message":"m"}', { status: 401 });

function setup(...answers: (Response | Error)[]) {
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const next = answers.shift();
    if (next instanceof Error || !next) throw next ?? new Error(`unexpected ${init.method} ${url}`);
    return next;
  });
  const sent = () => fetchMock.mock.calls.map(([url, init]) => `${init.method} ${url.replace('http://auth.test', '')}`);
  return { client: createSessionClient('http://auth.test', fetchMock as unknown as typeof fetch), fetchMock, sent };
}

describe('session client', () => {
  it('asks with the cookies who is signed in', async () => {
    const { client, fetchMock, sent } = setup(state('signed_in', USER));
    expect(await client.load()).toEqual(USER);
    expect(sent()).toEqual(['GET /v1/session']);
    expect(fetchMock.mock.calls[0]![1].credentials).toBe('include');
  });

  it('a visitor is no error and needs no refresh', async () => {
    const { client, sent } = setup(state('signed_out'));
    expect(await client.load()).toBeNull();
    expect(sent()).toEqual(['GET /v1/session']);
  });

  it('expired: refreshes once and asks again', async () => {
    const { client, sent } = setup(state('expired'), new Response(null, { status: 204 }), state('signed_in', USER));
    expect(await client.load()).toEqual(USER);
    expect(sent()).toEqual(['GET /v1/session', 'POST /v1/session/refresh', 'GET /v1/session']);
  });

  it('expired for good: a visitor', async () => {
    const { client, sent } = setup(state('expired'), ended());
    expect(await client.load()).toBeNull();
    expect(sent()).toHaveLength(2);
  });

  it.each([
    ['does not answer', [new TypeError('Failed to fetch')]],
    ['has no database', [new Response('{}', { status: 503 })]],
    ['limits the refresh', [state('expired'), new Response('{}', { status: 429 })]],
  ])('rejects when auth %s', async (_name, answers) => {
    await expect(setup(...answers).client.load()).rejects.toThrow();
  });

  it('two callers share one refresh: its cookie works once', async () => {
    const { client, sent } = setup(new Response(null, { status: 204 }), ended());
    expect(await Promise.all([client.refresh(), client.refresh()])).toEqual([true, true]);
    expect(sent()).toHaveLength(1);
    expect(await client.refresh()).toBe(false);
  });
});
