// Package httpapi is Balto's HTTP surface: the app API (/api/app, member token), the public API
// (/api/v1, API token), the health check, avatars and the embedded web app.
package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"runtime/debug"
	"strconv"
	"strings"
	"time"

	"balto/internal/app"
	"balto/internal/contract"
	"balto/internal/domain/core"
)

// MaxBody is the largest request body the API reads (the legacy limit).
const MaxBody = 2 << 20

// Options configures the handler.
type Options struct {
	// TrustProxy: the server sits behind Caddy or Nginx, which adds X-Forwarded-For.
	TrustProxy bool
	// Web serves the web app for every path outside /api and /avatars. Nil: none.
	Web http.Handler
	// RunWorker runs the worker once (POST /api/dev/worker, --dev only).
	RunWorker func(ctx context.Context) (any, error)
	Logger    *slog.Logger
}

// Server holds what the handlers share.
type Server struct {
	d        *app.Deps
	opts     Options
	throttle *app.Throttle
	mux      *http.ServeMux
	log      *slog.Logger
}

// New builds the whole HTTP handler.
func New(d *app.Deps, opts Options) http.Handler {
	logger := opts.Logger
	if logger == nil {
		logger = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	s := &Server{d: d, opts: opts, throttle: app.NewThrottle(d.Now, d.Config.NetworkLimits), mux: http.NewServeMux(), log: logger}

	s.mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "version": d.Config.Version})
	})
	// Wave 2 of the port (docs/superpowers/plans/2026-11-26-go-port.md): access, team, calendar,
	// agreement, tokens and intake in one set of files; MRs, plans, actions and views in the other.
	s.registerAccessRoutes()
	s.registerTeamRoutes()
	s.registerIntakeRoutes()
	s.registerReviewRoutes()
	s.registerPublicReviewRoutes()
	if d.Config.DevMode {
		s.registerDevRoutes()
	}
	s.mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, core.Refuse(http.StatusNotFound, "not_found", "There is no such endpoint."), s.log)
	})
	if opts.Web != nil {
		s.mux.Handle("/", opts.Web)
	}
	return s.middleware(s.mux)
}

// ------------------------------------------------------------------ routing helpers

// handlerFunc answers with a value written as JSON, or an error.
type handlerFunc func(w http.ResponseWriter, r *http.Request) (any, error)

// handle registers a JSON endpoint.
func (s *Server) handle(pattern string, h handlerFunc) {
	s.mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
		body, err := h(w, r)
		if err != nil {
			writeError(w, err, s.log)
			return
		}
		writeJSON(w, http.StatusOK, body)
	})
}

// readBody reads the request body within the size limit.
func readBody(w http.ResponseWriter, r *http.Request) ([]byte, error) {
	r.Body = http.MaxBytesReader(w, r.Body, MaxBody)
	body, err := io.ReadAll(r.Body)
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return nil, core.Refuse(http.StatusRequestEntityTooLarge, "too_large", "The request is too large.")
		}
		return nil, core.Refuse(http.StatusBadRequest, "invalid_request", "The request could not be read.")
	}
	return body, nil
}

// parse reads the body and validates it against the named schema of the contract.
func parse[T any](w http.ResponseWriter, r *http.Request, schema string) (T, error) {
	var zero T
	body, err := readBody(w, r)
	if err != nil {
		return zero, err
	}
	return contract.Parse[T](schema, body)
}

// network is the caller's network address for the limits per address.
func (s *Server) network(r *http.Request) string { return NetworkOf(r, s.opts.TrustProxy) }

// bearer is the token of the Authorization header, or "".
func bearer(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if len(h) > 7 && strings.EqualFold(h[:7], "bearer ") {
		return strings.TrimSpace(h[7:])
	}
	return ""
}

// ------------------------------------------------------------------ answers

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	enc.Encode(body)
}

// refusalBody is the Refusal schema of the contract.
type refusalBody struct {
	Error             string `json:"error"`
	Message           string `json:"message"`
	Field             string `json:"field,omitempty"`
	RetryAfterSeconds int    `json:"retryAfterSeconds,omitempty"`
}

func writeError(w http.ResponseWriter, err error, log *slog.Logger) {
	var refused *core.Refused
	if errors.As(err, &refused) {
		if refused.RetryAfterSeconds > 0 {
			w.Header().Set("Retry-After", strconv.Itoa(refused.RetryAfterSeconds))
		}
		writeJSON(w, refused.Status, refusalBody{Error: refused.Code, Message: refused.Message, Field: refused.Field, RetryAfterSeconds: refused.RetryAfterSeconds})
		return
	}
	// The cause goes to the log, without request bodies or headers: they may hold a token.
	log.Error("unhandled error", "error", err.Error())
	writeJSON(w, http.StatusInternalServerError, refusalBody{Error: "internal", Message: "Something went wrong on our side. Try again."})
}

// ------------------------------------------------------------------ middleware

// contentSecurityPolicy: the member token lives in localStorage, so no script from anywhere but
// Balto's own files may run (ROADMAP section 3.4).
const contentSecurityPolicy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
	"connect-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(code int) {
	if w.status == 0 {
		w.status = code
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *statusWriter) Write(b []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	return w.ResponseWriter.Write(b)
}

func (w *statusWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func requestID() string {
	b := make([]byte, 8)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func (s *Server) middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		started := time.Now()
		id := requestID()
		h := w.Header()
		h.Set("X-Request-Id", id)
		h.Set("Content-Security-Policy", contentSecurityPolicy)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Cache-Control", "private, no-store")
		}
		sw := &statusWriter{ResponseWriter: w}
		defer func() {
			if p := recover(); p != nil {
				s.log.Error("panic", "request", id, "panic", p, "stack", string(debug.Stack()))
				if sw.status == 0 {
					writeJSON(sw, http.StatusInternalServerError, refusalBody{Error: "internal", Message: "Something went wrong on our side. Try again."})
				}
			}
			// Never the query string's secrets or a header: path and status only.
			s.log.Info("request", "id", id, "method", r.Method, "path", r.URL.Path, "status", sw.status, "ms", time.Since(started).Milliseconds())
		}()
		next.ServeHTTP(sw, r)
	})
}
