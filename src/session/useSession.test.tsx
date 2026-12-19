import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SessionClient, SessionUser } from './session';
import { useSession } from './useSession';

const USER = { display_name: 'Operator One' } as SessionUser;
const focus = () => act(async () => void window.dispatchEvent(new Event('focus')));

async function setup(load: SessionClient['load'] | null) {
  const client = load ? { load, refresh: () => Promise.resolve(false) } : null;
  const hook = renderHook(() => useSession(client));
  await act(async () => {});
  return { hook, user: () => hook.result.current.user };
}

describe('useSession', () => {
  it('a visitor until auth answers, then asks again on every focus', async () => {
    const load = vi.fn<SessionClient['load']>().mockResolvedValueOnce(null).mockResolvedValueOnce(USER).mockResolvedValue(null);
    const { user, hook } = await setup(load);
    expect(user()).toBeNull();
    await focus();
    expect(user()).toBe(USER);
    await focus();
    expect(user()).toBeNull();
    hook.unmount();
    await focus();
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('auth out of reach: a visitor without a word about it, asked again on focus', async () => {
    const error = vi.spyOn(console, 'error');
    const load = vi.fn<SessionClient['load']>().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(USER).mockRejectedValue(new Error('503'));
    const { user } = await setup(load);
    expect(user()).toBeNull();
    await focus();
    expect(user()).toBe(USER);
    await focus();
    expect(user()).toBeNull();
    expect(error).not.toHaveBeenCalled();
  });

  it('end() wins over an answer that is still on its way', async () => {
    let answer!: (user: SessionUser) => void;
    const load = vi.fn<SessionClient['load']>().mockResolvedValueOnce(USER).mockImplementation(() => new Promise((r) => (answer = r)));
    const { hook, user } = await setup(load);
    await focus();
    act(() => hook.result.current.end());
    await act(async () => answer(USER));
    expect(user()).toBeNull();
  });

  it('without an auth service everybody is a visitor', async () => {
    expect((await setup(null)).user()).toBeNull();
  });
});
