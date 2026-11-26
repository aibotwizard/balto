// The ways to show who you are (UC-02, UC-18, UC-19): Google, Microsoft where it is set up,
// a sign-in link by email, or a code by email where Balto can mail one.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Form, Stack, TextField } from '../../design_system';
import { api, messageOf, type Schemas } from '../api';
import { useSession } from '../session';
import { EMAIL_HINT, clearPending, lastEmail, looksLikeEmail, savePending, type Purpose } from './flow';
import { IdentityError, identityOptions, loadFirebase, proofFromGoogle, proofFromMicrosoft, sendSignInCode, sendSignInLink, type IdentityOptions } from './identity';

/** Where a verified session goes next. */
export function nextRoute(session: Schemas['SessionInfo'], from?: string): string {
  if (session.state === 'verified') return session.verified?.purpose === 'create_team' ? '/create-team' : '/join/name';
  if (session.state === 'waiting_for_approval') return '/join/waiting';
  return from ?? '/';
}

export type Names = { firstName: string; lastName: string };
type EnterFor = { purpose: Purpose; invite?: string; firstName?: string; lastName?: string };
/** With the identity provider's proof, or with the code Balto mailed to the address. */
export type EnterBody = EnterFor & ({ proof: string } | { email: string; code: string });

/** Hands the proof to Balto, which starts the session. */
export function useEnter(from?: string) {
  const { refresh } = useSession();
  const navigate = useNavigate();
  return useCallback(
    async (body: EnterBody) => {
      const session = await api.post<Schemas['SessionInfo']>('code' in body ? '/auth/code/verify' : '/auth/identity', body);
      await refresh(session);
      navigate(nextRoute(session, from), { replace: true });
      clearPending(); // last: until here the sign-in screens still read where to go back to
    },
    [refresh, navigate, from],
  );
}

export const failureOf = (caught: unknown): string => (caught instanceof IdentityError ? caught.message : messageOf(caught));

type Props = {
  purpose: Purpose;
  invite?: string;
  /** Shown under the address field. */
  hint: string;
  /** Checks what the screen asks besides the address. Returns null when something is missing. */
  names?: () => Names | null;
  from?: string;
  rememberEmail?: boolean;
};

export function IdentityChoice({ purpose, invite, hint, names, from, rememberEmail }: Props) {
  const navigate = useNavigate();
  const enter = useEnter(from);
  const [options, setOptions] = useState<IdentityOptions>();
  const [email, setEmail] = useState(rememberEmail ? lastEmail : '');
  const [error, setError] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState<'google' | 'microsoft' | 'link' | 'code'>();

  useEffect(() => {
    identityOptions().then(
      (found) => {
        setOptions(found);
        // Ready before the click, so the browser does not block Google's window.
        if (found.identity === 'firebase') void loadFirebase().catch(() => undefined);
      },
      (caught: unknown) => setFailure(messageOf(caught)),
    );
  }, []);

  const withWindow = async (provider: 'google' | 'microsoft', open: () => Promise<string>) => {
    setError(undefined);
    setFailure(undefined);
    const who = names ? names() : undefined;
    if (who === null) return;
    setBusy(provider);
    try {
      const proof = await open();
      await enter({ proof, purpose, ...(invite ? { invite } : {}), ...(who ?? {}) });
    } catch (caught) {
      setFailure(failureOf(caught));
      setBusy(undefined);
    }
  };

  const byEmail = async (way: 'link' | 'code') => {
    setFailure(undefined);
    const who = names ? names() : undefined;
    if (!looksLikeEmail(email)) {
      setError(EMAIL_HINT); // nothing is sent anywhere
      return;
    }
    setError(undefined);
    if (who === null) return;
    setBusy(way);
    try {
      const address = email.trim().toLowerCase();
      const pending = { email: address, purpose, ...(invite ? { invite } : {}), ...(who ?? {}), ...(from ? { from } : {}) };
      if (way === 'code') {
        const { validMinutes } = await sendSignInCode(address);
        savePending(pending);
        navigate('/signin/code', { state: { validMinutes } });
        return;
      }
      const { localLink } = await sendSignInLink(address, purpose, invite);
      savePending(pending);
      navigate('/signin/sent', { state: { from, localLink } });
    } catch (caught) {
      setFailure(failureOf(caught));
      setBusy(undefined);
    }
  };
  const withLink = (event: FormEvent) => {
    event.preventDefault();
    void byEmail('link');
  };

  const google = options?.identity === 'firebase';
  const microsoft = google ? options?.microsoft?.tenant : undefined;
  const code = options?.code === true;
  return (
    <Stack gap={4}>
      {google && (
        <>
          <Button type="button" variant="primary" fullWidth busy={busy === 'google'} disabled={busy !== undefined && busy !== 'google'} onClick={() => void withWindow('google', proofFromGoogle)}>
            Continue with Google
          </Button>
          {microsoft && (
            <Button type="button" variant="secondary" fullWidth busy={busy === 'microsoft'} disabled={busy !== undefined && busy !== 'microsoft'} onClick={() => void withWindow('microsoft', () => proofFromMicrosoft(microsoft))}>
              Continue with Microsoft
            </Button>
          )}
          <p>{code ? 'Or get a sign-in link or a code by email:' : 'Or get a sign-in link by email:'}</p>
        </>
      )}
      <Form onSubmit={withLink}>
        <Stack gap={4}>
          <TextField
            label="Corporate email"
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            hint={hint}
            {...(error ? { error } : {})}
          />
          <Button type="submit" variant={google ? 'secondary' : 'primary'} fullWidth busy={busy === 'link'} disabled={(busy !== undefined && busy !== 'link') || !options}>
            Email me a sign-in link
          </Button>
          {code && (
            <Button type="button" variant="secondary" fullWidth busy={busy === 'code'} disabled={busy !== undefined && busy !== 'code'} onClick={() => void byEmail('code')}>
              Email me a code
            </Button>
          )}
        </Stack>
      </Form>
      {failure && <p role="alert">{failure}</p>}
    </Stack>
  );
}
