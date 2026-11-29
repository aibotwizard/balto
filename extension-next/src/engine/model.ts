// What extension-next keeps in chrome.storage.local, and the board it shows. Each browser keeps
// only what it read from GitLab and what its own member decided; nothing here is shared except
// through the team space.
import type { Instant } from '../core/clock';
import type { MrState, MrObservation } from '../core/timeline';
import type { GitLabUser, ReaderFailure, SpaceRef } from '../gitlab/port';
import type { MemberFile } from '../teamspace/schemas';
import type { SpaceState } from '../teamspace/space';

export type Mode = 'alone' | 'team';

export type Settings = {
  /** The GitLab address the member allowed, scheme, host and sub-path, no trailing slash. */
  base: string | null;
  /** Decision N2: a GitLab access token, only when the session does not work. Never leaves the service worker. */
  token: string | null;
  me: GitLabUser | null;
  mode: Mode | null;
  space: SpaceRef | null;
  notifications: boolean;
  /** Which notifications, and how they appear on the desktop. */
  prefs: NotificationPrefs;
  theme: Theme;
  /** Only my merge requests: the member's own way of working. Null uses the defaults. A team's agreement replaces it. */
  own: OwnAgreement | null;
};

export type NotificationPrefs = {
  /** Reviews waiting on me: asked, past the target, my commitment missed. */
  reviews: boolean;
  /** My own MRs: no reviewer yet, no answer, changes asked, approved. */
  myMrs: boolean;
  digest: boolean;
  weekend: boolean;
  /** The system's notification sound. */
  sound: boolean;
  /** Stays on screen until the member clicks it or closes it. */
  keep: boolean;
};

export const DEFAULT_PREFS: NotificationPrefs = { reviews: true, myMrs: true, digest: true, weekend: true, sound: true, keep: false };

export type Theme = 'system' | 'light' | 'dark';

export type OwnAgreement = {
  responseTargetHours: number;
  escalationBufferHours: number;
  reminderCapPerDay: number;
  digestTime: string;
  preWeekendTime: string;
  urgentLabel: string;
};

export const DEFAULT_OWN: OwnAgreement = { responseTargetHours: 4, escalationBufferHours: 2, reminderCapPerDay: 3, digestTime: '09:00', preWeekendTime: '15:00', urgentLabel: 'urgent' };

export const NO_SETTINGS: Settings = { base: null, token: null, me: null, mode: null, space: null, notifications: true, prefs: DEFAULT_PREFS, theme: 'system', own: null };

export type CachedMr = { observation: MrObservation; readAt: Instant };

export type Cache = {
  mrs: Record<string, CachedMr>;
  /** Keys of the open MRs where the member reviews or wrote it. */
  mine: string[];
  /** Keys of the open MRs of the team's projects. */
  team: string[];
  /** When Balto first saw each MR: reminders due before it are not sent. */
  firstSeen: Record<string, Instant>;
  readAt: Instant | null;
  teamReadAt: Instant | null;
  failure: ReaderFailure | null;
  unreachableSince: Instant | null;
  gitlabVersion: string | null;
  space: SpaceState | null;
  spaceFailure: string | null;
  /**
   * The first read of the member's own MRs, and of the team's after joining. MRs found in that read
   * were already waiting before Balto watched: their past moments are not told afterwards. An MR
   * that appears later, for example while Chrome was closed, is told when Balto sees it.
   */
  watchingSince: Instant | null;
  teamWatchingSince: Instant | null;
};

export const EMPTY_CACHE: Cache = { mrs: {}, mine: [], team: [], firstSeen: {}, readAt: null, teamReadAt: null, failure: null, unreachableSince: null, gitlabVersion: null, space: null, spaceFailure: null, watchingSince: null, teamWatchingSince: null };

export type InboxEntry = { id: string; at: Instant; mr: string | null; title: string; message: string; read: boolean };

export type Log = {
  /** Reminder keys already decided: shown, or held for good, with when. */
  done: Record<string, { at: Instant; outcome: 'shown' | 'held_cap' | 'stale' | 'off' | 'failed' }>;
  /** The notification on screen for each MR, so a newer one replaces it and a finished one is withdrawn. */
  onScreen: Record<string, { step: string; at: Instant }>;
  inbox: InboxEntry[];
  /** The Bern days the digest and the list before the weekend were sent. */
  digestDay: string | null;
  weekendDay: string | null;
  snoozes: Record<string, Instant>;
  session: { until: Instant } | null;
  /** The last notification Chrome refused to show, for Settings. */
  lastFailure: { at: Instant; detail: string } | null;
};

export const EMPTY_LOG: Log = { done: {}, onScreen: {}, inbox: [], digestDay: null, weekendDay: null, snoozes: {}, session: null, lastFailure: null };

export type Stored = { settings: Settings; cache: Cache; log: Log; local: MemberFile | null };

// ---- the board, as the views get it ----

export type PersonView = { username: string; name: string; member: boolean; usesBalto: boolean };

export type Clock =
  | { kind: 'left'; minutes: number }
  | { kind: 'late'; minutes: number }
  | { kind: 'since'; minutes: number }
  | { kind: 'none' };

/**
 * How pressing an MR is under the working agreement: on time, due soon (the last part of the
 * response target, see `soonWindow`), or past the target. `none` has no clock against a target.
 */
export type Level = 'none' | 'ok' | 'soon' | 'late';

export type MrAction = 'review' | 'commit' | 'cant_review' | 'snooze' | 'take' | 'set_reviewer' | 'reassign' | 'answer' | 'open';

export type Suggestion = { username: string; name: string; today: number; week: number };

export type MrView = {
  key: string;
  projectPath: string;
  iid: number;
  title: string;
  webUrl: string;
  author: PersonView;
  ticket: string | null;
  pipeline: MrObservation['pipeline'];
  draft: boolean;
  urgent: boolean;
  state: MrState;
  holders: PersonView[];
  holderKind: 'author' | 'reviewers' | 'automation' | 'nobody' | 'none';
  /** How the member is involved. */
  role: 'reviewer' | 'author' | 'other';
  /** The member holds it: it is their move. */
  onMe: boolean;
  clock: Clock;
  /** Working minutes the current holder has held it. */
  heldMinutes: number;
  /** The colour of its clock: from the agreement's response target, or the member's own commitment. */
  level: Level;
  /** UC-07 A1: the member's own promise in this round. */
  commitment: Instant | null;
  round: number;
  suggestion: Suggestion | null;
  snoozedUntil: Instant | null;
  readAt: Instant;
  actions: MrAction[];
};

export type Board = {
  waiting: MrView[];
  mine: MrView[];
  needsReviewer: MrView[];
  team: MrView[];
  /** Outside the member's working hours, on time off, or away: until when. */
  offUntil: Instant | null;
  /** Each MR's reminders for the member, for the dispatcher. */
  planned: Planned[];
  /** The most pressing level of the MRs the member watches: the reviews on them and their own MRs in review. */
  alert: Level;
  holdersByKey: Record<string, string>;
};

export type Planned = { key: string; mr: string; step: string; dueAt: Instant; urgent: boolean };
