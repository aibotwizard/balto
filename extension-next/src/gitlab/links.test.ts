import { describe, expect, it } from 'vitest';
import { homeLinks, mrLinks, mrRootOf, sameMr, ticketLink } from './links';

describe('Links to GitLab (plan E4b.2)', () => {
  it('UC-06 A6: the links of an MR come from its own link, also under a sub-path', () => {
    const links = mrLinks({ webUrl: 'https://git.company.test/gitlab/payments/api/-/merge_requests/131', pipeline: 'failed' }, ticketLink('PAY-123', 'https://jira.company.test/'));
    expect(links).toEqual({
      overview: 'https://git.company.test/gitlab/payments/api/-/merge_requests/131',
      changes: 'https://git.company.test/gitlab/payments/api/-/merge_requests/131/diffs',
      pipeline: 'https://git.company.test/gitlab/payments/api/-/merge_requests/131/pipelines',
      ticket: 'https://jira.company.test/browse/PAY-123',
      projectMrs: 'https://git.company.test/gitlab/payments/api/-/merge_requests',
    });
  });

  it('UC-06 A6: no pipeline and no ticket give no link, never a guessed one', () => {
    const links = mrLinks({ webUrl: 'https://git.company.test/payments/api/-/merge_requests/7', pipeline: 'none' }, ticketLink('PAY-123', null));
    expect(links.pipeline).toBeNull();
    expect(links.ticket).toBeNull();
  });

  it('the member\'s own list and the team space\'s members hang on the allowed address', () => {
    expect(homeLinks('https://git.company.test/gitlab/', 'payments/balto-team')).toEqual({ myMrs: 'https://git.company.test/gitlab/dashboard/merge_requests', members: 'https://git.company.test/gitlab/payments/balto-team/-/project_members' });
    expect(homeLinks('https://git.company.test', null).members).toBeNull();
  });

  it('one tab per MR: a tab on any part of the MR is the same MR; !13 is not !131', () => {
    const mr = 'https://git.company.test/payments/api/-/merge_requests/131';
    expect(mrRootOf(`${mr}/diffs?tab=1#note_4`)).toBe(mr);
    expect(sameMr(`${mr}/pipelines`, `${mr}/diffs`)).toBe(true);
    expect(sameMr('https://git.company.test/payments/api/-/merge_requests/13', `${mr}/diffs`)).toBe(false);
    expect(sameMr('https://git.company.test/payments/api', mr)).toBe(false);
  });
});
