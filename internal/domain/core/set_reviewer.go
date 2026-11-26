package core

// UC-25 step 7: whom the author is offered to set as reviewer in GitLab. Pure. Balto never sets
// it: the extension does, in the author's browser, after the author's click.

import (
	"slices"
	"strings"

	"balto/internal/domain/timeline"
)

// ReviewerToSet is a member to set as reviewer in GitLab.
type ReviewerToSet struct {
	MemberID string `json:"memberId"`
	Username string `json:"username"`
}

// ReviewerToSetInGitLab is the first reviewer who holds the MR and whom GitLab's reviewer field
// does not show. Nil for everyone but the person accountable for the MR, and while GitLab shows every holder.
func ReviewerToSetInGitLab(mr *MergeRequestDoc, viewerID string) *ReviewerToSet {
	if !mr.Open || mr.State == nil || *mr.State != timeline.StateWaitingForReview || mr.Holder == nil || mr.Holder.Kind != timeline.HolderReviewers || !isMember(mr.Accountable, viewerID) {
		return nil
	}
	shown := []string{}
	for _, username := range mr.GitlabReviewers {
		shown = append(shown, strings.ToLower(username))
	}
	for _, p := range mr.Holder.People {
		if p.MemberID != nil && p.GitlabUsername != "" && !slices.Contains(shown, strings.ToLower(p.GitlabUsername)) {
			return &ReviewerToSet{MemberID: *p.MemberID, Username: p.GitlabUsername}
		}
	}
	return nil
}
