package timeline

// The rule that decides the holder (C4 section 2). Pure: it reads nothing but its argument.

// author: "Author" always means the accountable human; with none, the holder is nobody (UC-04 E5).
func author(mr MrSnapshot) Holder {
	if mr.AccountableHuman != nil {
		p := *mr.AccountableHuman
		return Holder{Kind: HolderAuthor, Person: &p}
	}
	return Holder{Kind: HolderNobody}
}

// DeriveState checks the eleven conditions of the C4 table in order. The first that matches decides.
func DeriveState(mr MrSnapshot) Derived {
	ai := mr.AiChecksEnabled && !mr.Urgent

	// 1. Merged in the Low lane with its verification still open.
	if mr.Status == StatusMerged && mr.Lane == LaneLow && mr.Verification != nil && mr.Verification.Open {
		if verifier := mr.Verification.Verifier; verifier != nil {
			return Derived{StateAwaitingVerification, Holder{Kind: HolderReviewers, People: []Person{*verifier}}}
		}
		return Derived{StateAwaitingVerification, Holder{Kind: HolderNobody}}
	}
	// 2. Merged.
	if mr.Status == StatusMerged {
		return Derived{StateMerged, Holder{Kind: HolderNone}}
	}
	// 3. Closed.
	if mr.Status == StatusClosed {
		return Derived{StateClosed, Holder{Kind: HolderNone}}
	}
	// 4. Draft.
	if mr.Draft {
		return Derived{StateDraft, author(mr)}
	}
	// 5. The pipeline or the AI review is running.
	if mr.Pipeline == PipelineRunning || (ai && mr.AiReviewRunning) {
		return Derived{StateAutomatedChecks, Holder{Kind: HolderAutomation}}
	}
	// 6. The author has not answered the machine.
	if mr.Pipeline == PipelineFailed || mr.HasConflicts || (ai && (mr.AiFindingsOpen > 0 || !mr.HasEvidenceBlock)) {
		return Derived{StateWithAuthor, author(mr)}
	}
	// 7. Low lane: no review before the merge.
	if mr.Lane == LaneLow {
		return Derived{StateReadyToMerge, author(mr)}
	}
	// 8. Nobody is named.
	if len(mr.Reviewers) == 0 {
		return Derived{StateNeedsReviewer, Holder{Kind: HolderNobody}}
	}
	// 9. A reviewer answered and the author has not handed back since.
	for _, r := range mr.Reviewers {
		if r.PassedToAuthor {
			return Derived{StateWithAuthor, author(mr)}
		}
	}
	// 10. Every required approval is given.
	var allGiven bool
	if mr.ApprovalsStillRequired == nil {
		allGiven = true
		for _, r := range mr.Reviewers {
			if !r.Approved {
				allGiven = false
			}
		}
	} else {
		allGiven = *mr.ApprovalsStillRequired <= 0
	}
	if allGiven {
		return Derived{StateReadyToMerge, author(mr)}
	}
	// 11. Otherwise: every reviewer whose approval is still required.
	pending := []Person{}
	for _, r := range mr.Reviewers {
		if !r.Approved {
			pending = append(pending, r.Person)
		}
	}
	if len(pending) > 0 {
		return Derived{StateWaitingForReview, Holder{Kind: HolderReviewers, People: pending}}
	}
	// GitLab still asks for an approval that no named reviewer can give: nobody holds the MR.
	return Derived{StateWaitingForReview, Holder{Kind: HolderNobody}}
}
