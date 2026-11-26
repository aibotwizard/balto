// The teams this device belongs to, and which one this browser tab has open.
// A device keeps a member token per team in localStorage; the active team is per tab
// (sessionStorage), and falls back to the team opened most recently. Storage can be
// missing or refuse (a private window, blocked site data): the list then lives in memory
// for as long as the page is open.

export type TeamEntry = {
  teamId: string;
  teamName: string;
  memberId: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  memberToken: string;
  /** The team's join link as this device last saw it. Null after a device link. */
  joinLink: string | null;
  /** When the join link above was saved, to compare with the team's `joinLinkChangedAt`. */
  joinLinkSavedAt: string | null;
  joinedAt: string;
  lastOpenedAt: string;
};

export const TEAMS_KEY = 'balto.teams.v1';
export const ACTIVE_KEY = 'balto.activeTeam';

// What is kept when storage refuses. Once a write has failed, memory is the truth.
let memoryTeams: TeamEntry[] | null = null;
let memoryActive: string | null = null;
let teamsInMemory = false;
let activeInMemory = false;

function local(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function session(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function isEntry(value: unknown): value is TeamEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return ['teamId', 'teamName', 'memberId', 'memberToken'].every((key) => typeof entry[key] === 'string' && entry[key] !== '');
}

function read(): TeamEntry[] {
  const store = local();
  if (teamsInMemory || !store) return memoryTeams ?? [];
  try {
    const raw = store.getItem(TEAMS_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
  } catch {
    return memoryTeams ?? [];
  }
}

function write(teams: TeamEntry[]): void {
  memoryTeams = teams;
  const store = local();
  if (!store) {
    teamsInMemory = true;
    return;
  }
  try {
    store.setItem(TEAMS_KEY, JSON.stringify(teams));
  } catch {
    teamsInMemory = true;
  }
}

function byLastOpened(a: TeamEntry, b: TeamEntry): number {
  return b.lastOpenedAt.localeCompare(a.lastOpenedAt);
}

/** The device's teams, the most recently opened first. */
export function listTeams(): TeamEntry[] {
  return [...read()].sort(byLastOpened);
}

export function findTeam(teamId: string): TeamEntry | undefined {
  return read().find((entry) => entry.teamId === teamId);
}

/** Adds the team, or replaces this device's entry for it. */
export function saveTeam(entry: TeamEntry): void {
  write([...read().filter((other) => other.teamId !== entry.teamId), entry]);
}

/** Changes some fields of a team's entry. Does nothing when the device does not have the team. */
export function updateTeam(teamId: string, patch: Partial<Omit<TeamEntry, 'teamId'>>): void {
  const teams = read();
  if (!teams.some((entry) => entry.teamId === teamId)) return;
  write(teams.map((entry) => (entry.teamId === teamId ? { ...entry, ...patch } : entry)));
}

/** Removes the team and its member token from this device. */
export function forgetTeam(teamId: string): void {
  write(read().filter((entry) => entry.teamId !== teamId));
  if (readActiveId() === teamId) clearActive();
}

function readActiveId(): string | null {
  const store = session();
  if (activeInMemory || !store) return memoryActive;
  try {
    return store.getItem(ACTIVE_KEY);
  } catch {
    return memoryActive;
  }
}

function writeActiveId(teamId: string | null): void {
  memoryActive = teamId;
  const store = session();
  if (!store) {
    activeInMemory = true;
    return;
  }
  try {
    if (teamId === null) store.removeItem(ACTIVE_KEY);
    else store.setItem(ACTIVE_KEY, teamId);
  } catch {
    activeInMemory = true;
  }
}

function clearActive(): void {
  writeActiveId(null);
}

/** The team this tab has open: the one chosen in this tab, else the one opened most recently. */
export function activeTeam(): TeamEntry | undefined {
  const teams = read();
  const chosen = readActiveId();
  const found = chosen === null ? undefined : teams.find((entry) => entry.teamId === chosen);
  return found ?? [...teams].sort(byLastOpened)[0];
}

/** Opens the team in this tab and marks it as the most recently opened. */
export function setActiveTeam(teamId: string, now: Date = new Date()): TeamEntry | undefined {
  if (!findTeam(teamId)) return undefined;
  writeActiveId(teamId);
  updateTeam(teamId, { lastOpenedAt: now.toISOString() });
  return findTeam(teamId);
}

/** For tests: forget what is kept in memory. */
export function resetTeamsMemory(): void {
  memoryTeams = null;
  memoryActive = null;
  teamsInMemory = false;
  activeInMemory = false;
}
