// The words of the review queue (R1) and of the queue's actions on the MR card (R3). They word what
// the API returned and decide nothing.
import type { Schemas } from './api';
import { formatMoment } from '../design_system';
import { backFirstText } from './mr_words';

type Mr = Schemas['MrSummary'];

const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;
const andList = (names: string[]): string => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** What a row of "Waiting on me" says after the clock (UC-06 A3, E3). */
export function waitingStatus(mr: Mr): string | undefined {
  if (mr.checking) return 'Checking…';
  if (mr.reviewStartedBy.length > 0) return 'review in progress';
  return undefined;
}

/** A row of the two team sections: the MR's state, as the digest words it, and no number about a person. */
export function teamRowStatus(mr: Mr, now: Date = new Date()): string {
  if (mr.state !== 'needs_reviewer') return 'Past the response target';
  return mr.nobodyEligible ? `Needs reviewer · ${backFirstText(mr.nobodyEligible, now)}` : 'Needs reviewer';
}

/** The "Take it" sheet (R4): what happens, in words. */
export function takeWords(mr: Mr): { title: string; body: string; note: string } {
  const previous = mr.holder.kind === 'reviewers' ? andList(mr.holder.names.map(firstName)) : '';
  return {
    title: `Take ${mr.reference}?`,
    body: `You become the reviewer of "${mr.title}"${previous ? ` in place of ${previous}` : ''}, and your response clock starts now.`,
    note: 'Nothing is changed in GitLab.',
  };
}

/** UC-06 A3: a started review is not a response. `mine`: the viewer is the one reviewer who holds the MR. */
export function reviewStartedLine(mr: Mr, mine: boolean): string | null {
  if (mr.reviewStartedBy.length === 0) return null;
  if (mine) return 'Review in progress. It counts as your response once you submit it in GitLab.';
  return `${andList(mr.reviewStartedBy)} started a review. It is not a response yet, and the clock runs on.`;
}

// ---------------------------------------------------------------- UC-07: the reviewer's answers
type Options = Schemas['ReviewOptions'];
type Commitment = NonNullable<Mr['commitment']>;
export type HandOffReason = NonNullable<Schemas['HandOffInput']['reason']>;

const CHOICE: Record<Schemas['CommitChoice'], string> = { within_1_hour: 'Within 1 hour', end_of_day: 'By end of day', tomorrow_morning: 'Tomorrow morning' };

/** UC-07 A1: a time to commit to, with the moment the API says it means. */
export function commitChoiceLabel(choice: Options['commit']['choices'][number], now: Date = new Date()): string {
  return `${CHOICE[choice.choice]}: ${formatMoment(choice.promisedFor, now)}`;
}

/** UC-07 A1: the commitment on the clock chip and in a sentence. A promise, never a speed. */
export function commitmentWords(commitment: Commitment, now: Date = new Date()): { chip: string; line: string } {
  const when = formatMoment(commitment.promisedFor, now);
  if (commitment.mine) return { chip: `You: by ${when}`, line: `You committed to respond by ${when}. One commitment per round.` };
  return { chip: `${commitment.by}: by ${when}`, line: `${commitment.by} committed to respond by ${when}.` };
}

/** UC-07 step 3: availability and load of someone the review can go to. Reviews assigned, never a speed. */
export function personLine(person: Schemas['HandOffPerson']): string {
  const today = `${person.assignedToday} ${person.assignedToday === 1 ? 'review' : 'reviews'} today`;
  return `${person.workingNow ? 'available now' : 'not working now'} · ${today}, ${person.assignedLastFiveWorkingDays} this week`;
}

const NOT_ELIGIBLE: Record<Options['handOff']['notEligible'][number]['reason'], string> = {
  username_unknown: 'GitLab username not known',
  cannot_approve: 'cannot approve in this project',
  author: 'the author',
  excluded: 'not a reviewer for this MR',
  off: 'off',
  time_off_soon: 'off before the response target ends',
  at_capacity: 'at capacity',
  open_review_limit: 'at the limit of open reviews',
};

/** Why someone cannot take the review. For time off, when they are back and never why they are off. */
export function notEligibleWords(person: Options['handOff']['notEligible'][number], now: Date = new Date()): string {
  if (person.reason === 'off' && person.offUntil !== null) return `off until ${formatMoment(person.offUntil, now)}`;
  return NOT_ELIGIBLE[person.reason];
}

/** What the "Can't review" sheet adds under the choice (R4; UC-07 A3, A4, E2). */
export function cantReviewNotes(handOff: Options['handOff'], reason: HandOffReason | null): string[] {
  const notes: string[] = [];
  if (reason === 'wrong_person') notes.push('You will not be picked for this MR again.');
  if (handOff.sparringOn !== null) notes.push(`For this MR only. You stay sparring partner on ${handOff.sparringOn}.`);
  if (handOff.handOffs === 1) notes.push('This MR was handed off once already. After a second hand-off Balto stops reassigning it.');
  return notes;
}
