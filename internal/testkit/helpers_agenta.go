package testkit

// Helpers for the access, team and intake use-case tests (wave 2, agent A).

import (
	"context"
	"database/sql"
	"encoding/json"
	"path/filepath"
	"strings"

	"balto/internal/store"
)

// Dump is every stored document as text, read from a backup of the SQLite file's docs table:
// collection, id and JSON of each row. A test searches it for a secret that must not be there.
func (h *Harness) Dump() string {
	h.t.Helper()
	path := filepath.Join(h.t.TempDir(), "dump.db")
	if err := h.DB.Backup(context.Background(), path); err != nil {
		h.t.Fatalf("backup: %v", err)
	}
	db, err := sql.Open("sqlite", "file:"+path)
	if err != nil {
		h.t.Fatalf("open backup: %v", err)
	}
	defer db.Close()
	rows, err := db.Query(`SELECT collection, id, data FROM docs`)
	if err != nil {
		h.t.Fatalf("read docs: %v", err)
	}
	defer rows.Close()
	var b strings.Builder
	for rows.Next() {
		var collection, id, data string
		if err := rows.Scan(&collection, &id, &data); err != nil {
			h.t.Fatalf("scan: %v", err)
		}
		b.WriteString(collection + "/" + id + " " + data + "\n")
	}
	if b.Len() == 0 {
		h.t.Fatal("dump: the docs table is empty")
	}
	return b.String()
}

// Docs reads the documents of a collection that match the filters, as decoded JSON with their id.
func (h *Harness) Docs(collection string, filters ...store.Filter) []map[string]any {
	h.t.Helper()
	rows, err := h.DB.QueryRaw(context.Background(), collection, filters, store.QueryOptions{})
	if err != nil {
		h.t.Fatalf("query %s: %v", collection, err)
	}
	out := []map[string]any{}
	for _, row := range rows {
		var doc map[string]any
		if err := json.Unmarshal(row.Data, &doc); err != nil {
			h.t.Fatalf("decode %s/%s: %v", collection, row.ID, err)
		}
		doc["id"] = row.ID
		out = append(out, doc)
	}
	return out
}

// Update changes a stored document directly, for a test that sets up what has no endpoint.
func (h *Harness) Update(collection, id string, patch map[string]any) {
	h.t.Helper()
	if err := h.DB.Update(context.Background(), collection, id, patch); err != nil {
		h.t.Fatalf("update %s/%s: %v", collection, id, err)
	}
}
