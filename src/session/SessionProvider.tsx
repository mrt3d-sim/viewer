import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { SessionClient } from './session';
import { useSession, type SessionView } from './useSession';

type Session = SessionView & Pick<SessionClient, 'refresh'>;

const noRefresh = () => Promise.resolve(false);
/** Without a provider everybody is a visitor. */
const SessionContext = createContext<Session>({ user: null, ended: false, reload: () => undefined, end: () => undefined, refresh: noRefresh });

/** `client` null: no auth service, nobody can sign in. */
export function SessionProvider({ client, children }: { client: SessionClient | null; children: ReactNode }) {
  const view = useSession(client);
  const value = useMemo(() => ({ ...view, refresh: client?.refresh ?? noRefresh }), [view, client]);
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSessionContext(): Session {
  return useContext(SessionContext);
}
