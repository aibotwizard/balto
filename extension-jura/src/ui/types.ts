// The side panel's own state, and what its screens can ask of it. The screens are functions of this
// state; the rules are in the service worker (JR-12).
import type { BridgeEvent } from '../shared/protocol';
import type { ConversationMode, Policy } from '../policy/policy';
import type { Context, Found } from '../engine/context';
import type { State } from '../engine/jura';
import type { LogFilter, LogLine } from '../engine/log';
import type { KeptPrompt, Settings } from '../engine/store';

/** The conversation is home; the others are places you step into and back from (UX section 2). */
export type Place = 'agent' | 'activity' | 'access' | 'settings';
export type Lists = { projects: { key: string; name: string }[]; boards: { id: number; name: string; project: string | null }[]; fields: { id: string; name: string }[] };

/** A small sheet over the screen: a question before something that is hard to take back, or a name to give. */
export type Sheet = { kind: 'confirm'; text: string; yes: string; run: () => void } | { kind: 'keep' };

export type UiState = {
  place: Place;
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
  /** The project the open tab names, in your Jira (JA-01.8). */
  project: string | null;
  /** A Jira the open tab shows while none is set up (JA-01.6). */
  found: Found | null;
  chips: Context;
  busy: boolean;
  error: { code: string; say?: string } | null;
  /** The one menu or list that is open, by its id. */
  menu: string | null;
  /** What is typed in the filter of an open list. */
  query: string;
  sheet: Sheet | null;
  /** The approval whose reason field is open. */
  denying: string | null;
  /** What you opened or closed against its default: folded reads, a line of Activity, a group of Access. */
  toggled: string[];
  /** The list of every action (JA-14.1): what is typed in it, or null when it is closed. */
  palette: string | null;
  lists: Lists | null;
  log: LogLine[] | null;
  logFilter: LogFilter;
  /** The issue key Activity is narrowed to. */
  logKey: string;
  now: number;
};

export type Actions = {
  go(place: Place): void;
  menu(id: string | null): void;
  query(text: string): void;
  toggle(id: string): void;
  palette(text: string | null): void;
  sheet(sheet: Sheet | null): void;
  confirm(text: string, yes: string, run: () => void): void;
  copy(text: string): void;
  /** `take`: what the open tab named, for the service worker to take the project from (JA-01.7). */
  checkJira(base: string, take?: { project: string | null; board: number | null }): void;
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
  logKey(text: string): void;
  exportLog(): void;
  clearLog(): void;
  settings(settings: Settings): void;
  forget(): void;
};

/** Whether something is open: its default, turned by what you clicked. */
export const isOpen = (ui: UiState, id: string, byDefault = false): boolean => ui.toggled.includes(id) !== byDefault;
