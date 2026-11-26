// Words for the working agreement (S6). These only put words on values the API returned.
import { formatClockTime, formatWorkingMinutes } from '../../design_system';
import type { Schemas } from '../../platform/api';

type Change = Schemas['AgreementChange'];
type Field = Change['field'];

const LABEL: Record<Field, string> = {
  responseTargetMinutes: 'Response target',
  escalationBufferMinutes: 'Escalation buffer',
  dailyReminderCap: 'Reminder cap',
  sparringTicketLimit: 'Sparring partner on at most',
  sparringHintLines: 'Suggest a sparring partner above',
  openReviewLimit: 'Open reviews per person, at most',
  authorOpenMrLimit: 'Open MRs awaiting review per author, at most',
  digestTime: 'Daily digest',
  preWeekendCheckTime: 'Pre-weekend check',
  projectResponseTarget: 'response target',
};

/** A working-time value of the agreement: "4 h", "30 min", "1 working day". */
export const hours = (minutes: number): string => formatWorkingMinutes(minutes);

function valueWords(field: Field, value: string | null): string {
  if (value === null) return field === 'projectResponseTarget' ? 'the team target' : 'off';
  if (field === 'responseTargetMinutes' || field === 'escalationBufferMinutes' || field === 'projectResponseTarget') return hours(Number(value));
  if (field === 'digestTime' || field === 'preWeekendCheckTime') return formatClockTime(value);
  if (field === 'dailyReminderCap') return `${value} a day`;
  if (field === 'sparringTicketLimit') return `${value} ${value === '1' ? 'ticket' : 'tickets'}`;
  if (field === 'sparringHintLines') return `${value} lines`;
  return value;
}

/** One change of a version: "Response target 4 h → 3 h", "archive: response target 8 h → the team target". */
export function changeWords(change: Change): string {
  const label = change.field === 'projectResponseTarget' ? `${change.projectName ?? 'A project'}: ${LABEL[change.field]}` : LABEL[change.field];
  return `${label} ${valueWords(change.field, change.from)} → ${valueWords(change.field, change.to)}`;
}

/** The rows of the agreement as a member reads them. */
export function valueRows(values: Schemas['AgreementValues'], projects: Schemas['Agreement']['projects']): { label: string; value: string }[] {
  return [
    { label: 'Response target', value: `${hours(values.responseTargetMinutes)} of working time` },
    { label: 'Escalation buffer', value: `${hours(values.escalationBufferMinutes)} of working time` },
    { label: 'Reminder cap per person', value: `${values.dailyReminderCap} a day` },
    { label: 'Sparring partner on at most', value: `${values.sparringTicketLimit} ${values.sparringTicketLimit === 1 ? 'ticket' : 'tickets'} at once` },
    { label: 'Suggest a sparring partner above', value: `${values.sparringHintLines} changed lines` },
    { label: 'Open reviews per person, at most', value: String(values.openReviewLimit) },
    { label: 'Open MRs awaiting review per author', value: values.authorOpenMrLimit === null ? 'No limit' : `At most ${values.authorOpenMrLimit}` },
    { label: 'Daily digest', value: formatClockTime(values.digestTime) },
    { label: 'Pre-weekend check', value: `${formatClockTime(values.preWeekendCheckTime)} on the last working day` },
    ...values.projectResponseTargets.map((target) => ({
      label: `${projects.find((p) => p.id === target.projectId)?.name ?? 'A project'}: response target`,
      value: `${hours(target.responseTargetMinutes)} of working time`,
    })),
  ];
}

/** A share as the preview states it: 0.71 is "71%". */
export const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** Reminders a day, beside "Now:": "about 4", "fewer than 1", "none". */
export function remindersWords(perDay: number): string {
  if (perDay === 0) return 'none';
  if (perDay < 1) return 'fewer than 1';
  return `about ${Math.round(perDay)}`;
}

/** The preview's sentence: "About 4 reminders a day would have been sent." */
export function remindersSentence(perDay: number): string {
  if (perDay === 0) return 'No reminders would have been sent.';
  if (perDay < 1) return 'Fewer than 1 reminder a day would have been sent.';
  const rounded = Math.round(perDay);
  return `About ${rounded} ${rounded === 1 ? 'reminder' : 'reminders'} a day would have been sent.`;
}
