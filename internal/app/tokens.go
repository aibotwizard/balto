package app

// API tokens (UC-23). A token acts as its member, is shown once and is stored as a hash: the
// document's id is the token's hash. Legacy auth/tokens.ts.

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strings"
	"sync"
	"time"

	"balto/internal/domain/core"
	"balto/internal/platform"
	"balto/internal/store"
)

const (
	dayDur = 24 * time.Hour
	// DefaultTokenDays is proposed in open decision 23.
	DefaultTokenDays  = 90
	MaxTokenDays      = 365
	MaxActiveTokens   = 10
	expiringWithin    = 7 * dayDur
	touchEvery        = time.Hour
	requestsPerMinute = 300
)

// TokenState is active, expiring, expired or revoked.
type TokenState string

// TokenView is the Token schema: never the token or its hash.
type TokenView struct {
	ID         string            `json:"id"`
	Name       string            `json:"name"`
	Rights     []core.TokenRight `json:"rights"`
	CreatedAt  string            `json:"createdAt"`
	ExpiresAt  string            `json:"expiresAt"`
	LastUsedAt *string           `json:"lastUsedAt"`
	RevokedAt  *string           `json:"revokedAt"`
	State      TokenState        `json:"state"`
	MemberName string            `json:"memberName"`
	Mine       bool              `json:"mine"`
}

func tokenStateOf(token *core.ApiTokenDoc, now time.Time) TokenState {
	if token.RevokedAt != nil {
		return "revoked"
	}
	left := parseISO(token.ExpiresAt).Sub(now)
	if left <= 0 {
		return "expired"
	}
	if left < expiringWithin {
		return "expiring"
	}
	return "active"
}

func tokenIsActive(token *core.ApiTokenDoc, now time.Time) bool {
	state := tokenStateOf(token, now)
	return state == "active" || state == "expiring"
}

func tokenView(token *core.ApiTokenDoc, viewer *core.MemberDoc, names map[string]string, now time.Time) TokenView {
	name, ok := names[token.MemberID]
	if !ok {
		name = "A former member"
	}
	rights := token.Rights
	if rights == nil {
		rights = []core.TokenRight{}
	}
	return TokenView{
		ID: token.ID, Name: token.Name, Rights: rights, CreatedAt: token.CreatedAt, ExpiresAt: token.ExpiresAt,
		LastUsedAt: token.LastUsedAt, RevokedAt: token.RevokedAt, State: tokenStateOf(token, now), MemberName: name, Mine: token.MemberID == viewer.ID,
	}
}

// APITokenID is the id of an API token's document: its hash.
func APITokenID(d *Deps, secret string) string {
	return platform.HashSecret(d.Config.Pepper, "api_token", secret)
}

// TokenCreate is the body of POST /tokens.
type TokenCreate struct {
	Name          string            `json:"name"`
	Rights        []core.TokenRight `json:"rights"`
	ExpiresInDays *int              `json:"expiresInDays"`
}

// TokenCreated is the TokenCreated schema.
type TokenCreated struct {
	Token  TokenView `json:"token"`
	Secret string    `json:"secret"`
}

// CreateToken makes a token for the member. The secret is returned once.
func CreateToken(ctx context.Context, d *Deps, member *core.MemberDoc, input TokenCreate) (TokenCreated, error) {
	name := strings.TrimSpace(input.Name)
	if name == "" {
		return TokenCreated{}, core.Refuse(400, "name_missing", `Give the token a name, for example "Chrome on my laptop".`).WithField("name")
	}
	rights := []core.TokenRight{}
	for _, r := range input.Rights {
		dup := false
		for _, have := range rights {
			dup = dup || have == r
		}
		if !dup {
			rights = append(rights, r)
		}
	}
	if len(rights) == 0 {
		return TokenCreated{}, core.Refuse(400, "rights_missing", "Choose at least one thing the token may do.").WithField("rights")
	}
	days := DefaultTokenDays
	if input.ExpiresInDays != nil {
		days = *input.ExpiresInDays
	}
	if days > MaxTokenDays {
		days = MaxTokenDays
	}
	now := d.Now()

	existing, err := store.Query[core.ApiTokenDoc](ctx, d.Store, core.CApiTokens, []store.Filter{store.F("memberId", store.Eq, member.ID)})
	if err != nil {
		return TokenCreated{}, err
	}
	active := 0
	for i := range existing {
		if tokenIsActive(&existing[i], now) {
			active++
		}
	}
	if active >= MaxActiveTokens {
		return TokenCreated{}, core.Refuse(409, "too_many_tokens", fmt.Sprintf("You have %d active tokens. Revoke one first.", MaxActiveTokens)) // UC-23 E6
	}

	secret := platform.APITokenPrefix + platform.RandomToken(32)
	id := APITokenID(d, secret)
	doc := core.ApiTokenDoc{
		TeamID: member.TeamID, MemberID: member.ID, Name: name, Rights: rights,
		CreatedAt: iso(now), ExpiresAt: iso(now.Add(time.Duration(days) * dayDur)),
	}
	if err := d.Store.Create(ctx, core.CApiTokens, id, doc); err != nil {
		return TokenCreated{}, err
	}
	if err := Audit(ctx, d, AuditInput{TeamID: member.TeamID, Target: "token:" + id, Action: "token_created", Cause: "member:" + member.ID, Detail: map[string]any{"rights": rights}}); err != nil {
		return TokenCreated{}, err
	}
	doc.ID = id
	names := map[string]string{member.ID: member.FirstName + " " + member.LastName}
	return TokenCreated{Token: tokenView(&doc, member, names, now), Secret: secret}, nil
}

// TokenList is the TokenList schema.
type TokenList struct {
	Tokens      []TokenView `json:"tokens"`
	ActiveCount int         `json:"activeCount"`
	Limit       int         `json:"limit"`
}

// ListTokens lists the member's tokens, or with scope "team" every token of the team (admins only, UC-23 A4).
func ListTokens(ctx context.Context, d *Deps, viewer *core.MemberDoc, scope string) (TokenList, error) {
	now := d.Now()
	filter := store.F("memberId", store.Eq, viewer.ID)
	if scope == "team" {
		if err := RequireAdmin(viewer); err != nil { // UC-23 A4
			return TokenList{}, err
		}
		filter = store.F("teamId", store.Eq, viewer.TeamID)
	}
	tokens, err := store.Query[core.ApiTokenDoc](ctx, d.Store, core.CApiTokens, []store.Filter{filter})
	if err != nil {
		return TokenList{}, err
	}
	members, err := store.Query[core.MemberDoc](ctx, d.Store, core.CMembers, []store.Filter{store.F("teamId", store.Eq, viewer.TeamID)})
	if err != nil {
		return TokenList{}, err
	}
	names := map[string]string{}
	for _, m := range members {
		names[m.ID] = m.FirstName + " " + m.LastName
	}
	monthAgo := iso(now.Add(-30 * dayDur))
	shown := []core.ApiTokenDoc{}
	for _, t := range tokens {
		// An expired or revoked token stays listed for 30 days.
		end := t.ExpiresAt
		if t.RevokedAt != nil {
			end = *t.RevokedAt
		}
		if tokenIsActive(&t, now) || end > monthAgo {
			shown = append(shown, t)
		}
	}
	sort.SliceStable(shown, func(i, j int) bool { return shown[i].CreatedAt > shown[j].CreatedAt })
	out := TokenList{Tokens: []TokenView{}, Limit: MaxActiveTokens}
	for i := range shown {
		out.Tokens = append(out.Tokens, tokenView(&shown[i], viewer, names, now))
	}
	for i := range tokens {
		if tokens[i].MemberID == viewer.ID && tokenIsActive(&tokens[i], now) {
			out.ActiveCount++
		}
	}
	return out, nil
}

// RevokeToken: a member revokes their own token; an admin any token of the team.
func RevokeToken(ctx context.Context, d *Deps, actor *core.MemberDoc, tokenID string) error {
	token, err := store.Get[core.ApiTokenDoc](ctx, d.Store, core.CApiTokens, tokenID)
	if err != nil {
		return err
	}
	if token == nil || token.TeamID != actor.TeamID || (token.MemberID != actor.ID && actor.Role != core.RoleAdmin) {
		return core.Refuse(404, "not_found", "There is no such token.")
	}
	if token.RevokedAt == nil {
		if err := d.Store.Update(ctx, core.CApiTokens, tokenID, map[string]any{"revokedAt": d.NowISO()}); err != nil {
			return err
		}
		return Audit(ctx, d, AuditInput{TeamID: actor.TeamID, Target: "token:" + tokenID, Action: "token_revoked", Cause: "member:" + actor.ID})
	}
	return nil
}

// TokenContext is who calls the public API: the token and its member.
type TokenContext struct {
	Token  *core.ApiTokenDoc
	Member *core.MemberDoc
}

// tokenRefused is the one answer for an unknown, wrong, expired or revoked token and a removed member.
func tokenRefused() *core.Refused {
	return core.Refuse(401, "token_refused", "This token is not valid. Reconnect the application to Balto.")
}

// IsTokenRefused is true for the refusal of a token Balto does not accept.
func IsTokenRefused(err error) bool {
	r, ok := err.(*core.Refused)
	return ok && r.Code == "token_refused"
}

type tokenBucket struct {
	windowStart int64
	count       int
}

var (
	bucketsMu sync.Mutex
	buckets   = map[string]*tokenBucket{}
)

// rateLimit slows one token down (UC-23 E3). Kept in memory, which is enough to stop a loop.
func rateLimit(tokenID string, now time.Time) error {
	bucketsMu.Lock()
	defer bucketsMu.Unlock()
	minute := now.UnixMilli() / 60_000
	b := buckets[tokenID]
	if b == nil || b.windowStart != minute {
		buckets[tokenID] = &tokenBucket{windowStart: minute, count: 1}
		if len(buckets) > 5000 {
			buckets = map[string]*tokenBucket{}
		}
		return nil
	}
	b.count++
	if b.count > requestsPerMinute {
		wait := 60 - int(math.Floor(float64(now.UnixMilli()%60_000)/1000))
		r := core.Refuse(429, "too_many_requests", fmt.Sprintf("Too many requests. Try again in %d seconds.", wait))
		r.RetryAfterSeconds = wait
		return r
	}
	return nil
}

// AuthenticateToken checks a bearer secret. An unknown, wrong, expired or revoked token and a
// removed member all get the same refusal (UC-23 E1, E2, E4). right "" accepts any right.
func AuthenticateToken(ctx context.Context, d *Deps, secret string, right core.TokenRight) (*TokenContext, error) {
	if !strings.HasPrefix(secret, platform.APITokenPrefix) {
		return nil, tokenRefused()
	}
	token, err := store.Get[core.ApiTokenDoc](ctx, d.Store, core.CApiTokens, APITokenID(d, secret))
	if err != nil {
		return nil, err
	}
	now := d.Now()
	if token == nil || !tokenIsActive(token, now) {
		return nil, tokenRefused()
	}
	member, err := store.Get[core.MemberDoc](ctx, d.Store, core.CMembers, token.MemberID)
	if err != nil {
		return nil, err
	}
	if member == nil || member.Status != core.MemberActive {
		return nil, tokenRefused()
	}
	if right != "" {
		has := false
		for _, r := range token.Rights {
			has = has || r == right
		}
		if !has {
			label := "Read"
			if right == core.RightSync {
				label = "Sync"
			}
			return nil, core.Refuse(403, "right_missing", fmt.Sprintf(`This token may not do this. It needs the right "%s".`, label))
		}
	}
	if err := rateLimit(token.ID, now); err != nil {
		return nil, err
	}
	if token.LastUsedAt == nil {
		if err := Audit(ctx, d, AuditInput{TeamID: token.TeamID, Target: "token:" + token.ID, Action: "token_first_used", Cause: "member:" + member.ID}); err != nil {
			return nil, err
		}
	}
	if token.LastUsedAt == nil || now.Sub(parseISO(*token.LastUsedAt)) > touchEvery {
		if err := d.Store.Update(ctx, core.CApiTokens, token.ID, map[string]any{"lastUsedAt": iso(now)}); err != nil {
			return nil, err
		}
	}
	return &TokenContext{Token: token, Member: member}, nil
}

// ExcludeTokenObservations is UC-23 E5: an admin sets aside everything a token sent from a moment
// on. The events stay stored; the timeline engine skips them. Returns the MRs whose timelines must
// be rebuilt.
func ExcludeTokenObservations(ctx context.Context, d *Deps, admin *core.MemberDoc, tokenID, excludedFrom string) ([]string, error) {
	if err := RequireAdmin(admin); err != nil {
		return nil, err
	}
	token, err := store.Get[core.ApiTokenDoc](ctx, d.Store, core.CApiTokens, tokenID)
	if err != nil {
		return nil, err
	}
	if token == nil || token.TeamID != admin.TeamID {
		return nil, core.Refuse(404, "not_found", "There is no such token.")
	}
	from, ok := platform.ParseISO(excludedFrom)
	if !ok {
		return nil, core.Refuse(400, "invalid_moment", "Enter a date and time.").WithField("excludedFrom")
	}
	exclusion := core.TokenExclusionDoc{TeamID: admin.TeamID, ApiTokenID: tokenID, ExcludedFrom: iso(from), DecidedBy: admin.ID, DecidedAt: d.NowISO()}
	if err := d.Store.Create(ctx, core.CTokenExclusions, platform.RandomID(), exclusion); err != nil {
		return nil, err
	}
	if err := Audit(ctx, d, AuditInput{TeamID: admin.TeamID, Target: "token:" + tokenID, Action: "observations_excluded", Cause: "member:" + admin.ID, Detail: map[string]any{"excludedFrom": exclusion.ExcludedFrom}}); err != nil {
		return nil, err
	}
	events, err := store.Query[core.RawEventDoc](ctx, d.Store, core.CRawEvents, []store.Filter{store.F("apiTokenId", store.Eq, tokenID)})
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	out := []string{}
	for _, e := range events {
		if e.ReceivedAt >= exclusion.ExcludedFrom && !seen[e.MergeRequestID] {
			seen[e.MergeRequestID] = true
			out = append(out, e.MergeRequestID)
		}
	}
	return out, nil
}

// MeMember is the member part of the Me schema.
type MeMember struct {
	ID        string          `json:"id"`
	FirstName string          `json:"firstName"`
	LastName  string          `json:"lastName"`
	Role      core.MemberRole `json:"role"`
}

// MeTeam is the team part of the Me schema.
type MeTeam struct {
	ID                 string  `json:"id"`
	Name               string  `json:"name"`
	GitlabURL          *string `json:"gitlabUrl"`
	JiraURL            *string `json:"jiraUrl"`
	AiReviewerUsername *string `json:"aiReviewerUsername"`
}

// MeProject is a tracked project of the Me schema.
type MeProject struct {
	ID         string `json:"id"`
	GitlabPath string `json:"gitlabPath"`
}

// Me is the Me schema: whose token this is.
type Me struct {
	Member   MeMember          `json:"member"`
	Team     MeTeam            `json:"team"`
	Projects []MeProject       `json:"projects"`
	Rights   []core.TokenRight `json:"rights"`
}

// MeFor is GET /api/v1/me.
func MeFor(ctx context.Context, d *Deps, tc *TokenContext) (Me, error) {
	member := tc.Member
	team, err := store.Get[core.TeamDoc](ctx, d.Store, core.CTeams, member.TeamID)
	if err != nil {
		return Me{}, err
	}
	projects, err := TeamProjects(ctx, d, member.TeamID)
	if err != nil {
		return Me{}, err
	}
	out := Me{
		Member:   MeMember{ID: member.ID, FirstName: member.FirstName, LastName: member.LastName, Role: member.Role},
		Team:     MeTeam{ID: member.TeamID},
		Projects: []MeProject{},
		Rights:   tc.Token.Rights,
	}
	if out.Rights == nil {
		out.Rights = []core.TokenRight{}
	}
	if team != nil {
		out.Team.Name, out.Team.GitlabURL, out.Team.JiraURL, out.Team.AiReviewerUsername = team.Name, team.GitlabURL, team.JiraURL, team.AiReviewerUsername
	}
	for _, p := range projects {
		if p.ArchivedAt == nil {
			out.Projects = append(out.Projects, MeProject{ID: p.ID, GitlabPath: p.GitlabPath})
		}
	}
	return out, nil
}
