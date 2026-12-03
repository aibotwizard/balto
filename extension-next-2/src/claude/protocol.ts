// What Balto in Chrome and Balto in VS Code say to each other about the conversations with Claude
// Code (docs/extension-next/claude-tab.md, UC-37). Chrome asks over HTTP on the loopback address;
// VS Code, in the workspace, runs Claude Code and keeps the conversations while its window is open.
// Pure: no network, no storage.

export const BRIDGE = 'balto-claude';
/**
 * 2: several conversations at once (UC-37 A8). A bridge of version 1 keeps one, and names none.
 * 3: the project of each conversation, and the Claude Code sessions open elsewhere (UC-37 A11).
 */
export const BRIDGE_VERSION = 3;
/** The oldest bridge Chrome connects to. A bridge of version 2 lists no session open elsewhere. */
export const BRIDGE_MIN = 2;
/** How many conversations the bridge keeps at once (UC-37 E6). */
export const SESSIONS_MAX = 8;

/** One thing that happened in the conversation. `n` counts from 0 and never repeats. */
export type BridgeEvent = { n: number } & EventBody;

export type EventBody =
  /** What the member sent. */
  | { kind: 'prompt'; text: string }
  /** A piece of what Claude wrote; the pieces of one answer follow each other. */
  | { kind: 'text'; text: string }
  /** Claude used a tool: its name and what it was used on, a file or the first line of a command. Never what came back. */
  | { kind: 'tool'; name: string; about: string }
  /** Claude Code's settings did not allow the tool. */
  | { kind: 'denied'; name: string; about: string }
  /** The turn ended. */
  | { kind: 'done'; outcome: 'ok' | 'failed' | 'stopped'; error: string | null };

/**
 * One conversation that was started from Balto's Claude tab (UC-37 A8). `id` is the session id it
 * was given for Claude Code. `title` is the first line of its first prompt, cut short, or '' before
 * a prompt. `running`: Claude is working in it now. `next` is the number its next event gets.
 * The times are in ISO 8601, UTC: when it was added, and when something last happened in it.
 */
export type SessionInfo = { id: string; title: string; running: boolean; next: number; startedAt: string; lastAt: string; project: Project | null };

/**
 * The project a folder is in (UC-37 A11): the git repository's name, from its "origin" remote or
 * else its folder, and the branch checked out, or null when none is. A folder outside git is
 * named by itself, with no branch.
 */
export type Project = { name: string; branch: string | null };

/** Where a Claude Code session open elsewhere runs. */
export type Where = 'vscode' | 'terminal' | 'other';

/**
 * A Claude Code session that is open on the workspace's machine and was not started from the tab
 * (UC-37 A11): in a terminal, or in the Claude Code extension, in any folder. `id` is its session
 * id. `title` is Claude Code's title for it, or its name. `running`: Claude Code says it is working.
 * `lastAt` is when Claude Code last said something about it, in ISO 8601, UTC.
 */
export type OpenSession = { id: string; title: string; project: Project | null; where: Where; running: boolean; lastAt: string };

/** Who answers, the project of its workspace, the conversations it keeps, and the sessions open elsewhere. */
export type Hello = { bridge: typeof BRIDGE; version: number; workspace: string; project: Project | null; sessions: SessionInfo[]; open: OpenSession[] };

/** The events of one conversation from a number on. `first` is the oldest one still kept. With them, the list of all conversations as it is now. */
export type Events = { events: BridgeEvent[]; first: number; next: number; running: boolean; sessions: SessionInfo[]; open: OpenSession[] };

/**
 * What a session open elsewhere said lately (UC-37 A11), read from Claude Code's own record: the
 * prompts, Claude's words and the tools it used, never what it thought or what a tool returned.
 * Read only: it is read whole each time, and `n` counts within one answer.
 */
export type Transcript = { events: BridgeEvent[]; running: boolean; sessions: SessionInfo[]; open: OpenSession[] };

export type Refusal = 'code_invalid' | 'not_from_balto' | 'busy' | 'too_long' | 'empty' | 'not_found' | 'no_conversation' | 'no_claude_panel' | 'too_many';

export const SECRET = /^[A-Za-z0-9_-]{1,200}$/;
const LOOPBACK = new Set(['127.0.0.1', 'localhost']);

/** The code the member copies from VS Code: the address on this computer, then the secret. */
export const codeOf = (address: string, secret: string): string => `${address.replace(/\/+$/, '')}#${secret}`;

/**
 * Reads a connection code. Only a loopback address is a code, so a prompt and the secret can go
 * nowhere but to this computer. `pattern` is what Chrome is asked to allow.
 */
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
