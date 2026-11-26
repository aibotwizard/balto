// Who is signed in. Every screen behind the sign-in reads it from here.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, api, type Schemas } from './api';

export type Session = Schemas['SessionInfo'];
type State = { status: 'loading' } | { status: 'signed_out'; byChoice?: boolean } | { status: 'error'; message: string } | { status: 'ready'; session: Session };

type SessionContextValue = {
  state: State;
  /** Takes the session an access call returned, or asks the API again. */
  refresh: (session?: Session) => Promise<void>;
  signOut: (everywhere?: boolean) => Promise<void>;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });

  const refresh = useCallback(async (session?: Session) => {
    if (session) {
      setState({ status: 'ready', session });
      return;
    }
    try {
      setState({ status: 'ready', session: await api.get<Session>('/session') });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setState({ status: 'signed_out' });
      else setState({ status: 'error', message: error instanceof ApiError ? error.message : 'Balto cannot be reached.' });
    }
  }, []);

  const signOut = useCallback(async (everywhere = false) => {
    await api.post('/auth/signout', { everywhere }).catch(() => undefined);
    setState({ status: 'signed_out', byChoice: true });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo(() => ({ state, refresh, signOut }), [state, refresh, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession needs a SessionProvider');
  return value;
}

/** The signed-in member. Only for screens inside the shell, which renders them for members only. */
export function useMember(): { member: Schemas['Member']; team: { id: string; name: string }; isAdmin: boolean } {
  const { state } = useSession();
  if (state.status !== 'ready' || !state.session.member || !state.session.team) throw new Error('No member is signed in');
  return { member: state.session.member, team: state.session.team, isAdmin: state.session.member.role === 'admin' };
}
