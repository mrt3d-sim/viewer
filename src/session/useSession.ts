import { createContext, useCallback, useEffect, useRef, useState } from 'react';
import type { SessionClient, SessionUser } from './session';

/** null: no auth service, everybody is a visitor. */
export const SessionContext = createContext<SessionClient | null>(null);

export interface SessionView {
  /** null for a visitor, also until auth has answered and while it does not answer. */
  user: SessionUser | null;
  /** Asks auth again, after a refusal that says the rights have changed. */
  reload(): void;
  /** The api refused the token and a refresh did not help. */
  end(): void;
}

/** Who is signed in, here or in another app: asked when the caller appears and whenever the tab gets the focus, never without a client. */
export function useSession(client: SessionClient | null): SessionView {
  const [user, setUser] = useState<SessionUser | null>(null);
  const asked = useRef(0);
  const reload = useCallback(() => {
    if (!client) return;
    const n = ++asked.current;
    const settle = (next: SessionUser | null) => {
      if (n === asked.current) setUser(next);
    };
    client.load().then(settle, () => settle(null));
  }, [client]);
  const end = useCallback(() => {
    asked.current += 1;
    setUser(null);
  }, []);
  useEffect(() => {
    reload();
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [reload]);
  return { user, reload, end };
}
