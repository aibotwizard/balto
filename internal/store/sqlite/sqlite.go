// Package sqlite implements the store port over one SQLite file in WAL mode: one writer
// connection, a pool of readers, migrations embedded in the binary (ROADMAP section 3.3).
package sqlite

import (
	"context"
	"database/sql"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"balto/internal/store"

	_ "modernc.org/sqlite" // the driver: pure Go, no cgo
)

//go:embed migrations/*.sql
var migrations embed.FS

// DB is the store over one SQLite file.
type DB struct {
	write *sql.DB
	read  *sql.DB
	path  string
}

var _ store.Store = (*DB)(nil)

func dsn(path string, readOnly bool) string {
	q := url.Values{}
	q.Add("_pragma", "busy_timeout(10000)")
	q.Add("_pragma", "journal_mode(WAL)")
	q.Add("_pragma", "foreign_keys(ON)")
	q.Add("_pragma", "synchronous(NORMAL)")
	q.Add("_txlock", "immediate")
	if readOnly {
		q.Add("_pragma", "query_only(1)")
	}
	return "file:" + path + "?" + q.Encode()
}

// Open opens (and creates) the database file and applies the migrations.
func Open(ctx context.Context, path string) (*DB, error) {
	write, err := sql.Open("sqlite", dsn(path, false))
	if err != nil {
		return nil, err
	}
	write.SetMaxOpenConns(1)
	write.SetConnMaxIdleTime(0)
	if err := write.PingContext(ctx); err != nil {
		write.Close()
		return nil, fmt.Errorf("sqlite: open %s: %w", path, err)
	}
	db := &DB{write: write, path: path}
	if err := db.Migrate(ctx); err != nil {
		write.Close()
		return nil, err
	}
	read, err := sql.Open("sqlite", dsn(path, true))
	if err != nil {
		write.Close()
		return nil, err
	}
	read.SetMaxOpenConns(4)
	db.read = read
	return db, nil
}

// Close closes both pools.
func (db *DB) Close() error {
	return errors.Join(db.read.Close(), db.write.Close())
}

// Migrate applies the embedded migrations that have not run yet, each in its own transaction.
func (db *DB) Migrate(ctx context.Context) error {
	if _, err := db.write.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL) STRICT`); err != nil {
		return fmt.Errorf("sqlite: migrations table: %w", err)
	}
	names, err := fs.Glob(migrations, "migrations/*.sql")
	if err != nil {
		return err
	}
	sort.Strings(names)
	for _, name := range names {
		base := strings.TrimPrefix(name, "migrations/")
		version, err := strconv.Atoi(strings.SplitN(base, "_", 2)[0])
		if err != nil {
			return fmt.Errorf("sqlite: migration %s has no number", base)
		}
		var applied int
		if err := db.write.QueryRowContext(ctx, `SELECT count(*) FROM schema_migrations WHERE version = ?`, version).Scan(&applied); err != nil {
			return err
		}
		if applied > 0 {
			continue
		}
		body, err := migrations.ReadFile(name)
		if err != nil {
			return err
		}
		tx, err := db.write.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, string(body)); err != nil {
			tx.Rollback()
			return fmt.Errorf("sqlite: migration %s: %w", base, err)
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, version, time.Now().UnixMilli()); err != nil {
			tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return nil
}

// Backup writes a consistent copy of the database to path, safe while the server runs.
func (db *DB) Backup(ctx context.Context, path string) error {
	_, err := db.write.ExecContext(ctx, `VACUUM INTO ?`, path)
	return err
}

// TakeLease takes or renews the named lease for holder until now+ttl. False when another
// holder has it and it has not expired.
func (db *DB) TakeLease(ctx context.Context, name, holder string, now time.Time, ttl time.Duration) (bool, error) {
	res, err := db.write.ExecContext(ctx, `
		INSERT INTO worker_lease (name, holder, expires_at) VALUES (?, ?, ?)
		ON CONFLICT (name) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at
		WHERE worker_lease.holder = excluded.holder OR worker_lease.expires_at <= ?`,
		name, holder, now.Add(ttl).UnixMilli(), now.UnixMilli())
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

// ---------------------------------------------------------------- the port

type execer interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

type inTxKey struct{}

// writer guards against a write through the store while a transaction holds the one writer
// connection: it would wait for itself forever.
func (db *DB) writer(ctx context.Context) (execer, error) {
	if ctx.Value(inTxKey{}) != nil {
		return nil, errors.New("sqlite: a write outside the transaction was attempted inside InTx; use the transaction")
	}
	return db.write, nil
}

func (db *DB) GetRaw(ctx context.Context, collection, id string) (json.RawMessage, bool, error) {
	return getRaw(ctx, db.read, collection, id)
}

func (db *DB) QueryRaw(ctx context.Context, collection string, filters []store.Filter, opts store.QueryOptions) ([]store.Row, error) {
	return queryRaw(ctx, db.read, collection, filters, opts)
}

func (db *DB) Create(ctx context.Context, collection, id string, doc any) error {
	w, err := db.writer(ctx)
	if err != nil {
		return err
	}
	return create(ctx, w, collection, id, doc)
}

func (db *DB) Set(ctx context.Context, collection, id string, doc any) error {
	w, err := db.writer(ctx)
	if err != nil {
		return err
	}
	return set(ctx, w, collection, id, doc)
}

func (db *DB) Update(ctx context.Context, collection, id string, patch map[string]any) error {
	if _, err := db.writer(ctx); err != nil {
		return err
	}
	// Read and write in one transaction, so that no other write lands in between.
	return db.InTx(ctx, func(ctx context.Context, tx store.Tx) error { return tx.Update(ctx, collection, id, patch) })
}

func (db *DB) Delete(ctx context.Context, collection, id string) error {
	w, err := db.writer(ctx)
	if err != nil {
		return err
	}
	return del(ctx, w, collection, id)
}

// InTx runs fn in one immediate transaction on the writer connection.
func (db *DB) InTx(ctx context.Context, fn func(ctx context.Context, tx store.Tx) error) error {
	if ctx.Value(inTxKey{}) != nil {
		return errors.New("sqlite: nested InTx")
	}
	sqlTx, err := db.write.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	t := &tx{tx: sqlTx}
	if err := fn(context.WithValue(ctx, inTxKey{}, true), t); err != nil {
		sqlTx.Rollback()
		return err
	}
	return sqlTx.Commit()
}

type tx struct{ tx *sql.Tx }

func (t *tx) GetRaw(ctx context.Context, collection, id string) (json.RawMessage, bool, error) {
	return getRaw(ctx, t.tx, collection, id)
}

func (t *tx) QueryRaw(ctx context.Context, collection string, filters []store.Filter, opts store.QueryOptions) ([]store.Row, error) {
	return queryRaw(ctx, t.tx, collection, filters, opts)
}

func (t *tx) Create(ctx context.Context, collection, id string, doc any) error {
	return create(ctx, t.tx, collection, id, doc)
}

func (t *tx) Set(ctx context.Context, collection, id string, doc any) error {
	return set(ctx, t.tx, collection, id, doc)
}

func (t *tx) Delete(ctx context.Context, collection, id string) error {
	return del(ctx, t.tx, collection, id)
}

func (t *tx) Update(ctx context.Context, collection, id string, patch map[string]any) error {
	raw, ok, err := getRaw(ctx, t.tx, collection, id)
	if err != nil {
		return err
	}
	if !ok {
		return fmt.Errorf("%w: %s/%s", store.ErrNotFound, collection, id)
	}
	var doc map[string]json.RawMessage
	if err := json.Unmarshal(raw, &doc); err != nil {
		return err
	}
	for key, value := range patch {
		encoded, err := json.Marshal(value)
		if err != nil {
			return fmt.Errorf("sqlite: update %s/%s field %s: %w", collection, id, key, err)
		}
		doc[key] = encoded
	}
	return set(ctx, t.tx, collection, id, doc)
}

// ---------------------------------------------------------------- SQL

func getRaw(ctx context.Context, q execer, collection, id string) (json.RawMessage, bool, error) {
	var data string
	err := q.QueryRowContext(ctx, `SELECT data FROM docs WHERE collection = ? AND id = ?`, collection, id).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	return json.RawMessage(data), true, nil
}

func encode(doc any) (string, error) {
	b, err := json.Marshal(doc)
	if err != nil {
		return "", err
	}
	if len(b) == 0 || b[0] != '{' {
		return "", fmt.Errorf("sqlite: a document must be a JSON object, got %.20s", b)
	}
	return string(b), nil
}

func create(ctx context.Context, q execer, collection, id string, doc any) error {
	data, err := encode(doc)
	if err != nil {
		return err
	}
	res, err := q.ExecContext(ctx, `INSERT INTO docs (collection, id, data) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`, collection, id, data)
	if err != nil {
		return mapErr(err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return fmt.Errorf("%w: %s/%s", store.ErrAlreadyExists, collection, id)
	}
	return nil
}

func set(ctx context.Context, q execer, collection, id string, doc any) error {
	data, err := encode(doc)
	if err != nil {
		return err
	}
	_, err = q.ExecContext(ctx, `INSERT INTO docs (collection, id, data) VALUES (?, ?, ?)
		ON CONFLICT (collection, id) DO UPDATE SET data = excluded.data`, collection, id, data)
	return mapErr(err)
}

func del(ctx context.Context, q execer, collection, id string) error {
	_, err := q.ExecContext(ctx, `DELETE FROM docs WHERE collection = ? AND id = ?`, collection, id)
	return mapErr(err)
}

func mapErr(err error) error {
	if err != nil && strings.Contains(err.Error(), "append-only document") {
		return fmt.Errorf("%w: %v", store.ErrAppendOnly, err)
	}
	return err
}

// jsonPath turns "a.b" into "$.a.b", quoting each key so no field name can change the query.
func jsonPath(field string) string {
	var b strings.Builder
	b.WriteString("$")
	for _, part := range strings.Split(field, ".") {
		b.WriteString(`."`)
		b.WriteString(strings.ReplaceAll(part, `"`, `""`))
		b.WriteString(`"`)
	}
	return b.String()
}

// condition is the SQL for one filter. Types are checked as JavaScript's === would: a string
// never equals a number, and array-contains needs an array.
func condition(f store.Filter) (string, []any, error) {
	path := jsonPath(f.Field)
	if f.Op == store.ArrayContains {
		return `(json_type(data, ?) = 'array' AND EXISTS (SELECT 1 FROM json_each(data, ?) WHERE json_each.value = ? AND json_each.type = ?))`,
			[]any{path, path, sqlValue(f.Value), jsonType(f.Value)}, nil
	}
	var op string
	switch f.Op {
	case store.Eq:
		op = "="
	case store.Lt, store.Lte, store.Gt, store.Gte:
		op = string(f.Op)
	default:
		return "", nil, fmt.Errorf("sqlite: unknown filter op %q", f.Op)
	}
	switch v := f.Value.(type) {
	case nil:
		if f.Op != store.Eq {
			return "0", nil, nil // a comparison with null matches nothing
		}
		return `json_type(data, ?) = 'null'`, []any{path}, nil
	case bool:
		if f.Op != store.Eq {
			return "", nil, fmt.Errorf("sqlite: only == compares booleans")
		}
		t := "false"
		if v {
			t = "true"
		}
		return `json_type(data, ?) = ?`, []any{path, t}, nil
	case string:
		return `(json_type(data, ?) = 'text' AND json_extract(data, ?) ` + op + ` ?)`, []any{path, path, v}, nil
	default:
		n, ok := number(v)
		if !ok {
			return "", nil, fmt.Errorf("sqlite: cannot filter by a %T", v)
		}
		return `(json_type(data, ?) IN ('integer', 'real') AND json_extract(data, ?) ` + op + ` ?)`, []any{path, path, n}, nil
	}
}

func number(v any) (any, bool) {
	switch n := v.(type) {
	case int:
		return int64(n), true
	case int32:
		return int64(n), true
	case int64:
		return n, true
	case float64:
		return n, true
	case float32:
		return float64(n), true
	}
	return nil, false
}

func sqlValue(v any) any {
	switch x := v.(type) {
	case bool:
		if x {
			return 1
		}
		return 0
	case nil, string:
		return x
	}
	if n, ok := number(v); ok {
		return n
	}
	return v
}

func jsonType(v any) string {
	switch x := v.(type) {
	case nil:
		return "null"
	case bool:
		if x {
			return "true"
		}
		return "false"
	case string:
		return "text"
	case float64, float32:
		return "real"
	}
	return "integer"
}

func queryRaw(ctx context.Context, q execer, collection string, filters []store.Filter, opts store.QueryOptions) ([]store.Row, error) {
	var where []string
	args := []any{collection}
	for _, f := range filters {
		cond, a, err := condition(f)
		if err != nil {
			return nil, err
		}
		where = append(where, cond)
		args = append(args, a...)
	}
	query := `SELECT id, data FROM docs WHERE collection = ?`
	for _, w := range where {
		query += " AND " + w
	}
	if opts.OrderBy != "" {
		path := jsonPath(opts.OrderBy)
		query += ` AND json_type(data, ?) IS NOT NULL ORDER BY json_extract(data, ?)`
		args = append(args, path, path)
		if opts.Desc {
			query += " DESC"
		}
		query += ", rowid"
	} else {
		query += " ORDER BY rowid"
	}
	if opts.Limit > 0 {
		query += " LIMIT ?"
		args = append(args, opts.Limit)
	}
	rows, err := q.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []store.Row
	for rows.Next() {
		var id, data string
		if err := rows.Scan(&id, &data); err != nil {
			return nil, err
		}
		out = append(out, store.Row{ID: id, Data: json.RawMessage(data)})
	}
	return out, rows.Err()
}
