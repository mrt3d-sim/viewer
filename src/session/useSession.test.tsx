import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SessionClient, SessionUser } from './session';
import { useReturnUrl, useSession } from './useSession';

const USER = { display_name: 'Operator One' } as SessionUser;
const focus = () => act(async () => void window.dispatchEvent(new Event('focus')));

async function setup(load: SessionClient['load'] | null) {
  const client = load ? { load, refresh: () => Promise.resolve(false) } : null;
  const hook = renderHook(() => useSession(client));
  const first = { ...hook.result.current };
  await act(async () => {});
  return { first, hook, now: () => ({ user: hook.result.current.user, ended: hook.result.current.ended }) };
}

describe('useSession', () => {
  it('is unknown until auth answers, then asks again on every focus', async () => {
    const load = vi.fn<SessionClient['load']>().mockResolvedValueOnce(null).mockResolvedValue(USER);
    const { first, now, hook } = await setup(load);
    expect(first.user).toBeUndefined();
    expect(now()).toEqual({ user: null, ended: false });
    await focus();
    expect(now()).toEqual({ user: USER, ended: false });
    hook.unmount();
    await focus();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a session that runs out is an ended one, until the next sign-in', async () => {
    const load = vi.fn<SessionClient['load']>().mockResolvedValueOnce(USER).mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValue(USER);
    const { now } = await setup(load);
    await focus();
    await focus();
    expect(now()).toEqual({ user: null, ended: true });
    await focus();
    expect(now()).toEqual({ user: USER, ended: false });
  });

  it('auth out of reach: a visitor without a word about it, asked again on focus', async () => {
    const error = vi.spyOn(console, 'error');
    const load = vi.fn<SessionClient['load']>().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(USER).mockRejectedValue(new Error('503'));
    const { now } = await setup(load);
    expect(now()).toEqual({ user: null, ended: false });
    await focus();
    expect(now().user).toBe(USER);
    await focus();
    expect(now()).toEqual({ user: null, ended: false });
    expect(error).not.toHaveBeenCalled();
  });

  it('end() wins over an answer that is still on its way', async () => {
    let answer!: (user: SessionUser) => void;
    const load = vi.fn<SessionClient['load']>().mockResolvedValueOnce(USER).mockImplementation(() => new Promise((r) => (answer = r)));
    const { hook, now } = await setup(load);
    await focus();
    act(() => hook.result.current.end());
    await act(async () => answer(USER));
    expect(now()).toEqual({ user: null, ended: true });
  });

  it('without an auth service everybody is a visitor', async () => {
    expect((await setup(null)).first).toMatchObject({ user: null, ended: false });
  });
});

it('useReturnUrl follows the hash', () => {
  location.hash = '#trains';
  const { result } = renderHook(() => useReturnUrl());
  act(() => {
    location.hash = '#controls';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  expect(result.current).toBe(location.href);
  location.hash = '';
});
