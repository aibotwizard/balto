// The gate (product, section 4; JA-05.2): every call of Claude's passes catalogue, policy, scope,
// approval and guard, in that order, here. The first that refuses ends it, and nothing is asked of
// Jira after it. It keeps nothing: what it needs is handed to it from storage.
import { isChange, operation } from '../shared/catalogue';
import { check } from '../shared/schema';
import type { Call, CallResult } from '../shared/protocol';
import { modeOf, type ConversationMode, type Policy } from '../policy/policy';
import { OPS, type Preview } from '../jira/ops';
import type { JiraCall } from '../jira/port';
import { line, type LogLine } from './log';

/** A call that waits for your click (JA-08). Its arguments stay here: the page sends only its id. */
export type Pending = { id: string; session: string; tool: string; words: string; args: unknown; state: unknown; preview: Preview | null; at: string; expires: string; reason: 'ask' | 'cap'; askOnly: boolean };

export type GateInput = { call: Call; policy: Policy; mode: ConversationMode; trusted: readonly string[]; writes: number; jira: JiraCall; now: Date };
export type Answered = { kind: 'answer'; result: CallResult; line: LogLine; changed: boolean };
export type Decision = Answered | { kind: 'wait'; pending: Pending };

/** The words of a call row for a refusal (JA-05.7). */
const NOTES: Record<string, string> = {
  unknown_tool: 'not allowed: unknown tool',
  bad_arguments: 'refused: arguments',
  off: 'not allowed: turned off',
  plan_mode: 'not allowed: Plan',
  out_of_scope: 'not allowed: outside the scope',
  field_not_allowed: 'not allowed: custom field',
  refused_by_guard: 'refused by the guard',
  not_signed_in: 'Jira asks you to sign in',
  unreachable: 'Jira does not answer',
  no_jira_tab: 'no Jira tab is open',
  denied: 'denied',
  expired: 'expired',
};

export function noteOf(error: string, say: string): string {
  if (error === 'jira_refused') return `Jira said: ${say.replace(/^Jira answered \d+:?\s*/, '').slice(0, 120) || 'no'}`;
  return NOTES[error] ?? `refused: ${error}`;
}

const SAY: Record<string, string> = {
  off: 'The user turned this tool off. Do not try to reach the same result another way; say what you would have done.',
  plan_mode: 'This conversation is in Plan: you may read and propose, not change. Propose the change in words; the user can switch to Act.',
};

function refused(i: GateInput, error: string, say: string, by: LogLine['by'] = 'gate'): Answered {
  const keys = keysOf(i.call.args);
  return { kind: 'answer', result: { ok: false, error, say: SAY[error] ?? say, note: noteOf(error, say) }, line: line({ at: i.now, session: i.call.session, tool: i.call.tool, keys, by, outcome: 'refused', error }), changed: false };
}

/** The issue keys an argument names, for the log. */
function keysOf(args: unknown): string[] {
  const a = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>;
  return [a.key, a.parent, a.inward, a.outward, a.before, a.after, ...(Array.isArray(a.issues) ? a.issues : [])].filter((k): k is string => typeof k === 'string');
}

/** What `scope` answers (JA-05.1): the bounds, so Claude can plan inside them. */
function scopeAnswer(i: GateInput): unknown {
  const p = i.policy;
  return {
    projects: p.projects,
    boards: p.boards,
    customFields: p.fields,
    conversation: i.mode,
    tools: Object.fromEntries(Object.keys(p.operations).map((t) => [t, i.mode === 'plan' && operation(t) && isChange(operation(t)!) ? 'off (Plan)' : modeOf(p, t)])),
    changesPerTurnBeforeAsking: p.writesPerTurn,
    note: 'allow: done at once. ask: the user approves each call in the browser; you wait. off: not available.',
  };
}

export async function decide(i: GateInput): Promise<Decision> {
  const { call, policy } = i;
  // 1. Catalogue.
  const op = operation(call.tool);
  if (!op) return refused(i, 'unknown_tool', `There is no tool ${call.tool}.`);
  const wrong = check(op.input, call.args);
  if (wrong) return refused(i, 'bad_arguments', `The arguments do not fit: ${wrong}.`);
  if (op.tool === 'scope') return { kind: 'answer', result: { ok: true, value: scopeAnswer(i), note: '' }, line: line({ at: i.now, session: call.session, tool: call.tool, by: 'policy', outcome: 'done' }), changed: false };
  // 2. Policy.
  const mode = modeOf(policy, op.tool);
  if (mode === 'off') return refused(i, 'off', '');
  const change = isChange(op);
  if (change && i.mode === 'plan') return refused(i, 'plan_mode', '');
  // 3. Scope: the reads before, judged on what Jira answers.
  const args = call.args as Record<string, unknown>;
  const ctx = { policy, jira: i.jira };
  const prepared = (await OPS[op.tool]?.prepare?.(args, ctx)) ?? { ok: true as const, preview: null };
  if (!prepared.ok) return refused(i, prepared.error, prepared.say);
  // 4. Approval.
  const capped = change && i.writes >= policy.writesPerTurn;
  const asks = mode === 'ask' && (op.group === 'askOnly' || !i.trusted.includes(op.tool));
  if (asks || capped) {
    const expires = new Date(i.now.getTime() + policy.approvalMinutes * 60_000);
    return { kind: 'wait', pending: { id: call.id, session: call.session, tool: op.tool, words: op.words, args: call.args, state: prepared.state ?? null, preview: prepared.preview, at: i.now.toISOString(), expires: expires.toISOString(), reason: asks ? 'ask' : 'cap', askOnly: op.group === 'askOnly' } };
  }
  // 5 and 6. Guard and Jira, in the port.
  return run(i, op.tool, args, prepared.state ?? null, 'policy');
}

/** Steps 5 and 6: the request, through the port and its guard. After your click, `by` is you. */
export async function run(i: Pick<GateInput, 'call' | 'policy' | 'jira' | 'now'>, tool: string, args: Record<string, unknown>, state: unknown, by: 'policy' | 'you'): Promise<Answered> {
  const op = OPS[tool];
  const change = isChange(operation(tool)!);
  const outcome = op ? await op.execute(args, { policy: i.policy, jira: i.jira }, state) : { ok: false as const, error: 'unknown_tool', say: 'There is no such tool.' };
  const base = { at: i.now, session: i.call.session, tool, by };
  if (!outcome.ok) {
    const failed = ['jira_refused', 'not_signed_in', 'unreachable', 'no_jira_tab'].includes(outcome.error);
    // A refusal is the gate's, also of a call Access allowed; after your click it stays yours.
    return { kind: 'answer', result: { ok: false, error: outcome.error, say: outcome.say, note: noteOf(outcome.error, outcome.say) }, line: line({ ...base, by: by === 'you' ? 'you' : 'gate', keys: keysOf(args), outcome: failed ? 'failed' : 'refused', error: outcome.error }), changed: false };
  }
  const note = [by === 'you' ? 'approved' : '', outcome.note].filter(Boolean).join(' · ');
  return { kind: 'answer', result: { ok: true, value: outcome.value, note }, line: line({ ...base, keys: outcome.keys, fields: outcome.fields, outcome: 'done' }), changed: change };
}

/** Your answer to a waiting call that you denied (JA-08.3) or let expire (JA-08.5). */
export function closed(p: Pending, how: 'denied' | 'expired', now: Date, reason = ''): Answered {
  const why = reason ? `, and said: ${reason}${/[.!?]$/.test(reason) ? '' : '.'}` : '.';
  const said = how === 'denied' ? `The user denied this call${why} Do not try it again in another way unless the user asks.` : 'The user did not answer in time. The call was not made.';
  return {
    kind: 'answer',
    result: { ok: false, error: how, say: said, note: how === 'denied' && reason ? `denied: ${reason.slice(0, 120)}` : how },
    line: line({ at: now, session: p.session, tool: p.tool, keys: keysOf(p.args), by: how === 'denied' ? 'you' : 'gate', outcome: how, error: how }),
    changed: false,
  };
}
