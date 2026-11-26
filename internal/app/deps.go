// Package app is Balto's application layer: one file per legacy module of
// legacy/backend-ts/src (plan decision P2). It reads and writes through the store port only and
// never imports the HTTP layer, the SQLite store or a notification channel's implementation.
package app

import (
	"context"
	"time"

	"balto/internal/store"
)

// Config is the installation's settings.
type Config struct {
	// BaseURL is Balto's own address, used in join links, device links and notifications.
	BaseURL string
	// Pepper is mixed into every stored hash.
	Pepper  string
	Version string
	// DevMode is true only for a local run (`balto serve --dev`) and in tests. Opens /api/dev/*.
	DevMode bool
	// NetworkLimits turns the limits per network address on (UC-02 E9). Off in --dev, where every
	// end-to-end test comes from 127.0.0.1.
	NetworkLimits bool
	// AllowCreate false refuses new teams once one exists (open decision O12).
	AllowCreate bool
}

// DeliveryResult says whether a channel delivered a notification.
type DeliveryResult struct {
	Delivered bool
	Reason    string
}

// NotificationMessage is what a notification says, as data: the channel decides how it looks.
// Never a diff, a comment or a description.
type NotificationMessage struct {
	ID     string `json:"id"`
	Step   string `json:"step"`
	Urgent bool   `json:"urgent"`
	Title  string `json:"title"`
	Body   string `json:"body"`
	// Link is the screen the notification opens.
	Link string `json:"link"`
}

// NotificationChannel is implemented by Web Push and chat. Called by the dispatcher only
// (AGENTS.md rule 4).
type NotificationChannel interface {
	Name() string
	Send(ctx context.Context, to string, message NotificationMessage) (DeliveryResult, error)
}

// Deps is what every application function receives.
type Deps struct {
	Store store.Store
	// Channels notifications leave through. None yet: a notification then waits in the app.
	Channels []NotificationChannel
	Now      func() time.Time
	Config   Config
	// Wake asks the worker to run soon, after an observation is stored (replaces onObservation).
	// May be nil.
	Wake func()
}

// NowISO is the current time as Balto stores times.
func (d *Deps) NowISO() string { return iso(d.Now()) }
