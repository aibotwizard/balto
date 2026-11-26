// The shapes of the stored documents (C4, section 5). Each table is a collection.
// Times are ISO 8601 strings in UTC, so both stores compare and sort them the same way.
import type { ReviewMode, ReviewerRoute } from './assignment';
import type { ReminderStep } from './escalation/ladder';
import type { WorkingPattern } from './clock';
import type { Doc } from './ports';
import type { AgreementChange, AgreementValues } from './roster/agreement_rules';
import type { Holder, MrObservation, MrState, Person, TimelineInterval, BaltoAction, Commitment, HandOff, UrgentReason } from './timeline';

export const C = {
  teams: 'teams',
  members: 'members',
  memberEmails: 'memberEmails', // key documents: one address, one team
  inviteLinks: 'inviteLinks', // id is the hash of the invite token
  sessions: 'sessions', // id is the hash of the session token
  signInCodes: 'signInCodes', // id is the hash of the address; holds the hash of the one code that works (UC-02 A8)
  apiTokens: 'apiTokens', // id is the hash of the token
  tokenExclusions: 'tokenExclusions',
  projects: 'projects',
  projectKeys: 'projectKeys', // key documents: one team per GitLab address and path
  mergeRequests: 'mergeRequests',
  rawEvents: 'rawEvents', // append-only; id is the dedupe key
  freshLooks: 'freshLooks',
  readerReports: 'readerReports',
  audit: 'auditEntries',
  connectRequests: 'connectRequests',
  timeOff: 'timeOff',
  teamHolidays: 'teamHolidays', // id is the team and the day: one holiday per day
  agreementVersions: 'agreementVersions', // id is the team and the version; the one draft is the team and "draft"
  reviewerAssignments: 'reviewerAssignments', // id is the MR and the member: one assignment of an MR to a person
  reviewPlans: 'reviewPlans',
  reviewPlanKeys: 'reviewPlanKeys', // key documents: one active plan per ticket, one plan per MR
  reminders: 'reminders', // the job queue of the ladder: id is the MR and the reminder's key
  notifications: 'notifications', // id is the reminder's: one notification per reminder
} as const;

export type MemberRole = 'admin' | 'member';
export type MemberStatus = 'waiting_for_approval' | 'active' | 'removed';
export type TokenRight = 'sync' | 'read';

export interface TeamDoc extends Doc {
  name: string;
  allowedEmailDomains: string[];
  gitlabUrl: string | null;
  jiraUrl: string | null;
  aiReviewerUsername: string | null;
  whoMayAddProjects: 'any_member' | 'admins_only';
  addressProposal: { kind: 'gitlab' | 'jira'; address: string; proposedBy: string } | null;
  /** Raised on every change a screen should pick up. Open screens poll it. */
  version: number;
  createdAt: string;
}

export interface MemberDoc extends Doc {
  teamId: string;
  firstName: string;
  lastName: string;
  email: string;
  emailVerifiedAt: string;
  role: MemberRole;
  status: MemberStatus;
  gitlabUsername: string | null;
  projectIds: string[];
  extensionLastReportAt: string | null;
  createdAt: string;
  /** UC-12 step 2. Absent until the member saves one: Monday to Friday, 09:00 to 17:00 applies meanwhile. */
  workingPattern?: WorkingPattern;
  /** The patterns before each change, so a rebuilt timeline keeps the hours that applied then. */
  earlierPatterns?: { until: string; pattern: WorkingPattern }[];
  /** UC-12 A4: times at which non-urgent notifications arrive, in Bern time. */
  reviewWindows?: string[];
  /** UC-12 A3: working, but no new reviews as next developer. */
  atCapacitySince?: string | null;
  /** UC-12 E3: when the member last confirmed At capacity. */
  atCapacityConfirmedAt?: string | null;
  /** UC-05 step 3: when a review was last assigned to the member, for the order of the next developer. */
  lastReviewAssignedAt?: string | null;
  /** UC-22 A11: the member's standing partner for the tickets they lead that have no review plan. */
  generalPartner?: GeneralPartner | null;
}

export type GeneralPartner = { memberId: string; askedAt: string; acceptedAt: string | null; declinedAt: string | null; onlyWithSparring: boolean };

/** A sparring partner or pool member of a plan. Pool members are not asked, so they have no answer. */
export type PlanPerson = { memberId: string; askedAt: string; acceptedAt: string | null; declinedAt: string | null; standInFor: string | null; standInUntil: string | null };

/** UC-22: the lead's choice of who reviews a ticket, or one MR (C4, REVIEW_PLAN; the people are kept on the plan). */
export interface ReviewPlanDoc extends Doc {
  teamId: string;
  projectId: string;
  jiraKey: string | null;
  /** UC-22 A5: for work without a Jira key. */
  title: string | null;
  /** UC-22 A3: set on a plan for one MR only, which wins over the ticket's plan. */
  mergeRequestId: string | null;
  leadId: string;
  mode: ReviewMode;
  everyPartnerReviews: boolean;
  people: PlanPerson[];
  /** UC-22 E3: taken out because they left the project. */
  removed: { memberId: string; at: string }[];
  status: 'active' | 'ended';
  startedAt: string;
  endedAt: string | null;
  endedBy: string | null;
}

/** UC-12 step 3: days or part of a day a member is not working. The note is returned to its owner only. */
export interface TimeOffDoc extends Doc {
  teamId: string;
  memberId: string;
  startsAt: string;
  endsAt: string;
  privateNote: string | null;
  createdAt: string;
  updatedAt: string;
}

/** UC-12 A5: a public holiday or company day off. Clocks pause for everyone. */
export interface TeamHolidayDoc extends Doc {
  teamId: string;
  day: string;
  name: string;
  addedBy: string;
  createdAt: string;
}

export interface InviteLinkDoc extends Doc {
  teamId: string;
  defaultProjectIds: string[] | null;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

/** What a person is doing when they prove their address: UC-02, UC-18 or UC-19. */
export type AccessPurpose = 'sign_in' | 'create_team' | 'join';

export interface SessionDoc extends Doc {
  /** Null while the address is verified but no member exists yet. */
  memberId: string | null;
  teamId: string | null;
  verified: {
    email: string;
    purpose: 'create_team' | 'join';
    inviteLinkId: string | null;
    firstName: string | null;
    lastName: string | null;
  } | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
}

export interface ApiTokenDoc extends Doc {
  teamId: string;
  memberId: string;
  name: string;
  rights: TokenRight[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface TokenExclusionDoc extends Doc {
  teamId: string;
  apiTokenId: string;
  excludedFrom: string;
  decidedBy: string;
  decidedAt: string;
}

export interface ProjectDoc extends Doc {
  teamId: string;
  gitlabPath: string;
  name: string;
  addedBy: string;
  archivedAt: string | null;
  createdAt: string;
  /** UC-01 step 8, E7: the latest progress of the 90-day history import. Absent until one starts. */
  historyImport?: { read: number; total: number | null; done: boolean; by: string; updatedAt: string };
}

export interface MergeRequestDoc extends Doc {
  teamId: string;
  projectId: string;
  gitlabIid: number;
  title: string;
  webUrl: string;
  /** False once merged or closed. */
  open: boolean;
  /** Null until the first observation has been processed. */
  state: MrState | null;
  holder: Holder | null;
  round: number;
  timeline: TimelineInterval[];
  accountable: Person | null;
  authorName: string;
  agentAuthored: boolean;
  authorOutsideTeam: boolean;
  needsOwner: boolean;
  draft: boolean;
  pipeline: 'none' | 'running' | 'success' | 'failed';
  changedLines: number | null;
  jiraKey: string | null;
  aiFindings: { open: number; answered: number } | null;
  firstResponseMinutes: number | null;
  timeInReviewMinutes: number;
  /** Facts for the health checks, taken from GitLab's activity. */
  health: { approvedWithoutComments: boolean; approvedWithinAMinute: boolean };
  readyAt: string | null;
  mergedAt: string | null;
  lastSeenAt: string;
  lastSeenBy: string | null;
  gitlabUpdatedAt: string;
  /** UC-26: the member who entered the MR by hand, while no extension has read it. Absent on older documents. */
  enteredBy?: string | null;
  /** The named reviewers: GitLab's individual reviewers, or else the one Balto named. Absent on older documents. */
  reviewers?: Person[];
  /** UC-25 step 7: the usernames in GitLab's reviewer field at the latest observation, people only. Absent on older documents. */
  gitlabReviewers?: string[];
  /** UC-06 A3: named reviewers who started a review in GitLab and have not submitted it. Absent on older documents. */
  reviewStarted?: Person[];
  /** UC-10 step 1: the named reviewers whose answer waits on the author. Absent on older documents. */
  answeredBy?: Person[];
  /** UC-09 A1, A2: the latest push or comment GitLab reported. Absent on older documents. */
  lastActivityAt?: string | null;
  /** When Balto first received anything about this MR. Nothing is planned for long before it. */
  firstSeenAt?: string;
  /** UC-09 E2: since when a reminder waits for a fresh look. Shown while the MR is still stale. */
  reminderHeldSince?: string | null;
  /** UC-09 E1: holders a reminder could not reach on any channel. */
  couldNotReach?: { memberId: string; at: string }[];
  /** UC-08 step 2: the author's nudges, oldest first. */
  nudges?: { by: string; at: string }[];
  /** UC-08 A2: the urgent mark, with its reason. Counted, and visible to the team. */
  urgent?: { by: string; reason: UrgentReason | null; at: string } | null;
  /** UC-07 A1: the commitments reviewers made, each with its round. Absent on older documents. */
  commitments?: Commitment[];
  /** UC-07: the hand-offs of this MR, oldest first. Two stop the reassigning (E2). */
  handOffs?: HandOff[];
  /** UC-07 A2: until when a reviewer hid the MR from their own queue. Returned to that member only. */
  snoozes?: { memberId: string; until: string }[];
  /** UC-05: when the worker next tries to name a reviewer. Null unless the MR needs one. */
  assignDueAt?: string | null;
  /** UC-05 E1: the last try found nobody, for the "Needs reviewer" interval that started at `since`. */
  noReviewer?: NoReviewer | null;
  /** Who was assigned this MR and how, with the load the pick was made on, for the reason line. */
  assigned?: AssignedReviewer[];
  /** UC-22 step 5: the ticket plan the lead attached this MR to. */
  reviewPlanId?: string | null;
  /** Branch names, to see that an MR is stacked on an MR of a ticket (UC-22 step 5). Empty for a hand entry. */
  sourceBranch?: string;
  targetBranch?: string;
}

export type NoReviewer = { since: string; reason: 'nobody_eligible' | 'no_agreement'; backFirst: string | null; backAt: string | null };
export type AssignedReviewer = {
  memberId: string;
  route: ReviewerRoute;
  assignedToday: number | null;
  assignedLastFiveWorkingDays: number | null;
  /** Set when the member took the MR themselves (UC-06 A4, A5). Absent when Balto or the author named them. */
  cause?: 'taken' | 'handed_off' | 'reassigned';
  /** The reviewer who handed the MR off to this member (UC-07), or the author who reassigned it (UC-08). */
  from?: string;
  /** The plan the pick followed, for the reason line. Absent under Anyone and when the author chose. */
  via?: { planId: string | null; general: boolean; label: string | null; leadId: string; standInFor: string | null };
};

/** C4 section 1. Stored on the assignment and in the audit log. */
export type AssignmentCause = 'author_chose' | 'auto_assigned' | 'handed_off' | 'reassigned_by_author' | 'taken' | 'holder_went_away';

/** One assignment of an MR to a reviewer (C4, REVIEWER_ASSIGNMENT). Reviews assigned are counted from these, never reviews finished. */
export interface ReviewerAssignmentDoc extends Doc {
  teamId: string;
  projectId: string;
  mergeRequestId: string;
  memberId: string;
  route: ReviewerRoute;
  cause: AssignmentCause;
  assignedAt: string;
  firstResponseAt: string | null;
  handOffCount: number;
}

export type ReminderStatus = 'scheduled' | 'sending' | 'sent' | 'cancelled' | 'skipped' | 'superseded' | 'undelivered' | 'done';

/**
 * One step of the ladder for one MR and one person (C4, REMINDER), and the job that sends it:
 * `sendAt` is its due time and its ID the idempotency key. The worker takes it in a transaction.
 */
export interface ReminderDoc extends Doc {
  teamId: string;
  mergeRequestId: string;
  recipientId: string;
  step: ReminderStep;
  key: string;
  urgent: boolean;
  /** The moment of the ladder. */
  dueAt: string;
  /** When the worker next looks at it: `dueAt`, or later while it is held. */
  sendAt: string;
  status: ReminderStatus;
  /** Why it has not been sent yet (UC-09 E2, the working hours, the daily cap, a failed delivery). */
  held: 'stale' | 'working_hours' | 'cap' | 'retry' | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
}

/** One notification to one member (C4, NOTIFICATION). The inbox reads these. */
export interface NotificationDoc extends Doc {
  teamId: string;
  memberId: string;
  reminderId: string;
  mergeRequestId: string;
  step: ReminderStep;
  urgent: boolean;
  /** The channels that delivered it. Empty while no channel exists: it then waits in the app. */
  channels: string[];
  status: 'sent' | 'undelivered';
  sentAt: string;
  /** The day in Bern time, for the daily cap. */
  day: string;
}

export type RawEventDoc = Doc & {
  teamId: string;
  mergeRequestId: string;
  reportedBy: string;
  apiTokenId: string | null;
  receivedAt: string;
} & (
    | { source: 'extension' | 'api_client' | 'by_hand'; gitlabUpdatedAt: string; observation: MrObservation }
    | { source: 'balto_action'; action: BaltoAction }
  );

export interface FreshLookDoc extends Doc {
  teamId: string;
  projectId: string;
  mergeRequestId: string;
  webUrl: string;
  projectPath: string;
  iid: number;
  reason: 'missing_from_snapshot' | 'before_reminder' | 'member_asked';
  wantedAt: string;
  answeredAt: string | null;
}

export interface ReaderReportDoc extends Doc {
  teamId: string;
  gitlabVersion: string | null;
  readerVersion: string;
  detail: string;
  reportedBy: string;
  reportedAt: string;
}

export interface AuditDoc extends Doc {
  teamId: string;
  target: string;
  action: string;
  cause: string;
  detail: Doc;
  at: string;
}

/**
 * UC-03: a version of the working agreement. A published version is never changed. The draft of
 * the next version is a row without a version number, kept for the admin who started it.
 */
export interface AgreementVersionDoc extends Doc {
  teamId: string;
  version: number | null;
  values: AgreementValues;
  /** What this version changed against the one before it. Empty for the first and for a draft. */
  changes: AgreementChange[];
  publishedAt: string | null;
  publishedBy: string | null;
  draftBy: string | null;
  draftSince: string | null;
}
