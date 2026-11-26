import { describe, expect, it } from 'vitest';
import { C, type AuditDoc, type ReviewerAssignmentDoc } from '../../src/core/model';
import { CLIENT, createHarness, observation, user, type Agent } from '../support/harness';

// The harness starts on Monday 23 November 2026 at 09:00 UTC, 10:00 in Bern.
const utc = (day: string, time: string) => `2026-11-${day}T${time}:00.000Z`;

const AGREEMENT = {
  responseTargetMinutes: 240,
  escalationBufferMinutes: 120,
  dailyReminderCap: 3,
  sparringTicketLimit: 2,
  sparringHintLines: 400,
  openReviewLimit: 5,
  authorOpenMrLimit: null,
  digestTime: '09:00',
  preWeekendCheckTime: '14:00',
  projectResponseTargets: [],
};

async function publish(agent: Agent, values: Partial<typeof AGREEMENT> = {}) {
  await agent.put('/api/app/agreement/draft').set(CLIENT).send({ ...AGREEMENT, ...values }).expect(200);
  await agent.post('/api/app/agreement/publish').set(CLIENT).send().expect(200);
}

/** Teo, the author and admin, with Ana and Ben in the project and a published agreement. */
async function setup(options: { agreement?: Partial<typeof AGREEMENT> | false; ben?: boolean } = {}) {
  const h = await createHarness();
  const team = await h.teamWithProject();
  const teoId: string = (await team.agent.get('/api/app/session')).body.member.id;
  await team.agent.patch(`/api/app/members/${teoId}`).set(CLIENT).send({ gitlabUsername: 'teo' }).expect(200);
  const ana = await h.join(team.invite, 'ana@company.com', ['Ana', 'Member']);
  await ana.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ gitlabUsername: 'ana' }).expect(200);
  const ben = options.ben === false ? null : await h.join(team.invite, 'ben@company.com', ['Ben', 'Member']);
  if (ben) await ben.agent.patch(`/api/app/members/${ben.memberId}`).set(CLIENT).send({ gitlabUsername: 'ben' }).expect(200);
  if (options.agreement !== false) await publish(team.agent, options.agreement ?? {});

  let updated = Date.parse(utc('23', '08:00'));
  /** Sends one observation of an MR; every one is newer in GitLab than the one before. */
  const see = async (overrides: Parameters<typeof observation>[0] = {}): Promise<string> => {
    updated += 1000;
    const sent = await h.send(team.token.secret, [observation({ gitlabUpdatedAt: new Date(updated).toISOString(), ...overrides })]).expect(200);
    return sent.body.results[0].mergeRequestId as string;
  };
  const card = async (id: string, agent: Agent = team.agent) => (await agent.get(`/api/app/merge-requests/${id}`).expect(200)).body;
  const assignments = async (id: string) =>
    (await h.store.query<ReviewerAssignmentDoc>(C.reviewerAssignments, [['mergeRequestId', '==', id]])).sort((a, b) => (a.assignedAt < b.assignedAt ? -1 : 1));
  /** The worker runs every minute. */
  const minutes = async (count: number) => {
    for (let i = 0; i < count; i += 1) {
      h.advance(1);
      await h.runWorker();
    }
  };
  /** An MR on which the author set the reviewer in GitLab: it counts as a review assigned to that person. */
  const chosen = (iid: number, username: string, extra: Parameters<typeof observation>[0] = {}) =>
    see({ iid, reviewers: [{ user: user(username, username), state: 'unreviewed' }], ...extra });
  return { h, team, teoId, ana, ben: ben as NonNullable<typeof ben>, see, card, assignments, minutes, chosen };
}

describe('UC-05 Name the reviewer according to the review plan', () => {
  it('UC-05 main flow: after 5 minutes without a named reviewer, the next developer is named and the assignment is recorded with its cause', async () => {
    const { h, team, ana, ben, see, card, assignments, minutes, chosen } = await setup();
    await chosen(1, 'ben'); // Ben already has a review assigned today, so Ana is next
    const id = await see({ iid: 7 });
    expect((await card(id)).summary).toMatchObject({ state: 'needs_reviewer', holder: { kind: 'nobody' }, reviewerReason: null });

    await minutes(5);
    const named = await card(id);
    expect(named.summary).toMatchObject({ state: 'waiting_for_review', holder: { kind: 'reviewers', names: ['Ana Member'], memberIds: [ana.memberId] } });
    // The pick is explained to everyone, and to the reviewer in the second person (R3, reason line).
    expect(named.summary.reviewerReason).toBe('Ana: 0 reviews today, 0 this week');
    expect((await card(id, ana.agent)).summary.reviewerReason).toBe('You are next.');
    expect(named.timeline.map((i: { state: string }) => i.state)).toEqual(['needs_reviewer', 'waiting_for_review']);

    expect(await assignments(id)).toMatchObject([{ teamId: team.teamId, memberId: ana.memberId, route: 'anyone', cause: 'auto_assigned', assignedAt: utc('23', '09:05') }]);
    const audit = (await h.store.query<AuditDoc>(C.audit, [['teamId', '==', team.teamId]])).filter((a) => a.action === 'reviewer_named' && a.target === `mr:${id}`);
    expect(audit).toMatchObject([{ cause: 'auto_assigned', detail: { memberId: ana.memberId, route: 'anyone', assignedToday: 0 } }]);
    expect(ben.memberId).not.toBe(ana.memberId);
  });

  it('UC-05 main flow: no reviewer is named before the 5-minute grace period, and none later than 10 minutes after "ready"', async () => {
    const { see, card, minutes } = await setup();
    const id = await see({ iid: 7 });
    await minutes(4);
    expect((await card(id)).summary.state).toBe('needs_reviewer');
    await minutes(1);
    expect((await card(id)).summary.state).toBe('waiting_for_review');

    // A draft marked ready: the grace period runs from the moment it became ready.
    const draft = await see({ iid: 8, draft: true });
    await minutes(10);
    expect((await card(draft)).summary.state).toBe('draft');
    await see({ iid: 8, draft: false });
    await minutes(4);
    expect((await card(draft)).summary.state).toBe('needs_reviewer');
    await minutes(6);
    expect((await card(draft)).summary.state).toBe('waiting_for_review');
  });

  it('UC-05 main flow: the worker running twice names one reviewer once', async () => {
    const { h, team, see, assignments, minutes } = await setup();
    const id = await see({ iid: 7 });
    await minutes(5);
    await h.runWorker();
    await h.runWorker();
    expect(await assignments(id)).toHaveLength(1);
    const audit = (await h.store.query<AuditDoc>(C.audit, [['teamId', '==', team.teamId]])).filter((a) => a.action === 'reviewer_named');
    expect(audit).toHaveLength(1);
  });

  it('UC-05 precondition: without a published working agreement Balto names nobody; it does once one is published', async () => {
    const { team, see, card, minutes } = await setup({ agreement: false });
    const id = await see({ iid: 7 });
    await minutes(10);
    expect((await card(id)).summary).toMatchObject({ state: 'needs_reviewer', nobodyEligible: null });
    await publish(team.agent);
    await minutes(1);
    expect((await card(id)).summary.state).toBe('waiting_for_review');
  });

  it('UC-05 A1: a reviewer the author chose in GitLab is not overridden, and is recorded as the author\'s choice', async () => {
    const { ben, see, card, assignments, minutes, chosen } = await setup();
    const id = await chosen(7, 'ben');
    await minutes(10);
    const mr = await card(id);
    expect(mr.summary).toMatchObject({ state: 'waiting_for_review', holder: { memberIds: [ben.memberId] }, reviewerReason: 'Ben was set as reviewer in GitLab.' });
    expect((await card(id, ben.agent)).summary.reviewerReason).toBe('You were set as reviewer in GitLab.');
    expect(await assignments(id)).toMatchObject([{ memberId: ben.memberId, route: 'chosen_by_author', cause: 'author_chose' }]);

    // Chosen within the grace period: Balto names nobody else.
    const late = await see({ iid: 8 });
    await minutes(3);
    await chosen(8, 'ben');
    await minutes(10);
    expect(await assignments(late)).toMatchObject([{ memberId: ben.memberId, route: 'chosen_by_author' }]);
  });

  it('UC-05 A4: among people with the same load, one who is working now is picked over one who starts later', async () => {
    const { h, ana, ben, see, card, minutes, chosen } = await setup();
    // Ben was assigned a review two weeks ago and Ana never, so by the order alone Ana would be next.
    h.setNow(utc('09', '09:00'));
    await chosen(1, 'ben', { state: 'merged' });
    h.setNow(utc('23', '09:00'));
    const afternoons = { from: '13:00', to: '17:00' };
    await ana.agent.put('/api/app/calendar/me/schedule').set(CLIENT).send({ pattern: { mon: afternoons, tue: afternoons, wed: afternoons, thu: afternoons, fri: afternoons }, reviewWindows: [] }).expect(200);
    const id = await see({ iid: 7 });
    await minutes(5);
    expect((await card(id)).summary.holder.memberIds).toEqual([ben.memberId]);
  });

  it('UC-05 A5: assignment waits while the automated checks are running or not answered', async () => {
    const { see, card, assignments, minutes } = await setup();
    const id = await see({ iid: 7, pipeline: 'running' });
    await minutes(10);
    expect((await card(id)).summary.state).toBe('automated_checks');
    await see({ iid: 7, pipeline: 'failed' });
    await minutes(10);
    expect((await card(id)).summary).toMatchObject({ state: 'with_author', holder: { kind: 'author' } });
    expect(await assignments(id)).toEqual([]);

    await see({ iid: 7, pipeline: 'success' });
    await minutes(4);
    expect((await card(id)).summary.state).toBe('needs_reviewer');
    await minutes(1);
    expect((await card(id)).summary.state).toBe('waiting_for_review');
  });

  it('UC-05 A10: someone whose time off starts before they could use the response target is not picked', async () => {
    const { ana, ben, see, card, minutes, chosen } = await setup();
    await chosen(1, 'ben'); // Ana has the lower load and would be next
    // Ana leaves at 13:00 Bern: three working hours from now, less than the target of four.
    await ana.agent.post('/api/app/calendar/time-off').set(CLIENT).send({ startDate: '2026-11-23', endDate: '2026-11-24', startTime: '13:00' }).expect(200);
    const id = await see({ iid: 7 });
    await minutes(5);
    expect((await card(id)).summary.holder.memberIds).toEqual([ben.memberId]);
  });

  it('UC-05 step 3: someone on time off, At capacity, at the limit of open reviews or not in the project is not picked', async () => {
    const { h, team, teoId, ana, ben, see, card, minutes, chosen } = await setup({ agreement: { openReviewLimit: 1 } });
    await chosen(1, 'ben', { state: 'merged' }); // Ana has the lower load and would be next every time
    const next = async (iid: number) => {
      const id = await see({ iid });
      await minutes(5);
      const holder = (await card(id)).summary.holder;
      await see({ iid, state: 'merged' }); // so that it is no open review of the next one picked
      return holder.memberIds as string[];
    };

    await ana.agent.put('/api/app/calendar/capacity').set(CLIENT).send({ atCapacity: true }).expect(200);
    expect(await next(10)).toEqual([ben.memberId]);
    await ana.agent.put('/api/app/calendar/capacity').set(CLIENT).send({ atCapacity: false }).expect(200);

    // Reviews assigned are counted, so from here Ben has two today and Ana none.
    await ana.agent.post('/api/app/calendar/away').set(CLIENT).send({ until: '2026-11-23' }).expect(200);
    expect(await next(11)).toEqual([ben.memberId]);
    await ana.agent.post('/api/app/calendar/back').set(CLIENT).send().expect(200);

    await chosen(2, 'ana'); // one open review: Ana is at the limit of 1
    expect(await next(12)).toEqual([ben.memberId]);
    await see({ iid: 2, state: 'merged' });

    await team.agent.patch(`/api/app/projects/${team.projectId}`).set(CLIENT).send({ memberIds: [teoId, ben.memberId] }).expect(200);
    expect(await next(13)).toEqual([ben.memberId]);
    expect(h.now().toISOString() > utc('23', '09:00')).toBe(true);
  });

  it('UC-05 E1: with nobody eligible the MR stays in "Needs reviewer" and says who is back first and when', async () => {
    const { h, team, ana, see, card, minutes } = await setup({ ben: false });
    await ana.agent.post('/api/app/calendar/away').set(CLIENT).send({ until: '2026-11-24' }).expect(200);
    const id = await see({ iid: 7 });
    await minutes(5);
    const waiting = (await card(id)).summary;
    expect(waiting).toMatchObject({ state: 'needs_reviewer', holder: { kind: 'nobody' }, nobodyEligible: { backFirstName: 'Ana', backAt: utc('25', '08:00') } });
    // The admin sees it under Attention.
    const attention = (await team.agent.get('/api/app/attention').expect(200)).body;
    expect(attention.nobodyEligible).toMatchObject([{ id, nobodyEligible: { backFirstName: 'Ana' } }]);

    // Once Ana is back, she is named without anyone asking.
    h.setNow(utc('25', '07:59'));
    await h.runWorker();
    expect((await card(id)).summary.state).toBe('needs_reviewer');
    await minutes(1);
    expect((await card(id)).summary).toMatchObject({ state: 'waiting_for_review', holder: { memberIds: [ana.memberId] }, nobodyEligible: null });
  });

  it('UC-05 E1: a member who comes back early is named at the next run', async () => {
    const { ana, see, card, minutes } = await setup({ ben: false });
    await ana.agent.post('/api/app/calendar/away').set(CLIENT).send({ until: '2026-11-24' }).expect(200);
    const id = await see({ iid: 7 });
    await minutes(5);
    expect((await card(id)).summary.state).toBe('needs_reviewer');
    await ana.agent.post('/api/app/calendar/back').set(CLIENT).send().expect(200);
    await minutes(1);
    expect((await card(id)).summary.holder.memberIds).toEqual([ana.memberId]);
  });

  it('UC-05 E1: with nobody away and nobody eligible, nobody is named as back first', async () => {
    const { ana, see, card, minutes } = await setup({ ben: false });
    await ana.agent.put('/api/app/calendar/capacity').set(CLIENT).send({ atCapacity: true }).expect(200);
    const id = await see({ iid: 7 });
    await minutes(5);
    expect((await card(id)).summary).toMatchObject({ state: 'needs_reviewer', nobodyEligible: { backFirstName: null, backAt: null } });
  });

  it('UC-05 E2: when GitLab later shows a different reviewer, Balto follows GitLab', async () => {
    const { h, ana, ben, card, assignments, minutes, chosen, see } = await setup();
    await chosen(1, 'ben');
    const id = await see({ iid: 7 });
    await minutes(5);
    expect((await card(id)).summary.holder.memberIds).toEqual([ana.memberId]);

    // A minute later: two assignments in the same instant have no order, and each store lists them its own way.
    h.advance(1);
    await chosen(7, 'ben');
    const mr = await card(id);
    expect(mr.summary).toMatchObject({ state: 'waiting_for_review', holder: { memberIds: [ben.memberId] }, reviewerReason: 'Ben was set as reviewer in GitLab.' });
    expect(await assignments(id)).toMatchObject([
      { memberId: ana.memberId, route: 'anyone', cause: 'auto_assigned' },
      { memberId: ben.memberId, route: 'chosen_by_author', cause: 'author_chose' },
    ]);
  });

  it('UC-05 E2: the reviewer Balto named, once set in GitLab too, is not counted as a second assignment', async () => {
    const { ana, card, assignments, minutes, chosen, see } = await setup();
    await chosen(1, 'ben');
    const id = await see({ iid: 7 });
    await minutes(5);
    await chosen(7, 'ana'); // UC-25: "Set as reviewer in GitLab"
    expect(await assignments(id)).toMatchObject([{ memberId: ana.memberId, route: 'anyone' }]);
    expect((await card(id)).summary.reviewerReason).toBe('Ana: 0 reviews today, 0 this week');
  });

  it('UC-05 E4: a member whose GitLab username is not known is not picked, and the admin is told', async () => {
    const { h, team, ana, see, card, minutes } = await setup({ ben: false });
    const cleo = await h.join(team.invite, 'cleo@company.com', ['Cleo', 'Member']);
    await see({ iid: 1, reviewers: [{ user: user('ana', 'ana'), state: 'unreviewed' }] }); // Cleo has the lower load
    const id = await see({ iid: 7 });
    await minutes(5);
    expect((await card(id)).summary.holder.memberIds).toEqual([ana.memberId]);
    const attention = (await team.agent.get('/api/app/attention').expect(200)).body;
    expect(attention.memberProblems).toContainEqual(expect.objectContaining({ memberId: cleo.memberId, problems: expect.arrayContaining(['gitlab_user_unknown']) }));
  });

  it('UC-05 notes: reviews assigned are counted, not reviews finished, and the card explains the pick', async () => {
    const { ana, ben, see, card, minutes, chosen } = await setup();
    // Ana reviewed and the MR merged: it still counts as a review assigned to her today.
    await chosen(1, 'ana', { state: 'merged', approvedBy: [user('ana', 'ana')], approvalsStillRequired: 0 });
    const second = await see({ iid: 7 });
    await minutes(5);
    expect((await card(second)).summary).toMatchObject({ holder: { memberIds: [ben.memberId] }, reviewerReason: 'Ben: 0 reviews today, 0 this week' });

    // Both have one today and one in the last five working days: Ana was assigned longest ago.
    const third = await see({ iid: 8 });
    await minutes(5);
    expect((await card(third)).summary).toMatchObject({ holder: { memberIds: [ana.memberId] }, reviewerReason: 'Ana: 1 review today, 1 this week' });
  });

  it('UC-05 access: another team never sees the pick or its reason', async () => {
    const { h, see, minutes } = await setup();
    const id = await see({ iid: 7 });
    await minutes(5);
    const other = await h.createTeam({ email: 'eve@other.com', name: 'Other', domains: ['other.com'] });
    await other.agent.get(`/api/app/merge-requests/${id}`).expect(404);
  });
});
