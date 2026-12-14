// The policy in words (JA-06.8, JA-06.9): the line above the prompt, the sentence on Access, the
// fingerprint. Pure. The screens show what this answers and decide nothing themselves (JR-12).
import { OPERATIONS, isChange, type Group, type Operation } from '../shared/catalogue';
import { nounOf } from '../shared/op_words';
import { modeOf, type ConversationMode, type Policy } from './policy';

/** A piece of a sentence; `strong` is what the eye should find. */
export type Part = { text: string; strong?: true };
/** Cold: no change can happen. Asks: a change needs your click. Hot: a change can happen without it. */
export type Heat = 'cold' | 'asks' | 'hot';
export type Boundary = { where: string; what: Part[]; heat: Heat };

const plain = (text: string): Part => ({ text });
const strong = (text: string): Part => ({ text, strong: true });

function whereOf(policy: Policy): string {
  const projects = policy.projects === 'all' ? 'All projects' : policy.projects.length === 0 ? 'No project' : policy.projects.length <= 2 ? policy.projects.join(', ') : `${policy.projects.length} projects`;
  const boards = policy.boards === 'all' ? 'all boards' : policy.boards.length === 0 ? '' : policy.boards.length === 1 ? `board ${policy.boards[0]}` : `${policy.boards.length} boards`;
  return boards ? `${projects} · ${boards}` : projects;
}

/** Up to two operations by their plural, else how many kinds. */
const kinds = (ops: Operation[]): string => (ops.length <= 2 ? ops.map((o) => nounOf(o.tool, 2)).join(' and ') : `${ops.length} kinds of change`);

/**
 * The line above the prompt. `trusted` is the operations you stopped being asked about in this
 * conversation (JA-08.4): they happen without asking, so they make the line hot like an allow.
 */
export function boundary(policy: Policy, mode: ConversationMode, trusted: readonly string[]): Boundary {
  const where = whereOf(policy);
  const reads = OPERATIONS.some((o) => o.group === 'read' && !o.always && modeOf(policy, o.tool) !== 'off') ? 'reads' : 'reads nothing';
  if (mode === 'plan') return { where, what: [plain(`${reads} · changes nothing in Plan`)], heat: 'cold' };
  const changes = OPERATIONS.filter(isChange);
  const free = changes.filter((o) => modeOf(policy, o.tool) === 'allow' || (modeOf(policy, o.tool) === 'ask' && o.group === 'change' && trusted.includes(o.tool)));
  const asking = changes.filter((o) => modeOf(policy, o.tool) === 'ask' && !free.includes(o));
  if (free.length) return { where, what: [plain(`${reads} · ${kinds(free)} `), strong('without asking'), ...(asking.length ? [plain(` · ${kinds(asking)} ask`)] : [])], heat: 'hot' };
  if (asking.length) return { where, what: [plain(`${reads} · ${kinds(asking)} ask you`)], heat: 'asks' };
  return { where, what: [plain(`${reads} · changes nothing`)], heat: 'cold' };
}

export type Names = { projects: readonly { key: string; name: string }[]; boards: readonly { id: number; name: string }[] };

/** "a, b and c" as parts, each name strong. */
function listed(items: string[]): Part[] {
  return items.flatMap((item, i) => [...(i === 0 ? [] : [plain(i === items.length - 1 ? ' and ' : ', ')]), strong(item)]);
}

const lower = (o: Operation): string => o.words.charAt(0).toLowerCase() + o.words.slice(1);
const acts = (ops: Operation[], others: boolean): Part[] => (ops.length <= 3 ? [plain('It may '), ...listed(ops.map(lower))] : [plain('It may make '), strong(`${ops.length} ${others ? 'other ' : ''}kinds of change`)]);

/** The policy as sentences, for Access. `names` is what Jira calls the projects and boards. */
export function sum(policy: Policy, names: Names): Part[][] {
  if (policy.projects !== 'all' && policy.projects.length === 0) return [[plain('Claude sees nothing: no project is chosen.')]];
  const projects = policy.projects === 'all' ? ['every project you can read'] : policy.projects.map((k) => names.projects.find((p) => p.key === k)?.name || k);
  const boards = policy.boards === 'all' ? ['every board'] : policy.boards.map((id) => names.boards.find((b) => b.id === id)?.name || `board ${id}`);
  const shown = projects.length + boards.length > 5 ? [`${projects.length} projects`, ...(boards.length ? [`${boards.length} boards`] : [])] : [...projects, ...boards];
  const out: Part[][] = [[plain('Claude reads '), ...listed(shown), plain('.')]];
  const changes = OPERATIONS.filter(isChange);
  const free = changes.filter((o) => modeOf(policy, o.tool) === 'allow');
  const asking = changes.filter((o) => modeOf(policy, o.tool) === 'ask');
  if (!free.length && !asking.length) return [...out, [plain('It changes nothing.')]];
  if (free.length) out.push([...acts(free, false), plain(' without asking you.')]);
  if (asking.length) out.push([...acts(asking, free.length > 0), plain(asking.length > 3 ? ' when you approve each.' : ' when you approve it.')]);
  if (free.length + asking.length < changes.length) out.push([plain('Everything else is off.')]);
  return out;
}

/** What a cell of the fingerprint says: off, asks, a read allowed, a change allowed without asking. */
export type Cell = 'off' | 'ask' | 'read' | 'hot';

/** The fingerprint: one cell for each operation, in the catalogue's order and groups. */
export function cells(policy: Policy): { tool: string; group: Group; cell: Cell }[] {
  return OPERATIONS.map((o) => {
    const mode = modeOf(policy, o.tool);
    return { tool: o.tool, group: o.group, cell: mode === 'off' ? 'off' : mode === 'ask' ? 'ask' : isChange(o) ? 'hot' : 'read' };
  });
}

export const countsOf = (all: readonly { cell: Cell }[]): Record<Cell, number> => ({ read: all.filter((c) => c.cell === 'read').length, ask: all.filter((c) => c.cell === 'ask').length, hot: all.filter((c) => c.cell === 'hot').length, off: all.filter((c) => c.cell === 'off').length });
