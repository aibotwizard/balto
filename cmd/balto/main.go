// Command balto is the whole of Balto in one program: the HTTP server with the web app, the
// public and app APIs, and the worker, over one SQLite file (ROADMAP section 3).
//
//	balto serve [flags]        run Balto
//	balto migrate [flags]      create or upgrade the database, then exit
//	balto backup <file>        write a consistent copy of the database (safe while serving)
//	balto health [flags]       exit 0 when the server at --addr answers its health check (for containers)
//	balto version              print the version
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata" // Europe/Zurich in a scratch container

	"balto/internal/app"
	"balto/internal/httpapi"
	"balto/internal/platform"
	"balto/internal/store/sqlite"
	"balto/internal/web"
)

// version is set at build time: -ldflags "-X main.version=…".
var version = "dev"

type config struct {
	addr          string
	data          string
	baseURL       string
	pepperFile    string
	dev           bool
	allowCreate   bool
	trustProxy    bool
	webDir        string
	workerSeconds int
}

func env(name, fallback string) string {
	if v, ok := os.LookupEnv(name); ok {
		return v
	}
	return fallback
}

func envBool(name string, fallback bool) bool {
	if v, ok := os.LookupEnv(name); ok {
		b, err := strconv.ParseBool(v)
		if err == nil {
			return b
		}
	}
	return fallback
}

func envInt(name string, fallback int) int {
	if v, ok := os.LookupEnv(name); ok {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return fallback
}

func flags(name string, args []string) (config, []string, error) {
	var c config
	fs := flag.NewFlagSet("balto "+name, flag.ContinueOnError)
	fs.StringVar(&c.addr, "addr", env("BALTO_ADDR", "127.0.0.1:5005"), "address to listen on (BALTO_ADDR)")
	fs.StringVar(&c.data, "data", env("BALTO_DATA", "./data"), "folder of the database file (BALTO_DATA)")
	fs.StringVar(&c.baseURL, "base-url", env("BALTO_BASE_URL", ""), "Balto's address as people open it, used in join links (BALTO_BASE_URL)")
	fs.StringVar(&c.pepperFile, "pepper-file", env("BALTO_PEPPER_FILE", ""), "file with the secret mixed into stored hashes; created when missing (BALTO_PEPPER_FILE, default <data>/pepper)")
	fs.BoolVar(&c.dev, "dev", envBool("BALTO_DEV", false), "local run: no limits per network address, /api/dev/worker, worker every few seconds (BALTO_DEV)")
	fs.BoolVar(&c.allowCreate, "allow-create", envBool("BALTO_ALLOW_CREATE", true), "anyone may create a team; false allows only the first (BALTO_ALLOW_CREATE)")
	fs.BoolVar(&c.trustProxy, "trust-proxy", envBool("BALTO_TRUST_PROXY", false), "the server is behind Caddy or Nginx, which sets X-Forwarded-For (BALTO_TRUST_PROXY)")
	fs.StringVar(&c.webDir, "web-dir", env("BALTO_WEB_DIR", ""), "serve the web app from this folder instead of the embedded copy (BALTO_WEB_DIR)")
	fs.IntVar(&c.workerSeconds, "worker-seconds", envInt("BALTO_WORKER_SECONDS", 0), "seconds between worker runs (default 60, 5 with --dev) (BALTO_WORKER_SECONDS)")
	if err := fs.Parse(args); err != nil {
		return c, nil, err
	}
	if c.workerSeconds <= 0 {
		c.workerSeconds = 60
		if c.dev {
			c.workerSeconds = 5
		}
	}
	if c.pepperFile == "" {
		c.pepperFile = filepath.Join(c.data, "pepper")
	}
	if c.baseURL == "" {
		c.baseURL = "http://" + c.addr
	}
	c.baseURL = strings.TrimRight(c.baseURL, "/")
	return c, fs.Args(), nil
}

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: balto serve|migrate|backup <file>|health|version [flags]")
		os.Exit(2)
	}
	command, args := os.Args[1], os.Args[2:]
	var err error
	switch command {
	case "version", "--version", "-v":
		fmt.Println(version)
		return
	case "serve":
		err = serve(args, logger)
	case "migrate":
		err = migrate(args)
	case "backup":
		err = backup(args)
	case "health":
		err = health(args)
	default:
		err = fmt.Errorf("unknown command %q: use serve, migrate, backup, health or version", command)
	}
	if err != nil {
		logger.Error(err.Error())
		os.Exit(1)
	}
}

func openDB(ctx context.Context, c config) (*sqlite.DB, error) {
	if err := os.MkdirAll(c.data, 0o700); err != nil {
		return nil, err
	}
	return sqlite.Open(ctx, filepath.Join(c.data, "balto.db"))
}

func migrate(args []string) error {
	c, _, err := flags("migrate", args)
	if err != nil {
		return err
	}
	db, err := openDB(context.Background(), c)
	if err != nil {
		return err
	}
	fmt.Println("Database ready:", filepath.Join(c.data, "balto.db"))
	return db.Close()
}

func backup(args []string) error {
	c, rest, err := flags("backup", args)
	if err != nil {
		return err
	}
	if len(rest) != 1 {
		return errors.New("usage: balto backup [flags] <file>")
	}
	if _, err := os.Stat(rest[0]); err == nil {
		return fmt.Errorf("%s exists; choose a new file", rest[0])
	}
	db, err := openDB(context.Background(), c)
	if err != nil {
		return err
	}
	defer db.Close()
	if err := db.Backup(context.Background(), rest[0]); err != nil {
		return err
	}
	fmt.Println("Backup written:", rest[0])
	return nil
}

// pepper reads the secret mixed into every stored hash, creating it on first start. It is kept
// outside the database file, so a stolen backup alone does not let anyone test guesses.
func pepper(path string) (string, error) {
	b, err := os.ReadFile(path)
	if err == nil {
		p := strings.TrimSpace(string(b))
		if len(p) < 32 {
			return "", fmt.Errorf("%s is too short to be a pepper", path)
		}
		return p, nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return "", err
	}
	p := platform.RandomToken(32)
	if err := os.WriteFile(path, []byte(p+"\n"), 0o600); err != nil {
		return "", err
	}
	return p, nil
}

func serve(args []string, logger *slog.Logger) error {
	c, _, err := flags("serve", args)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	db, err := openDB(ctx, c)
	if err != nil {
		return err
	}
	defer db.Close()
	secret, err := pepper(c.pepperFile)
	if err != nil {
		return err
	}

	wake := make(chan struct{}, 1)
	deps := &app.Deps{
		Store: db,
		Now:   time.Now,
		Config: app.Config{
			BaseURL:       c.baseURL,
			Pepper:        secret,
			Version:       version,
			DevMode:       c.dev,
			NetworkLimits: !c.dev,
			AllowCreate:   c.allowCreate,
		},
		Wake: func() {
			select {
			case wake <- struct{}{}:
			default:
			}
		},
	}

	holder := platform.RandomID()
	runWorker := func(ctx context.Context) (any, error) {
		ok, err := db.TakeLease(ctx, "worker", holder, time.Now(), 2*time.Minute)
		if err != nil || !ok {
			return app.WorkerResult{}, err
		}
		return app.RunWorker(ctx, deps)
	}

	handler := httpapi.New(deps, httpapi.Options{TrustProxy: c.trustProxy, Web: web.Handler(c.webDir), RunWorker: runWorker, Logger: logger})
	server := &http.Server{
		Addr:              c.addr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    64 << 10,
	}

	// The worker: every interval, and soon after an observation is stored.
	workerDone := make(chan struct{})
	go func() {
		defer close(workerDone)
		ticker := time.NewTicker(time.Duration(c.workerSeconds) * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			case <-wake:
			}
			if _, err := runWorker(ctx); err != nil && ctx.Err() == nil {
				logger.Error("worker", "error", err.Error())
			}
		}
	}()

	errs := make(chan error, 1)
	go func() {
		logger.Info("Balto is running", "address", c.baseURL, "listen", c.addr, "data", c.data, "version", version, "dev", c.dev)
		errs <- server.ListenAndServe()
	}()
	select {
	case err := <-errs:
		return err
	case <-ctx.Done():
	}
	logger.Info("stopping")
	shutdown, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	err = server.Shutdown(shutdown)
	<-workerDone
	return err
}

// health asks the running server for its health check: the container's HEALTHCHECK, since a
// scratch image has no curl.
func health(args []string) error {
	c, _, err := flags("health", args)
	if err != nil {
		return err
	}
	addr := c.addr
	if strings.HasPrefix(addr, ":") || strings.HasPrefix(addr, "0.0.0.0:") {
		addr = "127.0.0.1:" + addr[strings.LastIndex(addr, ":")+1:]
	}
	client := &http.Client{Timeout: 3 * time.Second}
	res, err := client.Get("http://" + addr + "/api/health")
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("health check answered %d", res.StatusCode)
	}
	return nil
}
