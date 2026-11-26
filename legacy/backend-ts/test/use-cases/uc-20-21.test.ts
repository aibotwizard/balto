import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { CLIENT, GITLAB, createHarness, observation } from '../support/harness';

describe('UC-20 See and manage team members', () => {
  it('UC-20: the list shows name, role, projects and whether the extension is connected', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await h.join(team.invite, 'ana@company.com');
    const list = await team.agent.get('/api/app/members').expect(200);
    expect(list.body.members).toHaveLength(2);
    expect(list.body.members[0]).toMatchObject({ firstName: 'Ana', role: 'member', projectIds: [team.projectId], extensionConnected: false, extensionLastReportAt: null });
  });

  it('UC-20: the list never carries a speed number or a reason for time off', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await h.join(team.invite, 'ana@company.com');
    await h.send(team.token.secret, [observation()]).expect(200);
    const list = await team.agent.get('/api/app/members').expect(200);
    const fields = new Set<string>(list.body.members.flatMap((m: object) => Object.keys(m)));
    for (const field of fields) expect(field).not.toMatch(/minutes|response|duration|speed|percentile|reason|note/i);
  });

  it('UC-20 step 3: only admins see the problem markers and the requests to join', async () => {
    const h = await createHarness();
    const team = await h.createTeam({ domains: [] });
    const ben = await h.join(team.invite, 'ben@x.org', ['Ben', 'B']);
    await team.agent.post(`/api/app/members/${ben.memberId}/decision`).set(CLIENT).send({ approve: true }).expect(200);
    await h.join(team.invite, 'ana@x.org');
    const asAdmin = await team.agent.get('/api/app/members').expect(200);
    expect(asAdmin.body.members.some((m: { status: string }) => m.status === 'waiting_for_approval')).toBe(true);
    expect(asAdmin.body.members.find((m: { id: string }) => m.id === ben.memberId).problems).toEqual(['gitlab_user_unknown', 'no_extension', 'no_project']);
    const asMember = await ben.agent.get('/api/app/members').expect(200);
    expect(asMember.body.members.every((m: { status: string; problems: string[] }) => m.status === 'active' && m.problems.length === 0)).toBe(true);
  });

  it("UC-20: members of another team are never returned", async () => {
    const h = await createHarness();
    await h.createTeam({ email: 'teo@company.com' });
    const other = await h.createTeam({ email: 'eve@other.com', name: 'Other', domains: [] });
    const list = await other.agent.get('/api/app/members').expect(200);
    expect(list.body.members.map((m: { email: string }) => m.email)).toEqual(['eve@other.com']);
  });

  it("UC-20: a member cannot change another team's member, or anyone's projects or role", async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const ana = await h.join(team.invite, 'ana@company.com');
    const other = await h.createTeam({ email: 'eve@other.com', name: 'Other', domains: [] });
    await other.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ gitlabUsername: 'x' }).expect(404);
    await ana.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ projectIds: [] }).expect(403);
    await ana.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ role: 'admin' }).expect(403);
  });

  it('UC-20 A1: an admin approves a request to join from the member list, and the member is listed as active', async () => {
    const h = await createHarness();
    const team = await h.createTeam({ domains: [] });
    const ana = await h.join(team.invite, 'ana@elsewhere.org');
    const before = await team.agent.get('/api/app/members').expect(200);
    expect(before.body.members[0]).toMatchObject({ id: ana.memberId, status: 'waiting_for_approval' });
    await team.agent.post(`/api/app/members/${ana.memberId}/decision`).set(CLIENT).send({ approve: true }).expect(200);
    const after = await team.agent.get('/api/app/members').expect(200);
    expect(after.body.members.find((m: { id: string }) => m.id === ana.memberId).status).toBe('active');
  });

  it('UC-20 A1: a rejected request disappears from the member list', async () => {
    const h = await createHarness();
    const team = await h.createTeam({ domains: [] });
    const ana = await h.join(team.invite, 'ana@elsewhere.org');
    await team.agent.post(`/api/app/members/${ana.memberId}/decision`).set(CLIENT).send({ approve: false }).expect(200);
    const after = await team.agent.get('/api/app/members').expect(200);
    expect(after.body.members.map((m: { id: string }) => m.id)).not.toContain(ana.memberId);
  });

  it("UC-20 A2: an admin changes a member's projects; a member cannot", async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const web = await team.agent.post('/api/app/projects').set(CLIENT).send({ gitlabPath: 'payments/web' }).expect(200);
    const ana = await h.join(team.invite, 'ana@company.com');
    const changed = await team.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ projectIds: [web.body.id] }).expect(200);
    expect(changed.body.projectIds).toEqual([web.body.id]);
    const list = await team.agent.get('/api/app/members').expect(200);
    expect(list.body.members.find((m: { id: string }) => m.id === ana.memberId).projectIds).toEqual([web.body.id]);
    await ana.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ projectIds: [team.projectId] }).expect(403);
    const unknown = await team.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ projectIds: ['no-such-project'] }).expect(400);
    expect(unknown.body.error).toBe('unknown_project');
  });

  it('UC-20 A3, E1: a member can be made admin; the last admin cannot be demoted', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const ana = await h.join(team.invite, 'ana@company.com');
    const me = (await team.agent.get('/api/app/session')).body.member.id;
    const refused = await team.agent.patch(`/api/app/members/${me}`).set(CLIENT).send({ role: 'member' }).expect(409);
    expect(refused.body.error).toBe('last_admin');
    await team.agent.patch(`/api/app/members/${ana.memberId}`).set(CLIENT).send({ role: 'admin' }).expect(200);
    await team.agent.patch(`/api/app/members/${me}`).set(CLIENT).send({ role: 'member' }).expect(200);
  });
});

describe('UC-21 Manage projects', () => {
  it('UC-21: a project reported by the extension is tracked, and every active member is allocated', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    await h.join(team.invite, 'ana@company.com');
    await team.agent.put('/api/app/team/addresses').set(CLIENT).send({ gitlabUrl: GITLAB }).expect(200);
    const token = await h.token(team.agent);
    const tracked = await request(h.app).post('/api/v1/projects').set('Authorization', `Bearer ${token.secret}`).send({ gitlabPath: 'payments/api' }).expect(200);
    expect(tracked.body).toMatchObject({ gitlabPath: 'payments/api', name: 'api', archived: false, warnings: [] });
    expect(tracked.body.memberIds).toHaveLength(2);
  });

  it('UC-21 A5: an admin pastes the project address in Balto', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    await team.agent.put('/api/app/team/addresses').set(CLIENT).send({ gitlabUrl: 'https://dev.company.com/gitlab' }).expect(200);
    const added = await team.agent.post('/api/app/projects').set(CLIENT).send({ url: 'https://dev.company.com/gitlab/payments/api/-/merge_requests' }).expect(200);
    expect(added.body.gitlabPath).toBe('payments/api');
    const wrong = await team.agent.post('/api/app/projects').set(CLIENT).send({ url: 'https://elsewhere.org/payments/api' }).expect(400);
    expect(wrong.body.error).toBe('invalid_project');
  });

  it('UC-21: a project cannot be added before the GitLab address is set', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const refused = await team.agent.post('/api/app/projects').set(CLIENT).send({ gitlabPath: 'payments/api' }).expect(409);
    expect(refused.body.error).toBe('no_gitlab_address');
  });

  it('UC-21: tracking the same project twice returns the same project', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const again = await team.agent.post('/api/app/projects').set(CLIENT).send({ gitlabPath: 'Payments/API' }).expect(200);
    expect(again.body.id).toBe(team.projectId);
  });

  it('UC-21 step 2: an admin allocates members to a project', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const ana = await h.join(team.invite, 'ana@company.com');
    const changed = await team.agent.patch(`/api/app/projects/${team.projectId}`).set(CLIENT).send({ memberIds: [ana.memberId] }).expect(200);
    expect(changed.body.memberIds).toEqual([ana.memberId]);
    await ana.agent.patch(`/api/app/projects/${team.projectId}`).set(CLIENT).send({ memberIds: [] }).expect(403);
  });

  it('UC-21 A2: an archived project accepts no observations and keeps its history', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    await h.send(team.token.secret, [observation()]).expect(200);
    const archived = await team.agent.patch(`/api/app/projects/${team.projectId}`).set(CLIENT).send({ archived: true }).expect(200);
    expect(archived.body.archived).toBe(true);
    expect((await h.send(team.token.secret, [observation({ gitlabUpdatedAt: '2026-11-23T09:10:00.000Z' })]).expect(200)).body.results[0].outcome).toBe('refused');
    expect(await h.store.query('rawEvents', [['teamId', '==', team.teamId]])).toHaveLength(1);
  });

  it('UC-21 A6: the team can decide that only an admin may add a project', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const ana = await h.join(team.invite, 'ana@company.com');
    await ana.agent.post('/api/app/projects').set(CLIENT).send({ gitlabPath: 'payments/web' }).expect(200);
    await team.agent.patch('/api/app/team').set(CLIENT).send({ whoMayAddProjects: 'admins_only' }).expect(200);
    await ana.agent.post('/api/app/projects').set(CLIENT).send({ gitlabPath: 'payments/docs' }).expect(403);
  });

  it('UC-21 A4: new members are allocated to the projects named on the invite link', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const web = await team.agent.post('/api/app/projects').set(CLIENT).send({ gitlabPath: 'payments/web' }).expect(200);
    const link = await team.agent.post('/api/app/team/invite-link').set(CLIENT).send({ defaultProjectIds: [web.body.id] }).expect(200);
    const ana = await h.join(link.body.url.split('/join/')[1], 'ana@company.com');
    const list = await team.agent.get('/api/app/members').expect(200);
    expect(list.body.members.find((m: { id: string }) => m.id === ana.memberId).projectIds).toEqual([web.body.id]);
  });

  it('UC-21 E1: a project tracked by another team is refused, without naming that team', async () => {
    const h = await createHarness();
    await h.teamWithProject();
    const other = await h.createTeam({ email: 'eve@other.com', name: 'Other', domains: [] });
    await other.agent.put('/api/app/team/addresses').set(CLIENT).send({ gitlabUrl: GITLAB }).expect(200);
    const refused = await other.agent.post('/api/app/projects').set(CLIENT).send({ gitlabPath: 'payments/api' }).expect(409);
    expect(refused.body.error).toBe('project_tracked_elsewhere');
    expect(JSON.stringify(refused.body)).not.toContain('Payments');
  });

  it('UC-21 E3: a project with fewer than two allocated members is allowed, with a warning', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const projects = await team.agent.get('/api/app/projects').expect(200);
    expect(projects.body.projects[0].warnings).toEqual(['fewer_than_two_members']);
  });

  it('UC-21 step 3: Home can be filtered to some projects', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const web = await team.agent.post('/api/app/projects').set(CLIENT).send({ gitlabPath: 'payments/web' }).expect(200);
    await h.send(team.token.secret, [observation({ iid: 1 }), observation({ iid: 2, projectPath: 'payments/web' })]).expect(200);
    expect((await team.agent.get('/api/app/home').expect(200)).body.open).toHaveLength(2);
    const filtered = await team.agent.get(`/api/app/home?projects=${web.body.id}`).expect(200);
    expect(filtered.body.open.map((mr: { projectName: string }) => mr.projectName)).toEqual(['web']);
  });
});
