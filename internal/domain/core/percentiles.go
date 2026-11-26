package core

import (
	"math"
	"sort"
)

// Percentile is the nearest-rank percentile of a list of numbers, or nil for an empty list.
func Percentile[T ~int | ~int64 | ~float64](values []T, p float64) *T {
	if len(values) == 0 {
		return nil
	}
	sorted := append([]T{}, values...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i] < sorted[j] })
	rank := int(math.Ceil((p / 100) * float64(len(sorted))))
	v := sorted[min(len(sorted), max(1, rank))-1]
	return &v
}
