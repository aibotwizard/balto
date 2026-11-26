import { describe, expect, it } from 'vitest';
import type { Schemas } from './api';
import { formatMoment } from '../design_system';
import { cantReviewNotes, commitChoiceLabel, commitmentWords, notEligibleWords, personLine, reviewStartedLine, takeWords, teamRowStatus, waitingStatus } from './queue_words';

type Mr = Schemas['MrSummary'];
const mr = (over: Partial<Mr> = {}): Mr => ({
  id: 'mr1', projectId: 'p1', projectName: 'payments-api', reference: '!7', title: 'Retry failed payouts', webUrl: 'https://gitlab.example.test/x/-/merge_requests/7',
  state: 'waiting_for_review', holder: { kind: 'reviewers', names: ['Ana Member'], memberIds: ['ana'] }, heldWorkingMinutes: 10, responseTargetMinutes: 240, responseMinutesLeft: 230,
  reviewStartedBy: [], commitment: null, snoozedUntil: null, handOffs: 0, mine: false, nextAction: null, nudgedAt: null, reminderHeld: false, couldNotReach: null, urgent: null, answeredBy: [], gitlabUpdatedAt: '2026-11-23T09:00:00.000Z', checking: false, authorName: 'Teo Admin', agentAuthored: false, draft: false, pipeline: 'success', changedLines: 40,
  jiraKey: null, lastSeenAt: '2026-11-23T09:00:00.000Z', lastSeenBy: null, stale: false, enteredByHand: null, reviewerReason: null, nobodyEligible: null, allowedActions: [],
  ...over,
});

describe('the words of the review queue', () => {
  it('UC-06 A3: a row of the queue says "review in progress" after a review was started', () => {
    expect(waitingStatus(mr())).toBeUndefined();
    expect(waitingStatus(mr({ reviewStartedBy: ['Ana'] }))).toBe('review in progress');
  });

  it('UC-06 E3: a row reads "Checking…" while Balto asks the extensions for a fresh look', () => {
    expect(waitingStatus(mr({ checking: true, reviewStartedBy: ['Ana'] }))).toBe('Checking…');
  });

  it('UC-06 A4, A5: a row of the team sections names the state and no number about a person', () => {
    expect(teamRowStatus(mr({ state: 'needs_reviewer', holder: { kind: 'nobody', names: [], memberIds: [] }, responseMinutesLeft: null }))).toBe('Needs reviewer');
    expect(teamRowStatus(mr({ responseMinutesLeft: -75 }))).toBe('Past the response target');
    expect(teamRowStatus(mr({ state: 'needs_reviewer', nobodyEligible: { backFirstName: null, backAt: null } }))).toBe('Needs reviewer · Nobody is eligible to review');
  });

  it('UC-06 A4, A5: the "Take it" sheet says who holds the MR afterwards and that GitLab is left as it is', () => {
    expect(takeWords(mr({ state: 'needs_reviewer', holder: { kind: 'nobody', names: [], memberIds: [] } }))).toEqual({
      title: 'Take !7?',
      body: 'You become the reviewer of "Retry failed payouts", and your response clock starts now.',
      note: 'Nothing is changed in GitLab.',
    });
    expect(takeWords(mr({ responseMinutesLeft: -5 })).body).toBe('You become the reviewer of "Retry failed payouts" in place of Ana, and your response clock starts now.');
  });

  it('UC-06 A3: the card tells the author who started a review, and the reviewer that it is not a response yet', () => {
    expect(reviewStartedLine(mr(), false)).toBeNull();
    expect(reviewStartedLine(mr({ reviewStartedBy: ['Ana'] }), false)).toBe('Ana started a review. It is not a response yet, and the clock runs on.');
    expect(reviewStartedLine(mr({ reviewStartedBy: ['Ana', 'Ben'] }), false)).toBe('Ana and Ben started a review. It is not a response yet, and the clock runs on.');
    expect(reviewStartedLine(mr({ reviewStartedBy: ['Ana'] }), true)).toBe('Review in progress. It counts as your response once you submit it in GitLab.');
  });

  const now = new Date('2026-11-23T09:30:00.000Z');
  const at = '2026-11-23T16:00:00.000Z';

  it('UC-07 A1: each time to commit to is offered with the moment it means', () => {
    expect(commitChoiceLabel({ choice: 'within_1_hour', promisedFor: at }, now)).toBe(`Within 1 hour: ${formatMoment(at, now)}`);
    expect(commitChoiceLabel({ choice: 'end_of_day', promisedFor: at }, now)).toBe(`By end of day: ${formatMoment(at, now)}`);
    expect(commitChoiceLabel({ choice: 'tomorrow_morning', promisedFor: at }, now)).toBe(`Tomorrow morning: ${formatMoment(at, now)}`);
  });

  it('UC-07 A1: the commitment is worded for the reviewer and for everyone else, as a promise and not as a speed', () => {
    expect(commitmentWords({ by: 'Ana', promisedFor: at, mine: false }, now)).toEqual({ chip: `Ana: by ${formatMoment(at, now)}`, line: `Ana committed to respond by ${formatMoment(at, now)}.` });
    expect(commitmentWords({ by: 'Ana', promisedFor: at, mine: true }, now)).toEqual({ chip: `You: by ${formatMoment(at, now)}`, line: `You committed to respond by ${formatMoment(at, now)}. One commitment per round.` });
  });

  it('UC-07 step 3: a person offered for a hand-off is described by availability and reviews assigned', () => {
    expect(personLine({ memberId: 'b', name: 'Ben Member', workingNow: true, assignedToday: 0, assignedLastFiveWorkingDays: 3 })).toBe('available now · 0 reviews today, 3 this week');
    expect(personLine({ memberId: 'b', name: 'Ben Member', workingNow: false, assignedToday: 1, assignedLastFiveWorkingDays: 1 })).toBe('not working now · 1 review today, 1 this week');
  });

  it('UC-07 step 3: someone who cannot take the review is listed with the reason, and never with the reason for time off', () => {
    expect(notEligibleWords({ name: 'Mia Member', reason: 'off', offUntil: at }, now)).toBe(`off until ${formatMoment(at, now)}`);
    expect(notEligibleWords({ name: 'Mia Member', reason: 'off', offUntil: null }, now)).toBe('off');
    expect(notEligibleWords({ name: 'Mia Member', reason: 'open_review_limit', offUntil: null }, now)).toBe('at the limit of open reviews');
    expect(notEligibleWords({ name: 'Ana Member', reason: 'excluded', offUntil: null }, now)).toBe('not a reviewer for this MR');
    expect(notEligibleWords({ name: 'Teo Admin', reason: 'author', offUntil: null }, now)).toBe('the author');
  });

  it('UC-07 A3, A4, E2: the "Can\'t review" sheet adds what the choice means', () => {
    const handOff = { handOffs: 0, stopped: false, proposed: null, others: [], notEligible: [], canReturn: false, sparringOn: null };
    expect(cantReviewNotes(handOff, null)).toEqual([]);
    expect(cantReviewNotes(handOff, 'wrong_person')).toEqual(['You will not be picked for this MR again.']);
    expect(cantReviewNotes({ ...handOff, sparringOn: 'PAY-123' }, null)).toEqual(['For this MR only. You stay sparring partner on PAY-123.']);
    expect(cantReviewNotes({ ...handOff, handOffs: 1 }, null)).toEqual(['This MR was handed off once already. After a second hand-off Balto stops reassigning it.']);
  });
});
