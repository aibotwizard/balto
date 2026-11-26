import type { MrObservation } from '../src/background/guard/guard.js';

export const GITLAB = 'https://gitlab.company.test';

export function observation(over: Partial<MrObservation> = {}): MrObservation {
  return {
    gitlabUrl: GITLAB,
    projectPath: 'payments/api',
    iid: 12,
    webUrl: `${GITLAB}/payments/api/-/merge_requests/12`,
    title: 'Add basket totals',
    state: 'opened',
    draft: false,
    author: { username: 'teo', name: 'Teo', isBot: false },
    assignees: [],
    reviewers: [],
    approvedBy: [],
    approvalsStillRequired: 1,
    pipeline: 'success',
    hasConflicts: false,
    labels: [],
    sourceBranch: 'basket',
    targetBranch: 'main',
    changedLines: 40,
    changedPaths: null,
    jiraKeys: ['PAY-1'],
    jiraUrl: null,
    aiFindings: null,
    hasEvidenceBlock: true,
    activity: [{ kind: 'marked_ready', actor: { username: 'teo', name: 'Teo', isBot: false }, at: '2026-11-23T09:00:00.000Z' }],
    gitlabUpdatedAt: '2026-11-23T09:00:00.000Z',
    trigger: 'page_open',
    readerVersion: '0.1.0',
    gitlabVersion: '18.5',
    ...over,
  };
}
