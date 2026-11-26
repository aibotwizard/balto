import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { fingerprintOf } from '../../src/intake/intake';
import { CLIENT, GITLAB, createHarness, observation, user } from '../support/harness';

const bearer = (secret: string) => ({ Authorization: `Bearer ${secret}` });
const at = (time: string) => `2026-11-23T${time}:00.000Z`;

describe('UC-04 Track an MR and its holder', () => {
  it('UC-04: an observation is stored unchanged with its sender, and the MR appears with its holder', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const sent = await h.send(team.token.secret, [observation()]).expect(200);
    expect(sent.body.results[0].outcome).toBe('stored');
    const id = sent.body.results[0].mergeRequestId;

    const [event] = await h.store.query('rawEvents', [['mergeRequestId', '==', id]]);
    expect(event?.observation).toEqual(observation());
    expect(event).toMatchObject({ source: 'extension', apiTokenId: team.token.id, teamId: team.teamId });

    const home = await team.agent.get('/api/app/home').expect(200);
    expect(home.body.open).toHaveLength(1);
    // Ready, checks green, no reviewer named: nobody holds it (the error state Phase 1 removes).
    expect(home.body.open[0]).toMatchObject({ reference: '!7', state: 'needs_reviewer', holder: { kind: 'nobody' }, jiraKey: 'PAY-123', projectName: 'api' });
    expect(home.body.open[0].lastSeenBy).toBe('Teo Admin');
  });

  it('UC-04: every MR carries when it was last seen, and is marked stale after 30 minutes', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await h.send(team.token.secret, [observation()]).expect(200);
    const fresh = await team.agent.get('/api/app/home').expect(200);
    expect(fresh.body.open[0].stale).toBe(false);
    expect(fresh.body.open[0].lastSeenAt).toBe(h.now().toISOString());
    h.advance(31);
    const old = await team.agent.get('/api/app/home').expect(200);
    expect(old.body.open[0].stale).toBe(true);
    expect(old.body.counts.stale).toBe(1);
  });

  it('UC-04 step 3: the same observation again stores nothing new and only moves "last seen"', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const first = await h.send(team.token.secret, [observation()]).expect(200);
    const id = first.body.results[0].mergeRequestId;
    h.advance(10);
    // Read another way, by another trigger: still the same observation.
    const again = await h.send(team.token.secret, [observation({ trigger: 'background' })]).expect(200);
    expect(again.body.results[0].outcome).toBe('unchanged');
    expect(await h.store.query('rawEvents', [['mergeRequestId', '==', id]])).toHaveLength(1);
    const card = await team.agent.get(`/api/app/merge-requests/${id}`).expect(200);
    expect(card.body.summary.lastSeenAt).toBe(h.now().toISOString());
  });

  it('UC-04 A1: a draft is tracked under drafts, held by its author', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await team.agent.patch(`/api/app/members/${(await team.agent.get('/api/app/session')).body.member.id}`).set(CLIENT).send({ gitlabUsername: 'teo' }).expect(200);
    await h.send(team.token.secret, [observation({ draft: true })]).expect(200);
    const home = await team.agent.get('/api/app/home').expect(200);
    expect(home.body.open).toHaveLength(0);
    expect(home.body.drafts[0]).toMatchObject({ state: 'draft', holder: { kind: 'author', names: ['Teo Admin'] } });
  });

  it('UC-04: the holder follows the review: reviewer, then author after changes are requested', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const ana = await h.join(team.invite, 'ana@company.com');
    await ana.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ gitlabUsername: 'ana' }).expect(200);
    const reviewer = { user: user('ana', 'Ana Member'), state: 'unreviewed' as const };
    const requested = { kind: 'review_requested' as const, actor: user('teo'), at: at('08:50') };
    const sent = await h.send(team.token.secret, [observation({ reviewers: [reviewer], activity: [requested] })]).expect(200);
    const id = sent.body.results[0].mergeRequestId;
    const waiting = await team.agent.get(`/api/app/merge-requests/${id}`).expect(200);
    expect(waiting.body.summary).toMatchObject({ state: 'waiting_for_review', holder: { kind: 'reviewers', names: ['Ana Member'], memberIds: [ana.memberId] } });

    h.advance(30);
    await h.send(team.token.secret, [
      observation({
        reviewers: [{ ...reviewer, state: 'requested_changes' }],
        activity: [requested, { kind: 'changes_requested', actor: user('ana'), at: at('09:20') }],
        gitlabUpdatedAt: at('09:20'),
      }),
    ]).expect(200);
    const back = await team.agent.get(`/api/app/merge-requests/${id}`).expect(200);
    expect(back.body.summary.state).toBe('with_author');
    expect(back.body.timeline.map((i: { state: string }) => i.state)).toEqual(['waiting_for_review', 'with_author']);
    // GitLab's time decides where the step lands, not the time the observation arrived (step 4).
    expect(back.body.timeline[1].startedAt).toBe(at('09:20'));
  });

  it('UC-04 A2: an MR opened by a service account belongs to its assignee and is tagged agent-authored', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const ana = await h.join(team.invite, 'ana@company.com');
    await ana.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ gitlabUsername: 'ana' }).expect(200);
    await h.send(team.token.secret, [observation({ draft: true, author: user('agent-bot', 'Agent', true), assignees: [user('ana', 'Ana Member')] })]).expect(200);
    const home = await team.agent.get('/api/app/home').expect(200);
    expect(home.body.drafts[0]).toMatchObject({ agentAuthored: true, authorName: 'Ana Member', holder: { kind: 'author', memberIds: [ana.memberId] } });
  });

  it('UC-04 A3: an MR by an author outside the team is tracked and listed for the admin', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await h.send(team.token.secret, [observation({ author: user('guest', 'Guest Dev') })]).expect(200);
    const attention = await team.agent.get('/api/app/attention').expect(200);
    expect(attention.body.authorsOutsideTeam.map((mr: { reference: string }) => mr.reference)).toEqual(['!7']);
  });

  it('UC-04 A4: a change seen late lands at the time GitLab recorded', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    h.setNow('2026-11-24T08:00:00.000Z'); // seen the next morning
    const sent = await h.send(team.token.secret, [
      observation({
        state: 'merged',
        gitlabUpdatedAt: at('16:30'),
        reviewers: [{ user: user('ana'), state: 'approved' }],
        approvedBy: [user('ana')],
        approvalsStillRequired: 0,
        activity: [
          { kind: 'review_requested', actor: user('teo'), at: at('10:00') },
          { kind: 'approved', actor: user('ana'), at: at('15:00') },
          { kind: 'merged', actor: user('teo'), at: at('16:30') },
        ],
      }),
    ]).expect(200);
    const card = await team.agent.get(`/api/app/merge-requests/${sent.body.results[0].mergeRequestId}`).expect(200);
    const timeline = card.body.timeline as { state: string; startedAt: string }[];
    expect(timeline.find((i) => i.state === 'ready_to_merge')?.startedAt).toBe(at('15:00'));
    expect(timeline.find((i) => i.state === 'merged')?.startedAt).toBe(at('16:30'));
  });

  it('UC-04 E1: a request without a valid token is refused', async () => {
    const h = await createHarness();
    await request(h.app).post('/api/v1/observations').send({ observations: [observation()] }).expect(401);
  });

  it('UC-04 E2, E4: an observation older than the stored one is kept but does not change the state', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const sent = await h.send(team.token.secret, [observation({ state: 'merged', gitlabUpdatedAt: at('08:58'), activity: [{ kind: 'merged', actor: user('teo'), at: at('08:58') }] })]).expect(200);
    const id = sent.body.results[0].mergeRequestId;
    h.advance(5);
    await h.send(team.token.secret, [observation({ gitlabUpdatedAt: at('08:40') })]).expect(200); // an older view arrives late
    expect(await h.store.query('rawEvents', [['mergeRequestId', '==', id]])).toHaveLength(2);
    const card = await team.agent.get(`/api/app/merge-requests/${id}`).expect(200);
    expect(card.body.summary.state).toBe('merged');
  });

  it('UC-04 E5: an agent-authored MR with no assignee has no holder and is listed under "Needs owner"', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await h.send(team.token.secret, [observation({ draft: true, author: user('agent-bot', 'Agent', true), assignees: [] })]).expect(200);
    const attention = await team.agent.get('/api/app/attention').expect(200);
    expect(attention.body.needsOwner).toHaveLength(1);
    expect(attention.body.needsOwner[0].holder.kind).toBe('nobody');
  });

  it('UC-04 E6: another GitLab address, an untracked project and an archived project are refused with the reason', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const refused = await h.send(team.token.secret, [
      observation({ gitlabUrl: 'https://gitlab.elsewhere.org', webUrl: 'https://gitlab.elsewhere.org/payments/api/-/merge_requests/7' }),
      observation({ webUrl: 'https://gitlab.elsewhere.org/payments/api/-/merge_requests/7' }),
      observation({ projectPath: 'payments/untracked', webUrl: `${GITLAB}/payments/untracked/-/merge_requests/7` }),
    ]).expect(200);
    expect(refused.body.results.map((r: { outcome: string }) => r.outcome)).toEqual(['refused', 'refused', 'refused']);
    expect(refused.body.results[2].reason).toBe('This project is not tracked, or is archived.');
    expect(await h.store.query('rawEvents', [['teamId', '==', team.teamId]])).toHaveLength(0);

    await team.agent.patch(`/api/app/projects/${team.projectId}`).set(CLIENT).send({ archived: true }).expect(200); // UC-21 A2
    const archived = await h.send(team.token.secret, [observation()]).expect(200);
    expect(archived.body.results[0].outcome).toBe('refused');
  });

  it('UC-04 E6: an unknown field is refused, so no description, comment or diff can come along', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    for (const field of ['description', 'diff', 'comments']) {
      const refused = await request(h.app).post('/api/v1/observations').set(bearer(team.token.secret)).send({ observations: [{ ...observation(), [field]: 'text that must not be stored' }] }).expect(400);
      expect(refused.body).toMatchObject({ error: 'unknown_field', field: `observations.0.${field}` });
    }
    expect(await h.store.query('rawEvents', [['teamId', '==', team.teamId]])).toHaveLength(0);
  });

  it('UC-04: an observation with a missing field is refused', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const { title: _title, ...incomplete } = observation();
    await request(h.app).post('/api/v1/observations').set(bearer(team.token.secret)).send({ observations: [incomplete] }).expect(400);
  });

  it("UC-04: a team's MR is not found by a member of another team, like an unknown one", async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const sent = await h.send(team.token.secret, [observation()]).expect(200);
    const other = await h.createTeam({ email: 'eve@other.com', name: 'Other', domains: [] });
    const theirs = await other.agent.get(`/api/app/merge-requests/${sent.body.results[0].mergeRequestId}`).expect(404);
    const unknown = await other.agent.get('/api/app/merge-requests/nope').expect(404);
    expect(theirs.body).toEqual(unknown.body);
    expect((await other.agent.get('/api/app/home').expect(200)).body.open).toHaveLength(0);
  });

  it('UC-04 step 6: open screens learn of a change through the version they poll', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const before = await team.agent.get('/api/app/changes').expect(200);
    const same = await team.agent.get(`/api/app/changes?since=${before.body.version}`).expect(200);
    expect(same.body.changed).toBe(false);
    await h.send(team.token.secret, [observation()]).expect(200);
    const after = await team.agent.get(`/api/app/changes?since=${before.body.version}`).expect(200);
    expect(after.body.changed).toBe(true);
    await h.anonymous().get('/api/app/changes').expect(401);
  });
});

describe('UC-24 Keep MRs up to date from the browser', () => {
  it('UC-24 A8: an MR that looks as last sent goes as "still the same" and moves only "last seen"', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const first = await h.send(team.token.secret, [observation()]).expect(200);
    const id = first.body.results[0].mergeRequestId;
    h.advance(10);
    const same = { gitlabUrl: GITLAB, projectPath: 'payments/api', iid: 7, webUrl: observation().webUrl, fingerprint: fingerprintOf(observation()), trigger: 'background' };
    const again = await h.send(team.token.secret, [], { stillTheSame: [same] }).expect(200);
    expect(again.body.results).toEqual([{ webUrl: same.webUrl, outcome: 'unchanged', mergeRequestId: id }]);
    expect(await h.store.query('rawEvents', [['mergeRequestId', '==', id]])).toHaveLength(1);
    const card = await team.agent.get(`/api/app/merge-requests/${id}`).expect(200);
    expect(card.body.summary.lastSeenAt).toBe(h.now().toISOString());
  });

  it('UC-24 A8: a "still the same" Balto does not hold is answered "send in full" and changes nothing', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await h.send(team.token.secret, [observation()]).expect(200);
    const before = (await h.store.query('mergeRequests', []))[0];
    h.advance(10);
    const unknown = { gitlabUrl: GITLAB, projectPath: 'payments/api', iid: 7, webUrl: observation().webUrl, fingerprint: '0'.repeat(32), trigger: 'background' };
    const answer = await h.send(team.token.secret, [], { stillTheSame: [unknown, { ...unknown, iid: 8, webUrl: `${GITLAB}/payments/api/-/merge_requests/8` }] }).expect(200);
    expect(answer.body.results.map((r: { outcome: string }) => r.outcome)).toEqual(['send_in_full', 'send_in_full']);
    expect((await h.store.query('mergeRequests', []))[0]?.lastSeenAt).toBe(before?.lastSeenAt);
  });

  it('UC-24 A8, E5: "still the same" passes the same scope check as an observation', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const elsewhere = { gitlabUrl: 'https://gitlab.other.com', projectPath: 'payments/api', iid: 7, webUrl: 'https://gitlab.other.com/payments/api/-/merge_requests/7', fingerprint: '0'.repeat(32), trigger: 'background' };
    const answer = await h.send(team.token.secret, [], { stillTheSame: [elsewhere, { ...elsewhere, gitlabUrl: GITLAB, projectPath: 'payments/web', webUrl: `${GITLAB}/payments/web/-/merge_requests/7` }] }).expect(200);
    expect(answer.body.results.map((r: { outcome: string }) => r.outcome)).toEqual(['refused', 'refused']);
  });

  it('UC-24 A8: a complete snapshot counts MRs sent as "still the same" as seen', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await h.send(team.token.secret, [observation({ iid: 1 }), observation({ iid: 2 })], { complete: true, projectPath: 'payments/api' }).expect(200);
    h.advance(10);
    const same = { gitlabUrl: GITLAB, projectPath: 'payments/api', iid: 2, webUrl: observation({ iid: 2 }).webUrl, fingerprint: fingerprintOf(observation({ iid: 2 })), trigger: 'overview' };
    const next = await h.send(team.token.secret, [observation({ iid: 1 })], { complete: true, projectPath: 'payments/api', stillTheSame: [same] }).expect(200);
    expect(next.body.freshLooks).toEqual([]);
  });

  it('UC-24 A8: the fingerprint is the one the extension computes (shared vector)', () => {
    const vector = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'api', 'fixtures', 'fingerprint-vector.json'), 'utf8'));
    expect(fingerprintOf(vector.observation)).toBe(vector.fingerprint);
  });

  it('UC-24 A8: an unknown field in "still the same" is refused, like in an observation', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const same = { gitlabUrl: GITLAB, projectPath: 'payments/api', iid: 7, webUrl: observation().webUrl, fingerprint: '0'.repeat(32), trigger: 'background', description: 'text' };
    await h.send(team.token.secret, [], { stillTheSame: [same] }).expect(400);
  });

  it('UC-24: a complete snapshot creates the MRs and asks for a look at open MRs it did not contain', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await h.send(team.token.secret, [observation({ iid: 1 }), observation({ iid: 2 })], { complete: true, projectPath: 'payments/api' }).expect(200);
    h.advance(10);
    const next = await h.send(team.token.secret, [observation({ iid: 1 })], { complete: true, projectPath: 'payments/api' }).expect(200);
    expect(next.body.freshLooks).toEqual([{ webUrl: `${GITLAB}/payments/api/-/merge_requests/2`, projectPath: 'payments/api', iid: 2, reason: 'missing_from_snapshot' }]);
  });

  it('UC-24 A4: extensions fetch the fresh looks wanted; a new observation answers one', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await h.send(team.token.secret, [observation({ iid: 1 }), observation({ iid: 2 })], { complete: true, projectPath: 'payments/api' }).expect(200);
    await h.send(team.token.secret, [observation({ iid: 1 })], { complete: true, projectPath: 'payments/api' }).expect(200);
    const wanted = await request(h.app).get('/api/v1/fresh-looks').set(bearer(team.token.secret)).expect(200);
    expect(wanted.body.freshLooks.map((l: { iid: number }) => l.iid)).toEqual([2]);
    await h.send(team.token.secret, [observation({ iid: 2, state: 'merged', gitlabUpdatedAt: at('09:01'), trigger: 'fresh_look' })]).expect(200);
    const after = await request(h.app).get('/api/v1/fresh-looks').set(bearer(team.token.secret)).expect(200);
    expect(after.body.freshLooks).toEqual([]);
  });

  it("UC-24 A4: fresh looks of another team's projects are not handed out", async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await h.send(team.token.secret, [observation({ iid: 1 }), observation({ iid: 2 })], { complete: true, projectPath: 'payments/api' }).expect(200);
    await h.send(team.token.secret, [observation({ iid: 1 })], { complete: true, projectPath: 'payments/api' }).expect(200);
    const other = await h.createTeam({ email: 'eve@other.com', name: 'Other', domains: [] });
    const token = await h.token(other.agent);
    const wanted = await request(h.app).get('/api/v1/fresh-looks').set(bearer(token.secret)).expect(200);
    expect(wanted.body.freshLooks).toEqual([]);
  });

  it('UC-24 E2: "reader out of date" is recorded once per GitLab version and shown under Attention', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const report = { gitlabVersion: '19.0', readerVersion: '1.0.0', detail: 'reviewers' };
    await request(h.app).post('/api/v1/reader-reports').set(bearer(team.token.secret)).send(report).expect(200);
    await request(h.app).post('/api/v1/reader-reports').set(bearer(team.token.secret)).send(report).expect(200);
    const attention = await team.agent.get('/api/app/attention').expect(200);
    expect(attention.body.readerReports).toHaveLength(1);
    expect(attention.body.readerReports[0]).toMatchObject({ gitlabVersion: '19.0', detail: 'reviewers' });
  });

  it('UC-24 E8: the same change reported by two extensions is stored once', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const ana = await h.join(team.invite, 'ana@company.com');
    const hers = await h.token(ana.agent);
    const first = await h.send(team.token.secret, [observation()]).expect(200);
    const second = await h.send(hers.secret, [observation()]).expect(200);
    expect(second.body.results[0].outcome).toBe('unchanged');
    expect(await h.store.query('rawEvents', [['mergeRequestId', '==', first.body.results[0].mergeRequestId]])).toHaveLength(1);
  });

  it('UC-19 E4: when a GitLab username becomes known, MRs seen earlier get their author and reviewer', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const sent = await h.send(team.token.secret, [observation({ draft: true })]).expect(200);
    const id = sent.body.results[0].mergeRequestId;
    expect((await team.agent.get(`/api/app/merge-requests/${id}`).expect(200)).body.authorOutsideTeam).toBe(true);
    const me = (await team.agent.get('/api/app/session')).body.member.id;
    await team.agent.patch(`/api/app/members/${me}`).set(CLIENT).send({ gitlabUsername: 'teo' }).expect(200);
    const after = (await team.agent.get(`/api/app/merge-requests/${id}`).expect(200)).body;
    expect(after.authorOutsideTeam).toBe(false);
    expect(after.summary.holder.memberIds).toEqual([me]);
  });

  it("UC-19 step 6: the username the extension reports applies to the MRs of the same report", async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const sent = await h.send(team.token.secret, [observation({ draft: true })], { gitlabUser: user('teo', 'Teo Admin') }).expect(200);
    const card = await team.agent.get(`/api/app/merge-requests/${sent.body.results[0].mergeRequestId}`).expect(200);
    expect(card.body.authorOutsideTeam).toBe(false);
  });

  it("UC-19 step 6: the extension tells Balto the member's GitLab username, and that it is connected", async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await h.send(team.token.secret, [observation()], { gitlabUser: user('teo', 'Teo Admin') }).expect(200);
    const members = await team.agent.get('/api/app/members').expect(200);
    expect(members.body.members[0]).toMatchObject({ gitlabUsername: 'teo', extensionConnected: true, problems: [] });
  });
});
