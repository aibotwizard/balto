// The identity provider, as the web app sees it: Firebase Authentication checks who the person is
// (Google, Microsoft, or a sign-in link it emails) and hands back a proof, which Balto's API turns
// into a session. A code mailed by Balto itself is the way in without the provider (UC-02 A8). Firebase keeps no session of its own here. On a local run a stand-in takes its place.
import type { Auth } from 'firebase/auth';
import { api, type Schemas } from '../api';
import { linkPath, type Purpose } from './flow';

export type IdentityOptions = Schemas['AuthOptions'];

let options: Promise<IdentityOptions> | undefined;
export function identityOptions(): Promise<IdentityOptions> {
  options ??= api.get<IdentityOptions>('/auth/options').catch((error: unknown) => {
    options = undefined;
    throw error;
  });
  return options;
}

type Firebase = { sdk: typeof import('firebase/auth'); auth: Auth };
let firebase: Promise<Firebase> | undefined;

/** Loads Firebase's sign-in only when it is needed: it is not part of the first page. */
export function loadFirebase(): Promise<Firebase> {
  firebase ??= (async () => {
    const found = await identityOptions();
    if (found.identity !== 'firebase' || !found.firebase) throw new IdentityError('Sign-in is not set up on this installation yet.');
    const [{ initializeApp }, sdk] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
    const auth = sdk.initializeAuth(initializeApp(found.firebase), {
      persistence: sdk.inMemoryPersistence, // Balto's own session is the only one kept
      popupRedirectResolver: sdk.browserPopupRedirectResolver,
    });
    return { sdk, auth };
  })().catch((error: unknown) => {
    firebase = undefined;
    throw error;
  });
  return firebase;
}

/** A failure the person can read. */
export class IdentityError extends Error {}

type Who = 'Google' | 'Microsoft';
/** What can go wrong with the provider's own window. */
const windowMessages = (who: Who): Record<string, string> => ({
  'auth/popup-closed-by-user': `${who}'s window was closed before you finished. Try again.`,
  'auth/cancelled-popup-request': `${who}'s window was closed before you finished. Try again.`,
  'auth/popup-blocked': `Your browser blocked ${who}'s window. Allow pop-ups for Balto, then try again.`,
  'auth/account-exists-with-different-credential': `This address already signs in another way here, not with ${who}. Use that way.`,
});

const MESSAGES: Record<string, string> = {
  'auth/invalid-action-code': 'This link has expired or was already used. Ask for a new one.',
  'auth/expired-action-code': 'This link has expired or was already used. Ask for a new one.',
  'auth/invalid-email': 'This is not the address the link was sent to. Check it, or ask for a new link.',
  'auth/too-many-requests': 'Too many tries for now. Wait a few minutes, or continue with Google.',
  'auth/quota-exceeded': 'No more sign-in emails can be sent today. Continue with Google, or try again tomorrow.',
  'auth/network-request-failed': 'The sign-in service cannot be reached. Check your connection and try again.',
  'auth/operation-not-allowed': 'This way of signing in is not switched on for this installation. Tell its administrator.',
  'auth/unauthorized-domain': 'Sign-in is not set up for this address of Balto yet. Tell its administrator.',
  'auth/unauthorized-continue-uri': 'Sign-in is not set up for this address of Balto yet. Tell its administrator.',
};

function readable(error: unknown, who: Who = 'Google'): IdentityError {
  if (error instanceof IdentityError) return error;
  const code = (error as { code?: string } | null)?.code ?? '';
  return new IdentityError(windowMessages(who)[code] ?? MESSAGES[code] ?? 'Sign-in did not work. Try again.');
}

const LOCAL = 'local';
const localProof = (email: string) => `dev:${email.trim().toLowerCase()}`;

async function proofOf(found: Firebase, user: { getIdToken: () => Promise<string> }): Promise<string> {
  const proof = await user.getIdToken();
  await found.sdk.signOut(found.auth).catch(() => undefined);
  return proof;
}

/** Opens Google's window and returns the proof of who signed in. */
export async function proofFromGoogle(): Promise<string> {
  try {
    const found = await loadFirebase();
    const provider = new found.sdk.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const result = await found.sdk.signInWithPopup(found.auth, provider);
    return await proofOf(found, result.user);
  } catch (error) {
    throw readable(error);
  }
}

/**
 * Opens Microsoft's window and returns the proof of who signed in (UC-02 A7). `tenant` is the
 * company's own directory: Microsoft signs in nobody from outside it.
 */
export async function proofFromMicrosoft(tenant: string): Promise<string> {
  try {
    const found = await loadFirebase();
    const provider = new found.sdk.OAuthProvider('microsoft.com');
    provider.setCustomParameters({ tenant, prompt: 'select_account' });
    const result = await found.sdk.signInWithPopup(found.auth, provider);
    return await proofOf(found, result.user);
  } catch (error) {
    throw readable(error, 'Microsoft');
  }
}

/** Has Balto mail a sign-in code to the address (UC-02 A8). */
export function sendSignInCode(email: string): Promise<Schemas['AuthCodeSent']> {
  return api.post<Schemas['AuthCodeSent']>('/auth/code/start', { email: email.trim().toLowerCase() });
}

/** On a local run no email is sent: the code is read from the dev server's outbox, for the screen to show. */
export async function localSignInCode(email: string): Promise<string | null> {
  try {
    if ((await identityOptions()).identity !== 'dev') return null;
    const answer = await fetch(`/api/dev/outbox?to=${encodeURIComponent(email)}`);
    const { mail } = (await answer.json()) as { mail: { kind?: string; code?: string } | null };
    return mail?.kind === 'sign_in_code' && mail.code ? mail.code : null;
  } catch {
    return null;
  }
}

/**
 * Has a sign-in link emailed to the address. On a local run nothing is sent: the link comes back
 * instead, for the screen to show.
 */
export async function sendSignInLink(email: string, purpose: Purpose, invite?: string): Promise<{ localLink: string | null }> {
  const path = linkPath(purpose, invite);
  try {
    if ((await identityOptions()).identity === 'dev') return { localLink: `${path}&${LOCAL}=1` };
    const found = await loadFirebase();
    await found.sdk.sendSignInLinkToEmail(found.auth, email.trim(), { url: `${window.location.origin}${path}`, handleCodeInApp: true });
    return { localLink: null };
  } catch (error) {
    throw readable(error);
  }
}

/** The proof an opened sign-in link stands for. The link works once. */
export async function proofFromLink(email: string, href: string): Promise<string> {
  try {
    if ((await identityOptions()).identity === 'dev') {
      if (new URL(href).searchParams.get(LOCAL) !== '1') throw new IdentityError('This link is not complete. Ask for a new one.');
      return localProof(email);
    }
    const found = await loadFirebase();
    if (!found.sdk.isSignInWithEmailLink(found.auth, href)) throw new IdentityError('This link is not complete. Ask for a new one.');
    const result = await found.sdk.signInWithEmailLink(found.auth, email.trim(), href);
    return await proofOf(found, result.user);
  } catch (error) {
    throw readable(error);
  }
}

/** The address Firebase's emails come from, to look for in spam. */
export function senderOf(found: IdentityOptions): string | null {
  return found.firebase ? `noreply@${found.firebase.authDomain}` : null;
}
