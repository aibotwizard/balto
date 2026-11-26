// The baseline report (UC-13): team numbers per week, in working hours.
// Team-level only: nothing here is attributed to a person (constitution article 5),
// and every speed number comes with its health checks (article 6).
import type { MergeRequestDoc } from '../model';
import type { Stored } from '../ports';
import { percentile } from './percentiles';

export const MIN_MRS_FOR_PERCENTILES = 20; // UC-13 E1
const DAY_MINUTES = 24 * 60; // "waited more than 24 working hours"
const BASELINE_DAYS = 90;

export type Baseline = {
  mrCount: number;
  enoughData: boolean;
  incompleteCount: number;
  /** UC-13 E3, UC-01 E7: null when no import was started; while one runs, the baseline is partial. */
  historyImport: { percent: number | null; done: boolean } | null;
  weeks: {
    weekStart: string;
    mrCount: number;
    partial: boolean;
    speed: { firstResponseP75: number | null; firstResponseP90: number | null; timeInReviewP75: number | null; timeInReviewP90: number | null; shareOver24h: number } | null;
    health: { approvalsWithoutComments: number; approvalsWithinAMinute: number };
  }[];
  whereTimeWent: { reviewer: number; author: number; pipeline: number; nobody: number };
  slowest: { id: string; reference: string; title: string; projectName: string; timeInReviewMinutes: number; waitedOver24h: boolean }[];
};

/** The Monday of the week a moment falls in, in UTC, as YYYY-MM-DD. */
export function weekStart(instant: string): string {
  const date = new Date(instant);
  const sinceMonday = (date.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - sinceMonday)).toISOString().slice(0, 10);
}

export function computeBaseline(
  all: Stored<MergeRequestDoc>[],
  projectNames: Map<string, string>,
  now: Date,
  filter: { projectIds?: string[]; authored?: 'all' | 'agent' | 'human' } = {},
  imports: readonly ImportProgress[] = [],
): Baseline {
  const historyImport = importStateOf(imports);
  const importing = historyImport !== null && !historyImport.done;
  const since = new Date(now.getTime() - BASELINE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const inScope = all.filter(
    (mr) =>
      (!filter.projectIds || filter.projectIds.includes(mr.projectId)) &&
      (filter.authored === undefined || filter.authored === 'all' || mr.agentAuthored === (filter.authored === 'agent')),
  );
  // UC-13 E2: an MR whose timeline could not be derived is counted, not measured.
  const incompleteCount = inScope.filter((mr) => mr.state === null).length;
  const merged = inScope.filter((mr) => mr.state !== null && mr.mergedAt !== null && mr.mergedAt >= since);
  const enoughData = merged.length >= MIN_MRS_FOR_PERCENTILES;
  const thisWeek = weekStart(now.toISOString());

  const byWeek = new Map<string, Stored<MergeRequestDoc>[]>();
  for (const mr of merged) {
    const key = weekStart(mr.mergedAt as string);
    byWeek.set(key, [...(byWeek.get(key) ?? []), mr]);
  }
  const weeks = [...byWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([start, mrs]) => {
      const responses = mrs.map((m) => m.firstResponseMinutes).filter((v): v is number => v !== null);
      const inReview = mrs.map((m) => m.timeInReviewMinutes);
      return {
        weekStart: start,
        mrCount: mrs.length,
        partial: start === thisWeek || importing,
        speed: enoughData
          ? {
              firstResponseP75: percentile(responses, 75),
              firstResponseP90: percentile(responses, 90),
              timeInReviewP75: percentile(inReview, 75),
              timeInReviewP90: percentile(inReview, 90),
              shareOver24h: mrs.filter((m) => m.timeInReviewMinutes > DAY_MINUTES).length / mrs.length,
            }
          : null,
        health: {
          approvalsWithoutComments: mrs.filter((m) => m.health.approvedWithoutComments).length,
          approvalsWithinAMinute: mrs.filter((m) => m.health.approvedWithinAMinute).length,
        },
      };
    });

  const whereTimeWent = { reviewer: 0, author: 0, pipeline: 0, nobody: 0 };
  for (const mr of merged) {
    for (const interval of mr.timeline) {
      if (interval.holder.kind === 'reviewers') whereTimeWent.reviewer += interval.workingMinutes;
      else if (interval.holder.kind === 'author') whereTimeWent.author += interval.workingMinutes;
      else if (interval.holder.kind === 'automation') whereTimeWent.pipeline += interval.workingMinutes;
      else if (interval.holder.kind === 'nobody') whereTimeWent.nobody += interval.workingMinutes;
    }
  }

  const slowest = [...merged]
    .sort((a, b) => b.timeInReviewMinutes - a.timeInReviewMinutes)
    .slice(0, 10)
    .map((mr) => ({
      id: mr.id,
      reference: `!${mr.gitlabIid}`,
      title: mr.title,
      projectName: projectNames.get(mr.projectId) ?? '',
      timeInReviewMinutes: mr.timeInReviewMinutes,
      waitedOver24h: mr.timeInReviewMinutes > DAY_MINUTES,
    }));

  return { mrCount: merged.length, enoughData, incompleteCount, historyImport, weeks, whereTimeWent, slowest };
}

export type ImportProgress = { read: number; total: number | null; done: boolean };

/** One state for the imports of the projects in view: done when all are, a percentage when every total is known. */
export function importStateOf(imports: readonly ImportProgress[]): Baseline['historyImport'] {
  if (imports.length === 0) return null;
  const done = imports.every((i) => i.done);
  const known = imports.every((i) => i.done || i.total !== null);
  const total = imports.reduce((sum, i) => sum + (i.total ?? i.read), 0);
  const read = imports.reduce((sum, i) => sum + Math.min(i.read, i.total ?? i.read), 0);
  const percent = done ? 100 : known && total > 0 ? Math.min(99, Math.floor((read / total) * 100)) : known ? 0 : null;
  return { percent, done };
}
