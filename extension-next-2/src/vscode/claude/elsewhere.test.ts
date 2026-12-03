import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readText } from './claude_files';
import { createElsewhere, eventsOf, recordFolder, runningOf, titleOf, type ElsewhereFiles } from './elsewhere';
import { branchOf, originOf, projectOf, repoName } from './project';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const registry = (over: Record<string, unknown>) => JSON.stringify({ pid: 100, sessionId: A, cwd: '/w/app', kind: 'interactive', entrypoint: 'claude-vscode', name: 'app-1a', nameSource: 'derived', status: 'idle', updatedAt: Date.UTC(2026, 11, 3, 9), ...over });
const line = (o: Record<string, unknown>) => JSON.stringify(o);
const user = (content: unknown, over: Record<string, unknown> = {}) => line({ type: 'user', message: { role: 'user', content }, ...over });
const assistant = (content: unknown[], over: Record<string, unknown> = {}) => line({ type: 'assistant', message: { role: 'assistant', content }, ...over });

/** Claude Code's folder, in memory: the files of "sessions" and "projects", and the processes that run. */
function fakeFiles(files: Record<string, string>, alive: number[]): ElsewhereFiles {
  const root = '/home/me/.claude';
  return {
    root,
    list: async (folder) => [...new Set(Object.keys(files).filter((p) => p.startsWith(`${folder}/`)).map((p) => p.slice(folder.length + 1).split('/')[0] ?? ''))],
    read: async (path) => files[path] ?? null,
    tail: async (path, bytes) => (path in files ? { text: (files[path] ?? '').slice(-Math.max(bytes, 0) || Infinity), whole: bytes >= (files[path] ?? '').length, stamp: String((files[path] ?? '').length) } : null),
    alive: (pid) => alive.includes(pid),
  };
}

describe('The Claude Code sessions open elsewhere (UC-37 A11)', () => {
  it('UC-37 A11: an open session is read from Claude Code\'s file for its process; a run of "claude -p", or a file that misses a field, is none', () => {
    expect(runningOf(registry({}))).toEqual({ pid: 100, id: A, cwd: '/w/app', name: 'app-1a', named: false, where: 'vscode', busy: false, at: Date.UTC(2026, 11, 3, 9) });
    expect(runningOf(registry({ entrypoint: 'cli', status: 'busy', nameSource: 'user', name: 'Payments' }))).toMatchObject({ where: 'terminal', busy: true, named: true, name: 'Payments' });
    expect(runningOf(registry({ entrypoint: 'claude-desktop' }))?.where).toBe('other');
    for (const raw of [registry({ kind: 'print' }), registry({ sessionId: 'not-an-id' }), registry({ cwd: '' }), registry({ pid: '100' }), '{', 'null']) expect(runningOf(raw), raw).toBeNull();
  });

  it('UC-37 A11: what an open session said is its prompts, Claude\'s words and the tools it used; never what Claude thought, what a tool returned, or what Claude Code added to a prompt', () => {
    const lines = [
      line({ type: 'session-owner', sessionId: A }),
      user([{ type: 'text', text: '<ide_selection>secret selection</ide_selection>' }, { type: 'text', text: 'Fix the build' }]),
      user('<command-name>/clear</command-name>'),
      user('Remember this', { isMeta: true }),
      assistant([{ type: 'thinking', thinking: 'I will look at build.mjs' }, { type: 'text', text: 'Looking.' }, { type: 'tool_use', name: 'Read', input: { file_path: '/w/app/build.mjs' } }]),
      user([{ type: 'tool_result', content: 'const secret = 1' }]),
      assistant([{ type: 'text', text: 'Done.' }]),
      assistant([{ type: 'text', text: 'Inside a subagent' }], { isSidechain: true }),
      user('Summary of the conversation so far', { isCompactSummary: true }),
      'cut short {',
    ];
    expect(eventsOf(lines, '/w/app')).toEqual([
      { n: 0, kind: 'prompt', text: 'Fix the build' },
      { n: 1, kind: 'text', text: 'Looking.' },
      { n: 2, kind: 'tool', name: 'Read', about: 'build.mjs' },
      { n: 3, kind: 'text', text: 'Done.' },
    ]);
    const text = JSON.stringify(eventsOf(lines, '/w/app'));
    for (const hidden of ['secret selection', 'I will look', 'const secret', 'subagent', 'Summary', '/clear', 'Remember']) expect(text).not.toContain(hidden);
    // Only the last ones are shown, numbered from 0.
    expect(eventsOf(lines, '/w/app', 2)).toEqual([{ n: 0, kind: 'tool', name: 'Read', about: 'build.mjs' }, { n: 1, kind: 'text', text: 'Done.' }]);
  });

  it('UC-37 A11: an open session is named by Claude Code\'s latest title for it', () => {
    expect(titleOf([line({ type: 'ai-title', aiTitle: 'First' }), user('x'), line({ type: 'ai-title', aiTitle: 'Fix the build' })])).toBe('Fix the build');
    expect(titleOf([user('x')])).toBe('');
    expect(titleOf([line({ type: 'ai-title', aiTitle: 'x'.repeat(80) })])).toHaveLength(60);
  });

  it('UC-37 A11: the list has the sessions whose process runs, not the tab\'s own, with their title, project and where they run; the workspace\'s first', async () => {
    const root = '/home/me/.claude';
    const files = fakeFiles(
      {
        [`${root}/sessions/100.json`]: registry({}),
        [`${root}/sessions/200.json`]: registry({ pid: 200, sessionId: B, cwd: '/w/other', entrypoint: 'cli', status: 'busy', name: 'other-2b', updatedAt: Date.UTC(2026, 11, 3, 10) }),
        // Its process ended: Claude Code left the file behind.
        [`${root}/sessions/300.json`]: registry({ pid: 300, sessionId: C }),
        // One of the tab's own conversations.
        [`${root}/sessions/400.json`]: registry({ pid: 400, sessionId: '44444444-4444-4444-8444-444444444444' }),
        [`${root}/sessions/notes.txt`]: 'not a session',
        [`${root}/projects/${recordFolder('/w/app')}/${A}.jsonl`]: [user('Fix the build'), line({ type: 'ai-title', aiTitle: 'Fix the build' })].join('\n'),
      },
      [100, 200, 400],
    );
    const elsewhere = createElsewhere({ files, projectOf: async (cwd) => ({ name: cwd.split('/').pop() ?? '', branch: 'main' }), ours: () => new Set(['44444444-4444-4444-8444-444444444444']), workspace: () => '/w/app' });
    expect(await elsewhere.list()).toEqual([
      { id: A, title: 'Fix the build', project: { name: 'app', branch: 'main' }, where: 'vscode', running: false, lastAt: '2026-12-03T09:00:00.000Z' },
      // No record found: it is named by its name.
      { id: B, title: 'other-2b', project: { name: 'other', branch: 'main' }, where: 'terminal', running: true, lastAt: '2026-12-03T10:00:00.000Z' },
    ]);
    expect(await elsewhere.transcript(A)).toEqual({ events: [{ n: 0, kind: 'prompt', text: 'Fix the build' }], running: false });
    expect(await elsewhere.find(A)).toEqual({ id: A, cwd: '/w/app', title: 'Fix the build' });
    // A session that is not open, or is the tab's own, is not read and cannot be copied.
    for (const id of [C, '44444444-4444-4444-8444-444444444444', 'x']) {
      expect(await elsewhere.transcript(id)).toBeNull();
      expect(await elsewhere.find(id)).toBeNull();
    }
  });

  it('UC-37 A11: the project is the git repository named by its "origin", and the branch checked out; a worktree is named by its repository, a folder outside git by itself', async () => {
    expect(repoName('git@gitlab.example.com:team/payments-api.git')).toBe('payments-api');
    expect(repoName('https://gitlab.example.com/team/payments-api/')).toBe('payments-api');
    expect(originOf('[core]\n\tbare = false\n[remote "upstream"]\n\turl = https://x/up.git\n[remote "origin"]\n\turl = https://x/team/app.git\n')).toBe('https://x/team/app.git');
    expect(branchOf('ref: refs/heads/feature/login\n')).toBe('feature/login');
    expect(branchOf('0123456789abcdef0123456789abcdef01234567\n')).toBe('0123456');

    const dir = mkdtempSync(join(tmpdir(), 'balto-project-'));
    const repo = join(dir, 'checkout');
    mkdirSync(join(repo, '.git', 'worktrees', 'wt'), { recursive: true });
    mkdirSync(join(repo, 'src', 'deep'), { recursive: true });
    writeFileSync(join(repo, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    writeFileSync(join(repo, '.git', 'config'), '[remote "origin"]\n\turl = git@gitlab.example.com:team/payments-api.git\n');
    expect(await projectOf(join(repo, 'src', 'deep'), readText)).toEqual({ name: 'payments-api', branch: 'main' });
    // A worktree: its ".git" names its folder, which names the repository.
    const tree = join(dir, 'wt');
    mkdirSync(tree);
    writeFileSync(join(tree, '.git'), `gitdir: ${join(repo, '.git', 'worktrees', 'wt')}\n`);
    writeFileSync(join(repo, '.git', 'worktrees', 'wt', 'HEAD'), 'ref: refs/heads/fix\n');
    writeFileSync(join(repo, '.git', 'worktrees', 'wt', 'commondir'), '../..\n');
    expect(await projectOf(tree, readText)).toEqual({ name: 'payments-api', branch: 'fix' });
    const plain = join(dir, 'notes');
    mkdirSync(plain);
    expect(await projectOf(plain, readText)).toEqual({ name: 'notes', branch: null });
  });
});
