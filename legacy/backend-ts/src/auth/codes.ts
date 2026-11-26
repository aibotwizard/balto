// Sign-in by a code Balto mails to the address (UC-02 A8), for people the identity provider cannot
// reach. Typing the code shows the address is theirs. Only a hash of the code is stored, it works
// once and for ten minutes, and wrong tries and new codes are counted per address (UC-02 E3, E8).
// The limits per network address (UC-02 E9) are the HTTP layer's: see throttle.ts.
import { randomInt } from 'node:crypto';
import { C } from '../core/model';
import { Refused, type Deps, type Doc } from '../core/ports';
import { hashSecret, sameHash } from '../core/secrets';
import { normaliseEmail } from '../core/teams/domains';
import { enterVerified, type EnterPurpose } from './identity';

export const CODE_MINUTES = 10;
export const CODE_TRIES = 5;
export const CODE_RESEND_SECONDS = 60;
export const CODES_PER_HOUR = 5;
/** UC-02 E8: wrong tries across all codes of an address in 24 hours, before it gets no more codes. */
export const WRONG_TRIES_PER_DAY = 10;
/** UC-02 E3: codes the whole installation sends in 24 hours. */
export const CODES_PER_DAY = 200;
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** The one document that counts the codes of the whole installation. Address keys are hex hashes. */
const INSTALLATION = 'installation';

interface SignInCodeDoc extends Doc {
  /** Null once the code was used, or after too many wrong tries. */
  codeHash: string | null;
  expiresAt: string;
  triesLeft: number;
  sentAt: string;
  /** The hour in which new codes are counted. */
  windowStartedAt: string;
  sentInWindow: number;
  /** The 24 hours in which wrong tries are counted, across codes (UC-02 E8). */
  wrongWindowStartedAt?: string | null;
  wrongInWindow?: number;
  /** After too many wrong tries: no code is sent or accepted before this moment. */
  heldUntil?: string | null;
}

interface InstallationDoc extends Doc {
  windowStartedAt: string;
  sentInWindow: number;
}

const INVALID = new Refused(401, 'code_invalid', 'This code is wrong or no longer works. Check it, or ask for a new one.');
const NOT_SENT = new Refused(503, 'email_not_sent', 'We could not send the email. Try again in a few minutes, or sign in another way.');
const OTHER_WAYS = 'Continue with Google or Microsoft, or ask for a sign-in link.';

/**
 * The address the limits count: without a tag, so `name+x@company.com` counts as `name@company.com`.
 * The code itself stays bound to the address it was mailed to.
 */
export function limitedAddress(email: string): string {
  const at = email.lastIndexOf('@');
  const local = email.slice(0, at);
  const plus = local.indexOf('+');
  return plus > 0 ? `${local.slice(0, plus)}${email.slice(at)}` : email;
}

// The address is the document's key as a hash: an address that never joins a team is not kept in clear.
const keyOf = (deps: Deps, email: string) => hashSecret(deps.config.pepper, 'sign_in_code_address', limitedAddress(email));
// The code is short, so its hash is safe only with the pepper, which is a secret of the installation.
const hashOf = (deps: Deps, email: string, code: string) => hashSecret(deps.config.pepper, 'sign_in_code', `${email}:${code}`);

const secondsUntil = (deps: Deps, iso: string) => Math.max(1, Math.ceil((Date.parse(iso) - deps.now().getTime()) / 1000));
const isHeld = (doc: SignInCodeDoc | null, now: Date) => !!doc?.heldUntil && doc.heldUntil > now.toISOString();

/** Mails a new code to the address. The answer is the same whether or not the address belongs to a team. */
export async function startSignInCode(deps: Deps, input: { email: string }): Promise<void> {
  const email = normaliseEmail(input.email);
  if (!email) throw new Refused(400, 'invalid_request', 'Enter an email address, for example name@company.com', { field: 'email' });
  if (!deps.email.canSend) throw NOT_SENT;

  const id = keyOf(deps, email);
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  // One transaction, so two requests at once cannot both pass the limits or overwrite each other's code.
  const { before, installationBefore } = await deps.store.transaction(async (tx) => {
    const now = deps.now();
    const before = await tx.get<SignInCodeDoc>(C.signInCodes, id);
    const installationBefore = await tx.get<InstallationDoc>(C.signInCodes, INSTALLATION);

    if (before && isHeld(before, now)) {
      throw new Refused(429, 'too_many_wrong_codes', `Too many wrong codes for this address, so Balto sends it no codes for a day. Sign in another way: ${OTHER_WAYS.charAt(0).toLowerCase()}${OTHER_WAYS.slice(1)}`, { retryAfterSeconds: secondsUntil(deps, before.heldUntil!) });
    }
    let windowStartedAt = now.toISOString();
    let sentInWindow = 0;
    if (before) {
      const wait = CODE_RESEND_SECONDS - Math.floor((now.getTime() - Date.parse(before.sentAt)) / 1000);
      if (wait > 0) throw new Refused(429, 'code_too_soon', 'We just sent a code. Wait a minute before asking for a new one.', { retryAfterSeconds: wait });
      const windowLeft = Date.parse(before.windowStartedAt) + HOUR - now.getTime();
      if (windowLeft > 0) {
        if (before.sentInWindow >= CODES_PER_HOUR) {
          throw new Refused(429, 'too_many_codes', 'Too many codes for this address for now. Try again in an hour, or sign in another way.', { retryAfterSeconds: Math.ceil(windowLeft / 1000) });
        }
        windowStartedAt = before.windowStartedAt;
        sentInWindow = before.sentInWindow;
      }
    }

    const installationCurrent = installationBefore && Date.parse(installationBefore.windowStartedAt) + DAY > now.getTime() ? installationBefore : null;
    if (installationCurrent && installationCurrent.sentInWindow >= CODES_PER_DAY) {
      throw new Refused(429, 'codes_paused', `Balto cannot send more codes today. ${OTHER_WAYS}`, { retryAfterSeconds: secondsUntil(deps, new Date(Date.parse(installationCurrent.windowStartedAt) + DAY).toISOString()) });
    }

    const wrongCurrent = before?.wrongWindowStartedAt && Date.parse(before.wrongWindowStartedAt) + DAY > now.getTime();
    tx.set(C.signInCodes, id, {
      codeHash: hashOf(deps, email, code),
      expiresAt: new Date(now.getTime() + CODE_MINUTES * 60_000).toISOString(),
      triesLeft: CODE_TRIES,
      sentAt: now.toISOString(),
      windowStartedAt,
      sentInWindow: sentInWindow + 1,
      wrongWindowStartedAt: wrongCurrent ? before!.wrongWindowStartedAt! : null,
      wrongInWindow: wrongCurrent ? (before!.wrongInWindow ?? 0) : 0,
      heldUntil: null,
    } satisfies SignInCodeDoc);
    tx.set(C.signInCodes, INSTALLATION, {
      windowStartedAt: installationCurrent?.windowStartedAt ?? now.toISOString(),
      sentInWindow: (installationCurrent?.sentInWindow ?? 0) + 1,
    } satisfies InstallationDoc);
    return { before, installationBefore };
  });

  const sent = await deps.email.sendSignInCode(email, code, CODE_MINUTES);
  if (!sent.delivered) {
    // Nothing went out: put back what was there, so the person is not held back for a mail they never got.
    await deps.store.transaction(async (tx) => {
      if (before) tx.set(C.signInCodes, id, before);
      else tx.delete(C.signInCodes, id);
      if (installationBefore) tx.set(C.signInCodes, INSTALLATION, installationBefore);
      else tx.delete(C.signInCodes, INSTALLATION);
    });
    throw NOT_SENT;
  }
}

/** Checks the code and starts a session. Returns the session token. */
export async function enterWithCode(deps: Deps, input: EnterPurpose & { email: string; code: string }): Promise<string> {
  const email = normaliseEmail(input.email);
  const code = input.code.replace(/\s/g, '');
  if (!email) throw INVALID;
  const id = keyOf(deps, email);
  const good = await deps.store.transaction(async (tx) => {
    const now = deps.now();
    const doc = await tx.get<SignInCodeDoc>(C.signInCodes, id);
    if (!doc || !doc.codeHash || doc.triesLeft <= 0 || doc.expiresAt <= now.toISOString() || isHeld(doc, now)) return false;
    if (!sameHash(doc.codeHash, hashOf(deps, email, code))) {
      // UC-02 E8: wrong tries are counted for the day too, across codes.
      const current = doc.wrongWindowStartedAt && Date.parse(doc.wrongWindowStartedAt) + DAY > now.getTime();
      const wrongInWindow = (current ? (doc.wrongInWindow ?? 0) : 0) + 1;
      tx.update(C.signInCodes, id, {
        triesLeft: doc.triesLeft - 1,
        wrongWindowStartedAt: current ? doc.wrongWindowStartedAt! : now.toISOString(),
        wrongInWindow,
        ...(wrongInWindow >= WRONG_TRIES_PER_DAY ? { heldUntil: new Date(now.getTime() + DAY).toISOString(), codeHash: null } : {}),
      });
      return false;
    }
    tx.update(C.signInCodes, id, { codeHash: null }); // it works once; the counts of new codes stay
    return true;
  });
  if (!good) throw INVALID;
  return enterVerified(deps, email, input);
}
