// A2b Enter your code (UC-02 A8): Balto mailed a six-digit code, and typing it shows the address is
// the person's own. Sign-in, creating a team and joining all pass here when the person chose the code.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Button, Form, Stack, TextField } from '../../design_system';
import { failureOf, useEnter } from './IdentityChoice';
import { AuthLayoutFor } from './SignIn';
import { backOf } from './SignInLink';
import { clearPending, loadPending, ownPath, type Pending } from './flow';
import { localSignInCode, sendSignInCode } from './identity';

const RESEND_SECONDS = 60;
const DIGITS = 6;
/** A paste may carry spaces or a dash between the digits. */
const digitsOf = (typed: string) => typed.replace(/\D/g, '').slice(0, DIGITS);

export function SignInCode() {
  const location = useLocation();
  const [pending] = useState<Pending | null>(loadPending);
  const enter = useEnter(ownPath(pending?.from)); // back to the page the visitor first asked for
  const [minutes] = useState((location.state as { validMinutes?: number } | null)?.validMinutes ?? 10);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(RESEND_SECONDS);
  const [resent, setResent] = useState<string>();
  const [localCode, setLocalCode] = useState<string | null>(null);
  const [sends, setSends] = useState(0);
  const tried = useRef('');

  useEffect(() => {
    if (pending) void localSignInCode(pending.email).then(setLocalCode);
  }, [pending, sends]);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  if (!pending) return <Navigate to="/signin" replace />;

  const check = async (digits: string) => {
    if (digits.length !== DIGITS) {
      setError(`Enter the ${DIGITS} digits from the email.`);
      return;
    }
    if (busy) return;
    tried.current = digits;
    setError(undefined);
    setBusy(true);
    try {
      const { email, purpose, invite, firstName, lastName } = pending;
      await enter({ email, code: digits, purpose, ...(invite ? { invite } : {}), ...(firstName && lastName ? { firstName, lastName } : {}) });
    } catch (caught) {
      setError(failureOf(caught));
      setBusy(false);
    }
  };

  const typed = (value: string) => {
    const digits = digitsOf(value);
    setCode(digits);
    // Six digits are sent without a button, once: a refused code is not sent again by itself.
    if (digits.length === DIGITS && digits !== tried.current) void check(digits);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void check(code);
  };

  const resend = async () => {
    setResent(undefined);
    try {
      await sendSignInCode(pending.email);
      tried.current = '';
      setCode('');
      setError(undefined);
      setWait(RESEND_SECONDS);
      setSends((n) => n + 1);
      setResent('We sent a new code.');
    } catch (caught) {
      setResent(failureOf(caught));
    }
  };

  return (
    <AuthLayoutFor
      title="Enter your code"
      footer={
        <Stack gap={2}>
          <span>No email? Look in spam.</span>
          {wait > 0 ? (
            <span>Send a new code in 0:{String(wait).padStart(2, '0')}</span>
          ) : (
            <Button variant="quiet" size="sm" onClick={() => void resend()}>Send a new code</Button>
          )}
          {resent && <span role="status">{resent}</span>}
          <Link to={backOf(pending)} onClick={clearPending}>Use a different address</Link>
        </Stack>
      }
    >
      <Form onSubmit={submit}>
        <Stack gap={4}>
          <p>We sent a 6-digit code to {pending.email}. It works once, for {minutes} minutes.</p>
          <TextField
            label="Code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => typed(e.target.value)}
            disabled={busy}
            autoFocus
            {...(error ? { error } : {})}
          />
          <Button type="submit" variant="primary" fullWidth busy={busy}>Continue</Button>
          {localCode && <p>This is a local run, so no email was sent. Your code is {localCode}</p>}
        </Stack>
      </Form>
    </AuthLayoutFor>
  );
}
