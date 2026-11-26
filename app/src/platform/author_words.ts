// The words of "My MRs" (R2) and of the author's sheets (R4; UC-08, UC-10). They word what the API
// returned and decide nothing: which action is next, and what is allowed, is the API's answer.
import { formatMoment, formatWorkingMinutes, stateLabel } from '../design_system';
import type { Schemas } from './api';
import { commitmentWords } from './queue_words';

type Mr = Schemas['MrSummary'];

const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;
const andList = (names: string[]): string => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** What a row of "My MRs" says after the holder: why it waits, in the MR's own terms and never a person's speed. */
export function authorStatus(mr: Mr, now: Date = new Date()): string {
  if (mr.state === 'waiting_for_review') {
    if (mr.couldNotReach !== null) return `Couldn't reach ${mr.couldNotReach}`;
    if (mr.commitment) return commitmentWords(mr.commitment, now).chip;
    if (mr.nudgedAt !== null) return `Nudged at ${formatMoment(mr.nudgedAt, now)}`;
    if (mr.responseMinutesLeft !== null && mr.responseMinutesLeft >= 0) {
      const names = mr.holder.names.map(firstName);
      return `${andList(names)} ${names.length > 1 ? 'have' : 'has'} ${formatWorkingMinutes(mr.responseMinutesLeft)} left`;
    }
    if (mr.responseMinutesLeft !== null) return 'Past the response target';
  }
  if (mr.state === 'with_author') {
    if (mr.answeredBy.length > 0) return `${andList(mr.answeredBy)} responded`;
    if (mr.pipeline === 'failed') return 'The pipeline failed';
  }
  if (mr.state === 'ready_to_merge') return 'Approved';
  return stateLabel(mr.state);
}

/** The one next action of a row, as the API named it. */
export function nextActionLabel(mr: Mr): string | null {
  switch (mr.nextAction) {
    case 'nudge':
      return 'Nudge';
    case 'reassign':
      return 'Reassign';
    case 'hand_back':
      return `Hand back to ${andList(mr.answeredBy)}`;
    case 'merge_in_gitlab':
      return 'Merge in GitLab';
    case 'fix_pipeline':
      return 'Fix the pipeline';
    default:
      return null;
  }
}

const ordinal = (n: number): string => {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
};

/** UC-08 A2: urgent stays rare because it is counted and seen. */
export function urgentCountLine(thisMonth: number): string {
  return `The team sees urgent marks. This would be the ${ordinal(thisMonth + 1)} this month.`;
}

export const URGENT_REASON: Record<'incident' | 'blocks_several', string> = { incident: 'Incident', blocks_several: 'Blocks several people' };

/** UC-10 step 4, A3: what a hand-back starts. `instead`: the person named while the reviewer is away. */
export function handBackWords(round: number, to: string[], instead: string | null): string {
  if (instead === null) return `Round ${round + 1} starts with a new response clock for ${andList(to)}.`;
  return `${andList(to)} ${to.length > 1 ? 'are' : 'is'} away. Round ${round + 1} starts with a new response clock for ${firstName(instead)}, who sees that it is round ${round + 1}.`;
}
