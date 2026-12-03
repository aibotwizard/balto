// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectInstallation } from './detect';

const fixtures = join(__dirname, '..', '..', 'test', 'fixtures');
const page = (file: string) => new DOMParser().parseFromString(readFileSync(join(fixtures, file), 'utf8'), 'text/html');

describe('T0.22 AC1: detectInstallation', () => {
  it('UC-01 step 2: recognises a GitLab MR page of the latest release and its project', () => {
    expect(detectInstallation(page('gitlab-latest/mr-page.html'), new URL('https://gitlab.company.test/gitlab-org/gitlab-runner/-/merge_requests/7900'))).toEqual({
      kind: 'gitlab',
      base: 'https://gitlab.company.test',
      version: null,
      projectPath: 'gitlab-org/gitlab-runner',
      pageType: 'projects:merge_requests:show',
    });
  });

  it('UC-01 step 2: recognises a project\'s MR overview', () => {
    const found = detectInstallation(page('gitlab-latest/mr-overview.html'), new URL('https://gitlab.company.test/gitlab-org/gitlab-runner/-/merge_requests'));
    expect(found).toMatchObject({ kind: 'gitlab', base: 'https://gitlab.company.test', pageType: 'projects:merge_requests:index' });
  });

  it('UC-01 rules: keeps the sub-path of a GitLab served under one', () => {
    const found = detectInstallation(page('gitlab-latest/mr-page-subpath.html'), new URL('https://dev.company.test:8443/gitlab/gitlab-org/gitlab-runner/-/merge_requests/7900'));
    expect(found?.base).toBe('https://dev.company.test:8443/gitlab');
  });

  it('UC-01 step 6: recognises Jira at the root, with its version', () => {
    expect(detectInstallation(page('jira/issue-root.html'), new URL('https://jira.mongodb.org/browse/SERVER-1'))).toMatchObject({
      kind: 'jira',
      base: 'https://jira.mongodb.org',
      version: '11.3.12',
    });
  });

  it('UC-01 rules: keeps the sub-path of a Jira served under one', () => {
    expect(detectInstallation(page('jira/issue-subpath.html'), new URL('https://issues.apache.org/jira/browse/KAFKA-1'))).toMatchObject({
      kind: 'jira',
      base: 'https://issues.apache.org/jira',
      version: '10.3.26',
    });
  });

  it('UC-01 E1: a page that is neither gives null, whatever its address says', () => {
    expect(detectInstallation(page('neither.html'), new URL('https://gitlab.company.test/blog/gitlab-tips'))).toBeNull();
  });

  it('UC-01 E1: never decides by host name: a GitLab page on any host is GitLab', () => {
    expect(detectInstallation(page('gitlab-latest/mr-page.html'), new URL('https://code.internal/gitlab-org/gitlab-runner/-/merge_requests/7900'))?.base).toBe('https://code.internal');
  });

  it('UC-01 E1: GitLab.com is a GitLab like any other: its own page states it, and the address is its own', () => {
    // The fixtures were recorded from gitlab.com (test/fixtures/gitlab-latest/README.md).
    expect(detectInstallation(page('gitlab-latest/mr-page.html'), new URL('https://gitlab.com/gitlab-org/gitlab-runner/-/merge_requests/7900'))).toEqual({
      kind: 'gitlab',
      base: 'https://gitlab.com',
      version: null,
      projectPath: 'gitlab-org/gitlab-runner',
      pageType: 'projects:merge_requests:show',
    });
  });

  it('UC-01 E2: a browser page is not read', () => {
    expect(detectInstallation(page('gitlab-latest/mr-page.html'), new URL('chrome://extensions/'))).toBeNull();
  });

  it('runs on its own source alone, as scripting.executeScript sends it', () => {
    // A function that referred to anything outside itself would fail once rebuilt from its text.
    const rebuilt = new Function(`return (${detectInstallation.toString()})`)() as typeof detectInstallation;
    expect(rebuilt(page('jira/issue-root.html'), new URL('https://jira.mongodb.org/browse/SERVER-1'))?.kind).toBe('jira');
  });
});
