import { describe, expect, it } from 'vitest';
import { C, type AuditDoc, type MergeRequestDoc, type ReviewerAssignmentDoc } from '../../src/core/model';
import { CLIENT, createHarness, observation, user, type Agent } from '../support/harness';

// The harness starts on Monday 23 November 2026 at 09:00 UTC, 10:00 in Bern. Everyone works 09:00 to 17:00 in Bern.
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
const WEEKDAYS = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map((d) => [d, { from: '09:00', to: '17:00' }]));

type Person = { agent: Agent; memberId: string };

/** Teo, the author and admin, with Ana, Ben and Mia in the project and a published agreement. */
async function setup() {
  const h = await createHarness();
  const team = await h.teamWithProject();
  const teoId: string = (await team.agent.get('/api/app/session')).body.member.id;
  await team.agent.patch(`/api/app/members/${teoId}`).set(CLIENT).send({ gitlabUsername: 'teo' }).expect(200);
  const join = async (first: string): Promise<Person> => {
    const username = first.toLowerCase();
    const person = await h.join(team.invite, `${username}@company.com`, [first, 'Member']);
    await person.agent.patch(`/api/app/members/${person.memberId}`).set(CLIENT).send({ gitlabUsername: username }).expect(200);
    return person;
  };
  const ana = await join('Ana');
  const ben = await join('Ben');
  const mia = await join('Mia');
  await team.agent.put('/api/app/agreement/draft').set(CLIENT).send(AGREEMENT).expect(200);
  await team.agent.post('/api/app/agreement/publish').set(CLIENT).send().expect(200);

  let updated = Date.parse(utc('23', '08:00'));
  const see = async (overrides: Parameters<typeof observation>[0] = {}): Promise<string> => {
    updated += 1000;
    const sent = await h.send(team.token.secret, [observation({ gitlabUpdatedAt: new Date(updated).toISOString(), ...overrides })]).expect(200);
    return sent.body.results[0].mergeRequestId as string;
  };
  /** An MR on which the author set the reviewer in GitLab. */
  const chosen = (iid: number, username: string, extra: Parameters<typeof observation>[0] = {}) =>
    see({ iid, reviewers: [{ user: user(username, username), state: 'unreviewed' }], ...extra });
  const card = async (id: string, agent: Agent = team.agent) => (await agent.get(`/api/app/merge-requests/${id}`).expect(200)).body;
  const options = (agent: Agent, id: string) => agent.get(`/api/app/merge-requests/${id}/review-options`);
  const commit = (agent: Agent, id: string, choice: string) => agent.post(`/api/app/merge-requests/${id}/commit`).set(CLIENT).send({ choice });
  const handOff = (agent: Agent, id: string, to: string | null, reason: string | null = null) => agent.post(`/api/app/merge-requests/${id}/hand-off`).set(CLIENT).send({ to, reason });
  const snooze = (agent: Agent, id: string) => agent.post(`/api/app/merge-requests/${id}/snooze`).set(CLIENT).send();
  const queue = async (agent: Agent) => (await agent.get('/api/app/queue').expect(200)).body as { waiting: { id: string }[]; snoozed: { id: string }[] };
  const away = (person: Person) => person.agent.post('/api/app/calendar/away').set(CLIENT).send({ until: '2026-11-24' }).expect(200);
  const stored = async (id: string) => (await h.store.get<MergeRequestDoc>(C.mergeRequests, id)) as MergeRequestDoc;
  return { h, team, teoId, ana, ben, mia, see, chosen, card, options, commit, handOff, snooze, queue, away, stored };
}

describe('UC-07 Acknowledge or hand off', () => {
  it('UC-07 main flow: "Can\'t review" proposes the next developer, and the hand-off gives the new reviewer the MR with a fresh response clock', async () => {
    const { h, team, ana, ben, mia, chosen, card, options, handOff, stored } = await setup();
    await chosen(1, 'mia'); // Mia already has a review assigned today, so Ben is next
    const id = await chosen(7, 'ana');
    h.advance(60);
    expect((await card(id, ana.agent)).summary.allowedActions).toEqual(expect.arrayContaining(['commit', 'cant_review']));
    expect((await card(id, ben.agent)).summary.allowedActions).not.toContain('cant_review');

    // Step 3: the proposal with its reason, and the other eligible people. Counts are reviews assigned, never a speed.
    const offered = (await options(ana.agent, id).expect(200)).body.handOff;
    expect(offered).toMatchObject({
      handOffs: 0,
      stopped: false,
      proposed: { memberId: ben.memberId, name: 'Ben Member', workingNow: true, assignedToday: 0, assignedLastFiveWorkingDays: 0 },
      others: [{ memberId: mia.memberId, name: 'Mia Member', assignedToday: 1 }],
      canReturn: false,
    });

    // Steps 4 and 5.
    const after = await handOff(ana.agent, id, ben.memberId, 'no_capacity').expect(200);
    expect(after.body.summary).toMatchObject({ state: 'waiting_for_review', holder: { kind: 'reviewers', memberIds: [ben.memberId] }, responseMinutesLeft: 240, handOffs: 1, reviewerReason: 'Ana handed it off to Ben.' });
    expect((await card(id, ben.agent)).summary.reviewerReason).toBe('Ana handed it off to you.');
    expect(after.body.timeline.slice(-2).map((i: { holderLabel: string; workingMinutes: number }) => [i.holderLabel, i.workingMinutes])).toEqual([['ana', 60], ['Ben Member', 0]]);
    // The hand-off is Ana's response, and the MR's time in review keeps running.
    h.advance(30);
    await chosen(7, 'ana'); // GitLab still shows Ana: the hand-off stands
    expect(await stored(id)).toMatchObject({ firstResponseMinutes: 60, timeInReviewMinutes: 90 });
    expect((await card(id)).summary.holder.memberIds).toEqual([ben.memberId]);

    const assignments = await h.store.query<ReviewerAssignmentDoc>(C.reviewerAssignments, [['mergeRequestId', '==', id]]);
    expect(assignments.find((a) => a.memberId === ben.memberId)).toMatchObject({ cause: 'handed_off', route: 'anyone', assignedAt: utc('23', '10:00') });
    expect(assignments.find((a) => a.memberId === ana.memberId)).toMatchObject({ handOffCount: 1, firstResponseAt: utc('23', '10:00') });
    const audit = (await h.store.query<AuditDoc>(C.audit, [['teamId', '==', team.teamId]])).filter((a) => a.cause === 'handed_off');
    expect(audit).toMatchObject([{ target: `mr:${id}`, detail: { memberId: ben.memberId, from: ana.memberId, reason: 'no_capacity' } }]);
  });

  it('UC-07 step 3: the reviewer can pick someone else who is eligible, and nobody who is not', async () => {
    const { ana, ben, mia, chosen, card, handOff, away, teoId } = await setup();
    await chosen(1, 'mia');
    const id = await chosen(7, 'ana');
    await handOff(ana.agent, id, teoId).expect(409).expect((r) => expect(r.body.error).toBe('not_eligible')); // the author
    await handOff(ana.agent, id, ana.memberId).expect(409).expect((r) => expect(r.body.error).toBe('not_eligible'));
    await away(ben);
    await handOff(ana.agent, id, ben.memberId).expect(409).expect((r) => expect(r.body).toMatchObject({ error: 'not_eligible', message: 'Ben cannot take this review now. Pick someone else.' }));
    // Only the reviewer who holds it can hand it off.
    await handOff(mia.agent, id, ben.memberId).expect(409).expect((r) => expect(r.body.error).toBe('not_reviewer'));
    expect((await handOff(ana.agent, id, mia.memberId).expect(200)).body.summary.holder.memberIds).toEqual([mia.memberId]);
    expect((await card(id)).summary.holder.memberIds).toEqual([mia.memberId]);
  });

  it('UC-07 A1: the reviewer commits to a time the API offers; the author sees it; one commitment per round', async () => {
    const { h, team, ana, ben, see, chosen, card, options, commit, stored } = await setup();
    const id = await chosen(7, 'ana');
    h.advance(30); // 10:30 in Bern

    // Never longer than one business day: within an hour, by the end of her day, or an hour into her next one.
    const offered = (await options(ana.agent, id).expect(200)).body.commit;
    expect(offered).toEqual({
      made: null,
      choices: [
        { choice: 'within_1_hour', promisedFor: utc('23', '10:30') },
        { choice: 'end_of_day', promisedFor: utc('23', '16:00') },
        { choice: 'tomorrow_morning', promisedFor: utc('24', '09:00') },
      ],
    });
    await commit(ben.agent, id, 'end_of_day').expect(409).expect((r) => expect(r.body.error).toBe('not_reviewer'));
    await commit(ana.agent, id, 'next_week').expect(400);

    const committed = await commit(ana.agent, id, 'end_of_day').expect(200);
    expect(committed.body.summary).toMatchObject({ state: 'waiting_for_review', holder: { memberIds: [ana.memberId] }, commitment: { by: 'Ana', promisedFor: utc('23', '16:00'), mine: true } });
    expect(committed.body.summary.allowedActions).not.toContain('commit');
    expect((await card(id, team.agent)).summary.commitment).toEqual({ by: 'Ana', promisedFor: utc('23', '16:00'), mine: false });
    // A commitment is the reviewer's first response.
    expect((await stored(id)).firstResponseMinutes).toBe(30);
    expect((await options(ana.agent, id).expect(200)).body.commit).toEqual({ made: { promisedFor: utc('23', '16:00') }, choices: [] });
    await commit(ana.agent, id, 'tomorrow_morning').expect(409).expect((r) => expect(r.body).toMatchObject({ error: 'already_committed', message: 'You already committed to a time in this round. One commitment per round.' }));

    // Round 2: Ana answered, the author handed back. The earlier commitment is over, and she may commit again.
    h.advance(30);
    const answered = { kind: 'review_submitted' as const, actor: user('ana', 'ana'), at: h.now().toISOString() };
    await see({ iid: 7, reviewers: [{ user: user('ana', 'ana'), state: 'reviewed' }], activity: [answered] });
    h.advance(30);
    await see({ iid: 7, reviewers: [{ user: user('ana', 'ana'), state: 'unreviewed' }], activity: [answered, { kind: 'review_requested', actor: user('teo', 'Teo Admin'), at: h.now().toISOString() }] });
    const second = await card(id, ana.agent);
    expect(second).toMatchObject({ round: 2, summary: { state: 'waiting_for_review', commitment: null } });
    expect(second.summary.allowedActions).toContain('commit');
    await commit(ana.agent, id, 'within_1_hour').expect(200);
  });

  it('UC-07 A1, UC-06 A5: while a commitment stands, nobody can take the MR although the target is missed', async () => {
    const { h, ana, ben, chosen, card, commit } = await setup();
    const id = await chosen(7, 'ana');
    h.advance(200);
    await commit(ana.agent, id, 'end_of_day').expect(200); // 17:00 in Bern
    h.advance(60); // 14:20: the target of four hours is missed
    expect((await card(id, ben.agent)).summary).toMatchObject({ responseMinutesLeft: -20 });
    expect((await card(id, ben.agent)).summary.allowedActions).not.toContain('take');
    await ben.agent.post(`/api/app/merge-requests/${id}/take`).set(CLIENT).send().expect(409).expect((r) => expect(r.body.error).toBe('committed'));
    h.advance(24 * 60); // the commitment is missed
    expect((await card(id, ben.agent)).summary.allowedActions).toContain('take');
  });

  it('UC-07 A2: a snooze hides the MR from the reviewer until their next review window, is private, and does not stop the clock', async () => {
    const { h, team, ana, chosen, card, snooze, queue } = await setup();
    const id = await chosen(7, 'ana');
    // Without review windows there is nothing to snooze to.
    expect((await card(id, ana.agent)).summary.allowedActions).not.toContain('snooze');
    await snooze(ana.agent, id).expect(409).expect((r) => expect(r.body.error).toBe('no_review_window'));

    await ana.agent.put('/api/app/calendar/me/schedule').set(CLIENT).send({ pattern: WEEKDAYS, reviewWindows: ['13:30'] }).expect(200);
    expect((await card(id, ana.agent)).summary.allowedActions).toContain('snooze');
    const snoozed = await snooze(ana.agent, id).expect(200);
    expect(snoozed.body.summary).toMatchObject({ snoozedUntil: utc('23', '12:30'), state: 'waiting_for_review' });
    expect(snoozed.body.summary.allowedActions).not.toContain('snooze');
    expect(await queue(ana.agent)).toMatchObject({ waiting: [], snoozed: [{ id }] });

    // Private: the author sees no snooze, and the response clock runs on.
    h.advance(60);
    expect((await card(id, team.agent)).summary).toMatchObject({ snoozedUntil: null, responseMinutesLeft: 180, holder: { memberIds: [ana.memberId] } });
    expect((await card(id, team.agent)).timeline).toHaveLength(1);

    h.setNow(utc('23', '12:30'));
    expect(await queue(ana.agent)).toMatchObject({ waiting: [{ id }], snoozed: [] });
    expect((await card(id, ana.agent)).summary.snoozedUntil).toBeNull();
  });

  it('UC-07 A3: after a "wrong person" hand-off the reviewer is not offered or picked for this MR again', async () => {
    const { ana, ben, mia, chosen, options, handOff } = await setup();
    const id = await chosen(7, 'ana');
    await handOff(ana.agent, id, ben.memberId, 'wrong_person').expect(200);
    const offered = (await options(ben.agent, id).expect(200)).body.handOff;
    expect(offered.proposed.memberId).toBe(mia.memberId);
    expect(offered.others).toEqual([]);
    expect(offered.notEligible).toEqual(expect.arrayContaining([{ name: 'Ana Member', reason: 'excluded', offUntil: null }]));
    await handOff(ben.agent, id, ana.memberId).expect(409).expect((r) => expect(r.body.error).toBe('not_eligible'));
  });

  it('UC-07 A4: a sparring partner hands off to another partner of the ticket, for this MR only; the plan is unchanged', async () => {
    const { h, team, ana, ben, mia, see, card, options, handOff } = await setup();
    const made = await team.agent.post('/api/app/review-plans').set(CLIENT).send({ projectId: team.projectId, jiraKey: 'PAY-123', mode: 'sparring', people: [{ memberId: ana.memberId }, { memberId: ben.memberId }] }).expect(200);
    const planId = made.body.plan.plan.id as string;
    for (const partner of [ana, ben]) await partner.agent.post(`/api/app/review-plans/${planId}/answer`).set(CLIENT).send({ accept: true }).expect(200);
    const id = await see({ iid: 7 });
    for (let i = 0; i < 5; i += 1) {
      h.advance(1);
      await h.runWorker();
    }
    const [first] = (await card(id)).summary.holder.memberIds as string[];
    const [holder, other] = first === ana.memberId ? [ana, ben] : [ben, ana];

    // The other partner is proposed, not Mia, who is the next developer of the project.
    const offered = (await options(holder.agent, id).expect(200)).body.handOff;
    expect(offered).toMatchObject({ proposed: { memberId: other.memberId }, sparringOn: 'PAY-123' });
    expect(offered.others.map((p: { memberId: string }) => p.memberId)).toEqual([mia.memberId]);
    const after = await handOff(holder.agent, id, other.memberId).expect(200);
    expect(after.body.summary.holder.memberIds).toEqual([other.memberId]);
    const plan = (await team.agent.get(`/api/app/review-plans/${planId}`).expect(200)).body.plan;
    expect(plan.people.map((p: { memberId: string; answer: string }) => [p.memberId, p.answer]).sort()).toEqual([[ana.memberId, 'accepted'], [ben.memberId, 'accepted']].sort());
  });

  it('UC-07 E1: with nobody else eligible the hand-off is refused, and the reviewer can return the MR to "Needs reviewer"', async () => {
    const { h, ana, ben, mia, chosen, card, options, handOff, away } = await setup();
    const id = await chosen(7, 'ana');
    // Returning it is offered only when nobody can take it.
    await handOff(ana.agent, id, null).expect(409).expect((r) => expect(r.body.error).toBe('someone_is_eligible'));
    await away(ben);
    await away(mia);
    const offered = (await options(ana.agent, id).expect(200)).body.handOff;
    expect(offered).toMatchObject({ proposed: null, others: [], canReturn: true });
    expect(offered.notEligible.map((p: { name: string; reason: string }) => [p.name, p.reason]).sort()).toEqual([['Ben Member', 'off'], ['Mia Member', 'off'], ['Teo Admin', 'author']]);
    await handOff(ana.agent, id, ben.memberId).expect(409);

    const returned = await handOff(ana.agent, id, null, 'away').expect(200);
    expect(returned.body.summary).toMatchObject({ state: 'needs_reviewer', holder: { kind: 'nobody' } });
    // Balto does not hand it straight back to the one who returned it.
    for (let i = 0; i < 6; i += 1) {
      h.advance(1);
      await h.runWorker();
    }
    expect((await card(id)).summary).toMatchObject({ state: 'needs_reviewer', nobodyEligible: { backFirstName: expect.any(String) } });
    await chosen(7, 'ana'); // GitLab still shows Ana
    expect((await card(id)).summary.state).toBe('needs_reviewer');
  });

  it('UC-07 E2: after two hand-offs a third is refused, and the MR is listed under "Needs attention"', async () => {
    const { team, ana, ben, mia, chosen, card, options, handOff } = await setup();
    const id = await chosen(7, 'ana');
    const attention = async () => ((await team.agent.get('/api/app/attention').expect(200)).body.handedOffTwice as { id: string }[]).map((m) => m.id);
    await handOff(ana.agent, id, ben.memberId).expect(200);
    expect(await attention()).toEqual([]);
    await handOff(ben.agent, id, mia.memberId).expect(200);
    expect(await attention()).toEqual([id]);

    expect((await options(mia.agent, id).expect(200)).body.handOff).toMatchObject({ handOffs: 2, stopped: true, proposed: null, others: [], canReturn: false });
    const refused = await handOff(mia.agent, id, ana.memberId).expect(409);
    expect(refused.body).toMatchObject({ error: 'handed_off_twice', message: 'This merge request was handed off twice, so Balto stopped reassigning it. It is listed for the admins under Needs attention.' });
    expect((await card(id)).summary).toMatchObject({ holder: { memberIds: [mia.memberId] }, handOffs: 2 });
  });

  it('UC-07: the reviewer\'s actions on an MR of another team are refused as unknown', async () => {
    const { h, chosen, options, commit, handOff, snooze } = await setup();
    const id = await chosen(7, 'ana');
    const other = await h.createTeam({ email: 'eve@other.com', domains: ['other.com'] });
    await options(other.agent, id).expect(404);
    await commit(other.agent, id, 'end_of_day').expect(404);
    await handOff(other.agent, id, null).expect(404);
    await snooze(other.agent, id).expect(404);
  });
});
