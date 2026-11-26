import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTIVE_KEY, TEAMS_KEY, activeTeam, findTeam, forgetTeam, listTeams, resetTeamsMemory, saveTeam, setActiveTeam, updateTeam, type TeamEntry } from './teams_store';

function entry(teamId: string, overrides: Partial<TeamEntry> = {}): TeamEntry {
  return {
    teamId,
    teamName: `Team ${teamId}`,
    memberId: `m-${teamId}`,
    firstName: 'Teo',
    lastName: 'Marin',
    avatarUrl: null,
    memberToken: `bm_${teamId}`,
    joinLink: `https://balto.example/join/${teamId}#secret`,
    joinLinkSavedAt: '2026-11-20T09:00:00.000Z',
    joinedAt: '2026-11-20T09:00:00.000Z',
    lastOpenedAt: '2026-11-20T09:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetTeamsMemory();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("the device's teams", () => {
  it('keeps the teams in localStorage, the most recently opened first', () => {
    saveTeam(entry('a', { lastOpenedAt: '2026-11-20T09:00:00.000Z' }));
    saveTeam(entry('b', { lastOpenedAt: '2026-11-22T09:00:00.000Z' }));
    saveTeam(entry('c', { lastOpenedAt: '2026-11-21T09:00:00.000Z' }));
    expect(listTeams().map((t) => t.teamId)).toEqual(['b', 'c', 'a']);
    expect(JSON.parse(localStorage.getItem(TEAMS_KEY) ?? '[]')).toHaveLength(3);
  });

  it('replaces the entry of a team it already has', () => {
    saveTeam(entry('a'));
    saveTeam(entry('a', { memberToken: 'bm_new' }));
    expect(listTeams()).toHaveLength(1);
    expect(findTeam('a')?.memberToken).toBe('bm_new');
  });

  it('changes some fields of an entry, and ignores a team it does not have', () => {
    saveTeam(entry('a'));
    updateTeam('a', { teamName: 'Payments', firstName: 'Ana' });
    updateTeam('zz', { teamName: 'Nobody' });
    expect(listTeams()).toEqual([entry('a', { teamName: 'Payments', firstName: 'Ana' })]);
  });

  it('forgets a team, and the tab no longer has it open', () => {
    saveTeam(entry('a'));
    saveTeam(entry('b'));
    setActiveTeam('a');
    forgetTeam('a');
    expect(listTeams().map((t) => t.teamId)).toEqual(['b']);
    expect(sessionStorage.getItem(ACTIVE_KEY)).toBeNull();
    expect(activeTeam()?.teamId).toBe('b');
  });

  it('skips what is not an entry, and survives a broken value', () => {
    localStorage.setItem(TEAMS_KEY, JSON.stringify([entry('a'), { teamId: 'x' }, 'nonsense']));
    expect(listTeams().map((t) => t.teamId)).toEqual(['a']);
    localStorage.setItem(TEAMS_KEY, '{not json');
    expect(listTeams()).toEqual([]);
  });
});

describe('the active team', () => {
  it('is none on a device without teams', () => {
    expect(activeTeam()).toBeUndefined();
  });

  it('is chosen per tab in sessionStorage, and marks the team as opened', () => {
    saveTeam(entry('a', { lastOpenedAt: '2026-11-22T09:00:00.000Z' }));
    saveTeam(entry('b', { lastOpenedAt: '2026-11-20T09:00:00.000Z' }));
    setActiveTeam('b', new Date('2026-11-26T10:00:00.000Z'));
    expect(sessionStorage.getItem(ACTIVE_KEY)).toBe('b');
    expect(activeTeam()?.teamId).toBe('b');
    expect(findTeam('b')?.lastOpenedAt).toBe('2026-11-26T10:00:00.000Z');
  });

  it('falls back to the team opened most recently when the tab chose none', () => {
    saveTeam(entry('a', { lastOpenedAt: '2026-11-20T09:00:00.000Z' }));
    saveTeam(entry('b', { lastOpenedAt: '2026-11-22T09:00:00.000Z' }));
    expect(activeTeam()?.teamId).toBe('b');
    sessionStorage.setItem(ACTIVE_KEY, 'gone');
    expect(activeTeam()?.teamId).toBe('b');
  });

  it('cannot open a team the device does not have', () => {
    expect(setActiveTeam('zz')).toBeUndefined();
    expect(sessionStorage.getItem(ACTIVE_KEY)).toBeNull();
  });
});

describe('without storage', () => {
  it('keeps the teams and the active team in memory when storage refuses', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('SecurityError');
    });
    saveTeam(entry('a', { lastOpenedAt: '2026-11-20T09:00:00.000Z' }));
    saveTeam(entry('b', { lastOpenedAt: '2026-11-22T09:00:00.000Z' }));
    setActiveTeam('a', new Date('2026-11-26T10:00:00.000Z'));
    expect(listTeams().map((t) => t.teamId)).toEqual(['a', 'b']);
    expect(activeTeam()?.teamId).toBe('a');
    forgetTeam('a');
    expect(activeTeam()?.teamId).toBe('b');
  });
});
