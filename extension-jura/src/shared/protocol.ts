// What the extension and the bridge say to each other (architecture, section 4). The extension asks
// over HTTP on the loopback address; the bridge, in the dev container, runs Claude Code and queues
// its calls to Jira's tools until the browser answers them. Pure: no network, no storage.

export const BRIDGE = 'jura';
export const BRIDGE_VERSION = 1;
/** How many conversations the bridge keeps at once (JA-04.3). */
export const SESSIONS_MAX = 8;
export const PROMPT_MAX = 100_000;
/** The port the bridge takes when it is free. Not a registered port. */
export const PORT = 47816;

/** One thing that happened in a conversation. `n` counts from 0 and never repeats. */
export type BridgeEvent = { n: number } & EventBody;

export type EventBody =
  /** What you sent. `at` is when, in ISO 8601 (also on `call` and `done`): for the receipt of a turn. */
  | { kind: 'prompt'; text: string; at?: string }
  /** A piece of what Claude wrote; the pieces of one answer follow each other. */
  | { kind: 'text'; text: string }
  /** Claude called one of Jura's tools (JA-05.7). `about` is the issue key or what the call is about. */
  | { kind: 'call'; id: string; tool: string; about: string; at?: string }
  /** How a call ended, in the words of the call row. `code` is the refusal's code, a closed word (JA-05.10). */
  | { kind: 'outcome'; id: string; ok: boolean; note: string; code?: string | null }
  /** Claude used a tool that is not Jura's. There should be none: it is shown so nobody misses it. */
  | { kind: 'tool'; name: string; about: string }
  /** Claude Code refused a tool. */
  | { kind: 'denied'; name: string; about: string }
  /** The turn ended. */
  | { kind: 'done'; outcome: 'ok' | 'failed' | 'stopped'; error: string | null; at?: string };

/** One conversation (JA-04). `id` is also its Claude Code session id. Times in ISO 8601, UTC. */
export type SessionInfo = { id: string; title: string; running: boolean; next: number; startedAt: string; lastAt: string };

export type Hello = { bridge: typeof BRIDGE; version: number; name: string; sessions: SessionInfo[] };
export type Events = { events: BridgeEvent[]; first: number; next: number; running: boolean; sessions: SessionInfo[] };

/** A call of one of Jura's tools that waits for the browser. `turn` counts the conversation's prompts. */
export type Call = { id: string; session: string; turn: number; tool: string; args: unknown; at: string };
export type Calls = { calls: Call[]; version: number };

/**
 * What the browser answers a call. `note` is the call row's words: "", "approved", "not allowed:
 * outside ATK". `say` is the refusal in words for Claude.
 */
export type CallResult = { ok: true; value: unknown; note: string } | { ok: false; error: string; say: string; note: string };

export type Refusal = 'code_invalid' | 'not_from_jura' | 'busy' | 'too_long' | 'empty' | 'not_found' | 'no_conversation' | 'too_many';
export const REFUSALS: readonly Refusal[] = ['code_invalid', 'not_from_jura', 'busy', 'too_long', 'empty', 'not_found', 'no_conversation', 'too_many'];

export const SECRET = /^[A-Za-z0-9_-]{16,200}$/;
const LOOPBACK = new Set(['127.0.0.1', 'localhost']);

/** The connection code the bridge prints: its address on this computer, then the secret (JA-02.1). */
export const codeOf = (address: string, secret: string): string => `${address.replace(/\/+$/, '')}#${secret}`;

/** Reads a connection code. Only a loopback address is a code. `pattern` is what Chrome is asked to allow. */
export function parseCode(code: string): { base: string; secret: string; pattern: string } | null {
  let url: URL;
  try {
    url = new URL(code.trim());
  } catch {
    return null;
  }
  const secret = url.hash.slice(1);
  if (url.protocol !== 'http:' || !LOOPBACK.has(url.hostname) || url.username || url.password || url.pathname !== '/' || url.search || !SECRET.test(secret)) return null;
  return { base: url.origin, secret, pattern: `http://${url.hostname}/*` };
}
