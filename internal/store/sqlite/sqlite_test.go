package sqlite

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"balto/internal/store"
)

type doc struct {
	ID     string   `json:"id"`
	TeamID string   `json:"teamId"`
	Name   string   `json:"name"`
	N      int      `json:"n"`
	Active bool     `json:"active"`
	At     *string  `json:"at"`
	Tags   []string `json:"tags"`
	Nested struct {
		Kind string `json:"kind"`
	} `json:"nested"`
	Optional *string `json:"optional,omitempty"`
}

func open(t *testing.T) *DB {
	t.Helper()
	db, err := Open(context.Background(), filepath.Join(t.TempDir(), "balto.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}

func ptr(s string) *string { return &s }

func TestStore(t *testing.T) {
	ctx := context.Background()

	t.Run("create, get, and create again is refused", func(t *testing.T) {
		db := open(t)
		if err := db.Create(ctx, "teams", "t1", doc{TeamID: "t1", Name: "Payments", Tags: []string{}}); err != nil {
			t.Fatal(err)
		}
		got, err := store.Get[doc](ctx, db, "teams", "t1")
		if err != nil || got == nil || got.Name != "Payments" || got.ID != "t1" {
			t.Fatalf("got %+v, %v", got, err)
		}
		if err := db.Create(ctx, "teams", "t1", doc{}); !errors.Is(err, store.ErrAlreadyExists) {
			t.Fatalf("want ErrAlreadyExists, got %v", err)
		}
		missing, err := store.Get[doc](ctx, db, "teams", "nope")
		if err != nil || missing != nil {
			t.Fatalf("want nil, got %+v %v", missing, err)
		}
	})

	t.Run("update merges top-level fields and refuses a missing document", func(t *testing.T) {
		db := open(t)
		db.Set(ctx, "m", "a", doc{Name: "Ana", N: 1, At: ptr("x")})
		if err := db.Update(ctx, "m", "a", map[string]any{"n": 2, "at": nil}); err != nil {
			t.Fatal(err)
		}
		got, _ := store.Get[doc](ctx, db, "m", "a")
		if got.Name != "Ana" || got.N != 2 || got.At != nil {
			t.Fatalf("got %+v", got)
		}
		if err := db.Update(ctx, "m", "zzz", map[string]any{"n": 1}); !errors.Is(err, store.ErrNotFound) {
			t.Fatalf("want ErrNotFound, got %v", err)
		}
	})

	t.Run("filters compare as JavaScript's === and ordering drops documents without the field", func(t *testing.T) {
		db := open(t)
		db.Set(ctx, "d", "1", doc{TeamID: "a", Name: "x", N: 3, Active: true, At: ptr("2026-11-23T09:00:00.000Z"), Tags: []string{"p1", "p2"}})
		db.Set(ctx, "d", "2", doc{TeamID: "a", Name: "y", N: 1, Active: false, At: nil, Tags: []string{"p2"}})
		db.Set(ctx, "d", "3", doc{TeamID: "b", Name: "3", N: 2, Active: true, At: ptr("2026-11-23T08:00:00.000Z"), Optional: ptr("o")})
		ids := func(filters []store.Filter, opts ...store.QueryOptions) string {
			rows, err := store.Query[doc](ctx, db, "d", filters, opts...)
			if err != nil {
				t.Fatal(err)
			}
			s := ""
			for _, r := range rows {
				s += r.ID
			}
			return s
		}
		cases := []struct {
			name    string
			filters []store.Filter
			opts    []store.QueryOptions
			want    string
		}{
			{"string ==", []store.Filter{store.F("teamId", store.Eq, "a")}, nil, "12"},
			{"number ==", []store.Filter{store.F("n", store.Eq, 3)}, nil, "1"},
			{"a string never equals a number", []store.Filter{store.F("name", store.Eq, 3)}, nil, ""},
			{"bool ==", []store.Filter{store.F("active", store.Eq, true)}, nil, "13"},
			{"null ==", []store.Filter{store.F("at", store.Eq, nil)}, nil, "2"},
			{"ISO <=", []store.Filter{store.F("at", store.Lte, "2026-11-23T08:30:00.000Z")}, nil, "3"},
			{"number >", []store.Filter{store.F("n", store.Gt, 1)}, nil, "13"},
			{"array-contains", []store.Filter{store.F("tags", store.ArrayContains, "p2")}, nil, "12"},
			{"two filters", []store.Filter{store.F("teamId", store.Eq, "a"), store.F("tags", store.ArrayContains, "p1")}, nil, "1"},
			{"nested field", []store.Filter{store.F("nested.kind", store.Eq, "")}, nil, "123"},
			{"order asc", nil, []store.QueryOptions{{OrderBy: "n"}}, "231"},
			{"order desc with limit", nil, []store.QueryOptions{{OrderBy: "n", Desc: true, Limit: 2}}, "13"},
			{"order drops missing field", nil, []store.QueryOptions{{OrderBy: "optional"}}, "3"},
		}
		for _, c := range cases {
			if got := ids(c.filters, c.opts...); got != c.want {
				t.Errorf("%s: got %q, want %q", c.name, got, c.want)
			}
		}
	})

	t.Run("a transaction applies all of its writes or none", func(t *testing.T) {
		db := open(t)
		db.Set(ctx, "d", "exists", doc{Name: "e"})
		err := db.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
			if err := tx.Create(ctx, "d", "new", doc{Name: "n"}); err != nil {
				return err
			}
			return tx.Create(ctx, "d", "exists", doc{})
		})
		if !errors.Is(err, store.ErrAlreadyExists) {
			t.Fatalf("want ErrAlreadyExists, got %v", err)
		}
		if got, _ := store.Get[doc](ctx, db, "d", "new"); got != nil {
			t.Fatal("the first write of a failed transaction was kept")
		}
	})

	t.Run("a write through the store inside a transaction fails instead of waiting for itself", func(t *testing.T) {
		db := open(t)
		err := db.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
			return db.Set(ctx, "d", "x", doc{})
		})
		if err == nil {
			t.Fatal("want an error")
		}
	})

	t.Run("observations and audit entries are append-only", func(t *testing.T) {
		db := open(t)
		for _, c := range []string{"rawEvents", "auditEntries"} {
			if err := db.Create(ctx, c, "e1", doc{Name: "seen"}); err != nil {
				t.Fatal(err)
			}
			if err := db.Set(ctx, c, "e1", doc{Name: "changed"}); !errors.Is(err, store.ErrAppendOnly) {
				t.Errorf("%s: set: want ErrAppendOnly, got %v", c, err)
			}
			if err := db.Update(ctx, c, "e1", map[string]any{"name": "changed"}); !errors.Is(err, store.ErrAppendOnly) {
				t.Errorf("%s: update: want ErrAppendOnly, got %v", c, err)
			}
			if err := db.Delete(ctx, c, "e1"); !errors.Is(err, store.ErrAppendOnly) {
				t.Errorf("%s: delete: want ErrAppendOnly, got %v", c, err)
			}
		}
	})

	t.Run("migrations apply twice without change", func(t *testing.T) {
		db := open(t)
		if err := db.Migrate(ctx); err != nil {
			t.Fatal(err)
		}
		var n int
		db.write.QueryRow(`SELECT count(*) FROM schema_migrations`).Scan(&n)
		if n != 1 {
			t.Fatalf("want 1 migration recorded, got %d", n)
		}
	})

	t.Run("concurrent writers serialise without SQLITE_BUSY", func(t *testing.T) {
		db := open(t)
		var wg sync.WaitGroup
		errs := make(chan error, 40)
		for i := range 40 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				errs <- db.InTx(ctx, func(ctx context.Context, tx store.Tx) error {
					return tx.Create(ctx, "d", fmt.Sprint(i), doc{N: i})
				})
			}()
		}
		wg.Wait()
		close(errs)
		for err := range errs {
			if err != nil {
				t.Fatal(err)
			}
		}
		rows, _ := store.Query[doc](ctx, db, "d", nil)
		if len(rows) != 40 {
			t.Fatalf("want 40, got %d", len(rows))
		}
	})

	t.Run("backup writes a copy that opens and reads", func(t *testing.T) {
		db := open(t)
		db.Set(ctx, "teams", "t1", doc{Name: "Payments"})
		path := filepath.Join(t.TempDir(), "backup.db")
		if err := db.Backup(ctx, path); err != nil {
			t.Fatal(err)
		}
		copy, err := Open(ctx, path)
		if err != nil {
			t.Fatal(err)
		}
		defer copy.Close()
		got, _ := store.Get[doc](ctx, copy, "teams", "t1")
		if got == nil || got.Name != "Payments" {
			t.Fatalf("got %+v", got)
		}
	})

	t.Run("one worker holds the lease until it expires", func(t *testing.T) {
		db := open(t)
		now := time.Date(2026, 11, 23, 9, 0, 0, 0, time.UTC)
		if ok, _ := db.TakeLease(ctx, "worker", "a", now, 2*time.Minute); !ok {
			t.Fatal("a should take the free lease")
		}
		if ok, _ := db.TakeLease(ctx, "worker", "b", now.Add(time.Minute), 2*time.Minute); ok {
			t.Fatal("b must not take a held lease")
		}
		if ok, _ := db.TakeLease(ctx, "worker", "a", now.Add(time.Minute), 2*time.Minute); !ok {
			t.Fatal("a renews its own lease")
		}
		if ok, _ := db.TakeLease(ctx, "worker", "b", now.Add(4*time.Minute), 2*time.Minute); !ok {
			t.Fatal("b takes an expired lease")
		}
	})
}
