import { describe, expect, it } from 'vitest';
import { formatCalendarDay, formatDay } from '../../design_system';
import type { Schemas } from '../../platform/api';
import { answerWords, candidateWords, firstName, namesList, offDates, planSummary, planWarning, saveLabel, whoIsAsked } from './words';

type Plan = Schemas['ReviewPlan'];
type Person = Plan['people'][number];

// Dates are worded in the viewer's locale, so the tests word them the same way.
const day = (date: string) => formatCalendarDay(date, { weekday: false });

const person = (name: string, answer: Person['answer'], more: Partial<Person> = {}): Person => ({
  memberId: name.toLowerCase(), name, answer, askedAt: '2026-11-20T09:00:00.000Z', offUntil: null, standInForName: null, standInUntil: null, ...more,
});
const plan = (more: Partial<Plan>): Plan => ({
  id: 'p1', projectId: 'pr1', projectName: 'payments-api', jiraKey: 'PAY-123', title: null, label: 'PAY-123', scope: 'ticket', mergeRequestId: null,
  lead: { memberId: 'sam', name: 'Sam Lead' }, mode: 'sparring', everyPartnerReviews: false, people: [], removed: [], status: 'active',
  startedAt: '2026-11-20T09:00:00.000Z', endedAt: null, assignedAs: 'sparring', proposedNext: null, openMrs: 0, myRole: 'lead', myAnswer: null, canEdit: true, ...more,
});

describe('UC-22 the words of a review plan', () => {
  it('UC-22 step 3: people are named by their first name, in a list that reads as a sentence', () => {
    expect(firstName('Ana Kovač')).toBe('Ana');
    expect(namesList([])).toBe('');
    expect(namesList(['Ana'])).toBe('Ana');
    expect(namesList(['Ana', 'Ben'])).toBe('Ana and Ben');
    expect(namesList(['Ana', 'Ben', 'Mia'])).toBe('Ana, Ben and Mia');
  });

  it('UC-22 main flow: a row of the list says the project, the mode and the people', () => {
    expect(planSummary(plan({ people: [person('Ana Kovač', 'accepted')] }))).toBe('payments-api · Sparring · Ana');
    expect(planSummary(plan({ mode: 'pool', people: [person('Ben B', 'not_asked'), person('Mia M', 'not_asked')] }))).toBe('payments-api · Pool · Ben, Mia');
    expect(planSummary(plan({ mode: 'anyone', assignedAs: 'anyone' }))).toBe('payments-api · Anyone');
  });

  it('UC-22 A2, E3: a plan that cannot be followed yet says what it waits for', () => {
    expect(planWarning(plan({ people: [person('Ana Kovač', 'accepted')] }))).toBeNull();
    expect(planWarning(plan({ mode: 'anyone', assignedAs: 'anyone' }))).toBeNull();
    expect(planWarning(plan({ assignedAs: 'anyone', people: [person('Ben B', 'asked')] }))).toBe('Waiting for Ben to accept');
    expect(planWarning(plan({ assignedAs: 'anyone', people: [person('Ben B', 'no_answer')] }))).toBe('Ben has not answered');
    expect(planWarning(plan({ assignedAs: 'anyone', people: [person('Ana Kovač', 'declined')] }))).toBe('Ana declined');
    expect(planWarning(plan({ assignedAs: 'anyone', people: [] }))).toBe('Nobody is left in this plan');
    expect(planWarning(plan({ mode: 'pool', assignedAs: 'anyone', people: [person('Ben B', 'not_asked')] }))).toBe('The pool has fewer than two people');
    expect(planWarning(plan({ status: 'ended', assignedAs: 'anyone', people: [person('Ben B', 'asked')] }))).toBeNull();
  });

  it('UC-22 step 4, A4: a person shows their answer, a stand-in whom they cover, and when they are back, never why they are off', () => {
    expect(answerWords(person('Ana', 'asked'))).toBe('asked');
    expect(answerWords(person('Ana', 'no_answer'))).toBe('no answer yet');
    expect(answerWords(person('Ana', 'accepted'))).toBe('accepted');
    expect(answerWords(person('Ana', 'declined'))).toBe('declined');
    expect(answerWords(person('Ana', 'not_asked'))).toBe('');
    expect(answerWords(person('Ben', 'accepted', { standInForName: 'Ana Kovač', standInUntil: '2026-12-02' }))).toBe(`accepted · standing in for Ana until ${day('2026-12-02')}`);
    expect(answerWords(person('Ana', 'accepted', { offUntil: '2026-12-02T08:00:00.000Z' }))).toBe(`accepted · off until ${formatDay('2026-12-02T08:00:00.000Z')}`);
  });

  it('UC-22 step 3, E1: a candidate shows their ticket count, the limit and their time off as dates', () => {
    const candidate = { memberId: 'a', name: 'Ana', ticketCount: 0, atLimit: false, off: null, proposed: true };
    expect(candidateWords(candidate)).toBe('partner on 0 tickets');
    expect(candidateWords({ ...candidate, ticketCount: 1 })).toBe('partner on 1 ticket');
    expect(candidateWords({ ...candidate, ticketCount: 2, atLimit: true })).toBe('partner on 2 tickets (limit)');
    expect(candidateWords({ ...candidate, off: { from: '2026-11-25', until: '2026-11-29' } })).toBe(`partner on 0 tickets · off ${day('2026-11-25')} to ${day('2026-11-29')}`);
    expect(offDates({ from: '2026-11-28', until: '2026-12-02' })).toBe(`${day('2026-11-28')} to ${day('2026-12-02')}`);
    expect(offDates({ from: '2026-11-25', until: '2026-11-25' })).toBe(day('2026-11-25'));
  });

  it('UC-22 step 4, 5: the button and the line under the people say who is asked', () => {
    expect(saveLabel('sparring', ['Ana'])).toBe('Ask Ana');
    expect(saveLabel('sparring', ['Ana', 'Ben'])).toBe('Ask Ana and Ben');
    expect(saveLabel('sparring', [])).toBe('Ask a partner');
    expect(saveLabel('pool', ['Ana', 'Ben'])).toBe('Save the pool');
    expect(saveLabel('anyone', [])).toBe('Use Anyone');
    expect(whoIsAsked('sparring', ['Ana'])).toBe('Ana is asked once and accepts or declines under Review plans.');
    expect(whoIsAsked('sparring', ['Ana', 'Ben'])).toBe('Ana and Ben are each asked once and accept or decline under Review plans.');
    expect(whoIsAsked('sparring', [])).toBe('Name at least one sparring partner.');
    expect(whoIsAsked('pool', ['Ana', 'Ben'])).toBe('Nobody is asked. Balto picks one of them for each MR.');
    expect(whoIsAsked('pool', ['Ana'])).toBe('A pool needs at least two people.');
    expect(whoIsAsked('anyone', [])).toBe('Each MR goes to the next developer.');
  });
});
