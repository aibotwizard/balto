import { describe, expect, it } from 'vitest';
import { CLIENT, GITLAB, createHarness, observation, user } from '../support/harness';

const MR = `${GITLAB}/payments/api/-/merge_requests/12`;

/** A team with one tracked project, its admin Teo, and a second member Ana. No extension anywhere. */
async function teamWithoutExtension() {
  const h = await createHarness();
  const team = await h.teamWithProject();
  const ana = await h.join(team.invite, 'ana@company.com', ['Ana', 'Member']);
  const teoId: string = (await team.agent.get('/api/app/session')).body.member.id;
  return { h, team, ana, teoId };
}

describe('UC-26 Add an MR and record its steps by hand', () => {
  it('UC-26: an MR added by its link is stored as an observation by the member and shown like any MR', async () => {
    const { h, team } = await teamWithoutExtension();
    const added = await team.agent.post('/api/app/merge-requests').set(CLIENT).send({ url: MR, title: 'Retry failed payouts', jiraKey: 'pay-123' }).expect(200);
    expect(added.body.created).toBe(true);
    const mr = added.body.mergeRequest.summary;
    expect(mr).toMatchObject({ reference: '!12', title: 'Retry failed payouts', jiraKey: 'PAY-123', state: 'needs_reviewer', enteredByHand: 'Teo Admin', lastSeenBy: 'Teo Admin', stale: false });
    expect(mr.webUrl).toBe(MR);

    // Stored unchanged and attributed to the member, without a token (constitution article 11).
    const [event] = await h.store.query('rawEvents', [['mergeRequestId', '==', mr.id]]);
    expect(event).toMatchObject({ source: 'by_hand', reportedBy: expect.any(String), apiTokenId: null });
    expect(event?.observation).toMatchObject({ trigger: 'by_hand', title: 'Retry failed payouts', jiraKeys: ['PAY-123'] });

    const home = await team.agent.get('/api/app/home').expect(200);
    expect(home.body.open.map((m: { id: string }) => m.id)).toEqual([mr.id]);
  });

  it('UC-26: recorded steps drive the holder and the timeline: review requested, changes, hand back, approved, merged', async () => {
    const { h, team, ana, teoId } = await teamWithoutExtension();
    const id: string = (await team.agent.post('/api/app/merge-requests').set(CLIENT).send({ url: MR }).expect(200)).body.mergeRequest.summary.id;
    const step = (agent: typeof team.agent, body: Record<string, unknown>) => agent.post(`/api/app/merge-requests/${id}/steps`).set(CLIENT).send(body);

    h.advance(5);
    const requested = await step(team.agent, { step: 'request_review', reviewerIds: [ana.memberId] }).expect(200);
    expect(requested.body.summary).toMatchObject({ state: 'waiting_for_review', holder: { kind: 'reviewers', names: ['Ana Member'], memberIds: [ana.memberId] } });

    h.advance(30);
    const changes = await step(ana.agent, { step: 'changes_requested' }).expect(200);
    expect(changes.body.summary).toMatchObject({ state: 'with_author', holder: { kind: 'author', memberIds: [teoId] } });
    expect(changes.body.summary.allowedActions).toContain('step:hand_back');

    h.advance(20);
    const back = await step(team.agent, { step: 'hand_back' }).expect(200);
    expect(back.body.round).toBe(2);
    expect(back.body.summary.state).toBe('waiting_for_review');

    h.advance(10);
    const approved = await step(ana.agent, { step: 'approved' }).expect(200);
    expect(approved.body.summary).toMatchObject({ state: 'ready_to_merge', holder: { kind: 'author' } });

    const merged = await step(team.agent, { step: 'merged' }).expect(200);
    expect(merged.body.summary.state).toBe('merged');
    expect(merged.body.timeline.map((i: { state: string }) => i.state)).toEqual(['needs_reviewer', 'waiting_for_review', 'with_author', 'waiting_for_review', 'ready_to_merge', 'merged']);
    // The steps are new observations; none was changed (constitution article 9).
    expect(await h.store.query('rawEvents', [['mergeRequestId', '==', id]])).toHaveLength(6);
  });

  it('UC-26 step 5: each recorded step counts as a fresh look', async () => {
    const { h, team, ana } = await teamWithoutExtension();
    const id: string = (await team.agent.post('/api/app/merge-requests').set(CLIENT).send({ url: MR }).expect(200)).body.mergeRequest.summary.id;
    h.advance(45);
    expect((await team.agent.get(`/api/app/merge-requests/${id}`).expect(200)).body.summary.stale).toBe(true);
    const after = await ana.agent.post(`/api/app/merge-requests/${id}/steps`).set(CLIENT).send({ step: 'set_jira_key', jiraKey: 'PAY-9' }).expect(200);
    expect(after.body.summary).toMatchObject({ stale: false, lastSeenBy: 'Ana Member', lastSeenAt: h.now().toISOString(), jiraKey: 'PAY-9' });
  });

  it('UC-26 A1, A5: with only the link the MR is named after its project and number until a title is set', async () => {
    const { team } = await teamWithoutExtension();
    const added = await team.agent.post('/api/app/merge-requests').set(CLIENT).send({ url: `${MR}/diffs?tab=x` }).expect(200);
    expect(added.body.mergeRequest.summary).toMatchObject({ title: 'api !12', jiraKey: null });
    const id = added.body.mergeRequest.summary.id;
    const titled = await team.agent.post(`/api/app/merge-requests/${id}/steps`).set(CLIENT).send({ step: 'set_title', title: 'Retry failed payouts' }).expect(200);
    expect(titled.body.summary.title).toBe('Retry failed payouts');
  });

  it('UC-26 A2: the Jira key can be set and removed later on the card', async () => {
    const { team } = await teamWithoutExtension();
    const id: string = (await team.agent.post('/api/app/merge-requests').set(CLIENT).send({ url: MR }).expect(200)).body.mergeRequest.summary.id;
    const set = await team.agent.post(`/api/app/merge-requests/${id}/steps`).set(CLIENT).send({ step: 'set_jira_key', jiraKey: 'PAY-123' }).expect(200);
    expect(set.body.summary.jiraKey).toBe('PAY-123');
    const removed = await team.agent.post(`/api/app/merge-requests/${id}/steps`).set(CLIENT).send({ step: 'set_jira_key', jiraKey: null }).expect(200);
    expect(removed.body.summary.jiraKey).toBeNull();
  });

  it('UC-26 A3: adding asks the extensions for a fresh look, and once one reads the MR its readings take precedence', async () => {
    const { h, team } = await teamWithoutExtension();
    const id: string = (await team.agent.post('/api/app/merge-requests').set(CLIENT).send({ url: MR, title: 'Typed by hand' }).expect(200)).body.mergeRequest.summary.id;
    const looks = await h.anonymous().get('/api/v1/fresh-looks').set('Authorization', `Bearer ${team.token.secret}`).expect(200);
    expect(looks.body.freshLooks ?? looks.body).toEqual(expect.arrayContaining([expect.objectContaining({ iid: 12, projectPath: 'payments/api' })]));

    h.advance(5);
    await h.send(team.token.secret, [observation({ iid: 12, title: 'Read from GitLab', draft: true, gitlabUpdatedAt: '2026-11-22T10:00:00.000Z' })]).expect(200);
    const card = await team.agent.get(`/api/app/merge-requests/${id}`).expect(200);
    expect(card.body.summary).toMatchObject({ title: 'Read from GitLab', state: 'draft', enteredByHand: null, allowedActions: [] });
    // The hand entry stays stored; it is only set aside.
    const events = await h.store.query('rawEvents', [['mergeRequestId', '==', id]]);
    expect(events.map((e) => e.source).sort()).toEqual(['by_hand', 'extension']);
  });

  it('UC-26 A4: a member records the review of another member, and the observation stays attributed to the recorder', async () => {
    const { h, team, ana } = await teamWithoutExtension();
    const id: string = (await team.agent.post('/api/app/merge-requests').set(CLIENT).send({ url: MR, authorId: ana.memberId }).expect(200)).body.mergeRequest.summary.id;
    const sam = await h.join((await team.agent.post('/api/app/team/invite-link').set(CLIENT).send({}).expect(200)).body.url.split('/join/')[1], 'sam@company.com', ['Sam', 'Member']);
    await team.agent.post(`/api/app/merge-requests/${id}/steps`).set(CLIENT).send({ step: 'request_review', reviewerIds: [sam.memberId] }).expect(200);
    const approved = await team.agent.post(`/api/app/merge-requests/${id}/steps`).set(CLIENT).send({ step: 'approved', reviewerId: sam.memberId }).expect(200);
    expect(approved.body.summary).toMatchObject({ state: 'ready_to_merge', authorName: 'Ana Member', holder: { kind: 'author', memberIds: [ana.memberId] } });
    const events = await h.store.query('rawEvents', [['mergeRequestId', '==', id]]);
    const teoId = (await team.agent.get('/api/app/session')).body.member.id;
    expect(new Set(events.map((e) => e.reportedBy))).toEqual(new Set([teoId]));
  });

  it('UC-26 E1: an address that is not an MR on the team GitLab is refused', async () => {
    const { team } = await teamWithoutExtension();
    for (const url of ['https://github.com/a/b/pull/1', `${GITLAB}/payments/api`, 'not a link']) {
      const refused = await team.agent.post('/api/app/merge-requests').set(CLIENT).send({ url }).expect(400);
      expect(refused.body).toMatchObject({ error: 'invalid_mr_address', field: 'url' });
    }
  });

  it('UC-26 E2: an MR in a project the team does not track is refused with the way to add it', async () => {
    const { team } = await teamWithoutExtension();
    const refused = await team.agent.post('/api/app/merge-requests').set(CLIENT).send({ url: `${GITLAB}/other/web/-/merge_requests/3` }).expect(409);
    expect(refused.body).toMatchObject({ error: 'project_not_tracked' });
  });

  it('UC-26 E3: an MR Balto already follows is not added again', async () => {
    const { h, team } = await teamWithoutExtension();
    const first = await team.agent.post('/api/app/merge-requests').set(CLIENT).send({ url: MR }).expect(200);
    const again = await team.agent.post('/api/app/merge-requests').set(CLIENT).send({ url: MR, title: 'Other' }).expect(200);
    expect(again.body).toMatchObject({ created: false, mergeRequest: { summary: { id: first.body.mergeRequest.summary.id, title: 'api !12' } } });
    expect(await h.store.query('rawEvents', [['mergeRequestId', '==', first.body.mergeRequest.summary.id]])).toHaveLength(1);
  });

  it('UC-26 E4: a step that does not fit the MR is refused with the reason', async () => {
    const { team, ana, teoId } = await teamWithoutExtension();
    const id: string = (await team.agent.post('/api/app/merge-requests').set(CLIENT).send({ url: MR }).expect(200)).body.mergeRequest.summary.id;
    const step = (agent: typeof team.agent, body: Record<string, unknown>) => agent.post(`/api/app/merge-requests/${id}/steps`).set(CLIENT).send(body);

    expect((await step(ana.agent, { step: 'approved' }).expect(409)).body.message).toBe('Nobody is reviewing this MR. Request a review first.');
    expect((await step(team.agent, { step: 'request_review', reviewerIds: [] }).expect(400)).body.error).toBe('no_reviewer');
    expect((await step(team.agent, { step: 'request_review', reviewerIds: [teoId] }).expect(400)).body.error).toBe('author_reviews');
    await step(team.agent, { step: 'request_review', reviewerIds: [ana.memberId] }).expect(200);
    expect((await step(team.agent, { step: 'approved' }).expect(409)).body.message).toBe('The author cannot review their own MR.');
    await step(team.agent, { step: 'merged' }).expect(200);
    expect((await step(ana.agent, { step: 'approved' }).expect(409)).body.message).toBe('This MR is merged.');
  });

  it('UC-26 E5: steps are refused on an MR an extension reads', async () => {
    const { h, team } = await teamWithoutExtension();
    const sent = await h.send(team.token.secret, [observation({ iid: 12 })]).expect(200);
    const id = sent.body.results[0].mergeRequestId;
    const refused = await team.agent.post(`/api/app/merge-requests/${id}/steps`).set(CLIENT).send({ step: 'merged' }).expect(409);
    expect(refused.body.message).toBe('An extension reads this MR from GitLab. Change it in GitLab and it shows here within minutes.');
  });

  it('UC-26 E6: a Jira key that is not a key is refused', async () => {
    const { team } = await teamWithoutExtension();
    const refused = await team.agent.post('/api/app/merge-requests').set(CLIENT).send({ url: MR, jiraKey: 'UTF 8' }).expect(400);
    expect(refused.body).toMatchObject({ error: 'invalid_jira_key', field: 'jiraKey', message: 'A Jira key looks like PAY-123.' });
  });

  it('UC-26: a token cannot send an observation marked as entered by hand', async () => {
    const { h, team } = await teamWithoutExtension();
    const sent = await h.send(team.token.secret, [observation({ trigger: 'by_hand', author: user('teo') })]).expect(200);
    expect(sent.body.results[0]).toMatchObject({ outcome: 'refused', reason: 'Only the Balto app records steps by hand.' });
  });
});
