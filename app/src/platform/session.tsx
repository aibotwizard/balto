// Who this tab is, in which team. The device keeps a member token per team (teams_store.ts);
// the session is what `GET /api/app/session` answers for the team this tab has open.
// Every screen behind the shell reads it from here.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, apiFor, onTokenRefused, type Schemas } from './api';
import { activeTeam, findTeam, forgetTeam, listTeams, saveTeam, setActiveTeam, updateTeam, type TeamEntry } from './teams_store';

export type Session = Schemas['SessionInfo'];
type State =
  | { status: 'loading' }
  /** No team open in this tab. `notice` says why, when it was not the person's choice to have none. */
  | { status: 'signed_out'; notice?: string; byChoice?: boolean }
  | { status: 'error'; message: string }
  | { status: 'ready'; session: Session };

type SessionContextValue = {
  state: State;
  /** The device's teams, the most recently opened first. */
  teams: TeamEntry[];
  /** Asks the API again for the team this tab has open. */
  refresh: () => Promise<void>;
  /** Opens another of the device's teams in this tab. */
  switchTeam: (teamId: string) => Promise<void>;
  /** Keeps what creating a team, joining it or a device link gave, and opens that team. */
  enter: (granted: Schemas['AccessGranted'], joinLink?: string | null) => Session;
  /** Leaves the open team for good. Refusals (the last admin) are thrown. */
  leave: () => Promise<void>;
  /** Ends this device's access to the open team; the person stays in it. */
  forgetDevice: () => Promise<void>;
  /** Changes this device's entry for a team, for example after a new join link. */
  updateDeviceTeam: (teamId: string, patch: Partial<Omit<TeamEntry, 'teamId'>>) => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

const later = (a: string, b: string) => (Date.parse(a) >= Date.parse(b) ? a : b);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [teams, setTeams] = useState<TeamEntry[]>(() => listTeams());
  // Only the answer to the latest request counts: a slow answer for a team left behind is dropped.
  const attempt = useRef(0);
  const shown = useRef<string | null>(null);

  const reloadTeams = useCallback(() => setTeams(listTeams()), []);

  const refresh = useCallback(async () => {
    const mine = ++attempt.current;
    const team = activeTeam();
    if (!team) {
      shown.current = null;
      setState({ status: 'signed_out' });
      return;
    }
    shown.current = team.teamId;
    try {
      const session = await apiFor(team.teamId).get<Session>('/session');
      if (mine !== attempt.current) return;
      updateTeam(team.teamId, {
        teamName: session.team.name,
        memberId: session.member.id,
        firstName: session.member.firstName,
        lastName: session.member.lastName,
        avatarUrl: session.member.avatarUrl,
      });
      reloadTeams();
      setState({ status: 'ready', session });
    } catch (error) {
      if (mine !== attempt.current) return;
      // A refused token is handled by the listener below.
      if (error instanceof ApiError && error.status === 401) return;
      setState({ status: 'error', message: error instanceof ApiError ? error.message : 'Balto cannot be reached.' });
    }
  }, [reloadTeams]);

  const switchTeam = useCallback(
    async (teamId: string) => {
      if (!setActiveTeam(teamId)) return;
      reloadTeams();
      setState({ status: 'loading' });
      await refresh();
    },
    [refresh, reloadTeams],
  );

  const enter = useCallback(
    (granted: Schemas['AccessGranted'], joinLink?: string | null) => {
      const now = new Date().toISOString();
      const teamId = granted.team.id;
      const existing = findTeam(teamId);
      const newLink = joinLink ?? granted.joinLink;
      saveTeam({
        teamId,
        teamName: granted.team.name,
        memberId: granted.member.id,
        firstName: granted.member.firstName,
        lastName: granted.member.lastName,
        avatarUrl: granted.member.avatarUrl,
        memberToken: granted.memberToken,
        joinLink: newLink ?? existing?.joinLink ?? null,
        joinLinkSavedAt: newLink ? now : (existing?.joinLinkSavedAt ?? null),
        joinedAt: existing?.joinedAt ?? now,
        lastOpenedAt: now,
      });
      setActiveTeam(teamId);
      reloadTeams();
      attempt.current += 1;
      const session: Session = { state: 'member', member: granted.member, team: granted.team };
      shown.current = teamId;
      setState({ status: 'ready', session });
      if (newLink) {
        // The link just worked, so it is the team's current one: note the server's time of it,
        // which a device clock running late would otherwise place before the link was made.
        apiFor(teamId)
          .get<Schemas['Team']>('/team')
          .then((team) => {
            const saved = findTeam(teamId);
            if (saved?.joinLink === newLink && saved.joinLinkSavedAt) {
              updateTeam(teamId, { joinLinkSavedAt: later(saved.joinLinkSavedAt, team.joinLinkChangedAt) });
              reloadTeams();
            }
          })
          .catch(() => undefined);
      }
      return session;
    },
    [reloadTeams],
  );

  const leave = useCallback(async () => {
    const team = activeTeam();
    if (!team) return;
    await apiFor(team.teamId).post('/leave');
    forgetTeam(team.teamId);
    reloadTeams();
    attempt.current += 1;
    shown.current = null;
    setState({ status: 'signed_out', byChoice: true, notice: `You left ${team.teamName}.` });
  }, [reloadTeams]);

  const forgetDevice = useCallback(async () => {
    const team = activeTeam();
    if (!team) return;
    try {
      await apiFor(team.teamId).post('/session/end');
    } catch (error) {
      // Already refused: the token no longer works, which is what was asked for.
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    }
    forgetTeam(team.teamId);
    reloadTeams();
    attempt.current += 1;
    shown.current = null;
    setState({ status: 'signed_out', byChoice: true, notice: `This device no longer opens ${team.teamName}.` });
  }, [reloadTeams]);

  const updateDeviceTeam = useCallback(
    (teamId: string, patch: Partial<Omit<TeamEntry, 'teamId'>>) => {
      updateTeam(teamId, patch);
      reloadTeams();
    },
    [reloadTeams],
  );

  // The server refused a token: api.ts has forgotten the team. When it is the team on screen, leave it.
  const teamsRef = useRef(teams);
  teamsRef.current = teams;
  useEffect(
    () =>
      onTokenRefused((teamId) => {
        const name = teamsRef.current.find((t) => t.teamId === teamId)?.teamName;
        reloadTeams();
        if (shown.current !== null && shown.current !== teamId) return;
        attempt.current += 1;
        shown.current = null;
        setState({
          status: 'signed_out',
          notice: `This device is no longer in ${name ?? 'the team'}. Ask a teammate for the team link to join again.`,
        });
      }),
    [reloadTeams],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ state, teams, refresh, switchTeam, enter, leave, forgetDevice, updateDeviceTeam }),
    [state, teams, refresh, switchTeam, enter, leave, forgetDevice, updateDeviceTeam],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession needs a SessionProvider');
  return value;
}

/** The member of the open team. Only for screens inside the shell, which renders them for members only. */
export function useMember(): { member: Schemas['Member']; team: { id: string; name: string }; isAdmin: boolean } {
  const { state } = useSession();
  if (state.status !== 'ready') throw new Error('No team is open');
  return { member: state.session.member, team: state.session.team, isAdmin: state.session.member.role === 'admin' };
}
