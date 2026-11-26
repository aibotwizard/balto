import { describe, expect, it } from 'vitest';
import { C, type AuditDoc, type ReviewerAssignmentDoc } from '../../src/core/model';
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

type Person = { agent: Agent; memberId: string };
type Row = { id: string; reference: string; nextAction: string | null; allowedActions: string[] };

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
  const reviewer = (username: string, state: 'unreviewed' | 'requested_changes' | 'approved' = 'unreviewed') => [{ user: user(username, username), state }];
  /** An MR on which the author set the reviewer in GitLab. */
  const chosen = (iid: number, username: string, extra: Parameters<typeof observation>[0] = {}) => see({ iid, reviewers: reviewer(username), ...extra });
  /** The reviewer asked for changes: the MR is back with its author. */
  const changesRequested = (iid: number, username: string) =>
    see({ iid, reviewers: reviewer(username, 'requested_changes'), activity: [{ kind: 'changes_requested', actor: user(username, username), at: h.now().toISOString() }] });
  const approved = (iid: number, username: string) =>
    see({ iid, reviewers: reviewer(username, 'approved'), approvedBy: [user(username, username)], approvalsStillRequired: 0, activity: [{ kind: 'approved', actor: user(username, username), at: h.now().toISOString() }] });
  const card = async (id: string, agent: Agent = team.agent) => (await agent.get(`/api/app/merge-requests/${id}`).expect(200)).body;
  const mine = async (agent: Agent = team.agent) => (await agent.get('/api/app/mine').expect(200)).body as { yourMove: Row[]; waitingOnOthers: Row[]; drafts: Row[] };
  const options = (agent: Agent, id: string) => agent.get(`/api/app/merge-requests/${id}/author-options`);
  const act = (agent: Agent, id: string, action: 'nudge' | 'reassign' | 'urgent' | 'hand-back', body: Record<string, unknown> = {}) =>
    agent.post(`/api/app/merge-requests/${id}/${action}`).set(CLIENT).send(body);
  const away = (person: Person) => person.agent.post('/api/app/calendar/away').set(CLIENT).send({ until: '2026-11-24' }).expect(200);
  return { h, team, teoId, ana, ben, mia, see, chosen, changesRequested, approved, card, mine, options, act, away, reviewer };
}

describe('UC-08 See what blocks me and unblock it', () => {
  it('UC-08 main flow step 1, A3, A4: "My MRs" lists the member\'s own MRs by whose move it is, each with one next action the API chose', async () => {
    const { h, ana, see, chosen, changesRequested, approved, mine, reviewer } = await setup();
    const waiting = await chosen(1, 'ana');
    const draft = await see({ iid: 2, draft: true });
    await chosen(3, 'ana');
    h.advance(20);
    const answered = await changesRequested(3, 'ana');
    await chosen(4, 'ben');
    h.advance(10);
    const ready = await approved(4, 'ben');
    h.advance(5);
    const failed = await see({ iid: 6, pipeline: 'failed' });
    // An MR of someone else is not one of mine.
    await see({ iid: 5, author: user('ana', 'Ana Member'), reviewers: reviewer('ben') });

    const list = await mine();
    // Your move: longest held first.
    expect(list.yourMove.map((r) => [r.id, r.nextAction])).toEqual([[answered, 'hand_back'], [ready, 'merge_in_gitlab'], [failed, 'fix_pipeline']]);
    expect(list.waitingOnOthers.map((r) => [r.id, r.nextAction])).toEqual([[waiting, null]]);
    expect(list.waitingOnOthers[0]?.allowedActions).not.toContain('nudge');
    expect(list.drafts.map((r) => r.id)).toEqual([draft]);
    expect((await mine(ana.agent)).waitingOnOthers.map((r) => r.reference)).toEqual(['!5']);
  });

  it('UC-08 step 1: MRs that wait on others are ordered past target first, then least time left', async () => {
    const { h, chosen, mine } = await setup();
    const late = await chosen(1, 'ana');
    h.advance(200);
    const sooner = await chosen(2, 'ben');
    h.advance(30);
    const later = await chosen(3, 'mia');
    h.advance(20); // !1 is 10 minutes past its target
    expect((await mine()).waitingOnOthers.map((r) => r.id)).toEqual([late, sooner, later]);
    expect((await mine()).waitingOnOthers.map((r) => r.nextAction)).toEqual(['nudge', null, null]);
  });

  it('UC-08 step 2, A1: "Nudge" is refused before the target with the time left, and afterwards is recorded once', async () => {
    const { h, team, teoId, ana, ben, chosen, card, act } = await setup();
    const id = await chosen(7, 'ana');
    h.advance(1);
    expect((await card(id)).summary).toMatchObject({ mine: true, nextAction: null, nudgedAt: null });
    const early = await act(team.agent, id, 'nudge').expect(409);
    expect(early.body).toMatchObject({ error: 'target_not_missed', message: 'Ana has 3 h 59 min left on the response target.' });

    h.advance(240);
    expect((await card(id)).summary).toMatchObject({ nextAction: 'nudge', responseMinutesLeft: -1 });
    expect((await card(id)).summary.allowedActions).toContain('nudge');
    // Only the author or the accountable human can nudge, and the reviewer is not offered it.
    expect((await card(id, ana.agent)).summary).toMatchObject({ mine: false, nextAction: null });
    await act(ben.agent, id, 'nudge').expect(409).expect((r) => expect(r.body.error).toBe('not_author'));

    const nudged = await act(team.agent, id, 'nudge').expect(200);
    expect(nudged.body.summary).toMatchObject({ nudgedAt: utc('23', '13:01'), nextAction: null, holder: { memberIds: [ana.memberId] } });
    expect(nudged.body.summary.allowedActions).not.toContain('nudge');
    // Everyone sees that a nudge went out.
    expect((await card(id, ana.agent)).summary.nudgedAt).toBe(utc('23', '13:01'));
    await act(team.agent, id, 'nudge').expect(409).expect((r) => expect(r.body.error).toBe('already_nudged'));
    const audit = (await h.store.query<AuditDoc>(C.audit, [['teamId', '==', team.teamId]])).filter((a) => a.action === 'nudged');
    expect(audit).toMatchObject([{ target: `mr:${id}`, cause: `member:${teoId}` }]);
  });

  it('UC-08 steps 3 and 4: after the buffer the author is offered the next developer, and the reassignment gives them the MR with a fresh clock', async () => {
    const { h, team, ana, ben, mia, teoId, chosen, card, options, act } = await setup();
    await chosen(1, 'mia'); // Mia has a review assigned today, so Ben is next
    const id = await chosen(7, 'ana');
    h.advance(241);
    await act(team.agent, id, 'nudge').expect(200);
    h.advance(118);
    expect((await card(id)).summary.allowedActions).not.toContain('reassign');
    await act(team.agent, id, 'reassign', { to: ben.memberId }).expect(409).expect((r) => expect(r.body.error).toBe('too_early'));

    h.advance(2); // the buffer of two hours since the nudge has passed
    expect((await card(id)).summary).toMatchObject({ nextAction: 'reassign' });
    const offered = (await options(team.agent, id).expect(200)).body.reassign;
    expect(offered).toMatchObject({ current: ['Ana'], proposed: { memberId: ben.memberId, name: 'Ben Member', assignedToday: 0 }, others: [{ memberId: mia.memberId }] });
    await act(team.agent, id, 'reassign', { to: ana.memberId }).expect(409).expect((r) => expect(r.body.error).toBe('not_eligible'));
    await act(ben.agent, id, 'reassign', { to: ben.memberId }).expect(409).expect((r) => expect(r.body.error).toBe('not_author'));

    const after = await act(team.agent, id, 'reassign', { to: ben.memberId }).expect(200);
    expect(after.body.summary).toMatchObject({ holder: { memberIds: [ben.memberId] }, responseMinutesLeft: 240, nudgedAt: null, nextAction: null, reviewerReason: 'Teo reassigned it to Ben.' });
    expect((await card(id, ben.agent)).summary.reviewerReason).toBe('Teo reassigned it to you.');
    await chosen(7, 'ana'); // GitLab still shows Ana: the reassignment stands
    expect((await card(id)).summary.holder.memberIds).toEqual([ben.memberId]);
    const assignments = await h.store.query<ReviewerAssignmentDoc>(C.reviewerAssignments, [['mergeRequestId', '==', id]]);
    expect(assignments.find((a) => a.memberId === ben.memberId)).toMatchObject({ cause: 'reassigned_by_author', route: 'anyone' });
    const audit = (await h.store.query<AuditDoc>(C.audit, [['teamId', '==', team.teamId]])).filter((a) => a.cause === 'reassigned_by_author');
    expect(audit).toMatchObject([{ target: `mr:${id}`, detail: { memberId: ben.memberId, by: teoId, previous: [ana.memberId] } }]);
  });

  it('UC-08 step 3: without a nudge, reassignment is offered once the buffer after the target has passed', async () => {
    const { h, chosen, card } = await setup();
    const id = await chosen(7, 'ana');
    h.advance(359);
    expect((await card(id)).summary.nextAction).toBe('nudge');
    h.advance(1);
    expect((await card(id)).summary.nextAction).toBe('reassign');
    expect((await card(id)).summary.allowedActions).toEqual(expect.arrayContaining(['nudge', 'reassign']));
  });

  it('UC-07 E3: a missed commitment offers the author the reassignment at once, without the buffer', async () => {
    const { h, team, ana, ben, chosen, card, act } = await setup();
    const id = await chosen(7, 'ana');
    h.advance(10);
    await ana.agent.post(`/api/app/merge-requests/${id}/commit`).set(CLIENT).send({ choice: 'within_1_hour' }).expect(200);
    h.advance(300); // past the target, and the commitment stood: no nudge
    expect((await card(id)).summary.nextAction).toBe('reassign');
    await act(team.agent, id, 'reassign', { to: ben.memberId }).expect(200);

    const kept = await chosen(8, 'ana');
    h.advance(10);
    await ana.agent.post(`/api/app/merge-requests/${kept}/commit`).set(CLIENT).send({ choice: 'end_of_day' }).expect(200);
    h.advance(30);
    // While a commitment stands, the author neither nudges nor reassigns.
    expect((await card(kept)).summary).toMatchObject({ nextAction: null, commitment: { by: 'Ana' } });
    await act(team.agent, kept, 'nudge').expect(409);
    await act(team.agent, kept, 'reassign', { to: ben.memberId }).expect(409);
  });

  it('UC-08 A2: the author marks an MR urgent with a reason; it is counted and the team sees it', async () => {
    const { team, ana, ben, chosen, card, options, act } = await setup();
    const id = await chosen(7, 'ana');
    expect((await card(id)).summary.allowedActions).toContain('mark_urgent');
    expect((await options(team.agent, id).expect(200)).body.urgent).toEqual({ thisMonth: 0 });
    await act(team.agent, id, 'urgent', {}).expect(400);
    await act(team.agent, id, 'urgent', { reason: 'it is late' }).expect(400);
    await act(ben.agent, id, 'urgent', { reason: 'incident' }).expect(409).expect((r) => expect(r.body.error).toBe('not_author'));

    const marked = await act(team.agent, id, 'urgent', { reason: 'incident' }).expect(200);
    expect(marked.body.summary).toMatchObject({ urgent: { reason: 'incident' }, holder: { memberIds: [ana.memberId] } });
    expect(marked.body.summary.allowedActions).not.toContain('mark_urgent');
    expect((await card(id, ben.agent)).summary.urgent).toEqual({ reason: 'incident' });
    await act(team.agent, id, 'urgent', { reason: 'blocks_several' }).expect(409).expect((r) => expect(r.body.error).toBe('already_urgent'));

    // The next sheet says how often the team used it this month.
    const other = await chosen(8, 'ben');
    expect((await options(team.agent, other).expect(200)).body.urgent).toEqual({ thisMonth: 1 });
  });

  it('UC-08 E2: an action on an MR that changed a moment ago is refused with the new state, and nothing changes', async () => {
    const { h, team, ben, chosen, approved, card, act } = await setup();
    const id = await chosen(7, 'ana');
    h.advance(400);
    expect((await card(id)).summary.nextAction).toBe('reassign');
    await approved(7, 'ana');
    await act(team.agent, id, 'nudge').expect(409).expect((r) => expect(r.body).toMatchObject({ error: 'changed', message: 'Approved a moment ago. Nothing was sent.' }));
    await act(team.agent, id, 'reassign', { to: ben.memberId }).expect(409).expect((r) => expect(r.body).toMatchObject({ error: 'changed', message: 'Approved a moment ago. Nothing was reassigned.' }));
    expect((await card(id)).summary).toMatchObject({ state: 'ready_to_merge', nudgedAt: null, nextAction: 'merge_in_gitlab' });
  });

  it('UC-08: the author\'s actions on an MR of another team are refused as unknown', async () => {
    const { h, chosen, options, act } = await setup();
    const id = await chosen(7, 'ana');
    const other = await h.createTeam({ email: 'eve@other.com', domains: ['other.com'] });
    await options(other.agent, id).expect(404);
    for (const action of ['nudge', 'reassign', 'urgent', 'hand-back'] as const) await act(other.agent, id, action, action === 'urgent' ? { reason: 'incident' } : action === 'reassign' ? { to: 'x' } : {}).expect(404);
    expect((await other.agent.get('/api/app/mine').expect(200)).body).toMatchObject({ yourMove: [], waitingOnOthers: [], drafts: [] });
  });
});

describe('UC-10 Hand an MR back after changes', () => {
  it('UC-10 main flow: the author sees who asked for changes, and "Hand back" returns the MR to the same reviewer with a new round and clock', async () => {
    const { h, team, ana, ben, chosen, changesRequested, card, options, act } = await setup();
    const id = await chosen(7, 'ana');
    h.advance(30);
    await changesRequested(7, 'ana');
    h.advance(45);
    const before = await card(id);
    expect(before).toMatchObject({ round: 1, summary: { state: 'with_author', answeredBy: ['Ana'], nextAction: 'hand_back', mine: true } });
    expect(before.summary.allowedActions).toContain('hand_back');
    expect((await card(id, ana.agent)).summary.allowedActions).not.toContain('hand_back');
    expect((await options(team.agent, id).expect(200)).body.handBack).toEqual({ to: ['Ana'], away: false, proposed: null });
    await act(ben.agent, id, 'hand-back').expect(409).expect((r) => expect(r.body.error).toBe('not_author'));

    const back = await act(team.agent, id, 'hand-back').expect(200);
    expect(back.body).toMatchObject({ round: 2, summary: { state: 'waiting_for_review', holder: { memberIds: [ana.memberId] }, responseMinutesLeft: 240, answeredBy: [], nextAction: null } });
    // GitLab still shows "requested changes": the hand-back stands (E2), and there is nothing to hand back twice.
    await changesRequested(7, 'ana');
    expect((await card(id)).round).toBe(2);
    await act(team.agent, id, 'hand-back').expect(409).expect((r) => expect(r.body.error).toBe('changed'));
  });

  it('UC-10 A3: when the reviewer is away, Balto proposes another reviewer for the new round', async () => {
    const { h, team, ana, ben, chosen, changesRequested, card, options, act, away } = await setup();
    await chosen(1, 'mia');
    const id = await chosen(7, 'ana');
    h.advance(30);
    await changesRequested(7, 'ana');
    // Not away: the round goes back to Ana and nobody else can be named.
    await act(team.agent, id, 'hand-back', { to: ben.memberId }).expect(409).expect((r) => expect(r.body.error).toBe('reviewer_is_here'));
    await away(ana);
    expect((await options(team.agent, id).expect(200)).body.handBack).toMatchObject({ to: ['Ana'], away: true, proposed: { memberId: ben.memberId, name: 'Ben Member' } });

    const back = await act(team.agent, id, 'hand-back', { to: ben.memberId }).expect(200);
    expect(back.body).toMatchObject({ round: 2, summary: { state: 'waiting_for_review', holder: { memberIds: [ben.memberId] }, reviewerReason: 'Teo reassigned it to Ben.' } });
    const assignments = await h.store.query<ReviewerAssignmentDoc>(C.reviewerAssignments, [['mergeRequestId', '==', id]]);
    expect(assignments.find((a) => a.memberId === ben.memberId)).toMatchObject({ cause: 'holder_went_away' });
    expect((await card(id)).round).toBe(2);
  });
});
