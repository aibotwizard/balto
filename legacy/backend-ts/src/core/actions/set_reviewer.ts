// UC-25 step 7: whom the author is offered to set as reviewer in GitLab. Pure. Balto never sets
// it: the extension does, in the author's browser, after the author's click.
import type { MergeRequestDoc } from '../model';

type Mr = Pick<MergeRequestDoc, 'open' | 'state' | 'holder' | 'accountable' | 'gitlabReviewers'>;

/**
 * The first reviewer who holds the MR and whom GitLab's reviewer field does not show. Null for
 * everyone but the person accountable for the MR, and while GitLab shows every holder.
 */
export function reviewerToSetInGitLab(mr: Mr, viewerId: string): { memberId: string; username: string } | null {
  if (!mr.open || mr.state !== 'waiting_for_review' || mr.holder?.kind !== 'reviewers' || mr.accountable?.memberId !== viewerId) return null;
  const shown = (mr.gitlabReviewers ?? []).map((username) => username.toLowerCase());
  const missing = mr.holder.people.find((p) => p.memberId !== null && p.gitlabUsername !== '' && !shown.includes(p.gitlabUsername.toLowerCase()));
  return missing && missing.memberId !== null ? { memberId: missing.memberId, username: missing.gitlabUsername } : null;
}
