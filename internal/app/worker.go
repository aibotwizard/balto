package app

import "context"

// WorkerResult is what one run of the worker did.
type WorkerResult struct {
	Named int `json:"named"`
}

// RunWorker is one run of the worker: what Balto does by the clock (legacy worker.ts). Ported in wave 2.
func RunWorker(ctx context.Context, d *Deps) (WorkerResult, error) {
	return WorkerResult{}, nil
}
