// The bridge put together (JA-02.6): the conversations, the call queue, the pairing and the routes,
// on one socket. main.ts gives it the command line; the end-to-end tests start it the same way.
import { codeOf } from '../shared/protocol';
import { createCalls } from './calls';
import { createSessions } from './conversation';
import { createPairing } from './pairing';
import { createRoutes } from './routes';
import type { Run } from './run';
import { listen, type Listening } from './server';

export type BridgeOptions = {
  port: number;
  cwd: string;
  run: Run;
  /** A new secret: 256 random bits, in letters a code can carry. */
  random(): string;
  /** A new UUID. */
  newId(): string;
  awayMs?: number;
  /** How long a tool call is held before Claude is told to call again. */
  holdMs?: number;
};

export type Bridge = { port: number; code: string; close(): Promise<void> };

export async function startBridge(o: BridgeOptions): Promise<Bridge> {
  let port = o.port;
  const calls = createCalls({ newId: o.newId, ...(o.awayMs ? { awayMs: o.awayMs } : {}) });
  const sessions = createSessions({ run: o.run, calls, cwd: o.cwd, mcpUrl: () => `http://127.0.0.1:${port}/mcp`, newId: o.newId, newToken: o.random, ...(o.holdMs ? { holdMs: o.holdMs } : {}) });
  const pairing = createPairing(o.random);
  const name = o.cwd.split(/[\\/]/).filter(Boolean).pop() ?? '';
  const handle = createRoutes({ sessions, calls, allowed: pairing.allowed, name: () => name });
  const listening: Listening = await listen({ port: o.port, handle });
  port = listening.port;
  const sweep = setInterval(() => calls.sweep(), 5_000);
  sweep.unref?.();
  return {
    port,
    code: codeOf(`http://127.0.0.1:${port}`, pairing.mint()),
    async close() {
      clearInterval(sweep);
      sessions.stopAll();
      calls.drop(null, { ok: false, error: 'stopped', say: 'The bridge was stopped.', note: 'stopped' });
      await listening.close();
    },
  };
}
