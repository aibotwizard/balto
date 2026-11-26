import { describe, expect, it } from 'vitest';
import { formatMoment } from '../design_system';
import type { Schemas } from './api';
import { authorStatus, handBackWords, nextActionLabel, urgentCountLine } from './author_words';

type Mr = Schemas['MrSummary'];
const mr = (over: Partial<Mr> = {}): Mr => ({
  id: 'mr1', projectId: 'p1', projectName: 'payments-api', reference: '!7', title: 'Retry failed payouts', webUrl: 'https://gitlab.example.test/x/-/merge_requests/7',
  state: 'waiting_for_review', holder: { kind: 'reviewers', names: ['Ana Member'], memberIds: ['ana'] }, heldWorkingMinutes: 110, responseTargetMinutes: 240, responseMinutesLeft: 130,
  reviewStartedBy: [], commitment: null, snoozedUntil: null, handOffs: 0, mine: true, nextAction: null, nudgedAt: null, reminderHeld: false, couldNotReach: null, urgent: null, answeredBy: [],
  gitlabUpdatedAt: '2026-11-23T09:00:00.000Z', checking: false, authorName: 'Teo Admin', agentAuthored: false, draft: false, pipeline: 'success', changedLines: 40,
  jiraKey: null, lastSeenAt: '2026-11-23T09:00:00.000Z', lastSeenBy: null, stale: false, enteredByHand: null, reviewerReason: null, nobodyEligible: null, allowedActions: [],
  ...over,
});
const now = new Date('2026-11-23T12:00:00.000Z');
const author = { kind: 'author' as const, names: ['Teo Admin'], memberIds: ['teo'] };

describe('the words of "My MRs"', () => {
  it('UC-08 A1: before the target the row says how long the reviewer has left, which is why Nudge is not offered', () => {
    expect(authorStatus(mr(), now)).toBe('Ana has 2 h 10 min left');
    expect(authorStatus(mr({ holder: { kind: 'reviewers', names: ['Ana Member', 'Ben Member'], memberIds: ['a', 'b'] } }), now)).toBe('Ana and Ben have 2 h 10 min left');
  });

  it('UC-08 step 2, UC-07 A1: a nudge and a commitment are shown with their time', () => {
    const at = '2026-11-23T09:02:00.000Z';
    expect(authorStatus(mr({ responseMinutesLeft: -20, nudgedAt: at }), now)).toBe(`Nudged at ${formatMoment(at, now)}`);
    expect(authorStatus(mr({ commitment: { by: 'Ana', promisedFor: at, mine: false } }), now)).toBe(`Ana: by ${formatMoment(at, now)}`);
    expect(authorStatus(mr({ responseMinutesLeft: -20 }), now)).toBe('Past the response target');
  });

  it('UC-09 E1: a reviewer no channel reached is said first, because the author can reassign at once', () => {
    expect(authorStatus(mr({ responseMinutesLeft: 100, couldNotReach: 'Ana' }), now)).toBe("Couldn't reach Ana");
  });

  it('UC-08 A3, A4, UC-10 step 1: when it is the author\'s move the row says why', () => {
    expect(authorStatus(mr({ state: 'with_author', holder: author, answeredBy: ['Ana'], responseMinutesLeft: null }), now)).toBe('Ana responded');
    expect(authorStatus(mr({ state: 'with_author', holder: author, pipeline: 'failed', responseMinutesLeft: null }), now)).toBe('The pipeline failed');
    expect(authorStatus(mr({ state: 'ready_to_merge', holder: author, responseMinutesLeft: null }), now)).toBe('Approved');
    expect(authorStatus(mr({ state: 'needs_reviewer', holder: { kind: 'nobody', names: [], memberIds: [] }, responseMinutesLeft: null }), now)).toBe('Needs reviewer');
  });

  it('R2: the next action is a button with a verb, named by the API', () => {
    expect(nextActionLabel(mr({ nextAction: 'nudge' }))).toBe('Nudge');
    expect(nextActionLabel(mr({ nextAction: 'reassign' }))).toBe('Reassign');
    expect(nextActionLabel(mr({ nextAction: 'hand_back', answeredBy: ['Ana'] }))).toBe('Hand back to Ana');
    expect(nextActionLabel(mr({ nextAction: 'merge_in_gitlab' }))).toBe('Merge in GitLab');
    expect(nextActionLabel(mr({ nextAction: 'fix_pipeline' }))).toBe('Fix the pipeline');
    expect(nextActionLabel(mr())).toBeNull();
  });

  it('UC-08 A2: the urgent sheet says the team sees it and how often it was used this month', () => {
    expect(urgentCountLine(0)).toBe('The team sees urgent marks. This would be the 1st this month.');
    expect(urgentCountLine(2)).toBe('The team sees urgent marks. This would be the 3rd this month.');
    expect(urgentCountLine(11)).toBe('The team sees urgent marks. This would be the 12th this month.');
  });

  it('UC-10 step 4, A3: the hand-back sheet names the round and who gets the new clock', () => {
    expect(handBackWords(1, ['Ana'], null)).toBe('Round 2 starts with a new response clock for Ana.');
    expect(handBackWords(1, ['Ana'], 'Ben Member')).toBe('Ana is away. Round 2 starts with a new response clock for Ben, who sees that it is round 2.');
  });
});
