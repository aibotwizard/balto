import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../../src/db/memory_store';
import { CLIENT, createHarness } from '../support/harness';

async function verifiedCreator(email = 'teo@company.com') {
  const h = await createHarness();
  const agent = h.anonymous();
  const verified = await agent.post('/api/app/auth/identity').set(CLIENT).send({ proof: h.proof(email), purpose: 'create_team', firstName: 'Teo', lastName: 'Admin' }).expect(200);
  return { h, agent, verified };
}

describe('UC-18 Create a team with a verified corporate email', () => {
  it('UC-18: a verified address names a team, becomes its admin and gets an invite link', async () => {
    const { agent, verified } = await verifiedCreator();
    expect(verified.body.state).toBe('verified');
    expect(verified.body.verified.suggestedDomain).toBe('company.com'); // step 5
    const created = await agent.post('/api/app/teams').set(CLIENT).send({ name: 'Payments', allowedEmailDomains: ['company.com'] }).expect(200);
    expect(created.body.team.name).toBe('Payments');
    expect(created.body.inviteLink.url).toMatch(/^https:\/\/balto\.test\/join\/.+/);
    const session = await agent.get('/api/app/session').expect(200);
    expect(session.body.member.role).toBe('admin');
  });

  it('UC-18 A1: a team without an allowed domain can be created', async () => {
    const { agent } = await verifiedCreator();
    const created = await agent.post('/api/app/teams').set(CLIENT).send({ name: 'Payments', allowedEmailDomains: [] }).expect(200);
    expect(created.body.team.allowedEmailDomains).toEqual([]);
  });

  it('UC-18 A2: several domains are kept, in one spelling', async () => {
    const { agent } = await verifiedCreator();
    const created = await agent.post('/api/app/teams').set(CLIENT).send({ name: 'Payments', allowedEmailDomains: ['Company.com', '@company.de', 'company.com'] }).expect(200);
    expect(created.body.team.allowedEmailDomains).toEqual(['company.com', 'company.de']);
  });

  it('UC-18 A3: an address that already belongs to a team is signed in to it instead', async () => {
    const h = await createHarness();
    await h.createTeam();
    const verified = await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof: h.proof('teo@company.com'), purpose: 'create_team', firstName: 'Teo', lastName: 'Admin' }).expect(200);
    expect(verified.body.state).toBe('member');
    expect(verified.body.team.name).toBe('Payments');
  });

  it('UC-18 A4: after a domain is removed, the admin sees who no longer matches', async () => {
    const h = await createHarness();
    const team = await h.createTeam({ domains: ['company.com', 'company.de'] });
    await h.join(team.invite, 'mia@company.de', ['Mia', 'Other']);
    const changed = await team.agent.patch('/api/app/team').set(CLIENT).send({ allowedEmailDomains: ['company.com'] }).expect(200);
    expect(changed.body.domainMismatches).toEqual(['Mia Other']);
    // She keeps her access.
    await (await h.signIn('mia@company.de')).get('/api/app/home').expect(200);
  });

  it('UC-18 E2: a proof the identity provider does not confirm verifies nothing', async () => {
    const h = await createHarness();
    const agent = h.anonymous();
    const refused = await agent.post('/api/app/auth/identity').set(CLIENT).send({ proof: 'not-a-proof', purpose: 'create_team', firstName: 'Teo', lastName: 'Admin' }).expect(401);
    expect(refused.body.error).toBe('proof_invalid');
    await agent.post('/api/app/teams').set(CLIENT).send({ name: 'Payments', allowedEmailDomains: [] }).expect(401);
  });

  it('UC-18: a creator who came through Google without typing a name gives it when the team is created', async () => {
    const h = await createHarness();
    const agent = h.anonymous();
    const verified = await agent.post('/api/app/auth/identity').set(CLIENT).send({ proof: h.proof('teo@company.com'), purpose: 'create_team' }).expect(200);
    expect(verified.body.verified.firstName).toBeUndefined();
    const nameless = await agent.post('/api/app/teams').set(CLIENT).send({ name: 'Payments', allowedEmailDomains: [] }).expect(400);
    expect(nameless.body.field).toBe('firstName');
    await agent.post('/api/app/teams').set(CLIENT).send({ name: 'Payments', allowedEmailDomains: [], firstName: 'Teo', lastName: 'Admin' }).expect(200);
    expect((await agent.get('/api/app/session').expect(200)).body.member.firstName).toBe('Teo');
  });

  it('UC-18 E3: a public mail provider is refused as allowed domain', async () => {
    const { agent } = await verifiedCreator('teo@gmail.com');
    const refused = await agent.post('/api/app/teams').set(CLIENT).send({ name: 'Payments', allowedEmailDomains: ['gmail.com'] }).expect(400);
    expect(refused.body.error).toBe('public_mail_domain');
  });

  it("UC-18 E4: an allowed domain that does not match the creator's own address is refused", async () => {
    const { agent } = await verifiedCreator();
    const refused = await agent.post('/api/app/teams').set(CLIENT).send({ name: 'Payments', allowedEmailDomains: ['other.com'] }).expect(400);
    expect(refused.body.error).toBe('domain_excludes_you');
  });

  it('UC-18 E6: an abandoned flow creates nothing, and the verified address is forgotten after 24 hours', async () => {
    const { h, agent } = await verifiedCreator();
    h.advance(25 * 60);
    await agent.get('/api/app/session').expect(401);
    await agent.post('/api/app/teams').set(CLIENT).send({ name: 'Payments', allowedEmailDomains: [] }).expect(401);
  });

  it("UC-18: once the team exists, the creator's session lasts 30 days of use, not the 24 hours of a verified address", async () => {
    const { h, agent } = await verifiedCreator();
    await agent.post('/api/app/teams').set(CLIENT).send({ name: 'Payments', allowedEmailDomains: [] }).expect(200);
    h.advance(29 * 24 * 60);
    await agent.get('/api/app/session').expect(200);
    h.advance(31 * 24 * 60); // used a moment ago, so it runs for another 30 days
    await agent.get('/api/app/session').expect(401);
  });

  it('UC-18: a team cannot be created without verifying the address', async () => {
    const h = await createHarness();
    await h.anonymous().post('/api/app/teams').set(CLIENT).send({ name: 'Payments', allowedEmailDomains: [] }).expect(401);
  });
});

describe('UC-19 Invite developers and join a team', () => {
  it('UC-19: a developer with an allowed address joins through the invite link', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const invite = await h.anonymous().get(`/api/app/invites/${team.invite}`).expect(200);
    expect(invite.body.teamName).toBe('Payments');
    const ana = await h.join(team.invite, 'ana@company.com');
    expect(ana.state).toBe('member');
    const members = await team.agent.get('/api/app/members').expect(200);
    expect(members.body.members.map((m: { firstName: string }) => m.firstName).sort()).toEqual(['Ana', 'Teo']);
  });

  it('UC-19: a new member is allocated to all of the team\'s projects by default', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const ana = await h.join(team.invite, 'ana@company.com');
    const members = await team.agent.get('/api/app/members').expect(200);
    const found = members.body.members.find((m: { id: string }) => m.id === ana.memberId);
    expect(found.projectIds).toEqual([team.projectId]);
  });

  it('UC-19 A1: without an allowed domain the developer waits until an admin approves', async () => {
    const h = await createHarness();
    const team = await h.createTeam({ domains: [] });
    const ana = await h.join(team.invite, 'ana@elsewhere.org');
    expect(ana.state).toBe('waiting_for_approval');
    await ana.agent.get('/api/app/home').expect(403); // nothing of the team is visible yet
    const list = await team.agent.get('/api/app/members').expect(200);
    expect(list.body.members[0].status).toBe('waiting_for_approval'); // requests come first
    await team.agent.post(`/api/app/members/${ana.memberId}/decision`).set(CLIENT).send({ approve: true }).expect(200);
    expect(h.outbox.latestFor('ana@elsewhere.org')).toMatchObject({ kind: 'join_result', approved: true });
    await ana.agent.get('/api/app/home').expect(200);
  });

  it('UC-19 A1: a rejected request leaves nothing behind and is emailed', async () => {
    const h = await createHarness();
    const team = await h.createTeam({ domains: [] });
    const ana = await h.join(team.invite, 'ana@elsewhere.org');
    await team.agent.post(`/api/app/members/${ana.memberId}/decision`).set(CLIENT).send({ approve: false }).expect(200);
    expect(h.outbox.latestFor('ana@elsewhere.org')).toMatchObject({ kind: 'join_result', approved: false });
    await ana.agent.get('/api/app/session').expect(401);
    const list = await team.agent.get('/api/app/members').expect(200);
    expect(list.body.members).toHaveLength(1);
  });

  it('UC-19 A1: only an admin decides a request', async () => {
    const h = await createHarness();
    const team = await h.createTeam({ domains: [] });
    const ben = await h.join(team.invite, 'ben@elsewhere.org', ['Ben', 'B']);
    await team.agent.post(`/api/app/members/${ben.memberId}/decision`).set(CLIENT).send({ approve: true }).expect(200);
    const ana = await h.join(team.invite, 'ana@elsewhere.org');
    await ben.agent.post(`/api/app/members/${ana.memberId}/decision`).set(CLIENT).send({ approve: true }).expect(403);
  });

  it('UC-19 A3: the admin replaces the link; the old one stops working', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const next = await team.agent.post('/api/app/team/invite-link').set(CLIENT).send({ expiresInDays: 3 }).expect(200);
    await h.anonymous().get(`/api/app/invites/${team.invite}`).expect(404);
    await h.anonymous().get(`/api/app/invites/${next.body.url.split('/join/')[1]}`).expect(200);
    const settings = await team.agent.get('/api/app/team').expect(200);
    expect(Date.parse(settings.body.inviteLink.expiresAt) - h.now().getTime()).toBe(3 * 24 * 60 * 60 * 1000);
    expect(JSON.stringify(settings.body)).not.toContain(next.body.url.split('/join/')[1]); // shown once
  });

  it('UC-19 A3: the default expiry is 14 days', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const settings = await team.agent.get('/api/app/team').expect(200);
    expect(Date.parse(settings.body.inviteLink.expiresAt) - h.now().getTime()).toBe(14 * 24 * 60 * 60 * 1000);
  });

  it('UC-19 A4: a developer who is already a member is signed in by the link', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    await h.join(team.invite, 'ana@company.com');
    const verified = await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof: h.proof('ana@company.com'), purpose: 'join', invite: team.invite }).expect(200);
    expect(verified.body.state).toBe('member');
  });

  it('UC-19 E1: an address outside the allowed domain is refused, naming the domain', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const agent = h.anonymous();
    const refused = await agent.post('/api/app/auth/identity').set(CLIENT).send({ proof: h.proof('ana@elsewhere.org'), purpose: 'join', invite: team.invite }).expect(400);
    expect(refused.body.message).toBe('This team accepts only @company.com addresses.');
    await agent.get('/api/app/session').expect(401);
  });

  it('UC-19 E2: an expired or revoked link shows nothing about the team', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    h.advance(15 * 24 * 60);
    const expired = await h.anonymous().get(`/api/app/invites/${team.invite}`).expect(404);
    expect(JSON.stringify(expired.body)).not.toContain('Payments');
    await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof: h.proof('ana@company.com'), purpose: 'join', invite: team.invite }).expect(404);

    const other = await createHarness();
    const second = await other.createTeam();
    await second.agent.delete('/api/app/team/invite-link').set(CLIENT).expect(200);
    await other.anonymous().get(`/api/app/invites/${second.invite}`).expect(404);
  });

  it('UC-19 E3: an address that belongs to another team is refused: one address, one team', async () => {
    const h = await createHarness();
    await h.createTeam({ email: 'ana@company.com', name: 'Platform' });
    const team = await h.createTeam({ email: 'teo@company.com', name: 'Payments' });
    const refused = await h.anonymous().post('/api/app/auth/identity').set(CLIENT).send({ proof: h.proof('ana@company.com'), purpose: 'join', invite: team.invite }).expect(409);
    expect(refused.body.error).toBe('address_in_other_team');
  });

  it('UC-19 E4: a member, or the admin, types the GitLab username when no extension reported it', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const ana = await h.join(team.invite, 'ana@company.com');
    const before = await team.agent.get('/api/app/members').expect(200);
    expect(before.body.members.find((m: { id: string }) => m.id === ana.memberId).problems).toContain('gitlab_user_unknown');
    await ana.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ gitlabUsername: '@ana' }).expect(200);
    const after = await team.agent.get('/api/app/members').expect(200);
    expect(after.body.members.find((m: { id: string }) => m.id === ana.memberId).gitlabUsername).toBe('ana');
  });

  it('UC-19 E5: a proof the identity provider does not confirm joins nobody', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const agent = h.anonymous();
    const refused = await agent.post('/api/app/auth/identity').set(CLIENT).send({ proof: 'not-a-proof', purpose: 'join', invite: team.invite }).expect(401);
    expect(refused.body.error).toBe('proof_invalid');
    await agent.post('/api/app/join').set(CLIENT).send({ firstName: 'Ana', lastName: 'Member' }).expect(401);
  });

  it('UC-19: the invite token is stored as a hash only', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    if (h.store instanceof MemoryStore) expect(h.store.dump()).not.toContain(team.invite);
  });
});
