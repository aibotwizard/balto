import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { C, type AuditDoc, type ReviewerAssignmentDoc } from '../../src/core/model';
import { CLIENT, GITLAB, createHarness, observation, user, type Agent } from '../support/harness';

// The harness starts on Monday 23 November 2026 at 09:00 UTC, 10:00 in Bern. Everyone works 09:00 to 17:00 in Bern.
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

type Row = { id: string; reference: string; responseMinutesLeft: number | null; allowedActions: string[]; reviewStartedBy: string[]; checking: boolean };
type Queue = { waiting: Row[]; needsReviewer: Row[]; pastTarget: Row[] };

/** Teo, the author and admin, with Ana and Ben in the project and a published agreement. */
async function setup() {
  const h = await createHarness();
  const team = await h.teamWithProject();
  const teoId: string = (await team.agent.get('/api/app/session')).body.member.id;
  await team.agent.patch(`/api/app/members/${teoId}`).set(CLIENT).send({ gitlabUsername: 'teo' }).expect(200);
  const ana = await h.join(team.invite, 'ana@company.com', ['Ana', 'Member']);
  await ana.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ gitlabUsername: 'ana' }).expect(200);
  const ben = await h.join(team.invite, 'ben@company.com', ['Ben', 'Member']);
  await ben.agent.patch(`/api/app/members/${ben.memberId}`).set(CLIENT).send({ gitlabUsername: 'ben' }).expect(200);
  await team.agent.put('/api/app/agreement/draft').set(CLIENT).send(AGREEMENT).expect(200);
  await team.agent.post('/api/app/agreement/publish').set(CLIENT).send().expect(200);

  let updated = Date.parse('2026-11-23T08:00:00.000Z');
  /** Sends one observation of an MR; every one is newer in GitLab than the one before. */
  const see = async (overrides: Parameters<typeof observation>[0] = {}): Promise<string> => {
    updated += 1000;
    const sent = await h.send(team.token.secret, [observation({ gitlabUpdatedAt: new Date(updated).toISOString(), ...overrides })]).expect(200);
    return sent.body.results[0].mergeRequestId as string;
  };
  /** An MR on which the author set the reviewer in GitLab. */
  const chosen = (iid: number, username: string, state: 'unreviewed' | 'review_started' | 'reviewed' = 'unreviewed', extra: Parameters<typeof observation>[0] = {}) =>
    see({ iid, reviewers: [{ user: user(username, username), state }], ...extra });
  const card = async (id: string, agent: Agent = team.agent) => (await agent.get(`/api/app/merge-requests/${id}`).expect(200)).body;
  const queue = async (agent: Agent): Promise<Queue> => (await agent.get('/api/app/queue').expect(200)).body;
  const take = (agent: Agent, id: string) => agent.post(`/api/app/merge-requests/${id}/take`).set(CLIENT).send();
  const freshLook = (agent: Agent, id: string) => agent.post(`/api/app/merge-requests/${id}/fresh-look`).set(CLIENT).send();
  const ids = (rows: Row[]) => rows.map((r) => r.id);
  return { h, team, teoId, ana, ben, see, chosen, card, queue, take, freshLook, ids };
}

describe('UC-06 Work the review queue', () => {
  it('UC-06 main flow: the queue lists the MRs that wait for the member, least time left on the response target first', async () => {
    const { h, team, ana, ben, chosen, queue, ids } = await setup();
    const first = await chosen(1, 'ana');
    h.advance(60);
    const second = await chosen(2, 'ana');
    h.advance(30);
    const third = await chosen(3, 'ana');
    await chosen(4, 'ben');

    const mine = await queue(ana.agent);
    expect(ids(mine.waiting)).toEqual([first, second, third]);
    expect(mine.waiting.map((r) => r.responseMinutesLeft)).toEqual([150, 210, 240]);
    // The allowed actions come from the API: the reviewer reviews in GitLab, and can say so afterwards.
    for (const row of mine.waiting) expect(row.allowedActions).toEqual(expect.arrayContaining(['review_in_gitlab', 'i_reviewed_it']));
    expect(mine.waiting[0]?.allowedActions).not.toContain('take');
    expect(mine.pastTarget).toEqual([]);

    expect((await queue(ben.agent)).waiting.map((r) => r.reference)).toEqual(['!4']);
    expect((await queue(team.agent)).waiting).toEqual([]);
  });

  it('UC-06 A2: comments without approval count as a response, and the MR passes to the author', async () => {
    const { h, ana, see, chosen, card, queue } = await setup();
    const id = await chosen(7, 'ana');
    h.advance(30);
    await see({ iid: 7, reviewers: [{ user: user('ana', 'ana'), state: 'reviewed' }], activity: [{ kind: 'review_submitted', actor: user('ana', 'ana'), at: h.now().toISOString() }] });
    const after = await card(id);
    expect(after.summary).toMatchObject({ state: 'with_author', holder: { kind: 'author', names: ['Teo Admin'] }, responseMinutesLeft: null });
    expect((await queue(ana.agent)).waiting).toEqual([]);
  });

  it('UC-06 A3: a review started but not submitted stays with the reviewer, is no response, and the author sees who started', async () => {
    const { h, ana, chosen, card, queue } = await setup();
    const id = await chosen(7, 'ana');
    h.advance(30);
    await chosen(7, 'ana', 'review_started');
    const mine = await queue(ana.agent);
    expect(mine.waiting).toMatchObject([{ id, reviewStartedBy: ['Ana'], responseMinutesLeft: 210 }]);
    expect((await card(id)).summary).toMatchObject({ state: 'waiting_for_review', holder: { kind: 'reviewers', memberIds: [ana.memberId] }, reviewStartedBy: ['Ana'] });
  });

  it('UC-06 A4: with an empty queue the member sees the MRs that need a reviewer, and "Take it" names them at once', async () => {
    const { h, team, ana, ben, see, card, queue, take, ids } = await setup();
    const id = await see({ iid: 7 });
    h.advance(2); // inside the grace period: nobody is named yet

    const before = await queue(ben.agent);
    expect(before.waiting).toEqual([]);
    expect(ids(before.needsReviewer)).toEqual([id]);
    expect(before.needsReviewer[0]?.allowedActions).toContain('take');
    // The author sees it there too, and cannot take their own MR.
    const authors = await queue(team.agent);
    expect(ids(authors.needsReviewer)).toEqual([id]);
    expect(authors.needsReviewer[0]?.allowedActions).not.toContain('take');
    await take(team.agent, id).expect(409).expect((r) => expect(r.body.error).toBe('own_merge_request'));

    const taken = await take(ben.agent, id).expect(200);
    expect(taken.body.summary).toMatchObject({ state: 'waiting_for_review', holder: { kind: 'reviewers', names: ['Ben Member'], memberIds: [ben.memberId] }, reviewerReason: 'You took it.' });
    expect((await card(id, ana.agent)).summary.reviewerReason).toBe('Ben took it.');
    expect(ids((await queue(ben.agent)).waiting)).toEqual([id]);
    expect((await queue(ana.agent)).needsReviewer).toEqual([]);

    // Recorded like every assignment, with its cause, and counted as a review assigned.
    const assignments = await h.store.query<ReviewerAssignmentDoc>(C.reviewerAssignments, [['mergeRequestId', '==', id]]);
    expect(assignments).toMatchObject([{ memberId: ben.memberId, cause: 'taken', assignedAt: h.now().toISOString() }]);
    const audit = (await h.store.query<AuditDoc>(C.audit, [['teamId', '==', team.teamId]])).filter((a) => a.action === 'reviewer_named' && a.target === `mr:${id}`);
    expect(audit).toMatchObject([{ cause: 'taken', detail: { memberId: ben.memberId } }]);

    // The worker finds nothing left to name.
    h.advance(5);
    await h.runWorker();
    expect((await card(id)).summary.holder.memberIds).toEqual([ben.memberId]);
    expect(await h.store.query<ReviewerAssignmentDoc>(C.reviewerAssignments, [['mergeRequestId', '==', id]])).toHaveLength(1);
  });

  it('UC-06 A5: "Take it" is offered only after the reviewer missed the response target', async () => {
    const { h, team, ana, ben, chosen, card, queue, take, ids } = await setup();
    const id = await chosen(7, 'ana');
    h.advance(239);
    expect((await card(id, ben.agent)).summary.allowedActions).not.toContain('take');
    expect((await queue(ben.agent)).pastTarget).toEqual([]);
    const early = await take(ben.agent, id).expect(409);
    expect(early.body).toMatchObject({ error: 'target_not_missed', message: 'Ana has 1 min left on the response target. You can take it after that.' });
    expect((await card(id)).summary.holder.memberIds).toEqual([ana.memberId]);

    h.advance(2);
    // Past target in the team: everyone but the reviewer sees it there, with its holder.
    const bens = await queue(ben.agent);
    expect(ids(bens.pastTarget)).toEqual([id]);
    expect(bens.pastTarget[0]?.allowedActions).toContain('take');
    const anas = await queue(ana.agent);
    expect(ids(anas.waiting)).toEqual([id]);
    expect(anas.waiting[0]?.responseMinutesLeft).toBe(-1);
    expect(anas.pastTarget).toEqual([]);
    expect((await queue(team.agent)).pastTarget[0]?.allowedActions).not.toContain('take');

    // Balto records the new reviewer, although GitLab still shows the earlier one.
    const taken = await take(ben.agent, id).expect(200);
    expect(taken.body.summary).toMatchObject({ state: 'waiting_for_review', holder: { kind: 'reviewers', memberIds: [ben.memberId] }, responseMinutesLeft: 240 });
    expect(taken.body.timeline.slice(-2).map((i: { holderLabel: string }) => i.holderLabel)).toEqual(['ana', 'Ben Member']) // Ana as GitLab named her on this MR;
    await chosen(7, 'ana'); // the next look at GitLab shows the same reviewer field
    expect((await card(id)).summary.holder.memberIds).toEqual([ben.memberId]);
    expect((await queue(ana.agent)).waiting).toEqual([]);
    const audit = (await h.store.query<AuditDoc>(C.audit, [['teamId', '==', team.teamId]])).filter((a) => a.cause === 'taken');
    expect(audit).toMatchObject([{ target: `mr:${id}`, detail: { memberId: ben.memberId, previous: [ana.memberId] } }]);

    // Ben holds it now and has a fresh response clock: nobody can take it from him yet, and he cannot take it twice.
    await take(ana.agent, id).expect(409).expect((r) => expect(r.body.error).toBe('target_not_missed'));
    await take(ben.agent, id).expect(409).expect((r) => expect(r.body.error).toBe('already_reviewer'));
  });

  it('UC-06 A5: a member who is away, or not allocated to the project, is not offered "Take it" and is refused', async () => {
    const { h, team, ben, see, card, take } = await setup();
    const id = await see({ iid: 7 });
    await ben.agent.post('/api/app/calendar/away').set(CLIENT).send({ until: '2026-11-24' }).expect(200);
    expect((await card(id, ben.agent)).summary.allowedActions).not.toContain('take');
    await take(ben.agent, id).expect(409).expect((r) => expect(r.body.error).toBe('away'));
    await ben.agent.post('/api/app/calendar/back').set(CLIENT).send().expect(200);
    expect((await card(id, ben.agent)).summary.allowedActions).toContain('take');

    await team.agent.patch(`/api/app/members/${ben.memberId}`).set(CLIENT).send({ projectIds: [] }).expect(200);
    expect((await card(id, ben.agent)).summary.allowedActions).not.toContain('take');
    await take(ben.agent, id).expect(409).expect((r) => expect(r.body.error).toBe('not_in_project'));
    void h;
  });

  it('UC-06 A5: an MR of another team cannot be taken, and is in no queue of this team', async () => {
    const { h, see, take } = await setup();
    const id = await see({ iid: 7 });
    const other = await h.createTeam({ email: 'eve@other.com', domains: ['other.com'] });
    await take(other.agent, id).expect(404);
    await other.agent.post(`/api/app/merge-requests/${id}/fresh-look`).set(CLIENT).send().expect(404);
    const theirs = (await other.agent.get('/api/app/queue').expect(200)).body as Queue;
    expect([...theirs.waiting, ...theirs.needsReviewer, ...theirs.pastTarget]).toEqual([]);
  });

  it('UC-06 E2: the card says when the MR last changed in GitLab, so an open card can tell it was updated', async () => {
    const { see, chosen, card } = await setup();
    const id = await chosen(7, 'ana');
    const before = (await card(id)).summary.gitlabUpdatedAt as string;
    await see({ iid: 7, reviewers: [{ user: user('ana', 'ana'), state: 'unreviewed' }], changedLines: 180 });
    const after = (await card(id)).summary.gitlabUpdatedAt as string;
    expect(Date.parse(after)).toBeGreaterThan(Date.parse(before));
  });

  it('UC-06 E3: "I reviewed it" asks the extensions for a fresh look, and the MR reads "Checking" until a browser confirms or two minutes pass', async () => {
    const { h, team, ana, ben, see, chosen, card, freshLook } = await setup();
    const id = await chosen(7, 'ana');
    // Someone who does not hold the MR is offered nothing while Balto's picture is current.
    expect((await card(id, ben.agent)).summary.allowedActions).not.toEqual(expect.arrayContaining(['i_reviewed_it']));
    expect((await card(id, ben.agent)).summary.allowedActions).not.toContain('check_now');
    await freshLook(ben.agent, id).expect(409).expect((r) => expect(r.body.error).toBe('not_allowed'));

    const asked = await freshLook(ana.agent, id).expect(200);
    expect(asked.body.summary).toMatchObject({ checking: true, state: 'waiting_for_review' });
    const wanted = await request(h.app).get('/api/v1/fresh-looks').set('Authorization', `Bearer ${team.token.secret}`).expect(200);
    expect(wanted.body.freshLooks).toEqual([{ webUrl: `${GITLAB}/payments/api/-/merge_requests/7`, projectPath: 'payments/api', iid: 7, reason: 'member_asked' }]);

    // Nothing was recorded: the review is known only when a browser sees it.
    h.advance(3);
    expect((await card(id, ana.agent)).summary).toMatchObject({ checking: false, state: 'waiting_for_review' });

    await freshLook(ana.agent, id).expect(200);
    await see({ iid: 7, reviewers: [{ user: user('ana', 'ana'), state: 'reviewed' }], activity: [{ kind: 'review_submitted', actor: user('ana', 'ana'), at: h.now().toISOString() }], trigger: 'fresh_look' });
    expect((await card(id, ana.agent)).summary).toMatchObject({ checking: false, state: 'with_author' });
  });

  it('UC-06 E3, UC-26: an MR entered by hand is read by no browser, so it never reads "Checking" and offers no fresh look', async () => {
    const { h, team, card, freshLook } = await setup();
    const added = await team.agent.post('/api/app/merge-requests').set(CLIENT).send({ url: `${GITLAB}/payments/api/-/merge_requests/12`, title: 'Retry failed payouts' }).expect(200);
    const id = added.body.mergeRequest.summary.id as string;
    expect(added.body.mergeRequest.summary).toMatchObject({ checking: false, enteredByHand: 'Teo Admin' });
    h.advance(31);
    const later = (await card(id)).summary;
    expect(later).toMatchObject({ stale: true, checking: false });
    expect(later.allowedActions).not.toContain('check_now');
    await freshLook(team.agent, id).expect(409);
  });

  it('UC-04 E3: once an MR was last seen more than 30 minutes ago, any member can ask for a fresh look with "Check now"', async () => {
    const { h, ben, chosen, card, freshLook } = await setup();
    const id = await chosen(7, 'ana');
    h.advance(31);
    expect((await card(id, ben.agent)).summary).toMatchObject({ stale: true });
    expect((await card(id, ben.agent)).summary.allowedActions).toContain('check_now');
    expect((await freshLook(ben.agent, id).expect(200)).body.summary.checking).toBe(true);
  });
});
