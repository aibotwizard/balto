import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, anonymous, api, apiFor, onTokenRefused } from './api';
import { listTeams, resetTeamsMemory, saveTeam, setActiveTeam, type TeamEntry } from './teams_store';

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

let fetchMock: ReturnType<typeof vi.fn>;
const reply = (status: number, body: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
const sent = (call = 0) => {
  const [path, init] = fetchMock.mock.calls[call] as [string, RequestInit];
  return { path, init, headers: (init.headers ?? {}) as Record<string, string> };
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetTeamsMemory();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('member calls', () => {
  it("send the open team's member token as a bearer, and no cookie or client header", async () => {
    saveTeam(entry('a'));
    reply(200, { ok: true });
    await api.post('/leave');
    const { path, init, headers } = sent();
    expect(path).toBe('/api/app/leave');
    expect(headers).toEqual({ Authorization: 'Bearer bm_a', 'Content-Type': 'application/json' });
    expect(init).not.toHaveProperty('credentials');
    expect(headers).not.toHaveProperty('X-Balto-Client');
  });

  it('follow the team this tab opened', async () => {
    saveTeam(entry('a', { lastOpenedAt: '2026-11-22T09:00:00.000Z' }));
    saveTeam(entry('b'));
    reply(200, {});
    reply(200, {});
    await api.get('/session');
    setActiveTeam('b');
    await api.get('/session');
    expect(sent(0).headers.Authorization).toBe('Bearer bm_a');
    expect(sent(1).headers.Authorization).toBe('Bearer bm_b');
    expect(sent(1).headers).not.toHaveProperty('Content-Type');
  });

  it('can name the team, whichever one the tab has open', async () => {
    saveTeam(entry('a', { lastOpenedAt: '2026-11-22T09:00:00.000Z' }));
    saveTeam(entry('b'));
    reply(200, {});
    await apiFor('b').get('/team');
    expect(sent().headers.Authorization).toBe('Bearer bm_b');
  });

  it('are not sent without a team on the device', async () => {
    await expect(api.get('/session')).rejects.toMatchObject({ status: 401, code: 'no_team' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('turn a refusal into an ApiError with its code, field and message', async () => {
    saveTeam(entry('a'));
    reply(409, { error: 'name_taken', message: 'Someone in the team already has this name.', field: 'lastName' });
    const error = await api.post('/join', {}).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: 'name_taken', field: 'lastName', message: 'Someone in the team already has this name.' });
  });

  it('say so in words when Balto cannot be reached', async () => {
    saveTeam(entry('a'));
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(api.get('/queue')).rejects.toMatchObject({ status: 0, code: 'offline' });
  });
});

describe('a refused member token', () => {
  it('forgets the team on this device and tells whoever listens', async () => {
    saveTeam(entry('a'));
    saveTeam(entry('b'));
    setActiveTeam('a');
    const refused = vi.fn();
    const stop = onTokenRefused(refused);
    reply(401, { error: 'not_signed_in', message: 'This device is no longer in the team.' });
    await expect(api.get('/queue')).rejects.toMatchObject({ status: 401 });
    expect(listTeams().map((t) => t.teamId)).toEqual(['b']);
    expect(refused).toHaveBeenCalledWith('a');
    stop();
  });

  it('keeps a team whose token was replaced while the call was under way', async () => {
    saveTeam(entry('a'));
    const refused = vi.fn();
    const stop = onTokenRefused(refused);
    fetchMock.mockImplementationOnce(async () => {
      saveTeam(entry('a', { memberToken: 'bm_new' }));
      return new Response(JSON.stringify({ error: 'not_signed_in', message: 'No.' }), { status: 401 });
    });
    await expect(api.get('/queue')).rejects.toMatchObject({ status: 401 });
    expect(listTeams()[0]?.memberToken).toBe('bm_new');
    expect(refused).not.toHaveBeenCalled();
    stop();
  });

  it('only a 401 forgets: another refusal keeps the team', async () => {
    saveTeam(entry('a'));
    reply(403, { error: 'admins_only', message: 'Only an admin can do this.' });
    await expect(api.post('/team/join-link')).rejects.toMatchObject({ status: 403 });
    expect(listTeams()).toHaveLength(1);
  });
});

describe('anonymous calls', () => {
  it('send no token, even with a team open', async () => {
    saveTeam(entry('a'));
    reply(200, { teamName: 'Payments', memberCount: 3 });
    await anonymous.post('/join/preview', { teamId: 't1', secret: 's' });
    expect(sent().headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(String(sent().init.body))).toEqual({ teamId: 't1', secret: 's' });
  });

  it('forget nothing when refused', async () => {
    saveTeam(entry('a'));
    const refused = vi.fn();
    const stop = onTokenRefused(refused);
    reply(401, { error: 'x', message: 'No.' });
    await expect(anonymous.post('/device', {})).rejects.toMatchObject({ status: 401 });
    expect(listTeams()).toHaveLength(1);
    expect(refused).not.toHaveBeenCalled();
    stop();
  });
});
