package app

// HandUsername is UC-26: how a member whose GitLab username Balto does not know yet appears in
// their hand entries. GitLab usernames cannot contain ":", so this name never matches a real
// GitLab user. Legacy intake/hand_user.ts.
func HandUsername(memberID string) string { return "balto:" + memberID }
