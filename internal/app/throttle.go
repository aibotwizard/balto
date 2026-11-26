package app

import (
	"math"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"balto/internal/domain/core"
)

// ThrottleKind is a kind of request counted per network address (UC-02 E9).
type ThrottleKind string

const (
	// ThrottleAnonymous counts requests made without a member token or an API token.
	ThrottleAnonymous ThrottleKind = "anonymous"
	// ThrottleWrongSecret counts join, device and API secrets that did not work.
	ThrottleWrongSecret ThrottleKind = "wrong_secret"
)

type throttleLimit struct {
	max    int
	window time.Duration
}

var throttleLimits = map[ThrottleKind]throttleLimit{
	ThrottleAnonymous:   {max: 60, window: time.Minute},
	ThrottleWrongSecret: {max: 20, window: time.Hour},
}

// maxThrottleKeys: enough for any real day; past it the counts start over rather than use up memory.
const maxThrottleKeys = 20_000

// TooManyTriesMessage is the refusal's text.
const TooManyTriesMessage = "Too many tries. Wait a few minutes and try again."

// Throttle keeps the limits per network address in memory: a refusal costs no database read and
// nothing is stored. It stops a script, not a person.
type Throttle struct {
	mu      sync.Mutex
	now     func() time.Time
	enabled bool
	windows map[string]*throttleWindow
}

type throttleWindow struct {
	startedAt time.Time
	count     int
}

// NewThrottle makes a throttle; enabled false refuses nothing.
func NewThrottle(now func() time.Time, enabled bool) *Throttle {
	return &Throttle{now: now, enabled: enabled, windows: map[string]*throttleWindow{}}
}

func (t *Throttle) current(kind ThrottleKind, network string) *throttleWindow {
	w := t.windows[string(kind)+" "+network]
	if w != nil && t.now().Sub(w.startedAt) < throttleLimits[kind].window {
		return w
	}
	return nil
}

// Check refuses when the network address has used up this kind of request. Counts nothing.
func (t *Throttle) Check(kind ThrottleKind, network string) error {
	if !t.enabled {
		return nil
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	w := t.current(kind, network)
	if w != nil && w.count >= throttleLimits[kind].max {
		wait := w.startedAt.Add(throttleLimits[kind].window).Sub(t.now()).Seconds()
		r := core.Refuse(429, "too_many_tries", TooManyTriesMessage)
		r.RetryAfterSeconds = int(math.Max(1, math.Ceil(wait)))
		return r
	}
	return nil
}

// Count counts one request of this kind.
func (t *Throttle) Count(kind ThrottleKind, network string) {
	if !t.enabled {
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if w := t.current(kind, network); w != nil {
		w.count++
		return
	}
	if len(t.windows) >= maxThrottleKeys {
		t.windows = map[string]*throttleWindow{}
	}
	t.windows[string(kind)+" "+network] = &throttleWindow{startedAt: t.now(), count: 1}
}

// Take refuses when used up, otherwise counts.
func (t *Throttle) Take(kind ThrottleKind, network string) error {
	if err := t.Check(kind, network); err != nil {
		return err
	}
	t.Count(kind, network)
	return nil
}

// NetworkOf is the client's network address. Behind a reverse proxy (trustProxy) it is the last
// entry of X-Forwarded-For, which the proxy adds; the entries before it are the client's own word
// and are never used. An IPv6 address counts by its /64, the block one connection is usually given.
func NetworkOf(r *http.Request, trustProxy bool) string {
	address := ""
	if trustProxy {
		if fwd := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); fwd != "" {
			parts := strings.Split(fwd, ",")
			address = strings.TrimSpace(parts[len(parts)-1])
		}
	}
	if address == "" {
		host, _, err := net.SplitHostPort(r.RemoteAddr)
		if err != nil {
			host = r.RemoteAddr
		}
		address = host
	}
	address = strings.TrimPrefix(strings.ToLower(address), "::ffff:")
	ip := net.ParseIP(address)
	if ip == nil {
		if address == "" {
			return "unknown"
		}
		return address
	}
	if ip.To4() != nil {
		return ip.To4().String()
	}
	return ip.Mask(net.CIDRMask(64, 128)).String() + "/64"
}
