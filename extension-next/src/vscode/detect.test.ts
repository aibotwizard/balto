import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { branchOfHead, checkoutOf } from './branch';
import { addressOf, basesOfRemote, candidates, projectOfRemote, remotesOf } from './detect';

const CONFIG = `[core]
\trepositoryformatversion = 0
[remote "origin"]
\turl = git@code.company.test:payments/api.git
\tfetch = +refs/heads/*:refs/remotes/origin/*
[remote "upstream"]
\turl = https://code.company.test:8443/gitlab/payments/api.git
`;

describe('UC-36 step 1: where the GitLab address comes from', () => {
  it('an address as typed: with a scheme, without a trailing slash; anything else is none', () => {
    expect(addressOf(' https://code.company.test/ ')).toBe('https://code.company.test');
    expect(addressOf('code.company.test')).toBe('https://code.company.test');
    expect(addressOf('http://127.0.0.1:5200/gitlab/')).toBe('http://127.0.0.1:5200/gitlab');
    expect([addressOf(''), addressOf(null), addressOf('ftp://code.company.test'), addressOf('not an address')]).toEqual([null, null, null, null]);
  });

  it('the remotes of a git config, and where each one\'s GitLab may be', () => {
    expect(remotesOf(CONFIG)).toEqual(['git@code.company.test:payments/api.git', 'https://code.company.test:8443/gitlab/payments/api.git']);
    expect(basesOfRemote('git@code.company.test:payments/api.git')).toEqual(['https://code.company.test']);
    expect(basesOfRemote('ssh://git@code.company.test:2222/payments/api.git')).toEqual(['https://code.company.test']);
    // Three folders may be a group with a subgroup, or an installation under a sub-path: the host itself first.
    expect(basesOfRemote('https://code.company.test:8443/gitlab/payments/api.git')).toEqual(['https://code.company.test:8443', 'https://code.company.test:8443/gitlab']);
    expect(basesOfRemote('/srv/git/api.git')).toEqual([]);
  });

  it('in order: the setting, the environment, the git remotes; each address once', () => {
    const found = candidates({ setting: 'https://set.company.test/', env: { GITLAB_HOST: 'code.company.test', CI_SERVER_URL: 'https://ci.company.test' }, gitConfigs: [CONFIG] });
    expect(found).toEqual([
      { base: 'https://set.company.test', from: 'setting' },
      { base: 'https://code.company.test', from: 'environment' },
      { base: 'https://ci.company.test', from: 'environment' },
      { base: 'https://code.company.test:8443', from: 'git remote' },
      { base: 'https://code.company.test:8443/gitlab', from: 'git remote' },
    ]);
    expect(candidates({ setting: null, env: {}, gitConfigs: [] })).toEqual([]);
  });

  it('UC-36 A3: the project a remote names under the team\'s GitLab', () => {
    expect(projectOfRemote('git@code.company.test:payments/api.git', 'https://code.company.test')).toBe('payments/api');
    expect(projectOfRemote('https://code.company.test/gitlab/payments/api.git', 'https://code.company.test/gitlab')).toBe('payments/api');
    expect(projectOfRemote('git@code.company.test:payments/sub/api.git', 'https://code.company.test')).toBe('payments/sub/api');
    expect(projectOfRemote('git@elsewhere.test:payments/api.git', 'https://code.company.test')).toBeNull();
  });
});

describe('UC-36 A3: the branch that is checked out', () => {
  it('is read from HEAD; a detached HEAD is no branch', () => {
    expect(branchOfHead('ref: refs/heads/feature/retry-webhooks\n')).toBe('feature/retry-webhooks');
    expect(branchOfHead('4978191c0ffee4978191c0ffee4978191c0ffee0\n')).toBeNull();
  });

  it('a folder, a worktree whose .git is a file, and a folder that is no checkout', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'balto-git-'));
    mkdirSync(join(repo, '.git', 'worktrees', 'wt'), { recursive: true });
    writeFileSync(join(repo, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    writeFileSync(join(repo, '.git', 'config'), CONFIG);
    expect(await checkoutOf(repo)).toEqual({ branch: 'main', config: CONFIG });
    const worktree = mkdtempSync(join(tmpdir(), 'balto-wt-'));
    writeFileSync(join(worktree, '.git'), `gitdir: ${join(repo, '.git', 'worktrees', 'wt')}\n`);
    writeFileSync(join(repo, '.git', 'worktrees', 'wt', 'HEAD'), 'ref: refs/heads/retry-webhooks\n');
    writeFileSync(join(repo, '.git', 'worktrees', 'wt', 'commondir'), '../..\n');
    expect(await checkoutOf(worktree)).toEqual({ branch: 'retry-webhooks', config: CONFIG });
    expect(await checkoutOf(mkdtempSync(join(tmpdir(), 'balto-none-')))).toBeNull();
  });
});
