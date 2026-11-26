import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider, useSession } from '../../platform/session';
import { findTeam, resetTeamsMemory, saveTeam, type TeamEntry } from '../../platform/teams_store';
import { Profile } from './Settings';

const LINK = 'http://localhost:3000/join/t1#current';

function entry(overrides: Partial<TeamEntry> = {}): TeamEntry {
  return {
    teamId: 't1',
    teamName: 'Payments',
    memberId: 'm1',
    firstName: 'Teo',
    lastName: 'Marin',
    avatarUrl: null,
    memberToken: 'bm_t1',
    joinLink: LINK,
    joinLinkSavedAt: '2026-11-25T09:00:00.000Z',
    joinedAt: '2026-11-25T09:00:00.000Z',
    lastOpenedAt: '2026-11-25T09:00:00.000Z',
    ...overrides,
  };
}

let answers: Record<string, [number, unknown]>;
let posted: string[];

function session(role: 'admin' | 'member') {
  return { state: 'member', team: { id: 't1', name: 'Payments' }, member: { id: 'm1', firstName: 'Teo', lastName: 'Marin', role, status: 'active', avatarUrl: null, gitlabUsername: null, projectIds: [], extensionConnected: false, extensionLastReportAt: null, problems: [] } };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetTeamsMemory();
  posted = [];
  answers = {
    'GET /api/app/session': [200, session('member')],
    'GET /api/app/team': [200, { id: 't1', name: 'Payments', joinLinkChangedAt: '2026-11-24T09:00:00.000Z' }],
    'GET /api/app/changes': [200, { version: 1, changed: false }],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const key = `${init.method ?? 'GET'} ${path}`;
      if (init.method && init.method !== 'GET') posted.push(key);
      const [status, body] = answers[key] ?? [404, { error: 'not_found', message: 'Not found.' }];
      return new Response(JSON.stringify(body), { status });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function settings() {
  return render(
    <SessionProvider>
      <MemoryRouter initialEntries={['/settings']}>
        <Routes>
          <Route path="/settings" element={<ProfileWhenReady />} />
        </Routes>
      </MemoryRouter>
    </SessionProvider>,
  );
}

function ProfileWhenReady() {
  const { state } = useSession();
  return state.status === 'ready' ? <Profile /> : <p>{state.status}</p>;
}

describe('S1 Settings: the team link', () => {
  it('shows the link this device keeps, to copy', async () => {
    saveTeam(entry());
    settings();
    expect(await screen.findByLabelText('Team link')).toHaveValue(LINK);
    expect(screen.getByText("Share this link in your team's chat. Whoever opens it joins the team.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make a new link' })).not.toBeInTheDocument();
  });

  it('says when an admin changed the link after this device saved it', async () => {
    saveTeam(entry({ joinLinkSavedAt: '2026-11-20T09:00:00.000Z' }));
    settings();
    expect(await screen.findByText('An admin changed the team link. Ask them for the new one.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Team link')).not.toBeInTheDocument();
  });

  it('UC-19 A1: a device opened with a device link says it has no team link', async () => {
    saveTeam(entry({ joinLink: null, joinLinkSavedAt: null }));
    settings();
    expect(await screen.findByText('This device has no team link. Copy it on another device, or ask a teammate.')).toBeInTheDocument();
    expect(screen.queryByText('An admin changed the team link. Ask them for the new one.')).not.toBeInTheDocument();
  });

  it('lets an admin make a new link after a confirmation, and keeps it on this device', async () => {
    saveTeam(entry());
    answers['GET /api/app/session'] = [200, session('admin')];
    answers['POST /api/app/team/join-link'] = [200, { joinLink: 'http://localhost:3000/join/t1#new', changedAt: '2026-11-26T10:00:00.000Z' }];
    settings();
    await userEvent.click(await screen.findByRole('button', { name: 'Make a new link' }));
    expect(screen.getByText(/The current link stops working at once/)).toBeInTheDocument();
    expect(posted).toEqual([]);
    await userEvent.click(screen.getAllByRole('button', { name: 'Make a new link' }).at(-1)!);
    await vi.waitFor(() => expect(findTeam('t1')).toMatchObject({ joinLink: 'http://localhost:3000/join/t1#new', joinLinkSavedAt: '2026-11-26T10:00:00.000Z' }));
  });
});

describe('S1 Settings: other devices and leaving', () => {
  it('makes a device link, shown with its expiry', async () => {
    saveTeam(entry());
    answers['POST /api/app/device-link'] = [200, { url: 'http://localhost:3000/device/t1#once', expiresAt: '2026-11-26T10:15:00.000Z' }];
    settings();
    await userEvent.click(await screen.findByRole('button', { name: 'Make a device link' }));
    expect(await screen.findByLabelText('Device link')).toHaveValue('http://localhost:3000/device/t1#once');
    expect(screen.getByText(/^Works once, until /)).toBeInTheDocument();
  });

  it('the last admin is told why they cannot leave, and stays', async () => {
    saveTeam(entry());
    answers['POST /api/app/leave'] = [409, { error: 'last_admin', message: 'You are the last admin. Make someone else an admin first.' }];
    settings();
    await userEvent.click(await screen.findByRole('button', { name: 'Leave team…' }));
    await userEvent.click(screen.getByRole('button', { name: 'Leave Payments' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You are the last admin');
    expect(findTeam('t1')).toBeDefined();
  });

  it('leaving forgets the team on this device', async () => {
    saveTeam(entry());
    answers['POST /api/app/leave'] = [200, { ok: true }];
    settings();
    await userEvent.click(await screen.findByRole('button', { name: 'Leave team…' }));
    await userEvent.click(screen.getByRole('button', { name: 'Leave Payments' }));
    await vi.waitFor(() => expect(findTeam('t1')).toBeUndefined());
    expect(posted).toEqual(['POST /api/app/leave']);
  });
});
