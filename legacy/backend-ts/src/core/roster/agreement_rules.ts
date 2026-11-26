// The rules of the working agreement (UC-03): its values, their ranges, what changed between
// two versions, which version governs a review, and the preview against the last 30 days.
// Pure: no database, no network, no reading the current time.
import { BALTO_ZONE } from '../clock';
import { addDays, formatLocalDate, localDateOf, localToUtcMs, parseLocalTime, weekdayOf } from '../clock/zone';

export type ProjectTarget = { projectId: string; responseTargetMinutes: number };

/** Durations are working minutes (constitution article 7). Nothing here names a person. */
export type AgreementValues = {
  responseTargetMinutes: number;
  escalationBufferMinutes: number;
  dailyReminderCap: number;
  sparringTicketLimit: number;
  sparringHintLines: number;
  openReviewLimit: number;
  /** UC-03 A1: a prompt for the author, off when null. */
  authorOpenMrLimit: number | null;
  digestTime: string;
  preWeekendCheckTime: string;
  /** UC-03 A2. */
  projectResponseTargets: ProjectTarget[];
};

/** UC-03 step 1. The proposed values are the team's to confirm (plan, section 7). */
export const DEFAULT_AGREEMENT: AgreementValues = {
  responseTargetMinutes: 4 * 60,
  escalationBufferMinutes: 2 * 60,
  dailyReminderCap: 3,
  sparringTicketLimit: 2,
  sparringHintLines: 400,
  openReviewLimit: 5,
  authorOpenMrLimit: null,
  digestTime: '09:00',
  preWeekendCheckTime: '14:00',
  projectResponseTargets: [],
};

/** A week of working time: five days of eight hours. UC-03 E1 allows a buffer of at most a week. */
export const WORKING_WEEK_MINUTES = 5 * 8 * 60;

type NumberField = 'responseTargetMinutes' | 'escalationBufferMinutes' | 'dailyReminderCap' | 'sparringTicketLimit' | 'sparringHintLines' | 'openReviewLimit' | 'authorOpenMrLimit';

export const AGREEMENT_RANGES: Record<NumberField, { min: number; max: number }> = {
  responseTargetMinutes: { min: 1, max: WORKING_WEEK_MINUTES },
  escalationBufferMinutes: { min: 0, max: WORKING_WEEK_MINUTES },
  dailyReminderCap: { min: 1, max: 20 },
  sparringTicketLimit: { min: 1, max: 10 },
  sparringHintLines: { min: 1, max: 10_000 },
  // Zero is in range and leaves nobody eligible: that is refused at publishing, with its own reason (UC-03 E2).
  openReviewLimit: { min: 0, max: 50 },
  authorOpenMrLimit: { min: 1, max: 50 },
};

const LABELS: Record<NumberField, string> = {
  responseTargetMinutes: 'The response target',
  escalationBufferMinutes: 'The escalation buffer',
  dailyReminderCap: 'The reminder cap',
  sparringTicketLimit: 'The number of tickets for a sparring partner',
  sparringHintLines: 'The size above which a sparring partner is suggested',
  openReviewLimit: 'The limit on open reviews per person',
  authorOpenMrLimit: 'The limit on open MRs per author',
};

export type Invalid = { code: 'out_of_range' | 'invalid_time'; field: string; message: string };

function rangeMessage(field: NumberField): string {
  const { min, max } = AGREEMENT_RANGES[field];
  if (field === 'responseTargetMinutes') return `The response target must be more than 0 and at most ${max / 60} working hours.`;
  if (field === 'escalationBufferMinutes') return `The escalation buffer must be at most one week: ${max / 60} working hours.`;
  return `${LABELS[field]} must be between ${min} and ${max}.`;
}

function inRange(field: NumberField, value: number): boolean {
  const { min, max } = AGREEMENT_RANGES[field];
  return Number.isInteger(value) && value >= min && value <= max;
}

/** UC-03 E1: the first value outside its range, with the range in words. Null when all are valid. */
export function invalidValue(values: AgreementValues): Invalid | null {
  const numbers: Exclude<NumberField, 'authorOpenMrLimit'>[] = ['responseTargetMinutes', 'escalationBufferMinutes', 'dailyReminderCap', 'sparringTicketLimit', 'sparringHintLines', 'openReviewLimit'];
  for (const field of numbers) {
    if (!inRange(field, values[field])) return { code: 'out_of_range', field, message: rangeMessage(field) };
  }
  if (values.authorOpenMrLimit !== null && !inRange('authorOpenMrLimit', values.authorOpenMrLimit)) {
    return { code: 'out_of_range', field: 'authorOpenMrLimit', message: rangeMessage('authorOpenMrLimit') };
  }
  for (const field of ['digestTime', 'preWeekendCheckTime'] as const) {
    if (!/^\d{2}:\d{2}$/.test(values[field]) || parseLocalTime(values[field]) === null) {
      return { code: 'invalid_time', field, message: 'Enter a time of day, for example 09:00.' };
    }
  }
  for (const target of values.projectResponseTargets) {
    if (!inRange('responseTargetMinutes', target.responseTargetMinutes)) {
      return { code: 'out_of_range', field: 'projectResponseTargets', message: rangeMessage('responseTargetMinutes') };
    }
  }
  return null;
}

/** UC-03 E2: the rule that leaves nobody eligible to review, as a sentence. Null when somebody is. */
export function nobodyEligible(values: AgreementValues): { field: string; message: string } | null {
  if (values.openReviewLimit === 0) {
    return { field: 'openReviewLimit', message: 'With at most 0 open reviews per person, nobody can be assigned.' };
  }
  return null;
}

/** One order and one target per project, so that two equal agreements are stored alike. */
export function normalised(values: AgreementValues): AgreementValues {
  const byProject = new Map(values.projectResponseTargets.map((t) => [t.projectId, t.responseTargetMinutes]));
  return {
    responseTargetMinutes: values.responseTargetMinutes,
    escalationBufferMinutes: values.escalationBufferMinutes,
    dailyReminderCap: values.dailyReminderCap,
    sparringTicketLimit: values.sparringTicketLimit,
    sparringHintLines: values.sparringHintLines,
    openReviewLimit: values.openReviewLimit,
    authorOpenMrLimit: values.authorOpenMrLimit,
    digestTime: values.digestTime,
    preWeekendCheckTime: values.preWeekendCheckTime,
    projectResponseTargets: [...byProject.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([projectId, responseTargetMinutes]) => ({ projectId, responseTargetMinutes })),
  };
}

export type ChangeField = Exclude<keyof AgreementValues, 'projectResponseTargets'> | 'projectResponseTarget';
export type AgreementChange = { field: ChangeField; projectId: string | null; from: string | null; to: string | null };

const text = (value: number | string | null | undefined): string | null => (value === null || value === undefined ? null : String(value));

/** What a version changes against the one before it, in the order of the screen. */
export function agreementChanges(before: AgreementValues, after: AgreementValues): AgreementChange[] {
  const fields = ['responseTargetMinutes', 'escalationBufferMinutes', 'dailyReminderCap', 'sparringTicketLimit', 'sparringHintLines', 'openReviewLimit', 'authorOpenMrLimit', 'digestTime', 'preWeekendCheckTime'] as const;
  const changes: AgreementChange[] = [];
  for (const field of fields) {
    if (before[field] !== after[field]) changes.push({ field, projectId: null, from: text(before[field]), to: text(after[field]) });
  }
  const was = new Map(before.projectResponseTargets.map((t) => [t.projectId, t.responseTargetMinutes]));
  const is = new Map(after.projectResponseTargets.map((t) => [t.projectId, t.responseTargetMinutes]));
  for (const projectId of [...new Set([...was.keys(), ...is.keys()])].sort()) {
    if (was.get(projectId) !== is.get(projectId)) changes.push({ field: 'projectResponseTarget', projectId, from: text(was.get(projectId)), to: text(is.get(projectId)) });
  }
  return changes;
}

export type PublishedAgreement = { version: number; publishedAt: string; values: AgreementValues };

/**
 * UC-03 step 4: the version that governs a review is the latest one published at or before the
 * moment the review was requested. Null when none was, or when no review was requested yet.
 */
export function agreementAt<T extends PublishedAgreement>(versions: readonly T[], requestedAt: string | null): T | null {
  if (requestedAt === null) return null;
  let found: T | null = null;
  for (const v of versions) {
    if (v.publishedAt <= requestedAt && (found === null || v.version > found.version)) found = v;
  }
  return found;
}

/** UC-03 A2: a project's own response target, else the team's. */
export function responseTargetFor(values: AgreementValues, projectId: string): number {
  return values.projectResponseTargets.find((t) => t.projectId === projectId)?.responseTargetMinutes ?? values.responseTargetMinutes;
}

export const PREVIEW_DAYS = 30;
/** Below this many reviews the preview gives no share: a handful of reviews says little. */
export const MIN_REVIEWS_FOR_PREVIEW = 20;

export type PastReview = { projectId: string; requestedAt: string; firstResponseMinutes: number };
export type AgreementPreview = {
  reviews: number;
  enoughHistory: boolean;
  shareMet: number | null;
  shareMetNow: number | null;
  remindersPerDay: number | null;
  remindersPerDayNow: number | null;
  nobodyEligible: string | null;
};

/** The 30 Bern calendar days before today: the moment they start, and how many of them are team working days. */
function previewWindow(now: Date, holidays: readonly string[]): { since: string; workingDays: number } {
  const today = localDateOf(BALTO_ZONE, now.getTime());
  let workingDays = 0;
  for (let back = 1; back <= PREVIEW_DAYS; back += 1) {
    const day = addDays(today, -back);
    const weekday = weekdayOf(day);
    if (weekday !== 'sat' && weekday !== 'sun' && !holidays.includes(formatLocalDate(day))) workingDays += 1;
  }
  return { since: new Date(localToUtcMs(BALTO_ZONE, addDays(today, -PREVIEW_DAYS), 0)).toISOString(), workingDays };
}

function effectOf(values: AgreementValues, reviews: readonly PastReview[], workingDays: number, activeMembers: number): { shareMet: number; remindersPerDay: number } {
  let met = 0;
  let reminders = 0;
  for (const review of reviews) {
    const target = responseTargetFor(values, review.projectId);
    if (review.firstResponseMinutes <= target) met += 1;
    else {
      reminders += 1; // UC-09 step 2: one reminder to the holder at the target
      if (review.firstResponseMinutes > target + values.escalationBufferMinutes) reminders += 1; // step 3: the offer to the author
    }
  }
  // Nobody receives more than the cap on a day, so the team cannot receive more than the cap for each member.
  const perDay = Math.min(workingDays > 0 ? reminders / workingDays : 0, values.dailyReminderCap * activeMembers);
  return { shareMet: Math.round((met / reviews.length) * 100) / 100, remindersPerDay: Math.round(perDay * 10) / 10 };
}

/**
 * UC-03 step 2: what the values would have meant for the reviews of the last 30 days, beside
 * the same numbers for the published version. A review counts when it got a first response.
 */
export function previewAgreement(
  values: AgreementValues,
  published: AgreementValues | null,
  history: readonly PastReview[],
  context: { now: Date; holidays: readonly string[]; activeMembers: number },
): AgreementPreview {
  const { since, workingDays } = previewWindow(context.now, context.holidays);
  const nowIso = context.now.toISOString();
  const reviews = history.filter((r) => r.requestedAt >= since && r.requestedAt <= nowIso);
  const enoughHistory = reviews.length >= MIN_REVIEWS_FOR_PREVIEW;
  const draft = enoughHistory ? effectOf(values, reviews, workingDays, context.activeMembers) : null;
  const current = enoughHistory && published ? effectOf(published, reviews, workingDays, context.activeMembers) : null;
  return {
    reviews: reviews.length,
    enoughHistory,
    shareMet: draft?.shareMet ?? null,
    shareMetNow: current?.shareMet ?? null,
    remindersPerDay: draft?.remindersPerDay ?? null,
    remindersPerDayNow: current?.remindersPerDay ?? null,
    nobodyEligible: nobodyEligible(values)?.message ?? null,
  };
}
