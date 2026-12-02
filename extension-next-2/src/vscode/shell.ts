// What the host needs from VS Code, and nothing more. extension.ts implements it with the `vscode`
// API; the tests implement it with a recorder. So everything but extension.ts runs without VS Code.
import type { ToView } from './protocol';

/** How pressing the status bar item is: calm, a watched MR due soon, or one past its target. */
export type Tone = 'calm' | 'soon' | 'late';

export type StatusItem = { text: string; tooltip: string; tone: Tone };

export interface Shell {
  /** A VS Code notification with buttons. Resolves with the button pressed, or undefined when it was closed. */
  toast(urgent: boolean, text: string, buttons: string[]): Promise<string | undefined>;
  /** X0: what the toolbar icon is in Chrome. `text` is the number, "!" before Setup is done, or empty. */
  status(item: StatusItem): void;
  /** X3: the MR of the branch that is checked out, or null when Balto shows none. */
  branchStatus(item: StatusItem | null): void;
  openExternal(url: string): Promise<void>;
  revealView(): Promise<void>;
  openFull(route: string): Promise<void>;
  /** To every open Balto view. */
  post(message: ToView): void;
  copy(text: string): Promise<void>;
  confirm(question: string): Promise<boolean>;
  /** UC-37: makes a port of the workspace reachable from the member's own computer, and answers with its address there. */
  forward(port: number): Promise<string>;
  /** UC-37: the status bar item that says Claude Code is shared with Chrome; null takes it away. */
  sharing(item: { text: string; tooltip: string } | null): void;
  /** A line in the status bar for a few seconds. Not a notification. */
  say(text: string): void;
  /** UC-37 A5: shows a conversation in VS Code's own Claude Code. False when that is not installed. */
  openInClaude(session: string): Promise<boolean>;
}
