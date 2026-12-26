import { afterEach, describe, expect, it, vi } from 'vitest';
import { makePast, makeSnapshot } from '../state/testMessages';
import { loadPast } from './past';

const answer = (r: () => Promise<Response>) => {
  const fetchMock = vi.fn<typeof fetch>(r);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};
const load = () => loadPast('https://api.example', new AbortController().signal);

afterEach(() => vi.unstubAllGlobals());

describe('loadPast', () => {
  it('asks the api for the state with its history', async () => {
    const past = makePast();
    const fetchMock = answer(() => Promise.resolve(Response.json(past)));
    expect(await load()).toEqual(past);
    expect(String(fetchMock.mock.calls[0]![0])).toBe('https://api.example/api/v1/state?history=true');
  });

  it.each([
    ['an api older than contract 0.5.0', () => Promise.resolve(Response.json(makeSnapshot()))],
    ['no state yet', () => Promise.resolve(Response.json({ reason: 'state_unavailable', message: '' }, { status: 503 }))],
    ['no JSON', () => Promise.resolve(new Response('<!doctype html>'))],
    ['no network', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('%s: nothing is known', async (_name, r) => {
    answer(r);
    expect(await load()).toBeUndefined();
  });
});
