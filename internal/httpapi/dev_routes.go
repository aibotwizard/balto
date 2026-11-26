package httpapi

import (
	"net/http"

	"balto/internal/domain/core"
)

// registerDevRoutes adds what only a local run has (--dev): one run of the worker on demand, for
// the end-to-end tests, which cannot wait a minute.
func (s *Server) registerDevRoutes() {
	s.handle("POST /api/dev/worker", func(w http.ResponseWriter, r *http.Request) (any, error) {
		if s.opts.RunWorker == nil {
			return nil, core.Refuse(http.StatusNotFound, "not_found", "There is no such endpoint.")
		}
		return s.opts.RunWorker(r.Context())
	})
}
