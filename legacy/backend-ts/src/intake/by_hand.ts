// UC-26: an MR added by its link and its steps recorded by hand, for members without the extension.
// Every entry becomes an observation reported by the member, stored unchanged and attributed like an
// extension's (constitution article 11), so the timeline engine derives the MR the same way.
// Nothing entered here is sent to GitLab (article 4).
import { audit } from '../core/audit/audit';
import { C, type MemberDoc, type MergeRequestDoc, type ProjectDoc, type RawEventDoc, type TeamDoc } from '../core/model';
import { Refused, type Deps, type Stored } from '../core/ports';
import { isUnder, normaliseProjectPath } from '../core/teams/addresses';
import type { ActivityKind, GitLabUserRef, MrObservation, ReviewState } from '../core/timeline';
import { wantFreshLook } from '../freshness/freshness';
import { handUsername } from './hand_user';
import { mergeRequestId, receiveObservations } from './intake';
import { processMergeRequest } from './process';

export const BY_HAND_READER = 'by-hand';
const JIRA_KEY = /^[A-Z][A-Z0-9_]+-[1-9][0-9]*$/;

export type HandStep =
  | 'mark_ready'
  | 'mark_draft'
  | 'request_review'
  | 'changes_requested'
  | 'approved'
  | 'hand_back'
  | 'merged'
  | 'closed'
  | 'reopened'
  | 'set_title'
  | 'set_jira_key';

export type AddInput = { url: string; title?: string; jiraKey?: string; authorId?: string; draft?: boolean };
export type StepInput = { step: HandStep; reviewerIds?: string[]; reviewerId?: string; title?: string; jiraKey?: string | null };

/**
 * A member as GitLab would name them. A member whose GitLab username Balto does not know yet gets a
 * name GitLab cannot produce, so that the timeline engine still recognises them (see process.ts).
 */
export function memberUser(member: Stored<MemberDoc>): GitLabUserRef {
  return { username: member.gitlabUsername ?? handUsername(member.id), name: `${member.firstName} ${member.lastName}`, isBot: false };
}

/** The steps the MR card offers for an MR entered by hand. The server decides; the app shows them. */
export function stepsAllowed(mr: Pick<MergeRequestDoc, 'enteredBy' | 'open' | 'draft' | 'state'>): HandStep[] {
  if (!mr.enteredBy) return []; // read by an extension, or never entered by hand (UC-26 A3, E5)
  const steps: HandStep[] = ['set_title', 'set_jira_key'];
  if (!mr.open) return mr.state === 'closed' ? [...steps, 'reopened'] : steps;
  if (mr.draft) return [...steps, 'mark_ready', 'closed'];
  steps.push('mark_draft', 'request_review');
  if (mr.state === 'waiting_for_review') steps.push('changes_requested', 'approved');
  if (mr.state === 'with_author') steps.push('hand_back');
  steps.push('merged', 'closed');
  return steps;
}

function checkJiraKey(key: string | undefined | null): string | null {
  if (key === undefined || key === null || key.trim() === '') return null;
  const upper = key.trim().toUpperCase();
  if (!JIRA_KEY.test(upper)) throw new Refused(400, 'invalid_jira_key', 'A Jira key looks like PAY-123.', { field: 'jiraKey' }); // UC-26 E6
  return upper;
}

/** The project path and MR number of an MR address under the team's GitLab, or null. */
export function parseMrUrl(gitlabUrl: string, url: string): { projectPath: string; iid: number; webUrl: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  const clean = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  if (!isUnder(gitlabUrl, clean)) return null;
  const rest = clean.slice(gitlabUrl.length).replace(/^\/+/, '');
  const match = /^(.+?)\/-\/merge_requests\/([1-9][0-9]*)(?:\/.*)?$/.exec(rest);
  if (!match) return null;
  const projectPath = normaliseProjectPath(match[1] ?? '');
  if (!projectPath) return null;
  const iid = Number(match[2]);
  return { projectPath, iid, webUrl: `${gitlabUrl}/${projectPath}/-/merge_requests/${iid}` };
}

async function activeTeammate(deps: Deps, member: Stored<MemberDoc>, id: string, field: string): Promise<Stored<MemberDoc>> {
  const other = await deps.store.get<MemberDoc>(C.members, id);
  if (!other || other.teamId !== member.teamId || other.status !== 'active') throw new Refused(400, 'unknown_member', 'This person is not a member of the team.', { field });
  return other;
}

async function store(deps: Deps, member: Stored<MemberDoc>, observation: MrObservation): Promise<string> {
  const { results } = await receiveObservations(deps, { member, tokenId: null, source: 'by_hand' }, { observations: [observation] });
  const result = results[0];
  if (!result || result.outcome === 'refused' || !result.mergeRequestId) throw new Refused(400, 'refused', result?.reason ?? 'Balto could not store this.');
  // The member waits for the card: where a trigger would rebuild the MR a moment later, it is
  // rebuilt here as well. Rebuilding twice changes nothing.
  if (!deps.config.processInline) await processMergeRequest(deps, result.mergeRequestId);
  return result.mergeRequestId;
}

/** UC-26 steps 1 to 3. Returns the MR's ID and whether it was added now (E3: it may exist already). */
export async function addByHand(deps: Deps, member: Stored<MemberDoc>, input: AddInput): Promise<{ id: string; created: boolean }> {
  const team = await deps.store.get<TeamDoc>(C.teams, member.teamId);
  if (!team?.gitlabUrl) throw new Refused(409, 'no_gitlab_address', "Set the team's GitLab address first, in Team setup.");
  const parsed = parseMrUrl(team.gitlabUrl, input.url);
  if (!parsed) {
    // UC-26 E1
    throw new Refused(400, 'invalid_mr_address', `Paste the address of a merge request under ${team.gitlabUrl}, for example ${team.gitlabUrl}/group/project/-/merge_requests/12.`, { field: 'url' });
  }
  const projects = await deps.store.query<ProjectDoc>(C.projects, [['teamId', '==', member.teamId]]);
  const project = projects.find((p) => p.archivedAt === null && p.gitlabPath.toLowerCase() === parsed.projectPath.toLowerCase());
  if (!project) throw new Refused(409, 'project_not_tracked', `Balto does not track ${parsed.projectPath} yet. Add the project first, under Projects.`, { field: 'url' }); // UC-26 E2

  const id = mergeRequestId(project.id, parsed.iid);
  if (await deps.store.get<MergeRequestDoc>(C.mergeRequests, id)) return { id, created: false }; // UC-26 E3

  const jiraKey = checkJiraKey(input.jiraKey);
  const author = input.authorId ? await activeTeammate(deps, member, input.authorId, 'authorId') : member; // UC-26 step 1
  const now = deps.now().toISOString();
  const user = memberUser(author);
  const draft = input.draft ?? false;
  const observation: MrObservation = {
    gitlabUrl: team.gitlabUrl,
    projectPath: project.gitlabPath,
    iid: parsed.iid,
    webUrl: `${team.gitlabUrl}/${project.gitlabPath}/-/merge_requests/${parsed.iid}`,
    title: input.title?.trim() || `${project.name} !${parsed.iid}`, // UC-26 A1
    state: 'opened',
    draft,
    author: user,
    assignees: [],
    reviewers: [],
    approvedBy: [],
    approvalsStillRequired: null,
    pipeline: 'none',
    hasConflicts: false,
    labels: [],
    sourceBranch: '',
    targetBranch: '',
    changedLines: null,
    changedPaths: null,
    jiraKeys: jiraKey ? [jiraKey] : [],
    jiraUrl: null,
    aiFindings: null,
    hasEvidenceBlock: true,
    activity: draft ? [] : [{ kind: 'marked_ready', actor: user, at: now }],
    gitlabUpdatedAt: now,
    trigger: 'by_hand',
    readerVersion: BY_HAND_READER,
    gitlabVersion: null,
  };
  await store(deps, member, observation);
  // UC-26 A3: a connected extension, if any, reads it and takes over.
  await wantFreshLook(deps, { teamId: member.teamId, projectId: project.id, mergeRequestId: id, webUrl: observation.webUrl, projectPath: project.gitlabPath, iid: parsed.iid, reason: 'member_asked' });
  await audit(deps, { teamId: member.teamId, target: `mr:${id}`, action: 'mr_added_by_hand', cause: `member:${member.id}`, detail: { webUrl: observation.webUrl } });
  return { id, created: true };
}

/** The latest observation entered by hand: the base the next step changes. */
async function latestByHand(deps: Deps, mr: Stored<MergeRequestDoc>): Promise<MrObservation | null> {
  const events = await deps.store.query<RawEventDoc>(C.rawEvents, [['mergeRequestId', '==', mr.id]]);
  let latest: { receivedAt: string; observation: MrObservation } | null = null;
  for (const event of events) {
    if (event.teamId !== mr.teamId || event.source !== 'by_hand') continue;
    const later = !latest || event.receivedAt > latest.receivedAt || (event.receivedAt === latest.receivedAt && event.observation.gitlabUpdatedAt > latest.observation.gitlabUpdatedAt);
    if (later) latest = { receivedAt: event.receivedAt, observation: event.observation };
  }
  return latest?.observation ?? null;
}

const refuse = (message: string) => new Refused(409, 'step_not_possible', message);

/** UC-26 steps 4 and 5: one step, recorded as a new observation by the member. */
export async function recordStep(deps: Deps, member: Stored<MemberDoc>, mergeRequestId: string, input: StepInput): Promise<void> {
  const mr = await deps.store.get<MergeRequestDoc>(C.mergeRequests, mergeRequestId);
  if (!mr || mr.teamId !== member.teamId || mr.state === null) throw new Refused(404, 'not_found', 'You do not have access to this.');
  if (!mr.enteredBy) throw refuse('An extension reads this MR from GitLab. Change it in GitLab and it shows here within minutes.'); // UC-26 E5
  if (!stepsAllowed(mr).includes(input.step)) throw refuse(stepRefusal(input.step, mr)); // UC-26 E4
  const base = await latestByHand(deps, mr);
  if (!base) throw refuse('An extension reads this MR from GitLab. Change it in GitLab and it shows here within minutes.');

  // Each step is strictly later than the one before, so that it is never taken for an earlier one.
  const now = new Date(Math.max(deps.now().getTime(), Date.parse(base.gitlabUpdatedAt) + 1)).toISOString();
  const me = memberUser(member);
  const next: MrObservation = { ...base, reviewers: base.reviewers.map((r) => ({ ...r })), approvedBy: [...base.approvedBy], activity: [...base.activity], gitlabUpdatedAt: now };
  const act = (kind: ActivityKind, actor: GitLabUserRef) => next.activity.push({ kind, actor, at: now });
  const sameUser = (a: GitLabUserRef, b: GitLabUserRef) => a.username.toLowerCase() === b.username.toLowerCase();
  const setReviewState = (user: GitLabUserRef, state: ReviewState) => {
    const entry = next.reviewers.find((r) => sameUser(r.user, user));
    if (entry) entry.state = state;
  };

  switch (input.step) {
    case 'set_title': {
      const title = input.title?.trim();
      if (!title) throw new Refused(400, 'title_missing', 'Enter a title.', { field: 'title' });
      next.title = title;
      break;
    }
    case 'set_jira_key': {
      const key = checkJiraKey(input.jiraKey);
      next.jiraKeys = key ? [key] : [];
      break;
    }
    case 'mark_ready':
      next.draft = false;
      act('marked_ready', me);
      break;
    case 'mark_draft':
      next.draft = true;
      act('marked_draft', me);
      break;
    case 'request_review': {
      const ids = [...new Set(input.reviewerIds ?? [])];
      if (ids.length === 0) throw new Refused(400, 'no_reviewer', 'Choose at least one reviewer.', { field: 'reviewerIds' }); // E4
      for (const id of ids) {
        const reviewer = await activeTeammate(deps, member, id, 'reviewerIds');
        const user = memberUser(reviewer);
        if (sameUser(user, base.author)) throw new Refused(400, 'author_reviews', 'The author cannot review their own MR.', { field: 'reviewerIds' });
        const entry = next.reviewers.find((r) => sameUser(r.user, user));
        if (entry) entry.state = 'unreviewed';
        else next.reviewers.push({ user, state: 'unreviewed' });
      }
      act('review_requested', me);
      break;
    }
    case 'changes_requested':
    case 'approved': {
      // UC-26 A4: the recording member by default, or another member under review.
      const reviewer = input.reviewerId ? memberUser(await activeTeammate(deps, member, input.reviewerId, 'reviewerId')) : me;
      if (sameUser(reviewer, base.author)) throw refuse('The author cannot review their own MR.');
      if (!next.reviewers.some((r) => sameUser(r.user, reviewer))) throw refuse(`${reviewer.name} is not a reviewer of this MR. Request their review first.`);
      if (input.step === 'approved') {
        setReviewState(reviewer, 'approved');
        if (!next.approvedBy.some((u) => sameUser(u, reviewer))) next.approvedBy.push(reviewer);
        act('approved', reviewer);
      } else {
        setReviewState(reviewer, 'requested_changes');
        act('changes_requested', reviewer);
      }
      break;
    }
    case 'hand_back':
      // The author pushed changes and asks again: those who asked for changes review once more.
      act('pushed', base.author);
      for (const r of next.reviewers) if (r.state === 'requested_changes') r.state = 'unreviewed';
      act('review_requested', me);
      break;
    case 'merged':
      next.state = 'merged';
      act('merged', me);
      break;
    case 'closed':
      next.state = 'closed';
      act('closed', me);
      break;
    case 'reopened':
      next.state = 'opened';
      act('reopened', me);
      break;
  }
  await store(deps, member, next);
}

function stepRefusal(step: HandStep, mr: Pick<MergeRequestDoc, 'open' | 'draft' | 'state'>): string {
  if (!mr.open) return mr.state === 'merged' ? 'This MR is merged.' : 'This MR is closed. Reopen it first.';
  if (mr.draft) return 'This MR is a draft. Mark it as ready first.';
  if (step === 'approved' || step === 'changes_requested') return 'Nobody is reviewing this MR. Request a review first.';
  if (step === 'hand_back') return 'No reviewer asked for changes.';
  if (step === 'reopened') return 'This MR is open.';
  return 'This step does not fit the MR now.';
}

