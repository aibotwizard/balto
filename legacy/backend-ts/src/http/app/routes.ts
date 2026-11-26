// The app API: called by the web app with a session cookie. A token cannot call it.
import { Router, type Request, type Response } from 'express';
import { authorOptions, handBack, markUrgent, nudge, reassign } from '../../assignment/author_actions';
import { nameChosenNow, retryNaming } from '../../assignment/name_reviewer';
import { commitTo, handOff, reviewOptions, snooze } from '../../assignment/review_actions';
import { takeOver } from '../../assignment/take_over';
import { CODE_MINUTES, CODE_RESEND_SECONDS, enterWithCode, startSignInCode } from '../../auth/codes';
import { enterWithProof } from '../../auth/identity';
import { endAllSessions, endSession, resolveSession, teamOfSession, SESSION_DAYS, type SessionContext } from '../../auth/sessions';
import { networkOf, type Throttle } from '../../auth/throttle';
import { createToken, excludeTokenObservations, listTokens, revokeToken } from '../../auth/tokens';
import {
  addTimeOff,
  availability,
  changeTimeOff,
  comeBack,
  deleteHoliday,
  deleteTimeOff,
  goAway,
  hoursLookup,
  loadCalendar,
  myCalendar,
  reviewAvailability,
  nobodyToReview,
  previewTimeOff,
  setCapacity,
  setHoliday,
  setSchedule,
  teamCalendar,
  type Changed,
} from '../../core/calendar/calendar';
import { reassigningStopped } from '../../core/actions/respond';
import { computeBaseline } from '../../core/insights/baseline';
import { C, type ApiTokenDoc, type InviteLinkDoc, type MemberDoc, type MergeRequestDoc, type ReaderReportDoc, type TeamDoc } from '../../core/model';
import { Refused, type Deps, type Stored } from '../../core/ports';
import {
  answerGeneralPartner,
  answerPlan,
  attachMergeRequest,
  changePlan,
  createPlan,
  endPlan,
  findPlan,
  generalPartnerView,
  leavePlansOutsideProjects,
  loadPlanData,
  mergeRequestsOfPlan,
  partnerCandidates,
  planOnCard,
  plansOf,
  planView,
  setGeneralPartner,
  type PlanData,
} from '../../core/plans/plans';
import { agreementHistory, agreementView, discardDraft, publishDraft, publishedAgreements, saveDraft } from '../../core/roster/agreement';
import { DEFAULT_AGREEMENT } from '../../core/roster/agreement_rules';
import { addProject, listMembers, listProjects, memberView, patchMember, patchProject, teamMembers, teamProjects } from '../../core/roster/roster';
import { activeInviteOfTeam, findActiveInvite } from '../../core/teams/invites';
import { askFreshLook, mergeRequestsBeingChecked } from '../../freshness/freshness';
import { createTeam, decideAddressProposal, decideJoinRequest, joinTeam, patchTeam, replaceInviteLink, revokeInviteLink, setAddresses, suggestedDomain, touchTeam } from '../../core/teams/teams';
import { addByHand, recordStep } from '../../intake/by_hand';
import { recomputeClocks, reprocessOpenMergeRequests } from '../../intake/intake';
import { rescheduleTeam } from '../../core/escalation/schedule';
import { processMergeRequest } from '../../intake/process';
import { parseBody, type Schemas } from '../validate';
import { mrDetail, mrSummary, teamView, type ViewContext } from '../views';

export const SESSION_COOKIE = '__session'; // the only cookie Firebase Hosting passes on to a function

export function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

function setSessionCookie(deps: Deps, res: Response, token: string | null): void {
  const attributes = ['Path=/', 'HttpOnly', 'SameSite=Lax', ...(deps.config.devMode ? [] : ['Secure'])];
  const value = token === null ? `${SESSION_COOKIE}=; Max-Age=0` : `${SESSION_COOKIE}=${encodeURIComponent(token)}; Max-Age=${SESSION_DAYS * 24 * 60 * 60}`;
  res.setHeader('Set-Cookie', [value, ...attributes].join('; '));
}

const NOT_SIGNED_IN = new Refused(401, 'not_signed_in', 'Sign in to continue.');
// The same answer whether the thing does not exist or belongs to another team.
const NOT_FOUND = new Refused(404, 'not_found', 'You do not have access to this.');

type Handler = (req: Request, res: Response) => Promise<unknown>;

export function appRoutes(deps: Deps, throttle: Throttle): Router {
  const router = Router();
  const route = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, handler: Handler) =>
    router[method](path, (req, res, next) => {
      handler(req, res).then((body) => res.json(body), next);
    });

  const session = async (req: Request): Promise<SessionContext> => {
    const context = await resolveSession(deps, readCookie(req, SESSION_COOKIE));
    if (!context) throw NOT_SIGNED_IN;
    return context;
  };
  const activeMember = async (req: Request): Promise<Stored<MemberDoc>> => {
    const context = await session(req);
    if (context.kind !== 'member' || context.member.status !== 'active') throw new Refused(403, 'not_a_member', 'You are not a member of a team yet.');
    return context.member;
  };
  const viewContext = async (member: Stored<MemberDoc>): Promise<ViewContext> => {
    const [members, projects, agreements, checking] = await Promise.all([
      teamMembers(deps, member.teamId),
      teamProjects(deps, member.teamId),
      publishedAgreements(deps, member.teamId),
      mergeRequestsBeingChecked(deps, member.teamId),
    ]);
    const calendar = await loadCalendar(deps, member.teamId, members);
    const now = deps.now();
    // The member as stored now: an allocation or a calendar change since the session began counts at once.
    const viewer = members.find((m) => m.id === member.id) ?? member;
    return {
      now,
      members,
      projects,
      hours: hoursLookup(calendar),
      agreements,
      viewerId: member.id,
      viewer: { projectIds: viewer.projectIds, off: reviewAvailability(viewer, calendar, now).offUntil !== null, reviewWindows: (viewer.reviewWindows ?? []).length > 0 },
      checking,
    };
  };
  const projectFilter = (req: Request, member: Stored<MemberDoc>, known: { id: string }[]): string[] | undefined => {
    const raw = typeof req.query.projects === 'string' ? req.query.projects : '';
    if (raw === '') return undefined;
    void member;
    return raw.split(',').filter((id) => known.some((p) => p.id === id));
  };

  const sessionInfo = async (context: SessionContext): Promise<Schemas['SessionInfo']> => {
    if (context.kind === 'verified') {
      const { email, purpose, firstName, lastName, inviteLinkId } = context.verified;
      const info: NonNullable<Schemas['SessionInfo']['verified']> = { email, purpose };
      if (firstName) info.firstName = firstName;
      if (lastName) info.lastName = lastName;
      if (purpose === 'create_team') {
        const domain = suggestedDomain(email);
        if (domain) info.suggestedDomain = domain;
      } else if (inviteLinkId) {
        const invite = await deps.store.get<InviteLinkDoc>(C.inviteLinks, inviteLinkId);
        const team = invite ? await deps.store.get<TeamDoc>(C.teams, invite.teamId) : null;
        if (team) info.teamName = team.name;
      }
      return { state: 'verified', verified: info };
    }
    const team = await deps.store.get<TeamDoc>(C.teams, context.member.teamId);
    return {
      state: context.member.status === 'waiting_for_approval' ? 'waiting_for_approval' : 'member',
      member: memberView(context.member, deps.now(), context.member.role === 'admin'),
      team: { id: context.member.teamId, name: team?.name ?? '' },
    };
  };

  // ------------------------------------------------------------------ access
  // Which identity provider this installation uses, and what the web app needs to open it.
  route('get', '/auth/options', async () => {
    const { kind, webConfig, microsoftTenant } = deps.identity;
    const code = deps.email.canSend; // UC-02 A8: a code is offered only where Balto can mail it
    if (kind !== 'firebase' || !webConfig) return { identity: 'dev', code } satisfies Schemas['AuthOptions'];
    return { identity: 'firebase', firebase: webConfig, ...(microsoftTenant ? { microsoft: { tenant: microsoftTenant } } : {}), code } satisfies Schemas['AuthOptions'];
  });

  const entered = async (res: Response, token: string) => {
    setSessionCookie(deps, res, token);
    const context = await resolveSession(deps, token);
    if (!context) throw NOT_SIGNED_IN;
    return sessionInfo(context);
  };

  // UC-02 A8: a code mailed by Balto, for people the identity provider cannot reach.
  route('post', '/auth/code/start', async (req) => {
    throttle.take('code_request', networkOf(req)); // UC-02 E9
    await startSignInCode(deps, parseBody('AuthCodeStart', req.body));
    return { sent: true, resendAfterSeconds: CODE_RESEND_SECONDS, validMinutes: CODE_MINUTES } satisfies Schemas['AuthCodeSent'];
  });

  route('post', '/auth/code/verify', async (req, res) => {
    // UC-02 E9: a network address that typed too many wrong codes is refused before the code is looked at.
    const network = networkOf(req);
    throttle.check('wrong_code', network);
    const body = parseBody('AuthCodeVerify', req.body);
    try {
      return entered(res, await enterWithCode(deps, body));
    } catch (error) {
      if (error instanceof Refused && error.code === 'code_invalid') throttle.count('wrong_code', network);
      throw error;
    }
  });

  route('post', '/auth/identity', async (req, res) => {
    const body = parseBody('AuthIdentity', req.body);
    return entered(res, await enterWithProof(deps, body));
  });

  route('post', '/auth/signout', async (req, res) => {
    const body = parseBody('SignOut', req.body ?? {});
    const context = await resolveSession(deps, readCookie(req, SESSION_COOKIE));
    if (context) {
      if (body.everywhere && context.kind === 'member') await endAllSessions(deps, context.member.id); // UC-02 A4
      else await endSession(deps, context.sessionId);
    }
    setSessionCookie(deps, res, null);
    return { ok: true };
  });

  route('get', '/session', async (req) => sessionInfo(await session(req)));

  route('get', '/invites/:invite', async (req) => {
    const invite = await findActiveInvite(deps, String(req.params.invite));
    const team = invite ? await deps.store.get<TeamDoc>(C.teams, invite.teamId) : null;
    // UC-19 E2: a dead link shows nothing about the team.
    if (!team) throw new Refused(404, 'invite_invalid', 'This invite link has expired or was revoked. Ask your team admin for a new one.');
    return { teamName: team.name, allowedEmailDomains: team.allowedEmailDomains } satisfies Schemas['InviteInfo'];
  });

  route('post', '/teams', async (req) => {
    const body = parseBody('TeamCreate', req.body);
    const context = await session(req);
    if (context.kind !== 'verified') throw new Refused(409, 'already_in_a_team', 'This address already belongs to a team.');
    const created = await createTeam(deps, context.sessionId, context.verified, body);
    const invite = await activeInviteOfTeam(deps, created.team.id);
    return {
      team: teamView(created.team, invite ? { expiresAt: invite.expiresAt, defaultProjectIds: invite.defaultProjectIds } : null, [created.member], true),
      inviteLink: created.inviteLink,
    } satisfies Schemas['TeamCreated'];
  });

  route('post', '/join', async (req) => {
    const body = parseBody('JoinInput', req.body);
    const context = await session(req);
    if (context.kind !== 'verified') throw new Refused(409, 'already_in_a_team', 'This address already belongs to a team.');
    const member = await joinTeam(deps, context.sessionId, context.verified, body);
    return sessionInfo({ kind: 'member', sessionId: context.sessionId, member });
  });

  // -------------------------------------------------------------------- team
  const currentTeam = async (member: Stored<MemberDoc>): Promise<Schemas['Team']> => {
    const [team, invite, members] = await Promise.all([
      deps.store.get<TeamDoc>(C.teams, member.teamId),
      activeInviteOfTeam(deps, member.teamId),
      teamMembers(deps, member.teamId),
    ]);
    if (!team) throw NOT_FOUND;
    return teamView(team, invite ? { expiresAt: invite.expiresAt, defaultProjectIds: invite.defaultProjectIds } : null, members, member.role === 'admin');
  };

  route('get', '/team', async (req) => currentTeam(await activeMember(req)));

  route('patch', '/team', async (req) => {
    const body = parseBody('TeamPatch', req.body);
    const member = await activeMember(req);
    await patchTeam(deps, member, body);
    return currentTeam(member);
  });

  route('put', '/team/addresses', async (req) => {
    const body = parseBody('AddressesInput', req.body);
    return setAddresses(deps, await activeMember(req), body);
  });

  route('post', '/team/address-proposal', async (req) => {
    const body = parseBody('ProposalDecision', req.body);
    const member = await activeMember(req);
    await decideAddressProposal(deps, member, body.confirm);
    return currentTeam(member);
  });

  route('post', '/team/invite-link', async (req) => {
    const body = parseBody('InviteLinkInput', req.body ?? {});
    return replaceInviteLink(deps, await activeMember(req), body);
  });

  route('delete', '/team/invite-link', async (req) => {
    await revokeInviteLink(deps, await activeMember(req));
    return { ok: true };
  });

  // ----------------------------------------------------------------- members
  route('get', '/members', async (req) => ({ members: await listMembers(deps, await activeMember(req)) }));

  route('patch', '/members/:id', async (req) => {
    const body = parseBody('MemberPatch', req.body);
    const actor = await activeMember(req);
    const changed = await patchMember(deps, actor, String(req.params.id), body);
    // Who a GitLab username belongs to decides authors and reviewers, so the open MRs are rebuilt.
    if (body.gitlabUsername !== undefined) await reprocessOpenMergeRequests(deps, actor.teamId);
    // UC-22 E3: someone no longer allocated to a project leaves its review plans.
    if (body.projectIds !== undefined) await leavePlansOutsideProjects(deps, { id: changed.id, teamId: actor.teamId }, changed.projectIds, `member:${actor.id}`);
    await retryNaming(deps, actor.teamId); // UC-05 E1: someone may be eligible now
    return changed;
  });

  route('post', '/members/:id/decision', async (req) => {
    const body = parseBody('JoinDecision', req.body);
    const admin = await activeMember(req);
    await decideJoinRequest(deps, admin, String(req.params.id), body.approve);
    await retryNaming(deps, admin.teamId);
    return { ok: true };
  });

  // ------------------------------------------------------------------ tokens
  route('get', '/tokens', async (req) => listTokens(deps, await activeMember(req), req.query.scope === 'team' ? 'team' : 'mine'));

  route('post', '/tokens', async (req) => {
    const body = parseBody('TokenCreate', req.body);
    return createToken(deps, await activeMember(req), body);
  });

  route('delete', '/tokens/:id', async (req) => {
    await revokeToken(deps, await activeMember(req), String(req.params.id));
    return { ok: true };
  });

  route('post', '/tokens/:id/exclusion', async (req) => {
    const body = parseBody('TokenExclusion', req.body);
    const member = await activeMember(req);
    const affected = await excludeTokenObservations(deps, member, String(req.params.id), body.excludedFrom);
    // Rebuild the affected timelines without the excluded observations.
    for (const id of affected) await processMergeRequest(deps, id);
    return { ok: true };
  });

  // ---------------------------------------------------------------- projects
  route('get', '/projects', async (req) => ({ projects: await listProjects(deps, await activeMember(req)) }));

  route('post', '/projects', async (req) => {
    const body = parseBody('ProjectInput', req.body);
    return addProject(deps, await activeMember(req), body);
  });

  route('patch', '/projects/:id', async (req) => {
    const body = parseBody('ProjectPatch', req.body);
    const admin = await activeMember(req);
    const changed = await patchProject(deps, admin, String(req.params.id), body);
    await retryNaming(deps, admin.teamId);
    return changed;
  });

  // ------------------------------------------------------------ MRs and home
  route('get', '/home', async (req) => {
    const member = await activeMember(req);
    const [ctx, team, mrs, tokens] = await Promise.all([
      viewContext(member),
      deps.store.get<TeamDoc>(C.teams, member.teamId),
      deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', member.teamId], ['open', '==', true]]),
      deps.store.query<ApiTokenDoc>(C.apiTokens, [['memberId', '==', member.id]]),
    ]);
    const only = projectFilter(req, member, ctx.projects);
    const shown = mrs
      .filter((mr) => mr.state !== null && (!only || only.includes(mr.projectId)))
      .map((mr) => mrSummary(mr, ctx))
      // Longest held first: that is where the waiting is.
      .sort((a, b) => (b.heldWorkingMinutes ?? -1) - (a.heldWorkingMinutes ?? -1));
    const now = deps.now().toISOString();
    return {
      version: team?.version ?? 0,
      generatedAt: now,
      open: shown.filter((mr) => mr.state !== 'draft'),
      drafts: shown.filter((mr) => mr.state === 'draft'),
      counts: { open: shown.length, stale: shown.filter((mr) => mr.stale).length },
      setup: {
        hasGitlabUrl: Boolean(team?.gitlabUrl),
        hasProject: ctx.projects.some((p) => p.archivedAt === null),
        hasToken: tokens.some((t) => t.revokedAt === null && t.expiresAt > now),
      },
    } satisfies Schemas['Home'];
  });

  // UC-06: the reviewer's queue, and the two lists of the team that anyone can take from.
  route('get', '/queue', async (req) => {
    const member = await activeMember(req);
    const [ctx, team, mrs] = await Promise.all([
      viewContext(member),
      deps.store.get<TeamDoc>(C.teams, member.teamId),
      deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', member.teamId], ['open', '==', true]]),
    ]);
    const only = projectFilter(req, member, ctx.projects);
    const since = (mr: MergeRequestDoc): string => mr.timeline[mr.timeline.length - 1]?.startedAt ?? '';
    const rows = mrs
      .filter((mr) => mr.state !== null && (!only || only.includes(mr.projectId)))
      .sort((a, b) => (since(a) < since(b) ? -1 : since(a) > since(b) ? 1 : a.gitlabIid - b.gitlabIid))
      .map((mr) => ({ mr, row: mrSummary(mr, ctx) }));
    const mine = (mr: MergeRequestDoc): boolean => mr.holder?.kind === 'reviewers' && mr.holder.people.some((p) => p.memberId === member.id);
    const left = (row: Schemas['MrSummary']): number => row.responseMinutesLeft ?? Number.POSITIVE_INFINITY;
    return {
      version: team?.version ?? 0,
      generatedAt: ctx.now.toISOString(),
      // Step 1: least time left on the response target first.
      waiting: rows.filter(({ mr, row }) => mr.state === 'waiting_for_review' && mine(mr) && row.snoozedUntil === null).map(({ row }) => row).sort((a, b) => left(a) - left(b)),
      // UC-07 A2: hidden by the member until their next review window. The clock runs on.
      snoozed: rows.filter(({ mr, row }) => mr.state === 'waiting_for_review' && mine(mr) && row.snoozedUntil !== null).map(({ row }) => row).sort((a, b) => left(a) - left(b)),
      // A4: no named reviewer, in the member's projects, longest unowned first.
      needsReviewer: rows.filter(({ mr }) => mr.state === 'needs_reviewer' && (ctx.viewer?.projectIds ?? []).includes(mr.projectId)).map(({ row }) => row),
      // A5: the reviewer missed the target, oldest first.
      pastTarget: rows.filter(({ mr, row }) => mr.state === 'waiting_for_review' && !mine(mr) && row.responseMinutesLeft !== null && row.responseMinutesLeft < 0).map(({ row }) => row),
    } satisfies Schemas['Queue'];
  });

  // UC-08 step 1: the MRs the member wrote or answers for, by whose move it is.
  route('get', '/mine', async (req) => {
    const member = await activeMember(req);
    const [ctx, team, mrs] = await Promise.all([
      viewContext(member),
      deps.store.get<TeamDoc>(C.teams, member.teamId),
      deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', member.teamId], ['open', '==', true]]),
    ]);
    const only = projectFilter(req, member, ctx.projects);
    const rows = mrs.filter((mr) => mr.state !== null && mr.accountable?.memberId === member.id && (!only || only.includes(mr.projectId))).map((mr) => ({ mr, row: mrSummary(mr, ctx) }));
    const held = (row: Schemas['MrSummary']): number => row.heldWorkingMinutes ?? -1;
    // Past target first, then least time left; an MR without a response clock comes last.
    const left = (row: Schemas['MrSummary']): number => row.responseMinutesLeft ?? Number.POSITIVE_INFINITY;
    const yours = (mr: MergeRequestDoc): boolean => mr.holder?.kind === 'author';
    return {
      version: team?.version ?? 0,
      generatedAt: ctx.now.toISOString(),
      yourMove: rows.filter(({ mr }) => !mr.draft && yours(mr)).map(({ row }) => row).sort((a, b) => held(b) - held(a)),
      waitingOnOthers: rows.filter(({ mr }) => !mr.draft && !yours(mr)).map(({ row }) => row).sort((a, b) => left(a) - left(b) || held(b) - held(a)),
      drafts: rows.filter(({ mr }) => mr.draft).sort((a, b) => (a.mr.gitlabUpdatedAt < b.mr.gitlabUpdatedAt ? 1 : -1)).map(({ row }) => row),
    } satisfies Schemas['Mine'];
  });

  const mergeRequestFor = async (member: Stored<MemberDoc>, id: string): Promise<Schemas['MergeRequest']> => {
    const mr = await deps.store.get<MergeRequestDoc>(C.mergeRequests, id);
    if (!mr || mr.teamId !== member.teamId || mr.state === null) throw NOT_FOUND;
    const [ctx, plans] = await Promise.all([viewContext(member), loadPlanData(deps, member.teamId)]);
    return mrDetail(mr, ctx, planOnCard(mr, plans, member.id));
  };

  route('get', '/merge-requests/:id', async (req) => mergeRequestFor(await activeMember(req), String(req.params.id)));

  // UC-26: an MR added by its link, and its steps recorded by hand.
  route('post', '/merge-requests', async (req) => {
    const body = parseBody('MrByHand', req.body);
    const member = await activeMember(req);
    const added = await addByHand(deps, member, body);
    return { created: added.created, mergeRequest: await mergeRequestFor(member, added.id) } satisfies Schemas['MrAdded'];
  });

  route('post', '/merge-requests/:id/steps', async (req) => {
    const body = parseBody('MrStep', req.body);
    const member = await activeMember(req);
    await recordStep(deps, member, String(req.params.id), body);
    return mergeRequestFor(member, String(req.params.id));
  });

  /** The member as stored now: an allocation or a calendar change since the session began counts at once. */
  const currentMember = async (req: Request): Promise<Stored<MemberDoc>> => {
    const member = await activeMember(req);
    return (await deps.store.get<MemberDoc>(C.members, member.id)) ?? member;
  };

  // UC-06 A4, A5: "Take it".
  route('post', '/merge-requests/:id/take', async (req) => {
    const member = await currentMember(req);
    await takeOver(deps, member, String(req.params.id));
    return mergeRequestFor(member, String(req.params.id));
  });

  // UC-08, UC-10: what the author's sheets offer, and the four actions.
  route('get', '/merge-requests/:id/author-options', async (req) => (await authorOptions(deps, await currentMember(req), String(req.params.id))) satisfies Schemas['AuthorOptions']);

  route('post', '/merge-requests/:id/nudge', async (req) => {
    const member = await currentMember(req);
    await nudge(deps, member, String(req.params.id));
    return mergeRequestFor(member, String(req.params.id));
  });

  route('post', '/merge-requests/:id/reassign', async (req) => {
    const body = parseBody('ReassignInput', req.body);
    const member = await currentMember(req);
    await reassign(deps, member, String(req.params.id), body.to);
    return mergeRequestFor(member, String(req.params.id));
  });

  route('post', '/merge-requests/:id/urgent', async (req) => {
    const body = parseBody('UrgentInput', req.body);
    const member = await currentMember(req);
    await markUrgent(deps, member, String(req.params.id), body.reason);
    return mergeRequestFor(member, String(req.params.id));
  });

  route('post', '/merge-requests/:id/hand-back', async (req) => {
    const body = parseBody('HandBackInput', req.body ?? {});
    const member = await currentMember(req);
    await handBack(deps, member, String(req.params.id), body.to ?? null);
    return mergeRequestFor(member, String(req.params.id));
  });

  // UC-07: what the reviewer's sheets offer, and the three answers.
  route('get', '/merge-requests/:id/review-options', async (req) => (await reviewOptions(deps, await currentMember(req), String(req.params.id))) satisfies Schemas['ReviewOptions']);

  route('post', '/merge-requests/:id/commit', async (req) => {
    const body = parseBody('CommitInput', req.body);
    const member = await currentMember(req);
    await commitTo(deps, member, String(req.params.id), body.choice);
    return mergeRequestFor(member, String(req.params.id));
  });

  route('post', '/merge-requests/:id/hand-off', async (req) => {
    const body = parseBody('HandOffInput', req.body);
    const member = await currentMember(req);
    await handOff(deps, member, String(req.params.id), { to: body.to, reason: body.reason ?? null });
    await retryNaming(deps, member.teamId); // E1: an MR returned to "Needs reviewer" is tried at the next run
    return mergeRequestFor(member, String(req.params.id));
  });

  route('post', '/merge-requests/:id/snooze', async (req) => {
    const member = await currentMember(req);
    await snooze(deps, member, String(req.params.id));
    return mergeRequestFor(member, String(req.params.id));
  });

  // UC-06 E3 "I reviewed it" and UC-04 E3 "Check now": ask the extensions to look at the MR again.
  route('post', '/merge-requests/:id/fresh-look', async (req) => {
    const member = await activeMember(req);
    const id = String(req.params.id);
    const before = await mergeRequestFor(member, id);
    const allowed = before.summary.allowedActions;
    if (!allowed.includes('i_reviewed_it') && !allowed.includes('check_now')) {
      throw new Refused(409, 'not_allowed', 'Balto saw this merge request less than 30 minutes ago, and you are not its reviewer.');
    }
    const mr = await deps.store.get<MergeRequestDoc>(C.mergeRequests, id);
    if (mr) await askFreshLook(deps, mr);
    await touchTeam(deps, member.teamId);
    return mergeRequestFor(member, id);
  });

  route('get', '/changes', async (req) => {
    const teamId = await teamOfSession(deps, readCookie(req, SESSION_COOKIE));
    if (!teamId) throw NOT_SIGNED_IN;
    const team = await deps.store.get<TeamDoc>(C.teams, teamId);
    const version = team?.version ?? 0;
    const since = Number(req.query.since ?? -1);
    return { version, changed: version !== since } satisfies Schemas['Changes'];
  });

  route('get', '/attention', async (req) => {
    const member = await activeMember(req);
    const admin = member.role === 'admin';
    const [ctx, open, reports] = await Promise.all([
      viewContext(member),
      deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', member.teamId], ['open', '==', true]]),
      deps.store.query<ReaderReportDoc>(C.readerReports, [['teamId', '==', member.teamId]]),
    ]);
    const calendar = await loadCalendar(deps, member.teamId, ctx.members);
    const known = open.filter((mr) => mr.state !== null);
    return {
      needsOwner: known.filter((mr) => mr.needsOwner).map((mr) => mrSummary(mr, ctx)),
      nobodyEligible: known.map((mr) => mrSummary(mr, ctx)).filter((mr) => mr.nobodyEligible !== null),
      // UC-07 E2: handed off twice and still waiting. Balto stopped reassigning.
      handedOffTwice: known.filter((mr) => mr.state === 'waiting_for_review' && reassigningStopped(mr)).map((mr) => mrSummary(mr, ctx)),
      authorsOutsideTeam: known.filter((mr) => mr.authorOutsideTeam && !mr.needsOwner).map((mr) => mrSummary(mr, ctx)),
      memberProblems: ctx.members
        .map((m) => memberView(m, ctx.now, true))
        .filter((m) => m.problems.length > 0)
        .map((m) => ({ memberId: m.id, name: `${m.firstName} ${m.lastName}`, problems: m.problems })),
      readerReports: reports.map((r) => ({ gitlabVersion: r.gitlabVersion, readerVersion: r.readerVersion, detail: r.detail, reportedAt: r.reportedAt })),
      joinRequests: admin ? ctx.members.filter((m) => m.status === 'waiting_for_approval').length : 0,
      nobodyToReview: nobodyToReview(calendar, ctx.projects, ctx.now),
    } satisfies Schemas['Attention'];
  });

  // ---------------------------------------------------------------- calendar
  // A change that reaches into the past recomputes the clocks it touches (UC-12 A5, A6, step 2).
  const applied = async <T>(member: Stored<MemberDoc>, change: Changed<T>): Promise<T> => {
    await recomputeClocks(deps, member.teamId, change.recomputeFrom);
    await retryNaming(deps, member.teamId); // UC-05 E1: the calendar decides who is eligible
    await rescheduleTeam(deps, member.teamId); // UC-09: the reminders follow the new hours
    return change.result;
  };

  route('get', '/calendar/me', async (req) => myCalendar(deps, await activeMember(req), { from: req.query.from, days: req.query.days }));

  route('put', '/calendar/me/schedule', async (req) => {
    const body = parseBody('ScheduleInput', req.body);
    const member = await activeMember(req);
    await applied(member, await setSchedule(deps, member, body));
    const fresh = await deps.store.get<MemberDoc>(C.members, member.id);
    return myCalendar(deps, fresh ?? member);
  });

  route('post', '/calendar/time-off/preview', async (req) => {
    const body = parseBody('TimeOffPreviewInput', req.body);
    const member = await activeMember(req);
    const [effect, ctx] = await Promise.all([previewTimeOff(deps, member, body), viewContext(member)]);
    return { ...effect, heldReviews: effect.heldReviews.map((mr) => mrSummary(mr, ctx)) } satisfies Schemas['TimeOffPreview'];
  });

  route('post', '/calendar/time-off', async (req) => {
    const body = parseBody('TimeOffInput', req.body);
    const member = await activeMember(req);
    return applied(member, await addTimeOff(deps, member, body));
  });

  route('put', '/calendar/time-off/:id', async (req) => {
    const body = parseBody('TimeOffInput', req.body);
    const member = await activeMember(req);
    return applied(member, await changeTimeOff(deps, member, String(req.params.id), body));
  });

  route('delete', '/calendar/time-off/:id', async (req) => {
    const member = await activeMember(req);
    await applied(member, await deleteTimeOff(deps, member, String(req.params.id)));
    return { ok: true };
  });

  route('post', '/calendar/away', async (req) => {
    const body = parseBody('AwayInput', req.body);
    const member = await activeMember(req);
    return applied(member, await goAway(deps, member, body));
  });

  route('post', '/calendar/back', async (req) => {
    const member = await activeMember(req);
    const back = await comeBack(deps, member);
    await retryNaming(deps, member.teamId);
    await rescheduleTeam(deps, member.teamId);
    return back;
  });

  route('get', '/calendar/availability', async (req) => availability(deps, await activeMember(req)));

  route('put', '/calendar/capacity', async (req) => {
    const body = parseBody('CapacityInput', req.body);
    const member = await activeMember(req);
    const set = await setCapacity(deps, member, body.atCapacity);
    await retryNaming(deps, member.teamId);
    return set;
  });

  route('get', '/calendar/team', async (req) => {
    const member = await activeMember(req);
    const projects = await teamProjects(deps, member.teamId);
    return teamCalendar(deps, member, { from: req.query.from, days: req.query.days }, projectFilter(req, member, projects));
  });

  route('put', '/calendar/holidays/:day', async (req) => {
    const body = parseBody('HolidayInput', req.body);
    const member = await activeMember(req);
    return applied(member, await setHoliday(deps, member, String(req.params.day), body.name));
  });

  route('delete', '/calendar/holidays/:day', async (req) => {
    const member = await activeMember(req);
    return applied(member, await deleteHoliday(deps, member, String(req.params.day)));
  });

  // --------------------------------------------------------------- agreement
  route('get', '/agreement', async (req) => (await agreementView(deps, await activeMember(req))) satisfies Schemas['Agreement']);

  route('put', '/agreement/draft', async (req) => {
    const body = parseBody('AgreementValues', req.body);
    const member = await activeMember(req);
    await saveDraft(deps, member, body);
    return agreementView(deps, member);
  });

  route('delete', '/agreement/draft', async (req) => {
    const member = await activeMember(req);
    await discardDraft(deps, member);
    return agreementView(deps, member);
  });

  route('post', '/agreement/publish', async (req) => {
    const member = await activeMember(req);
    await publishDraft(deps, member);
    await retryNaming(deps, member.teamId); // UC-05 precondition: MRs that waited for an agreement
    return agreementView(deps, member);
  });

  route('get', '/agreement/history', async (req) => ({ versions: await agreementHistory(deps, await activeMember(req)) }) satisfies Schemas['AgreementHistory']);

  // ------------------------------------------------------------ review plans
  const planDetail = async (member: Stored<MemberDoc>, id: string, loaded?: PlanData): Promise<Schemas['ReviewPlanDetail']> => {
    const [data, ctx] = await Promise.all([loaded ?? loadPlanData(deps, member.teamId), viewContext(member)]);
    const plan = data.plans.find((p) => p.id === id);
    if (!plan) throw NOT_FOUND;
    const mrs = await mergeRequestsOfPlan(deps, plan, data);
    return {
      plan: planView(plan, data, member),
      open: mrs.open.map((mr) => mrSummary(mr, ctx)),
      // Who reviewed each MR, never how long anyone took.
      merged: mrs.closed.map((mr) => ({ id: mr.id, reference: `!${mr.gitlabIid}`, title: mr.title, webUrl: mr.webUrl, state: mr.state ?? 'closed', mergedAt: mr.mergedAt, reviewers: (mr.reviewers ?? []).map((p) => p.name) })),
    };
  };

  route('get', '/review-plans', async (req) => {
    const member = await activeMember(req);
    const data = await loadPlanData(deps, member.teamId);
    return { plans: plansOf(data, member), generalRequests: generalPartnerView(data, member).requests } satisfies Schemas['ReviewPlanList'];
  });

  route('post', '/review-plans', async (req) => {
    const body = parseBody('ReviewPlanInput', req.body);
    const member = await activeMember(req);
    const saved = await createPlan(deps, member, body);
    if (saved.created) await retryNaming(deps, member.teamId);
    if (saved.created) await nameChosenNow(deps, member.teamId); // UC-25 step 5
    return { created: saved.created, plan: await planDetail(member, saved.id) } satisfies Schemas['ReviewPlanSaved'];
  });

  route('get', '/review-plans/candidates', async (req) => {
    const member = await activeMember(req);
    const data = await loadPlanData(deps, member.teamId);
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : '';
    if (!data.projects.some((p) => p.id === projectId)) throw new Refused(400, 'unknown_project', 'This project does not belong to your team.', { field: 'projectId' });
    return { limit: (data.agreements[0]?.values ?? DEFAULT_AGREEMENT).sparringTicketLimit, candidates: partnerCandidates(data, member.id, projectId) } satisfies Schemas['PartnerCandidates'];
  });

  route('get', '/review-plans/:id', async (req) => {
    const member = await activeMember(req);
    await findPlan(deps, member, String(req.params.id));
    return planDetail(member, String(req.params.id));
  });

  // A change to a plan may make an MR that found nobody nameable (UC-05 E1), so those are tried again.
  const planChanged = async (member: Stored<MemberDoc>, id: string): Promise<Schemas['ReviewPlanDetail']> => {
    await retryNaming(deps, member.teamId);
    await nameChosenNow(deps, member.teamId); // UC-25 step 5
    return planDetail(member, id);
  };

  route('put', '/review-plans/:id', async (req) => {
    const body = parseBody('ReviewPlanChange', req.body);
    const member = await activeMember(req);
    await changePlan(deps, member, String(req.params.id), body);
    return planChanged(member, String(req.params.id));
  });

  route('post', '/review-plans/:id/answer', async (req) => {
    const body = parseBody('PlanAnswer', req.body);
    const member = await activeMember(req);
    await answerPlan(deps, member, String(req.params.id), body.accept);
    return planChanged(member, String(req.params.id));
  });

  route('post', '/review-plans/:id/end', async (req) => {
    const member = await activeMember(req);
    await endPlan(deps, member, String(req.params.id));
    return planChanged(member, String(req.params.id));
  });

  route('put', '/merge-requests/:id/review-plan', async (req) => {
    const body = parseBody('MrPlanInput', req.body);
    const member = await activeMember(req);
    await attachMergeRequest(deps, member, String(req.params.id), body.planId);
    return mergeRequestFor(member, String(req.params.id));
  });

  const generalPartner = async (member: Stored<MemberDoc>): Promise<Schemas['GeneralPartner']> => {
    const fresh = (await deps.store.get<MemberDoc>(C.members, member.id)) ?? member;
    return generalPartnerView(await loadPlanData(deps, member.teamId), fresh);
  };

  route('get', '/general-partner', async (req) => generalPartner(await activeMember(req)));

  route('put', '/general-partner', async (req) => {
    const body = parseBody('GeneralPartnerInput', req.body);
    const member = await activeMember(req);
    await setGeneralPartner(deps, member, body);
    return generalPartner(member);
  });

  route('post', '/general-partner/answer', async (req) => {
    const body = parseBody('GeneralPartnerAnswer', req.body);
    const member = await activeMember(req);
    await answerGeneralPartner(deps, member, body.memberId, body.accept);
    return generalPartner(member);
  });

  // ---------------------------------------------------------------- insights
  route('get', '/insights/baseline', async (req) => {
    const member = await activeMember(req);
    const [projects, mrs] = await Promise.all([
      teamProjects(deps, member.teamId),
      deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', member.teamId], ['open', '==', false]]),
    ]);
    const authored = req.query.authored === 'agent' || req.query.authored === 'human' ? req.query.authored : 'all';
    const projectIds = projectFilter(req, member, projects);
    const imports = projects.filter((p) => p.archivedAt === null && (!projectIds || projectIds.includes(p.id))).flatMap((p) => (p.historyImport ? [p.historyImport] : []));
    return computeBaseline(mrs, new Map(projects.map((p) => [p.id, p.name])), deps.now(), { ...(projectIds ? { projectIds } : {}), authored }, imports);
  });

  return router;
}
