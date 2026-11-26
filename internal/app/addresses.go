package app

// Base addresses of the team's self-hosted GitLab and Jira (UC-01, C4 section 4). Pure.
// Legacy core/teams/addresses.ts.

import (
	"net"
	"net/url"
	"regexp"
	"strings"
)

// AddressError is why a typed address is not a base address: malformed, no_scheme or has_page_path.
type AddressError string

const (
	AddressMalformed   AddressError = "malformed"
	AddressNoScheme    AddressError = "no_scheme"
	AddressHasPagePath AddressError = "has_page_path"
)

// First path segments that belong to a page of GitLab or Jira, not to an installation's sub-path.
var pageSegments = map[string]bool{
	"dashboard": true, "users": true, "explore": true, "projects": true, "groups": true, "admin": true, "help": true, "search": true, "profile": true,
	"browse": true, "secure": true, "issues": true, "login": true, "login.jsp": true, "plugins": true, "rest": true, "api": true, "-": true,
}

var (
	schemePrefix   = regexp.MustCompile(`(?i)^[a-z][a-z0-9+.-]*://`)
	fileExtension  = regexp.MustCompile(`(?i)\.[a-z]{2,5}$`)
	projectPathRe  = regexp.MustCompile(`^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)+$`)
	queryOrHash    = regexp.MustCompile(`[?#]`)
	trailingSlash  = regexp.MustCompile(`/+$`)
	edgeSlashes    = regexp.MustCompile(`^/+|/+$`)
	leadingSlashes = regexp.MustCompile(`^/+`)
)

// NormaliseBaseAddress gives one normal form, so that two spellings of one address compare equal:
// scheme, host, optional port, optional sub-path; no trailing slash, no page path.
func NormaliseBaseAddress(input string) (string, AddressError) {
	text := strings.TrimSpace(input)
	if text == "" {
		return "", AddressMalformed
	}
	if !schemePrefix.MatchString(text) {
		return "", AddressNoScheme
	}
	u, err := url.Parse(text)
	if err != nil {
		return "", AddressMalformed
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "https" && scheme != "http" {
		return "", AddressMalformed
	}
	if u.User != nil || u.Hostname() == "" {
		return "", AddressMalformed
	}
	if u.RawQuery != "" || u.Fragment != "" {
		return "", AddressHasPagePath
	}
	var segments []string
	for _, s := range strings.Split(u.EscapedPath(), "/") {
		if s != "" {
			segments = append(segments, s)
		}
	}
	looksLikeAPage := len(segments) > 2
	for _, s := range segments {
		if pageSegments[strings.ToLower(s)] {
			looksLikeAPage = true
		}
	}
	if len(segments) > 0 && fileExtension.MatchString(segments[len(segments)-1]) {
		looksLikeAPage = true
	}
	if looksLikeAPage {
		return "", AddressHasPagePath
	}
	// As the WHATWG URL parser: the host lower-cased, a default port dropped.
	host := strings.ToLower(u.Hostname())
	if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	if port := u.Port(); port != "" && !(scheme == "https" && port == "443") && !(scheme == "http" && port == "80") {
		host = net.JoinHostPort(strings.Trim(host, "[]"), port)
	}
	path := ""
	if len(segments) > 0 {
		path = "/" + strings.Join(segments, "/")
	}
	return scheme + "://" + host + path, ""
}

// IsUnprotected is true for an http:// address.
func IsUnprotected(address string) bool { return strings.HasPrefix(address, "http://") }

// IsUnder is true when the link lies under the base address: same origin, and the path at or below the sub-path.
func IsUnder(base, link string) bool { return link == base || strings.HasPrefix(link, base+"/") }

// ProjectPathFromURL is the project path out of a pasted GitLab address, for example "payments/api". "" when none.
func ProjectPathFromURL(base, link string) string {
	link = strings.TrimSpace(link)
	if !IsUnder(base, link) || len(link) < len(base)+1 {
		return ""
	}
	rest := queryOrHash.Split(link[len(base)+1:], 2)[0]
	path := strings.SplitN(rest, "/-/", 2)[0]
	path = trailingSlash.ReplaceAllString(path, "")
	return NormaliseProjectPath(path)
}

// NormaliseProjectPath is "group/project" without slashes at either end; "" when it is not a project path.
func NormaliseProjectPath(input string) string {
	path := edgeSlashes.ReplaceAllString(strings.TrimSpace(input), "")
	if projectPathRe.MatchString(path) {
		return path
	}
	return ""
}
