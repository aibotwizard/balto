package testkit

// Helpers of the observation, by-hand and insights tests (wave 3, agent A).

import (
	"encoding/json"

	"balto/internal/app"
	"balto/internal/domain/timeline"
)

// Fingerprint is the fingerprint Balto computes for an observation given as decoded JSON
// (legacy fingerprintOf).
func Fingerprint(observation map[string]any) string {
	encoded, err := json.Marshal(observation)
	if err != nil {
		panic(err)
	}
	var o timeline.MrObservation
	if err := json.Unmarshal(encoded, &o); err != nil {
		panic(err)
	}
	return app.FingerprintOf(&o)
}
