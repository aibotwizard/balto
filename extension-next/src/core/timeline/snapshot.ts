// The MR as the engine knows it at one moment, and how one step changes it. Pure.
//
// The engine never reads an observation as "the state now". It turns every event into steps,
// each with a time: GitLab's own time where the activity gives one, otherwise the time the
// observation was received. Applying the steps in time order gives the MR at any moment.

import type {
  ActivityKind,
  BaltoAction,
  Commitment,
  GitLabUserRef,
  HandOff,
  Lane,
  MrObservation,
  MrSnapshot,
  Person,
  ReviewState,
  SnapshotReviewer,
} from './types';

/** The fields of an observation for which GitLab records no time of change. */
export type Context = {
  author: GitLabUserRef;
  assignees: GitLabUserRef[];
  pipeline: MrObservation['pipeline'];
  hasConflicts: boolean;
  aiFindingsOpen: number;
  hasEvidenceBlock: boolean;
  /** Approvals the project asks for in all: given plus still required. Null when unknown. */
  approvalsTotal: number | null;
};

export type Mutation =
  | { type: 'context'; context: Context }
  | { type: 'reviewers'; users: GitLabUserRef[] }
  | { type: 'status'; value: MrObservation['state'] }
  | { type: 'draft'; value: boolean }
  | { type: 'activity'; kind: ActivityKind; actor: GitLabUserRef }
  | { type: 'approval'; user: GitLabUserRef; value: boolean }
  | { type: 'reviewer_state'; user: GitLabUserRef; state: ReviewState }
  | { type: 'action'; action: BaltoAction };

type ReviewInfo = { state: ReviewState; passedToAuthor: boolean };

export type Model = {
  context: Context;
  status: MrObservation['state'];
  draft: boolean;
  /** The reviewers GitLab shows, in GitLab's order. */
  gitlabReviewers: GitLabUserRef[];
  /** By lower-case username. */
  review: Map<string, ReviewInfo>;
  /** By lower-case username: who approved, and when. */
  approvers: Map<string, { user: GitLabUserRef; at: number }>;
  /** The members Balto named with `assign_reviewer`: one, or every sparring partner (UC-22 A9). */
  baltoReviewers: string[];
  /**
   * Balto named a reviewer after GitLab's reviewer field last changed: a take-over (UC-06 A5).
   * That naming stands until GitLab shows other reviewers (UC-05 E2).
   */
  baltoNamedLast: boolean;
  urgent: boolean;
  round: number;
  /** Every response of a named reviewer: a submitted review, a request for changes or an approval. */
  responses: { at: number; person: Person }[];
  commitments: Commitment[];
  handOffs: HandOff[];
};

export type Env = {
  resolve(user: GitLabUserRef): Person;
  memberPerson(memberId: string): Person;
  lane: Lane;
  aiChecksEnabled: boolean;
};

export const userKey = (username: string): string => username.toLowerCase();

export function newModel(context: Context, status: MrObservation['state'], draft: boolean): Model {
  return {
    context,
    status,
    draft,
    gitlabReviewers: [],
    review: new Map(),
    approvers: new Map(),
    baltoReviewers: [],
    baltoNamedLast: false,
    urgent: false,
    round: 1,
    responses: [],
    commitments: [],
    handOffs: [],
  };
}

/** The author, or for a service account the first assignee who is a person. */
export function accountableHuman(model: Model, env: Env): Person | null {
  const { author, assignees } = model.context;
  if (!author.isBot) return env.resolve(author);
  const assignee = assignees.find((a) => !a.isBot);
  return assignee ? env.resolve(assignee) : null;
}

const individuals = (users: GitLabUserRef[]): string[] => users.filter((u) => !u.isBot).map((u) => userKey(u.username)).sort();

/**
 * The named reviewers: whoever was named last. GitLab's individual reviewers win over a member
 * Balto named before GitLab showed them (UC-05 E2); a service account, such as the AI reviewer,
 * is not one. A member named in Balto after that, by a take-over, stands until GitLab's reviewer
 * field changes again (UC-06 A5). With none in GitLab, it is the member Balto named.
 */
export function namedReviewers(model: Model, env: Env): Person[] {
  const fromGitLab = model.gitlabReviewers.filter((u) => !u.isBot).map((u) => env.resolve(u));
  const fromBalto = model.baltoReviewers.map((id) => env.memberPerson(id));
  if (model.baltoNamedLast) return fromBalto; // possibly nobody: the reviewer returned the MR (UC-07 E1)
  return fromGitLab.length > 0 ? fromGitLab : fromBalto;
}

function isNamed(model: Model, env: Env, username: string): Person | null {
  const key = userKey(username);
  return namedReviewers(model, env).find((p) => userKey(p.gitlabUsername) === key) ?? null;
}

function info(model: Model, username: string): ReviewInfo {
  const key = userKey(username);
  let entry = model.review.get(key);
  if (!entry) {
    entry = { state: model.approvers.has(key) ? 'approved' : 'unreviewed', passedToAuthor: false };
    model.review.set(key, entry);
  }
  return entry;
}

/**
 * The author hands the MR back. It counts only while a named reviewer's answer is waiting on the
 * author, so a repeated hand-back changes nothing. Starts a new round.
 */
function handBack(model: Model, env: Env, seenInGitLab: boolean): void {
  const waiting = namedReviewers(model, env).some((p) => model.review.get(userKey(p.gitlabUsername))?.passedToAuthor);
  if (!waiting) return;
  for (const entry of model.review.values()) {
    if (!entry.passedToAuthor) continue;
    entry.passedToAuthor = false;
    // A re-request in GitLab resets GitLab's reviewer state. "Hand back" in Balto leaves GitLab as it is.
    if (seenInGitLab) entry.state = 'unreviewed';
  }
  model.round += 1;
}

function respond(model: Model, env: Env, at: number, username: string): void {
  const person = isNamed(model, env, username);
  if (person) model.responses.push({ at, person });
}

function approve(model: Model, env: Env, at: number, user: GitLabUserRef): void {
  const key = userKey(user.username);
  if (!model.approvers.has(key)) model.approvers.set(key, { user, at });
  const entry = info(model, user.username);
  entry.state = 'approved';
  entry.passedToAuthor = false;
  respond(model, env, at, user.username);
}

function removeApproval(model: Model, user: GitLabUserRef): void {
  const key = userKey(user.username);
  model.approvers.delete(key);
  const entry = model.review.get(key);
  if (entry && entry.state === 'approved') entry.state = 'unreviewed';
}

function answered(model: Model, env: Env, at: number, user: GitLabUserRef, state: 'reviewed' | 'requested_changes'): void {
  // Only a named reviewer's answer passes the MR to the author (row 9).
  if (!isNamed(model, env, user.username)) return;
  // Approved with comments: the approval stands and the comments are optional (UC-10 A2).
  if (state === 'reviewed' && model.approvers.has(userKey(user.username))) return;
  const entry = info(model, user.username);
  entry.state = state;
  entry.passedToAuthor = true;
  respond(model, env, at, user.username);
}

export function applyMutation(model: Model, env: Env, at: number, mutation: Mutation): void {
  switch (mutation.type) {
    case 'context':
      model.context = mutation.context;
      return;
    case 'reviewers': {
      const now = individuals(mutation.users);
      // GitLab's reviewer field changed to other people: GitLab named last.
      if (now.length > 0 && now.join('\n') !== individuals(model.gitlabReviewers).join('\n')) model.baltoNamedLast = false;
      model.gitlabReviewers = mutation.users;
      return;
    }
    case 'status':
      model.status = mutation.value;
      return;
    case 'draft':
      model.draft = mutation.value;
      return;
    case 'approval':
      if (mutation.value) approve(model, env, at, mutation.user);
      else removeApproval(model, mutation.user);
      return;
    case 'reviewer_state': {
      // GitLab's reviewer state changed and the activity gave no time for it.
      const entry = info(model, mutation.user.username);
      const before = entry.state;
      if (before === mutation.state) return;
      if (mutation.state === 'unreviewed' && entry.passedToAuthor) handBack(model, env, true);
      entry.state = mutation.state;
      if (mutation.state === 'reviewed' || mutation.state === 'requested_changes') {
        answered(model, env, at, mutation.user, mutation.state);
      }
      return;
    }
    case 'action': {
      const action = mutation.action;
      const when = new Date(at).toISOString();
      const responded = (memberId: string): void => {
        const person = namedReviewers(model, env).find((p) => p.memberId === memberId);
        if (person) model.responses.push({ at, person });
      };
      switch (action.type) {
        case 'hand_back':
          handBack(model, env, false);
          return;
        case 'assign_reviewer':
          model.baltoReviewers = [action.reviewer, ...(action.others ?? [])];
          model.baltoNamedLast = true;
          return;
        case 'mark_urgent':
          model.urgent = true;
          return;
        case 'commit':
          // UC-07 A1: a commitment is a response. The reviewer still holds the MR.
          responded(action.reviewer);
          model.commitments.push({ memberId: action.reviewer, promisedFor: action.promisedFor, round: model.round, at: when });
          return;
        case 'hand_off': {
          // UC-07: the one who hands off is replaced, or with nobody to take it the MR needs a reviewer again (E1).
          responded(action.from);
          const others = namedReviewers(model, env).flatMap((p) => (p.memberId !== null && p.memberId !== action.from ? [p.memberId] : []));
          model.baltoReviewers = action.to === null || others.includes(action.to) ? others : [...others, action.to];
          model.baltoNamedLast = true;
          model.handOffs.push({ from: action.from, to: action.to, reason: action.reason, at: when });
          return;
        }
        case 'snooze':
        case 'nudge':
          return;
      }
      return;
    }
    case 'activity':
      switch (mutation.kind) {
        case 'marked_ready':
          model.draft = false;
          return;
        case 'marked_draft':
          model.draft = true;
          return;
        case 'merged':
          model.status = 'merged';
          return;
        case 'closed':
          model.status = 'closed';
          return;
        case 'reopened':
          model.status = 'opened';
          return;
        case 'review_requested':
          handBack(model, env, true);
          return;
        case 'review_submitted':
          answered(model, env, at, mutation.actor, 'reviewed');
          return;
        case 'changes_requested':
          answered(model, env, at, mutation.actor, 'requested_changes');
          return;
        case 'approved':
          approve(model, env, at, mutation.actor);
          return;
        case 'approval_removed':
          removeApproval(model, mutation.actor);
          return;
        case 'pushed':
        case 'commented':
          return;
      }
  }
}

export function toSnapshot(model: Model, env: Env): MrSnapshot {
  const reviewers: SnapshotReviewer[] = namedReviewers(model, env).map((person) => {
    const key = userKey(person.gitlabUsername);
    const entry = model.review.get(key);
    const approved = model.approvers.has(key);
    return {
      person,
      reviewState: approved ? 'approved' : (entry?.state ?? 'unreviewed'),
      approved,
      passedToAuthor: entry?.passedToAuthor ?? false,
    };
  });
  const total = model.context.approvalsTotal;
  return {
    status: model.status,
    draft: model.draft,
    lane: env.lane,
    // The replay input carries no verification yet (Phase 3), so row 1 never matches in a replay.
    verification: null,
    accountableHuman: accountableHuman(model, env),
    pipeline: model.context.pipeline,
    hasConflicts: model.context.hasConflicts,
    aiChecksEnabled: env.aiChecksEnabled,
    urgent: model.urgent,
    // An observation does not say whether the AI review is still running (Phase 2).
    aiReviewRunning: false,
    aiFindingsOpen: model.context.aiFindingsOpen,
    hasEvidenceBlock: model.context.hasEvidenceBlock,
    reviewers,
    approvalsStillRequired: total === null ? null : Math.max(0, total - model.approvers.size),
  };
}
