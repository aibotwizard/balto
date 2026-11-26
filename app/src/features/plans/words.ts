// The words of the review plan screens (R6 to R8, UC-22). They word what the API returned and decide nothing.
import { formatCalendarDay, formatDay } from '../../design_system';
import type { Schemas } from '../../platform/api';

type Plan = Schemas['ReviewPlan'];
type Person = Plan['people'][number];
type Candidate = Schemas['PartnerCandidates']['candidates'][number];
export type Mode = Schemas['ReviewMode'];

export const MODE_LABEL: Record<Mode, string> = { sparring: 'Sparring', pool: 'Pool', anyone: 'Anyone' };

/** One line on what each mode suits (R7). */
export const MODE_HINT: Record<Mode, string> = {
  sparring: 'One partner follows the ticket. For bigger tasks.',
  pool: 'Balto picks one of the people you name, for each MR.',
  anyone: 'The next developer. For bug fixes and small changes.',
};

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;

/** "Ana", "Ana and Ben", "Ana, Ben and Mia". */
export function namesList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** A row of R6: "payments-api · Sparring · Ana". */
export function planSummary(plan: Plan): string {
  const people = plan.people.map((p) => firstName(p.name)).join(', ');
  return [plan.projectName, MODE_LABEL[plan.mode], ...(people ? [people] : [])].join(' · ');
}

/** What an active plan waits for while its MRs are assigned as in Anyone (UC-22 A2, E3). Null when it is followed. */
export function planWarning(plan: Plan): string | null {
  if (plan.status !== 'active' || plan.mode === 'anyone' || plan.assignedAs !== 'anyone') return null;
  if (plan.mode === 'pool') return 'The pool has fewer than two people';
  if (plan.people.length === 0) return 'Nobody is left in this plan';
  const names = (answer: Person['answer']) => namesList(plan.people.filter((p) => p.answer === answer).map((p) => firstName(p.name)));
  const asked = names('asked');
  if (asked) return `Waiting for ${asked} to accept`;
  const silent = plan.people.filter((p) => p.answer === 'no_answer');
  if (silent.length > 0) return `${names('no_answer')} ${silent.length === 1 ? 'has' : 'have'} not answered`;
  const declined = names('declined');
  return declined ? `${declined} declined` : null;
}

const ANSWER: Record<Person['answer'], string> = { asked: 'asked', no_answer: 'no answer yet', accepted: 'accepted', declined: 'declined', not_asked: '' };

/** A person of a plan after their name: the answer, whom they stand in for, and when they are back. Never why they are off. */
export function answerWords(person: Person): string {
  return [
    ANSWER[person.answer],
    ...(person.standInForName ? [`standing in for ${firstName(person.standInForName)}${person.standInUntil ? ` until ${formatCalendarDay(person.standInUntil, { weekday: false })}` : ''}`] : []),
    ...(person.offUntil ? [`off until ${formatDay(person.offUntil)}`] : []),
  ].filter(Boolean).join(' · ');
}

/** Time off as dates, in the viewer's locale: "25 Nov to 29 Nov", or "25 Nov" for one day. */
export function offDates(off: { from: string; until: string }): string {
  const from = formatCalendarDay(off.from, { weekday: false });
  const until = formatCalendarDay(off.until, { weekday: false });
  return off.from === off.until ? from : `${from} to ${until}`;
}

/** A candidate after their name (R7): "partner on 2 tickets (limit) · off 25 Nov to 29 Nov". */
export function candidateWords(candidate: Candidate): string {
  const tickets = `partner on ${candidate.ticketCount} ${candidate.ticketCount === 1 ? 'ticket' : 'tickets'}${candidate.atLimit ? ' (limit)' : ''}`;
  return candidate.off ? `${tickets} · off ${offDates(candidate.off)}` : tickets;
}

/** The button of the editor (UC-22 step 5). */
export function saveLabel(mode: Mode, names: string[]): string {
  if (mode === 'pool') return 'Save the pool';
  if (mode === 'anyone') return 'Use Anyone';
  return names.length > 0 ? `Ask ${namesList(names)}` : 'Ask a partner';
}

/** The line above the button: who is asked (UC-22 step 4), or what is still missing. */
export function whoIsAsked(mode: Mode, names: string[]): string {
  if (mode === 'anyone') return 'Each MR goes to the next developer.';
  if (mode === 'pool') return names.length < 2 ? 'A pool needs at least two people.' : 'Nobody is asked. Balto picks one of them for each MR.';
  if (names.length === 0) return 'Name at least one sparring partner.';
  return names.length === 1
    ? `${names[0]} is asked once and accepts or declines under Review plans.`
    : `${namesList(names)} are each asked once and accept or decline under Review plans.`;
}

/** A calendar day in Bern time, as a date field takes it. */
export function bernDate(at: string): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(date);
}

/** The people of a plan as the API takes them back, keeping who stands in for whom (UC-22 A4). */
export function peopleInput(people: Person[]): Schemas['PlanPersonInput'][] {
  return people.map((p) => {
    const covered = p.standInForName ? people.find((other) => other.name === p.standInForName && other.memberId !== p.memberId) : undefined;
    return covered && p.standInUntil ? { memberId: p.memberId, standInFor: covered.memberId, standInUntil: p.standInUntil } : { memberId: p.memberId };
  });
}
