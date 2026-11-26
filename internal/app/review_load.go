package app

// The assignments of MRs to reviewers (C4, REVIEWER_ASSIGNMENT) and the load counted from them.
// Reviews assigned are counted, never reviews finished: a fast reviewer is not given more work
// for being fast (UC-05 notes). Each assignment is also written to the audit log with its cause.
// Legacy core/roster/review_load.ts.

import (
	"context"

	"balto/internal/domain/core"
	"balto/internal/domain/timeline"
	"balto/internal/platform"
	"balto/internal/store"
)

// LoadWindowDays: the load of the last five working days never reaches further back than this.
const LoadWindowDays = 14

// NewAssignment is one assignment to record.
type NewAssignment struct {
	TeamID         string
	ProjectID      string
	MergeRequestID string
	MemberID       string
	Route          core.ReviewerRoute
	Cause          core.AssignmentCause
	AssignedAt     string
	// The load the pick was made on. Nil when a person chose.
	AssignedToday               *int
	AssignedLastFiveWorkingDays *int
}

// AssignmentID is one assignment per MR and person: naming the same person again is the same assignment.
func AssignmentID(mergeRequestID, memberID string) string { return mergeRequestID + ":" + memberID }

// AssignmentDocuments are the documents one assignment writes: the assignment itself and its audit entry.
type AssignmentDocuments struct {
	ID         string
	Assignment core.ReviewerAssignmentDoc
	AuditID    string
	Audit      core.AuditDoc
}

// AssignmentDocs builds the documents of one assignment.
func AssignmentDocs(input NewAssignment, recordedAt string) AssignmentDocuments {
	detail := map[string]any{"memberId": input.MemberID, "route": input.Route}
	if input.AssignedToday != nil {
		detail["assignedToday"] = *input.AssignedToday
	}
	if input.AssignedLastFiveWorkingDays != nil {
		detail["assignedLastFiveWorkingDays"] = *input.AssignedLastFiveWorkingDays
	}
	return AssignmentDocuments{
		ID: AssignmentID(input.MergeRequestID, input.MemberID),
		Assignment: core.ReviewerAssignmentDoc{
			TeamID: input.TeamID, ProjectID: input.ProjectID, MergeRequestID: input.MergeRequestID, MemberID: input.MemberID,
			Route: input.Route, Cause: input.Cause, AssignedAt: input.AssignedAt,
		},
		AuditID: platform.RandomID(),
		Audit:   core.AuditDoc{TeamID: input.TeamID, Target: "mr:" + input.MergeRequestID, Action: "reviewer_named", Cause: string(input.Cause), Detail: detail, At: recordedAt},
	}
}

// LastAssigned is the later of the two: when a review was last assigned to the member.
func LastAssigned(member *core.MemberDoc, assignedAt string) string {
	if before := member.LastReviewAssignedAt; before != nil && *before > assignedAt {
		return *before
	}
	return assignedAt
}

// AssignmentsSince are the team's assignments since a moment, for the counts of today and of the last five working days.
func AssignmentsSince(ctx context.Context, d *Deps, teamID, since string) ([]core.ReviewerAssignmentDoc, error) {
	return store.Query[core.ReviewerAssignmentDoc](ctx, d.Store, core.CReviewerAssignments, []store.Filter{store.F("teamId", store.Eq, teamID), store.F("assignedAt", store.Gte, since)})
}

// IsOpenReviewOf is true when the member is a named reviewer of an MR that waits for review or is back with its author.
func IsOpenReviewOf(mr *core.MergeRequestDoc, memberID string) bool {
	if !mr.Open || mr.State == nil || (*mr.State != timeline.StateWaitingForReview && *mr.State != timeline.StateWithAuthor) {
		return false
	}
	for _, p := range mr.Reviewers {
		if p.MemberID != nil && *p.MemberID == memberID {
			return true
		}
	}
	return false
}
