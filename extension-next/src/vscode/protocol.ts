// The messages between Balto's view (a webview) and the extension host (vscode.md, section 4).
// The view asks; the host answers with the same id. The host also tells the view what changed.
import type { Answer, Message } from '../engine/service';

export type FromView =
  /** What the Chrome views send to the service worker. */
  | { kind: 'call'; id: number; message: Message }
  /** A page of GitLab or Jira, in the browser. */
  | { kind: 'open'; url: string }
  | { kind: 'full'; route: string }
  | { kind: 'panel'; id: number }
  | { kind: 'copy'; id: number; text: string }
  | { kind: 'confirm'; id: number; question: string }
  /** The MR of the branch that is checked out: its address in GitLab, or null. */
  | { kind: 'branch'; id: number }
  /**
   * UC-36 A5: "Use an access token…" or "Remove". The host asks for the token in VS Code's own box:
   * the message carries no token. Answered with an Answer, or `done` with null when the box was closed.
   */
  | { kind: 'token'; id: number; action: 'set' | 'remove' };

export type ToView =
  | { kind: 'answer'; id: number; answer: Answer }
  | { kind: 'done'; id: number; value: unknown }
  /** Something Balto keeps has changed. */
  | { kind: 'changed' }
  /** Another branch was checked out, or its MR changed. */
  | { kind: 'branch' }
  | { kind: 'go'; route: string };

export const ROUTES = ['home', 'tree', 'inbox', 'days', 'more', 'team', 'projects', 'agreement', 'settings', 'space'] as const;
export const isRoute = (route: unknown): route is (typeof ROUTES)[number] => typeof route === 'string' && (ROUTES as readonly string[]).includes(route);
