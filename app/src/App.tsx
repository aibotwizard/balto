// Routes (docs/ux/navigation.md, section 2) and who may see what.
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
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
import { SignInCode } from './platform/access/SignInCode';
import { CheckInbox, SignInLink } from './platform/access/SignInLink';
import { Join, JoinName, Waiting } from './platform/access/Join';
import { SignIn } from './platform/access/SignIn';
import { loadPending, ownPath } from './platform/access/flow';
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
function useAvailability(signedIn: boolean) {
  const [availability, setAvailability] = useState<Schemas['Availability']>();
  const [open, setOpen] = useState(false);
  const load = useCallback(() => {
    api.get<Schemas['Availability']>('/calendar/availability').then(setAvailability, () => undefined);
  }, []);
  useEffect(() => {
    if (signedIn) load();
  }, [signedIn, load]);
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

/** Everything behind the sign-in: a signed-out visitor goes to /signin and comes back afterwards. */
function MembersOnly() {
  const { state, signOut, refresh } = useSession();
  const location = useLocation();
  const signedIn = state.status === 'ready' && state.session.state === 'member' && state.session.member?.status === 'active';
  const availability = useAvailability(signedIn);
  if (state.status === 'loading') return <Centered><Spinner /></Centered>;
  if (state.status === 'error') return <Centered><Banner tone="danger" action={<Button size="sm" variant="secondary" onClick={() => void refresh()}>Try again</Button>}>{state.message}</Banner></Centered>;
  // An expired session returns to the page it was on. Someone who chose to sign out starts at Home.
  if (state.status === 'signed_out') return <Navigate to="/signin" replace {...(state.byChoice ? {} : { state: { from: location.pathname + location.search } })} />;
  const { session } = state;
  if (session.state === 'verified') return <Navigate to={session.verified?.purpose === 'create_team' ? '/create-team' : '/join/name'} replace />;
  if (session.state === 'waiting_for_approval' || !session.member || !session.team) return <Navigate to="/join/waiting" replace />;
  return (
    <AppShell
      member={session.member}
      teamName={session.team.name}
      onSignOut={() => void signOut()}
      onAvailability={availability.open}
      {...(availability.label ? { availability: availability.label } : {})}
      {...(availability.banner ? { banner: availability.banner } : {})}
    >
      <Outlet />
      {availability.sheet}
    </AppShell>
  );
}

/** The sign-in screens: someone who is already a member goes Home. */
function VisitorsOnly() {
  const { state } = useSession();
  const location = useLocation();
  if (state.status === 'loading') return <Centered><Spinner /></Centered>;
  // Back to the page the visitor asked for before signing in.
  // After the emailed link, which may have opened in a new tab, the page is remembered with the link asked for.
  const from = (location.state as { from?: string } | null)?.from ?? ownPath(loadPending()?.from);
  // Kept once known: the link's note is forgotten the moment the person is in, while this still renders.
  const back = useRef<string | undefined>(undefined);
  if (from) back.current = from;
  if (state.status === 'ready' && state.session.state === 'member') return <Navigate to={back.current ?? '/'} replace />;
  return <Outlet />;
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
            <Route element={<VisitorsOnly />}>
              <Route path="/signin" element={<SignIn />} />
              <Route path="/signin/sent" element={<CheckInbox />} />
              <Route path="/signin/link" element={<SignInLink />} />
              <Route path="/signin/code" element={<SignInCode />} />
              <Route path="/join/:invite" element={<Join />} />
            </Route>
            <Route path="/create-team" element={<CreateTeam />} />
            <Route path="/join/name" element={<JoinName />} />
            <Route path="/join/waiting" element={<Waiting />} />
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
