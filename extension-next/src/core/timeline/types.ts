// Types of the timeline engine (C4 section 2 and section 4). Pure data.

import type { Instant, WorkingHoursLookup } from '../clock';

export type Url = string;

export type MrState =
  | 'draft'
  | 'automated_checks'
  | 'needs_reviewer'
  | 'waiting_for_review'
  | 'with_author'
  | 'ready_to_merge'
  | 'merged'
  | 'awaiting_verification'
  | 'closed';

export type Lane = 'standard' | 'sensitive' | 'low';

export type GitLabUserRef = { username: string; name: string; isBot: boolean };
export type ReviewState = 'unreviewed' | 'review_started' | 'reviewed' | 'requested_changes' | 'approved';
export type ActivityKind =
  | 'marked_ready'
  | 'marked_draft'
  | 'review_requested'
  | 'review_submitted'
  | 'changes_requested'
  | 'approved'
  | 'approval_removed'
  | 'pushed'
  | 'commented'
  | 'merged'
  | 'closed'
  | 'reopened';

/** What a browser saw of one MR at one moment. Metadata only (C4 section 4). */
export type MrObservation = {
  gitlabUrl: Url;
  projectPath: string;
  iid: number;
  webUrl: Url;
  title: string;
  state: 'opened' | 'merged' | 'closed';
  draft: boolean;
  author: GitLabUserRef;
  assignees: GitLabUserRef[];
  reviewers: { user: GitLabUserRef; state: ReviewState }[];
  approvedBy: GitLabUserRef[];
  approvalsStillRequired: number | null;
  pipeline: 'none' | 'running' | 'success' | 'failed';
  hasConflicts: boolean;
  labels: string[];
  sourceBranch: string;
  targetBranch: string;
  changedLines: number | null;
  changedPaths: string[] | null;
  jiraKeys: string[];
  jiraUrl: Url | null;
  aiFindings: { open: number; answered: number; criticalDismissed: number } | null;
  hasEvidenceBlock: boolean;
  activity: { kind: ActivityKind; actor: GitLabUserRef; at: Instant }[];
  gitlabUpdatedAt: Instant;
  /** `by_hand`: entered by a member in the app (UC-26), never by a reader. */
  trigger: 'overview' | 'page_open' | 'click' | 'background' | 'fresh_look' | 'history_import' | 'by_hand';
  readerVersion: string;
  gitlabVersion: string | null;
};

/** A GitLab user as the team knows them. `memberId` is null for someone who is not a member of the team. */
export type Person = { memberId: string | null; gitlabUsername: string; name: string };

export type Holder =
  | { kind: 'author'; person: Person } // the accountable human
  | { kind: 'reviewers'; people: Person[] } // each pending approver; also the named verifier (row 1)
  | { kind: 'automation' } // pipeline and AI reviewer
  | { kind: 'nobody' } // an error state to remove
  | { kind: 'none' }; // merged or closed: nobody's move

export type UrgentReason = 'incident' | 'blocks_several';
export type HandOffReason = 'no_capacity' | 'wrong_person' | 'away';

export type BaltoAction =
  | { type: 'hand_back' }
  | { type: 'assign_reviewer'; reviewer: string /* memberId */; others?: string[] /* every partner reviews (UC-22 A9) */ }
  | { type: 'mark_urgent'; reason?: UrgentReason }
  /** UC-08 step 2: the author asks the holder once. The reminder is the dispatcher's; the engine does not read it. */
  | { type: 'nudge' }
  /** UC-07 A1: the reviewer promises a response by a moment. A response; the MR stays with them. */
  | { type: 'commit'; reviewer: string; promisedFor: Instant }
  /** UC-07: the reviewer passes the MR on. `to` null returns it to "Needs reviewer" (E1). */
  | { type: 'hand_off'; from: string; to: string | null; reason: HandOffReason | null }
  /** UC-07 A2: private to the member. The engine does not read it. */
  | { type: 'snooze'; member: string; until: Instant };

export type Commitment = { memberId: string; promisedFor: Instant; round: number; at: Instant };
export type HandOff = { from: string; to: string | null; reason: HandOffReason | null; at: Instant };

export type TimelineEvent =
  | { id: string; kind: 'observation'; receivedAt: Instant; reportedBy: string; observation: MrObservation }
  | { id: string; kind: 'action'; at: Instant; actor: string; action: BaltoAction };

export type TimelineInterval = {
  state: MrState;
  holder: Holder;
  startedAt: Instant;
  endedAt: Instant | null;
  /** Whole working minutes, counted in the holder's working hours. The open interval is counted up to `now`. */
  workingMinutes: number;
  round: number;
};

export type ReplayInput = {
  events: TimelineEvent[];
  /** Used to match GitLab usernames to members. The name is used for a member GitLab has not shown on this MR. */
  members: { id: string; gitlabUsername: string | null; name?: string }[];
  hours: WorkingHoursLookup;
  /** Closes the working-minutes count of the open interval. */
  now: Instant;
  excludedEventIds?: string[];
  /** Computed by the lanes component, never here. Default 'standard'. */
  lane?: Lane;
  /** Default false: before Phase 2 the automated checks are the pipeline only. */
  aiChecksEnabled?: boolean;
};

export type ReplayResult = {
  state: MrState;
  holder: Holder;
  round: number;
  intervals: TimelineInterval[];
  /** The author, or for a bot author the first assignee. Null means "Needs owner". */
  accountableHuman: Person | null;
  agentAuthored: boolean;
  /** The accountable human is not a member of the team. */
  authorOutsideTeam: boolean;
  namedReviewers: Person[];
  /** Named reviewers who started a review in GitLab and have not submitted it (UC-06 A3). Not a response. */
  reviewStarted: Person[];
  /** UC-10 step 1: the named reviewers whose answer waits on the author. A hand-back clears it. */
  answeredBy: Person[];
  /** UC-07 A1: every commitment made, with the round it was made in. */
  commitments: Commitment[];
  /** UC-07: every hand-off, oldest first. */
  handOffs: HandOff[];
  /** The winning observation: the newest `gitlabUpdatedAt`. */
  latest: MrObservation | null;
  firstResponseMinutes: number | null;
  timeInReviewMinutes: number;
};

/** One named reviewer as `deriveState` needs to see them. */
export type SnapshotReviewer = {
  person: Person;
  /** GitLab's reviewer state, as far as it is known. Informative; the two flags below decide. */
  reviewState: ReviewState;
  /** This reviewer's approval is given and still stands. */
  approved: boolean;
  /** Requested changes or submitted comments, and the author has not handed back since (row 9). */
  passedToAuthor: boolean;
};

/** The MR at one moment, built from its events. The only input of `deriveState`. */
export type MrSnapshot = {
  status: 'opened' | 'merged' | 'closed';
  draft: boolean;
  /** An input from the lanes component. */
  lane: Lane;
  /** Row 1. Null, or `open: false`, when no verification is waiting. */
  verification: { open: boolean; verifier: Person | null } | null;
  /** Null: opened by a service account with no assignee ("Needs owner", UC-04 E5). */
  accountableHuman: Person | null;
  pipeline: 'none' | 'running' | 'success' | 'failed';
  hasConflicts: boolean;
  /** False before Phase 2: rows 5 and 6 then look at the pipeline and merge conflicts only. */
  aiChecksEnabled: boolean;
  /** An urgent MR skips the AI parts of rows 5 and 6 (UC-16 A3). */
  urgent: boolean;
  /** The AI review is running and within its time limit. */
  aiReviewRunning: boolean;
  aiFindingsOpen: number;
  hasEvidenceBlock: boolean;
  /** The named reviewers: GitLab's individual reviewers, or else the one Balto named. */
  reviewers: SnapshotReviewer[];
  /** Approvals GitLab still asks for. Null when unknown: then every named reviewer must approve. */
  approvalsStillRequired: number | null;
};
