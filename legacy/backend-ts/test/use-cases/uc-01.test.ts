import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { isUnder, normaliseBaseAddress, projectPathFromUrl } from '../../src/core/teams/addresses';
import { CLIENT, GITLAB, createHarness, observation } from '../support/harness';

describe('UC-01 Set the base addresses of GitLab and Jira', () => {
  it('UC-01: spellings of the same address give one normal form', () => {
    for (const spelling of ['https://gitlab.company.com', 'https://GitLab.Company.com/', ' https://gitlab.company.com:443 ']) {
      expect(normaliseBaseAddress(spelling)).toBe('https://gitlab.company.com');
    }
    expect(normaliseBaseAddress('https://dev.company.com:8443/gitlab/')).toBe('https://dev.company.com:8443/gitlab');
    expect(normaliseBaseAddress('https://dev.company.com/jira')).toBe('https://dev.company.com/jira');
  });

  it('UC-01 E4: a malformed address, one without a scheme and one with a page path are refused', () => {
    expect(normaliseBaseAddress('gitlab.company.com')).toEqual({ error: 'no_scheme' });
    expect(normaliseBaseAddress('https://')).toEqual({ error: 'malformed' });
    expect(normaliseBaseAddress('ftp://gitlab.company.com')).toEqual({ error: 'malformed' });
    expect(normaliseBaseAddress('https://gitlab.company.com/group/project/-/merge_requests/7')).toEqual({ error: 'has_page_path' });
    expect(normaliseBaseAddress('https://gitlab.company.com/dashboard')).toEqual({ error: 'has_page_path' });
    expect(normaliseBaseAddress('https://gitlab.company.com/?x=1')).toEqual({ error: 'has_page_path' });
  });

  it('UC-01: a link lies under a base address only with the same host and sub-path', () => {
    expect(isUnder('https://dev.company.com/gitlab', 'https://dev.company.com/gitlab/a/b/-/merge_requests/1')).toBe(true);
    expect(isUnder('https://dev.company.com/gitlab', 'https://dev.company.com/gitlab-evil/a/b')).toBe(false);
    expect(isUnder('https://gitlab.company.com', 'https://gitlab.company.com.evil.org/a/b')).toBe(false);
    expect(projectPathFromUrl('https://dev.company.com/gitlab', 'https://dev.company.com/gitlab/pay/api/-/merge_requests')).toBe('pay/api');
  });

  it('UC-01 A1: an admin types the addresses in team setup, and the change is recorded with their name', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const saved = await team.agent.put('/api/app/team/addresses').set(CLIENT).send({ gitlabUrl: 'https://GitLab.company.com/', jiraUrl: 'https://dev.company.com/jira' }).expect(200);
    expect(saved.body).toEqual({ outcome: 'saved', gitlabUrl: GITLAB, jiraUrl: 'https://dev.company.com/jira' });
    const audit = await h.store.query('auditEntries', [['teamId', '==', team.teamId]]);
    expect(audit.some((a) => a.action === 'addresses_set' && String(a.cause).startsWith('member:'))).toBe(true);
  });

  it('UC-01 E4: http:// is accepted only after the warning', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const warned = await team.agent.put('/api/app/team/addresses').set(CLIENT).send({ gitlabUrl: 'http://gitlab.company.com' }).expect(409);
    expect(warned.body.error).toBe('unprotected_address');
    await team.agent.put('/api/app/team/addresses').set(CLIENT).send({ gitlabUrl: 'http://gitlab.company.com', acceptUnprotected: true }).expect(200);
  });

  it('UC-01 E4: a malformed typed address is refused with the field', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const refused = await team.agent.put('/api/app/team/addresses').set(CLIENT).send({ gitlabUrl: 'gitlab.company.com' }).expect(400);
    expect(refused.body).toMatchObject({ error: 'address_no_scheme', field: 'gitlabUrl' });
  });

  it("UC-01 A3: a member's address is a proposal until an admin confirms it", async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const ana = await h.join(team.invite, 'ana@company.com');
    const token = await h.token(ana.agent);
    const proposed = await request(h.app).put('/api/v1/team/addresses').set('Authorization', `Bearer ${token.secret}`).send({ gitlabUrl: GITLAB }).expect(200);
    expect(proposed.body).toEqual({ outcome: 'proposed', gitlabUrl: null, jiraUrl: null });
    const settings = await team.agent.get('/api/app/team').expect(200);
    expect(settings.body.addressProposal).toEqual({ kind: 'gitlab', address: GITLAB, proposedBy: 'Ana Member' });
    await ana.agent.post('/api/app/team/address-proposal').set(CLIENT).send({ confirm: true }).expect(403);
    const confirmed = await team.agent.post('/api/app/team/address-proposal').set(CLIENT).send({ confirm: true }).expect(200);
    expect(confirmed.body.gitlabUrl).toBe(GITLAB);
    expect(confirmed.body.addressProposal).toBeNull();
  });

  it("UC-01: an admin's token may set the addresses, so that \"Take from current page\" works", async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const token = await h.token(team.agent);
    const saved = await request(h.app).put('/api/v1/team/addresses').set('Authorization', `Bearer ${token.secret}`).send({ gitlabUrl: GITLAB }).expect(200);
    expect(saved.body.outcome).toBe('saved');
  });

  it('UC-01 A6: a changed address keeps the projects when it is the same installation', async () => {
    const h = await createHarness();
    const team = await h.teamWithProject();
    const asked = await team.agent.put('/api/app/team/addresses').set(CLIENT).send({ gitlabUrl: 'https://git.company.com' }).expect(409);
    expect(asked.body.error).toBe('confirm_same_installation');
    await team.agent.put('/api/app/team/addresses').set(CLIENT).send({ gitlabUrl: 'https://git.company.com', sameInstallation: true }).expect(200);
    const projects = await team.agent.get('/api/app/projects').expect(200);
    expect(projects.body.projects).toHaveLength(1);
    // The project is now known under the new address: tracking it again returns the same project.
    const again = await team.agent.post('/api/app/projects').set(CLIENT).send({ url: 'https://git.company.com/payments/api' }).expect(200);
    expect(again.body.id).toBe(team.projectId);
  });

  it('UC-01 E9: an address reachable only inside the company network needs nothing special: Balto never opens it', async () => {
    const h = await createHarness();
    const team = await h.createTeam();
    const internal = 'https://gitlab.corp.internal:8443/gitlab';
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      const saved = await team.agent.put('/api/app/team/addresses').set(CLIENT).send({ gitlabUrl: internal, jiraUrl: 'https://jira.corp.internal' }).expect(200);
      expect(saved.body).toEqual({ outcome: 'saved', gitlabUrl: internal, jiraUrl: 'https://jira.corp.internal' });
      await team.agent.post('/api/app/projects').set(CLIENT).send({ url: `${internal}/payments/api` }).expect(200);
      const token = await h.token(team.agent);
      const webUrl = `${internal}/payments/api/-/merge_requests/7`;
      const sent = await h.send(token.secret, [observation({ gitlabUrl: internal, webUrl })]).expect(200);
      expect(sent.body.results[0].outcome).toBe('stored');
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('UC-01 E6: two teams may use the same GitLab address', async () => {
    const h = await createHarness();
    const a = await h.createTeam({ email: 'teo@company.com' });
    const b = await h.createTeam({ email: 'ana@company.com', name: 'Platform' });
    await a.agent.put('/api/app/team/addresses').set(CLIENT).send({ gitlabUrl: GITLAB }).expect(200);
    await b.agent.put('/api/app/team/addresses').set(CLIENT).send({ gitlabUrl: GITLAB }).expect(200);
  });
});
