package app

import (
	"time"

	"balto/internal/platform"
)

func iso(t time.Time) string { return platform.ISO(t) }

// parseISO reads a stored time; a zero time when it is not one.
func parseISO(s string) time.Time { return platform.MustISO(s) }

func ptr[T any](v T) *T { return &v }
