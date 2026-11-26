import { describe, expect, it } from 'vitest';
import { deriveState } from './index';
import type { MrSnapshot, Person, SnapshotReviewer } from './index';

const ana: Person = { memberId: 'm-ana', gitlabUsername: 'ana', name: 'Ana' };
const rok: Person = { memberId: 'm-rok', gitlabUsername: 'rok', name: 'Rok' };
const iva: Person = { memberId: 'm-iva', gitlabUsername: 'iva', name: 'Iva' };

const reviewer = (person: Person, over: Partial<SnapshotReviewer> = {}): SnapshotReviewer => ({
  person,
  reviewState: 'unreviewed',
  approved: false,
  passedToAuthor: false,
  ...over,
});

// A ready MR with a green pipeline and one reviewer who has not answered: row 11.
const snap = (over: Partial<MrSnapshot> = {}): MrSnapshot => ({
  status: 'opened',
  draft: false,
  lane: 'standard',
  verification: null,
  accountableHuman: ana,
  pipeline: 'success',
  hasConflicts: false,
  aiChecksEnabled: false,
  urgent: false,
  aiReviewRunning: false,
  aiFindingsOpen: 0,
  hasEvidenceBlock: true,
  reviewers: [reviewer(rok)],
  approvalsStillRequired: 1,
  ...over,
});

// Everything the later rows look at, set so that each of them would match.
const everyLaterRow: Partial<MrSnapshot> = {
  draft: true,
  pipeline: 'running',
  hasConflicts: true,
  aiChecksEnabled: true,
  aiReviewRunning: true,
  aiFindingsOpen: 3,
  hasEvidenceBlock: false,
  reviewers: [],
};

describe('UC-04 deriveState: the first matching row decides', () => {
  it('UC-04 row 1: merged in the Low lane with verification open is awaiting verification, held by the verifier', () => {
    const mr = snap({ ...everyLaterRow, status: 'merged', lane: 'low', verification: { open: true, verifier: iva } });
    expect(deriveState(mr)).toEqual({ state: 'awaiting_verification', holder: { kind: 'reviewers', people: [iva] } });
    // Row 1 is the first row: it wins over row 2 (merged) and everything after it.
    expect(deriveState({ ...mr, verification: { open: true, verifier: null } })).toEqual({
      state: 'awaiting_verification',
      holder: { kind: 'nobody' },
    });
  });

  it('UC-04 row 2: merged is merged with no holder, unless row 1 matches', () => {
    expect(deriveState(snap({ ...everyLaterRow, status: 'merged' }))).toEqual({ state: 'merged', holder: { kind: 'none' } });
    // Low lane with the verification done, or a Standard-lane MR with a stray verification: row 1 does not match.
    expect(deriveState(snap({ status: 'merged', lane: 'low', verification: { open: false, verifier: iva } })).state).toBe('merged');
    expect(deriveState(snap({ status: 'merged', lane: 'standard', verification: { open: true, verifier: iva } })).state).toBe('merged');
    // Row 1 wins.
    expect(deriveState(snap({ status: 'merged', lane: 'low', verification: { open: true, verifier: iva } })).state).toBe(
      'awaiting_verification',
    );
  });

  it('UC-04 row 3: closed is closed with no holder, and wins over draft and the checks', () => {
    expect(deriveState(snap({ ...everyLaterRow, status: 'closed' }))).toEqual({ state: 'closed', holder: { kind: 'none' } });
    // Rows 1 and 2 need a merged MR: a closed one in the Low lane is still closed.
    expect(deriveState(snap({ status: 'closed', lane: 'low', verification: { open: true, verifier: iva } })).state).toBe('closed');
  });

  it('UC-04 row 4, UC-04 A1: a draft is with the author, whatever the checks say', () => {
    expect(deriveState(snap({ ...everyLaterRow, draft: true, lane: 'low' }))).toEqual({
      state: 'draft',
      holder: { kind: 'author', person: ana },
    });
    // Rows 2 and 3 win over row 4.
    expect(deriveState(snap({ draft: true, status: 'merged' })).state).toBe('merged');
    expect(deriveState(snap({ draft: true, status: 'closed' })).state).toBe('closed');
  });

  it('UC-04 row 5: a running pipeline or a running AI review is automated checks, held by automation', () => {
    const laterRows: Partial<MrSnapshot> = { hasConflicts: true, aiFindingsOpen: 2, hasEvidenceBlock: false, lane: 'low', reviewers: [] };
    expect(deriveState(snap({ ...laterRows, pipeline: 'running' }))).toEqual({
      state: 'automated_checks',
      holder: { kind: 'automation' },
    });
    expect(deriveState(snap({ ...laterRows, aiChecksEnabled: true, aiReviewRunning: true })).state).toBe('automated_checks');
    // Before Phase 2 the AI review is not part of the checks; an urgent MR skips it (UC-16 A3).
    expect(deriveState(snap({ aiChecksEnabled: false, aiReviewRunning: true })).state).toBe('waiting_for_review');
    expect(deriveState(snap({ aiChecksEnabled: true, aiReviewRunning: true, urgent: true })).state).toBe('waiting_for_review');
    // Row 4 wins over row 5.
    expect(deriveState(snap({ pipeline: 'running', draft: true })).state).toBe('draft');
  });

  it('UC-04 row 6: a failed pipeline, a conflict, an open AI finding or missing evidence is with the author', () => {
    const laterRows: Partial<MrSnapshot> = { lane: 'low', reviewers: [] };
    const withAuthor = { state: 'with_author', holder: { kind: 'author', person: ana } };
    expect(deriveState(snap({ ...laterRows, pipeline: 'failed' }))).toEqual(withAuthor);
    expect(deriveState(snap({ ...laterRows, hasConflicts: true }))).toEqual(withAuthor);
    expect(deriveState(snap({ ...laterRows, aiChecksEnabled: true, aiFindingsOpen: 1 }))).toEqual(withAuthor);
    expect(deriveState(snap({ ...laterRows, aiChecksEnabled: true, hasEvidenceBlock: false }))).toEqual(withAuthor);
    // Before Phase 2, and for an urgent MR, the AI parts do not count.
    expect(deriveState(snap({ aiChecksEnabled: false, aiFindingsOpen: 1, hasEvidenceBlock: false })).state).toBe('waiting_for_review');
    expect(deriveState(snap({ aiChecksEnabled: true, urgent: true, aiFindingsOpen: 1, hasEvidenceBlock: false })).state).toBe(
      'waiting_for_review',
    );
    // An urgent MR is still stopped by its pipeline.
    expect(deriveState(snap({ aiChecksEnabled: true, urgent: true, pipeline: 'failed' })).state).toBe('with_author');
    // Row 5 wins over row 6.
    expect(deriveState(snap({ hasConflicts: true, pipeline: 'running' })).state).toBe('automated_checks');
  });

  it('UC-04 row 7: the Low lane is ready to merge without a reviewer', () => {
    const waiting = [reviewer(rok, { passedToAuthor: true, reviewState: 'requested_changes' })];
    expect(deriveState(snap({ lane: 'low', reviewers: [] }))).toEqual({
      state: 'ready_to_merge',
      holder: { kind: 'author', person: ana },
    });
    expect(deriveState(snap({ lane: 'low', reviewers: waiting })).state).toBe('ready_to_merge');
    // Other lanes do not match.
    expect(deriveState(snap({ lane: 'sensitive', reviewers: [] })).state).toBe('needs_reviewer');
    // Rows 5 and 6 win over row 7.
    expect(deriveState(snap({ lane: 'low', pipeline: 'running' })).state).toBe('automated_checks');
    expect(deriveState(snap({ lane: 'low', pipeline: 'failed' })).state).toBe('with_author');
  });

  it('UC-04 row 8: with no named reviewer the MR needs a reviewer and nobody holds it', () => {
    // Row 10 would match (nothing left to approve), row 8 is earlier.
    expect(deriveState(snap({ reviewers: [], approvalsStillRequired: 0 }))).toEqual({
      state: 'needs_reviewer',
      holder: { kind: 'nobody' },
    });
    expect(deriveState(snap({ reviewers: [], approvalsStillRequired: null })).state).toBe('needs_reviewer');
    // Rows 6 and 7 win over row 8.
    expect(deriveState(snap({ reviewers: [], hasConflicts: true })).state).toBe('with_author');
    expect(deriveState(snap({ reviewers: [], lane: 'low' })).state).toBe('ready_to_merge');
  });

  it('UC-04 row 9: a reviewer answered and the author has not handed back, so it is with the author', () => {
    const reviewers = [reviewer(rok, { reviewState: 'requested_changes', passedToAuthor: true }), reviewer(iva, { approved: true })];
    // Row 10 would match (nothing left to approve), row 9 is earlier.
    expect(deriveState(snap({ reviewers, approvalsStillRequired: 0 }))).toEqual({
      state: 'with_author',
      holder: { kind: 'author', person: ana },
    });
    // UC-06 A3: a started review does not pass the MR to the author.
    expect(deriveState(snap({ reviewers: [reviewer(rok, { reviewState: 'review_started' })] })).state).toBe('waiting_for_review');
    // After the hand-back the same reviewer state no longer matches row 9.
    expect(deriveState(snap({ reviewers: [reviewer(rok, { reviewState: 'requested_changes' })] })).state).toBe('waiting_for_review');
    // Row 5 wins over row 9.
    expect(deriveState(snap({ reviewers, pipeline: 'running' })).state).toBe('automated_checks');
  });

  it('UC-04 row 10: every required approval given is ready to merge, held by the author', () => {
    const approved = [reviewer(rok, { reviewState: 'approved', approved: true })];
    expect(deriveState(snap({ reviewers: approved, approvalsStillRequired: 0 }))).toEqual({
      state: 'ready_to_merge',
      holder: { kind: 'author', person: ana },
    });
    // When GitLab does not say how many are left, every named reviewer must have approved.
    expect(deriveState(snap({ reviewers: approved, approvalsStillRequired: null })).state).toBe('ready_to_merge');
    expect(deriveState(snap({ reviewers: [...approved, reviewer(iva)], approvalsStillRequired: null })).state).toBe('waiting_for_review');
    // Rows 8 and 9 win over row 10.
    expect(deriveState(snap({ reviewers: [], approvalsStillRequired: 0 })).state).toBe('needs_reviewer');
    expect(
      deriveState(snap({ reviewers: [...approved, reviewer(iva, { passedToAuthor: true })], approvalsStillRequired: 0 })).state,
    ).toBe('with_author');
  });

  it('UC-04 row 11: otherwise it waits for review, held by every reviewer whose approval is still required', () => {
    const reviewers = [reviewer(rok, { approved: true, reviewState: 'approved' }), reviewer(iva), reviewer(ana)];
    expect(deriveState(snap({ reviewers, approvalsStillRequired: 2 }))).toEqual({
      state: 'waiting_for_review',
      holder: { kind: 'reviewers', people: [iva, ana] },
    });
    // GitLab asks for one more approval and every named reviewer has approved: nobody holds it.
    expect(deriveState(snap({ reviewers: [reviewer(rok, { approved: true })], approvalsStillRequired: 1 }))).toEqual({
      state: 'waiting_for_review',
      holder: { kind: 'nobody' },
    });
    // Each earlier row for an open MR wins over row 11.
    expect(deriveState(snap({ draft: true })).state).toBe('draft');
    expect(deriveState(snap({ pipeline: 'running' })).state).toBe('automated_checks');
    expect(deriveState(snap({ pipeline: 'failed' })).state).toBe('with_author');
    expect(deriveState(snap({ lane: 'low' })).state).toBe('ready_to_merge');
    expect(deriveState(snap({ reviewers: [] })).state).toBe('needs_reviewer');
    expect(deriveState(snap({ approvalsStillRequired: 0 })).state).toBe('ready_to_merge');
  });

  it('UC-04 E5: with no accountable human, every row that says "author" gives nobody', () => {
    const noOwner = { accountableHuman: null };
    expect(deriveState(snap({ ...noOwner, draft: true }))).toEqual({ state: 'draft', holder: { kind: 'nobody' } });
    expect(deriveState(snap({ ...noOwner, pipeline: 'failed' }))).toEqual({ state: 'with_author', holder: { kind: 'nobody' } });
    expect(deriveState(snap({ ...noOwner, lane: 'low' }))).toEqual({ state: 'ready_to_merge', holder: { kind: 'nobody' } });
    expect(deriveState(snap({ ...noOwner, reviewers: [reviewer(rok, { passedToAuthor: true })] })).holder).toEqual({ kind: 'nobody' });
    expect(deriveState(snap({ ...noOwner, approvalsStillRequired: 0 }))).toEqual({ state: 'ready_to_merge', holder: { kind: 'nobody' } });
    // The reviewers still hold a waiting MR.
    expect(deriveState(snap(noOwner)).holder).toEqual({ kind: 'reviewers', people: [rok] });
  });
});
