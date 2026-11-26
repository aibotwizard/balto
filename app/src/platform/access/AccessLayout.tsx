// The layout of the access screens (docs/ux/screens-access.md): one centred column, the logo above it.
import type { ReactNode } from 'react';
import { AuthLayout } from '../shell';

/** The access layout, with the step shown when the screen is part of a longer flow. */
export function AccessLayout({ title, step, subtitle, footer, children }: { title: string; step?: string; subtitle?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  const sub = step || subtitle ? <>{step && <span>{step}</span>}{step && subtitle ? ' · ' : null}{subtitle}</> : undefined;
  return (
    <AuthLayout title={title} {...(sub ? { subtitle: sub } : {})} {...(footer ? { footer } : {})}>
      {children}
    </AuthLayout>
  );
}
