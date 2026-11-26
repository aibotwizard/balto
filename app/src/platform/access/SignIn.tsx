// A1 Sign in (UC-02): with Google, with Microsoft where it is set up, or by email with a sign-in link or a code. Balto has no passwords.
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Stack } from '../../design_system';
import { ExtensionDownload } from '../ExtensionDownload';
import { AuthLayout } from '../shell';
import { IdentityChoice } from './IdentityChoice';

export function SignIn() {
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  return (
    <AuthLayoutFor
      title="Sign in"
      footer={
        <Stack gap={2}>
          <strong>New to Balto?</strong>
          <span>To join a team, open the invite link your team&apos;s admin shared with you.</span>
          <Link to="/create-team">Create a team</Link>
          <ExtensionDownload />
        </Stack>
      }
    >
      <IdentityChoice purpose="sign_in" hint="We email you a link that signs you in. Balto has no passwords." rememberEmail {...(from ? { from } : {})} />
    </AuthLayoutFor>
  );
}

/** The access layout, with the step shown when the screen is part of a longer flow. */
export function AuthLayoutFor({ title, step, subtitle, footer, children }: { title: string; step?: string; subtitle?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  const sub = step || subtitle ? <>{step && <span>{step}</span>}{step && subtitle ? ' · ' : null}{subtitle}</> : undefined;
  return (
    <AuthLayout title={title} {...(sub ? { subtitle: sub } : {})} {...(footer ? { footer } : {})}>
      {children}
    </AuthLayout>
  );
}
