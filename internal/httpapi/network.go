package httpapi

import (
	"net"
	"net/http"
	"strings"
)

// NetworkOf is the client's network address. Behind a reverse proxy (trustProxy) it is the last
// entry of X-Forwarded-For, which the proxy adds; the entries before it are the client's own word
// and are never used. An IPv6 address counts by its /64, the block one connection is usually given.
func NetworkOf(r *http.Request, trustProxy bool) string {
	address := ""
	if trustProxy {
		if fwd := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); fwd != "" {
			parts := strings.Split(fwd, ",")
			address = strings.TrimSpace(parts[len(parts)-1])
		}
	}
	if address == "" {
		host, _, err := net.SplitHostPort(r.RemoteAddr)
		if err != nil {
			host = r.RemoteAddr
		}
		address = host
	}
	address = strings.TrimPrefix(strings.ToLower(address), "::ffff:")
	ip := net.ParseIP(address)
	if ip == nil {
		if address == "" {
			return "unknown"
		}
		return address
	}
	if ip.To4() != nil {
		return ip.To4().String()
	}
	return ip.Mask(net.CIDRMask(64, 128)).String() + "/64"
}
