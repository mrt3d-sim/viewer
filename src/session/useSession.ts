import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { returnUrl, type SessionClient, type SessionUser } from './session';

export interface SessionState {
  /** undefined until auth has answered once; null for a visitor, also while auth does not answer. */
  user: SessionUser | null | undefined;
  /** Somebody was signed in on this page, and no longer is. */
  ended: boolean;
}

export interface SessionView extends SessionState {
  /** Asks auth again, after a refusal that says the rights have changed. */
  reload(): void;
  /** The api refused the token and a refresh did not help. */
  end(): void;
}

/** Who is signed in: asked at the start and whenever the tab gets the focus. Without a client nobody can be. */
export function useSession(client: SessionClient | null): SessionView {
  const [state, setState] = useState<SessionState>({ user: client ? undefined : null, ended: false });
  const asked = useRef(0);
  const reload = useCallback(() => {
    if (!client) return;
    const n = ++asked.current;
    const settle = (next: (s: SessionState) => SessionState) => {
      if (n === asked.current) setState(next);
    };
    client.load().then(
      (user) => settle((s) => ({ user, ended: user === null && (s.ended || Boolean(s.user)) })),
      () => settle((s) => ({ user: null, ended: s.ended })),
    );
  }, [client]);
  const end = useCallback(() => {
    asked.current += 1;
    setState({ user: null, ended: true });
  }, []);
  useEffect(() => {
    reload();
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [reload]);
  return useMemo(() => ({ ...state, reload, end }), [state, reload, end]);
}

function subscribe(fn: () => void): () => void {
  window.addEventListener('hashchange', fn);
  return () => window.removeEventListener('hashchange', fn);
}

/** The address to come back to, hash included. */
export function useReturnUrl(): string {
  return useSyncExternalStore(subscribe, () => returnUrl(location.href));
}
