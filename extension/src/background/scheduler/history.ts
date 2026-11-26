// The 90-day history import (UC-01 step 8, A5, E7). It reads the merged MRs of one project in
// portions, sends each portion with the import's progress, and keeps its place in storage, so an
// interruption (Chrome closed, GitLab slowing down, Balto out of reach) costs nothing: the next
// run continues from the portion after the last one sent.
import type { StorageArea } from '../../chrome.js';
import type { GitLabReader } from '../../content/readers/gitlab_reader.js';
import { isFailure } from '../../content/readers/gitlab_reader.js';
import type { MrObservation } from '../guard/guard.js';
import type { Service } from '../service.js';
import type { HistoryProgress } from '../status.js';

const KEY = 'balto.history';
export const HISTORY_DAYS = 90;
const PORTIONS_PER_RUN = 10;

type Place = { since: string; page: number; read: number; total: number | null; done: boolean; stopped: string | null };
type Places = Record<string, Place>;

export type HistoryDeps = {
  area: StorageArea;
  service: Pick<Service, 'sendObservations' | 'history' | 'gitlabProblem'>;
  reader: () => Promise<GitLabReader | null>;
  now: () => Date;
};

const STOPPED: Record<string, string> = {
  not_signed_in: 'Sign in to GitLab to continue.',
  not_visible: 'You cannot see this project in GitLab, so its history is not imported.',
  gitlab_unavailable: 'GitLab is slow or out of reach. Continuing later.',
  reader_out_of_date: 'Balto cannot read this GitLab version yet.',
};

export function createHistoryImport(deps: HistoryDeps) {
  let running = false;

  async function places(): Promise<Places> {
    const value = (await deps.area.get(KEY))[KEY];
    return (value && typeof value === 'object' ? value : {}) as Places;
  }
  async function save(all: Places) {
    await deps.area.set({ [KEY]: all });
    const view: HistoryProgress[] = Object.entries(all).map(([projectPath, p]) => ({ projectPath, read: p.read, total: p.total, done: p.done, stopped: p.stopped }));
    await deps.service.history(view);
  }

  /** Reads one portion. Returns false when the import stops for now. */
  async function portion(reader: GitLabReader, projectPath: string, all: Places): Promise<boolean> {
    const place = all[projectPath];
    if (!place || place.done) return false;
    const stop = async (why: string) => {
      all[projectPath] = { ...place, stopped: why };
      await save(all);
      return false;
    };
    const listed = await reader.listMerged(projectPath, place.since, place.page);
    if (isFailure(listed)) {
      // UC-01 E8: a project the member cannot see is not imported, and not tried again.
      if (listed.kind === 'not_visible') {
        all[projectPath] = { ...place, done: true, stopped: STOPPED.not_visible as string };
        await save(all);
        return false;
      }
      return stop(STOPPED[listed.kind] ?? listed.detail);
    }
    const observations: MrObservation[] = [];
    for (const iid of listed.iids) {
      const read = await reader.readMergeRequest(projectPath, iid, 'history_import');
      if (!isFailure(read)) observations.push(read);
      else if (read.kind !== 'not_visible') {
        // UC-24 E2: report it; the import waits rather than leave a gap.
        if (read.kind === 'reader_out_of_date') await deps.service.gitlabProblem({ kind: 'reader_out_of_date', detail: read.detail, gitlabVersion: await reader.gitlabVersion() });
        return stop(STOPPED[read.kind] ?? read.detail);
      }
      // UC-24 E7: an MR the member cannot see is left out; Balto learns of it from someone else.
    }
    const done = listed.nextPage === null;
    const read = place.read + listed.iids.length;
    const total = listed.total ?? (done ? read : null);
    const outcome = await deps.service.sendObservations(observations, { historyImport: { projectPath, read, total, done } });
    if ('blocked' in outcome) return stop(outcome.blocked === 'slowed_down' ? 'Balto asked this browser to slow down. Continuing later.' : 'Balto cannot be reached. Continuing later.');
    all[projectPath] = { since: place.since, page: listed.nextPage ?? place.page, read, total, done, stopped: null };
    await save(all);
    return !done;
  }

  return {
    /** Starts an import, or continues one already under way. A finished import starts again. */
    async start(projectPath: string): Promise<void> {
      const all = await places();
      const place = all[projectPath];
      if (!place || place.done) {
        const since = new Date(deps.now().getTime() - HISTORY_DAYS * 24 * 60 * 60 * 1000).toISOString();
        all[projectPath] = { since, page: 1, read: 0, total: null, done: false, stopped: null };
        await save(all);
      }
      await this.continueAll();
    },

    /** Continues every unfinished import, a few portions per run. */
    async continueAll(): Promise<void> {
      if (running) return;
      running = true;
      try {
        const reader = await deps.reader();
        if (!reader) return;
        const all = await places();
        let budget = PORTIONS_PER_RUN;
        for (const projectPath of Object.keys(all)) {
          while (budget > 0 && (await portion(reader, projectPath, all))) budget -= 1;
          if (budget <= 0) break;
        }
      } finally {
        running = false;
      }
    },
  };
}

export type HistoryImport = ReturnType<typeof createHistoryImport>;
