// The GitLab reader interface (C4 section 4). Only the readers know GitLab. A GitLab upgrade
// changes a reader and nothing else.
import type { MrObservation } from '../../background/guard/guard.js';

export type GitLabUserRef = MrObservation['author'];
export type Trigger = MrObservation['trigger'];

export type ReaderFailure = {
  kind: 'not_signed_in' | 'not_visible' | 'reader_out_of_date' | 'gitlab_unavailable';
  detail: string;
};

export type OverviewResult = {
  observations: MrObservation[];
  /** True only when every open MR of the project was read (UC-24 E6). */
  complete: boolean;
  failures: { iid: number | null; failure: ReaderFailure }[];
};

/**
 * Reads MRs. It has no operation that approves, merges, closes, comments or pushes, and none
 * that changes GitLab at all. The one change, setting the reviewer after the member's click (UC-25 step 7), is
 * `setReviewerInGitLab` in set_reviewer.ts, which runs in the page.
 */
export interface GitLabReader {
  readonly version: string;
  currentUser(): Promise<GitLabUserRef | null>;
  gitlabVersion(): Promise<string | null>;
  readOverview(projectPath: string, options?: OverviewOptions): Promise<OverviewResult | ReaderFailure>;
  readMergeRequest(projectPath: string, iid: number, trigger: Trigger): Promise<MrObservation | ReaderFailure>;
  /** One portion of the MRs merged since a moment, oldest first, for the history import (UC-01 step 8). */
  listMerged(projectPath: string, since: string, page: number): Promise<MergedPortion | ReaderFailure>;
}

export type MergedPortion = {
  iids: number[];
  /** GitLab's count of the MRs listed, when it gives one. */
  total: number | null;
  nextPage: number | null;
};

export type OverviewOptions = {
  trigger?: Trigger;
  /** An observation already read at the same `updated_at`, which needs no second read. */
  reuse?: (iid: number, gitlabUpdatedAt: string) => MrObservation | null;
  /** Told after each portion (UC-24 E6). */
  onProgress?: (read: number, total: number) => void;
};

const FAILURES: readonly string[] = ['not_signed_in', 'not_visible', 'reader_out_of_date', 'gitlab_unavailable'];

export function isFailure(value: unknown): value is ReaderFailure {
  return typeof value === 'object' && value !== null && FAILURES.includes((value as { kind?: string }).kind ?? '');
}
