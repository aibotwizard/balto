// The side panel's own state, and what its screens can ask of it. The screens are functions of this
// state; the rules are in the service worker (JR-12).
import type { BridgeEvent } from '../shared/protocol';
import type { ConversationMode, Policy } from '../policy/policy';
import type { Context } from '../engine/context';
import type { State } from '../engine/jura';
import type { LogFilter, LogLine } from '../engine/log';
import type { KeptPrompt, Settings } from '../engine/store';

export type Tab = 'agent' | 'activity' | 'access' | 'settings';
export type Lists = { projects: { key: string; name: string }[]; boards: { id: number; name: string; project: string | null }[]; fields: { id: string; name: string }[] };

/** A small sheet over the screen: a question before something that is hard to take back, or a name to give. */
export type Sheet = { kind: 'confirm'; text: string; yes: string; run: () => void } | { kind: 'keep' };

export type UiState = {
  tab: Tab;
  /** What the service worker answered last; null before. */
  state: State | null;
  /** The conversation shown, and what was read of it. */
  selected: string | null;
  events: BridgeEvent[];
  next: number;
  /** The prompt being typed, by conversation; '' is a conversation not started yet. */
  drafts: Record<string, string>;
  /** The mode of a conversation not started yet (JA-09.1). */
  newMode: ConversationMode;
  context: Context;
  chips: Context;
  busy: boolean;
  error: { code: string; say?: string } | null;
  menu: string | null;
  sheet: Sheet | null;
  /** The approval whose reason field is open. */
  denying: string | null;
  lists: Lists | null;
  log: LogLine[] | null;
  logFilter: LogFilter;
  /** Calls whose rows were ended while no page was open: said once (UX section 8). */
  now: number;
};

export type Actions = {
  tab(tab: Tab): void;
  menu(id: string | null): void;
  sheet(sheet: Sheet | null): void;
  confirm(text: string, yes: string, run: () => void): void;
  checkJira(base: string): void;
  changeJira(): void;
  loadLists(): void;
  setPolicy(policy: Policy): void;
  connect(code: string): void;
  disconnect(): void;
  select(id: string): void;
  newConversation(): void;
  closeConversation(id: string): void;
  stop(): void;
  draft(text: string): void;
  send(): void;
  setMode(mode: ConversationMode): void;
  attach(kind: 'issue' | 'board'): void;
  detach(kind: 'issue' | 'board'): void;
  usePrompt(prompt: KeptPrompt): void;
  keepPrompt(name: string): void;
  removePrompt(id: string): void;
  approve(id: string, options?: { all?: boolean; trust?: boolean }): void;
  deny(id: string, reason: string): void;
  denying(id: string | null): void;
  loadLog(): void;
  logFilter(filter: LogFilter): void;
  exportLog(): void;
  clearLog(): void;
  settings(settings: Settings): void;
  forget(): void;
};
