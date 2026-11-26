package httpapi

// Link-based access (plan, section "The access model"): create a team, preview and join through
// its link, device links, the session, leaving, rotating the join link, removing a member and
// avatars. Plus the two ways in that every other route uses: member() for the app API and
// handleToken() for the public API.

import (
	"net/http"

	"balto/internal/app"
	"balto/internal/domain/core"
)

// ok is the Ok schema.
type ok struct {
	OK bool `json:"ok"`
}

// member is the active member of the request's member token (Authorization: Bearer bm_…),
// else 401 not_signed_in (legacy activeMember). An API token cannot call the app API.
func (s *Server) member(r *http.Request) (*core.MemberDoc, error) {
	member, _, err := app.AuthenticateMember(r.Context(), s.d, bearer(r))
	return member, err
}

// handleToken registers a public-API endpoint (legacy public route(method, path, right, handler)).
// right "" accepts any right. UC-02 E9: a network address that sent too many unknown tokens is
// refused before the token is looked up. A token that is known is never counted.
func (s *Server) handleToken(pattern, right string, h func(w http.ResponseWriter, r *http.Request, tc *app.TokenContext) (any, error)) {
	s.handle(pattern, func(w http.ResponseWriter, r *http.Request) (any, error) {
		network := s.network(r)
		if err := s.throttle.Check(app.ThrottleAnonymous, network); err != nil {
			return nil, err
		}
		tc, err := app.AuthenticateToken(r.Context(), s.d, bearer(r), core.TokenRight(right))
		if err != nil {
			if app.IsTokenRefused(err) {
				s.throttle.Count(app.ThrottleAnonymous, network)
			}
			return nil, err
		}
		return h(w, r, tc)
	})
}

// handlePublic registers one of the four endpoints that take no token (UC-02 E9): each request
// counts toward the anonymous limit.
func (s *Server) handlePublic(pattern string, h handlerFunc) {
	s.handle(pattern, func(w http.ResponseWriter, r *http.Request) (any, error) {
		if err := s.throttle.Take(app.ThrottleAnonymous, s.network(r)); err != nil {
			return nil, err
		}
		return h(w, r)
	})
}

// withLink guards an endpoint that checks a secret: a network address that sent too many wrong
// secrets is refused before anything is read, and every link that does not work is counted.
func (s *Server) withLink(r *http.Request, f func() (any, error)) (any, error) {
	network := s.network(r)
	if err := s.throttle.Check(app.ThrottleWrongSecret, network); err != nil {
		return nil, err
	}
	answer, err := f()
	if app.IsLinkInvalid(err) {
		s.throttle.Count(app.ThrottleWrongSecret, network)
	}
	return answer, err
}

func (s *Server) registerAccessRoutes() {
	// UC-18: anyone who can reach the server may create a team, unless --allow-create=false.
	s.handlePublic("POST /api/app/teams", func(w http.ResponseWriter, r *http.Request) (any, error) {
		body, err := parse[app.TeamCreate](w, r, "TeamCreate")
		if err != nil {
			return nil, err
		}
		return app.CreateTeam(r.Context(), s.d, body)
	})

	// UC-02 step 2.
	s.handlePublic("POST /api/app/join/preview", func(w http.ResponseWriter, r *http.Request) (any, error) {
		return s.withLink(r, func() (any, error) {
			body, err := parse[app.LinkInput](w, r, "JoinPreviewInput")
			if err != nil {
				return nil, err
			}
			return app.PreviewJoin(r.Context(), s.d, body)
		})
	})

	// UC-02 step 4.
	s.handlePublic("POST /api/app/join", func(w http.ResponseWriter, r *http.Request) (any, error) {
		return s.withLink(r, func() (any, error) {
			body, err := parse[app.JoinInput](w, r, "JoinInput")
			if err != nil {
				return nil, err
			}
			return app.JoinTeam(r.Context(), s.d, body)
		})
	})

	// UC-27 A1.
	s.handlePublic("POST /api/app/device", func(w http.ResponseWriter, r *http.Request) (any, error) {
		return s.withLink(r, func() (any, error) {
			body, err := parse[app.LinkInput](w, r, "DeviceInput")
			if err != nil {
				return nil, err
			}
			return app.UseDeviceLink(r.Context(), s.d, body)
		})
	})

	s.handle("GET /api/app/session", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		return app.Session(r.Context(), s.d, member)
	})

	// UC-02 A4: forget this device.
	s.handle("POST /api/app/session/end", func(w http.ResponseWriter, r *http.Request) (any, error) {
		_, tokenID, err := app.AuthenticateMember(r.Context(), s.d, bearer(r))
		if err != nil {
			return nil, err
		}
		if err := app.EndSession(r.Context(), s.d, tokenID); err != nil {
			return nil, err
		}
		return ok{true}, nil
	})

	// UC-20 A6.
	s.handle("POST /api/app/leave", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		if err := app.LeaveTeam(r.Context(), s.d, member); err != nil {
			return nil, err
		}
		return ok{true}, nil
	})

	// UC-27 A1.
	s.handle("POST /api/app/device-link", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		return app.CreateDeviceLink(r.Context(), s.d, member)
	})

	// UC-19 A2.
	s.handle("POST /api/app/team/join-link", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		return app.RotateJoinLink(r.Context(), s.d, member)
	})

	// UC-02 A7.
	s.handle("PUT /api/app/me/avatar", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		body, err := parse[app.AvatarInput](w, r, "AvatarInput")
		if err != nil {
			return nil, err
		}
		return app.SetAvatar(r.Context(), s.d, member, body)
	})

	// UC-20 A5.
	s.handle("DELETE /api/app/members/{id}", func(w http.ResponseWriter, r *http.Request) (any, error) {
		member, err := s.member(r)
		if err != nil {
			return nil, err
		}
		if err := app.RemoveMember(r.Context(), s.d, member, r.PathValue("id")); err != nil {
			return nil, err
		}
		return ok{true}, nil
	})

	// A member's picture. The id is random and unguessable, so an img tag loads it without a token.
	s.mux.HandleFunc("GET /avatars/{id}", func(w http.ResponseWriter, r *http.Request) {
		mime, data, err := app.Avatar(r.Context(), s.d, r.PathValue("id"))
		if err != nil {
			writeError(w, err, s.log)
			return
		}
		if data == nil {
			writeError(w, core.Refuse(http.StatusNotFound, "not_found", "There is no such picture."), s.log)
			return
		}
		w.Header().Set("Content-Type", mime)
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		w.WriteHeader(http.StatusOK)
		w.Write(data)
	})
}
