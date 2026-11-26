// Routes (docs/ux/navigation.md, section 2) and who may see what.
import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Banner, Button, Spinner } from './design_system';
import { Agreement } from './features/agreement/Agreement';
import { AvailabilitySheet, availabilityLabel } from './features/calendar/AvailabilitySheet';
import { MyCalendar } from './features/calendar/MyCalendar';
import { TeamCalendar } from './features/calendar/TeamCalendar';
import { Home } from './features/home/Home';
import { Mine } from './features/home/Mine';
import { Insights } from './features/insights/Insights';
import { Members } from './features/members/Members';
import { MrCard } from './features/mr_card/MrCard';
import { PlanScreen } from './features/plans/Plan';
import { PlanEditor } from './features/plans/PlanEditor';
import { Plans } from './features/plans/Plans';
import { Projects } from './features/projects/Projects';
import { Queue } from './features/queue/Queue';
import { Partner } from './features/settings/Partner';
import { Profile, Tokens } from './features/settings/Settings';
import { Attention, TeamSetup } from './features/setup/TeamSetup';
import { CreateTeam } from './platform/access/CreateTeam';
import { DeviceJoin } from './platform/access/DeviceJoin';
import { JoinTeam } from './platform/access/JoinTeam';
import { Start } from './platform/access/Start';
import { api, type Schemas } from './platform/api';
import { SessionProvider, useSession } from './platform/session';
import { AppShell, AuthLayout } from './platform/shell';

const Gallery = lazy(() => import('./design_system/Gallery').then((m) => ({ default: m.Gallery })));

function Centered({ children }: { children: ReactNode }) {
  return <AuthLayout title="Balto">{children}</AuthLayout>;
}

/**
 * The member's availability for the shell, read once and after each change, and the sheet the
 * avatar opens (UC-12 A2). At capacity for too long asks for a confirmation on opening (UC-12 E3).
 */
function useAvailability(teamId: string | undefined) {
  const [availability, setAvailability] = useState<Schemas['Availability']>();
  const [open, setOpen] = useState(false);
  const load = useCallback(() => {
    api.get<Schemas['Availability']>('/calendar/availability').then(setAvailability, () => undefined);
  }, []);
  useEffect(() => {
    setAvailability(undefined);
    if (teamId) load();
  }, [teamId, load]);
  const sheet = (
    <AvailabilitySheet
      open={open}
      onClose={() => {
        setOpen(false);
        load();
      }}
      onChanged={setAvailability}
    />
  );
  const banner = availability?.confirmCapacity ? (
    <Banner tone="warn" title="Still at capacity?" action={<Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Review</Button>}>
      You have been at capacity for more than five working days. You get no new reviews as next developer.
    </Banner>
  ) : undefined;
  return { label: availability ? availabilityLabel(availability) : undefined, open: () => setOpen(true), sheet, banner };
}

/** Everything behind a team: a tab with no team open goes to /start and comes back afterwards. */
function MembersOnly() {
  const { state, teams, refresh, switchTeam, forgetDevice } = useSession();
  const location = useLocation();
  const availability = useAvailability(state.status === 'ready' ? state.session.team.id : undefined);
  if (state.status === 'loading') return <Centered><Spinner /></Centered>;
  if (state.status === 'error') return <Centered><Banner tone="danger" action={<Button size="sm" variant="secondary" onClick={() => void refresh()}>Try again</Button>}>{state.message}</Banner></Centered>;
  // Without a team the visitor returns to the page they asked for. Someone who chose to leave starts afresh.
  if (state.status === 'signed_out') return <Navigate to="/start" replace {...(state.byChoice || state.notice ? {} : { state: { from: location.pathname + location.search } })} />;
  const { session } = state;
  return (
    <AppShell
      member={session.member}
      teamName={session.team.name}
      teams={teams.map((t) => ({ teamId: t.teamId, teamName: t.teamName }))}
      currentTeamId={session.team.id}
      onSwitchTeam={(teamId) => void switchTeam(teamId)}
      onForgetDevice={forgetDevice}
      onAvailability={availability.open}
      {...(availability.label ? { availability: availability.label } : {})}
      {...(availability.banner ? { banner: availability.banner } : {})}
    >
      {/* Another team opened in this tab draws every screen afresh, with that team's data. */}
      <Outlet key={session.team.id} />
      {availability.sheet}
    </AppShell>
  );
}

function NoAccess() {
  return <Banner tone="info" action={<a href="/">Home</a>}>You do not have access to this.</Banner>;
}

export function App() {
  return (
    <SessionProvider>
      <BrowserRouter>
        <Suspense fallback={<Spinner />}>
          <Routes>
            <Route path="/start" element={<Start />} />
            <Route path="/create-team" element={<CreateTeam />} />
            <Route path="/join/:teamId" element={<JoinTeam />} />
            <Route path="/device/:teamId" element={<DeviceJoin />} />
            <Route path="/_gallery" element={<Gallery />} />
            <Route element={<MembersOnly />}>
              <Route path="/" element={<Navigate to="/queue" replace />} />
              <Route path="/queue" element={<Queue />} />
              <Route path="/mine" element={<Mine />} />
              <Route path="/all" element={<Home />} />
              <Route path="/mr/:id" element={<MrCard />} />
              <Route path="/plans" element={<Plans view="lead" />} />
              <Route path="/plans/sparring" element={<Plans view="spar" />} />
              <Route path="/plans/new" element={<PlanEditor />} />
              <Route path="/plans/:id" element={<PlanScreen />} />
              <Route path="/plans/:id/edit" element={<PlanEditor />} />
              <Route path="/calendar" element={<MyCalendar />} />
              <Route path="/calendar/team" element={<TeamCalendar />} />
              <Route path="/members" element={<Members />} />
              <Route path="/projects" element={<Projects />} />
              <Route path="/insights" element={<Insights />} />
              <Route path="/settings" element={<Profile />} />
              <Route path="/settings/tokens" element={<Tokens />} />
              <Route path="/settings/partner" element={<Partner />} />
              <Route path="/team/setup" element={<TeamSetup />} />
              <Route path="/team/agreement" element={<Agreement />} />
              <Route path="/team/attention" element={<Attention />} />
              <Route path="*" element={<NoAccess />} />
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
    </SessionProvider>
  );
}
