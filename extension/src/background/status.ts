// What the extension knows about its connection, for the popup and the toolbar icon.
// It holds no secret: the token stays in the token store.
import type { StorageArea } from '../chrome.js';

export type Connection = {
  memberFirstName: string;
  teamName: string;
  isAdmin: boolean;
  gitlabUrl: string | null;
  jiraUrl: string | null;
  projectPaths: string[];
};

export type Problem =
  | { kind: 'token_refused' }
  | { kind: 'unreachable'; since: string }
  | { kind: 'slowed_down'; until: string };

/** What stands between GitLab and Balto on the reading side (UC-24 E1, E2). */
export type GitLabProblem =
  | { kind: 'not_signed_in' }
  | { kind: 'reader_out_of_date'; detail: string; gitlabVersion: string | null };

export type HistoryProgress = { projectPath: string; read: number; total: number | null; done: boolean; stopped: string | null };

export type Status = {
  /** The Balto server this browser talks to (ROADMAP R13), set with the token. Null until the member set one. */
  baltoUrl?: string | null;
  connection: Connection | null;
  problem: Problem | null;
  lastSync: { at: string; count: number } | null;
  /** MRs kept while Balto cannot be reached (UC-24 E3). */
  queued?: number;
  gitlab?: GitLabProblem | null;
  /** A large project being read (UC-24 E6). */
  reading?: { projectPath: string; read: number; total: number } | null;
  /** UC-24 A5: on unless the member switched it off. */
  backgroundRefresh?: boolean;
  history?: HistoryProgress[];
};

export const NOT_CONNECTED: Status = { connection: null, problem: null, lastSync: null };

const KEY = 'balto.status';

export interface StatusStore {
  get(): Promise<Status>;
  set(status: Status): Promise<void>;
}

export function createStatusStore(area: StorageArea): StatusStore {
  return {
    async get() {
      const value = (await area.get(KEY))[KEY];
      return value && typeof value === 'object' ? (value as Status) : NOT_CONNECTED;
    },
    async set(status) {
      await area.set({ [KEY]: status });
    },
  };
}

/** The toolbar icon (X1): no mark when synced, "!" when the member is needed, grey when off. */
export function badgeOf(status: Status): { text: string; color: string; title: string } {
  if (!status.connection && !status.problem) return { text: '', color: '#8a8f98', title: 'Balto: not connected' };
  if (status.problem?.kind === 'token_refused') return { text: '!', color: '#b45309', title: 'Balto: your token expired or was revoked' };
  if (status.problem?.kind === 'unreachable') return { text: '!', color: '#b45309', title: 'Balto cannot be reached' };
  if (status.problem?.kind === 'slowed_down') return { text: '', color: '#8a8f98', title: 'Balto asked this browser to slow down' };
  if (status.connection && !status.connection.gitlabUrl) return { text: '!', color: '#b45309', title: 'Your team has not set its GitLab address yet' };
  if (status.gitlab?.kind === 'not_signed_in') return { text: '!', color: '#b45309', title: 'You are not signed in to GitLab. Balto sends nothing.' };
  if (status.gitlab?.kind === 'reader_out_of_date') return { text: '!', color: '#b45309', title: 'Balto cannot read this GitLab version yet' };
  const count = status.lastSync?.count;
  return { text: '', color: '#8a8f98', title: count === undefined ? 'Balto: connected' : `Balto: synced ${count} ${count === 1 ? 'MR' : 'MRs'}` };
}
