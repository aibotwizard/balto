import { describe, expect, it } from 'vitest';
import { modelHttp } from '../../test/gitlab_model';
import { BASE, scenario } from '../../test/scenario';
import { createGitLab } from './api';
import { isFailure } from './port';

describe('The GitLab port (plan E1.3)', () => {
  it('UC-28 step 3: reads who is signed in, and null when nobody is', async () => {
    const s = scenario();
    const gitlab = createGitLab({ base: BASE, http: modelHttp(s.model) });
    expect(await gitlab.me()).toMatchObject({ username: 'teo', name: 'Teo Eter' });
    s.model.signedInAs = null;
    expect(await gitlab.me()).toBeNull();
  });

  it('E1.3 AC2: my merge requests are the open ones where I review or wrote it', async () => {
    const s = scenario();
    const { teo, sam, ben } = s.people;
    const reviewing = s.model.mr(s.api, 131, sam, { title: 'Retry failed webhooks' });
    s.model.requestReview(reviewing, sam, teo);
    s.model.mr(s.web, 140, teo, { title: 'Idempotency keys' });
    s.model.mr(s.web, 141, ben, { title: 'Not mine' });
    s.model.mr(s.web, 142, teo, { title: 'Merged', state: 'merged' });
    const gitlab = createGitLab({ base: BASE, http: modelHttp(s.model) });
    const refs = await gitlab.myMergeRequests('teo');
    if (isFailure(refs)) throw new Error(refs.detail);
    expect(refs.map((r) => `${r.projectPath}!${r.iid}`).sort()).toEqual(['payments/api!131', 'payments/web!140']);
  });

  it('E1.3 AC3: reads an MR into an observation with GitLab\'s own times, and keeps no comment text', async () => {
    const s = scenario();
    const { teo, sam } = s.people;
    const mr = s.model.mr(s.api, 131, sam, { title: 'Retry failed webhooks', description: 'Purpose: x\nPAY-123 secret words' });
    s.model.requestReview(mr, sam, teo, '2026-11-23T08:30:00.000Z');
    s.model.note(mr, sam, 'SECRET comment', '2026-11-23T08:40:00.000Z', false);
    const gitlab = createGitLab({ base: BASE, http: modelHttp(s.model) });
    const observation = await gitlab.mergeRequest('payments/api', 131);
    if (isFailure(observation)) throw new Error(observation.detail);
    expect(observation).toMatchObject({ iid: 131, title: 'Retry failed webhooks', jiraKeys: ['PAY-123'], reviewers: [{ user: { username: 'teo' }, state: 'unreviewed' }] });
    expect(JSON.stringify(observation)).not.toMatch(/SECRET|secret words/);
  });

  it('E1.3 AC4: only GET under /api/v4 is sent to read', async () => {
    const s = scenario();
    const gitlab = createGitLab({ base: BASE, http: modelHttp(s.model) });
    await gitlab.me();
    await gitlab.myMergeRequests('teo');
    expect(s.model.log.every((r) => r.method === 'GET' && r.path.startsWith('/api/v4/'))).toBe(true);
  });

  it('UC-25 step 7: sets the reviewers, and GitLab records who asked', async () => {
    const s = scenario();
    const { teo, ben } = s.people;
    s.model.mr(s.web, 140, teo);
    const gitlab = createGitLab({ base: BASE, http: modelHttp(s.model) });
    expect(await gitlab.setReviewers('payments/web', 140, [ben.id])).toBeNull();
    expect(s.model.mrs[0]?.reviewers.map((r) => r.userId)).toEqual([ben.id]);
    expect(s.model.mrs[0]?.notes.at(-1)?.body).toBe('requested review from @ben');
  });

  it('UX section 5: a refused write comes back in GitLab\'s words and changes nothing', async () => {
    const s = scenario();
    const { sam, ben, lea } = s.people;
    s.model.mr(s.web, 140, sam);
    s.model.groups[0]!.members = s.model.groups[0]!.members.map((m) => (m.userId === lea.id ? { ...m, accessLevel: 20 } : m));
    s.model.signedInAs = lea.id;
    const gitlab = createGitLab({ base: BASE, http: modelHttp(s.model) });
    expect(await gitlab.setReviewers('payments/web', 140, [ben.id])).toEqual({ kind: 'refused', detail: 'You are not allowed to change reviewers of this merge request.' });
    expect(s.model.mrs[0]?.reviewers).toEqual([]);
  });

  it('commits a file with last_commit_id, and an old one is a conflict', async () => {
    const s = scenario();
    const space = s.model.project('payments/balto-team', [[s.people.teo, 50]], { topics: ['balto-team'] });
    s.model.putFile(space, 'main', 'team.json', '{}');
    const gitlab = createGitLab({ base: BASE, http: modelHttp(s.model) });
    const file = await gitlab.file('payments/balto-team', 'team.json', 'main');
    if (isFailure(file) || !file) throw new Error('no file');
    expect(file.content).toBe('{}');
    expect(await gitlab.commitFile('payments/balto-team', 'main', 'team.json', '{"a":1}', file.lastCommitId, 'Balto')).toBeNull();
    expect(await gitlab.commitFile('payments/balto-team', 'main', 'team.json', '{"a":2}', file.lastCommitId, 'Balto')).toMatchObject({ kind: 'conflict' });
    expect(await gitlab.commitFile('payments/balto-team', 'main', 'src/x.go', 'x', null, 'Balto')).toMatchObject({ kind: 'not_allowed' });
  });

  it('UC-28 step 4: finds the team spaces by their topic, only for members', async () => {
    const s = scenario();
    s.model.project('payments/balto-team', [[s.people.teo, 50]], { topics: ['balto-team'] });
    const gitlab = createGitLab({ base: BASE, http: modelHttp(s.model) });
    expect(await gitlab.spaces()).toMatchObject([{ path: 'payments/balto-team' }]);
    s.model.signedInAs = s.model.user('zoe', 'Zoe Outsider').id;
    expect(await gitlab.spaces()).toEqual([]);
  });
});
