// When the extension reads GitLab (UC-24): when a team page opens or is shown again (step 1, A1,
// A3), about once a minute for the MRs Balto wants seen (A4) and for what was kept while Balto was
// out of reach (E3), and every ten minutes for the tracked projects unless the member switched
// that off (A5). The reader runs here, in the service worker, with the member's GitLab session.
import type { GitLabReader, ReaderFailure } from '../../content/readers/gitlab_reader.js';
import { isFailure } from '../../content/readers/gitlab_reader.js';
import { gitlabPageOf } from '../../content/readers/gitlab_url.js';
import type { MrObservation } from '../guard/guard.js';
import type { FreshLook } from '../sync/client.js';
import { fingerprintOf, mrKey } from '../sync/fingerprint.js';
import type { Service } from '../service.js';
import type { Status } from '../status.js';
import type { HistoryImport } from './history.js';

export const ALARMS = { minute: 'balto.minute', refresh: 'balto.refresh' } as const;
export const REREAD_OPEN_PAGE_MS = 5 * 60 * 1000; // A3
/** UC-24 A2: how long after a click each new read waits. About half a minute in all, then nothing is reported (UC-25 E1). */
export const CLICK_WAITS_MS: readonly number[] = [1000, 2000, 3000, 5000, 8000, 13000];
const SHOWN_AGAIN_MS = 60 * 1000; // A3: a tab shown again is read unless it was read this minute

type Tab = { id?: number; url?: string };

export type SchedulerDeps = {
  service: Pick<Service, 'status' | 'sendObservations' | 'flushQueue' | 'freshLooksWanted' | 'gitlabProblem' | 'reading'>;
  /** A reader for the team's GitLab, or null when there is none or Chrome does not allow it. */
  reader: (status: Status) => Promise<GitLabReader | null>;
  openTabs: () => Promise<Tab[]>;
  history: Pick<HistoryImport, 'continueAll'>;
  now: () => Date;
  /** Waits between the reads after a click. */
  wait?: (ms: number) => Promise<void>;
};

export function createScheduler(deps: SchedulerDeps) {
  const lastRead = new Map<string, number>();
  /** What each MR looked like at its last read, to tell whether a click changed it (UC-24 A2). */
  const lastSeen = new Map<string, string>();
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const busy = new Set<string>();

  /** Runs a job unless the same job is still running. */
  async function once(name: string, job: () => Promise<void>) {
    if (busy.has(name)) return;
    busy.add(name);
    try {
      await job();
    } finally {
      busy.delete(name);
    }
  }

  async function failed(reader: GitLabReader, failure: ReaderFailure) {
    if (failure.kind === 'not_signed_in') await deps.service.gitlabProblem({ kind: 'not_signed_in' });
    if (failure.kind === 'reader_out_of_date') await deps.service.gitlabProblem({ kind: 'reader_out_of_date', detail: failure.detail, gitlabVersion: await reader.gitlabVersion() });
    // not_visible (E7) and gitlab_unavailable: nothing to tell; Balto learns from someone else or later.
  }

  async function gitlabUser(reader: GitLabReader) {
    try {
      return (await reader.currentUser()) ?? undefined;
    } catch {
      return undefined;
    }
  }

  async function readOne(reader: GitLabReader, projectPath: string, iid: number, trigger: MrObservation['trigger']): Promise<MrObservation | null> {
    const read = await reader.readMergeRequest(projectPath, iid, trigger);
    if (isFailure(read)) {
      await failed(reader, read);
      return null;
    }
    lastRead.set(mrKey({ projectPath, iid }), deps.now().getTime());
    lastSeen.set(mrKey({ projectPath, iid }), await fingerprintOf(read));
    return read;
  }

  /** Sends what was read, then reads the MRs Balto asked about in its answer (UC-24 step 4). */
  async function send(reader: GitLabReader, observations: MrObservation[], options: Parameters<Service['sendObservations']>[1] = {}, readCleanly = true) {
    if (observations.length > 0 && readCleanly) await deps.service.gitlabProblem(null);
    const user = await gitlabUser(reader);
    const outcome = await deps.service.sendObservations(observations, { ...options, ...(user ? { gitlabUser: user } : {}) });
    if (outcome.freshLooks.length > 0) await answer(reader, outcome.freshLooks);
  }

  async function answer(reader: GitLabReader, looks: FreshLook[]) {
    const seen: MrObservation[] = [];
    for (const look of looks) {
      const read = await readOne(reader, look.projectPath, look.iid, 'fresh_look');
      if (read) seen.push(read);
    }
    if (seen.length > 0) await deps.service.sendObservations(seen);
  }

  async function readProject(reader: GitLabReader, projectPath: string, trigger: MrObservation['trigger']) {
    const result = await reader.readOverview(projectPath, {
      trigger,
      onProgress: (read, total) => {
        if (total > 20) void deps.service.reading({ projectPath, read, total });
      },
    });
    await deps.service.reading(null);
    if (isFailure(result)) return failed(reader, result);
    const outOfDate = result.failures.find((f) => f.failure.kind === 'reader_out_of_date' || f.failure.kind === 'not_signed_in');
    if (outOfDate) await failed(reader, outOfDate.failure);
    for (const o of result.observations) lastRead.set(mrKey(o), deps.now().getTime());
    // UC-24 E6: complete only when every open MR was read.
    await send(reader, result.observations, result.complete ? { complete: true, projectPath } : {}, !outOfDate);
  }

  async function tracked(status: Status, projectPath: string) {
    return status.connection?.projectPaths.some((p) => p.toLowerCase() === projectPath.toLowerCase()) ?? false;
  }

  return {
    /** UC-24 step 1, A1: a page of the team's GitLab finished loading. Other pages are not read (E5). */
    async pageOpened(link: string): Promise<void> {
      const status = await deps.service.status();
      const base = status.connection?.gitlabUrl;
      if (!base) return;
      const page = gitlabPageOf(base, link);
      if (!page || !(await tracked(status, page.projectPath))) return; // A6, E5: nothing about it is read
      const reader = await deps.reader(status);
      if (!reader) return;
      if (page.kind === 'overview') return once(`overview:${page.projectPath.toLowerCase()}`, () => readProject(reader, page.projectPath, 'overview'));
      return once(`mr:${mrKey(page)}`, async () => {
        const read = await readOne(reader, page.projectPath, page.iid, 'page_open');
        if (read) await send(reader, [read]);
      });
    },

    /**
     * UC-24 A2, UC-25 step 4: the member clicked one of GitLab's own controls on an MR page. The
     * click itself is nothing to report. The MR is read again until GitLab shows a change, and
     * that is sent at once. True when something was sent; false when the click did not take
     * effect (UC-25 E1).
     */
    async clicked(link: string): Promise<boolean> {
      const status = await deps.service.status();
      const base = status.connection?.gitlabUrl;
      const page = base ? gitlabPageOf(base, link) : null;
      if (page?.kind !== 'merge_request' || !(await tracked(status, page.projectPath))) return false;
      const reader = await deps.reader(status);
      if (!reader) return false;
      const key = mrKey(page);
      // A click while an earlier one is still followed is covered by that round of reads.
      if (busy.has(`click:${key}`)) return false;
      busy.add(`click:${key}`);
      try {
        const before = lastSeen.get(key);
        for (const delay of before === undefined ? [0] : CLICK_WAITS_MS) {
          if (delay > 0) await wait(delay);
          const read = await readOne(reader, page.projectPath, page.iid, 'click');
          if (!read) return false;
          if (before !== undefined && lastSeen.get(key) === before) continue;
          await send(reader, [read]);
          return true;
        }
        return false;
      } finally {
        busy.delete(`click:${key}`);
      }
    },

    /** UC-24 A3: a tab of an MR was shown again. */
    async tabShown(link: string): Promise<void> {
      const status = await deps.service.status();
      const page = status.connection?.gitlabUrl ? gitlabPageOf(status.connection.gitlabUrl, link) : null;
      if (page?.kind !== 'merge_request') return;
      const at = lastRead.get(mrKey(page));
      if (at !== undefined && deps.now().getTime() - at < SHOWN_AGAIN_MS) return;
      await this.pageOpened(link);
    },

    /** About once a minute: kept observations (E3), fresh looks (A4), open MR pages (A3), the history import. */
    async minute(): Promise<void> {
      await once('minute', async () => {
        await deps.service.flushQueue();
        const status = await deps.service.status();
        const reader = await deps.reader(status);
        if (!reader || !status.connection?.gitlabUrl) return;
        const looks = await deps.service.freshLooksWanted();
        if (looks.length > 0) await answer(reader, looks);

        const base = status.connection.gitlabUrl;
        const due: { projectPath: string; iid: number }[] = [];
        for (const tab of await deps.openTabs()) {
          const page = tab.url ? gitlabPageOf(base, tab.url) : null;
          if (page?.kind !== 'merge_request' || !(await tracked(status, page.projectPath))) continue;
          const at = lastRead.get(mrKey(page));
          if (at === undefined || deps.now().getTime() - at >= REREAD_OPEN_PAGE_MS) due.push(page);
        }
        const seen: MrObservation[] = [];
        for (const page of due) {
          const read = await readOne(reader, page.projectPath, page.iid, 'page_open');
          if (read) seen.push(read);
        }
        if (seen.length > 0) await send(reader, seen);
        await deps.history.continueAll();
      });
    },

    /** UC-24 A5: every ten minutes, the open MRs of every tracked project, unless switched off. */
    async refresh(): Promise<void> {
      await once('refresh', async () => {
        const status = await deps.service.status();
        if (status.backgroundRefresh === false || !status.connection) return;
        const reader = await deps.reader(status);
        if (!reader) return;
        for (const projectPath of status.connection.projectPaths) await readProject(reader, projectPath, 'background');
      });
    },

    async alarm(name: string): Promise<void> {
      if (name === ALARMS.minute) return this.minute();
      if (name === ALARMS.refresh) return this.refresh();
    },
  };
}

export type Scheduler = ReturnType<typeof createScheduler>;
