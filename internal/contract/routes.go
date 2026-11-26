package contract

import (
	_ "embed"
	"encoding/json"
	"strings"
	"sync"
)

//go:embed routes.json
var routesJSON []byte

// Route is one operation of the contract and the schema of each of its answers by status.
type Route struct {
	Method      string            `json:"method"`
	Path        string            `json:"path"`
	OperationID string            `json:"operationId"`
	Answers     map[string]string `json:"answers"`
}

var (
	routesOnce sync.Once
	routes     []Route
)

// Routes lists the contract's operations.
func Routes() []Route {
	routesOnce.Do(func() {
		if err := json.Unmarshal(routesJSON, &routes); err != nil {
			panic(err)
		}
	})
	return routes
}

// FindRoute finds the operation for a method and a concrete path such as /api/app/members/abc.
// A literal segment wins over a {parameter}, as in the router.
func FindRoute(method, path string) (Route, bool) {
	segments := strings.Split(strings.Trim(path, "/"), "/")
	best, bestScore, found := Route{}, -1, false
	for _, r := range Routes() {
		if r.Method != method {
			continue
		}
		template := strings.Split(strings.Trim(r.Path, "/"), "/")
		if len(template) != len(segments) {
			continue
		}
		score, ok := 0, true
		for i, t := range template {
			if strings.HasPrefix(t, "{") {
				continue
			}
			if t != segments[i] {
				ok = false
				break
			}
			score++
		}
		if ok && score > bestScore {
			best, bestScore, found = r, score, true
		}
	}
	return best, found
}
