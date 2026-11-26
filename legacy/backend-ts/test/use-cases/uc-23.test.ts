import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../../src/db/memory_store';
import { CLIENT, createHarness, observation, user } from '../support/harness';

const bearer = (secret: string) => ({ Authorization: `Bearer ${secret}` });

describe('UC-23 Create and manage API tokens', () => {
  it('UC-23: a token starts with balto_, is shown once and is stored as a hash', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const token = await h.token(team.agent);
    expect(token.secret.startsWith('balto_')).toBe(true);
    const list = await team.agent.get('/api/app/tokens').expect(200);
    expect(list.body.tokens).toHaveLength(1);
    expect(list.body.tokens[0]).toMatchObject({ name: 'Chrome on my laptop', rights: ['sync', 'read'], state: 'active', mine: true });
    expect(JSON.stringify(list.body)).not.toContain(token.secret.slice(6, 20));
    if (h.store instanceof MemoryStore) expect(h.store.dump()).not.toContain(token.secret.slice(6));
  });

  it('UC-23: the extension connects and learns the member, the team and its GitLab address', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const me = await request(h.app).get('/api/v1/me').set(bearer(team.token.secret)).expect(200);
    expect(me.body.member).toMatchObject({ firstName: 'Teo', role: 'admin' });
    expect(me.body.team).toMatchObject({ name: 'Payments', gitlabUrl: 'https://gitlab.company.com' });
    expect(me.body.projects).toEqual([{ id: team.projectId, gitlabPath: 'payments/api' }]);
  });

  it('UC-23: the default expiry is 90 days and the longest one year', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const day = 24 * 60 * 60 * 1000;
    const standard = await team.agent.post('/api/app/tokens').set(CLIENT).send({ name: 'a', rights: ['sync'] }).expect(200);
    expect(Date.parse(standard.body.token.expiresAt) - h.now().getTime()).toBe(90 * day);
    await team.agent.post('/api/app/tokens').set(CLIENT).send({ name: 'b', rights: ['sync'], expiresInDays: 366 }).expect(400);
    const year = await team.agent.post('/api/app/tokens').set(CLIENT).send({ name: 'c', rights: ['sync'], expiresInDays: 365 }).expect(200);
    expect(Date.parse(year.body.token.expiresAt) - h.now().getTime()).toBe(365 * day);
  });

  it('UC-23: rights are enforced: a Read token cannot send, a Sync token cannot read an MR', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const read = await h.token(team.agent, ['read'], 'reader');
    const sync = await h.token(team.agent, ['sync'], 'sender');
    const refused = await h.send(read.secret, [observation()]).expect(403);
    expect(refused.body.error).toBe('right_missing');
    await h.send(sync.secret, [observation()]).expect(200);
    await request(h.app).get('/api/v1/merge-requests').query({ url: observation().webUrl }).set(bearer(sync.secret)).expect(403);
    await request(h.app).get('/api/v1/merge-requests').query({ url: observation().webUrl }).set(bearer(read.secret)).expect(200);
  });

  it('UC-23: a token cannot call the app API: no tokens, no team settings', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const token = await h.token(team.agent);
    await request(h.app).post('/api/app/tokens').set(CLIENT).set(bearer(token.secret)).send({ name: 'x', rights: ['sync'] }).expect(401);
    await request(h.app).get('/api/app/team').set(bearer(token.secret)).expect(401);
    await request(h.app).get('/api/app/members').set(bearer(token.secret)).expect(401);
  });

  it('UC-23 E1, E2: an expired, a revoked, a wrong and a missing token get the same refusal', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const revoked = await h.token(team.agent, ['sync'], 'revoked');
    await team.agent.delete(`/api/app/tokens/${revoked.id}`).set(CLIENT).expect(200);
    const expiring = await team.agent.post('/api/app/tokens').set(CLIENT).send({ name: 'short', rights: ['sync'], expiresInDays: 1 }).expect(200);
    h.advance(25 * 60);
    const answers = await Promise.all([
      request(h.app).get('/api/v1/me').set(bearer(revoked.secret)),
      request(h.app).get('/api/v1/me').set(bearer(expiring.body.secret)),
      request(h.app).get('/api/v1/me').set(bearer('balto_wrong')),
      request(h.app).get('/api/v1/me').set(bearer('not-a-balto-token')),
      request(h.app).get('/api/v1/me'),
    ]);
    for (const answer of answers) {
      expect(answer.status).toBe(401);
      expect(answer.body).toEqual(answers[0]?.body);
    }
  });

  it('UC-23 E4: when a member is removed from the team, all their tokens stop working', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const ana = await h.join(team.invite, 'ana@company.com');
    const first = await h.token(ana.agent, ['sync', 'read'], 'Chrome on my laptop');
    const second = await h.token(ana.agent, ['read'], 'Script');
    await request(h.app).get('/api/v1/me').set(bearer(first.secret)).expect(200);
    const unknown = await request(h.app).get('/api/v1/me').set(bearer('balto_wrong')).expect(401);
    // Removing a member has no endpoint before T1.13, so the removal is written directly.
    await h.store.update('members', ana.memberId, { status: 'removed' });
    for (const secret of [first.secret, second.secret]) {
      const refused = await request(h.app).get('/api/v1/me').set(bearer(secret)).expect(401);
      expect(refused.body).toEqual(unknown.body);
    }
    expect((await h.send(first.secret, [observation()])).status).toBe(401);
    // The admin's token still works.
    await request(h.app).get('/api/v1/me').set(bearer(team.token.secret)).expect(200);
  });

  it('UC-23 A2: another application uses a token the same way, and what it sends is recorded as done by that member', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const ana = await h.join(team.invite, 'ana@company.com');
    const script = await h.token(ana.agent, ['sync', 'read'], 'Review plan script');
    // A plain HTTP client: the token is all it sends besides the body.
    const sent = await request(h.app).post('/api/v1/observations').set(bearer(script.secret)).send({ observations: [observation()] }).expect(200);
    expect(sent.body.results[0].outcome).toBe('stored');
    const [event] = await h.store.query('rawEvents', [['mergeRequestId', '==', sent.body.results[0].mergeRequestId]]);
    expect(event).toMatchObject({ reportedBy: ana.memberId, apiTokenId: script.id, teamId: team.teamId });
    // Nothing in the body can name another sender: the batch has a closed schema.
    await request(h.app).post('/api/v1/observations').set(bearer(script.secret)).send({ observations: [observation({ iid: 8 })], reportedBy: 'someone-else' }).expect(400);
    // It reads with the same token.
    const read = await request(h.app).get('/api/v1/merge-requests').query({ url: observation().webUrl }).set(bearer(script.secret)).expect(200);
    expect(read.body.summary.reference).toBe('!7');
  });

  it('UC-23 E3: too many requests slow the token down, with the wait stated', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const token = await h.token(team.agent);
    let limited: request.Response | undefined;
    for (let i = 0; i < 301 && !limited; i += 1) {
      const answer = await request(h.app).get('/api/v1/fresh-looks').set(bearer(token.secret));
      if (answer.status === 429) limited = answer;
    }
    expect(limited?.body.error).toBe('too_many_requests');
    expect(Number(limited?.headers['retry-after'])).toBeGreaterThan(0);
    h.advance(1);
    await request(h.app).get('/api/v1/fresh-looks').set(bearer(token.secret)).expect(200);
  });

  it('UC-23 E6: an eleventh active token is refused until one is revoked', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const first = await h.token(team.agent, ['sync'], 'token 1');
    for (let i = 2; i <= 10; i += 1) await h.token(team.agent, ['sync'], `token ${i}`);
    const refused = await team.agent.post('/api/app/tokens').set(CLIENT).send({ name: 'token 11', rights: ['sync'] }).expect(409);
    expect(refused.body.error).toBe('too_many_tokens');
    await team.agent.delete(`/api/app/tokens/${first.id}`).set(CLIENT).expect(200);
    await team.agent.post('/api/app/tokens').set(CLIENT).send({ name: 'token 11', rights: ['sync'] }).expect(200);
  });

  it('UC-23 A3: a token that expires within seven days is marked', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    await team.agent.post('/api/app/tokens').set(CLIENT).send({ name: 'short', rights: ['sync'], expiresInDays: 5 }).expect(200);
    const list = await team.agent.get('/api/app/tokens').expect(200);
    expect(list.body.tokens[0].state).toBe('expiring');
  });

  it("UC-23 A4: an admin sees the team's tokens without values and can revoke any; a member cannot", async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const ana = await h.join(team.invite, 'ana@company.com');
    const hers = await h.token(ana.agent, ['sync'], "Ana's laptop");
    const overview = await team.agent.get('/api/app/tokens?scope=team').expect(200);
    expect(overview.body.tokens.map((t: { memberName: string }) => t.memberName)).toEqual(['Ana Member']);
    expect(JSON.stringify(overview.body)).not.toContain(hers.secret.slice(6, 20));
    await ana.agent.get('/api/app/tokens?scope=team').expect(403);
    await team.agent.delete(`/api/app/tokens/${hers.id}`).set(CLIENT).expect(200);
    await request(h.app).get('/api/v1/me').set(bearer(hers.secret)).expect(401);
  });

  it("UC-23: a member cannot revoke another member's token", async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const ana = await h.join(team.invite, 'ana@company.com');
    const admins = await h.token(team.agent);
    await ana.agent.delete(`/api/app/tokens/${admins.id}`).set(CLIENT).expect(404);
  });

  it('UC-23 E5: an admin sets aside what a token sent, and the timelines are rebuilt without it', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const ana = await h.join(team.invite, 'ana@company.com');
    await ana.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ gitlabUsername: 'ana' }).expect(200);
    const leaked = await h.token(ana.agent, ['sync'], 'leaked');
    const sent = await h.send(team.token.secret, [observation({ draft: true })]).expect(200);
    const id = sent.body.results[0].mergeRequestId;
    const before = h.now().toISOString();
    h.advance(10);
    // The leaked token claims the MR was merged.
    await h.send(leaked.secret, [observation({ state: 'merged', gitlabUpdatedAt: '2026-11-23T09:05:00.000Z', activity: [{ kind: 'merged', actor: user('ana'), at: '2026-11-23T09:05:00.000Z' }] })]).expect(200);
    expect((await team.agent.get(`/api/app/merge-requests/${id}`).expect(200)).body.summary.state).toBe('merged');

    await ana.agent.post(`/api/app/tokens/${leaked.id}/exclusion`).set(CLIENT).send({ excludedFrom: before }).expect(403);
    await team.agent.post(`/api/app/tokens/${leaked.id}/exclusion`).set(CLIENT).send({ excludedFrom: before }).expect(200);
    expect((await team.agent.get(`/api/app/merge-requests/${id}`).expect(200)).body.summary.state).toBe('draft');
    // The events stay stored (constitution article 9).
    expect(await h.store.query('rawEvents', [['mergeRequestId', '==', id]])).toHaveLength(2);
  });

  it('UC-23: creating, first using and revoking a token are in the audit log, without the token', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const token = await h.token(team.agent);
    await request(h.app).get('/api/v1/me').set(bearer(token.secret)).expect(200);
    await team.agent.delete(`/api/app/tokens/${token.id}`).set(CLIENT).expect(200);
    const audit = await h.store.query('auditEntries', [['teamId', '==', team.teamId]]);
    const actions = audit.map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['token_created', 'token_first_used', 'token_revoked']));
    expect(JSON.stringify(audit)).not.toContain(token.secret.slice(6));
  });
});
