package app

// The worker: what Balto does by the clock, not on a request (C2). It runs every minute and each
// step is safe to run twice: it names reviewers after the grace period (UC-05), and hands the
// reminders that are due to the dispatcher (UC-09). With nothing due it costs two reads.
// Legacy worker.ts.

import "context"

// WorkerResult is what one run of the worker did, with the legacy JSON names.
type WorkerResult struct {
	// Named is how many teams had a reviewer named or an MR newly found stuck.
	Named     int `json:"named"`
	Sent      int `json:"sent"`
	Held      int `json:"held"`
	Cancelled int `json:"cancelled"`
}

// RunWorker is one run of the worker.
func RunWorker(ctx context.Context, d *Deps) (WorkerResult, error) {
	named, err := NameDueReviewers(ctx, d)
	if err != nil {
		return WorkerResult{}, err
	}
	dispatched, err := DispatchDue(ctx, d)
	if err != nil {
		return WorkerResult{Named: named}, err
	}
	return WorkerResult{Named: named, Sent: dispatched.Sent, Held: dispatched.Held, Cancelled: dispatched.Cancelled}, nil
}
