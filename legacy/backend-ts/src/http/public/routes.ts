// The public API under /api/v1: called with a member's API token by the browser extension
// and by other applications (UC-23 A2). All MR data enters Balto here, and only here.
import { Router, type Request, type Response } from 'express';
import { networkOf, type Throttle } from '../../auth/throttle';
import { authenticateToken, type TokenContext } from '../../auth/tokens';
import { hoursLookup, loadCalendar } from '../../core/calendar/calendar';
import { C, type MemberDoc, type MergeRequestDoc, type TeamDoc, type TokenRight } from '../../core/model';
import { handBack } from '../../assignment/author_actions';
import { nameChosenNow, retryNaming } from '../../assignment/name_reviewer';
import { commitTo, handOff, reviewOptions } from '../../assignment/review_actions';
import { reviewerToSetInGitLab } from '../../core/actions/set_reviewer';
import { changePlan, createPlan, loadPlanData, panelPlan, panelPlanChoice, planOnCard, planView } from '../../core/plans/plans';
import { Refused, type Deps, type Stored } from '../../core/ports';
import { addProject, teamMembers, teamProjects } from '../../core/roster/roster';
import { publishedAgreements } from '../../core/roster/agreement';
import { setAddresses } from '../../core/teams/teams';
import type { MrObservation } from '../../core/timeline';
import { freshLooksFor, reportReaderOutOfDate } from '../../freshness/freshness';
import { receiveObservations } from '../../intake/intake';
import { parseBody, type Schemas } from '../validate';
import { mrDetail } from '../views';

type Handler = (req: Request, auth: TokenContext, res: Response) => Promise<unknown>;

export function publicRoutes(deps: Deps, throttle: Throttle): Router {
  const router = Router();
  // UC-02 E9: a network address that sent too many unknown tokens is refused before the token is
  // looked up. A token that is known is never counted.
  const authenticate = async (req: Request, right: TokenRight | null): Promise<TokenContext> => {
    const network = networkOf(req);
    throttle.check('anonymous', network);
    try {
      return await authenticateToken(deps, req.headers.authorization, right);
    } catch (error) {
      if (error instanceof Refused && error.code === 'token_refused') throttle.count('anonymous', network);
      throw error;
    }
  };
  const route = (method: 'get' | 'post' | 'put', path: string, right: TokenRight | null, handler: Handler) =>
    router[method](path, (req, res, next) => {
      authenticate(req, right)
        .then((auth) => handler(req, auth, res))
        .then((body) => res.json(body), next);
    });

  route('get', '/me', null, async (_req, { member, token }) => {
    const [team, projects] = await Promise.all([deps.store.get<TeamDoc>(C.teams, member.teamId), teamProjects(deps, member.teamId)]);
    return {
      member: { id: member.id, firstName: member.firstName, lastName: member.lastName, role: member.role },
      team: { id: member.teamId, name: team?.name ?? '', gitlabUrl: team?.gitlabUrl ?? null, jiraUrl: team?.jiraUrl ?? null, aiReviewerUsername: team?.aiReviewerUsername ?? null },
      projects: projects.filter((p) => p.archivedAt === null).map((p) => ({ id: p.id, gitlabPath: p.gitlabPath })),
      rights: token.rights,
    } satisfies Schemas['Me'];
  });

  // An admin's token sets the addresses; a member's is stored as a proposal (UC-01 A3, UC-23 rules).
  route('put', '/team/addresses', 'sync', async (req, { member }) => setAddresses(deps, member, parseBody('AddressesInput', req.body)));

  route('post', '/projects', 'sync', async (req, { member }) => addProject(deps, member, parseBody('ProjectInput', req.body)));

  route('post', '/observations', 'sync', async (req, { member, token }) => {
    const batch = parseBody('ObservationBatch', req.body);
    // The token decides the member and the team. Nothing in the body can name another sender.
    return receiveObservations(deps, { member, tokenId: token.id, source: 'extension' }, { ...batch, observations: batch.observations as MrObservation[] });
  });

  route('get', '/fresh-looks', 'sync', async (_req, { member }) => ({ freshLooks: await freshLooksFor(deps, member) }));

  route('post', '/reader-reports', 'sync', async (req, { member }) => {
    await reportReaderOutOfDate(deps, member, parseBody('ReaderReport', req.body));
    return { ok: true };
  });

  route('get', '/merge-requests', 'read', async (req, { member }) => {
    const url = typeof req.query.url === 'string' ? req.query.url : '';
    const [mr] = await deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', member.teamId], ['webUrl', '==', url]]);
    if (!mr || mr.state === null) throw new Refused(404, 'not_found', 'Balto does not know this merge request.');
    const [members, projects, agreements] = await Promise.all([teamMembers(deps, member.teamId), teamProjects(deps, member.teamId), publishedAgreements(deps, member.teamId)]);
    const calendar = await loadCalendar(deps, member.teamId, members);
    return mrDetail(mr, { now: deps.now(), members, projects, hours: hoursLookup(calendar), agreements, viewerId: member.id }, planOnCard(mr, await loadPlanData(deps, member.teamId), member.id));
  });

  // UC-22 A13: another application makes or changes a plan with the lead's token. People are
  // named by GitLab username; the token decides who the lead is.
  route('put', '/review-plans', 'sync', async (req, { member }) => {
    const body = parseBody('PublicReviewPlanInput', req.body);
    const [members, projects] = await Promise.all([teamMembers(deps, member.teamId), teamProjects(deps, member.teamId)]);
    const project = projects.find((p) => p.archivedAt === null && p.gitlabPath.toLowerCase() === body.projectPath.trim().toLowerCase());
    if (!project) throw new Refused(400, 'unknown_project', 'Balto does not track this project for your team.', { field: 'projectPath' });
    const people = body.people.map((username) => {
      const found = members.find((m) => m.status === 'active' && m.gitlabUsername?.toLowerCase() === username.trim().replace(/^@/, '').toLowerCase());
      if (!found) throw new Refused(400, 'unknown_member', `No member of your team has the GitLab username ${username}.`, { field: 'people' });
      return { memberId: found.id };
    });
    let mergeRequestId: string | null = null;
    if (body.mergeRequestUrl) {
      const [mr] = await deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', member.teamId], ['webUrl', '==', body.mergeRequestUrl]]);
      if (!mr) throw new Refused(400, 'unknown_merge_request', 'Balto does not know this merge request.', { field: 'mergeRequestUrl' });
      mergeRequestId = mr.id;
    }
    const change = { mode: body.mode, everyPartnerReviews: body.everyPartnerReviews ?? false, people };
    const saved = await createPlan(deps, member, { ...change, projectId: project.id, jiraKey: body.jiraKey ?? null, title: body.title ?? null, mergeRequestId });
    // The ticket already has a plan (E2): the same call changes it, when this member may.
    if (!saved.created) await changePlan(deps, member, saved.id, change);
    // A plan may make an MR that found nobody nameable, and one that still waits is named now (UC-25 step 5).
    await retryNaming(deps, member.teamId);
    await nameChosenNow(deps, member.teamId);
    const data = await loadPlanData(deps, member.teamId);
    const plan = data.plans.find((p) => p.id === saved.id);
    if (!plan) throw new Refused(404, 'not_found', 'You do not have access to this.');
    return { created: saved.created, plan: planView(plan, data, member) } satisfies Schemas['PublicReviewPlanSaved'];
  });

  // UC-25: what the panel on the MR's GitLab page shows to this member. The rules are in core; this puts their answers together.
  const panelOf = async (member: Stored<MemberDoc>, mr: Stored<MergeRequestDoc>): Promise<Schemas['PanelView']> => {
    const data = await loadPlanData(deps, member.teamId);
    const viewer = data.members.find((m) => m.id === member.id) ?? member;
    const card = planOnCard(mr, data, member.id);
    const holds = mr.open && mr.state === 'waiting_for_review' && mr.holder?.kind === 'reviewers' && mr.holder.people.some((p) => p.memberId === member.id);
    const toSet = reviewerToSetInGitLab(mr, member.id);
    const current = mr.timeline[mr.timeline.length - 1];
    return {
      mergeRequest: mrDetail(mr, { now: deps.now(), members: data.members, projects: data.projects, hours: hoursLookup(data.calendar), agreements: data.agreements, viewerId: member.id }, card),
      heldSince: mr.open && current ? current.startedAt : null,
      plan: panelPlan(mr, card.applied, data),
      planChoice: panelPlanChoice(mr, card.applied, data, viewer),
      reviewOptions: holds ? await reviewOptions(deps, member, mr.id) : null,
      setReviewer: toSet ? { username: toSet.username, firstName: data.members.find((m) => m.id === toSet.memberId)?.firstName ?? toSet.username } : null,
    };
  };
  const UNKNOWN_MR = new Refused(404, 'not_found', 'Balto does not know this merge request.');

  route('get', '/panel', 'read', async (req, { member }) => {
    const url = typeof req.query.url === 'string' ? req.query.url : '';
    const [mr] = await deps.store.query<MergeRequestDoc>(C.mergeRequests, [['teamId', '==', member.teamId], ['webUrl', '==', url]]);
    if (!mr || mr.state === null) throw UNKNOWN_MR;
    return panelOf(member, mr);
  });

  // UC-25 A4, UC-07, UC-10 step 3: the member's own actions, by the same rules as in the app.
  route('post', '/merge-requests/:id/actions', 'sync', async (req, { member }) => {
    const body = parseBody('PanelAction', req.body);
    const id = String(req.params.id);
    if (body.action === 'commit') {
      if (!body.choice) throw new Refused(400, 'choice_missing', 'Choose a time to commit to.', { field: 'choice' });
      await commitTo(deps, member, id, body.choice);
    } else if (body.action === 'hand_off') {
      await handOff(deps, member, id, { to: body.to ?? null, reason: body.reason ?? null });
      await retryNaming(deps, member.teamId); // UC-07 E1: an MR returned to "Needs reviewer" is tried at the next run
    } else {
      await handBack(deps, member, id, null);
    }
    const mr = await deps.store.get<MergeRequestDoc>(C.mergeRequests, id);
    // The same answer whether the MR does not exist or belongs to another team.
    if (!mr || mr.teamId !== member.teamId || mr.state === null) throw UNKNOWN_MR;
    return panelOf(member, mr);
  });

  return router;
}
