// A2 Check your inbox, and the emailed link (UC-02, UC-18, UC-19). Sign-in, creating a team and joining all pass here.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Button, Form, Spinner, Stack, TextField } from '../../design_system';
import { failureOf, useEnter } from './IdentityChoice';
import { AuthLayoutFor } from './SignIn';
import { EMAIL_HINT, clearPending, loadPending, looksLikeEmail, ownPath, type Pending, type Purpose } from './flow';
import { identityOptions, proofFromLink, sendSignInLink, senderOf } from './identity';

const RESEND_SECONDS = 60;
export const backOf = (pending: Pending) => (pending.purpose === 'sign_in' ? '/signin' : pending.purpose === 'create_team' ? '/create-team' : `/join/${pending.invite ?? ''}`);

export function CheckInbox() {
  const location = useLocation();
  const [pending] = useState<Pending | null>(loadPending);
  const [localLink, setLocalLink] = useState((location.state as { localLink?: string | null } | null)?.localLink ?? null);
  const [sender, setSender] = useState<string | null>(null);
  const [wait, setWait] = useState(RESEND_SECONDS);
  const [resent, setResent] = useState<string>();

  useEffect(() => {
    identityOptions().then((found) => setSender(senderOf(found)), () => undefined);
  }, []);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  if (!pending) return <Navigate to="/signin" replace />;

  const resend = async () => {
    setResent(undefined);
    try {
      const sent = await sendSignInLink(pending.email, pending.purpose, pending.invite);
      setLocalLink(sent.localLink);
      setWait(RESEND_SECONDS);
      setResent('We sent a new link.');
    } catch (caught) {
      setResent(failureOf(caught));
    }
  };

  return (
    <AuthLayoutFor
      title="Check your inbox"
      footer={
        <Stack gap={2}>
          <span>No email? Look in spam{sender ? ` for ${sender}` : ''}.</span>
          {wait > 0 ? (
            <span>Send a new link in 0:{String(wait).padStart(2, '0')}</span>
          ) : (
            <Button variant="quiet" size="sm" onClick={() => void resend()}>Send a new link</Button>
          )}
          {resent && <span role="status">{resent}</span>}
          <Link to={backOf(pending)} onClick={clearPending}>Use a different address</Link>
        </Stack>
      }
    >
      <Stack gap={4}>
        <p>We sent a sign-in link to {pending.email}. Open it on this device, in this browser. It works once.</p>
        <p>You can close this page: the link opens Balto where you left off.</p>
        {localLink && (
          <p>
            This is a local run, so no email was sent. <Link to={localLink}>Open the sign-in link</Link>
          </p>
        )}
      </Stack>
    </AuthLayoutFor>
  );
}

/** Where the emailed link lands: /signin/link?p=…&i=…, with what Firebase added to it. */
export function SignInLink() {
  const [params] = useSearchParams();
  const [pending] = useState<Pending | null>(loadPending);
  const enter = useEnter(ownPath(pending?.from)); // back to the page the visitor first asked for
  const [href] = useState(() => window.location.href); // as opened: it carries the one-time part
  const [email, setEmail] = useState(pending?.email ?? '');
  const [asking, setAsking] = useState(!pending?.email);
  const [fieldError, setFieldError] = useState<string>();
  const [error, setError] = useState<string>();
  const started = useRef(false);

  const purpose = (['sign_in', 'create_team', 'join'] as const).find((p) => p === params.get('p')) as Purpose | undefined;
  const invite = params.get('i') ?? undefined;

  const open = (address: string) => {
    if (started.current || !purpose) return; // the link works once
    started.current = true;
    const names = pending && pending.purpose === purpose && pending.firstName && pending.lastName ? { firstName: pending.firstName, lastName: pending.lastName } : {};
    proofFromLink(address, href)
      .then((proof) => enter({ proof, purpose, ...(invite ? { invite } : {}), ...names }))
      .catch((caught: unknown) => setError(failureOf(caught)));
  };

  useEffect(() => {
    if (!asking) open(email);
    // Once, when the page opens with a known address.
  }, []);

  if (!purpose) {
    return (
      <AuthLayoutFor title="This link did not work">
        <Stack gap={4}>
          <p role="alert">This link is not complete. Ask for a new one.</p>
          <Link to="/signin">Back to sign in</Link>
        </Stack>
      </AuthLayoutFor>
    );
  }
  if (error) {
    return (
      <AuthLayoutFor title="This link did not work">
        <Stack gap={4}>
          <p role="alert">{error}</p>
          <Link to={purpose === 'join' && invite ? `/join/${invite}` : purpose === 'create_team' ? '/create-team' : '/signin'}>Ask for a new link</Link>
        </Stack>
      </AuthLayoutFor>
    );
  }
  if (asking) {
    // The link was opened in another browser than the one that asked for it.
    const confirm = (event: FormEvent) => {
      event.preventDefault();
      if (!looksLikeEmail(email)) {
        setFieldError(EMAIL_HINT);
        return;
      }
      setAsking(false);
      open(email);
    };
    return (
      <AuthLayoutFor title="Confirm your address">
        <Form onSubmit={confirm}>
          <Stack gap={4}>
            <TextField
              label="Corporate email"
              type="email"
              name="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              hint="The address this link was sent to. We ask because you opened it in another browser."
              autoFocus
              {...(fieldError ? { error: fieldError } : {})}
            />
            <Button type="submit" variant="primary" fullWidth>Continue</Button>
          </Stack>
        </Form>
      </AuthLayoutFor>
    );
  }
  return (
    <AuthLayoutFor title="Signing you in">
      <Spinner />
    </AuthLayoutFor>
  );
}
