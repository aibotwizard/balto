// Package archtest checks the dependency rules of the Go code (ROADMAP section 3.2), replacing the
// legacy ESLint import rules and purity tests.
package archtest

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
)

const module = "balto/"

type pkg struct {
	dir     string              // relative to the repository root, e.g. internal/domain/clock
	imports map[string][]string // import path -> files
	files   map[string]*ast.File
}

func root(t *testing.T) string {
	_, file, _, _ := runtime.Caller(0)
	return filepath.Join(filepath.Dir(file), "..", "..")
}

// packages reads every non-test Go file under the given folders.
func packages(t *testing.T, dirs ...string) []pkg {
	t.Helper()
	base := root(t)
	var out []pkg
	for _, d := range dirs {
		filepath.WalkDir(filepath.Join(base, d), func(path string, e os.DirEntry, err error) error {
			if err != nil || !e.IsDir() {
				return err
			}
			rel, _ := filepath.Rel(base, path)
			p := pkg{dir: filepath.ToSlash(rel), imports: map[string][]string{}, files: map[string]*ast.File{}}
			entries, _ := os.ReadDir(path)
			fset := token.NewFileSet()
			for _, f := range entries {
				if f.IsDir() || !strings.HasSuffix(f.Name(), ".go") || strings.HasSuffix(f.Name(), "_test.go") {
					continue
				}
				parsed, err := parser.ParseFile(fset, filepath.Join(path, f.Name()), nil, parser.ImportsOnly|parser.ParseComments)
				if err != nil {
					t.Fatal(err)
				}
				full, _ := parser.ParseFile(fset, filepath.Join(path, f.Name()), nil, 0)
				p.files[f.Name()] = full
				for _, imp := range parsed.Imports {
					ip, _ := strconv.Unquote(imp.Path.Value)
					p.imports[ip] = append(p.imports[ip], f.Name())
				}
			}
			if len(p.files) > 0 {
				out = append(out, p)
			}
			return nil
		})
	}
	return out
}

func local(ip string) (string, bool) {
	if strings.HasPrefix(ip, module) {
		return strings.TrimPrefix(ip, module), true
	}
	return "", false
}

func TestDependencyRules(t *testing.T) {
	forbiddenInDomain := []string{"database/sql", "net", "os", "log", "log/slog", "math/rand", "math/rand/v2", "crypto/rand", "os/exec", "io/fs", "syscall"}

	t.Run("the domain imports only the standard library and other domain packages, and nothing with I/O", func(t *testing.T) {
		for _, p := range packages(t, "internal/domain") {
			for ip, files := range p.imports {
				if l, ok := local(ip); ok && !strings.HasPrefix(l, "internal/domain/") {
					t.Errorf("%s imports %s (%v): the domain imports only other domain packages", p.dir, ip, files)
				}
				for _, f := range forbiddenInDomain {
					if ip == f || strings.HasPrefix(ip, "net/") {
						t.Errorf("%s imports %s (%v): the domain does no I/O", p.dir, ip, files)
					}
				}
				if !strings.HasPrefix(ip, module) && strings.Contains(strings.SplitN(ip, "/", 2)[0], ".") {
					t.Errorf("%s imports the module %s: the domain uses the standard library only", p.dir, ip)
				}
			}
		}
	})

	t.Run("the clock imports nothing of Balto, and the timeline only the clock", func(t *testing.T) {
		for _, p := range packages(t, "internal/domain/clock", "internal/domain/timeline") {
			for ip := range p.imports {
				l, ok := local(ip)
				if !ok {
					continue
				}
				if p.dir == "internal/domain/clock" || l != "internal/domain/clock" {
					t.Errorf("%s imports %s", p.dir, ip)
				}
			}
		}
	})

	t.Run("pure code never reads the current time", func(t *testing.T) {
		for _, p := range packages(t, "internal/domain") {
			for name, f := range p.files {
				ast.Inspect(f, func(n ast.Node) bool {
					sel, ok := n.(*ast.SelectorExpr)
					if ok {
						if x, ok := sel.X.(*ast.Ident); ok && x.Name == "time" && (sel.Sel.Name == "Now" || sel.Sel.Name == "Since" || sel.Sel.Name == "Until") {
							t.Errorf("%s/%s uses time.%s: pure code takes the current time as an argument", p.dir, name, sel.Sel.Name)
						}
					}
					return true
				})
			}
		}
	})

	t.Run("the application layer imports neither the HTTP layer, the SQLite store, the web app nor the network", func(t *testing.T) {
		for _, p := range packages(t, "internal/app") {
			for ip, files := range p.imports {
				if l, ok := local(ip); ok {
					if strings.HasPrefix(l, "internal/httpapi") || strings.HasPrefix(l, "internal/store/sqlite") || strings.HasPrefix(l, "internal/web") || strings.HasPrefix(l, "internal/testkit") {
						t.Errorf("%s imports %s (%v)", p.dir, ip, files)
					}
				}
				// Parsing addresses with package net is fine; opening connections or serving HTTP is not.
				if ip == "database/sql" || ip == "net/http" || ip == "net/smtp" || ip == "net/rpc" {
					t.Errorf("%s imports %s (%v): the application layer reaches storage through the store port only", p.dir, ip, files)
				}
			}
		}
	})

	t.Run("the HTTP layer never touches the SQLite store", func(t *testing.T) {
		for _, p := range packages(t, "internal/httpapi", "internal/contract") {
			for ip, files := range p.imports {
				if l, ok := local(ip); ok && (strings.HasPrefix(l, "internal/store") || strings.HasPrefix(l, "internal/testkit")) {
					t.Errorf("%s imports %s (%v)", p.dir, ip, files)
				}
				if ip == "database/sql" {
					t.Errorf("%s imports database/sql", p.dir)
				}
			}
		}
	})

	t.Run("only cmd/balto and the test harness wire the SQLite store and the web app", func(t *testing.T) {
		for _, p := range packages(t, "internal", "cmd") {
			if p.dir == "cmd/balto" || p.dir == "internal/testkit" || strings.HasPrefix(p.dir, "internal/store/sqlite") || p.dir == "internal/web" {
				continue
			}
			for ip := range p.imports {
				if ip == module+"internal/store/sqlite" || ip == module+"internal/web" {
					t.Errorf("%s imports %s", p.dir, ip)
				}
			}
		}
	})
}

// Constitution article 4 and AGENTS.md rules 7 and 22: no GitLab, Jira, mail or identity client,
// and one approved module.
func TestModules(t *testing.T) {
	gomod, err := os.ReadFile(filepath.Join(root(t), "go.mod"))
	if err != nil {
		t.Fatal(err)
	}
	direct := 0
	inRequire := false
	for _, raw := range strings.Split(string(gomod), "\n") {
		line := strings.TrimSpace(raw)
		var dep string
		switch {
		case line == "require (":
			inRequire = true
			continue
		case inRequire && line == ")":
			inRequire = false
			continue
		case inRequire:
			dep = line
		case strings.HasPrefix(line, "require "):
			dep = strings.TrimSpace(strings.TrimPrefix(line, "require "))
		default:
			continue
		}
		if dep == "" || strings.HasPrefix(dep, "//") || strings.HasSuffix(dep, "// indirect") {
			continue
		}
		direct++
		if !strings.HasPrefix(dep, "modernc.org/sqlite ") {
			t.Errorf("go.mod requires %q: the only approved module is modernc.org/sqlite", dep)
		}
	}
	if direct != 1 {
		t.Errorf("want exactly one direct module, got %d", direct)
	}
	deny := []string{"gitlab", "jira", "atlassian", "smtp", "oauth2", "oidc", "firebase", "net/smtp"}
	for _, p := range packages(t, "internal", "cmd") {
		for ip := range p.imports {
			for _, d := range deny {
				if strings.Contains(strings.ToLower(ip), d) {
					t.Errorf("%s imports %s: Balto's server calls no GitLab, Jira, mail or identity service", p.dir, ip)
				}
			}
		}
	}
}

// Only the dispatcher sends notifications (AGENTS.md rule 4): no file of the application layer
// but dispatcher.go calls a channel's Send.
func TestOnlyTheDispatcherSends(t *testing.T) {
	for _, p := range packages(t, "internal/app") {
		for name, f := range p.files {
			if name == "dispatcher.go" {
				continue
			}
			ast.Inspect(f, func(n ast.Node) bool {
				if call, ok := n.(*ast.CallExpr); ok {
					if sel, ok := call.Fun.(*ast.SelectorExpr); ok && sel.Sel.Name == "Send" {
						if inner, ok := sel.X.(*ast.SelectorExpr); ok && inner.Sel.Name == "Channels" {
							t.Errorf("%s/%s sends through a channel: only dispatcher.go may", p.dir, name)
						}
						if id, ok := sel.X.(*ast.Ident); ok && (id.Name == "channel" || id.Name == "ch") {
							t.Errorf("%s/%s sends through a channel: only dispatcher.go may", p.dir, name)
						}
					}
				}
				return true
			})
		}
	}
}

// The HTTP server always has its timeouts set (replaces the legacy limits.test.ts).
func TestServerTimeouts(t *testing.T) {
	src, err := os.ReadFile(filepath.Join(root(t), "cmd", "balto", "main.go"))
	if err != nil {
		t.Fatal(err)
	}
	for _, field := range []string{"ReadHeaderTimeout:", "ReadTimeout:", "WriteTimeout:", "IdleTimeout:", "MaxHeaderBytes:"} {
		if !strings.Contains(string(src), field) {
			t.Errorf("cmd/balto/main.go: the http.Server has no %s", strings.TrimSuffix(field, ":"))
		}
	}
	srv, _ := os.ReadFile(filepath.Join(root(t), "internal", "httpapi", "server.go"))
	if !strings.Contains(string(srv), "http.MaxBytesReader") {
		t.Error("internal/httpapi/server.go: request bodies are not limited")
	}
}
