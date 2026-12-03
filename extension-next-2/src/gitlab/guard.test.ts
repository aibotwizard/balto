import { describe, expect, it } from 'vitest';
import { allowedRead, allowedWrite } from './guard';

describe('The request guard (rule 1, plan E3.4 AC2)', () => {
  it('allows GET under /api/v4 and nothing that reads code', () => {
    expect(allowedRead('/api/v4/user').ok).toBe(true);
    expect(allowedRead('/api/v4/projects/a%2Fb/merge_requests/1/notes?sort=asc').ok).toBe(true);
    expect(allowedRead('/users/sign_in').ok).toBe(false);
    expect(allowedRead('/api/v4/projects/1/merge_requests/1/diffs').ok).toBe(false);
    expect(allowedRead('/api/v4/projects/1/merge_requests/1/changes').ok).toBe(false);
    expect(allowedRead('/api/v4/projects/1/repository/files/x/raw?ref=main').ok).toBe(false);
  });

  it('UC-24 A9: reading the discussions of an MR is allowed; starting, answering or resolving one is not', () => {
    expect(allowedRead('/api/v4/projects/pay%2Fapi/merge_requests/131/discussions?per_page=100&page=1').ok).toBe(true);
    const forbidden: [string, string, Record<string, unknown>][] = [
      ['POST', '/api/v4/projects/pay%2Fapi/merge_requests/131/discussions', { body: 'x' }],
      ['POST', '/api/v4/projects/pay%2Fapi/merge_requests/131/discussions/abc/notes', { body: 'x' }],
      ['PUT', '/api/v4/projects/pay%2Fapi/merge_requests/131/discussions/abc', { resolved: true }],
      ['PUT', '/api/v4/projects/pay%2Fapi/merge_requests/131/discussions/abc/notes/3', { resolved: true }],
    ];
    for (const [method, path, body] of forbidden) expect(allowedWrite(method, path, body).ok, `${method} ${path}`).toBe(false);
  });

  it('UC-25 step 7: allows changing the reviewers of an MR, and nothing else of it', () => {
    expect(allowedWrite('PUT', '/api/v4/projects/pay%2Fapi/merge_requests/131', { reviewer_ids: [4] }).ok).toBe(true);
    for (const body of [{ reviewer_ids: [4], title: 'x' }, { state_event: 'close' }, { labels: 'urgent' }, { description: 'x' }, { assignee_ids: [1] }]) {
      expect(allowedWrite('PUT', '/api/v4/projects/pay%2Fapi/merge_requests/131', body).ok, JSON.stringify(body)).toBe(false);
    }
  });

  it('rule 1: never approves, merges, comments or closes', () => {
    const forbidden: [string, string][] = [
      ['POST', '/api/v4/projects/1/merge_requests/1/approve'],
      ['PUT', '/api/v4/projects/1/merge_requests/1/merge'],
      ['POST', '/api/v4/projects/1/merge_requests/1/notes'],
      ['POST', '/api/v4/projects/1/merge_requests/1/discussions'],
      ['POST', '/api/v4/projects/1/merge_requests'],
      ['PUT', '/api/v4/projects/1'],
    ];
    for (const [method, path] of forbidden) expect(allowedWrite(method, path, { body: 'x' }).ok, `${method} ${path}`).toBe(false);
  });

  it('writes only team.json and member files of the team space', () => {
    const body = { branch: 'members', content: '{}', commit_message: 'Balto: hours' };
    expect(allowedWrite('POST', `/api/v4/projects/7/repository/files/${encodeURIComponent('members/teo.json')}`, body).ok).toBe(true);
    expect(allowedWrite('PUT', `/api/v4/projects/7/repository/files/team.json`, { ...body, last_commit_id: 'abc' }).ok).toBe(true);
    expect(allowedWrite('PUT', `/api/v4/projects/7/repository/files/team.json`, body).ok).toBe(false); // no last_commit_id
    expect(allowedWrite('POST', `/api/v4/projects/7/repository/files/${encodeURIComponent('src/main.go')}`, body).ok).toBe(false);
    expect(allowedWrite('POST', `/api/v4/projects/7/repository/files/${encodeURIComponent('members/../x.json')}`, body).ok).toBe(false);
  });
});
