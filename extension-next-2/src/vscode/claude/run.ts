// Starts Claude Code for one turn (claude-tab.md, section 4): the one file of Balto that starts a
// process. Headless, in the workspace's folder, with the workspace's own environment, so Claude
// Code finds its settings and its credentials (for example Bedrock's) as it does in the terminal.
// The prompt goes to its input, never into its arguments. What Claude Code may do without asking
// is decided by Claude Code's own settings: Balto passes no flag that widens it.
import { spawn } from 'node:child_process';
import type { Run } from './conversation';

const KILL_AFTER_MS = 4000;
const NOT_FOUND = 'Claude Code was not found in this workspace. Install it where VS Code runs the workspace, or install the Claude Code extension there.';
/** Set by a Claude Code that runs around VS Code: a Claude Code started here is not inside it. */
const NOT_PASSED_ON = ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT'];

export function createRun(o: { /** Where Claude Code may be, the first that exists is used. */ candidates(): string[]; env: Record<string, string | undefined> }): Run {
  return ({ prompt, session, resume, copyOf, cwd, onLine }) => {
    const env = Object.fromEntries(Object.entries(o.env).filter(([name]) => !NOT_PASSED_ON.includes(name)));
    // UC-37 A11: a copy of a session open elsewhere is a new session, under the conversation's own id; the one copied is left as it is.
    const which = copyOf ? ['--resume', copyOf, '--fork-session', '--session-id', session] : [resume ? '--resume' : '--session-id', session];
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', ...which];
    let stop: () => void = () => undefined;
    let stopped = false;

    const attempt = (command: string): Promise<{ code: number | null; error: string | null } | 'missing'> =>
      new Promise((resolve) => {
        const child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
        let out = '';
        let err = '';
        let kill: ReturnType<typeof setTimeout> | undefined;
        stop = () => {
          child.kill('SIGINT');
          kill ??= setTimeout(() => child.kill('SIGKILL'), KILL_AFTER_MS);
        };
        if (stopped) stop();
        child.on('error', (error: NodeJS.ErrnoException) => {
          clearTimeout(kill);
          resolve(error.code === 'ENOENT' || error.code === 'EACCES' ? 'missing' : { code: null, error: `Claude Code could not be started: ${error.message}` });
        });
        child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
          out += chunk;
          const lines = out.split('\n');
          out = lines.pop() ?? '';
          for (const line of lines) if (line.trim()) onLine(line);
        });
        child.stderr.setEncoding('utf8').on('data', (chunk: string) => (err = (err + chunk).slice(-4000)));
        child.stdin.on('error', () => undefined);
        child.stdin.end(prompt);
        child.on('close', (code) => {
          clearTimeout(kill);
          if (out.trim()) onLine(out);
          const last = err.split('\n').map((line) => line.trim()).filter(Boolean).pop() ?? null;
          resolve({ code, error: code === 0 ? null : last });
        });
      });

    const done = (async () => {
      for (const command of o.candidates()) {
        const ended = await attempt(command);
        if (ended !== 'missing') return ended;
      }
      return { code: null, error: NOT_FOUND };
    })();
    return {
      done,
      stop() {
        stopped = true;
        stop();
      },
    };
  };
}
