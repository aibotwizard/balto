// Records who did what and why (constitution article 11). Entries are only ever added.
import { C, type AuditDoc } from '../model';
import type { Deps, Doc, Tx } from '../ports';
import { randomId } from '../secrets';

export type AuditInput = { teamId: string; target: string; action: string; cause: string; detail?: Doc };

function entry(input: AuditInput, at: string): AuditDoc {
  return { teamId: input.teamId, target: input.target, action: input.action, cause: input.cause, detail: input.detail ?? {}, at };
}

export async function audit(deps: Deps, input: AuditInput): Promise<void> {
  await deps.store.create(C.audit, randomId(), entry(input, deps.now().toISOString()));
}

export function auditInTx(tx: Tx, deps: Deps, input: AuditInput): void {
  tx.create(C.audit, randomId(), entry(input, deps.now().toISOString()));
}
