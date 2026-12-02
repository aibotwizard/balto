// What Balto in Chrome and Balto in VS Code say to each other about the conversations with Claude
// Code (docs/extension-next/claude-tab.md, UC-37). Chrome asks over HTTP on the loopback address;
// VS Code, in the workspace, runs Claude Code and keeps the conversations while its window is open.
// Pure: no network, no storage.

export const BRIDGE = 'balto-claude';
/** 2: several conversations at once (UC-37 A8). A bridge of version 1 keeps one, and names none. */
export const BRIDGE_VERSION = 2;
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
export type SessionInfo = { id: string; title: string; running: boolean; next: number; startedAt: string; lastAt: string };

/** Who answers, and the conversations it keeps: where Claude is working first, then the most recently active. */
export type Hello = { bridge: typeof BRIDGE; version: number; workspace: string; sessions: SessionInfo[] };

/** The events of one conversation from a number on. `first` is the oldest one still kept. With them, the list of all conversations as it is now. */
export type Events = { events: BridgeEvent[]; first: number; next: number; running: boolean; sessions: SessionInfo[] };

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
