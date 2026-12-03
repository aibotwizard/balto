import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

  it('UC-24 A9: reads the threads of an MR that can be resolved: who started each and whether it is resolved, never a text', async () => {
    const body = JSON.parse(readFileSync(join(__dirname, '..', '..', 'test', 'fixtures', 'gitlab-latest', 'api', 'discussions.json'), 'utf8')) as unknown;
    const asked: string[] = [];
    const http = { get: async (path: string) => (asked.push(path), { status: 200, header: () => null, json: async () => body }), send: async () => ({ status: 405, header: () => null, json: async () => ({}) }) };
    const gitlab = createGitLab({ base: BASE, http });
    const threads = await gitlab.discussions('gitlab-org/gitlab-runner', 7900);
    if (isFailure(threads)) throw new Error(threads.detail);
    // The system note and the plain comment cannot be resolved: they are not threads here.
    expect(threads).toEqual([
      { id: '87805b7c09016a7058e91bdbe7b29d1f284a39e6', startedBy: 'GitLabDuo', resolved: false },
      { id: 'a2d9e4a5f0b3c1d7e8f9a0b1c2d3e4f5a6b7c8d9', startedBy: 'GitLabDuo', resolved: true },
      { id: 'c4f1a6c7b2d5e3f9a0b1c2d3e4f5a6b7c8d9e0f1', startedBy: 'abdulmoizx97', resolved: false },
    ]);
    // Rule 2: nothing of a note's text, nor the path of the line it is on, is in what the port returns.
    expect(JSON.stringify(threads)).not.toMatch(/SECRET|secret\/path|body/);
    expect(asked).toEqual(['/api/v4/projects/gitlab-org%2Fgitlab-runner/merge_requests/7900/discussions?per_page=100&page=1']);
  });

  it('UC-24 A9: a note that does not say whether it can be resolved, or whether it is, is reader out of date, and nothing is guessed', async () => {
    const note = { id: 3, body: 'x', system: false, author: { id: 2, username: 'sam', name: 'Sam' }, created_at: '2026-11-23T08:00:00.000Z' };
    for (const discussion of [{ id: 'd1', notes: [note] }, { id: 'd1', notes: [{ ...note, resolvable: true }] }, { id: 'd1' }, { notes: [{ ...note, resolvable: true, resolved: false }] }, { id: 'd1', notes: [{ ...note, resolvable: true, resolved: false, author: null }] }]) {
      const http = { get: async () => ({ status: 200, header: () => null, json: async () => [discussion] }), send: async () => ({ status: 405, header: () => null, json: async () => ({}) }) };
      const answer = await createGitLab({ base: BASE, http }).discussions('payments/web', 140);
      expect(answer, JSON.stringify(discussion)).toMatchObject({ kind: 'reader_out_of_date' });
    }
  });

  it('UC-24 A9: the threads of the model GitLab: one by Sam, answered; one resolved; Teo\'s own; a plain comment', async () => {
    const s = scenario();
    const { teo, sam, ana } = s.people;
    const mr = s.model.mr(s.web, 140, teo);
    const asked = s.model.thread(mr, sam, 'SECRET why?');
    s.model.reply(mr, asked, teo, 'SECRET because');
    s.model.resolve(mr, s.model.thread(mr, ana, 'SECRET nit'));
    s.model.thread(mr, teo, 'SECRET note to self');
    s.model.note(mr, sam, 'SECRET thanks', undefined, false);
    const threads = await createGitLab({ base: BASE, http: modelHttp(s.model) }).discussions('payments/web', 140);
    if (isFailure(threads)) throw new Error(threads.detail);
    expect(threads.map((t) => [t.startedBy, t.resolved])).toEqual([['sam', false], ['ana', true], ['teo', false]]);
  });
});
