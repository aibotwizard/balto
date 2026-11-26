import { describe, expect, it } from 'vitest';
import { GITLAB, observation } from '../../../test/observation.js';
import { guardAll, guardObservation } from './guard.js';

const scope = { gitlabUrl: GITLAB, projectPaths: ['payments/api'] };

describe('T0.21 AC3: the scope guard', () => {
  it('UC-24 A1: lets a tracked project\'s observation through', () => {
    expect(guardObservation(observation(), scope).ok).toBe(true);
  });

  it('UC-24 E5: drops an observation for another GitLab address', () => {
    const other = observation({ gitlabUrl: 'https://gitlab.other.test', webUrl: 'https://gitlab.other.test/payments/api/-/merge_requests/12' });
    expect(guardObservation(other, scope)).toMatchObject({ ok: false, reason: 'other_address' });
  });

  it('UC-24 E5: drops an MR whose link is not under the team\'s address', () => {
    const smuggled = observation({ webUrl: 'https://gitlab.company.test.evil.test/payments/api/-/merge_requests/12' });
    expect(guardObservation(smuggled, scope)).toMatchObject({ ok: false, reason: 'other_address' });
  });

  it('UC-24 A6: drops an observation for a project the team does not track', () => {
    const untracked = observation({ projectPath: 'infra/modules', webUrl: `${GITLAB}/infra/modules/-/merge_requests/3` });
    expect(guardObservation(untracked, scope)).toMatchObject({ ok: false, reason: 'untracked_project' });
  });

  it('constitution article 12: drops an observation with a field outside the schema', () => {
    const withDescription = { ...observation(), description: 'The full description text' };
    expect(guardObservation(withDescription, scope)).toMatchObject({ ok: false, reason: 'outside_schema', detail: 'description: not part of the API' });
    const nested = observation();
    (nested.author as Record<string, unknown>).email = 'teo@company.test';
    expect(guardObservation(nested, scope)).toMatchObject({ ok: false, reason: 'outside_schema', detail: 'author.email: not part of the API' });
  });

  it('constitution article 12: drops an observation that breaks the schema\'s types and limits', () => {
    expect(guardObservation({ ...observation(), pipeline: 'unknown' }, scope)).toMatchObject({ reason: 'outside_schema' });
    expect(guardObservation({ ...observation(), iid: 0 }, scope)).toMatchObject({ reason: 'outside_schema' });
    expect(guardObservation({ ...observation(), title: 'x'.repeat(501) }, scope)).toMatchObject({ reason: 'outside_schema' });
    const { title: _title, ...missing } = observation();
    expect(guardObservation(missing, scope)).toMatchObject({ reason: 'outside_schema', detail: 'title: missing' });
  });

  it('UC-01: sends nothing while the team has no GitLab address', () => {
    expect(guardObservation(observation(), { gitlabUrl: null, projectPaths: ['payments/api'] })).toMatchObject({ reason: 'no_address' });
  });

  it('splits a batch into what may be sent and what is dropped', () => {
    const { send, dropped } = guardAll([observation(), observation({ projectPath: 'infra/x' })], scope);
    expect(send).toHaveLength(1);
    expect(dropped).toHaveLength(1);
  });
});
