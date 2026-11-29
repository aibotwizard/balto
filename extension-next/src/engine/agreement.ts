// The working agreement in extension-next (UC-03). A team publishes it in team.json; a member
// without a team keeps "My way of working" in this browser. This module turns either into the
// values the core reads, checks a new version before it is saved (UC-03 E1, E2), puts into words
// what a version changes, and reads the history of versions from team.json's commits in GitLab.
import { parseLocalTime } from '../core/clock/zone';
import { DEFAULT_AGREEMENT, agreementChanges, nobodyEligible, type AgreementChange, type AgreementValues } from '../core/roster/agreement_rules';
import { isFailure, type GitLabPort, type ReaderFailure, type SpaceRef } from '../gitlab/port';
import { AGREEMENT_LIMITS, parseFile, teamSchema, type ProjectTarget, type TeamAgreement } from '../teamspace/schemas';
import { duration } from '../words';
import { DEFAULT_OWN, type OwnAgreement } from './model';

/** The values of a version, without who published it and when. */
export type AgreementInput = Omit<TeamAgreement, 'version' | 'publishedAt' | 'publishedBy' | 'authorOpenMrLimit' | 'projectTargets'> & {
  authorOpenMrLimit: number | null;
  projectTargets: ProjectTarget[];
};

type AgreementLike = Omit<TeamAgreement, 'version' | 'publishedAt' | 'publishedBy'>;

const minutes = (hours: number): number => Math.round(hours * 60);

/** The agreement as the core reads it: the team's when there is one, else the member's own, else the defaults (UC-30 step 2). */
export function agreementValues(agreement: AgreementLike | null | undefined, own: OwnAgreement | null = null): AgreementValues {
  if (agreement) {
    return {
      ...DEFAULT_AGREEMENT,
      responseTargetMinutes: minutes(agreement.responseTargetHours),
      escalationBufferMinutes: minutes(agreement.escalationBufferHours),
      dailyReminderCap: agreement.reminderCapPerDay,
      sparringTicketLimit: agreement.sparringLimit,
      sparringHintLines: agreement.hintSizeLines,
      openReviewLimit: agreement.openReviewLimit,
      authorOpenMrLimit: agreement.authorOpenMrLimit ?? null,
      digestTime: agreement.digestTime,
      preWeekendCheckTime: agreement.preWeekendTime,
      projectResponseTargets: (agreement.projectTargets ?? []).map((t) => ({ projectId: t.path, responseTargetMinutes: minutes(t.responseTargetHours) })),
    };
  }
  const o = own ?? DEFAULT_OWN;
  return {
    ...DEFAULT_AGREEMENT,
    responseTargetMinutes: minutes(o.responseTargetHours),
    escalationBufferMinutes: minutes(o.escalationBufferHours),
    dailyReminderCap: o.reminderCapPerDay,
    digestTime: o.digestTime,
    preWeekendCheckTime: o.preWeekendTime,
  };
}

/** The GitLab label that marks an MR urgent. */
export const urgentLabelOf = (agreement: AgreementLike | null | undefined, own: OwnAgreement | null): string => agreement?.urgentLabel ?? own?.urgentLabel ?? DEFAULT_OWN.urgentLabel;

// ---- UC-03 E1, E2: the check before saving ----

export type Refusal = { field: string; message: string };

type Limited = keyof typeof AGREEMENT_LIMITS;

const LABELS: Record<Limited, string> = {
  responseTargetHours: 'The response target',
  escalationBufferHours: 'The escalation buffer',
  reminderCapPerDay: 'The reminder cap',
  openReviewLimit: 'The limit on open reviews per person',
  sparringLimit: 'The number of tickets for one sparring partner',
  hintSizeLines: 'The size above which a sparring partner is suggested',
  authorOpenMrLimit: 'The limit on open MRs per author',
};

const WHOLE: Limited[] = ['reminderCapPerDay', 'openReviewLimit', 'sparringLimit', 'hintSizeLines', 'authorOpenMrLimit'];

function outOfRange(field: Limited, value: number): Refusal | null {
  const { min, max } = AGREEMENT_LIMITS[field];
  if (Number.isFinite(value) && value >= min && value <= max && (!WHOLE.includes(field) || Number.isInteger(value))) return null;
  if (field === 'responseTargetHours') return { field, message: `The response target must be more than 0 and at most ${max} working hours.` };
  if (field === 'escalationBufferHours') return { field, message: `The escalation buffer must be at most one week: ${max} working hours.` };
  return { field, message: `${LABELS[field]} must be a whole number from ${min} to ${max}.` };
}

function badTime(field: string, value: string): Refusal | null {
  return /^\d{2}:\d{2}$/.test(value) && parseLocalTime(value) !== null ? null : { field, message: 'Enter a time of day, for example 09:00.' };
}

function badLabel(value: string): Refusal | null {
  return /^[^\n]{1,60}$/.test(value.trim()) ? null : { field: 'urgentLabel', message: 'The urgent label is the name of a GitLab label: 1 to 60 characters.' };
}

/** The first value a team's version may not have, with the allowed range in words. Null when it can be published. */
export function checkAgreement(input: AgreementInput): Refusal | null {
  // UC-03 E2 first: a limit of 0 open reviews is a rule that leaves nobody, not a typing mistake.
  const nobody = nobodyEligible(agreementValues({ ...input }));
  if (nobody) return nobody;
  const numbers: [Limited, number][] = [
    ['responseTargetHours', input.responseTargetHours],
    ['escalationBufferHours', input.escalationBufferHours],
    ['reminderCapPerDay', input.reminderCapPerDay],
    ['sparringLimit', input.sparringLimit],
    ['hintSizeLines', input.hintSizeLines],
    ['openReviewLimit', input.openReviewLimit],
  ];
  if (input.authorOpenMrLimit !== null) numbers.push(['authorOpenMrLimit', input.authorOpenMrLimit]);
  for (const [field, value] of numbers) {
    const refusal = outOfRange(field, value);
    if (refusal) return refusal;
  }
  for (const target of input.projectTargets) {
    if (outOfRange('responseTargetHours', target.responseTargetHours)) return { field: 'projectTargets', message: `${target.path}: the response target must be more than 0 and at most ${AGREEMENT_LIMITS.responseTargetHours.max} working hours.` };
  }
  return badTime('digestTime', input.digestTime) ?? badTime('preWeekendTime', input.preWeekendTime) ?? badLabel(input.urgentLabel);
}

/** The same check for "My way of working". */
export function checkOwn(own: OwnAgreement): Refusal | null {
  for (const field of ['responseTargetHours', 'escalationBufferHours', 'reminderCapPerDay'] as const) {
    const refusal = outOfRange(field, own[field]);
    if (refusal) return refusal;
  }
  return badTime('digestTime', own.digestTime) ?? badTime('preWeekendTime', own.preWeekendTime) ?? badLabel(own.urgentLabel);
}

/** What the editor sends, in the form team.json keeps: one target per project, in the order of the paths. */
export function normalisedInput(input: AgreementInput): AgreementInput {
  const byPath = new Map(input.projectTargets.map((t) => [t.path, t.responseTargetHours]));
  return {
    ...input,
    urgentLabel: input.urgentLabel.trim(),
    projectTargets: [...byPath.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([path, responseTargetHours]) => ({ path, responseTargetHours })),
  };
}

// ---- what a version changes, in words ----

const CHANGE_LABEL: Record<AgreementChange['field'], string> = {
  responseTargetMinutes: 'Response target',
  escalationBufferMinutes: 'Escalation buffer',
  dailyReminderCap: 'Reminder cap',
  sparringTicketLimit: 'Sparring partner on at most',
  sparringHintLines: 'Suggest a sparring partner above',
  openReviewLimit: 'Open reviews per person, at most',
  authorOpenMrLimit: 'Open MRs awaiting review per author, at most',
  digestTime: 'Daily digest',
  preWeekendCheckTime: 'List before the weekend',
  projectResponseTarget: 'response target',
};

function valueWords(field: AgreementChange['field'], value: string | null): string {
  if (value === null) return field === 'projectResponseTarget' ? 'the team target' : 'off';
  if (field === 'responseTargetMinutes' || field === 'escalationBufferMinutes' || field === 'projectResponseTarget') return duration(Number(value));
  if (field === 'dailyReminderCap') return `${value} a day`;
  if (field === 'sparringTicketLimit') return `${value} ${value === '1' ? 'ticket' : 'tickets'}`;
  if (field === 'sparringHintLines') return `${value} lines`;
  return value;
}

/** "Response target 4 h → 3 h", "payments/web: response target 8 h → the team target". */
export function changeWords(change: AgreementChange): string {
  const label = change.field === 'projectResponseTarget' ? `${change.projectId ?? 'A project'}: ${CHANGE_LABEL[change.field]}` : CHANGE_LABEL[change.field];
  return `${label} ${valueWords(change.field, change.from)} → ${valueWords(change.field, change.to)}`;
}

/** Every change from one version to the next, in the order of the screen. */
export function changesBetween(before: AgreementLike, after: AgreementLike): string[] {
  const words = agreementChanges(agreementValues(before), agreementValues(after)).map(changeWords);
  if (before.urgentLabel !== after.urgentLabel) words.push(`Urgent label "${before.urgentLabel}" → "${after.urgentLabel}"`);
  return words;
}

// ---- the history, read from GitLab ----

export type AgreementVersion = { version: number; publishedAt: string; publishedBy: string; changes: string[]; first: boolean };

/** How many commits of team.json the history reads. Older versions stay in GitLab's own history of the file. */
export const HISTORY_COMMITS = 20;

/**
 * UC-03 step 4: the versions of the agreement, newest first, each with what it changed. Read from
 * the commits of team.json; a commit that changed only the projects keeps the version and is skipped.
 */
export async function agreementHistory(gitlab: GitLabPort, space: SpaceRef): Promise<AgreementVersion[] | ReaderFailure> {
  const commits = await gitlab.fileCommits(space.path, 'team.json', space.defaultBranch);
  if (isFailure(commits)) return commits;
  const versions: TeamAgreement[] = [];
  for (const commit of commits.slice(0, HISTORY_COMMITS)) {
    const file = await gitlab.file(space.path, 'team.json', commit.id);
    if (isFailure(file)) return file;
    if (!file) continue;
    const parsed = parseFile(teamSchema, file.content);
    if (!parsed.ok || versions.some((v) => v.version === parsed.value.agreement.version)) continue;
    versions.push(parsed.value.agreement);
  }
  versions.sort((a, b) => b.version - a.version);
  return versions.map((v, i) => {
    const older = versions[i + 1];
    return { version: v.version, publishedAt: v.publishedAt, publishedBy: v.publishedBy, changes: older ? changesBetween(older, v) : [], first: !older && v.version === 1 };
  });
}
