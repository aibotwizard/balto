import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { C, type AuditDoc, type ReviewerAssignmentDoc } from '../../src/core/model';
import { CLIENT, createHarness, observation, user, type Agent } from '../support/harness';

// The harness starts on Monday 23 November 2026 at 09:00 UTC, 10:00 in Bern.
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

type Person = { agent: Agent; memberId: string };

/** Teo, the lead, author and admin, with Ana, Ben and (when asked) Mia in the project, and a published agreement. */
async function setup(options: { mia?: boolean; agreement?: Partial<typeof AGREEMENT> } = {}) {
  const h = await createHarness();
  const team = await h.teamWithProject();
  const teoId: string = (await team.agent.get('/api/app/session')).body.member.id;
  await team.agent.patch(`/api/app/members/${teoId}`).set(CLIENT).send({ gitlabUsername: 'teo' }).expect(200);
  const join = async (name: string): Promise<Person> => {
    const joined = await h.join(team.invite, `${name.toLowerCase()}@company.com`, [name, 'Member']);
    await joined.agent.patch(`/api/app/members/${joined.memberId}`).set(CLIENT).send({ gitlabUsername: name.toLowerCase() }).expect(200);
    return joined;
  };
  const ana = await join('Ana');
  const ben = await join('Ben');
  const mia = options.mia ? await join('Mia') : (null as unknown as Person);
  await team.agent.put('/api/app/agreement/draft').set(CLIENT).send({ ...AGREEMENT, ...options.agreement }).expect(200);
  await team.agent.post('/api/app/agreement/publish').set(CLIENT).send().expect(200);
  const teo: Person = { agent: team.agent, memberId: teoId };

  let updated = Date.parse('2026-11-23T08:00:00.000Z');
  /** Sends one observation of an MR; every one is newer in GitLab than the one before. */
  const see = async (overrides: Parameters<typeof observation>[0] = {}): Promise<string> => {
    updated += 1000;
    const sent = await h.send(team.token.secret, [observation({ gitlabUpdatedAt: new Date(updated).toISOString(), ...overrides })]).expect(200);
    return sent.body.results[0].mergeRequestId as string;
  };
  /** An MR of Teo's for the ticket, each on its own branch. */
  const ticketMr = (iid: number, key = 'PAY-123', extra: Parameters<typeof observation>[0] = {}) =>
    see({ iid, title: `${key} Part ${iid}`, jiraKeys: [key], sourceBranch: `${key.toLowerCase()}-${iid}`, ...extra });
  /** Work that belongs to no ticket, on which the author set the reviewer in GitLab: a review assigned to that person today. */
  const busy = (iid: number, username: string) =>
    see({ iid, title: `Chore ${iid}`, jiraKeys: [], sourceBranch: `chore-${iid}`, reviewers: [{ user: user(username, username), state: 'unreviewed' }] });
  const card = async (id: string, agent: Agent = team.agent) => (await agent.get(`/api/app/merge-requests/${id}`).expect(200)).body;
  const assignments = async (id: string) => h.store.query<ReviewerAssignmentDoc>(C.reviewerAssignments, [['mergeRequestId', '==', id]]);
  /** The worker runs every minute. */
  const minutes = async (count: number) => {
    for (let i = 0; i < count; i += 1) {
      h.advance(1);
      await h.runWorker();
    }
  };
  const plan = (agent: Agent, body: Record<string, unknown>) => agent.post('/api/app/review-plans').set(CLIENT).send({ projectId: team.projectId, ...body });
  const answer = (person: Person, planId: string, accept = true) => person.agent.post(`/api/app/review-plans/${planId}/answer`).set(CLIENT).send({ accept });
  /** A Sparring plan of Teo's whose partners have accepted. */
  const sparring = async (partners: Person[], body: Record<string, unknown> = {}): Promise<string> => {
    const made = await plan(team.agent, { jiraKey: 'PAY-123', mode: 'sparring', people: partners.map((p) => ({ memberId: p.memberId })), ...body }).expect(200);
    for (const partner of partners) await answer(partner, made.body.plan.plan.id).expect(200);
    return made.body.plan.plan.id as string;
  };
  /** The reviewer of an MR once the grace period is over. */
  const named = async (id: string) => {
    await minutes(5);
    const mr = await card(id);
    const [assigned] = await assignments(id);
    return { mr, reviewers: mr.summary.holder.memberIds as string[], route: assigned?.route };
  };
  return { h, team, teo, ana, ben, mia, see, ticketMr, busy, card, assignments, minutes, plan, answer, sparring, named };
}

describe('UC-22 Choose who reviews a ticket: sparring partners, a pool, or anyone', () => {
  it('UC-22 main flow: the lead makes a Sparring plan, the partner accepts, and every MR of the ticket goes to the partner', async () => {
    const { team, teo, ana, ben, busy, ticketMr, card, plan, answer, named } = await setup();
    await busy(1, 'ana'); // Ana has more reviews today than Ben: as next developer Ben would be picked

    const made = await plan(team.agent, { jiraKey: 'pay-123', mode: 'sparring', people: [{ memberId: ana.memberId }] }).expect(200);
    expect(made.body).toMatchObject({ created: true, plan: { plan: { jiraKey: 'PAY-123', label: 'PAY-123', scope: 'ticket', mode: 'sparring', status: 'active', lead: { memberId: teo.memberId, name: 'Teo Admin' }, myRole: 'lead', canEdit: true } } });
    const id: string = made.body.plan.plan.id;
    // Step 4: the partner is asked, and sees the request in "Review plans".
    expect(made.body.plan.plan.people).toMatchObject([{ memberId: ana.memberId, name: 'Ana Member', answer: 'asked' }]);
    const asked = (await ana.agent.get('/api/app/review-plans').expect(200)).body.plans;
    expect(asked).toMatchObject([{ id, myRole: 'partner', myAnswer: 'asked', canEdit: false }]);
    expect((await ben.agent.get('/api/app/review-plans').expect(200)).body.plans).toEqual([]);

    const accepted = await answer(ana, id).expect(200);
    expect(accepted.body.plan).toMatchObject({ assignedAs: 'sparring', people: [{ answer: 'accepted' }] });

    // Step 5: from then on the ticket's MRs are assigned by the plan.
    const mrId = await ticketMr(7);
    expect((await card(mrId)).reviewPlan).toEqual({ id, label: 'PAY-123', mode: 'sparring', general: false, assignedAs: 'sparring' });
    const first = await named(mrId);
    expect(first).toMatchObject({ reviewers: [ana.memberId], route: 'sparring_partner' });
    expect(first.mr.summary.reviewerReason).toBe('Ana is your sparring partner on PAY-123.');
    expect((await card(mrId, ana.agent)).summary.reviewerReason).toBe("You are Teo's sparring partner on PAY-123.");
    expect((await card(mrId, ben.agent)).summary.reviewerReason).toBe("Ana is Teo's sparring partner on PAY-123.");
    expect((await named(await ticketMr(8))).reviewers).toEqual([ana.memberId]);

    // R8: the plan lists the ticket's MRs.
    const detail = (await team.agent.get(`/api/app/review-plans/${id}`).expect(200)).body;
    expect(detail.plan.openMrs).toBe(2);
    expect(detail.open.map((mr: { reference: string }) => mr.reference).sort()).toEqual(['!7', '!8']);
  });

  it('UC-22 main flow: a Pool plan gives each MR to the next developer among the pool, and pool members are not asked', async () => {
    const { team, ana, ben, mia, busy, ticketMr, card, plan, named } = await setup({ mia: true });
    await busy(1, 'ana'); // Mia has the fewest reviews of all, but is not in the pool
    const made = await plan(team.agent, { jiraKey: 'PAY-123', mode: 'pool', people: [{ memberId: ana.memberId }, { memberId: ben.memberId }] }).expect(200);
    expect(made.body.plan.plan).toMatchObject({ mode: 'pool', assignedAs: 'pool', people: [{ answer: 'not_asked' }, { answer: 'not_asked' }] });
    // A pool is never notified as a group: its members do not even see the plan among theirs.
    expect((await ben.agent.get('/api/app/review-plans').expect(200)).body.plans).toEqual([]);

    const mrId = await ticketMr(7);
    const picked = await named(mrId);
    expect(picked).toMatchObject({ reviewers: [ben.memberId], route: 'pool' });
    expect(picked.mr.summary.reviewerReason).toBe('Ben is in the pool for PAY-123.');
    expect((await card(mrId, ben.agent)).summary.reviewerReason).toBe('You are in the pool for PAY-123.');
    expect(mia.memberId).not.toBe(ben.memberId);
  });

  it('UC-22 main flow: an MR stacked on an MR of the ticket belongs to the ticket', async () => {
    const { ana, busy, see, ticketMr, sparring, named } = await setup();
    await busy(1, 'ana');
    await sparring([ana]);
    await ticketMr(7); // on the branch pay-123-7
    const stacked = await see({ iid: 8, title: 'Follow-up', jiraKeys: [], sourceBranch: 'follow-up', targetBranch: 'pay-123-7' });
    expect(await named(stacked)).toMatchObject({ reviewers: [ana.memberId], route: 'sparring_partner' });
  });

  it('UC-22 main flow: the lead ends the plan; it stays as history and the ticket can be planned again', async () => {
    const { team, ana, ben, busy, ticketMr, plan, sparring, named } = await setup();
    await busy(1, 'ana');
    const id = await sparring([ana]);
    const ended = await team.agent.post(`/api/app/review-plans/${id}/end`).set(CLIENT).send().expect(200);
    expect(ended.body.plan).toMatchObject({ status: 'ended', canEdit: false });
    expect(ended.body.plan.endedAt).not.toBeNull();
    expect((await team.agent.put(`/api/app/review-plans/${id}`).set(CLIENT).send({ mode: 'anyone', people: [] }).expect(409)).body.error).toBe('plan_ended');
    // Without a plan the MR goes to the next developer.
    expect(await named(await ticketMr(7))).toMatchObject({ reviewers: [ben.memberId], route: 'anyone' });
    expect((await team.agent.get('/api/app/review-plans').expect(200)).body.plans).toMatchObject([{ id, status: 'ended' }]);
    const again = await plan(team.agent, { jiraKey: 'PAY-123', mode: 'anyone', people: [] }).expect(200);
    expect(again.body.created).toBe(true);
    expect(again.body.plan.plan.id).not.toBe(id);
  });

  it('UC-22 A1: with no plan, every MR of the ticket goes to the next developer', async () => {
    const { ben, busy, ticketMr, card, named } = await setup();
    await busy(1, 'ana');
    const mrId = await ticketMr(7);
    expect((await card(mrId)).reviewPlan).toBeNull();
    expect(await named(mrId)).toMatchObject({ reviewers: [ben.memberId], route: 'anyone' });
  });

  it('UC-22 A2: until a partner accepts, MRs are assigned as in Anyone; after a decline or no answer Balto proposes the next candidate', async () => {
    const { h, team, ana, ben, busy, ticketMr, plan, answer, named } = await setup();
    await busy(1, 'ana');
    const made = await plan(team.agent, { jiraKey: 'PAY-123', mode: 'sparring', people: [{ memberId: ana.memberId }] }).expect(200);
    const id: string = made.body.plan.plan.id;
    expect(made.body.plan.plan).toMatchObject({ assignedAs: 'anyone', proposedNext: null });
    expect(await named(await ticketMr(7))).toMatchObject({ reviewers: [ben.memberId], route: 'anyone' });

    // No answer within the response target of four working hours.
    h.advance(240);
    const waited = (await team.agent.get(`/api/app/review-plans/${id}`).expect(200)).body.plan;
    expect(waited).toMatchObject({ people: [{ answer: 'no_answer' }], proposedNext: { memberId: ben.memberId, name: 'Ben Member' } });

    const declined = await answer(ana, id, false).expect(200);
    expect(declined.body.plan).toMatchObject({ assignedAs: 'anyone', people: [{ answer: 'declined' }] });
    const seenByLead = (await team.agent.get(`/api/app/review-plans/${id}`).expect(200)).body.plan;
    expect(seenByLead.proposedNext).toEqual({ memberId: ben.memberId, name: 'Ben Member' });
    // Someone who declined no longer has the plan among theirs.
    expect((await ana.agent.get('/api/app/review-plans').expect(200)).body.plans).toEqual([]);
  });

  it('UC-22 A3: a plan for one MR overrides the ticket plan for that MR only', async () => {
    const { team, ana, ben, mia, busy, ticketMr, card, plan, sparring, named } = await setup({ mia: true });
    await busy(1, 'mia');
    await sparring([ana]);
    const seven = await ticketMr(7);
    const one = await plan(team.agent, { mergeRequestId: seven, mode: 'pool', people: [{ memberId: ben.memberId }, { memberId: mia.memberId }] }).expect(200);
    expect(one.body.plan.plan).toMatchObject({ scope: 'merge_request', mergeRequestId: seven, label: '!7' });
    const picked = await named(seven);
    expect(picked).toMatchObject({ reviewers: [ben.memberId], route: 'pool' });
    expect(picked.mr.summary.reviewerReason).toBe('Ben is in the pool for this MR.');
    expect((await card(seven)).reviewPlan).toMatchObject({ id: one.body.plan.plan.id, mode: 'pool' });
    // The ticket's next MR follows the ticket's plan.
    expect(await named(await ticketMr(8))).toMatchObject({ reviewers: [ana.memberId], route: 'sparring_partner' });
    // Only the person accountable for an MR plans its review.
    const eight = await ticketMr(9);
    expect((await plan(ana.agent, { mergeRequestId: eight, mode: 'anyone', people: [] }).expect(403)).body.error).toBe('lead_only');
  });

  it('UC-22 A4, UC-05 A7: with the only partner off for longer than the response target, the MR goes to a stand-in and the plan keeps its partner; a named stand-in partner covers the period', async () => {
    const { team, ana, ben, ticketMr, card, sparring, answer, named } = await setup();
    const id = await sparring([ana]);
    await ana.agent.post('/api/app/calendar/away').set(CLIENT).send({ until: '2026-11-27' }).expect(200);

    const seven = await ticketMr(7);
    const covered = await named(seven);
    expect(covered).toMatchObject({ reviewers: [ben.memberId], route: 'stand_in' });
    expect(covered.mr.summary.reviewerReason).toBe('Ben is standing in for Ana. Ben: 0 reviews today, 0 this week');
    expect((await card(seven, ben.agent)).summary.reviewerReason).toBe('You are standing in for Ana on this MR. You are next: 0 reviews today, 0 this week.');
    const kept = (await team.agent.get(`/api/app/review-plans/${id}`).expect(200)).body.plan;
    expect(kept).toMatchObject({ assignedAs: 'sparring', people: [{ memberId: ana.memberId, answer: 'accepted' }] });
    expect(kept.people[0].offUntil).not.toBeNull();

    // The lead names Ben as stand-in partner for the days Ana is off.
    const changed = await team.agent
      .put(`/api/app/review-plans/${id}`)
      .set(CLIENT)
      .send({ mode: 'sparring', people: [{ memberId: ana.memberId }, { memberId: ben.memberId, standInFor: ana.memberId, standInUntil: '2026-11-27' }] })
      .expect(200);
    expect(changed.body.plan.people).toMatchObject([{ answer: 'accepted' }, { answer: 'asked', standInForName: 'Ana Member', standInUntil: '2026-11-27' }]);
    await answer(ben, id).expect(200);
    const eight = await named(await ticketMr(8));
    expect(eight).toMatchObject({ reviewers: [ben.memberId], route: 'sparring_partner' });
    expect(eight.mr.summary.reviewerReason).toBe('Ben is your sparring partner on PAY-123.');
  });

  it('UC-22 A5: work without a Jira key gets a title, and the lead attaches its MRs', async () => {
    const { team, ana, busy, see, card, plan, answer, named } = await setup();
    await busy(1, 'ana');
    const made = await plan(team.agent, { title: ' Payment refactor ', mode: 'sparring', people: [{ memberId: ana.memberId }] }).expect(200);
    const id: string = made.body.plan.plan.id;
    expect(made.body.plan.plan).toMatchObject({ jiraKey: null, title: 'Payment refactor', label: 'Payment refactor' });
    await answer(ana, id).expect(200);
    expect((await plan(team.agent, { mode: 'anyone', people: [] }).expect(400)).body.error).toBe('ticket_missing');

    const mrId = await see({ iid: 7, title: 'Split the payment module', jiraKeys: [], sourceBranch: 'split-payments' });
    expect((await card(mrId)).reviewPlan).toBeNull();
    // Only the lead or an admin attaches an MR.
    expect((await ana.agent.put(`/api/app/merge-requests/${mrId}/review-plan`).set(CLIENT).send({ planId: id }).expect(403)).body.error).toBe('lead_only');
    const attached = await team.agent.put(`/api/app/merge-requests/${mrId}/review-plan`).set(CLIENT).send({ planId: id }).expect(200);
    expect(attached.body.reviewPlan).toMatchObject({ id, label: 'Payment refactor' });
    const picked = await named(mrId);
    expect(picked).toMatchObject({ reviewers: [ana.memberId], route: 'sparring_partner' });
    expect(picked.mr.summary.reviewerReason).toBe('Ana is your sparring partner on Payment refactor.');
  });

  it('UC-22 A6: the lead changes the people and a partner steps down; the change applies to MRs not yet under review', async () => {
    const { team, ana, ben, busy, ticketMr, card, sparring, answer, named } = await setup();
    const id = await sparring([ana]);
    const seven = await ticketMr(7);
    expect((await named(seven)).reviewers).toEqual([ana.memberId]);

    const changed = await team.agent.put(`/api/app/review-plans/${id}`).set(CLIENT).send({ mode: 'sparring', people: [{ memberId: ben.memberId }] }).expect(200);
    expect(changed.body.plan.people).toMatchObject([{ memberId: ben.memberId, answer: 'asked' }]);
    await answer(ben, id).expect(200);
    // The MR already under review stays with Ana; the next one goes to Ben.
    expect((await card(seven)).summary.holder.memberIds).toEqual([ana.memberId]);
    expect(await named(await ticketMr(8))).toMatchObject({ reviewers: [ben.memberId], route: 'sparring_partner' });

    // Ben steps down. With no partner left, MRs are assigned as in Anyone.
    const stepped = await answer(ben, id, false).expect(200);
    expect(stepped.body.plan).toMatchObject({ assignedAs: 'anyone', people: [{ answer: 'declined' }] });
    await busy(20, 'ben');
    await busy(21, 'ben');
    expect((await named(await ticketMr(9))).route).toBe('anyone');
    // Someone who was never asked cannot answer.
    expect((await answer(ana, id).expect(409)).body.error).toBe('not_asked');
  });

  it('UC-22 A8, UC-05 A9: a larger MR, or the third open MR of a ticket under Anyone, asks the lead for a sparring partner and still goes to the next developer', async () => {
    const { ana, ticketMr, card, plan, team, named } = await setup();
    const large = await ticketMr(7, 'PAY-123', { changedLines: 500 });
    expect((await card(large)).suggestSparring).toBe(true);
    expect((await card(large, ana.agent)).suggestSparring).toBe(false); // only the lead is asked
    expect((await named(large)).route).toBe('anyone'); // a prompt, not a block

    await ticketMr(8, 'PAY-200');
    const second = await ticketMr(9, 'PAY-200');
    expect((await card(second)).suggestSparring).toBe(false);
    const third = await ticketMr(10, 'PAY-200');
    expect((await card(third)).suggestSparring).toBe(true);
    // Once the lead has decided, Balto does not ask again.
    await plan(team.agent, { jiraKey: 'PAY-200', mode: 'anyone', people: [] }).expect(200);
    expect(await card(third)).toMatchObject({ suggestSparring: false, reviewPlan: { mode: 'anyone' } });
  });

  it('UC-22 A9: when the lead asks that every partner reviews, each partner holds the MR', async () => {
    const { ana, ben, ticketMr, card, assignments, sparring, named } = await setup();
    await sparring([ana, ben], { everyPartnerReviews: true });
    const mrId = await ticketMr(7);
    const both = await named(mrId);
    expect(both.mr.summary.state).toBe('waiting_for_review');
    expect([...both.reviewers].sort()).toEqual([ana.memberId, ben.memberId].sort());
    expect((await assignments(mrId)).map((a) => a.route)).toEqual(['sparring_partner', 'sparring_partner']);
    expect((await card(mrId, ben.agent)).summary.reviewerReason).toBe("You are Teo's sparring partner on PAY-123.");
    expect((await card(mrId, ana.agent)).summary.reviewerReason).toBe("You are Teo's sparring partner on PAY-123.");
  });

  it('UC-22 A11: a general sparring partner reviews the tickets a member leads without a plan; a plan wins; narrowed, bug fixes go to the next developer; off, the next developer stands in', async () => {
    const { team, teo, ana, ben, mia, busy, ticketMr, card, plan, named } = await setup({ mia: true });
    await busy(1, 'ana');
    await busy(2, 'ana');
    await busy(3, 'mia');

    const asked = await team.agent.put('/api/app/general-partner').set(CLIENT).send({ memberId: ana.memberId }).expect(200);
    expect(asked.body).toMatchObject({ partner: { memberId: ana.memberId, name: 'Ana Member', answer: 'asked' }, onlyWithSparring: false });
    expect(asked.body.candidates.map((c: { memberId: string }) => c.memberId)).not.toContain(teo.memberId);
    // Until Ana accepts, Teo's MRs go to the next developer.
    expect(await named(await ticketMr(7, 'PAY-1'))).toMatchObject({ reviewers: [ben.memberId], route: 'anyone' });

    expect((await ana.agent.get('/api/app/review-plans').expect(200)).body.generalRequests).toMatchObject([{ memberId: teo.memberId, name: 'Teo Admin' }]);
    await ana.agent.post('/api/app/general-partner/answer').set(CLIENT).send({ memberId: teo.memberId, accept: true }).expect(200);
    expect((await team.agent.get('/api/app/general-partner').expect(200)).body.partner.answer).toBe('accepted');
    expect((await ben.agent.post('/api/app/general-partner/answer').set(CLIENT).send({ memberId: teo.memberId, accept: true }).expect(409)).body.error).toBe('not_asked');

    const two = await ticketMr(8, 'PAY-2');
    expect((await card(two)).reviewPlan).toEqual({ id: null, label: null, mode: 'sparring', general: true, assignedAs: 'sparring' });
    expect(await named(two)).toMatchObject({ reviewers: [ana.memberId], route: 'sparring_partner' });
    expect((await card(two, ana.agent)).summary.reviewerReason).toBe("You are Teo's general sparring partner.");

    // A review plan made for a ticket always wins.
    await plan(team.agent, { jiraKey: 'PAY-3', mode: 'pool', people: [{ memberId: ben.memberId }, { memberId: mia.memberId }] }).expect(200);
    expect((await named(await ticketMr(9, 'PAY-3'))).route).toBe('pool');

    // Off: the next developer stands in.
    await ana.agent.post('/api/app/calendar/away').set(CLIENT).send({ until: '2026-11-27' }).expect(200);
    const four = await named(await ticketMr(10, 'PAY-4'));
    expect(four.route).toBe('stand_in');
    expect(four.reviewers).not.toContain(ana.memberId);
    expect(four.mr.summary.reviewerReason).toMatch(/ is standing in for Ana\. /);
    await ana.agent.post('/api/app/calendar/back').set(CLIENT).send().expect(200);

    // Narrowed to tickets where Teo chooses Sparring: the partner keeps the acceptance, bug fixes go to the next developer.
    const narrowed = await team.agent.put('/api/app/general-partner').set(CLIENT).send({ memberId: ana.memberId, onlyWithSparring: true }).expect(200);
    expect(narrowed.body).toMatchObject({ partner: { answer: 'accepted' }, onlyWithSparring: true });
    const five = await ticketMr(11, 'PAY-5');
    expect((await card(five)).reviewPlan).toBeNull();
    expect((await named(five)).route).toBe('anyone');

    const removed = await team.agent.put('/api/app/general-partner').set(CLIENT).send({ memberId: null }).expect(200);
    expect(removed.body.partner).toBeNull();
  });

  it('UC-22 A13: another application creates and changes the plan through the public API with the lead\'s token', async () => {
    const { h, team, teo, ana } = await setup();
    const put = (body: Record<string, unknown>) => request(h.app).put('/api/v1/review-plans').set('Authorization', `Bearer ${team.token.secret}`).send({ projectPath: 'payments/api', ...body });
    const made = await put({ jiraKey: 'PAY-123', mode: 'pool', people: ['ana', '@ben'] }).expect(200);
    expect(made.body).toMatchObject({ created: true, plan: { jiraKey: 'PAY-123', mode: 'pool', lead: { memberId: teo.memberId } } });
    const changed = await put({ jiraKey: 'PAY-123', mode: 'sparring', people: ['ana'] }).expect(200);
    expect(changed.body).toMatchObject({ created: false, plan: { id: made.body.plan.id, mode: 'sparring', people: [{ memberId: ana.memberId, answer: 'asked' }] } });
    // Everything sent with a token is recorded as done by that member.
    const audit = (await h.store.query<AuditDoc>(C.audit, [['teamId', '==', team.teamId]])).filter((a) => a.target === `plan:${made.body.plan.id}`);
    expect(audit.map((a) => [a.action, a.cause]).sort()).toEqual([['plan_changed', `member:${teo.memberId}`], ['plan_created', `member:${teo.memberId}`]]);
    expect((await put({ jiraKey: 'PAY-9', mode: 'sparring', people: ['nobody'] }).expect(400)).body.error).toBe('unknown_member');
    expect((await put({ projectPath: 'other/project', jiraKey: 'PAY-9', mode: 'anyone', people: [] }).expect(400)).body.error).toBe('unknown_project');
    // A token that may only read cannot make a plan.
    const readOnly = await h.token(team.agent, ['read'], 'Reader');
    await request(h.app).put('/api/v1/review-plans').set('Authorization', `Bearer ${readOnly.secret}`).send({ projectPath: 'payments/api', jiraKey: 'PAY-9', mode: 'anyone', people: [] }).expect(403);
  });

  it('UC-22 E1: a partner at the limit of tickets is not proposed, but the lead may still ask', async () => {
    const { team, ana, ben, plan, sparring } = await setup({ agreement: { sparringTicketLimit: 1 } });
    await sparring([ana], { jiraKey: 'PAY-1' });
    const offered = (await team.agent.get(`/api/app/review-plans/candidates?projectId=${team.projectId}`).expect(200)).body;
    expect(offered.limit).toBe(1);
    expect(offered.candidates).toMatchObject([
      { memberId: ben.memberId, ticketCount: 0, atLimit: false, off: null, proposed: true },
      { memberId: ana.memberId, ticketCount: 1, atLimit: true, proposed: false },
    ]);
    const asked = await plan(team.agent, { jiraKey: 'PAY-2', mode: 'sparring', people: [{ memberId: ana.memberId }] }).expect(200);
    expect(asked.body).toMatchObject({ created: true, plan: { plan: { people: [{ memberId: ana.memberId, answer: 'asked' }] } } });
  });

  it('UC-22 step 3: someone with time off in the coming days is not proposed, and only the dates are shown', async () => {
    const { team, ana, ben } = await setup();
    await ben.agent.post('/api/app/calendar/time-off').set(CLIENT).send({ startDate: '2026-11-25', endDate: '2026-11-26', privateNote: 'Dentist' }).expect(200);
    const offered = (await team.agent.get(`/api/app/review-plans/candidates?projectId=${team.projectId}`).expect(200)).body.candidates;
    expect(offered).toEqual([
      { memberId: ana.memberId, name: 'Ana Member', ticketCount: 0, atLimit: false, off: null, proposed: true },
      { memberId: ben.memberId, name: 'Ben Member', ticketCount: 0, atLimit: false, off: { from: '2026-11-25', until: '2026-11-26' }, proposed: false },
    ]);
  });

  it('UC-22 E2: a ticket has one active plan: making it again opens the existing one, and only its lead or an admin changes it', async () => {
    const { team, ana, ben, plan } = await setup();
    const made = await plan(ana.agent, { jiraKey: 'PAY-200', mode: 'sparring', people: [{ memberId: ben.memberId }] }).expect(200);
    const id: string = made.body.plan.plan.id;
    const again = await plan(ben.agent, { jiraKey: 'PAY-200', mode: 'anyone', people: [] }).expect(200);
    expect(again.body).toMatchObject({ created: false, plan: { plan: { id, mode: 'sparring', lead: { name: 'Ana Member' }, canEdit: false } } });

    const change = { mode: 'anyone', people: [] };
    const refused = await ben.agent.put(`/api/app/review-plans/${id}`).set(CLIENT).send(change).expect(403);
    expect(refused.body).toMatchObject({ error: 'lead_only', message: 'Ana leads this plan. Only Ana or an admin can change it.' });
    expect((await ben.agent.post(`/api/app/review-plans/${id}/end`).set(CLIENT).send().expect(403)).body.error).toBe('lead_only');
    expect((await team.agent.put(`/api/app/review-plans/${id}`).set(CLIENT).send(change).expect(200)).body.plan.mode).toBe('anyone');
  });

  it('UC-22 E3: someone removed from the project is taken out of the plan; with no partner, or fewer than two in a pool, MRs go as Anyone', async () => {
    const { team, ana, ben, ticketMr, plan, sparring, named } = await setup();
    const spar = await sparring([ana], { jiraKey: 'PAY-1' });
    const pool = (await plan(team.agent, { jiraKey: 'PAY-2', mode: 'pool', people: [{ memberId: ana.memberId }, { memberId: ben.memberId }] }).expect(200)).body.plan.plan.id;

    await team.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ projectIds: [] }).expect(200);
    const afterSpar = (await team.agent.get(`/api/app/review-plans/${spar}`).expect(200)).body.plan;
    expect(afterSpar).toMatchObject({ people: [], removed: [{ name: 'Ana Member' }], assignedAs: 'anyone' });
    const afterPool = (await team.agent.get(`/api/app/review-plans/${pool}`).expect(200)).body.plan;
    expect(afterPool).toMatchObject({ people: [{ memberId: ben.memberId }], removed: [{ name: 'Ana Member' }], assignedAs: 'anyone' });
    expect(await named(await ticketMr(7, 'PAY-2'))).toMatchObject({ reviewers: [ben.memberId], route: 'anyone' });
    // Someone outside the project cannot be named again.
    const refused = await team.agent.put(`/api/app/review-plans/${spar}`).set(CLIENT).send({ mode: 'sparring', people: [{ memberId: ana.memberId }] }).expect(400);
    expect(refused.body).toMatchObject({ error: 'not_in_project', field: 'people' });
  });

  it('UC-22 E4: the lead cannot name themselves, as partner, in a pool, or as their own general partner', async () => {
    const { team, teo, ana, plan } = await setup();
    const self = await plan(team.agent, { jiraKey: 'PAY-123', mode: 'sparring', people: [{ memberId: teo.memberId }] }).expect(400);
    expect(self.body).toMatchObject({ error: 'lead_cannot_review', field: 'people' });
    expect((await plan(team.agent, { jiraKey: 'PAY-123', mode: 'pool', people: [{ memberId: teo.memberId }, { memberId: ana.memberId }] }).expect(400)).body.error).toBe('lead_cannot_review');
    expect((await team.agent.put('/api/app/general-partner').set(CLIENT).send({ memberId: teo.memberId }).expect(400)).body.error).toBe('lead_cannot_review');
    // Step 3: a pool needs at least two people, and Sparring at least one.
    expect((await plan(team.agent, { jiraKey: 'PAY-123', mode: 'pool', people: [{ memberId: ana.memberId }] }).expect(400)).body.error).toBe('pool_too_small');
    expect((await plan(team.agent, { jiraKey: 'PAY-123', mode: 'sparring', people: [] }).expect(400)).body.error).toBe('partner_missing');
    expect((await team.agent.get('/api/app/review-plans').expect(200)).body.plans).toEqual([]);
  });

  it('UC-22 E5: with nobody else allocated to the project, no plan can be made', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const refused = await team.agent.post('/api/app/review-plans').set(CLIENT).send({ projectId: team.projectId, jiraKey: 'PAY-123', mode: 'anyone', people: [] }).expect(409);
    expect(refused.body).toMatchObject({ error: 'nobody_else_in_project', message: 'Nobody else is allocated to api. No plan can be made.' });
  });

  it('UC-22 E7, UC-05 A11: when nobody in the pool is free, the MR goes to the next developer as a stand-in', async () => {
    const { team, ana, ben, mia, ticketMr, card, plan, named } = await setup({ mia: true });
    await plan(team.agent, { jiraKey: 'PAY-123', mode: 'pool', people: [{ memberId: ana.memberId }, { memberId: ben.memberId }] }).expect(200);
    for (const busyOne of [ana, ben]) await busyOne.agent.put('/api/app/calendar/capacity').set(CLIENT).send({ atCapacity: true }).expect(200);
    const mrId = await ticketMr(7);
    const covered = await named(mrId);
    expect(covered).toMatchObject({ reviewers: [mia.memberId], route: 'stand_in' });
    expect(covered.mr.summary.reviewerReason).toBe('Mia is standing in: nobody in the pool was free. Mia: 0 reviews today, 0 this week');
    expect((await card(mrId, mia.agent)).summary.reviewerReason).toBe('You are standing in: nobody in the pool was free. You are next: 0 reviews today, 0 this week.');
  });

  it('UC-05 A8: a sparring partner who is At capacity still gets the MR of their ticket', async () => {
    const { ana, ticketMr, sparring, named } = await setup();
    await sparring([ana]);
    await ana.agent.put('/api/app/calendar/capacity').set(CLIENT).send({ atCapacity: true }).expect(200);
    expect(await named(await ticketMr(7))).toMatchObject({ reviewers: [ana.memberId], route: 'sparring_partner' });
  });

  it('UC-22: a review plan is returned only to members of its team', async () => {
    const { h, sparring, ana } = await setup();
    const id = await sparring([ana]);
    const other = await h.createTeam({ email: 'zoe@other.com', name: 'Other', domains: ['other.com'], firstName: 'Zoe', lastName: 'Other' });
    await other.agent.get(`/api/app/review-plans/${id}`).expect(404);
    await other.agent.put(`/api/app/review-plans/${id}`).set(CLIENT).send({ mode: 'anyone', people: [] }).expect(404);
    await other.agent.post(`/api/app/review-plans/${id}/end`).set(CLIENT).send().expect(404);
    expect((await other.agent.get('/api/app/review-plans').expect(200)).body.plans).toEqual([]);
  });
});
