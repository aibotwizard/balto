import { describe, expect, it } from 'vitest';
import { modelHttp } from '../../test/gitlab_model';
import { BASE, scenario } from '../../test/scenario';
import { createGitLab } from '../gitlab/api';
import { isFailure } from '../gitlab/port';
import { serialise } from './schemas';
import { createSpace, isAdmin, readSpace, updateMyFile, updateTeamFile } from './space';

const NOW = '2026-11-23T09:00:00.000Z';

async function created() {
  const s = scenario();
  const gitlab = createGitLab({ base: BASE, http: modelHttp(s.model) });
  const result = await createSpace(gitlab, { groupId: s.model.groups[0]!.id, name: 'Payments', me: 'teo', projects: ['payments/api', 'payments/web'], now: NOW });
  if ('kind' in result) throw new Error(result.detail);
  return { s, gitlab, ref: result.ref, created: result.created };
}

describe('The team space (UC-29, plan E4)', () => {
  it('UC-29 step 2: creates balto-team with team.json, the branch members and the topic, and says what it created', async () => {
    const { s, created: what } = await created();
    const project = s.model.projects.find((p) => p.path === 'payments/balto-team');
    expect(project?.topics).toEqual(['balto-team']);
    expect(Object.keys(project?.branches.main ?? {})).toContain('team.json');
    expect(Object.keys(project?.branches.members ?? {})).toContain('members/teo.json');
    expect(what).toEqual(['the project payments/balto-team with the topic balto-team', 'team.json', 'the branch members', 'members/teo.json']);
  });

  it('UC-29 E1: an admin who may not create a project is told which permission is missing', async () => {
    const s = scenario();
    s.model.signedInAs = s.people.sam.id;
    const gitlab = createGitLab({ base: BASE, http: modelHttp(s.model) });
    const result = await createSpace(gitlab, { groupId: s.model.groups[0]!.id, name: 'Payments', me: 'sam', projects: [], now: NOW });
    expect(result).toMatchObject({ kind: 'refused' });
    expect('detail' in result && result.detail).toMatch(/not allowed to create projects/);
  });

  it('E4.1: reads both files, the roles, and reads a file again only when its blob changed', async () => {
    const { s, gitlab, ref } = await created();
    const first = await readSpace(gitlab, ref, null, NOW);
    if (isFailure(first)) throw new Error(first.detail);
    expect(first.team.value?.name).toBe('Payments');
    expect(first.members.map((m) => m.username)).toEqual(['ana', 'ben', 'lea', 'sam', 'teo']);
    expect(isAdmin(first.members.find((m) => m.username === 'teo'))).toBe(true);
    expect(isAdmin(first.members.find((m) => m.username === 'ana'))).toBe(false);
    s.model.log = [];
    await readSpace(gitlab, ref, first, NOW);
    expect(s.model.log.filter((r) => r.path.includes('/repository/files/'))).toEqual([]);
  });

  it('E4.1 AC2: a member file that breaks the schema is ignored and named', async () => {
    const { s, gitlab, ref } = await created();
    const project = s.model.projects.find((p) => p.path === 'payments/balto-team')!;
    s.model.putFile(project, 'members', 'members/ana.json', serialise({ schema: 1, notes: 'free text' }));
    const space = await readSpace(gitlab, ref, null, NOW);
    if (isFailure(space)) throw new Error(space.detail);
    const ana = space.members.find((m) => m.username === 'ana');
    expect(ana?.file.value).toBeNull();
    expect(ana?.file.error).toMatch(/"notes" is not allowed/);
  });

  it('E4.3: a member writes only their own file, and past entries are dropped', async () => {
    const { s, gitlab, ref } = await created();
    s.model.signedInAs = s.people.ana.id;
    s.model.log = [];
    const result = await updateMyFile(gitlab, ref, 'ana', (f) => ({ ...f, timeOff: [{ from: '2026-11-01T00:00:00.000Z', to: '2026-11-02T00:00:00.000Z' }, { from: '2026-12-22T00:00:00.000Z', to: '2027-01-02T00:00:00.000Z' }] }), NOW);
    if ('kind' in result) throw new Error(result.detail);
    expect(result.file.timeOff).toEqual([{ from: '2026-12-22T00:00:00.000Z', to: '2027-01-02T00:00:00.000Z' }]);
    const writes = s.model.log.filter((r) => r.method !== 'GET');
    expect(writes.map((r) => decodeURIComponent(r.path))).toEqual(['/api/v4/projects/payments/balto-team/repository/files/members/ana.json']);
  });

  it('UC-29 E2 / UC-03: a Developer cannot change team.json; an admin can', async () => {
    const { s, gitlab, ref } = await created();
    s.model.signedInAs = s.people.ana.id;
    expect(await updateTeamFile(gitlab, ref, (t) => ({ ...t, name: 'Mine' }), 'Balto')).toMatchObject({ kind: 'refused' });
    s.model.signedInAs = s.people.teo.id;
    expect(await updateTeamFile(gitlab, ref, (t) => ({ ...t, name: 'Payments team' }), 'Balto')).toMatchObject({ file: { name: 'Payments team' } });
  });
});
