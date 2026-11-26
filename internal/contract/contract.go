// Package contract validates JSON against the schemas of api/openapi.yaml, which
// scripts/generate-api.mjs copies to schemas.json next to this file. It is the one source of the
// closed schema: an unknown field is refused, so no diff, description or comment can be sent along
// by mistake (constitution article 12). Refusals read as the legacy backend's Ajv refusals did.
package contract

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"fmt"
	"math"
	"reflect"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"balto/internal/domain/core"
)

//go:embed schemas.json
var schemasJSON []byte

// Schema is the subset of JSON Schema (OpenAPI 3.0 flavour) the contract uses.
type Schema struct {
	Ref                  string             `json:"$ref"`
	Type                 string             `json:"type"`
	Nullable             bool               `json:"nullable"`
	Enum                 []any              `json:"enum"`
	Required             []string           `json:"required"`
	Properties           map[string]*Schema `json:"properties"`
	PropertyOrder        []string           `json:"-"`
	AdditionalProperties *bool              `json:"additionalProperties"`
	Items                *Schema            `json:"items"`
	AllOf                []*Schema          `json:"allOf"`
	MinLength            *int               `json:"minLength"`
	MaxLength            *int               `json:"maxLength"`
	Minimum              *float64           `json:"minimum"`
	Maximum              *float64           `json:"maximum"`
	MinItems             *int               `json:"minItems"`
	MaxItems             *int               `json:"maxItems"`
	UniqueItems          bool               `json:"uniqueItems"`
	Format               string             `json:"format"`
	Pattern              string             `json:"pattern"`
	pattern              *regexp.Regexp
}

var (
	loadOnce sync.Once
	schemas  map[string]*Schema
	loadErr  error
)

func load() {
	var doc struct {
		Components struct {
			Schemas map[string]json.RawMessage `json:"schemas"`
		} `json:"components"`
	}
	if loadErr = json.Unmarshal(schemasJSON, &doc); loadErr != nil {
		return
	}
	schemas = map[string]*Schema{}
	for name, raw := range doc.Components.Schemas {
		s, err := parseSchema(raw)
		if err != nil {
			loadErr = fmt.Errorf("contract: schema %s: %w", name, err)
			return
		}
		schemas[name] = s
	}
}

// parseSchema keeps the order of "properties" as written, so that the first error found is the
// one Ajv would report.
func parseSchema(raw json.RawMessage) (*Schema, error) {
	var s Schema
	if err := json.Unmarshal(raw, &s); err != nil {
		return nil, err
	}
	var fields struct {
		Properties json.RawMessage   `json:"properties"`
		Items      json.RawMessage   `json:"items"`
		AllOf      []json.RawMessage `json:"allOf"`
	}
	json.Unmarshal(raw, &fields)
	if len(fields.Properties) > 0 {
		order, err := keysInOrder(fields.Properties)
		if err != nil {
			return nil, err
		}
		s.PropertyOrder = order
		var props map[string]json.RawMessage
		json.Unmarshal(fields.Properties, &props)
		s.Properties = map[string]*Schema{}
		for k, v := range props {
			child, err := parseSchema(v)
			if err != nil {
				return nil, err
			}
			s.Properties[k] = child
		}
	}
	if len(fields.Items) > 0 {
		child, err := parseSchema(fields.Items)
		if err != nil {
			return nil, err
		}
		s.Items = child
	}
	s.AllOf = nil
	for _, part := range fields.AllOf {
		child, err := parseSchema(part)
		if err != nil {
			return nil, err
		}
		s.AllOf = append(s.AllOf, child)
	}
	if s.Pattern != "" {
		re, err := regexp.Compile(s.Pattern)
		if err != nil {
			return nil, err
		}
		s.pattern = re
	}
	return &s, nil
}

func keysInOrder(raw json.RawMessage) ([]string, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	if _, err := dec.Token(); err != nil {
		return nil, err
	}
	var keys []string
	for dec.More() {
		t, err := dec.Token()
		if err != nil {
			return nil, err
		}
		keys = append(keys, t.(string))
		var skip json.RawMessage
		if err := dec.Decode(&skip); err != nil {
			return nil, err
		}
	}
	return keys, nil
}

// Lookup returns the named schema of components.schemas.
func Lookup(name string) (*Schema, bool) {
	loadOnce.Do(load)
	if loadErr != nil {
		panic(loadErr)
	}
	s, ok := schemas[name]
	return s, ok
}

// Names lists every schema name.
func Names() []string {
	loadOnce.Do(load)
	out := make([]string, 0, len(schemas))
	for n := range schemas {
		out = append(out, n)
	}
	sort.Strings(out)
	return out
}

// Error is a validation failure: where it is (dotted path, empty for the whole value), the Ajv
// keyword that failed and its message.
type Error struct {
	Path    string
	Keyword string
	Message string
	// Unknown is the name of the field that is not part of the schema (keyword additionalProperties).
	Unknown string
}

func (e *Error) Error() string {
	where := e.Path
	if where == "" {
		where = "value"
	}
	if e.Keyword == "additionalProperties" {
		return fmt.Sprintf("%s has an unknown field %q", where, e.Unknown)
	}
	return where + " " + e.Message
}

// Decode reads JSON keeping numbers exact, as the validator needs them.
func Decode(body []byte) (any, error) {
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return nil, err
	}
	if dec.More() {
		return nil, fmt.Errorf("trailing data")
	}
	return v, nil
}

// Validate checks a decoded value (from Decode, or any JSON-shaped Go value) against the named schema.
func Validate(name string, value any) *Error {
	s, ok := Lookup(name)
	if !ok {
		panic("contract: no schema " + name)
	}
	return validate(s, value, "")
}

// ValidateSchema checks a value against a schema.
func ValidateSchema(s *Schema, value any) *Error { return validate(s, value, "") }

// Parse validates a request body against the named schema and decodes it into T. A refusal reads
// as the legacy parseBody's: unknown_field or invalid_request, status 400.
func Parse[T any](name string, body []byte) (T, error) {
	var out T
	if len(bytes.TrimSpace(body)) == 0 {
		body = []byte("{}")
	}
	value, err := Decode(body)
	if err != nil {
		return out, core.Refuse(400, "invalid_request", "The request could not be read.")
	}
	if verr := Validate(name, value); verr != nil {
		return out, Refusal(verr)
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return out, core.Refuse(400, "invalid_request", "The request could not be read.")
	}
	return out, nil
}

// Refusal turns a validation error into the API's refusal.
func Refusal(e *Error) *core.Refused {
	if e.Keyword == "additionalProperties" {
		field := e.Unknown
		if e.Path != "" {
			field = e.Path + "." + e.Unknown
		}
		r := core.Refuse(400, "unknown_field", fmt.Sprintf("The field %q is not part of the API. Balto accepts MR metadata only.", field))
		r.Field = field
		return r
	}
	where := e.Path
	if where == "" {
		where = "The request"
	}
	r := core.Refuse(400, "invalid_request", where+" "+e.Message+".")
	r.Field = e.Path
	return r
}

func join(path, key string) string {
	if path == "" {
		return key
	}
	return path + "." + key
}

func resolve(s *Schema) *Schema {
	for s.Ref != "" {
		name := strings.TrimPrefix(s.Ref, "#/components/schemas/")
		target, ok := Lookup(name)
		if !ok {
			panic("contract: unknown $ref " + s.Ref)
		}
		if s.Nullable && !target.Nullable {
			copy := *target
			copy.Nullable = true
			return &copy
		}
		s = target
	}
	return s
}

func typeOf(v any) string {
	switch x := v.(type) {
	case nil:
		return "null"
	case bool:
		return "boolean"
	case string:
		return "string"
	case json.Number:
		if _, err := x.Int64(); err == nil {
			return "integer"
		}
		f, _ := x.Float64()
		if f == math.Trunc(f) {
			return "integer"
		}
		return "number"
	case float64:
		if x == math.Trunc(x) {
			return "integer"
		}
		return "number"
	case int, int64, int32:
		return "integer"
	case []any:
		return "array"
	case map[string]any:
		return "object"
	}
	return "unknown"
}

func toFloat(v any) float64 {
	switch x := v.(type) {
	case json.Number:
		f, _ := x.Float64()
		return f
	case float64:
		return x
	case int:
		return float64(x)
	case int64:
		return float64(x)
	}
	return 0
}

func validate(s *Schema, v any, path string) *Error {
	s = resolve(s)
	if v == nil && s.Nullable {
		return nil
	}
	for _, part := range s.AllOf {
		if v == nil && s.Nullable {
			continue
		}
		if err := validate(part, v, path); err != nil {
			return err
		}
	}
	actual := typeOf(v)
	if s.Type != "" {
		ok := actual == s.Type || (s.Type == "number" && actual == "integer")
		if !ok {
			want := s.Type
			if s.Nullable {
				want += ",null"
			}
			return &Error{Path: path, Keyword: "type", Message: "must be " + want}
		}
	}
	if s.Enum != nil {
		found := false
		for _, e := range s.Enum {
			if equalJSON(e, v) {
				found = true
				break
			}
		}
		if !found {
			return &Error{Path: path, Keyword: "enum", Message: "must be equal to one of the allowed values"}
		}
	}
	switch x := v.(type) {
	case string:
		n := len([]rune(x))
		if s.MaxLength != nil && n > *s.MaxLength {
			return &Error{Path: path, Keyword: "maxLength", Message: fmt.Sprintf("must NOT have more than %d characters", *s.MaxLength)}
		}
		if s.MinLength != nil && n < *s.MinLength {
			return &Error{Path: path, Keyword: "minLength", Message: fmt.Sprintf("must NOT have fewer than %d characters", *s.MinLength)}
		}
		if s.pattern != nil && !s.pattern.MatchString(x) {
			return &Error{Path: path, Keyword: "pattern", Message: fmt.Sprintf("must match pattern %q", s.Pattern)}
		}
		if s.Format != "" && !validFormat(s.Format, x) {
			return &Error{Path: path, Keyword: "format", Message: fmt.Sprintf("must match format %q", s.Format)}
		}
	case json.Number, float64, int, int64:
		f := toFloat(x)
		if s.Maximum != nil && f > *s.Maximum {
			return &Error{Path: path, Keyword: "maximum", Message: "must be <= " + num(*s.Maximum)}
		}
		if s.Minimum != nil && f < *s.Minimum {
			return &Error{Path: path, Keyword: "minimum", Message: "must be >= " + num(*s.Minimum)}
		}
	case []any:
		if s.MaxItems != nil && len(x) > *s.MaxItems {
			return &Error{Path: path, Keyword: "maxItems", Message: fmt.Sprintf("must NOT have more than %d items", *s.MaxItems)}
		}
		if s.MinItems != nil && len(x) < *s.MinItems {
			return &Error{Path: path, Keyword: "minItems", Message: fmt.Sprintf("must NOT have fewer than %d items", *s.MinItems)}
		}
		if s.UniqueItems {
			for i := len(x) - 1; i >= 0; i-- {
				for j := i - 1; j >= 0; j-- {
					if equalJSON(x[i], x[j]) {
						return &Error{Path: path, Keyword: "uniqueItems", Message: fmt.Sprintf("must NOT have duplicate items (items ## %d and %d are identical)", j, i)}
					}
				}
			}
		}
		if s.Items != nil {
			for i, item := range x {
				if err := validate(s.Items, item, join(path, fmt.Sprint(i))); err != nil {
					return err
				}
			}
		}
	case map[string]any:
		for _, req := range s.Required {
			if _, ok := x[req]; !ok {
				return &Error{Path: path, Keyword: "required", Message: fmt.Sprintf("must have required property '%s'", req)}
			}
		}
		if s.AdditionalProperties != nil && !*s.AdditionalProperties {
			keys := make([]string, 0, len(x))
			for k := range x {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			for _, k := range keys {
				if _, ok := s.Properties[k]; !ok {
					return &Error{Path: path, Keyword: "additionalProperties", Message: "must NOT have additional properties", Unknown: k}
				}
			}
		}
		for _, k := range s.PropertyOrder {
			value, ok := x[k]
			if !ok {
				continue
			}
			if err := validate(s.Properties[k], value, join(path, k)); err != nil {
				return err
			}
		}
	}
	return nil
}

func num(f float64) string {
	if f == math.Trunc(f) {
		return fmt.Sprintf("%d", int64(f))
	}
	return fmt.Sprint(f)
}

var dateTime = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:?\d{2})$`)

func validFormat(format, s string) bool {
	switch format {
	case "date-time":
		if !dateTime.MatchString(s) {
			return false
		}
		normal := strings.Replace(strings.ToUpper(s), " ", "T", 1)
		_, err := time.Parse(time.RFC3339Nano, normal)
		if err != nil {
			// +0100 without a colon
			_, err = time.Parse("2006-01-02T15:04:05.999999999Z0700", normal)
		}
		return err == nil
	case "date":
		_, err := time.Parse("2006-01-02", s)
		return err == nil && len(s) == 10
	}
	return true
}

func equalJSON(a, b any) bool {
	na, aNum := numeric(a)
	nb, bNum := numeric(b)
	if aNum && bNum {
		return na == nb
	}
	if aNum != bNum {
		return false
	}
	return reflect.DeepEqual(normalize(a), normalize(b))
}

func numeric(v any) (float64, bool) {
	switch v.(type) {
	case json.Number, float64, int, int64:
		return toFloat(v), true
	}
	return 0, false
}

func normalize(v any) any {
	switch x := v.(type) {
	case []any:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = normalize(e)
		}
		return out
	case map[string]any:
		out := map[string]any{}
		for k, e := range x {
			out[k] = normalize(e)
		}
		return out
	case json.Number:
		return toFloat(x)
	}
	return v
}
