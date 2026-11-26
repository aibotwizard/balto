// What the extension knows about the controls on GitLab's MR page (AGENTS.md rule 19: page
// knowledge stays in the readers). It tells which of GitLab's own controls change an MR, so that
// a click on one starts a new read (UC-24 A2). It says nothing about what the click did: only
// what GitLab shows afterwards is reported.
//
// Not yet checked against a signed-in GitLab: the recorded pages are signed out and have none of
// these controls. A control this misses costs nothing but time: the page is read again every
// five minutes (UC-24 A3).

export type ChangingControl = 'mark_ready' | 'mark_draft' | 'approve' | 'submit_review' | 'rerequest_review' | 'merge';

/** By GitLab's own test ids, where it has them. */
const BY_TEST_ID: Readonly<Record<string, ChangingControl>> = {
  'approve-button': 'approve',
  'submit-review-button': 'submit_review',
  'merge-button': 'merge',
  'merge-immediately-button': 'merge',
  're-request-review-button': 'rerequest_review',
  'mark-as-ready-button': 'mark_ready',
  'mark-as-draft-button': 'mark_draft',
};

/** By the control's whole label, in GitLab's English. A label that only contains these words is not a match. */
const BY_LABEL: Readonly<Record<string, ChangingControl>> = {
  'mark as ready': 'mark_ready',
  'mark as draft': 'mark_draft',
  approve: 'approve',
  'approve additionally': 'approve',
  'revoke approval': 'approve',
  'submit review': 'submit_review',
  'submit your review': 'submit_review',
  're-request review': 'rerequest_review',
  merge: 'merge',
  'merge immediately': 'merge',
  'set to auto-merge': 'merge',
  'cancel auto-merge': 'merge',
};

/** The control of GitLab's that was clicked, when it is one that changes the MR. */
export function changingControl(target: Element | null): ChangingControl | null {
  const control = target?.closest('button, [role="menuitem"], [role="button"]') ?? null;
  if (!control || control.closest('balto-panel')) return null;
  const byId = BY_TEST_ID[control.getAttribute('data-testid') ?? ''];
  if (byId) return byId;
  const label = (control.getAttribute('aria-label') ?? control.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  return BY_LABEL[label] ?? null;
}

/** The token GitLab's page states for its own requests. Needed for the one write (UC-25 step 7). */
export function csrfTokenOf(page: Document): string | null {
  return page.querySelector('meta[name="csrf-token"]')?.getAttribute('content')?.trim() || null;
}
