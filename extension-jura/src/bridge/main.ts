// The bridge's command (JA-02.6), for the dev container's terminal:
//   node bridge.mjs [--port 47816] [--cwd <folder>] [--claude <path>]
// It listens on 127.0.0.1, prints the connection code once, and ends on Ctrl+C, stopping every turn.
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { PORT } from '../shared/protocol';
import { startBridge } from './bridge';
import { createRun } from './run';

const HELP = `Jura bridge: lets Jura in Chrome send prompts to Claude Code here, and serves Claude Code Jira's tools through Jura.

  node bridge.mjs [--port ${PORT}] [--cwd <folder>] [--claude <path>]

  --port    the port on 127.0.0.1 (default ${PORT}; another free one when it is taken)
  --cwd     the folder Claude Code runs in (default ~/.jura/work, kept empty)
  --claude  Claude Code's command, when it is not "claude" on the path
`;

function option(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

async function main(): Promise<void> {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    process.stdout.write(HELP);
    return;
  }
  const cwd = option('cwd') ?? join(homedir(), '.jura', 'work');
  mkdirSync(cwd, { recursive: true });
  const claude = option('claude');
  const candidates = () => [...(claude ? [claude] : []), 'claude', join(homedir(), '.local', 'bin', 'claude'), join(homedir(), '.claude', 'local', 'claude')];
  const run = createRun({ candidates, env: process.env });
  const random = () => randomBytes(32).toString('base64url');
  const wanted = Number(option('port') ?? PORT);
  // JURA_HOLD_MS: for trying the re-call of a held call without waiting four minutes.
  const holdMs = Number(process.env.JURA_HOLD_MS) || undefined;
  const start = (port: number) => startBridge({ port, cwd, run, random, newId: randomUUID, ...(holdMs ? { holdMs } : {}) });
  const bridge = await start(wanted).catch((e: NodeJS.ErrnoException) => (e.code === 'EADDRINUSE' && !option('port') ? start(0) : Promise.reject(e)));
  process.stdout.write(`Jura bridge listening on http://127.0.0.1:${bridge.port}\nClaude Code runs in ${cwd}\n\nConnection code, for Jura in Chrome (shown once):\n\n  ${bridge.code}\n\nCtrl+C stops the bridge and every turn.\n`);
  const stop = () => {
    process.stdout.write('\nStopping…\n');
    void bridge.close().then(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((e: unknown) => {
  process.stderr.write(`The bridge could not start: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
