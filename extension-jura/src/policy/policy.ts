// The policy (product, section 3): what you set on Access, and the rules read from it. Pure.
import { OPERATIONS, isChange, operation, PROJECT, type Operation } from '../shared/catalogue';

export type Mode = 'off' | 'ask' | 'allow';
export type ConversationMode = 'plan' | 'act';

export type Policy = {
  /** Project keys, or every project you can read. */
  projects: 'all' | string[];
  /** Board ids, or every board. None at first. */
  boards: 'all' | number[];
  /** Custom fields Claude may read and edit, by id. */
  fields: string[];
  /** The mode of every operation, by its tool's name. */
  operations: Record<string, Mode>;
  /** After this many changes in one turn, every further change asks (JA-06.7). */
  writesPerTurn: number;
  /** An approval not answered in this time is answered `expired` (JA-08.5). */
  approvalMinutes: number;
};

export type Preset = 'read' | 'comment' | 'ask';

export const PRESETS: { id: Preset; words: string }[] = [
  { id: 'read', words: 'Read only' },
  { id: 'comment', words: 'Read and comment' },
  { id: 'ask', words: 'Ask for every change' },
];

/** The modes of every operation under a preset (JA-06.2). */
export function presetModes(preset: Preset): Record<string, Mode> {
  return Object.fromEntries(
    OPERATIONS.map((o): [string, Mode] => {
      if (o.group === 'read') return [o.tool, 'allow'];
      // "Any other request" is a door to the whole API: no preset opens it.
      if (o.tool === 'request') return [o.tool, 'off'];
      if (preset === 'ask') return [o.tool, 'ask'];
      if (preset === 'comment' && o.tool === 'add_comment') return [o.tool, 'ask'];
      return [o.tool, 'off'];
    }),
  );
}

/** Which preset the modes are, or null when they are your own. */
export function presetOf(modes: Record<string, Mode>): Preset | null {
  return PRESETS.find((p) => OPERATIONS.every((o) => presetModes(p.id)[o.tool] === (modes[o.tool] ?? 'off')))?.id ?? null;
}

export const DEFAULT_POLICY: Policy = { projects: [], boards: [], fields: [], operations: presetModes('read'), writesPerTurn: 20, approvalMinutes: 10 };

const MODES: readonly Mode[] = ['off', 'ask', 'allow'];
const FIELD = /^customfield_[0-9]{1,12}$/;

/**
 * A policy as it may be stored or sent, made safe (JA-06.3): unknown operations dropped, a missing
 * one off, an ask-only one never allowed, `scope` always allowed, the limits within bounds.
 */
export function normalise(raw: unknown): Policy {
  const p = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const projects = p.projects === 'all' ? 'all' : Array.isArray(p.projects) ? [...new Set(p.projects.filter((k): k is string => typeof k === 'string' && new RegExp(PROJECT).test(k)))] : [];
  const boards = p.boards === 'all' ? 'all' : Array.isArray(p.boards) ? [...new Set(p.boards.filter((b): b is number => Number.isInteger(b) && b > 0))] : [];
  const fields = Array.isArray(p.fields) ? [...new Set(p.fields.filter((f): f is string => typeof f === 'string' && FIELD.test(f)))] : [];
  const given = (typeof p.operations === 'object' && p.operations !== null ? p.operations : {}) as Record<string, unknown>;
  const operations = Object.fromEntries(
    OPERATIONS.map((o): [string, Mode] => {
      if (o.always) return [o.tool, 'allow'];
      const mode = MODES.includes(given[o.tool] as Mode) ? (given[o.tool] as Mode) : 'off';
      return [o.tool, o.group === 'askOnly' && mode === 'allow' ? 'ask' : mode];
    }),
  );
  const int = (v: unknown, min: number, max: number, fallback: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : fallback);
  return { projects, boards, fields, operations, writesPerTurn: int(p.writesPerTurn, 1, 500, 20), approvalMinutes: int(p.approvalMinutes, 1, 60, 10) };
}

/** The mode of an operation under the policy; an unknown tool is off. */
export function modeOf(policy: Policy, tool: string): Mode {
  const o = operation(tool);
  if (!o) return 'off';
  if (o.always) return 'allow';
  const mode = policy.operations[tool] ?? 'off';
  return o.group === 'askOnly' && mode === 'allow' ? 'ask' : mode;
}

/** The modes an operation can be set to on Access (JA-06.3). */
export const modesFor = (o: Operation): Mode[] => (o.always ? ['allow'] : o.group === 'askOnly' ? ['off', 'ask'] : ['off', 'ask', 'allow']);

/** The tools Claude is offered in a turn (JA-05.1, JA-09.2): those not off, without changes in Plan. */
export function offer(policy: Policy, mode: ConversationMode): string[] {
  return OPERATIONS.filter((o) => modeOf(policy, o.tool) !== 'off' && (mode === 'act' || !isChange(o))).map((o) => o.tool);
}

export const projectInScope = (policy: Policy, projectKey: string): boolean => policy.projects === 'all' || policy.projects.includes(projectKey);
export const boardInScope = (policy: Policy, board: number): boolean => policy.boards === 'all' || policy.boards.includes(board);
/** Whether anything is in scope at all: with nothing, the composer is off. */
export const hasScope = (policy: Policy): boolean => policy.projects === 'all' || policy.projects.length > 0;

/** The scope in a few words, for the composer's bar: "ATK · no board", "All projects · 2 boards". */
export function scopeWords(policy: Policy): string {
  const projects = policy.projects === 'all' ? 'All projects' : policy.projects.length === 0 ? 'No project' : policy.projects.length <= 2 ? policy.projects.join(', ') : `${policy.projects.length} projects`;
  const boards = policy.boards === 'all' ? 'all boards' : policy.boards.length === 0 ? 'no board' : `${policy.boards.length} board${policy.boards.length === 1 ? '' : 's'}`;
  return `${projects} · ${boards}`;
}

/** Whether any change is allowed without asking: the bar says so in colour. */
export const changesAllowed = (policy: Policy): boolean => OPERATIONS.some((o) => isChange(o) && modeOf(policy, o.tool) === 'allow');
