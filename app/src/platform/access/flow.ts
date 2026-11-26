// What the access screens pass along between steps. The emailed link may open in another tab,
// so it is kept for the browser, and forgotten as soon as the person is in. No secret is in it.
export type Purpose = 'sign_in' | 'create_team' | 'join';
/** `from`: the page the visitor asked for before signing in, to return to. */
export type Pending = { email: string; purpose: Purpose; invite?: string; firstName?: string; lastName?: string; from?: string };

const KEY = 'balto.access';
const LAST_EMAIL = 'balto.lastEmail';

export function savePending(pending: Pending): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(pending));
    localStorage.setItem(LAST_EMAIL, pending.email);
  } catch {
    // Without it the link asks for the address once more.
  }
}
export function loadPending(): Pending | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Pending | null;
  } catch {
    return null;
  }
}
export function clearPending(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to forget.
  }
}
export function lastEmail(): string {
  try {
    return localStorage.getItem(LAST_EMAIL) ?? '';
  } catch {
    return '';
  }
}
export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
export const EMAIL_HINT = 'Enter an email address, for example name@company.com';

/** Where the emailed link lands. What the person was doing travels in it, so it also works in a new tab. */
export function linkPath(purpose: Purpose, invite?: string): string {
  return `/signin/link?p=${purpose}${invite ? `&i=${encodeURIComponent(invite)}` : ''}`;
}

/** A page of Balto's own to go back to, never an address elsewhere. */
export function ownPath(from: string | undefined): string | undefined {
  return from && from.startsWith('/') && !from.startsWith('//') ? from : undefined;
}
