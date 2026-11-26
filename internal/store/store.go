// Package store is the storage port the application layer depends on: a small document store
// with collections, filters and transactions. The application never sees SQL; internal/store/sqlite
// implements the port over one SQLite file (plan decision P1).
package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
)

// Op is a filter's comparison.
type Op string

const (
	Eq            Op = "=="
	Lt            Op = "<"
	Lte           Op = "<="
	Gt            Op = ">"
	Gte           Op = ">="
	ArrayContains Op = "array-contains"
)

// Filter compares one field of a document (a dotted path for nested fields) with a value:
// a string, a number, a bool or nil.
type Filter struct {
	Field string
	Op    Op
	Value any
}

// F builds a filter.
func F(field string, op Op, value any) Filter { return Filter{Field: field, Op: op, Value: value} }

// QueryOptions orders and limits a query. Ordering drops the documents that lack the field.
type QueryOptions struct {
	OrderBy string
	Desc    bool
	Limit   int
}

var (
	// ErrAlreadyExists is returned by Create when the document exists.
	ErrAlreadyExists = errors.New("store: document already exists")
	// ErrNotFound is returned by Update when the document does not exist.
	ErrNotFound = errors.New("store: document not found")
	// ErrAppendOnly is returned when a write would change or remove an append-only document.
	ErrAppendOnly = errors.New("store: append-only document")
)

// Row is one stored document.
type Row struct {
	ID   string
	Data json.RawMessage
}

// Reader reads documents.
type Reader interface {
	GetRaw(ctx context.Context, collection, id string) (json.RawMessage, bool, error)
	QueryRaw(ctx context.Context, collection string, filters []Filter, opts QueryOptions) ([]Row, error)
}

// Writer writes documents. doc is marshalled with encoding/json.
type Writer interface {
	// Create fails with ErrAlreadyExists when the document exists.
	Create(ctx context.Context, collection, id string, doc any) error
	Set(ctx context.Context, collection, id string, doc any) error
	// Update merges the patch's top-level keys into the document; ErrNotFound when it does not exist.
	Update(ctx context.Context, collection, id string, patch map[string]any) error
	Delete(ctx context.Context, collection, id string) error
}

// Tx is a transaction: every write in it happens, or none.
type Tx interface {
	Reader
	Writer
}

// Store is the whole port.
type Store interface {
	Reader
	Writer
	// InTx runs fn in one transaction. An error from fn rolls every write back. Inside fn, write
	// only through tx and use the ctx fn receives: a write through the Store fails there.
	InTx(ctx context.Context, fn func(ctx context.Context, tx Tx) error) error
}

// Get reads one document into a T, with its "id" field set. Nil when absent.
func Get[T any](ctx context.Context, r Reader, collection, id string) (*T, error) {
	raw, ok, err := r.GetRaw(ctx, collection, id)
	if err != nil || !ok {
		return nil, err
	}
	var v T
	if err := decode(raw, id, &v); err != nil {
		return nil, fmt.Errorf("store: %s/%s: %w", collection, id, err)
	}
	return &v, nil
}

// Query reads the documents that match every filter.
func Query[T any](ctx context.Context, r Reader, collection string, filters []Filter, opts ...QueryOptions) ([]T, error) {
	var o QueryOptions
	if len(opts) > 0 {
		o = opts[0]
	}
	rows, err := r.QueryRaw(ctx, collection, filters, o)
	if err != nil {
		return nil, err
	}
	out := make([]T, 0, len(rows))
	for _, row := range rows {
		var v T
		if err := decode(row.Data, row.ID, &v); err != nil {
			return nil, fmt.Errorf("store: %s/%s: %w", collection, row.ID, err)
		}
		out = append(out, v)
	}
	return out, nil
}

// decode unmarshals a document and sets its id, which is the key and wins over any stored "id".
func decode(raw json.RawMessage, id string, v any) error {
	if err := json.Unmarshal(raw, v); err != nil {
		return err
	}
	idJSON, _ := json.Marshal(map[string]string{"id": id})
	return json.Unmarshal(idJSON, v)
}
