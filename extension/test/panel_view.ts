// A panel view as GET /api/v1/panel returns it, for tests. Override what the test is about.
import type { components } from '../src/api/api.js';
import { GITLAB } from './observation.js';

export type PanelView = components['schemas']['PanelView'];
type Summary = PanelView['mergeRequest']['summary'];

export function summary(over: Partial<Summary> = {}): Summary {
  return {
    id: 'mr-12',
    projectId: 'p1',
    projectName: 'api',
    reference: '!12',
    title: 'PAY-123 Add basket totals',
    webUrl: `${GITLAB}/payments/api/-/merge_requests/12`,
    state: 'waiting_for_review',
    holder: { kind: 'reviewers', names: ['Ana Member'], memberIds: ['ana'] },
    heldWorkingMinutes: 0,
    responseTargetMinutes: 240,
    responseMinutesLeft: 240,
    reviewStartedBy: [],
    commitment: null,
    snoozedUntil: null,
    handOffs: 0,
    mine: false,
    nextAction: null,
    nudgedAt: null,
    reminderHeld: false,
    couldNotReach: null,
    urgent: null,
    answeredBy: [],
    gitlabUpdatedAt: '2026-11-23T08:55:00.000Z',
    checking: false,
    authorName: 'Teo Admin',
    agentAuthored: false,
    draft: false,
    pipeline: 'success',
    changedLines: 120,
    jiraKey: 'PAY-123',
    lastSeenAt: '2026-11-23T09:00:00.000Z',
    lastSeenBy: 'Teo Admin',
    stale: false,
    enteredByHand: null,
    reviewerReason: 'Ana: 0 reviews today, 3 this week',
    nobodyEligible: null,
    allowedActions: [],
    ...over,
  };
}

export function panelView(over: Partial<Omit<PanelView, 'mergeRequest'>> & { summary?: Partial<Summary>; mergeRequest?: Partial<PanelView['mergeRequest']> } = {}): PanelView {
  const { summary: summaryOver, mergeRequest, ...rest } = over;
  return {
    mergeRequest: { summary: summary(summaryOver), reviewPlan: null, suggestSparring: false, round: 1, needsOwner: false, authorOutsideTeam: false, aiFindings: null, timeline: [], ...mergeRequest },
    heldSince: '2026-11-23T09:02:00.000Z',
    plan: null,
    planChoice: null,
    reviewOptions: null,
    setReviewer: null,
    ...rest,
  };
}

export const CANDIDATES: NonNullable<PanelView['planChoice']>['candidates'] = [
  { username: 'ana', name: 'Ana Member', proposed: true, atLimit: false, off: null },
  { username: 'ben', name: 'Ben Member', proposed: false, atLimit: false, off: null },
  { username: 'mia', name: 'Mia Member', proposed: false, atLimit: true, off: null },
];
