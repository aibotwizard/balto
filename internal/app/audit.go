package app

// Records who did what and why (constitution article 11). Entries are only ever added.
// Legacy core/audit/audit.ts.

import (
	"context"

	"balto/internal/domain/core"
	"balto/internal/platform"
	"balto/internal/store"
)

// AuditInput is one entry to record. Detail may be nil.
type AuditInput struct {
	TeamID string
	Target string
	Action string
	Cause  string
	Detail map[string]any
}

func auditEntry(input AuditInput, at string) core.AuditDoc {
	detail := input.Detail
	if detail == nil {
		detail = map[string]any{}
	}
	return core.AuditDoc{TeamID: input.TeamID, Target: input.Target, Action: input.Action, Cause: input.Cause, Detail: detail, At: at}
}

// Audit adds an entry to the audit log.
func Audit(ctx context.Context, d *Deps, input AuditInput) error {
	return d.Store.Create(ctx, core.CAudit, platform.RandomID(), auditEntry(input, d.NowISO()))
}

// AuditInTx adds an entry inside a transaction.
func AuditInTx(ctx context.Context, tx store.Tx, d *Deps, input AuditInput) error {
	return tx.Create(ctx, core.CAudit, platform.RandomID(), auditEntry(input, d.NowISO()))
}
