import type { components } from '../contracts/auth-schema';

export type SessionUser = components['schemas']['SessionUser'];

export interface SessionClient {
  /** The signed-in person, or null; refreshes an access token that has run out. Rejects when auth does not answer. */
  load(): Promise<SessionUser | null>;
  /** False: the session has ended. Rejects when auth does not answer. */
  refresh(): Promise<boolean>;
}

const TIMEOUT_MS = 5000;

/** `GET /v1/session` and its refresh (platform/contracts/auth/openapi.yaml). `authUrl` has no slash at the end. */
export function createSessionClient(authUrl: string, fetchImpl: typeof fetch = (...args) => fetch(...args)): SessionClient {
  const call = (method: 'GET' | 'POST', path: string) =>
    fetchImpl(`${authUrl}${path}`, { method, credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });

  async function read(): Promise<components['schemas']['Session']> {
    const res = await call('GET', '/v1/session');
    if (!res.ok) throw new Error(`session: ${res.status}`);
    return (await res.json()) as components['schemas']['Session'];
  }

  let refreshing: Promise<boolean> | null = null;
  /** One at a time: each refresh cookie works once. */
  const refresh = () =>
    (refreshing ??= call('POST', '/v1/session/refresh')
      .then((res) => {
        if (!res.ok && res.status !== 401) throw new Error(`refresh: ${res.status}`);
        return res.ok;
      })
      .finally(() => {
        refreshing = null;
      }));

  return {
    refresh,
    async load() {
      const first = await read();
      if (first.state !== 'expired') return first.user;
      return (await refresh()) ? (await read()).user : null;
    },
  };
}

/** Where a person signs in; `auth` sends them back to `returnTo`. */
export function signInUrl(authUrl: string, returnTo: string): string {
  return `${authUrl}/sign-in?${new URLSearchParams({ return_to: returnTo })}`;
}

/** This page without the theme and language that a link between the apps carries. */
export function returnUrl(href: string): string {
  const url = new URL(href);
  for (const key of ['theme', 'lang']) url.searchParams.delete(key);
  return url.href;
}
