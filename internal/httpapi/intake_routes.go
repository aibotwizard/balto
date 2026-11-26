package httpapi

// The public API under /api/v1, called with a member's API token by the browser extension and by
// other applications (UC-23 A2). All MR data enters Balto here, and only here. Legacy
// http/public/routes.ts: /me, /team/addresses, /projects, /observations, /fresh-looks, /reader-reports.

import (
	"net/http"

	"balto/internal/app"
	"balto/internal/domain/core"
)

func (s *Server) registerIntakeRoutes() {
	s.handleToken("GET /api/v1/me", "", func(w http.ResponseWriter, r *http.Request, tc *app.TokenContext) (any, error) {
		return app.MeFor(r.Context(), s.d, tc)
	})

	// An admin's token sets the addresses; a member's is stored as a proposal (UC-01 A3, UC-23 rules).
	s.handleToken("PUT /api/v1/team/addresses", string(core.RightSync), func(w http.ResponseWriter, r *http.Request, tc *app.TokenContext) (any, error) {
		body, err := parse[app.AddressesInput](w, r, "AddressesInput")
		if err != nil {
			return nil, err
		}
		return app.SetAddresses(r.Context(), s.d, tc.Member, body)
	})

	s.handleToken("POST /api/v1/projects", string(core.RightSync), func(w http.ResponseWriter, r *http.Request, tc *app.TokenContext) (any, error) {
		body, err := parse[app.ProjectInput](w, r, "ProjectInput")
		if err != nil {
			return nil, err
		}
		return app.AddProject(r.Context(), s.d, tc.Member, body)
	})

	s.handleToken("POST /api/v1/observations", string(core.RightSync), func(w http.ResponseWriter, r *http.Request, tc *app.TokenContext) (any, error) {
		batch, err := parse[app.Batch](w, r, "ObservationBatch")
		if err != nil {
			return nil, err
		}
		// The token decides the member and the team. Nothing in the body can name another sender.
		tokenID := tc.Token.ID
		return app.ReceiveObservations(r.Context(), s.d, app.Sender{Member: tc.Member, TokenID: &tokenID, Source: core.SourceExtension}, batch)
	})

	s.handleToken("GET /api/v1/fresh-looks", string(core.RightSync), func(w http.ResponseWriter, r *http.Request, tc *app.TokenContext) (any, error) {
		looks, err := app.FreshLooksFor(r.Context(), s.d, tc.Member)
		if err != nil {
			return nil, err
		}
		return map[string]any{"freshLooks": looks}, nil
	})

	s.handleToken("POST /api/v1/reader-reports", string(core.RightSync), func(w http.ResponseWriter, r *http.Request, tc *app.TokenContext) (any, error) {
		body, err := parse[app.ReaderReport](w, r, "ReaderReport")
		if err != nil {
			return nil, err
		}
		if err := app.ReportReaderOutOfDate(r.Context(), s.d, tc.Member, body); err != nil {
			return nil, err
		}
		return ok{true}, nil
	})
}
