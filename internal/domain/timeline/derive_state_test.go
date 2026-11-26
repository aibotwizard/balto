package timeline

import (
	"reflect"
	"testing"
)

func sp(s string) *string { return &s }
func ip(n int) *int       { return &n }

var (
	dsAna = Person{MemberID: sp("m-ana"), GitlabUsername: "ana", Name: "Ana"}
	dsRok = Person{MemberID: sp("m-rok"), GitlabUsername: "rok", Name: "Rok"}
	dsIva = Person{MemberID: sp("m-iva"), GitlabUsername: "iva", Name: "Iva"}
)

func reviewer(person Person, over func(r *SnapshotReviewer)) SnapshotReviewer {
	r := SnapshotReviewer{Person: person, ReviewState: ReviewUnreviewed}
	if over != nil {
		over(&r)
	}
	return r
}

// A ready MR with a green pipeline and one reviewer who has not answered: row 11.
func snap(over ...func(s *MrSnapshot)) MrSnapshot {
	ana := dsAna
	s := MrSnapshot{
		Status:                 StatusOpened,
		Lane:                   LaneStandard,
		AccountableHuman:       &ana,
		Pipeline:               PipelineSuccess,
		HasEvidenceBlock:       true,
		Reviewers:              []SnapshotReviewer{reviewer(dsRok, nil)},
		ApprovalsStillRequired: ip(1),
	}
	for _, o := range over {
		o(&s)
	}
	return s
}

// Everything the later rows look at, set so that each of them would match.
func everyLaterRow(s *MrSnapshot) {
	s.Draft = true
	s.Pipeline = PipelineRunning
	s.HasConflicts = true
	s.AiChecksEnabled = true
	s.AiReviewRunning = true
	s.AiFindingsOpen = 3
	s.HasEvidenceBlock = false
	s.Reviewers = []SnapshotReviewer{}
}

func expectDerived(t *testing.T, got Derived, state MrState, holder Holder) {
	t.Helper()
	want := Derived{State: state, Holder: holder}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func expectState(t *testing.T, got Derived, state MrState) {
	t.Helper()
	if got.State != state {
		t.Errorf("state %s, want %s", got.State, state)
	}
}

func authorHolder(p Person) Holder { return Holder{Kind: HolderAuthor, Person: &p} }
func reviewersHolder(people ...Person) Holder {
	return Holder{Kind: HolderReviewers, People: people}
}

var (
	nobody = Holder{Kind: HolderNobody}
	none   = Holder{Kind: HolderNone}
)

func TestDeriveState(t *testing.T) {
	t.Run("UC-04 deriveState: the first matching row decides", func(t *testing.T) {
		t.Run("UC-04 row 1: merged in the Low lane with verification open is awaiting verification, held by the verifier", func(t *testing.T) {
			iva := dsIva
			mr := snap(everyLaterRow, func(s *MrSnapshot) {
				s.Status = StatusMerged
				s.Lane = LaneLow
				s.Verification = &Verification{Open: true, Verifier: &iva}
			})
			expectDerived(t, DeriveState(mr), StateAwaitingVerification, reviewersHolder(dsIva))
			// Row 1 is the first row: it wins over row 2 (merged) and everything after it.
			mr.Verification = &Verification{Open: true, Verifier: nil}
			expectDerived(t, DeriveState(mr), StateAwaitingVerification, nobody)
		})

		t.Run("UC-04 row 2: merged is merged with no holder, unless row 1 matches", func(t *testing.T) {
			iva := dsIva
			expectDerived(t, DeriveState(snap(everyLaterRow, func(s *MrSnapshot) { s.Status = StatusMerged })), StateMerged, none)
			// Low lane with the verification done, or a Standard-lane MR with a stray verification: row 1 does not match.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) {
				s.Status, s.Lane, s.Verification = StatusMerged, LaneLow, &Verification{Open: false, Verifier: &iva}
			})), StateMerged)
			expectState(t, DeriveState(snap(func(s *MrSnapshot) {
				s.Status, s.Lane, s.Verification = StatusMerged, LaneStandard, &Verification{Open: true, Verifier: &iva}
			})), StateMerged)
			// Row 1 wins.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) {
				s.Status, s.Lane, s.Verification = StatusMerged, LaneLow, &Verification{Open: true, Verifier: &iva}
			})), StateAwaitingVerification)
		})

		t.Run("UC-04 row 3: closed is closed with no holder, and wins over draft and the checks", func(t *testing.T) {
			iva := dsIva
			expectDerived(t, DeriveState(snap(everyLaterRow, func(s *MrSnapshot) { s.Status = StatusClosed })), StateClosed, none)
			// Rows 1 and 2 need a merged MR: a closed one in the Low lane is still closed.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) {
				s.Status, s.Lane, s.Verification = StatusClosed, LaneLow, &Verification{Open: true, Verifier: &iva}
			})), StateClosed)
		})

		t.Run(`UC-04 row 4, UC-04 A1: a draft is with the author, whatever the checks say`, func(t *testing.T) {
			expectDerived(t, DeriveState(snap(everyLaterRow, func(s *MrSnapshot) { s.Draft, s.Lane = true, LaneLow })), StateDraft, authorHolder(dsAna))
			// Rows 2 and 3 win over row 4.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Draft, s.Status = true, StatusMerged })), StateMerged)
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Draft, s.Status = true, StatusClosed })), StateClosed)
		})

		t.Run("UC-04 row 5: a running pipeline or a running AI review is automated checks, held by automation", func(t *testing.T) {
			laterRows := func(s *MrSnapshot) {
				s.HasConflicts, s.AiFindingsOpen, s.HasEvidenceBlock, s.Lane, s.Reviewers = true, 2, false, LaneLow, []SnapshotReviewer{}
			}
			expectDerived(t, DeriveState(snap(laterRows, func(s *MrSnapshot) { s.Pipeline = PipelineRunning })), StateAutomatedChecks, Holder{Kind: HolderAutomation})
			expectState(t, DeriveState(snap(laterRows, func(s *MrSnapshot) { s.AiChecksEnabled, s.AiReviewRunning = true, true })), StateAutomatedChecks)
			// Before Phase 2 the AI review is not part of the checks; an urgent MR skips it (UC-16 A3).
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.AiChecksEnabled, s.AiReviewRunning = false, true })), StateWaitingForReview)
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.AiChecksEnabled, s.AiReviewRunning, s.Urgent = true, true, true })), StateWaitingForReview)
			// Row 4 wins over row 5.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Pipeline, s.Draft = PipelineRunning, true })), StateDraft)
		})

		t.Run("UC-04 row 6: a failed pipeline, a conflict, an open AI finding or missing evidence is with the author", func(t *testing.T) {
			laterRows := func(s *MrSnapshot) { s.Lane, s.Reviewers = LaneLow, []SnapshotReviewer{} }
			withAuthor := func(d Derived) { t.Helper(); expectDerived(t, d, StateWithAuthor, authorHolder(dsAna)) }
			withAuthor(DeriveState(snap(laterRows, func(s *MrSnapshot) { s.Pipeline = PipelineFailed })))
			withAuthor(DeriveState(snap(laterRows, func(s *MrSnapshot) { s.HasConflicts = true })))
			withAuthor(DeriveState(snap(laterRows, func(s *MrSnapshot) { s.AiChecksEnabled, s.AiFindingsOpen = true, 1 })))
			withAuthor(DeriveState(snap(laterRows, func(s *MrSnapshot) { s.AiChecksEnabled, s.HasEvidenceBlock = true, false })))
			// Before Phase 2, and for an urgent MR, the AI parts do not count.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.AiChecksEnabled, s.AiFindingsOpen, s.HasEvidenceBlock = false, 1, false })), StateWaitingForReview)
			expectState(t, DeriveState(snap(func(s *MrSnapshot) {
				s.AiChecksEnabled, s.Urgent, s.AiFindingsOpen, s.HasEvidenceBlock = true, true, 1, false
			})), StateWaitingForReview)
			// An urgent MR is still stopped by its pipeline.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.AiChecksEnabled, s.Urgent, s.Pipeline = true, true, PipelineFailed })), StateWithAuthor)
			// Row 5 wins over row 6.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.HasConflicts, s.Pipeline = true, PipelineRunning })), StateAutomatedChecks)
		})

		t.Run("UC-04 row 7: the Low lane is ready to merge without a reviewer", func(t *testing.T) {
			waiting := []SnapshotReviewer{reviewer(dsRok, func(r *SnapshotReviewer) { r.PassedToAuthor, r.ReviewState = true, ReviewRequestedChanges })}
			expectDerived(t, DeriveState(snap(func(s *MrSnapshot) { s.Lane, s.Reviewers = LaneLow, []SnapshotReviewer{} })), StateReadyToMerge, authorHolder(dsAna))
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Lane, s.Reviewers = LaneLow, waiting })), StateReadyToMerge)
			// Other lanes do not match.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Lane, s.Reviewers = LaneSensitive, []SnapshotReviewer{} })), StateNeedsReviewer)
			// Rows 5 and 6 win over row 7.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Lane, s.Pipeline = LaneLow, PipelineRunning })), StateAutomatedChecks)
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Lane, s.Pipeline = LaneLow, PipelineFailed })), StateWithAuthor)
		})

		t.Run("UC-04 row 8: with no named reviewer the MR needs a reviewer and nobody holds it", func(t *testing.T) {
			// Row 10 would match (nothing left to approve), row 8 is earlier.
			expectDerived(t, DeriveState(snap(func(s *MrSnapshot) { s.Reviewers, s.ApprovalsStillRequired = []SnapshotReviewer{}, ip(0) })), StateNeedsReviewer, nobody)
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Reviewers, s.ApprovalsStillRequired = []SnapshotReviewer{}, nil })), StateNeedsReviewer)
			// Rows 6 and 7 win over row 8.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Reviewers, s.HasConflicts = []SnapshotReviewer{}, true })), StateWithAuthor)
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Reviewers, s.Lane = []SnapshotReviewer{}, LaneLow })), StateReadyToMerge)
		})

		t.Run("UC-04 row 9: a reviewer answered and the author has not handed back, so it is with the author", func(t *testing.T) {
			reviewers := []SnapshotReviewer{
				reviewer(dsRok, func(r *SnapshotReviewer) { r.ReviewState, r.PassedToAuthor = ReviewRequestedChanges, true }),
				reviewer(dsIva, func(r *SnapshotReviewer) { r.Approved = true }),
			}
			// Row 10 would match (nothing left to approve), row 9 is earlier.
			expectDerived(t, DeriveState(snap(func(s *MrSnapshot) { s.Reviewers, s.ApprovalsStillRequired = reviewers, ip(0) })), StateWithAuthor, authorHolder(dsAna))
			// UC-06 A3: a started review does not pass the MR to the author.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) {
				s.Reviewers = []SnapshotReviewer{reviewer(dsRok, func(r *SnapshotReviewer) { r.ReviewState = ReviewStarted })}
			})), StateWaitingForReview)
			// After the hand-back the same reviewer state no longer matches row 9.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) {
				s.Reviewers = []SnapshotReviewer{reviewer(dsRok, func(r *SnapshotReviewer) { r.ReviewState = ReviewRequestedChanges })}
			})), StateWaitingForReview)
			// Row 5 wins over row 9.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Reviewers, s.Pipeline = reviewers, PipelineRunning })), StateAutomatedChecks)
		})

		t.Run("UC-04 row 10: every required approval given is ready to merge, held by the author", func(t *testing.T) {
			approved := []SnapshotReviewer{reviewer(dsRok, func(r *SnapshotReviewer) { r.ReviewState, r.Approved = ReviewApproved, true })}
			expectDerived(t, DeriveState(snap(func(s *MrSnapshot) { s.Reviewers, s.ApprovalsStillRequired = approved, ip(0) })), StateReadyToMerge, authorHolder(dsAna))
			// When GitLab does not say how many are left, every named reviewer must have approved.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Reviewers, s.ApprovalsStillRequired = approved, nil })), StateReadyToMerge)
			expectState(t, DeriveState(snap(func(s *MrSnapshot) {
				s.Reviewers, s.ApprovalsStillRequired = append(append([]SnapshotReviewer{}, approved...), reviewer(dsIva, nil)), nil
			})), StateWaitingForReview)
			// Rows 8 and 9 win over row 10.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Reviewers, s.ApprovalsStillRequired = []SnapshotReviewer{}, ip(0) })), StateNeedsReviewer)
			expectState(t, DeriveState(snap(func(s *MrSnapshot) {
				s.Reviewers = append(append([]SnapshotReviewer{}, approved...), reviewer(dsIva, func(r *SnapshotReviewer) { r.PassedToAuthor = true }))
				s.ApprovalsStillRequired = ip(0)
			})), StateWithAuthor)
		})

		t.Run("UC-04 row 11: otherwise it waits for review, held by every reviewer whose approval is still required", func(t *testing.T) {
			reviewers := []SnapshotReviewer{
				reviewer(dsRok, func(r *SnapshotReviewer) { r.Approved, r.ReviewState = true, ReviewApproved }),
				reviewer(dsIva, nil),
				reviewer(dsAna, nil),
			}
			expectDerived(t, DeriveState(snap(func(s *MrSnapshot) { s.Reviewers, s.ApprovalsStillRequired = reviewers, ip(2) })), StateWaitingForReview, reviewersHolder(dsIva, dsAna))
			// GitLab asks for one more approval and every named reviewer has approved: nobody holds it.
			expectDerived(t, DeriveState(snap(func(s *MrSnapshot) {
				s.Reviewers = []SnapshotReviewer{reviewer(dsRok, func(r *SnapshotReviewer) { r.Approved = true })}
				s.ApprovalsStillRequired = ip(1)
			})), StateWaitingForReview, nobody)
			// Each earlier row for an open MR wins over row 11.
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Draft = true })), StateDraft)
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Pipeline = PipelineRunning })), StateAutomatedChecks)
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Pipeline = PipelineFailed })), StateWithAuthor)
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Lane = LaneLow })), StateReadyToMerge)
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.Reviewers = []SnapshotReviewer{} })), StateNeedsReviewer)
			expectState(t, DeriveState(snap(func(s *MrSnapshot) { s.ApprovalsStillRequired = ip(0) })), StateReadyToMerge)
		})

		t.Run(`UC-04 E5: with no accountable human, every row that says "author" gives nobody`, func(t *testing.T) {
			noOwner := func(s *MrSnapshot) { s.AccountableHuman = nil }
			expectDerived(t, DeriveState(snap(noOwner, func(s *MrSnapshot) { s.Draft = true })), StateDraft, nobody)
			expectDerived(t, DeriveState(snap(noOwner, func(s *MrSnapshot) { s.Pipeline = PipelineFailed })), StateWithAuthor, nobody)
			expectDerived(t, DeriveState(snap(noOwner, func(s *MrSnapshot) { s.Lane = LaneLow })), StateReadyToMerge, nobody)
			got := DeriveState(snap(noOwner, func(s *MrSnapshot) {
				s.Reviewers = []SnapshotReviewer{reviewer(dsRok, func(r *SnapshotReviewer) { r.PassedToAuthor = true })}
			})).Holder
			if !reflect.DeepEqual(got, nobody) {
				t.Errorf("holder %+v, want nobody", got)
			}
			expectDerived(t, DeriveState(snap(noOwner, func(s *MrSnapshot) { s.ApprovalsStillRequired = ip(0) })), StateReadyToMerge, nobody)
			// The reviewers still hold a waiting MR.
			if got := DeriveState(snap(noOwner)).Holder; !reflect.DeepEqual(got, reviewersHolder(dsRok)) {
				t.Errorf("holder %+v, want rok", got)
			}
		})
	})
}
