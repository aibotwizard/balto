// The words that name the host (docs/extension-next/vscode.md, section 4). The screens are the same
// in Chrome and in VS Code; what Balto keeps "in this browser" is kept "in this VS Code" there.
import type { Host } from '../engine/model';

export type { Host };

const WORDS: Record<Host, { app: string; here: string }> = {
  chrome: { app: 'Chrome', here: 'this browser' },
  vscode: { app: 'VS Code', here: 'this VS Code' },
};

type WithHost = { host: Host };

/** "Chrome", "VS Code". */
export const appName = (s: WithHost): string => WORDS[s.host].app;
/** "this browser", "this VS Code": where what is not saved for the team is kept. */
export const here = (s: WithHost): string => WORDS[s.host].here;
export const keptHere = (s: WithHost): string => `Kept in ${here(s)}`;
export const savedHere = (s: WithHost): string => `Saved in ${here(s)}`;
export const inVsCode = (s: WithHost): boolean => s.host === 'vscode';
