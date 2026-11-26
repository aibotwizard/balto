// Package platform holds the small helpers every layer outside the domain uses: time as Balto
// stores it, and secrets (ROADMAP section 3.2).
package platform

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"time"
)

// ISOLayout is how JavaScript's toISOString writes a time: UTC, milliseconds, "Z".
const ISOLayout = "2006-01-02T15:04:05.000Z"

// ISO writes t as Balto stores times.
func ISO(t time.Time) string { return t.UTC().Format(ISOLayout) }

// ParseISO reads a time as JavaScript's Date.parse reads an ISO 8601 string. ok is false for an
// invalid string (JavaScript's NaN).
func ParseISO(s string) (time.Time, bool) {
	for _, layout := range []string{time.RFC3339Nano, "2006-01-02T15:04:05Z07:00", "2006-01-02T15:04Z07:00", "2006-01-02"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UTC(), true
		}
	}
	return time.Time{}, false
}

// MustISO parses a stored time, which is always valid; a zero time otherwise.
func MustISO(s string) time.Time {
	t, _ := ParseISO(s)
	return t
}

// Millis is the time in milliseconds since the epoch (JavaScript's getTime).
func Millis(t time.Time) int64 { return t.UnixMilli() }

// HashSecret is HMAC-SHA-256 with the installation's pepper. The inputs are random, so no slow
// hash is needed (constitution article 15).
func HashSecret(pepper, kind, value string) string {
	mac := hmac.New(sha256.New, []byte(pepper))
	mac.Write([]byte(kind + ":" + value))
	return hex.EncodeToString(mac.Sum(nil))
}

// SameHash compares two hashes in constant time.
func SameHash(a, b string) bool {
	return len(a) == len(b) && subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}

// RandomToken is n random bytes, base64url without padding.
func RandomToken(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

// RandomID is an opaque 96-bit id in hex, as the legacy backend made them.
func RandomID() string {
	b := make([]byte, 12)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

// Token prefixes.
const (
	APITokenPrefix    = "balto_"
	MemberTokenPrefix = "bm_"
)
