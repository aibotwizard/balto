import { describe, expect, it } from 'vitest';
import { gitlabPageOf } from './gitlab_url.js';

describe('T0.24: which GitLab page a tab shows', () => {
  const BASE = 'https://gitlab.company.test';

  it('UC-24 A1: an MR page, with a nested group and a tab of the MR', () => {
    expect(gitlabPageOf(BASE, `${BASE}/payments/api/-/merge_requests/12`)).toEqual({ kind: 'merge_request', projectPath: 'payments/api', iid: 12 });
    expect(gitlabPageOf(BASE, `${BASE}/a/b/c/-/merge_requests/7/diffs?view=inline#note_1`)).toEqual({ kind: 'merge_request', projectPath: 'a/b/c', iid: 7 });
  });

  it("UC-24 step 1: a project's MR overview", () => {
    expect(gitlabPageOf(BASE, `${BASE}/payments/api/-/merge_requests`)).toEqual({ kind: 'overview', projectPath: 'payments/api' });
    expect(gitlabPageOf(BASE, `${BASE}/payments/api/-/merge_requests/?state=opened`)).toEqual({ kind: 'overview', projectPath: 'payments/api' });
  });

  it('UC-01: GitLab under a sub-path is read only under it', () => {
    const sub = 'https://code.company.test/gitlab';
    expect(gitlabPageOf(sub, 'https://code.company.test/gitlab/payments/api/-/merge_requests/3')).toEqual({ kind: 'merge_request', projectPath: 'payments/api', iid: 3 });
    expect(gitlabPageOf(sub, 'https://code.company.test/other/payments/api/-/merge_requests/3')).toBeNull();
    expect(gitlabPageOf(sub, 'https://code.company.test/gitlabx/payments/api/-/merge_requests/3')).toBeNull();
  });

  it('UC-24 E5: another address, another scheme and other pages are not GitLab pages of the team', () => {
    expect(gitlabPageOf(BASE, 'https://gitlab.other.test/payments/api/-/merge_requests/12')).toBeNull();
    expect(gitlabPageOf(BASE, 'http://gitlab.company.test/payments/api/-/merge_requests/12')).toBeNull();
    expect(gitlabPageOf(BASE, `${BASE}/payments/api/-/issues/12`)).toBeNull();
    expect(gitlabPageOf(BASE, `${BASE}/payments/api/-/merge_requests/new`)).toBeNull();
    expect(gitlabPageOf(BASE, 'not a link')).toBeNull();
  });
});
