import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { SessionProvider, useSession } from '../session';
import { ACTIVE_KEY, TEAMS_KEY, findTeam, listTeams, resetTeamsMemory, saveTeam, type TeamEntry } from '../teams_store';
import { CreateTeam } from './CreateTeam';
import { DeviceJoin } from './DeviceJoin';
import { JoinTeam } from './JoinTeam';
import { Start } from './Start';
import { prepareAvatar } from './avatar_image';
import { resetLinkSecrets } from './links';

vi.mock('./avatar_image', async (original) => ({
  ...(await original<typeof import('./avatar_image')>()),
  prepareAvatar: vi.fn(),
}));

const member = (id: string, firstName: string, lastName: string, role: 'admin' | 'member' = 'member') => ({
  id,
  firstName,
  lastName,
  role,
  status: 'active' as const,
  avatarUrl: null,
  gitlabUsername: null,
  projectIds: [],
  extensionConnected: false,
  extensionLastReportAt: null,
  problems: [],
});

const granted = (teamId: string, teamName: string, who: ReturnType<typeof member>, joinLink: string | null) => ({
  team: { id: teamId, name: teamName },
  member: who,
  memberToken: `bm_token_${who.id}`,
  joinLink,
});

function entry(teamId: string, overrides: Partial<TeamEntry> = {}): TeamEntry {
  return {
    teamId,
    teamName: `Team ${teamId}`,
    memberId: `m-${teamId}`,
    firstName: 'Teo',
    lastName: 'Marin',
    avatarUrl: null,
    memberToken: `bm_${teamId}`,
    joinLink: null,
    joinLinkSavedAt: null,
    joinedAt: '2026-11-20T09:00:00.000Z',
    lastOpenedAt: '2026-11-20T09:00:00.000Z',
    ...overrides,
  };
}

// A small stand-in for Balto's API: answers by method and path, and keeps what it was sent.
type Answer = [number, unknown];
let routes: Record<string, (body: unknown, auth: string | undefined) => Answer>;
let requests: { method: string; path: string; body: unknown; auth: string | undefined }[];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetTeamsMemory();
  resetLinkSecrets();
  requests = [];
  routes = {};
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
      const body: unknown = init.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ method, path, body, auth });
      const handler = routes[`${method} ${path}`];
      const [status, answer] = handler ? handler(body, auth) : [404, { error: 'not_found', message: 'Not found.' }];
      return new Response(JSON.stringify(answer), { status });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.hash}</output>;
}

function Queue() {
  const { state } = useSession();
  return <h1>{state.status === 'ready' ? `Queue of ${state.session.member.firstName} in ${state.session.team.name}` : `Queue (${state.status})`}</h1>;
}

function screens(at: string) {
  return render(
    <SessionProvider>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/start" element={<Start />} />
          <Route path="/create-team" element={<CreateTeam />} />
          <Route path="/join/:teamId" element={<JoinTeam />} />
          <Route path="/device/:teamId" element={<DeviceJoin />} />
          <Route path="/queue" element={<Queue />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </SessionProvider>,
  );
}

const sentTo = (method: string, path: string) => requests.filter((r) => r.method === method && r.path === path);

describe('Start', () => {
  it("lists the device's teams, the most recently opened first, and opens one in this tab", async () => {
    saveTeam(entry('t1', { teamName: 'Payments', lastOpenedAt: '2026-11-20T09:00:00.000Z' }));
    saveTeam(entry('t2', { teamName: 'Search', firstName: 'Ana', lastOpenedAt: '2026-11-24T09:00:00.000Z' }));
    routes['GET /api/app/session'] = (_body, auth) =>
      auth === 'Bearer bm_t1' ? [200, { state: 'member', member: member('m-t1', 'Teo', 'Marin'), team: { id: 't1', name: 'Payments' } }] : [200, { state: 'member', member: member('m-t2', 'Ana', 'Marin'), team: { id: 't2', name: 'Search' } }];
    screens('/start');
    const list = screen.getByRole('region', { name: 'Your teams on this device' });
    const buttons = within(list).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual([expect.stringContaining('Search'), expect.stringContaining('Payments')]);
    await userEvent.click(within(list).getByRole('button', { name: /Payments/ }));
    expect(await screen.findByRole('heading', { name: 'Queue of Teo in Payments' })).toBeInTheDocument();
    expect(sessionStorage.getItem(ACTIVE_KEY)).toBe('t1');
    expect(sentTo('GET', '/api/app/session').at(-1)?.auth).toBe('Bearer bm_t1');
  });

  it('a device without teams says what Balto does and offers to create a team', () => {
    screens('/start');
    expect(screen.getByRole('heading', { level: 1, name: 'Never wonder whose move it is' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your teams on this device' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Create a team' })[0]).toHaveAttribute('href', '/create-team');
    expect(screen.getByRole('region', { name: 'How it works' })).toBeInTheDocument();
  });

  it('UC-27 A3: a team link opens by itself, so the field to paste one waits behind a button', async () => {
    screens('/start');
    expect(screen.queryByLabelText('Team link')).not.toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Paste a team link' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Team link')).toBeInTheDocument();
  });

  it('UC-23 A6: the extension is offered with this Balto\'s address, to type in its popup', () => {
    screens('/start');
    const block = screen.getByRole('region', { name: 'Balto in GitLab, with the Chrome extension' });
    expect(within(block).getByText(/Works with your own Balto/)).toBeInTheDocument();
    expect(within(block).getAllByText(window.location.origin).length).toBeGreaterThan(0);
    expect(within(block).getByRole('link', { name: 'Download the Balto extension for Chrome' })).toBeInTheDocument();
  });

  it('a pasted join link opens the join screen, with its secret', async () => {
    routes['POST /api/app/join/preview'] = () => [200, { teamName: 'Payments', memberCount: 4 }];
    screens('/start');
    await userEvent.click(screen.getByRole('button', { name: 'Paste a team link' }));
    await userEvent.type(screen.getByLabelText('Team link'), `${window.location.origin}/join/t1#s3cret`);
    await userEvent.click(screen.getByRole('button', { name: 'Open the link' }));
    expect(await screen.findByRole('heading', { name: 'Join Payments' })).toBeInTheDocument();
    expect(sentTo('POST', '/api/app/join/preview')[0]?.body).toEqual({ teamId: 't1', secret: 's3cret' });
  });

  it('a pasted device link opens the team on this device', async () => {
    routes['POST /api/app/device'] = () => [200, granted('t1', 'Payments', member('m1', 'Teo', 'Marin'), null)];
    screens('/start');
    await userEvent.click(screen.getByRole('button', { name: 'Paste a team link' }));
    await userEvent.type(screen.getByLabelText('Team link'), `${window.location.origin}/device/t1#once`);
    await userEvent.click(screen.getByRole('button', { name: 'Open the link' }));
    expect(await screen.findByRole('heading', { name: 'Queue of Teo in Payments' })).toBeInTheDocument();
  });

  it('refuses what is not a team link, and a link to Balto at another address', async () => {
    screens('/start');
    await userEvent.click(screen.getByRole('button', { name: 'Paste a team link' }));
    const field = screen.getByLabelText('Team link');
    await userEvent.type(field, 'hello');
    await userEvent.click(screen.getByRole('button', { name: 'Open the link' }));
    expect(screen.getByText(/This is not a team link/)).toBeInTheDocument();
    await userEvent.clear(field);
    await userEvent.type(field, 'https://elsewhere.example/join/t1#s');
    await userEvent.click(screen.getByRole('button', { name: 'Open the link' }));
    expect(screen.getByText('This link is for Balto at another address. Open it in your browser instead.')).toBeInTheDocument();
    expect(requests.filter((r) => r.path.startsWith('/api/'))).toEqual([]);
  });
});

describe('Create a team', () => {
  it('creates the team, keeps the token and the link on this device, and shows the link once', async () => {
    const link = `${window.location.origin}/join/t9#fresh`;
    routes['POST /api/app/teams'] = () => [200, granted('t9', 'Payments', member('m1', 'Teo', 'Marin', 'admin'), link)];
    routes['GET /api/app/team'] = () => [200, { joinLinkChangedAt: '2026-11-26T09:00:00.000Z' }];
    screens('/create-team');
    await userEvent.type(screen.getByLabelText('Team name'), ' Payments ');
    await userEvent.type(screen.getByLabelText('Name'), 'Teo');
    await userEvent.type(screen.getByLabelText('Surname'), 'Marin');
    await userEvent.click(screen.getByRole('button', { name: 'Create the team' }));
    expect(await screen.findByRole('heading', { name: 'Share the team link' })).toBeInTheDocument();
    expect(sentTo('POST', '/api/app/teams')[0]).toMatchObject({ body: { name: 'Payments', firstName: 'Teo', lastName: 'Marin' }, auth: undefined });
    expect(screen.getByText("Share this link in your team's chat. Whoever opens it joins the team.")).toBeInTheDocument();
    expect(screen.getByLabelText('Team link')).toHaveValue(link);
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(findTeam('t9')).toMatchObject({ teamName: 'Payments', memberToken: 'bm_token_m1', joinLink: link, firstName: 'Teo' });
    expect(sessionStorage.getItem(ACTIVE_KEY)).toBe('t9');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('heading', { name: 'Queue of Teo in Payments' })).toBeInTheDocument();
  });

  it('asks for what is missing, and sends nothing', async () => {
    screens('/create-team');
    await userEvent.click(screen.getByRole('button', { name: 'Create the team' }));
    expect(screen.getByText('Give the team a name')).toBeInTheDocument();
    expect(screen.getByText('Enter your name')).toBeInTheDocument();
    expect(screen.getByText('Enter your surname')).toBeInTheDocument();
    expect(requests).toEqual([]);
  });

  it('sends the chosen picture, made small in the browser', async () => {
    vi.mocked(prepareAvatar).mockResolvedValue({ upload: { mime: 'image/webp', data: 'UklGRg==' }, canvas: undefined as unknown as HTMLCanvasElement });
    routes['POST /api/app/teams'] = () => [200, granted('t9', 'Payments', member('m1', 'Teo', 'Marin', 'admin'), null)];
    screens('/create-team');
    await userEvent.type(screen.getByLabelText('Team name'), 'Payments');
    await userEvent.type(screen.getByLabelText('Name'), 'Teo');
    await userEvent.type(screen.getByLabelText('Surname'), 'Marin');
    await userEvent.upload(screen.getByLabelText(/Picture/), new File(['x'], 'me.png', { type: 'image/png' }));
    expect(await screen.findByRole('button', { name: 'Remove' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create the team' }));
    await screen.findByRole('heading', { name: 'Share the team link' });
    expect(sentTo('POST', '/api/app/teams')[0]?.body).toMatchObject({ avatar: { mime: 'image/webp', data: 'UklGRg==' } });
  });
});

describe('Join a team', () => {
  it('reads the secret from the fragment, takes it out of the address bar, and joins with the name', async () => {
    routes['POST /api/app/join/preview'] = () => [200, { teamName: 'Payments', memberCount: 3 }];
    routes['POST /api/app/join'] = () => [200, granted('t1', 'Payments', member('m2', 'Ana', 'Ruiz'), null)];
    screens('/join/t1#s3cret');
    expect(await screen.findByRole('heading', { name: 'Join Payments' })).toBeInTheDocument();
    expect(screen.getByText('3 members')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/join\/t1$/);
    expect(sentTo('POST', '/api/app/join/preview')[0]).toMatchObject({ body: { teamId: 't1', secret: 's3cret' }, auth: undefined });
    await userEvent.type(screen.getByLabelText('Name'), 'Ana');
    await userEvent.type(screen.getByLabelText('Surname'), 'Ruiz');
    await userEvent.click(screen.getByRole('button', { name: 'Join Payments' }));
    expect(await screen.findByRole('heading', { name: 'Queue of Ana in Payments' })).toBeInTheDocument();
    expect(sentTo('POST', '/api/app/join')[0]?.body).toEqual({ teamId: 't1', secret: 's3cret', firstName: 'Ana', lastName: 'Ruiz' });
    expect(findTeam('t1')).toMatchObject({ memberToken: 'bm_token_m2', joinLink: `${window.location.origin}/join/t1#s3cret` });
  });

  it('a link that no longer works says so, and leads to the start', async () => {
    routes['POST /api/app/join/preview'] = () => [404, { error: 'link_invalid', message: 'This link does not work any more. Ask a teammate for the current one.' }];
    screens('/join/t1#old');
    expect(await screen.findByRole('alert')).toHaveTextContent('This link does not work any more. Ask a teammate for the current one.');
    expect(screen.getByRole('link', { name: 'Go to the start' })).toHaveAttribute('href', '/start');
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
  });

  it('a link without its secret is not complete', () => {
    screens('/join/t1');
    expect(screen.getByRole('heading', { name: 'This link is not complete' })).toBeInTheDocument();
    expect(requests).toEqual([]);
  });

  it('a name already in the team is said on the name field', async () => {
    routes['POST /api/app/join/preview'] = () => [200, { teamName: 'Payments', memberCount: 1 }];
    routes['POST /api/app/join'] = () => [409, { error: 'name_taken', message: 'Someone in Payments already has this name. Add a letter to tell you apart.' }];
    screens('/join/t1#s3cret');
    expect(await screen.findByText('1 member')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Name'), 'Ana');
    await userEvent.type(screen.getByLabelText('Surname'), 'Ruiz');
    await userEvent.click(screen.getByRole('button', { name: 'Join Payments' }));
    const surname = screen.getByLabelText('Surname');
    expect(await screen.findByText(/already has this name/)).toBeInTheDocument();
    expect(surname).toHaveAccessibleDescription(/already has this name/);
    expect(listTeams()).toEqual([]);
  });

  it('a device already in the team offers to open it, and keeps the link that worked', async () => {
    saveTeam(entry('t1', { teamName: 'Payments', joinLink: null }));
    routes['POST /api/app/join/preview'] = () => [200, { teamName: 'Payments', memberCount: 3 }];
    routes['GET /api/app/session'] = () => [200, { state: 'member', member: member('m-t1', 'Teo', 'Marin'), team: { id: 't1', name: 'Payments' } }];
    screens('/join/t1#current');
    await userEvent.click(await screen.findByRole('button', { name: 'Open Payments' }));
    expect(await screen.findByRole('heading', { name: 'Queue of Teo in Payments' })).toBeInTheDocument();
    expect(sentTo('POST', '/api/app/join')).toEqual([]);
    expect(findTeam('t1')?.joinLink).toBe(`${window.location.origin}/join/t1#current`);
  });
});

describe('Device link', () => {
  it('opens the team for the same member on this device, once, without a join link', async () => {
    routes['POST /api/app/device'] = () => [200, granted('t1', 'Payments', member('m1', 'Teo', 'Marin'), null)];
    screens('/device/t1#works-once');
    expect(await screen.findByRole('heading', { name: 'Queue of Teo in Payments' })).toBeInTheDocument();
    expect(sentTo('POST', '/api/app/device')).toEqual([{ method: 'POST', path: '/api/app/device', body: { teamId: 't1', secret: 'works-once' }, auth: undefined }]);
    expect(findTeam('t1')).toMatchObject({ memberToken: 'bm_token_m1', joinLink: null });
  });

  it('a used or expired device link says so', async () => {
    routes['POST /api/app/device'] = () => [404, { error: 'link_invalid', message: 'This link does not work any more. Ask a teammate for the current one.' }];
    screens('/device/t1#used');
    expect(await screen.findByRole('alert')).toHaveTextContent(/A device link works once, for 15 minutes/);
  });
});

describe('the app without a team', () => {
  it('sends a tab without a team to the start, from any screen', async () => {
    window.history.replaceState(null, '', '/members');
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Never wonder whose move it is' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/start');
  });

  it('forgets a team whose token the server refuses, and says so on the start', async () => {
    saveTeam(entry('t1', { teamName: 'Payments' }));
    routes['GET /api/app/session'] = () => [401, { error: 'not_signed_in', message: 'No.' }];
    window.history.replaceState(null, '', '/queue');
    render(<App />);
    expect(await screen.findByText(/This device is no longer in Payments/)).toBeInTheDocument();
    expect(window.location.pathname).toBe('/start');
    expect(localStorage.getItem(TEAMS_KEY)).toBe('[]');
  });
});
