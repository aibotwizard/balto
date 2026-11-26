package contract

import (
	"errors"
	"regexp"
	"testing"

	"balto/internal/domain/core"
)

type objectAt struct {
	path   string
	schema *Schema
}

func objects(s *Schema, path string, found []objectAt) []objectAt {
	if s.Type == "object" || s.Properties != nil {
		found = append(found, objectAt{path, s})
	}
	for _, name := range s.PropertyOrder {
		found = objects(s.Properties[name], path+"."+name, found)
	}
	if s.Items != nil {
		found = objects(s.Items, path+"[]", found)
	}
	for _, part := range s.AllOf {
		found = objects(part, path, found)
	}
	return found
}

// Constitution article 12: the contract has no field for a diff, a description or a comment,
// and refuses unknown fields (legacy src/http/contract.test.ts).
func TestContract(t *testing.T) {
	var all []objectAt
	for _, name := range Names() {
		s, _ := Lookup(name)
		all = objects(s, name, all)
	}

	t.Run("every object schema is closed", func(t *testing.T) {
		if len(all) <= 40 {
			t.Fatalf("expected more than 40 object schemas, got %d", len(all))
		}
		for _, o := range all {
			if o.schema.AdditionalProperties == nil || *o.schema.AdditionalProperties {
				t.Errorf("%s: additionalProperties must be false", o.path)
			}
		}
	})

	t.Run("no schema has a field that could carry source code or free text from GitLab", func(t *testing.T) {
		forbidden := regexp.MustCompile(`(?i)^(diff|patch|description|body|content|contents|comment|comments|note|notes|text|source)$`)
		for _, o := range all {
			for name := range o.schema.Properties {
				if forbidden.MatchString(name) {
					t.Errorf("%s.%s is forbidden", o.path, name)
				}
			}
		}
	})

	t.Run("an observation carries AI findings as counts only", func(t *testing.T) {
		obs, _ := Lookup("MrObservation")
		findings := obs.Properties["aiFindings"]
		if findings == nil || len(findings.Properties) == 0 {
			t.Fatal("aiFindings has no properties")
		}
		for name, s := range findings.Properties {
			if s.Type != "integer" {
				t.Errorf("%s: want integer, got %s", name, s.Type)
			}
		}
	})
}

func TestParse(t *testing.T) {
	type tokenCreate struct {
		Name   string   `json:"name"`
		Rights []string `json:"rights"`
	}
	cases := []struct {
		name, body, code, field, message string
	}{
		{"unknown field", `{"name":"x","rights":["sync"],"diff":"+a"}`, "unknown_field", "diff", `The field "diff" is not part of the API. Balto accepts MR metadata only.`},
		{"missing required", `{"name":"x"}`, "invalid_request", "", "The request must have required property 'rights'."},
		{"too short", `{"name":"","rights":["sync"]}`, "invalid_request", "name", "name must NOT have fewer than 1 characters."},
		{"wrong enum", `{"name":"x","rights":["write"]}`, "invalid_request", "rights.0", "rights.0 must be equal to one of the allowed values."},
		{"duplicate items", `{"name":"x","rights":["sync","sync"]}`, "invalid_request", "rights", "rights must NOT have duplicate items (items ## 0 and 1 are identical)."},
		{"wrong type", `{"name":5,"rights":["sync"]}`, "invalid_request", "name", "name must be string."},
		{"not JSON", `{"name":`, "invalid_request", "", "The request could not be read."},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := Parse[tokenCreate]("TokenCreate", []byte(c.body))
			var r *core.Refused
			if !errors.As(err, &r) {
				t.Fatalf("want a refusal, got %v", err)
			}
			if r.Status != 400 || r.Code != c.code || r.Field != c.field || r.Message != c.message {
				t.Fatalf("got %d %q %q %q", r.Status, r.Code, r.Field, r.Message)
			}
		})
	}
	t.Run("a valid body decodes", func(t *testing.T) {
		got, err := Parse[tokenCreate]("TokenCreate", []byte(`{"name":"Chrome","rights":["sync","read"],"expiresInDays":30}`))
		if err != nil || got.Name != "Chrome" || len(got.Rights) != 2 {
			t.Fatalf("got %+v %v", got, err)
		}
	})
	t.Run("nullable and formats", func(t *testing.T) {
		if err := Validate("AddressesInput", map[string]any{"gitlabUrl": nil}); err != nil {
			t.Fatalf("null is allowed: %v", err)
		}
		if err := Validate("DeviceLink", map[string]any{"url": "u", "expiresAt": "2026-11-23T09:00:00.000Z"}); err != nil {
			t.Fatal(err)
		}
		if err := Validate("DeviceLink", map[string]any{"url": "u", "expiresAt": "yesterday"}); err == nil || err.Keyword != "format" {
			t.Fatalf("want a format error, got %v", err)
		}
	})
}
