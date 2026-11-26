package core

// Refused is a refusal the HTTP layer turns into an answer with the reason (legacy core/ports.ts).
type Refused struct {
	Status  int
	Code    string
	Message string
	// Field names the request field the refusal is about, when there is one.
	Field string
	// RetryAfterSeconds is sent as Retry-After when above zero.
	RetryAfterSeconds int
}

func (r *Refused) Error() string { return r.Code + ": " + r.Message }

// Refuse makes a refusal.
func Refuse(status int, code, message string) *Refused {
	return &Refused{Status: status, Code: code, Message: message}
}

// WithField names the field the refusal is about.
func (r *Refused) WithField(field string) *Refused {
	r.Field = field
	return r
}
