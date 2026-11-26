// Package testkit is the use-case harness (ROADMAP section 3.7): a fresh SQLite database per
// test, a clock the test sets, the real HTTP handler, and the worker as a function. It mirrors
// legacy/backend-ts/test/support/harness.ts so that tests port line by line.
package testkit

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"balto/internal/app"
	"balto/internal/contract"
	"balto/internal/httpapi"
	"balto/internal/platform"
	"balto/internal/store/sqlite"
)

// GitLab is the GitLab address the tests' teams use.
const GitLab = "https://gitlab.company.com"

// BaseURL is Balto's address in tests.
const BaseURL = "https://balto.test"

// Start is a Monday morning, inside everyone's working hours.
const Start = "2026-11-23T09:00:00.000Z"

// Harness is one test's Balto.
type Harness struct {
	t       testing.TB
	mu      sync.Mutex
	now     time.Time
	DB      *sqlite.DB
	Deps    *app.Deps
	Handler http.Handler
}

// Options changes the harness.
type Options struct {
	// NetworkLimits false switches the limits per network address off, as in --dev.
	NetworkLimits *bool
	// DevMode opens /api/dev/*.
	DevMode bool
	// AllowCreate false refuses a second team.
	AllowCreate *bool
}

// New makes a harness with an empty database.
func New(t testing.TB, opts ...Options) *Harness {
	t.Helper()
	var o Options
	if len(opts) > 0 {
		o = opts[0]
	}
	db, err := sqlite.Open(context.Background(), filepath.Join(t.TempDir(), "balto.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	h := &Harness{t: t, DB: db, now: platform.MustISO(Start)}
	limits, allow := true, true
	if o.NetworkLimits != nil {
		limits = *o.NetworkLimits
	}
	if o.AllowCreate != nil {
		allow = *o.AllowCreate
	}
	h.Deps = &app.Deps{
		Store: db,
		Now:   h.Now,
		Config: app.Config{BaseURL: BaseURL, Pepper: "test-pepper-test-pepper-test-pepper", Version: "test",
			DevMode: o.DevMode, NetworkLimits: limits, AllowCreate: allow},
	}
	h.Handler = httpapi.New(h.Deps, httpapi.Options{TrustProxy: true, RunWorker: func(ctx context.Context) (any, error) {
		return app.RunWorker(ctx, h.Deps)
	}})
	return h
}

// Now is the harness's clock.
func (h *Harness) Now() time.Time {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.now
}

// NowISO is the clock as Balto stores times.
func (h *Harness) NowISO() string { return platform.ISO(h.Now()) }

// SetNow sets the clock to an ISO time.
func (h *Harness) SetNow(iso string) {
	t, ok := platform.ParseISO(iso)
	if !ok {
		h.t.Fatalf("SetNow: %q is not a time", iso)
	}
	h.mu.Lock()
	h.now = t
	h.mu.Unlock()
}

// Advance moves the clock by minutes.
func (h *Harness) Advance(minutes float64) {
	h.mu.Lock()
	h.now = h.now.Add(time.Duration(minutes * float64(time.Minute)))
	h.mu.Unlock()
}

// RunWorker is one run of the worker, as the ticker starts it every minute.
func (h *Harness) RunWorker() app.WorkerResult {
	h.t.Helper()
	res, err := app.RunWorker(context.Background(), h.Deps)
	if err != nil {
		h.t.Fatalf("worker: %v", err)
	}
	return res
}

// ------------------------------------------------------------------ clients

// Client calls the API, with a member token, an API token or nothing.
type Client struct {
	h       *Harness
	Token   string
	headers map[string]string
}

// Anonymous is a client without a token.
func (h *Harness) Anonymous() *Client { return &Client{h: h} }

// WithToken is a client that sends the token as a bearer.
func (h *Harness) WithToken(token string) *Client { return &Client{h: h, Token: token} }

// Header returns a copy of the client that also sends the header (for example X-Forwarded-For).
func (c *Client) Header(name, value string) *Client {
	copy := &Client{h: c.h, Token: c.Token, headers: map[string]string{}}
	for k, v := range c.headers {
		copy.headers[k] = v
	}
	copy.headers[name] = value
	return copy
}

// Response is an answer of the API.
type Response struct {
	t      testing.TB
	Method string
	Path   string
	Code   int
	Body   []byte
	Header http.Header
}

func (c *Client) Get(path string) *Response             { return c.Do(http.MethodGet, path, nil) }
func (c *Client) Delete(path string) *Response          { return c.Do(http.MethodDelete, path, nil) }
func (c *Client) Post(path string, body any) *Response  { return c.Do(http.MethodPost, path, body) }
func (c *Client) Put(path string, body any) *Response   { return c.Do(http.MethodPut, path, body) }
func (c *Client) Patch(path string, body any) *Response { return c.Do(http.MethodPatch, path, body) }

// Do sends a request. body is marshalled to JSON unless it is []byte or a string, which are
// sent as they are. Every answer is checked against the contract.
func (c *Client) Do(method, path string, body any) *Response {
	c.h.t.Helper()
	var reader io.Reader
	switch b := body.(type) {
	case nil:
		if method == http.MethodPost || method == http.MethodPut || method == http.MethodPatch {
			reader = strings.NewReader("{}")
		}
	case []byte:
		reader = bytes.NewReader(b)
	case string:
		reader = strings.NewReader(b)
	default:
		encoded, err := json.Marshal(b)
		if err != nil {
			c.h.t.Fatalf("marshal body: %v", err)
		}
		reader = bytes.NewReader(encoded)
	}
	req := httptest.NewRequest(method, path, reader)
	req.RemoteAddr = "192.0.2.10:40000"
	if reader != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.Token != "" {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	}
	for k, v := range c.headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	c.h.Handler.ServeHTTP(rec, req)
	res := &Response{t: c.h.t, Method: method, Path: path, Code: rec.Code, Body: rec.Body.Bytes(), Header: rec.Header()}
	checkContract(c.h.t, res)
	return res
}

// Status fails the test unless the answer has the status.
func (r *Response) Status(t testing.TB, want int) *Response {
	t.Helper()
	if r.Code != want {
		t.Fatalf("%s %s: status %d, want %d; body: %s", r.Method, r.Path, r.Code, want, r.Body)
	}
	return r
}

// JSON decodes the body into v.
func (r *Response) JSON(t testing.TB, v any) {
	t.Helper()
	if err := json.Unmarshal(r.Body, v); err != nil {
		t.Fatalf("%s %s: body is not JSON: %v: %s", r.Method, r.Path, err, r.Body)
	}
}

// Map decodes the body into a map.
func (r *Response) Map(t testing.TB) map[string]any {
	t.Helper()
	var m map[string]any
	r.JSON(t, &m)
	return m
}

// Get reads a value of the JSON body by a dotted path, with numbers as array indexes:
// r.Get(t, "members.0.firstName"). Nil when absent. Numbers are float64.
func (r *Response) Get(t testing.TB, path string) any {
	t.Helper()
	var v any
	r.JSON(t, &v)
	return Dig(v, path)
}

// Dig reads a value of decoded JSON by a dotted path.
func Dig(v any, path string) any {
	if path == "" {
		return v
	}
	for _, part := range strings.Split(path, ".") {
		switch x := v.(type) {
		case map[string]any:
			v = x[part]
		case []any:
			i, err := strconv.Atoi(part)
			if err != nil || i < 0 || i >= len(x) {
				return nil
			}
			v = x[i]
		default:
			return nil
		}
	}
	return v
}

// String is Get as a string ("" when absent or not a string).
func (r *Response) String(t testing.TB, path string) string {
	t.Helper()
	s, _ := r.Get(t, path).(string)
	return s
}

// Refusal is the error code of a refusal.
func (r *Response) Refusal(t testing.TB) string {
	t.Helper()
	return r.String(t, "error")
}

// checkContract checks the answer against the contract's schema for its operation and status.
func checkContract(t testing.TB, r *Response) {
	t.Helper()
	path := r.Path
	if i := strings.IndexAny(path, "?#"); i >= 0 {
		path = path[:i]
	}
	route, ok := contract.FindRoute(r.Method, path)
	if !ok {
		return
	}
	status := strconv.Itoa(r.Code)
	schema, declared := route.Answers[status]
	if !declared {
		if r.Code >= 400 {
			schema = "Refusal"
		} else {
			t.Errorf("contract: %s %s (%s) answered %d, which the contract does not declare; body: %s", r.Method, path, route.OperationID, r.Code, r.Body)
			return
		}
	}
	if schema == "" || schema == "binary" {
		return
	}
	value, err := contract.Decode(r.Body)
	if err != nil {
		t.Errorf("contract: %s %s answered %d with a body that is not JSON: %s", r.Method, path, r.Code, r.Body)
		return
	}
	if verr := contract.Validate(schema, value); verr != nil {
		t.Errorf("contract: %s %s (%s) answered %d not matching %s: %v; body: %s", r.Method, path, route.OperationID, r.Code, schema, verr, truncate(r.Body))
	}
}

func truncate(b []byte) string {
	if len(b) > 2000 {
		return string(b[:2000]) + "…"
	}
	return string(b)
}

// ------------------------------------------------------------------ helpers named like the legacy harness

// TeamOpts are the creator's choices. Empty fields take the defaults: team "Payments", Teo Admin.
type TeamOpts struct {
	Name, FirstName, LastName string
}

// Team is a created team and its first admin.
type Team struct {
	*Client
	TeamID   string
	MemberID string
	JoinLink string
	Secret   string
}

// Member is a member who joined a team.
type Member struct {
	*Client
	MemberID string
}

// ParseLink splits a join or device link into the team id and the secret of its fragment.
func ParseLink(link string) (teamID, secret string) {
	hash := strings.Index(link, "#")
	if hash < 0 {
		return "", ""
	}
	secret = link[hash+1:]
	path := link[:hash]
	return path[strings.LastIndex(path, "/")+1:], secret
}

// CreateTeam creates a team through the API and returns its admin's client.
func (h *Harness) CreateTeam(opts ...TeamOpts) *Team {
	h.t.Helper()
	o := TeamOpts{Name: "Payments", FirstName: "Teo", LastName: "Admin"}
	if len(opts) > 0 {
		if opts[0].Name != "" {
			o.Name = opts[0].Name
		}
		if opts[0].FirstName != "" {
			o.FirstName = opts[0].FirstName
		}
		if opts[0].LastName != "" {
			o.LastName = opts[0].LastName
		}
	}
	res := h.Anonymous().Post("/api/app/teams", map[string]any{"name": o.Name, "firstName": o.FirstName, "lastName": o.LastName}).Status(h.t, 200)
	link := res.String(h.t, "joinLink")
	_, secret := ParseLink(link)
	return &Team{Client: h.WithToken(res.String(h.t, "memberToken")), TeamID: res.String(h.t, "team.id"), MemberID: res.String(h.t, "member.id"), JoinLink: link, Secret: secret}
}

// Join joins a team through its link and returns the new member's client.
func (h *Harness) Join(team *Team, firstName, lastName string) *Member {
	h.t.Helper()
	teamID, secret := ParseLink(team.JoinLink)
	res := h.Anonymous().Post("/api/app/join", map[string]any{"teamId": teamID, "secret": secret, "firstName": firstName, "lastName": lastName}).Status(h.t, 200)
	return &Member{Client: h.WithToken(res.String(h.t, "memberToken")), MemberID: res.String(h.t, "member.id")}
}

// APIToken is a created API token.
type APIToken struct {
	Secret string
	ID     string
}

// Token creates an API token for the client's member. Rights default to sync and read.
func (h *Harness) Token(c *Client, rights ...string) APIToken {
	h.t.Helper()
	return h.NamedToken(c, "Chrome on my laptop", rights...)
}

// NamedToken creates an API token with a name.
func (h *Harness) NamedToken(c *Client, name string, rights ...string) APIToken {
	h.t.Helper()
	if len(rights) == 0 {
		rights = []string{"sync", "read"}
	}
	res := c.Post("/api/app/tokens", map[string]any{"name": name, "rights": rights}).Status(h.t, 200)
	return APIToken{Secret: res.String(h.t, "secret"), ID: res.String(h.t, "token.id")}
}

// TeamWithProject is a team with a GitLab address, one tracked project and a token: ready to
// receive observations.
type TeamWithProject struct {
	*Team
	ProjectID string
	Path      string
	Token     APIToken
}

// TeamWithProject makes a team ready to receive observations of one GitLab project.
func (h *Harness) TeamWithProject(path ...string) *TeamWithProject {
	h.t.Helper()
	p := "payments/api"
	if len(path) > 0 {
		p = path[0]
	}
	team := h.CreateTeam()
	team.Put("/api/app/team/addresses", map[string]any{"gitlabUrl": GitLab}).Status(h.t, 200)
	project := team.Post("/api/app/projects", map[string]any{"gitlabPath": p}).Status(h.t, 200)
	return &TeamWithProject{Team: team, ProjectID: project.String(h.t, "id"), Path: p, Token: h.Token(team.Client)}
}

// Send posts observations to the public API with an API token. extra adds top-level fields.
func (h *Harness) Send(secret string, observations []map[string]any, extra ...map[string]any) *Response {
	h.t.Helper()
	body := map[string]any{"observations": observations}
	for _, e := range extra {
		for k, v := range e {
			body[k] = v
		}
	}
	return h.WithToken(secret).Post("/api/v1/observations", body)
}

// User is a GitLab user as an observation names it.
func User(username string, name ...string) map[string]any {
	n := username
	if len(name) > 0 {
		n = name[0]
	}
	return map[string]any{"username": username, "name": n, "isBot": false}
}

// Bot is a GitLab bot user.
func Bot(username, name string) map[string]any {
	return map[string]any{"username": username, "name": name, "isBot": true}
}

// Observation is one observation of an MR, as an extension would send it. Override what the test
// is about.
func Observation(overrides map[string]any) map[string]any {
	iid := 7
	if v, ok := overrides["iid"]; ok {
		switch n := v.(type) {
		case int:
			iid = n
		case float64:
			iid = int(n)
		}
	}
	projectPath := "payments/api"
	if v, ok := overrides["projectPath"].(string); ok {
		projectPath = v
	}
	o := map[string]any{
		"gitlabUrl":              GitLab,
		"projectPath":            projectPath,
		"iid":                    iid,
		"webUrl":                 fmt.Sprintf("%s/%s/-/merge_requests/%d", GitLab, projectPath, iid),
		"title":                  "PAY-123 Retry failed payouts",
		"state":                  "opened",
		"draft":                  false,
		"author":                 User("teo", "Teo Admin"),
		"assignees":              []any{},
		"reviewers":              []any{},
		"approvedBy":             []any{},
		"approvalsStillRequired": 1,
		"pipeline":               "success",
		"hasConflicts":           false,
		"labels":                 []any{},
		"sourceBranch":           "pay-123-retry",
		"targetBranch":           "main",
		"changedLines":           120,
		"changedPaths":           nil,
		"jiraKeys":               []any{"PAY-123"},
		"jiraUrl":                nil,
		"aiFindings":             nil,
		"hasEvidenceBlock":       true,
		"activity":               []any{},
		"gitlabUpdatedAt":        "2026-11-23T08:55:00.000Z",
		"trigger":                "page_open",
		"readerVersion":          "1.0.0",
		"gitlabVersion":          "18.5",
	}
	for k, v := range overrides {
		o[k] = v
	}
	return o
}
