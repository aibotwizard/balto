// The real thing: a process is started, written to and stopped. Claude Code is played by
// test/fixtures/claude/fake-claude.mjs, which prints lines of the shape the real one prints.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRun } from './run';

export const FAKE = join(__dirname, '..', '..', '..', 'test', 'fixtures', 'claude', 'fake-claude.mjs');
const SESSION = '11111111-2222-4333-8444-555555555555';

function setUp(candidates = [FAKE], env: Record<string, string | undefined> = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'balto-run-'));
  const log = join(cwd, 'started.log');
  const run = createRun({ candidates: () => candidates, env: { ...process.env, FAKE_CLAUDE_LOG: log, ...env } });
  const lines: string[] = [];
  const start = (prompt: string, resume = false) => run({ prompt, session: SESSION, resume, cwd, onLine: (line) => void lines.push(line) });
  const started = () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { args: string[]; cwd: string; prompt: string; nested: string | null; region: string | null });
  return { cwd, start, lines, started };
}

describe('Starting Claude Code for one turn (UC-37 step 3)', () => {
  it('UC-37: Claude Code runs in the workspace, headless, gets the prompt on its input and its lines are passed on', async () => {
    const { start, lines, started, cwd } = setUp([FAKE], { CLAUDECODE: '1', AWS_REGION: 'eu-central-1' });
    expect(await start('Hello --not-a-flag').done).toEqual({ code: 0, error: null });
    const [first] = started();
    expect(first?.args).toEqual(['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--session-id', SESSION]);
    // The prompt is not an argument: whatever it says, it cannot become a flag.
    expect(first?.prompt).toBe('Hello --not-a-flag');
    expect(first?.cwd.endsWith(cwd.split('/').pop() ?? '')).toBe(true);
    // The workspace's own environment reaches Claude Code, for example the Bedrock region; the mark of a Claude Code around VS Code does not.
    expect(first).toMatchObject({ region: 'eu-central-1', nested: null });
    expect(lines.map((line) => (JSON.parse(line) as { type: string }).type)).toEqual(['system', 'stream_event', 'stream_event', 'assistant', 'result']);
  });

  it('UC-37 A11: a copy of a session open elsewhere is begun under its own id; the session copied is only resumed from', async () => {
    const { cwd, started } = setUp();
    const run = createRun({ candidates: () => [FAKE], env: { ...process.env, FAKE_CLAUDE_LOG: join(cwd, 'started.log') } });
    await run({ prompt: 'Go on', session: SESSION, resume: false, copyOf: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', cwd, onLine: () => undefined }).done;
    expect(started()[0]?.args.slice(5)).toEqual(['--resume', 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', '--fork-session', '--session-id', SESSION]);
  });

  it('UC-37 step 4: the next turn resumes the session', async () => {
    const { start, started } = setUp();
    await start('Again', true).done;
    expect(started()[0]?.args.slice(-2)).toEqual(['--resume', SESSION]);
  });

  it('UC-37 A2: Stop interrupts Claude Code', async () => {
    const { start, lines } = setUp();
    const turn = start('SLOW');
    while (lines.length < 2) await new Promise((resolve) => setTimeout(resolve, 10));
    turn.stop();
    expect(await turn.done).toMatchObject({ code: 130 });
  });

  it('UC-37 E2: a Claude Code that fails ends with the last thing it said about it', async () => {
    const { start } = setUp();
    expect(await start('CRASH').done).toEqual({ code: 1, error: 'Could not load credentials from any providers' });
  });

  it('UC-37 E2: the first Claude Code that exists is used, and when there is none that is said', async () => {
    const { start, started } = setUp(['/nowhere/claude', FAKE]);
    expect(await start('Hello').done).toEqual({ code: 0, error: null });
    expect(started()).toHaveLength(1);
    const none = setUp(['/nowhere/claude', '/nowhere/else/claude']);
    const ended = await none.start('Hello').done;
    expect(ended.code).toBeNull();
    expect(ended.error).toMatch(/^Claude Code was not found/);
  });
});
