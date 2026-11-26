import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { CLIENT, createHarness, GITLAB, observation, user, type Agent } from '../support/harness';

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

type Person = { agent: Agent; memberId: string; secret: string };
const url = (iid: number) => `${GITLAB}/payments/api/-/merge_requests/${iid}`;

/** Teo, the author and admin, with Ana, Ben and Mia in the project, each with a token as their extension holds it. */
async function setup() {
  const h = await createHarness();
  const team = await h.teamWithProject();
  const teoId: string = (await team.agent.get('/api/app/session')).body.member.id;
  await team.agent.patch(`/api/app/members/${teoId}`).set(CLIENT).send({ gitlabUsername: 'teo' }).expect(200);
  const join = async (first: string): Promise<Person> => {
    const username = first.toLowerCase();
    const person = await h.join(team.invite, `${username}@company.com`, [first, 'Member']);
    await person.agent.patch(`/api/app/members/${person.memberId}`).set(CLIENT).send({ gitlabUsername: username }).expect(200);
    return { ...person, secret: (await h.token(person.agent)).secret };
  };
  const ana = await join('Ana');
  const ben = await join('Ben');
  const mia = await join('Mia');
  await team.agent.put('/api/app/agreement/draft').set(CLIENT).send(AGREEMENT).expect(200);
  await team.agent.post('/api/app/agreement/publish').set(CLIENT).send().expect(200);
  const teo: Person = { agent: team.agent, memberId: teoId, secret: team.token.secret };

  let updated = Date.parse('2026-11-23T08:00:00.000Z');
  const see = async (overrides: Parameters<typeof observation>[0] = {}): Promise<string> => {
    updated += 1000;
    const sent = await h.send(team.token.secret, [observation({ gitlabUpdatedAt: new Date(updated).toISOString(), ...overrides })]).expect(200);
    return sent.body.results[0].mergeRequestId as string;
  };
  const withReviewer = (username: string) => ({ reviewers: [{ user: user(username, username), state: 'unreviewed' as const }] });
  const bearer = (person: Person) => ({ Authorization: `Bearer ${person.secret}` });
  /** What the panel on the MR's GitLab page gets. */
  const panel = (person: Person, iid = 7) => request(h.app).get('/api/v1/panel').query({ url: url(iid) }).set(bearer(person));
  const plan = (person: Person, body: Record<string, unknown>) => request(h.app).put('/api/v1/review-plans').set(bearer(person)).send({ projectPath: 'payments/api', ...body });
  const act = (person: Person, id: string, body: Record<string, unknown>) => request(h.app).post(`/api/v1/merge-requests/${id}/actions`).set(bearer(person)).send(body);
  /** The worker runs every minute. */
  const minutes = async (count: number) => {
    for (let i = 0; i < count; i += 1) {
      h.advance(1);
      await h.runWorker();
    }
  };
  return { h, team, teo, ana, ben, mia, see, withReviewer, panel, plan, act, minutes };
}

describe('UC-25 Choose the reviewer and start the review from the GitLab page', () => {
  it('UC-25 main flow: the author chooses on a draft, marks it ready, and the reviewer is named without the five-minute wait', async () => {
    const { teo, ana, ben, see, panel, plan, minutes } = await setup();
    await see({ draft: true });

    // Steps 1 and 2: the holder, no clock on a draft, and the question for the ticket.
    const draft = (await panel(teo).expect(200)).body;
    expect(draft.mergeRequest.summary).toMatchObject({ state: 'draft', holder: { kind: 'author' }, responseMinutesLeft: null, jiraKey: 'PAY-123' });
    expect(draft.planChoice).toMatchObject({ scope: 'ticket', jiraKey: 'PAY-123', projectPath: 'payments/api', prefilled: { mode: 'anyone', people: [] } });
    expect(draft.planChoice.candidates.map((c: { username: string }) => c.username).sort()).toEqual(['ana', 'ben', 'mia']);
    expect(draft.planChoice.candidates[0]).toMatchObject({ name: expect.any(String), proposed: true, atLimit: false, off: null });
    expect(draft).toMatchObject({ plan: null, reviewOptions: null, setReviewer: null });

    // Step 3: the choice goes to the API with the people chosen.
    await plan(teo, { jiraKey: 'PAY-123', mode: 'pool', people: ['ana', 'ben'] }).expect(200);
    expect((await panel(teo).expect(200)).body.plan).toMatchObject({ label: 'PAY-123', mode: 'pool', general: false, people: ['Ana', 'Ben'] });

    // Steps 4 to 6: "Mark as ready" is reported as what GitLab shows, and Balto names the reviewer at the worker's next run.
    await see({ draft: false });
    await minutes(1);
    const ready = (await panel(teo).expect(200)).body;
    expect(ready.mergeRequest.summary).toMatchObject({ state: 'waiting_for_review', holder: { kind: 'reviewers' }, responseMinutesLeft: 240 });
    // Ana and Ben have the same load, so either is the next developer of the pool.
    expect([ana.memberId, ben.memberId]).toContain(ready.mergeRequest.summary.holder.memberIds[0]);
    expect(ready.mergeRequest.summary.reviewerReason).toMatch(/^(Ana|Ben) is in the pool for PAY-123\.$/);
  });

  it('UC-25 main flow: without a review plan Balto still waits five minutes before it names a reviewer', async () => {
    const { teo, see, panel, minutes } = await setup();
    await see();
    await minutes(4);
    expect((await panel(teo).expect(200)).body.mergeRequest.summary.state).toBe('needs_reviewer');
    await minutes(1);
    expect((await panel(teo).expect(200)).body.mergeRequest.summary.state).toBe('waiting_for_review');
  });

  it('UC-25 main flow: a plan chosen while the MR already waits names the reviewer at once', async () => {
    const { teo, ben, mia, see, panel, plan, minutes } = await setup();
    await see();
    await minutes(1);
    await plan(teo, { jiraKey: 'PAY-123', mode: 'pool', people: ['ben', 'mia'] }).expect(200);
    await minutes(1);
    const holder = (await panel(teo).expect(200)).body.mergeRequest.summary.holder;
    expect(holder.kind).toBe('reviewers');
    expect([ben.memberId, mia.memberId]).toContain(holder.memberIds[0]);
  });

  it('UC-25 main flow step 2: the choice is prefilled with the author\'s general sparring partner', async () => {
    const { teo, ana, see, panel } = await setup();
    await teo.agent.put('/api/app/general-partner').set(CLIENT).send({ memberId: ana.memberId }).expect(200);
    await see({ draft: true });
    expect((await panel(teo).expect(200)).body.planChoice.prefilled).toEqual({ mode: 'sparring', people: ['ana'] });
  });

  it('UC-25 main flow step 7: the author is offered to set the named reviewer in GitLab until GitLab shows them', async () => {
    const { teo, ana, ben, see, withReviewer, panel, plan, minutes } = await setup();
    await plan(teo, { jiraKey: 'PAY-123', mode: 'sparring', people: ['ana'] }).expect(200);
    const planId = (await ana.agent.get('/api/app/review-plans').expect(200)).body.plans[0].id;
    await ana.agent.post(`/api/app/review-plans/${planId}/answer`).set(CLIENT).send({ accept: true }).expect(200);
    await see();
    await minutes(1);
    expect((await panel(teo).expect(200)).body.setReviewer).toEqual({ username: 'ana', firstName: 'Ana' });
    // Only the author sets it, as the author.
    expect((await panel(ana).expect(200)).body.setReviewer).toBeNull();
    expect((await panel(ben).expect(200)).body.setReviewer).toBeNull();
    // The extension set it and read the page again: the line disappears.
    await see(withReviewer('ana'));
    const after = (await panel(teo).expect(200)).body;
    expect(after.setReviewer).toBeNull();
    expect(after.mergeRequest.summary.holder.memberIds).toEqual([ana.memberId]);
  });

  it('UC-25 A1: the ticket already has a plan; the panel shows it and the author changes it for this MR only', async () => {
    const { teo, ana, ben, mia, see, panel, plan } = await setup();
    await plan(teo, { jiraKey: 'PAY-123', mode: 'sparring', people: ['ana'] }).expect(200);
    await see({ draft: true });
    const shown = (await panel(teo).expect(200)).body;
    expect(shown.plan).toMatchObject({ label: 'PAY-123', mode: 'sparring', people: ['Ana'] });
    expect(shown.planChoice).toMatchObject({ scope: 'merge_request', prefilled: { mode: 'sparring', people: ['ana'] } });

    await plan(teo, { mergeRequestUrl: url(7), mode: 'pool', people: ['ben', 'mia'] }).expect(200);
    expect((await panel(teo).expect(200)).body.plan).toMatchObject({ label: '!7', mode: 'pool', people: ['Ben', 'Mia'] });
    // The ticket's other MRs keep the ticket's plan.
    await see({ iid: 8, draft: true, sourceBranch: 'pay-123-part-2' });
    expect((await panel(teo, 8).expect(200)).body.plan).toMatchObject({ label: 'PAY-123', mode: 'sparring' });
    expect([ana.memberId, ben.memberId, mia.memberId]).toHaveLength(3);
  });

  it('UC-25 A2: an MR opened as ready starts the flow with its first observation', async () => {
    const { teo, ana, ben, see, panel, plan, minutes } = await setup();
    await plan(teo, { jiraKey: 'PAY-123', mode: 'pool', people: ['ana', 'ben'] }).expect(200);
    await see();
    await minutes(1);
    const holder = (await panel(teo).expect(200)).body.mergeRequest.summary.holder;
    expect(holder.kind).toBe('reviewers');
    expect([ana.memberId, ben.memberId]).toContain(holder.memberIds[0]);
  });

  it('UC-25 A3: back to draft stops the clocks', async () => {
    const { teo, see, withReviewer, panel } = await setup();
    await see(withReviewer('ana'));
    expect((await panel(teo).expect(200)).body.mergeRequest.summary).toMatchObject({ state: 'waiting_for_review', responseMinutesLeft: 240 });
    await see({ draft: true, ...withReviewer('ana') });
    expect((await panel(teo).expect(200)).body.mergeRequest.summary).toMatchObject({ state: 'draft', holder: { kind: 'author' }, responseMinutesLeft: null });
  });

  it('UC-25 A4: the reviewer sees the times to commit to and "Can\'t review", and answers from the panel', async () => {
    const { h, teo, ana, ben, mia, see, withReviewer, panel, act } = await setup();
    const id = await see(withReviewer('ana'));
    const mine = (await panel(ana).expect(200)).body;
    expect(mine.mergeRequest.summary.allowedActions).toEqual(expect.arrayContaining(['commit', 'cant_review']));
    expect(mine.reviewOptions.commit.choices.map((c: { choice: string }) => c.choice)).toEqual(['within_1_hour', 'end_of_day', 'tomorrow_morning']);
    expect([ben.memberId, mia.memberId]).toContain(mine.reviewOptions.handOff.proposed.memberId);
    expect(mine.planChoice).toBeNull();

    const committed = (await act(ana, id, { action: 'commit', choice: 'within_1_hour' }).expect(200)).body;
    expect(committed.mergeRequest.summary.commitment).toMatchObject({ by: 'Ana', mine: true });
    expect(committed.reviewOptions.commit).toMatchObject({ made: { promisedFor: expect.any(String) }, choices: [] });
    expect((await act(ana, id, { action: 'commit', choice: 'end_of_day' }).expect(409)).body.error).toBe('already_committed');

    h.advance(10);
    const handed = (await act(ana, id, { action: 'hand_off', to: ben.memberId, reason: 'no_capacity' }).expect(200)).body;
    expect(handed.mergeRequest.summary).toMatchObject({ holder: { kind: 'reviewers', memberIds: [ben.memberId] }, reviewerReason: 'Ana handed it off to Ben.' });
    expect(handed.reviewOptions).toBeNull();
    // Someone who does not hold the review cannot answer for it.
    expect((await act(teo, id, { action: 'commit', choice: 'within_1_hour' }).expect(409)).body.error).toBe('not_reviewer');
  });

  it('UC-25 A4: the author hands back from the panel, which starts a new round', async () => {
    const { teo, ana, see, withReviewer, panel, act } = await setup();
    const id = await see(withReviewer('ana'));
    await see({ reviewers: [{ user: user('ana', 'ana'), state: 'requested_changes' }] });
    const mine = (await panel(teo).expect(200)).body;
    expect(mine.mergeRequest.summary.allowedActions).toContain('hand_back');
    const back = (await act(teo, id, { action: 'hand_back' }).expect(200)).body;
    expect(back.mergeRequest).toMatchObject({ round: 2, summary: { state: 'waiting_for_review', holder: { memberIds: [ana.memberId] } } });
  });

  it('UC-25 A5: anyone else sees who holds the MR and since when, and can change nothing', async () => {
    const { ana, mia, see, withReviewer, panel, act, h } = await setup();
    const id = await see(withReviewer('ana'));
    h.advance(30);
    const seen = (await panel(mia).expect(200)).body;
    expect(seen.mergeRequest.summary).toMatchObject({ holder: { kind: 'reviewers', memberIds: [ana.memberId] }, mine: false });
    expect(seen.heldSince).toBe('2026-11-23T09:00:00.000Z');
    expect(seen).toMatchObject({ planChoice: null, reviewOptions: null, setReviewer: null });
    expect(seen.mergeRequest.summary.allowedActions).not.toEqual(expect.arrayContaining(['commit']));
    await act(mia, id, { action: 'hand_off', to: null }).expect(409);
  });

  it('UC-25 A6: a plan made in the Balto app is the plan the panel shows', async () => {
    const { team, teo, ben, mia, see, panel } = await setup();
    await teo.agent.post('/api/app/review-plans').set(CLIENT).send({ projectId: team.projectId, jiraKey: 'PAY-123', mode: 'pool', people: [{ memberId: ben.memberId }, { memberId: mia.memberId }] }).expect(200);
    await see({ draft: true });
    expect((await panel(teo).expect(200)).body.plan).toMatchObject({ label: 'PAY-123', mode: 'pool', people: ['Ben', 'Mia'] });
  });

  it('UC-25 E3: a chosen person who is not a member, or not allocated to the project, is refused with the reason', async () => {
    const { team, teo, mia, see, panel, plan } = await setup();
    await see({ draft: true });
    await team.agent.post('/api/app/projects').set(CLIENT).send({ gitlabPath: 'payments/web' }).expect(200);
    const other = (await team.agent.get('/api/app/projects').expect(200)).body.projects.find((p: { gitlabPath: string }) => p.gitlabPath === 'payments/web');
    await team.agent.patch(`/api/app/members/${mia.memberId}`).set(CLIENT).send({ projectIds: [other.id] }).expect(200);

    const refused = (await plan(teo, { jiraKey: 'PAY-123', mode: 'sparring', people: ['mia'] }).expect(400)).body;
    expect(refused.error).toBe('not_in_project');
    expect(refused.message).toMatch(/^Mia Member is not allocated to \S+\.$/);
    expect((await plan(teo, { jiraKey: 'PAY-123', mode: 'sparring', people: ['stranger'] }).expect(400)).body.error).toBe('unknown_member');
    // Nothing was saved, and Mia is no longer offered.
    const after = (await panel(teo).expect(200)).body;
    expect(after.plan).toBeNull();
    expect(after.planChoice.candidates.map((c: { username: string }) => c.username).sort()).toEqual(['ana', 'ben']);
  });

  it('UC-25 E4: an MR without a Jira key gets a plan for this MR only', async () => {
    const { teo, see, panel, plan } = await setup();
    await see({ draft: true, title: 'Tidy the build', jiraKeys: [], sourceBranch: 'tidy' });
    expect((await panel(teo).expect(200)).body.planChoice).toMatchObject({ scope: 'merge_request', jiraKey: null });
    await plan(teo, { mergeRequestUrl: url(7), mode: 'pool', people: ['ana', 'ben'] }).expect(200);
    expect((await panel(teo).expect(200)).body.plan).toMatchObject({ label: '!7', mode: 'pool' });
  });

  it('UC-25 E6: someone who is not the author sees the plan and cannot change it', async () => {
    const { teo, ben, see, panel, plan } = await setup();
    await plan(teo, { jiraKey: 'PAY-123', mode: 'pool', people: ['ana', 'mia'] }).expect(200);
    await see({ draft: true });
    const seen = (await panel(ben).expect(200)).body;
    expect(seen.plan).toMatchObject({ label: 'PAY-123', mode: 'pool', people: ['Ana', 'Mia'] });
    expect(seen.planChoice).toBeNull();
    expect((await plan(ben, { mergeRequestUrl: url(7), mode: 'anyone', people: [] }).expect(403)).body.error).toBe('lead_only');
    expect((await plan(ben, { jiraKey: 'PAY-123', mode: 'anyone', people: [] }).expect(403)).body.error).toBe('lead_only');
  });

  it('UC-25: the panel and its actions answer only the MR\'s own team, and a read-only token cannot act', async () => {
    const { h, team, ana, see, withReviewer, panel, act } = await setup();
    const id = await see(withReviewer('ana'));
    const stranger = await h.createTeam({ email: 'zoe@other.com', name: 'Other', domains: ['other.com'], firstName: 'Zoe' });
    const zoe: Person = { agent: stranger.agent, memberId: '', secret: (await h.token(stranger.agent)).secret };
    await panel(zoe).expect(404);
    await act(zoe, id, { action: 'commit', choice: 'within_1_hour' }).expect(404);
    await request(h.app).get('/api/v1/panel').query({ url: url(99) }).set('Authorization', `Bearer ${team.token.secret}`).expect(404);

    const readOnly: Person = { ...ana, secret: (await h.token(ana.agent, ['read'], 'Reader')).secret };
    await panel(readOnly).expect(200);
    await act(readOnly, id, { action: 'commit', choice: 'within_1_hour' }).expect(403);
    expect((await act(ana, id, { action: 'approve' }).expect(400)).body.error).toBeDefined();
  });
});
